/** Resolver-relative calibration and the on-open longitudinal review queue. */
import { canonicalJson, sha256 } from "./canonical.js";
import type { Calibration, Evidence, Reading, Resolution, ShoreStatement } from "./contracts.js";
import { validateRecord } from "./contracts.js";
import { statementDigest } from "./resolution.js";

export const DEFAULT_MINIMUM_BIN_SAMPLES = 5;
const BIN_COUNT = 10;

interface Sample {
  readonly bet: number;
  readonly outcome: 0 | 1;
}

interface SegmentAccumulator {
  readonly scorerVersion: string;
  readonly domain: string;
  readonly coverageBand: Reading["coverage"]["band"];
  readonly resolverRole: Resolution["resolverRole"];
  readonly samples: Sample[];
}

function segmentKey(reading: Reading, statement: ShoreStatement, resolution: Resolution): string {
  return [reading.scorerVersion, statement.domain, reading.coverage.band, resolution.resolverRole].join("\0");
}

export function calibrate(readings: readonly Reading[], resolutions: readonly Resolution[], now: string, minimumBinSamples = DEFAULT_MINIMUM_BIN_SAMPLES): Calibration {
  if (!Number.isInteger(minimumBinSamples) || minimumBinSamples < 1) {
    throw new Error("minimum calibration bin samples must be a positive integer");
  }
  const readingBySeal = new Map(readings.map((reading) => [reading.seal, reading]));
  const segments = new Map<string, SegmentAccumulator>();
  const latest = new Map<string, Resolution>();
  for (const resolution of [...resolutions].sort((left, right) => left.resolvedAt.localeCompare(right.resolvedAt) || left.resolutionId.localeCompare(right.resolutionId))) {
    latest.set(`${resolution.readingSeal}\0${resolution.statementDigest}\0${resolution.resolverId}`, resolution);
  }
  for (const resolution of latest.values()) {
    if (resolution.verdict !== "true" && resolution.verdict !== "false") continue;
    const reading = readingBySeal.get(resolution.readingSeal);
    if (reading === undefined) continue;
    const statement = reading.statements.find((candidate) => statementDigest(candidate) === resolution.statementDigest);
    if (statement === undefined) continue;
    const key = segmentKey(reading, statement, resolution);
    const existing = segments.get(key) ?? {
      scorerVersion: reading.scorerVersion,
      domain: statement.domain,
      coverageBand: reading.coverage.band,
      resolverRole: resolution.resolverRole,
      samples: [],
    };
    existing.samples.push({ bet: statement.bet, outcome: resolution.verdict === "true" ? 1 : 0 });
    segments.set(key, existing);
  }

  const result = [...segments.values()]
    .sort((left, right) => segmentKeyParts(left).localeCompare(segmentKeyParts(right)))
    .map((segment) => {
      const bins = Array.from({ length: BIN_COUNT }, (_, index) => {
        const inBin = segment.samples.filter((sample) => Math.min(BIN_COUNT - 1, Math.floor(sample.bet * BIN_COUNT)) === index);
        const samples = inBin.length;
        return {
          lo: index / BIN_COUNT,
          hi: (index + 1) / BIN_COUNT,
          samples,
          meanBet: samples === 0 ? 0 : inBin.reduce((sum, sample) => sum + sample.bet, 0) / samples,
          observedAgreement: samples === 0 ? 0 : inBin.reduce((sum, sample) => sum + sample.outcome, 0) / samples,
          suppressed: samples < minimumBinSamples,
        };
      });
      const brier = segment.samples.length === 0
        ? null
        : segment.samples.reduce((sum, sample) => sum + (sample.bet - sample.outcome) ** 2, 0) / segment.samples.length;
      return {
        scorerVersion: segment.scorerVersion,
        domain: segment.domain,
        coverageBand: segment.coverageBand,
        resolverRole: segment.resolverRole,
        samples: segment.samples.length,
        brier,
        bins,
      };
    });
  return validateRecord("shore/calibration@1", {
    schema: "shore/calibration@1",
    generatedAt: now,
    minimumBinSamples,
    segments: result,
  }) as Calibration;
}

function segmentKeyParts(segment: Omit<SegmentAccumulator, "samples">): string {
  return [segment.scorerVersion, segment.domain, segment.coverageBand, segment.resolverRole].join("\0");
}

export interface ReviewQueueItem {
  readonly readingSeal: string;
  readonly statementId: string;
  readonly statementDigest: string;
  readonly handle: string;
  readonly text: string;
  readonly reasons: readonly (
    | "unresolved"
    | "shore-changed-with-evidence"
    | "user-corrected-interpretation"
    | "proposition-meaning-changed"
    | "user-may-have-changed"
    | "poor-historical-calibration"
  )[];
}

export function reviewQueue(readings: readonly Reading[], resolutions: readonly Resolution[], evidence: readonly Evidence[]): readonly ReviewQueueItem[] {
  const ordered = [...readings].sort((left, right) => left.generatedAt.localeCompare(right.generatedAt) || left.seal.localeCompare(right.seal));
  const latest = ordered.at(-1);
  if (latest === undefined) return Object.freeze([]);
  const selfByStatement = new Map<string, Resolution>();
  for (const resolution of [...resolutions].sort((left, right) => left.resolvedAt.localeCompare(right.resolvedAt) || left.resolutionId.localeCompare(right.resolutionId))) {
    if (resolution.resolverRole === "self") selfByStatement.set(resolution.statementDigest, resolution);
  }
  const earlierByHandle = new Map<string, ShoreStatement>();
  for (const reading of ordered.slice(0, -1)) {
    for (const statement of reading.statements) earlierByHandle.set(statement.proposition.handle, statement);
  }
  const calibration = calibrate(readings, resolutions, latest.generatedAt);
  return Object.freeze(latest.statements.flatMap((statement): ReviewQueueItem[] => {
    const digest = statementDigest(statement);
    const resolution = selfByStatement.get(digest);
    const prior = earlierByHandle.get(statement.proposition.handle);
    const reasons: ReviewQueueItem["reasons"][number][] = [];
    if (resolution === undefined) reasons.push("unresolved");
    if (resolution?.correction !== null && resolution?.correction !== undefined) reasons.push("user-corrected-interpretation");
    if (prior !== undefined && prior.proposition.digest !== statement.proposition.digest) reasons.push("proposition-meaning-changed");
    if (prior !== undefined && Math.abs(prior.bet - statement.bet) >= 0.15) reasons.push("shore-changed-with-evidence");
    const newContradiction = evidence.some((record) => record.relation === "contradicts" && record.domain === statement.domain && record.createdAt > latest.generatedAt);
    if (newContradiction) {
      if (!reasons.includes("shore-changed-with-evidence")) reasons.push("shore-changed-with-evidence");
      reasons.push("user-may-have-changed");
    }
    const segment = calibration.segments.find((candidate) =>
      candidate.scorerVersion === latest.scorerVersion &&
      candidate.domain === statement.domain &&
      candidate.coverageBand === latest.coverage.band &&
      candidate.resolverRole === "self",
    );
    if (segment !== undefined && segment.samples >= DEFAULT_MINIMUM_BIN_SAMPLES && segment.brier !== null && segment.brier > 0.25) {
      reasons.push("poor-historical-calibration");
    }
    if (reasons.length === 0) return [];
    return [{ readingSeal: latest.seal, statementId: statement.statementId, statementDigest: digest, handle: statement.proposition.handle, text: statement.proposition.text, reasons: Object.freeze(reasons) }];
  }));
}

export function calibrationDigest(calibration: Calibration): string {
  return sha256(canonicalJson(calibration));
}
