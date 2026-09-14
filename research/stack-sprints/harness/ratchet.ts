import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { RunStore } from "../../../packages/sprint-core/src/index.ts";
import { readChain } from "./chains.ts";
import { appendReading, sha256, type SpineReport } from "./evidence.ts";
import { parseRecords } from "./records.ts";

/**
 * Klint's law, made a number and a list.
 *
 * {<The unit of accounting is the JUDGMENT FILE, not the run-store row. A judge answers a
 * request by writing a file; the cycle carries a standing verdict by writing another, marked
 * CARRIED; a request with no file is open. The store adds the one kind of decision that never
 * touches a file: a step the gate failed on a fail-on tag. Counting store rows instead would
 * double a carried reading (blocked once, then decided) and lose an original judgment written
 * after its run blocked — which the first cycle did three times. ^contract ^unit-is-the-file>}
 *
 * {<The judged fraction is (original judgments + open requests) over (originals + carried +
 * open + gate-only). It falls in two rungs: a standing judgment is carried onto identical
 * evidence, and a standing FAIL is promoted into the registry's `fail-on`, where the gate
 * decides alone. ^metric ^judged-fraction>}
 *
 * {<A ratchet candidate is a standing FAIL — original judgments all fail on one evidence set of
 * the spine the chain pins today, no dissent — that has held over at least `minCount` distinct STATES: readings with distinct
 * inputs digests, carries included. Decisions are not states. Three keys minted over one
 * unchanged tree by timing noise are one state, and the first cycle produced exactly such a
 * candidate before states were counted. The candidate names the registry line that would make
 * it a gate rule. Taking a candidate is a
 * reviewed edit to registry.rn, never an automatic one: a judgment that was stably WRONG would
 * otherwise become a wrong gate forever. ^contract ^candidate ^reviewed-not-automatic>}
 */
export const CARRIED_MARKER = "CARRIED from ";
export const PROGRAM_DIR = "research/stack-sprints";
/** The by-judge bucket for a judgment file that names no judge — every file written before provenance existed. */
export const UNATTRIBUTED = "unattributed";
export const RATCHET_LEDGER = `${PROGRAM_DIR}/readings/ratchet.rn`;

/**
 * {<Who ruled, with what prompt, when. sprint-core has carried a `JudgmentProvenance` type since
 * cycle 1 and `validateJudgment` requires it, but `recordedJudge` synthesises it as adapter
 * `recorded`, model `none` — so the identity of the agent that actually ruled was erased at the
 * moment its verdict was read back, and the judgment FILES carried only key, verdict and rationale.
 * This is the file's own copy, written by harness/judge-run.ts and by any agent answering a request
 * by hand. It is OPTIONAL on read: the nineteen files cycle 1 left carry none and must keep counting,
 * which is what the no-provenance test exists to hold. ^contract ^provenance ^optional-on-read>}
 */
export interface JudgmentProvenanceFile {
  adapter: string;
  model: string;
  promptDigest: string;
  promptVersion: string;
  at: string;
  agent: string;
}

export interface JudgmentFile {
  noun: string;
  key: string;
  verdict: string;
  carried: boolean;
  /** The stem shared with the request it answers. */
  stem: string;
  /** Who ruled, when the file says; null for every judgment written before the field existed. */
  provenance: JudgmentProvenanceFile | null;
}

/** The provenance object a judgment file carries, or null — an unreadable or partial one is null, never a guess. */
export function readProvenance(value: unknown): JudgmentProvenanceFile | null {
  if (typeof value !== "object" || value === null) return null;
  const p = value as Record<string, unknown>;
  if (typeof p["adapter"] !== "string" || p["adapter"].trim() === "") return null;
  const str = (k: string): string => (typeof p[k] === "string" ? (p[k] as string) : "");
  return { adapter: p["adapter"], model: str("model"), promptDigest: str("promptDigest"), promptVersion: str("promptVersion"), at: str("at"), agent: str("agent") };
}

export interface RequestFile {
  noun: string;
  key: string;
  evidence: string[];
  /** The reading's inputs digest as stamped on the request; null where the request predates the field. */
  inputsDigest: string | null;
  /** The pinned spine the request was asked of; null where the request predates the field. */
  spineDigest: string | null;
  /** The file stem the judgment shares. */
  stem: string;
}

