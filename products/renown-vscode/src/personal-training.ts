import { createHash } from "node:crypto";

import { normalizeVector, rankEmbedding, type RagPrototype } from "./multimodal-model.js";

export interface PersonalTrainingExample {
  readonly rag: string;
  readonly embedding: readonly number[];
  readonly sessionId: string;
  readonly occurredAt: string;
}

export interface SessionTrainingSplit {
  readonly train: readonly PersonalTrainingExample[];
  readonly validation: readonly PersonalTrainingExample[];
  readonly test: readonly PersonalTrainingExample[];
  readonly trainSessions: readonly string[];
  readonly validationSessions: readonly string[];
  readonly testSessions: readonly string[];
}

export interface PersonalHead {
  readonly schemaVersion: 1;
  readonly modelId: string;
  readonly baseModelId: string;
  readonly datasetSnapshot: string;
  readonly createdAt: string;
  readonly weights: readonly { readonly rag: string; readonly embedding: readonly number[] }[];
  readonly confidenceThreshold?: number;
  readonly marginThreshold?: number;
}

export function calibratePersonalHead(head: PersonalHead, validation: readonly PersonalTrainingExample[]): PersonalHead {
  const ranked = validation.map((example) => ({ expected: example.rag, candidates: rankEmbedding(example.embedding, headPrototypes(head)) }));
  let best = { confidence: 1, margin: 1, accepted: 0 };
  for (const confidence of [0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.92, 0.95, 0.97, 0.99]) {
    for (const margin of [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3]) {
      const accepted = ranked.filter(({ candidates }) => {
        const first = candidates[0];
        const second = candidates[1];
        return first !== undefined && first.confidence >= confidence && (second === undefined || first.confidence - second.confidence >= margin);
      });
      const precision = accepted.length === 0 ? 1 : accepted.filter(({ expected, candidates }) => candidates[0]?.rag === expected).length / accepted.length;
      if (precision >= 0.98 && accepted.length > best.accepted) best = { confidence, margin, accepted: accepted.length };
    }
  }
  return { ...head, confidenceThreshold: Math.max(0.9, best.confidence), marginThreshold: Math.max(0.15, best.margin) };
}

export interface HeadMetrics {
  readonly top1: number;
  readonly top5: number;
  readonly perRagRecall: Readonly<Record<string, number>>;
  readonly samples: number;
}

export function splitExamplesBySession(examples: readonly PersonalTrainingExample[]): SessionTrainingSplit {
  const firstSeen = new Map<string, string>();
  for (const example of examples) {
    const current = firstSeen.get(example.sessionId);
    if (current === undefined || example.occurredAt < current) firstSeen.set(example.sessionId, example.occurredAt);
  }
  const sessions = [...firstSeen].sort((left, right) => left[1].localeCompare(right[1]) || left[0].localeCompare(right[0])).map(([session]) => session);
  if (sessions.length < 3) return { train: [], validation: [], test: [], trainSessions: [], validationSessions: [], testSessions: [] };
  const holdoutCount = Math.max(1, Math.ceil(sessions.length * 0.2));
  const testSessions = sessions.slice(-holdoutCount);
  const validationStart = Math.max(1, sessions.length - holdoutCount * 2);
  const validationSessions = sessions.slice(validationStart, sessions.length - holdoutCount);
  const trainSessions = sessions.slice(0, validationStart);
  const trainSet = new Set(trainSessions);
  const validationSet = new Set(validationSessions);
  const testSet = new Set(testSessions);
  return {
    train: examples.filter((example) => trainSet.has(example.sessionId)),
    validation: examples.filter((example) => validationSet.has(example.sessionId)),
    test: examples.filter((example) => testSet.has(example.sessionId)),
    trainSessions,
    validationSessions,
    testSessions,
  };
}

export function trainCentroidHead(baseModelId: string, examples: readonly PersonalTrainingExample[], modelId = `${baseModelId}-personal-${Date.now()}`): PersonalHead {
  const grouped = new Map<string, readonly (readonly number[])[]>();
  for (const example of examples) grouped.set(example.rag, [...(grouped.get(example.rag) ?? []), example.embedding]);
  const weights = [...grouped].flatMap(([rag, embeddings]) => {
    const width = embeddings[0]?.length ?? 0;
    const compatible = embeddings.filter((embedding) => embedding.length === width);
    if (width === 0 || compatible.length === 0) return [];
    const centroid = normalizeVector(Array.from({ length: width }, (_, index) => compatible.reduce((sum, embedding) => sum + (embedding[index] ?? 0), 0) / compatible.length));
    return [{ rag, embedding: centroid }];
  }).sort((left, right) => left.rag.localeCompare(right.rag));
  const datasetSnapshot = createHash("sha256").update(JSON.stringify(examples.map((example) => ({ rag: example.rag, sessionId: example.sessionId, occurredAt: example.occurredAt, embedding: example.embedding })))).digest("hex");
  return { schemaVersion: 1, modelId, baseModelId, datasetSnapshot, createdAt: new Date().toISOString(), weights };
}

export function headPrototypes(head: PersonalHead): RagPrototype[] {
  return head.weights.map((weight) => ({ rag: weight.rag, embeddings: [weight.embedding], acceptedTakes: 0, verificationPasses: 0, alwaysConfirm: false }));
}

export function evaluateHead(head: PersonalHead, examples: readonly PersonalTrainingExample[]): HeadMetrics {
  let top1 = 0;
  let top5 = 0;
  const totals = new Map<string, number>();
  const correct = new Map<string, number>();
  const prototypes = headPrototypes(head);
  for (const example of examples) {
    const ranked = rankEmbedding(example.embedding, prototypes);
    totals.set(example.rag, (totals.get(example.rag) ?? 0) + 1);
    if (ranked[0]?.rag === example.rag) { top1++; correct.set(example.rag, (correct.get(example.rag) ?? 0) + 1); }
    if (ranked.some((candidate) => candidate.rag === example.rag)) top5++;
  }
  const perRagRecall = Object.fromEntries([...totals].map(([rag, count]) => [rag, (correct.get(rag) ?? 0) / count]));
  return { top1: examples.length === 0 ? 0 : top1 / examples.length, top5: examples.length === 0 ? 0 : top5 / examples.length, perRagRecall, samples: examples.length };
}

export function maximumRecallLoss(candidate: HeadMetrics, previous: HeadMetrics | null): number {
  if (previous === null) return 0;
  return Math.max(0, ...Object.entries(previous.perRagRecall).map(([rag, recall]) => recall - (candidate.perRagRecall[rag] ?? 0)));
}
