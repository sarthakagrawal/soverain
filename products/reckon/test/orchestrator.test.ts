import { describe, expect, test } from "bun:test";

import type { AgentRuntime, AgentRuntimeRequest, AgentRuntimeResult } from "../src/agent-runtime.ts";
import { digestOf, makeActionProposal, makeAgentEnvelope, makeDecisionCard, makeDisclosureManifest, makeEvidenceBundle, type AgentEnvelope } from "../src/agent-records.ts";
import { RecursiveAgentOrchestrator, type AgentToolHost, type NodeMaterial } from "../src/orchestrator.ts";

const now = "2026-09-02T14:00:00.000Z";

function disclosure() {
  return makeDisclosureManifest({ taskId: "task-1", promptDigest: "a".repeat(64), facts: [], omittedClasses: [], createdAt: now });
}

function rootEnvelope(maxChildren = 4) {
  return makeAgentEnvelope({
    rootTaskId: "task-1",
    nodeId: "root-node",
    parentNodeId: null,
    parentGoalDigest: null,
    goal: "Prepare a verified purchase",
    sourceScopes: ["public:web", "private:preferences"],
    tools: ["dispatch_child", "search_public", "query_private", "observe_browser", "draft_action"],
    deadline: "2099-09-02T14:30:00.000Z",
    budget: { tokens: 10_000, elapsedMs: 1_800_000 },
    depth: 0,
    maxChildren,
  });
}

function childEnvelope(parent: AgentEnvelope, index: number) {
  return makeAgentEnvelope({
    rootTaskId: parent.rootTaskId,
    nodeId: `critic-${String(index)}`,
    parentNodeId: parent.nodeId,
    parentGoalDigest: digestOf(parent.goal),
    goal: `${parent.goal} / Critique purchase evidence ${String(index)}`,
    sourceScopes: ["public:web"],
    tools: ["search_public"],
    deadline: "2099-09-02T14:20:00.000Z",
    budget: { tokens: 2_000, elapsedMs: 300_000 },
    depth: 1,
    maxChildren: 0,
  });
}

function material(): NodeMaterial {
  return { prompt: "work", disclosure: disclosure(), content: { request: "private", sources: [], checkpoint: null } };
}

function criticEvidence() {
  return makeEvidenceBundle({
    items: [{
      sourceId: "merchant-terms",
      sourceUrl: "https://shop.example/terms",
      retrievedAt: now,
      contentDigest: "c".repeat(64),
      claim: "Price and cancellation terms match the proposal.",
    }],
    unknowns: ["Delivery timing remains unknown."],
    criticNodeId: null,
  });
}

function card(criticNodeId: string | null) {
  const proposal = makeActionProposal({
    proposalId: "proposal-1",
    taskId: "task-1",
    kind: "purchase",
    adapter: "guarded-browser/purchase@1",
    exactPayloadBase64: Buffer.from("payload").toString("base64"),
    expectedTerms: { price: "USD 20.00" },
    connectorScopes: ["merchant:example"],
    effectCeiling: { maxRequests: 1, maxAmountMinor: 2000, currency: "USD", allowedOrigins: ["https://shop.example"] },
    idempotencyKey: "idem-1",
    preparedAt: now,
    expiresAt: "2026-09-02T14:10:00.000Z",
  });
  return makeDecisionCard({
    cardId: "card-1",
    taskId: "task-1",
    bullets: ["Buy the lamp for USD 20."],
    proposal,
    evidence: makeEvidenceBundle({
      items: criticNodeId === null ? [] : criticEvidence().items,
      unknowns: criticNodeId === null ? [] : criticEvidence().unknowns,
      criticNodeId,
    }),
    createdAt: now,
    expiresAt: proposal.expiresAt,
  });
}

class Host implements AgentToolHost {
  childMaterial(): Promise<NodeMaterial> { return Promise.resolve(material()); }
  searchPublic(input: unknown): Promise<unknown> { return Promise.resolve({ evidence: input }); }
  queryPrivate(input: unknown): Promise<unknown> { return Promise.resolve({ facts: input }); }
  observeBrowser(input: unknown): Promise<unknown> { return Promise.resolve({ observation: input }); }
  readCalendar(input: unknown): Promise<unknown> { return Promise.resolve({ intervals: input }); }
  draftAction(input: unknown): Promise<unknown> { return Promise.resolve({ proposal: input }); }
}

class CriticRuntime implements AgentRuntime {
  readonly name = "critic-test";
  available() { return Promise.resolve({ ready: true, why: null }); }

