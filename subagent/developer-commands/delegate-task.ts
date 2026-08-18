#!/usr/bin/env bun
/**
 * Opt-in recursive dispatch. The parent task may only delegate authority it
 * already has, and every child reservation is recorded before the process is
 * spawned.
 *
 * Usage:
 *   bun subagent/developer-commands/delegate-task.ts --input .task-delegation.json
 */
import { type } from "arktype";
import { basename, dirname, resolve, sep } from "node:path";
import { unlinkSync } from "node:fs";
import { TaskRequest, type TaskId } from "../schema";
import { ExecutionEnvelope, authorizeDelegation, envelopeContainsPath } from "../delegation";
import { createDb } from "../db";
import { resolveAuthoritativeDelegationSettings, resolveRepoRoot, writeConfig } from "../config";
import {
  buildTaskReport,
  getDelegatedTaskEnvelopes,
  getSubtasks,
  getTask,
  insertTask,
  updateSubtaskTestContent,
} from "../repository";
import { writeDevelopmentPlan } from "../generate-plan";
import {
  cleanupWorktree,
  mergeWorktreeInto,
  provisionWorktree,
  resolveInsideWorktree,
  verifyBranchAdvanced,
} from "../worktree";
import { loadPromptContext, renderPrompt } from "../render-prompt";
import { isJulesAlive, killJules, spawnJules, waitForJulesExit } from "../spawn-jules";

function fail(message: string, details?: unknown): never {
  console.error(JSON.stringify({ outcome: "error", message, details }));
  process.exit(2);
}

function git(args: string[], cwd: string): string {
  const process = Bun.spawnSync(["git", ...args], { cwd });
  const stdout = new TextDecoder().decode(process.stdout).trim();
  const stderr = new TextDecoder().decode(process.stderr).trim();
  if (process.exitCode !== 0) fail(`git ${args[0]} failed`, stderr);
  return stdout;
}

const inputIndex = process.argv.indexOf("--input");
const inputName = inputIndex === -1 ? null : process.argv[inputIndex + 1] ?? null;
if (!inputName) fail("Missing --input <request.json>");

const parentWorktree = process.cwd();
const inputPath = resolve(parentWorktree, inputName);
const insideParent = inputPath === parentWorktree || inputPath.startsWith(parentWorktree + sep);
const isTransientRequest = insideParent && dirname(inputPath) === parentWorktree && basename(inputPath) === ".task-delegation.json";

let parsed: unknown;
try {
  parsed = JSON.parse(await Bun.file(inputPath).text());
} catch (error) {
  fail("Delegation request is not valid JSON", error instanceof Error ? error.message : error);
}

// The documented request file is disposable harness state. Refuse to erase a
// tracked file; otherwise remove it before checking/merging the parent tree.
if (isTransientRequest) {
  const tracked = Bun.spawnSync(["git", "ls-files", "--error-unmatch", inputPath], { cwd: parentWorktree });
  if (tracked.exitCode === 0) fail(".task-delegation.json is tracked and will not be removed");
  unlinkSync(inputPath);
}

const validated = TaskRequest(parsed);
if (validated instanceof type.errors) fail("Delegation request failed validation", validated.summary);
if (!validated.execution_envelope) fail("Child request must include execution_envelope");

const settings = resolveAuthoritativeDelegationSettings(parentWorktree);
if (settings.mode !== "narrowing-only") fail("Recursive delegation is disabled by the repository setting");

const taskIdFile = Bun.file(`${parentWorktree}/.task-id`);
if (!(await taskIdFile.exists())) fail("Current worktree has no parent .task-id");
const parentTaskId = (await taskIdFile.text()).trim() as TaskId;
const repoRoot = resolveRepoRoot(parentWorktree);
const db = createDb();
const parentResult = getTask(db, parentTaskId);
if (parentResult.isErr()) fail(parentResult.error);
if (!parentResult.value.execution_envelope) fail("Parent task has no execution envelope");

const parsedParentEnvelope = ExecutionEnvelope(JSON.parse(parentResult.value.execution_envelope));
if (parsedParentEnvelope instanceof type.errors) fail("Parent execution envelope is invalid", parsedParentEnvelope.summary);

const parentStatus = git(["status", "--porcelain"], parentWorktree);
if (parentStatus !== "") fail("Parent worktree must be clean before delegating", parentStatus);
const parentBranch = git(["rev-parse", "--abbrev-ref", "HEAD"], parentWorktree);
if (parentBranch === "HEAD") fail("Parent worktree is detached");

const childEnvelope = validated.execution_envelope;
if (!envelopeContainsPath(childEnvelope, "write", validated.file)) {
  fail("Child output file is outside the child write scope", validated.file);
}
for (const subtask of validated.subtasks) {
  if (!childEnvelope.responsibilities.includes(subtask.name)) {
    fail("Every child subtask name must be an assigned responsibility", subtask.name);
  }
  if (!envelopeContainsPath(childEnvelope, "read", subtask.test_suite)) {
    fail("Child test suite is outside the child read scope", subtask.test_suite);
  }
}

