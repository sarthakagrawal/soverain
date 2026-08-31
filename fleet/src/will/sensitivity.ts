import { willDigest } from "./canonical.ts";
import { validateWillPolicy, type WillPolicy } from "./contracts.ts";
import { evaluateWill, type WillEvaluationInput } from "./evaluator.ts";
import type { ExperimentDisposition } from "./experiments.ts";
import { compare, parseRational, type Rational } from "./rational.ts";

export interface WillWeightGridPoint {
  readonly label: string;
  readonly policy: WillPolicy;
}

export interface WillWeightSweep {
  readonly schema: "will-weight-sweep@1";
  readonly digest: string;
  readonly results: readonly { readonly label: string; readonly policyDigest: string; readonly disposition: ExperimentDisposition; readonly will: Rational | null }[];
  readonly breakpoints: readonly string[];
  readonly agreementPpm: number;
  readonly stable: boolean;
}

/** Evaluate one candidate over a preregistered policy grid; it never chooses authority. */
export function evaluateWillWeightGrid(
  input: Omit<WillEvaluationInput, "policy">,
  grid: readonly WillWeightGridPoint[],
  passThreshold: Rational,
): WillWeightSweep {
  if (grid.length === 0) throw new Error("Will weight grid cannot be empty");
  const threshold = parseRational(passThreshold);
  const labels = new Set<string>();
  const results = grid.map((point) => {
    if (point.label.trim().length === 0 || labels.has(point.label)) throw new Error("Will weight grid labels must be non-empty and unique");
    labels.add(point.label);
    const policy = validateWillPolicy(point.policy);
    const snapshot = evaluateWill({ ...input, policy });
    const disposition: ExperimentDisposition = snapshot.will !== null && compare(snapshot.will, threshold) >= 0 ? "recommend-pass" : "hold";
    return Object.freeze({ label: point.label, policyDigest: snapshot.policyDigest, disposition, will: snapshot.will });
  });
  const counts = new Map<ExperimentDisposition, number>();
  for (const result of results) counts.set(result.disposition, (counts.get(result.disposition) ?? 0) + 1);
  const agreementPpm = Math.trunc(Math.max(...counts.values()) * 1_000_000 / results.length);
  const breakpoints = results.flatMap((result, index) => index > 0 && result.disposition !== results[index - 1]!.disposition ? [`${results[index - 1]!.label}->${result.label}`] : []);
  const body = { schema: "will-weight-sweep@1" as const, results, breakpoints, agreementPpm, stable: agreementPpm >= 900_000 };
  return Object.freeze({ ...body, digest: willDigest(body) });
}
