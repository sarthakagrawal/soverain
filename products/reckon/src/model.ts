/**
 * `@soverain/reckon` — the task record: its bytes, and the reading of them.
 *
 * A reckon task is an ordinary renown document. It carries exactly one
 * top-level sequence whose text is `key: value` header lines, a blank line,
 * and free prose; the sequence's rags are the task's queryable state. Nothing
 * here re-implements renown: parsing is `@soverain/renown-core`'s
 * `parseDocument`, and the tag reading is `writtenTags` + `metaTree`. This
 * module owns only the *convention* — which keys exist, and how a date becomes
 * a modifier.
 *
 * The record shape deliberately mirrors `design-questions/FORMAT.rn`'s
 * `soverain/design-question@1`, so a decision task and a design question are
 * the same sequence read two ways.
 */
import { kindsIn } from "./kinds.js";
import {
  isRagNameForVersion,
  markdownProfile,
  metaTree,
  parseDocument,
  writtenTags,
  type DocumentId,
  type Modifier,
  type RagId,
  type RenownGraph,
  type SequenceId,
} from "@soverain/renown-core";

export const RECORD_SCHEMA = "soverain/reckon-task@1";

export type TaskKind = "task" | "decision";

/**
 * Completion is a renown modifier, not a status enum. A scalar is a point
 * claim; an interval is honest uncertainty ("somewhere between a third and a
 * half done") and matches field-mode queries exactly as a scalar does.
 */
export type Completion =
  | { readonly kind: "scalar"; readonly value: string }
  | {
      readonly kind: "interval";
      readonly lower: string;
      readonly upper: string;
      readonly lowerClosed: boolean;
      readonly upperClosed: boolean;
    };

export interface Task {
  readonly id: string;
  readonly title: string;
  readonly kind: TaskKind;
  readonly created: string;
  readonly due: string | null;
  /**
   * {<`defer` is the date the task WAKES UP; `due` is the date it is wanted
   * by. They are two different promises and a to-do tool that conflates them
   * makes you carry the difference in your head: everything you cannot start
   * yet sits in the list looking like everything you have not started.
   * ^decision ^defer-is-not-due>}
   */
  readonly defer: string | null;
  /**
   * The task this one waits behind. A chain is this link repeated — reckon
   * keeps no separate list object, because a list of tasks that had its own
   * identity would be a second thing to keep in step with the tasks.
   */
  readonly after: string | null;
  readonly completion: Completion;
  /** Per-task ladder, held as a meta-tag on `^completion`; meta-tags never flow. */
  readonly rungs: readonly string[] | null;
  readonly priority: string | null;
  /** Free rags — person handles, places, anything the corpus already knows. */
  readonly tags: readonly string[];
  /**
   * {<A project is ONE named thing a task belongs to, where contexts are a set
   * of many. That is why it gets its own sigil and its own slot rather than
   * being a rag by convention: "which project is this" has exactly one answer,
   * and a field that can only hold one answer is what stops a task drifting
   * into two projects at once. ^decision ^a-project-is-singular>}
   */
  readonly project: string | null;
  readonly body: string;
  /** Decision fields; null on a plain task. Named as in `soverain/design-question@1`. */
  readonly question: string | null;
  readonly options: readonly string[];
  readonly recommendation: string | null;
  readonly defaultIfUnanswered: string | null;
  readonly answer: string | null;
}

/** `RK005` is the assignment side: a runner that cannot act, or a brief that will not read. */
/** `RK006` is the saved-list side: a name that collides, or a document that will not read. */
export type ReckonCode = "RK001" | "RK002" | "RK003" | "RK004" | "RK005" | "RK006";

export class ReckonError extends Error {
  readonly code: ReckonCode;
  constructor(code: ReckonCode, message: string) {
    super(message);
    this.name = "ReckonError";
    this.code = code;
  }
}

// ─── escapes ─────────────────────────────────────────────────────────────────
// Prose written by a human or an agent is arbitrary bytes; renown's three
// delimiters must survive it. These are renown-spec §3.1 escapes — the same
// ones `renown adopt` writes — so an escaped body round-trips through `strip`.

