import { describe, expect, test } from "bun:test";
import { DEFAULT_FLOOR } from "@soverain/harkness-protocol/spread";
import {
  DECISION_AXES,
  DECISION_WEIGHTS,
  decisionAxisChannel,
  decisionAxisIdentity,
  decisionDistanceExact,
  textualJaccardDistance,
  type DecisionAxis,
  type DecisionVector,
  type VersionDecisionVector,
} from "../src/decision-axis.js";
import { quantize, rational, toFloat } from "../src/rational.js";

/** The value the channel publishes: the exact ratio, quantized to nine decimals. */
function published(numerator: number, denominator: number): number {
  return toFloat(quantize(rational(numerator, denominator), 9));
}

function vector(over: Partial<Record<DecisionAxis, string>> = {}): DecisionVector {
  const base = Object.fromEntries(DECISION_AXES.map((axis) => [axis, "same"])) as Record<DecisionAxis, string>;
  return { ...base, ...over };
}

function version(label: string, over: Partial<Record<DecisionAxis, string>> = {}): VersionDecisionVector {
  return { label, vector: vector(over) };
}

const TOTAL_WEIGHT = DECISION_AXES.reduce((sum, axis) => sum + DECISION_WEIGHTS[axis], 0);

describe("the port is faithful to the archive", () => {
  test("nine axes in the archive's order", () => {
    expect([...DECISION_AXES]).toEqual([
      "scope",
      "authority",
      "architecture",
      "privacy",
      "data",
      "cost",
      "risk",
      "workflow",
      "outcome",
    ]);
  });

  test("the archive's weights, byte for byte", () => {
    expect(DECISION_WEIGHTS).toEqual({
      scope: 3,
      authority: 5,
      architecture: 3,
      privacy: 5,
      data: 3,
      cost: 2,
      risk: 5,
      workflow: 2,
      outcome: 3,
    });
    expect(TOTAL_WEIGHT).toBe(31);
  });

  test("identical vectors are zero apart and disjoint ones are one apart", () => {
    expect(decisionDistanceExact(vector(), vector()).distance).toEqual(rational(0));
    const other = Object.fromEntries(DECISION_AXES.map((axis) => [axis, "other"])) as DecisionVector;
    expect(decisionDistanceExact(vector(), other).distance).toEqual(rational(1));
  });

  test("one axis of weight five is five thirty-firsts", () => {
    const { distance, disagreeing } = decisionDistanceExact(vector(), vector({ privacy: "different" }));
    expect(distance).toEqual(rational(5, 31));
    expect([...disagreeing]).toEqual(["privacy"]);
  });

  test("comparison trims and lowercases, as the archive did", () => {
    expect(decisionDistanceExact(vector({ scope: " Wide " }), vector({ scope: "wide" })).distance).toEqual(rational(0));
  });
});

