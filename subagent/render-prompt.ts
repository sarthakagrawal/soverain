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
import { resolveDelegationSettings } from "./config";
import type { DelegationSettings } from "./delegation";

export interface PromptContext {
  task: TaskRow;
  subtasks: SubtaskRow[];
  currentSubtask: SubtaskRow;
  worktreePath: string;
  delegationSettings: DelegationSettings;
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
    delegationSettings: resolveDelegationSettings(worktreePath),
  };
}

function renderDelegation(ctx: PromptContext): string {
  const { task, delegationSettings } = ctx;
  if (delegationSettings.mode !== "narrowing-only") {
    return "## Delegation\n\nRecursive delegation is disabled by the user's repository setting.";
  }
  if (!task.execution_envelope) {
    return "## Delegation\n\nRecursive delegation is enabled for the repository, but this task was not assigned an execution envelope. You cannot delegate this task.";
  }
  return `## Delegation\n\nYou may create a subagent for part of your own work. The child must have strictly less delegation depth and may never exceed your scope, responsibilities, compute ability, reasoning level, context, parallelism, token budget, cost budget, or runtime budget. Existing child reservations count against your spend ceiling.\n\nYour execution envelope:\n\n\`\`\`json\n${JSON.stringify(JSON.parse(task.execution_envelope), null, 2)}\n\`\`\`\n\nWrite the child TaskRequest to \`.task-delegation.json\`, including an \`execution_envelope\`, then run:\n\n\`bun subagent/developer-commands/delegate-task.ts --input .task-delegation.json\`\n\nThe command records a content-addressed delegation manifest before dispatch. Enforcement is advisory until Harkness provides verified operating-system containment.`;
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
${renderDelegation(ctx)}

## Rules
- A pre-commit hook runs tests on every commit. Read its output if rejected. You have 3 attempts.
- Do not modify test files. The pre-commit hook verifies them byte-for-byte; any change blocks the commit.
- Use conventional commit format: \`<type>(<scope>): <description>\`

## Working Directory

You are working in: \`${ctx.worktreePath}\`

Test files are already in the worktree. Read the test suite file, then implement the solution.
`;
}
