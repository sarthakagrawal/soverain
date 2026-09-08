import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { readReadings } from "../harness/evidence.ts";
import {
  countCorpusNameCollisions,
  countDigitLedChildren,
  countGluedDigitRags,
  listRnFiles,
  measure,
  report,
  stripFencedCode,
  tallyParse,
  walkRnFiles,
  type Tally,
} from "./notation-errors.ts";

const NOW = "2026-09-08T19:00:00Z";
const SPINE = resolve(import.meta.dir, "notation-errors.ts");
const HEADER = "#!renown/1.1\n";

function mixedFixtureDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "ss-ne-mixed-"));
  writeFileSync(join(dir, "clean.rn"), `${HEADER}# Clean\n\n{<a clean sequence, nothing glued here ^clean-tag>}\n`);
  writeFileSync(join(dir, "glued.rn"), `${HEADER}# Glued\n\n{<oops, a glued digit rag ^k1>}\n`);
  writeFileSync(join(dir, "digit-child.rn"), `${HEADER}# DigitChild\n\n{<a digit-led meta-tree child ^source(2026-x)>}\n`);
  writeFileSync(join(dir, "unbalanced.rn"), `${HEADER}# Unbalanced\n\n{<this sequence never closes ^oops\n`);
  writeFileSync(join(dir, "fenced.rn"), `${HEADER}# Fenced\n\n{<clean prose ^clean>}\n\n\`\`\`\n^k1\n\`\`\`\n`);
  return dir;
}

function cleanFixtureDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "ss-ne-clean-"));
  writeFileSync(join(dir, "a.rn"), `${HEADER}# A\n\n{<all clean here ^tag-one>}\n`);
  writeFileSync(join(dir, "b.rn"), `${HEADER}# B\n\n{<also clean ^tag-two ^tag-three>}\n`);
  return dir;
}

describe("the three regex counters", () => {
  test("countGluedDigitRags: a letter directly followed by a digit, with or without more letters and legitimate hyphens first", () => {
    // The corpus's own example text transcribes this as `\^[a-z][a-z-]*[a-z][0-9]`, which requires
    // two letters and so cannot match its own canonical example: `/\^[a-z][a-z-]*[a-z][0-9]/.test("^k1")`
    // is `false`. GLUED_DIGIT_RAG is written to catch the single-letter case too.
    expect(countGluedDigitRags("^k1")).toBe(1);
    expect(countGluedDigitRags("^alt1")).toBe(1);
    expect(countGluedDigitRags("^good-thing2")).toBe(1); // the glue can be on a later hyphen segment
    expect(countGluedDigitRags("^r-002")).toBe(0); // a hyphen-digit segment is valid grammar, not glued
    expect(countGluedDigitRags("^t-2")).toBe(0);
    expect(countGluedDigitRags("^clean-tag")).toBe(0);
    expect(countGluedDigitRags("^k1 and later ^alt1 too")).toBe(2);
  });

  test("countDigitLedChildren: a meta-tree child beginning with a digit, counted once per offending child", () => {
    expect(countDigitLedChildren("^source(2026-x)")).toBe(1);
    expect(countDigitLedChildren("^cites(a,2026)")).toBe(1);
    expect(countDigitLedChildren("^source(x-2026)")).toBe(0); // the child begins with the letter x
    expect(countDigitLedChildren("^cites(a,b)")).toBe(0);
    expect(countDigitLedChildren("^cites(a, 2026)")).toBe(1); // whitespace after the comma still counts
    expect(countDigitLedChildren("^both(2020,2021)")).toBe(2); // both children are digit-led
  });

  test("countCorpusNameCollisions: the corpus's own name glued to its digit, after a caret or inside a meta-tree", () => {
    expect(countCorpusNameCollisions("^soverain2")).toBe(1);
    expect(countCorpusNameCollisions("^source(soverain2)")).toBe(1);
    expect(countCorpusNameCollisions("^source(soverain2-corpus)")).toBe(1);
    expect(countCorpusNameCollisions("^source(a,soverain2)")).toBe(1);
    expect(countCorpusNameCollisions("the soverain2 repository has many files")).toBe(0); // plain prose, no caret or parens
    expect(countCorpusNameCollisions("^soverain-two")).toBe(0);
  });

  test("stripFencedCode blanks fenced content so the counters above never read it, and leaves surrounding prose intact", () => {
    const source = `${HEADER}# Fenced\n\n{<clean prose ^clean>}\n\n\`\`\`\n^k1\n\`\`\`\n`;
    const stripped = stripFencedCode(source);
    expect(stripped).toContain("clean prose");
    expect(countGluedDigitRags(stripped)).toBe(0);
    expect(stripped).not.toContain("^k1");
  });
});