export function readRequestFiles(root: string): RequestFile[] {
  const dir = join(root, PROGRAM_DIR, "requests");
  if (!existsSync(dir)) return [];
  const out: RequestFile[] = [];
  for (const n of readdirSync(dir).filter((n) => n.endsWith(".rn")).sort()) {
    for (const r of parseRecords(readFileSync(join(dir, n), "utf8"), n)) {
      if (r.kind !== "judgment-request" || !r.fields.key || !r.fields.sprint) continue;
      out.push({
        noun: r.fields.sprint,
        key: r.fields.key,
        evidence: (r.fields.evidence ?? "").split(/\s+/).filter((t) => t.length > 0).sort(),
        inputsDigest: r.fields["inputs-digest"] && r.fields["inputs-digest"] !== "none" ? r.fields["inputs-digest"]! : null,
        spineDigest: r.fields["spine-digest"] && r.fields["spine-digest"] !== "none" ? r.fields["spine-digest"]! : null,
        stem: n.replace(/\.rn$/, ""),
      });
    }
  }
  return out;
}

/** Judgment files paired with the request they answer, by stem; a judgment with no request is unusable and is not counted. */
export function readJudgmentFiles(root: string): JudgmentFile[] {
  const out: JudgmentFile[] = [];
  for (const r of readRequestFiles(root)) {
    const p = join(root, PROGRAM_DIR, "judgments", `${r.stem}.json`);
    if (!existsSync(p)) continue;
    try {
      const j = JSON.parse(readFileSync(p, "utf8")) as { key?: unknown; verdict?: unknown; rationale?: unknown; provenance?: unknown };
      if (typeof j.key !== "string" || j.key !== r.key || typeof j.verdict !== "string") continue;
      out.push({ noun: r.noun, key: r.key, verdict: j.verdict, carried: typeof j.rationale === "string" && j.rationale.startsWith(CARRIED_MARKER), stem: r.stem, provenance: readProvenance(j.provenance) });
    } catch {
      /* not a judgment */
    }
  }
  return out;
}

export interface JudgedFraction {
  /** Original judgment files — each one a judge's work. */
  judged: number;
  /** Carried judgment files — decisions with no judge. */
  carried: number;
  /** Requests with no judgment file — decisions still owed to a judge. */
  blocked: number;
  /** Store steps the gate failed on a fail-on tag — decisions with no judge and no fixture. */
  gateOnly: number;
  total: number;
}

export function gateOnlySteps(store: RunStore): number {
  let n = 0;
  for (const run of store.listRuns(10000)) {
    for (const step of store.readSteps(run.runId)) {
      if (step.status === "skipped" || step.status === "pending") continue;
      if (!step.gate && step.evidence.includes("measured")) n++;
    }
  }
  return n;
}

export interface JudgeTally {
  adapter: string;
  count: number;
}

/** Every judgment file grouped by the adapter that wrote it, sorted; files with no provenance fall under `unattributed`. */
export function byJudge(root: string): JudgeTally[] {
  const counts = new Map<string, number>();
  for (const j of readJudgmentFiles(root)) {
    const adapter = j.provenance?.adapter ?? UNATTRIBUTED;
    counts.set(adapter, (counts.get(adapter) ?? 0) + 1);
  }
  return [...counts.entries()].map(([adapter, count]) => ({ adapter, count })).sort((a, b) => a.adapter.localeCompare(b.adapter));
}

export function fmtByJudge(tally: readonly JudgeTally[]): string {
  return tally.length === 0 ? "none" : tally.map((t) => `${t.adapter}=${t.count}`).join(" ");
}

/**
 * {<`store` may be null. `gateOnly` is the one term of the fraction that comes from the run store,
 * which is git-ignored and absent from a fresh clone, so a reader with only the repository could not
 * recompute the number the ratchet prints. With no store the term is zero AND the reading says the
 * store was absent, so a true zero and an unmeasured one are told apart. ^contract ^store-may-be-absent>}
 */
/**
 * Requests with no judgment file, asked of the spine their chain pins today: the decisions still owed
 * to a judge. A request asked of a spine the chain no longer pins is closed by the re-pin, not owed —
 * one rule, held in one function, because the fraction's `blocked` term and the reading's inputs
 * digest must never disagree about what is open.
 */
export function openRequestFiles(root: string): RequestFile[] {
  const answered = new Set(readJudgmentFiles(root).map((j) => j.stem));
  return readRequestFiles(root).filter((r) => !answered.has(r.stem) && r.spineDigest === currentSpine(root, r.noun));
}

