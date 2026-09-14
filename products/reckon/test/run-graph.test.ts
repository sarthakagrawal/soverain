import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InjectedKeyProvider } from "@soverain/private-store";
import { openDatabase } from "@soverain/soverain-sqlite";

import { ApprovalAuthority } from "../src/approval.ts";
import { makeActionProposal, makeAgentEnvelope, makeDecisionCard, makeEvidenceBundle } from "../src/agent-records.ts";
import { RunGraph } from "../src/run-graph.ts";

const roots: string[] = [];
const keys = () => new InjectedKeyProvider({ id: "run-key", bytes: Buffer.alloc(32, 4) });
const ID_SENTINEL = "HEALTH-ID-SENTINEL-6c8c474e";

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "reckon-run-graph-"));
  roots.push(root);
  const path = join(root, "runs.sqlite");
  const keyProvider = keys();
  const approval = ApprovalAuthority.generate();
  const graph = new RunGraph(path, keyProvider, approval);
  const envelope = makeAgentEnvelope({
    rootTaskId: `task-${ID_SENTINEL}`,
    nodeId: `node-${ID_SENTINEL}`,
    parentNodeId: null,
    parentGoalDigest: null,
    goal: "Prepare an administrative refill request",
    sourceScopes: ["private:health", "public:portal"],
    tools: ["dispatch_child", "query_private", "observe_browser", "draft_action"],
    deadline: "2026-09-02T14:30:00.000Z",
    budget: { tokens: 10_000, elapsedMs: 1_800_000 },
    depth: 0,
    maxChildren: 4,
  });
  const preparedAt = "2026-09-02T14:00:00.000Z";
  const expiresAt = "2026-09-02T14:10:00.000Z";
  const proposal = makeActionProposal({
    proposalId: "proposal-private",
    taskId: `task-${ID_SENTINEL}`,
    kind: "refill-request",
    adapter: "guarded-browser/refill-request@1",
    exactPayloadBase64: Buffer.from('{"patient":"patient-handle"}').toString("base64"),
    expectedTerms: { recipient: "clinic-handle" },
    connectorScopes: ["portal:example"],
    effectCeiling: { maxRequests: 1, maxAmountMinor: null, currency: null, allowedOrigins: ["https://portal.example"] },
    idempotencyKey: "refill-1",
    preparedAt,
    expiresAt,
  });
  const evidence = makeEvidenceBundle({ items: [], unknowns: ["The clinic may require a visit."], criticNodeId: "critic-1" });
  const card = makeDecisionCard({
    cardId: `card-${ID_SENTINEL}`,
    taskId: `task-${ID_SENTINEL}`,
    bullets: ["Request refill from clinic-handle today.", "Risk: clinic may require a visit."],
    proposal,
    evidence,
    createdAt: preparedAt,
    expiresAt,
  });
  graph.createRun(envelope, { request: "HEALTH-SENTINEL-b3e6b22f", sources: ["private chart bytes"], checkpoint: { private: true } }, preparedAt);
  graph.transition(envelope.nodeId, "researching", null, preparedAt);
  graph.transition(envelope.nodeId, "verifying", null, preparedAt);
  graph.putDecisionCard(envelope.nodeId, card);
  return { root, path, keyProvider, approval, graph, envelope, card };
}

