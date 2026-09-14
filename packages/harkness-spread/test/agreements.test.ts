import { describe, expect, test } from "bun:test";
import { agreementsFor } from "../src/agreements.js";
import { behaviouralChannel, IMPLEMENTATION_TOKEN, type ProbeRun, type ProbeRunner } from "../src/behavioural.js";
import { DECISION_AXES, decisionAxisChannel, type DecisionAxis, type DecisionVector } from "../src/decision-axis.js";
import { ragBagChannel, ragBagFromNames } from "../src/rag-bag.js";

function vector(over: Partial<Record<DecisionAxis, string>> = {}): DecisionVector {
  const base = Object.fromEntries(DECISION_AXES.map((axis) => [axis, "agreed"])) as Record<DecisionAxis, string>;
  return { ...base, ...over };
}

const allPass: ProbeRunner = {
  run(): ProbeRun {
    return { status: 0, stdout: "same", stderr: "" };
  },
};

describe("agreement is scored, because no verb in the engine scored it", () => {
  test("an axis every version chose the same coordinate on is reported with the coordinate", () => {
    const versions = [
      { label: "v0", vector: vector({ risk: "low" }) },
      { label: "v1", vector: vector({ risk: "high" }) },
    ];
    const decisionAxis = decisionAxisChannel(versions);
    const lines = agreementsFor({ versions, decisionAxis, decisionVectors: versions });
    expect(lines.some((line) => line.includes('decisionAxis: every version chose the same coordinate on scope — "agreed"'))).toBe(true);
    expect(lines.some((line) => line.includes("on risk"))).toBe(false);
  });

  test("a probe every version behaved identically on is reported as judgment not owed", () => {
    const versions = [
      { label: "v0", implementation: "a", suite: [{ id: "p", argv: ["check", IMPLEMENTATION_TOKEN] }] },
      { label: "v1", implementation: "b", suite: [] },
    ];
    const behavioural = behaviouralChannel(versions, allPass);
    const lines = agreementsFor({ versions, behavioural });
    expect(lines).toEqual(["behavioural: every version behaved identically on probe suite:v0/p — no judgment is owed here"]);
  });

  test("a rag every version carries is reported, and called weak evidence", () => {
    const versions = [
      { label: "v0", pairs: ragBagFromNames("v0", ["fact", "judgment"]) },
      { label: "v1", pairs: ragBagFromNames("v1", ["fact", "risk"]) },
    ];
    const ragBag = ragBagChannel(versions);
    const lines = agreementsFor({ versions, ragBag });
    expect(lines).toEqual(["ragBag: every version carries ^fact — weak evidence, since the annotation vocabulary is shared"]);
  });

  test("the order is strongest first: behavioural, then decisionAxis, then ragBag", () => {
    const labelled = [{ label: "v0" }, { label: "v1" }];
    const decisionVectors = [
      { label: "v0", vector: vector({ risk: "low" }) },
      { label: "v1", vector: vector({ risk: "high" }) },
    ];
    const lines = agreementsFor({
      versions: labelled,
      decisionAxis: decisionAxisChannel(decisionVectors),
      decisionVectors,
      ragBag: ragBagChannel([
        { label: "v0", pairs: ragBagFromNames("v0", ["fact"]) },
        { label: "v1", pairs: ragBagFromNames("v1", ["fact", "risk"]) },
      ]),
      behavioural: behaviouralChannel(
        [
          { label: "v0", implementation: "a", suite: [{ id: "p", argv: ["check", IMPLEMENTATION_TOKEN] }] },
          { label: "v1", implementation: "b", suite: [] },
        ],
        allPass,
      ),
    });
    const channels = lines.map((line) => line.slice(0, line.indexOf(":")));
    expect(channels[0]).toBe("behavioural");
    expect(channels.indexOf("decisionAxis")).toBeGreaterThan(channels.indexOf("behavioural"));
    expect(channels.lastIndexOf("ragBag")).toBe(channels.length - 1);
  });
});

describe("agreement across a wall requires a wall", () => {
  test("one version agrees with nobody", () => {
    const versions = [{ label: "v0", vector: vector() }];
    expect(agreementsFor({ versions, decisionAxis: decisionAxisChannel(versions), decisionVectors: versions })).toEqual([]);
  });

  test("no versions at all agree with nobody", () => {
    expect(agreementsFor({ versions: [] })).toEqual([]);
  });

  test("an uncomputable channel contributes no agreement, so a failed check cannot look like consensus", () => {
    const versions = [
      { label: "v0", vector: vector() },
      { label: "v1", vector: null },
    ];
    const decisionAxis = decisionAxisChannel(versions);
    expect(decisionAxis.report.availability).toBe("uncomputable");
    expect(agreementsFor({ versions, decisionAxis, decisionVectors: versions })).toEqual([]);
  });

  test("a notApplicable channel contributes no agreement either", () => {
    const versions = [
      { label: "v0", pairs: null },
      { label: "v1", pairs: null },
    ];
    const ragBag = ragBagChannel(versions);
    expect(ragBag.report.availability).toBe("notApplicable");
    expect(agreementsFor({ versions, ragBag })).toEqual([]);
  });

  test("no channels given is no agreements, never a claim of consensus", () => {
    expect(agreementsFor({ versions: [{ label: "v0" }, { label: "v1" }] })).toEqual([]);
  });
});

describe("a long agreement list is capped", () => {
  test("it says how many it did not list", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      id: `p${String(i)}`,
      argv: ["check", IMPLEMENTATION_TOKEN, String(i)],
    }));
    const versions = [
      { label: "v0", implementation: "a", suite: many },
      { label: "v1", implementation: "b", suite: [] },
    ];
    const lines = agreementsFor({ versions, behavioural: behaviouralChannel(versions, allPass) });
    expect(lines.length).toBe(25);
    expect(lines[24]).toContain("and 16 further agreeing probes not listed");
  });
});
