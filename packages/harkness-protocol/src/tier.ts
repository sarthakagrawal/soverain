/**
 * {<A tier is what a move asks for instead of naming a model. No vendor name,
 * no model identifier and no reasoning-effort string appears anywhere in this
 * protocol; a provider resolves a tier to whatever it has. ^module ^tier>}
 *
 * {<The reason is a defect found in the engine this product is built from: the
 * model name there is part of a role's self-description AND of the record
 * schema a reviewer checks, so changing provider invalidates records. A tier
 * cannot rot that way. ^rationale ^fact ^source(survey-dialectical-development)>}
 */
import { type } from "arktype";

/** {<Coarsest first, cheapest first. ^tier ^ladder>} */
export const TIERS = ["referee", "builder", "judge"] as const;

export type Tier = (typeof TIERS)[number];

export const TierWire = type("'referee' | 'builder' | 'judge'");

/**
 * {<Ability levels for the delegation envelope already in this repository,
 * which types compute.ability_level and reasoning_level as bare integers and
 * never resolves them to a model. This table is that empty seam filled.
 * ^tier ^delegation ^reuse>}
 */
export const TIER_ABILITY: Readonly<Record<Tier, number>> = Object.freeze({
  referee: 1,
  builder: 3,
  judge: 4,
});

/**
 * {<A referee reads exit codes and diagnostics and escalates with a summary,
 * never raw output; a local model at near-zero marginal cost is its natural
 * home. A builder produces artifacts. A judge decides what no check can.
 * ^tier ^what-each-is-for>}
 */
export const TIER_PURPOSE: Readonly<Record<Tier, string>> = Object.freeze({
  referee: "classify a deterministic result as pass, fail or abstain and escalate on failure",
  builder: "produce an artifact in a workspace",
  judge: "decide what no deterministic check can decide",
});

/** {<A tier a delegated child may not exceed, mirroring the envelope's own rule. ^function ^narrowing>} */
export function tierWithin(parent: Tier, child: Tier): boolean {
  return TIER_ABILITY[child] <= TIER_ABILITY[parent];
}
