/**
 * `@soverain/reckon` — what an assigned run leaves behind.
 *
 * {<A note is a SEPARATE renown document, not the task's body. Two runners
 * answering the same brief is the whole point — comparing them over time is
 * why both fire — and a body can hold one of them. A task record that grew a
 * thousand lines of research would also stop being a to-do record, which is
 * the one thing it has to remain. ^decision ^notes-are-their-own-records>}
 *
 * {<Nothing unparseable enters the corpus AS IF it were renown. The agent's
 * output is parsed before it is filed; output that does not parse is written
 * beside the note as `.raw` and the note says so. A corpus whose documents
 * mostly parse is a corpus every query silently under-reports.
 * ^invariant ^parse-before-you-file>}
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  markdownProfile,
  parseDocument,
  writtenTags,
  type DocumentId,
  type RagId,
  type SequenceId,
} from "@soverain/renown-core";

import { escapeProse, type Task } from "./model.js";
import { commitFile, type SaveOutcome, type Store } from "./store.js";
import type { Note } from "./runner.js";

export const NOTES_DIR = "notes";
export const NOTE_SCHEMA = "soverain/reckon-note@1";

/** A filename-safe instant: `2026-08-29T14-02-11Z`. */
export function stampOf(iso: string): string {
  return iso.replace(/\.\d+Z$/, "Z").replace(/:/g, "-");
}

export function noteRelativePath(taskId: string, stamp: string, agent: string): string {
  return `${NOTES_DIR}/${taskId}/${stamp}-${agent}.rn`;
}

export function notesDirFor(store: Store, taskId: string): string {
  return join(store.root, NOTES_DIR, taskId);
}

/** Every note filed for a task, oldest first. */
export function listNotes(store: Store, taskId: string): readonly string[] {
  const dir = notesDirFor(store, taskId);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => n.endsWith(".rn")).sort();
}

// ─── the vocabulary check ────────────────────────────────────────────────────

/**
 * {<The vocabulary is CHECKED, never enforced. A rag the agent invented is kept
 * — never discarded — and reported on the note as `^novel-rag`, because a novel
 * rag is the signal that the vocabulary needs a word. Dropping it would destroy
 * the only evidence that the list is incomplete, and rejecting the note over it
 * would teach the agent to write blandly. ^decision ^check-do-not-constrain>}
 */
export function vocabularyRags(vocabulary: string | null): readonly string[] {
  if (vocabulary === null) return [];
  return [...new Set([...vocabulary.matchAll(/`\^([a-z][a-z0-9-]*)`/g)].map((m) => m[1] ?? ""))]
    .filter((r) => r !== "")
    .sort();
}

export interface RagReading {
  readonly used: readonly string[];
  /** Rags the agent wrote that the vocabulary does not name. Kept, and flagged. */
  readonly novel: readonly string[];
}

/** Structural rags the note's own header carries; not the agent's vocabulary. */
const STRUCTURAL = new Set(["note", "reckon", "kind", "project", "novel-rag", "quarantined"]);

export function readRags(body: string, vocabulary: string | null): RagReading {
  const outcome = parseDocument(body, {
    documentId: "note.rn" as DocumentId,
    profile: markdownProfile,
  });
  if (!outcome.ok) return { used: [], novel: [] };
  const known = new Set(vocabularyRags(vocabulary));
  // {<Only REAL sequences are walked. `graph.sequences` also holds the virtual
  //  nodes renown mints for rag occurrences, and `writtenTags` refuses one by
  //  name — which is how a live run first surfaced this: an agent's answer
  //  parsed, and reading its rags threw. `ragIds` is the graph's own answer to
  //  which is which, so this asks it rather than inferring from `virtualKind`,
  //  which distinguishes something else. ^regression ^walk-text-not-occurrences>}
  const used = new Set<string>();
  for (const [id] of outcome.graph.sequences) {
    if (outcome.graph.ragIds.has(id as unknown as RagId)) continue;
    for (const pair of writtenTags(outcome.graph, id as SequenceId)) used.add(pair.name);
  }
  const all = [...used].filter((r) => !STRUCTURAL.has(r)).sort();
  return { used: all, novel: all.filter((r) => known.size > 0 && !known.has(r)) };
}

// ─── filing ──────────────────────────────────────────────────────────────────