  async run(request: AgentRuntimeRequest): Promise<AgentRuntimeResult> {
    if (request.envelope.depth === 1) {
      const evidence = criticEvidence();
      return {
        text: JSON.stringify({
          kind: "critique",
          proposalDigest: card(null).proposal.digest,
          evidence: { items: evidence.items, unknowns: evidence.unknowns },
        }),
        permittedToolAttempts: 1, tokensUsed: 100,
        checkpoint: null,
      };
    }
    const dispatch = request.tools.find((tool) => tool.name === "dispatch_child")!;
    const child = await dispatch.invoke(childEnvelope(request.envelope, 1)) as { readonly kind: "critique"; readonly critique: { readonly nodeId: string } };
    return { text: JSON.stringify({ kind: "decision-card", card: card(child.critique.nodeId) }), permittedToolAttempts: 1, tokensUsed: 100, checkpoint: { done: true } };
  }
}

describe("recursive agent orchestration", () => {
  test("dispatches a strict child and requires its independent critique for purchases", async () => {
    const outcome = await new RecursiveAgentOrchestrator(new CriticRuntime(), new Host()).run({
      envelope: rootEnvelope(), ...material(), riskClass: "purchase",
    });
    expect(outcome.kind).toBe("decision-card");
    if (outcome.kind === "decision-card") {
      expect(outcome.card.evidence.criticNodeId).toMatch(/^node-[0-9a-f-]{36}$/);
      expect(outcome.card.evidence.criticNodeId).not.toBe("critic-1");
      expect(outcome.card.cardId).toMatch(/^card-[0-9a-f-]{36}$/);
      expect(outcome.card.cardId).not.toBe("card-1");
    }
  });

  test("rejects a high-risk card whose critic was not independently run", async () => {
    const runtime: AgentRuntime = {
      name: "no-critic",
      available: () => Promise.resolve({ ready: true, why: null }),
      run: () => Promise.resolve({ text: JSON.stringify({ kind: "decision-card", card: card("invented-critic") }), permittedToolAttempts: 0, tokensUsed: 100, checkpoint: null }),
    };
    await expect(new RecursiveAgentOrchestrator(runtime, new Host()).run({ envelope: rootEnvelope(), ...material(), riskClass: "medical-administration" }))
      .rejects.toThrow("independent critique");
  });

  test("enforces four children per node even when a runtime asks for more", async () => {
    const runtime: AgentRuntime = {
      name: "too-many",
      available: () => Promise.resolve({ ready: true, why: null }),
      run: async (request) => {
        if (request.envelope.depth === 1) return { text: JSON.stringify({ kind: "missing-access", finding: { capability: "done", reason: "checked", attempted: ["source"], exhausted: true } }), permittedToolAttempts: 0, tokensUsed: 100, checkpoint: null };
        const dispatch = request.tools.find((tool) => tool.name === "dispatch_child")!;
        for (let index = 1; index <= 5; index += 1) await dispatch.invoke(childEnvelope(request.envelope, index));
        return { text: "unreachable", permittedToolAttempts: 5, tokensUsed: 100, checkpoint: null };
      },
    };
    await expect(new RecursiveAgentOrchestrator(runtime, new Host()).run({ envelope: rootEnvelope(), ...material(), riskClass: "ordinary" }))
      .rejects.toThrow("fanout");
  });

  test("accepts only precise missing-access outcomes after attempted connectors", async () => {
    const good: AgentRuntime = {
      name: "missing",
      available: () => Promise.resolve({ ready: true, why: null }),
      run: () => Promise.resolve({ text: JSON.stringify({ kind: "missing-access", finding: { capability: "portal-login", reason: "No authenticated portal connector.", attempted: ["calendar", "public site"], exhausted: true } }), permittedToolAttempts: 2, tokensUsed: 100, checkpoint: null }),
    };
    expect((await new RecursiveAgentOrchestrator(good, new Host()).run({ envelope: rootEnvelope(), ...material(), riskClass: "ordinary" })).kind).toBe("missing-access");
    const vague: AgentRuntime = { ...good, run: () => Promise.resolve({ text: JSON.stringify({ kind: "missing-access", finding: { capability: "", reason: "blocked", attempted: [], exhausted: true } }), permittedToolAttempts: 0, tokensUsed: 100, checkpoint: null }) };
    await expect(new RecursiveAgentOrchestrator(vague, new Host()).run({ envelope: rootEnvelope(), ...material(), riskClass: "ordinary" })).rejects.toThrow("precise");
    const unattempted: AgentRuntime = { ...good, run: () => Promise.resolve({ text: JSON.stringify({ kind: "missing-access", finding: { capability: "portal-login", reason: "No connector.", attempted: ["claimed attempt"], exhausted: true } }), permittedToolAttempts: 0, tokensUsed: 100, checkpoint: null }) };
    await expect(new RecursiveAgentOrchestrator(unattempted, new Host()).run({ envelope: rootEnvelope(), ...material(), riskClass: "ordinary" })).rejects.toThrow("attempted permitted connector");
  });
});
