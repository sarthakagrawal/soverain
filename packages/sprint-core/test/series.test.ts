import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { eq, has } from "@soverain/soverain-kernel";
import {
  RunStore,
  canonicalChain,
  draftManifest,
  freezeManifest,
  recordedJudge,
  sprintChain,
  sprintStep,
  type Clock,
  type CompileOptions,
  type IsoUtcTimestamp,
  type Judge,
  type RunManifest,
  type Sha256Hex,
  type SprintChain,
} from "../src/index.js";
import { compileSeriesMemoir, parseSeries, series, seriesPass, SeriesError, startSeries, type SeriesDeps } from "../src/series.js";

const bytes = Buffer.from("export default 1;", "utf8");
const artifactDigest = createHash("sha256").update(bytes).digest("hex");
const promptDigest = "b".repeat(64) as Sha256Hex;
let tick = 0;
const clock: Clock = { now: () => `2026-09-02T00:00:${String(tick++).padStart(2, "0")}Z` as IsoUtcTimestamp };
const irOptions: CompileOptions = {
  namespace: "test",
  revision: "1",
  compilerVersion: "test-1",
  provenance: { author: "test", tool: "bun:test", source: null, createdAt: "2026-09-02T00:00:00Z" as IsoUtcTimestamp },
};

/** One chain, one step, gated on a named evidence tag. */
function chain(noun: string, evidenceTag: string): SprintChain {
  return sprintChain(noun, [
    sprintStep({
      noun: "step",
      spine: { artifact: `${noun}.mjs`, digest: artifactDigest },
      tissue: `${noun} occurred.`,
      print: has("evidence", evidenceTag),
    }),
  ]);
}

function manifestFor(workspace: string): (input: SprintChain) => RunManifest {
  return (input) =>
    freezeManifest(
      draftManifest(input, {
        workspace,
        label: "series-test",
        judge: { provider: "recorded", promptVersion: "sprint-tissue@1", promptDigest },
        spawner: { kind: "recorded", enforcement: "none" },
        irOptions,
      }),
      clock,
    );
}

/** A spawner that emits the given evidence tag when the chain's own artifact is invoked, nothing otherwise. */
function evidenceSpawner(passing: ReadonlySet<string>) {
  return {
    kind: "recorded" as const,
    spawn(request: { readonly args: readonly string[] }) {
      const artifact = request.args[0]!;
      const noun = artifact.split("/").pop()!.replace(/\.mjs$/, "");
      const stdout = passing.has(noun) ? `SPRINT-EVIDENCE: ${noun}-done\n` : "";
      return { exitCode: 0, signal: null, stdout, stderr: "", timedOut: false };
    },
  };
}

/**
 * A gate turning true is not itself a pass: `startRun` still asks the judge,
 * and `recordedJudge` abstains on anything it has no fixture for. Most of
 * this suite is about the join/form machinery above that layer, so the
 * default fake judge here always says "pass" once asked (mirroring what an
 * always-confident tissue judge would do); the one test that cares about a
 * judge actually abstaining overrides this with `recordedJudge([], ...)`.
 */
const alwaysPassJudge: Judge = Object.freeze({
  id: "always-pass",
  judge: (request) =>
    Object.freeze({
      verdict: "pass" as const,
      rationale: "test fixture: always pass once asked",
      reason: "judged" as const,
      provenance: Object.freeze({ adapter: "test", modelId: "none", promptDigest, promptVersion: request.promptVersion, temperature: "0", at: clock.now() }),
    }),
});

function depsFor(workspace: string, passing: readonly string[], judge: Judge = alwaysPassJudge): SeriesDeps {
  tick = 0;
  const passingSet = new Set(passing);
  return {
    spawner: evidenceSpawner(passingSet),
    judge,
    clock,
    store: new RunStore({ db: ":memory:", env: {} }),
    readArtifact: () => bytes,
    manifestFor: manifestFor(workspace),
  };
}

function fanOutChains(nouns: readonly string[]): SprintChain[] {
  return nouns.map((noun) => chain(noun, `${noun}-done`));
}

