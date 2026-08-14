#!/usr/bin/env bun
/**
 * Multi-task orchestrator: dispatches multiple tasks in dependency-ordered waves.
 *
 * Usage:
 *   bun subagent/orchestrator-commands/orchestrate.ts --input request.json \
 *     [--auto-merge] [--model claude-sonnet-4-6] [--max-concurrent 3] \
 *     [--base-branch main] [--fail-fast]
 *
 *   # stdin still works:
 *   echo '{ "tasks": [...] }' | bun subagent/orchestrator-commands/orchestrate.ts \
 *     [--auto-merge] [--model claude-sonnet-4-6] [--max-concurrent 3] \
 *     [--base-branch main] [--fail-fast]
 *
 * Reads an OrchestrateRequest from stdin, dispatches tasks respecting
 * dependency ordering, monitors completion, and optionally auto-merges.
 *
 * Exit codes:
 *   0 = all tasks completed successfully
 *   1 = one or more tasks failed
 *   2 = infrastructure error
 */

import { type } from "arktype";
import { OrchestrateRequest, TaskRequest } from "../schema";
import type { TaskId, TaskReport } from "../schema";
import { createDb } from "../db";
import { writeConfig } from "../config";
import { insertTask, buildTaskReport, getSubtasks, getTask, updateSubtaskTestContent } from "../repository";
import { writeDevelopmentPlan } from "../generate-plan";
import { provisionWorktree, mergeWorktree, cleanupWorktree, resolveInsideWorktree, verifyBranchAdvanced, type WorktreeInfo } from "../worktree";
import { loadPromptContext, renderPrompt } from "../render-prompt";
import { spawnJules, killJules, isJulesAlive, waitForJulesExit } from "../spawn-jules";
import { computeWaves } from "../compute-waves";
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
const failFast = args.includes("--fail-fast");
const maxConcurrent = parseInt(getArg("max-concurrent") ?? "3", 10);
const timeoutMin = parseFloat(getArg("timeout-min") ?? "30");

// ─── Structured logging (stderr) ─────────────────────────────────────────────

function log(phase: string, data: Record<string, unknown>) {
  console.error(JSON.stringify({ phase, ts: new Date().toISOString(), ...data }));
}

// ─── Types ───────────────────────────────────────────────────────────────────

interface ActiveTask {
  taskId: TaskId;
  file: string;
  pid: number;
  worktree: WorktreeInfo;
  sentinelPath: string;
  deadline: number;
}

interface TaskOutcome {
  file: string;
  taskId: string;
  outcome: "success" | "failed" | "error" | "merge-failed";
  report: TaskReport | null;
}

// ─── Parse input ─────────────────────────────────────────────────────────────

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

const validated = OrchestrateRequest(parsed);
if (validated instanceof type.errors) {
  log("error", { message: "Validation failed", details: validated.summary });
  process.exit(2);
}

// ─── Build dependency graph and compute waves ────────────────────────────────

type OrchestrateEntry = OrchestrateRequest["tasks"][number];

let waves: OrchestrateEntry[][];
try {
  // computeWaves only regroups the entries it is given, so the elements are
  // still the validated request entries.
  waves = computeWaves(validated.tasks) as OrchestrateEntry[][];
} catch (e) {
  log("error", { message: String(e) });
  process.exit(2);
}
log("waves-computed", {
  total_tasks: validated.tasks.length,
  wave_count: waves.length,
  waves: waves.map((w, i) => ({ wave: i, tasks: w.map((e) => e.task.file) })),
});

// Every worktree branches from baseBranch, so a dependent task only sees its
// dependency's output if that output was merged back first.
if (!autoMerge && validated.tasks.some((t) => t.depends_on_tasks?.length)) {
  log("warning", {
    message:
      "depends_on_tasks without --auto-merge only orders execution: dependent tasks branch from " +
      baseBranch + " and will NOT see their dependencies' unmerged output",
  });
}

// ─── Dispatch a single task ──────────────────────────────────────────────────

const db = createDb();

