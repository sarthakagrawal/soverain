/**
 * {<Three states, not two. A version far from its siblings is usually not bad
 * but UNJUDGEABLE, and a gate with only pass and fail must call it bad — which
 * would make the product select against exactly the divergence it sells.
 * ^module ^verdict ^abstain>}
 *
 * {<The shape is sprint-core's Verdict, reused rather than redefined, and
 * abstain propagates as blocked there too. ^reuse ^source(sprint-core)>}
 */
import { type } from "arktype";

export const VERDICTS = ["pass", "fail", "abstain"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const VerdictWire = type("'pass' | 'fail' | 'abstain'");

/** {<Which rung of the bar decided, so a cheap decision is visibly cheap. ^bar ^ladder>} */
export const BAR_TIERS = ["t0-deterministic", "t0.5-adversarial", "t1-referee", "t2-judgment"] as const;
export type BarTier = (typeof BAR_TIERS)[number];
export const BarTierWire = type("'t0-deterministic' | 't0.5-adversarial' | 't1-referee' | 't2-judgment'");

export interface BarOutcome {
  readonly verdict: Verdict;
  readonly decidedBy: BarTier;
  /** {<What was run, by name, so a reader can re-run it. ^field ^falsifiable>} */
  readonly checks: readonly string[];
  /** {<Why, in one line. ^field>} */
  readonly reason: string;
  /**
   * {<How many independent readings produced this verdict. The engine measured
   * its own judge flipping on identical bytes — sixteen of two hundred thirteen
   * ordered pairs — so a single model reading is inadmissible and the floor is
   * three. A deterministic tier needs one. ^field ^judge-instability>}
   */
  readonly runs: number;
}

/** {<The replication floor for any verdict a model produced. ^constant ^floor>} */
export const MODEL_VERDICT_MIN_RUNS = 3;

/** {<A deterministic tier is exempt; a model tier is not. ^function ^fail-closed>} */
export function verdictAdmissible(outcome: BarOutcome): boolean {
  if (outcome.decidedBy === "t0-deterministic") return outcome.runs >= 1;
  return outcome.runs >= MODEL_VERDICT_MIN_RUNS;
}
