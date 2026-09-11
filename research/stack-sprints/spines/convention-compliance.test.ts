import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { readReadings } from "../harness/evidence.ts";
import {
  PROGRAM_DIR,
  analyzeSource,
  classifyIdea,
  corpusFiles,
  extractRags,
  measure,
  stripFencedCode,
  topLevelSequences,
  type Sequence,
} from "./convention-compliance.ts";

const NOW = "2026-09-08T19:00:00Z";
const SPINE = resolve(import.meta.dir, "convention-compliance.ts");

const rec = (id: string, close = false) =>
  ["{<record: fixture", "schema: test/fixture@1", `id: ${id}`, close ? "^fixture ^close>}" : "^fixture>}"].join("\n") + "\n";

/**
 * Fixture one: three files spread across renown-agent-logs/ and reviews/, laid out so
 * every element the task names sits in a known top-level-sequence position with no
 * window overlap between groups. See the file-by-file accounting in the task prompt's
 * hand-derivation; the numbers below are asserted exactly.
 */
function buildFixtureOne(): string {
  const r = mkdtempSync(join(tmpdir(), "ss-cc-one-"));
  mkdirSync(join(r, "renown-agent-logs"), { recursive: true });
  mkdirSync(join(r, "reviews"), { recursive: true });

  // File A: a clean adjacent pair, a broken (non-adjacent) pair, a one-only, and a
  // confidence-1 idea that must be excluded from eligible entirely.
  const fileA = [
    "#!renown/1.1",
    "# Fixture — pairs, a break, and a lone alternative",
    "",
    rec("pairs"),
    "",
    "{<An idea about the safer route through the migration. ^idea ^confidence[0.8] ^salience[0.5]>}",
    "",
    "{<Alternative one, the conservative rollback plan. ^alt-1 ^confidence[0.6] ^salience[0.5]>}",
    "",
    "{<Alternative two, the aggressive rewrite. ^alt-2 ^confidence[0.4] ^salience[0.5]>}",
    "",
    "{<A spacer sequence carrying no idea or alternative rag. ^fact ^spacer>}",
    "",
    "{<A second spacer sequence, also inert. ^fact ^spacer>}",
    "",
    "{<An idea whose alternatives arrive after a detour, breaking adjacency. ^idea ^confidence[0.7] ^salience[0.5]>}",
    "",
    "{<A detour of commentary between the idea and its alternatives. ^fact ^detour>}",
    "",
    "{<Alternative one for the detoured idea. ^alt-1 ^confidence[0.55] ^salience[0.5]>}",
    "",
    "{<Alternative two for the detoured idea. ^alt-2 ^confidence[0.45] ^salience[0.5]>}",
    "",
    "{<A third spacer sequence. ^fact ^spacer>}",
    "",
    "{<A fourth spacer sequence. ^fact ^spacer>}",
    "",
    "{<An idea with only one alternative on offer. ^idea ^confidence[0.9] ^salience[0.5]>}",
    "",
    "{<The only alternative this idea gets. ^alt-1 ^confidence[0.5] ^salience[0.5]>}",
    "",
    "{<A fifth spacer sequence. ^fact ^spacer>}",
    "",
    "{<A sixth spacer sequence. ^fact ^spacer>}",
    "",
    "{<A seventh spacer sequence. ^fact ^spacer>}",
    "",
    "{<An idea stated at total certainty, discharging the alternatives obligation by the corpus's one unfalsifiable value. ^idea ^confidence[1] ^salience[0.5]>}",
    "",
    rec("pairs", true),
  ].join("\n");
  writeFileSync(join(r, "renown-agent-logs", "2026-09-08-0001-fixture-pairs.rn"), fileA);

  // File B: an orphan alt-1, a ^triple meta-tree, a fenced-code decoy, and a nested
  // idea that must not be counted as top-level.
  const fileB = [
    "#!renown/1.1",
    "# Fixture — an orphan, a triple pointer, a fence, and a nested idea",
    "",
    rec("structure"),
    "",
    "{<A first spacer with nothing attached. ^fact ^spacer-1>}",
    "",
    "{<A second spacer with nothing attached. ^fact ^spacer-2>}",
    "",
    "{<A third spacer with nothing attached. ^fact ^spacer-3>}",
    "",
    "{<An alternative with no idea anywhere in its reach. ^alt-1 ^confidence[0.5] ^salience[0.5]>}",
    "",
    "{<A sequence that moves on after the orphan. ^fact ^after-orphan>}",
    "",
    "{<A sequence pointing at a shared group handle the noir evaluation invented. ^fact ^triple(t-001)>}",
    "",
    "{<A sequence introducing a fenced block, right before it. ^fact ^before-fence>}",
    "",
    "A fenced aside follows, and it must never be read as a sequence:",
    "",
    "```",
    "{<this must never be counted as a sequence ^idea ^confidence[0.05] ^salience[0.05]>}",
    "```",
    "",
    "{<A sequence proving the scan resumed correctly after the fence. ^fact ^after-fence>}",
    "",
    "{<A wrapper sequence with a nested aside inside it, {<a nested aside that carries its own idea and confidence but is nested, not top-level ^idea ^confidence[0.2] ^salience[0.4]>} and the wrapper's own thought continuing after the aside closes. ^fact ^wrapper ^has-nested-idea>}",
    "",
    rec("structure", true),
  ].join("\n");
  writeFileSync(join(r, "renown-agent-logs", "2026-09-08-0002-fixture-structure.rn"), fileB);

  // File C: a with-pair, adjacent idea whose alt-1 is less confident than its alt-2 — an inversion.
  const fileC = [
    "#!renown/1.1",
    "# Fixture — an ordinal inversion",
    "",
    rec("inversion"),
    "",
    "{<An idea whose two alternatives are recorded out of confidence order. ^idea ^confidence[0.6] ^salience[0.5]>}",
    "",
    "{<Alternative one, oddly the less confident of the pair. ^alt-1 ^confidence[0.3] ^salience[0.5]>}",
    "",
    "{<Alternative two, oddly the more confident of the pair. ^alt-2 ^confidence[0.5] ^salience[0.5]>}",
    "",
    "{<A spacer sequence. ^fact ^spacer>}",
    "",
    "{<A second spacer sequence. ^fact ^spacer>}",
    "",
    rec("inversion", true),
  ].join("\n");
  writeFileSync(join(r, "reviews", "fixture-inversion.rn"), fileC);

  return r;
}

