/**
 * `@soverain/renown-calibrate` — `renown report` (r2-interfaces §3.3).
 *
 * One envelope `renown-report/1` (FROZEN at R2 close), discriminated on
 * `"report"`, for three sub-reports:
 *
 * - `review-queue` — the canned dangerous-quadrant query: level-0 occurrences
 *   on `--confidence-dimension` with scalar value ≤ `--max-confidence`
 *   (compared post-encoding, default `0.5`), joined same-sequence to
 *   `--salience-dimension` values when given; sorted `(salience desc NULLS
 *   LAST, confidence asc, document, source_lo)`. Not proposition-scoped — a
 *   raw occurrence scan, unlike calibrate.ts/pool.ts's handle join.
 * - `unresolved-propositions` — declared proposition handles partitioned by
 *   the fixed `outcome` dimension convention (renown/renown-extensions-proposal
 *   §3.2's worked example — no `--outcome` flag exists for this report) into
 *   `unresolved` (occurrences exist, no outcome value), `conflicted`
 *   (divergent outcome values), `unused` (no occurrences at all).
 * - `calibration` — `renown report calibration --dimension <d> --outcome <d>
 *   [--segments <file>] […§3.1 flags]`. Always computes the plain §3.1 block
 *   via `calibrate()` (calibrate.ts, imported — never reimplemented) for the
 *   overall metrics/warnings. `--segments` names a **file** containing a
 *   `renown-entities-report/1` envelope (§2.5) — arktype-schema-validated,
 *   RC004 on mismatch. When present, each prediction sample is assigned the
 *   identity class of its proposition-handle occurrence via a `ragId` join
 *   (an occurrence's `occ_id` in the `renown-dataset/1` JSONL form is its
 *   `ragId` — same string, no span reconstruction needed) into the segments
 *   file; the §3.1 metric block is recomputed per `(handle, class)` segment,
 *   plus a single global `"unbound"` segment (`handle: null, class: null`)
 *   for samples whose occurrence carries no class — merged across handles,
 *   never one-per-handle. This is the whole coupling to the identity stream:
 *   a pinned envelope consumed as a file. **This module never imports
 *   `@soverain/renown-identity`** (merge-gate law).
 *
 * Exit codes: `0` · `1` (report-specific warnings: below-floor bins,
 * conflicted propositions) · `2` RC-class failure.
 *
 * The join primitives (`OccRow`, the exact-decimal helpers, dataset JSONL
 * reading) are duplicated from calibrate.ts/pool.ts rather than imported —
 * matching this package's existing per-module duplication convention (pool.ts
 * already duplicates calibrate.ts's decimal helpers) — because this module
 * must not edit calibrate.ts to export its private join/metrics internals.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { type } from "arktype";

import { loadRegistryEnvironment, type DimensionDeclaration, type RegistryEnvironment, type RxIssue } from "@soverain/renown-index";

import { calibrate, type CalibrateResult, type DatasetRows, type RcIssue } from "./calibrate.js";

const SCHEMA = "renown-report/1";

// ─── Dataset rows → the OccRow shape this module needs (renown-dataset/1) ───

interface OccRow {
  readonly occId: string;
  readonly docId: string;
  readonly seqId: string | null;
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
    name: row.name as string,
    depth: row.depth as number,
    modifierKind: asNullableString(row.modifier_kind),
    lo: asNullableString(row.lo),
    dimension: asNullableString(row.dimension),
    sourceLo: row.source_lo as number,
  };
}

function buildLevel0Indices(occRows: readonly OccRow[]): {
  readonly bySeqLevel0: ReadonlyMap<string, readonly OccRow[]>;
  readonly byNameLevel0: ReadonlyMap<string, readonly OccRow[]>;
} {
  const bySeqLevel0 = new Map<string, OccRow[]>();
  const byNameLevel0 = new Map<string, OccRow[]>();
  for (const row of occRows) {
    if (row.depth !== 0 || row.seqId === null) continue;
    const seqList = bySeqLevel0.get(row.seqId);
    if (seqList) seqList.push(row);
    else bySeqLevel0.set(row.seqId, [row]);
    const nameList = byNameLevel0.get(row.name);
    if (nameList) nameList.push(row);
    else byNameLevel0.set(row.name, [row]);
  }
  return { bySeqLevel0, byNameLevel0 };
}

// ─── Exact decimal helpers (duplicated from calibrate.ts — no floats) ───────

/** Non-negative canonical decimals only. */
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

