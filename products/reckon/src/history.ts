/**
 * `@soverain/reckon` — completion over time.
 *
 * This module is the answer to the design question reckon exists to settle:
 * is completion a rag, or is it a new Writ version? It is both, and the two
 * are not redundant — they are the two axes of one structure.
 *
 *   - The RAG is the value. `^completion0.5` is a fact about the task as it
 *     stands, indexed by `@soverain/renown-index` and answerable in O(1) for
 *     exact matches or through the R*-tree for ranges. This is how you ask
 *     "what is half-done right now".
 *   - The VERSION is the line. Every save is a Writ version, so the sequence
 *     of a task's versions is its history, with no separate event log to keep
 *     honest. This is how you ask "when did this become half-done".
 *
 * Reading the rag AT each version is what joins them, and it costs nothing new:
 * Writ hands back the bytes of the record at that version and renown parses
 * them exactly as it parses the working tree. That is the same technique
 * `@soverain/renown-identity`'s `binding.ts` uses to resolve which definition
 * was active at a historical version — reckon is not inventing a mechanism,
 * it is applying an established one.
 *
 * The boundary this module does NOT cross: there is no index over history.
 * `renown-index` indexes a working tree — its `documents` table is keyed by
 * (corpus, path) with no version column. So "which tasks were half-done last
 * Tuesday" is a snapshot-and-scan (`completionAcross`), not an index probe,
 * and it is deliberately O(tasks) rather than pretending to be cheap.
 */
import {
  desk,
  deskHistory,
  openLibrary,
  readBlobText,
  snapshotDeskAt,
  systemGitRunner,
  type Library,
  type SnapshotOutcome,
} from "./writ.js";

import { completionPoint, parseTask, type Completion } from "./model.js";
import { TASKS_DIR, repoRelativeTaskPath, type Store } from "./store.js";

export interface CompletionPoint {
  /** The Writ version in which the record held this completion. */
  readonly version: string;
  readonly recordedAt: string;
  readonly subject: string;
  readonly completion: Completion;
  /** The midpoint reading, for ordering and rendering. */
  readonly value: number;
}

export interface HistoryOutcome {
  readonly points: readonly CompletionPoint[];
  /** Set when history could not be read at all; `points` is then empty. */
  readonly note: string | null;
}

function tasksDesk() {
  return desk({
    name: "reckon-tasks",
    pattern: `${TASKS_DIR}/**/*.rn`,
    guidance: "Every reckon task record. Completion is read off each version of a record.",
  });
}

function openTaskLibrary(store: Store): { readonly library: Library } | { readonly note: string } {
  const opened = openLibrary(store.root, systemGitRunner);
  if (!opened.ok) return { note: "not a Writ library — no versions to read" };
  return { library: opened.library };
}

/**
 * The completion line of one task: every version in which its record changed,
 * with the completion the record carried at that version, oldest first.
 */
export function completionHistory(store: Store, id: string, limit = 500): HistoryOutcome {
  const opened = openTaskLibrary(store);
  if (!("library" in opened)) return { points: [], note: opened.note };
  const library = opened.library;

  const history = deskHistory(library, tasksDesk(), limit);
  if (!history.ok) {
    const first = history.errors[0];
    return { points: [], note: `Writ could not read history${first === undefined ? "" : `: ${first.code} ${first.message}`}` };
  }

  const path = repoRelativeTaskPath(store, id);
  const points: CompletionPoint[] = [];

  for (const entry of history.entries) {
    const change = entry.changes.find((c) => c.path === path);
    if (change === undefined || change.afterBlobSha === null) continue;

    const blob = readBlobText(library, change.afterBlobSha);
    if (!blob.ok) continue;

    let completion: Completion;
    try {
      completion = parseTask(path, blob.text).completion;
    } catch {
      // A version whose record does not parse is not a completion reading.
      // It is skipped rather than guessed at; `renown check` is where a
      // malformed record gets reported, not here.
      continue;
    }
    points.push({
      version: entry.commitId,
      recordedAt: entry.authoredAt,
      subject: entry.subject,
      completion,
      value: completionPoint(completion),
    });
  }

  points.reverse(); // deskHistory yields newest-first; a line reads oldest-first.
  return { points, note: null };
}

export interface AsOfTask {
  readonly id: string;
  readonly title: string;
  readonly completion: Completion;
  readonly value: number;
}

export interface AsOfOutcome {
  readonly tasks: readonly AsOfTask[];
  readonly note: string | null;
}

/**
 * Every task's completion as of a Writ version — the cross-axis query, and the
 * expensive one. It reads the desk snapshot at that version and parses each
 * record; there is no index behind it, by design (see the module note).
 */
export function completionAcross(store: Store, treeish: string): AsOfOutcome {
  const opened = openTaskLibrary(store);
  if (!("library" in opened)) return { tasks: [], note: opened.note };
  const library = opened.library;

  const snapshot = snapshotAt(library, treeish);
  if ("note" in snapshot) return { tasks: [], note: snapshot.note };

  const tasks: AsOfTask[] = [];
  for (const member of snapshot.members) {
    const blob = readBlobText(library, member.blobSha);
    if (!blob.ok) continue;
    try {
      const task = parseTask(member.path, blob.text);
      tasks.push({
        id: task.id,
        title: task.title,
        completion: task.completion,
        value: completionPoint(task.completion),
      });
    } catch {
      continue;
    }
  }
  tasks.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { tasks, note: null };
}

function snapshotAt(
  library: Library,
  treeish: string,
): { readonly members: readonly { readonly path: string; readonly blobSha: string }[] } | { readonly note: string } {
  const outcome: SnapshotOutcome = snapshotDeskAt(library, tasksDesk(), treeish);
  if (!outcome.ok) {
    const first = outcome.errors[0];
    return { note: `Writ could not snapshot \`${treeish}\`${first === undefined ? "" : `: ${first.code} ${first.message}`}` };
  }
  return { members: outcome.snapshot.members };
}