describe("series construction", () => {
  test("rejects a duplicate chain noun within one pass's fan-out", () => {
    const duplicate = chain("alpha", "alpha-done");
    expect(() => seriesPass({ noun: "pass-1", chains: [duplicate, duplicate], join: { kind: "all" } })).toThrow(SeriesError);
  });

  test("rejects a duplicate pass noun within one series", () => {
    const pass = seriesPass({ noun: "pass-1", chains: [chain("alpha", "alpha-done")], join: { kind: "all" } });
    expect(() => series({ noun: "dup-series", passes: [pass, pass] })).toThrow(SeriesError);
  });

  test.each([0, -1, 1.5, 4])("rejects an out-of-range quorum(%p)", (n) => {
    const chains = fanOutChains(["a", "b", "c"]);
    expect(() => seriesPass({ noun: "pass-1", chains, join: { kind: "quorum", n } })).toThrow(SeriesError);
  });

  test("defaults form to a real sprint.pass gate", () => {
    const pass = seriesPass({ noun: "pass-1", chains: [chain("alpha", "alpha-done")], join: { kind: "all" } });
    const built = series({ noun: "default-form-series", passes: [pass] });
    expect(built.form).toEqual(eq("operation", "sprint.pass"));
  });
});

describe("fan-out and join", () => {
  test("join 'all' passes only when every fanned-out chain passes", () => {
    const workspace = "/tmp/series-all";
    const chains = fanOutChains(["a", "b", "c"]);
    const pass = seriesPass({ noun: "pass-1", chains, join: { kind: "all" } });
    const seriesValue = series({ noun: "all-series", passes: [pass] });

    const allPass = startSeries(seriesValue, depsFor(workspace, ["a", "b", "c"]));
    expect(allPass.status).toBe("passed");
    expect(allPass.passes[0]!.status).toBe("passed");

    const onePasses = startSeries(seriesValue, depsFor(workspace, ["a"]));
    expect(onePasses.status).toBe("failed");
    expect(onePasses.passes[0]!.status).toBe("failed");
  });

  test("join 'any' passes when at least one fanned-out chain passes", () => {
    const workspace = "/tmp/series-any";
    const chains = fanOutChains(["a", "b", "c"]);
    const pass = seriesPass({ noun: "pass-1", chains, join: { kind: "any" } });
    const seriesValue = series({ noun: "any-series", passes: [pass] });

    const onePasses = startSeries(seriesValue, depsFor(workspace, ["b"]));
    expect(onePasses.status).toBe("passed");
    expect(onePasses.passes[0]!.status).toBe("passed");

    const nonePass = startSeries(seriesValue, depsFor(workspace, []));
    expect(nonePass.status).toBe("failed");
  });

  test("join quorum(n) passes once n chains pass, not before", () => {
    const workspace = "/tmp/series-quorum";
    const chains = fanOutChains(["a", "b", "c", "d"]);
    const pass = seriesPass({ noun: "pass-1", chains, join: { kind: "quorum", n: 3 } });
    const seriesValue = series({ noun: "quorum-series", passes: [pass] });

    const twoPass = startSeries(seriesValue, depsFor(workspace, ["a", "b"]));
    expect(twoPass.passes[0]!.status).toBe("failed");

    const threePass = startSeries(seriesValue, depsFor(workspace, ["a", "b", "c"]));
    expect(threePass.status).toBe("passed");
    expect(threePass.passes[0]!.status).toBe("passed");
  });

  test("declared-parallel chains are in fact run in fan-out array order (v1 sequential)", () => {
    const workspace = "/tmp/series-order";
    const seen: string[] = [];
    const chains = fanOutChains(["first", "second", "third"]);
    const pass = seriesPass({ noun: "pass-1", chains, join: { kind: "all" } });
    const seriesValue = series({ noun: "order-series", passes: [pass] });
    const deps = depsFor(workspace, ["first", "second", "third"]);
    const orderTrackingSpawner = {
      kind: "recorded" as const,
      spawn(request: { readonly args: readonly string[] }) {
        const artifact = request.args[0]!;
        const noun = artifact.split("/").pop()!.replace(/\.mjs$/, "");
        seen.push(noun);
        return { exitCode: 0, signal: null, stdout: `SPRINT-EVIDENCE: ${noun}-done\n`, stderr: "", timedOut: false };
      },
    };
    startSeries(seriesValue, { ...deps, spawner: orderTrackingSpawner });
    expect(seen).toEqual(["first", "second", "third"]);
  });

  test("the series form is a second, independent gate beyond the join", () => {
    const workspace = "/tmp/series-form";
    const chains = fanOutChains(["a"]);
    const pass = seriesPass({ noun: "pass-1", chains, join: { kind: "all" } });
    // A form that can never hold against this module's own pass atoms.
    const impossible = series({ noun: "impossible-series", form: eq("operation", "never-the-operation"), passes: [pass] });
    const report = startSeries(impossible, depsFor(workspace, ["a"]));
    expect(report.passes[0]!.spectacle).toBe(false);
    expect(report.passes[0]!.status).toBe("failed");
    expect(report.status).toBe("failed");
  });
});