export function judgedFraction(root: string, store: RunStore | null): JudgedFraction {
  const judgments = readJudgmentFiles(root);
  const judged = judgments.filter((j) => !j.carried).length;
  const carried = judgments.filter((j) => j.carried).length;
  const blocked = openRequestFiles(root).length;
  const gateOnly = store === null ? 0 : gateOnlySteps(store);
  return { judged, carried, blocked, gateOnly, total: judged + carried + blocked + gateOnly };
}

export interface Standing {
  sprint: string;
  /** The spine the verdicts were drawn on — "legacy" for requests that predate the field. A changed spine starts a new standing. */
  spine: string;
  evidence: string[];
  /** Verdicts of the original judgments on this evidence set. */
  originals: string[];
  carried: number;
  /** Distinct states the verdict has held over: inputs digests, or the key itself where a request predates the field. */
  states: number;
}

/** Every (sprint, spine, evidence set) with at least one original judgment, how often it has decided, and over how many states. */
export function standing(root: string): Standing[] {
  const requests = new Map<string, RequestFile>();
  for (const r of readRequestFiles(root)) requests.set(r.stem, r);
  const groups = new Map<string, Standing & { seen: Set<string> }>();
  for (const j of readJudgmentFiles(root)) {
    const r = requests.get(j.stem);
    if (r === undefined || j.verdict === "abstain") continue;
    const spine = r.spineDigest ?? "legacy";
    const key = `${j.noun}|${spine}|${r.evidence.join(" ")}`;
    const g = groups.get(key) ?? { sprint: j.noun, spine, evidence: r.evidence, originals: [], carried: 0, states: 0, seen: new Set<string>() };
    if (j.carried) g.carried++;
    else g.originals.push(j.verdict);
    g.seen.add(r.inputsDigest ?? j.key);
    g.states = g.seen.size;
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.originals.length > 0)
    .map(({ seen: _seen, ...g }) => g)
    .sort((a, b) => a.sprint.localeCompare(b.sprint) || a.spine.localeCompare(b.spine) || a.evidence.join(" ").localeCompare(b.evidence.join(" ")));
}

/** The digest of the spine a sprint's chain pins today, or null when no chain is built. */
export function currentSpine(root: string, noun: string): string | null {
  const chain = readChain(root, noun);
  return chain ? String(chain.steps[0]!.spine.digest) : null;
}

export interface Declined {
  sprint: string;
  evidence: string[];
  reason: string;
  by: string;
  on: string;
}

/** declined.rn: candidates a reviewer looked at and kept a judge on, with the reason; the ratchet stops offering a declined set. */
export function readDeclined(root: string): Declined[] {
  const p = join(root, PROGRAM_DIR, "declined.rn");
  if (!existsSync(p)) return [];
  return parseRecords(readFileSync(p, "utf8"), p)
    .filter((r) => r.kind === "declined-candidate" && r.fields.sprint && r.fields.evidence)
    .map((r) => ({ sprint: r.fields.sprint!, evidence: r.fields.evidence!.split(/\s+/).filter((t) => t.length > 0).sort(), reason: r.fields.reason ?? "", by: r.fields.by ?? "", on: r.fields.on ?? "" }));
}

export interface RatchetCandidate {
  sprint: string;
  /** The spine the promotion is for: always the one the chain pins today. */
  spine: string;
  evidence: string[];
  verdict: "fail";
  /** Decisions drawn: originals plus carries. */
  count: number;
  /** Distinct states those decisions covered — the number the threshold is on. */
  states: number;
  rule: string;
  /** The declined.rn record that keeps this set off the offer, or null when it is offered. */
  declined: Declined | null;
}

function standingFails(root: string, minCount: number): RatchetCandidate[] {
  const declined = readDeclined(root);
  const out: RatchetCandidate[] = [];
  for (const g of standing(root)) {
    const verdicts = new Set(g.originals);
    if (verdicts.size !== 1 || !verdicts.has("fail")) continue;
    if (g.states < minCount) continue;
    if (g.spine !== currentSpine(root, g.sprint)) continue; // a verdict on a retired spine promotes nothing
    const tags = g.evidence.filter((t) => t !== "measured");
    if (tags.length === 0) continue;
    const d = declined.find((x) => x.sprint === g.sprint && x.evidence.join(" ") === g.evidence.join(" ")) ?? null;
    out.push({ sprint: g.sprint, spine: g.spine, evidence: g.evidence, verdict: "fail", count: g.originals.length + g.carried, states: g.states, rule: `fail-on: ${tags.join(" ")}`, declined: d });
  }
  return out.sort((a, b) => b.states - a.states || b.count - a.count || a.sprint.localeCompare(b.sprint));
}

