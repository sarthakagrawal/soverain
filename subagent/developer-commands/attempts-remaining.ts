#!/usr/bin/env bun
/**
 * Developer command (called by pre-commit hook):
 * Checks how many attempts remain for the current subtask.
 *
 * Exit codes:
 *   0 = attempts remain (stdout has the count)
 *   1 = error
 *   2 = no attempts remain — task should force-exit
 *
 * Usage: bun subagent/developer-commands/attempts-remaining.ts --task-id <id>
 */
import type { TaskId, SubtaskId } from "../schema";
import { createDb } from "../db";
import { getCurrentSubtask, countAttemptsForSubtask } from "../repository";

const taskId = process.argv[process.argv.indexOf("--task-id") + 1] as TaskId;
if (!taskId) {
  console.error(JSON.stringify({ error: "Missing --task-id" }));
  process.exit(1);
}

const db = createDb();

const subtaskResult = getCurrentSubtask(db, taskId);
if (subtaskResult.isErr()) {
  console.error(JSON.stringify({ error: subtaskResult.error }));
  process.exit(1);
}

const subtask = subtaskResult.value;
const used = countAttemptsForSubtask(db, subtask.id as SubtaskId);
const remaining = Math.max(0, 3 - used);

console.log(
  JSON.stringify({
    subtask: subtask.name,
    subtask_order: subtask.order,
    attempts_used: used,
    attempts_remaining: remaining,
  }),
);

if (remaining === 0) {
  process.exit(2);
}
