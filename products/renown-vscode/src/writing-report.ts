import { readFile, readdir, lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { FRICTION_KINDS, WRITING_SCHEMA, p95UpperBound, renderWritingReport, type Timing, type WritingSnapshot } from "./writing-session.js";

function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function nonnegative(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value) && value >= 0; }
function counts(value: unknown, keys: readonly string[]): boolean {
  return record(value) && Object.keys(value).length === keys.length && keys.every((key) => nonnegative(value[key]) && Number.isSafeInteger(value[key]));
}
function validTiming(value: unknown): value is Timing {
  return record(value) && Object.keys(value).length === 4 && nonnegative(value.count) && Number.isSafeInteger(value.count) && nonnegative(value.totalMs) && nonnegative(value.maxMs)
    && Array.isArray(value.buckets) && value.buckets.length === 10 && value.buckets.every((count) => nonnegative(count) && Number.isSafeInteger(count))
    && value.buckets.reduce((sum: number, count: number) => sum + count, 0) === value.count;
}

export function parseWritingSnapshot(value: unknown): WritingSnapshot | null {
  const fields = ["schema", "sessionId", "build", "inputSource", "startedAt", "updatedAt", "status", "elapsedMs", "focusedMs", "initialCharacters", "insertedCharacters", "removedCharacters", "editorChanges", "replacementChanges", "undoEvents", "redoEvents", "speech", "speechLatency", "renderLatency", "eventLoopDelay", "helperErrors", "signs", "signLatency", "friction", "recentFriction"];
  if (!record(value) || value.schema !== WRITING_SCHEMA || typeof value.sessionId !== "string" || !/^[a-f0-9-]{36}$/.test(value.sessionId)
    || Object.keys(value).length !== fields.length || !fields.every((key) => Object.hasOwn(value, key))
    || typeof value.build !== "string" || !/^[a-zA-Z0-9._:-]{1,160}$/.test(value.build)
    || !["fluid-voice", "renown", "editor"].includes(String(value.inputSource))
    || !["active", "stopped", "document-closed", "extension-stopped"].includes(String(value.status))
    || typeof value.startedAt !== "string" || typeof value.updatedAt !== "string"
    || !Number.isFinite(Date.parse(value.startedAt)) || !Number.isFinite(Date.parse(value.updatedAt))
    || new Date(value.startedAt).toISOString() !== value.startedAt || new Date(value.updatedAt).toISOString() !== value.updatedAt
    || !["elapsedMs", "focusedMs", "initialCharacters", "insertedCharacters", "removedCharacters", "editorChanges", "replacementChanges", "undoEvents", "redoEvents", "helperErrors"].every((key) => nonnegative(value[key]))
    || !counts(value.friction, FRICTION_KINDS)
    || !counts(value.speech, ["applied", "unchanged", "stale", "protected", "failed", "coalesced"])
    || !counts(value.signs, ["automatic", "confirmed", "unmatched", "uncertain", "insertion-failed", "teaching-accepted", "teaching-rejected"])
    || ![value.speechLatency, value.signLatency, value.renderLatency, value.eventLoopDelay].every(validTiming)
    || !Array.isArray(value.recentFriction) || value.recentFriction.length > 64
    || !value.recentFriction.every((item) => record(item) && Object.keys(item).length === 2 && FRICTION_KINDS.includes(item.kind as never) && nonnegative(item.elapsedMs))) return null;
  return value as unknown as WritingSnapshot;
}

export async function readWritingSessions(directory: string): Promise<{ sessions: WritingSnapshot[]; rejected: number }> {
  let entries: string[];
  try { entries = await readdir(directory); }
  catch (error) {
    // {<The monitor creates its directory with the first session; a watcher started beforehand must remain ready without writing into extension storage. ^why ^monitoring>}
    if (record(error) && error.code === "ENOENT") return { sessions: [], rejected: 0 };
    throw error;
  }
  const names = entries.filter((name) => /^[a-f0-9-]{36}\.json$/.test(name));
  const sessions: WritingSnapshot[] = [];
  let rejected = 0;
  for (const name of names) {
    try {
      const path = join(directory, name);
      const info = await lstat(path);
      if (!info.isFile() || info.size > 100_000) { rejected++; continue; }
      const snapshot = parseWritingSnapshot(JSON.parse(await readFile(path, "utf8")));
      if (snapshot === null || `${snapshot.sessionId}.json` !== name) rejected++;
      else sessions.push(snapshot);
    } catch { rejected++; }
  }
  sessions.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.sessionId.localeCompare(b.sessionId));
  return { sessions, rejected };
}

