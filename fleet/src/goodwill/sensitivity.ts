import { goodwillDigest } from "./canonical.ts";
import { validateGoodwillPolicy, type GoodwillPolicy } from "./contracts.ts";
import { evaluateGoodwill, type GoodwillEvaluationInput } from "./evaluator.ts";
import type { ExperimentDisposition } from "./experiments.ts";
import { compare, parseRational, type Rational } from "./rational.ts";

export interface GoodwillWeightGridPoint {
  readonly label: string;
  readonly policy: GoodwillPolicy;
}

export interface GoodwillWeightSweep {
  readonly schema: "goodwill-weight-sweep@1";
  readonly digest: string;
  readonly results: readonly { readonly label: string; readonly policyDigest: string; readonly disposition: ExperimentDisposition; readonly goodwill: Rational | null }[];
  readonly breakpoints: readonly string[];
  readonly agreementPpm: number;
  readonly stable: boolean;
}

/** Evaluate one candidate over a preregistered policy grid; it never chooses authority. */
export function evaluateGoodwillWeightGrid(
  input: Omit<GoodwillEvaluationInput, "policy">,
  grid: readonly GoodwillWeightGridPoint[],
  passThreshold: Rational,
): GoodwillWeightSweep {
  if (grid.length === 0) throw new Error("Goodwill weight grid cannot be empty");
  const threshold = parseRational(passThreshold);
  const labels = new Set<string>();
  const results = grid.map((point) => {
    if (point.label.trim().length === 0 || labels.has(point.label)) throw new Error("Goodwill weight grid labels must be non-empty and unique");
    labels.add(point.label);
    const policy = validateGoodwillPolicy(point.policy);
    const snapshot = evaluateGoodwill({ ...input, policy });
    const disposition: ExperimentDisposition = snapshot.goodwill !== null && compare(snapshot.goodwill, threshold) >= 0 ? "recommend-pass" : "hold";
    return Object.freeze({ label: point.label, policyDigest: snapshot.policyDigest, disposition, goodwill: snapshot.goodwill });
  });
  const counts = new Map<ExperimentDisposition, number>();
  for (const result of results) counts.set(result.disposition, (counts.get(result.disposition) ?? 0) + 1);
  const agreementPpm = Math.trunc(Math.max(...counts.values()) * 1_000_000 / results.length);
  const breakpoints = results.flatMap((result, index) => index > 0 && result.disposition !== results[index - 1]!.disposition ? [`${results[index - 1]!.label}->${result.label}`] : []);
  const body = { schema: "goodwill-weight-sweep@1" as const, results, breakpoints, agreementPpm, stable: agreementPpm >= 900_000 };
  return Object.freeze({ ...body, digest: goodwillDigest(body) });
}
