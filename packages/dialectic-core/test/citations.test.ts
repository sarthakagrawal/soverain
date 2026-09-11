import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, test } from "bun:test";

// Landed form: the modules under test are the package's own (x44-citation-universe landed as a delta);
// the staged overlay and its patch belong to the engineering tree, and scratch lives under the OS temp dir.
const REPO = join(import.meta.dir, "../../..");
const SCRATCH = mkdtempSync(join(tmpdir(), "dialectic-citations-"));
const LANDED_CLI = join(import.meta.dir, "../src/cli.ts");
const { checkCitations } = await import("../src/citations.ts");
const { loadCorpus, reachableFrom } = await import("../src/chain.ts");

function corpusDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(SCRATCH, "corpus-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, `${name}.rn`), body, "utf8");
  return dir;
}

const citation = (id: string, author: string) =>
  `{<record: citation\nschema: soverain/citation@1\nid: ${id}\nauthor: ${author}\ntitle: a title\npublished: somewhere\nidentifier: doi 10.0000/x\nreached: its record\n^citation>}`;

const quotation = (id: string) =>
  `{<record: quotation\nschema: soverain/quotation@1\nid: ${id}\nauthor: an author\nwork: a work\ntranslator: none\nsource-url: none\ntext: exact words\n^quotation>}`;

const source = (id: string) => `#!renown/1.1\n# root\n\n{<The root cites a source ^source(${id})>}\n`;

function report(files: Record<string, string>, root?: string) {
  const dir = corpusDir(files);
  const corpus = loadCorpus(dir);
  const checked = root === undefined ? undefined : reachableFrom(corpus, root);
  return { dir, report: checkCitations(corpus, checked) };
}

describe("citation resolution universes", () => {
  test("a citation record in an unreachable file resolves a reachable use", () => {
    const { report: result } = report({ root: source("remote"), remote: `#!renown/1.1\n# remote\n\n{<Remote holds a record no root reaches>}\n\n${citation("remote", "A Publisher")}\n\n{<The unreachable file has a dangling source ^source(unreachable)>}\n` }, "root");
    expect(result.checkedFiles).toEqual(["root"]);
    expect(result.resolutionFiles).toEqual(["remote", "root"]);
    expect(result.uses).toHaveLength(1);
    expect(result.diagnostics).toEqual([]);
    expect(result.records[0]!.kind).toBe("citation");
    expect(result.resolutions).toEqual([{ id: "remote", kind: "citation", file: expect.stringContaining("remote.rn"), line: 6 }]);
  });

  test("a record cited only outside the checked root is not DD022", () => {
    const { report: result } = report({
      root: "#!renown/1.1\n# root\n\n{<The checked root cites nobody ^fact>}\n",
      remote: `#!renown/1.1\n# remote\n\n{<The remote file cites the record ^source(outside-root)>}\n\n${citation("outside-root", "Outside root")}\n`,
    }, "root");
    expect(result.checkedFiles).toEqual(["root"]);
    expect(result.uses).toEqual([]);
    expect(result.records.map((record: { id: string }) => record.id)).toEqual(["outside-root"]);
    expect(result.diagnostics).toEqual([]);
  });

  test("a quotation record in the same file resolves its source", () => {
    const { report: result } = report({ root: `${source("quoted")}\n${quotation("quoted")}\n` });
    expect(result.diagnostics).toEqual([]);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]!.kind).toBe("quotation");
    expect(result.resolutions[0]!.kind).toBe("quotation");
    expect(result.resolutions[0]!.file).toContain("root.rn");
  });

  test("DD020 remains for an identifier declared by neither record kind", () => {
    const { report: result } = report({ root: source("missing") });
    expect(result.records).toEqual([]);
    expect(result.resolutions).toEqual([]);
    expect(result.diagnostics.map((diagnostic: { code: string }) => diagnostic.code)).toEqual(["DD020"]);
  });

  test("DD026 is exercised by a duplicate-declaration fixture", () => {
    const { report: result } = report({
      root: source("duplicate"),
      citation: `#!renown/1.1\n# citation\n\n{<A file that declares an identifier>}\n\n${citation("duplicate", "First")}\n`,
      quotation: `#!renown/1.1\n# quotation\n\n{<Another file that declares the same identifier>}\n\n${quotation("duplicate")}\n`,
    });
    expect(result.diagnostics.map((diagnostic: { code: string }) => diagnostic.code)).toEqual(["DD026"]);
    expect(result.diagnostics[0]!.message).toContain("citation");
    expect(result.diagnostics[0]!.message).toContain("quotation");
    expect(result.resolutions.map((resolution: { kind: string }) => resolution.kind)).toEqual(["citation", "quotation"]);
  });

  test("DD022 still notes a record nothing cites", () => {
    const { report: result } = report({ root: `#!renown/1.1\n# root\n\n{<The root cites nobody ^fact>}\n\n${citation("orphan", "Nobody")}\n` });
    expect(result.diagnostics.map((diagnostic: { code: string }) => diagnostic.code)).toEqual(["DD022"]);
  });

  test("a quotation without an id is not indexed as an uncited record", () => {
    const { report: result } = report({ root: `#!renown/1.1\n# root\n\n{<The root cites nobody ^fact>}\n\n{<record: quotation\nschema: soverain/quotation@1\nauthor: Nobody\nwork: a work\ntranslator: none\nsource-url: none\ntext: exact words\n^quotation>}\n` });
    expect(result.records).toEqual([]);
    expect(result.diagnostics).toEqual([]);
  });
});

describe("patched citation CLI", () => {
  test("the plain header counts checked and resolution files separately", () => {
    const { dir } = report({ root: source("remote"), remote: `#!renown/1.1\n# remote\n\n{<Remote holds a record no root reaches>}\n\n${citation("remote", "A Publisher")}\n` });
    const cli = LANDED_CLI;
    const result = spawnSync(process.execPath, [cli, "citations", dir, "--root", "root", "--strict"], { cwd: REPO, encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("1 citation rags in 1 checked files, 1 records in 2 resolution files, 0 unresolved");
    expect(result.stdout).toContain("resolved \"remote\" -> citation record");
    expect(result.stdout).toContain("remote.rn:6");
  });
});

test("the landed CLI carries the resolution-files output", () => {
  expect(readFileSync(LANDED_CLI, "utf8")).toContain("resolution files");
});
