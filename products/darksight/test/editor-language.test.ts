import { describe, expect, test } from "bun:test";

// @ts-expect-error JavaScript web module intentionally has no generated declarations.
import * as EditorLanguage from "../web/editor-language.js";

const {
  applyTextEdits, codeActionsViewModel, completionViewModel, definitionViewModel,
  hoverViewModel, inlayHintsViewModel, offsetAt, positionAt,
} = EditorLanguage;

describe("Darksight native Renown language adapters", () => {
  test("round-trips textarea offsets and LSP positions", () => {
    const text = "first\nsecond\n";
    for (let offset = 0; offset <= text.length; offset += 1) expect(offsetAt(text, positionAt(text, offset))).toBe(offset);
    expect(offsetAt(text, { line: 4, character: 0 })).toBeNull();
    expect(offsetAt(text, { line: 0, character: 9 })).toBeNull();
  });

  test("applies completion snippets and selects the first placeholder", () => {
    const source = "{<A ^cav>}\n";
    const result = applyTextEdits(source, [{
      range: { start: { line: 0, character: 5 }, end: { line: 0, character: 8 } },
      newText: "cave[${1:value}]",
    }]);
    expect(result).toEqual({ ok: true, text: "{<A ^cave[value]>}\n", selectionStart: 10, selectionEnd: 15 });
  });

  test("rejects overlapping, reversed, and out-of-document language edits", () => {
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 2 } };
    expect(applyTextEdits("abc", [{ range, newText: "a" }, { range, newText: "b" }])).toMatchObject({ ok: false });
    expect(applyTextEdits("abc", [{ range: { start: range.end, end: range.start }, newText: "a" }])).toMatchObject({ ok: false });
    expect(applyTextEdits("abc", [{ range: { start: { line: 2, character: 0 }, end: { line: 2, character: 0 } }, newText: "a" }])).toMatchObject({ ok: false });
  });

  test("builds safe completion, hover, inlay, and code-action views", () => {
    const range = { start: { line: 0, character: 2 }, end: { line: 0, character: 4 } };
    const item = { label: "cave", textEdit: { range, newText: "cave" }, documentation: { value: "**def-v1**\n\nA shadowed place." } };
    expect(completionViewModel([item])).toEqual([{ label: "cave", documentation: "def-v1\n\nA shadowed place.", item }]);
    expect(hoverViewModel({ contents: { value: "**^cave**\n\n[Open](file:///cave.rn)" } })).toEqual({ text: "^cave\n\nOpen — file:///cave.rn" });
    expect(inlayHintsViewModel([{ position: { line: 1, character: 3 }, label: ": likelihood" }, { bad: true }])).toEqual([{ position: { line: 1, character: 3 }, label: ": likelihood" }]);
    expect(codeActionsViewModel([{ title: "Replace", edit: { changes: { "file:///note.rn": [{ range, newText: "cave" }] } } }], "file:///note.rn"))
      .toEqual([{ title: "Replace", edits: [{ range, newText: "cave" }] }]);
  });

  test("definition navigation stays inside the open corpus inventory", () => {
    const documents = [{ path: "entities/cave.rn", title: "cave" }];
    const range = { start: { line: 2, character: 0 }, end: { line: 2, character: 4 } };
    expect(definitionViewModel({ uri: "file:///corpus/entities/cave.rn", range }, "/corpus", documents)).toEqual({ descriptor: documents[0], range });
    expect(definitionViewModel({ uri: "file:///outside/cave.rn", range }, "/corpus", documents)).toBeNull();
    expect(definitionViewModel({ uri: "https://example.test/cave.rn", range }, "/corpus", documents)).toBeNull();
  });
});