describe("durable encrypted run graph", () => {
  test("resumes across restart without plaintext private history", () => {
    const value = fixture();
    expect(value.graph.getRun(value.envelope.nodeId)?.content.request).toContain("HEALTH-SENTINEL");
    value.graph.saveCheckpoint(value.envelope.nodeId, { resumed: "HEALTH-SENTINEL-checkpoint" }, "2026-09-02T14:00:01.000Z");
    value.graph.close();
    for (const suffix of ["", "-wal", "-shm"]) {
      const path = `${value.path}${suffix}`;
      if (existsSync(path)) expect(readFileSync(path).includes(Buffer.from("HEALTH-SENTINEL-b3e6b22f"))).toBe(false);
      if (existsSync(path)) expect(readFileSync(path).includes(Buffer.from(ID_SENTINEL))).toBe(false);
    }
    const resumed = new RunGraph(value.path, value.keyProvider, value.approval);
    expect(resumed.getRun(value.envelope.nodeId)?.state).toBe("awaiting-decision");
    expect(resumed.getRun(value.envelope.nodeId)?.content.checkpoint).toEqual({ resumed: "HEALTH-SENTINEL-checkpoint" });
    expect(resumed.awaitingDecision().map((card) => card.cardId)).toEqual([value.card.cardId]);
    resumed.close();
  });

  test("an unkeyed SQLite reader sees only opaque identifier projections", () => {
    const value = fixture();
    const reader = openDatabase(value.path);
    const identifiers = {
      runs: reader.prepare("SELECT node_id, root_id, parent_id FROM runs").all(),
      cards: reader.prepare("SELECT card_id, node_id FROM cards").all(),
    };
    expect(JSON.stringify(identifiers)).not.toContain(ID_SENTINEL);
    for (const row of identifiers.runs) {
      expect(String(row.node_id)).toMatch(/^[0-9a-f]{64}$/);
      expect(String(row.root_id)).toMatch(/^[0-9a-f]{64}$/);
    }
    for (const row of identifiers.cards) expect(String(row.card_id)).toMatch(/^[0-9a-f]{64}$/);
    reader.close();
    value.graph.close();
  });

  test("atomically persists an agent checkpoint, normalized outcome, and decision card across restart", () => {
    const value = fixture();
    const atomicEnvelope = makeAgentEnvelope({
      rootTaskId: value.envelope.rootTaskId,
      nodeId: "node-atomic",
      parentNodeId: null,
      parentGoalDigest: null,
      goal: value.envelope.goal,
      sourceScopes: value.envelope.sourceScopes,
      tools: value.envelope.tools,
      deadline: value.envelope.deadline,
      budget: value.envelope.budget,
      depth: 0,
      maxChildren: value.envelope.maxChildren,
    });
    const atomicCard = makeDecisionCard({
      cardId: "card-atomic",
      taskId: value.card.taskId,
      bullets: value.card.bullets,
      proposal: value.card.proposal,
      evidence: value.card.evidence,
      createdAt: value.card.createdAt,
      expiresAt: value.card.expiresAt,
    });
    const outcome = { kind: "decision-card" as const, card: atomicCard };
    value.graph.createRun(atomicEnvelope, { request: "ATOMIC-SENTINEL-request", sources: [], checkpoint: null }, value.card.createdAt);
    value.graph.transition(atomicEnvelope.nodeId, "researching", null, value.card.createdAt);
    value.graph.completeAgentTurn(atomicEnvelope.nodeId, { private: "ATOMIC-SENTINEL-checkpoint" }, outcome, atomicCard, "2026-09-02T14:00:01.000Z");
    expect(value.graph.getRun(atomicEnvelope.nodeId)?.state).toBe("awaiting-decision");
    expect(value.graph.latestAgentOutcome(atomicEnvelope.nodeId)).toEqual(outcome);
    value.graph.close();
    expect(readFileSync(value.path).includes(Buffer.from("ATOMIC-SENTINEL"))).toBe(false);
    const resumed = new RunGraph(value.path, value.keyProvider, value.approval);
    expect(resumed.getRun(atomicEnvelope.nodeId)?.content.checkpoint).toEqual({ private: "ATOMIC-SENTINEL-checkpoint" });
    expect(resumed.latestCardForNode(atomicEnvelope.nodeId)?.cardId).toBe(atomicCard.cardId);
    expect(resumed.latestAgentOutcome(atomicEnvelope.nodeId)).toEqual(outcome);
    resumed.close();
  });

  test("No closes without issuing an action receipt", () => {
    const value = fixture();
    const outcome = value.graph.respond(value.card.cardId, "no", null, "2026-09-02T14:01:00.000Z");
    expect(outcome).toMatchObject({ ruling: "no", state: "closed-rejected", receipt: null });
    expect(value.graph.getRun(value.envelope.nodeId)?.state).toBe("closed-rejected");
    value.graph.close();
  });

  test("Feedback supersedes the card, remains encrypted, and is available to the resumption service", () => {
    const value = fixture();
    const outcome = value.graph.respond(value.card.cardId, "feedback", "Use the other clinic.", "2026-09-02T14:01:00.000Z");
    expect(outcome.state).toBe("superseded");
    expect(value.graph.getRun(value.envelope.nodeId)?.state).toBe("superseded");
    expect(value.graph.latestFeedback(value.envelope.nodeId)).toEqual({
      cardId: value.card.cardId,
      feedback: "Use the other clinic.",
      occurredAt: "2026-09-02T14:01:00.000Z",
    });
    value.graph.transition(value.envelope.nodeId, "researching", { reason: "feedback" }, "2026-09-02T14:01:01.000Z");
    expect(value.graph.getRun(value.envelope.nodeId)?.state).toBe("researching");
    value.graph.close();
  });

  test("Yes issues one consumable exact-card receipt", () => {
    const value = fixture();
    const outcome = value.graph.respond(value.card.cardId, "yes", null, "2026-09-02T14:01:00.000Z");
    expect(outcome.receipt).not.toBeNull();
    const consumed = value.graph.consumeReceipt(outcome.receipt!.receiptId, value.card, "2026-09-02T14:02:00.000Z");
    expect(consumed.proposalDigest).toBe(value.card.proposal.digest);
    expect(() => value.graph.consumeReceipt(outcome.receipt!.receiptId, value.card, "2026-09-02T14:02:01.000Z")).toThrow("already");
    value.graph.close();
  });

  test("an expired card becomes stale and creates no receipt", () => {
    const value = fixture();
    const outcome = value.graph.respond(value.card.cardId, "yes", null, "2026-09-02T14:10:00.000Z");
    expect(outcome).toMatchObject({ state: "stale", receipt: null });
    expect(value.graph.getRun(value.envelope.nodeId)?.state).toBe("stale");
    value.graph.close();
  });

  test("only one concurrent terminal ruling wins", async () => {
    const value = fixture();
    const attempts = await Promise.allSettled([
      Promise.resolve().then(() => value.graph.respond(value.card.cardId, "yes", null, "2026-09-02T14:01:00.000Z")),
      Promise.resolve().then(() => value.graph.respond(value.card.cardId, "no", null, "2026-09-02T14:01:00.000Z")),
      Promise.resolve().then(() => value.graph.respond(value.card.cardId, "feedback", "Change it.", "2026-09-02T14:01:00.000Z")),
    ]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    value.graph.close();
  });
});