async function dispatchOne(entry: OrchestrateEntry): Promise<ActiveTask | null> {
  const taskReq = entry.task;

  // Insert into DB
  const taskResult = insertTask(db, taskReq);
  if (taskResult.isErr()) {
    log("error", { message: taskResult.error, file: taskReq.file });
    return null;
  }

  const taskId = taskResult.value;
  log("task-created", { task_id: taskId, file: taskReq.file });

  // Provision worktree
  const worktreeResult = provisionWorktree(taskId, baseBranch);
  if (worktreeResult.isErr()) {
    log("error", { message: worktreeResult.error, file: taskReq.file });
    return null;
  }

  const worktree = worktreeResult.value;
  log("worktree-provisioned", { path: worktree.path, file: taskReq.file });

  // Write sentinel and config
  await Bun.write(`${worktree.path}/.task-id`, taskId);
  await writeConfig(worktree.path, worktree.repoRoot);

  // Strip project-wide instructions so Jules only sees task-specific context,
  // then install the executor permission settings
  await Bun.$`rm -f ${worktree.path}/CLAUDE.md`.quiet();
  await Bun.$`rm -rf ${worktree.path}/.claude`.quiet();
  const settingsTemplate = Bun.file(`${worktree.repoRoot}/subagent/templates/executor.settings.json`);
  if (await settingsTemplate.exists()) {
    await Bun.write(`${worktree.path}/.claude/settings.json`, await settingsTemplate.text());
  }

  // Write test files into the worktree (TDD). If a test file was
  // pre-committed, backfill its content into the DB so the pre-commit hook
  // can verify the subagent never modifies it.
  for (const [i, subtask] of taskReq.subtasks.entries()) {
    const pathResult = resolveInsideWorktree(worktree.path, subtask.test_suite);
    if (pathResult.isErr()) {
      log("error", { message: pathResult.error, file: taskReq.file, subtask: subtask.name });
      return null;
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

  // Generate development plan
  await writeDevelopmentPlan(db, `${worktree.path}/TASK_STATUS.md`);

  // Render prompt
  const ctx = loadPromptContext(db, taskId, worktree.path);
  if (!ctx) {
    log("error", { message: "Failed to load prompt context", file: taskReq.file });
    return null;
  }

  const prompt = renderPrompt(ctx);

  // Spawn Jules
  const extraArgs: string[] = [];
  if (model) extraArgs.push("--model", model);

  const jules = spawnJules({
    prompt,
    cwd: worktree.path,
    claudeBin,
    extraArgs,
  });

  log("jules-spawned", { pid: jules.pid, file: taskReq.file });

  return {
    taskId,
    file: taskReq.file,
    pid: jules.pid,
    worktree,
    sentinelPath: `${worktree.path}/.task-failed`,
    deadline: Date.now() + timeoutMin * 60_000,
  };
}

// ─── Check task completion ───────────────────────────────────────────────────

async function checkTaskCompletion(
  task: ActiveTask,
): Promise<"success" | "failed" | "died" | "timeout" | null> {
  // Check sentinel file
  if (await Bun.file(task.sentinelPath).exists()) return "failed";

  // The DB is authoritative: the report file lives in the worktree, where the
  // subagent could fabricate it.
  const row = getTask(db, task.taskId);
  if (row.isOk()) {
    if (row.value.status === "completed") return "success";
    if (row.value.status === "failed") return "failed";
  }

  // Check if process died
  if (!isJulesAlive(task.pid)) return "died";

  // Wall-clock cap
  if (Date.now() > task.deadline) return "timeout";

  return null;
}

// ─── Finalize a completed task ───────────────────────────────────────────────

async function finalizeTask(
  task: ActiveTask,
  outcome: "success" | "failed" | "error",
): Promise<TaskOutcome> {
  if (outcome === "success") {
    await waitForJulesExit(task.pid, 120_000);
  }
  await killJules(task.pid);

  const report = buildTaskReport(db, task.taskId);
  let taskReport: TaskReport | null = null;
  let finalOutcome: TaskOutcome["outcome"] = outcome;

  if (report.isOk()) {
    taskReport = report.value;
    await writeDevelopmentPlan(db, `${task.worktree.path}/TASK_STATUS.md`);

    if (outcome === "success" && autoMerge) {
      const advancement = verifyBranchAdvanced(task.worktree.repoRoot, baseBranch, task.worktree.branch);

      if (!advancement.advanced) {
        // DB says completed but the branch never moved: commit-msg likely
        // rejected the commit after record-attempt (pre-commit) had already
        // marked it done. Do not merge or clean up — preserve for triage.
        finalOutcome = "error";
        log("completion-state-lie", {
          file: task.file,
          task_id: task.taskId,
          branch: task.worktree.branch,
          base: baseBranch,
          ahead: advancement.ahead,
        });
      } else {
        log("merging", { file: task.file, branch: task.worktree.branch });
        const mergeResult = mergeWorktree(task.worktree, baseBranch);

        if (mergeResult.isOk() && mergeResult.value.merged) {
          log("merged", { file: task.file });
          const cleanup = cleanupWorktree(task.worktree, deleteBranch);
          if (cleanup.isOk()) {
            log("cleaned-up", { file: task.file });
          }
        } else {
          // Conflicts or merge error: the work is NOT integrated — do not
          // report success. Worktree and branch are kept for inspection.
          finalOutcome = "merge-failed";
          log("merge-failed", {
            file: task.file,
            branch: task.worktree.branch,
            message: mergeResult.isOk()
              ? "Merge conflicts — aborted; manual resolution required"
              : mergeResult.error,
          });
        }
      }
    }
  }

  return { file: task.file, taskId: task.taskId, outcome: finalOutcome, report: taskReport };
}

// ─── Execute waves ───────────────────────────────────────────────────────────

const allOutcomes: TaskOutcome[] = [];
let anyFailed = false;

for (let waveIdx = 0; waveIdx < waves.length; waveIdx++) {
  if (failFast && anyFailed) {
    log("skipping-wave", { wave: waveIdx, reason: "fail-fast" });
    for (const entry of waves[waveIdx]!) {
      allOutcomes.push({
        file: entry.task.file,
        taskId: "",
        outcome: "error",
        report: null,
      });
    }
    continue;
  }

  const wave = waves[waveIdx]!;
  log("wave-start", { wave: waveIdx, task_count: wave.length });

  // Dispatch tasks in this wave, respecting max_concurrent
  const activeTasks: ActiveTask[] = [];
  const pending = [...wave];

  // Initial batch
  while (pending.length > 0 && activeTasks.length < maxConcurrent) {
    const entry = pending.shift()!;
    const active = await dispatchOne(entry);
    if (active) {
      activeTasks.push(active);
    } else {
      allOutcomes.push({
        file: entry.task.file,
        taskId: "",
        outcome: "error",
        report: null,
      });
      anyFailed = true;
      if (failFast) break;
    }
  }

  // Poll until all tasks in this wave are done
  while (activeTasks.length > 0) {
    await Bun.sleep(3000);

    for (let i = activeTasks.length - 1; i >= 0; i--) {
      const task = activeTasks[i]!;
      const status = await checkTaskCompletion(task);

      if (status === null) continue;

      // Task finished
      activeTasks.splice(i, 1);

      if (status === "timeout") {
        log("timeout", { file: task.file, timeout_min: timeoutMin });
      }
      const preMergeOutcome =
        status === "died" || status === "timeout" ? "error" as const : status;
      const result = await finalizeTask(task, preMergeOutcome);
      allOutcomes.push(result);
      const outcome = result.outcome;
      log("task-finished", { file: task.file, outcome });

      if (outcome !== "success") {
        anyFailed = true;
        if (failFast) {
          // Kill remaining tasks
          for (const remaining of activeTasks) {
            await killJules(remaining.pid);
            allOutcomes.push({
              file: remaining.file,
              taskId: remaining.taskId,
              outcome: "error",
              report: null,
            });
          }
          activeTasks.length = 0;
          pending.length = 0;
          break;
        }
      }

      // Dispatch next pending task if under concurrency limit
      if (pending.length > 0 && activeTasks.length < maxConcurrent) {
        const entry = pending.shift()!;
        const active = await dispatchOne(entry);
        if (active) {
          activeTasks.push(active);
        } else {
          allOutcomes.push({
            file: entry.task.file,
            taskId: "",
            outcome: "error",
            report: null,
          });
          anyFailed = true;
        }
      }
    }
  }

  log("wave-complete", { wave: waveIdx });
}

// ─── Final report ────────────────────────────────────────────────────────────

const summary = {
  total_tasks: validated.tasks.length,
  succeeded: allOutcomes.filter((o) => o.outcome === "success").length,
  failed: allOutcomes.filter((o) => o.outcome === "failed").length,
  errors: allOutcomes.filter((o) => o.outcome === "error").length,
  merge_failed: allOutcomes.filter((o) => o.outcome === "merge-failed").length,
  outcomes: allOutcomes,
};

console.log(JSON.stringify(summary, null, 2));
process.exit(anyFailed ? 1 : 0);
