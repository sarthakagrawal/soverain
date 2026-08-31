/**
 * decay.ts -- weights derived from the economy's one tunable parameter.
 *
 * ADR-0027 fixes the decay rate r as the ONE system-tunable value; every
 * other weight in this engine must be DERIVED from r, never a second
 * literal (principles/will.rn §5, will-rename-proposal.rn §8). This module
 * exists so tide.ts and attention.ts can both depend on the derivation
 * without importing each other.
 */
import { multiply, type Rational } from "./rational.ts";

/**
 * ADR-0036's weakest revealed-preference weight -- what a like writes, and
 * (per the attention-pool amendment, will-rename-proposal.rn §8) what one
 * attention event weighs before its pool is divided at tide time. r^3: a
 * like or a view is worth what a substantive engagement three tides ago is
 * worth, riding the same decay clock as everything else. Numerically
 * identical to the old literal 1/8 at the default r = 1/2 -- it stops
 * being a second knob the moment r is tuned away from that default.
 */
export function weakestTouchWeight(decayRate: Rational): Rational {
  return multiply(multiply(decayRate, decayRate), decayRate);
}
