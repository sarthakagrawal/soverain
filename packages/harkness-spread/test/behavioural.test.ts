import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { DEFAULT_FLOOR } from "@soverain/harkness-protocol/spread";
import {
  IMPLEMENTATION_TOKEN,
  behaviouralChannel,
  behaviouralChannelFrom,
  behaviouralIdentity,
  canonicalOutcome,
  observe,
  planProbes,
  type ProbeRun,
  type ProbeRunner,
  type ProbeSpec,
  type VersionUnderTest,
} from "../src/behavioural.js";
import { spawnProbeRunner } from "../src/spawn-runner.js";
import { rational, toFloat } from "../src/rational.js";

const probe = (id: string, arg: string): ProbeSpec => ({ id, argv: ["check", IMPLEMENTATION_TOKEN, arg] });

function version(label: string, implementation: string, suite: readonly ProbeSpec[]): VersionUnderTest {
  return { label, implementation, suite };
}

/**
 * A scripted runner: the outcome is looked up by `<implementation>|<arg>`, so a
 * test states exactly where two implementations behave differently.
 */
function scripted(table: Readonly<Record<string, string>>, fallback = "0"): ProbeRunner {
  return {
    run(argv: readonly string[]): ProbeRun {
      const key = `${argv[1] ?? ""}|${argv[2] ?? ""}`;
      const answer = table[key] ?? fallback;
      if (answer === "THROW") throw new Error(`no runner for ${key}`);
      return { status: answer === "fail" ? 1 : 0, stdout: answer, stderr: "" };
    },
  };
}

describe("the plan is every suite against every implementation, plus the battery", () => {
  test("probes are namespaced by the suite they came from, so two versions may both call a check roundtrip", () => {
    const probes = planProbes(
      [version("v0", "a", [probe("roundtrip", "x")]), version("v1", "b", [probe("roundtrip", "y")])],
      [probe("shared", "z")],
    );
    expect(probes.map((p) => p.id)).toEqual(["suite:v0/roundtrip", "suite:v1/roundtrip", "battery:shared"]);
    expect(probes[0]!.origin).toEqual({ kind: "suite", version: 0, label: "v0" });
    expect(probes[2]!.origin).toEqual({ kind: "battery" });
  });

  test("every probe is observed against every implementation — the cross product is the point", () => {
    const versions = [version("v0", "a", [probe("p", "x")]), version("v1", "b", [probe("q", "y")])];
    const probes = planProbes(versions);
    const observations = observe(versions, probes, scripted({}));
    expect(observations.length).toBe(4);
    expect(observations.filter((o) => o.version === 0).map((o) => o.probeId)).toEqual(["suite:v0/p", "suite:v1/q"]);
  });

  test("the implementation token is substituted into the argv, and the command is kept for the witness", () => {
    const versions = [version("v0", "/tmp/impl-a", [probe("p", "x")])];
    const observations = observe(versions, planProbes(versions), scripted({}));
    expect(observations[0]!.command).toBe("check /tmp/impl-a x");
  });
});

describe("the canonical outcome is what two versions agree or disagree on", () => {
  test("the comparison policy decides which fields count", () => {
    const run: ProbeRun = { status: 0, stdout: "hello", stderr: "noise" };
    expect(canonicalOutcome(run, "exit")).toBe("exit:0");
    expect(canonicalOutcome(run, "exit+stdout")).toContain("out:");
    expect(canonicalOutcome(run, "exit+stdout+stderr")).toContain("err:");
    expect(canonicalOutcome(run, "exit")).not.toBe(canonicalOutcome(run, "exit+stdout"));
  });

  test("the same run canonicalizes the same way twice", () => {
    const run: ProbeRun = { status: 1, stdout: "x", stderr: "" };
    expect(canonicalOutcome(run, "exit+stdout")).toBe(canonicalOutcome(run, "exit+stdout"));
  });

  test("stderr noise does not move the default comparison, so a timestamp in a log is not a divergence", () => {
    const a: ProbeRun = { status: 0, stdout: "same", stderr: "at 12:00:01" };
    const b: ProbeRun = { status: 0, stdout: "same", stderr: "at 12:00:02" };
    expect(canonicalOutcome(a, "exit+stdout")).toBe(canonicalOutcome(b, "exit+stdout"));
    expect(canonicalOutcome(a, "exit+stdout+stderr")).not.toBe(canonicalOutcome(b, "exit+stdout+stderr"));
  });
});

