#!/usr/bin/env bun
/**
 * Authorize (but do not itself launch) a recursively delegated task.
 *
 * The parent identity and envelope come from the harness database, never from
 * the requesting agent. A supervising launcher may consume the returned,
 * content-addressed manifest and create the child in a distinct worktree.
 *
 * Usage:
 *   bun subagent/developer-commands/authorize-delegation.ts --input child.json
 *
 * Input:
 *   {
 *     "child_task_id": "optional-stable-id",
 *     "child_envelope": { ...execution envelope... },
 *     "parent_usage": { "tokens": 0, "cost_microusd": 0, "runtime_ms": 0 },
 *     "existing_reservations": [{ ...execution envelope... }]
 *   }
 */
import { type } from "arktype";
import { createDb } from "../db";
import { getTask } from "../repository";
import { resolveDelegationSettings } from "../config";
import {
  ExecutionEnvelope,
  authorizeDelegation,
  type SpendUsage,
} from "../delegation";
import type { TaskId } from "../schema";

const args = process.argv;
const inputIndex = args.indexOf("--input");
const inputPath = inputIndex === -1 ? null : args[inputIndex + 1] ?? null;
const raw = inputPath ? await Bun.file(inputPath).text() : await Bun.stdin.text();

let request: {
  child_task_id?: string;
  child_envelope?: unknown;
  parent_usage?: SpendUsage;
  existing_reservations?: unknown[];
};
try {
  request = JSON.parse(raw);
} catch {
  console.error(JSON.stringify({ error: "invalid-json" }));
  process.exit(2);
}

const taskIdPath = `${process.cwd()}/.task-id`;
if (!(await Bun.file(taskIdPath).exists())) {
  console.error(JSON.stringify({ error: "missing-parent-task-id" }));
  process.exit(2);
}
const parentTaskId = (await Bun.file(taskIdPath).text()).trim() as TaskId;
const db = createDb();
const parentTask = getTask(db, parentTaskId);
if (parentTask.isErr() || !parentTask.value.execution_envelope) {
  console.error(JSON.stringify({ error: "parent-has-no-execution-envelope" }));
  process.exit(2);
}

const parent = ExecutionEnvelope(JSON.parse(parentTask.value.execution_envelope));
const child = ExecutionEnvelope(request.child_envelope);
const reservations = (request.existing_reservations ?? []).map((item) => ExecutionEnvelope(item));
if (
  parent instanceof type.errors ||
  child instanceof type.errors ||
  reservations.some((item) => item instanceof type.errors)
) {
  console.error(JSON.stringify({ error: "invalid-execution-envelope" }));
  process.exit(2);
}

const outcome = authorizeDelegation({
  parent_task_id: parentTaskId,
  child_task_id: request.child_task_id ?? crypto.randomUUID(),
  parent,
  child,
  settings: resolveDelegationSettings(process.cwd()),
  ...(request.parent_usage ? { parent_usage: request.parent_usage } : {}),
  existing_reservations: reservations as typeof parent[],
});

if (!outcome.ok) {
  console.error(JSON.stringify({ error: "delegation-denied", issues: outcome.issues }, null, 2));
  process.exit(1);
}

console.log(JSON.stringify({
  status: "authorized",
  enforcement: "advisory",
  child_envelope: outcome.envelope,
  manifest: outcome.manifest,
}, null, 2));
