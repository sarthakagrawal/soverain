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
import {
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
  readonly completion: Completion;
  /** Per-task ladder, held as a meta-tag on `^completion`; meta-tags never flow. */
  readonly rungs: readonly string[] | null;
  readonly priority: string | null;
  /** Free rags — project handles, person handles, anything the corpus already knows. */
  readonly tags: readonly string[];
  readonly body: string;
  /** Decision fields; null on a plain task. Named as in `soverain/design-question@1`. */
  readonly question: string | null;
  readonly options: readonly string[];
  readonly recommendation: string | null;
  readonly defaultIfUnanswered: string | null;
  readonly answer: string | null;
}

export type ReckonCode = "RK001" | "RK002" | "RK003" | "RK004";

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
  if (task.kind === "decision") rags.push("^decision");
  for (const tag of task.tags) rags.push(`^${tag}`);

  const body = task.body.trim() === "" ? "" : `\n${escapeProse(task.body.trim())}\n`;
  return `{<${header}${body}\n${rags.join(" ")}>}\n`;
}

// ─── parse ───────────────────────────────────────────────────────────────────

interface ReadRags {
  readonly completion: Completion;
  readonly rungs: readonly string[] | null;
  readonly priority: string | null;
  readonly free: readonly string[];
}

const STRUCTURAL = new Set(["reckon", "completion", "prio", "due", "decision"]);

function modifierDecimal(modifier: Modifier | null): string | null {
  if (modifier === null) return null;
  return modifier.kind === "scalar" ? modifier.value : null;
}

function readRags(graph: RenownGraph, seqId: SequenceId): ReadRags {
  let completion: Completion | null = null;
  let rungs: readonly string[] | null = null;
  let priority: string | null = null;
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
    if (!STRUCTURAL.has(pair.name)) free.push(pair.name);
  }

  if (completion === null) throw new ReckonError("RK002", "the record carries no `^completion` rag");
  return { completion, rungs, priority, free };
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
    completion: rags.completion,
    rungs: rags.rungs,
    priority: rags.priority,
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
