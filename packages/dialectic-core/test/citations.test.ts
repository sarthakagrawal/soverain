import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadCorpus, reachableFrom } from "../src/chain.ts";
import { checkCitations } from "../src/citations.ts";

function corpusDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "dialectic-citations-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, `${name}.rn`), body, "utf8");
  return dir;
}

const item = (target: string, question: string, answer: string) =>
  `{<record: comprehension-item\nschema: soverain/comprehension-item@1\ntarget: ${target}\nquestion: ${question}\nanswer: ${answer}\n^comprehension-item>}`;

const citation = (id: string, author: string) =>
  `{<record: citation\nschema: soverain/citation@1\nid: ${id}\nauthor: ${author}\ntitle: a title\npublished: somewhere\nidentifier: doi 10.0000/x\nreached: its record\n^citation>}`;

const codes = (dir: string, root?: string) => {
  const corpus = loadCorpus(dir);
  const reachable = root === undefined ? undefined : reachableFrom(corpus, root);
  return checkCitations(corpus, reachable);
};

describe("citation identifiers resolve to records", () => {
  test("an identifier with a record is clean, and the record is counted", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<The root cites a scholar named McHenry ^fact ^cites(mchenry-1954)>}\n\n${citation("mchenry-1954", "Dean E. McHenry")}\n\n${item("The root cites", "Whom does the root cite?", "McHenry")}\n`,
    });
    const report = codes(dir);
    expect(report.diagnostics).toEqual([]);
    expect(report.uses.length).toBe(1);
    expect(report.records.length).toBe(1);
    expect(report.records[0]!.fields["author"]).toBe("Dean E. McHenry");
  });

  test("DD020: an identifier that resolves to nothing — the defect that returned run rag-loyal-opposition", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<The root cites a scholar named Henry ^fact ^cites(henry-1954)>}\n\n${item("The root cites", "Whom does the root cite?", "Henry")}\n`,
    });
    const report = codes(dir);
    expect(report.diagnostics.map((d) => d.code)).toEqual(["DD020"]);
    expect(report.diagnostics[0]!.message).toContain("henry-1954");
  });

  test("DD021: a citation rag written bare names nothing", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<The root claims a thing on a source ^fact ^source>}\n\n${item("The root claims", "What does the root claim?", "a thing")}\n`,
    });
    expect(codes(dir).diagnostics.map((d) => d.code)).toEqual(["DD021"]);
  });

  test("DD022: a record nothing cites is reported as a note", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<The root claims a thing and cites nobody ^fact>}\n\n${citation("orphan-1999", "Nobody")}\n\n${item("The root claims", "What does the root claim?", "a thing")}\n`,
    });
    expect(codes(dir).diagnostics.map((d) => d.code)).toEqual(["DD022"]);
  });

  test("DD023: a quotation with no source beside it", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<The root gives another's words below ^quote(somebody) ^verbatim>}\n\n${item("The root gives", "Whose words?", "another's")}\n`,
    });
    expect(codes(dir).diagnostics.map((d) => d.code)).toEqual(["DD023"]);
  });

  test("a quote rag with a source beside it is clean, and quote is not itself resolved", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<The root gives Bagehot's words below ^quote(bagehot) ^verbatim ^cites(bagehot-1867)>}\n\n${citation("bagehot-1867", "Walter Bagehot")}\n\n${item("The root gives", "Whose words?", "Bagehot's")}\n`,
    });
    expect(codes(dir).diagnostics).toEqual([]);
  });

  test("a root confines the report to the corpus that root reaches", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<The root cites nobody at all ^fact>}\n\n${item("The root cites", "Whom?", "nobody")}\n`,
      stranger: `#!renown/1.1\n# stranger\n\n{<A file of another corpus cites a ghost ^fact ^cites(ghost-1900)>}\n\n${item("A file of another", "Whom?", "a ghost")}\n`,
    });
    expect(codes(dir).diagnostics.map((d) => d.code)).toEqual(["DD020"]);
    expect(codes(dir, "root").diagnostics).toEqual([]);
  });

  test("DD024: a comprehension item whose target no longer matches its sequence", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<The root says a shortened thing ^fact>}\n\n${item("The root says a much longer thing", "What does the root say?", "a shortened thing")}\n`,
    });
    const report = codes(dir);
    expect(report.diagnostics.map((d) => d.code)).toEqual(["DD024"]);
    expect(report.diagnostics[0]!.message).toContain("matches no sequence");
  });

  test("DD024 is not raised for an item whose target still matches", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<The root says a shortened thing ^fact>}\n\n${item("The root says", "What does the root say?", "a shortened thing")}\n`,
    });
    expect(codes(dir).diagnostics).toEqual([]);
  });

  test("records are read from record sequences only, so prose naming a record is not one", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<A sequence may mention record citation in prose without declaring one ^fact ^cites(ghost-1900)>}\n\n${item("A sequence may", "What may a sequence do?", "mention")}\n`,
    });
    const report = codes(dir);
    expect(report.records).toEqual([]);
    expect(report.diagnostics.map((d) => d.code)).toEqual(["DD020"]);
  });
});
