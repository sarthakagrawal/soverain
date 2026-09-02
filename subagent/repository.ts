import { Database } from "bun:sqlite";
import { type } from "arktype";
import { ok, err, Result } from "neverthrow";
import {
  type TaskId,
  type SubtaskId,
  type TaskRequest,
  type Attempt,
  type SubtaskReport,
  type TaskReport,
} from "./schema";
import { ExecutionEnvelope, type DelegationManifest } from "./delegation";

// ─── Row types for SQL results ────────────────────────────────────────────────

export interface TaskRow {
  id: string;
  file: string;
  subagent_instructions: string;
  subagent_definition: string;
  subagent_context: string;
  current_subtask_order: number;
  status: string;
  probes_dir: string | null;
  execution_envelope: string | null;
  parent_task_id: string | null;
  delegation_manifest: string | null;
  created_at: string;
  updated_at: string;
}

export interface SubtaskRow {
  id: string;
  task_id: string;
  name: string;
  order: number;
  instructions: string;
  test_suite: string;
  test_content: string;
  number_of_tests: number;
  evaluation_criteria: string;
  depends_on: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface AttemptRow {
  id: string;
  subtask_id: string;
  task_id: string;
  attempt_number: number;
  passing_tests: number;
  total_tests: number;
  test_output: string;
  subagent_comments: string | null;
  assigner_feedback: string | null;
  attempted_at: string;
}

// ─── Task Operations ──────────────────────────────────────────────────────────

export function insertTask(
  db: Database,
  validated: TaskRequest,
  options: {
    id?: TaskId;
    parentTaskId?: TaskId;
    delegationManifest?: DelegationManifest;
  } = {},
): Result<TaskId, string> {
  const id = (options.id ?? crypto.randomUUID()) as TaskId;
  const now = new Date().toISOString();

  try {
    const insertTaskStmt = db.prepare(
      `INSERT INTO tasks (id, file, subagent_instructions, subagent_definition,
        subagent_context, current_subtask_order, status, probes_dir,
        execution_envelope, parent_task_id, delegation_manifest, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 'in_progress', ?, ?, ?, ?, ?, ?)`,
    );

    const insertSubtaskStmt = db.prepare(
      `INSERT INTO subtasks (id, task_id, name, "order", instructions, test_suite,
        test_content, number_of_tests, evaluation_criteria, depends_on, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    );

    const transaction = db.transaction(() => {
      insertTaskStmt.run(
        id,
        validated.file,
        validated.subagent_instructions,
        validated.subagent_definition,
        JSON.stringify(validated.subagent_context),
        validated.probes_dir ?? null,
        validated.execution_envelope ? JSON.stringify(validated.execution_envelope) : null,
        options.parentTaskId ?? null,
        options.delegationManifest ? JSON.stringify(options.delegationManifest) : null,
        now,
        now,
      );

      validated.subtasks.forEach((st, i) => {
        const subtaskId = crypto.randomUUID();
        insertSubtaskStmt.run(
          subtaskId,
          id,
          st.name,
          i,
          st.instructions,
          st.test_suite,
          st.test_content ?? "",
          st.number_of_tests,
          st.evaluation_criteria,
          st.depends_on ? JSON.stringify(st.depends_on) : null,
          now,
          now,
        );
      });

      // Mark first subtask as in_progress
      db.run(
        `UPDATE subtasks SET status = 'in_progress', updated_at = ?
         WHERE task_id = ? AND "order" = 0`,
        [now, id],
      );
    });

    transaction();
    return ok(id);
  } catch (e) {
    return err(`Failed to insert task: ${e}`);
  }
}

export function getDelegatedTaskEnvelopes(db: Database, parentTaskId: TaskId): ExecutionEnvelope[] {
  const rows = db.query(
    "SELECT execution_envelope FROM tasks WHERE parent_task_id = ? AND execution_envelope IS NOT NULL",
  ).all(parentTaskId) as Array<{ execution_envelope: string }>;
  const envelopes: ExecutionEnvelope[] = [];
  for (const row of rows) {
    try {
      const validated = ExecutionEnvelope(JSON.parse(row.execution_envelope));
      if (validated instanceof type.errors) throw new Error(validated.summary);
      envelopes.push(validated);
    } catch (error) {
      throw new Error(`Invalid delegated envelope in the reservation ledger: ${error instanceof Error ? error.message : error}`);
    }
  }
  return envelopes;
}

export function getActiveDelegatedTaskCount(db: Database, parentTaskId: TaskId): number {
  const row = db.query(
    "SELECT COUNT(*) AS count FROM tasks WHERE parent_task_id = ? AND status = 'in_progress'",
  ).get(parentTaskId) as { count: number };
  return row.count;
}

export function getTask(
  db: Database,
  taskId: TaskId,
): Result<TaskRow, string> {
  const row = db
    .query("SELECT * FROM tasks WHERE id = ?")
    .get(taskId) as TaskRow | null;
  if (!row) return err(`Task ${taskId} not found`);
  return ok(row);
}

export function getSubtasks(db: Database, taskId: TaskId): SubtaskRow[] {
  return db
    .query('SELECT * FROM subtasks WHERE task_id = ? ORDER BY "order" ASC')
    .all(taskId) as SubtaskRow[];
}

export function getCurrentSubtask(
  db: Database,
  taskId: TaskId,
): Result<SubtaskRow, string> {
  const task = getTask(db, taskId);
  if (task.isErr()) return err(task.error);

  const subtask = db
    .query(
      'SELECT * FROM subtasks WHERE task_id = ? AND "order" = ?',
    )
    .get(taskId, task.value.current_subtask_order) as SubtaskRow | null;

  if (!subtask) return err("No current subtask found");
  return ok(subtask);
}

// ─── Attempt Operations ──────────────────────────────────────────────────────

export function getAttemptsForSubtask(
  db: Database,
  subtaskId: SubtaskId,
): AttemptRow[] {
  return db
    .query(
      "SELECT * FROM attempts WHERE subtask_id = ? ORDER BY attempt_number ASC",
    )
    .all(subtaskId) as AttemptRow[];
}

export function getAttemptsForTask(
  db: Database,
  taskId: TaskId,
): AttemptRow[] {
  return db
    .query(
      "SELECT * FROM attempts WHERE task_id = ? ORDER BY attempted_at ASC",
    )
    .all(taskId) as AttemptRow[];
}

export function countAttemptsForSubtask(
  db: Database,
  subtaskId: SubtaskId,
): number {
  const row = db
    .query("SELECT COUNT(*) as c FROM attempts WHERE subtask_id = ?")
    .get(subtaskId) as { c: number };
  return row.c;
}

export function insertAttempt(
  db: Database,
  taskId: TaskId,
  subtaskId: SubtaskId,
  attempt: Attempt,
): Result<string, string> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  try {
    db.run(
      `INSERT INTO attempts (id, subtask_id, task_id, attempt_number,
        passing_tests, total_tests, test_output, subagent_comments, assigner_feedback, attempted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        subtaskId,
        taskId,
        attempt.attempt_number,
        attempt.passing_tests,
        attempt.total_tests,
        attempt.test_output,
        attempt.subagent_comments ?? null,
        attempt.assigner_feedback ?? null,
        now,
      ],
    );

    db.run("UPDATE subtasks SET updated_at = ? WHERE id = ?", [now, subtaskId]);
    db.run("UPDATE tasks SET updated_at = ? WHERE id = ?", [now, taskId]);

    return ok(id);
  } catch (e) {
    return err(`Failed to insert attempt: ${e}`);
  }
}

// ─── Subtask Lifecycle ───────────────────────────────────────────────────────

export function markSubtaskCompleted(
  db: Database,
  taskId: TaskId,
  subtaskId: SubtaskId,
): Result<{ hasNext: boolean }, string> {
  const now = new Date().toISOString();

  try {
    const task = getTask(db, taskId);
    if (task.isErr()) return err(task.error);

    const nextOrder = task.value.current_subtask_order + 1;
    const nextSubtask = db
      .query('SELECT id FROM subtasks WHERE task_id = ? AND "order" = ?')
      .get(taskId, nextOrder) as { id: string } | null;

    // All updates atomically: a crash mid-way must not leave a completed
    // subtask with a stale current_subtask_order.
    const transaction = db.transaction(() => {
      db.run("UPDATE subtasks SET status = 'completed', updated_at = ? WHERE id = ?", [
        now,
        subtaskId,
      ]);

      if (nextSubtask) {
        db.run(
          "UPDATE tasks SET current_subtask_order = ?, updated_at = ? WHERE id = ?",
          [nextOrder, now, taskId],
        );
        db.run(
          "UPDATE subtasks SET status = 'in_progress', updated_at = ? WHERE id = ?",
          [now, nextSubtask.id],
        );
      } else {
        db.run("UPDATE tasks SET status = 'completed', updated_at = ? WHERE id = ?", [
          now,
          taskId,
        ]);
      }
    });

    transaction();
    return ok({ hasNext: nextSubtask !== null });
  } catch (e) {
    return err(`Failed to advance subtask: ${e}`);
  }
}

export function markSubtaskFailed(
  db: Database,
  taskId: TaskId,
  subtaskId: SubtaskId,
): Result<void, string> {
  const now = new Date().toISOString();

  try {
    const transaction = db.transaction(() => {
      db.run("UPDATE subtasks SET status = 'failed', updated_at = ? WHERE id = ?", [
        now,
        subtaskId,
      ]);
      db.run("UPDATE tasks SET status = 'failed', updated_at = ? WHERE id = ?", [
        now,
        taskId,
      ]);
    });

    transaction();
    return ok(undefined);
  } catch (e) {
    return err(`Failed to mark subtask failed: ${e}`);
  }
}

/**
 * Record the canonical content of a subtask's test file. Used to backfill
 * pre-committed test files at dispatch time so the pre-commit hook can
 * verify they are never modified by the subagent.
 */
export function updateSubtaskTestContent(
  db: Database,
  subtaskId: string,
  content: string,
): Result<void, string> {
  try {
    db.run("UPDATE subtasks SET test_content = ?, updated_at = ? WHERE id = ?", [
      content,
      new Date().toISOString(),
      subtaskId,
    ]);
    return ok(undefined);
  } catch (e) {
    return err(`Failed to update test content: ${e}`);
  }
}

// ─── Report Generation ───────────────────────────────────────────────────────

export function buildTaskReport(
  db: Database,
  taskId: TaskId,
): Result<TaskReport, string> {
  const taskResult = getTask(db, taskId);
  if (taskResult.isErr()) return err(taskResult.error);
  const task = taskResult.value;

  const subtasks = getSubtasks(db, taskId);
  const now = new Date().toISOString();

  const subtaskReports: SubtaskReport[] = subtasks.map((st) => {
    const attempts = db
      .query(
        "SELECT * FROM attempts WHERE subtask_id = ? ORDER BY attempt_number ASC",
      )
      .all(st.id) as AttemptRow[];

    const passingPerAttempt = attempts.map((a) => a.passing_tests);
    const lastAttempt = attempts.at(-1);

    const report: SubtaskReport = {
      subtask_id: st.id,
      name: st.name,
      order: st.order,
      status: st.status as SubtaskReport["status"],
      attempts_used: attempts.length,
    };

    if (attempts.length > 0) {
      report.passing_tests_per_attempt = passingPerAttempt;
      report.final_passing_tests = lastAttempt!.passing_tests;
      report.total_tests = st.number_of_tests;
      report.last_test_output = lastAttempt!.test_output;
      if (lastAttempt!.subagent_comments) {
        report.subagent_comments = lastAttempt!.subagent_comments;
      }
    }

    if (st.status === "failed") {
      report.failure_reason =
        `Failed after ${attempts.length} attempts. ` +
        `Best result: ${Math.max(0, ...passingPerAttempt)}/${st.number_of_tests} tests passing.`;
    }

    return report;
  });

  const completedCount = subtaskReports.filter(
    (r) => r.status === "completed",
  ).length;
  const failedSubtask = subtaskReports.find((r) => r.status === "failed");

  const report: TaskReport = {
    task_id: taskId,
    succeeded: task.status === "completed",
    total_subtasks: subtasks.length,
    completed_subtasks: completedCount,
    subtask_reports: subtaskReports,
    started_at: task.created_at,
    finished_at: now,
  };

  if (failedSubtask) {
    report.failed_at_subtask = failedSubtask.name;
    report.failed_at_order = failedSubtask.order;
  }

  // Persist the report
  try {
    db.run(
      "INSERT OR REPLACE INTO task_reports (id, task_id, report_json, created_at) VALUES (?, ?, ?, ?)",
      [crypto.randomUUID(), taskId, JSON.stringify(report), now],
    );
  } catch (e) {
    return err(`Failed to persist report: ${e}`);
  }

  return ok(report);
}