describe("the channel reports the minimum over pairs with a per-axis table", () => {
  test("three versions give three pairs and the minimum is the headline", () => {
    const result = decisionAxisChannel([
      version("v0"),
      version("v1", { privacy: "b", risk: "b" }),
      version("v2", { privacy: "b", risk: "b", cost: "b" }),
    ]);
    expect(result.pairs.length).toBe(3);
    // v1 vs v2 differ only on cost (weight 2): 2/31 is the binding constraint.
    expect(result.report.minimum).toBe(published(2, 31));
    expect(result.report.availability).toBe("computed");
    expect(result.report.met).toBe(false);
  });

  test("the per-axis table attributes every unit to a named axis", () => {
    const result = decisionAxisChannel([version("v0"), version("v1", { authority: "b" })]);
    const authority = result.axisTable.find((row) => row.axis === "authority");
    expect(authority).toEqual({ axis: "authority", weight: 5, pairsDisagreeing: 1, pairsCompared: 1 });
    expect(result.axisTable.filter((row) => row.pairsDisagreeing > 0).length).toBe(1);
    expect([...result.unanimousAxes]).toEqual(DECISION_AXES.filter((axis) => axis !== "authority"));
  });

  test("every pair carries witnesses a reader who is not the author can point at", () => {
    const result = decisionAxisChannel([version("v0", { risk: "low" }), version("v1", { risk: "high" })]);
    for (const pair of result.pairs) expect(pair.witnesses.length).toBeGreaterThan(0);
    const witnesses = result.pairs[0]!.witnesses.join("\n");
    expect(witnesses).toContain("axis risk (weight 5)");
    expect(witnesses).toContain('v0="low"');
    expect(witnesses).toContain('v1="high"');
    expect(witnesses).toContain("basis: 9 axes, total weight 31");
  });

  test("a zero distance still carries a witness saying what was compared", () => {
    const result = decisionAxisChannel([version("v0"), version("v1")]);
    expect(result.pairs[0]!.witnesses.join("\n")).toContain("no axis disagreed");
    expect(result.report.met).toBe(false);
  });

  test("the exact value, not the float, decides the floor", () => {
    // 3/31 is 0.0967..., under the floor; 4/31 is 0.129, over it.
    const under = decisionAxisChannel([version("v0"), version("v1", { scope: "b" })]);
    expect(under.report.met).toBe(false);
    const over = decisionAxisChannel([version("v0"), version("v1", { scope: "b", cost: "b" })]);
    expect(over.pairs[0]!.exact).toEqual(rational(5, 31));
    expect(over.report.met).toBe(true);
  });

  test("a pair distance exactly at a floor of 5/31 is met, and just under is not", () => {
    const atFloor = decisionAxisChannel([version("v0"), version("v1", { privacy: "b" })], { floor: 5 / 31 });
    expect(atFloor.report.met).toBe(true);
    const underFloor = decisionAxisChannel([version("v0"), version("v1", { architecture: "b" })], { floor: 5 / 31 });
    expect(underFloor.report.met).toBe(false);
  });
});

describe("absence is never satisfaction", () => {
  test("one version has no pairs, so the minimum is null and met is null", () => {
    const result = decisionAxisChannel([version("v0")]);
    expect(result.pairs).toEqual([]);
    expect(result.report.minimum).toBeNull();
    expect(result.report.met).toBeNull();
    expect(result.unanimousAxes).toEqual([]);
  });

  test("no versions at all is null, not a vacuous pass", () => {
    const result = decisionAxisChannel([]);
    expect(result.report.minimum).toBeNull();
    expect(result.report.met).toBeNull();
  });

  test("a version with no decision vector is uncomputable and false, never skipped", () => {
    const result = decisionAxisChannel([version("v0"), { label: "v1", vector: null }]);
    expect(result.report.availability).toBe("uncomputable");
    expect(result.report.met).toBe(false);
    expect(result.report.note).toContain("no decision vector for v1");
  });
});

describe("the jaccard distance ranks nothing", () => {
  test("it is ported and it works", () => {
    expect(textualJaccardDistance("alpha beta", "alpha beta")).toBe(0);
    expect(textualJaccardDistance("alpha", "beta")).toBe(1);
    expect(textualJaccardDistance("", "")).toBe(0);
  });

  test("prose cannot move the channel: identical coordinates measure zero however differently they are written", () => {
    const a: VersionDecisionVector = { label: "prose-a", vector: vector({ outcome: "ship it" }) };
    const b: VersionDecisionVector = { label: "prose-b", vector: vector({ outcome: "ship it" }) };
    expect(textualJaccardDistance("a wholly different rendering of the same call", "ship it")).toBeGreaterThan(0.9);
    expect(decisionAxisChannel([a, b]).report.minimum).toBe(0);
  });

  test("the module's own source never lets jaccard into a distance", () => {
    const source = Bun.file(new URL("../src/decision-axis.ts", import.meta.url));
    return source.text().then((text) => {
      const body = text.slice(text.indexOf("export function decisionAxisChannel"));
      expect(body).not.toContain("textualJaccardDistance");
      expect(text).toContain("ranks NOTHING");
    });
  });
});

