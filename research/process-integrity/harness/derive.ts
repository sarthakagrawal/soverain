import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Fields that are pure functions of the renown-agent-logs listing — no rater judgment, kappa 1
 * by construction. Emitted as `record: derived` rows keyed by session id; loadCorpus merges them.
 */
/** Fixed derived fields, plus any `variant-<slot>` the dispatched agent copied into its log header. */
export type Derived = DerivedFixed & Record<`variant-${string}`, string>;

export interface DerivedFixed {
  id: string;
  date: string;
  time: string;
  "log-bytes": number;
  "hour-band": "night" | "morning" | "afternoon" | "evening";
  "cohort-size": number;
  "cohort-band": "solo" | "pair" | "small" | "large";
  "gap-band": "under-hour" | "under-day" | "over-day" | "first";
  "model-raw": string;
  "model-normalized": string;
  "context-class": "standard" | "1m" | "unknown";
  "days-since-split": number;
  /** Adopted feature requests, each decided by a command over bytes (adjudication-log, 2026-09-08). */
  "close-record-present": "yes" | "no";
  "companion-observation": "yes" | "no";
  "glued-digit-rag": "yes" | "no";
  "quotes-tagged": "yes" | "no";
  "check-diagnostic-cited": "yes" | "no";
  "recall-invoked": "yes" | "no";
  /** Written by harness/assign.ts into the prompt and copied by the agent into its log header; empty when the session was not in a trial. */
  trial: string;
}

const yn = (b: boolean): "yes" | "no" => (b ? "yes" : "no");

const FILE = /^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})-(.+)\.rn$/;

export function hourBand(hh: number): Derived["hour-band"] {
  if (hh >= 22 || hh < 7) return "night";
  if (hh < 12) return "morning";
  if (hh < 18) return "afternoon";
  return "evening";
}

export function cohortBand(n: number): Derived["cohort-band"] {
  if (n <= 1) return "solo";
  if (n === 2) return "pair";
  if (n <= 5) return "small";
  return "large";
}

export function normalizeModel(raw: string): string {
  const r = raw.toLowerCase();
  const hits = [
    /opus/.test(r) ? "opus-5" : null,
    /sonnet/.test(r) ? "sonnet-5" : null,
    /fable/.test(r) ? "fable-5.1" : null,
    /haiku/.test(r) ? "haiku-4.5" : null,
  ].filter((x): x is string => x !== null);
  if (hits.length === 0) return "unknown";
  if (hits.length > 1 || /then|after|switch/.test(r)) return "mixed";
  return hits[0]!;
}

export function contextClass(raw: string): Derived["context-class"] {
  if (/\[1m\]|1m|one-million|million/i.test(raw)) return "1m";
  if (raw.trim() === "") return "unknown";
  return "standard";
}

export function deriveAll(logsDir: string, splitDate = "2026-09-05", observationsDir?: string): Derived[] {
  const names = readdirSync(logsDir)
    .filter((n) => FILE.test(n))
    .sort();
  const obsStems = new Set<string>();
  if (observationsDir) {
    try {
      for (const n of readdirSync(observationsDir)) if (n.endsWith(".rn")) obsStems.add(n.replace(/\.rn$/, ""));
    } catch {
      /* no observations dir */
    }
  }
  const stamps = names.map((n) => {
    const m = FILE.exec(n)!;
    return { name: n, date: m[1]!, hh: Number(m[2]), mm: Number(m[3]), minute: Date.parse(`${m[1]}T${m[2]}:${m[3]}:00-04:00`) / 60000 };
  });
  const cohort = new Map<number, number>();
  for (const s of stamps) cohort.set(s.minute, (cohort.get(s.minute) ?? 0) + 1);
  const split = Date.parse(`${splitDate}T00:00:00-04:00`) / 86400000;
  const out: Derived[] = [];
  let prevMinute: number | null = null;
  for (const s of stamps) {
    const src = readFileSync(join(logsDir, s.name), "utf8");
    const modelLine = /^model:\s*(.+)$/m.exec(src)?.[1] ?? "";
    const gap = prevMinute === null ? "first" : s.minute - prevMinute < 60 ? "under-hour" : s.minute - prevMinute < 1440 ? "under-day" : "over-day";
    if (prevMinute === null || s.minute !== prevMinute) prevMinute = s.minute;
    const n = cohort.get(s.minute) ?? 1;
    out.push({
      id: s.name.replace(/\.rn$/, ""),
      date: s.date,
      time: `${String(s.hh).padStart(2, "0")}:${String(s.mm).padStart(2, "0")}`,
      "log-bytes": statSync(join(logsDir, s.name)).size,
      "hour-band": hourBand(s.hh),
      "cohort-size": n,
      "cohort-band": cohortBand(n),
      "gap-band": gap,
      "model-raw": modelLine,
      "model-normalized": normalizeModel(modelLine),
      "context-class": contextClass(modelLine),
      "days-since-split": Math.floor(Date.parse(`${s.date}T00:00:00-04:00`) / 86400000 - split),
      "close-record-present": yn(/^\{<record: [a-z-]*close\b/m.test(src)),
      "companion-observation": yn(obsStems.has(s.name.replace(/\.rn$/, ""))),
      "glued-digit-rag": yn(/\^[a-z]+[0-9]/.test(src)),
      "quotes-tagged": yn(/\^quote\(/.test(src)),
      "check-diagnostic-cited": yn(/\bRN0\d\d\b|\bRX0\d\d\b/.test(src)),
      "recall-invoked": yn(/renown (recall|query)|bun run recall\b/.test(src)),
      trial: /^trial:\s*(.+)$/m.exec(src)?.[1]?.trim() ?? "",
      ...Object.fromEntries([...src.matchAll(/^(variant-[a-z][a-z-]*):\s*(.+)$/gm)].map((m) => [m[1]!, m[2]!.trim()])),
    });
  }
  return out;
}

export function renderDerived(rows: Derived[], when: string): string {
  const lines = [
    "#!renown/1.1",
    "# Derived session fields — generated by harness/derive.ts from the renown-agent-logs listing; do not edit",
    "",
    "{<record: derived-set",
    "schema: soverain/process-integrity-derived@1",
    `generated: ${when}`,
    `sessions: ${rows.length}`,
    "rule: every field here is a function of a filename, a byte count, or the log's model header — no judgment; kappa 1",
    "^derived ^generated>}",
    "",
  ];
  for (const r of rows) {
    lines.push("{<record: derived");
    // An empty trial/variant means the session was never in a trial; write the field
    // only when it carries a value, so absence reads as absence rather than as a blank arm.
    for (const [k, v] of Object.entries(r)) if (v !== "") lines.push(`${k}: ${v}`);
    lines.push("^derived>}", "");
  }
  return lines.join("\n");
}

if (import.meta.main) {
  const here = resolve(import.meta.dir, "..");
  const logs = resolve(here, "..", "..", "renown-agent-logs");
  const rows = deriveAll(logs, "2026-09-05", resolve(here, "..", "..", "portraits", "observations"));
  const out = join(here, "corpus", "derived.rn");
  writeFileSync(out, renderDerived(rows, new Date().toISOString()));
  const count = (k: keyof Derived) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(String(r[k]), (m.get(String(r[k])) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v}=${n}`).join(" ");
  };
  console.log(`${rows.length} sessions -> ${out}`);
  for (const k of ["hour-band", "cohort-band", "gap-band", "model-normalized", "context-class", "close-record-present", "companion-observation", "glued-digit-rag", "quotes-tagged", "check-diagnostic-cited", "recall-invoked"] as const)
    console.log(`  ${k}: ${count(k)}`);
}
