/**
 * {<The heat schedule. A user turns one dial and this pure function decides
 * everything that dial implies. It is the trade secret his ruling D1 protects,
 * and it is a pure function with no input or output so that a leaked prompt
 * reveals nothing about it and so that it is exhaustively testable.
 * ^module ^schedule ^proprietary ^origin(d1)>}
 *
 * {<His words on why this file is hidden: he wants the specific way the
 * recursive renown and dialectical development were built to be hidden and
 * proprietary from users, for trade secret and patenting AND to make their
 * experience very easy and simple. Both halves of that sentence point the same
 * way — the schedule is the complexity the dial removes.
 * ^rationale ^quote(sarthak) ^source(prompt-2026-09-12-1345)>}
 */
import {
  HEAT_SHIPPING_CEILING,
  HEAT_VERSIONS,
  type Heat,
  type HeatName,
} from "@soverain/harkness-protocol/heat";
import { DEFAULT_FLOOR } from "@soverain/harkness-protocol/spread";
import { MODEL_VERDICT_MIN_RUNS, type BarTier } from "@soverain/harkness-protocol/verdict";
import { TIER_ABILITY, type Tier } from "@soverain/harkness-protocol/tier";
import { assignSeeds, minimumSeedDistance, type SeedAssignment } from "./seeds.js";

/** {<What the user has plugged in, as the client reports it. ^input>} */
export interface Inventory {
  /** {<Provider identifiers, in the client's own order; more than one is the strongest seed. ^field>} */
  readonly providerIds: readonly string[];
  /** {<Which tiers can be served at all; a tier nobody can serve changes the plan. ^field ^graceful>} */
  readonly tiers: readonly Tier[];
  /** {<True when the task has a runnable test suite, which decides whether behavioural distance exists. ^field>} */
  readonly hasTests: boolean;
  /** {<Cores the client is willing to spend, which caps parallelism. ^field>} */
  readonly cores: number;
}

export interface Budget {
  readonly maxTokens: number;
  readonly maxCostMicroUsd: number;
  readonly maxRuntimeMs: number;
}

/** {<The caps, in the shape the delegation envelope in this repository already defines. ^envelope ^reuse>} */
export interface Envelope {
  readonly compute: {
    readonly ability_level: number;
    readonly reasoning_level: number;
    readonly max_context_tokens: number;
    readonly max_parallelism: number;
  };
  readonly spend: {
    readonly max_tokens: number;
    readonly max_cost_microusd: number;
    readonly max_runtime_ms: number;
  };
}

export interface Separation {
  /**
   * {<False when today's receipt verb cannot certify this arm count. It is
   * reported rather than hidden, because a receipt that cannot be computed is a
   * failed certification and not an absent one. ^field ^fail-closed>}
   */
  readonly certifiable: boolean;
  /** {<The pairs a receipt can actually cover. ^field>} */
  readonly pairs: readonly (readonly [number, number])[];
  readonly reason?: string;
}

export interface Schedule {
  readonly heat: Heat;
  readonly versions: number;
  readonly seeds: readonly SeedAssignment[];
  /** {<The weakest seed pair at plan time — the only honest prediction available before a build. ^field>} */
  readonly predictedSeedFloor: number | null;
  /** {<A lower bound on measured divergence. Constant across heat, deliberately. ^field ^floor>} */
  readonly spreadFloor: number;
  readonly bar: readonly BarTier[];
  /** {<How many independent readings a model verdict needs. ^field ^judge-instability>} */
  readonly modelRuns: number;
  /** {<Return-path rounds allowed before the run is blocked. ^field>} */
  readonly rounds: number;
  readonly envelope: Envelope;
  readonly separation: Separation;
  /** {<Everything true about this plan that a user would be misled by not being told. ^field ^no-overclaiming>} */
  readonly caveats: readonly string[];
}

export type ScheduleIssueCode =
  /** {<A rung above the shipping ceiling. ^code>} */
  | "HS001"
  /** {<No provider can serve a tier the plan requires. ^code>} */
  | "HS002"
  /** {<A budget too small to run even one version. ^code>} */
  | "HS003";

export interface ScheduleIssue {
  readonly code: ScheduleIssueCode;
  readonly message: string;
}

export type ScheduleOutcome =
  | { readonly ok: true; readonly schedule: Schedule }
  | { readonly ok: false; readonly issue: ScheduleIssue };

/**
 * {<The bar deepens with heat, and cold is the interesting case: with one
 * version there is nothing to compare, so the adversarial tier and the judgment
 * tier have no independent sibling to weigh against and the plan runs the
 * deterministic tier with a referee over it. Cold is not a degraded product; it
 * is the honest product at one version. ^bar ^cold>}
 */
const BAR_BY_HEAT: Readonly<Record<HeatName, readonly BarTier[]>> = Object.freeze({
  cold: ["t0-deterministic", "t1-referee"],
  cool: ["t0-deterministic", "t0.5-adversarial", "t1-referee", "t2-judgment"],
  warm: ["t0-deterministic", "t0.5-adversarial", "t1-referee", "t2-judgment"],
  hot: ["t0-deterministic", "t0.5-adversarial", "t1-referee", "t2-judgment"],
  searing: ["t0-deterministic", "t0.5-adversarial", "t1-referee", "t2-judgment"],
});