describe("the method identity is stamped and contestable", () => {
  test("it names the channel and its version and digests the axis set", () => {
    const identity = decisionAxisIdentity();
    expect(identity.channel).toBe("decisionAxis");
    expect(identity.version).toBe("decisionAxis/1");
    expect(identity.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(decisionAxisChannel([version("v0"), version("v1")]).report.method).toEqual(identity);
  });

  test("the digest is pinned, so changing an axis or a weight cannot pass unnoticed", () => {
    expect(decisionAxisIdentity().digest).toBe(
      "942990734f312536ecf02676b5a3b4b9dd4ac3163d82214ff85e052d4005fed2",
    );
  });
});

// R1: the mutation guard. Replace the metric with a constant, with the mean,
// with the maximum, or with its own inverse, and this suite must go red.
describe("mutation guard: decisionAxis", () => {
  const versions = [version("v0"), version("v1", { privacy: "b", risk: "b" }), version("v2", { privacy: "b", risk: "b", cost: "b" })];

  test("not a constant — different inputs give different numbers", () => {
    const near = decisionAxisChannel([version("v0"), version("v1", { cost: "b" })]).report.minimum;
    const far = decisionAxisChannel([version("v0"), version("v1", { privacy: "b", risk: "b" })]).report.minimum;
    expect(near).not.toBe(far);
    expect(near).toBe(published(2, 31));
    expect(far).toBe(published(10, 31));
  });

  test("not the mean — a mean over these pairs clears the floor and the minimum does not", () => {
    const result = decisionAxisChannel(versions);
    const mean = result.pairs.reduce((sum, pair) => sum + pair.distance, 0) / result.pairs.length;
    expect(mean).toBeGreaterThan(DEFAULT_FLOOR);
    expect(result.report.minimum!).toBeLessThan(DEFAULT_FLOOR);
    expect(result.report.met).toBe(false);
  });

  test("not the maximum — the headline is the least of the pairs", () => {
    const result = decisionAxisChannel(versions);
    const distances = result.pairs.map((pair) => pair.distance);
    const highest = distances.reduce((best, d) => (d > best ? d : best), distances[0]!);
    expect(result.report.minimum).not.toBe(highest);
    expect(result.report.minimum).toBe(distances.reduce((best, d) => (d < best ? d : best), distances[0]!));
  });

  test("not sign-inverted — more agreement is a smaller number", () => {
    const identical = decisionAxisChannel([version("v0"), version("v1")]).report.minimum;
    const oneAxis = decisionAxisChannel([version("v0"), version("v1", { cost: "b" })]).report.minimum;
    const everyAxis = decisionAxisChannel([
      version("v0"),
      { label: "v1", vector: Object.fromEntries(DECISION_AXES.map((axis) => [axis, "other"])) as DecisionVector },
    ]).report.minimum;
    expect(identical).toBe(0);
    expect(everyAxis).toBe(1);
    expect(oneAxis!).toBeGreaterThan(identical!);
    expect(oneAxis!).toBeLessThan(everyAxis!);
  });

  test("not weight-blind — a weight-five axis moves the number further than a weight-two axis", () => {
    const heavy = decisionAxisChannel([version("v0"), version("v1", { risk: "b" })]).report.minimum;
    const light = decisionAxisChannel([version("v0"), version("v1", { cost: "b" })]).report.minimum;
    expect(heavy!).toBeGreaterThan(light!);
    expect(heavy).toBe(published(5, 31));
    expect(light).toBe(published(2, 31));
  });
});

describe("a floor can be stated exactly, because 5/31 is not a float", () => {
  test("the exact floor decides the boundary the caller's way", () => {
    const fiveOfThirtyOne = rational(5, 31);
    const atFloor = decisionAxisChannel([version("v0"), version("v1", { privacy: "b" })], {
      floor: toFloat(fiveOfThirtyOne),
      floorExact: fiveOfThirtyOne,
    });
    expect(atFloor.report.met).toBe(true);
    expect(atFloor.report.floor).toBe(toFloat(fiveOfThirtyOne));
    const justUnder = decisionAxisChannel([version("v0"), version("v1", { architecture: "b" })], {
      floor: toFloat(fiveOfThirtyOne),
      floorExact: fiveOfThirtyOne,
    });
    expect(justUnder.report.met).toBe(false);
  });
});
