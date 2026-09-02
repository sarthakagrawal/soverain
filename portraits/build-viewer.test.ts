/**
 * portraits/build-viewer.test.ts — tests for portraits/build-viewer.ts.
 * `bun test portraits/build-viewer.test.ts` (Track C's own test; run no others).
 *
 * {<record: module
 * schema: soverain/module@1
 * id: portraits/build-viewer.test
 * owner: track-c (portrait-one-shot, 2026-09-02)
 * ^module ^test>}
 *
 * {<Byte-determinism and directory coverage are one property, tested
 * together in "build() embeds every .rn and is byte-deterministic": build
 * the same source directories twice into two temp paths and diff the bytes,
 * over a fixture set that includes two portraits and one derived reading so
 * both collectPortraits' sort and collectDerived's inclusion are exercised
 * by the same run. ^invariant ^byte-identical>}
 *
 * {<The FORMAT.rn regression gets a fixture of its own ("excludes a file
 * that only DOCUMENTS the portrait schema in a fenced example"): a schema
 * sniff over raw bytes is fooled by any code fence that quotes the schema
 * string as an example, and FORMAT.rn does exactly that. The fixture
 * reproduces the shape (a real header declaring a DIFFERENT schema, plus a
 * fenced block quoting `schema: soverain/portrait@1`) rather than trusting
 * the real FORMAT.rn to keep failing the old way if it is ever edited.
 * ^regression ^why>}
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  build,
  buildViewerHtml,
  collectDerived,
  collectPortraits,
  isPortraitSchema,
  renderScriptBlock,
} from "./build-viewer.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

const temporary: string[] = [];
afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true });
});
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(dir);
  return dir;
}

// ---------------------------------------------------------------------------
// Fixtures — small but shaped like the real records they stand in for.

function portraitFixture(id: string, subject: string): string {
  return [
    "#!renown/1.1",
    `# Portrait — ${subject}`,
    "",
    "{<record: portrait",
    "schema: soverain/portrait@1",
    `id: ${id}`,
    `subject: ${subject}`,
    "kind: person",
    "author: test harness",
    "status: DRAFT",
    "sources: none",
    "supersedes: none",
    "viewer: portraits/viewer.html",
    "^portrait ^person>}",
    "",
    "## 1 — Who",
    "",
    `{<A fact about ${subject}. ^who ^fact>}`,
    "",
  ].join("\n");
}

// Reproduces the exact shape of the FORMAT.rn regression: a real header
// declaring a schema that is NOT soverain/portrait@1, plus a fenced code
// block that quotes `schema: soverain/portrait@1` as documentation.
const FORMAT_LIKE = [
  "#!renown/1.1",
  "# portraits/ — the record format for a portrait",
  "",
  "## Record header",
  "",
  "```",
  "{<record: portrait",
  "schema: soverain/portrait@1",
  "id: <subject>-<YYYY-MM-DD>",
  "^portrait ^<kind>>}",
  "```",
  "",
  "{<record: format",
  "schema: soverain/format@1",
  "subject: portraits/",
  "^format ^portraits>}",
  "",
].join("\n");

const NOT_RN_AT_ALL = "just some prose, not renown, not a portrait\n";

const DERIVED_FIXTURE = [
  "#!renown/1.1",
  "# derived — a fixture tide",
  "",
  "{<print: fixture-tide-2026-01-01",
  "provenance: derived",
  "from: portraits/wants.rn",
  "by: fleet portrait-tide --at 2026-01-01",
  "^print ^derived>}",
  "",
  "{<A derived judgment. ^wants ^judgment ^confidence[0.5]>}",
  "",
].join("\n");

// ---------------------------------------------------------------------------

describe("isPortraitSchema", () => {
  test("true for a real portrait header", () => {
    expect(isPortraitSchema(portraitFixture("fixture-a-2026-01-01", "Fixture A"))).toBe(true);
  });

  test("false for a format-like file that only quotes the schema inside a fenced example", () => {
    // The regression this guards: a naive substring/regex scan over raw
    // bytes is fooled by documentation that shows what a portrait header
    // looks like without the file being one. FORMAT.rn does this for real.
    expect(isPortraitSchema(FORMAT_LIKE)).toBe(false);
  });

  test("false for unrelated content", () => {
    expect(isPortraitSchema(NOT_RN_AT_ALL)).toBe(false);
    expect(isPortraitSchema(DERIVED_FIXTURE)).toBe(false);
  });
});

describe("collectPortraits", () => {
  test("embeds only portrait-schema .rn files, sorted, excluding a format-like sibling", () => {
    const dir = tempDir("build-viewer-portraits-");
    writeFileSync(join(dir, "z-fixture-2026-02-02.rn"), portraitFixture("z-fixture-2026-02-02", "Z"));
    writeFileSync(join(dir, "a-fixture-2026-01-01.rn"), portraitFixture("a-fixture-2026-01-01", "A"));
    writeFileSync(join(dir, "FORMAT.rn"), FORMAT_LIKE);
    writeFileSync(join(dir, "wants.rn"), DERIVED_FIXTURE); // not a portrait, wrong schema
    writeFileSync(join(dir, "notes.txt"), NOT_RN_AT_ALL); // not even .rn
    const docs = collectPortraits(dir);
    expect(docs.map((d) => d.filename)).toEqual(["a-fixture-2026-01-01.rn", "z-fixture-2026-02-02.rn"]);
    expect(docs.every((d) => d.kind === "portrait")).toBe(true);
  });

  test("returns [] for a directory with no portraits", () => {
    const dir = tempDir("build-viewer-empty-");
    writeFileSync(join(dir, "FORMAT.rn"), FORMAT_LIKE);
    expect(collectPortraits(dir)).toEqual([]);
  });
});

describe("collectDerived", () => {
  test("embeds every .rn unconditionally, sorted", () => {
    const dir = tempDir("build-viewer-derived-");
    writeFileSync(join(dir, "wants-tide-2026-01-02.rn"), DERIVED_FIXTURE);
    writeFileSync(join(dir, "memoir-2026-01-01.rn"), DERIVED_FIXTURE);
    const docs = collectDerived(dir);
    expect(docs.map((d) => d.filename)).toEqual(["memoir-2026-01-01.rn", "wants-tide-2026-01-02.rn"]);
    expect(docs.every((d) => d.kind === "derived")).toBe(true);
  });

  test("a missing directory is not an error — the build must still be correct with none", () => {
    const dir = tempDir("build-viewer-missing-parent-");
    expect(collectDerived(join(dir, "does-not-exist"))).toEqual([]);
  });
});

describe("renderScriptBlock", () => {
  test("embeds bytes verbatim, HTML-unescaped, inside a text/renown script tag", () => {
    const block = renderScriptBlock({ filename: "x.rn", kind: "portrait", bytes: 'a <weird> & "quote" ^fact>}' });
    expect(block).toContain('<script type="text/renown" data-file="x.rn" data-kind="portrait">');
    expect(block).toContain('a <weird> & "quote" ^fact>}'); // verbatim — no &lt;/&amp;/&quot; escaping
    expect(block.endsWith("</script>")).toBe(true);
  });

  test("throws rather than emitting a block whose bytes contain </script (any case)", () => {
    expect(() => renderScriptBlock({ filename: "x.rn", kind: "portrait", bytes: "oops </script> boom" })).toThrow();
    expect(() => renderScriptBlock({ filename: "x.rn", kind: "portrait", bytes: "oops </SCRIPT >" })).toThrow();
  });
});

describe("buildViewerHtml / build — directory coverage and byte-determinism", () => {
  function twoPortraitsOneDerived() {
    const portraitsDir = tempDir("build-viewer-src-");
    const derivedDir = join(portraitsDir, "derived");
    mkdirSync(derivedDir);
    writeFileSync(join(portraitsDir, "fixture-a-2026-01-01.rn"), portraitFixture("fixture-a-2026-01-01", "A"));
    writeFileSync(join(portraitsDir, "fixture-b-2026-01-02.rn"), portraitFixture("fixture-b-2026-01-02", "B"));
    writeFileSync(join(portraitsDir, "FORMAT.rn"), FORMAT_LIKE);
    writeFileSync(join(derivedDir, "fixture-tide-2026-01-01.rn"), DERIVED_FIXTURE);
    return { portraitsDir, derivedDir };
  }

  test("every .rn in the source directories is embedded, and FORMAT.rn is not", () => {
    const { portraitsDir, derivedDir } = twoPortraitsOneDerived();
    const { html, embedded } = buildViewerHtml(portraitsDir, derivedDir);
    expect(embedded).toHaveLength(3);
    for (const name of ["fixture-a-2026-01-01.rn", "fixture-b-2026-01-02.rn", "fixture-tide-2026-01-01.rn"]) {
      expect(html).toContain(`data-file="${name}"`);
    }
    expect(html).not.toContain('data-file="FORMAT.rn"');
    expect((html.match(/data-kind="portrait"/g) ?? []).length).toBe(2);
    expect((html.match(/data-kind="derived"/g) ?? []).length).toBe(1);
    expect(html).not.toContain("<!--EMBEDDED-PORTRAITS-->"); // marker consumed
  });

  test("build() writes byte-identical output across two independent runs over the same inputs", () => {
    const { portraitsDir, derivedDir } = twoPortraitsOneDerived();
    const outDir = tempDir("build-viewer-out-");
    const outA = join(outDir, "one.html");
    const outB = join(outDir, "two.html");
    build({ portraitsDir, derivedDir, outPath: outA });
    build({ portraitsDir, derivedDir, outPath: outB });
    const bytesA = readFileSync(outA);
    const bytesB = readFileSync(outB);
    expect(bytesA.equals(bytesB)).toBe(true);
    expect(bytesA.length).toBeGreaterThan(0);
  });

  test("a missing portraits/derived directory still produces a correct page", () => {
    const portraitsDir = tempDir("build-viewer-nod-");
    writeFileSync(join(portraitsDir, "fixture-a-2026-01-01.rn"), portraitFixture("fixture-a-2026-01-01", "A"));
    const derivedDir = join(portraitsDir, "derived");
    expect(existsSync(derivedDir)).toBe(false);
    const { html, embedded } = buildViewerHtml(portraitsDir, derivedDir);
    expect(embedded).toHaveLength(1);
    expect(embedded[0].kind).toBe("portrait");
    expect(html).not.toContain("<!--EMBEDDED-PORTRAITS-->");
    expect(html).toContain('data-kind="portrait"');
    expect(html).not.toContain('data-kind="derived"');
  });
});

describe("the built page's script blocks parse (DOM-free syntax check)", () => {
  function syntaxCheckAllScripts(html: string): void {
    // Only the bare <script> (no type attribute) is meant to execute as JS —
    // that is the whole trick behind embedding renown bytes as
    // <script type="text/renown">: a browser never runs a script whose type
    // it does not recognise, so those blocks are correctly plain data, not
    // JS, and would fail `new Function` on any real renown text (a "#!"
    // shebang line alone is not valid JS). The executable parser script(s)
    // are what this check targets.
    const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(blocks.length).toBeGreaterThan(0);
    for (const src of blocks) {
      expect(() => new Function(src)).not.toThrow();
    }
  }

  test("fixture build: every script block is syntactically valid", () => {
    const portraitsDir = tempDir("build-viewer-syntax-");
    writeFileSync(join(portraitsDir, "fixture-a-2026-01-01.rn"), portraitFixture("fixture-a-2026-01-01", "A"));
    const { html } = buildViewerHtml(portraitsDir, join(portraitsDir, "derived"));
    syntaxCheckAllScripts(html);
  });

  test("the real repository build stays syntactically valid and embeds the real portrait", () => {
    // Exercises this script's own default paths (portraits/ next to this
    // test file), read-only — never writes into the real tree. Tolerant of
    // whatever portraits/derived/ holds at test time (Track E's concurrent
    // output; it may be empty, partial, or complete).
    const realPortraitsDir = HERE;
    const realDerivedDir = join(HERE, "derived");
    const { html, embedded } = buildViewerHtml(realPortraitsDir, realDerivedDir);
    expect(embedded.some((d) => d.filename === "sarthak-2026-09-02.rn" && d.kind === "portrait")).toBe(true);
    expect(embedded.some((d) => d.filename === "FORMAT.rn")).toBe(false);
    expect(embedded.some((d) => d.filename === "wants.rn")).toBe(false);
    syntaxCheckAllScripts(html);
  });
});
