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
import type { DelegationSettings, ExecutionEnvelope } from "./delegation";

export interface PromptContext {
  task: TaskRow;
  subtasks: SubtaskRow[];
  currentSubtask: SubtaskRow;
  worktreePath: string;
  delegationSettings: DelegationSettings;
  executionEnvelope: ExecutionEnvelope | null;
  delegationManifest: unknown | null;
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
    executionEnvelope: taskResult.value.execution_envelope
      ? JSON.parse(taskResult.value.execution_envelope) as ExecutionEnvelope
      : null,
    delegationManifest: taskResult.value.delegation_manifest
      ? JSON.parse(taskResult.value.delegation_manifest) as unknown
      : null,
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

  const delegationSection = ctx.delegationSettings.mode === "narrowing-only" && ctx.executionEnvelope
    ? `## Recursive Delegation\n\nRecursive delegation is available only through a validated narrowing manifest. A child may not gain scope, responsibilities, compute ability, reasoning level, context, parallelism, spend, child count, or delegation depth. Your current execution envelope is:\n\n\`\`\`json\n${JSON.stringify(ctx.executionEnvelope, null, 2)}\n\`\`\`\n${ctx.delegationManifest ? `\nYour own parent-issued delegation manifest is:\n\n\`\`\`json\n${JSON.stringify(ctx.delegationManifest, null, 2)}\n\`\`\`\n` : ""}\nTo delegate, write a narrower TaskRequest and run \`bun subagent/developer-commands/delegate-task.ts --input <request.json>\`. Never launch an unmanifested child.`
    : `## Recursive Delegation\n\nRecursive delegation is unavailable for this task. Do not create or launch subagents.`;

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

${delegationSection}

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