export function escapeProse(text: string): string {
  return text.replace(/\^/g, "\\^").replace(/\{</g, "\\{<").replace(/>\}/g, "\\>}");
}

export function unescapeProse(text: string): string {
  return text.replace(/\\>\}/g, ">}").replace(/\\\{</g, "{<").replace(/\\\^/g, "^");
}

// ─── dates ───────────────────────────────────────────────────────────────────
// Renown modifiers are reals; a date is not one. Reckon encodes a date as days
// since 1970-01-01 UTC on the `epoch-day` interval-scale dimension, which is
// what makes "due in the next week" an R*-tree interval query rather than a
// scan. The human-readable `due:` line stays authoritative for display and is
// rewritten from the same value on every save, so the two cannot drift.

const MS_PER_DAY = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function epochDayOf(isoDate: string): number {
  if (!ISO_DATE.test(isoDate)) {
    throw new ReckonError("RK001", `due date must be YYYY-MM-DD, got \`${isoDate}\``);
  }
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(ms)) throw new ReckonError("RK001", `\`${isoDate}\` is not a real date`);
  return Math.floor(ms / MS_PER_DAY);
}

export function isoDateOfEpochDay(day: number): string {
  const iso = new Date(day * MS_PER_DAY).toISOString();
  return iso.slice(0, 10);
}

// ─── completion ──────────────────────────────────────────────────────────────

export function scalarCompletion(value: string): Completion {
  return { kind: "scalar", value: normalizeDecimal(value, "completion") };
}

/** Canonicalization proper belongs to renown-core; this only rejects what is not a decimal. */
function normalizeDecimal(raw: string, field: string): string {
  const trimmed = raw.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    throw new ReckonError("RK001", `${field} must be a decimal, got \`${raw}\``);
  }
  return trimmed;
}

export function completionInUnit(completion: Completion): boolean {
  const bounds = completion.kind === "scalar"
    ? [completion.value, completion.value]
    : [completion.lower, completion.upper];
  return bounds.every((b) => {
    const n = Number(b);
    return Number.isFinite(n) && n >= 0 && n <= 1;
  });
}

/** The point reading of a completion — an interval reports its midpoint. */
export function completionPoint(completion: Completion): number {
  if (completion.kind === "scalar") return Number(completion.value);
  return (Number(completion.lower) + Number(completion.upper)) / 2;
}

export function isDone(completion: Completion): boolean {
  return completionPoint(completion) >= 1;
}

// ─── kinds ───────────────────────────────────────────────────────────────────

/**
 * {<A task's kinds are DERIVED from its title and are not a field of their own.
 * The caret stays in the sentence, so the sentence already holds the whole
 * fact; a second copy on the record would be a second thing to keep in step,
 * and the copy would win or lose an argument with the title that nobody
 * intended to have. The `kinds:` header and the `^kind(...)` rags are
 * projections rewritten from the title on every save — exactly what `due:` and
 * `^due<epochDay>` already are to each other. The consequence, stated: retitle
 * a task and its kinds move with the words. ^decision ^the-title-is-the-authority>}
 */
export function kindsOf(task: Task): readonly string[] {
  return kindsIn(task.title);
}

// ─── waiting ─────────────────────────────────────────────────────────────────

/**
 * {<Whether a task is ready is DERIVED on every read, never stored. A stored
 * `blocked` flag would be a second copy of a fact that changes without anyone
 * touching the record — the calendar moves, the task before it gets finished —
 * and the copy would be stale exactly when it mattered. The cost is one pass
 * over the list per redraw, which is nothing next to a list that lies about
 * what you can start. ^invariant ^readiness-is-derived>}
 */
export type Wait =
  | { readonly kind: "ready" }
  | { readonly kind: "deferred"; readonly until: string }
  | { readonly kind: "after"; readonly id: string; readonly title: string };

export const READY: Wait = { kind: "ready" };

/**
 * What a task is waiting for. `before` is the task named by `after:`, or null
 * when it names nothing — or names a record that has since been dropped, which
 * reads as ready: a chain whose head no longer exists must not leave its tail
 * unreachable forever.
 */
