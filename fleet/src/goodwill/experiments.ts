import { goodwillDigest, isSha256, isUtcTimestamp } from "./canonical.ts";

export type AdapterLifecycle = "discovered" | "shadow" | "experiment-pass" | "fleet-review" | "canary" | "active" | "expired" | "withdrawn";
export type ExperimentDisposition = "recommend-pass" | "hold" | "recommend-reject";

export interface GoodwillExperimentPlan {
  readonly schema: "goodwill-experiment@1";
  readonly experimentId: string;
  readonly adapterId: string;
  readonly adapterDigest: string;
  readonly baselineDigest: string;
  readonly workloadDigest: string;
  readonly policyDigest: string;
  readonly preregisteredAt: string;
  readonly hypothesis: string;
  readonly primaryMetric: string;
  readonly protectedMetrics: readonly string[];
  readonly cohorts: readonly string[];
  readonly assignment: "paired" | "randomized" | "observational";
  readonly assignmentDigest: string;
  readonly minimumPairs: number;
  readonly minimumArtifacts: number;
  readonly minimumBatches: number;
  readonly minimumCoveragePpm: number;
  readonly minimumImprovementPpm: number;
  readonly maximumProtectedRegressionPpm: number;
  readonly maximumLatencyRatioPpm: number;
  readonly maximumCostRatioPpm: number;
  readonly stoppingRule: string;
  readonly holdoutStartsAt: string;
  readonly holdoutEndsAt: string;
  readonly holdoutDigest: string;
}

export interface GoodwillExperimentObservation {
  readonly observationId: string;
  readonly experimentId: string;
  readonly artifactId: string;
  readonly batchId: string;
  readonly cohort: string;
  readonly observedAt: string;
  readonly baselinePrimaryPpm: number;
  readonly candidatePrimaryPpm: number;
  readonly baselineProtectedPpm: Readonly<Record<string, number>>;
  readonly candidateProtectedPpm: Readonly<Record<string, number>>;
  readonly latencyRatioPpm: number;
  readonly costRatioPpm: number;
  readonly eligibleRecords: number;
  readonly capturedRecords: number;
  readonly duplicateInflation: number;
  readonly invariantViolations: readonly string[];
  readonly privacyLeaks: readonly string[];
  readonly malformed: boolean;
}

export interface GoodwillExperimentVerdict {
  readonly experimentId: string;
  readonly observationSetDigest: string;
  readonly disposition: ExperimentDisposition;
  readonly reasons: readonly string[];
  readonly counts: { readonly pairs: number; readonly artifacts: number; readonly batches: number };
  readonly coveragePpm: number;
  readonly improvementLowerBoundPpm: number | null;
  readonly maximumProtectedRegressionUpperBoundPpm: number | null;
  readonly sensitivityAgreementPpm: number;
}

function finiteInteger(value: number, path: string): void {
  if (!Number.isSafeInteger(value)) throw new Error(`${path} must be a safe integer`);
}

function exactKeys(value: object, allowed: readonly string[], path: string): void {
  const permitted = new Set(allowed);
  for (const key of Object.keys(value)) if (!permitted.has(key)) throw new Error(`${path}.${key} is not allowed`);
  for (const key of allowed) if (!(key in value)) throw new Error(`${path}.${key} is required`);
}

function nonEmpty(value: unknown, path: string): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0) throw new Error(`${path} must be non-empty text`);
}