/** Fixture two: every eligible idea has an adjacent pair — compliance is exactly 1. */
function buildFixtureClean(): string {
  const r = mkdtempSync(join(tmpdir(), "ss-cc-clean-"));
  mkdirSync(join(r, "renown-agent-logs"), { recursive: true });
  const file = [
    "#!renown/1.1",
    "# Fixture — full compliance",
    "",
    rec("clean"),
    "",
    "{<A first idea, cleanly paired. ^idea ^confidence[0.8] ^salience[0.5]>}",
    "",
    "{<Alternative one, more confident than its sibling. ^alt-1 ^confidence[0.7] ^salience[0.5]>}",
    "",
    "{<Alternative two, less confident, as expected. ^alt-2 ^confidence[0.3] ^salience[0.5]>}",
    "",
    "{<A second idea, also cleanly paired. ^idea ^confidence[0.5] ^salience[0.5]>}",
    "",
    "{<Alternative one for the second idea. ^alt-1 ^confidence[0.6] ^salience[0.5]>}",
    "",
    "{<Alternative two for the second idea. ^alt-2 ^confidence[0.2] ^salience[0.5]>}",
    "",
    rec("clean", true),
  ].join("\n");
  writeFileSync(join(r, "renown-agent-logs", "clean.rn"), file);
  return r;
}

