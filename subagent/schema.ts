import { type } from "arktype";
import { ExecutionEnvelope } from "./delegation";

// ─── Branded ID types ─────────────────────────────────────────────────────────

declare const __taskId: unique symbol;
export type TaskId = string & { readonly [__taskId]: true };

declare const __subtaskId: unique symbol;
export type SubtaskId = string & { readonly [__subtaskId]: true };

// ─── Reusable integer constraints ────────────────────────────────────────────

const posInt = "number % 1 > 0";
const nonNegInt = "number % 1 >= 0";

// ─── Worktree-relative path ──────────────────────────────────────────────────
// Task-supplied paths are written/read inside the worktree; absolute paths
// and `..` traversal would escape it.

const worktreeRelativePath = type("string > 0").narrow((s, ctx) =>
  s.startsWith("/") || s.split("/").includes("..")
    ? ctx.mustBe("a worktree-relative path without '..'")
    : true,
);

// ─── Sub-task definition (part of task creation) ──────────────────────────────

export const SubtaskDefinition = type({
  name: "string > 0",
  instructions: "string > 0",
  test_suite: worktreeRelativePath,
  "test_content?": "string",
  number_of_tests: posInt,
  evaluation_criteria: "string > 0",
  "depends_on?": "string[]",
});

// ─── Task request (orchestrator → subagent) ───────────────────────────────────

export const TaskRequest = type({
  file: worktreeRelativePath,
  subagent_instructions: "string > 0",
  subagent_definition: "string > 0",
  subagent_context: "string[]",
  subtasks: SubtaskDefinition.array().atLeastLength(1),
  "probes_dir?": "string",
  "execution_envelope?": ExecutionEnvelope,
});

// ─── Attempt (recorded by pre-commit hook per sub-task) ───────────────────────

export const Attempt = type({
  attempt_number: "1 | 2 | 3",
  passing_tests: nonNegInt,
  total_tests: posInt,
  test_output: "string",
  "subagent_comments?": "string",
  "assigner_feedback?": "string",
});

// ─── Sub-task status in the failure/success report ────────────────────────────

export const SubtaskStatus = type.enumerated(
  "pending",
  "in_progress",
  "completed",
  "failed",
);

// ─── Per-subtask report (part of the final JSON report) ───────────────────────
// These are plain TS types since reports are constructed internally,
// not validated from external input.

export interface SubtaskReport {
  subtask_id: string;
  name: string;
  order: number;
  status: "pending" | "in_progress" | "completed" | "failed";
  attempts_used: number;
  passing_tests_per_attempt?: number[];
  final_passing_tests?: number;
  total_tests?: number;
  failure_reason?: string;
  last_test_output?: string;
  subagent_comments?: string;
}

// ─── Final task report (returned to orchestrator) ─────────────────────────────

export interface TaskReport {
  task_id: string;
  succeeded: boolean;
  total_subtasks: number;
  completed_subtasks: number;
  failed_at_subtask?: string;
  failed_at_order?: number;
  subtask_reports: SubtaskReport[];
  started_at: string;
  finished_at: string;
}

// ─── Orchestration request (multi-task dispatch) ────────────────────────────

export const OrchestrateRequest = type({
  tasks: type({
    task: TaskRequest,
    "depends_on_tasks?": "string[]",
  }).array().atLeastLength(1),
  "base_branch?": "string",
  "auto_merge?": "boolean",
  "model?": "string",
  "max_concurrent?": "number",
});

// ─── Inferred static types ───────────────────────────────────────────────────

export type SubtaskDefinition = typeof SubtaskDefinition.infer;
export type TaskRequest = typeof TaskRequest.infer;
export type Attempt = typeof Attempt.infer;
export type SubtaskStatus = typeof SubtaskStatus.infer;
export type OrchestrateRequest = typeof OrchestrateRequest.infer;
