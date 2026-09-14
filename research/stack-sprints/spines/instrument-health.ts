import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";

import { bucket, runSpine, sha256, type SpineArgs, type SpineReport } from "../harness/evidence.ts";

/**
 * instrument-health — the spine for his first example: `.renown/analysis/optimal-sets.jsonl`,
 * seventy records, every `optimal` and `judge` null. An instrument that runs and is never read.
 *
 * {<An instrument is a JSONL ledger or a generated renown artifact (one carrying a `generated:`
 * line) anywhere in the tree outside dependencies, worktrees, build output and test fixtures.
 * For each: row count, the fraction of rows judged (where the ledger declares which fields a
 * judge fills), and the age of its newest row or its generated stamp. The metric is the count
 * of instruments that are UNJUDGED (declared judge fields, under half filled) or STALE (older
 * than the stale window). ^contract ^what-counts>}
 *
 * {<Per-instrument exact numbers go to the reading; the summary carries only counts and sorted
 * names, so the judge key is stable across days on an unchanged tree. Age is rounded to whole
 * days in the reading and bucketed in the summary. ^contract ^canonical>}
 */
const SKIP_DIRS = new Set(["node_modules", ".git", ".worktrees", ".claude", "dist", "coverage", "target", ".bench2", ".soverain-dev", ".local"]);
const FIXTURE_SEGMENT = /(^|\/)(test|tests|fixtures|fixture|__snapshots__)(\/|$)/;

/** Which JSONL fields a judge is expected to fill, by basename. A ledger not listed has no judged fraction. */
export const JUDGED_FIELDS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "optimal-sets.jsonl": ["optimal", "judge"],
  "optimal-sets.plans.jsonl": ["optimal", "judge"],
});

export const STALE_DAYS_DEFAULT = 7;

export interface Instrument {
  path: string;
  kind: "jsonl" | "generated";
  rows: number;
  judged: number | null;
  ageDays: number | null;
  unjudged: boolean;
  stale: boolean;
}

function walk(dir: string, root: string, out: string[]): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names.sort()) {
    const p = join(dir, name);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue;
      walk(p, root, out);
    } else if (name.endsWith(".jsonl") || name.endsWith(".rn")) {
      const rel = relative(root, p);
      if (FIXTURE_SEGMENT.test(rel)) continue;
      out.push(rel);
    }
  }
}

const TIME_KEYS = ["timestamp", "ts", "at", "generatedAt", "generated", "when"];

function rowTime(row: unknown): number | null {
  if (typeof row !== "object" || row === null) return null;
  for (const k of TIME_KEYS) {
    const v = (row as Record<string, unknown>)[k];
    if (typeof v === "string") {
      const t = Date.parse(v);
      if (Number.isFinite(t)) return t;
    }
  }
  return null;
}

export function readJsonl(source: string): { rows: unknown[]; malformed: number } {
  const rows: unknown[] = [];
  let malformed = 0;
  for (const line of source.split("\n")) {
    if (line.trim() === "") continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      malformed++;
    }
  }
  return { rows, malformed };
}

export function generatedStamp(source: string): number | null {
  const m = /^generated(?:At)?:\s*(\S+)/m.exec(source.split("\n").slice(0, 40).join("\n"));
  if (!m) return null;
  const t = Date.parse(m[1]!);
  return Number.isFinite(t) ? t : null;
}

export function inspect(root: string, rel: string, nowMs: number, staleDays: number): Instrument | null {
  const abs = join(root, rel);
  const source = readFileSync(abs, "utf8");
  const mtime = statSync(abs).mtimeMs;
  if (rel.endsWith(".jsonl")) {
    const { rows } = readJsonl(source);
    const declared = JUDGED_FIELDS[basename(rel)];
    let judged: number | null = null;
    if (declared !== undefined && declared.length > 0 && rows.length > 0) {
      const filled = rows.filter((r) => typeof r === "object" && r !== null && declared.every((f) => (r as Record<string, unknown>)[f] !== null && (r as Record<string, unknown>)[f] !== undefined)).length;
      judged = filled / rows.length;
    }
    const newest = rows.map(rowTime).filter((t): t is number => t !== null).reduce((a, b) => Math.max(a, b), -Infinity);
    const newestMs = Number.isFinite(newest) ? newest : mtime;
    const ageDays = Math.max(0, Math.floor((nowMs - newestMs) / 86400000));
    return { path: rel, kind: "jsonl", rows: rows.length, judged, ageDays, unjudged: judged !== null && judged < 0.5, stale: ageDays > staleDays };
  }
  const stamp = generatedStamp(source);
  if (stamp === null) return null;
  const ageDays = Math.max(0, Math.floor((nowMs - stamp) / 86400000));
  return { path: rel, kind: "generated", rows: 0, judged: null, ageDays, unjudged: false, stale: ageDays > staleDays };
}

export function measureInstruments(root: string, nowMs: number, staleDays = STALE_DAYS_DEFAULT): Instrument[] {
  const files: string[] = [];
  walk(root, root, files);
  const out: Instrument[] = [];
  for (const rel of files) {
    const i = inspect(root, rel, nowMs, staleDays);
    if (i !== null) out.push(i);
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

function slug(path: string): string {
  return path
    .toLowerCase()
    .replace(/\.(jsonl|rn)$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^[0-9]/, "n$&");
}

export function report(instruments: Instrument[], staleDays: number): SpineReport {
  const unjudged = instruments.filter((i) => i.unjudged);
  const stale = instruments.filter((i) => i.stale);
  const flagged = new Set([...unjudged, ...stale].map((i) => i.path));
  const evidence = ["measured"];
  if (unjudged.length > 0) evidence.push("unjudged-instrument-present");
  if (stale.length > 0) evidence.push("stale-instrument-present");
  const fields: Record<string, string | number> = { "stale-days": staleDays, instruments: instruments.length };
  for (const i of instruments) {
    const s = slug(i.path);
    fields[`${s}-rows`] = i.rows;
    fields[`${s}-judged`] = i.judged === null ? "n/a" : Number(i.judged.toFixed(3));
    fields[`${s}-age-days`] = i.ageDays === null ? "n/a" : i.ageDays;
  }
  return {
    sprint: "instrument-health",
    metric: "unjudged-or-stale-instruments",
    value: flagged.size,
    unit: "count",
    direction: "lower",
    fields,
    summary: {
      instruments: instruments.length,
      unjudged: unjudged.length,
      stale: stale.length,
      "unjudged-names": unjudged.map((i) => basename(i.path)).sort().join(",") || "none",
      "stale-names": stale.map((i) => basename(i.path)).sort().join(",") || "none",
      "oldest-age": bucket(Math.max(0, ...instruments.map((i) => i.ageDays ?? 0)), [1, 7, 30], ["under-a-day", "under-a-week", "under-a-month", "over-a-month"]),
    },
    evidence,
    inputsDigest: sha256(instruments.flatMap((i) => [i.path, i.rows, i.judged ?? "n/a"])),
    precision: 3,
  };
}

export function measure(args: SpineArgs): SpineReport {
  const staleDays = args.rest["stale-days"] !== undefined ? Number(args.rest["stale-days"]) : STALE_DAYS_DEFAULT;
  if (!existsSync(args.root)) throw new Error(`root ${args.root} does not exist`);
  return report(measureInstruments(args.root, Date.parse(args.now), staleDays), staleDays);
}

if (import.meta.main) {
  process.exit(await runSpine(process.argv.slice(2), "research/stack-sprints/readings/instrument-health.rn", measure));
}
