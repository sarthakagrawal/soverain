import { describe, expect, test } from "bun:test";
import { has } from "@soverain/soverain-kernel";
import {
  RunStore,
  SprintError,
  canonicalRequestKey,
  draftManifest,
  freezeManifest,
  recordedJudge,
  recordedSpawner,
  spawnKey,
  spineCommand,
  sprintChain,
  sprintStep,
  startRun,
  stepVerdict,
  type Clock,
  type CompileOptions,
  type IsoUtcTimestamp,
  type JudgeRequest,
  type Sha256Hex,
  type SpawnResult,
  type StepRecord,
} from "../src/index.js";
import { createHash } from "node:crypto";

const hash = (value: string): Sha256Hex => createHash("sha256").update(value).digest("hex") as Sha256Hex;
const bytes = Buffer.from("export default 1;", "utf8");
const artifactDigest = createHash("sha256").update(bytes).digest("hex");
const promptDigest = "b".repeat(64) as Sha256Hex;
let tick = 0;
const clock: Clock = {
  now: () => `2026-08-18T12:00:${String(tick++).padStart(2, "0")}Z` as IsoUtcTimestamp,
};
const irOptions: CompileOptions = {
  namespace: "test",
  revision: "1",
  compilerVersion: "test-1",
  provenance: { author: "test", tool: "bun:test", source: null, createdAt: "2026-08-18T12:00:00Z" as IsoUtcTimestamp },
};

function setup() {
  tick = 0;
  const chain = sprintChain("hello", [
    sprintStep({
      noun: "greet",
      spine: { artifact: "greet.mjs", digest: artifactDigest },
      tissue: "A greeting occurred.",
      print: has("evidence", "greeted"),
    }),
  ]);
  const manifest = freezeManifest(draftManifest(chain, {
    workspace: "/tmp/sprint-run",
    label: "test",
    judge: { provider: "recorded", promptVersion: "sprint-tissue@1", promptDigest },
    spawner: { kind: "recorded", enforcement: "none" },
    irOptions,
  }), clock);
  const result: SpawnResult = { exitCode: 0, signal: null, stdout: "SPRINT-EVIDENCE: greeted\n", stderr: "", timedOut: false };
  const command = spineCommand(chain.steps[0]!.spine, manifest.workspace, { runId: manifest.runId, chainNoun: chain.noun, stepNoun: "greet", ordinal: 0 });
  const request: JudgeRequest = {
    chainNoun: chain.noun,
    stepNoun: chain.steps[0]!.noun,
    ordinal: 0,
    tissue: chain.steps[0]!.tissue,
    evidence: ["greeted"],
    exitCode: 0,
    signal: null,
    timedOut: false,
    stdoutDigest: hash(result.stdout),
    stderrDigest: hash(result.stderr),
    stdoutExcerpt: result.stdout,
    promptVersion: "sprint-tissue@1",
  };
  return { chain, manifest, result, command, request };
}

