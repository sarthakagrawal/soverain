#!/usr/bin/env bun
/**
 * Orchestrator command: finalize a task and get the full report.
 *
 * Usage: echo '{"task_id": "..."}' | bun subagent/orchestrator-commands/finalize-task.ts
 *    or: bun subagent/orchestrator-commands/finalize-task.ts --task-id <id>
 */
import type { TaskId } from "../schema";
import { createDb } from "../db";
import { buildTaskReport } from "../repository";
import { writeDevelopmentPlan } from "../generate-plan";

let taskId: TaskId;

if (process.argv.includes("--task-id")) {
  taskId = process.argv[process.argv.indexOf("--task-id") + 1] as TaskId;
} else {
  const input = await Bun.stdin.text();
  try {
    const parsed = JSON.parse(input);
    taskId = parsed.task_id as TaskId;
  } catch {
    console.error(JSON.stringify({ error: "Provide --task-id or JSON stdin with task_id" }));
    process.exit(1);
  }
}

const db = createDb();
const result = buildTaskReport(db, taskId);

if (result.isErr()) {
  console.error(JSON.stringify({ error: result.error }));
  process.exit(1);
}

// Regenerate TASK_STATUS.md
await writeDevelopmentPlan(db, "TASK_STATUS.md");

console.log(JSON.stringify(result.value, null, 2));