describe("a failing pass blocks the join", () => {
  test("a later pass is skipped, its chains never run, once an earlier pass fails", () => {
    const workspace = "/tmp/series-block";
    let secondPassSpawns = 0;
    const firstPass = seriesPass({ noun: "pass-1", chains: fanOutChains(["a", "b"]), join: { kind: "all" } });
    const secondChain = chain("c", "c-done");
    const secondPass = seriesPass({ noun: "pass-2", chains: [secondChain], join: { kind: "all" } });
    const seriesValue = series({ noun: "blocking-series", passes: [firstPass, secondPass] });

    const deps = depsFor(workspace, ["a"]); // "b" never emits its evidence: pass-1 fails under 'all'
    const countingSpawner = {
      kind: "recorded" as const,
      spawn(request: { readonly args: readonly string[] }) {
        const artifact = request.args[0]!;
        const noun = artifact.split("/").pop()!.replace(/\.mjs$/, "");
        if (noun === "c") secondPassSpawns += 1;
        const stdout = noun === "a" ? "SPRINT-EVIDENCE: a-done\n" : "";
        return { exitCode: 0, signal: null, stdout, stderr: "", timedOut: false };
      },
    };

    const report = startSeries(seriesValue, { ...deps, spawner: countingSpawner });
    expect(report.passes[0]!.status).toBe("failed");
    expect(report.passes[1]!.status).toBe("skipped");
    expect(report.passes[1]!.spectacle).toBeNull();
    expect(report.passes[1]!.chains[0]!.report).toBeNull();
    expect(secondPassSpawns).toBe(0);
    expect(report.status).toBe("failed");
    expect(report.ok).toBe(false);
  });

  test("a blocked chain (abstaining judge) marks its pass 'blocked', not 'failed', and still blocks later passes", () => {
    const workspace = "/tmp/series-blocked-judge";
    // No recorded judgment for this request: the chain's step gates true (evidence present)
    // but the judge abstains, so the chain (and the pass) come back "blocked".
    const firstPass = seriesPass({ noun: "pass-1", chains: [chain("a", "a-done")], join: { kind: "all" } });
    const secondPass = seriesPass({ noun: "pass-2", chains: [chain("b", "b-done")], join: { kind: "all" } });
    const seriesValue = series({ noun: "blocked-series", passes: [firstPass, secondPass] });
    const deps = depsFor(workspace, ["a", "b"], recordedJudge([], clock, promptDigest));

    const report = startSeries(seriesValue, deps);
    expect(report.passes[0]!.chains[0]!.report!.status).toBe("blocked");
    expect(report.passes[0]!.status).toBe("blocked");
    expect(report.passes[1]!.status).toBe("skipped");
    expect(report.status).toBe("blocked");
  });
});

