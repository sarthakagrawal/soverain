import { describe, expect, test } from "bun:test";

import { LandmarkSignModelProvider, rankEmbedding, requiresTopFive } from "../src/multimodal-model.js";
import { leaveOneOutMetrics, transformOffset } from "../src/multimodal-input.js";

describe("personal ASL ranking and ordered insertion anchors", () => {
  test("candidate lists are similarity-ranked, capped at five, and calibrated", () => {
    const candidates = rankEmbedding([1, 0], [
      { rag: "sixth", embeddings: [[-1, 0]], acceptedTakes: 6, verificationPasses: 3, alwaysConfirm: false },
      { rag: "second", embeddings: [[0.8, 0.2]], acceptedTakes: 6, verificationPasses: 3, alwaysConfirm: false },
      { rag: "first", embeddings: [[1, 0]], acceptedTakes: 6, verificationPasses: 3, alwaysConfirm: false },
      { rag: "third", embeddings: [[0.6, 0.4]], acceptedTakes: 6, verificationPasses: 3, alwaysConfirm: false },
      { rag: "fourth", embeddings: [[0.3, 0.7]], acceptedTakes: 6, verificationPasses: 3, alwaysConfirm: false },
      { rag: "fifth", embeddings: [[0, 1]], acceptedTakes: 6, verificationPasses: 3, alwaysConfirm: false },
    ]);
    expect(candidates.map((candidate) => candidate.rag)).toEqual(["first", "second", "third", "fourth", "fifth"]);
    expect(candidates[0]!.confidence).toBeGreaterThan(candidates[1]!.confidence);
    expect(requiresTopFive([{ ...candidates[0]!, confidence: 0.95 }], 1)).toBe(false);
    expect(requiresTopFive(candidates, 0.4)).toBe(true);
  });

  test("landmark fallback produces stable normalized embeddings", async () => {
    const provider = new LandmarkSignModelProvider();
    const embedding = await provider.embed({ eventId: "event", mediaPath: null, features: [[0, 1], [1, 0]] });
    expect(embedding).toHaveLength(6);
    expect(Math.sqrt(embedding.reduce((sum, value) => sum + value * value, 0))).toBeCloseTo(1, 8);
  });

  test("pending positions stay before later dictation and follow earlier edits", () => {
    expect(transformOffset(10, [{ rangeOffset: 10, rangeLength: 0, text: "later speech" }], "before")).toBe(10);
    expect(transformOffset(10, [{ rangeOffset: 2, rangeLength: 3, text: "longer" }], "before")).toBe(13);
    expect(transformOffset(10, [{ rangeOffset: 8, rangeLength: 5, text: "x" }], "before")).toBe(8);
  });

  test("session-separated samples can be evaluated without random clip leakage", () => {
    const metrics = leaveOneOutMetrics([
      { rag: "claim", embeddings: [[1, 0], [0.99, 0.01]], acceptedTakes: 20, verificationPasses: 3, alwaysConfirm: false },
      { rag: "evidence", embeddings: [[0, 1], [0.01, 0.99]], acceptedTakes: 20, verificationPasses: 3, alwaysConfirm: false },
    ]);
    expect(metrics.top1).toBe(1);
    expect(metrics.top5).toBe(1);
  });
});
