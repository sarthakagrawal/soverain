import { describe, expect, test } from "bun:test";
import { CHANNELS, DEFAULT_FLOOR, MethodIdentityWire, PairDistanceWire } from "@soverain/harkness-protocol/spread";
import { IMPLEMENTATION_TOKEN, type ProbeRun, type ProbeRunner } from "../src/behavioural.js";
import { DECISION_AXES, type DecisionAxis, type DecisionVector } from "../src/decision-axis.js";
import { ragBagFromNames } from "../src/rag-bag.js";
import { buildSpreadReport, type SpreadVersion } from "../src/report.js";

function vector(over: Partial<Record<DecisionAxis, string>> = {}): DecisionVector {
  const base = Object.fromEntries(DECISION_AXES.map((axis) => [axis, "agreed"])) as Record<DecisionAxis, string>;
  return { ...base, ...over };
}

function scripted(table: Readonly<Record<string, string>>): ProbeRunner {
  return {
    run(argv: readonly string[]): ProbeRun {
      const answer = table[`${argv[1] ?? ""}|${argv[2] ?? ""}`] ?? "ok";
      return { status: answer === "fail" ? 1 : 0, stdout: answer, stderr: "" };
    },
  };
}

function version(label: string, over: Partial<SpreadVersion> = {}): SpreadVersion {
  return {
    label,
    decisionVector: vector(),
    ragPairs: ragBagFromNames(label, ["fact", "judgment"]),
    implementation: label,
    suite: [{ id: "p", argv: ["check", IMPLEMENTATION_TOKEN, label] }],
    ...over,
  };
}

const DIVERGENT: readonly SpreadVersion[] = [
  version("v0", {
    decisionVector: vector({ authority: "operator", privacy: "local", risk: "low" }),
    ragPairs: ragBagFromNames("v0", ["fact", "judgment", "confidence"]),
    suite: [{ id: "p", argv: ["check", IMPLEMENTATION_TOKEN, "x"] }],
  }),
  version("v1", {
    decisionVector: vector({ authority: "agent", privacy: "remote", risk: "high" }),
    ragPairs: ragBagFromNames("v1", ["risk", "cost", "outcome", "workflow"]),
    suite: [{ id: "q", argv: ["check", IMPLEMENTATION_TOKEN, "y"] }],
  }),
];

describe("the report is a vector of three channels, never one fused number", () => {
  test("all three channels are present and stamped with distinct methods", () => {
    const { report } = buildSpreadReport({ runId: "r1", versions: DIVERGENT, runner: scripted({ "v1|x": "fail", "v1|y": "fail" }) });
    expect(Object.keys(report.channels).sort()).toEqual([...CHANNELS].sort());
    const digests = CHANNELS.map((channel) => report.channels[channel].method.digest);
    expect(new Set(digests).size).toBe(3);
    for (const channel of CHANNELS) {
      expect(report.channels[channel].method.channel).toBe(channel);
      expect(MethodIdentityWire(report.channels[channel].method)).toEqual(report.channels[channel].method);
    }
  });

  test("there is no fused score anywhere on the report", () => {
    const { report } = buildSpreadReport({ runId: "r1", versions: DIVERGENT, runner: scripted({}) });
    expect(Object.keys(report).sort()).toEqual(["agreements", "channels", "met", "runId", "versions"]);
    expect(report.runId).toBe("r1");
    expect(report.versions).toBe(2);
  });

  test("every pair distance validates against the protocol's own wire schema", () => {
    const { report } = buildSpreadReport({ runId: "r1", versions: DIVERGENT, runner: scripted({ "v1|x": "fail" }) });
    for (const channel of CHANNELS) {
      for (const pair of report.channels[channel].pairs) {
        expect(PairDistanceWire(pair)).toMatchObject({ a: pair.a, b: pair.b, distance: pair.distance });
        expect(pair.witnesses.length).toBeGreaterThan(0);
      }
    }
  });

  test("three diverging versions clear the floor on all three channels", () => {
    const { report } = buildSpreadReport({
      runId: "r1",
      versions: DIVERGENT,
      runner: scripted({ "v1|x": "fail", "v1|y": "fail" }),
    });
    expect(report.channels.decisionAxis.met).toBe(true);
    expect(report.channels.ragBag.met).toBe(true);
    expect(report.channels.behavioural.met).toBe(true);
    expect(report.met).toBe(true);
  });

  test("one channel under the floor sinks the run, and the others still report their numbers", () => {
    const { report } = buildSpreadReport({ runId: "r1", versions: DIVERGENT, runner: scripted({}) });
    expect(report.channels.behavioural.minimum).toBe(0);
    expect(report.channels.behavioural.met).toBe(false);
    expect(report.channels.decisionAxis.met).toBe(true);
    expect(report.met).toBe(false);
  });

  test("the floor defaults to the protocol's and is carried on every channel", () => {
    const { report } = buildSpreadReport({ runId: "r1", versions: DIVERGENT, runner: scripted({}) });
    for (const channel of CHANNELS) expect(report.channels[channel].floor).toBe(DEFAULT_FLOOR);
    const raised = buildSpreadReport({ runId: "r1", versions: DIVERGENT, runner: scripted({}), floor: 0.5 });
    for (const channel of CHANNELS) expect(raised.report.channels[channel].floor).toBe(0.5);
  });

  test("agreements are produced beside divergence", () => {
    const { report } = buildSpreadReport({ runId: "r1", versions: DIVERGENT, runner: scripted({}) });
    expect(report.agreements.length).toBeGreaterThan(0);
    expect(report.agreements.some((line) => line.startsWith("behavioural:"))).toBe(true);
    expect(report.agreements.some((line) => line.startsWith("decisionAxis:"))).toBe(true);
  });
});

