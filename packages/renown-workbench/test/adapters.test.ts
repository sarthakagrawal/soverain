/**
 * RED contract: the two Darksight web replicas promoted into the stack as typed
 * TypeScript — R3 draft-ahead, §5.1 item 1 of
 * fleet/type-change-proposals/renown-workbench-boundary.rn.
 *
 * {<These suites import by RELATIVE PATH deliberately. The proposal's §5.2 says the
 * in-place suites are inert until the ceremony lands, but that is true only of the
 * BARE specifier `@soverain/renown-workbench`, which cannot resolve without a
 * package manifest. The impl files are free paths and are importable today, so the
 * draft-ahead work is gated by a real suite instead of a skipped one. ^decision ^why>}
 *
 * {<The promotion must be behaviour-preserving to the byte where the fixture can see
 * it: products/darksight/test/rnd-workbench.test.ts and editor-language.test.ts must
 * pass unmodified when their import flips from ../web/*.js to the package, so every
 * assertion those fixtures make is restated here against the promoted code, plus the
 * cases they do not cover. ^contract ^cutover-equivalence>}
 *
 * {<Rejection MESSAGES are contract, not cosmetics — the fixture asserts substrings of
 * them ("invalid sequence update", "invalid Markdown preview", "invalid
 * revision-comparison evidence"). The promoted adapters raise RenownWorkbenchError
 * whose message preserves the replica's full string exactly. Rewording one is the
 * single edit that falsifies the cutover. ^invariant ^message-pins>}
 */
import { describe, expect, test } from "bun:test";

import { RenownWorkbenchError } from "../src/failure.ts";
import { comparisonViewModel, previewViewModel, updatesViewModel } from "../src/revision-views.ts";
import {
  applyTextEdits,
  codeActionsViewModel,
  completionViewModel,
  definitionViewModel,
  hoverViewModel,
  inlayHintsViewModel,
  offsetAt,
  positionAt,
} from "../src/language-views.ts";

