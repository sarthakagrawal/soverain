import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { writeChains } from "./chains.ts";
import { fixtureRoot } from "./chains.test.ts";
import { currentSpine } from "./ratchet.ts";
import {
  HEADLESS_EDITS,
  applyEdits,
  extractLastObject,
  judgePromptTemplate,
  openRequests,
  parseLimit,
  parseReply,
  renderJudgePromptFor,
  runJudge,
  systemSpawn,
  type SpawnJudge,
} from "./judge-run.ts";

const REPO = resolve(import.meta.dir, "..", "..", "..");
const FAKE = join(REPO, "research", "stack-sprints", "harness", "fixtures", "fake-judge.sh");
const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);
const KEY_C = "c".repeat(64);
const KEY_D = "d".repeat(64);

/** A request file in the shape cycle.ts writes, minus the two fenced blocks a judge reads. */
function writeRequest(root: string, stem: string, key: string, spineDigest: string, noun = "probe"): void {
  const dir = join(root, "research", "stack-sprints", "requests");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${stem}.rn`),
    [
      "#!renown/1.1",
      `# Judgment request — ${noun}`,
      "",
      "{<record: judgment-request",
      "schema: soverain/stack-sprints-request@1",
      `sprint: ${noun}`,
      `key: ${key}`,
      "ordinal: 0",
      "evidence: measured",
      "tissue-digest: none",
      "inputs-digest: none",
      `spine-digest: ${spineDigest}`,
      "exit-code: 0",
      `answer: write research/stack-sprints/judgments/${stem}.json`,
      "^judgment-request ^open>}",
      "",
    ].join("\n"),
    "utf8",
  );
}

