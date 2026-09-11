import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { readReadings } from "../harness/evidence.ts";
import { generatedStamp, inspect, measure, measureInstruments, readJsonl, report } from "./instrument-health.ts";

const NOW = "2026-09-08T18:00:00Z";
const nowMs = Date.parse(NOW);
const SPINE = resolve(import.meta.dir, "instrument-health.ts");

function root(): string {
  const r = mkdtempSync(join(tmpdir(), "ss-ih-"));
  mkdirSync(join(r, ".renown", "analysis"), { recursive: true });
  mkdirSync(join(r, "fleet", "reports"), { recursive: true });
  mkdirSync(join(r, "research", "x"), { recursive: true });
  mkdirSync(join(r, "packages", "p", "test", "fixtures"), { recursive: true });
  mkdirSync(join(r, "node_modules", "dep"), { recursive: true });
  // seventy-style: rows exist, judge fields null -> unjudged; fresh
  writeFileSync(join(r, ".renown", "analysis", "optimal-sets.jsonl"), [1, 2, 3].map((i) => JSON.stringify({ query: `q${i}`, optimal: null, judge: null, timestamp: "2026-09-08T12:00:00Z" })).join("\n") + "\n");
  // a history ledger whose newest row is a month old -> stale
  writeFileSync(join(r, "fleet", "reports", "history.jsonl"), JSON.stringify({ generatedAt: "2026-08-01T00:00:00Z", n: 1 }) + "\n" + JSON.stringify({ generatedAt: "2026-08-05T00:00:00Z", n: 2 }) + "\n");
  // a fresh ledger with no judge declaration -> neither
  writeFileSync(join(r, "fleet", "reports", "signals.jsonl"), JSON.stringify({ ts: "2026-09-08T17:00:00Z" }) + "\n");
  // a generated artifact, stale
  writeFileSync(join(r, "research", "x", "leaderboard.rn"), "#!renown/1.1\n# L\n\n{<record: leaderboard\ngenerated: 2026-08-20T00:00:00Z\n^l>}\n");
  // an ordinary renown file: not an instrument
  writeFileSync(join(r, "research", "x", "prose.rn"), "#!renown/1.1\n# P\n\n{<hello ^x>}\n");
  // fixtures and dependencies never count
  writeFileSync(join(r, "packages", "p", "test", "fixtures", "optimal-sets.jsonl"), JSON.stringify({ optimal: null, judge: null }) + "\n");
  writeFileSync(join(r, "node_modules", "dep", "data.jsonl"), JSON.stringify({ optimal: null }) + "\n");
  return r;
}