export interface Filing {
  readonly path: string;
  readonly outcome: SaveOutcome | null;
  /** Set when the agent's output did not parse and was filed as `.raw`. */
  readonly quarantined: string | null;
  readonly rags: RagReading;
}

function header(
  note: Note,
  task: Task,
  rags: RagReading,
  quarantined: boolean,
  saw: readonly string[],
): string {
  const line = (k: string, v: string): string => `${k}: ${escapeProse(v)}\n`;
  let head = "";
  head += line("record", "reckon-note");
  head += line("schema", NOTE_SCHEMA);
  head += line("task", note.taskId);
  head += line("runner", note.runner);
  head += line("agent", note.agent);
  head += line("resolved", note.stamp);
  if (note.revision !== null) head += line("revision", note.revision);
  head += line("exit", String(note.exitCode ?? "none"));
  // {<What this run could see when it ran — the notes already filed for this
  //  task. It is what makes two differing answers to one brief readable: same
  //  `saw:`, and the agent changed its mind; longer `saw:`, and it was told
  //  more. ^invariant ^a-note-records-what-it-saw>}
  if (saw.length > 0) head += line("saw", saw.join(", "));

  // {<A note inherits the TASK's rags — its project, its contexts, its kinds —
  //  so a query for `#wellness` finds both the task and everything worked out
  //  for it. Without that the corpus has two disconnected halves and the
  //  structural search this whole design is for stops at the task boundary.
  //  ^invariant ^the-note-is-in-the-corpus>}
  const tags = ["^note", "^reckon"];
  if (task.project !== null) tags.push(`^project(${task.project})`);
  for (const tag of task.tags) tags.push(`^${tag}`);
  if (quarantined) tags.push("^quarantined");
  for (const novel of rags.novel) tags.push(`^novel-rag(${novel})`);

  return `{<${head}\n${tags.join(" ")}>}\n`;
}

/**
 * File one run's output. Parses first: a body that does not parse is written
 * beside the note as `.raw` and the note records the failure instead of
 * pretending to carry renown.
 */
export function fileNote(
  store: Store,
  note: Note,
  task: Task,
  vocabulary: string | null,
): Filing {
  const saw = listNotes(store, note.taskId);
  const dir = notesDirFor(store, note.taskId);
  mkdirSync(dir, { recursive: true });

  const relative = noteRelativePath(note.taskId, note.stamp, note.agent);
  const path = join(store.root, relative);

  const parsed = parseDocument(note.body, {
    documentId: relative as DocumentId,
    profile: markdownProfile,
  });
  const broken = parsed.ok ? null : parsed.diagnostics[0]?.message ?? "the output does not parse as renown";
  const rags = broken === null ? readRags(note.body, vocabulary) : { used: [], novel: [] };

  const paths = [path];
  if (broken !== null) {
    // The raw bytes are never thrown away — they are the evidence of what the
    // agent actually said, and the only way to recover the work by hand.
    const rawRelative = relative.replace(/\.rn$/, ".raw");
    writeFileSync(join(store.root, rawRelative), note.body, "utf8");
    paths.push(join(store.root, rawRelative));
  }

  const body = broken === null
    ? note.body
    : `The run produced output that is not renown, so it is not filed as renown.\n` +
      `The bytes are beside this note, unaltered.\n\n` +
      `  reason  ${escapeProse(broken)}\n` +
      `  raw     ${relative.replace(/\.rn$/, ".raw")}\n`;

  writeFileSync(path, `${header(note, task, rags, broken !== null, saw)}\n${body}`, "utf8");

  const outcome = commitFile(
    store,
    paths,
    `reckon: ${note.agent} on ${note.taskId}${broken === null ? "" : " (quarantined)"}`,
  );
  return { path: relative, outcome, quarantined: broken, rags };
}

/** What a filed note says in one line, for the transcript above the block. */
export function noteSummary(filing: Filing, note: Note): string {
  if (filing.quarantined !== null) return `${note.agent}: output quarantined — ${filing.quarantined}`;
  const novel = filing.rags.novel.length === 0 ? "" : `, ${String(filing.rags.novel.length)} novel`;
  return `${note.agent}: ${String(filing.rags.used.length)} rags${novel} — ${filing.path}`;
}

export function readNote(store: Store, taskId: string, name: string): string {
  return readFileSync(join(notesDirFor(store, taskId), name), "utf8");
}