/** Standing FAILs the ratchet offers for promotion. */
export function candidates(root: string, minCount = 3): RatchetCandidate[] {
  return standingFails(root, minCount).filter((c) => c.declined === null);
}

/** Standing FAILs a reviewer declined: reported, never offered. */
export function declinedCandidates(root: string, minCount = 3): RatchetCandidate[] {
  return standingFails(root, minCount).filter((c) => c.declined !== null);
}

export function fractionValue(fraction: JudgedFraction): number {
  return fraction.total === 0 ? NaN : (fraction.judged + fraction.blocked) / fraction.total;
}

/**
 * {<One record per ratchet run, appended to readings/ratchet.rn in the program's own `record: reading`
 * shape — the shape a spine's ledger already uses, so no third form is invented and readings.ts's
 * delta machinery reads it unchanged. sprint-core's `series` was considered and rejected on the
 * bytes: `sprint/series@1` is a fan-out of passes over chains with a join, not a ledger over time.
 * The inputs digest is over every input of the four terms — the judgment tuples, the open requests
 * with the spine each was asked of, and the store's presence with its gate-only count — so two
 * readings that read the same are the same state and two that differ are visibly two. It was over
 * the judgment files alone until 2026-09-09, and the ledger then carried one digest for two readings
 * whose value, blocked term and store presence all differed: a digest that covers only one term of
 * four cannot tell the states of the other three apart. ^contract ^ratchet-ledger ^inputs-are-all-four-terms>}
 */
export function appendRatchetReading(
  root: string,
  fraction: JudgedFraction,
  standingCount: number,
  candidateCount: number,
  declinedCount: number,
  runStorePresent: boolean,
  when: string,
): void {
  const tally = byJudge(root);
  const files = readJudgmentFiles(root);
  const report: SpineReport = {
    sprint: "ratchet",
    metric: "judged-fraction",
    value: fractionValue(fraction),
    unit: "fraction",
    direction: "lower",
    fields: {
      judged: fraction.judged,
      carried: fraction.carried,
      blocked: fraction.blocked,
      "gate-only": fraction.gateOnly,
      standing: standingCount,
      candidates: candidateCount,
      declined: declinedCount,
      "by-judge": fmtByJudge(tally),
      "run-store": runStorePresent ? "present" : "absent",
    },
    summary: {},
    evidence: runStorePresent ? ["measured"] : ["measured", "run-store-absent"],
    inputsDigest: sha256([
      ...files.flatMap((f) => [f.stem, f.verdict, f.carried ? "carried" : "original", f.provenance?.adapter ?? UNATTRIBUTED]),
      "open-requests",
      ...openRequestFiles(root).flatMap((r) => [r.stem, r.spineDigest ?? "none"]),
      "run-store",
      runStorePresent ? "present" : "absent",
      fraction.gateOnly,
    ]),
  };
  const ledger = join(root, RATCHET_LEDGER);
  // evidence.ts's own header says "appended by its spine"; there is no ratchet spine, so the header
  // is written here and appendReading finds the file already present.
  if (!existsSync(ledger)) {
    mkdirSync(dirname(ledger), { recursive: true });
    writeFileSync(ledger, "#!renown/1.1\n# Readings — the ratchet's own fraction, appended once per run by harness/ratchet.ts; generated, never edited\n\n", "utf8");
  }
  appendReading(ledger, report, when);
}

