import { Database } from "bun:sqlite";
import { resolveDbPath } from "./config";

export function createDb(path?: string): Database {
  const dbPath = path ?? resolveDbPath();
  const db = new Database(dbPath, { create: true });
  db.run("PRAGMA journal_mode = WAL");
  db.run("PRAGMA foreign_keys = ON");
  db.run("PRAGMA busy_timeout = 5000");

  db.run(`
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      file TEXT NOT NULL,
      subagent_instructions TEXT NOT NULL,
      subagent_definition TEXT NOT NULL,
      subagent_context TEXT NOT NULL,
      execution_envelope TEXT,
      parent_task_id TEXT,
      delegation_manifest TEXT,
      current_subtask_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'in_progress',
      probes_dir TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  const taskColumns = db.query("PRAGMA table_info(tasks)").all() as Array<{ name: string }>;
  if (!taskColumns.some((column) => column.name === "execution_envelope")) {
    db.run("ALTER TABLE tasks ADD COLUMN execution_envelope TEXT");
  }
  if (!taskColumns.some((column) => column.name === "parent_task_id")) {
    db.run("ALTER TABLE tasks ADD COLUMN parent_task_id TEXT");
  }
  if (!taskColumns.some((column) => column.name === "delegation_manifest")) {
    db.run("ALTER TABLE tasks ADD COLUMN delegation_manifest TEXT");
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS subtasks (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id),
      name TEXT NOT NULL,
      "order" INTEGER NOT NULL,
      instructions TEXT NOT NULL,
      test_suite TEXT NOT NULL,
      test_content TEXT NOT NULL DEFAULT '',
      number_of_tests INTEGER NOT NULL,
      evaluation_criteria TEXT NOT NULL,
      depends_on TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(task_id, "order")
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT PRIMARY KEY,
      subtask_id TEXT NOT NULL REFERENCES subtasks(id),
      task_id TEXT NOT NULL REFERENCES tasks(id),
      attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 3),
      passing_tests INTEGER NOT NULL,
      total_tests INTEGER NOT NULL,
      test_output TEXT NOT NULL,
      subagent_comments TEXT,
      assigner_feedback TEXT,
      attempted_at TEXT NOT NULL,
      UNIQUE(subtask_id, attempt_number)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS task_reports (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL UNIQUE REFERENCES tasks(id),
      report_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);

  return db;
}
