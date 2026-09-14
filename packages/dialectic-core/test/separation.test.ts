import { describe, expect, test } from "bun:test";

import { renderReceipt, type SeparationReceipt } from "../src/separation.js";
import { countUnits } from "../src/units.js";

/**
 * {<A receipt the program writes for itself is held to the law it certifies:
 * every prose sequence of renderReceipt's output counts fifteen units or fewer.
 * Six landed receipts carried a 25-unit sequence before this test existed,
 * because no check read what the checker wrote. ^invariant ^self-application>}
 */
function fakeReceipt(ok: boolean): SeparationReceipt {
  return {
    schema: "soverain/separation-receipt@1",
    run: "soul-test",
    base: "abc1234",
    branches: ["dd/soul-test-build-a", "dd/soul-test-build-b"],
    worktrees: ["/w/a", "/w/b"],
    distinctWorktrees: true,
    distinctBranches: true,
    baseIsAncestor: [true, true],
    touchedA: ["x", "y", "z"],
    touchedB: ["p", "q"],
    intersectionOutsideShared: ok ? [] : ["souls/test/SOUL.rn"],
    intersectionInsideShared: [],
    groundingA: { principal: "a", policyDigest: "1" },
    groundingB: { principal: "b", policyDigest: "2" },
    distinctPrincipals: true,
    distinctPolicies: true,
    enforcement: "advisory",
    ok,
    reasons: ok ? [] : ["both builds touched souls/test/SOUL.rn, a path outside the shared directories"],
  } as unknown as SeparationReceipt;
}

describe("renderReceipt obeys the fifteen-unit law", () => {
  for (const ok of [true, false]) {
    test(`prose sequences count fifteen or fewer (ok=${ok})`, () => {
      const out = countUnits(renderReceipt(fakeReceipt(ok)), "receipt.rn");
      if ("error" in out) throw new Error(String(out.error));
      const prose = out.counts.filter((c) => !c.isRecord);
      expect(prose.length).toBeGreaterThan(0);
      for (const c of prose) expect(c.total).toBeLessThanOrEqual(15);
    });
  }
});
