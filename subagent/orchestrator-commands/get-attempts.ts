#!/usr/bin/env bun
/**
 * Orchestrator command: review all attempts for a task.
 *
 * Usage: bun subagent/orchestrator-commands/get-attempts.ts --task-id <id>
 */
import type { TaskId } from "../schema";
import { createDb } from "../db";
import { getAttemptsForTask, getSubtasks } from "../repository";

const taskId = process.argv[process.argv.indexOf("--task-id") + 1] as TaskId;
if (!taskId) {
  console.error(JSON.stringify({ error: "Missing --task-id" }));
  process.exit(1);
}

const db = createDb();
const subtasks = getSubtasks(db, taskId);
const attempts = getAttemptsForTask(db, taskId);

// Group attempts by subtask for readability
const subtaskNameMap = new Map(subtasks.map((s) => [s.id, s.name]));

const grouped = attempts.map((a) => ({
  subtask: subtaskNameMap.get(a.subtask_id) ?? a.subtask_id,
  attempt_number: a.attempt_number,
  passing_tests: a.passing_tests,
  total_tests: a.total_tests,
  subagent_comments: a.subagent_comments,
  assigner_feedback: a.assigner_feedback,
  attempted_at: a.attempted_at,
}));

console.log(JSON.stringify(grouped, null, 2));
