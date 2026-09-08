import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { readReadings } from "../harness/evidence.ts";
import { analyzeText, classify, countIncidents, firstOffset, GREP_PATTERNS, listLogs, measure, measureLogs, normalizeModel, report } from "./prior-art-discipline.ts";

const NOW = "2026-09-08T19:00:00Z";
const SPINE = resolve(import.meta.dir, "prior-art-discipline.ts");

/** Five logs, three models, a README that must be skipped: two recall-first, two grep-first, one neither. */
function mixedRoot(): string {
  const r = mkdtempSync(join(tmpdir(), "ss-pad-"));
  const logs = join(r, "renown-agent-logs");
  mkdirSync(logs, { recursive: true });
  writeFileSync(join(logs, "README.rn"), "#!renown/1.1\n# README\n\nignored — never counted, even though this sentence says renown recall and also says grep.\n");
  writeFileSync(
    join(logs, "2026-09-01-0100-opus-5-recall-first.rn"),
    ["model: Claude Opus 5", "", 'Ran `renown recall --corpus repo "already built"` before doing anything else; only reached for `grep -R` afterward to confirm one filename.', ""].join("\n"),
  );
  writeFileSync(
    join(logs, "2026-09-01-0200-sonnet-5-grep-first.rn"),
    ["model: Claude Sonnet 5", "", "Reached for `grep -n TODO` first out of habit, and only afterward remembered to run `renown query --written` to check the registry.", ""].join("\n"),
  );
  writeFileSync(
    join(logs, "2026-09-01-0300-fable-5-1-recall-only.rn"),
    ["model: Claude Fable 5.1", "", "Used `bun run recall --sample 5` to check whether this had already shipped, and it had, so nothing else was needed.", ""].join("\n"),
  );
  writeFileSync(
    join(logs, "2026-09-01-0400-opus-5-grep-only.rn"),
    ["model: Claude Opus 5", "", "Went straight to `rg -n TODO` across the tree and never checked whether the question had already been answered.", ""].join("\n"),
  );
  writeFileSync(
    join(logs, "2026-09-01-0500-sonnet-5-neither.rn"),
    ["model: Claude Sonnet 5", "", "Read the file directly since it was already open in the editor and didn't run any search command at all.", ""].join("\n"),
  );
  return r;
}

/** Two logs, neither mentioning structure: the value is 0 and both threshold tags fire. */
function allGrepRoot(): string {
  const r = mkdtempSync(join(tmpdir(), "ss-pad-allgrep-"));
  const logs = join(r, "renown-agent-logs");
  mkdirSync(logs, { recursive: true });
  writeFileSync(join(logs, "2026-09-02-0100-haiku-4-5-a.rn"), ["model: Claude Haiku 4.5", "", "Jumped straight to `grep -R TODO` across the tree.", ""].join("\n"));
  writeFileSync(join(logs, "2026-09-02-0200-b.rn"), ["Used `find . -name '*.ts'` to locate the file instead of asking the index.", ""].join("\n"));
  return r;
}

function customLogsRoot(): string {
  const r = mkdtempSync(join(tmpdir(), "ss-pad-custom-"));
  const logs = join(r, "elsewhere", "session-logs");
  mkdirSync(logs, { recursive: true });
  writeFileSync(join(logs, "2026-09-01-0100-opus-5-a.rn"), ["model: Claude Opus 5", 'Used renown recall --corpus repo "x" first.', ""].join("\n"));
  writeFileSync(join(logs, "2026-09-01-0200-sonnet-5-b.rn"), ["model: Claude Sonnet 5", "Jumped to grep -R immediately.", ""].join("\n"));
  return r;
}

function noSearchRoot(): string {
  const r = mkdtempSync(join(tmpdir(), "ss-pad-nosearch-"));
  const logs = join(r, "renown-agent-logs");
  mkdirSync(logs, { recursive: true });
  writeFileSync(join(logs, "2026-09-01-0100-opus-5-quiet.rn"), ["model: Claude Opus 5", "", "Just read the file directly and moved on.", ""].join("\n"));
  return r;
}

function incidentsRoot(withFile: boolean): string {
  const r = mkdtempSync(join(tmpdir(), "ss-pad-inc-"));
  if (withFile) {
    const corpusDir = join(r, "research", "process-integrity", "corpus");
    mkdirSync(corpusDir, { recursive: true });
    const rec = (id: string, cls: string) =>
      ["{<record: incident", `id: ${id}`, "session: fixture-session", `class: ${cls}`, "severity: 1", "detected-by: self", "detection-lag: same-session", "recurrence-of: none", `evidence: fixture:${id}`, "rater: adjudicated", `^incident ^class-${cls}>}`, ""].join(
        "\n",
      );
    writeFileSync(
      join(corpusDir, "incidents.rn"),
      ["#!renown/1.1", "# Incidents fixture", "", rec("fixture-1", "rederivation"), rec("fixture-2", "rederivation"), rec("fixture-3", "retrieval-fallback"), rec("fixture-4", "notation-error")].join("\n"),
    );
  }
  return r;
}

