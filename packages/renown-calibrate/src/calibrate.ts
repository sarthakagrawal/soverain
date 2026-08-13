/**
 * `@soverain/renown-calibrate` — `renown calibrate` (r2-interfaces §3.1).
 *
 * Consumes the JSONL form of `renown-dataset/1` only (r1-interfaces §2.5) —
 * no sqlite dependency anywhere in this package. `run` is the impure CLI
 * seam (file IO, argv, env, stdout/stderr) matching the r1 §2.1.2 in-package
 * module shape `run(argv, env): Promise<number>`; `calibrate` is the pure
 * join + metrics surface it delegates to. The root `runCli` multi-verb seam
 * lands with the reports task — this module never touches `src/index.ts`.
 *
 * The join (§3.2 extensions, pinned mechanics): for each declared proposition
 * handle, a prediction is a same-sequence, level-0 pairing of the handle
 * occurrence with a level-0 occurrence of `--dimension`; an outcome is the
 * same pairing with `--outcome`. Meta-tag placements of the dimension are
 * counted (`excluded.metaTagUses`), never joined; interval/set predictions
 * are counted (`excluded.nonScalarPredictions`), never scored. A proposition
 * resolves when every outcome value it collects is identical; the shared
 * value must be `0`/`1` to score, else `nonBinary`; divergent values are
 * `conflicted`; no values at all is `unresolved`.
 *
 * Metrics run in float64 over samples sorted by `(document, source_lo)`
 * before every accumulation (pinned summation order); bin *assignment* uses
 * exact canonical-decimal string comparison against decimal-string bin
 * edges so float rounding (e.g. `0.3 * 10 !== 3` in binary float) can never
 * misplace a boundary value.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { loadRegistryEnvironment, type DimensionDeclaration, type RegistryEnvironment, type RxIssue } from "@soverain/renown-index";

const SCHEMA = "renown-calibrate/1";

// ─── §5 error vocabulary (RC-class) ──────────────────────────────────────────

export type RcCode = "RC001" | "RC002" | "RC003" | "RC004" | "RC005";

export interface RcIssue {
  readonly code: RcCode;
  readonly message: string;
}

/** The package's only error class (m1 §0 style): thrown for programmer misuse / internal invariants only. */
export class RenownCalibrateError extends Error {
  readonly code: RcCode;

  constructor(code: RcCode, message: string, options?: { readonly cause?: unknown }) {
    super(message, options === undefined ? undefined : { cause: options.cause });
    this.name = "RenownCalibrateError";
    this.code = code;
  }
}

// ─── Dataset rows (renown-dataset/1 JSONL form, r1-interfaces §2.5) ─────────

/** The four `renown-dataset/1` JSONL tables, parsed to plain objects (explicit-null rows, r1 §2.5). */
export interface DatasetRows {
  readonly documents: readonly Record<string, unknown>[];
  readonly sequences: readonly Record<string, unknown>[];
  readonly occurrences: readonly Record<string, unknown>[];
  readonly fullPairs: readonly Record<string, unknown>[];
}

