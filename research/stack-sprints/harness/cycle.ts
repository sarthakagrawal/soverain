import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  PROMPT_VERSION,
  RunStore,
  collectProposals,
  draftManifest,
  freezeManifest,
  recordedJudge,
  renderJudgePrompt,
  startRun,
  systemSpawner,
  type Clock,
  type CompileOptions,
  type IsoUtcTimestamp,
  type Judge,
  type JudgeRequest,
  type RecordedJudgment,
  type RunReport,
  type Sha256Hex,
  type Spawner,
} from "../../../packages/sprint-core/src/index.ts";
import { canonicalRequestKey } from "../../../packages/sprint-core/src/judge.ts";
import { chainDrift, readChain, CHAINS_DIR, READINGS_DIR } from "./chains.ts";
import { readReadings } from "./evidence.ts";
import { barStatus, fmtDelta, latestDelta } from "./readings.ts";
import { judgedFraction } from "./ratchet.ts";
import { parseRecords, rnFilesUnder } from "./records.ts";
import { loadRegistry, type SprintEntry } from "./registry.ts";

/**
 * One cycle: every live, current chain runs through sprint-core's startRun; a step with no
 * recorded judgment BLOCKS and leaves a request file an agent answers by writing a judgment;
 * a step with one passes or fails, and its rationale is harvested for proposals (sprint-core's
 * own store) and commissions (this program's briefs). Then findings.rn is regenerated.
 *
 * {<The cycle refuses rather than improvises. A drifted chain is not rebuilt here; HALT stops
 * everything; a spine that fails its gate is recorded as failed, never re-run with different
 * arguments. Every write this module makes is under research/stack-sprints/ and every one is
 * either generated (findings, proposals, requests) or append-only (the run store). ^contract ^refuse>}
 *
 * {<The carry. sprint-core keys a judgment on the spine's exact stdout, so a reading whose
 * numbers moved but whose evidence tags did not would need a fresh judge every time — the
 * first cycle produced exactly that when the program's own generated files changed a count.
 * A judgment on an evidence set is instead CARRIED: when a step blocks on a request whose
 * sprint, evidence set and tissue match an already-judged request, the standing verdict is
 * written as the new key's judgment, marked CARRIED, and the step re-runs against it. The
 * tags are the spine's own declaration of what matters; a reading that differs in a way that
 * matters must print a different tag. That is the ratchet's first rung, and the second is
 * the registry's `fail-on`, which makes a standing FAIL a gate rule with no fixture at all.
 * ^contract ^carry ^ratchet>}
 */
export const PROGRAM_DIR = "research/stack-sprints";
export const JUDGMENTS_DIR = `${PROGRAM_DIR}/judgments`;
export const REQUESTS_DIR = `${PROGRAM_DIR}/requests`;
export const COMMISSIONS_DIR = `${PROGRAM_DIR}/commissions`;
export const RESULTS_DIR = `${PROGRAM_DIR}/results`;
export const LOCAL_DIR = `${PROGRAM_DIR}/.local`;
export const HALT_FILE = `${PROGRAM_DIR}/harness/HALT`;
/** noun → runId of the most recent run, written by every cycle: two runs inside one second tie on started_at, so findings cannot trust the store's order. */
export const LATEST_FILE = `${LOCAL_DIR}/latest-runs.json`;