describe("convention-compliance: helpers", () => {
  test("stripFencedCode removes a fenced block whole, leaving the surrounding prose", () => {
    const src = ["before", "```", "{<inside ^idea ^confidence[0.1]>}", "```", "after"].join("\n");
    const out = stripFencedCode(src);
    expect(out).toContain("before");
    expect(out).toContain("after");
    expect(out).not.toContain("{<inside");
  });

  test("extractRags reads bare, scalar and meta rags, and the three bracket shapes by their first number", () => {
    expect(extractRags("^idea ^fact")).toEqual([
      { name: "idea", kind: "bare", raw: null },
      { name: "fact", kind: "bare", raw: null },
    ]);
    expect(extractRags("^confidence[0.85]")[0]).toMatchObject({ kind: "scalar", raw: "0.85" });
    expect(extractRags("^confidence[0.85,0.9]")[0]).toMatchObject({ kind: "scalar", raw: "0.85,0.9" });
    expect(extractRags("^confidence[0.85)")[0]).toMatchObject({ kind: "scalar", raw: "0.85" });
    // a rag-looking token inside a meta-tree's parens is not a rag of this text
    const meta = extractRags("^triple(t-001) ^superseded(alt-1,alt-2)");
    expect(meta).toEqual([
      { name: "triple", kind: "meta", raw: "t-001" },
      { name: "superseded", kind: "meta", raw: "alt-1,alt-2" },
    ]);
  });

  test("topLevelSequences keeps a nested sequence off the top-level list and out of the parent's rags", () => {
    const seqs = topLevelSequences("{<outer before {<inner ^idea ^confidence[0.2]>} outer after ^fact>} {<second ^fact>}");
    expect(seqs).toHaveLength(2);
    expect(seqs[0]!.rags.map((r) => r.name)).toEqual(["fact"]);
    expect(seqs[0]!.children).toHaveLength(1);
    expect(seqs[0]!.children[0]!.rags.map((r) => r.name)).toEqual(["idea", "confidence"]);
    expect(seqs[1]!.rags.map((r) => r.name)).toEqual(["fact"]);
  });

  test("classifyIdea returns null for a non-idea or a confidence-1 idea, and the five outcomes otherwise", () => {
    const mk = (text: string): Sequence => ({ rags: extractRags(text), children: [] });
    expect(classifyIdea([mk("^fact")], 0)).toBeNull();
    expect(classifyIdea([mk("^idea ^confidence[1]")], 0)).toBeNull();

    const adjacent = [mk("^idea ^confidence[0.8]"), mk("^alt-1 ^confidence[0.7]"), mk("^alt-2 ^confidence[0.3]")];
    expect(classifyIdea(adjacent, 0)).toEqual({ withPair: true, adjacentPair: true, oneOnly: false, none: false, inversion: false });

    const broken = [mk("^idea ^confidence[0.7]"), mk("^fact"), mk("^alt-1 ^confidence[0.5]"), mk("^alt-2 ^confidence[0.4]")];
    expect(classifyIdea(broken, 0)).toEqual({ withPair: true, adjacentPair: false, oneOnly: false, none: false, inversion: false });

    const oneOnly = [mk("^idea ^confidence[0.9]"), mk("^alt-1 ^confidence[0.5]"), mk("^fact")];
    expect(classifyIdea(oneOnly, 0)).toEqual({ withPair: false, adjacentPair: false, oneOnly: true, none: false, inversion: false });

    const none = [mk("^idea ^confidence[0.9]"), mk("^fact"), mk("^fact")];
    expect(classifyIdea(none, 0)).toEqual({ withPair: false, adjacentPair: false, oneOnly: false, none: true, inversion: false });

    const inverted = [mk("^idea ^confidence[0.6]"), mk("^alt-1 ^confidence[0.3]"), mk("^alt-2 ^confidence[0.5]")];
    expect(classifyIdea(inverted, 0)).toEqual({ withPair: true, adjacentPair: true, oneOnly: false, none: false, inversion: true });
  });
});