const childTaskId = crypto.randomUUID() as TaskId;
let authorization: ReturnType<typeof authorizeDelegation>;
let inserted: ReturnType<typeof insertTask> | undefined;

// BEGIN IMMEDIATE serializes competing admissions so two children cannot both
// spend the same remaining child-count or spend reservation.
db.run("BEGIN IMMEDIATE");
try {
  authorization = authorizeDelegation({
    parent_task_id: parentTaskId,
    child_task_id: childTaskId,
    parent: parsedParentEnvelope,
    child: childEnvelope,
    settings,
    existing_reservations: getDelegatedTaskEnvelopes(db, parentTaskId),
  });
  if (!authorization.ok) {
    db.run("ROLLBACK");
    fail("Delegation would widen the parent envelope", authorization.issues);
  }
  inserted = insertTask(db, validated, {
    id: childTaskId,
    parentTaskId,
    delegationManifest: authorization.manifest,
  });
  if (inserted.isErr()) throw new Error(inserted.error);
  db.run("COMMIT");
} catch (error) {
  try { db.run("ROLLBACK"); } catch { /* already rolled back */ }
  fail("Failed to reserve delegated task", error instanceof Error ? error.message : error);
}

const authorizationManifest = authorization!.ok ? authorization!.manifest : fail("Delegation was not authorized");
const worktreeResult = provisionWorktree(childTaskId, parentBranch, repoRoot);
if (worktreeResult.isErr()) fail(worktreeResult.error);
const childWorktree = worktreeResult.value;

await Bun.write(`${childWorktree.path}/.task-id`, childTaskId);
await writeConfig(childWorktree.path, childWorktree.repoRoot);
await Bun.$`rm -f ${childWorktree.path}/CLAUDE.md`.quiet();
await Bun.$`rm -rf ${childWorktree.path}/.claude`.quiet();
const settingsTemplate = Bun.file(`${childWorktree.repoRoot}/subagent/templates/executor.settings.json`);
if (await settingsTemplate.exists()) {
  await Bun.write(`${childWorktree.path}/.claude/settings.json`, await settingsTemplate.text());
}

for (const [index, subtask] of validated.subtasks.entries()) {
  const resolved = resolveInsideWorktree(childWorktree.path, subtask.test_suite);
  if (resolved.isErr()) fail(resolved.error);
  const testFile = Bun.file(resolved.value);
  if (!(await testFile.exists()) && subtask.test_content) {
    await Bun.$`mkdir -p ${dirname(resolved.value)}`.quiet();
    await Bun.write(resolved.value, subtask.test_content);
  } else if (await testFile.exists() && !subtask.test_content) {
    const row = getSubtasks(db, childTaskId)[index];
    if (row) updateSubtaskTestContent(db, row.id, await testFile.text());
  }
}

await writeDevelopmentPlan(db, `${childWorktree.path}/TASK_STATUS.md`);
const context = loadPromptContext(db, childTaskId, childWorktree.path);
if (!context) fail("Failed to construct delegated prompt");
const child = spawnJules({ prompt: renderPrompt(context), cwd: childWorktree.path });
const deadline = Date.now() + childEnvelope.spend.max_runtime_ms;
let outcome: "success" | "failed" | "died" | "timeout" | null = null;

while (outcome === null) {
  const task = getTask(db, childTaskId);
  if (task.isOk() && task.value.status === "completed") outcome = "success";
  else if (task.isOk() && task.value.status === "failed") outcome = "failed";
  else if (!isJulesAlive(child.pid)) outcome = "died";
  else if (Date.now() >= deadline) outcome = "timeout";
  else await Bun.sleep(1000);
}

if (outcome === "success") await waitForJulesExit(child.pid, 120_000);
await killJules(child.pid);

if (outcome !== "success") {
  fail("Delegated task did not complete; its worktree was preserved", {
    outcome,
    task_id: childTaskId,
    worktree: childWorktree.path,
    manifest: authorizationManifest,
  });
}

const advanced = verifyBranchAdvanced(childWorktree.repoRoot, parentBranch, childWorktree.branch);
if (!advanced.advanced) {
  fail("completion-state-lie: delegated task completed in the DB without a commit", {
    task_id: childTaskId,
    worktree: childWorktree.path,
  });
}

const merged = mergeWorktreeInto(childWorktree, parentWorktree);
if (merged.isErr() || !merged.value.merged) {
  fail("Delegated task could not be merged; its worktree was preserved", merged.isErr() ? merged.error : merged.value);
}

const report = buildTaskReport(db, childTaskId);
const cleanup = cleanupWorktree(childWorktree, true);
console.log(JSON.stringify({
  outcome: "success",
  enforcement: "advisory",
  parent_task_id: parentTaskId,
  child_task_id: childTaskId,
  manifest: authorizationManifest,
  report: report.isOk() ? report.value : null,
  cleanup: cleanup.isOk() ? "complete" : cleanup.error,
}, null, 2));
