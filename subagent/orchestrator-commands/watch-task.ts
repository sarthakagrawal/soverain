#!/usr/bin/env bun
/**
 * Orchestrator command: watch a worktree for task completion or failure,
 * then kill the subagent process.
 *
 * The orchestrator runs this AFTER spawning the subagent. It blocks until
 * either .task-failed or .task-report.json appears, then sends SIGTERM
 * to the subagent PID.
 *
 * Usage:
 *   bun subagent/orchestrator-commands/watch-task.ts \
 *     --worktree-path /path/to/worktree \
 *     --pid 12345
 *
 * Exit codes:
 *   0 = task completed successfully (all subtasks passed)
 *   1 = task failed (3rd attempt on a subtask failed)
 *   2 = error (bad args, missing files, etc.)
 */
import { watch } from "fs";
import type { TaskId } from "../schema";
import { createDb } from "../db";
import { buildTaskReport, getTask } from "../repository";

const args = process.argv;
const worktreePath = args[args.indexOf("--worktree-path") + 1];
const pidStr = args[args.indexOf("--pid") + 1];
const timeoutIdx = args.indexOf("--timeout-min");
const timeoutMin = timeoutIdx !== -1 ? parseFloat(args[timeoutIdx + 1] ?? "30") : 30;

if (!worktreePath || !pidStr) {
  console.error(
    JSON.stringify({ error: "Missing --worktree-path or --pid" }),
  );
  process.exit(2);
}

const subagentPid = parseInt(pidStr, 10);
const sentinelPath = `${worktreePath}/.task-failed`;
const reportPath = `${worktreePath}/.task-report.json`;
const taskIdPath = `${worktreePath}/.task-id`;

// Read task ID
const taskIdFile = Bun.file(taskIdPath);
if (!(await taskIdFile.exists())) {
  console.error(JSON.stringify({ error: `No .task-id found at ${taskIdPath}` }));
  process.exit(2);
}
const taskId = (await taskIdFile.text()).trim() as TaskId;
const watchDb = createDb();

function killSubagent(signal: NodeJS.Signals = "SIGTERM"): boolean {
  try {
    process.kill(subagentPid, signal);
    return true;
  } catch {
    // Process already dead
    return false;
  }
}

async function checkAndResolve(): Promise<"success" | "failed" | null> {
  const failedExists = await Bun.file(sentinelPath).exists();
  if (failedExists) return "failed";

  // The DB is authoritative: the report file lives in the worktree, where the
  // subagent could fabricate it.
  const task = getTask(watchDb, taskId);
  if (task.isOk()) {
    if (task.value.status === "completed") return "success";
    if (task.value.status === "failed") return "failed";
  }

  return null;
}

// Wall-clock cap: kill the subagent and exit if the task never completes
setTimeout(() => {
  console.error(JSON.stringify({ error: "timeout", timeout_min: timeoutMin }));
  killSubagent();
  process.exit(1);
}, timeoutMin * 60_000);

// Check immediately in case the task already finished
const immediate = await checkAndResolve();
if (immediate) {
  killSubagent();
  const db = createDb();
  const report = buildTaskReport(db, taskId);
  if (report.isOk()) {
    console.log(JSON.stringify(report.value, null, 2));
  }
  process.exit(immediate === "success" ? 0 : 1);
}

// Watch the worktree directory for sentinel/report files
const watcher = watch(worktreePath, async (_event, filename) => {
  if (filename !== ".task-failed" && filename !== ".task-report.json") return;

  const result = await checkAndResolve();
  if (!result) return;

  watcher.close();
  killSubagent();

  const db = createDb();
  const report = buildTaskReport(db, taskId);
  if (report.isOk()) {
    console.log(JSON.stringify(report.value, null, 2));
  }

  process.exit(result === "success" ? 0 : 1);
});

// Also poll every 5s as a fallback (fs.watch can miss events)
const poll = setInterval(async () => {
  const result = await checkAndResolve();
  if (!result) return;

  clearInterval(poll);
  watcher.close();
  killSubagent();

  const db = createDb();
  const report = buildTaskReport(db, taskId);
  if (report.isOk()) {
    console.log(JSON.stringify(report.value, null, 2));
  }

  process.exit(result === "success" ? 0 : 1);
}, 5000);

// If the subagent process dies on its own, also finalize
const pidCheck = setInterval(() => {
  try {
    // signal 0 just checks if process exists
    process.kill(subagentPid, 0);
  } catch {
    // Process is gone
    clearInterval(pidCheck);
    clearInterval(poll);
    watcher.close();

    const db = createDb();
    const report = buildTaskReport(db, taskId);
    if (report.isOk()) {
      console.log(JSON.stringify(report.value, null, 2));
      process.exit(report.value.succeeded ? 0 : 1);
    }
    process.exit(2);
  }
}, 3000);
