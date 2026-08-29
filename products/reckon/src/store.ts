/**
 * `@soverain/reckon` — the store: tasks on disk, versions in Writ.
 *
 * Every mutation is a Writ version. Reckon never runs Git itself and never
 * writes its own log: it calls `commitPaths`, and the version IS the history.
 * That is the whole reason completion can be both a queryable value and a
 * point on a line — see `./history.ts`.
 *
 * IMPORTANT (dependency discipline): this module imports ONLY from
 * `@soverain/writ-core`'s guarded §0 contract surface (`src/index.ts`). It
 * deliberately does not touch `vnext.ts` — the surface under active redesign —
 * so a reckon build cannot be broken by that work landing.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { commitPaths, openLibrary, systemGitRunner, type WritMessage } from "./writ.js";

import { ReckonError, parseTask, serializeTask, type Task } from "./model.js";

export const TASKS_DIR = "tasks";

export interface Store {
  /** Repository root — a Writ library. */
  readonly root: string;
  /** Absolute path of the directory holding task records. */
  readonly tasksDir: string;
}

export function openStore(root: string): Store {
  const absolute = resolve(root);
  const tasksDir = join(absolute, TASKS_DIR);
  if (!existsSync(tasksDir)) mkdirSync(tasksDir, { recursive: true });
  return { root: absolute, tasksDir };
}

export function taskPath(store: Store, id: string): string {
  return join(store.tasksDir, `${id}.rn`);
}

export function repoRelativeTaskPath(store: Store, id: string): string {
  return relative(store.root, taskPath(store, id)).split("\\").join("/");
}

export function readTask(store: Store, id: string): Task {
  const path = taskPath(store, id);
  if (!existsSync(path)) throw new ReckonError("RK004", `no task \`${id}\``);
  return parseTask(repoRelativeTaskPath(store, id), readFileSync(path, "utf8"));
}

export function listTaskIds(store: Store): readonly string[] {
  if (!existsSync(store.tasksDir)) return [];
  return readdirSync(store.tasksDir)
    .filter((name) => name.endsWith(".rn"))
    .map((name) => name.slice(0, -3))
    .sort();
}

export function readAllTasks(store: Store): readonly Task[] {
  return listTaskIds(store).map((id) => readTask(store, id));
}

export interface SaveOutcome {
  readonly path: string;
  /** The Writ version this save produced, when the tree was a library. */
  readonly version: string | null;
  readonly committed: boolean;
  /** Why the save was not versioned, when it was not. */
  readonly note: string | null;
}

/**
 * Write the record and take a Writ version of it. A save that cannot be
 * versioned still writes — reckon is usable in a plain directory — but it says
 * so, because an unversioned save silently losing its history would make
 * `reckon log` lie.
 */
export function saveTask(store: Store, task: Task, subject: string): SaveOutcome {
  const path = taskPath(store, task.id);
  writeFileSync(path, serializeTask(task), "utf8");

  const opened = openLibrary(store.root, systemGitRunner);
  if (!opened.ok) {
    return { path, version: null, committed: false, note: "not a Writ library — saved without a version" };
  }
  const message: WritMessage = { verb: "track", subject, meta: { reckon: task.id } };
  const outcome = commitPaths(opened.library, [repoRelativeTaskPath(store, task.id)], message);
  if (!outcome.ok) {
    const first = outcome.errors[0];
    return {
      path,
      version: null,
      committed: false,
      note: `Writ refused the version${first === undefined ? "" : `: ${first.code} ${first.message}`}`,
    };
  }
  return { path, version: outcome.commitId, committed: true, note: null };
}