export function waitingOn(task: Task, today: string, before: Task | null): Wait {
  if (isDone(task.completion)) return READY;
  if (before !== null && !isDone(before.completion)) {
    return { kind: "after", id: before.id, title: before.title };
  }
  if (task.defer !== null && task.defer > today) return { kind: "deferred", until: task.defer };
  return READY;
}

/** Every task's wait state, resolved against the others. */
export function waitStates(
  tasks: readonly Task[],
  today: string,
): ReadonlyMap<string, Wait> {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return new Map(tasks.map((t) => [t.id, waitingOn(t, today, t.after === null ? null : byId.get(t.after) ?? null)]));
}

/**
 * A bare suffix modifier admits only an INTEGER (`^wink5`); every other real
 * must be written in bracket form, where a one-element interval canonicalizes
 * to a scalar (`^prio[0.8]` is the scalar 0.8). Discovered against
 * `parseRagLexeme`, not assumed — `^prio0.8` lexes as the bare name `prio` with
 * the modifier `0` and leaves `.8` behind as prose.
 */
function scalarModifierText(value: string): string {
  return /^-?\d+$/.test(value) ? value : `[${value}]`;
}

function completionLexeme(completion: Completion, rungs: readonly string[] | null): string {
  const modifier = completion.kind === "scalar"
    ? scalarModifierText(completion.value)
    : `${completion.lowerClosed ? "[" : "("}${completion.lower},${completion.upper}${completion.upperClosed ? "]" : ")"}`;
  const meta = rungs === null || rungs.length === 0 ? "" : `(rungs{${[...rungs].join(",")}})`;
  return `^completion${modifier}${meta}`;
}

// ─── serialize ───────────────────────────────────────────────────────────────

function headerLine(key: string, value: string): string {
  return `${key}: ${escapeProse(value)}\n`;
}

export function serializeTask(task: Task): string {
  let header = "";
  header += headerLine("record", "reckon");
  header += headerLine("schema", RECORD_SCHEMA);
  header += headerLine("id", task.id);
  header += headerLine("title", task.title);
  header += headerLine("kind", task.kind);
  header += headerLine("created", task.created);
  if (task.due !== null) header += headerLine("due", task.due);
  if (task.defer !== null) header += headerLine("defer", task.defer);
  if (task.after !== null) header += headerLine("after", task.after);
  if (task.project !== null) header += headerLine("project", task.project);
  // The plural is the kinds of WORK the title marks with `^`; the singular
  // `kind:` two lines up is `task` or `decision`. They are different questions
  // and the header names are one letter apart, which is the price of using the
  // word the request uses for both.
  const kinds = kindsOf(task);
  if (kinds.length > 0) header += headerLine("kinds", kinds.join(", "));
  if (task.kind === "decision") {
    if (task.question !== null) header += headerLine("question", task.question);
    if (task.options.length > 0) header += headerLine("options", task.options.join(" || "));
    if (task.recommendation !== null) header += headerLine("recommendation", task.recommendation);
    if (task.defaultIfUnanswered !== null) {
      header += headerLine("defaultIfUnanswered", task.defaultIfUnanswered);
    }
    header += headerLine("answer", task.answer ?? "");
  }

  const rags: string[] = ["^reckon", completionLexeme(task.completion, task.rungs)];
  if (task.priority !== null) rags.push(`^prio${scalarModifierText(task.priority)}`);
  if (task.due !== null) rags.push(`^due${String(epochDayOf(task.due))}`);
  if (task.defer !== null) rags.push(`^defer${String(epochDayOf(task.defer))}`);
  // {<`^after` is a BARE rag and the id lives on the `after:` header, because a
  // renown modifier is a real and a task id is not. The rag still earns its
  // place: `renown query '^after'` answers "what is waiting on something",
  // which is the question a chain makes worth asking. ^constraint ^after-is-a-bare-rag>}
  if (task.after !== null) rags.push("^after");
  // {<The project is a bare META-tag under `^project` — `^project(reckon)` —
  // because a renown modifier is a real and a project name is a word. The
  // meta-tree already carries exactly this shape for `^completion`'s rungs, so
  // the encoding is one the corpus can already read, and meta-tags never flow,
  // which is right: a project is a fact about this record and not something a
  // sequence beneath it inherits. ^decision ^project-is-a-meta-tag>}
  if (task.project !== null) rags.push(`^project(${task.project})`);
  // {<Each kind goes on twice, and the two say different things. `^kind(buy)`
  // is the meta-tag form `^project(name)` already uses, so a query can ask
  // "what is assigned" without knowing the vocabulary of kinds; the bare `^buy`
  // beside it is what makes `renown query '^buy'` reach across the whole corpus
  // — the task and everything an assignment ever works out for it — with one
  // word. ^decision ^two-rags-two-questions>}
  for (const kind of kinds) rags.push(`^${kind}`, `^kind(${kind})`);
  if (task.kind === "decision") rags.push("^decision");
  // {<The serializer is the LAST gate before bytes, so a tag that is not a rag
  // name is refused here rather than written. The check is renown's own scanner
  // at the version a reckon record is written in — 1.0, which has no uppercase
  // rag letters — because a second, hand-rolled opinion about what a name is
  // would eventually disagree with the reader and the disagreement would be a
  // file on disk. ^invariant ^never-write-what-we-cannot-read>}
  for (const tag of task.tags) {
    // {<A word named as BOTH a kind and a context is one rag, written once, and
    // the kind reading is the one that survives the round trip. `^buy a
    // kettlebell @buy` is a person saying the same word twice, not two facts,
    // and a rag line carrying `^buy ^buy` would be a record whose duplicate the
    // corpus would carry forever. ^consequence ^a-kind-and-a-context-are-one-rag>}
    if (kinds.includes(tag)) continue;
    if (!isRagNameForVersion(tag, "renown/1.0")) {
      throw new ReckonError("RK001", `\`${tag}\` is not a rag name — lowercase letters, digits and dashes`);
    }
    rags.push(`^${tag}`);
  }

  const body = task.body.trim() === "" ? "" : `\n${escapeProse(task.body.trim())}\n`;
  return `{<${header}${body}\n${rags.join(" ")}>}\n`;
}

