import { expect, test } from "bun:test";

import { calibratePersonalHead, evaluateHead, maximumRecallLoss, splitExamplesBySession, trainCentroidHead, type PersonalTrainingExample } from "../src/personal-training.js";

function example(rag: string, sessionId: string, day: number, embedding: readonly number[]): PersonalTrainingExample {
  return { rag, sessionId, occurredAt: `2026-08-${String(day).padStart(2, "0")}T00:00:00.000Z`, embedding };
}

test("personal training reserves complete newest sessions for validation and test", () => {
  const examples = [
    example("claim", "s1", 1, [1, 0]), example("evidence", "s1", 1, [0, 1]),
    example("claim", "s2", 2, [1, 0]), example("evidence", "s2", 2, [0, 1]),
    example("claim", "s3", 3, [1, 0]), example("evidence", "s3", 3, [0, 1]),
    example("claim", "s4", 4, [1, 0]), example("evidence", "s4", 4, [0, 1]),
    example("claim", "s5", 5, [1, 0]), example("evidence", "s5", 5, [0, 1]),
  ];
  const split = splitExamplesBySession(examples);
  expect(split.trainSessions).toEqual(["s1", "s2", "s3"]);
  expect(split.validationSessions).toEqual(["s4"]);
  expect(split.testSessions).toEqual(["s5"]);
  expect(new Set(split.train.map((item) => item.sessionId))).toEqual(new Set(["s1", "s2", "s3"]));
});

test("a versioned centroid head is evaluated with top-one, top-five, and per-rag recall", () => {
  const training = [example("claim", "s1", 1, [1, 0]), example("evidence", "s1", 1, [0, 1])];
  const head = trainCentroidHead("signrep", training, "personal-1");
  const calibrated = calibratePersonalHead(head, [example("claim", "s2", 2, [0.99, 0.01]), example("evidence", "s2", 2, [0.01, 0.99])]);
  const metrics = evaluateHead(head, [example("claim", "s2", 2, [0.99, 0.01]), example("evidence", "s2", 2, [0.01, 0.99])]);
  expect(head.datasetSnapshot).toHaveLength(64);
  expect(metrics.top1).toBe(1);
  expect(metrics.top5).toBe(1);
  expect(metrics.perRagRecall).toEqual({ claim: 1, evidence: 1 });
  expect(calibrated.confidenceThreshold).toBeGreaterThanOrEqual(0.9);
  expect(calibrated.marginThreshold).toBeGreaterThanOrEqual(0.15);
  expect(maximumRecallLoss(metrics, metrics)).toBe(0);
});
