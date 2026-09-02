/**
 * Tests for `fleet portrait-tide` (ADR-0047 Track E).
 *
 * {<Hermetic: every fixture (wants registry, prompts, design-question
 * rulings) lives under a scratch temp directory made and torn down per
 * test, never the real portraits/ or prompts/ trees. ^contract ^hermetic>}
 *
 * {<The load-bearing property this suite exists to prove: a want with no
 * events after some date falls below a want with recent mints, once enough
 * tides have turned to decay the stale one out -- the whole point of
 * ranking by will instead of by a static hand-count. ^contract ^recency>}
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { computeTide, loadPrompts, loadRulings, loadWants, rankByWill, termHits, run } from "../src/portrait-tide.ts";
import { rational } from "../src/will/rational.ts";

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-portrait-tide-"));
  dirs.push(dir);
  mkdirSync(join(dir, "prompts"));
  mkdirSync(join(dir, "design-questions"));
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const WANTS_FIXTURE = `#!renown/1.1
{<record: want
schema: soverain/want@1
id: want-a
hand-rank: 1
want: "alpha thing"
lexicon: alpha
provenance: derived
^judgment ^confidence[0.5] ^want>}

{<record: want
schema: soverain/want@1
id: want-b
hand-rank: 2
want: "beta thing"
lexicon: beta
provenance: derived
^judgment ^confidence[0.5] ^want>}
`;

function writeFixtures(dir: string): void {
  writeFileSync(join(dir, "wants.rn"), WANTS_FIXTURE);
  writeFileSync(
    join(dir, "design-questions/qa.rn"),
    "{<record: design-question\nid: qa\nphase: test phase (2026-01-01)\nanswer: (Tester, 2026-01-01) alpha ruling lands here\n^design-question>}\n",
  );
  writeFileSync(
    join(dir, "design-questions/qb1.rn"),
    "{<record: design-question\nid: qb1\nphase: test phase (2026-01-05)\nanswer: (Tester, 2026-01-05) beta ruling one\n^design-question>}\n",
  );
  writeFileSync(
    join(dir, "design-questions/qb2.rn"),
    "{<record: design-question\nid: qb2\nphase: test phase (2026-01-10)\nanswer: (Tester, 2026-01-10) beta ruling two\n^design-question>}\n",
  );
  writeFileSync(join(dir, "design-questions/open.rn"), "{<record: design-question\nid: open\nphase: test phase (2026-01-01)\nanswer:\n^design-question>}\n");
}

describe("loadWants", () => {
  test("parses id, hand-rank, want text (unquoted) and lexicon terms", () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const wants = loadWants(join(dir, "wants.rn"));
    expect(wants.length).toBe(2);
    expect(wants[0]?.id).toBe("want-a");
    expect(wants[0]?.want).toBe("alpha thing");
    expect(wants[0]?.lexicon).toEqual(["alpha"]);
  });

  test("throws when the file has no want records", () => {
    const dir = scratchDir();
    writeFileSync(join(dir, "empty.rn"), "#!renown/1.1\n# nothing here\n");
    expect(() => loadWants(join(dir, "empty.rn"))).toThrow();
  });
});

describe("loadPrompts", () => {
  test("only files matching YYYY-MM-DD-HHMM-slug.md are read; README.md is not a prompt", () => {
    const dir = scratchDir();
    writeFileSync(join(dir, "prompts/2026-01-01-0900-note.md"), "alpha alpha");
    writeFileSync(join(dir, "prompts/README.md"), "alpha alpha alpha this is not a prompt");
    const prompts = loadPrompts(join(dir, "prompts"));
    expect(prompts.length).toBe(1);
    expect(prompts[0]?.date).toBe("2026-01-01");
    expect(prompts[0]?.time).toBe("09:00");
  });

  test("a missing directory yields no prompts rather than throwing", () => {
    const dir = scratchDir();
    expect(loadPrompts(join(dir, "does-not-exist"))).toEqual([]);
  });
});

describe("loadRulings", () => {
  test("an open question (blank answer:) is never a mint", () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const rulings = loadRulings(join(dir, "design-questions"));
    expect(rulings.find((r) => r.id === "open")).toBeUndefined();
  });

  test("dates from the first decider parenthetical in the answer line", () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const rulings = loadRulings(join(dir, "design-questions"));
    expect(rulings.find((r) => r.id === "qa")?.date).toBe("2026-01-01");
    expect(rulings.find((r) => r.id === "qa")?.dateSource).toBe("answer");
  });

  test("falls back to the phase line's date when the answer has no dated parenthetical", () => {
    const dir = scratchDir();
    writeFileSync(
      join(dir, "design-questions/nodateanswer.rn"),
      "{<record: design-question\nid: nodateanswer\nphase: some phase (2026-02-02)\nanswer: alpha, no parenthetical date here\n^design-question>}\n",
    );
    const rulings = loadRulings(join(dir, "design-questions"));
    const row = rulings.find((r) => r.id === "nodateanswer");
    expect(row?.date).toBe("2026-02-02");
    expect(row?.dateSource).toBe("phase");
  });

  test("the LATEST date inside one decider parenthetical wins (two ratifying acts, one paren)", () => {
    const dir = scratchDir();
    writeFileSync(
      join(dir, "design-questions/twodate.rn"),
      "{<record: design-question\nid: twodate\nphase: p\nanswer: yes (Tester, 2026-03-01 direction / 2026-03-09 build) alpha\n^design-question>}\n",
    );
    const rulings = loadRulings(join(dir, "design-questions"));
    expect(rulings.find((r) => r.id === "twodate")?.date).toBe("2026-03-09");
  });
});

describe("termHits — whole word, case-insensitive", () => {
  test("does not match a term as a substring of a longer word", () => {
    expect(termHits("this is willing and willful", "will")).toBe(0);
  });
  test("matches the standalone word, case-insensitively, and counts repeats", () => {
    expect(termHits("Alpha then alpha again, not alphabet", "alpha")).toBe(2);
  });
});

describe("computeTide — the recency property", () => {
  test("a want minted once early ranks first before the other want has any mint", () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const wants = loadWants(join(dir, "wants.rn"));
    const rulings = loadRulings(join(dir, "design-questions"));
    const prompts = loadPrompts(join(dir, "prompts"));
    const tide = computeTide({ wants, prompts, rulings, at: "2026-01-01", rate: rational(1, 2) });
    const ranked = rankByWill(tide.rows);
    expect(ranked[0]?.want.id).toBe("want-a");
    expect(ranked[0]?.willRank).toBe(1);
    expect(ranked.find((r) => r.want.id === "want-b")?.will).toEqual(rational(0));
  });

  test("by a later date, the want with NO events since day 1 falls below the want with recent mints", () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const wants = loadWants(join(dir, "wants.rn"));
    const rulings = loadRulings(join(dir, "design-questions"));
    const prompts = loadPrompts(join(dir, "prompts"));
    const tide = computeTide({ wants, prompts, rulings, at: "2026-01-10", rate: rational(1, 2) });
    const ranked = rankByWill(tide.rows);
    // want-a minted only on 2026-01-01 and never again; want-b minted on
    // 2026-01-05 AND 2026-01-10. Nine tides of undisturbed decay on want-a
    // (1 * (1/2)^9 = 1/512) must fall below want-b's freshly reinforced will.
    expect(ranked[0]?.want.id).toBe("want-b");
    expect(ranked[1]?.want.id).toBe("want-a");
    const a = tide.rows.find((r) => r.want.id === "want-a");
    const b = tide.rows.find((r) => r.want.id === "want-b");
    expect(a?.will).toEqual(rational(1, 512));
    expect(a?.lastMint).toBe("2026-01-01");
    expect(b?.lastMint).toBe("2026-01-10");
  });

  test("attention alone, with no mint in its tide, mints nothing (the vanishing pool)", () => {
    const dir = scratchDir();
    writeFixtures(dir);
    writeFileSync(join(dir, "prompts/2026-01-02-0900-alpha-chatter.md"), "alpha alpha alpha -- pure attention, no ruling landed today");
    const wants = loadWants(join(dir, "wants.rn"));
    const rulings = loadRulings(join(dir, "design-questions"));
    const prompts = loadPrompts(join(dir, "prompts"));
    const tide = computeTide({ wants, prompts, rulings, at: "2026-01-02", rate: rational(1, 2) });
    const a = tide.rows.find((r) => r.want.id === "want-a");
    // will on 2026-01-02 is exactly the decayed 2026-01-01 mint (1 * 1/2);
    // the same-day attention event is recorded (lastAttention) but never
    // folded into will, because no ruling minted on want-a that day.
    expect(a?.will).toEqual(rational(1, 2));
    expect(a?.lastAttention).toBe("2026-01-02");
    expect(a?.lastMint).toBe("2026-01-01");
  });

  test("a want touched by nothing ever has will zero and null last-mint/last-attention", () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const wants = loadWants(join(dir, "wants.rn"));
    const tide = computeTide({ wants, prompts: [], rulings: [], at: "2026-01-01", rate: rational(1, 2) });
    for (const row of tide.rows) {
      expect(row.will).toEqual(rational(0));
      expect(row.lastMint).toBeNull();
      expect(row.lastAttention).toBeNull();
    }
    expect(tide.firstDay).toBeNull();
  });
});

describe("the CLI: byte-identical replay, exit codes, --out", () => {
  test("running twice with identical inputs produces byte-identical output files", async () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const outA = join(dir, "a.rn");
    const outB = join(dir, "b.rn");
    const argsFor = (out: string): string[] => [
      "--at",
      "2026-01-10",
      "--wants",
      join(dir, "wants.rn"),
      "--prompts",
      join(dir, "prompts"),
      "--questions",
      join(dir, "design-questions"),
      "--out",
      out,
    ];
    const codeA = await run(argsFor(outA));
    // a small real delay so a wall-clock leak would show up as different bytes
    await new Promise((resolve) => setTimeout(resolve, 5));
    const codeB = await run(argsFor(outB));
    expect(codeA).toBe(0);
    expect(codeB).toBe(0);
    expect(readFileSync(outA, "utf8")).toBe(readFileSync(outB, "utf8"));
  });

  test("missing --at is a usage error (exit 2)", async () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const code = await run(["--wants", join(dir, "wants.rn")]);
    expect(code).toBe(2);
  });

  test("a missing wants file is a failure (exit 1), not a usage error", async () => {
    const dir = scratchDir();
    const code = await run(["--at", "2026-01-01", "--wants", join(dir, "does-not-exist.rn")]);
    expect(code).toBe(1);
  });

  test("the rendered print carries provenance:derived, a by: line, and no wall-clock timestamp field", async () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const out = join(dir, "out.rn");
    await run(["--at", "2026-01-10", "--wants", join(dir, "wants.rn"), "--prompts", join(dir, "prompts"), "--questions", join(dir, "design-questions"), "--out", out]);
    const rendered = readFileSync(out, "utf8");
    expect(rendered).toContain("provenance: derived");
    expect(rendered).toContain("by: fleet portrait-tide --at 2026-01-10 --rate 1/2");
    expect(rendered).not.toMatch(/generated[- ]at/i);
    expect(rendered).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/); // no ISO wall-clock stamp
  });
});
