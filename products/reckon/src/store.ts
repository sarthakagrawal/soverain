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
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { commitPaths, openLibrary, systemGitRunner, type WritMessage } from "./writ.js";

import { ReckonError, parseTask, serializeTask, type Task } from "./model.js";
import { ID_BUDGET, dropSubject } from "./subject.js";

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

/** A record on disk the reader could not turn into a task, and why. */
export interface BrokenRecord {
  readonly id: string;
  /** Repo-relative path — what to open to fix it. */
  readonly path: string;
  /** The reader's own words; `parseTask` names the path inside them. */
  readonly why: string;
}

export interface StoreRead {
  readonly tasks: readonly Task[];
  readonly broken: readonly BrokenRecord[];
}

/**
 * {<Reading the store REPORTS the records it could not read instead of throwing
 * past its caller. One malformed file used to take down every reader of the
 * whole store — a single uppercase rag killed the REPL at startup, which is the
 * least useful moment to lose the tool that would have said which file to open.
 * What this must never become is the quiet version: a record that is skipped
 * and not named is a task that vanished, so `broken` is returned beside the
 * tasks and every caller that reads everything says it out loud.
 * ^invariant ^one-bad-record-is-not-the-store>}
 */
export function readStore(store: Store): StoreRead {
  const tasks: Task[] = [];
  const broken: BrokenRecord[] = [];
  for (const id of listTaskIds(store)) {
    try {
      tasks.push(readTask(store, id));
    } catch (thrown) {
      const why = thrown instanceof ReckonError ? `${thrown.code}: ${thrown.message}` : String(thrown);
      broken.push({ id, path: repoRelativeTaskPath(store, id), why });
    }
  }
  return { tasks, broken };
}

export function readAllTasks(store: Store): readonly Task[] {
  return readStore(store).tasks;
}

/**
 * The id a new task gets: the slug, or the slug with a counter when that name
 * is taken. Allocation lives here rather than in a front end because whether a
 * name is free is a fact about the store, and two front ends asking the same
 * question must get the same answer.
 */
export function uniqueId(store: Store, base: string): string {
  const taken = new Set(listTaskIds(store));
  const trim = (text: string, room: number): string =>
    (text.length <= room ? text : text.slice(0, room)).replace(/-+$/, "");
  const root = trim(base, ID_BUDGET);
  if (!taken.has(root)) return root;
  // The suffix is what makes the name unique, so it is the part that must
  // survive the budget: the stem gives way to it, never the other way round.
  for (let n = 2; ; n += 1) {
    const suffix = `-${String(n)}`;
    const candidate = `${trim(root, ID_BUDGET - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * {<Resolve what a human typed to a task id: an exact id, else the unique
 * prefix match. An AMBIGUOUS prefix is an error naming the candidates, never a
 * silent pick of the first — a to-do tool that guesses which task you meant and
 * commits a version against it has done something worse than refusing.
 * ^invariant ^no-ambiguous-refs>}
 */
export function resolveId(store: Store, ref: string): string {
  const ids = listTaskIds(store);
  if (ids.includes(ref)) return ref;
  const hits = ids.filter((id) => id.startsWith(ref));
  const only = hits[0];
  if (only === undefined) throw new ReckonError("RK004", `no task matches \`${ref}\``);
  if (hits.length > 1) {
    throw new ReckonError("RK004", `\`${ref}\` matches ${String(hits.length)} tasks: ${hits.join(", ")}`);
  }
  return only;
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
/**
 * {<Anything a save is told that the SUBJECT cannot hold goes into the meta,
 * which has no length pin, rather than being dropped with it. `--note` used to
 * live only in the subject: once the subject started giving up its decoration
 * to fit Writ's 72 characters, a note on a long-named task would have vanished
 * without a word. The meta is where a structured aside belonged anyway — the
 * subject is what a human reads in `git log`, the meta is what survives.
 * ^invariant ^meta-holds-what-the-subject-cannot>}
 */
export function saveTask(
  store: Store,
  task: Task,
  subject: string,
  aside: Readonly<Record<string, string>> = {},
): SaveOutcome {
  const path = taskPath(store, task.id);
  writeFileSync(path, serializeTask(task), "utf8");
  return version(store, task.id, subject, aside);
}

/**
 * {<Dropping a task takes a version of the REMOVAL — the same call, over the
 * same path, after the file is gone — rather than doing anything special. Git
 * stages a deletion from a pathspec exactly as it stages a change, so the one
 * routine covers both and there is no second, quieter way for a record to
 * leave the store. What a drop must never be is an unversioned `rm`: the
 * record would vanish from `tasks/` with nothing in the history saying it had
 * ever been there. ^invariant ^drop-is-a-version>}
 */
export function deleteTask(store: Store, id: string): SaveOutcome {
  const path = taskPath(store, id);
  if (!existsSync(path)) throw new ReckonError("RK004", `no task \`${id}\``);
  rmSync(path);
  return version(store, id, dropSubject(id), {});
}

function version(
  store: Store,
  id: string,
  subject: string,
  aside: Readonly<Record<string, string>>,
): SaveOutcome {
  return commitFile(store, taskPath(store, id), subject, { ...aside, reckon: id });
}

/**
 * {<Taking a version of ONE file, whatever kind of file it is. Tasks were the
 * only thing reckon wrote until assignments arrived, so the routine that
 * committed them named a task id and computed a task path; an assignment
 * document versioned by a second, parallel routine would be the second quieter
 * way for something to reach the history, and the two would drift on the first
 * thing either learned. The Writ names stay behind `./writ.ts` either way.
 * ^invariant ^one-way-to-take-a-version>}
 */
export function commitFile(
  store: Store,
  absolutePath: string | readonly string[],
  subject: string,
  meta: Readonly<Record<string, string>> = {},
): SaveOutcome {
  // {<More than one path per call, because some acts touch two files and are
  //  ONE act: a quarantined note and the raw bytes beside it are evidence and
  //  explanation of the same run, and splitting them across two versions would
  //  let a reader find either one without the other. ^decision ^one-act-one-version>}
  const all = typeof absolutePath === "string" ? [absolutePath] : [...absolutePath];
  const path = all[0] ?? "";
  const repoRelative = all.map((p) => relative(store.root, p).split("\\").join("/"));
  const opened = openLibrary(store.root, systemGitRunner);
  if (!opened.ok) {
    return { path, version: null, committed: false, note: "not a Writ library — saved without a version" };
  }
  const message: WritMessage = { verb: "track", subject, meta: { ...meta } };
  const outcome = commitPaths(opened.library, repoRelative, message);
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
