import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { GoodwillEvaluationInput } from "../src/goodwill/evaluator.ts";
import { rational } from "../src/goodwill/rational.ts";
import { evaluateGoodwillWeightGrid } from "../src/goodwill/sensitivity.ts";

const fixture = JSON.parse(readFileSync(join(import.meta.dir, "../examples/goodwill/evaluation.json"), "utf8")) as GoodwillEvaluationInput;

describe("Goodwill policy-weight sensitivity", () => {
  test("records exact decision breakpoints and the 90 percent stability gate", () => {
    const { policy, ...input } = fixture;
    const grid = Array.from({ length: 10 }, (_, index) => ({ label: `weight-${String(index + 1)}`, policy: { ...policy, signalWeights: { ...policy.signalWeights, "realized-net-revenue": rational(index === 0 ? 2 : 3), "qualified-usage": rational(1) } } }));
    const sweep = evaluateGoodwillWeightGrid(input, grid, rational(20));
    expect(sweep.results[0]!.disposition).toBe("hold"); expect(sweep.results[1]!.disposition).toBe("recommend-pass");
    expect(sweep.breakpoints).toEqual(["weight-1->weight-2"]); expect(sweep.agreementPpm).toBe(900_000); expect(sweep.stable).toBeTrue();
  });

  test("rejects any grid point where usage is weighted as highly as money", () => {
    const { policy, ...input } = fixture;
    expect(() => evaluateGoodwillWeightGrid(input, [{ label: "invalid", policy: { ...policy, signalWeights: { ...policy.signalWeights, "realized-net-revenue": rational(1), "qualified-usage": rational(1) } } }], rational(1))).toThrow("realized-net-revenue > qualified-usage");
  });
});
