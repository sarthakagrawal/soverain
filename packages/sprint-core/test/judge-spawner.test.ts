import { describe, expect, test } from "bun:test";
import {
  EVIDENCE_MARKER,
  JUDGE_INTERLOCK_ENV,
  PROMPT_VERSION,
  SprintError,
  canonicalRequestKey,
  collectEvidence,
  collectProposals,
  commandJudge,
  recordedJudge,
  spawnKey,
  stepEnv,
  type Clock,
  type IsoUtcTimestamp,
  type JudgeRequest,
  type Sha256Hex,
  type Spawner,
} from "../src/index.js";

const clock: Clock = { now: () => "2026-08-18T12:00:00Z" as IsoUtcTimestamp };
const promptDigest = "b".repeat(64) as Sha256Hex;
const request: JudgeRequest = {
  chainNoun: "hello" as JudgeRequest["chainNoun"],
  stepNoun: "greet" as JudgeRequest["stepNoun"],
  ordinal: 0,
  tissue: "A greeting occurred.",
  evidence: ["greeted"],
  exitCode: 0,
  signal: null,
  timedOut: false,
  stdoutDigest: "a".repeat(64) as Sha256Hex,
  stderrDigest: "c".repeat(64) as Sha256Hex,
  stdoutExcerpt: `${EVIDENCE_MARKER}greeted`,
  promptVersion: PROMPT_VERSION,
};

describe("evidence, spawning, and judgment", () => {
  test("evidence is exact, sorted, deduplicated, and honest about malformed markers", () => {
    expect(collectEvidence("SPRINT-EVIDENCE: zed\nSPRINT-EVIDENCE: greeted\nSPRINT-EVIDENCE: greeted\n")).toEqual({ tags: ["greeted", "zed"], ignored: 0 });
    expect(collectEvidence("SPRINT-EVIDENCE: Greeted\n")).toEqual({ tags: [], ignored: 1 });
  });

  test("spawn keys exclude cwd and environment", () => {
    const first = spawnKey({ command: "/usr/bin/node", args: ["/tmp/a/step.mjs"], cwd: "/tmp/a", env: { SECRET: "one" }, timeoutMs: 10 });
    const second = spawnKey({ command: "/opt/node", args: ["/tmp/b/step.mjs"], cwd: "/tmp/b", env: { SECRET: "two" }, timeoutMs: 10 });
    expect(first).toBe(second);
  });

  test("child environment is an exact allowlist plus sprint facts", () => {
    const env = stepEnv({ env: { PATH: "/bin", SECRET: "no", SPRINT_JUDGE: "command" }, runId: "run:x", chainNoun: "hello", stepNoun: "greet", ordinal: 0, workspace: "/tmp/ws" });
    expect(env).toEqual({ PATH: "/bin", SPRINT_RUN_ID: "run:x", SPRINT_CHAIN: "hello", SPRINT_STEP: "greet", SPRINT_ORDINAL: "0", SPRINT_WORKSPACE: "/tmp/ws" });
  });

  test("missing recorded judgment abstains", () => {
    expect(recordedJudge([], clock, promptDigest).judge(request)).toMatchObject({ verdict: "abstain", reason: "no-fixture" });
  });

  test("recorded judgment resolves by the whole canonical request", () => {
    const judge = recordedJudge([{ key: canonicalRequestKey(request), verdict: "pass", rationale: "settled" }], clock, promptDigest);
    expect(judge.judge(request)).toMatchObject({ verdict: "pass", reason: "judged", rationale: "settled" });
  });

  test("command judgment is interlocked before spawning", () => {
    let calls = 0;
    const spawner: Spawner = { kind: "recorded", spawn: () => { calls += 1; throw new Error("must not run"); } };
    expect(() => commandJudge({ env: {}, spawner, clock, promptDigest, promptText: "{{TISSUE}}" })).toThrow(SprintError);
    expect(calls).toBe(0);
  });

  test.each(["not json", '{"verdict":"pass","rationale":"x","extra":true}', '{"verdict":"maybe","rationale":"x"}', ""])(
    "malformed command output abstains: %s",
    (stdout) => {
      const spawner: Spawner = { kind: "recorded", spawn: () => ({ exitCode: 0, signal: null, stdout, stderr: "", timedOut: false }) };
      const judge = commandJudge({ env: { [JUDGE_INTERLOCK_ENV]: "command" }, spawner, clock, promptDigest, promptText: "{{TISSUE}}" });
      expect(judge.judge(request)).toMatchObject({ verdict: "abstain", reason: "invalid-output" });
    },
  );

  test("proposals are marker-anchored", () => {
    expect(collectProposals("no SPRINT-PROPOSAL: hidden\nSPRINT-PROPOSAL: make it smaller")).toEqual(["make it smaller"]);
  });
});
