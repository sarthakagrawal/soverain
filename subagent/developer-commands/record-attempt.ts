#!/usr/bin/env bun
/**
 * Developer command (called by pre-commit hook, NOT by subagent directly):
 * Records an attempt for the current subtask.
 *
 * If this is the 3rd failed attempt, writes the failure report to
 * .task-report.json and exits with code 2 (signals force-exit to hook).
 *
 * Usage: echo '{"passing_tests":3,"total_tests":5,"test_output":"..."}' | \
 *        bun subagent/developer-commands/record-attempt.ts --task-id <id>
 *
 * Exit codes:
 *   0 = attempt recorded, tests passed, commit allowed
 *   1 = attempt recorded, tests failed, retry allowed
 *   2 = attempt recorded, tests failed, NO retries left — task force-exited
 */
import { type } from "arktype";
import type { TaskId, SubtaskId } from "../schema";
import { Attempt } from "../schema";
import { createDb } from "../db";
import {
  getCurrentSubtask,
  countAttemptsForSubtask,
  insertAttempt,
  markSubtaskCompleted,
  markSubtaskFailed,
  buildTaskReport,
} from "../repository";
import { writeDevelopmentPlan } from "../generate-plan";

const taskId = process.argv[process.argv.indexOf("--task-id") + 1] as TaskId;
if (!taskId) {
  console.error(JSON.stringify({ error: "Missing --task-id" }));
  process.exit(1);
}

const input = await Bun.stdin.text();
let parsed: unknown;
try {
  parsed = JSON.parse(input);
} catch {
  console.error(JSON.stringify({ error: "Invalid JSON on stdin" }));
  process.exit(1);
}

const db = createDb();

// Get current subtask
const subtaskResult = getCurrentSubtask(db, taskId);
if (subtaskResult.isErr()) {
  console.error(JSON.stringify({ error: subtaskResult.error }));
  process.exit(1);
}
const subtask = subtaskResult.value;
const subtaskId = subtask.id as SubtaskId;

// Determine attempt number from what's already recorded
const priorAttempts = countAttemptsForSubtask(db, subtaskId);
const attemptNumber = priorAttempts + 1;

if (attemptNumber > 3) {
  // Should not happen — hook checks attempts-remaining first
  console.error(
    JSON.stringify({ error: "All 3 attempts exhausted", subtask: subtask.name }),
  );
  process.exit(2);
}

// Build full attempt object with computed attempt_number
const attemptInput = {
  ...(parsed as Record<string, unknown>),
  attempt_number: attemptNumber,
};

const validated = Attempt(attemptInput);
if (validated instanceof type.errors) {
  console.error(
    JSON.stringify({ error: "Validation failed", details: validated.summary }),
  );
  process.exit(1);
}

// Persist the attempt
const insertResult = insertAttempt(db, taskId, subtaskId, validated);
if (insertResult.isErr()) {
  console.error(JSON.stringify({ error: insertResult.error }));
  process.exit(1);
}

const allPassed = validated.passing_tests >= subtask.number_of_tests;

if (allPassed) {
  // Subtask passed — advance to next
  const advanceResult = markSubtaskCompleted(db, taskId, subtaskId);
  if (advanceResult.isErr()) {
    console.error(JSON.stringify({ error: advanceResult.error }));
    process.exit(1);
  }

  // If all subtasks done, write success report for watch-task.ts to detect
  if (!advanceResult.value.hasNext) {
    const report = buildTaskReport(db, taskId);
    if (report.isOk()) {
      await Bun.write(".task-report.json", JSON.stringify(report.value, null, 2));
    }
  }

  // Regenerate TASK_STATUS.md
  await writeDevelopmentPlan(db, "TASK_STATUS.md");

  console.log(
    JSON.stringify({
      status: "passed",
      subtask: subtask.name,
      attempt: attemptNumber,
      passing_tests: validated.passing_tests,
      total_tests: validated.total_tests,
      has_next_subtask: advanceResult.value.hasNext,
    }),
  );
  process.exit(0);
}

// Tests failed
if (attemptNumber >= 3) {
  // 3rd failure — force exit the entire task
  markSubtaskFailed(db, taskId, subtaskId);
  const report = buildTaskReport(db, taskId);

  if (report.isOk()) {
    // Write report to worktree for the orchestrator to inspect
    await Bun.write(".task-report.json", JSON.stringify(report.value, null, 2));
    console.error(JSON.stringify(report.value, null, 2));
  }

  // Regenerate TASK_STATUS.md
  await writeDevelopmentPlan(db, "TASK_STATUS.md");

  process.exit(2);
}

// Regenerate TASK_STATUS.md
await writeDevelopmentPlan(db, "TASK_STATUS.md");

// Failed but retries remain
console.log(
  JSON.stringify({
    status: "failed",
    subtask: subtask.name,
    attempt: attemptNumber,
    attempts_remaining: 3 - attemptNumber,
    passing_tests: validated.passing_tests,
    total_tests: validated.total_tests,
  }),
);
process.exit(1);
