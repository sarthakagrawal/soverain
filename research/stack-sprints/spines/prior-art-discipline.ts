import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import { runSpine, sha256, type SpineArgs, type SpineReport } from "../harness/evidence.ts";
import { parseRecords } from "../harness/records.ts";

/**
 * prior-art-discipline — the spine for his fifth example: the 2026-09-08 02:05 log recorded
 * that five times in two sessions a request turned out to be already built or already ruled,
 * found each time by grep after the fact, while the recall verb built for the purpose was
 * never the first act.
 *
 * {<For every renown-agent-logs/*.rn file except README.rn: the byte offset of the first
 * structured-search mention (`renown recall`, `renown query`, `bun run recall`, `bun run
 * search`, `dualsearch`, `recall --corpus`) and the byte offset of the first grep-shaped
 * mention (`grep`, `ripgrep`, ` rg `, `rg -`, `Grep tool`, `find .`, `find /`), measured on
 * the text with fenced code blocks kept — a command in a fence is exactly the evidence a
 * session reached for structure or reached for a fallback. A log is recall-first when a
 * structured mention exists and either no grep mention exists or the structured one comes
 * first; grep-first the mirror; neither when it mentions no search at all. ^contract ^what-counts>}
 *
 * {<The metric is recall-first divided by (recall-first + grep-first): the fraction, among
 * logs that mention any search, that reached for structure first. The denominator is zero
 * only when no log in the set mentions either shape, in which case the metric is undefined
 * and the spine throws rather than reporting a manufactured number. ^contract ^metric>}
 *
 * {<When research/process-integrity/corpus/incidents.rn exists, `record: incident` sequences
 * are counted by `class:` — rederivation and retrieval-fallback — as a second, independent
 * signal: the corpus's own adjudicated count of the failure this sprint watches for. Absent
 * that file (an untracked corpus, or a fresh checkout that never ran it), both counts are
 * "n/a" rather than zero, so an absent instrument never reads as a clean one. ^contract ^incidents>}
 */

export const STRUCTURED_PATTERNS: readonly string[] = ["renown recall", "renown query", "bun run recall", "bun run search", "dualsearch", "recall --corpus"];
export const GREP_PATTERNS: readonly string[] = ["grep", "ripgrep", " rg ", "rg -", "Grep tool", "find .", "find /"];

export type Classification = "recall-first" | "grep-first" | "neither";
export type ModelBucket = "opus" | "sonnet" | "fable" | "haiku" | "mixed" | "unknown";
export const MODEL_BUCKETS: readonly ModelBucket[] = ["opus", "sonnet", "fable", "haiku", "mixed", "unknown"];

const README = "README.rn";
const MODEL_LINE = /^model:\s*(.+)$/m;
const INCIDENTS_PATH = ["research", "process-integrity", "corpus", "incidents.rn"];

/** The byte offset (not the UTF-16 char index) of the earliest of `patterns` in `text`, or null. */
export function firstOffset(text: string, patterns: readonly string[]): number | null {
  const buf = Buffer.from(text, "utf8");
  let best: number | null = null;
  for (const p of patterns) {
    const idx = buf.indexOf(p, 0, "utf8");
    if (idx >= 0 && (best === null || idx < best)) best = idx;
  }
  return best;
}

/** Recall-first wins a tie, which never occurs for two distinct literal patterns in practice. */
export function classify(structuredOffset: number | null, grepOffset: number | null): Classification {
  if (structuredOffset === null && grepOffset === null) return "neither";
  if (structuredOffset !== null && (grepOffset === null || structuredOffset <= grepOffset)) return "recall-first";
  return "grep-first";
}

export interface TextAnalysis {
  structuredOffset: number | null;
  grepOffset: number | null;
  classification: Classification;
}

export function analyzeText(text: string): TextAnalysis {
  const structuredOffset = firstOffset(text, STRUCTURED_PATTERNS);
  const grepOffset = firstOffset(text, GREP_PATTERNS);
  return { structuredOffset, grepOffset, classification: classify(structuredOffset, grepOffset) };
}

/** Four names, multiple hits is a switch mid-session, no hits is a log that never said. */
export function normalizeModel(raw: string): ModelBucket {
  const text = raw.toLowerCase();
  const hits: ModelBucket[] = [];
  if (/opus/.test(text)) hits.push("opus");
  if (/sonnet/.test(text)) hits.push("sonnet");
  if (/fable/.test(text)) hits.push("fable");
  if (/haiku/.test(text)) hits.push("haiku");
  if (hits.length === 0) return "unknown";
  if (hits.length > 1) return "mixed";
  return hits[0]!;
}

export interface LogAnalysis extends TextAnalysis {
  file: string;
  bytes: number;
  model: ModelBucket;
}

