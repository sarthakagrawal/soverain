/**
 * Sprint series: ordered pass groups that fan sprint chains out and join
 * their verdicts under one guaranteed form. [Track K, plans/PLAN_portrait-one-shot_20260902.rn]
 *
 * {<A series is `{ schema, noun, form, passes }`. The brief's own literal
 * shape — `{ schema: "sprint/series@1", noun, form, passes, join }` — reads
 * as one flattened list of every field in the type, not five top-level keys:
 * the surrounding prose ties `join` to "each group" of `passes`, so `join`
 * lives on `SeriesPass`, one per fan-out, not once on `Series`. `form` is
 * stored as the raw `Rule` the brief names ("a Rule ... evaluated with
 * evaluateForm"), not pre-wrapped into a branded `FormExpr`: evaluation
 * wraps it in a throwaway atom node the same way `sprintStep` wraps a bare
 * gate `Rule` before calling `evaluateForm`, so the stored series stays
 * exactly the JSON-plain shape a `.rn`-adjacent series file can hold.
 * `SpCode` in `./types.js` is a closed, protected union (ADR-0022 bars
 * editing `types.ts`), so a new, separate `SeriesError`/`SrCode` pair covers
 * this module's own failures rather than smuggling new codes into a pinned
 * one. ^decision ^why>}
 *
 * {<A pass "passes" when its join is satisfied AND the series form holds
 * against a summary atom of that pass (the two are independent checks, like
 * a step's deterministic gate and its judge: the join is the tissue-free
 * arithmetic — `all` needs every chain, `any` needs one, `quorum(n)` needs
 * n — and the form is the structural guarantee every pass must present
 * regardless of which chains ran). A chain in a fan-out is declared
 * parallel — the chains are mutually independent by construction — but v1
 * drives `startRun` for each one in plain array order, synchronously, and
 * says so here rather than in a scattered inline comment. The instant one
 * pass does not pass, every later pass is skipped without running a single
 * chain (mirroring `run.ts`'s chain-of-steps skip once `stop` is set) — so
 * "a failing pass blocks the join" one level up: the blocked pass's own
 * join is never even evaluated. A pass whose join fails only because a
 * constituent chain came back `blocked` (an abstaining judge, not a hard
 * failure) is itself reported `blocked` rather than `failed`, so the
 * uncertainty propagates instead of being overclaimed as a defect.
 * ^decision ^invariant>}
 *
 * {<`SeriesDeps` is `RunDeps` (imported, never edited) plus one addition,
 * `manifestFor`, because every chain in a fan-out needs its own
 * content-addressed `RunManifest` but a series-run shares one spawner,
 * judge, clock, store and `readArtifact` the way one `sprint run` invocation
 * does today. ^hazard: this assumes every chain in a series resolves
 * artifacts against the same workspace; a series spanning workspaces is out
 * of scope for v1 and unrepresentable through this `deps` shape.
 * `parseSeries` validates structure and reuses `parseSprintChain` per
 * embedded chain, but — unlike `parseSprintChain` — does not demand the
 * input already equal its own canonical re-encoding: series files are
 * authored, not content-addressed the way a frozen chain digest is, so
 * byte-canonical round-tripping is not a property this format needs.
 * ^decision>}
 *
 * {<The memoir is a pure render of a `SeriesReport` already produced by
 * `startSeries` — `compileSeriesMemoir` takes the report and a caller-
 * supplied `by:` line, and is not a field `startSeries` fills in itself —
 * so provenance (plan §1: `print:`/`provenance: derived`/`from:`/`by:`,
 * never a wall-clock stamp) stays exactly the caller's to state, and the
 * memoir stays byte-identical for byte-identical `(series, report, meta)`
 * inputs with no hidden clock anywhere in this module. ^contract
 * ^provenance ^byte-identical>}
 */
import {
  compoundNounPattern,
  encodeRuleCanonical,
  eq,
  evaluateForm,
  parseRule,
  type Rule,
  type WorkAtom,
} from "@soverain/soverain-kernel";
import type { RunManifest } from "./manifest.js";
import { startRun, type RunDeps, type RunReport } from "./run.js";
import {
  canonicalJson,
  MAX_CHAIN_LENGTH,
  parseSprintChain,
  sha256,
  type CompoundNoun,
  type SprintChain,
} from "./types.js";