/** Percent encoding divides by 100 exactly — a decimal-point shift, never a float division. */
function shiftDecimalLeft(value: string, places: number): string {
  const [intPart, fracPart = ""] = value.split(".");
  const digits = (intPart ?? "0") + fracPart;
  const pointPos = (intPart ?? "0").length - places;
  let result = pointPos <= 0 ? `0.${"0".repeat(-pointPos)}${digits}` : `${digits.slice(0, pointPos)}.${digits.slice(pointPos)}`;
  if (result.includes(".")) result = result.replace(/0+$/, "").replace(/\.$/, "");
  return result === "" ? "0" : result;
}

/** `k/n` as an exact canonical decimal string via long division (bin edges). */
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

/** Largest bin index `k` with `value >= edge(k)` — boundary values and `1` land in the upper/last bin. */
function binIndex(valueDecimal: string, binsCount: number): number {
  for (let k = binsCount - 1; k >= 0; k--) {
    if (compareDecimalStrings(valueDecimal, edgeDecimal(k, binsCount)) >= 0) return k;
  }
  return 0;
}

// ─── Metrics block (duplicated from calibrate.ts's computeMetrics) ──────────

export interface ReportBin {
  readonly lo: string;
  readonly hi: string;
  readonly n: number;
  readonly meanPredicted: number;
  readonly observed: number;
  readonly belowFloor: boolean;
}

interface MetricsSample {
  readonly predictedDecimal: string;
  readonly predicted: number;
  readonly outcome: 0 | 1;
}

interface MetricsBlock {
  readonly samples: number;
  readonly bins: readonly ReportBin[];
  readonly brier: number;
  readonly logLoss: number | null;
  readonly logLossInfinite: number;
  readonly ece: number;
}

