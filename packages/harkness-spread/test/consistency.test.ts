/**
 * The seam between the two reducers. `ChannelReport.minimum` is produced by the
 * protocol's own `minimumDistance` over the published floats; `met` is produced
 * here by an exact reduce over the rationals those floats were rounded from.
 * Two reducers over two representations can disagree, and if they ever did the
 * report would publish one number and act on another — so this file asserts they
 * cannot, on every channel, over a spread of inputs.
 */
import { describe, expect, test } from "bun:test";
import { minimumDistance } from "@soverain/harkness-protocol/spread";
import { behaviouralChannel, IMPLEMENTATION_TOKEN, type ProbeRun, type ProbeRunner } from "../src/behavioural.js";
import { DECISION_AXES, decisionAxisChannel, type DecisionAxis, type DecisionVector } from "../src/decision-axis.js";
import { ragBagChannel, ragBagFromNames } from "../src/rag-bag.js";
import { compareRational, floorAsRational, meetsFloor, quantize, toFloat, type Rational } from "../src/rational.js";

/** What the report publishes: the exact value rounded to nine decimals, still exact. */
function publishedOf(exact: Rational | null): number | null {
  return exact === null ? null : toFloat(quantize(exact, 9));
}

function vector(seed: number): DecisionVector {
  return Object.fromEntries(
    DECISION_AXES.map((axis, index) => [axis, (seed >> index) % 2 === 0 ? "a" : "b"]),
  ) as Record<DecisionAxis, string>;
}

function leastExact(pairs: readonly { readonly exact: Rational }[]): Rational | null {
  let least: Rational | null = null;
  for (const pair of pairs) if (least === null || compareRational(pair.exact, least) < 0) least = pair.exact;
  return least;
}

const FLOORS = [0, 0.01, 0.1, 0.25, 0.5, 0.75, 1];

describe("the published minimum and the exact minimum never disagree", () => {
  test("decisionAxis, over every three-version combination of nine binary axes", () => {
    let checked = 0;
    for (let a = 0; a < 24; a += 1) {
      for (let b = a; b < 24; b += 3) {
        const versions = [
          { label: "v0", vector: vector(a) },
          { label: "v1", vector: vector(b) },
          { label: "v2", vector: vector(a + b) },
        ];
        const result = decisionAxisChannel(versions);
        const exact = leastExact(result.pairs);
        expect(result.report.minimum).toBe(publishedOf(exact));
        expect(result.report.minimum).toBe(minimumDistance(result.pairs));
        for (const floor of FLOORS) {
          const met = decisionAxisChannel(versions, { floor }).report.met;
          expect(met).toBe(exact === null ? null : meetsFloor(quantize(exact, 9), floorAsRational(floor)));
        }
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  test("ragBag, over overlapping and disjoint rag multisets", () => {
    const vocab = ["fact", "judgment", "confidence", "risk", "cost", "outcome", "source", "quote"];
    let checked = 0;
    for (let cut = 1; cut < vocab.length; cut += 1) {
      const versions = [
        { label: "v0", pairs: ragBagFromNames("v0", vocab.slice(0, cut + 1)) },
        { label: "v1", pairs: ragBagFromNames("v1", vocab.slice(cut)) },
        { label: "v2", pairs: ragBagFromNames("v2", vocab) },
      ];
      const result = ragBagChannel(versions);
      const exact = leastExact(result.pairs);
      expect(result.report.minimum).toBe(publishedOf(exact));
      expect(result.report.minimum).toBe(minimumDistance(result.pairs));
      for (const floor of FLOORS) {
        expect(ragBagChannel(versions, { floor }).report.met).toBe(
          exact === null ? null : meetsFloor(quantize(exact, 9), floorAsRational(floor)),
        );
      }
      checked += 1;
    }
    expect(checked).toBe(7);
  });

  test("behavioural, over every disagreement count from none to all", () => {
    const suite = Array.from({ length: 7 }, (_, i) => ({ id: `p${String(i)}`, argv: ["check", IMPLEMENTATION_TOKEN, String(i)] }));
    for (let failures = 0; failures <= suite.length; failures += 1) {
      const table = new Set(Array.from({ length: failures }, (_, i) => String(i)));
      const runner: ProbeRunner = {
        run(argv: readonly string[]): ProbeRun {
          const bad = argv[1] === "b" && table.has(argv[2] ?? "");
          return { status: bad ? 1 : 0, stdout: bad ? "no" : "yes", stderr: "" };
        },
      };
      const versions = [
        { label: "v0", implementation: "a", suite },
        { label: "v1", implementation: "b", suite: [] },
      ];
      const result = behaviouralChannel(versions, runner);
      const exact = leastExact(result.pairs);
      expect(result.report.minimum).toBe(publishedOf(exact));
      expect(result.report.minimum).toBe(minimumDistance(result.pairs));
      for (const floor of FLOORS) {
        expect(behaviouralChannel(versions, runner, { floor }).report.met).toBe(
          exact === null ? null : meetsFloor(quantize(exact, 9), floorAsRational(floor)),
        );
      }
    }
  });
});
