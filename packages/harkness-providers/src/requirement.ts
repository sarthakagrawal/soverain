/**
 * {<What a tier asks for, said without naming anything anyone sells. This is
 * the whole tier-facing surface of the provider layer, and a vendor word here
 * would be the defect the protocol was built to prevent. ^module ^requirement>}
 *
 * {<A requirement is abstract on purpose: an ability rung, a posture toward
 * cost, the shape of reply the caller can use, and a default deadline. The
 * resolver turns that into a concrete model; nothing above the resolver ever
 * learns what it turned into. ^abstract ^one-table>}
 *
 * {<The ability rungs are the protocol's own `TIER_ABILITY`, which is the
 * delegation envelope's empty seam filled: a child may not exceed its parent.
 * ^reuse ^delegation ^source(harkness-protocol-tier)>}
 */
import { type Tier, TIERS, TIER_ABILITY } from "@soverain/harkness-protocol/tier";
import type { Transport } from "@soverain/harkness-protocol/move";

/** {<Cheapest wins for a reader; strongest wins for a writer. ^posture>}*/
export const COST_POSTURES = ["cheapest", "balanced", "strongest"] as const;
export type CostPosture = (typeof COST_POSTURES)[number];

export interface TierRequirement {
  /** {<The rung, from the protocol rather than from here. ^field>} */
  readonly ability: number;
  /** {<Which transport serves this tier best when a choice exists. ^field>} */
  readonly prefers: Transport;
  /** {<Whether the other transport is acceptable — always true, because heat must turn. ^field ^graceful>} */
  readonly acceptsEither: boolean;
  readonly posture: CostPosture;
  /** {<A referee returns a decision; a builder returns a tree. ^field>} */
  readonly reply: "structured" | "workspace-diff";
  readonly defaultTimeoutMs: number;
}

/**
 * {<One table, tier to requirement. A reader is cheap and structured, a writer
 * is expensive and leaves a diff, a decider is expensive and structured.
 * ^table ^tier-to-requirement>}
 */
export const TIER_REQUIREMENT: Readonly<Record<Tier, TierRequirement>> = Object.freeze({
  referee: Object.freeze({
    ability: TIER_ABILITY.referee,
    prefers: "chat" as const,
    acceptsEither: true,
    posture: "cheapest" as const,
    reply: "structured" as const,
    defaultTimeoutMs: 120_000,
  }),
  builder: Object.freeze({
    ability: TIER_ABILITY.builder,
    prefers: "workspace" as const,
    acceptsEither: true,
    posture: "strongest" as const,
    reply: "workspace-diff" as const,
    defaultTimeoutMs: 1_800_000,
  }),
  judge: Object.freeze({
    ability: TIER_ABILITY.judge,
    prefers: "chat" as const,
    acceptsEither: true,
    posture: "strongest" as const,
    reply: "structured" as const,
    defaultTimeoutMs: 900_000,
  }),
});

export function requirementFor(tier: Tier): TierRequirement {
  const found = TIER_REQUIREMENT[tier];
  return found;
}

/** {<A tier string off the wire, narrowed once so nothing below guesses. ^function ^narrowing>} */
export function asTier(value: string): Tier | null {
  return (TIERS as readonly string[]).includes(value) ? (value as Tier) : null;
}
