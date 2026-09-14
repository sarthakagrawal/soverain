import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EncryptedRecordStore, InjectedKeyProvider } from "@soverain/private-store";

import type { BrowserCommitResult, BrowserRecipe, GuardedBrowserPort } from "../src/actions.ts";
import { feedbackDirectiveForCard, ProductionAgentToolHost, resumeProductionAgent, runProductionAgent } from "../src/agent-host.ts";
import { makeAgentEnvelope, makeProcessRecord, type AgentEnvelope } from "../src/agent-records.ts";
import { PermittedToolExhaustedError, type AgentRuntime } from "../src/agent-runtime.ts";
import { ApprovalAuthority } from "../src/approval.ts";
import { EncryptedProcessStore } from "../src/process.ts";
import { RunGraph } from "../src/run-graph.ts";

const roots: string[] = [];
const at = "2099-09-02T14:00:00.000Z";

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "reckon-agent-host-"));
  roots.push(root);
  const keys = new InjectedKeyProvider({ id: "agent-host-key", bytes: Buffer.alloc(32, 3) });
  const records = new EncryptedRecordStore(join(root, "private"), keys);
  const graph = new RunGraph(join(root, "runs.sqlite"), keys, ApprovalAuthority.generate());
  const browser: GuardedBrowserPort = {
    observe: (recipe) => Promise.resolve({
      origin: recipe.origin,
      selectors: recipe.selectors,
      terms: { price: "USD 20" },
      availability: "available",
      observedRequests: [],
      mutationCount: 0,
    }),
    commit: () => Promise.reject(new Error("commit must remain unreachable to the agent host")),
    verify: (_recipe: BrowserRecipe, _result: BrowserCommitResult) => Promise.reject(new Error("verify must remain unreachable to the agent host")),
  };
  return { root, records, graph, browser };
}

function envelope(sourceScopes: readonly string[]): AgentEnvelope {
  return makeAgentEnvelope({
    rootTaskId: "task-opaque",
    nodeId: "node-opaque",
    parentNodeId: null,
    parentGoalDigest: null,
    goal: "Prepare a bounded purchase",
    sourceScopes,
    tools: ["search_public", "query_private", "observe_browser", "read_calendar", "draft_action"],
    deadline: "2099-09-02T14:30:00.000Z",
    budget: { tokens: 10_000, elapsedMs: 1_800_000 },
    depth: 0,
    maxChildren: 0,
  });
}

