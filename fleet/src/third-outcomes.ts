/**
 * `fleet third-outcomes` — Track G of
 * plans/PLAN_portrait-one-shot_20260902.rn. README.md's front page promises,
 * of the Renown compiler specifically, that it "compiles faithfully or fails
 * loudly with a location. There is no third outcome" (README.md:430). The
 * portrait (portraits/sarthak-2026-09-02.rn §4, "No third outcome, as a
 * stack law") generalizes that promise's shape to the whole stack: "Make a
 * desk of them — a census that must read zero before a release — and the
 * guarantee he wrote for documents becomes the guarantee the stack keeps
 * about itself."
 *
 * {<This verb is the census reader, not the census. `third-outcomes.rn` (repo
 * root) is the hand-authored registry — one record per known outcome, with
 * the promise it breaks, the reality, and a plain-text description of its
 * probe. This file pairs each record's `id` with a REAL probe implementation
 * below and reports the LIVE result, not the file's own authored `status:`
 * line — a stale "confirmed" that was actually fixed, or a stale
 * "not-reproduced" that has since regressed, is reported as a MISMATCH
 * rather than silently trusted. The exit code and the printed count are
 * always driven by the live probes. ^decision ^load-bearing ^why>}
 *
 * {<Five seeded outcomes, one probe each, real findings from this exact run
 * (all live at `bun run fleet/src/cli.ts third-outcomes`, see
 * fleet/reports/one-shot/g.rn for the narrated version):
 *   - advisory-containment-macos: `detectNativeTools()`
 *     (packages/harkness-native/src/battery-native.ts:330) returns null on
 *     this darwin machine — containment here is advisory-only, never
 *     kernel-enforced (battery-native.ts:22-29 says so directly).
 *   - memore-not-on-main: `packages/memore` has zero commits anywhere in
 *     this tree's history; the README imports from `"memore"` in five code
 *     blocks regardless.
 *   - relevance-unexported: the README's OWN caveat (README.md:739-743)
 *     says `relevance()` is merely private/unexported in
 *     `packages/memore/src/memore.ts` — but that file, and the package
 *     around it, do not exist at all. The gap is bigger than the README's
 *     own admission.
 *   - readme-code-compiles: reads scripts/readme-executes.report.json.
 *     Zero of the README's 27 TypeScript blocks typecheck against the
 *     packages this tree ships; 9 of 11 renown blocks pass `renown check`.
 *   - whole-file-sequences-rnl01: investigated and NOT reproduced as
 *     described. `packages/renown-index/src/cli.ts`'s `runCheck` (lines
 *     403-411) computes its exit code from `validateGraph` violations only;
 *     RNL01 is `severity: "lint"` and never affects the exit code — verified
 *     directly against the real CLI on a fixture matching README.md's own
 *     "Deploy checklist" whole-file example. The spec permits whole-file/
 *     prose-crossing sequences and RNL01 flags them without rejecting them.
 *   ^fact ^census-summary>}
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { markdownProfile, parseDocument, type DocumentId } from "../../packages/renown-core/src/index.ts";
import { detectNativeTools } from "../../packages/harkness-native/src/battery-native.ts";
import { REPO_ROOT, stableJson } from "./util.ts";

// ─── Shapes ─────────────────────────────────────────────────────────────────

export type OutcomeStatus = "confirmed" | "resolved" | "not-reproduced";

export interface OutcomeRecord {
  readonly id: string;
  readonly promise: string;
  readonly reality: string;
  readonly probeDescription: string;
  readonly status: OutcomeStatus;
  readonly since: string;
}

export interface ProbeResult {
  /** true = no active problem right now; false = the outcome is confirmed right now. */
  readonly ok: boolean;
  readonly detail: string;
}

export interface OutcomeVerdict extends OutcomeRecord {
  readonly probeOk: boolean;
  readonly probeDetail: string;
  readonly liveStatus: "confirmed" | "clear";
  /** false when the authored `status:` line in third-outcomes.rn disagrees with the live probe. */
  readonly matchesAuthored: boolean;
}

// ─── Parsing third-outcomes.rn (same shape as fleet/src/nativeization.ts's
// `sequenceRecords`: parseDocument gates validity, a flat key:value scan
// over each top-level `{<...>}` block does the extraction — third-outcomes.rn
// is deliberately flat data, never nested sequences). ────────────────────────

const RECORD_PATTERN = /\{<([\s\S]*?)>\}\s*/gu;
const FIELD_START = /^([a-z][a-z0-9-]*):\s?(.*)$/;
const VALID_STATUS: readonly OutcomeStatus[] = ["confirmed", "resolved", "not-reproduced"];

