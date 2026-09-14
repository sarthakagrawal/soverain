/**
 * The vacuous-pass sweep. Every channel, every way a number can be missing, in
 * one table — because the failure this package exists to refuse is not a wrong
 * number but a missing one reported as a pass. The protocol fixes three
 * availabilities and two of them must never yield `met: true`:
 *
 *   computed + no pairs  → minimum null, met null   (nothing to have met)
 *   notApplicable        → minimum null, met null   (an absent instrument is not a failure)
 *   uncomputable         → minimum null, met false  (a check that cannot be computed is false)
 *
 * A mutation that turns any of these into `true` makes this file red.
 */
import { describe, expect, test } from "bun:test";
import type { ChannelReport } from "@soverain/harkness-protocol/spread";
import { CHANNELS } from "@soverain/harkness-protocol/spread";
import { IMPLEMENTATION_TOKEN, behaviouralChannel, type ProbeRun, type ProbeRunner } from "../src/behavioural.js";
import { DECISION_AXES, decisionAxisChannel, type DecisionAxis, type DecisionVector } from "../src/decision-axis.js";
import { ragBagChannel, ragBagFromNames } from "../src/rag-bag.js";
import { buildSpreadReport, type SpreadVersion } from "../src/report.js";

function vector(over: Partial<Record<DecisionAxis, string>> = {}): DecisionVector {
  const base = Object.fromEntries(DECISION_AXES.map((axis) => [axis, "same"])) as Record<DecisionAxis, string>;
  return { ...base, ...over };
}

const runner: ProbeRunner = {
  run(): ProbeRun {
    return { status: 0, stdout: "ok", stderr: "" };
  },
};

const probe = { id: "p", argv: ["check", IMPLEMENTATION_TOKEN] };

/** Every way each channel can come back without a number. */
const cases: readonly {
  readonly name: string;
  readonly report: () => ChannelReport;
  readonly availability: ChannelReport["availability"];
  readonly met: boolean | null;
}[] = [
  {
    name: "decisionAxis, one version: no pairs",
    report: () => decisionAxisChannel([{ label: "v0", vector: vector() }]).report,
    availability: "computed",
    met: null,
  },
  {
    name: "decisionAxis, no versions",
    report: () => decisionAxisChannel([]).report,
    availability: "computed",
    met: null,
  },
  {
    name: "decisionAxis, a version with no vector: uncomputable",
    report: () => decisionAxisChannel([{ label: "v0", vector: vector() }, { label: "v1", vector: null }]).report,
    availability: "uncomputable",
    met: false,
  },
  {
    name: "ragBag, one version: no pairs",
    report: () => ragBagChannel([{ label: "v0", pairs: ragBagFromNames("v0", ["fact"]) }]).report,
    availability: "computed",
    met: null,
  },
  {
    name: "ragBag, nothing annotated anywhere: notApplicable",
    report: () => ragBagChannel([{ label: "v0", pairs: null }, { label: "v1", pairs: [] }]).report,
    availability: "notApplicable",
    met: null,
  },
  {
    name: "ragBag, one version unannotated while another is: uncomputable",
    report: () => ragBagChannel([{ label: "v0", pairs: ragBagFromNames("v0", ["fact"]) }, { label: "v1", pairs: null }]).report,
    availability: "uncomputable",
    met: false,
  },
  {
    name: "behavioural, one version: no pairs",
    report: () => behaviouralChannel([{ label: "v0", implementation: "a", suite: [probe] }], runner).report,
    availability: "computed",
    met: null,
  },
  {
    name: "behavioural, no suites and no battery: notApplicable",
    report: () =>
      behaviouralChannel(
        [
          { label: "v0", implementation: "a", suite: [] },
          { label: "v1", implementation: "b", suite: [] },
        ],
        runner,
      ).report,
    availability: "notApplicable",
    met: null,
  },
  {
    name: "behavioural, a run that could not be performed: uncomputable",
    report: () =>
      behaviouralChannel(
        [
          { label: "v0", implementation: "a", suite: [{ id: "p", argv: ["/nonexistent/harkness-spread-probe"] }] },
          { label: "v1", implementation: "b", suite: [] },
        ],
        {
          run() {
            throw new Error("no such runner");
          },
        },
      ).report,
    availability: "uncomputable",
    met: false,
  },
];

describe("no channel ever reports met true without a number", () => {
  for (const scenario of cases) {
    test(scenario.name, () => {
      const report = scenario.report();
      expect(report.availability).toBe(scenario.availability);
      expect(report.minimum).toBeNull();
      expect(report.met).toBe(scenario.met as never);
      expect(report.met).not.toBe(true);
      expect(report.pairs).toEqual([]);
      // Whatever the reason, it is stated on the report rather than left to a reader to guess.
      if (scenario.availability !== "computed") expect(report.note).toBeTruthy();
    });
  }

  test("the sweep covers all three channels and all three availabilities", () => {
    const channels = new Set(cases.map((scenario) => scenario.report().method.channel));
    const availabilities = new Set(cases.map((scenario) => scenario.availability));
    expect([...channels].sort()).toEqual([...CHANNELS].sort());
    expect([...availabilities].sort()).toEqual(["computed", "notApplicable", "uncomputable"]);
  });

  test("uncomputable is always false and notApplicable is always null — never the other way round", () => {
    for (const scenario of cases) {
      const report = scenario.report();
      if (report.availability === "uncomputable") expect(report.met).toBe(false);
      if (report.availability === "notApplicable") expect(report.met).toBeNull();
    }
  });
});

describe("the whole run cannot pass vacuously either", () => {
  function version(label: string, over: Partial<SpreadVersion> = {}): SpreadVersion {
    return {
      label,
      decisionVector: vector(),
      ragPairs: ragBagFromNames(label, ["fact"]),
      implementation: label,
      suite: [probe],
      ...over,
    };
  }

  test("two versions that came out identical on all three channels do not pass", () => {
    const { report } = buildSpreadReport({ runId: "r", versions: [version("v0"), version("v1")], runner });
    for (const channel of CHANNELS) expect(report.channels[channel].minimum).toBe(0);
    expect(report.met).toBe(false);
  });

  test("a run with no instruments at all is null rather than true", () => {
    const versions = [
      version("v0", { ragPairs: null, suite: [], decisionVector: vector() }),
      version("v1", { ragPairs: null, suite: [], decisionVector: vector() }),
    ];
    const { report } = buildSpreadReport({ runId: "r", versions });
    expect(report.channels.ragBag.met).toBeNull();
    expect(report.channels.behavioural.met).toBeNull();
    // decisionAxis computed a zero, which is a real number and a real failure.
    expect(report.channels.decisionAxis.met).toBe(false);
    expect(report.met).toBe(false);
  });

  test("a run where nothing at all could be measured is null, and null is not a pass", () => {
    const versions = [
      version("v0", { ragPairs: null, suite: [], decisionVector: null }),
      version("v1", { ragPairs: null, suite: [], decisionVector: null }),
    ];
    const { report } = buildSpreadReport({ runId: "r", versions });
    expect(report.met).toBe(false);
    expect(report.met).not.toBe(true);
  });
});
