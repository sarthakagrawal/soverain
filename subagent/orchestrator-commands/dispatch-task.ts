#!/usr/bin/env bun
/**
 * Orchestrator command: full task dispatch pipeline.
 *
 * This is the single entry point for sending a task to a Jules subagent.
 * It chains the entire lifecycle:
 *
 *   1. Create task in DB (from stdin JSON)
 *   2. Provision a git worktree
 *   3. Render the Jules prompt
 *   4. Spawn Jules in the worktree
 *   5. Watch for completion/failure
 *   6. Finalize and report
 *
 * Usage:
 *   bun subagent/orchestrator-commands/dispatch-task.ts --input request.json \
 *     [--base-branch main] [--claude-bin claude] [--model claude-sonnet-4-6] \
 *     [--auto-merge] [--delete-branch]
 *
 *   # stdin still works:
 *   echo '{ TaskRequest JSON }' | bun subagent/orchestrator-commands/dispatch-task.ts \
 *     [--base-branch main] [--claude-bin claude] [--model claude-sonnet-4-6] \
 *     [--auto-merge] [--delete-branch]
 *
 * Exit codes:
 *   0 = task completed successfully
 *   1 = task failed (subtask exhausted attempts)
 *   2 = infrastructure error
 */
import { type } from "arktype";
import type { TaskId } from "../schema";
import { TaskRequest } from "../schema";
import { createDb } from "../db";
import { writeConfig } from "../config";
import { insertTask, buildTaskReport, getSubtasks, getTask, updateSubtaskTestContent } from "../repository";
import { writeDevelopmentPlan } from "../generate-plan";
import { provisionWorktree, mergeWorktree, cleanupWorktree, resolveInsideWorktree, verifyBranchAdvanced } from "../worktree";
import { loadPromptContext, renderPrompt } from "../render-prompt";
import { spawnJules, killJules, waitForJulesExit } from "../spawn-jules";
import { watch } from "fs";
import { dirname } from "node:path";

// ─── Parse args ──────────────────────────────────────────────────────────────

const args = process.argv;

function getArg(name: string): string | null {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] ?? null : null;
}

const inputFile = getArg("input");
const baseBranch = getArg("base-branch") ?? "main";
const claudeBin = getArg("claude-bin") ?? "claude";
const model = getArg("model");
const autoMerge = args.includes("--auto-merge");
const deleteBranch = args.includes("--delete-branch");
const timeoutMin = parseFloat(getArg("timeout-min") ?? "30");

// ─── Step 1: Parse and create task ───────────────────────────────────────────

function log(phase: string, data: Record<string, unknown>) {
  console.error(JSON.stringify({ phase, ...data }));
}

const input = inputFile
  ? await Bun.file(inputFile).text()
  : await Bun.stdin.text();
let parsed: unknown;
try {
  parsed = JSON.parse(input);
} catch {
  log("error", { message: "Invalid JSON on stdin" });
  process.exit(2);
}

const validated = TaskRequest(parsed);
if (validated instanceof type.errors) {
  log("error", { message: "Validation failed", details: validated.summary });
  process.exit(2);
}

const db = createDb();
const taskResult = insertTask(db, validated);

if (taskResult.isErr()) {
  log("error", { message: taskResult.error });
  process.exit(2);
}

const taskId = taskResult.value;
log("task-created", { task_id: taskId, subtask_count: validated.subtasks.length });

// ─── Step 2: Provision worktree ──────────────────────────────────────────────

const worktreeResult = provisionWorktree(taskId, baseBranch);

if (worktreeResult.isErr()) {
  log("error", { message: worktreeResult.error, phase: "provision-worktree" });
  process.exit(2);
}

const worktree = worktreeResult.value;
log("worktree-provisioned", {
  path: worktree.path,
  branch: worktree.branch,
});

// Write .task-id into the worktree
await Bun.write(`${worktree.path}/.task-id`, taskId);

// Write config pointing to the main repo's DB (shared across worktrees)
await writeConfig(worktree.path, worktree.repoRoot);

// Strip project-wide instructions so Jules only sees task-specific context,
// then install the executor permission settings
await Bun.$`rm -f ${worktree.path}/CLAUDE.md`.quiet();
await Bun.$`rm -rf ${worktree.path}/.claude`.quiet();
const settingsTemplate = Bun.file(`${worktree.repoRoot}/subagent/templates/executor.settings.json`);
if (await settingsTemplate.exists()) {
  await Bun.write(`${worktree.path}/.claude/settings.json`, await settingsTemplate.text());
}

// Write test files into the worktree before spawning Jules (TDD).
// If a test file was pre-committed, backfill its content into the DB so the
// pre-commit hook can verify the subagent never modifies it.
for (const [i, subtask] of validated.subtasks.entries()) {
  const pathResult = resolveInsideWorktree(worktree.path, subtask.test_suite);
  if (pathResult.isErr()) {
    log("error", { message: pathResult.error, subtask: subtask.name });
    process.exit(2);
  }
  const testPath = pathResult.value;
  const exists = await Bun.file(testPath).exists();
  if (!exists && subtask.test_content) {
    const parentDir = dirname(testPath);
    await Bun.$`mkdir -p ${parentDir}`;
    await Bun.write(testPath, subtask.test_content);
  } else if (exists && !subtask.test_content) {
    const subtaskRow = getSubtasks(db, taskId)[i];
    if (subtaskRow) {
      updateSubtaskTestContent(db, subtaskRow.id, await Bun.file(testPath).text());
    }
  }
}

// Generate initial TASK_STATUS.md in worktree
await writeDevelopmentPlan(db, `${worktree.path}/TASK_STATUS.md`);