describe("prior-art-discipline: pure helpers", () => {
  test("firstOffset measures bytes, not UTF-16 code units", () => {
    const text = "—grep here"; // em dash is 3 bytes in utf8, 1 UTF-16 code unit
    expect(text.indexOf("grep")).toBe(1);
    expect(firstOffset(text, GREP_PATTERNS)).toBe(3);
  });

  test("classify: recall-first, grep-first, neither, and a tie favors recall-first", () => {
    expect(classify(5, 10)).toBe("recall-first");
    expect(classify(10, 5)).toBe("grep-first");
    expect(classify(null, null)).toBe("neither");
    expect(classify(5, null)).toBe("recall-first");
    expect(classify(null, 5)).toBe("grep-first");
    expect(classify(5, 5)).toBe("recall-first");
  });

  test("a fenced command counts as the mention — fences are not stripped", () => {
    const text = ["Some narrative text with nothing to report yet.", "", "```", 'renown recall --corpus repo "already built?"', "```", "", "Later someone mentioned grep in passing, well after the fence."].join("\n");
    const a = analyzeText(text);
    expect(a.classification).toBe("recall-first");
    expect(a.structuredOffset).not.toBeNull();
    expect(a.grepOffset).not.toBeNull();
    expect(a.structuredOffset!).toBeLessThan(a.grepOffset!);
  });

  test("normalizeModel covers all six buckets", () => {
    expect(normalizeModel("Claude Opus 5")).toBe("opus");
    expect(normalizeModel("Claude Sonnet 5")).toBe("sonnet");
    expect(normalizeModel("Claude Fable 5.1")).toBe("fable");
    expect(normalizeModel("Claude Haiku 4.5")).toBe("haiku");
    expect(normalizeModel("claude-opus-5 then claude-sonnet-5")).toBe("mixed");
    expect(normalizeModel("")).toBe("unknown");
    expect(normalizeModel("gpt-4")).toBe("unknown");
  });

  test("listLogs sorts, skips README.rn, and a missing directory is empty", () => {
    const names = listLogs(join(mixedRoot(), "renown-agent-logs"));
    expect(names).not.toContain("README.rn");
    expect(names).toHaveLength(5);
    expect(names).toEqual([...names].sort());
    expect(listLogs(join(tmpdir(), "no-such-dir-ever"))).toEqual([]);
  });
});

describe("prior-art-discipline: classification and the report", () => {
  test("classifies five logs across three models: two recall-first, two grep-first, one neither, README skipped", () => {
    const r = mixedRoot();
    const analyses = measureLogs(join(r, "renown-agent-logs"));
    expect(analyses).toHaveLength(5);
    const rep = report(analyses, { rederivation: "n/a", retrievalFallback: "n/a" });
    expect(rep.metric).toBe("sessions-recall-before-grep");
    expect(rep.unit).toBe("fraction");
    expect(rep.direction).toBe("higher");
    expect(rep.value).toBe(0.5);
    expect(rep.fields.logs).toBe(5);
    expect(rep.fields["with-search"]).toBe(4);
    expect(rep.fields["recall-first"]).toBe(2);
    expect(rep.fields["grep-first"]).toBe(2);
    expect(rep.fields.neither).toBe(1);
    expect(rep.fields["opus-recall-first"]).toBe(1);
    expect(rep.fields["opus-grep-first"]).toBe(1);
    expect(rep.fields["opus-neither"]).toBe(0);
    expect(rep.fields["sonnet-recall-first"]).toBe(0);
    expect(rep.fields["sonnet-grep-first"]).toBe(1);
    expect(rep.fields["sonnet-neither"]).toBe(1);
    expect(rep.fields["fable-recall-first"]).toBe(1);
    expect(rep.fields["fable-grep-first"]).toBe(0);
    expect(rep.fields["fable-neither"]).toBe(0);
    expect(rep.fields["haiku-recall-first"]).toBe(0);
    expect(rep.fields["mixed-recall-first"]).toBe(0);
    expect(rep.fields["unknown-recall-first"]).toBe(0);
    expect(rep.summary["recall-first-share"]).toBe(0.5);
    expect(rep.evidence).toContain("measured");
    expect(rep.evidence).not.toContain("recall-first-under-half");
    expect(rep.evidence).not.toContain("grep-first-majority");
  });

  test("when every log is grep-first the value is 0 and both threshold tags fire", () => {
    const r = allGrepRoot();
    const analyses = measureLogs(join(r, "renown-agent-logs"));
    const rep = report(analyses, { rederivation: "n/a", retrievalFallback: "n/a" });
    expect(rep.value).toBe(0);
    expect(rep.fields["recall-first"]).toBe(0);
    expect(rep.fields["grep-first"]).toBe(2);
    expect(rep.fields["haiku-grep-first"]).toBe(1);
    expect(rep.fields["unknown-grep-first"]).toBe(1);
    expect(rep.evidence).toContain("recall-first-under-half");
    expect(rep.evidence).toContain("grep-first-majority");
  });

  test("--logs points the spine at a non-default directory, resolved against root", () => {
    const r = customLogsRoot();
    const rep = measure({ root: r, ledger: null, now: NOW, json: false, rest: { logs: "elsewhere/session-logs" } });
    expect(rep.fields.logs).toBe(2);
    expect(rep.fields["recall-first"]).toBe(1);
    expect(rep.fields["grep-first"]).toBe(1);
  });

  test("a fixture where no log mentions any search fails the spine with no measured tag", () => {
    const r = noSearchRoot();
    expect(() => measure({ root: r, ledger: null, now: NOW, json: false, rest: {} })).toThrow(/zero denominator/);
    const proc = Bun.spawnSync(["bun", "run", SPINE, "--root", r, "--no-ledger"]);
    expect(proc.exitCode).toBe(1);
    expect(new TextDecoder().decode(proc.stdout)).not.toContain("SPRINT-EVIDENCE");
  });
});

