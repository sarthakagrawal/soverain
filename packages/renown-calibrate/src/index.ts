/**
 * `@soverain/renown-calibrate` — package root [ADR-0008].
 *
 * Re-exports the package's §3 public surface flat (calibrate.ts, pool.ts,
 * reports.ts — types plus the pure `calibrate`/`pool`/`reviewQueue`/
 * `unresolvedPropositions`/`calibrationReport` functions and the one error
 * class), and is the seam the frozen `renown-index` router's `dispatchFuture`
 * (§2.1.2) loads: `runCli(argv, env)` with `argv = [verb, ...rest]` for
 * `verb ∈ {"calibrate", "pool", "report"}`, dispatching to the three verb
 * modules' own `run(argv, env)` CLI seams (r1 §2.1.2 in-package shape) with
 * the verb stripped.
 */

// ─── §3.1 calibrate.ts — `renown calibrate`, the join + metrics surface ─────

export type {
  RcCode,
  RcIssue,
  DatasetRows,
  Bin,
  CalibrateOptions,
  GroupMetrics,
  CalibrateResult,
  CalibrateOutcome,
} from "./calibrate.js";
export { RenownCalibrateError, calibrate } from "./calibrate.js";

// ─── §3.2 pool.ts — `renown pool`, declared reductions only ─────────────────

export type { PoolOptions, PoolValue, PoolUnpoolable, PoolHandleBlock, PoolResult, PoolOutcome } from "./pool.js";
export { pool } from "./pool.js";

// ─── §3.3 reports.ts — `renown report`: review-queue | unresolved-propositions | calibration ──

export type {
  ReportBin,
  ReviewQueueOptions,
  ReviewQueueRow,
  ReviewQueueResult,
  ReviewQueueOutcome,
  UnresolvedPropositionsResult,
  SegmentsOccurrence,
  SegmentsHandle,
  SegmentsEnvelope,
  CalibrationSegmentBlock,
  CalibrationReportOptions,
  CalibrationReportResult,
  CalibrationReportOutcome,
} from "./reports.js";
export { reviewQueue, unresolvedPropositions, calibrationReport } from "./reports.js";

// ─── runCli(argv, env) — the router's `dispatchFuture` seam (§2.1.2) ────────

import { run as runCalibrate } from "./calibrate.js";
import { run as runPool } from "./pool.js";
import { run as runReport } from "./reports.js";

/** `argv = [verb, ...rest]`, `verb ∈ {"calibrate", "pool", "report"}`; the verb is stripped before delegating. */
export async function runCli(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const [verb, ...rest] = argv;
  switch (verb) {
    case "calibrate":
      return runCalibrate(rest, env);
    case "pool":
      return runPool(rest, env);
    case "report":
      return runReport(rest, env);
    default:
      process.stderr.write(`renown: usage: renown <calibrate | pool | report> …\n`);
      return 2;
  }
}
