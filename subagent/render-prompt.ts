/**
 * Renders a structured prompt for a Jules subagent from task DB data.
 *
 * The prompt gives Jules everything it needs:
 * - What to build (instructions, definition, context)
 * - Current subtask details (name, test suite, evaluation criteria)
 * - The TDD rules it must follow
 * - How the git hooks enforce the workflow
 */

import { Database } from "bun:sqlite";
import type { TaskId } from "./schema";
import { getTask, getSubtasks, getCurrentSubtask, type TaskRow, type SubtaskRow } from "./repository";

export interface PromptContext {
  task: TaskRow;
  subtasks: SubtaskRow[];
  currentSubtask: SubtaskRow;
  worktreePath: string;
}

/**
 * Load all data needed to render a prompt from the DB.
 */
export function loadPromptContext(
  db: Database,
  taskId: TaskId,
  worktreePath: string,
): PromptContext | null {
  const taskResult = getTask(db, taskId);
  if (taskResult.isErr()) return null;

  const subtasks = getSubtasks(db, taskId);
  const currentResult = getCurrentSubtask(db, taskId);
  if (currentResult.isErr()) return null;

  return {
    task: taskResult.value,
    subtasks,
    currentSubtask: currentResult.value,
    worktreePath,
  };
}

/**
 * Pure function: renders the prompt string from structured context.
 */
export function renderPrompt(ctx: PromptContext): string {
  const { task, subtasks, currentSubtask } = ctx;
  const context = JSON.parse(task.subagent_context) as string[];

  const subtaskList = subtasks.map((st, i) => {
    const status = st.status === "completed" ? "[DONE]"
      : st.status === "in_progress" ? "[CURRENT]"
      : st.status === "failed" ? "[FAILED]"
      : "[PENDING]";
    return `  ${i + 1}. ${status} ${st.name} (${st.number_of_tests} tests)`;
  }).join("\n");

  return `# Task Assignment

You are a developer subagent working in a git worktree. Your job is to implement the assigned task by writing code that passes all tests.

## Task Definition

${task.subagent_definition}

## Instructions

${task.subagent_instructions}

## Output File

Write your implementation to: \`${task.file}\`

## Context

${context.map((c) => `- ${c}`).join("\n")}

## Subtask Roadmap

${subtaskList}

## Current Subtask: ${currentSubtask.name}

### Instructions
${currentSubtask.instructions}

### Test Suite
Your code will be tested by: \`${currentSubtask.test_suite}\`
Number of tests that must pass: ${currentSubtask.number_of_tests}

### Evaluation Criteria
${currentSubtask.evaluation_criteria}

${currentSubtask.depends_on ? `### Dependencies\nThis subtask depends on: ${currentSubtask.depends_on}\n` : ""}
## Rules
- A pre-commit hook runs tests on every commit. Read its output if rejected. You have 3 attempts.
- Do not modify test files. The pre-commit hook verifies them byte-for-byte; any change blocks the commit.
- Use conventional commit format: \`<type>(<scope>): <description>\`

## Working Directory

You are working in: \`${ctx.worktreePath}\`

Test files are already in the worktree. Read the test suite file, then implement the solution.
`;
}