function computeMetrics(samples: readonly MetricsSample[], binsCount: number, minBinN: number): MetricsBlock {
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

  const bins: ReportBin[] = accum.map((b) => ({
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

function hasCalibrationWarnings(result: CalibrateResult): boolean {
  if (result.bins.some((bin) => bin.belowFloor)) return true;
  if (result.propositions.conflicted > 0 || result.propositions.nonBinary > 0) return true;
  const lint = result.doctrineLint;
  return lint !== null && (lint.missing > 0 || lint.bare > 0 || lint.multiChild > 0);
}

// ─── review-queue (§3.3.1) ───────────────────────────────────────────────────

export interface ReviewQueueOptions {
  readonly confidenceDimension: string;
  readonly maxConfidence?: string | undefined;
  readonly salienceDimension?: string | undefined;
  readonly minSalience?: string | undefined;
}

export interface ReviewQueueRow {
  readonly confidence: number;
  readonly salience: number | null;
  readonly document: string;
  readonly occurrence: string;
}

export interface ReviewQueueResult {
  readonly rows: readonly ReviewQueueRow[];
}

export type ReviewQueueOutcome =
  | { readonly ok: true; readonly result: ReviewQueueResult }
  | { readonly ok: false; readonly errors: readonly RcIssue[] };

/** Pure join surface (§3.3.1). Not proposition-scoped — every scalar occurrence on the dimension qualifies. */
export function reviewQueue(rows: DatasetRows, environment: RegistryEnvironment, options: ReviewQueueOptions): ReviewQueueOutcome {
  const confidenceDecl: DimensionDeclaration | undefined = environment.dimensions.get(options.confidenceDimension);
  if (confidenceDecl === undefined) {
    return { ok: false, errors: [{ code: "RC002", message: `--confidence-dimension '${options.confidenceDimension}' is not a declared dimension` }] };
  }
  const confidenceEncoding = confidenceDecl.encoding === "percent" ? "percent" : "unit";

  let salienceEncoding: "unit" | "percent" = "unit";
  if (options.salienceDimension !== undefined) {
    const salienceDecl = environment.dimensions.get(options.salienceDimension);
    if (salienceDecl === undefined) {
      return { ok: false, errors: [{ code: "RC002", message: `--salience-dimension '${options.salienceDimension}' is not a declared dimension` }] };
    }
    salienceEncoding = salienceDecl.encoding === "percent" ? "percent" : "unit";
  }

  const maxConfidenceDecimal = options.maxConfidence ?? "0.5";
  const minSalienceNumber = options.minSalience === undefined ? null : Number(options.minSalience);

  const occRows = rows.occurrences.map(toOccRow);
  const { bySeqLevel0 } = buildLevel0Indices(occRows);

  interface Row {
    readonly confidenceDecimal: string;
    readonly confidence: number;
    readonly salience: number | null;
    readonly document: string;
    readonly sourceLo: number;
    readonly occurrence: string;
  }
  const rowsOut: Row[] = [];

  for (const occ of occRows) {
    if (occ.depth !== 0 || occ.seqId === null) continue;
    if (occ.dimension !== options.confidenceDimension || occ.modifierKind !== "scalar" || occ.lo === null) continue;

    const confidenceDecimal = confidenceEncoding === "percent" ? shiftDecimalLeft(occ.lo, 2) : occ.lo;
    if (compareDecimalStrings(confidenceDecimal, maxConfidenceDecimal) > 0) continue;

    let salience: number | null = null;
    if (options.salienceDimension !== undefined) {
      const salienceOcc = (bySeqLevel0.get(occ.seqId) ?? []).find(
        (o) => o.dimension === options.salienceDimension && o.modifierKind === "scalar" && o.lo !== null,
      );
      if (salienceOcc !== undefined) {
        const salienceDecimal = salienceEncoding === "percent" ? shiftDecimalLeft(salienceOcc.lo!, 2) : salienceOcc.lo!;
        salience = Number(salienceDecimal);
      }
    }

    if (minSalienceNumber !== null && (salience === null || salience < minSalienceNumber)) continue;

    rowsOut.push({
      confidenceDecimal,
      confidence: Number(confidenceDecimal),
      salience,
      document: occ.docId,
      sourceLo: occ.sourceLo,
      occurrence: occ.occId,
    });
  }

  rowsOut.sort((a, b) => {
    if (a.salience === null && b.salience !== null) return 1;
    if (a.salience !== null && b.salience === null) return -1;
    if (a.salience !== null && b.salience !== null && a.salience !== b.salience) return b.salience - a.salience;
    const conf = compareDecimalStrings(a.confidenceDecimal, b.confidenceDecimal);
    if (conf !== 0) return conf;
    if (a.document !== b.document) return a.document < b.document ? -1 : 1;
    return a.sourceLo - b.sourceLo;
  });

  return {
    ok: true,
    result: {
      rows: rowsOut.map((r) => ({ confidence: r.confidence, salience: r.salience, document: r.document, occurrence: r.occurrence })),
    },
  };
}

// ─── unresolved-propositions (§3.3.2) ────────────────────────────────────────

/**
 * The fixed `outcome` dimension convention (renown-extensions-proposal §3.2's
 * worked example): this report accepts no `--outcome` flag, unlike
 * calibrate.ts/pool.ts's parameterized join.
 */
const OUTCOME_DIMENSION = "outcome";

export interface UnresolvedPropositionsResult {
  readonly unresolved: readonly string[];
  readonly conflicted: readonly string[];
  readonly unused: readonly string[];
}

/** Pure partition surface (§3.3.2). */
export function unresolvedPropositions(rows: DatasetRows, environment: RegistryEnvironment): UnresolvedPropositionsResult {
  const occRows = rows.occurrences.map(toOccRow);
  const { bySeqLevel0, byNameLevel0 } = buildLevel0Indices(occRows);

  const unresolved: string[] = [];
  const conflicted: string[] = [];
  const unused: string[] = [];

  for (const handle of [...environment.propositions.keys()].sort()) {
    const handleOccs = byNameLevel0.get(handle) ?? [];
    if (handleOccs.length === 0) {
      unused.push(handle);
      continue;
    }

    const seqIds = new Set(handleOccs.map((o) => o.seqId!));
    const outcomeValues = new Set<string>();
    for (const seqId of seqIds) {
      for (const occ of bySeqLevel0.get(seqId) ?? []) {
        if (occ.dimension === OUTCOME_DIMENSION && occ.lo !== null) outcomeValues.add(occ.lo);
      }
    }

    if (outcomeValues.size === 0) unresolved.push(handle);
    else if (outcomeValues.size > 1) conflicted.push(handle);
  }

  return { unresolved, conflicted, unused };
}

// ─── calibration (§3.3.3 — the envelope-decoupled identity join) ────────────

export interface SegmentsOccurrence {
  readonly ragId: string;
  readonly class: string | null;
}

export interface SegmentsHandle {
  readonly handle: string;
  readonly occurrences: readonly SegmentsOccurrence[];
}

/** The fields this module needs from a `renown-entities-report/1` envelope (§2.5) — consumed as a file, never imported as identity's own type. */
export interface SegmentsEnvelope {
  readonly handles: readonly SegmentsHandle[];
}

const segmentsOccurrenceSchema = type({
  ragId: "string",
  class: "string | null",
});

const segmentsHandleSchema = type({
  handle: "string",
  occurrences: segmentsOccurrenceSchema.array(),
});

const segmentsEnvelopeSchema = type({
  ok: "boolean",
  schema: "'renown-entities-report/1'",
  handles: segmentsHandleSchema.array(),
});

type ReadSegmentsOutcome = { readonly ok: true; readonly envelope: SegmentsEnvelope } | { readonly ok: false; readonly errors: readonly RcIssue[] };

/** `--segments <file>`: must contain a `renown-entities-report/1` envelope, else RC004. */
function readSegmentsFile(path: string): ReadSegmentsOutcome {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return { ok: false, errors: [{ code: "RC004", message: `segments file '${path}' is not valid JSON: ${(error as Error).message}` }] };
  }
  const validated = segmentsEnvelopeSchema(parsed);
  if (validated instanceof type.errors) {
    return {
      ok: false,
      errors: [
        {
          code: "RC004",
          message: `segments file '${path}' is not a valid renown-entities-report/1 envelope: ${validated.map((e) => e.message).join("; ")}`,
        },
      ],
    };
  }
  return { ok: true, envelope: { handles: validated.handles } };
}

interface HandleSample {
  readonly predictedDecimal: string;
  readonly predicted: number;
  readonly outcome: 0 | 1;
  readonly document: string;
  readonly sourceLo: number;
  readonly handle: string;
  readonly handleOccId: string | null;
}

/**
 * The same join as calibrate.ts's `calibrate()` (§3.1.1–.2), extended to
 * carry, per sample, the declared handle and the `occ_id` (== `ragId`) of
 * *that handle's own occurrence* in the same sequence — the join key
 * `--segments` files key their identity classes by.
 */
function buildHandleSamples(
  rows: DatasetRows,
  environment: RegistryEnvironment,
  dimension: string,
  outcome: string,
  encoding: "unit" | "percent",
): readonly HandleSample[] {
  const occRows = rows.occurrences.map(toOccRow);
  const { bySeqLevel0, byNameLevel0 } = buildLevel0Indices(occRows);

  const samples: HandleSample[] = [];
  for (const handle of environment.propositions.keys()) {
    const handleOccs = byNameLevel0.get(handle) ?? [];
    const seqIds = new Set(handleOccs.map((o) => o.seqId!));

    const predictionOccs: OccRow[] = [];
    const outcomeValues: string[] = [];
    for (const seqId of seqIds) {
      for (const occ of bySeqLevel0.get(seqId) ?? []) {
        if (occ.dimension === dimension && occ.modifierKind === "scalar" && occ.lo !== null) predictionOccs.push(occ);
        if (occ.dimension === outcome && occ.lo !== null) outcomeValues.push(occ.lo);
      }
    }

    let outcomeValue: 0 | 1 | null = null;
    if (outcomeValues.length > 0) {
      const distinct = new Set(outcomeValues);
      if (distinct.size === 1) {
        const [value] = distinct;
        if (value === "0" || value === "1") outcomeValue = value === "1" ? 1 : 0;
      }
    }
    if (outcomeValue === null) continue;

    for (const occ of predictionOccs) {
      const predictedDecimal = encoding === "percent" ? shiftDecimalLeft(occ.lo!, 2) : occ.lo!;
      const handleOcc = (bySeqLevel0.get(occ.seqId!) ?? []).find((o) => o.name === handle);
      samples.push({
        predictedDecimal,
        predicted: Number(predictedDecimal),
        outcome: outcomeValue,
        document: occ.docId,
        sourceLo: occ.sourceLo,
        handle,
        handleOccId: handleOcc?.occId ?? null,
      });
    }
  }

  samples.sort((a, b) => (a.document === b.document ? a.sourceLo - b.sourceLo : a.document < b.document ? -1 : 1));
  return samples;
}

export interface CalibrationSegmentBlock {
  readonly handle: string | null;
  readonly class: string | null;
  readonly samples: number;
  readonly bins: readonly ReportBin[];
  readonly brier: number;
  readonly logLoss: number | null;
  readonly logLossInfinite: number;
  readonly ece: number;
}

export interface CalibrationReportOptions {
  readonly dimension: string;
  readonly outcome: string;
  readonly bins?: number | undefined;
  readonly minBinN?: number | undefined;
  readonly groupBy?: string | undefined;
  readonly segments?: SegmentsEnvelope | undefined;
}

export type CalibrationReportResult =
  | (CalibrateResult & { readonly segmentation: "none"; readonly note: string })
  | (CalibrateResult & { readonly segmentation: "identity-class"; readonly segments: readonly CalibrationSegmentBlock[] });

export type CalibrationReportOutcome =
  | { readonly ok: true; readonly result: CalibrationReportResult }
  | { readonly ok: false; readonly errors: readonly RcIssue[] };

/**
 * Pure surface (§3.3.3). Always runs the plain §3.1 join via `calibrate()`
 * (imported, never reimplemented) for the overall metrics/warnings; when
 * `options.segments` is supplied (already read + schema-validated by the CLI
 * seam — RC004 is a file-IO concern, enforced there), additionally computes
 * the per-`(handle, class)` + unbound segment blocks.
 */
export function calibrationReport(
  rows: DatasetRows,
  environment: RegistryEnvironment,
  options: CalibrationReportOptions,
): CalibrationReportOutcome {
  const base = calibrate(rows, environment, {
    dimension: options.dimension,
    outcome: options.outcome,
    bins: options.bins,
    minBinN: options.minBinN,
    groupBy: options.groupBy,
  });
  if (!base.ok) return { ok: false, errors: base.errors };

  if (options.segments === undefined) {
    return {
      ok: true,
      result: { ...base.result, segmentation: "none", note: "no identity data supplied — plain calibration" },
    };
  }

  const byHandle = new Map<string, ReadonlyMap<string, string | null>>();
  for (const h of options.segments.handles) {
    const byRagId = new Map<string, string | null>();
    for (const occ of h.occurrences) byRagId.set(occ.ragId, occ.class);
    byHandle.set(h.handle, byRagId);
  }

  const binsCount = options.bins ?? 10;
  const minBinN = options.minBinN ?? 10;
  const samples = buildHandleSamples(rows, environment, options.dimension, options.outcome, base.result.encoding);

  const bound = new Map<string, Map<string, HandleSample[]>>();
  const unbound: HandleSample[] = [];
  for (const sample of samples) {
    const occMap = sample.handleOccId === null ? undefined : byHandle.get(sample.handle);
    const cls = occMap === undefined || sample.handleOccId === null ? undefined : occMap.get(sample.handleOccId);
    if (cls === undefined || cls === null) {
      unbound.push(sample);
      continue;
    }
    let byClass = bound.get(sample.handle);
    if (byClass === undefined) {
      byClass = new Map<string, HandleSample[]>();
      bound.set(sample.handle, byClass);
    }
    const list = byClass.get(cls);
    if (list) list.push(sample);
    else byClass.set(cls, [sample]);
  }

  const segments: CalibrationSegmentBlock[] = [];
  for (const [handle, byClass] of bound) {
    for (const [cls, group] of byClass) {
      segments.push({ handle, class: cls, ...computeMetrics(group, binsCount, minBinN) });
    }
  }
  if (unbound.length > 0) segments.push({ handle: null, class: null, ...computeMetrics(unbound, binsCount, minBinN) });

  segments.sort((a, b) => {
    if (a.handle !== b.handle) {
      if (a.handle === null) return 1;
      if (b.handle === null) return -1;
      return a.handle < b.handle ? -1 : 1;
    }
    if (a.class !== b.class) {
      if (a.class === null) return 1;
      if (b.class === null) return -1;
      return a.class < b.class ? -1 : 1;
    }
    return 0;
  });

  return { ok: true, result: { ...base.result, segmentation: "identity-class", segments } };
}

// ─── CLI seam (§3.3; r1 §2.1.2 in-package module shape) ─────────────────────

function readJsonl(path: string): readonly Record<string, unknown>[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

type DatasetOutcome = { readonly ok: true; readonly rows: DatasetRows } | { readonly ok: false; readonly errors: readonly RcIssue[] };

/** `--dataset` must contain a `renown-dataset/1` manifest.json plus the JSONL tables, else RC001. */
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
    return {
      ok: true,
      rows: {
        documents: readJsonl(join(dir, "documents.jsonl")),
        sequences: readJsonl(join(dir, "sequences.jsonl")),
        occurrences: readJsonl(join(dir, "occurrences.jsonl")),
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
  else for (const item of errors) process.stderr.write(`renown report: ${item.code}: ${item.message}\n`);
  return 2;
}

function emitSuccess(report: string, payload: object, json: boolean, textLine: string): void {
  if (json) process.stdout.write(`${JSON.stringify({ ok: true, schema: SCHEMA, report, ...payload })}\n`);
  else process.stdout.write(`${textLine}\n`);
}

interface CommonFlags {
  readonly dataset?: string;
  readonly root?: string;
  readonly json?: boolean;
}

function resolveRootAndDataset(flags: CommonFlags): { readonly root: string; readonly datasetDir: string } {
  const root = typeof flags.root === "string" ? flags.root : process.cwd();
  const datasetDir = typeof flags.dataset === "string" ? flags.dataset : join(root, ".renown", "dataset");
  return { root, datasetDir };
}

async function runReviewQueue(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        "confidence-dimension": { type: "string" },
        "max-confidence": { type: "string" },
        "salience-dimension": { type: "string" },
        "min-salience": { type: "string" },
        dataset: { type: "string" },
        root: { type: "string" },
        json: { type: "boolean" },
      },
      allowPositionals: false,
      strict: true,
    });
  } catch (error) {
    process.stderr.write(`renown report review-queue: ${(error as Error).message}\n`);
    return 2;
  }

  const flags = parsed.values;
  const json = flags.json === true;
  if (typeof flags["confidence-dimension"] !== "string") {
    process.stderr.write("renown report review-queue: --confidence-dimension is required\n");
    return 2;
  }

  const { root, datasetDir } = resolveRootAndDataset(flags);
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

  const outcome = reviewQueue(datasetOutcome.rows, environmentOutcome.environment, {
    confidenceDimension: flags["confidence-dimension"],
    maxConfidence: typeof flags["max-confidence"] === "string" ? flags["max-confidence"] : undefined,
    salienceDimension: typeof flags["salience-dimension"] === "string" ? flags["salience-dimension"] : undefined,
    minSalience: typeof flags["min-salience"] === "string" ? flags["min-salience"] : undefined,
  });
  if (!outcome.ok) return emitFailure(outcome.errors, json);

  emitSuccess("review-queue", { rows: outcome.result.rows }, json, `renown report review-queue: ${outcome.result.rows.length} rows`);
  return 0;
}

async function runUnresolvedPropositions(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        dataset: { type: "string" },
        root: { type: "string" },
        json: { type: "boolean" },
      },
      allowPositionals: false,
      strict: true,
    });
  } catch (error) {
    process.stderr.write(`renown report unresolved-propositions: ${(error as Error).message}\n`);
    return 2;
  }

  const flags = parsed.values;
  const json = flags.json === true;
  const { root, datasetDir } = resolveRootAndDataset(flags);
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

  const result = unresolvedPropositions(datasetOutcome.rows, environmentOutcome.environment);
  emitSuccess(
    "unresolved-propositions",
    result,
    json,
    `renown report unresolved-propositions: ${result.unresolved.length} unresolved, ${result.conflicted.length} conflicted, ${result.unused.length} unused`,
  );
  return result.unresolved.length > 0 || result.conflicted.length > 0 ? 1 : 0;
}