describe("the distance is the fraction of disagreeing observations", () => {
  const versions = [
    version("v0", "a", [probe("p1", "x"), probe("p2", "y")]),
    version("v1", "b", [probe("p3", "z"), probe("p4", "w")]),
  ];

  test("half the probes disagreeing is exactly one half", () => {
    const result = behaviouralChannel(versions, scripted({ "b|x": "fail", "b|z": "fail" }));
    expect(result.probes.length).toBe(4);
    expect(result.pairs.length).toBe(1);
    expect(result.pairs[0]!.exact).toEqual(rational(1, 2));
    expect(result.report.minimum).toBe(0.5);
    expect(result.report.met).toBe(true);
  });

  test("no probe disagreeing is zero and does not meet the floor", () => {
    const result = behaviouralChannel(versions, scripted({}));
    expect(result.report.minimum).toBe(0);
    expect(result.report.met).toBe(false);
    expect([...result.unanimousProbes]).toEqual(result.probes.map((p) => p.id));
  });

  test("every probe disagreeing is one", () => {
    const result = behaviouralChannel(versions, scripted({ "b|x": "fail", "b|y": "fail", "b|z": "fail", "b|w": "fail" }));
    expect(result.report.minimum).toBe(1);
    expect(result.unanimousProbes).toEqual([]);
  });

  test("a quarter of four probes is exactly one quarter, in exact arithmetic", () => {
    const result = behaviouralChannel(versions, scripted({ "b|x": "fail" }));
    expect(result.pairs[0]!.exact).toEqual(rational(1, 4));
    expect(result.pairs[0]!.jointlyObserved).toBe(4);
    expect(result.report.minimum).toBe(toFloat(rational(1, 4)));
  });

  test("three versions give three pairs and the minimum is the binding constraint", () => {
    const three = [
      version("v0", "a", [probe("p1", "x")]),
      version("v1", "b", [probe("p2", "y")]),
      version("v2", "c", [probe("p3", "z")]),
    ];
    // b and c behave identically; a differs from both on every probe.
    const result = behaviouralChannel(three, scripted({ "a|x": "fail", "a|y": "fail", "a|z": "fail" }));
    expect(result.pairs.length).toBe(3);
    expect(result.report.minimum).toBe(0);
    expect(result.report.met).toBe(false);
  });
});

describe("every disagreement is a falsifier with a name, a command and two outcomes", () => {
  test("the witness names the probe, both outcomes and the command to re-run", () => {
    const versions = [version("v0", "impl-a", [probe("roundtrip", "x")]), version("v1", "impl-b", [probe("boundary", "y")])];
    const result = behaviouralChannel(versions, scripted({ "impl-b|x": "fail" }));
    const witnesses = result.pairs[0]!.witnesses.join("\n");
    expect(witnesses).toContain("probe suite:v0/roundtrip");
    expect(witnesses).toContain("v0 exit:0");
    expect(witnesses).toContain("v1 exit:1");
    expect(witnesses).toContain("re-run: `check impl-a x` and `check impl-b x`");
    expect(witnesses).toContain("basis: 2 probes observed on both (2 from version suites, 0 from the shared battery), 1 disagreeing");
  });

  test("a pair at distance zero still carries a witness saying what was compared", () => {
    const versions = [version("v0", "a", [probe("p", "x")]), version("v1", "b", [probe("q", "y")])];
    const result = behaviouralChannel(versions, scripted({}));
    expect(result.pairs[0]!.witnesses.join("\n")).toContain("no probe disagreed");
  });

  test("a long disagreement list is capped and says how many it did not list", () => {
    const suite = Array.from({ length: 30 }, (_, i) => probe(`p${String(i)}`, `arg${String(i)}`));
    const versions = [version("v0", "a", suite), version("v1", "b", [])];
    const table = Object.fromEntries(suite.map((_, i) => [`b|arg${String(i)}`, "fail"]));
    const result = behaviouralChannel(versions, scripted(table));
    const witnesses = result.pairs[0]!.witnesses;
    expect(witnesses.length).toBe(14);
    expect(witnesses[witnesses.length - 1]).toContain("further disagreeing probes not listed");
  });

  test("the battery is reported separately from the suites in the basis", () => {
    const versions = [version("v0", "a", [probe("p", "x")]), version("v1", "b", [])];
    const result = behaviouralChannel(versions, scripted({ "b|shared": "fail" }), {
      battery: [{ id: "shared", argv: ["check", IMPLEMENTATION_TOKEN, "shared"] }],
    });
    expect(result.pairs[0]!.witnesses[0]).toContain("(1 from version suites, 1 from the shared battery)");
    expect(result.pairs[0]!.exact).toEqual(rational(1, 2));
  });
});