/** {<Two returns and the run is blocked, which is the engine's own round cap. ^rounds ^reuse>} */
const ROUNDS_BY_HEAT: Readonly<Record<HeatName, number>> = Object.freeze({
  cold: 1,
  cool: 2,
  warm: 2,
  hot: 3,
  searing: 3,
});

const CEILING_VERSIONS = HEAT_VERSIONS[HEAT_SHIPPING_CEILING];

/**
 * {<A guard taken from a near-death regime rather than from theory: this
 * program once nearly killed a shared machine and settled on roughly three
 * eighths of the cores. A dedicated box earns a ceiling from measured capacity;
 * a laptop does not. ^parallelism ^source(load-guard-ruling)>}
 */
export function parallelismCap(cores: number): number {
  return Math.max(1, Math.floor((cores * 3) / 8));
}

/** {<Which tiers a plan at this bar will actually ask for. ^function>} */
export function tiersRequired(bar: readonly BarTier[]): readonly Tier[] {
  const out = new Set<Tier>(["builder"]);
  if (bar.includes("t1-referee")) out.add("referee");
  if (bar.includes("t2-judgment")) out.add("judge");
  if (bar.includes("t0.5-adversarial")) out.add("builder");
  return [...out];
}

/**
 * {<The one entry point. Deterministic: the same request yields the same
 * schedule, field for field, which a test asserts by serializing two runs.
 * ^function ^deterministic>}
 */
export function schedule(heat: Heat, inventory: Inventory, budget: Budget): ScheduleOutcome {
  if (heat.versions > CEILING_VERSIONS) {
    return {
      ok: false,
      issue: {
        code: "HS001",
        message:
          `heat '${heat.name}' asks for ${heat.versions} versions and the shipping ceiling is ` +
          `'${HEAT_SHIPPING_CEILING}' at ${CEILING_VERSIONS}; the separation receipt is pair-typed and cannot ` +
          `certify more arms until it is generalized`,
      },
    };
  }

  const bar = BAR_BY_HEAT[heat.name];
  const required = tiersRequired(bar);
  const missing = required.filter((tier) => !inventory.tiers.includes(tier));
  if (missing.length > 0) {
    return {
      ok: false,
      issue: {
        code: "HS002",
        message: `no provider serves the tier${missing.length > 1 ? "s" : ""} ${missing.join(", ")}`,
      },
    };
  }

  if (budget.maxRuntimeMs <= 0 || budget.maxTokens <= 0) {
    return { ok: false, issue: { code: "HS003", message: "budget allows no work at all" } };
  }

  const seeds = assignSeeds(heat.versions, inventory.providerIds);
  const caveats: string[] = [];

  // The pair-typed receipt. Two arms are native; a third is not, and the
  // reason is a live hazard in the verb rather than an abstraction.
  const certifiable = heat.versions <= 2;
  const pairs: (readonly [number, number])[] = [];
  for (let a = 0; a < heat.versions; a += 1) {
    for (let b = a + 1; b < heat.versions; b += 1) {
      if (certifiable || (a === 0 && b === 1)) pairs.push([a, b]);
    }
  }
  const separation: Separation = certifiable
    ? { certifiable: true, pairs }
    : {
        certifiable: false,
        pairs,
        reason:
          "the separation verb is pair-typed and maps any branch not ending in build-a to build-b, " +
          "so a third arm's record would be looked up under the second arm's directory; only the first " +
          "pair is certifiable until the receipt is generalized",
      };
  if (!certifiable) {
    caveats.push(
      `separation is certified for ${pairs.length} of the ${(heat.versions * (heat.versions - 1)) / 2} pairs at this heat`,
    );
  }

  if (inventory.providerIds.length < 2 && heat.versions > 1) {
    caveats.push(
      "one provider is plugged in, so the strongest divergence seed is unavailable and the versions differ by stance, order and opening only",
    );
  }
  if (!inventory.hasTests) {
    caveats.push("the task has no test suite, so behavioural distance is not applicable and divergence rests on the other two channels");
  }
  if (heat.versions === 1) {
    caveats.push("one version has no divergence to measure and no independent sibling to weigh it against");
  }

  const parallelism = Math.max(1, Math.min(heat.versions, parallelismCap(inventory.cores)));
  if (parallelism < heat.versions) {
    caveats.push(`${heat.versions} versions will run ${parallelism} at a time on ${inventory.cores} cores`);
  }

  const usesModelTier = bar.some((tier) => tier !== "t0-deterministic");

  return {
    ok: true,
    schedule: {
      heat,
      versions: heat.versions,
      seeds,
      predictedSeedFloor: minimumSeedDistance(seeds),
      spreadFloor: DEFAULT_FLOOR,
      bar,
      modelRuns: usesModelTier ? MODEL_VERDICT_MIN_RUNS : 1,
      rounds: ROUNDS_BY_HEAT[heat.name],
      envelope: {
        compute: {
          ability_level: TIER_ABILITY.judge,
          reasoning_level: TIER_ABILITY.judge,
          max_context_tokens: 200_000,
          max_parallelism: parallelism,
        },
        spend: {
          max_tokens: budget.maxTokens,
          max_cost_microusd: budget.maxCostMicroUsd,
          max_runtime_ms: budget.maxRuntimeMs,
        },
      },
      separation,
      caveats,
    },
  };
}