describe("file listing", () => {
  test("walkRnFiles finds nested .rn files and skips node_modules, .worktrees, .git, .claude, dist and coverage", () => {
    const dir = mkdtempSync(join(tmpdir(), "ss-ne-walk-"));
    mkdirSync(join(dir, "nested", "sub"), { recursive: true });
    mkdirSync(join(dir, "node_modules", "dep"), { recursive: true });
    mkdirSync(join(dir, "dist"), { recursive: true });
    writeFileSync(join(dir, "nested", "sub", "keep.rn"), `${HEADER}# Keep\n\n{<x ^y>}\n`);
    writeFileSync(join(dir, "node_modules", "dep", "skip.rn"), `${HEADER}# Skip\n\n{<x ^y>}\n`);
    writeFileSync(join(dir, "dist", "skip.rn"), `${HEADER}# Skip\n\n{<x ^y>}\n`);
    expect(walkRnFiles(dir)).toEqual(["nested/sub/keep.rn"]);
  });

  test("listRnFiles: --files forces the walk of that directory, bypassing git even when root has tracked files of its own", () => {
    const repo = resolve(import.meta.dir, "..", "..", "..");
    const dir = cleanFixtureDir();
    const { scanRoot, files } = listRnFiles(repo, dir);
    expect(scanRoot).toBe(dir);
    expect(files).toEqual(["a.rn", "b.rn"]);
  });
});

describe("tallyParse", () => {
  test("a clean file passes and a file the parser rejects is tallied by its diagnostic code", () => {
    const dir = mkdtempSync(join(tmpdir(), "ss-ne-tally-"));
    writeFileSync(join(dir, "clean.rn"), `${HEADER}# Clean\n\n{<fine ^tag>}\n`);
    writeFileSync(join(dir, "bad.rn"), `${HEADER}# Bad\n\n{<this never closes ^tag\n`);
    const { failing, diagnosticsTotal, byCode } = tallyParse(dir, ["bad.rn", "clean.rn"]);
    expect(failing).toEqual(["bad.rn"]);
    expect(diagnosticsTotal).toBe(1);
    expect(byCode).toEqual({ rn001: 1 });
  });
});

describe("report() — pure, no IO", () => {
  const base: Tally = {
    files: 3,
    failing: [],
    diagnosticsTotal: 0,
    byCode: {},
    gluedDigitRags: 0,
    digitLedChildren: 0,
    corpusNameCollisions: 0,
    parseMs: 120,
    inputsDigest: "deadbeef",
  };

  test("an all-clean tally reports measured alone — kills the constant-mutant that always flags something", () => {
    const r = report(base);
    expect(r.value).toBe(0);
    expect(r.evidence).toEqual(["measured"]);
    expect(r.summary["top-codes"]).toBe("none");
    expect(r.summary["parse-time"]).toBe("under-5-seconds");
  });

  test("failures, glued rags and digit-led children each contribute their own evidence tag and fields", () => {
    const r = report({
      ...base,
      failing: ["a.rn", "b.rn"],
      diagnosticsTotal: 3,
      byCode: { rn001: 2, rn004: 1 },
      gluedDigitRags: 5,
      digitLedChildren: 2,
      corpusNameCollisions: 1,
      parseMs: 45_000,
    });
    expect(r.value).toBe(2);
    expect(r.evidence.sort()).toEqual(["check-failures-present", "digit-led-children-present", "glued-digit-rags-present", "measured"]);
    expect(r.fields["code-rn001"]).toBe(2);
    expect(r.fields["code-rn004"]).toBe(1);
    expect(r.fields["failing-1"]).toBe("a.rn");
    expect(r.fields["failing-2"]).toBe("b.rn");
    expect(r.summary["top-codes"]).toBe("rn001:2,rn004:1");
    expect(r.summary["parse-time"]).toBe("under-2-minutes");
  });

  test("files stays exact in fields but rounds to the nearest ten in the summary", () => {
    const r = report({ ...base, files: 1145 });
    expect(r.fields.files).toBe(1145);
    expect(r.summary.files).toBe(1150);
  });
});