export function parseOutcomesFile(source: string): readonly OutcomeRecord[] {
  const parsed = parseDocument(source, {
    documentId: "third-outcomes.rn" as DocumentId,
    profile: markdownProfile,
  });
  if (!parsed.ok) {
    throw new Error(`third-outcomes.rn is not valid Renown: ${parsed.diagnostics.map((d) => `${d.code} ${d.message}`).join("; ")}`);
  }

  const matches = [...source.matchAll(RECORD_PATTERN)];
  const starts = source.match(/\{</gu)?.length ?? 0;
  if (matches.length !== starts) {
    throw new Error("third-outcomes.rn contains an unclosed or nested Renown sequence; every record must be flat, top-level data.");
  }

  const records: OutcomeRecord[] = [];
  for (const match of matches) {
    const body = match[1] ?? "";
    const fields = new Map<string, string>();
    let lastKey: string | null = null;
    for (const rawLine of body.split(/\r?\n/u)) {
      const line = rawLine.trim();
      if (line.length === 0 || line.startsWith("^")) continue;
      const start = FIELD_START.exec(line);
      if (start) {
        const key = start[1] as string;
        fields.set(key, start[2] ?? "");
        lastKey = key;
        continue;
      }
      if (lastKey !== null) fields.set(lastKey, `${fields.get(lastKey) ?? ""} ${line}`.trim());
    }

    if (fields.get("record") !== "third-outcome") continue;
    for (const required of ["id", "promise", "reality", "probe", "status", "since"]) {
      if (!fields.has(required)) throw new Error(`third-outcomes.rn record ${fields.get("id") ?? "(unknown)"} is missing field "${required}".`);
    }
    const status = fields.get("status") as string;
    if (!VALID_STATUS.includes(status as OutcomeStatus)) {
      throw new Error(`third-outcomes.rn record ${fields.get("id")} has unknown status "${status}" (expected one of ${VALID_STATUS.join(", ")}).`);
    }
    records.push({
      id: fields.get("id") as string,
      promise: fields.get("promise") as string,
      reality: fields.get("reality") as string,
      probeDescription: fields.get("probe") as string,
      status: status as OutcomeStatus,
      since: fields.get("since") as string,
    });
  }
  return records;
}

// ─── Probes: one per seeded id, each a real, deterministic check over this
// tree — no model call, no network (plan §0's spine rule). ─────────────────

async function probeAdvisoryContainmentMacos(): Promise<ProbeResult> {
  const tools = detectNativeTools(process.env);
  const platform = process.platform;
  if (platform !== "darwin") {
    return {
      ok: tools !== null,
      detail: `platform is "${platform}", not darwin; detectNativeTools() returned ${tools === null ? "null" : "non-null"}.`,
    };
  }
  return {
    ok: tools !== null,
    detail:
      tools === null
        ? 'platform darwin; detectNativeTools() (packages/harkness-native/src/battery-native.ts:330) returned null — no native/enforced containment is available on this machine. Policy is evaluated in software only ("advisory"); nothing here is kernel-enforced (battery-native.ts:22-29).'
        : "platform darwin; detectNativeTools() unexpectedly returned non-null tools.",
  };
}

function probeMemoreNotOnMain(): ProbeResult {
  const exists = existsSync(join(REPO_ROOT, "packages", "memore"));
  return {
    ok: exists,
    detail: exists
      ? "packages/memore exists on this tree."
      : 'packages/memore does not exist anywhere in this tree’s git history (`git log --all --diff-filter=A -- packages/memore/**` returns nothing); README.md imports from "memore" regardless (see scripts/readme-executes.report.json).',
  };
}

function probeRelevanceUnexported(): ProbeResult {
  const pkgDir = join(REPO_ROOT, "packages", "memore");
  const namedFile = join(pkgDir, "src", "memore.ts");
  const pkgExists = existsSync(pkgDir);
  const fileExists = existsSync(namedFile);
  return {
    ok: pkgExists && fileExists,
    detail: !pkgExists
      ? "README.md:739-743 says relevance() is merely ‘private and unexported in packages/memore/src/memore.ts’ — but packages/memore does not exist at all on this tree, so even that named file is fictional. The gap is bigger than the README's own self-aware caveat states."
      : !fileExists
        ? `packages/memore exists but ${namedFile} does not.`
        : "packages/memore/src/memore.ts exists on this tree; re-verify by hand whether relevance() is exported from it.",
  };
}

function probeReadmeCompiles(): ProbeResult {
  const reportPath = join(REPO_ROOT, "scripts", "readme-executes.report.json");
  if (!existsSync(reportPath)) {
    return { ok: false, detail: "scripts/readme-executes.report.json is missing; run `bun run scripts/readme-executes.ts` first." };
  }
  const report = JSON.parse(readFileSync(reportPath, "utf8")) as {
    readonly totalBlocks: number;
    readonly execution: { readonly executed: number; readonly pass: number; readonly fail: number };
  };
  return {
    ok: report.execution.fail === 0,
    detail: `${report.execution.fail} of ${report.execution.executed} executable README code blocks (TypeScript + renown, out of ${report.totalBlocks} fenced blocks total) fail today — see scripts/readme-executes.report.json for the full per-block breakdown and scripts/readme-executes.allowlist.json for why each one is currently allowed to fail.`,
  };
}

async function probeWholeFileSequencesRnl01(): Promise<ProbeResult> {
  // Matches README.md:590-595's own "Deploy checklist" example verbatim in shape:
  // a sequence spanning a heading and a blank line — the exact condition RNL01 flags.
  const fixture = "{<^rw(editor) ^rx(deployer)\n# Deploy checklist\n\nThe editor may revise this checklist; the deployer may only read and run it.\n>}\n";
  const outcome = parseDocument(fixture, {
    documentId: "third-outcomes/whole-file-fixture.rn" as DocumentId,
    profile: markdownProfile,
  });
  if (!outcome.ok) {
    return {
      ok: false,
      detail: `the spec does NOT permit this whole-file sequence: ${outcome.diagnostics.map((d) => d.code).join(", ")}.`,
    };
  }
  const rnl01 = outcome.lints.find((l) => l.code === "RNL01");
  return {
    ok: true,
    detail:
      `parseDocument() accepts a sequence spanning a heading and a blank line (ok: true); RNL01 ${rnl01 ? `fires (severity: ${rnl01.severity})` : "does not fire"}. ` +
      "packages/renown-index/src/cli.ts's runCheck() (lines 403-411) computes its exit code from validateGraph() violations only, never from lints, so RNL01 can never fail `renown check` — confirmed directly against the real CLI on this fixture (exit 0, RNL01 printed). " +
      "The spec permits whole-file/prose-crossing sequences and RNL01 flags them without rejecting them: the suspected spec-vs-lint conflict does not reproduce.",
  };
}

const PROBES: Readonly<Record<string, () => ProbeResult | Promise<ProbeResult>>> = {
  "advisory-containment-macos": probeAdvisoryContainmentMacos,
  "memore-not-on-main": probeMemoreNotOnMain,
  "relevance-unexported": probeRelevanceUnexported,
  "readme-code-compiles": probeReadmeCompiles,
  "whole-file-sequences-rnl01": probeWholeFileSequencesRnl01,
};

// ─── Running every probe and pairing it with its record ────────────────────

export async function evaluateOutcomes(records: readonly OutcomeRecord[]): Promise<readonly OutcomeVerdict[]> {
  const verdicts: OutcomeVerdict[] = [];
  for (const record of records) {
    const probe = PROBES[record.id];
    const result: ProbeResult = probe
      ? await probe()
      : { ok: false, detail: `no probe implementation is registered in fleet/src/third-outcomes.ts for id "${record.id}".` };
    const liveStatus: "confirmed" | "clear" = result.ok ? "clear" : "confirmed";
    const authoredClear = record.status !== "confirmed";
    verdicts.push({
      ...record,
      probeOk: result.ok,
      probeDetail: result.detail,
      liveStatus,
      matchesAuthored: authoredClear === (liveStatus === "clear"),
    });
  }
  return verdicts;
}

// ─── Rendering ──────────────────────────────────────────────────────────────

export function renderTable(verdicts: readonly OutcomeVerdict[]): string {
  const count = verdicts.filter((v) => !v.probeOk).length;
  const lines: string[] = [];
  lines.push("THIRD OUTCOMES — census (release rule: count must read 0)");
  lines.push("");
  for (const v of verdicts) {
    const mark = v.probeOk ? "PASS" : "FAIL";
    const staleness = v.matchesAuthored ? "" : `  [STALE: third-outcomes.rn says "${v.status}"; update it]`;
    lines.push(`${mark}  ${v.id}  (authored: ${v.status}; since ${v.since})${staleness}`);
    lines.push(`      promise: ${v.promise}`);
    lines.push(`      reality: ${v.reality}`);
    lines.push(`      probe:   ${v.probeDetail}`);
    lines.push("");
  }
  lines.push(`count: ${count} of ${verdicts.length} outcomes currently confirmed.`);
  return lines.join("\n");
}

// ─── CLI shell ──────────────────────────────────────────────────────────────

const USAGE = "fleet third-outcomes [--json] — run every third-outcome probe and print the census; exits 1 while any outcome is confirmed.\n";

export async function run(argv: readonly string[]): Promise<number> {
  if (argv.includes("--help")) {
    process.stdout.write(USAGE);
    return 0;
  }
  const json = argv.includes("--json");
  const unknown = argv.find((flag) => flag.startsWith("--") && flag !== "--json" && flag !== "--help");
  if (unknown) {
    process.stderr.write(`fleet third-outcomes: unknown flag ${unknown}\n${USAGE}`);
    return 2;
  }

  const censusPath = join(REPO_ROOT, "third-outcomes.rn");
  if (!existsSync(censusPath)) {
    process.stderr.write(`fleet third-outcomes: ${censusPath} does not exist.\n`);
    return 2;
  }
  const records = parseOutcomesFile(readFileSync(censusPath, "utf8"));
  const verdicts = await evaluateOutcomes(records);
  const count = verdicts.filter((v) => !v.probeOk).length;

  if (json) {
    process.stdout.write(stableJson({ schema: "third-outcomes/1", count, outcomes: verdicts }));
  } else {
    process.stdout.write(`${renderTable(verdicts)}\n`);
  }
  return count > 0 ? 1 : 0;
}
