import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { readReadings } from "../harness/evidence.ts";
import { countReversals, maskInlineCode, measure, scanSequences, splitEntries } from "./decisions-ledger.ts";

const NOW = "2026-09-08T18:00:00Z";
const SPINE = resolve(import.meta.dir, "decisions-ledger.ts");

function tmpRoot(): string {
  return mkdtempSync(join(tmpdir(), "ss-dl-"));
}

function writeLedger(root: string, content: string, name = "DECISIONS.rn"): void {
  writeFileSync(join(root, name), content);
}

// Two bullets, two headings. One entry (the third by file position, the newest by
// date) carries a sequence nested two deep; one carries `Reversal: none`, one carries
// a different `Reversal:` clause, one carries no reversal at all. Only the third entry
// falls within seven days of NOW.
const HEADER = "# DECISIONS\n\nFixture ledger for the decisions-ledger spine test.\n\n---\n\n";
const ENTRY_A = "- **2026-01-01 — first fixture decision** A short driver clause. Reversal: none.\n\n";
const ENTRY_B =
  "## 2026-02-01 — second fixture decision\n\nA short body sentence for the second entry, with a different kind of closing clause. Reversal: git revert of the affected commit if the migration causes data loss within the following week.\n\n";
const ENTRY_C =
  "- **2026-09-05 — third fixture decision, nested** {<outer reasoning about the nested case ^outer {<inner reasoning carrying the specific nested detail ^inner>} and a closing thought after the inner sequence ^outerclose>} Driver: test fixture.\n\n";
const ENTRY_D =
  "## 2026-03-01 — fourth fixture decision\n\nA plain closing entry with no reversal clause at all, to round out the fixture at exactly four entries.\n";
const FOUR_ENTRY_LEDGER = HEADER + ENTRY_A + ENTRY_B + ENTRY_C + ENTRY_D;

const FLAT_HEADER = "# DECISIONS\n\nFlat fixture: every entry short, nothing nested.\n\n---\n\n";
const FLAT_A = "- **2026-04-01 — flat one** {<a simple unnested note ^note>} Driver: test. Reversal: none.\n\n";
const FLAT_B = "- **2026-04-02 — flat two** Driver: test, nothing nested here at all.\n\n";
const FLAT_C = "## 2026-04-03 — flat three\n\nA short heading entry, still well under two thousand bytes.\n";
const FLAT_LEDGER = FLAT_HEADER + FLAT_A + FLAT_B + FLAT_C;