export function validateExperimentPlan(plan: GoodwillExperimentPlan): GoodwillExperimentPlan {
  exactKeys(plan, ["schema", "experimentId", "adapterId", "adapterDigest", "baselineDigest", "workloadDigest", "policyDigest", "preregisteredAt", "hypothesis", "primaryMetric", "protectedMetrics", "cohorts", "assignment", "assignmentDigest", "minimumPairs", "minimumArtifacts", "minimumBatches", "minimumCoveragePpm", "minimumImprovementPpm", "maximumProtectedRegressionPpm", "maximumLatencyRatioPpm", "maximumCostRatioPpm", "stoppingRule", "holdoutStartsAt", "holdoutEndsAt", "holdoutDigest"], "experiment");
  if (plan.schema !== "goodwill-experiment@1") throw new Error("experiment schema must be goodwill-experiment@1");
  for (const [path, value] of [["experimentId", plan.experimentId], ["adapterId", plan.adapterId], ["hypothesis", plan.hypothesis], ["primaryMetric", plan.primaryMetric], ["stoppingRule", plan.stoppingRule]] as const) nonEmpty(value, path);
  if (!Array.isArray(plan.protectedMetrics) || plan.protectedMetrics.length === 0 || plan.protectedMetrics.some((value) => typeof value !== "string" || value.trim().length === 0) || new Set(plan.protectedMetrics).size !== plan.protectedMetrics.length) throw new Error("protectedMetrics must be a non-empty unique string array");
  if (!Array.isArray(plan.cohorts) || plan.cohorts.length === 0 || plan.cohorts.some((value) => typeof value !== "string" || value.trim().length === 0) || new Set(plan.cohorts).size !== plan.cohorts.length) throw new Error("cohorts must be a non-empty unique string array");
  for (const [path, value] of [["adapterDigest", plan.adapterDigest], ["baselineDigest", plan.baselineDigest], ["workloadDigest", plan.workloadDigest], ["policyDigest", plan.policyDigest], ["assignmentDigest", plan.assignmentDigest], ["holdoutDigest", plan.holdoutDigest]] as const) {
    if (!isSha256(value)) throw new Error(`${path} must be sha256`);
  }
  if (!isUtcTimestamp(plan.preregisteredAt)) throw new Error("preregisteredAt must be RFC3339 UTC");
  if (!(plan.assignment === "paired" || plan.assignment === "randomized" || plan.assignment === "observational")) throw new Error("assignment must be paired, randomized, or observational");
  if (!isUtcTimestamp(plan.holdoutStartsAt) || !isUtcTimestamp(plan.holdoutEndsAt) || Date.parse(plan.holdoutStartsAt) <= Date.parse(plan.preregisteredAt) || Date.parse(plan.holdoutEndsAt) <= Date.parse(plan.holdoutStartsAt)) throw new Error("holdout must be frozen after preregistration with an ordered time window");
  for (const [path, value] of [["minimumPairs", plan.minimumPairs], ["minimumArtifacts", plan.minimumArtifacts], ["minimumBatches", plan.minimumBatches], ["minimumCoveragePpm", plan.minimumCoveragePpm], ["minimumImprovementPpm", plan.minimumImprovementPpm], ["maximumProtectedRegressionPpm", plan.maximumProtectedRegressionPpm], ["maximumLatencyRatioPpm", plan.maximumLatencyRatioPpm], ["maximumCostRatioPpm", plan.maximumCostRatioPpm]] as const) finiteInteger(value, path);
  if (plan.minimumPairs < 200 || plan.minimumArtifacts < 20 || plan.minimumBatches < 3) throw new Error("experiment evidence floors cannot be below 200 pairs, 20 artifacts, and 3 batches");
  if (plan.minimumCoveragePpm < 950_000) throw new Error("minimum coverage cannot be below 950000 ppm");
  if (plan.minimumImprovementPpm < 20_000) throw new Error("minimum improvement cannot be below two percentage points");
  if (plan.maximumProtectedRegressionPpm < 0 || plan.maximumProtectedRegressionPpm > 10_000) throw new Error("protected regression cannot exceed one percentage point");
  if (plan.maximumLatencyRatioPpm <= 0 || plan.maximumLatencyRatioPpm > 1_200_000) throw new Error("latency ratio cannot exceed 1.2x baseline");
  if (plan.maximumCostRatioPpm <= 0 || plan.maximumCostRatioPpm > 1_100_000) throw new Error("cost ratio cannot exceed 1.1x baseline");
  return Object.freeze(plan);
}