// ─── parse ───────────────────────────────────────────────────────────────────

interface ReadRags {
  readonly completion: Completion;
  readonly rungs: readonly string[] | null;
  readonly priority: string | null;
  readonly project: string | null;
  readonly free: readonly string[];
}

const STRUCTURAL = new Set([
  "reckon", "completion", "prio", "due", "defer", "after", "project", "decision", "kind",
]);

function modifierDecimal(modifier: Modifier | null): string | null {
  if (modifier === null) return null;
  return modifier.kind === "scalar" ? modifier.value : null;
}

function readRags(graph: RenownGraph, seqId: SequenceId): ReadRags {
  let completion: Completion | null = null;
  let rungs: readonly string[] | null = null;
  let priority: string | null = null;
  let project: string | null = null;
  const kinds = new Set<string>();
  const free: string[] = [];

  for (const pair of writtenTags(graph, seqId)) {
    if (pair.name === "completion") {
      const modifier = pair.modifier;
      if (modifier === null) {
        throw new ReckonError("RK002", "`^completion` carries no value");
      }
      if (modifier.kind === "scalar") {
        completion = { kind: "scalar", value: modifier.value };
      } else if (modifier.kind === "interval") {
        completion = {
          kind: "interval",
          lower: modifier.lower,
          upper: modifier.upper,
          lowerClosed: modifier.lowerClosed,
          upperClosed: modifier.upperClosed,
        };
      } else {
        throw new ReckonError("RK002", "`^completion` must be a scalar or an interval, not a set");
      }
      const meta = metaTree(graph, pair.occurrence as RagId).children.find((c) => c.name === "rungs");
      if (meta !== undefined && meta.modifier !== null && meta.modifier.kind === "set") {
        rungs = [...meta.modifier.values];
      }
      continue;
    }
    if (pair.name === "prio") {
      priority = modifierDecimal(pair.modifier);
      continue;
    }
    if (pair.name === "project") {
      project = metaTree(graph, pair.occurrence as RagId).children[0]?.name ?? null;
      continue;
    }
    if (pair.name === "kind") {
      const named = metaTree(graph, pair.occurrence as RagId).children[0]?.name;
      if (named !== undefined) kinds.add(named);
      continue;
    }
    if (!STRUCTURAL.has(pair.name)) free.push(pair.name);
  }

  if (completion === null) throw new ReckonError("RK002", "the record carries no `^completion` rag");
  // {<The bare `^buy` beside `^kind(buy)` is the SAME fact said for a different
  // query, so the reader drops it rather than handing it back as a context.
  // Without this the round trip grows a context on every save — `^buy` written,
  // read back as a free rag, written again beside the kind — and a task would
  // arrive at a dozen contexts nobody typed. ^invariant ^a-kind-rag-is-not-a-context>}
  return { completion, rungs, priority, project, free: free.filter((tag) => !kinds.has(tag)) };
}