export const SERIES_SCHEMA: "sprint/series@1" = "sprint/series@1";
/** Reuses the chain fence (`MAX_CHAIN_LENGTH`) rather than inventing a second arbitrary cap. */
export const MAX_SERIES_PASSES = MAX_CHAIN_LENGTH;

// --- errors ------------------------------------------------------------------

export type SrCode = "SR001" | "SR002" | "SR003" | "SR004" | "SR005";

export class SeriesError extends Error {
  readonly code: SrCode;

  constructor(code: SrCode, message: string, options?: { readonly cause?: unknown }) {
    super(message, options === undefined ? undefined : { cause: options.cause });
    this.name = "SeriesError";
    this.code = code;
  }
}

export interface SrIssue {
  readonly code: SrCode;
  readonly path: readonly (string | number)[];
  readonly message: string;
}

function srIssue(code: SrCode, path: readonly (string | number)[], message: string): SrIssue {
  return Object.freeze({ code, path: Object.freeze([...path]), message });
}

// --- join ----------------------------------------------------------------

export type SeriesJoin = { readonly kind: "all" } | { readonly kind: "any" } | { readonly kind: "quorum"; readonly n: number };

export function joinLabel(join: SeriesJoin): string {
  return join.kind === "quorum" ? `quorum(${join.n})` : join.kind;
}

function joinSatisfied(join: SeriesJoin, passedCount: number, total: number): boolean {
  switch (join.kind) {
    case "all":
      return passedCount === total;
    case "any":
      return passedCount >= 1;
    case "quorum":
      return passedCount >= join.n;
  }
}

function validateJoin(join: SeriesJoin, total: number, passNoun: string): void {
  if (join === null || typeof join !== "object") throw new SeriesError("SR003", `pass ${passNoun} has an invalid join`);
  if (join.kind === "all" || join.kind === "any") return;
  if (join.kind === "quorum") {
    if (!Number.isInteger(join.n) || join.n < 1 || join.n > total) {
      throw new SeriesError("SR003", `pass ${passNoun} quorum(${join.n}) must be an integer between 1 and ${total}`);
    }
    return;
  }
  throw new SeriesError("SR003", `pass ${passNoun} has an unknown join kind`);
}

// --- shape -----------------------------------------------------------------

export interface SeriesPass {
  readonly noun: CompoundNoun;
  readonly chains: readonly SprintChain[];
  readonly join: SeriesJoin;
}

export interface Series {
  readonly schema: "sprint/series@1";
  readonly noun: CompoundNoun;
  readonly form: Rule;
  readonly passes: readonly SeriesPass[];
}

export interface SeriesPassInput {
  readonly noun: string;
  readonly chains: readonly SprintChain[];
  readonly join: SeriesJoin;
}

export function seriesPass(input: SeriesPassInput): SeriesPass {
  if (input === null || typeof input !== "object") throw new SeriesError("SR001", "a series pass must be an object");
  if (!compoundNounPattern.test(input.noun)) throw new SeriesError("SR001", `invalid pass noun ${JSON.stringify(input.noun)}`);
  if (!Array.isArray(input.chains) || input.chains.length === 0) {
    throw new SeriesError("SR001", `pass ${input.noun} needs at least one chain in its fan-out`);
  }
  const nouns = new Set<string>();
  for (const chain of input.chains) {
    if (nouns.has(chain.noun)) throw new SeriesError("SR002", `duplicate chain noun ${chain.noun} in pass ${input.noun}`);
    nouns.add(chain.noun);
  }
  validateJoin(input.join, input.chains.length, input.noun);
  return Object.freeze({
    noun: input.noun as CompoundNoun,
    chains: Object.freeze([...input.chains]),
    join: Object.freeze({ ...input.join }) as SeriesJoin,
  });
}

/** The default spectacle: every pass summary atom really is a pass verdict, nothing more. */
export const DEFAULT_SERIES_FORM: Rule = eq("operation", "sprint.pass");

export interface SeriesInput {
  readonly noun: string;
  readonly form?: Rule;
  readonly passes: readonly SeriesPass[];
}

