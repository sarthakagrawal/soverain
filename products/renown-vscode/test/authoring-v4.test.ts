import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
  analyzeAuthoringDocument,
  byteToCharIndex,
  completedOccurrences,
  pinEditsFor,
} = await import("../src/authoring.js");

const FIXTURE = new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url).pathname;

function corpus(): string {
  const root = mkdtempSync(join(tmpdir(), "renown-authoring-v4-"));
  cpSync(FIXTURE, root, { recursive: true });
  return root;
}

describe("parser-recognized authoring completion", () => {
  test("single and hyphenated names are discovered from the graph while protocol/meta rags are excluded", () => {
    const root = corpus();
    const source = "{<A note. ^christian ^critical-film ^e_acme-corp(def-v2,basis(review))>}\n";
    const analysis = analyzeAuthoringDocument(root, join(root, "notes.rn"), source, process.env);
    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;
    expect(analysis.undeclared).toEqual(["christian", "critical-film"]);
    expect(analysis.occurrences.map((item) => item.handle)).toEqual(["christian", "critical-film", "e_acme-corp"]);
    expect(analysis.occurrences[2]?.pin).toBe(2);
  });

  test("machine protocol atoms never auto-register or receive definition pins", () => {
    const root = corpus();
    const source = "{<A generated note. ^machine-provenance1>}\n{<A human zone. ^machine-zone1>}\n";
    const analysis = analyzeAuthoringDocument(root, join(root, "notes.rn"), source, process.env);
    expect(analysis).toEqual({ ok: true, occurrences: [], undeclared: [] });
    if (!analysis.ok) return;
    expect(pinEditsFor(source, analysis.occurrences)).toEqual([]);
  });

  test("letters never complete a prefix; whitespace closes exactly the recognized occurrence", () => {
    const root = corpus();
    const source = "{<A note. ^christian >}\n";
    const analysis = analyzeAuthoringDocument(root, join(root, "notes.rn"), source, process.env);
    if (!analysis.ok) throw new Error(analysis.message);
    const at = source.indexOf("christian") + "christian".length;
    expect(completedOccurrences(source, analysis.occurrences, { startOffset: at, insertedText: "n", startLine: 0 })).toEqual([]);
    expect(completedOccurrences(source, analysis.occurrences, { startOffset: at, insertedText: "-", startLine: 0 })).toEqual([]);
    expect(completedOccurrences(source, analysis.occurrences, { startOffset: at, insertedText: " ", startLine: 0 }).map((item) => item.handle)).toEqual(["christian"]);
  });

  test("pin insertion preserves existing direct meta children and is byte-safe after multibyte prose", () => {
    const root = corpus();
    const source = "{<🙂 note. ^e_acme-corp(basis(review))>}\n";
    const analysis = analyzeAuthoringDocument(root, join(root, "notes.rn"), source, process.env);
    if (!analysis.ok) throw new Error(analysis.message);
    const edits = pinEditsFor(source, analysis.occurrences);
    expect(edits).toHaveLength(1);
    const edit = edits[0]!;
    const result = source.slice(0, edit.offset) + edit.text + source.slice(edit.offset);
    expect(result).toContain("^e_acme-corp(def-v2,basis(review))");
    expect(byteToCharIndex(source, analysis.occurrences[0]!.startByte)).toBe(source.indexOf("e_acme-corp"));
  });
});