export function renderRatchet(cands: RatchetCandidate[], fraction: JudgedFraction, when: string, minCount: number, standings: Standing[] = [], declined: RatchetCandidate[] = [], tally: readonly JudgeTally[] = []): string {
  const lines = [
    "#!renown/1.1",
    "# Ratchet — generated by harness/ratchet.ts, do not edit",
    "",
    "{<record: ratchet",
    "schema: soverain/stack-sprints-ratchet@1",
    `generated: ${when}`,
    `min-count: ${minCount}`,
    `judged-fraction: ${fraction.total === 0 ? "n/a" : fractionValue(fraction).toFixed(3)}`,
    `judged: ${fraction.judged}`,
    `carried: ${fraction.carried}`,
    `blocked: ${fraction.blocked}`,
    `gate-only: ${fraction.gateOnly}`,
    `standing: ${standings.length}`,
    `candidates: ${cands.length}`,
    `declined: ${declined.length}`,
    `by-judge: ${fmtByJudge(tally)}`,
    "rule: the unit is the judgment file — an original is a judge's work, a carried one is a decision with no judge, an open request asked of the spine the chain pins today is a decision still owed (a request asked of a retired spine is closed by the re-pin); a standing verdict is one original per spine and evidence set, carried onto every later reading of the same spine with the same tags (a changed spine is a new instrument and starts a new standing); a candidate is a standing FAIL that has held over at least min-count distinct states (readings with distinct inputs digests, carries included — decisions over one unchanged tree are one state), and the line it proposes names one evidence set that goes into the sprint's registry record by a reviewed edit, after which the gate fails the step without a judge whenever that whole set is present; a candidate a reviewer declines is recorded in declined.rn with the reason and is reported here, never offered again while the record stands",
    "^ratchet ^generated>}",
    "",
  ];
  for (const s of standings) {
    lines.push(
      "{<record: standing",
      `sprint: ${s.sprint}`,
      `spine: ${s.spine}`,
      `evidence: ${s.evidence.join(" ")}`,
      `originals: ${s.originals.join(" ")}`,
      `carried: ${s.carried}`,
      `states: ${s.states}`,
      "^standing>}",
      "",
    );
  }
  for (const c of cands) {
    lines.push(
      "{<record: ratchet-candidate",
      `sprint: ${c.sprint}`,
      `spine: ${c.spine}`,
      `evidence: ${c.evidence.join(" ")}`,
      `verdict: ${c.verdict}`,
      `count: ${c.count}`,
      `states: ${c.states}`,
      `rule: ${c.rule}`,
      "^ratchet-candidate>}",
      "",
    );
  }
  for (const c of declined) {
    lines.push(
      "{<record: ratchet-declined",
      `sprint: ${c.sprint}`,
      `spine: ${c.spine}`,
      `evidence: ${c.evidence.join(" ")}`,
      `verdict: ${c.verdict}`,
      `count: ${c.count}`,
      `states: ${c.states}`,
      `rule: ${c.rule}`,
      `reason: ${c.declined!.reason}`,
      `by: ${c.declined!.by}`,
      `on: ${c.declined!.on}`,
      "^ratchet-declined>}",
      "",
    );
  }
  return lines.join("\n");
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..", "..", "..");
  const db = join(root, PROGRAM_DIR, ".local", "runs.db");
  const out = join(root, PROGRAM_DIR, "ratchet.rn");
  const minArg = process.argv.indexOf("--min-count");
  const minCount = minArg >= 0 ? Number(process.argv[minArg + 1]) : 3;
  // A missing run store is no longer a refusal: three of the fraction's four terms are file-based and
  // a fresh clone has no store at all. The reading stamps the store absent so gate-only is not read
  // as a measured zero.
  const runStorePresent = existsSync(db);
  const store = runStorePresent ? new RunStore({ db, env: process.env }) : null;
  try {
    const cands = candidates(root, minCount);
    const fraction = judgedFraction(root, store);
    const standings = standing(root);
    const declined = declinedCandidates(root, minCount);
    const tally = byJudge(root);
    const when = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    writeFileSync(out, renderRatchet(cands, fraction, when, minCount, standings, declined, tally), "utf8");
    appendRatchetReading(root, fraction, standings.length, cands.length, declined.length, runStorePresent, when);
    console.log(`judged ${fraction.judged}, carried ${fraction.carried}, blocked ${fraction.blocked}, gate-only ${fraction.gateOnly}${runStorePresent ? "" : " (no run store: gate-only unmeasured)"}; by judge ${fmtByJudge(tally)}; ${standings.length} standing, ${cands.length} candidate(s), ${declined.length} declined -> ${out}`);
    console.log(`  reading appended -> ${RATCHET_LEDGER}`);
    for (const c of cands) console.log(`  ${c.sprint}: fail x${c.count} over ${c.states} state(s) on [${c.evidence.join(" ")}] -> ${c.rule}`);
    for (const c of declined) console.log(`  declined ${c.sprint} on [${c.evidence.join(" ")}] by ${c.declined!.by} ${c.declined!.on}: ${c.declined!.reason}`);
  } finally {
    store?.close();
  }
}