describe("instrument-health", () => {
  test("finds the unjudged ledger, the stale ledger and the stale generated artifact, and nothing in fixtures or dependencies", () => {
    const r = root();
    const instruments = measureInstruments(r, nowMs, 7);
    expect(instruments.map((i) => i.path)).toEqual([".renown/analysis/optimal-sets.jsonl", "fleet/reports/history.jsonl", "fleet/reports/signals.jsonl", "research/x/leaderboard.rn"]);
    const byPath = Object.fromEntries(instruments.map((i) => [i.path, i]));
    expect(byPath[".renown/analysis/optimal-sets.jsonl"]).toMatchObject({ rows: 3, judged: 0, unjudged: true, stale: false, ageDays: 0 });
    expect(byPath["fleet/reports/history.jsonl"]).toMatchObject({ rows: 2, judged: null, unjudged: false, stale: true, ageDays: 34 });
    expect(byPath["fleet/reports/signals.jsonl"]).toMatchObject({ rows: 1, judged: null, unjudged: false, stale: false });
    expect(byPath["research/x/leaderboard.rn"]).toMatchObject({ kind: "generated", stale: true, ageDays: 19 });
    const rep = report(instruments, 7);
    expect(rep.value).toBe(3);
    expect(rep.evidence.sort()).toEqual(["measured", "stale-instrument-present", "unjudged-instrument-present"]);
    expect(rep.summary["unjudged-names"]).toBe("optimal-sets.jsonl");
    expect(rep.summary["stale-names"]).toBe("history.jsonl,leaderboard.rn");
    expect(rep.summary["oldest-age"]).toBe("over-a-month");
    expect(rep.fields["renown-analysis-optimal-sets-judged"]).toBe(0);
    expect(rep.fields["fleet-reports-history-age-days"]).toBe(34);
  });

  test("the stale window moves the count, and a judged ledger is not unjudged", () => {
    const r = root();
    expect(report(measureInstruments(r, nowMs, 60), 60).value).toBe(1); // only the unjudged one remains
    writeFileSync(join(r, ".renown", "analysis", "optimal-sets.jsonl"), [1, 2, 3].map((i) => JSON.stringify({ query: `q${i}`, optimal: ["a"], judge: "opus", timestamp: "2026-09-08T12:00:00Z" })).join("\n") + "\n");
    const rep = report(measureInstruments(r, nowMs, 60), 60);
    expect(rep.value).toBe(0);
    expect(rep.evidence).toEqual(["measured"]);
    expect(rep.summary["unjudged-names"]).toBe("none");
  });

  test("helpers: malformed jsonl lines are counted not thrown, and a generated stamp is read from the head", () => {
    expect(readJsonl('{"a":1}\nnot json\n\n{"b":2}\n')).toEqual({ rows: [{ a: 1 }, { b: 2 }], malformed: 1 });
    expect(generatedStamp("#!renown/1.1\n# x\n\n{<record: r\ngenerated: 2026-09-01T00:00:00Z\n^r>}")).toBe(Date.parse("2026-09-01T00:00:00Z"));
    expect(generatedStamp("no stamp")).toBeNull();
    const r = root();
    expect(inspect(r, "research/x/prose.rn", nowMs, 7)).toBeNull();
  });

  test("the CLI prints byte-identical stdout on two runs over one state and appends one reading per run", () => {
    const r = root();
    const ledger = join(r, "readings", "instrument-health.rn");
    const run = () => Bun.spawnSync(["bun", "run", SPINE, "--root", r, "--ledger", ledger, "--now", NOW]);
    const a = run();
    const b = run();
    expect(a.exitCode).toBe(0);
    const outA = new TextDecoder().decode(a.stdout);
    expect(outA).toBe(new TextDecoder().decode(b.stdout));
    expect(outA).toContain("SPRINT-EVIDENCE: measured\n");
    expect(outA).toContain("SPRINT-EVIDENCE: unjudged-instrument-present\n");
    expect(outA).toContain("value: 3\n");
    expect(outA).not.toContain(NOW);
    const readings = readReadings(ledger);
    expect(readings).toHaveLength(2);
    expect(readings[0]!.at).toBe(NOW);
    expect(readings[0]!.value).toBe(3);
    expect(readings[0]!.inputsDigest).toBe(readings[1]!.inputsDigest);
    const dry = Bun.spawnSync(["bun", "run", SPINE, "--root", r, "--no-ledger", "--now", NOW]);
    expect(dry.exitCode).toBe(0);
    expect(readReadings(ledger)).toHaveLength(2);
    expect(existsSync(join(r, "research", "stack-sprints"))).toBe(false);
  });

  test("a missing root is a spine failure with no measured tag", () => {
    expect(() => measure({ root: "/nope/never", ledger: null, now: NOW, json: false, rest: {} })).toThrow(/does not exist/);
    const proc = Bun.spawnSync(["bun", "run", SPINE, "--root", "/nope/never", "--no-ledger"]);
    expect(proc.exitCode).toBe(1);
    expect(new TextDecoder().decode(proc.stdout)).not.toContain("SPRINT-EVIDENCE");
  });

  test("against this repository the seventy-record ledger is unjudged", () => {
    const repo = resolve(import.meta.dir, "..", "..", "..");
    const ledger = join(repo, ".renown", "analysis", "optimal-sets.jsonl");
    if (!existsSync(ledger)) return; // the ledger is untracked; a fresh clone has none
    const i = inspect(repo, ".renown/analysis/optimal-sets.jsonl", nowMs, 7)!;
    expect(i.rows).toBeGreaterThan(0);
    expect(i.judged).toBe(0);
    expect(i.unjudged).toBe(true);
    expect(readFileSync(ledger, "utf8")).toContain('"judge":null');
  });
});
