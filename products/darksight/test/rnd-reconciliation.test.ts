import { describe, expect, test } from "bun:test";

// @ts-expect-error JavaScript web module intentionally has no generated declarations.
import * as RndReconciliation from "../web/rnd-reconciliation.js";

const { reconciliationOptions, reconciliationViewModel } = RndReconciliation;

const required = {
  kind: "reconcile",
  snapshotToken: "snapshot-1",
  message: "Choose deliberately.",
  ambiguities: [
    { id: "split-1", kind: "split", oldSequenceIds: ["seq-a"], nextIndexes: [1, 2], message: "One became two." },
    { id: "merge-1", kind: "merge", oldSequenceIds: ["seq-b", "seq-c"], nextIndexes: [3], message: "Two became one." },
  ],
  divergences: [
    { sequenceId: "seq-d", pinnedBlob: "a", looseBlob: "b", projectionSource: "projection", looseSource: "loose", recorded: true },
    { sequenceId: "seq-e", pinnedBlob: "a", looseBlob: "b", projectionSource: "projection", looseSource: "unrecorded", recorded: false },
  ],
};

describe("Darksight .rnd reconciliation", () => {
  test("turns engine evidence into explicit identity and revision choices", () => {
    const model = reconciliationViewModel(required, { members: [{ sequenceId: "seq-b", pinnedSource: "{<The former sequence.>}" }] });
    expect(model.resolvable).toBe(true);
    expect(model.ambiguities[0]?.choices.map((choice: { value: string }) => choice.value)).toEqual(["next:1", "next:2"]);
    expect(model.ambiguities[1]?.choices[0]?.detail).toBe("The former sequence.");
    expect(model.divergences[0]?.choices.map((choice: { value: string }) => choice.value)).toEqual(["projection", "loose"]);
    expect(model.divergences[1]?.choices.map((choice: { value: string }) => choice.value)).toEqual(["projection"]);
  });

  test("produces the exact PlanPublishOptions shape", () => {
    expect(reconciliationOptions(required, new Map([
      ["identity:split-1", "next:2"],
      ["identity:merge-1", "prior:seq-c"],
      ["divergence:seq-d", "loose"],
      ["divergence:seq-e", "projection"],
    ]))).toEqual({
      identities: [
        { ambiguityId: "split-1", retainedNextIndex: 2 },
        { ambiguityId: "merge-1", retainedSequenceId: "seq-c" },
      ],
      divergences: { "seq-d": "loose", "seq-e": "projection" },
    });
  });

  test("fails closed for absent, forged, and many-to-many choices", () => {
    expect(() => reconciliationOptions(required, {})).toThrow("Choose which identity survives the split");
    expect(() => reconciliationOptions(required, {
      "identity:split-1": "next:99",
      "identity:merge-1": "prior:seq-c",
      "divergence:seq-d": "loose",
      "divergence:seq-e": "projection",
    })).toThrow("Choose which identity survives the split");
    expect(() => reconciliationOptions({
      ...required,
      ambiguities: [{ id: "complex", kind: "many-to-many", oldSequenceIds: ["a", "b"], nextIndexes: [0, 1], message: "Complex." }],
      divergences: [],
    }, {})).toThrow("Isolate one split or merge");
  });

  test("rejects malformed service evidence", () => {
    expect(() => reconciliationViewModel({ ...required, divergences: [{ sequenceId: "seq", recorded: true }] })).toThrow("invalid revision-divergence evidence");
  });
});