describe("convention-compliance: fixture one — exact counts", () => {
  test("every count and the fraction, over three files and two directories", () => {
    const r = buildFixtureOne();
    const files = corpusFiles(r);
    expect(files).toEqual([
      "renown-agent-logs/2026-09-08-0001-fixture-pairs.rn",
      "renown-agent-logs/2026-09-08-0002-fixture-structure.rn",
      "reviews/fixture-inversion.rn",
    ]);

    const rep = measure({ root: r, ledger: null, now: NOW, json: false, rest: {} });
    expect(rep.sprint).toBe("convention-compliance");
    expect(rep.metric).toBe("ideas-with-both-alternatives");
    expect(rep.unit).toBe("fraction");
    expect(rep.direction).toBe("higher");
    expect(rep.value).toBeCloseTo(0.75, 10);

    expect(rep.fields).toMatchObject({
      "files-scanned": 3,
      sequences: 37,
      eligible: 4,
      "with-pair": 3,
      "adjacent-pair": 2,
      "adjacency-breaks": 1,
      "one-only": 1,
      none: 0,
      inversions: 1,
      orphans: 1,
      "triple-uses": 1,
      "renown-agent-logs-eligible": 3,
      "renown-agent-logs-with-pair": 2,
      "reviews-eligible": 1,
      "reviews-with-pair": 1,
      "portraits-eligible": 0,
      "portraits-with-pair": 0,
      "proposals-eligible": 0,
      "proposals-with-pair": 0,
      "research-eligible": 0,
      "research-with-pair": 0,
    });

    expect(rep.summary).toEqual({
      "files-scanned": 3,
      eligible: 4,
      "with-pair": 3,
      "adjacent-pair": 2,
      "adjacency-breaks": 1,
      inversions: 1,
      orphans: 1,
      "triple-uses": 1,
      compliance: 0.75,
    });
    // sequences, one-only, none and the per-directory split are reading detail, not summary
    expect(Object.keys(rep.summary).sort()).not.toContain("sequences");
    expect(Object.keys(rep.summary).sort()).not.toContain("one-only");

    expect(rep.evidence.sort()).toEqual(["adjacency-breaks-present", "compliance-under-90-percent", "measured", "ordinal-inversions-present"]);
  });

  test("analyzeSource on each file individually matches the hand derivation", () => {
    const r = buildFixtureOne();
    const bySource = (rel: string) => analyzeSource(readFileSync(join(r, rel), "utf8"));
    const a = bySource("renown-agent-logs/2026-09-08-0001-fixture-pairs.rn");
    expect(a).toEqual({ sequences: 19, eligible: 3, withPair: 2, adjacentPair: 1, oneOnly: 1, none: 0, inversions: 0, orphans: 0, tripleUses: 0 });
    const b = bySource("renown-agent-logs/2026-09-08-0002-fixture-structure.rn");
    expect(b).toEqual({ sequences: 11, eligible: 0, withPair: 0, adjacentPair: 0, oneOnly: 0, none: 0, inversions: 0, orphans: 1, tripleUses: 1 });
    const c = bySource("reviews/fixture-inversion.rn");
    expect(c).toEqual({ sequences: 7, eligible: 1, withPair: 1, adjacentPair: 1, oneOnly: 0, none: 0, inversions: 1, orphans: 0, tripleUses: 0 });
  });
});

describe("convention-compliance: fixture two — full compliance kills a constant mutant", () => {
  test("compliance is exactly 1 and only measured is printed", () => {
    const r = buildFixtureClean();
    const rep = measure({ root: r, ledger: null, now: NOW, json: false, rest: {} });
    expect(rep.value).toBe(1);
    expect(rep.fields["eligible"]).toBe(2);
    expect(rep.fields["with-pair"]).toBe(2);
    expect(rep.fields["adjacency-breaks"]).toBe(0);
    expect(rep.fields["inversions"]).toBe(0);
    expect(rep.fields["orphans"]).toBe(0);
    expect(rep.fields["triple-uses"]).toBe(0);
    expect(rep.evidence).toEqual(["measured"]);
  });
});

