/**
 * {<Retrieval telemetry: an append-only JSONL ledger of paired grep-vs-structured
 * searches, keyed by the agent's task. The design is DELIBERATELY thin — one
 * `appendFileSync` line per query, no index, no fsync, no synchronous analysis
 * in the hot path — so recording never taxes the agent doing real work. Reading
 * and summarizing are a separate, offline concern (`retrieval-report`). The
 * ledger lives under `fleet/.local/` (git-ignored operational data), overridable
 * by `SOVERAIN_RETRIEVAL_LEDGER`. This exists because grep and structured search
 * now run TOGETHER, permanently — no replacement is planned — and we want to
 * answer, later and cheaply, what each one finds and how useful it is.
 * ^decision ^contract ^why>}
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

/** One paired-search observation. Paths are repo-root-relative and sorted. */
export interface RetrievalEvent {
  /** ISO-8601 instant the search ran. */
  readonly ts: string;
  /** What the agent was doing — from `--task` or `SOVERAIN_TASK`; else "unattributed". */
  readonly task: string;
  /** The natural-language question handed to structured recall. */
  readonly query: string;
  /** The literal/regex pattern handed to grep. */
  readonly grepPattern: string;
  /** The corpus root the structured index covered (repo-root-relative). */
  readonly corpusRoot: string;
  readonly grep: { readonly count: number; readonly ms: number; readonly paths: readonly string[] };
  readonly structured: {
    readonly count: number;
    readonly ms: number;
    readonly paths: readonly string[];
  };
  /** Found by grep, missed by structured. */
  readonly onlyGrep: readonly string[];
  /** Found by structured, missed by grep — the "structure saw something grep didn't" signal. */
  readonly onlyStructured: readonly string[];
  /** Found by both. */
  readonly both: readonly string[];
  /** Jaccard overlap of the two path sets (1 = identical, 0 = disjoint). */
  readonly overlap: number;
}

const DEFAULT_LEDGER = "fleet/.local/retrieval-telemetry.jsonl";

/** The active ledger path: `SOVERAIN_RETRIEVAL_LEDGER` or the git-ignored default. */
export function ledgerPath(env: Readonly<Record<string, string | undefined>>): string {
  const override = env["SOVERAIN_RETRIEVAL_LEDGER"];
  return override !== undefined && override.length > 0 ? override : DEFAULT_LEDGER;
}

/**
 * {<Append one event as a single line. `mkdirSync(recursive)` is idempotent and
 * cheap; `appendFileSync` is one open-append-close with no forced fsync. A write
 * failure must never break the caller's search, so this swallows I/O errors and
 * reports them through the return value instead of throwing. ^decision ^why>}
 */
export function appendRetrievalEvent(
  event: RetrievalEvent,
  env: Readonly<Record<string, string | undefined>>,
): { ok: true } | { ok: false; error: string } {
  const path = ledgerPath(env);
  try {
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `${JSON.stringify(event)}\n`, "utf8");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Parse every well-formed line of the ledger; malformed lines are skipped, not fatal. */
export function readRetrievalEvents(path: string): RetrievalEvent[] {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return [];
  }
  const events: RetrievalEvent[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      events.push(JSON.parse(trimmed) as RetrievalEvent);
    } catch {
      // A torn final line (crash mid-append) is skipped, never fatal.
    }
  }
  return events;
}

export interface TaskUsefulness {
  readonly task: string;
  readonly queries: number;
  /** Queries where structured found ≥1 path grep missed. */
  readonly structuredAddedFiles: number;
  /** Queries where grep found ≥1 path structured missed. */
  readonly grepAddedFiles: number;
}

export interface RetrievalSummary {
  readonly generatedAt: string;
  readonly schemaVersion: "dogfood/retrieval@1";
  readonly totalQueries: number;
  readonly attributedQueries: number;
  readonly meanLatencyMs: { readonly grep: number; readonly structured: number };
  /** How useful each lane is, across all queries. */
  readonly usefulness: {
    /** Fraction of queries where structured surfaced a file grep did not. */
    readonly structuredAddedValueRate: number;
    /** Fraction where grep surfaced a file structured did not. */
    readonly grepAddedValueRate: number;
    /** Fraction where both lanes returned the exact same set. */
    readonly agreedExactlyRate: number;
    /** Fraction where neither lane found anything. */
    readonly bothEmptyRate: number;
    readonly medianOverlap: number;
  };
  readonly byTask: readonly TaskUsefulness[];
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/**
 * {<Reduce the raw ledger to the two questions the user asked — what is each
 * lane finding, and how useful is it. "Useful" is defined operationally: a lane
 * added value on a query when it returned a file the other lane missed. This is
 * a description of behaviour, never a demotion verdict — both lanes run
 * permanently regardless of what this says. ^decision ^contract>}
 */
export function summarizeRetrieval(
  events: readonly RetrievalEvent[],
  now: () => string,
): RetrievalSummary {
  const total = events.length;
  const attributed = events.filter((event) => event.task !== "unattributed").length;
  const grepMs = events.map((event) => event.grep.ms);
  const structuredMs = events.map((event) => event.structured.ms);

  let structuredAdded = 0;
  let grepAdded = 0;
  let agreed = 0;
  let bothEmpty = 0;
  const perTask = new Map<string, { queries: number; structuredAdded: number; grepAdded: number }>();

  for (const event of events) {
    const sAdd = event.onlyStructured.length > 0;
    const gAdd = event.onlyGrep.length > 0;
    if (sAdd) structuredAdded += 1;
    if (gAdd) grepAdded += 1;
    if (!sAdd && !gAdd && (event.both.length > 0 || (event.grep.count === 0 && event.structured.count === 0))) {
      agreed += 1;
    }
    if (event.grep.count === 0 && event.structured.count === 0) bothEmpty += 1;

    const bucket = perTask.get(event.task) ?? { queries: 0, structuredAdded: 0, grepAdded: 0 };
    bucket.queries += 1;
    if (sAdd) bucket.structuredAdded += 1;
    if (gAdd) bucket.grepAdded += 1;
    perTask.set(event.task, bucket);
  }

  const rate = (n: number) => (total === 0 ? 0 : round(n / total));
  const mean = (xs: readonly number[]) => (xs.length === 0 ? 0 : round(xs.reduce((a, b) => a + b, 0) / xs.length));

  const byTask: TaskUsefulness[] = [...perTask.entries()]
    .map(([task, b]) => ({
      task,
      queries: b.queries,
      structuredAddedFiles: b.structuredAdded,
      grepAddedFiles: b.grepAdded,
    }))
    .sort((a, b) => b.queries - a.queries);

  return {
    generatedAt: now(),
    schemaVersion: "dogfood/retrieval@1",
    totalQueries: total,
    attributedQueries: attributed,
    meanLatencyMs: { grep: mean(grepMs), structured: mean(structuredMs) },
    usefulness: {
      structuredAddedValueRate: rate(structuredAdded),
      grepAddedValueRate: rate(grepAdded),
      agreedExactlyRate: rate(agreed),
      bothEmptyRate: rate(bothEmpty),
      medianOverlap: round(median(events.map((event) => event.overlap))),
    },
    byTask,
  };
}