function writeJudgment(root: string, stem: string, key: string): void {
  const dir = join(root, "research", "stack-sprints", "judgments");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${stem}.json`), JSON.stringify({ key, verdict: "pass", rationale: "already answered" }, null, 2) + "\n", "utf8");
}

/** A fixture root with a real pinned chain, so `currentSpine` is exercised rather than stubbed. */
function pinnedRoot(): { root: string; spine: string } {
  const root = fixtureRoot();
  writeChains(root);
  const spine = currentSpine(root, "probe");
  if (spine === null) throw new Error("fixture chain did not pin a spine");
  return { root, spine };
}

/** systemSpawn, counted — the real binary path, so a spawn the loop skips is a spawn the count misses. */
function counting(): { spawn: SpawnJudge; calls: () => number } {
  let n = 0;
  const spawn: SpawnJudge = (command, args, opts) => {
    n++;
    return systemSpawn(command, args, opts);
  };
  return { spawn, calls: () => n };
}

function withMode<T>(mode: string, fn: () => T): T {
  const before = process.env["FAKE_JUDGE_MODE"];
  process.env["FAKE_JUDGE_MODE"] = mode;
  try {
    return fn();
  } finally {
    if (before === undefined) delete process.env["FAKE_JUDGE_MODE"];
    else process.env["FAKE_JUDGE_MODE"] = before;
  }
}

describe("the open-request list", () => {
  /** Kills a constant-returning stub and a dropped spine-digest comparison. */
  test("lists only open requests of the current spine", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-answered", KEY_A, spine);
    writeJudgment(root, "probe-answered", KEY_A);
    writeRequest(root, "probe-open", KEY_B, spine);
    writeRequest(root, "probe-retired", KEY_C, "0".repeat(64));

    const open = openRequests(root);
    expect(open.map((r) => r.stem)).toEqual(["probe-open"]);
    expect(open[0]!.key).toBe(KEY_B);
    expect(open[0]!.noun).toBe("probe");
  });
});

describe("the prompt", () => {
  /** Kills an edit whose anchor no longer matches: a silently unedited prompt would tell the judge to write a file it cannot write. */
  test("replaces the file-writing instruction and throws when an anchor is missing", () => {
    const template = judgePromptTemplate(REPO);
    expect(template).toContain("STANDING PREAMBLE");
    const edited = applyEdits(template, HEADLESS_EDITS);
    expect(edited).not.toContain("Answer the tissue's question with ONE JSON object written to the path");
    expect(edited).toContain("ENTIRE reply");
    expect(edited).toContain("SPRINT-COMMISSION-WOULD-BE: ");
    expect(() => applyEdits("nothing to anchor on", HEADLESS_EDITS)).toThrow(/anchor/i);
  });

  test("the rendered prompt names the request, the worktree and the read-only route", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-open", KEY_B, spine);
    const prompt = renderJudgePromptFor(judgePromptTemplate(REPO), openRequests(root)[0]!, root);
    expect(prompt).toContain("research/stack-sprints/requests/probe-open.rn");
    expect(prompt).toContain(root);
    expect(prompt).toContain("Read, Grep and Glob");
  });
});

describe("the parse", () => {
  /** Kills a whole-stdout JSON.parse: the envelope's own braces would win. */
  test("extracts the last balanced object and ignores braces inside strings", () => {
    expect(extractLastObject('first {"a":1} then {"b":2}')).toBe('{"b":2}');
    expect(extractLastObject('{"s":"a } b","v":"x"}')).toBe('{"s":"a } b","v":"x"}');
    expect(extractLastObject('{"s":"tail \\" } still in string"}')).toBe('{"s":"tail \\" } still in string"}');
    expect(extractLastObject("no object here")).toBeNull();
  });

  test("rejects a reply that is not the two-key object, and names why", () => {
    const envelope = (result: string) => JSON.stringify({ type: "result", result });
    expect(parseReply(envelope('{"verdict":"fail","rationale":"because"}'), KEY_A)).toEqual({ ok: true, value: { verdict: "fail", rationale: "because" } });
    expect(parseReply(envelope("prose and no object at all"), KEY_A).ok).toBe(false);
    expect(parseReply(envelope('{"verdict":"maybe","rationale":"x"}'), KEY_A).ok).toBe(false);
    expect(parseReply(envelope('{"verdict":"fail"}'), KEY_A).ok).toBe(false);
    expect(parseReply(envelope('{"verdict":"fail","rationale":"x","extra":1}'), KEY_A).ok).toBe(false);
    expect(parseReply("not an envelope", KEY_A).ok).toBe(false);
    // The request's own key is the same fact, not a third one: tolerated when it matches, rejected when it does not.
    expect(parseReply(envelope(`{"key":"${KEY_A}","verdict":"pass","rationale":"x"}`), KEY_A).ok).toBe(true);
    expect(parseReply(envelope(`{"key":"${KEY_B}","verdict":"pass","rationale":"x"}`), KEY_A).ok).toBe(false);
  });
});

describe("the loop", () => {
  /** Kills a stub that returns without writing. */
  test("writes a judgment from a valid reply, with the key copied and provenance stamped", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-open", KEY_B, spine);
    const report = withMode("valid", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 1, agent: "test-principal" }));

    expect(report.spawned).toBe(1);
    expect(report.rejected).toEqual([]);
    expect(report.written).toEqual(["research/stack-sprints/judgments/probe-open.json"]);
    const written = JSON.parse(readFileSync(join(root, "research", "stack-sprints", "judgments", "probe-open.json"), "utf8")) as Record<string, unknown>;
    expect(written["key"]).toBe(KEY_B);
    expect(written["verdict"]).toBe("fail");
    const p = written["provenance"] as Record<string, unknown>;
    expect(p["adapter"]).toBe("command");
    expect(p["agent"]).toBe("test-principal");
    expect(p["promptVersion"]).toBe("sprint-tissue@1");
    expect(p["promptDigest"]).toMatch(/^[0-9a-f]{64}$/);
    expect(p["at"]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  /** Kills a dropped guard that would record an abstain where the model said nothing usable. */
  test("writes nothing on a malformed reply", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-open", KEY_B, spine);
    const report = withMode("prose-only", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 1 }));

    expect(report.spawned).toBe(1);
    expect(report.written).toEqual([]);
    expect(report.rejected.map((r) => r.stem)).toEqual(["probe-open"]);
    expect(report.rejected[0]!.reason.length).toBeGreaterThan(0);
    expect(existsSync(join(root, "research", "stack-sprints", "judgments", "probe-open.json"))).toBe(false);
  });

  /** Kills a whole-stdout JSON.parse in the loop rather than in the parser. */
  test("extracts the object when prose surrounds it", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-open", KEY_B, spine);
    const report = withMode("prose-wrapped", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 1 }));

    expect(report.rejected).toEqual([]);
    const written = JSON.parse(readFileSync(join(root, "research", "stack-sprints", "judgments", "probe-open.json"), "utf8")) as Record<string, unknown>;
    expect(written["verdict"]).toBe("pass");
  });

  /** Kills a skipped already-answered branch. */
  test("is idempotent: a second run over the same tree spawns nothing", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-open", KEY_B, spine);
    const { spawn, calls } = counting();
    withMode("valid", () => {
      runJudge({ root, promptRoot: REPO, command: FAKE, limit: 1, spawn });
      runJudge({ root, promptRoot: REPO, command: FAKE, limit: 1, spawn });
    });
    expect(calls()).toBe(1);
  });

  /** Kills a dropped HALT guard. */
  test("honours HALT", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-open", KEY_B, spine);
    mkdirSync(join(root, "research", "stack-sprints", "harness"), { recursive: true });
    writeFileSync(join(root, "research", "stack-sprints", "harness", "HALT"), "stop\n", "utf8");
    const { spawn, calls } = counting();
    const report = withMode("valid", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 1, spawn }));

    expect(report.halted).toBe(true);
    expect(calls()).toBe(0);
    expect(report.written).toEqual([]);
    rmSync(join(root, "research", "stack-sprints", "harness", "HALT"));
  });

  /** Kills a flipped comparison in the limit check. */
  test("respects the limit", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-one", KEY_B, spine);
    writeRequest(root, "probe-two", KEY_C, spine);
    writeRequest(root, "probe-three", KEY_D, spine);
    const { spawn, calls } = counting();
    const report = withMode("valid", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 1, spawn }));

    expect(report.considered).toBe(3);
    expect(calls()).toBe(1);
    expect(report.written.length).toBe(1);
  });

  /** Kills a dry-run flag that is read but not obeyed. */
  test("dry-run spawns nothing and renders the prompt", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-open", KEY_B, spine);
    const { spawn, calls } = counting();
    const report = withMode("valid", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 1, dryRun: true, spawn }));

    expect(calls()).toBe(0);
    expect(report.written).toEqual([]);
    expect(report.rendered.length).toBe(1);
    expect(report.rendered[0]!.prompt).toContain("ENTIRE reply");
    expect(existsSync(join(root, "research", "stack-sprints", "judgments", "probe-open.json"))).toBe(false);
  });

  /** Kills a dropped flag: the route's whole permission surface is these five arguments. */
  test("the call carries the documented flags, the root and the prompt", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-open", KEY_B, spine);
    const log = join(root, "argv.log");
    const before = process.env["FAKE_JUDGE_LOG"];
    process.env["FAKE_JUDGE_LOG"] = log;
    try {
      withMode("valid", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 1 }));
    } finally {
      if (before === undefined) delete process.env["FAKE_JUDGE_LOG"];
      else process.env["FAKE_JUDGE_LOG"] = before;
    }
    const argv = readFileSync(log, "utf8").split("\n");
    expect(argv[0]).toBe("-p");
    expect(argv).toContain("--output-format");
    expect(argv).toContain("json");
    expect(argv).toContain("--permission-mode");
    expect(argv).toContain("dontAsk");
    expect(argv).toContain("--allowedTools");
    expect(argv).toContain("Read,Grep,Glob");
    expect(argv).toContain("--add-dir");
    expect(argv).toContain(root);
    expect(argv).toContain("--max-turns");
    expect(argv).not.toContain("--max-budget-usd");
    expect(argv).not.toContain("--json-schema");
  });

  /** Kills a loop that treats a failed spawn as an abstain rather than as a rejection. */
  test("a non-zero exit is a rejection, not a verdict", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-open", KEY_B, spine);
    const report = withMode("nonzero", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 1 }));

    expect(report.written).toEqual([]);
    expect(report.rejected.map((r) => r.stem)).toEqual(["probe-open"]);
    expect(report.rejected[0]!.reason).toContain("exit");
  });

  /** Kills a --stem flag that is read but not used to select. */
  test("--stem answers exactly the named request", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-one", KEY_B, spine);
    writeRequest(root, "probe-two", KEY_C, spine);
    const report = withMode("valid", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 5, stem: "probe-two" }));

    expect(report.written).toEqual(["research/stack-sprints/judgments/probe-two.json"]);
  });

  /**
   * N-1 of the 2026-09-09 merge gate: the fixture's stems prefixed nothing, so a selection by
   * `startsWith` survived the suite. The code was exact; nothing held it to that.
   */
  test("--stem matches a whole stem and never a prefix of another", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe", KEY_B, spine);
    writeRequest(root, "probe-two", KEY_C, spine);
    const report = withMode("valid", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 5, stem: "probe" }));

    expect(report.written).toEqual(["research/stack-sprints/judgments/probe.json"]);
    expect(report.spawned).toBe(1);
    expect(existsSync(join(root, "research", "stack-sprints", "judgments", "probe-two.json"))).toBe(false);
  });

  /** N-4: a --stem naming a request that is not open printed the same line as a --stem that worked. */
  test("a --stem that selects nothing is named, not silently ignored", () => {
    const { root, spine } = pinnedRoot();
    writeRequest(root, "probe-one", KEY_B, spine);
    const missed = withMode("valid", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 5, stem: "probe-nine" }));

    expect(missed.stemNotOpen).toBe("probe-nine");
    expect(missed.spawned).toBe(0);
    expect(missed.written).toEqual([]);
    expect(missed.considered).toBe(1); // there WAS an open request; this stem was not it

    const hit = withMode("valid", () => runJudge({ root, promptRoot: REPO, command: FAKE, limit: 5, stem: "probe-one" }));
    expect(hit.stemNotOpen).toBeNull();
    expect(hit.written).toHaveLength(1);
  });

  /** N-4: a non-numeric --limit became NaN, sliced nothing, and exited 0 as if it had chosen to. */
  test("--limit is a non-negative integer or it is refused", () => {
    expect(parseLimit(undefined)).toEqual({ ok: true, value: 1 });
    expect(parseLimit("0")).toEqual({ ok: true, value: 0 });
    expect(parseLimit("12")).toEqual({ ok: true, value: 12 });
    for (const bad of ["", " ", "-1", "1.5", "one", "1e3", "0x2", "2 "]) expect(parseLimit(bad).ok).toBe(false);
    const refused = parseLimit("one");
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.message).toContain("non-negative integer");
  });
});