describe("absence is never satisfaction", () => {
  test("a project with no tests and no battery is notApplicable and null, never a pass", () => {
    const result = behaviouralChannel([version("v0", "a", []), version("v1", "b", [])], scripted({}));
    expect(result.report.availability).toBe("notApplicable");
    expect(result.report.met).toBeNull();
    expect(result.report.minimum).toBeNull();
    expect(result.report.note).toContain("does not exist for this task");
  });

  test("one version with a suite has no pairs, so the minimum is null and met is null", () => {
    const result = behaviouralChannel([version("v0", "a", [probe("p", "x")])], scripted({}));
    expect(result.report.availability).toBe("computed");
    expect(result.report.minimum).toBeNull();
    expect(result.report.met).toBeNull();
    expect(result.unanimousProbes).toEqual([]);
  });

  test("a probe run that could not be performed makes the channel uncomputable and false", () => {
    const versions = [version("v0", "a", [probe("p", "x")]), version("v1", "b", [probe("q", "y")])];
    const result = behaviouralChannel(versions, scripted({ "b|x": "THROW" }));
    expect(result.report.availability).toBe("uncomputable");
    expect(result.report.met).toBe(false);
    expect(result.report.note).toContain("could not be performed");
  });

  test("a pair sharing no observed probe is uncomputable, not a vacuous zero", () => {
    const versions = [version("v0", "a", [probe("p", "x")]), version("v1", "b", [probe("q", "y")])];
    const probes = planProbes(versions);
    // Only version 0 was ever observed: the pair has no joint probe.
    const observations = observe(versions, probes, scripted({})).filter((o) => o.version === 0);
    const result = behaviouralChannelFrom(versions, probes, observations);
    expect(result.report.availability).toBe("uncomputable");
    expect(result.report.met).toBe(false);
    expect(result.report.note).toContain("share no observed probe");
  });
});

describe("the method identity is stamped and the comparison policy is part of it", () => {
  test("a different comparison is a different method", () => {
    expect(behaviouralIdentity("exit").digest).not.toBe(behaviouralIdentity("exit+stdout").digest);
    expect(behaviouralIdentity("exit+stdout").channel).toBe("behavioural");
    expect(behaviouralIdentity("exit+stdout").version).toBe("behavioural/1");
    expect(behaviouralIdentity("exit+stdout").digest).toMatch(/^[0-9a-f]{64}$/);
  });

  test("the report carries the identity the options asked for", () => {
    const versions = [version("v0", "a", [probe("p", "x")]), version("v1", "b", [])];
    const result = behaviouralChannel(versions, scripted({}), { comparison: "exit" });
    expect(result.report.method).toEqual(behaviouralIdentity("exit"));
  });
});