function validateObservation(plan: GoodwillExperimentPlan, item: GoodwillExperimentObservation, index: number): GoodwillExperimentObservation {
  const path = `observations[${String(index)}]`;
  exactKeys(item, ["observationId", "experimentId", "artifactId", "batchId", "cohort", "observedAt", "baselinePrimaryPpm", "candidatePrimaryPpm", "baselineProtectedPpm", "candidateProtectedPpm", "latencyRatioPpm", "costRatioPpm", "eligibleRecords", "capturedRecords", "duplicateInflation", "invariantViolations", "privacyLeaks", "malformed"], path);
  for (const [key, value] of [["observationId", item.observationId], ["experimentId", item.experimentId], ["artifactId", item.artifactId], ["batchId", item.batchId], ["cohort", item.cohort]] as const) nonEmpty(value, `${path}.${key}`);
  if (!isUtcTimestamp(item.observedAt)) throw new Error(`${path}.observedAt must be RFC3339 UTC`);
  if (!plan.cohorts.includes(item.cohort)) throw new Error(`${path}.cohort was not preregistered`);
  for (const key of ["baselinePrimaryPpm", "candidatePrimaryPpm", "latencyRatioPpm", "costRatioPpm", "eligibleRecords", "capturedRecords", "duplicateInflation"] as const) finiteInteger(item[key], `${path}.${key}`);
  if (item.eligibleRecords < 0 || item.capturedRecords < 0 || item.capturedRecords > item.eligibleRecords || item.duplicateInflation < 0) throw new Error(`${path} record counts are invalid`);
  if (typeof item.malformed !== "boolean") throw new Error(`${path}.malformed must be boolean`);
  for (const [key, values] of [["invariantViolations", item.invariantViolations], ["privacyLeaks", item.privacyLeaks]] as const) if (!Array.isArray(values) || values.some((value) => typeof value !== "string" || value.trim().length === 0)) throw new Error(`${path}.${key} must be a string array`);
  for (const [key, values] of [["baselineProtectedPpm", item.baselineProtectedPpm], ["candidateProtectedPpm", item.candidateProtectedPpm]] as const) {
    if (typeof values !== "object" || values === null || Array.isArray(values) || Object.keys(values).sort().join("\0") !== [...plan.protectedMetrics].sort().join("\0")) throw new Error(`${path}.${key} must contain exactly the preregistered protected metrics`);
    for (const metric of plan.protectedMetrics) finiteInteger(values[metric]!, `${path}.${key}.${metric}`);
  }
  return Object.freeze(item);
}

function oneSidedBound(differences: readonly number[], direction: "lower" | "upper"): number | null {
  if (differences.length < 2) return null;
  const mean = differences.reduce((sum, value) => sum + value, 0) / differences.length;
  const variance = differences.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (differences.length - 1);
  const margin = 1.645 * Math.sqrt(variance / differences.length);
  return Math.trunc(direction === "lower" ? mean - margin : mean + margin);
}

export function holmRejects(pValues: readonly number[], alpha = 0.05): readonly boolean[] {
  if (!(alpha > 0 && alpha < 1) || pValues.some((value) => !(value >= 0 && value <= 1))) throw new Error("Holm inputs must be probabilities");
  const ordered = pValues.map((value, index) => ({ value, index })).sort((left, right) => left.value - right.value || left.index - right.index);
  const result = pValues.map(() => false);
  for (let index = 0; index < ordered.length; index++) {
    const entry = ordered[index]!;
    if (entry.value > alpha / (ordered.length - index)) break;
    result[entry.index] = true;
  }
  return Object.freeze(result);
}