async function runCalibrationReport(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        dimension: { type: "string" },
        outcome: { type: "string" },
        segments: { type: "string" },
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
    process.stderr.write(`renown report calibration: ${(error as Error).message}\n`);
    return 2;
  }

  const flags = parsed.values;
  const json = flags.json === true;
  if (typeof flags.dimension !== "string" || typeof flags.outcome !== "string") {
    process.stderr.write("renown report calibration: --dimension and --outcome are required\n");
    return 2;
  }

  const { root, datasetDir } = resolveRootAndDataset(flags);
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

  let segmentsEnvelope: SegmentsEnvelope | undefined;
  if (typeof flags.segments === "string") {
    const segmentsOutcome = readSegmentsFile(flags.segments);
    if (!segmentsOutcome.ok) return emitFailure(segmentsOutcome.errors, json);
    segmentsEnvelope = segmentsOutcome.envelope;
  }

  const outcome = calibrationReport(datasetOutcome.rows, environmentOutcome.environment, {
    dimension: flags.dimension,
    outcome: flags.outcome,
    bins: typeof flags.bins === "string" ? Number(flags.bins) : undefined,
    minBinN: typeof flags["min-bin-n"] === "string" ? Number(flags["min-bin-n"]) : undefined,
    groupBy: typeof flags["group-by"] === "string" ? flags["group-by"] : undefined,
    segments: segmentsEnvelope,
  });
  if (!outcome.ok) return emitFailure(outcome.errors, json);

  emitSuccess(
    "calibration",
    outcome.result,
    json,
    `renown report calibration: ${outcome.result.dimension} vs ${outcome.result.outcome} — ${outcome.result.samples} samples, ` +
      `segmentation=${outcome.result.segmentation}, brier=${outcome.result.brier}`,
  );
  return hasCalibrationWarnings(outcome.result) ? 1 : 0;
}

/** `renown report <review-queue | unresolved-propositions | calibration> …` (§3.3). */
export async function run(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const [reportName, ...rest] = argv;
  switch (reportName) {
    case "review-queue":
      return runReviewQueue(rest, env);
    case "unresolved-propositions":
      return runUnresolvedPropositions(rest, env);
    case "calibration":
      return runCalibrationReport(rest, env);
    default:
      process.stderr.write(
        `renown report: unknown report '${reportName ?? ""}' (expected review-queue | unresolved-propositions | calibration)\n`,
      );
      return 2;
  }
}