describe("the spawn runner actually runs a command", () => {
  const shell = "/bin/sh";
  const available = existsSync(shell);

  test.if(available)("two implementations that print differently disagree, and the witness re-runs", () => {
    const versions: readonly VersionUnderTest[] = [
      { label: "v0", implementation: "alpha", suite: [{ id: "echo", argv: [shell, "-c", `printf ${IMPLEMENTATION_TOKEN}`] }] },
      { label: "v1", implementation: "beta", suite: [] },
    ];
    const result = behaviouralChannel(versions, spawnProbeRunner());
    expect(result.report.availability).toBe("computed");
    expect(result.pairs[0]!.exact).toEqual(rational(1, 1));
    expect(result.report.minimum).toBe(1);
    expect(result.report.met).toBe(true);
  });

  test.if(available)("two implementations that print the same agree", () => {
    const versions: readonly VersionUnderTest[] = [
      { label: "v0", implementation: "same", suite: [{ id: "echo", argv: [shell, "-c", "printf constant"] }] },
      { label: "v1", implementation: "same", suite: [] },
    ];
    const result = behaviouralChannel(versions, spawnProbeRunner());
    expect(result.report.minimum).toBe(0);
    expect(result.report.met).toBe(false);
  });

  test("a command that does not exist is a failed run, not an agreement", () => {
    const versions: readonly VersionUnderTest[] = [
      { label: "v0", implementation: "a", suite: [{ id: "missing", argv: ["/nonexistent/harkness-spread-probe"] }] },
      { label: "v1", implementation: "b", suite: [] },
    ];
    const result = behaviouralChannel(versions, spawnProbeRunner());
    expect(result.report.availability).toBe("uncomputable");
    expect(result.report.met).toBe(false);
  });

  test("an empty argv is a failed run rather than a silent pass", () => {
    expect(spawnProbeRunner().run([]).error).toBe("empty argv");
  });
});

// R1: the mutation guard.
describe("mutation guard: behavioural", () => {
  const three = [
    version("v0", "a", [probe("p1", "x"), probe("p2", "y")]),
    version("v1", "b", []),
    version("v2", "c", []),
  ];

  test("not a constant — different disagreement counts give different numbers", () => {
    const one = behaviouralChannel([three[0]!, three[1]!], scripted({ "b|x": "fail" })).report.minimum!;
    const two = behaviouralChannel([three[0]!, three[1]!], scripted({ "b|x": "fail", "b|y": "fail" })).report.minimum!;
    expect(one).toBe(0.5);
    expect(two).toBe(1);
    expect(one).not.toBe(two);
  });

  test("not the mean — two identical versions and one wild one sink the run on the minimum", () => {
    // b and c behave identically; a differs from both on both probes.
    const result = behaviouralChannel(three, scripted({ "a|x": "fail", "a|y": "fail" }));
    const mean = result.pairs.reduce((sum, pair) => sum + pair.distance, 0) / result.pairs.length;
    expect(mean).toBeGreaterThan(DEFAULT_FLOOR);
    expect(result.report.minimum).toBe(0);
    expect(result.report.met).toBe(false);
  });

  test("not the maximum — the headline is the least of the pairs", () => {
    const result = behaviouralChannel(three, scripted({ "a|x": "fail", "a|y": "fail" }));
    const distances = result.pairs.map((pair) => pair.distance);
    const highest = distances.reduce((best, d) => (d > best ? d : best), distances[0]!);
    expect(highest).toBe(1);
    expect(result.report.minimum).toBe(0);
    expect(result.report.minimum).not.toBe(highest);
  });

  test("not sign-inverted — more agreement is a smaller number", () => {
    const pair = [three[0]!, three[1]!] as const;
    const agreeing = behaviouralChannel([...pair], scripted({})).report.minimum!;
    const half = behaviouralChannel([...pair], scripted({ "b|x": "fail" })).report.minimum!;
    const all = behaviouralChannel([...pair], scripted({ "b|x": "fail", "b|y": "fail" })).report.minimum!;
    expect(agreeing).toBe(0);
    expect(half).toBeGreaterThan(agreeing);
    expect(all).toBeGreaterThan(half);
  });

  test("not the count — the distance is a fraction, so the denominator moves it", () => {
    const twoProbes = behaviouralChannel([three[0]!, three[1]!], scripted({ "b|x": "fail" })).report.minimum!;
    const fourProbes = behaviouralChannel(
      [version("v0", "a", [probe("p1", "x"), probe("p2", "y"), probe("p3", "z"), probe("p4", "w")]), three[1]!],
      scripted({ "b|x": "fail" }),
    ).report.minimum!;
    expect(twoProbes).toBe(0.5);
    expect(fourProbes).toBe(0.25);
  });
});