export function series(input: SeriesInput): Series {
  if (input === null || typeof input !== "object") throw new SeriesError("SR001", "a series must be an object");
  if (!compoundNounPattern.test(input.noun)) throw new SeriesError("SR001", `invalid series noun ${JSON.stringify(input.noun)}`);
  if (!Array.isArray(input.passes) || input.passes.length === 0) {
    throw new SeriesError("SR001", `series ${input.noun} needs at least one pass`);
  }
  if (input.passes.length > MAX_SERIES_PASSES) throw new SeriesError("SR004", `series exceeds ${MAX_SERIES_PASSES} passes`);
  const nouns = new Set<string>();
  for (const pass of input.passes) {
    if (nouns.has(pass.noun)) throw new SeriesError("SR002", `duplicate pass noun ${pass.noun}`);
    nouns.add(pass.noun);
  }
  return Object.freeze({
    schema: SERIES_SCHEMA,
    noun: input.noun as CompoundNoun,
    form: input.form ?? DEFAULT_SERIES_FORM,
    passes: Object.freeze([...input.passes]),
  });
}

// --- parse -------------------------------------------------------------------

export type SeriesOutcome = { readonly ok: true; readonly series: Series } | { readonly ok: false; readonly errors: readonly SrIssue[] };

function isPlainSeriesObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

function parseJoin(raw: unknown, ordinal: number, errors: SrIssue[]): SeriesJoin | null {
  if (!isPlainSeriesObject(raw)) {
    errors.push(srIssue("SR003", ["passes", ordinal, "join"], "invalid join"));
    return null;
  }
  const kind = raw["kind"];
  if (kind === "all" || kind === "any") return { kind };
  if (kind === "quorum") {
    const n = raw["n"];
    if (typeof n === "number") return { kind: "quorum", n };
  }
  errors.push(srIssue("SR003", ["passes", ordinal, "join"], "invalid join"));
  return null;
}

/**
 * Parses a series definition file: structural validation plus one
 * `parseSprintChain` per embedded chain and one `parseRule` for `form`. See
 * the header — this is deliberately not a byte-canonical round-trip check.
 */
export function parseSeries(value: unknown): SeriesOutcome {
  const errors: SrIssue[] = [];
  if (!isPlainSeriesObject(value)) {
    return { ok: false, errors: [srIssue("SR001", [], "series definition must be a plain object")] };
  }
  if (value["schema"] !== SERIES_SCHEMA) errors.push(srIssue("SR001", ["schema"], "invalid series schema"));
  const noun = value["noun"];
  if (typeof noun !== "string" || !compoundNounPattern.test(noun)) {
    errors.push(srIssue("SR001", ["noun"], "invalid series noun"));
  }
  const formOutcome = parseRule(value["form"]);
  if (!formOutcome.ok) errors.push(srIssue("SR005", ["form"], formOutcome.errors[0]?.message ?? "invalid form rule"));
  const rawPasses = value["passes"];
  if (!Array.isArray(rawPasses) || rawPasses.length === 0) {
    errors.push(srIssue("SR001", ["passes"], "passes must be a non-empty array"));
  }
  if (errors.length > 0 || !Array.isArray(rawPasses) || !formOutcome.ok) return { ok: false, errors };

  const passes: SeriesPass[] = [];
  rawPasses.forEach((raw, ordinal) => {
    if (!isPlainSeriesObject(raw)) {
      errors.push(srIssue("SR001", ["passes", ordinal], "invalid pass envelope"));
      return;
    }
    const passNoun = raw["noun"];
    if (typeof passNoun !== "string") {
      errors.push(srIssue("SR001", ["passes", ordinal, "noun"], "invalid pass noun"));
      return;
    }
    const join = parseJoin(raw["join"], ordinal, errors);
    const rawChains = raw["chains"];
    if (!Array.isArray(rawChains) || rawChains.length === 0) {
      errors.push(srIssue("SR001", ["passes", ordinal, "chains"], "chains must be a non-empty array"));
      return;
    }
    const chains: SprintChain[] = [];
    let chainsOk = true;
    rawChains.forEach((rawChain, chainOrdinal) => {
      const outcome = parseSprintChain(rawChain);
      if (!outcome.ok) {
        chainsOk = false;
        errors.push(srIssue("SR001", ["passes", ordinal, "chains", chainOrdinal], outcome.errors[0]?.message ?? "invalid chain"));
        return;
      }
      chains.push(outcome.chain);
    });
    if (join === null || !chainsOk) return;
    try {
      passes.push(seriesPass({ noun: passNoun, chains, join }));
    } catch (error) {
      errors.push(srIssue(error instanceof SeriesError ? error.code : "SR001", ["passes", ordinal], error instanceof Error ? error.message : String(error)));
    }
  });
  if (errors.length > 0) return { ok: false, errors };

  try {
    return { ok: true, series: series({ noun: noun as string, form: formOutcome.rule, passes }) };
  } catch (error) {
    return { ok: false, errors: [srIssue(error instanceof SeriesError ? error.code : "SR001", [], error instanceof Error ? error.message : String(error))] };
  }
}