describe("decisions-ledger", () => {
  test("splits four entries (two bullets, two headings), and computes the exact bytes-per-entry, nesting depth two, reversal counts and the 7-day window", () => {
    const root = tmpRoot();
    writeLedger(root, FOUR_ENTRY_LEDGER);
    const bytes = Buffer.byteLength(FOUR_ENTRY_LEDGER, "utf8");
    const rep = measure({ root, ledger: null, now: NOW, json: false, rest: {} });
    expect(rep.fields.entries).toBe(4);
    expect(rep.value).toBe(bytes / 4);
    expect(rep.fields["bytes-per-entry"]).toBe(bytes / 4);
    expect(rep.fields["max-nesting-depth"]).toBe(2);
    expect(rep.fields["nested-share"]).toBe(0.5);
    expect(rep.fields["sequences"]).toBe(2);
    expect(rep.fields["reversal-clauses"]).toBe(2);
    expect(rep.fields["reversal-none"]).toBe(1);
    expect(rep.fields["entries-last-7-days"]).toBe(1);
    expect(rep.evidence.sort()).toEqual(["measured", "reversal-none-present"]);
    expect(rep.summary["max-nesting-depth"]).toBe(2);
    expect(rep.summary["nested-share"]).toBe(0.5);
  });

  test("an all-flat, all-short ledger prints nesting-flat and never long-entries-majority, so a constant-returning mutant on either tag fails", () => {
    const root = tmpRoot();
    writeLedger(root, FLAT_LEDGER);
    const rep = measure({ root, ledger: null, now: NOW, json: false, rest: {} });
    expect(rep.fields["max-nesting-depth"]).toBe(1);
    expect(rep.evidence).toContain("nesting-flat");
    expect(rep.evidence).not.toContain("long-entries-majority");
    // The contrast: the nested fixture in the test above has max-nesting-depth 2 and
    // therefore never carries "nesting-flat" — together the two fixtures bracket the
    // tag's boundary (depth 1 present, depth 2 absent) so a constant-returning mutant
    // on "nesting-flat" fails one side or the other.
  });

  test("a sequence opened inside a fenced code block does not count toward nesting depth or the sequence total", () => {
    const text = ["{<real-one ^a>}", "```", "{<{<{<this looks deeply nested but sits inside a fence", "```", "{<real-two ^b>}"].join("\n");
    const scan = scanSequences(text);
    expect(scan.maxDepth).toBe(1);
    expect(scan.opens).toEqual([1, 1]);
  });

  test("a `{<` quoted inline in single backticks does not open a sequence either — the real defect this spine's first run against the repository found", () => {
    // DECISIONS.rn itself contains this exact shape: a decision entry describing a
    // deliberately-broken test fixture, quoting the open digraph inline. Uncorrected,
    // this single mention desynced depth-tracking for the rest of the file and drove
    // nested-share to 1.0 for every real sequence after it — represented here by the
    // one genuine sequence on the second line.
    const text = "prose mentioning an unclosed `{<` open digraph as a topic, not as syntax\n{<real-two ^b>}";
    expect(maskInlineCode(text)).toContain("{<real-two");
    expect(maskInlineCode(text)).not.toContain("`{<`");
    const scan = scanSequences(text);
    expect(scan.maxDepth).toBe(1);
    expect(scan.opens).toEqual([1]);
  });

  test("helpers: entry splitting only recognizes true line-start dates, and reversal counting is case-insensitive with a word boundary on none", () => {
    const text =
      "prefix\n" +
      "- **2026-01-01 — a** body one\n\n" +
      "## 2026-01-02 — b\n\nbody two Reversal: NONE\n" +
      "notanentry 2026-01-03 mid-line, not a real entry\n" +
      "- **2026-01-04 — c** Reversal: nonetheless-not-a-match\n";
    const entries = splitEntries(text);
    expect(entries.map((e) => e.date)).toEqual(["2026-01-01", "2026-01-02", "2026-01-04"]);
    expect(countReversals(text)).toEqual({ clauses: 2, none: 1 });
  });

  test("the CLI prints byte-identical stdout on two runs over one state and appends one reading per run", () => {
    const root = tmpRoot();
    writeLedger(root, FOUR_ENTRY_LEDGER);
    const ledger = join(root, "readings", "decisions-ledger.rn");
    const run = () => Bun.spawnSync(["bun", "run", SPINE, "--root", root, "--ledger", ledger, "--now", NOW]);
    const a = run();
    const b = run();
    expect(a.exitCode).toBe(0);
    const outA = new TextDecoder().decode(a.stdout);
    expect(outA).toBe(new TextDecoder().decode(b.stdout));
    expect(outA).toContain("SPRINT-EVIDENCE: measured\n");
    expect(outA).toContain("SPRINT-EVIDENCE: reversal-none-present\n");
    expect(outA).not.toContain(NOW);
    const readings = readReadings(ledger);
    expect(readings).toHaveLength(2);
    expect(readings[0]!.at).toBe(NOW);
    expect(readings[0]!.inputsDigest).toBe(readings[1]!.inputsDigest);
    const dry = Bun.spawnSync(["bun", "run", SPINE, "--root", root, "--no-ledger", "--now", NOW]);
    expect(dry.exitCode).toBe(0);
    expect(readReadings(ledger)).toHaveLength(2);
    expect(existsSync(join(root, "research", "stack-sprints"))).toBe(false);
  });

  test("a ledger with no dated entries is a spine failure, not a zero reading", () => {
    const root = tmpRoot();
    writeLedger(root, "# DECISIONS\n\nNothing dated here yet.\n");
    expect(() => measure({ root, ledger: null, now: NOW, json: false, rest: {} })).toThrow(/no dated entries/);
    const proc = Bun.spawnSync(["bun", "run", SPINE, "--root", root, "--no-ledger"]);
    expect(proc.exitCode).toBe(1);
    expect(new TextDecoder().decode(proc.stdout)).not.toContain("SPRINT-EVIDENCE");
  });

  test("against this repository the ledger clears real scale", () => {
    const repo = resolve(import.meta.dir, "..", "..", "..");
    const file = join(repo, "DECISIONS.rn");
    if (!existsSync(file)) return; // guarded: some checkouts may not carry the ledger
    const rep = measure({ root: repo, ledger: null, now: NOW, json: false, rest: {} });
    expect(Number(rep.fields.entries)).toBeGreaterThanOrEqual(150);
    expect(Number(rep.fields.bytes)).toBeGreaterThanOrEqual(300000);
  });
});
