#!/usr/bin/env bun
/**
 * Orchestrator command: create a task with sub-tasks.
 * Reads JSON from stdin, validates, persists, writes .task-id to worktree.
 *
 * Usage: echo '{ ... }' | bun subagent/orchestrator-commands/create-task.ts [--worktree-path /path]
 */
import { type } from "arktype";
import { TaskRequest } from "../schema";
import { createDb } from "../db";
import { insertTask } from "../repository";
import { writeDevelopmentPlan } from "../generate-plan";

const worktreePath =
  process.argv.includes("--worktree-path")
    ? process.argv[process.argv.indexOf("--worktree-path") + 1]
    : ".";

const input = await Bun.stdin.text();
let parsed: unknown;
try {
  parsed = JSON.parse(input);
} catch {
  console.error(JSON.stringify({ error: "Invalid JSON on stdin" }));
  process.exit(1);
}

const validated = TaskRequest(parsed);
if (validated instanceof type.errors) {
  console.error(
    JSON.stringify({ error: "Validation failed", details: validated.summary }),
  );
  process.exit(1);
}

const db = createDb();
const result = insertTask(db, validated);

if (result.isErr()) {
  console.error(JSON.stringify({ error: result.error }));
  process.exit(1);
}

const taskId = result.value;

// Write .task-id so the pre-commit hook knows which task is active
await Bun.write(`${worktreePath}/.task-id`, taskId);

// Regenerate TASK_STATUS.md
await writeDevelopmentPlan(db, `${worktreePath}/TASK_STATUS.md`);

// Output includes worktree_path so the orchestrator can:
//   1. Watch for .task-failed or .task-report.json to appear
//   2. Kill the subagent PID when the task is done or failed
console.log(
  JSON.stringify({
    task_id: taskId,
    worktree_path: worktreePath,
    sentinel_file: `${worktreePath}/.task-failed`,
    report_file: `${worktreePath}/.task-report.json`,
    subtask_count: validated.subtasks.length,
    subtask_names: validated.subtasks.map((s) => s.name),
  }),
);