describe("revision views — legality derived from authoritative state", () => {
  test("derives only the actions the update state supports (the fixture's truth table)", () => {
    const model = updatesViewModel({ path: "note.rnd", legacy: false, updates: [
      { sequenceId: "newer", state: "newer", applicable: true, message: "ready", currentPath: "one.rn", currentBlob: "b", pinnedBlob: "a" },
      { sequenceId: "raw", state: "unrecorded", applicable: false, message: "record first", currentPath: "two.rn", currentBlob: null, pinnedBlob: "a" },
      { sequenceId: "gone", state: "missing", applicable: false, message: "missing", currentPath: null, currentBlob: null, pinnedBlob: "a" },
    ] });
    expect(model.updates.map((item) => [item.canApply, item.canRecord, item.canCompare])).toEqual([
      [true, false, true],
      [false, true, false],
      [false, false, false],
    ]);
    expect(model.path).toBe("note.rnd");
    expect(model.legacy).toBe(false);
  });

  test("canRecord requires BOTH unrecorded state and a current path", () => {
    const model = updatesViewModel({ path: "n.rnd", legacy: false, updates: [
      { sequenceId: "a", state: "unrecorded", applicable: false, message: "m", currentPath: null, currentBlob: null, pinnedBlob: "p" },
      { sequenceId: "b", state: "current", applicable: false, message: "m", currentPath: "x.rn", currentBlob: null, pinnedBlob: "p" },
    ] });
    expect(model.updates.map((item) => item.canRecord)).toEqual([false, false]);
  });

  test("a missing pinnedBlob becomes the empty string rather than undefined", () => {
    const model = updatesViewModel({ path: "n.rnd", legacy: true, updates: [
      { sequenceId: "a", state: "detached", applicable: false, message: "m", currentPath: null, currentBlob: null },
    ] });
    expect(model.updates[0]!.pinnedBlob).toBe("");
  });

  test("accepts every state of the authoritative union and no invented one", () => {
    for (const state of ["current", "newer", "unrecorded", "missing", "detached"] as const) {
      const model = updatesViewModel({ path: "n.rnd", legacy: false, updates: [
        { sequenceId: "s", state, applicable: false, message: "m", currentPath: null, currentBlob: null, pinnedBlob: "p" },
      ] });
      expect(model.updates[0]!.state).toBe(state);
    }
    expect(() => updatesViewModel({ path: "n.rnd", legacy: false, updates: [{ sequenceId: "s", state: "invented", applicable: false, message: "m", currentPath: null, currentBlob: null }] }))
      .toThrow("invalid sequence update");
  });

  test("validates Markdown previews and side-by-side comparisons (the fixture's shapes)", () => {
    expect(previewViewModel({ path: "note.rnd", snapshotToken: "v1", markdown: "Light remains.", lints: [] }))
      .toEqual({ path: "note.rnd", markdown: "Light remains.", lintCount: 0 });
    expect(comparisonViewModel({ sequenceId: "one", pinnedSource: "before", currentSource: "after", currentPath: "one.rn", state: "newer" }))
      .toEqual({ sequenceId: "one", pinnedSource: "before", currentSource: "after", currentPath: "one.rn", state: "newer" });
    expect(comparisonViewModel({ sequenceId: "one", pinnedSource: "before", currentSource: null, state: "missing" }).currentPath).toBeNull();
  });

  test("rejects malformed service data with the exact replica messages", () => {
    expect(() => updatesViewModel({ path: "note.rnd", legacy: false, updates: [{ state: "invented" }] }))
      .toThrow("Renown returned an invalid sequence update.");
    expect(() => previewViewModel({ markdown: "missing evidence" }))
      .toThrow("Renown returned an invalid Markdown preview.");
    expect(() => comparisonViewModel({ sequenceId: "one", pinnedSource: null }))
      .toThrow("Renown returned invalid revision-comparison evidence.");
    expect(() => updatesViewModel({ path: "note.rnd", legacy: "no", updates: [] }))
      .toThrow("Renown returned invalid sequence-update evidence.");
  });

  test("every rejection is a RenownWorkbenchError carrying an RW code", () => {
    for (const call of [
      () => updatesViewModel(null),
      () => previewViewModel({}),
      () => comparisonViewModel({ sequenceId: 1 }),
    ]) {
      let caught: unknown;
      try { call(); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(RenownWorkbenchError);
      expect((caught as RenownWorkbenchError).code).toMatch(/^RW\d{3}$/);
    }
  });
});

describe("language views — positions, edits, and corpus containment", () => {
  test("positionAt and offsetAt round-trip and clamp out-of-range offsets", () => {
    const text = "alpha\nbeta\ngamma";
    expect(positionAt(text, 0)).toEqual({ line: 0, character: 0 });
    expect(positionAt(text, 8)).toEqual({ line: 1, character: 2 });
    expect(positionAt(text, 9_999)).toEqual({ line: 2, character: 5 });
    expect(offsetAt(text, { line: 1, character: 2 })).toBe(8);
    expect(offsetAt(text, { line: 9, character: 0 })).toBeNull();
    expect(offsetAt(text, { line: 0, character: 99 })).toBeNull();
  });

  test("applies an edit and reports a caret, not a selection, when there is no placeholder", () => {
    const result = applyTextEdits("hello world", [{ range: { start: { line: 0, character: 6 }, end: { line: 0, character: 11 } }, newText: "there" }]);
    expect(result).toEqual({ ok: true, text: "hello there", selectionStart: 11, selectionEnd: 11 });
  });

  test("a ${1:value} placeholder selects the value and $n placeholders vanish", () => {
    const result = applyTextEdits("x", [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, newText: "{<${1:claim} ^rag>}$0" }]);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.text).toBe("{<claim ^rag>}");
    expect(result.text.slice(result.selectionStart, result.selectionEnd)).toBe("claim");
  });

  test("refuses no edits, invalid edits, out-of-document ranges, and overlaps", () => {
    expect(applyTextEdits("a", [])).toEqual({ ok: false, message: "No text edit was supplied." });
    expect(applyTextEdits("a", [{ range: null, newText: "x" }])).toEqual({ ok: false, message: "The language service returned an invalid text edit." });
    expect(applyTextEdits("a", [{ range: { start: { line: 5, character: 0 }, end: { line: 5, character: 1 } }, newText: "x" }]))
      .toEqual({ ok: false, message: "The language-service edit is outside this document." });
    expect(applyTextEdits("abcdef", [
      { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 4 } }, newText: "X" },
      { range: { start: { line: 0, character: 2 }, end: { line: 0, character: 6 } }, newText: "Y" },
    ]).ok).toBe(false);
  });

  test("applies multiple disjoint edits back to front without corrupting offsets", () => {
    const result = applyTextEdits("one two three", [
      { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } }, newText: "1" },
      { range: { start: { line: 0, character: 8 }, end: { line: 0, character: 13 } }, newText: "3" },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.text).toBe("1 two 3");
  });

  test("completion strips markup and drops items with no usable edit", () => {
    const view = completionViewModel([
      { label: "^rag", textEdit: { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, newText: "^rag" }, documentation: { value: "**bold** `code` [text](href)" } },
      { label: "broken" },
    ]);
    expect(view).toHaveLength(1);
    expect(view[0]!.label).toBe("^rag");
    expect(view[0]!.documentation).toBe("bold code text — href");
    expect(completionViewModel("not an array")).toEqual([]);
  });

  test("hover returns stripped text or null, never a partial object", () => {
    expect(hoverViewModel({ contents: { value: "**a** `b`" } })).toEqual({ text: "a b" });
    expect(hoverViewModel({ contents: {} })).toBeNull();
    expect(hoverViewModel(null)).toBeNull();
  });

  test("definition navigation refuses anything outside the corpus root", () => {
    const documents = [{ path: "notes/one.rn" }];
    const inside = definitionViewModel({ uri: "file:///corpus/notes/one.rn", range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }, "/corpus", documents);
    expect(inside?.descriptor).toEqual({ path: "notes/one.rn" });
    expect(definitionViewModel({ uri: "file:///elsewhere/one.rn", range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }, "/corpus", documents)).toBeNull();
    expect(definitionViewModel({ uri: "https://example.com/one.rn", range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }, "/corpus", documents)).toBeNull();
    expect(definitionViewModel({ uri: "file:///corpus/notes/absent.rn", range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }, "/corpus", documents)).toBeNull();
    expect(definitionViewModel({ uri: "file:///corpus/notes/one.rn", range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }, "/corpus/", documents)?.descriptor).toEqual({ path: "notes/one.rn" });
  });

  test("inlay hints and code actions keep only well-formed entries", () => {
    expect(inlayHintsViewModel([{ label: "x", position: { line: 0, character: 1 } }, { label: 5, position: { line: 0, character: 1 } }, null]))
      .toEqual([{ label: "x", position: { line: 0, character: 1 } }]);
    const edits = [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, newText: "z" }];
    expect(codeActionsViewModel([{ title: "fix", edit: { changes: { "file:///d.rn": edits } } }, { title: "no edits" }], "file:///d.rn"))
      .toEqual([{ title: "fix", edits }]);
    expect(codeActionsViewModel(null, "file:///d.rn")).toEqual([]);
  });
});