// ─── Step 3: Render prompt ───────────────────────────────────────────────────

const ctx = loadPromptContext(db, taskId, worktree.path);
if (!ctx) {
  log("error", { message: "Failed to load prompt context" });
  process.exit(2);
}

const prompt = renderPrompt(ctx);
log("prompt-rendered", { prompt_length: prompt.length });

// ─── Step 4: Spawn Jules ─────────────────────────────────────────────────────

const extraArgs: string[] = [];
if (model) extraArgs.push("--model", model);

const jules = spawnJules({
  prompt,
  cwd: worktree.path,
  claudeBin,
  extraArgs,
});

log("jules-spawned", { pid: jules.pid, worktree: worktree.path });

// ─── Step 5: Watch for completion ────────────────────────────────────────────

const sentinelPath = `${worktree.path}/.task-failed`;

async function checkCompletion(): Promise<"success" | "failed" | null> {
  if (await Bun.file(sentinelPath).exists()) return "failed";

  // The DB is authoritative: the report file lives in the worktree, where the
  // subagent could fabricate it.
  const task = getTask(db, taskId);
  if (task.isOk()) {
    if (task.value.status === "completed") return "success";
    if (task.value.status === "failed") return "failed";
  }

  return null;
}

let finalized = false;

async function finalize(outcome: "success" | "failed" | "timeout") {
  if (finalized) return;
  finalized = true;
  clearTimeout(timeoutTimer);
  log("task-finished", { outcome, task_id: taskId });

  // Kill Jules if still running
  if (outcome === "success") {
    await waitForJulesExit(jules.pid, 120_000);
  }
  await killJules(jules.pid);

  // Build final report
  const report = buildTaskReport(db, taskId);
  let finalOutcome: string = outcome;

  if (report.isOk()) {
    // Regenerate plan
    await writeDevelopmentPlan(db, `${worktree.path}/TASK_STATUS.md`);

    if (outcome === "success" && autoMerge) {
      const advancement = verifyBranchAdvanced(worktree.repoRoot, baseBranch, worktree.branch);

      if (!advancement.advanced) {
        // DB says completed but the branch never moved: commit-msg likely
        // rejected the commit after record-attempt (pre-commit) had already
        // marked it done. Do not merge or clean up — preserve for triage.
        finalOutcome = "error";
        log("completion-state-lie", {
          task_id: taskId,
          branch: worktree.branch,
          base: baseBranch,
          ahead: advancement.ahead,
        });
      } else {
        log("merging", { branch: worktree.branch, target: baseBranch });
        const mergeResult = mergeWorktree(worktree, baseBranch);

        if (mergeResult.isOk() && mergeResult.value.merged) {
          log("merged", { branch: worktree.branch });

          const cleanup = cleanupWorktree(worktree, deleteBranch);
          if (cleanup.isOk()) {
            log("cleaned-up", { worktree: worktree.path });
          }
        } else {
          // Conflicts or merge error: the work is NOT integrated — do not
          // report success. Worktree and branch are kept for inspection.
          finalOutcome = "merge-failed";
          log("merge-failed", {
            branch: worktree.branch,
            message: mergeResult.isOk()
              ? "Merge conflicts — aborted; manual resolution required"
              : mergeResult.error,
          });
        }
      }
    }

    // Final output to stdout (not stderr like log)
    console.log(JSON.stringify({
      task_id: taskId,
      outcome: finalOutcome,
      report: report.value,
      worktree_path: worktree.path,
      branch: worktree.branch,
    }, null, 2));
  }

  if (finalOutcome === "error") {
    // completion-state-lie: an infrastructure-level trust failure, not a
    // subtask failure — takes the same triage exit code as other infra errors.
    process.exit(2);
  }
  process.exit(finalOutcome === "success" ? 0 : 1);
}

// Wall-clock cap: a Jules that never commits and never exits must not stall
// the pipeline forever
const timeoutTimer = setTimeout(async () => {
  log("timeout", { task_id: taskId, timeout_min: timeoutMin });
  await finalize("timeout");
}, timeoutMin * 60_000);

// Check immediately
const immediateResult = await checkCompletion();
if (immediateResult) {
  await finalize(immediateResult);
}

// Set up watchers
const watcher = watch(worktree.path, async (_event, filename) => {
  if (filename !== ".task-failed" && filename !== ".task-report.json") return;
  const result = await checkCompletion();
  if (result) {
    watcher.close();
    clearInterval(poll);
    clearInterval(pidCheck);
    await finalize(result);
  }
});

// Poll as fallback
const poll = setInterval(async () => {
  const result = await checkCompletion();
  if (result) {
    watcher.close();
    clearInterval(poll);
    clearInterval(pidCheck);
    await finalize(result);
  }
}, 5000);

// Check if Jules dies unexpectedly
const pidCheck = setInterval(async () => {
  try {
    process.kill(jules.pid, 0);
  } catch {
    // Jules died — check if it completed or crashed
    clearInterval(pidCheck);
    clearInterval(poll);
    watcher.close();

    const result = await checkCompletion();
    if (result) {
      await finalize(result);
    } else {
      // Jules died without completing — treat as error
      log("jules-died", { pid: jules.pid, message: "Process exited without completion" });

      const report = buildTaskReport(db, taskId);
      console.log(JSON.stringify({
        task_id: taskId,
        outcome: "error",
        report: report.isOk() ? report.value : null,
        worktree_path: worktree.path,
        branch: worktree.branch,
        error: "Jules process exited without completing the task",
      }, null, 2));

      process.exit(2);
    }
  }
}, 3000);