// --- run ---------------------------------------------------------------------

export interface SeriesDeps extends RunDeps {
  readonly manifestFor: (chain: SprintChain) => RunManifest;
}

export type SeriesStatus = "passed" | "failed" | "blocked";
export type SeriesPassStatus = "passed" | "failed" | "blocked" | "skipped";

export interface SeriesChainOutcome {
  readonly noun: CompoundNoun;
  readonly report: RunReport | null;
}

export interface SeriesPassOutcome {
  readonly ordinal: number;
  readonly noun: CompoundNoun;
  readonly join: SeriesJoin;
  readonly status: SeriesPassStatus;
  readonly spectacle: boolean | null;
  readonly chains: readonly SeriesChainOutcome[];
}

export interface SeriesReport {
  readonly ok: boolean;
  readonly schema: "sprint-series-run/1";
  readonly noun: CompoundNoun;
  readonly status: SeriesStatus;
  readonly passes: readonly SeriesPassOutcome[];
}

interface RanChainOutcome {
  readonly noun: CompoundNoun;
  readonly report: RunReport;
}

const SPECTACLE_NOUN = "series-spectacle" as CompoundNoun;

function evaluateSeriesForm(form: Rule, atom: WorkAtom): boolean {
  return evaluateForm({ op: "atom", value: { noun: SPECTACLE_NOUN, rule: form, guidance: "every pass must satisfy the series form" } }, atom);
}

function passAtom(seriesNoun: CompoundNoun, pass: SeriesPass, ordinal: number, chains: readonly RanChainOutcome[], satisfied: boolean): WorkAtom {
  const statuses = chains.map((outcome) => `${outcome.noun}:${outcome.report.status}`).sort();
  const passedNouns = chains.filter((outcome) => outcome.report.ok).map((outcome) => outcome.noun).sort();
  return Object.freeze({
    id: `${seriesNoun}#pass-${String(ordinal).padStart(4, "0")}`,
    process: `sprint-series:${seriesNoun}`,
    resource: pass.noun,
    operation: "sprint.pass",
    method: joinLabel(pass.join),
    before: null,
    after: sha256(canonicalJson(statuses)),
    labels: new Set([`join:${joinLabel(pass.join)}`, `satisfied:${String(satisfied)}`, `chains:${String(chains.length)}`, ...statuses.map((status) => `status:${status}`)]),
    evidence: new Set(passedNouns),
  }) as unknown as WorkAtom;
}

function finalSeriesStatus(stop: SeriesPassStatus | null): SeriesStatus {
  if (stop === null) return "passed";
  return stop === "blocked" ? "blocked" : "failed";
}

/**
 * Drives the existing `startRun` once per chain, pass by pass, in the order
 * `series.passes` declares. A pass's chains are a fan-out declared parallel;
 * v1 runs them sequentially (see header). The instant a pass does not pass,
 * every later pass is skipped without running any of its chains.
 */