// {<Compare only the same input source. Show exposure and timing differences without labeling observational sessions as a causal experiment. ^invariant ^dogfooding ^measurement>}
export function compareWritingSessions(baseline: WritingSnapshot, candidate: WritingSnapshot): string {
  if (baseline.inputSource !== candidate.inputSource) return "{<Input sources differ; no build comparison was made. ^measurement-limit>}";
  const previous = p95UpperBound(baseline.signLatency);
  const current = p95UpperBound(candidate.signLatency);
  return [
    `{<Compared session ${baseline.sessionId} (${baseline.build}) with ${candidate.sessionId} (${candidate.build}); input ${candidate.inputSource}. ^comparison`,
    `{<Exposure: ${baseline.editorChanges} versus ${candidate.editorChanges} editor changes; ${baseline.signLatency.count} versus ${candidate.signLatency.count} sign-ranking samples. Sign p95 histogram bounds: ${previous === null ? "unmeasured" : `${previous} ms`} versus ${current === null ? "unmeasured" : `${current} ms`}. ^evidence>}`,
    `{<Reported annotation interruptions: ${baseline.friction.annotations} versus ${candidate.friction.annotations}. Failed sign insertions: ${baseline.signs["insertion-failed"]} versus ${candidate.signs["insertion-failed"]}. Teaching takes accepted/rejected: ${baseline.signs["teaching-accepted"]}/${baseline.signs["teaching-rejected"]} versus ${candidate.signs["teaching-accepted"]}/${candidate.signs["teaching-rejected"]}. ^evidence>}`,
    "{<Task difficulty, exposure, sign vocabulary, and recording conditions may differ. These are observations for the next regression experiment, not proof that a build improved recognition. ^measurement-limit>}", ">}",
  ].join("\n");
}

export function renderWritingHistory(sessions: readonly WritingSnapshot[], rejected = 0): string {
  const latest = sessions.at(-1);
  if (latest === undefined) return `#!renown/1.1\n\n{<No valid writing sessions are available; ${rejected} malformed or unreadable records were excluded. Start the writing monitor in the Renown sidecar. ^evidence ^blocked-by}\n`;
  const baseline = sessions.toReversed().find((session) => session.inputSource === latest.inputSource && session.build !== latest.build);
  return `${renderWritingReport(latest)}\n{<Read ${sessions.length} sessions; excluded ${rejected} malformed or unreadable records. An active record may be from an interrupted extension; inspect its update timestamp. ^evidence ^monitor-health>}\n\n${baseline === undefined ? "{<No previous build with the same input source is available for comparison. ^measurement-limit>}" : compareWritingSessions(baseline, latest)}\n`;
}

export async function runWritingReport(argv: readonly string[]): Promise<void> {
  const args = parseArgs({ args: [...argv], options: { directory: { type: "string" }, watch: { type: "boolean" }, json: { type: "boolean" } }, strict: true });
  if (args.values.directory === undefined) throw new Error("usage: bun products/renown-vscode/src/writing-report.ts --directory <writing-sessions-v1> [--watch] [--json]");
  const directory = resolve(args.values.directory);
  let previous = "";
  const report = async () => {
    const result = await readWritingSessions(directory);
    const rendered = args.values.json ? `${JSON.stringify(result)}\n` : renderWritingHistory(result.sessions, result.rejected);
    if (rendered !== previous) { process.stdout.write(rendered); previous = rendered; }
  };
  await report();
  if (args.values.watch) {
    let busy = false;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      void report().catch(() => { process.stderr.write("Writing report could not be read; retrying.\n"); }).finally(() => { busy = false; });
    }, 2_000);
    const stop = () => clearInterval(timer);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runWritingReport(process.argv.slice(2)).catch((error: unknown) => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
}
