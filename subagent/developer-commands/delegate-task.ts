#!/usr/bin/env bun
/**
 * Opt-in recursive task delegation.
 *
 * Reads a TaskRequest, proves its execution envelope narrows the current
 * parent task, runs it in a distinct worktree, and merges successful work back
 * into the clean parent worktree. Recursive delegation is disabled unless the
 * user's root .subagent-config.json selects mode "narrowing-only".
 *
 * Usage:
 *   bun subagent/developer-commands/delegate-task.ts --input child-task.json
 */
import { type } from "arktype";
import { dirname } from "node:path";
import { TaskRequest, type TaskId } from "../schema";
import { createDb } from "../db";
import {
  getDelegatedTaskEnvelopes,
  getSubtasks,
  getTask,
  insertTask,
  updateSubtaskTestContent,
} from "../repository";
import { resolveDelegationSettings, writeConfig } from "../config";
import { authorizeDelegation, envelopeContainsPath } from "../delegation";
import {
  cleanupWorktree,
  mergeWorktreeInto,
  provisionWorktree,
  resolveInsideWorktree,
  verifyBranchAdvanced,
} from "../worktree";
import { loadPromptContext, renderPrompt } from "../render-prompt";
import { spawnJules, killJules, waitForJulesExit } from "../spawn-jules";
import { writeDevelopmentPlan } from "../generate-plan";

function run(args: string[], cwd: string) {
  const proc = Bun.spawnSync(args, { cwd });
  return {
    exitCode: proc.exitCode,
    stdout: new TextDecoder().decode(proc.stdout).trim(),
    stderr: new TextDecoder().decode(proc.stderr).trim(),
  };
}

function fail(error: string, details?: unknown): never {
  console.error(JSON.stringify({ error, ...(details === undefined ? {} : { details }) }, null, 2));
  process.exit(2);
}

const args = process.argv;
const inputIndex = args.indexOf("--input");
const inputPath = inputIndex === -1 ? null : args[inputIndex + 1] ?? null;
const timeoutOverride = args.includes("--timeout-min")
  ? Number(args[args.indexOf("--timeout-min") + 1])
  : null;
const raw = inputPath ? await Bun.file(inputPath).text() : await Bun.stdin.text();

let parsed: unknown;
try {
  parsed = JSON.parse(raw);
} catch {
  fail("invalid-json");
}
const childRequest = TaskRequest(parsed);
if (childRequest instanceof type.errors) fail("invalid-child-task", childRequest.summary);
if (!childRequest.execution_envelope) fail("child-task-requires-execution-envelope");

const parentWorktree = process.cwd();
const taskIdFile = Bun.file(`${parentWorktree}/.task-id`);
if (!(await taskIdFile.exists())) fail("missing-parent-task-id");
const parentTaskId = (await taskIdFile.text()).trim() as TaskId;
const parentStatus = run(["git", "status", "--porcelain"], parentWorktree);
if (parentStatus.exitCode !== 0) fail("parent-worktree-unavailable", parentStatus.stderr);
if (parentStatus.stdout !== "") fail("parent-worktree-must-be-clean-before-delegation");

const configRaw = JSON.parse(await Bun.file(`${parentWorktree}/.subagent-config.json`).text()) as {
  repo_root?: string;
};
if (!configRaw.repo_root) fail("missing-authoritative-repo-root");
const repoRoot = configRaw.repo_root;
const settings = resolveDelegationSettings(parentWorktree);
const db = createDb();
const parentTask = getTask(db, parentTaskId);
if (parentTask.isErr() || !parentTask.value.execution_envelope) fail("parent-has-no-execution-envelope");

const parentEnvelope = JSON.parse(parentTask.value.execution_envelope);
const childTaskId = crypto.randomUUID() as TaskId;
const authorization = authorizeDelegation({
  parent_task_id: parentTaskId,
  child_task_id: childTaskId,
  parent: parentEnvelope,
  child: childRequest.execution_envelope,
  settings,
  existing_reservations: getDelegatedTaskEnvelopes(db, parentTaskId).filter(Boolean) as typeof parentEnvelope[],
});
if (!authorization.ok) {
  console.error(JSON.stringify({ error: "delegation-denied", issues: authorization.issues }, null, 2));
  process.exit(1);
}

if (!envelopeContainsPath(authorization.envelope, "write", childRequest.file)) {
  fail("child-output-is-outside-write-scope", childRequest.file);
}
for (const subtask of childRequest.subtasks) {
  if (!authorization.envelope.responsibilities.includes(subtask.name)) {
    fail("child-subtask-is-not-an-authorized-responsibility", subtask.name);
  }
  if (!envelopeContainsPath(authorization.envelope, "read", subtask.test_suite)) {
    fail("child-test-is-outside-read-scope", subtask.test_suite);
  }
}