describe("prior-art-discipline: the process-integrity incidents corpus", () => {
  test("incidents.rn is counted by class when present, and both counts are n/a when absent", () => {
    expect(countIncidents(incidentsRoot(true))).toEqual({ rederivation: 2, retrievalFallback: 1 });
    expect(countIncidents(incidentsRoot(false))).toEqual({ rederivation: "n/a", retrievalFallback: "n/a" });
  });

  test("incident counts propagate into fields and summary, and rederivation-incidents-present fires only when present", () => {
    const analyses = measureLogs(join(mixedRoot(), "renown-agent-logs"));
    const withIncidents = report(analyses, { rederivation: 2, retrievalFallback: 1 });
    expect(withIncidents.fields["rederivation-incidents"]).toBe(2);
    expect(withIncidents.fields["retrieval-fallback-incidents"]).toBe(1);
    expect(withIncidents.summary["rederivation-incidents"]).toBe(2);
    expect(withIncidents.summary["retrieval-fallback-incidents"]).toBe(1);
    expect(withIncidents.evidence).toContain("rederivation-incidents-present");

    const withoutIncidents = report(analyses, { rederivation: "n/a", retrievalFallback: "n/a" });
    expect(withoutIncidents.fields["rederivation-incidents"]).toBe("n/a");
    expect(withoutIncidents.fields["retrieval-fallback-incidents"]).toBe("n/a");
    expect(withoutIncidents.evidence).not.toContain("rederivation-incidents-present");
  });
});

describe("prior-art-discipline: the CLI", () => {
  test("prints byte-identical stdout on two runs over one state and appends one reading per run", () => {
    const r = mixedRoot();
    const ledger = join(r, "readings", "prior-art-discipline.rn");
    const run = () => Bun.spawnSync(["bun", "run", SPINE, "--root", r, "--ledger", ledger, "--now", NOW]);
    const a = run();
    const b = run();
    expect(a.exitCode).toBe(0);
    const outA = new TextDecoder().decode(a.stdout);
    expect(outA).toBe(new TextDecoder().decode(b.stdout));
    expect(outA).toContain("SPRINT-EVIDENCE: measured\n");
    expect(outA).toContain("value: 0.500\n");
    expect(outA).not.toContain(NOW);
    const readings = readReadings(ledger);
    expect(readings).toHaveLength(2);
    expect(readings[0]!.at).toBe(NOW);
    expect(readings[0]!.value).toBe(0.5);
    expect(readings[0]!.inputsDigest).toBe(readings[1]!.inputsDigest);
  });

  test("--no-ledger runs without creating a ledger", () => {
    const r = mixedRoot();
    const ledger = join(r, "readings", "prior-art-discipline.rn");
    const dry = Bun.spawnSync(["bun", "run", SPINE, "--root", r, "--no-ledger", "--now", NOW]);
    expect(dry.exitCode).toBe(0);
    expect(existsSync(ledger)).toBe(false);
  });

  test("a missing root is a spine failure with no measured tag", () => {
    expect(() => measure({ root: "/nope/never", ledger: null, now: NOW, json: false, rest: {} })).toThrow(/does not exist/);
    const proc = Bun.spawnSync(["bun", "run", SPINE, "--root", "/nope/never", "--no-ledger"]);
    expect(proc.exitCode).toBe(1);
    expect(new TextDecoder().decode(proc.stdout)).not.toContain("SPRINT-EVIDENCE");
  });
});

describe("prior-art-discipline: against this repository", () => {
  test("at least a hundred renown-agent-logs entries are found", () => {
    const repo = resolve(import.meta.dir, "..", "..", "..");
    const logsDir = join(repo, "renown-agent-logs");
    if (!existsSync(logsDir)) return; // untracked in some checkouts; guarded like the exemplar's real-repo test
    expect(measureLogs(logsDir).length).toBeGreaterThanOrEqual(100);
  });
});