export function readLatest(root: string): Record<string, string> {
  const p = join(root, LATEST_FILE);
  if (!existsSync(p)) return {};
  try {
    const parsed = JSON.parse(readFileSync(p, "utf8")) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}
export const COMMISSION_MARKER = "SPRINT-COMMISSION: ";
export const CARRIED_MARKER = "CARRIED from ";

export const PROMPT_PATH = resolve(import.meta.dir, "..", "..", "..", "packages", "sprint-core", "prompts", "tissue-judgment.rn");

export function promptText(): string {
  return readFileSync(PROMPT_PATH, "utf8");
}

export function promptDigest(): Sha256Hex {
  return createHash("sha256").update(promptText(), "utf8").digest("hex") as Sha256Hex;
}

export const systemClock: Clock = Object.freeze({
  now: () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z") as IsoUtcTimestamp,
});

/** Clock-free, as sprint-core's CLI does it: the manifest must not change with the wall clock. */
export const IR_OPTIONS: CompileOptions = Object.freeze({
  namespace: "stack-sprints",
  revision: "1",
  compilerVersion: "sprint-core@1",
  provenance: Object.freeze({ author: "stack-sprints", tool: "cycle.ts", source: null, createdAt: "1970-01-01T00:00:00Z" as IsoUtcTimestamp }),
});

export function loadJudgments(dir: string): RecordedJudgment[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .sort()
    .flatMap((n) => {
      try {
        return [JSON.parse(readFileSync(join(dir, n), "utf8")) as RecordedJudgment];
      } catch {
        return [];
      }
    })
    .filter((j) => typeof j.key === "string" && /^[0-9a-f]{64}$/.test(j.key) && ["pass", "fail", "abstain"].includes(j.verdict) && typeof j.rationale === "string");
}

/** sprint-core's recorded judge, plus a side channel that captures every request it had no fixture for. */
export function capturingJudge(fixtures: readonly RecordedJudgment[], clock: Clock, digest: Sha256Hex): { judge: Judge; captured: JudgeRequest[] } {
  const inner = recordedJudge(fixtures, clock, digest);
  const captured: JudgeRequest[] = [];
  const judge: Judge = Object.freeze({
    id: "recorded",
    judge(request: JudgeRequest) {
      const judgment = inner.judge(request);
      if (judgment.reason === "no-fixture") captured.push(request);
      return judgment;
    },
  });
  return { judge, captured };
}

export function short(key: string): string {
  return key.slice(0, 8);
}

export function tissueDigest(tissue: string): string {
  return createHash("sha256").update(tissue, "utf8").digest("hex");
}

/**
 * The request an agent answers. sprint-core's rendered prompt carries the tissue and the
 * evidence tags but not the spine's stdout — its template has no placeholder for it — so the
 * summary is appended here for the agent; the command judge never sees it, which proposals.rn
 * records as a proposal to sprint-core.
 */
export function requestText(noun: string, request: JudgeRequest, key: string, template: string, inputsDigest: string | null = null, spineDigest: string | null = null, stem: string = `${noun}-${short(key)}`): string {
  const rendered = renderJudgePrompt(template, request);
  return [
    "#!renown/1.1",
    `# Judgment request — ${noun}, key ${short(key)}`,
    "",
    "{<record: judgment-request",
    "schema: soverain/stack-sprints-request@1",
    `sprint: ${noun}`,
    `key: ${key}`,
    `ordinal: ${request.ordinal}`,
    `evidence: ${request.evidence.join(" ")}`,
    `tissue-digest: ${tissueDigest(request.tissue)}`,
    `inputs-digest: ${inputsDigest ?? "none"}`,
    `spine-digest: ${spineDigest ?? "none"}`,
    `exit-code: ${request.exitCode === null ? "null" : request.exitCode}`,
    `answer: write ${JUDGMENTS_DIR}/${stem}.json as one JSON object {"key": "<the key above>", "verdict": "pass" | "fail" | "abstain", "rationale": "<text>"}; fail is a finding; a rationale line beginning SPRINT-COMMISSION: names a brief you wrote under ${COMMISSIONS_DIR}/ (schema.rn, record commission, fenced prompt); a rationale line beginning SPRINT-PROPOSAL: is a spine improvement`,
    "^judgment-request ^open>}",
    "",
    "## The prompt, as sprint-core renders it",
    "",
    "```",
    rendered.trimEnd(),
    "```",
    "",
    "## The spine's summary — the last 4096 bytes of its stdout, which the rendered prompt omits",
    "",
    "```",
    request.stdoutExcerpt.trimEnd(),
    "```",
    "",
  ].join("\n");
}

export function commissionsIn(rationale: string): string[] {
  return [
    ...new Set(
      rationale
        .split(/\r?\n/)
        .filter((l) => l.startsWith(COMMISSION_MARKER))
        .map((l) => l.slice(COMMISSION_MARKER.length).trim())
        .filter((l) => l.length > 0),
    ),
  ];
}

export interface RequestMeta {
  noun: string;
  key: string;
  evidence: string[];
  tissueDigest: string | null;
  /** The reading's inputs digest, stamped when the request was written; null where a request predates the field. */
  inputsDigest: string | null;
  /** The pinned spine's digest at request time — the instrument the question was asked of; null where a request predates the field. */
  spineDigest: string | null;
  /** The file stem the judgment shares. */
  stem: string;
  file: string;
}

/** Every request file ever written for the program — the archive of (key → evidence, tissue). */
export function parseRequests(root: string): RequestMeta[] {
  const dir = join(root, REQUESTS_DIR);
  if (!existsSync(dir)) return [];
  const out: RequestMeta[] = [];
  for (const n of readdirSync(dir).filter((n) => n.endsWith(".rn")).sort()) {
    for (const r of parseRecords(readFileSync(join(dir, n), "utf8"), n)) {
      if (r.kind !== "judgment-request" || !r.fields.key || !r.fields.sprint) continue;
      out.push({
        noun: r.fields.sprint,
        key: r.fields.key,
        evidence: (r.fields.evidence ?? "").split(/\s+/).filter((t) => t.length > 0).sort(),
        tissueDigest: r.fields["tissue-digest"] ?? null,
        inputsDigest: r.fields["inputs-digest"] && r.fields["inputs-digest"] !== "none" ? r.fields["inputs-digest"]! : null,
        spineDigest: r.fields["spine-digest"] && r.fields["spine-digest"] !== "none" ? r.fields["spine-digest"]! : null,
        stem: n.replace(/\.rn$/, ""),
        file: n,
      });
    }
  }
  return out;
}

/**
 * The stem a request file and its judgment share: `<noun>-<key8>`, suffixed with the spine's first
 * eight hex characters when that key was already asked of a different spine. sprint-core's request
 * key does not cover the spine, so a spine that changes without changing its output would otherwise
 * collide with the judgment its predecessor earned; the stem is the program's identity for a question.
 */
export function requestStem(root: string, noun: string, key: string, spineDigest: string | null): string {
  const base = `${noun}-${short(key)}`;
  const existing = join(root, REQUESTS_DIR, `${base}.rn`);
  if (spineDigest === null || !existsSync(existing)) return base;
  const prior = parseRecords(readFileSync(existing, "utf8"), existing).find((r) => r.kind === "judgment-request");
  return prior?.fields["spine-digest"] === spineDigest ? base : `${base}-${short(spineDigest)}`;
}

export function judgmentPath(root: string, stem: string): string {
  return join(root, JUDGMENTS_DIR, `${stem}.json`);
}

/** The judgments a run may use: those answering a request asked of this sprint and THIS spine, paired by file stem. */
export function fixturesFor(root: string, noun: string, spineDigest: string | null): RecordedJudgment[] {
  if (spineDigest === null) return [];
  const out: RecordedJudgment[] = [];
  for (const r of parseRequests(root)) {
    if (r.noun !== noun || r.spineDigest !== spineDigest) continue;
    const j = readJudgment(judgmentPath(root, r.stem));
    if (j !== null && j.key === r.key && ["pass", "fail", "abstain"].includes(j.verdict) && typeof j.rationale === "string") out.push(j);
  }
  return out;
}

export function readJudgment(path: string): RecordedJudgment | null {
  if (!existsSync(path)) return null;
  try {
    const j = JSON.parse(readFileSync(path, "utf8")) as RecordedJudgment;
    return typeof j.key === "string" && typeof j.verdict === "string" ? j : null;
  } catch {
    return null;
  }
}

export function isCarried(j: { rationale: string }): boolean {
  return j.rationale.startsWith(CARRIED_MARKER);
}

export interface Carry {
  fromKey: string;
  verdict: RecordedJudgment["verdict"];
  rationale: string;
}

/**
 * A standing ORIGINAL judgment for the same sprint, SPINE, evidence set and tissue — the verdict
 * a new key inherits. The spine is part of the key because a changed spine is a new instrument:
 * the first commission executed by this program rewrote a spine's classification rules, the new
 * spine printed the same three tags over a different measurement, and the old verdict carried
 * onto a reading its judge had never seen. A request that predates the spine-digest field never
 * carries. Carried judgments are never carry sources: one original judgment stands behind every
 * carry, so a wrong reading is one file to correct. An abstain never stands: it asked for the
 * next reading, and carrying it would answer that reading with the same shrug.
 */
export function findCarry(root: string, noun: string, evidence: readonly string[], tissue: string, spineDigest: string): Carry | null {
  const want = [...evidence].sort().join(" ");
  const digest = tissueDigest(tissue);
  for (const r of parseRequests(root)) {
    if (r.noun !== noun || r.evidence.join(" ") !== want) continue;
    if (r.tissueDigest !== null && r.tissueDigest !== digest) continue;
    if (r.spineDigest !== spineDigest) continue;
    const j = readJudgment(judgmentPath(root, r.stem));
    if (j === null || j.key !== r.key || isCarried(j) || j.verdict === "abstain") continue;
    return { fromKey: r.key, verdict: j.verdict, rationale: j.rationale };
  }
  return null;
}

export type DecidedBy = "gate" | "judge" | "carried";

export interface SprintOutcome {
  noun: string;
  status: "passed" | "failed" | "failed-by-gate" | "blocked" | "abstained" | "refused" | "spine-failed" | "owed" | "skipped";
  decidedBy: DecidedBy | null;
  reason: string;
  runId: string | null;
  evidence: string[];
  requestKey: string | null;
  /** The request file written for a blocked step, repository-relative. */
  requestFile: string | null;
  carriedFrom: string | null;
  commissions: string[];
  proposals: string[];
}

export interface CycleOptions {
  root: string;
  label: string;
  only?: string;
  clock?: Clock;
  spawner?: Spawner;
  registryPath?: string;
  /** Carry standing judgments onto new keys with identical evidence (default true). */
  carry?: boolean;
  /** Write proposals.rn even when it would hold fewer records than the committed file does (default false). */
  allowViewShrink?: boolean;
}

export interface CycleReport {
  label: string;
  halted: boolean;
  outcomes: SprintOutcome[];
  registryIssues: string[];
  /** The measurement that refused to regenerate the two committed views, or null when they were regenerated. */
  viewsRefused: ViewGuard | null;
  /** What proposals.rn held against what this cycle wrote, or null when no render was attempted. */
  proposalsView: ViewShrink | null;
}

/** Runs this checkout's store holds, in total and by sprint. */
export interface StoreRuns {
  total: number;
  byNoun: Map<string, number>;
}

export function storeRuns(store: RunStore): StoreRuns {
  const byNoun = new Map<string, number>();
  const runs = store.listRuns(100000);
  for (const r of runs) byNoun.set(r.chainNoun, (byNoun.get(r.chainNoun) ?? 0) + 1);
  return { total: runs.length, byNoun };
}

export interface ViewGuard {
  /** Runs this checkout's store holds. */
  runs: number;
  /** Readings the live sprints' ledgers hold — the basis findings.rn already counts on. */
  readings: number;
  /** Live sprints whose ledger holds readings and for which the store holds no run at all. */
  unaccounted: string[];
  ok: boolean;
}

/**
 * {<The run store is git-ignored and per-checkout; proposals.rn and findings.rn are the program's
 * committed memory of every cycle it has ever run. A cycle in a checkout whose store cannot account
 * for the ledgers renders both views out of a history it does not hold and DELETES what they carry —
 * which is what the judge-seam build did on 2026-09-09, seventy-eight proposals to none and six
 * findings to none, in the commit that built the instrument meant to catch a done-state whose
 * artifact does not match. So the store is measured against the ledgers before either view is
 * written, and the cycle refuses rather than rendering. ^contract ^views-are-committed-memory ^refuse>}
 *
 * {<The test is per sprint, not a bare comparison of the two totals. Readings legitimately outnumber
 * runs — a ledger is committed and travels between checkouts while a store does not, and this
 * repository's own tree carries forty-eight readings against forty-seven runs — so `runs < readings`
 * would refuse the healthy state too. What no healthy state contains is a LIVE sprint whose ledger
 * holds readings and whose runs the store holds none of: that is exactly the shape of a lost store,
 * and it is the shape that empties a view. Both totals are still measured and printed, because the
 * refusal must show its numbers. ^contract ^per-sprint-not-per-total ^decision>}
 */
export function viewGuard(root: string, entries: readonly SprintEntry[], runs: StoreRuns): ViewGuard {
  let readings = 0;
  const unaccounted: string[] = [];
  for (const e of entries) {
    if (e.status !== "live") continue;
    const n = readReadings(join(root, READINGS_DIR, `${e.noun}.rn`)).length;
    readings += n;
    if (n > 0 && (runs.byNoun.get(e.noun) ?? 0) === 0) unaccounted.push(e.noun);
  }
  unaccounted.sort();
  return { runs: runs.total, readings, unaccounted, ok: unaccounted.length === 0 };
}

export function refusalText(g: ViewGuard): string {
  return `views: ${g.runs} run(s) in this checkout's store against ${g.readings} reading(s) in the live sprints' ledgers${
    g.ok ? "; every live sprint with readings has a run" : `; the store holds no run at all for ${g.unaccounted.join(", ")} — proposals.rn and findings.rn were NOT regenerated`
  }`;
}

/** `record: proposal` sequences in a rendered or committed view — never the `record: proposals` header. */
export function countProposalRecords(text: string): number {
  let n = 0;
  for (const line of text.split("\n")) {
    if (line.trim().replace(/^\{</, "").trim() === "record: proposal") n++;
  }
  return n;
}

/** What the committed proposals.rn holds against what a render is about to write. */
export interface ProposalCount {
  /** `record: proposal` sequences the committed file holds; 0 when there is no file yet. */
  held: number;
  /** `record: proposal` sequences the render carries. */
  writing: number;
  /** True when the write would drop rows the committed file remembers. */
  shrinks: boolean;
}

export interface ViewShrink extends ProposalCount {
  /** Whether proposals.rn was written; false on a refusal. */
  written: boolean;
}

/**
 * {<The store guard above cannot see the shape the second gate found: a FULL cycle in a checkout
 * with no store passes it by construction, because every live sprint has just been run, and yet
 * proposals.rn — whose rows are one harvest per run that read a rationale, accumulated over every
 * cycle the program has ever run — falls to what this cycle alone harvested. So the second detector
 * counts on the FILE and never on the store: what the committed view holds against what the render
 * carries. A storeless checkout, a partial store and a full store all meet the same rule, and a
 * file that carries no `holds:` header is measured exactly as well as one that does. ^contract
 * ^count-on-the-file ^gate-finding-a-eight>}
 */
export function proposalShrink(root: string, rendered: string): ProposalCount {
  const path = join(root, PROGRAM_DIR, "proposals.rn");
  const held = existsSync(path) ? countProposalRecords(readFileSync(path, "utf8")) : 0;
  const writing = countProposalRecords(rendered);
  return { held, writing, shrinks: writing < held };
}

export function shrinkRefusalText(v: ProposalCount): string {
  return `proposals: the committed proposals.rn holds ${v.held} record(s) and this cycle would write ${v.writing} — NOT regenerated, its bytes unchanged. A row is one harvest by one run, accumulated over every cycle this program has run, and this checkout's store holds only the runs it made. Bring the store that holds the rest into ${LOCAL_DIR}/, or pass --allow-view-shrink to write the smaller view on purpose. findings.rn, the readings and any request this cycle wrote are in place — only proposals.rn was refused.`;
}

export function shrinkWrittenText(v: ProposalCount): string {
  return `proposals: regenerated from ${v.held} to ${v.writing} record(s) — a shrink, written because --allow-view-shrink was given`;
}

interface Pass {
  outcome: SprintOutcome;
  request: JudgeRequest | null;
  /** The pinned spine the run used; null when the chain was refused. */
  spineDigest: string | null;
}

function blankOutcome(): Pick<SprintOutcome, "runId" | "evidence" | "requestKey" | "requestFile" | "carriedFrom" | "commissions" | "proposals" | "decidedBy"> {
  return { runId: null, evidence: [], requestKey: null, requestFile: null, carriedFrom: null, commissions: [], proposals: [], decidedBy: null };
}

function runOne(root: string, entry: SprintEntry, label: string, store: RunStore, clock: Clock, spawner: Spawner, digest: Sha256Hex): Pass {
  const blank = blankOutcome();
  const drift = chainDrift(root, entry);
  if (drift !== null) return { outcome: { noun: entry.noun, status: "refused", reason: drift.reason, ...blank }, request: null, spineDigest: null };
  const chain = readChain(root, entry.noun)!;
  const spineDigest = String(chain.steps[0]!.spine.digest);
  const fixtures = fixturesFor(root, entry.noun, spineDigest);
  const manifest = freezeManifest(
    draftManifest(chain, {
      workspace: root,
      label,
      judge: { provider: "recorded", promptVersion: PROMPT_VERSION, promptDigest: digest },
      spawner: { kind: spawner.kind, enforcement: "none" },
      irOptions: IR_OPTIONS,
    }),
    clock,
  );
  const { judge, captured } = capturingJudge(fixtures, clock, digest);
  let report: RunReport;
  try {
    report = startRun(chain, manifest, {
      spawner,
      judge,
      clock,
      store,
      readArtifact: (artifact) => readFileSync(join(root, artifact)),
      timeoutMs: entry.timeoutMs,
    });
  } catch (error) {
    return { outcome: { noun: entry.noun, status: "spine-failed", reason: error instanceof Error ? error.message : String(error), ...blank, runId: manifest.runId }, request: null, spineDigest };
  }
  const step = report.steps[0]!;
  const measured = step.evidence.includes("measured");
  let status: SprintOutcome["status"];
  let decidedBy: DecidedBy | null = null;
  if (step.status === "passed") {
    status = "passed";
    decidedBy = step.judgment && isCarried(step.judgment) ? "carried" : "judge";
  } else if (step.status === "failed") {
    if (step.gate) {
      status = "failed";
      decidedBy = step.judgment && isCarried(step.judgment) ? "carried" : "judge";
    } else if (measured) {
      status = "failed-by-gate";
      decidedBy = "gate";
    } else {
      status = "spine-failed";
    }
  } else if (step.status === "blocked" && step.judgment !== null && step.judgment.verdict === "abstain" && step.judgment.reason === "judged") {
    // sprint-core's recorded judge also answers "abstain" when it has no fixture; only a judge's own abstain is a verdict.
    status = "abstained";
    decidedBy = isCarried(step.judgment) ? "carried" : "judge";
  } else {
    status = "blocked";
  }
  const reason = step.gate
    ? (step.judgment?.reason ?? "no judgment")
    : measured
      ? `gate failed on a fail-on tag: evidence ${step.evidence.join(" ")}`
      : `gate failed: exit ${step.exitCode ?? "null"}, evidence ${step.evidence.join(" ") || "(none)"}`;
  const outcome: SprintOutcome = {
    noun: entry.noun,
    status,
    decidedBy,
    reason,
    runId: report.runId,
    evidence: [...step.evidence],
    requestKey: null,
    requestFile: null,
    carriedFrom: null,
    commissions: step.judgment ? commissionsIn(step.judgment.rationale).filter((p) => existsSync(join(root, p))) : [],
    proposals: step.judgment ? [...collectProposals(step.judgment.rationale)] : [],
  };
  const request = step.status === "blocked" && captured.length > 0 ? captured[0]! : null;
  if (request !== null) outcome.requestKey = canonicalRequestKey(request);
  return { outcome, request, spineDigest };
}

export function runCycle(opts: CycleOptions): CycleReport {
  const root = resolve(opts.root);
  const clock = opts.clock ?? systemClock;
  const spawner = opts.spawner ?? systemSpawner;
  const carry = opts.carry ?? true;
  const { entries, issues } = loadRegistry(root, opts.registryPath);
  const registryIssues = issues.map((i) => `${i.noun}: ${i.message}`);
  const outcomes: SprintOutcome[] = [];
  if (existsSync(join(root, HALT_FILE))) {
    for (const e of entries) outcomes.push({ noun: e.noun, status: "skipped", reason: "HALT file present", ...blankOutcome() });
    return { label: opts.label, halted: true, outcomes, registryIssues, viewsRefused: null, proposalsView: null };
  }
  const localDir = join(root, LOCAL_DIR);
  mkdirSync(localDir, { recursive: true });
  mkdirSync(join(root, REQUESTS_DIR), { recursive: true });
  mkdirSync(join(root, JUDGMENTS_DIR), { recursive: true });
  mkdirSync(join(root, READINGS_DIR), { recursive: true });
  const store = new RunStore({ db: join(localDir, "runs.db"), env: process.env });
  let guard: ViewGuard | null = null;
  let proposals: ViewShrink | null = null;
  const template = promptText();
  const digest = promptDigest();
  try {
    const carried: SprintEntry[] = [];
    const latest = readLatest(root);
    for (const entry of entries) {
      if (opts.only !== undefined && entry.noun !== opts.only) continue;
      if (entry.status !== "live") {
        outcomes.push({ noun: entry.noun, status: "owed", reason: "registered, no spine written", ...blankOutcome() });
        continue;
      }
      const pass = runOne(root, entry, opts.label, store, clock, spawner, digest);
      if (pass.outcome.runId !== null) latest[entry.noun] = pass.outcome.runId;
      if (pass.request !== null) {
        const key = pass.outcome.requestKey!;
        const stem = requestStem(root, entry.noun, key, pass.spineDigest);
        const path = join(root, REQUESTS_DIR, `${stem}.rn`);
        pass.outcome.requestFile = `${REQUESTS_DIR}/${stem}.rn`;
        if (!existsSync(path)) {
          const inputs = readReadings(join(root, READINGS_DIR, `${entry.noun}.rn`)).at(-1)?.inputsDigest ?? null;
          writeFileSync(path, requestText(entry.noun, pass.request, key, template, inputs, pass.spineDigest, stem), "utf8");
        }
        const source = carry && pass.spineDigest !== null ? findCarry(root, entry.noun, pass.request.evidence, pass.request.tissue, pass.spineDigest) : null;
        if (source !== null) {
          const judgment: RecordedJudgment = {
            key: key as Sha256Hex,
            verdict: source.verdict,
            rationale: `${CARRIED_MARKER}${short(source.fromKey)} on identical evidence [${[...pass.request.evidence].sort().join(" ")}]\n${source.rationale}`,
          };
          writeFileSync(judgmentPath(root, stem), JSON.stringify(judgment, null, 2) + "\n", "utf8");
          pass.outcome.carriedFrom = source.fromKey;
          carried.push(entry);
        }
      }
      outcomes.push(pass.outcome);
    }
    if (carried.length > 0) {
      for (const entry of carried) {
        const again = runOne(root, entry, `${opts.label}-carried`, store, clock, spawner, digest);
        if (again.outcome.runId !== null) latest[entry.noun] = again.outcome.runId;
        const i = outcomes.findIndex((o) => o.noun === entry.noun);
        const prior = outcomes[i]!;
        if (again.request !== null) {
          // The tree moved between the two runs and the re-run minted a new key: one carry per cycle,
          // so this request is written and left open rather than carried again or silently dropped.
          const key = again.outcome.requestKey!;
          const stem = requestStem(root, entry.noun, key, again.spineDigest);
          const path = join(root, REQUESTS_DIR, `${stem}.rn`);
          if (!existsSync(path)) {
            const inputs = readReadings(join(root, READINGS_DIR, `${entry.noun}.rn`)).at(-1)?.inputsDigest ?? null;
            writeFileSync(path, requestText(entry.noun, again.request, key, template, inputs, again.spineDigest, stem), "utf8");
          }
          outcomes[i] = { ...again.outcome, carriedFrom: null, requestFile: `${REQUESTS_DIR}/${stem}.rn`, reason: `re-run minted a new key after the carry; request written, one carry per cycle` };
          continue;
        }
        outcomes[i] = { ...again.outcome, carriedFrom: prior.carriedFrom, requestKey: prior.requestKey, requestFile: prior.requestFile };
      }
    }
    writeFileSync(join(root, LATEST_FILE), JSON.stringify(latest, null, 2) + "\n", "utf8");
    // The guard runs after the sprints and before the views: a sprint this cycle ran is a sprint the
    // store can speak for, and neither view is written from a store that cannot speak for the rest.
    guard = viewGuard(root, entries, storeRuns(store));
    if (guard.ok) {
      // The second detector, on the file: the harvests a committed view remembers are never silently
      // dropped, even by a cycle whose store the first guard is content with.
      const rendered = renderProposals(store, clock.now());
      const count = proposalShrink(root, rendered);
      const write = !count.shrinks || opts.allowViewShrink === true;
      if (write) writeFileSync(join(root, PROGRAM_DIR, "proposals.rn"), rendered, "utf8");
      proposals = { ...count, written: write };
      // findings.rn is rendered from the latest run of every live sprint, which the first guard has
      // just proved this store can speak for, so it is written even when the harvests are refused.
      writeFileSync(join(root, PROGRAM_DIR, "findings.rn"), renderFindings(root, entries, store, opts.label, clock.now(), latest), "utf8");
    }
  } finally {
    store.close();
  }
  return { label: opts.label, halted: false, outcomes, registryIssues, viewsRefused: guard !== null && !guard.ok ? guard : null, proposalsView: proposals };
}

export function renderProposals(store: RunStore, when: string): string {
  const rows: string[] = [];
  let held = 0;
  for (const p of store.listProposals()) {
    const run = store.readRun(p.runId);
    held++;
    rows.push(
      "{<record: proposal",
      `sprint: ${run?.chainNoun ?? "unknown"}`,
      `run: ${p.runId}`,
      `spine-digest: ${p.currentSpineDigest}`,
      `text: ${p.text}`,
      `created: ${p.createdAt}`,
      "^proposal>}",
      "",
    );
  }
  // The count is written into the header so the file says what it holds, for a reader and for the
  // next cycle's refusal; the guard counts the records themselves, so a file without this line —
  // which is every file this program committed before today — is measured exactly as well.
  const lines = [
    "#!renown/1.1",
    "# Proposals — spine improvements harvested from judge rationales by harness/cycle.ts; generated, do not edit",
    "",
    "{<record: proposals",
    "schema: soverain/stack-sprints-proposals@1",
    `generated: ${when}`,
    `holds: ${held}`,
    "rule: a proposal is a rationale line beginning SPRINT-PROPOSAL:, recorded by sprint-core against the spine digest it was made on; taking one is a reviewed edit to the spine; a proposal repeated by a carried judgment is listed once per run it was harvested in",
    "^proposals ^generated>}",
    "",
    "{<Standing, harness-authored: sprint-core's judge prompt (packages/sprint-core/prompts/tissue-judgment.rn) carries the tissue and the evidence tags but no placeholder for the spine's stdout, so a command judge sees a measurement sprint's tags and never its numbers. Proposal to sprint-core: a `{{STDOUT_EXCERPT}}` substitution in renderJudgePrompt and the template. Until then this program's request files append the excerpt for the agent. ^proposal ^to-sprint-core ^stdout-excerpt>}",
    "",
  ];
  return lines.concat(rows).join("\n");
}

interface CommissionRow {
  id: string;
  sprint: string;
  predictedDelta: string;
  executor: string;
  file: string;
}

interface ResultRow {
  commission: string;
  before: string;
  after: string;
  delta: string;
  livesAt: string;
}

function commissionRows(root: string): CommissionRow[] {
  const dir = join(root, COMMISSIONS_DIR);
  if (!existsSync(dir)) return [];
  const rows: CommissionRow[] = [];
  for (const f of rnFilesUnder(dir)) {
    for (const r of parseRecords(readFileSync(f, "utf8"), f)) {
      if (r.kind !== "commission") continue;
      rows.push({ id: r.fields.id ?? "?", sprint: r.fields.sprint ?? "?", predictedDelta: r.fields["predicted-delta"] ?? "?", executor: r.fields.executor ?? "?", file: f.slice(root.length + 1) });
    }
  }
  return rows;
}

function resultRows(root: string): ResultRow[] {
  const dir = join(root, RESULTS_DIR);
  if (!existsSync(dir)) return [];
  const rows: ResultRow[] = [];
  for (const f of rnFilesUnder(dir)) {
    for (const r of parseRecords(readFileSync(f, "utf8"), f)) {
      if (r.kind !== "result") continue;
      rows.push({ commission: r.fields.commission ?? "?", before: r.fields.before ?? "?", after: r.fields.after ?? "?", delta: r.fields.delta ?? "?", livesAt: r.fields["lives-at"] ?? "?" });
    }
  }
  return rows;
}

/** Requests with no judgment file yet, by sprint. */
/** Requests with no judgment, asked of the spine each chain pins today; a request asked of a retired spine is closed by the re-pin. */
export function openRequests(root: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of parseRequests(root)) {
    if (existsSync(judgmentPath(root, r.stem))) continue;
    const chain = readChain(root, r.noun);
    if (chain !== null && r.spineDigest !== String(chain.steps[0]!.spine.digest)) continue;
    out.set(r.noun, [...(out.get(r.noun) ?? []), r.stem.slice(r.noun.length + 1)]);
  }
  return out;
}

export function renderFindings(root: string, entries: SprintEntry[], store: RunStore, label: string, when: string, latest: Record<string, string> = readLatest(root)): string {
  const runs = store.listRuns(10000);
  const commissions = commissionRows(root);
  const results = resultRows(root);
  const requests = openRequests(root);
  const fraction = judgedFraction(root, store);
  const rows: string[] = [];
  let findings = 0;
  let readingsTotal = 0;
  for (const entry of entries) {
    const readings = readReadings(join(root, READINGS_DIR, `${entry.noun}.rn`));
    readingsTotal += readings.length;
    const d = latestDelta(readings);
    const lastRun = (latest[entry.noun] ? store.readRun(latest[entry.noun]!) : null) ?? runs.find((r) => r.chainNoun === entry.noun);
    const step = lastRun ? store.readSteps(lastRun.runId)[0] : undefined;
    let verdict: string;
    let decidedBy = "none";
    if (entry.status === "owed") verdict = "owed";
    else if (step === undefined) verdict = "not-run";
    else if (step.status === "passed") {
      verdict = "pass";
      decidedBy = step.judgment && isCarried(JSON.parse(step.judgment) as { rationale: string }) ? "carried" : "judge";
    } else if (step.status === "failed") {
      if (step.gate) {
        verdict = "fail";
        decidedBy = step.judgment && isCarried(JSON.parse(step.judgment) as { rationale: string }) ? "carried" : "judge";
      } else if (step.evidence.includes("measured")) {
        verdict = "fail";
        decidedBy = "gate";
      } else verdict = "spine-failed";
    } else if (step.status === "blocked" && step.judgeVerdict === "abstain" && step.judgeReason === "judged") {
      verdict = "abstain";
      decidedBy = step.judgment && isCarried(JSON.parse(step.judgment) as { rationale: string }) ? "carried" : "judge";
    } else verdict = step.status;
    if (verdict === "fail") findings++;
    const bar = d ? barStatus(d.latest.value, entry.bar, entry.direction) : "no-bar";
    const mine = commissions.filter((c) => c.sprint === entry.noun);
    const mineResults = results.filter((r) => mine.some((c) => c.id === r.commission));
    const open = requests.get(entry.noun) ?? [];
    rows.push(
      "{<record: finding",
      `sprint: ${entry.noun}`,
      `status: ${entry.status}`,
      `verdict: ${verdict}`,
      `decided-by: ${decidedBy}`,
      `metric: ${entry.metric} (${entry.unit}, ${entry.direction} is better)`,
      `reading: ${d ? `${Number.isFinite(d.latest.value) ? d.latest.value : "n/a"} ${entry.unit} at ${d.latest.at}` : "none"}`,
      `delta: ${d ? fmtDelta(d) : "none"}`,
      `bar: ${bar}${entry.bar === null ? "" : ` (bar ${entry.bar})`}`,
      `fail-on: ${entry.failOn.length ? entry.failOn.join(" ") : "none"}`,
      `evidence: ${d ? d.latest.evidence.join(" ") : "none"}`,
      `open-requests: ${open.length ? open.join(" ") : "none"}`,
      `commissions: ${mine.length ? mine.map((c) => `${c.id} [${c.executor}, predicted ${c.predictedDelta}]`).join(" | ") : "none"}`,
      `results: ${mineResults.length ? mineResults.map((r) => `${r.commission}: ${r.before} -> ${r.after} (${r.delta}) at ${r.livesAt}`).join(" | ") : "none"}`,
      `example: ${entry.example}`,
      `^finding ^${verdict}>}`,
      "",
    );
  }
  const head = [
    "#!renown/1.1",
    "# Findings — generated by harness/cycle.ts, do not edit",
    "",
    "{<record: findings",
    "schema: soverain/stack-sprints-findings@1",
    `generated: ${when}`,
    `cycle: ${label}`,
    `sprints: ${entries.length} (live ${entries.filter((e) => e.status === "live").length}, owed ${entries.filter((e) => e.status === "owed").length})`,
    `readings: ${readingsTotal}`,
    `findings: ${findings} — a finding is a fail verdict on the latest run, decided by a judge, by a carried judgment, or by the gate`,
    `open-requests: ${[...requests.values()].reduce((n, v) => n + v.length, 0)}`,
    `commissions: ${commissions.length}`,
    `results: ${results.length}`,
    `judged-fraction: ${fraction.total === 0 ? "n/a" : `${fraction.judged + fraction.blocked}/${fraction.total} (${((fraction.judged + fraction.blocked) / fraction.total).toFixed(3)})`} — original judgments plus open requests, over every decision (${fraction.carried} carried, ${fraction.gateOnly} decided by the gate alone); the ratchet drives it down`,
    "^findings ^generated>}",
    "",
  ];
  return head.concat(rows).join("\n");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (name: string): string | undefined => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] && !args[i + 1]!.startsWith("--") ? args[i + 1] : undefined;
  };
  if (args.includes("--help")) {
    console.log("cycle.ts [--label <cycle>] [--only <noun>] [--root <repo>] [--no-carry] [--allow-view-shrink]\n\nRuns every live, current chain through sprint-core; writes requests/ for what blocked; carries standing judgments onto identical evidence; regenerates findings.rn and proposals.rn. Exit 1 if any chain was refused or any spine failed; 2 if HALT is present; 3 if a committed view was refused — either because this checkout's store cannot account for the ledgers, or because proposals.rn would hold fewer records than the committed file already holds. --allow-view-shrink writes that smaller proposals view on purpose and prints the delta.");
    process.exit(0);
  }
  const root = resolve(opt("root") ?? resolve(import.meta.dir, "..", "..", ".."));
  const label = opt("label") ?? new Date().toISOString().slice(0, 13).replace("T", "-");
  const report = runCycle({ root, label, carry: !args.includes("--no-carry"), allowViewShrink: args.includes("--allow-view-shrink"), ...(opt("only") ? { only: opt("only") } : {}) });
  for (const o of report.outcomes) {
    console.log(
      `${o.status.padEnd(14)} ${o.noun.padEnd(24)} ${o.decidedBy ? `[${o.decidedBy}] ` : ""}${o.reason}${o.requestFile && o.status === "blocked" ? ` -> ${o.requestFile}` : ""}${o.carriedFrom ? ` carried from ${short(o.carriedFrom)}` : ""}${o.commissions.length ? ` commissions: ${o.commissions.join(", ")}` : ""}`,
    );
  }
  for (const i of report.registryIssues) console.error(`registry: ${i}`);
  if (report.halted) {
    console.log("HALT present; nothing ran");
    process.exit(2);
  }
  if (report.viewsRefused !== null) {
    console.error(refusalText(report.viewsRefused));
    console.error("the store is git-ignored and per-checkout: the runs those ledgers remember live in the checkout that made them, and bringing that store into research/stack-sprints/.local/ is the only way to regenerate a committed view here. A checkout without it can run one sprint and record one request; running every live sprint here would satisfy this guard while writing away every harvest the store never held");
    process.exit(3);
  }
  if (report.proposalsView !== null && !report.proposalsView.written) {
    console.error(shrinkRefusalText(report.proposalsView));
    process.exit(3);
  }
  if (report.proposalsView !== null && report.proposalsView.shrinks) console.log(shrinkWrittenText(report.proposalsView));
  console.log(`cycle ${label}: findings.rn and proposals.rn regenerated`);
  process.exit(report.outcomes.some((o) => o.status === "refused" || o.status === "spine-failed") || report.registryIssues.length > 0 ? 1 : 0);
}
