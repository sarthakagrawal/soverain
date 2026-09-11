import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { has } from "../../../packages/soverain-kernel/src/index.ts";
import { RunStore, canonicalChain, draftManifest, freezeManifest, sprintChain, sprintStep, type Clock, type IsoUtcTimestamp, type Sha256Hex } from "../../../packages/sprint-core/src/index.ts";
import { IR_OPTIONS, promptDigest } from "./cycle.ts";
import { CARRIED_MARKER, candidates, declinedCandidates, gateOnlySteps, judgedFraction, readJudgmentFiles, readRequestFiles, renderRatchet, standing } from "./ratchet.ts";

const clock: Clock = { now: () => "2026-09-08T18:00:00Z" as IsoUtcTimestamp };

function root(): string {
  const r = mkdtempSync(join(tmpdir(), "ss-ratchet-"));
  mkdirSync(join(r, "research", "stack-sprints", "requests"), { recursive: true });
  mkdirSync(join(r, "research", "stack-sprints", "judgments"), { recursive: true });
  mkdirSync(join(r, "research", "stack-sprints", ".local"), { recursive: true });
  return r;
}

const key = (c: string) => c.repeat(64);

const SPINE = "f".repeat(64);

/** `state` is the reading's inputs digest as the cycle stamps it; omitted, the request predates the field. `spine` is the pinned spine's digest. */
function request(r: string, noun: string, k: string, evidence: string[], state: string | null = null, spine: string | null = SPINE): void {
  writeFileSync(
    join(r, "research", "stack-sprints", "requests", `${noun}-${k.slice(0, 8)}.rn`),
    `#!renown/1.1\n# r\n\n{<record: judgment-request\nschema: soverain/stack-sprints-request@1\nsprint: ${noun}\nkey: ${k}\nordinal: 0\nevidence: ${evidence.join(" ")}\n${state === null ? "" : `inputs-digest: ${state}\n`}${spine === null ? "" : `spine-digest: ${spine}\n`}^judgment-request ^open>}\n`,
  );
}

/** Pin a chain for `noun` whose spine digest is `digest`, so the ratchet knows which spine is current. */
function chain(r: string, noun: string, digest: string): void {
  mkdirSync(join(r, "research", "stack-sprints", "chains"), { recursive: true });
  const c = sprintChain(noun, [sprintStep({ noun, spine: { artifact: `research/stack-sprints/spines/${noun}.ts`, digest: digest as Sha256Hex }, tissue: "t", print: has("evidence", "measured") })]);
  writeFileSync(join(r, "research", "stack-sprints", "chains", `${noun}.sprint.json`), canonicalChain(c));
}

function judgment(r: string, noun: string, k: string, verdict: string, carried = false): void {
  writeFileSync(
    join(r, "research", "stack-sprints", "judgments", `${noun}-${k.slice(0, 8)}.json`),
    JSON.stringify({ key: k, verdict, rationale: carried ? `${CARRIED_MARKER}abcdef01 on identical evidence\noriginal` : "original" }),
  );
}

function store(r: string): RunStore {
  return new RunStore({ db: join(r, "research", "stack-sprints", ".local", "runs.db"), env: {} });
}

function gateStep(s: RunStore, noun: string, label: string, evidence: string[]): void {
  const chain = sprintChain(noun, [sprintStep({ noun, spine: { artifact: `${noun}.ts`, digest: "0".repeat(64) }, tissue: "t", print: has("evidence", "measured") })]);
  const manifest = freezeManifest(
    draftManifest(chain, { workspace: "/w", label, judge: { provider: "recorded", promptVersion: "sprint-tissue@1", promptDigest: promptDigest() }, spawner: { kind: "system", enforcement: "none" }, irOptions: IR_OPTIONS }),
    clock,
  );
  s.openRun(manifest, clock);
  s.recordStep({
    runId: manifest.runId,
    ordinal: 0,
    noun: chain.steps[0]!.noun,
    spineDigest: "0".repeat(64) as Sha256Hex,
    status: "failed",
    gate: false,
    exitCode: 0,
    signal: null,
    timedOut: false,
    stdoutDigest: null,
    stderrDigest: null,
    evidence: Object.freeze([...evidence]),
    ignoredEvidence: 0,
    judgeVerdict: null,
    judgeReason: null,
    judgment: null,
    startedAt: clock.now(),
    endedAt: clock.now(),
  });
  s.closeRun(manifest.runId, "failed", clock);
}