describe("production agent host", () => {
  test("runs the production orchestrator path with an envelope-bound disclosed prompt", async () => {
    const value = fixture();
    let observedPrompt = "";
    let disclosedHandles: readonly string[] = [];
    const processes = new EncryptedProcessStore(value.records);
    processes.put(makeProcessRecord({
      processId: "purchase-guidance", level: "kind", scopeId: "purchase",
      instructions: [{ id: "shipping", text: "Compare shipping terms before drafting.", supersedes: [] }], createdAt: at,
    }));
    const runtime: AgentRuntime = {
      name: "reachable-runtime",
      available: () => Promise.resolve({ ready: true, why: null }),
      run: async (request) => {
        observedPrompt = request.prompt;
        disclosedHandles = request.disclosure.facts.map((fact) => fact.handle);
        const search = request.tools.find((tool) => tool.name === "search_public")!;
        await search.invoke({ url: "https://source.example/page" });
        return {
          text: JSON.stringify({ kind: "missing-access", finding: { capability: "authenticated-checkout", reason: "No permitted authenticated connector.", attempted: ["public source"], exhausted: true } }),
          permittedToolAttempts: 1, tokensUsed: 100,
          checkpoint: { finalText: "missing", disclosureDigest: request.disclosure.digest },
        };
      },
    };
    const result = await runProductionAgent({
      records: value.records,
      graph: value.graph,
      browser: value.browser,
      fetchPublic: (url) => Promise.resolve({ status: 200, url, arrayBuffer: () => Promise.resolve(new TextEncoder().encode("source").buffer) }),
      runtime,
      rootTaskId: "task-opaque",
      nodeId: "node-opaque",
      goal: "Prepare a bounded purchase",
      sourceScopes: ["public:web", "browser:https://shop.example"],
      tools: ["dispatch_child", "search_public", "observe_browser", "draft_action"],
      riskClass: "ordinary",
      processes,
      processSelection: { taskId: "local-task", projectId: null, contextIds: [], kindIds: ["purchase"] },
      startedAt: at,
      now: () => at,
    });
    expect(result.kind).toBe("missing-access");
    expect(observedPrompt).toContain("soverain/reckon-agent-envelope@1");
    expect(observedPrompt).toContain("task-opaque");
    expect(observedPrompt).toContain("Compare shipping terms before drafting.");
    expect(disclosedHandles).toContain("process-guidance");
    expect(value.graph.getRun("node-opaque")?.state).toBe("verifying");
    value.graph.close();
  });

  test("turns an unresolved applicable-process conflict into a local decision card before any agent turn", async () => {
    const value = fixture();
    const processes = new EncryptedProcessStore(value.records);
    processes.put(makeProcessRecord({
      processId: "home-shipping", level: "context", scopeId: "home",
      instructions: [{ id: "shipping", text: "Prefer speed.", supersedes: [] }], createdAt: at,
    }));
    processes.put(makeProcessRecord({
      processId: "gift-shipping", level: "context", scopeId: "gift",
      instructions: [{ id: "shipping", text: "Prefer lowest cost.", supersedes: [] }], createdAt: at,
    }));
    let runtimeCalls = 0;
    const runtime: AgentRuntime = {
      name: "must-not-run",
      available: () => Promise.resolve({ ready: true, why: null }),
      run: () => { runtimeCalls += 1; return Promise.reject(new Error("agent turn must wait for process decision")); },
    };
    const outcome = await runProductionAgent({
      records: value.records, graph: value.graph, browser: value.browser, runtime,
      rootTaskId: "task-opaque", nodeId: "node-opaque", goal: "Prepare a bounded purchase",
      sourceScopes: ["public:web"], tools: ["search_public"], riskClass: "ordinary",
      processes, processSelection: { taskId: "local-task", projectId: null, contextIds: ["home", "gift"], kindIds: ["purchase"] },
      startedAt: at, now: () => at,
    });
    expect(outcome.kind).toBe("decision-card");
    if (outcome.kind !== "decision-card") throw new Error("expected process decision card");
    expect(outcome.card.proposal.schema).toBe("soverain/reckon-process-patch@1");
    expect(runtimeCalls).toBe(0);
    expect(value.graph.getRun("node-opaque")?.state).toBe("awaiting-decision");
    value.graph.close();
  });

  test("keeps exact conflict Feedback through chained conflicts and a later task turn without changing standing processes", async () => {
    const value = fixture();
    const processes = new EncryptedProcessStore(value.records);
    processes.put(makeProcessRecord({
      processId: "home-shipping", level: "context", scopeId: "home",
      instructions: [
        { id: "shipping", text: "Prefer speed.", supersedes: [] },
        { id: "returns", text: "Prefer flexible returns.", supersedes: [] },
      ], createdAt: at,
    }));
    processes.put(makeProcessRecord({
      processId: "gift-shipping", level: "context", scopeId: "gift",
      instructions: [
        { id: "shipping", text: "Prefer lowest cost.", supersedes: [] },
        { id: "returns", text: "Prefer final-sale discounts.", supersedes: [] },
      ], createdAt: at,
    }));
    const prompts: string[] = [];
    let runtimeCalls = 0;
    const runtime: AgentRuntime = {
      name: "conflict-feedback-runtime",
      available: () => Promise.resolve({ ready: true, why: null }),
      run: async (request) => {
        runtimeCalls += 1;
        prompts.push(request.prompt);
        await request.tools[0]!.invoke({ url: "https://source.example/page" });
        return {
          text: JSON.stringify({ kind: "missing-access", finding: { capability: "checkout", reason: "No permitted connector.", attempted: ["public source"], exhausted: true } }),
          permittedToolAttempts: 1, tokensUsed: 100,
          checkpoint: { finalText: "missing", disclosureDigest: request.disclosure.digest },
        };
      },
    };
    const processSelection = { taskId: "local-task", projectId: null, contextIds: ["home", "gift"], kindIds: ["purchase"] };
    const first = await runProductionAgent({
      records: value.records, graph: value.graph, browser: value.browser, runtime,
      rootTaskId: "task-opaque", nodeId: "node-opaque", goal: "Prepare a bounded purchase",
      sourceScopes: ["public:web"], tools: ["search_public"], riskClass: "ordinary", processes, processSelection,
      startedAt: at, now: () => at,
    });
    if (first.kind !== "decision-card") throw new Error("expected process decision card");
    const feedback = "Use the lowest-cost shipping rule for this task.";
    const observedAt = "2099-09-02T14:01:00.000Z";
    value.graph.respond(first.card.cardId, "feedback", feedback, observedAt);
    const directive = feedbackDirectiveForCard(value.records, "node-opaque", { cardId: first.card.cardId, text: feedback, observedAt });
    if (directive.instructionId === undefined) throw new Error("expected exact conflict directive");
    const firstOverride = { ...directive, instructionId: directive.instructionId };
    const second = await resumeProductionAgent({
      records: value.records, graph: value.graph, browser: value.browser, runtime, nodeId: "node-opaque", riskClass: "ordinary",
      processes, processSelection, feedback: directive, feedbackOverrides: [firstOverride],
      fetchPublic: (url) => Promise.resolve({ status: 200, url, arrayBuffer: () => Promise.resolve(new TextEncoder().encode("source").buffer) }),
      now: () => observedAt,
    });
    if (second.kind !== "decision-card") throw new Error("expected second process decision card");
    expect(runtimeCalls).toBe(0);
    const secondFeedback = "Use flexible returns for this task.";
    const secondObservedAt = "2099-09-02T14:02:00.000Z";
    value.graph.respond(second.card.cardId, "feedback", secondFeedback, secondObservedAt);
    const secondDirective = feedbackDirectiveForCard(value.records, "node-opaque", { cardId: second.card.cardId, text: secondFeedback, observedAt: secondObservedAt });
    if (secondDirective.instructionId === undefined) throw new Error("expected second exact conflict directive");
    const secondOverride = { ...secondDirective, instructionId: secondDirective.instructionId };
    const resumed = await resumeProductionAgent({
      records: value.records, graph: value.graph, browser: value.browser, runtime, nodeId: "node-opaque", riskClass: "ordinary",
      processes, processSelection, feedback: secondDirective, feedbackOverrides: [firstOverride, secondOverride],
      fetchPublic: (url) => Promise.resolve({ status: 200, url, arrayBuffer: () => Promise.resolve(new TextEncoder().encode("source").buffer) }),
      now: () => secondObservedAt,
    });
    expect(resumed.kind).toBe("missing-access");
    expect(runtimeCalls).toBe(1);
    expect(prompts[0]).toContain(feedback);
    expect(prompts[0]).toContain(secondFeedback);
    const laterFeedback = { text: "Also compare delivery dates.", observedAt: "2099-09-02T14:03:00.000Z" };
    const later = await runProductionAgent({
      records: value.records, graph: value.graph, browser: value.browser, runtime,
      rootTaskId: "task-opaque", nodeId: "node-later", goal: "Prepare a bounded purchase",
      sourceScopes: ["public:web"], tools: ["search_public"], riskClass: "ordinary", processes, processSelection,
      feedback: laterFeedback, feedbackOverrides: [firstOverride, secondOverride], startedAt: laterFeedback.observedAt,
      fetchPublic: (url) => Promise.resolve({ status: 200, url, arrayBuffer: () => Promise.resolve(new TextEncoder().encode("source").buffer) }),
      now: () => laterFeedback.observedAt,
    });
    expect(later.kind).toBe("missing-access");
    expect(runtimeCalls).toBe(2);
    expect(prompts[1]).toContain(feedback);
    expect(prompts[1]).toContain(secondFeedback);
    expect(prompts[1]).toContain(laterFeedback.text);
    expect(processes.get("home-shipping")?.instructions[0]?.text).toBe("Prefer speed.");
    expect(processes.get("gift-shipping")?.instructions[0]?.text).toBe("Prefer lowest cost.");
    value.graph.close();
  });

  test("returns only validated minimized private and calendar records", async () => {
    const value = fixture();
    const host = new ProductionAgentToolHost({ records: value.records, browser: value.browser });
    value.records.putJson("agent-fact-preferences", { handle: "preferences", kind: "preference", fields: { window: "morning" } });
    const privateEnvelope = envelope(["private:preferences"]);
    const privateMaterial = host.material(privateEnvelope);
    expect(privateMaterial.disclosure.facts).toHaveLength(1);
    await expect(host.queryPrivate(privateEnvelope, { handle: "preferences" })).resolves.toMatchObject({ handle: "preferences" });
    value.records.putJson("agent-fact-unsafe", { handle: "unsafe", kind: "contact", fields: { email: "private@example.com" } });
    expect(() => host.queryPrivate(envelope(["private:unsafe"]), { handle: "unsafe" })).toThrow("Direct identifiers");
    value.records.putJson("agent-calendar-work", { handle: "work", intervals: [{ start: "2099-09-02T15:00:00.000Z", end: "2099-09-02T16:00:00.000Z", busy: true }] });
    const calendarEnvelope = envelope(["calendar:work"]);
    host.material(calendarEnvelope);
    await expect(host.readCalendar(calendarEnvelope, { handle: "work" })).resolves.toMatchObject({ handle: "work" });
    value.records.putJson("agent-calendar-unsafe", { handle: "unsafe", intervals: [], attendee: "private@example.com" });
    expect(() => host.readCalendar(envelope(["calendar:unsafe"]), { handle: "unsafe" })).toThrow("unexpected fields");
    value.graph.close();
  });

  test("rejects a private or calendar record that drifted from its node's disclosed digest", async () => {
    const value = fixture();
    const host = new ProductionAgentToolHost({ records: value.records, browser: value.browser });
    value.records.putJson("agent-fact-preferences", { handle: "preferences", kind: "preference", fields: { window: "morning" } });
    const privateEnvelope = envelope(["private:preferences"]);
    host.material(privateEnvelope);
    value.records.putJson("agent-fact-preferences", { handle: "preferences", kind: "preference", fields: { window: "evening" } });
    await expect(host.queryPrivate(privateEnvelope, { handle: "preferences" })).rejects.toThrow("not bound by this node's disclosure manifest");

    value.records.putJson("agent-calendar-work", { handle: "work", intervals: [{ start: "2099-09-02T15:00:00.000Z", end: "2099-09-02T16:00:00.000Z", busy: true }] });
    const calendarEnvelope = envelope(["calendar:work"]);
    host.material(calendarEnvelope);
    value.records.putJson("agent-calendar-work", { handle: "work", intervals: [{ start: "2099-09-02T17:00:00.000Z", end: "2099-09-02T18:00:00.000Z", busy: false }] });
    await expect(host.readCalendar(calendarEnvelope, { handle: "work" })).rejects.toThrow("not bound by this node's disclosure manifest");
    value.graph.close();
  });

  test("treats a reachable public source that fails to decode as an exhausted connector rather than an unattempted call", async () => {
    const value = fixture();
    const host = new ProductionAgentToolHost({
      records: value.records,
      browser: value.browser,
      fetchPublic: (url) => Promise.resolve({
        status: 200,
        url,
        arrayBuffer: () => Promise.resolve(new Uint8Array([0xff, 0xfe, 0xfd]).buffer),
      }),
    });
    const scoped = envelope(["public:web"]);
    await expect(host.searchPublic(scoped, { url: "https://source.example/page" })).rejects.toBeInstanceOf(PermittedToolExhaustedError);
    value.graph.close();
  });

  test("drafts an inspectable action card without exposing a commit tool", async () => {
    const value = fixture();
    const host = new ProductionAgentToolHost({ records: value.records, browser: value.browser });
    const scoped = envelope(["browser:https://shop.example"]);
    const output = await host.draftAction(scoped, {
      draft: {
        proposalId: "proposal-opaque",
        taskId: "task-opaque",
        kind: "purchase",
        origin: "https://shop.example",
        selectors: { price: "[data-price]", submit: "button" },
        payload: { url: "https://shop.example/item", steps: [{ action: "click", selector: "submit" }] },
        commitRequests: [{ method: "POST", url: "https://shop.example/checkout", bodyDigest: "a".repeat(64) }],
        connectorScopes: ["merchant:shop"],
        effectCeiling: { maxRequests: 1, maxAmountMinor: 2000, currency: "USD", allowedOrigins: ["https://shop.example"] },
        idempotencyKey: "purchase-once",
        preparedAt: at,
        expiresAt: "2099-09-02T14:10:00.000Z",
      },
      card: {
        cardId: "card-opaque",
        bullets: ["Buy the item for USD 20."],
        evidence: { items: [], unknowns: ["Delivery timing remains unknown."], criticNodeId: null },
      },
    }) as { readonly card: { readonly taskId: string }; readonly prepared: { readonly proposal: { readonly digest: string } } };
    expect(output.card.taskId).toBe("task-opaque");
    expect(output.prepared.proposal.digest).toHaveLength(64);
    expect("commitAction" in host).toBe(false);
    value.graph.close();
  });
});
