import { describe, expect, test } from "bun:test";

// @ts-expect-error JavaScript web module intentionally has no generated declarations.
import * as RndWorkbench from "../web/rnd-workbench.js";

const { comparisonViewModel, previewViewModel, updatesViewModel } = RndWorkbench;

describe("Darksight .rnd workbench adapters", () => {
  test("derives only actions supported by authoritative update state", () => {
    const model = updatesViewModel({ path: "note.rnd", legacy: false, updates: [
      { sequenceId: "newer", state: "newer", applicable: true, message: "ready", currentPath: "one.rn", currentBlob: "b", pinnedBlob: "a" },
      { sequenceId: "raw", state: "unrecorded", applicable: false, message: "record first", currentPath: "two.rn", currentBlob: null, pinnedBlob: "a" },
      { sequenceId: "gone", state: "missing", applicable: false, message: "missing", currentPath: null, currentBlob: null, pinnedBlob: "a" },
    ] });
    expect(model.updates.map((item: { canApply: boolean; canRecord: boolean; canCompare: boolean }) => [item.canApply, item.canRecord, item.canCompare])).toEqual([
      [true, false, true],
      [false, true, false],
      [false, false, false],
    ]);
  });

  test("validates Markdown previews and side-by-side comparisons", () => {
    expect(previewViewModel({ path: "note.rnd", snapshotToken: "v1", markdown: "Light remains.", lints: [] })).toEqual({ path: "note.rnd", markdown: "Light remains.", lintCount: 0 });
    expect(comparisonViewModel({ sequenceId: "one", pinnedSource: "before", currentSource: "after", currentPath: "one.rn", state: "newer" })).toEqual({ sequenceId: "one", pinnedSource: "before", currentSource: "after", currentPath: "one.rn", state: "newer" });
  });

  test("rejects malformed service data", () => {
    expect(() => updatesViewModel({ path: "note.rnd", legacy: false, updates: [{ state: "invented" }] })).toThrow("invalid sequence update");
    expect(() => previewViewModel({ markdown: "missing evidence" })).toThrow("invalid Markdown preview");
    expect(() => comparisonViewModel({ sequenceId: "one", pinnedSource: null })).toThrow("invalid revision-comparison evidence");
  });
});