const base = run(["git", "rev-parse", "HEAD"], parentWorktree);
if (base.exitCode !== 0) fail("cannot-resolve-parent-head", base.stderr);
const worktreeResult = provisionWorktree(childTaskId, base.stdout, repoRoot);
if (worktreeResult.isErr()) fail("child-worktree-failed", worktreeResult.error);
const childWorktree = worktreeResult.value;

const inserted = insertTask(db, childRequest, {
  id: childTaskId,
  parentTaskId,
  delegationManifest: authorization.manifest,
});
if (inserted.isErr()) {
  cleanupWorktree(childWorktree, true);
  fail("child-task-persistence-failed", inserted.error);
}

await Bun.write(`${childWorktree.path}/.task-id`, childTaskId);
await writeConfig(childWorktree.path, repoRoot);
await Bun.$`rm -f ${childWorktree.path}/CLAUDE.md`.quiet();
await Bun.$`rm -rf ${childWorktree.path}/.claude`.quiet();
const settingsTemplate = Bun.file(`${repoRoot}/subagent/templates/executor.settings.json`);
if (await settingsTemplate.exists()) {
  await Bun.write(`${childWorktree.path}/.claude/settings.json`, await settingsTemplate.text());
}

for (const [index, subtask] of childRequest.subtasks.entries()) {
  const testPathResult = resolveInsideWorktree(childWorktree.path, subtask.test_suite);
  if (testPathResult.isErr()) fail("invalid-child-test-path", testPathResult.error);
  const testPath = testPathResult.value;
  if (!(await Bun.file(testPath).exists()) && subtask.test_content) {
    await Bun.$`mkdir -p ${dirname(testPath)}`;
    await Bun.write(testPath, subtask.test_content);
  } else if (await Bun.file(testPath).exists() && !subtask.test_content) {
    const row = getSubtasks(db, childTaskId)[index];
    if (row) updateSubtaskTestContent(db, row.id, await Bun.file(testPath).text());
  }
}

await writeDevelopmentPlan(db, `${childWorktree.path}/TASK_STATUS.md`);
const context = loadPromptContext(db, childTaskId, childWorktree.path);
if (!context) fail("child-prompt-context-failed");
const child = spawnJules({ prompt: renderPrompt(context), cwd: childWorktree.path, claudeBin: "claude" });

const envelopeTimeout = authorization.envelope.spend.max_runtime_ms;
const timeoutMs = timeoutOverride === null
  ? envelopeTimeout
  : Math.min(envelopeTimeout, Math.max(0, timeoutOverride * 60_000));
const deadline = Date.now() + timeoutMs;
let outcome: "success" | "failed" | "timeout" | "died" = "died";

while (Date.now() <= deadline) {
  const task = getTask(db, childTaskId);
  if (task.isOk() && task.value.status === "completed") {
    outcome = "success";
    break;
  }
  if (task.isOk() && task.value.status === "failed") {
    outcome = "failed";
    break;
  }
  try {
    process.kill(child.pid, 0);
  } catch {
    outcome = "died";
    break;
  }
  await Bun.sleep(1000);
}
if (Date.now() > deadline && outcome === "died") outcome = "timeout";
if (outcome === "success") await waitForJulesExit(child.pid, 120_000);
await killJules(child.pid);

if (outcome !== "success") {
  console.error(JSON.stringify({
    status: outcome,
    enforcement: "advisory",
    child_task_id: childTaskId,
    child_worktree: childWorktree.path,
    manifest: authorization.manifest,
  }, null, 2));
  process.exit(1);
}

const advancement = verifyBranchAdvanced(repoRoot, base.stdout, childWorktree.branch);
if (!advancement.advanced) fail("child-completed-without-branch-advance");
const merge = mergeWorktreeInto(childWorktree, parentWorktree);
if (merge.isErr() || !merge.value.merged) {
  fail("child-merge-failed", merge.isErr() ? merge.error : merge.value.output);
}
const cleanup = cleanupWorktree(childWorktree, true);

console.log(JSON.stringify({
  status: "merged-into-parent",
  enforcement: "advisory",
  parent_task_id: parentTaskId,
  child_task_id: childTaskId,
  manifest: authorization.manifest,
  cleanup: cleanup.isOk() ? "complete" : cleanup.error,
}, null, 2));
