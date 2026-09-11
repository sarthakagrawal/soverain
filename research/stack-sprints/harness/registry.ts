import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { NOUN, type Direction } from "./evidence.ts";
import { parseRecords } from "./records.ts";

export interface SprintEntry {
  noun: string;
  spine: string;
  tissue: string;
  metric: string;
  unit: string;
  direction: Direction;
  bar: number | null;
  cadence: "per-commit" | "daily" | "weekly";
  timeoutMs: number;
  example: string;
  status: "live" | "owed";
  /** Evidence tags whose presence fails the deterministic gate — the ratchet's promotion of a standing judgment. */
  failOn: string[];
  file: string;
  line: number;
}

export interface RegistryIssue {
  noun: string;
  message: string;
}

/**
 * {<The registry is parsed, never transcribed: a sprint is exactly a `record: sprint`
 * sequence in registry.rn, and a malformed one is an issue the caller sees, not a silent
 * skip. Paths are checked only for `live` entries — an `owed` entry names a spine nobody
 * has written, which is its whole meaning. ^contract ^parse-not-transcribe>}
 */
export function parseRegistry(source: string, root: string, file = "<registry>"): { entries: SprintEntry[]; issues: RegistryIssue[] } {
  const entries: SprintEntry[] = [];
  const issues: RegistryIssue[] = [];
  for (const r of parseRecords(source, file)) {
    if (r.kind !== "sprint") continue;
    const f = r.fields;
    const noun = f.noun ?? "";
    const problem = (message: string) => issues.push({ noun: noun || `(line ${r.line})`, message });
    if (!NOUN.test(noun)) {
      problem(`noun ${JSON.stringify(noun)} is not a compound noun`);
      continue;
    }
    const direction = f.direction;
    if (direction !== "lower" && direction !== "higher") problem(`direction must be lower or higher, got ${JSON.stringify(direction)}`);
    const cadence = f.cadence;
    if (cadence !== "per-commit" && cadence !== "daily" && cadence !== "weekly") problem(`cadence must be per-commit, daily or weekly, got ${JSON.stringify(cadence)}`);
    const status = f.status;
    if (status !== "live" && status !== "owed") problem(`status must be live or owed, got ${JSON.stringify(status)}`);
    const timeoutMs = Number(f["timeout-ms"]);
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) problem(`timeout-ms must be a positive integer, got ${JSON.stringify(f["timeout-ms"])}`);
    const barRaw = f.bar ?? "none";
    const bar = barRaw === "none" ? null : Number(barRaw);
    if (bar !== null && !Number.isFinite(bar)) problem(`bar must be a number or none, got ${JSON.stringify(barRaw)}`);
    for (const key of ["spine", "tissue", "metric", "unit", "example"]) if (!f[key]) problem(`missing ${key}`);
    const failOn = (f["fail-on"] ?? "")
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && t !== "none");
    for (const t of failOn) if (!NOUN.test(t) || t === "measured") problem(`fail-on tag ${JSON.stringify(t)} is not a promotable evidence tag`);
    if (status === "live") {
      for (const key of ["spine", "tissue"] as const) {
        const p = f[key];
        if (p && !existsSync(join(root, p))) problem(`${key} ${p} does not exist under ${root}`);
      }
    }
    if (issues.some((i) => i.noun === noun)) continue;
    entries.push({
      noun,
      spine: f.spine!,
      tissue: f.tissue!,
      metric: f.metric!,
      unit: f.unit!,
      direction: direction as Direction,
      bar,
      cadence: cadence as SprintEntry["cadence"],
      timeoutMs,
      example: f.example!,
      status: status as SprintEntry["status"],
      failOn,
      file: r.file,
      line: r.line,
    });
  }
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.noun)) issues.push({ noun: e.noun, message: "duplicate noun; a sprint is one record" });
    seen.add(e.noun);
  }
  return { entries: entries.filter((e) => !issues.some((i) => i.noun === e.noun && i.message.startsWith("duplicate"))), issues };
}

export function loadRegistry(root: string, registryPath = join(root, "research", "stack-sprints", "registry.rn")) {
  return parseRegistry(readFileSync(registryPath, "utf8"), root, registryPath);
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..", "..", "..");
  const { entries, issues } = loadRegistry(root);
  for (const i of issues) console.log(`${i.noun}: ${i.message}`);
  console.log(`${entries.length} sprint(s), ${issues.length} issue(s)`);
  process.exit(issues.length ? 1 : 0);
}