/**
 * A reckon record is the document's single depth-1 sequence. `Sequence` is the
 * tuple `[parent, value, rags]` (renown-core types.ts:35), so a depth-1
 * sequence is one whose parent is the (virtual) document root.
 */
function topLevelSequence(graph: RenownGraph, documentRootId: SequenceId): SequenceId {
  const tops: SequenceId[] = [];
  for (const [id, record] of graph.sequences) {
    if (record.virtualKind === null && record.sequence[0] === documentRootId) tops.push(id);
  }
  const first = tops[0];
  if (first === undefined) {
    throw new ReckonError("RK003", "the document holds no sequence — a reckon record must be exactly one");
  }
  if (tops.length > 1) {
    throw new ReckonError("RK003", `a reckon record must be exactly one sequence; found ${String(tops.length)}`);
  }
  return first;
}

export function parseTask(path: string, source: string): Task {
  const outcome = parseDocument(source, { documentId: path as DocumentId, profile: markdownProfile });
  if (!outcome.ok) {
    const first = outcome.diagnostics[0];
    throw new ReckonError("RK003", `${path} does not parse as renown${first === undefined ? "" : `: ${first.code} ${first.message}`}`);
  }
  const graph = outcome.graph;
  const seqId = topLevelSequence(graph, outcome.documentRootId);
  const record = graph.sequences.get(seqId);
  if (record === undefined) throw new ReckonError("RK003", "the record sequence vanished");

  const text = record.sequence[1];
  const lines = text.split("\n");
  const header = new Map<string, string>();
  let bodyStart = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (line.trim() === "") { bodyStart = i + 1; break; }
    const colon = line.indexOf(":");
    if (colon === -1) { bodyStart = i; break; }
    header.set(line.slice(0, colon).trim(), unescapeProse(line.slice(colon + 1).trim()));
  }
  const body = unescapeProse(lines.slice(bodyStart).join("\n").trim());

  const required = (key: string): string => {
    const value = header.get(key);
    if (value === undefined) throw new ReckonError("RK004", `${path} has no \`${key}:\` line`);
    return value;
  };

  const kindRaw = header.get("kind") ?? "task";
  if (kindRaw !== "task" && kindRaw !== "decision") {
    throw new ReckonError("RK004", `kind must be \`task\` or \`decision\`, got \`${kindRaw}\``);
  }

  const rags = readRags(graph, seqId);
  const optionsRaw = header.get("options");
  const answerRaw = header.get("answer");

  return {
    id: required("id"),
    title: required("title"),
    kind: kindRaw,
    created: required("created"),
    due: header.get("due") ?? null,
    defer: header.get("defer") ?? null,
    after: header.get("after") ?? null,
    completion: rags.completion,
    rungs: rags.rungs,
    priority: rags.priority,
    // The header is the authority — it survives an id that the rag encoding
    // could not hold — and the rag is what `renown query` reads.
    project: header.get("project") ?? rags.project,
    tags: rags.free,
    body,
    question: header.get("question") ?? null,
    options: optionsRaw === undefined || optionsRaw.trim() === ""
      ? []
      : optionsRaw.split("||").map((o) => o.trim()).filter((o) => o !== ""),
    recommendation: header.get("recommendation") ?? null,
    defaultIfUnanswered: header.get("defaultIfUnanswered") ?? null,
    answer: answerRaw === undefined || answerRaw.trim() === "" ? null : answerRaw,
  };
}