describe("run store and executor", () => {
  test("terminal step history is immutable", () => {
    const { manifest } = setup();
    const store = new RunStore({ db: ":memory:", env: {} });
    store.openRun(manifest, clock);
    const record: StepRecord = {
      runId: manifest.runId,
      ordinal: 0,
      noun: "greet" as StepRecord["noun"],
      spineDigest: artifactDigest as Sha256Hex,
      status: "passed",
      gate: true,
      exitCode: 0,
      signal: null,
      timedOut: false,
      stdoutDigest: hash("out"),
      stderrDigest: hash(""),
      evidence: ["greeted"],
      ignoredEvidence: 0,
      judgeVerdict: "pass",
      judgeReason: "judged",
      judgment: null,
      startedAt: clock.now(),
      endedAt: clock.now(),
    };
    store.recordStep(record);
    const before = JSON.stringify(store.readSteps(manifest.runId));
    expect(() => store.recordStep({ ...record, status: "failed" })).toThrow(SprintError);
    expect(JSON.stringify(store.readSteps(manifest.runId))).toBe(before);
    store.close();
  });

  test("a real gate plus passing recorded judgment produces a persisted pass", () => {
    const { chain, manifest, result, command, request } = setup();
    const store = new RunStore({ db: ":memory:", env: {} });
    const report = startRun(chain, manifest, {
      spawner: recordedSpawner([{ key: spawnKey(command), result }]),
      judge: recordedJudge([{ key: canonicalRequestKey(request), verdict: "pass", rationale: "settled" }], clock, promptDigest),
      clock,
      store,
      readArtifact: () => bytes,
    });
    expect(report.status).toBe("passed");
    expect(report.steps[0]).toMatchObject({ gate: true, status: "passed", evidence: ["greeted"] });
    expect(store.readRun(manifest.runId)?.status).toBe("passed");
    expect(store.readSteps(manifest.runId)).toHaveLength(1);
    store.close();
  });

  test("a failed deterministic gate never invokes the judge", () => {
    const { chain, manifest, result, command } = setup();
    const withoutEvidence = { ...result, stdout: "" };
    let judgeCalls = 0;
    const store = new RunStore({ db: ":memory:", env: {} });
    const report = startRun(chain, manifest, {
      spawner: recordedSpawner([{ key: spawnKey(command), result: withoutEvidence }]),
      judge: { id: "counting", judge: () => { judgeCalls += 1; throw new Error("must not run"); } },
      clock,
      store,
      readArtifact: () => bytes,
    });
    expect(report.status).toBe("failed");
    expect(judgeCalls).toBe(0);
    store.close();
  });

  test("preflight rejects a spine mutation before spawning", () => {
    const { chain, manifest } = setup();
    let calls = 0;
    const store = new RunStore({ db: ":memory:", env: {} });
    expect(() => startRun(chain, manifest, {
      spawner: { kind: "recorded", spawn: () => { calls += 1; throw new Error("must not run"); } },
      judge: recordedJudge([], clock, promptDigest),
      clock,
      store,
      readArtifact: () => Buffer.from("mutated"),
    })).toThrow(SprintError);
    expect(calls).toBe(0);
    store.close();
  });

  test("judgment can only subtract", () => {
    const judgments = ["pass", "fail", "abstain"] as const;
    for (const verdict of judgments) {
      const judgment = { verdict, rationale: "x", reason: "judged" as const, provenance: { adapter: "recorded", modelId: "none", promptDigest, promptVersion: "v", temperature: "0", at: "2026-08-18T12:00:00Z" as IsoUtcTimestamp } };
      expect(stepVerdict(false, judgment)).toBe("failed");
    }
  });

  test("resume reuses passed ordinals and continues at an interrupted boundary", () => {
    tick = 0;
    const chain = sprintChain("resume-chain", [
      sprintStep({ noun: "first", spine: { artifact: "first.mjs", digest: artifactDigest }, tissue: "First passed.", print: has("evidence", "first-done") }),
      sprintStep({ noun: "second", spine: { artifact: "second.mjs", digest: artifactDigest }, tissue: "Second passed.", print: has("evidence", "second-done") }),
    ]);
    const manifest = freezeManifest(draftManifest(chain, {
      workspace: "/tmp/sprint-resume",
      label: "resume",
      judge: { provider: "recorded", promptVersion: "sprint-tissue@1", promptDigest },
      spawner: { kind: "recorded", enforcement: "none" },
      irOptions,
    }), clock);
    const stdout = ["SPRINT-EVIDENCE: first-done\n", "SPRINT-EVIDENCE: second-done\n"];
    const fixtures = chain.steps.map((step, ordinal) => ({
      key: canonicalRequestKey({
        chainNoun: chain.noun,
        stepNoun: step.noun,
        ordinal,
        tissue: step.tissue,
        evidence: [`${step.noun}-done`],
        exitCode: 0,
        signal: null,
        timedOut: false,
        stdoutDigest: hash(stdout[ordinal]!),
        stderrDigest: hash(""),
        stdoutExcerpt: stdout[ordinal]!,
        promptVersion: "sprint-tissue@1",
      }),
      verdict: "pass" as const,
      rationale: "recorded pass",
    }));
    const successfulSpawns = [0, 0];
    let interrupted = false;
    const spawner = {
      kind: "recorded" as const,
      spawn(request: { readonly args: readonly string[] }) {
        const ordinal = request.args[0]!.endsWith("first.mjs") ? 0 : 1;
        if (ordinal === 1 && !interrupted) {
          interrupted = true;
          throw new Error("simulated process interruption");
        }
        successfulSpawns[ordinal] += 1;
        return { exitCode: 0, signal: null, stdout: stdout[ordinal]!, stderr: "", timedOut: false };
      },
    };
    const store = new RunStore({ db: ":memory:", env: {} });
    expect(() => startRun(chain, manifest, {
      spawner,
      judge: recordedJudge(fixtures, clock, promptDigest),
      clock,
      store,
      readArtifact: () => bytes,
    })).toThrow("simulated process interruption");
    const report = startRun(chain, manifest, {
      spawner,
      judge: recordedJudge(fixtures, clock, promptDigest),
      clock,
      store,
      readArtifact: () => bytes,
    }, { resume: true });
    expect(report.status).toBe("passed");
    expect(report.steps.map((step) => step.reused)).toEqual([true, false]);
    expect(successfulSpawns).toEqual([1, 1]);
    store.close();
  });
});
