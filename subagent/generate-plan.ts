/**
 * Auto-generates TASK_STATUS.md from the task database.
 * Pure function: queries DB → renders markdown → returns string.
 */

import { Database } from "bun:sqlite";

interface TaskRow {
  id: string;
  file: string;
  subagent_instructions: string;
  subagent_definition: string;
  subagent_context: string;
  current_subtask_order: number;
  status: string;
  created_at: string;
  updated_at: string;
}

interface SubtaskRow {
  id: string;
  task_id: string;
  name: string;
  order: number;
  instructions: string;
  test_suite: string;
  number_of_tests: number;
  evaluation_criteria: string;
  depends_on: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

interface AttemptRow {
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

// ─── Database queries ────────────────────────────────────────────────────────

export function getAllTasks(db: Database): TaskRow[] {
  return db
    .query("SELECT * FROM tasks ORDER BY created_at ASC")
    .all() as TaskRow[];
}

export function getSubtasksForTask(db: Database, taskId: string): SubtaskRow[] {
  return db
    .query('SELECT * FROM subtasks WHERE task_id = ? ORDER BY "order" ASC')
    .all(taskId) as SubtaskRow[];
}

export function getAttemptsForSubtasks(db: Database, subtaskIds: string[]): AttemptRow[] {
  if (subtaskIds.length === 0) return [];
  const placeholders = subtaskIds.map(() => "?").join(",");
  return db
    .query(
      `SELECT * FROM attempts WHERE subtask_id IN (${placeholders}) ORDER BY attempted_at ASC`,
    )
    .all(...subtaskIds) as AttemptRow[];
}

// ─── Status checkbox mapping ─────────────────────────────────────────────────

function statusCheckbox(status: string): string {
  switch (status) {
    case "completed": return "[x]";
    case "in_progress": return "[~]";
    case "failed": return "[!]";
    case "pending":
    default: return "[ ]";
  }
}

// ─── Sort priority (in_progress first, then pending, failed, completed) ─────

function statusPriority(status: string): number {
  switch (status) {
    case "in_progress": return 0;
    case "pending": return 1;
    case "failed": return 2;
    case "completed": return 3;
    default: return 4;
  }
}

// ─── Markdown generation ─────────────────────────────────────────────────────

export function generateDevelopmentPlan(db: Database): string {
  const tasks = getAllTasks(db);
  const now = new Date().toISOString();

  // Gather all data
  const taskData = tasks.map((task) => {
    const subtasks = getSubtasksForTask(db, task.id);
    const subtaskIds = subtasks.map((s) => s.id);
    const attempts = getAttemptsForSubtasks(db, subtaskIds);

    // Group attempts by subtask_id
    const attemptsBySubtask = new Map<string, AttemptRow[]>();
    for (const attempt of attempts) {
      const existing = attemptsBySubtask.get(attempt.subtask_id) ?? [];
      existing.push(attempt);
      attemptsBySubtask.set(attempt.subtask_id, existing);
    }

    return { task, subtasks, attemptsBySubtask };
  });

  // Summary counts
  const statusCounts = { completed: 0, in_progress: 0, failed: 0, pending: 0 };
  for (const { task } of taskData) {
    const s = task.status as keyof typeof statusCounts;
    if (s in statusCounts) statusCounts[s]++;
  }
  const total = taskData.length;

  // Sort tasks by status priority
  taskData.sort((a, b) => statusPriority(a.task.status) - statusPriority(b.task.status));

  // Build markdown
  const lines: string[] = [];
  lines.push("# Development Plan");
  lines.push("> Auto-generated from task database. Do not edit manually.");
  lines.push(`> Generated: ${now}`);
  lines.push("");
  lines.push("## Summary");
  lines.push("| Status | Count |");
  lines.push("|--------|-------|");
  lines.push(`| Completed | ${statusCounts.completed} |`);
  lines.push(`| In Progress | ${statusCounts.in_progress} |`);
  lines.push(`| Failed | ${statusCounts.failed} |`);
  lines.push(`| Pending | ${statusCounts.pending} |`);
  lines.push(`| Total | ${total} |`);
  lines.push("");

  if (taskData.length === 0) {
    lines.push("*No tasks found.*");
    lines.push("");
    return lines.join("\n");
  }

  for (const { task, subtasks, attemptsBySubtask } of taskData) {
    lines.push(`## Task: ${task.file} (${task.status})`);
    lines.push("");

    for (const subtask of subtasks) {
      const attempts = attemptsBySubtask.get(subtask.id) ?? [];
      const checkbox = statusCheckbox(subtask.status);
      const attemptCount = attempts.length;

      let detail = "";
      if (subtask.status === "completed") {
        detail = `completed, ${attemptCount} attempt${attemptCount !== 1 ? "s" : ""}, ${subtask.updated_at}`;
      } else if (subtask.status === "in_progress") {
        const lastAttempt = attempts.at(-1);
        const passingInfo = lastAttempt
          ? `${lastAttempt.passing_tests}/${lastAttempt.total_tests} tests passing`
          : "no attempts yet";
        detail = `in progress, attempt ${attemptCount > 0 ? attemptCount : 1}/3, ${passingInfo}`;
      } else if (subtask.status === "failed") {
        detail = `failed after ${attemptCount} attempts`;
      } else {
        detail = "pending";
      }

      lines.push(`- ${checkbox} **Subtask ${subtask.order + 1}**: ${subtask.name} (${detail})`);

      // Show attempt details for in_progress and failed subtasks
      if ((subtask.status === "in_progress" || subtask.status === "failed") && attempts.length > 0) {
        for (const attempt of attempts) {
          lines.push(
            `  - Attempt ${attempt.attempt_number}: ${attempt.passing_tests}/${attempt.total_tests} passing (${attempt.attempted_at})`,
          );
        }
      }
    }

    lines.push("");
  }

  return lines.join("\n");
}

// ─── Write to file ───────────────────────────────────────────────────────────

export async function writeDevelopmentPlan(
  db: Database,
  outputPath: string,
): Promise<void> {
  const markdown = generateDevelopmentPlan(db);
  await Bun.write(outputPath, markdown);
}
