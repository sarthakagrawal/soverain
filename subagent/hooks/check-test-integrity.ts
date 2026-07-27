#!/usr/bin/env bun
/**
 * Pre-commit check: test files are immutable.
 *
 * The DB's test_content column holds the canonical content of every subtask
 * test file (written at dispatch, or backfilled from a pre-committed file).
 * The subagent must never modify these files — otherwise "make the tests
 * pass" is trivially satisfiable by rewriting the tests.
 *
 * Exit codes:
 *   0 = all canonical test files match (or worktree is unmanaged)
 *   1 = a canonical test file was modified or deleted
 */
import type { TaskId } from "../schema";
import { createDb } from "../db";
import { getSubtasks } from "../repository";

const repoRoot = new TextDecoder()
  .decode(Bun.spawnSync(["git", "rev-parse", "--show-toplevel"]).stdout)
  .trim();

const taskIdFile = Bun.file(`${repoRoot}/.task-id`);
if (!(await taskIdFile.exists())) {
  process.exit(0); // Unmanaged worktree
}
const taskId = (await taskIdFile.text()).trim() as TaskId;

const db = createDb();
const subtasks = getSubtasks(db, taskId);

let violations = 0;
for (const subtask of subtasks) {
  if (!subtask.test_content) continue; // No canonical content recorded

  const file = Bun.file(`${repoRoot}/${subtask.test_suite}`);
  if (!(await file.exists())) {
    console.error(`Test file deleted: ${subtask.test_suite} (subtask "${subtask.name}")`);
    violations++;
    continue;
  }
  if ((await file.text()) !== subtask.test_content) {
    console.error(`Test file modified: ${subtask.test_suite} (subtask "${subtask.name}")`);
    violations++;
  }
}

if (violations > 0) {
  console.error("Test files are immutable. Restore them and commit again.");
  process.exit(1);
}