export function startSeries(seriesValue: Series, deps: SeriesDeps): SeriesReport {
  const outcomes: SeriesPassOutcome[] = [];
  let stop: SeriesPassStatus | null = null;

  for (let ordinal = 0; ordinal < seriesValue.passes.length; ordinal += 1) {
    const pass = seriesValue.passes[ordinal]!;

    if (stop !== null) {
      outcomes.push(
        Object.freeze({
          ordinal,
          noun: pass.noun,
          join: pass.join,
          status: "skipped" as const,
          spectacle: null,
          chains: Object.freeze(pass.chains.map((chain): SeriesChainOutcome => Object.freeze({ noun: chain.noun, report: null }))),
        }),
      );
      continue;
    }

    const chainOutcomes: readonly RanChainOutcome[] = pass.chains.map((chain) => {
      const manifest = deps.manifestFor(chain);
      return Object.freeze({ noun: chain.noun, report: startRun(chain, manifest, deps, {}) });
    });

    const passedCount = chainOutcomes.filter((outcome) => outcome.report.ok).length;
    const blockedCount = chainOutcomes.filter((outcome) => outcome.report.status === "blocked").length;
    const satisfied = joinSatisfied(pass.join, passedCount, chainOutcomes.length);
    const spectacleOk = evaluateSeriesForm(seriesValue.form, passAtom(seriesValue.noun, pass, ordinal, chainOutcomes, satisfied));
    const status: SeriesPassStatus = spectacleOk && satisfied ? "passed" : blockedCount > 0 ? "blocked" : "failed";

    outcomes.push(
      Object.freeze({
        ordinal,
        noun: pass.noun,
        join: pass.join,
        status,
        spectacle: spectacleOk,
        chains: Object.freeze(chainOutcomes.map((outcome): SeriesChainOutcome => outcome)),
      }),
    );
    if (status !== "passed") stop = status;
  }

  const finalStatus = finalSeriesStatus(stop);
  return Object.freeze({
    ok: finalStatus === "passed",
    schema: "sprint-series-run/1" as const,
    noun: seriesValue.noun,
    status: finalStatus,
    passes: Object.freeze(outcomes),
  });
}

// --- memoir --------------------------------------------------------------

export interface SeriesMemoirMeta {
  readonly by: string;
}

function chainStatusLabel(outcome: SeriesChainOutcome): string {
  return outcome.report === null ? "skipped" : outcome.report.status;
}

function chainEvidence(outcome: SeriesChainOutcome): string {
  if (outcome.report === null) return "";
  return [...new Set(outcome.report.steps.flatMap((step) => step.evidence))].sort().join(" ");
}

/**
 * Renders a `SeriesReport` as a renown document: facts only, byte-
 * deterministic given `(seriesValue, report, meta)` — no wall clock, no
 * unordered iteration. Opens with the plan's fixed provenance template
 * (§1: `print:`/`provenance: derived`/`from:`/`by:`).
 */
export function compileSeriesMemoir(seriesValue: Series, report: SeriesReport, meta: SeriesMemoirMeta): string {
  const passNouns = report.passes.map((pass) => pass.noun);
  const chainNouns = report.passes.flatMap((pass) => pass.chains.map((chain) => chain.noun));
  const from = [...new Set([seriesValue.noun, ...passNouns, ...chainNouns])].join(", ");

  const lines: string[] = [];
  lines.push(`# ${seriesValue.noun} — series memoir`);
  lines.push("");
  lines.push(`{<print: ${seriesValue.noun}-memoir`);
  lines.push("provenance: derived");
  lines.push(`from: ${from}`);
  lines.push(`by: ${meta.by}`);
  lines.push("^print ^derived>}");
  lines.push("");
  lines.push("{<record: series-form");
  lines.push("schema: sprint/series-form@1");
  lines.push(`series: ${seriesValue.noun}`);
  lines.push(`spectacle: ${encodeRuleCanonical(seriesValue.form)}`);
  lines.push("^fact>}");
  lines.push("");

  for (const pass of report.passes) {
    lines.push(`## pass ${pass.ordinal}: ${pass.noun} (join: ${joinLabel(pass.join)}, status: ${pass.status})`);
    lines.push("");
    for (const chain of pass.chains) {
      lines.push("{<record: series-verdict");
      lines.push("schema: sprint/series-verdict@1");
      lines.push(`series: ${seriesValue.noun}`);
      lines.push(`pass: ${pass.noun}`);
      lines.push(`ordinal: ${String(pass.ordinal)}`);
      lines.push(`chain: ${chain.noun}`);
      lines.push(`status: ${chainStatusLabel(chain)}`);
      lines.push(`evidence: ${chainEvidence(chain)}`);
      lines.push("^fact ^verdict>}");
      lines.push("");
    }
  }

  lines.push("{<record: series-summary");
  lines.push("schema: sprint/series-summary@1");
  lines.push(`series: ${seriesValue.noun}`);
  lines.push(`status: ${report.status}`);
  lines.push(`passes: ${String(report.passes.length)}`);
  lines.push("^fact ^summary>}");
  return `${lines.join("\n")}\n`;
}