describe("convention-compliance: CLI", () => {
  test("byte-identical stdout on two runs over one state, two readings appended, --no-ledger writes nothing", () => {
    const r = buildFixtureOne();
    const ledger = join(r, "readings", "convention-compliance.rn");
    const run = () => Bun.spawnSync(["bun", "run", SPINE, "--root", r, "--ledger", ledger, "--now", NOW]);
    const a = run();
    const b = run();
    expect(a.exitCode).toBe(0);
    const outA = new TextDecoder().decode(a.stdout);
    expect(outA).toBe(new TextDecoder().decode(b.stdout));
    expect(outA).toContain("SPRINT-EVIDENCE: measured\n");
    expect(outA).toContain("SPRINT-EVIDENCE: compliance-under-90-percent\n");
    expect(outA).toContain("value: 0.750\n");
    expect(outA).not.toContain(NOW);

    const readings = readReadings(ledger);
    expect(readings).toHaveLength(2);
    expect(readings[0]!.at).toBe(NOW);
    expect(readings[0]!.value).toBeCloseTo(0.75, 10);
    expect(readings[0]!.inputsDigest).toBe(readings[1]!.inputsDigest);

    const dry = Bun.spawnSync(["bun", "run", SPINE, "--root", r, "--no-ledger", "--now", NOW]);
    expect(dry.exitCode).toBe(0);
    expect(readReadings(ledger)).toHaveLength(2); // --no-ledger appended nothing further
  });

  test("a corpus with no eligible ideas is a spine failure: exit 1, no SPRINT-EVIDENCE", () => {
    const r = mkdtempSync(join(tmpdir(), "ss-cc-empty-"));
    mkdirSync(join(r, "reviews"), { recursive: true });
    writeFileSync(join(r, "reviews", "nothing.rn"), "#!renown/1.1\n# Nothing\n\n{<Just a fact, no ideas here. ^fact>}\n");
    expect(() => measure({ root: r, ledger: null, now: NOW, json: false, rest: {} })).toThrow(/no eligible ideas/);
    const proc = Bun.spawnSync(["bun", "run", SPINE, "--root", r, "--no-ledger"]);
    expect(proc.exitCode).toBe(1);
    expect(new TextDecoder().decode(proc.stdout)).not.toContain("SPRINT-EVIDENCE");
  });

  test("a missing root is a spine failure with no measured tag", () => {
    expect(() => measure({ root: "/nope/never", ledger: null, now: NOW, json: false, rest: {} })).toThrow(/does not exist/);
    const proc = Bun.spawnSync(["bun", "run", SPINE, "--root", "/nope/never", "--no-ledger"]);
    expect(proc.exitCode).toBe(1);
    expect(new TextDecoder().decode(proc.stdout)).not.toContain("SPRINT-EVIDENCE");
  });
});

describe("convention-compliance: against this repository", () => {
  test(
    "eligible is at least 300 and the whole corpus scans well under two minutes",
    () => {
      const repo = resolve(import.meta.dir, "..", "..", "..");
      if (!existsSync(join(repo, "renown-agent-logs"))) return; // guarded: absent in a stripped-down checkout
      const start = Date.now();
      const rep = measure({ root: repo, ledger: null, now: NOW, json: false, rest: {} });
      const elapsed = Date.now() - start;
      expect(rep.fields["eligible"] as number).toBeGreaterThanOrEqual(300);
      expect(elapsed).toBeLessThan(120_000);
    },
    60_000,
  );
});

describe("the corpus walk", () => {
  test("the instrument does not measure itself: files under the program's own directory are excluded, other research files are not", () => {
    const root = mkdtempSync(join(tmpdir(), "cc-walk-"));
    mkdirSync(join(root, PROGRAM_DIR, "requests"), { recursive: true });
    mkdirSync(join(root, "research", "other"), { recursive: true });
    writeFileSync(join(root, PROGRAM_DIR, "requests", "probe-00000000.rn"), "#!renown/1.1\n# r\n\n{<x ^idea ^confidence[0.5]>}\n");
    writeFileSync(join(root, PROGRAM_DIR, "program.rn"), "#!renown/1.1\n# p\n\n{<x ^idea ^confidence[0.5]>}\n");
    writeFileSync(join(root, "research", "other", "note.rn"), "#!renown/1.1\n# n\n\n{<x ^idea ^confidence[0.5]>}\n");
    expect(corpusFiles(root)).toEqual(["research/other/note.rn"]);
  });
});
