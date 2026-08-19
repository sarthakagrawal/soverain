import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync } from "node:fs";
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
  test("single, hyphenated, and meta names are obligations while only the generated direct pin is excluded", () => {
    const root = corpus();
    const source = "{<A note. ^christian ^critical-film ^e_acme-corp(def-v2,basis(review))>}\n";
    const analysis = analyzeAuthoringDocument(root, join(root, "notes.rn"), source, process.env);
    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;
    expect(analysis.undeclared).toEqual(["basis", "christian", "critical-film", "review"]);
    expect(analysis.occurrences.map((item) => item.handle)).toEqual(["christian", "critical-film", "e_acme-corp", "basis", "review"]);
    expect(analysis.occurrences[2]?.pin).toBe(2);
  });

  test("a typed tag declaration does not suppress its card and a completed tree discovers every rag once", () => {
    const root = corpus();
    const source = "{<A note. ^scope-narrowed[0.8] ^wink(happy,curious(kind)) ^under_score ^prop_claim>}\n";
    const analysis = analyzeAuthoringDocument(root, join(root, "notes.rn"), source, process.env);
    if (!analysis.ok) throw new Error(analysis.message);
    expect(analysis.obligations.map((item) => item.handle)).toEqual([
      "curious", "happy", "kind", "prop_claim", "scope-narrowed", "under_score", "wink",
    ]);
    expect(analysis.obligations.find((item) => item.handle === "scope-narrowed")?.state.kind).toBe("missing-card");
    const closing = source.indexOf("))") + 2;
    expect(completedOccurrences(source, analysis.occurrences, { startOffset: closing, insertedText: " ", startLine: 0 }).map((item) => item.handle)).toEqual([
      "wink", "happy", "curious", "kind",
    ]);
  });

  test("registered card documents, malformed documents, and ineligible hosts produce no repair candidates", () => {
    const root = corpus();
    const cardPath = join(root, "entities", "e_acme-corp.rn");
    const cardAnalysis = analyzeAuthoringDocument(root, cardPath, readFileSync(cardPath, "utf8"), process.env);
    expect(cardAnalysis.ok && cardAnalysis.occurrences.length === 0).toBe(true);
    const ineligible = analyzeAuthoringDocument(root, join(root, "notes.md"), "{<Note. ^topic>}\n", process.env);
    expect(ineligible.ok && ineligible.occurrences.length === 0).toBe(true);
    expect(analyzeAuthoringDocument(root, join(root, "broken.rn"), "{<broken ^topic", process.env).ok).toBe(false);
  });

  test("name letters follow the document grammar while whitespace closes the recognized occurrence", () => {
    const root = corpus();
    const source = "{<A note. ^christian >}\n";
    const analysis = analyzeAuthoringDocument(root, join(root, "notes.rn"), source, process.env);
    if (!analysis.ok) throw new Error(analysis.message);
    const at = source.indexOf("christian") + "christian".length;
    expect(completedOccurrences(source, analysis.occurrences, { startOffset: at, insertedText: "n", startLine: 0 })).toEqual([]);
    expect(completedOccurrences(source, analysis.occurrences, { startOffset: at, insertedText: "N", startLine: 0 }).map((item) => item.handle)).toEqual(["christian"]);
    expect(completedOccurrences(source, analysis.occurrences, { startOffset: at, insertedText: "-", startLine: 0 })).toEqual([]);
    expect(completedOccurrences(source, analysis.occurrences, { startOffset: at, insertedText: " ", startLine: 0 }).map((item) => item.handle)).toEqual(["christian"]);

    const declared = "#!renown/1.1\n{<A note. ^Sarthak >}\n";
    const declaredAnalysis = analyzeAuthoringDocument(root, join(root, "declared.rn"), declared, process.env);
    if (!declaredAnalysis.ok) throw new Error(declaredAnalysis.message);
    const declaredAt = declared.indexOf("Sarthak") + "Sarthak".length;
    expect(completedOccurrences(declared, declaredAnalysis.occurrences, { startOffset: declaredAt, insertedText: "N", startLine: 1 })).toEqual([]);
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