describe("series memoir", () => {
  function fixture() {
    const workspace = "/tmp/series-memoir";
    const firstPass = seriesPass({ noun: "pass-1", chains: fanOutChains(["a", "b"]), join: { kind: "all" } });
    const secondPass = seriesPass({ noun: "pass-2", chains: [chain("c", "c-done")], join: { kind: "any" } });
    const seriesValue = series({ noun: "memoir-series", passes: [firstPass, secondPass] });
    const report = startSeries(seriesValue, depsFor(workspace, ["a", "b", "c"]));
    return { seriesValue, report };
  }

  test("is byte-identical across independent runs of equivalent inputs", () => {
    const first = fixture();
    const second = fixture();
    const meta = { by: "sprint series fixture --workspace /tmp/series-memoir" };
    expect(compileSeriesMemoir(first.seriesValue, first.report, meta)).toBe(compileSeriesMemoir(second.seriesValue, second.report, meta));
  });

  test("is byte-identical calling the compiler twice on the same report", () => {
    const { seriesValue, report } = fixture();
    const meta = { by: "sprint series fixture" };
    const once = compileSeriesMemoir(seriesValue, report, meta);
    const twice = compileSeriesMemoir(seriesValue, report, meta);
    expect(once).toBe(twice);
  });

  test("opens with a derived print record and carries no wall-clock timestamp", () => {
    const { seriesValue, report } = fixture();
    const memoir = compileSeriesMemoir(seriesValue, report, { by: "sprint series fixture" });
    const lines = memoir.split("\n");
    expect(lines[0]).toBe(`# ${seriesValue.noun} — series memoir`);
    expect(lines[2]).toBe(`{<print: ${seriesValue.noun}-memoir`);
    expect(lines[3]).toBe("provenance: derived");
    expect(memoir).toContain("^print ^derived>}");
    expect(memoir).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });

  test("carries every pass's verdict rows as facts, and the closing summary", () => {
    const { seriesValue, report } = fixture();
    const memoir = compileSeriesMemoir(seriesValue, report, { by: "sprint series fixture" });
    expect(memoir).toContain("chain: a");
    expect(memoir).toContain("chain: b");
    expect(memoir).toContain("chain: c");
    expect(memoir).toContain("^fact ^verdict>}");
    expect(memoir).toContain(`status: ${report.status}`);
    expect(memoir).toContain("^fact ^summary>}");
  });

  test("a different report produces different memoir bytes", () => {
    const { seriesValue, report } = fixture();
    const failingReport = { ...report, status: "failed" as const, ok: false };
    const a = compileSeriesMemoir(seriesValue, report, { by: "x" });
    const b = compileSeriesMemoir(seriesValue, failingReport, { by: "x" });
    expect(a).not.toBe(b);
  });
});

describe("parseSeries", () => {
  test("round-trips a built series through its raw JSON file shape", () => {
    const chains = fanOutChains(["a", "b"]);
    const pass = seriesPass({ noun: "pass-1", chains, join: { kind: "quorum", n: 1 } });
    const built = series({ noun: "roundtrip-series", form: eq("operation", "sprint.pass"), passes: [pass] });

    const raw = {
      schema: built.schema,
      noun: built.noun,
      form: JSON.parse(JSON.stringify(built.form)) as unknown,
      passes: built.passes.map((p) => ({
        noun: p.noun,
        join: p.join,
        chains: p.chains.map((c) => JSON.parse(canonicalChain(c)) as unknown),
      })),
    };

    const outcome = parseSeries(raw);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.series.noun).toBe("roundtrip-series");
      expect(outcome.series.passes).toHaveLength(1);
      expect(outcome.series.passes[0]!.chains.map((c) => c.noun)).toEqual(["a", "b"]);
      expect(outcome.series.passes[0]!.join).toEqual({ kind: "quorum", n: 1 });
    }
  });

  test("reports SR001 on a malformed envelope", () => {
    const outcome = parseSeries({ schema: "sprint/series@1", noun: "bad", form: { op: "always" }, passes: [] });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "SR001")).toBe(true);
  });

  test("reports SR003 on an invalid join", () => {
    const chains = fanOutChains(["a"]).map((c) => JSON.parse(canonicalChain(c)) as unknown);
    const outcome = parseSeries({
      schema: "sprint/series@1",
      noun: "bad-join-series",
      form: { op: "always" },
      passes: [{ noun: "pass-1", join: { kind: "unknown" }, chains }],
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "SR003")).toBe(true);
  });

  test("reports SR005 on an invalid form rule", () => {
    const chains = fanOutChains(["a"]).map((c) => JSON.parse(canonicalChain(c)) as unknown);
    const outcome = parseSeries({
      schema: "sprint/series@1",
      noun: "bad-form-series",
      form: { op: "not-a-real-op" },
      passes: [{ noun: "pass-1", join: { kind: "all" }, chains }],
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "SR005")).toBe(true);
  });
});