describe("declining to run the probes you have is uncomputable, not notApplicable", () => {
  test("no runner with suites present is uncomputable and false", () => {
    const { report } = buildSpreadReport({ runId: "r1", versions: DIVERGENT });
    expect(report.channels.behavioural.availability).toBe("uncomputable");
    expect(report.channels.behavioural.met).toBe(false);
    expect(report.channels.behavioural.note).toContain("no runner was supplied");
    expect(report.met).toBe(false);
  });

  test("no runner and no suites and no battery is notApplicable and null", () => {
    const versions = DIVERGENT.map((v) => ({ ...v, suite: [] }));
    const { report } = buildSpreadReport({ runId: "r1", versions });
    expect(report.channels.behavioural.availability).toBe("notApplicable");
    expect(report.channels.behavioural.met).toBeNull();
    expect(report.met).toBe(true);
  });

  test("no runner but a battery given is still uncomputable", () => {
    const versions = DIVERGENT.map((v) => ({ ...v, suite: [] }));
    const { report } = buildSpreadReport({
      runId: "r1",
      versions,
      battery: [{ id: "shared", argv: ["check", IMPLEMENTATION_TOKEN, "shared"] }],
    });
    expect(report.channels.behavioural.availability).toBe("uncomputable");
    expect(report.channels.behavioural.met).toBe(false);
  });
});

describe("the run verdict is the protocol's, not this module's", () => {
  test("one version is null on the run and on every channel that needs a pair", () => {
    const { report } = buildSpreadReport({ runId: "r1", versions: [DIVERGENT[0]!], runner: scripted({}) });
    expect(report.met).toBeNull();
    expect(report.channels.decisionAxis.minimum).toBeNull();
    expect(report.channels.ragBag.minimum).toBeNull();
    expect(report.channels.behavioural.minimum).toBeNull();
    expect(report.agreements).toEqual([]);
  });

  test("no versions is null, never a vacuous pass", () => {
    const { report } = buildSpreadReport({ runId: "r1", versions: [], runner: scripted({}) });
    expect(report.versions).toBe(0);
    expect(report.met).toBeNull();
    expect(report.agreements).toEqual([]);
  });

  test("a missing decision vector sinks the run even when the other two channels cleared the floor", () => {
    const versions = [DIVERGENT[0]!, { ...DIVERGENT[1]!, decisionVector: null }];
    const { report } = buildSpreadReport({ runId: "r1", versions, runner: scripted({ "v1|x": "fail", "v1|y": "fail" }) });
    expect(report.channels.decisionAxis.availability).toBe("uncomputable");
    expect(report.channels.ragBag.met).toBe(true);
    expect(report.channels.behavioural.met).toBe(true);
    expect(report.met).toBe(false);
  });

  test("every channel absent is null, not a pass", () => {
    const versions = DIVERGENT.map((v) => ({ ...v, ragPairs: null, suite: [], decisionVector: null }));
    const { report } = buildSpreadReport({ runId: "r1", versions });
    expect(report.channels.ragBag.availability).toBe("notApplicable");
    expect(report.channels.behavioural.availability).toBe("notApplicable");
    // A missing decision vector is a failed run rather than an absent instrument.
    expect(report.channels.decisionAxis.availability).toBe("uncomputable");
    expect(report.met).toBe(false);
  });
});

describe("the floor is a lower bound and not a target", () => {
  test("no source file in this package maximizes a distance", () => {
    const sources = [
      "decision-axis.ts",
      "rag-bag.ts",
      "behavioural.ts",
      "agreements.ts",
      "report.ts",
      "identity.ts",
      "rational.ts",
      "spawn-runner.ts",
    ];
    return Promise.all(
      sources.map(async (name) => {
        const text = await Bun.file(new URL(`../src/${name}`, import.meta.url)).text();
        expect(text).not.toContain("Math.max(");
        return name;
      }),
    ).then((names) => {
      expect(names.length).toBe(8);
    });
  });

  test("raising the floor can only make a run harder to pass, never easier", () => {
    const runner = scripted({ "v1|x": "fail", "v1|y": "fail" });
    const low = buildSpreadReport({ runId: "r1", versions: DIVERGENT, runner, floor: 0.05 }).report;
    const high = buildSpreadReport({ runId: "r1", versions: DIVERGENT, runner, floor: 0.99 }).report;
    expect(low.met).toBe(true);
    expect(high.met).toBe(false);
  });
});