describe("measure() over a fixture directory", () => {
  test("a clean file, a glued digit rag, a digit-led meta-tree child, an unclosed sequence and a fenced-off offender", () => {
    const dir = mixedFixtureDir();

    // Confirm the parser actually rejects the unclosed sequence before trusting any count built on it.
    const unbalancedOutcome = tallyParse(dir, ["unbalanced.rn"]);
    expect(unbalancedOutcome.failing).toEqual(["unbalanced.rn"]);
    expect(unbalancedOutcome.byCode).toEqual({ rn001: 1 });

    const rep = measure({ root: dir, ledger: null, now: NOW, json: false, rest: { files: dir } });

    // `^source(2026-x)` also fails the real parser, and not with the meta-tree code you might
    // expect: the digit directly after "(" makes scanModifier read it as an attempted interval
    // modifier rather than defer to meta-tree parsing, and "2026-x" is not a valid interval, so it
    // is RN004 ("malformed tag token"), not RN007. Verified directly against this repository's
    // parser (see the empirical probe this spine's tests are built on). So two files fail here,
    // not one: digit-child.rn (RN004) and unbalanced.rn (RN001) — the true count, not an assumed one.
    expect(rep.value).toBe(2);
    expect(rep.fields.failing).toBe(2);
    expect(rep.fields.diagnostics).toBe(2);
    expect(rep.fields["code-rn001"]).toBe(1);
    expect(rep.fields["code-rn004"]).toBe(1);

    expect(rep.fields["glued-digit-rags"]).toBe(1); // only glued.rn's ^k1 — fenced.rn's ^k1 is inside a fence
    expect(rep.fields["digit-led-children"]).toBe(1); // only digit-child.rn's ^source(2026-x)
    expect(rep.fields["corpus-name-collisions"]).toBe(0);

    expect(rep.evidence.sort()).toEqual(["check-failures-present", "digit-led-children-present", "glued-digit-rags-present", "measured"]);
  });

  test("a directory of only clean files: failing 0, measured alone", () => {
    const dir = cleanFixtureDir();
    const rep = measure({ root: dir, ledger: null, now: NOW, json: false, rest: { files: dir } });
    expect(rep.value).toBe(0);
    expect(rep.fields.failing).toBe(0);
    expect(rep.fields["glued-digit-rags"]).toBe(0);
    expect(rep.fields["digit-led-children"]).toBe(0);
    expect(rep.fields["corpus-name-collisions"]).toBe(0);
    expect(rep.evidence).toEqual(["measured"]);
  });

  test("an empty --files directory is a spine failure: measure() throws, no report is built", () => {
    const dir = mkdtempSync(join(tmpdir(), "ss-ne-empty-"));
    expect(() => measure({ root: dir, ledger: null, now: NOW, json: false, rest: { files: dir } })).toThrow(/no tracked \.rn files/);
  });
});

describe("the CLI", () => {
  test("prints byte-identical stdout on two runs over one state and appends one reading per run", () => {
    const dir = cleanFixtureDir();
    // The ledger must live outside the scanned directory: this spine counts every tracked .rn file
    // it finds, unlike instrument-health's filtered walk, so a ledger written inside `dir` would be
    // picked up by the second run as an extra input and change the file count and inputs digest.
    const ledger = join(mkdtempSync(join(tmpdir(), "ss-ne-ledger-")), "notation-errors.rn");
    const run = () => Bun.spawnSync(["bun", "run", SPINE, "--root", dir, "--files", dir, "--ledger", ledger, "--now", NOW]);
    const a = run();
    const b = run();
    expect(a.exitCode).toBe(0);
    const outA = new TextDecoder().decode(a.stdout);
    expect(outA).toBe(new TextDecoder().decode(b.stdout));
    expect(outA).toContain("SPRINT-EVIDENCE: measured\n");
    expect(outA).not.toContain("SPRINT-EVIDENCE: check-failures-present");
    expect(outA).toContain("value: 0\n");
    expect(outA).not.toContain(NOW); // the summary carries no timestamp
    const readings = readReadings(ledger);
    expect(readings).toHaveLength(2);
    expect(readings[0]!.at).toBe(NOW);
    expect(readings[0]!.value).toBe(0);
    expect(readings[0]!.inputsDigest).toBe(readings[1]!.inputsDigest);
  });

  test("--no-ledger prints evidence and a summary but writes nothing to disk", () => {
    const dir = cleanFixtureDir();
    const proc = Bun.spawnSync(["bun", "run", SPINE, "--root", dir, "--files", dir, "--no-ledger", "--now", NOW]);
    expect(proc.exitCode).toBe(0);
    const out = new TextDecoder().decode(proc.stdout);
    expect(out).toContain("SPRINT-EVIDENCE: measured\n");
    expect(existsSync(join(dir, "research"))).toBe(false);
    expect(existsSync(join(dir, "readings"))).toBe(false);
  });

  test("an empty --files directory: exit 1, no SPRINT-EVIDENCE on stdout", () => {
    const dir = mkdtempSync(join(tmpdir(), "ss-ne-empty-cli-"));
    const proc = Bun.spawnSync(["bun", "run", SPINE, "--root", dir, "--files", dir, "--no-ledger"]);
    expect(proc.exitCode).toBe(1);
    expect(new TextDecoder().decode(proc.stdout)).not.toContain("SPRINT-EVIDENCE");
  });

  test(
    "guarded: against this repository the check runs over at least 1000 tracked files and finishes well under two minutes",
    () => {
      const repo = resolve(import.meta.dir, "..", "..", "..");
      if (!existsSync(join(repo, ".git"))) return; // not a checkout — skip rather than fail
      const ledgerDir = mkdtempSync(join(tmpdir(), "ss-ne-repo-"));
      const ledger = join(ledgerDir, "notation-errors.rn");
      const startedAt = Date.now();
      const proc = Bun.spawnSync(["bun", "run", SPINE, "--root", repo, "--ledger", ledger, "--now", NOW], { timeout: 115_000 });
      const elapsed = Date.now() - startedAt;
      expect(proc.exitCode).toBe(0);
      expect(elapsed).toBeLessThan(120_000);
      const readings = readReadings(ledger);
      expect(readings).toHaveLength(1);
      expect(Number(readings[0]!.fields.files)).toBeGreaterThanOrEqual(1000);
    },
    130_000,
  );
});
