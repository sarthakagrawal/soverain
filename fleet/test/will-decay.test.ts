import { describe, expect, test } from "bun:test";
import { rational } from "../src/will/rational.ts";
import { weakestTouchWeight } from "../src/will/decay.ts";

// will-rename-proposal.rn §8 -- the r-cubed fix. WEAKEST_TOUCH_WEIGHT was a
// literal 1/8, a second knob independent of the decay rate r. It is now
// r^3, numerically identical at the default r=1/2, but a real function of
// the ONE tunable parameter (ADR-0027 §3, principles/will.rn §5).
describe("weakestTouchWeight (ADR-0036, derived per will-rename-proposal.rn §8)", () => {
  test("equals the old literal 1/8 at the default decay rate r=1/2", () => {
    const w = weakestTouchWeight(rational(1, 2));
    expect(w.numerator).toBe("1");
    expect(w.denominator).toBe("8");
  });

  test("is NOT a fixed constant -- it tracks r when r is tuned away from default", () => {
    const w = weakestTouchWeight(rational(1, 3));
    expect(w.numerator).toBe("1");
    expect(w.denominator).toBe("27");
  });

  test("is zero when the decay rate is zero (nothing survives a tide with no carry at all)", () => {
    const w = weakestTouchWeight(rational(0));
    expect(w.numerator).toBe("0");
  });

  test("is one when the decay rate is one (no decay -> a like weighs as much as it ever will)", () => {
    const w = weakestTouchWeight(rational(1));
    expect(w.numerator).toBe("1");
    expect(w.denominator).toBe("1");
  });
});
