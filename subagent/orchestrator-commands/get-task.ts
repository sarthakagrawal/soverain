#!/usr/bin/env bun
/**
 * Orchestrator command: fetch a task and its current state.
 *
 * Usage: bun subagent/orchestrator-commands/get-task.ts --task-id <id>
 */
import type { TaskId } from "../schema";
import { createDb } from "../db";
import { getTask, getSubtasks } from "../repository";

const taskId = process.argv[process.argv.indexOf("--task-id") + 1] as TaskId;
if (!taskId) {
  console.error(JSON.stringify({ error: "Missing --task-id" }));
  process.exit(1);
}

const db = createDb();
const result = getTask(db, taskId);

if (result.isErr()) {
  console.error(JSON.stringify({ error: result.error }));
  process.exit(1);
}

const subtasks = getSubtasks(db, taskId);

console.log(
  JSON.stringify(
    {
      ...result.value,
      subagent_context: JSON.parse(result.value.subagent_context),
      subtasks: subtasks.map((s) => ({
        id: s.id,
        name: s.name,
        order: s.order,
        status: s.status,
        number_of_tests: s.number_of_tests,
      })),
    },
    null,
    2,
  ),
);