interface OccRow {
  readonly occId: string;
  readonly docId: string;
  readonly seqId: string | null;
  readonly carrierOcc: string | null;
  readonly name: string;
  readonly depth: number;
  readonly modifierKind: string | null;
  readonly lo: string | null;
  readonly dimension: string | null;
  readonly sourceLo: number;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function toOccRow(row: Record<string, unknown>): OccRow {
  return {
    occId: row.occ_id as string,
    docId: row.doc_id as string,
    seqId: asNullableString(row.seq_id),
    carrierOcc: asNullableString(row.carrier_occ),
    name: row.name as string,
    depth: row.depth as number,
    modifierKind: asNullableString(row.modifier_kind),
    lo: asNullableString(row.lo),
    dimension: asNullableString(row.dimension),
    sourceLo: row.source_lo as number,
  };
}

// ─── Exact decimal helpers (no floats — canonical decimals are already exact) ──

/** Non-negative canonical decimals only (this package's values live in `[0,1]`/`[0,100]`). */
function compareDecimalStrings(a: string, b: string): number {
  const [aInt, aFrac = ""] = a.split(".");
  const [bInt, bFrac = ""] = b.split(".");
  const aIntNorm = (aInt ?? "0").replace(/^0+(?=\d)/, "");
  const bIntNorm = (bInt ?? "0").replace(/^0+(?=\d)/, "");
  if (aIntNorm.length !== bIntNorm.length) return aIntNorm.length - bIntNorm.length;
  if (aIntNorm !== bIntNorm) return aIntNorm < bIntNorm ? -1 : 1;
  const width = Math.max(aFrac.length, bFrac.length);
  const aFracPadded = aFrac.padEnd(width, "0");
  const bFracPadded = bFrac.padEnd(width, "0");
  if (aFracPadded === bFracPadded) return 0;
  return aFracPadded < bFracPadded ? -1 : 1;
}

/** Percent encoding divides by 100 exactly — a decimal-point shift, never a float division (§3.1 pin 3). */
function shiftDecimalLeft(value: string, places: number): string {
  const [intPart, fracPart = ""] = value.split(".");
  const digits = (intPart ?? "0") + fracPart;
  const pointPos = (intPart ?? "0").length - places;
  let result = pointPos <= 0 ? `0.${"0".repeat(-pointPos)}${digits}` : `${digits.slice(0, pointPos)}.${digits.slice(pointPos)}`;
  if (result.includes(".")) result = result.replace(/0+$/, "").replace(/\.$/, "");
  return result === "" ? "0" : result;
}

/** `k/n` as an exact canonical decimal string via long division (bin edges, decimal-string bounds). */
function edgeDecimal(k: number, n: number): string {
  if (k <= 0) return "0";
  if (k >= n) return "1";
  const den = BigInt(n);
  let rem = BigInt(k);
  let digits = "";
  const maxDigits = 32;
  for (let i = 0; i < maxDigits && rem !== 0n; i++) {
    rem *= 10n;
    digits += (rem / den).toString();
    rem %= den;
  }
  digits = digits.replace(/0+$/, "");
  return digits.length > 0 ? `0.${digits}` : "0";
}

/** Largest bin index `k` with `value >= edge(k)` — boundary values and `1` land in the upper/last bin (§3.1 pin). */
function binIndex(valueDecimal: string, binsCount: number): number {
  for (let k = binsCount - 1; k >= 0; k--) {
    if (compareDecimalStrings(valueDecimal, edgeDecimal(k, binsCount)) >= 0) return k;
  }
  return 0;
}

// ─── The join (§3.1.1–.2) ────────────────────────────────────────────────────

interface Sample {
  readonly predictedDecimal: string;
  readonly predicted: number;
  readonly outcome: 0 | 1;
  readonly document: string;
  readonly sourceLo: number;
  readonly group: string;
}

interface Indices {
  readonly bySeqLevel0: ReadonlyMap<string, readonly OccRow[]>;
  readonly byCarrier: ReadonlyMap<string, readonly OccRow[]>;
  readonly byNameLevel0: ReadonlyMap<string, readonly OccRow[]>;
}

function pushInto<K>(map: Map<K, OccRow[]>, key: K, row: OccRow): void {
  const list = map.get(key);
  if (list) list.push(row);
  else map.set(key, [row]);
}

function buildIndices(occRows: readonly OccRow[]): Indices {
  const bySeqLevel0 = new Map<string, OccRow[]>();
  const byCarrier = new Map<string, OccRow[]>();
  const byNameLevel0 = new Map<string, OccRow[]>();
  for (const row of occRows) {
    if (row.depth === 0 && row.seqId !== null) {
      pushInto(bySeqLevel0, row.seqId, row);
      pushInto(byNameLevel0, row.name, row);
    }
    if (row.carrierOcc !== null) pushInto(byCarrier, row.carrierOcc, row);
  }
  return { bySeqLevel0, byCarrier, byNameLevel0 };
}

interface GroupAssignment {
  readonly key: string;
  readonly missing: boolean;
  readonly bare: boolean;
  readonly multiChild: boolean;
}

/** §3.1: group key = name of the first child of the named meta-tag on the confidence occurrence. */
function assignGroup(predictionOcc: OccRow, groupByTag: string | undefined, byCarrier: ReadonlyMap<string, readonly OccRow[]>): GroupAssignment {
  if (groupByTag === undefined) return { key: "(ungrouped)", missing: false, bare: false, multiChild: false };
  const tagOccs = (byCarrier.get(predictionOcc.occId) ?? []).filter((o) => o.name === groupByTag);
  if (tagOccs.length === 0) return { key: "(ungrouped)", missing: true, bare: false, multiChild: false };
  const tagOcc = [...tagOccs].sort((a, b) => a.sourceLo - b.sourceLo)[0]!;
  const children = [...(byCarrier.get(tagOcc.occId) ?? [])].sort((a, b) => a.sourceLo - b.sourceLo);
  if (children.length === 0) return { key: "(ungrouped)", missing: false, bare: true, multiChild: false };
  return { key: children[0]!.name, missing: false, bare: false, multiChild: children.length > 1 };
}

// ─── Metrics (§3.1: float64, pinned sort order) ──────────────────────────────

export interface Bin {
  readonly lo: string;
  readonly hi: string;
  readonly n: number;
  readonly meanPredicted: number;
  readonly observed: number;
  readonly belowFloor: boolean;
}

interface MetricsBlock {
  readonly samples: number;
  readonly bins: readonly Bin[];
  readonly brier: number;
  readonly logLoss: number | null;
  readonly logLossInfinite: number;
  readonly ece: number;
}

function computeMetrics(samples: readonly Sample[], binsCount: number, minBinN: number): MetricsBlock {
  const n = samples.length;

  const accum = Array.from({ length: binsCount }, (_, k) => ({
    lo: edgeDecimal(k, binsCount),
    hi: edgeDecimal(k + 1, binsCount),
    count: 0,
    predictedSum: 0,
    outcomeSum: 0,
  }));

  for (const sample of samples) {
    const bin = accum[binIndex(sample.predictedDecimal, binsCount)]!;
    bin.count += 1;
    bin.predictedSum += sample.predicted;
    bin.outcomeSum += sample.outcome;
  }

  const bins: Bin[] = accum.map((b) => ({
    lo: b.lo,
    hi: b.hi,
    n: b.count,
    meanPredicted: b.count > 0 ? b.predictedSum / b.count : 0,
    observed: b.count > 0 ? b.outcomeSum / b.count : 0,
    belowFloor: b.count < minBinN,
  }));

  let brierSum = 0;
  let logLossSum = 0;
  let logLossInfinite = 0;
  for (const sample of samples) {
    const diff = sample.predicted - sample.outcome;
    brierSum += diff * diff;
    // Coefficient-gated: avoids `0 * -Infinity === NaN` on an exactly-correct extreme prediction.
    const term = sample.outcome === 1 ? -Math.log(sample.predicted) : -Math.log(1 - sample.predicted);
    if (Number.isFinite(term)) logLossSum += term;
    else logLossInfinite += 1;
  }
  const brier = n > 0 ? brierSum / n : 0;
  const logLoss = logLossInfinite > 0 ? null : n > 0 ? logLossSum / n : 0;

  let ece = 0;
  for (const bin of bins) {
    if (bin.n === 0) continue;
    ece += (bin.n / n) * Math.abs(bin.observed - bin.meanPredicted);
  }

  return { samples: n, bins, brier, logLoss, logLossInfinite, ece };
}

// ─── Public surface (§3.1) ───────────────────────────────────────────────────

export interface CalibrateOptions {
  readonly dimension: string;
  readonly outcome: string;
  readonly bins?: number | undefined;
  readonly minBinN?: number | undefined;
  readonly groupBy?: string | undefined;
}

export interface GroupMetrics {
  readonly samples: number;
  readonly bins: readonly Bin[];
  readonly brier: number;
  readonly logLoss: number | null;
  readonly logLossInfinite: number;
  readonly ece: number;
}

export interface CalibrateResult {
  readonly dimension: string;
  readonly outcome: string;
  readonly encoding: "unit" | "percent";
  readonly propositions: {
    readonly declared: number;
    readonly resolved: number;
    readonly unresolved: number;
    readonly conflicted: number;
    readonly nonBinary: number;
  };
  readonly samples: number;
  readonly excluded: { readonly nonScalarPredictions: number; readonly metaTagUses: number };
  readonly bins: readonly Bin[];
  readonly brier: number;
  readonly logLoss: number | null;
  readonly logLossInfinite: number;
  readonly ece: number;
  readonly minBinN: number;
  readonly groups: Readonly<Record<string, GroupMetrics>> | null;
  readonly doctrineLint: { readonly groupBy: string; readonly missing: number; readonly bare: number; readonly multiChild: number } | null;
}

export type CalibrateOutcome = { readonly ok: true; readonly result: CalibrateResult } | { readonly ok: false; readonly errors: readonly RcIssue[] };

/**
 * Pure join + metrics surface (§3.1). Licensing (RC002 — `--dimension` must
 * be a declared probability-scale dimension) is enforced here, at the same
 * layer as the statistics, per the package's "refusals enforced at this
 * layer too" mandate.
 */
export function calibrate(rows: DatasetRows, environment: RegistryEnvironment, options: CalibrateOptions): CalibrateOutcome {
  const dimDecl: DimensionDeclaration | undefined = environment.dimensions.get(options.dimension);
  if (dimDecl === undefined || dimDecl.scale !== "probability") {
    return {
      ok: false,
      errors: [{ code: "RC002", message: `--dimension '${options.dimension}' is not declared with scale 'probability'` }],
    };
  }
  const encoding: "unit" | "percent" = dimDecl.encoding === "percent" ? "percent" : "unit";
  const binsCount = options.bins ?? 10;
  const minBinN = options.minBinN ?? 10;

  const occRows = rows.occurrences.map(toOccRow);
  const { bySeqLevel0, byCarrier, byNameLevel0 } = buildIndices(occRows);

  const metaTagUses = occRows.filter((o) => o.dimension === options.dimension && o.depth !== 0).length;

  let declared = 0;
  let resolved = 0;
  let unresolved = 0;
  let conflicted = 0;
  let nonBinary = 0;
  let nonScalarPredictions = 0;
  let missing = 0;
  let bare = 0;
  let multiChild = 0;
  const samples: Sample[] = [];

  for (const handle of environment.propositions.keys()) {
    declared += 1;
    const handleOccs = byNameLevel0.get(handle) ?? [];
    const seqIds = new Set(handleOccs.map((o) => o.seqId!));

    const predictionOccs: OccRow[] = [];
    const outcomeValues: string[] = [];
    for (const seqId of seqIds) {
      for (const occ of bySeqLevel0.get(seqId) ?? []) {
        if (occ.dimension === options.dimension) {
          if (occ.modifierKind !== "scalar" || occ.lo === null) nonScalarPredictions += 1;
          else predictionOccs.push(occ);
        }
        if (occ.dimension === options.outcome && occ.lo !== null) outcomeValues.push(occ.lo);
      }
    }

    let outcomeValue: 0 | 1 | null = null;
    if (outcomeValues.length === 0) unresolved += 1;
    else {
      const distinct = new Set(outcomeValues);
      if (distinct.size > 1) conflicted += 1;
      else {
        const [value] = distinct;
        if (value === "0" || value === "1") {
          resolved += 1;
          outcomeValue = value === "1" ? 1 : 0;
        } else nonBinary += 1;
      }
    }
    if (outcomeValue === null) continue;

    for (const occ of predictionOccs) {
      const predictedDecimal = encoding === "percent" ? shiftDecimalLeft(occ.lo!, 2) : occ.lo!;
      const group = assignGroup(occ, options.groupBy, byCarrier);
      if (options.groupBy !== undefined) {
        if (group.missing) missing += 1;
        if (group.bare) bare += 1;
        if (group.multiChild) multiChild += 1;
      }
      samples.push({
        predictedDecimal,
        predicted: Number(predictedDecimal),
        outcome: outcomeValue,
        document: occ.docId,
        sourceLo: occ.sourceLo,
        group: group.key,
      });
    }
  }

  // §3.1 pin: samples sorted by (document, source_lo) before every accumulation.
  samples.sort((a, b) => (a.document === b.document ? a.sourceLo - b.sourceLo : a.document < b.document ? -1 : 1));

  const overall = computeMetrics(samples, binsCount, minBinN);

  let groups: Record<string, GroupMetrics> | null = null;
  let doctrineLint: CalibrateResult["doctrineLint"] = null;
  if (options.groupBy !== undefined) {
    const byGroup = new Map<string, Sample[]>();
    for (const sample of samples) pushGroupSample(byGroup, sample);
    groups = {};
    for (const [key, groupSamples] of byGroup) groups[key] = computeMetrics(groupSamples, binsCount, minBinN);
    doctrineLint = { groupBy: options.groupBy, missing, bare, multiChild };
  }

  return {
    ok: true,
    result: {
      dimension: options.dimension,
      outcome: options.outcome,
      encoding,
      propositions: { declared, resolved, unresolved, conflicted, nonBinary },
      samples: overall.samples,
      excluded: { nonScalarPredictions, metaTagUses },
      bins: overall.bins,
      brier: overall.brier,
      logLoss: overall.logLoss,
      logLossInfinite: overall.logLossInfinite,
      ece: overall.ece,
      minBinN,
      groups,
      doctrineLint,
    },
  };
}

function pushGroupSample(byGroup: Map<string, Sample[]>, sample: Sample): void {
  const list = byGroup.get(sample.group);
  if (list) list.push(sample);
  else byGroup.set(sample.group, [sample]);
}

// ─── CLI seam (§3.1; r1 §2.1.2 in-package module shape) ─────────────────────

function readJsonl(path: string): readonly Record<string, unknown>[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

type DatasetOutcome = { readonly ok: true; readonly rows: DatasetRows } | { readonly ok: false; readonly errors: readonly RcIssue[] };

/** The `occurrences.jsonl` fields `toOccRow` reads — wrong-typed values must refuse (RC001), never flow into the join as `NaN`/`undefined`. */
const OCC_STRING_FIELDS = ["occ_id", "doc_id", "name"] as const;
const OCC_NULLABLE_STRING_FIELDS = ["seq_id", "carrier_occ", "modifier_kind", "lo", "dimension"] as const;
const OCC_NUMBER_FIELDS = ["depth", "source_lo"] as const;

/**
 * `occurrences.jsonl` row-shape validation (stream gate F3): the contract's
 * error table has no dedicated row-shape code, so a wrong-typed field is
 * RC001, the same code already used for dataset-directory malformation —
 * both are "the `--dataset` input is not a well-formed `renown-dataset/1`."
 */
function validateOccurrenceRows(dir: string, rows: readonly Record<string, unknown>[]): RcIssue | null {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    for (const field of OCC_STRING_FIELDS) {
      if (typeof row[field] !== "string") {
        return { code: "RC001", message: `dataset directory '${dir}': occurrences.jsonl row ${i} field '${field}' must be a string` };
      }
    }
    for (const field of OCC_NULLABLE_STRING_FIELDS) {
      const value = row[field];
      if (value !== null && typeof value !== "string") {
        return { code: "RC001", message: `dataset directory '${dir}': occurrences.jsonl row ${i} field '${field}' must be a string or null` };
      }
    }
    for (const field of OCC_NUMBER_FIELDS) {
      if (typeof row[field] !== "number") {
        return { code: "RC001", message: `dataset directory '${dir}': occurrences.jsonl row ${i} field '${field}' must be a number` };
      }
    }
  }
  return null;
}

/** `--dataset` must contain a `renown-dataset/1` manifest.json plus the JSONL tables, else RC001 (§3.1). */
function readDataset(dir: string): DatasetOutcome {
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  } catch {
    return { ok: false, errors: [{ code: "RC001", message: `dataset directory '${dir}' has no readable manifest.json` }] };
  }
  const schema = typeof manifest === "object" && manifest !== null ? (manifest as Record<string, unknown>).schema : undefined;
  if (schema !== "renown-dataset/1") {
    return { ok: false, errors: [{ code: "RC001", message: `dataset directory '${dir}' does not declare schema 'renown-dataset/1'` }] };
  }
  try {
    const occurrences = readJsonl(join(dir, "occurrences.jsonl"));
    const shapeError = validateOccurrenceRows(dir, occurrences);
    if (shapeError !== null) return { ok: false, errors: [shapeError] };
    return {
      ok: true,
      rows: {
        documents: readJsonl(join(dir, "documents.jsonl")),
        sequences: readJsonl(join(dir, "sequences.jsonl")),
        occurrences,
        fullPairs: readJsonl(join(dir, "full_pairs.jsonl")),
      },
    };
  } catch (error) {
    return {
      ok: false,
      errors: [{ code: "RC001", message: `dataset directory '${dir}' is missing a renown-dataset/1 JSONL table: ${(error as Error).message}` }],
    };
  }
}

