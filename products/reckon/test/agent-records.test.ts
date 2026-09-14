import { describe, expect, test } from "bun:test";

import {
  assertActionProposal,
  assertChildEnvelope,
  assertDecisionCard,
  digestOf,
  makeActionProposal,
  makeAgentEnvelope,
  makeDecisionCard,
  makeEvidenceBundle,
  wordLikeCount,
} from "../src/agent-records.ts";

const preparedAt = "2026-09-02T14:00:00.000Z";
const expiresAt = "2026-09-02T14:10:00.000Z";

function proposal() {
  return makeActionProposal({
    proposalId: "proposal-1",
    taskId: "task-1",
    kind: "purchase",
    adapter: "guarded-browser/purchase@1",
    exactPayloadBase64: Buffer.from('{"sku":"lamp"}').toString("base64"),
    expectedTerms: { price: "USD 20.00", recipient: "person-7" },
    connectorScopes: ["merchant:example"],
    effectCeiling: { maxRequests: 1, maxAmountMinor: 2000, currency: "USD", allowedOrigins: ["https://shop.example"] },
    idempotencyKey: "idem-1",
    preparedAt,
    expiresAt,
  });
}

function evidence() {
  return makeEvidenceBundle({
    items: [{
      sourceId: "merchant-page",
      sourceUrl: "https://shop.example/lamp",
      retrievedAt: preparedAt,
      contentDigest: "a".repeat(64),
      claim: "The prepared lamp costs USD 20.00.",
    }],
    unknowns: ["Delivery time is not guaranteed."],
    criticNodeId: "critic-1",
  });
}

describe("versioned decision records", () => {
  test("binds evidence, exact payload, terms, and bullet text into digests", () => {
    const action = proposal();
    const card = makeDecisionCard({
      cardId: "card-1",
      taskId: "task-1",
      bullets: ["Buy lamp for USD 20 from Example.", "Risk: delivery time remains unknown."],
      proposal: action,
      evidence: evidence(),
      createdAt: preparedAt,
      expiresAt,
    });
    assertActionProposal(action);
    assertDecisionCard(card);
    expect(card.digest).toHaveLength(64);
    expect(() => assertDecisionCard({ ...card, bullets: ["Buy a different lamp."] })).toThrow("digest");
  });

  test("enforces one to three bullets and fifteen Unicode word-like tokens", () => {
    expect(wordLikeCount("Order café bulbs — two boxes, today." )).toBe(6);
    expect(() => makeDecisionCard({
      cardId: "card-1", taskId: "task-1", bullets: [], proposal: proposal(), evidence: evidence(), createdAt: preparedAt, expiresAt,
    })).toThrow("one to three");
    expect(() => makeDecisionCard({
      cardId: "card-1",
      taskId: "task-1",
      bullets: ["one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen"],
      proposal: proposal(), evidence: evidence(), createdAt: preparedAt, expiresAt,
    })).toThrow("maximum 15");
  });
});

describe("recursive authority envelopes", () => {
  const parent = makeAgentEnvelope({
    rootTaskId: "task-1",
    nodeId: "root-node",
    parentNodeId: null,
    parentGoalDigest: null,
    goal: "Find and prepare a lamp purchase",
    sourceScopes: ["public:web", "private:preferences"],
    tools: ["dispatch_child", "search_public", "query_private", "observe_browser", "draft_action"],
    deadline: "2026-09-02T14:30:00.000Z",
    budget: { tokens: 10_000, elapsedMs: 1_800_000 },
    depth: 0,
    maxChildren: 4,
  });

  function child() {
    return makeAgentEnvelope({
      rootTaskId: "task-1",
      nodeId: "child-node",
      parentNodeId: "root-node",
      parentGoalDigest: digestOf(parent.goal),
      goal: `${parent.goal} / Verify the selected lamp price`,
      sourceScopes: ["public:web"],
      tools: ["search_public", "observe_browser"],
      deadline: "2026-09-02T14:20:00.000Z",
      budget: { tokens: 3_000, elapsedMs: 300_000 },
      depth: 1,
      maxChildren: 1,
    });
  }

  test("accepts a strict subset of goal, sources, tools, time, and budget", () => {
    expect(() => assertChildEnvelope(parent, child())).not.toThrow();
  });

  test("rejects wider tools, scopes, deadlines, and unchanged goals", () => {
    expect(() => assertChildEnvelope(parent, { ...child(), tools: parent.tools })).toThrow("strict subset");
    expect(() => assertChildEnvelope(parent, { ...child(), sourceScopes: ["public:web", "private:other"] })).toThrow("source scope");
    expect(() => assertChildEnvelope(parent, { ...child(), deadline: "2026-09-02T14:31:00.000Z" })).toThrow("deadline");
    expect(() => assertChildEnvelope(parent, { ...child(), goal: parent.goal })).toThrow("path below");
    expect(() => assertChildEnvelope(parent, { ...child(), goal: `${parent.goal} /  ` })).toThrow("path below");
  });

  test("rejects fanout equal to its parent", () => {
    expect(() => assertChildEnvelope(parent, { ...child(), maxChildren: parent.maxChildren })).toThrow("strictly narrower");
  });
});