export function evaluateExperiment(
  planInput: GoodwillExperimentPlan,
  observationsInput: readonly GoodwillExperimentObservation[],
  sensitivityDispositions: readonly ExperimentDisposition[],
): GoodwillExperimentVerdict {
  const plan = validateExperimentPlan(planInput);
  const observations = observationsInput.map((item, index) => validateObservation(plan, item, index)).sort((left, right) => left.observationId.localeCompare(right.observationId));
  const reasons: string[] = [];
  if (new Set(observations.map((item) => item.observationId)).size !== observations.length) reasons.push("duplicate observation identity");
  if (observations.some((item) => item.experimentId !== plan.experimentId)) reasons.push("observation belongs to another experiment");
  if (observations.some((item) => Date.parse(item.observedAt) < Date.parse(plan.preregisteredAt))) reasons.push("outcome predates preregistration");
  if (observations.some((item) => Date.parse(item.observedAt) < Date.parse(plan.holdoutStartsAt) || Date.parse(item.observedAt) > Date.parse(plan.holdoutEndsAt))) reasons.push("outcome is outside the untouched chronological holdout");
  if (observations.some((item) => item.malformed)) reasons.push("malformed observation");
  if (observations.some((item) => item.duplicateInflation !== 0)) reasons.push("duplicate evidence inflated a result");
  if (observations.some((item) => item.invariantViolations.length > 0)) reasons.push("hard invariant violation");
  if (observations.some((item) => item.privacyLeaks.length > 0)) reasons.push("privacy leak");
  const pairs = observations.length;
  const artifacts = new Set(observations.map((item) => item.artifactId)).size;
  const batches = new Set(observations.map((item) => item.batchId)).size;
  const eligible = observations.reduce((sum, item) => sum + item.eligibleRecords, 0);
  const captured = observations.reduce((sum, item) => sum + item.capturedRecords, 0);
  const coveragePpm = eligible === 0 ? 0 : Math.trunc(captured * 1_000_000 / eligible);
  const improvements = observations.map((item) => item.candidatePrimaryPpm - item.baselinePrimaryPpm);
  const lower = oneSidedBound(improvements, "lower");
  let maximumProtectedUpper: number | null = null;
  for (const metric of plan.protectedMetrics) {
    const differences = observations.map((item) => (item.candidateProtectedPpm[metric] ?? Number.NaN) - (item.baselineProtectedPpm[metric] ?? Number.NaN));
    if (differences.some((value) => !Number.isFinite(value))) {
      reasons.push(`protected metric ${metric} is missing`);
      continue;
    }
    const upper = oneSidedBound(differences, "upper");
    if (upper !== null) maximumProtectedUpper = maximumProtectedUpper === null ? upper : Math.max(maximumProtectedUpper, upper);
  }
  const agreement = sensitivityDispositions.length === 0 ? 0 : Math.trunc(Math.max(...["recommend-pass", "hold", "recommend-reject"].map((disposition) => sensitivityDispositions.filter((item) => item === disposition).length)) * 1_000_000 / sensitivityDispositions.length);
  const hardReject = reasons.some((reason) => ["hard invariant violation", "privacy leak", "duplicate evidence inflated a result", "malformed observation"].includes(reason));
  if (pairs < plan.minimumPairs) reasons.push(`requires ${String(plan.minimumPairs)} paired observations`);
  if (artifacts < plan.minimumArtifacts) reasons.push(`requires ${String(plan.minimumArtifacts)} distinct artifacts`);
  if (batches < plan.minimumBatches) reasons.push(`requires ${String(plan.minimumBatches)} distinct batches`);
  if (coveragePpm < plan.minimumCoveragePpm) reasons.push("coverage is below the preregistered floor");
  if (lower === null || lower < plan.minimumImprovementPpm) reasons.push("primary improvement lower bound is insufficient");
  if (maximumProtectedUpper === null || maximumProtectedUpper > plan.maximumProtectedRegressionPpm) reasons.push("protected metric non-inferiority failed");
  if (observations.some((item) => item.latencyRatioPpm > plan.maximumLatencyRatioPpm)) reasons.push("latency guardrail failed");
  if (observations.some((item) => item.costRatioPpm > plan.maximumCostRatioPpm)) reasons.push("cost guardrail failed");
  if (agreement < 900_000) reasons.push("weight sensitivity agreement is below 90 percent");
  const disposition: ExperimentDisposition = hardReject ? "recommend-reject" : reasons.length > 0 ? "hold" : "recommend-pass";
  return Object.freeze({
    experimentId: plan.experimentId,
    observationSetDigest: goodwillDigest(observations),
    disposition,
    reasons: Object.freeze([...new Set(reasons)].sort()),
    counts: Object.freeze({ pairs, artifacts, batches }),
    coveragePpm,
    improvementLowerBoundPpm: lower,
    maximumProtectedRegressionUpperBoundPpm: maximumProtectedUpper,
    sensitivityAgreementPpm: agreement,
  });
}

const TRANSITIONS: Readonly<Record<AdapterLifecycle, readonly AdapterLifecycle[]>> = Object.freeze({
  discovered: ["shadow", "withdrawn"],
  shadow: ["experiment-pass", "withdrawn"],
  "experiment-pass": ["fleet-review", "shadow", "withdrawn"],
  "fleet-review": ["canary", "shadow", "withdrawn"],
  canary: ["active", "shadow", "withdrawn"],
  active: ["expired", "withdrawn"],
  expired: ["shadow", "withdrawn"],
  withdrawn: [],
});

export function canTransitionAdapter(from: AdapterLifecycle, to: AdapterLifecycle): boolean {
  return TRANSITIONS[from].includes(to);
}