/** Every `*.rn` in `logsDir` except README.rn, sorted; a missing directory is an empty list. */
export function listLogs(logsDir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(logsDir);
  } catch {
    return [];
  }
  return names
    .filter((n) => n.endsWith(".rn") && n !== README)
    .filter((n) => {
      try {
        return statSync(join(logsDir, n)).isFile();
      } catch {
        return false;
      }
    })
    .sort();
}

export function analyzeLog(logsDir: string, name: string): LogAnalysis {
  const abs = join(logsDir, name);
  const text = readFileSync(abs, "utf8");
  const bytes = statSync(abs).size;
  const model = normalizeModel(MODEL_LINE.exec(text)?.[1] ?? "");
  return { file: name, bytes, model, ...analyzeText(text) };
}

export function measureLogs(logsDir: string): LogAnalysis[] {
  return listLogs(logsDir).map((name) => analyzeLog(logsDir, name));
}

export interface IncidentCounts {
  rederivation: number | "n/a";
  retrievalFallback: number | "n/a";
}

export function countIncidents(root: string): IncidentCounts {
  const path = join(root, ...INCIDENTS_PATH);
  if (!existsSync(path)) return { rederivation: "n/a", retrievalFallback: "n/a" };
  const records = parseRecords(readFileSync(path, "utf8"), path);
  let rederivation = 0;
  let retrievalFallback = 0;
  for (const r of records) {
    if (r.kind !== "incident") continue;
    if (r.fields.class === "rederivation") rederivation++;
    else if (r.fields.class === "retrieval-fallback") retrievalFallback++;
  }
  return { rederivation, retrievalFallback };
}

function emptyPerModel(): Record<ModelBucket, Record<Classification, number>> {
  const out = {} as Record<ModelBucket, Record<Classification, number>>;
  for (const m of MODEL_BUCKETS) out[m] = { "recall-first": 0, "grep-first": 0, neither: 0 };
  return out;
}

/** Pure: given the classified logs and the corpus's incident counts, the spine's report. Throws on a zero denominator. */
export function report(analyses: ReadonlyArray<LogAnalysis>, incidents: IncidentCounts): SpineReport {
  const recallFirst = analyses.filter((a) => a.classification === "recall-first");
  const grepFirst = analyses.filter((a) => a.classification === "grep-first");
  const neither = analyses.filter((a) => a.classification === "neither");
  const withSearch = recallFirst.length + grepFirst.length;
  if (withSearch === 0) {
    throw new Error("no renown-agent-logs entry mentions a structured search or a grep-shaped one; sessions-recall-before-grep has a zero denominator");
  }
  const value = recallFirst.length / withSearch;

  const perModel = emptyPerModel();
  for (const a of analyses) perModel[a.model][a.classification]++;

  const evidence = ["measured"];
  if (value < 0.5) evidence.push("recall-first-under-half");
  if (grepFirst.length > recallFirst.length) evidence.push("grep-first-majority");
  if (typeof incidents.rederivation === "number" && incidents.rederivation > 0) evidence.push("rederivation-incidents-present");

  const fields: Record<string, string | number> = {
    logs: analyses.length,
    "with-search": withSearch,
    "recall-first": recallFirst.length,
    "grep-first": grepFirst.length,
    neither: neither.length,
    "rederivation-incidents": incidents.rederivation,
    "retrieval-fallback-incidents": incidents.retrievalFallback,
  };
  for (const m of MODEL_BUCKETS) {
    fields[`${m}-recall-first`] = perModel[m]["recall-first"];
    fields[`${m}-grep-first`] = perModel[m]["grep-first"];
    fields[`${m}-neither`] = perModel[m].neither;
  }

  return {
    sprint: "prior-art-discipline",
    metric: "sessions-recall-before-grep",
    value,
    unit: "fraction",
    direction: "higher",
    fields,
    summary: {
      logs: analyses.length,
      "with-search": withSearch,
      "recall-first": recallFirst.length,
      "grep-first": grepFirst.length,
      neither: neither.length,
      "recall-first-share": value,
      "rederivation-incidents": incidents.rederivation,
      "retrieval-fallback-incidents": incidents.retrievalFallback,
    },
    evidence,
    inputsDigest: sha256(analyses.flatMap((a) => [a.file, a.bytes])),
    precision: 3,
  };
}

export function resolveLogsDir(args: SpineArgs): string {
  const opt = args.rest.logs;
  if (opt === undefined) return join(args.root, "renown-agent-logs");
  return isAbsolute(opt) ? opt : join(args.root, opt);
}

export function measure(args: SpineArgs): SpineReport {
  if (!existsSync(args.root)) throw new Error(`root ${args.root} does not exist`);
  const logsDir = resolveLogsDir(args);
  if (!existsSync(logsDir)) throw new Error(`logs directory ${logsDir} does not exist`);
  return report(measureLogs(logsDir), countIncidents(args.root));
}

if (import.meta.main) {
  process.exit(await runSpine(process.argv.slice(2), "research/stack-sprints/readings/prior-art-discipline.rn", measure));
}