describe("the ratchet", () => {
  test("a standing FAIL held over three distinct states, carries included, is a candidate naming the fail-on line; a dissent, a short run, or three decisions over one state is not", () => {
    const r = root();
    for (const n of ["probe", "other", "churn"]) chain(r, n, SPINE);
    request(r, "probe", key("a"), ["measured", "stale-instrument-present"], "s1");
    judgment(r, "probe", key("a"), "fail");
    request(r, "probe", key("b"), ["stale-instrument-present", "measured"], "s2"); // order must not matter
    judgment(r, "probe", key("b"), "fail", true);
    request(r, "probe", key("c"), ["measured", "stale-instrument-present"], "s3");
    judgment(r, "probe", key("c"), "fail", true);
    request(r, "probe", key("d"), ["measured"], "s4");
    judgment(r, "probe", key("d"), "pass");
    request(r, "probe", key("e"), ["measured"], "s5");
    judgment(r, "probe", key("e"), "pass", true);
    request(r, "other", key("1"), ["measured", "late"], "s1");
    judgment(r, "other", key("1"), "fail");
    request(r, "other", key("2"), ["measured", "late"], "s2");
    judgment(r, "other", key("2"), "pass"); // a dissenting original
    request(r, "other", key("3"), ["measured", "late"], "s3");
    judgment(r, "other", key("3"), "fail", true);
    request(r, "other", key("4"), ["measured", "late"], "s4"); // open, never judged
    request(r, "churn", key("6"), ["measured", "slow"], "s1"); // three keys, one unchanged tree
    judgment(r, "churn", key("6"), "fail");
    request(r, "churn", key("7"), ["measured", "slow"], "s1");
    judgment(r, "churn", key("7"), "fail", true);
    request(r, "churn", key("8"), ["measured", "slow"], "s1");
    judgment(r, "churn", key("8"), "fail", true);
    const c = candidates(r, 3);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ sprint: "probe", spine: SPINE, verdict: "fail", count: 3, states: 3, evidence: ["measured", "stale-instrument-present"], rule: "fail-on: stale-instrument-present" });
    expect(candidates(r, 4)).toHaveLength(0);
    chain(r, "probe", "e".repeat(64)); // the spine was re-pinned: the old standing promotes nothing for the new instrument
    expect(candidates(r, 3)).toHaveLength(0);
    chain(r, "probe", SPINE);
    writeFileSync(
      join(r, "research", "stack-sprints", "declined.rn"),
      "#!renown/1.1\n# d\n\n{<record: declined-candidate\nsprint: probe\nevidence: stale-instrument-present measured\nreason: the instrument is wrong\nby: fable-5.1\non: 2026-09-08\n^declined-candidate>}\n",
    );
    expect(candidates(r, 3)).toHaveLength(0); // declined: reported, never offered
    const d = declinedCandidates(r, 3);
    expect(d).toHaveLength(1);
    expect(d[0]!.declined).toMatchObject({ reason: "the instrument is wrong", by: "fable-5.1" });
    expect(renderRatchet(candidates(r, 3), judgedFraction(r, store(r)), "2026-09-08T18:00:00Z", 3, standing(r), d)).toContain("record: ratchet-declined");
    expect(standing(r).map((g) => [g.sprint, g.evidence.join(" "), g.originals.join(" "), g.carried, g.states])).toEqual([
      ["churn", "measured slow", "fail", 2, 1],
      ["other", "late measured", "fail pass", 1, 3],
      ["probe", "measured", "pass", 1, 2],
      ["probe", "measured stale-instrument-present", "fail", 2, 3],
    ]);
    expect(readRequestFiles(r)).toHaveLength(12);
    expect(readJudgmentFiles(r).filter((j) => j.carried)).toHaveLength(6);
  });

  test("a pass never becomes a fail-on line, a fail on bare measured has nothing to promote, a mis-named judgment file is ignored, and a request that predates the state field counts as its own state", () => {
    const r = root();
    for (const n of ["probe", "other", "legacy"]) chain(r, n, SPINE);
    for (const k of ["a", "b", "c"]) {
      request(r, "probe", key(k), ["measured"], "s1");
      judgment(r, "probe", key(k), "fail", k !== "a");
    }
    for (const k of ["d", "e", "f"]) {
      request(r, "other", key(k), ["measured", "slow"], `s${k}`);
      judgment(r, "other", key(k), "pass", k !== "d");
    }
    for (const k of ["1", "2", "3"]) {
      request(r, "legacy", key(k), ["measured", "slow"], null, SPINE); // no inputs-digest line at all: each key is its own state
      judgment(r, "legacy", key(k), "fail", k !== "1");
    }
    for (const k of ["4", "5", "6"]) {
      request(r, "older", key(k), ["measured", "slow"], `s${k}`, null); // no spine-digest line: a legacy standing, never a candidate
      judgment(r, "older", key(k), "fail", k !== "4");
    }
    writeFileSync(join(r, "research", "stack-sprints", "judgments", "probe-zzzzzzzz.json"), JSON.stringify({ key: key("9"), verdict: "fail", rationale: "" }));
    expect(candidates(r, 3)).toMatchObject([{ sprint: "legacy", spine: SPINE, count: 3, states: 3, rule: "fail-on: slow" }]);
    expect(standing(r).find((g) => g.sprint === "older")).toMatchObject({ spine: "legacy", states: 3 });
    expect(readJudgmentFiles(r)).toHaveLength(12);
  });

  test("the judged fraction counts judgment files and open requests, with gate-only decisions from the store", () => {
    const r = root();
    chain(r, "probe", SPINE);
    request(r, "probe", key("a"), ["measured"], "s1");
    judgment(r, "probe", key("a"), "pass");
    request(r, "probe", key("b"), ["measured"], "s1");
    judgment(r, "probe", key("b"), "pass", true);
    request(r, "probe", key("c"), ["measured"], "s2"); // open
    request(r, "probe", key("f"), ["measured"], "s3", "e".repeat(64)); // open, but asked of a spine the chain no longer pins: closed by the re-pin
    const s = store(r);
    gateStep(s, "probe", "d", []); // a spine failure: not a decision about the stack
    gateStep(s, "probe", "e", ["measured", "bad"]); // the gate failed on a fail-on tag: a decision
    expect(gateOnlySteps(s)).toBe(1);
    const f = judgedFraction(r, s);
    expect(f).toEqual({ judged: 1, carried: 1, blocked: 1, gateOnly: 1, total: 4 });
    const text = renderRatchet(candidates(r, 3), f, "2026-09-08T18:00:00Z", 3, standing(r));
    expect(text).toContain("judged-fraction: 0.500");
    expect(text).toContain("carried: 1");
    expect(text).toContain("gate-only: 1");
    expect(text).toContain("candidates: 0");
    expect(text).toContain("record: standing");
    expect(text).toContain("states: 1"); // two decisions, one tree
    s.close();
  });
});
