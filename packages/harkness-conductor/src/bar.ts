/**
 * {<The four-tier bar. Everything that can be decided deterministically is,
 * a cheap referee reads what the deterministic tier said, and a judgment agent
 * is asked only when the referee escalates. ^module ^bar ^tiered-compute>}
 *
 * {<His instruction, which this module implements: everything that can be done
 * deterministically should be, and where a tiny amount of judgment is needed to
 * know whether the process delivered the result, it can be wrapped in a cheap
 * agent that understands success and failure and calls a more powerful model on
 * failure. ^rationale ^origin(prompt-2026-09-12-1308)>}
 */
import { type } from "arktype";
import { MODEL_VERDICT_MIN_RUNS, type BarTier, type Verdict } from "@soverain/harkness-protocol/verdict";

/**
 * {<Tier zero, by verb. None of these is reimplemented here — they exist, they
 * are tested, and the conductor calls them by name. Each rejects something
 * nameable, which is what makes a deterministic tier worth having.
 * ^t0 ^call-do-not-copy>}
 */
export const T0_VERBS: readonly string[] = Object.freeze([
  "dialectic units",
  "dialectic chain",
  "dialectic check",
  "dialectic citations",
  "dialectic absolutes",
  "dialectic approval-check",
  "dialectic separation",
  "dialectic verified",
  "renown check",
]);

/** {<Tier zero for a code task, which is the public surface his ruling D3 scopes. ^t0 ^code>} */
export const T0_CODE_CHECKS: readonly string[] = Object.freeze(["tests", "typecheck", "lint"]);

/**
 * {<An adversarial finding. The shape is taken from the harness he already ran
 * to completion over five cycles, including the field that makes it legitimate:
 * evidence is a list of invocations demonstrating ground truth.
 * ^t0-5 ^athena ^evidence>}
 *
 * {<A critique with no runnable demonstration is an opinion, and an opinion
 * cannot join a deterministic tier. That refusal is the whole reason this tier
 * converts judgment into determinism rather than merely dressing it up.
 * ^t0-5 ^evidence ^judgment(confidence[0.85])>}
 */
export const FINDING_CATEGORIES = ["deduction", "overstatement", "bounds", "omission", "other"] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

export interface AdversarialFinding {
  readonly id: string;
  readonly category: FindingCategory;
  /** {<What is wrong, citing the thing it is wrong about. ^field>} */
  readonly critique: string;
  /** {<What a correct version must state or fix. ^field>} */
  readonly requirement: string;
  /** {<Invocations demonstrating ground truth. Empty is a refusal, not a finding. ^field ^evidence>} */
  readonly evidence: readonly (readonly string[])[];
}

export const AdversarialFindingWire = type({
  id: "string > 0",
  category: "'deduction' | 'overstatement' | 'bounds' | 'omission' | 'other'",
  critique: "string > 0",
  requirement: "string > 0",
  evidence: "string[][]",
});

/**
 * {<A finding is admissible only if something can be run. This is the gate
 * between the two halves of the product: an enforceable claim crosses into
 * tier zero and stays there, and an unenforceable one stays a judgment.
 * ^function ^t0-5 ^fail-closed>}
 */
export function findingAdmissible(finding: AdversarialFinding): boolean {
  if (finding.evidence.length === 0) return false;
  return finding.evidence.every((invocation) => invocation.length > 0);
}

/** {<What tier zero handed the referee. ^t1>} */
export interface DeterministicResult {
  readonly check: string;
  readonly exitCode: number;
  /** {<Diagnostics, which the referee reads and the judgment tier never sees raw. ^field>} */
  readonly diagnostics: string;
}

/**
 * {<The referee's three answers. Ambiguous is the one that earns the tier: a
 * referee that could only say pass or fail would have to guess, and a guess at
 * the cheap tier is worse than an escalation. ^t1>}
 */
export const REFEREE_READINGS = ["pass", "fail", "ambiguous"] as const;
export type RefereeReading = (typeof REFEREE_READINGS)[number];

/**
 * {<Deterministic pre-classification, so the referee is asked only about what
 * the exit codes leave open. Every check clean is a pass no model needs to
 * confirm; any check failed with diagnostics is a fail the referee may repair;
 * a check that failed with NOTHING to read is ambiguous, because an empty
 * diagnostic is the one case an exit code cannot explain.
 * ^function ^t1 ^cheapest-first>}
 */
export function preClassify(results: readonly DeterministicResult[]): RefereeReading {
  if (results.length === 0) return "ambiguous";
  const failed = results.filter((result) => result.exitCode !== 0);
  if (failed.length === 0) return "pass";
  if (failed.some((result) => result.diagnostics.trim() === "")) return "ambiguous";
  return "fail";
}

/**
 * {<When the judgment tier is reached. Only on an ambiguous reading, or on a
 * fail the referee declined to repair — never on a pass, and never merely
 * because heat is high. ^function ^t2 ^escalate-on-failure>}
 */
export function escalates(reading: RefereeReading, repaired: boolean): boolean {
  if (reading === "pass") return false;
  if (reading === "ambiguous") return true;
  return !repaired;
}

/**
 * {<Cross-run disagreement is the second escalation trigger, and it is the one
 * the measurements demanded: the engine's own judge flipped on sixteen of two
 * hundred thirteen ordered pairs over identical bytes, so three agreeing
 * readings are evidence and three disagreeing readings are a question for a
 * stronger model rather than a majority vote. ^function ^t2 ^judge-instability>}
 */
export function disagrees(readings: readonly Verdict[]): boolean {
  if (readings.length < 2) return false;
  const first = readings[0];
  return readings.some((reading) => reading !== first);
}

/** {<A model verdict needs its replication floor; a deterministic one does not. ^function ^floor>} */
export function runsRequired(tier: BarTier): number {
  return tier === "t0-deterministic" ? 1 : MODEL_VERDICT_MIN_RUNS;
}

/**
 * {<Fold several readings into one verdict. Unanimity passes or fails;
 * disagreement ABSTAINS rather than voting, because a majority over a judge
 * known to flip is a number with no content, and abstain is the state this
 * product most needs to keep honest. ^function ^abstain ^no-majority-vote>}
 */
export function foldReadings(readings: readonly Verdict[]): Verdict {
  if (readings.length === 0) return "abstain";
  if (disagrees(readings)) return "abstain";
  return readings[0]!;
}