function emitFailure(errors: readonly RcIssue[], json: boolean): number {
  if (json) process.stdout.write(`${JSON.stringify({ ok: false, schema: SCHEMA, errors })}\n`);
  else for (const item of errors) process.stderr.write(`renown calibrate: ${item.code}: ${item.message}\n`);
  return 2;
}

function hasWarnings(result: CalibrateResult): boolean {
  if (result.bins.some((bin) => bin.belowFloor)) return true;
  if (result.propositions.conflicted > 0 || result.propositions.nonBinary > 0) return true;
  const lint = result.doctrineLint;
  return lint !== null && (lint.missing > 0 || lint.bare > 0 || lint.multiChild > 0);
}

function printText(result: CalibrateResult): void {
  process.stdout.write(
    `renown calibrate: ${result.dimension} vs ${result.outcome} (${result.encoding}) — ` +
      `${result.samples} samples, brier=${result.brier}, ece=${result.ece}, ` +
      `logLoss=${result.logLoss === null ? "null" : result.logLoss} (${result.logLossInfinite} infinite)\n`,
  );
}

/** `renown calibrate --dimension <d> --outcome <d> [--dataset <dir>] [--root <path>] [--bins <n>] [--min-bin-n <n>] [--group-by <tag>] [--json]` */
export async function run(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        dimension: { type: "string" },
        outcome: { type: "string" },
        dataset: { type: "string" },
        root: { type: "string" },
        bins: { type: "string" },
        "min-bin-n": { type: "string" },
        "group-by": { type: "string" },
        json: { type: "boolean" },
      },
      allowPositionals: false,
      strict: true,
    });
  } catch (error) {
    process.stderr.write(`renown calibrate: ${(error as Error).message}\n`);
    return 2;
  }

  const flags = parsed.values;
  const json = flags.json === true;
  if (typeof flags.dimension !== "string" || typeof flags.outcome !== "string") {
    process.stderr.write("renown calibrate: --dimension and --outcome are required\n");
    return 2;
  }

  const root = typeof flags.root === "string" ? flags.root : process.cwd();
  const datasetDir = typeof flags.dataset === "string" ? flags.dataset : join(root, ".renown", "dataset");

  const datasetOutcome = readDataset(datasetDir);
  if (!datasetOutcome.ok) return emitFailure(datasetOutcome.errors, json);

  const environmentOutcome = loadRegistryEnvironment(root, env);
  if (!environmentOutcome.ok) {
    return emitFailure(
      [
        {
          code: "RC002",
          message: `registry environment invalid: ${environmentOutcome.errors.map((e: RxIssue) => `${e.code} ${e.path}: ${e.message}`).join("; ")}`,
        },
      ],
      json,
    );
  }

  const options: CalibrateOptions = {
    dimension: flags.dimension,
    outcome: flags.outcome,
    bins: typeof flags.bins === "string" ? Number(flags.bins) : undefined,
    minBinN: typeof flags["min-bin-n"] === "string" ? Number(flags["min-bin-n"]) : undefined,
    groupBy: typeof flags["group-by"] === "string" ? flags["group-by"] : undefined,
  };

  const outcome = calibrate(datasetOutcome.rows, environmentOutcome.environment, options);
  if (!outcome.ok) return emitFailure(outcome.errors, json);

  const envelope = { ok: true as const, schema: SCHEMA, ...outcome.result };
  if (json) process.stdout.write(`${JSON.stringify(envelope)}\n`);
  else printText(outcome.result);
  return hasWarnings(outcome.result) ? 1 : 0;
}
