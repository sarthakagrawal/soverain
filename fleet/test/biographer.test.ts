/**
 * Tests for `fleet biographer` (ADR-0047 Track E).
 *
 * {<Hermetic: a scratch portrait, wants registry, prompts dir and
 * design-questions dir all live under one per-test temp directory. None of
 * this touches the real portraits/sarthak-2026-09-02.rn or prompts/.
 * ^contract ^hermetic>}
 *
 * {<Two load-bearing properties: (1) a judgment is "grounded" only once its
 * nearest dated evidence (or, absent that, the portrait's own date) is on
 * or before `--at`; (2) byte-identical replay -- the whole point of a
 * memoir with no wall clock in it. ^contract ^grounding ^byte-identical>}
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { analyzePrompt, buildMemoir, loadPortrait, run } from "../src/biographer.ts";
import { rational } from "../src/will/rational.ts";

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-biographer-"));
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

// Evidence dates by construction:
//  - judgment 1 ("alpha matters to him", confidence 0.9): the ## 1 heading
//    bounds its backward scan; the only date in that span is the quote's
//    2026-01-01.
//  - judgment 2 ("beta matters too", confidence 0.7): bounded by judgment
//    1's end; the only date in that span is the quote's 2026-01-09.
//  - judgment 3 (confidence 0.4): bounded by the ## 2 heading, which sits
//    between it and judgment 2; no date in that span at all, so it falls
//    back to the portrait's own date, 2026-01-10.
const PORTRAIT_FIXTURE = `#!renown/1.1
# Portrait -- Tester, 2026-01-10

{<record: portrait
schema: soverain/portrait@1
id: tester-2026-01-10
subject: Tester
kind: person
author: Test Suite
status: DRAFT
sources: none
supersedes: none
viewer: none
^portrait ^person>}

## 1 -- Who

{<He likes alpha things. ^who ^fact>}

> {<"alpha is great" -- Tester, 2026-01-01 ^who ^quote(tester) ^verbatim>}

{<The reading: alpha matters to him. ^who ^judgment ^confidence[0.9]>}

{<He also likes beta, mentioned later. ^who ^fact>}

> {<"beta is great too" -- Tester, 2026-01-09 ^who ^quote(tester) ^verbatim>}

{<The reading: beta matters too, more recently. ^who ^judgment ^confidence[0.7]>}

## 2 -- Undated

{<A judgment with nothing dated nearby at all, about alpha. ^thinks ^judgment ^confidence[0.4]>}
`;

function writeFixtures(dir: string): void {
  writeFileSync(join(dir, "wants.rn"), WANTS_FIXTURE);
  writeFileSync(join(dir, "portrait.rn"), PORTRAIT_FIXTURE);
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
  writeFileSync(join(dir, "prompts/2026-01-01-0900-alpha-note.md"), "received: 2026-01-01, 09:00 (captured)\n\n---\n\nfirst line about alpha, verbatim\nsecond line\n");
  writeFileSync(join(dir, "prompts/2026-01-09-0800-beta-note.md"), "no header on this one, just beta right away as the title line\nmore beta text below\n");
}

function repoRootFor(dir: string): string {
  return dir; // no renown-registry.json in the scratch dir -> loadRegistryEnvironment degrades to empty, harmlessly
}

describe("analyzePrompt", () => {
  test("a file with a received: header: receipt is that line, title is the first body line after the --- separator", () => {
    const { receiptLine, titleLine } = analyzePrompt("received: 2026-01-01, 09:00 (captured)\nsession: x\n\n---\n\nthe actual ask\nmore text\n");
    expect(receiptLine).toBe("received: 2026-01-01, 09:00 (captured)");
    expect(titleLine).toBe("the actual ask");
  });

  test("a headerless file: no receipt line, title is the file's first line", () => {
    const { receiptLine, titleLine } = analyzePrompt("just say the thing directly\nsecond line\n");
    expect(receiptLine).toBeNull();
    expect(titleLine).toBe("just say the thing directly");
  });
});

describe("loadPortrait — judgment extraction and evidence dating", () => {
  test("finds exactly the three judgment sequences, with the hand-verified evidence dates", () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const { portraitDate, judgments } = loadPortrait(join(dir, "portrait.rn"), repoRootFor(dir));
    expect(portraitDate).toBe("2026-01-10");
    expect(judgments.length).toBe(3);
    expect(judgments[0]?.evidenceDate).toBe("2026-01-01");
    expect(judgments[0]?.confidence).toBe("0.9");
    expect(judgments[1]?.evidenceDate).toBe("2026-01-09");
    expect(judgments[2]?.evidenceDate).toBe("2026-01-10"); // falls back to the portrait's own date
    expect(judgments[2]?.movement).toBe("thinks");
  });

  test("a mention of the literal word judgment in prose is not itself a judgment sequence", () => {
    const dir = scratchDir();
    const text = `#!renown/1.1
{<record: portrait
schema: soverain/portrait@1
id: mention-test-2026-01-10
subject: x
kind: person
author: x
status: DRAFT
sources: none
supersedes: none
viewer: none
^portrait ^person>}

{<This sentence talks ABOUT the word judgment without applying it. ^who ^fact>}
`;
    writeFileSync(join(dir, "mention.rn"), text);
    const { judgments } = loadPortrait(join(dir, "mention.rn"), repoRootFor(dir));
    expect(judgments.length).toBe(0);
  });
});

describe("buildMemoir — grounding and ordering", () => {
  test("at the earliest evidence date, only the one grounded judgment appears; the other two are ungrounded", () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const result = buildMemoir({
      subject: "tester",
      at: "2026-01-01",
      rate: rational(1, 2),
      portraitPath: join(dir, "portrait.rn"),
      registryRoot: repoRootFor(dir),
      wantsPath: join(dir, "wants.rn"),
      promptsDir: join(dir, "prompts"),
      questionsDir: join(dir, "design-questions"),
      args: "--subject tester --at 2026-01-01 --rate 1/2",
    });
    expect(result.moirsGrounded).toBe(1);
    expect(result.moirsUngrounded).toBe(2);
    expect(result.mems).toBe(1); // only the 2026-01-01 prompt is on or before this date
    expect(result.rendered).toContain("text: The reading: alpha matters to him.");
    // the ungrounded moir is still NAMED (movement, confidence, excerpt) in
    // the "Ungrounded" table -- "says which moirs are not yet grounded" --
    // it just never appears rendered as a grounded ^moir block.
    expect(result.rendered).not.toContain("text: The reading: beta matters too");
    expect(result.rendered).toContain("The reading: beta matters too, more recently.");
  });

  test("at the portrait's own date, every judgment is grounded by construction", () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const result = buildMemoir({
      subject: "tester",
      at: "2026-01-10",
      rate: rational(1, 2),
      portraitPath: join(dir, "portrait.rn"),
      registryRoot: repoRootFor(dir),
      wantsPath: join(dir, "wants.rn"),
      promptsDir: join(dir, "prompts"),
      questionsDir: join(dir, "design-questions"),
      args: "--subject tester --at 2026-01-10 --rate 1/2",
    });
    expect(result.moirsGrounded).toBe(3);
    expect(result.moirsUngrounded).toBe(0);
    expect(result.mems).toBe(2);
    expect(result.rendered).toContain("Every judgment in the portrait is grounded");
  });

  test("roots first: the want with the higher will at --at is grouped before the want with the lower will", () => {
    const dir = scratchDir();
    writeFixtures(dir);
    // Same mint shape as portrait-tide.test.ts's recency fixture: beta is
    // reinforced right up to --at, alpha has been silent since day one, so
    // beta's will must be ranked (and therefore grouped) ahead of alpha's.
    const result = buildMemoir({
      subject: "tester",
      at: "2026-01-10",
      rate: rational(1, 2),
      portraitPath: join(dir, "portrait.rn"),
      registryRoot: repoRootFor(dir),
      wantsPath: join(dir, "wants.rn"),
      promptsDir: join(dir, "prompts"),
      questionsDir: join(dir, "design-questions"),
      args: "--subject tester --at 2026-01-10 --rate 1/2",
    });
    const betaHeading = result.rendered.indexOf("beta thing");
    const alphaHeading = result.rendered.indexOf("alpha thing");
    expect(betaHeading).toBeGreaterThan(-1);
    expect(alphaHeading).toBeGreaterThan(-1);
    expect(betaHeading).toBeLessThan(alphaHeading);
  });
});

describe("the CLI: byte-identical replay and exit codes", () => {
  test("running twice with identical inputs produces byte-identical memoir files", async () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const outA = join(dir, "memoir-a.rn");
    const outB = join(dir, "memoir-b.rn");
    const argsFor = (out: string): string[] => [
      "--subject",
      "tester",
      "--at",
      "2026-01-10",
      "--portrait",
      join(dir, "portrait.rn"),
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
    await new Promise((resolve) => setTimeout(resolve, 5));
    const codeB = await run(argsFor(outB));
    expect(codeA).toBe(0);
    expect(codeB).toBe(0);
    expect(readFileSync(outA, "utf8")).toBe(readFileSync(outB, "utf8"));
  });

  test("missing --subject is a usage error (exit 2)", async () => {
    const dir = scratchDir();
    writeFixtures(dir);
    const code = await run(["--at", "2026-01-10"]);
    expect(code).toBe(2);
  });

  test("a portrait that fails to parse as renown is a failure (exit 1)", async () => {
    const dir = scratchDir();
    writeFixtures(dir);
    writeFileSync(join(dir, "broken.rn"), "not a renown document at all, no id: line\n");
    const code = await run([
      "--subject",
      "tester",
      "--at",
      "2026-01-10",
      "--portrait",
      join(dir, "broken.rn"),
      "--wants",
      join(dir, "wants.rn"),
      "--prompts",
      join(dir, "prompts"),
      "--questions",
      join(dir, "design-questions"),
      "--out",
      join(dir, "out.rn"),
    ]);
    expect(code).toBe(1);
  });
});
