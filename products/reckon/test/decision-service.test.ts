import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EncryptedRecordStore, InjectedKeyProvider } from "@soverain/private-store";

import { GuardedBrowserAdapter, type BrowserCommitResult, type BrowserObservation, type BrowserRecipe, type BrowserVerification, type GuardedBrowserPort } from "../src/actions.ts";
import { resumeProductionAgent } from "../src/agent-host.ts";
import { digestOf, makeActionProposal, makeAgentEnvelope, makeDecisionCard, makeEvidenceBundle, makeProcessPatch, makeProcessRecord } from "../src/agent-records.ts";
import type { AgentRuntime } from "../src/agent-runtime.ts";
import { ApprovalAuthority, type ApprovalReceipt } from "../src/approval.ts";
import { DecisionService, openControlPlane, preparedActionFromCardPayload, type ControlPlane } from "../src/control-plane.ts";
import { ConnectorGrantRegistry } from "../src/connector-grants.ts";
import { EncryptedProcessStore } from "../src/process.ts";
import { RunGraph } from "../src/run-graph.ts";

const roots: string[] = [];
const preparedAt = "2026-09-02T14:00:00.000Z";
const expiresAt = "2026-09-02T14:10:00.000Z";

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function observation(): BrowserObservation {
  return {
    origin: "https://shop.example",
    selectors: { price: "[data-price]", submit: "button" },
    terms: { price: "USD 20", recipient: "person-handle" },
    availability: "in-stock",
    observedRequests: [{ method: "GET", url: "https://shop.example/item", bodyDigest: null }],
    mutationCount: 0,
  };
}

class Browser implements GuardedBrowserPort {
  readonly observations = [observation(), observation()];
  commits = 0;
  verifications = 0;
  observe(): Promise<BrowserObservation> { return Promise.resolve(this.observations.shift()!); }
  commit(_recipe: BrowserRecipe, _receipt: ApprovalReceipt): Promise<BrowserCommitResult> {
    this.commits += 1;
    return Promise.resolve({ outcome: "submitted", effectId: "order-1", requests: [{ method: "POST", url: "https://shop.example/checkout", bodyDigest: "d".repeat(64) }], evidence: { confirmation: "order-1" } });
  }
  verify(): Promise<BrowserVerification> {
    this.verifications += 1;
    return Promise.resolve({ outcome: "verified", evidence: { confirmation: "order-1" } });
  }
}

describe("decision service", () => {
  test("rejects a digest-bound recipe outside its proposal origin before ruling", () => {
    const recipe = {
      schema: "soverain/guarded-browser-recipe@1" as const,
      recipeId: "proposal-crossing",
      origin: "https://ungranted.example",
      selectors: { submit: "button" },
      payload: { url: "https://ungranted.example/item", steps: [{ action: "click", selector: "submit" }] },
      commitRequests: [{ method: "POST", url: "https://ungranted.example/checkout", bodyDigest: "d".repeat(64) }],
    };
    const observationDigest = "a".repeat(64);
    const exactPayloadBase64 = Buffer.from(JSON.stringify({ recipe, observationDigest }), "utf8").toString("base64");
    const proposal = makeActionProposal({
      proposalId: recipe.recipeId,
      taskId: "task-crossing",
      kind: "purchase",
      adapter: "guarded-browser/purchase@1",
      exactPayloadBase64,
      expectedTerms: {
        origin: recipe.origin,
        selectorDigest: digestOf(recipe.selectors),
        requestShapeDigest: digestOf(recipe.commitRequests),
        observationDigest,
      },
      connectorScopes: ["merchant:shop"],
      effectCeiling: { maxRequests: 1, maxAmountMinor: 2000, currency: "USD", allowedOrigins: ["https://allowed.example"] },
      idempotencyKey: "crossing-1",
      preparedAt,
      expiresAt,
    });
    expect(() => preparedActionFromCardPayload(exactPayloadBase64, proposal)).toThrow("origin exceeds its effect ceiling");
  });

  test("Yes immediately consumes its receipt, commits, verifies, and completes", async () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-decision-service-"));
    roots.push(root);
    const keys = new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 4) });
    const approval = ApprovalAuthority.generate();
    const graph = new RunGraph(join(root, "runs.sqlite"), keys, approval);
    const records = new EncryptedRecordStore(join(root, "private"), keys);
    const grants = new ConnectorGrantRegistry(records);
    const processes = new EncryptedProcessStore(records);
    const plane: ControlPlane = { stateDir: root, records, graph, approval, grants, processes, close: () => graph.close() };
    const completions: string[] = [];
    const browser = new Browser();
    const adapter = new GuardedBrowserAdapter("purchase", browser);
    const request = { method: "POST", url: "https://shop.example/checkout", bodyDigest: "d".repeat(64) };
    const prepared = await adapter.prepare({
      proposalId: "proposal-1",
      taskId: "task-1",
      kind: "purchase",
      origin: "https://shop.example/item",
      selectors: { price: "[data-price]", submit: "button" },
      payload: { url: "https://shop.example/item", steps: [{ action: "click", selector: "submit" }] },
      commitRequests: [request],
      connectorScopes: ["merchant:shop"],
      effectCeiling: { maxRequests: 1, maxAmountMinor: 2000, currency: "USD", allowedOrigins: ["https://shop.example"] },
      idempotencyKey: "order-1",
      preparedAt,
      expiresAt,
    });
    const card = makeDecisionCard({
      cardId: "card-1",
      taskId: "task-1",
      bullets: ["Buy item for USD 20 for person-handle.", "Risk: delivery date remains unknown."],
      proposal: prepared.proposal,
      evidence: makeEvidenceBundle({ items: [], unknowns: ["Delivery date remains unknown."], criticNodeId: "critic-1" }),
      createdAt: preparedAt,
      expiresAt,
    });
    const envelope = makeAgentEnvelope({
      rootTaskId: "task-1", nodeId: "node-1", parentNodeId: null, parentGoalDigest: null,
      goal: "Prepare purchase", sourceScopes: ["public:shop"], tools: ["observe_browser", "draft_action"],
      deadline: "2026-09-02T14:30:00.000Z", budget: { tokens: 1000, elapsedMs: 60_000 }, depth: 0, maxChildren: 0,
    });
    graph.createRun(envelope, { request: "private purchase", sources: [], checkpoint: null }, preparedAt);
    graph.transition(envelope.nodeId, "researching", null, preparedAt);
    graph.transition(envelope.nodeId, "verifying", null, preparedAt);
    graph.putDecisionCard(envelope.nodeId, card);

    grants.grant({
      adapter: prepared.proposal.adapter,
      connectorScopes: prepared.proposal.connectorScopes,
      effectCeiling: prepared.proposal.effectCeiling,
      grantedAt: preparedAt,
      expiresAt,
    });

    const result = await new DecisionService(plane, browser, { complete: (taskId, outcome) => { completions.push(`${taskId}:${outcome}`); } })
      .respond(card.cardId, "yes", null, "2026-09-02T14:01:00.000Z");
    expect(result.ruling.state).toBe("approved");
    expect(result.action?.state).toBe("completed");
    expect(browser.commits).toBe(1);
    expect(graph.getRun(envelope.nodeId)?.state).toBe("completed");
    expect(completions).toEqual(["task-1:verified"]);
    plane.close();
  });

  test("an abruptly killed action process reconciles committing to uncertainty without resubmission", async () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-action-child-death-"));
    roots.push(root);
    const markerPath = join(root, "external-effect-observed");
    const keyBytes = Buffer.alloc(32, 19);
    const env = {
      RECKON_PRIVATE_KEY_BASE64: keyBytes.toString("base64"),
      RECKON_PRIVATE_KEY_ID: "action-crash-test",
    };
    const recoveryExpiresAt = "2099-09-02T14:10:00.000Z";
    const plane = openControlPlane({ stateDir: root, env });
    const setupBrowser = new Browser();
    const prepared = await new GuardedBrowserAdapter("purchase", setupBrowser).prepare({
      proposalId: "proposal-action-crash", taskId: "task-action-crash", kind: "purchase", origin: "https://shop.example/item",
      selectors: { price: "[data-price]", submit: "button" }, payload: { url: "https://shop.example/item" },
      commitRequests: [{ method: "POST", url: "https://shop.example/checkout", bodyDigest: "d".repeat(64) }],
      connectorScopes: ["merchant:shop"],
      effectCeiling: { maxRequests: 1, maxAmountMinor: 2000, currency: "USD", allowedOrigins: ["https://shop.example"] },
      idempotencyKey: "action-crash-1", preparedAt, expiresAt: recoveryExpiresAt,
    });
    const card = makeDecisionCard({
      cardId: "card-action-crash", taskId: "task-action-crash", bullets: ["Buy the approved item for USD 20."], proposal: prepared.proposal,
      evidence: makeEvidenceBundle({ items: [], unknowns: [], criticNodeId: "critic-action-crash" }), createdAt: preparedAt, expiresAt: recoveryExpiresAt,
    });
    const envelope = makeAgentEnvelope({
      rootTaskId: card.taskId, nodeId: "node-action-crash", parentNodeId: null, parentGoalDigest: null, goal: "Commit the approved purchase",
      sourceScopes: ["public:shop"], tools: ["observe_browser", "draft_action"], deadline: "2099-09-02T14:30:00.000Z",
      budget: { tokens: 1000, elapsedMs: 60_000 }, depth: 0, maxChildren: 0,
    });
    plane.graph.createRun(envelope, { request: "private action crash", sources: [], checkpoint: null }, preparedAt);
    plane.graph.transition(envelope.nodeId, "researching", null, preparedAt);
    plane.graph.transition(envelope.nodeId, "verifying", null, preparedAt);
    plane.graph.putDecisionCard(envelope.nodeId, card);
    plane.grants.grant({
      adapter: prepared.proposal.adapter, connectorScopes: prepared.proposal.connectorScopes,
      effectCeiling: prepared.proposal.effectCeiling, grantedAt: preparedAt, expiresAt: recoveryExpiresAt,
    });
    plane.close();

    const helper = `
      const { writeFileSync } = await import("node:fs");
      const { DecisionService, openControlPlane } = await import(process.env.RECKON_CONTROL_MODULE);
      const observed = JSON.parse(process.env.RECKON_CRASH_OBSERVATION);
      const port = {
        observe: async () => observed,
        commit: async () => {
          writeFileSync(process.env.RECKON_EFFECT_MARKER, "request-sent");
          process.kill(process.pid, "SIGKILL");
          return new Promise(() => {});
        },
        verify: async () => ({ outcome: "verified", evidence: null }),
      };
      const childPlane = openControlPlane({ stateDir: process.env.RECKON_CRASH_ROOT, env: process.env });
      await new DecisionService(childPlane, port).respond("card-action-crash", "yes", null, "2026-09-02T14:01:00.000Z");
    `;
    const killed = spawnSync(process.execPath, ["-e", helper], {
      env: {
        ...process.env,
        ...env,
        RECKON_CONTROL_MODULE: new URL("../src/control-plane.ts", import.meta.url).href,
        RECKON_CRASH_OBSERVATION: JSON.stringify(observation()),
        RECKON_CRASH_ROOT: root,
        RECKON_EFFECT_MARKER: markerPath,
      },
      encoding: "utf8",
      timeout: 30_000,
    });
    expect(killed.signal).toBe("SIGKILL");
    expect(existsSync(markerPath)).toBe(true);

    const reopened = openControlPlane({ stateDir: root, env });
    const recoveryBrowser = new Browser();
    const service = new DecisionService(reopened, recoveryBrowser);
    const recovered = await service.resumeFeedback(envelope.nodeId);
    expect("state" in recovered && recovered.state).toBe("uncertain");
    expect(reopened.graph.getRun(envelope.nodeId)?.state).toBe("uncertain");
    expect(reopened.graph.receiptForCard(card)?.consumedAt).toBe("2026-09-02T14:01:00.000Z");
    expect(recoveryBrowser.commits).toBe(0);
    expect(recoveryBrowser.verifications).toBe(0);
    await expect(service.resumeFeedback(envelope.nodeId)).rejects.toThrow("cannot be retried from uncertain");
    reopened.close();
  });

  test("restart at verifying-effect repeats only read-only verification", async () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-action-verification-restart-"));
    roots.push(root);
    const keys = new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 20) });
    const approval = ApprovalAuthority.generate();
    let graph = new RunGraph(join(root, "runs.sqlite"), keys, approval);
    const records = new EncryptedRecordStore(join(root, "private"), keys);
    const processes = new EncryptedProcessStore(records);
    const browser = new Browser();
    const prepared = await new GuardedBrowserAdapter("purchase", browser).prepare({
      proposalId: "proposal-action-verify", taskId: "task-action-verify", kind: "purchase", origin: "https://shop.example/item",
      selectors: { price: "[data-price]", submit: "button" }, payload: { url: "https://shop.example/item" },
      commitRequests: [{ method: "POST", url: "https://shop.example/checkout", bodyDigest: "d".repeat(64) }],
      connectorScopes: ["merchant:shop"],
      effectCeiling: { maxRequests: 1, maxAmountMinor: 2000, currency: "USD", allowedOrigins: ["https://shop.example"] },
      idempotencyKey: "action-verify-1", preparedAt, expiresAt: "2099-09-02T14:10:00.000Z",
    });
    const card = makeDecisionCard({
      cardId: "card-action-verify", taskId: "task-action-verify", bullets: ["Verify the already submitted purchase."], proposal: prepared.proposal,
      evidence: makeEvidenceBundle({ items: [], unknowns: [], criticNodeId: "critic-action-verify" }), createdAt: preparedAt, expiresAt: "2099-09-02T14:10:00.000Z",
    });
    const envelope = makeAgentEnvelope({
      rootTaskId: card.taskId, nodeId: "node-action-verify", parentNodeId: null, parentGoalDigest: null, goal: "Verify the submitted purchase",
      sourceScopes: ["public:shop"], tools: ["observe_browser", "draft_action"], deadline: "2099-09-02T14:30:00.000Z",
      budget: { tokens: 1000, elapsedMs: 60_000 }, depth: 0, maxChildren: 0,
    });
    graph.createRun(envelope, { request: "private action verification", sources: [], checkpoint: null }, preparedAt);
    graph.transition(envelope.nodeId, "researching", null, preparedAt);
    graph.transition(envelope.nodeId, "verifying", null, preparedAt);
    graph.putDecisionCard(envelope.nodeId, card);
    const ruling = graph.respond(card.cardId, "yes", null, "2026-09-02T14:01:00.000Z");
    graph.consumeReceipt(ruling.receipt!.receiptId, card, "2026-09-02T14:01:00.000Z");
    graph.transition(envelope.nodeId, "committing", { receiptId: ruling.receipt!.receiptId, proposalDigest: card.proposal.digest }, "2026-09-02T14:01:00.000Z");
    const submitted: BrowserCommitResult = {
      outcome: "submitted", effectId: "order-verify-1",
      requests: [{ method: "POST", url: "https://shop.example/checkout", bodyDigest: "d".repeat(64) }],
      evidence: { confirmation: "order-verify-1" },
    };
    graph.transition(envelope.nodeId, "verifying-effect", {
      receiptId: ruling.receipt!.receiptId, proposalDigest: card.proposal.digest, result: submitted,
    }, "2026-09-02T14:01:00.000Z");
    graph.close();

    graph = new RunGraph(join(root, "runs.sqlite"), keys, approval);
    const plane: ControlPlane = {
      stateDir: root, records, graph, approval, grants: new ConnectorGrantRegistry(records), processes, close: () => graph.close(),
    };
    const recoveryBrowser = new Browser();
    const completions: string[] = [];
    const recovered = await new DecisionService(plane, recoveryBrowser, { complete: (taskId, outcome) => completions.push(`${taskId}:${outcome}`) })
      .resumeFeedback(envelope.nodeId);
    expect("state" in recovered && recovered.state).toBe("completed");
    expect(graph.getRun(envelope.nodeId)?.state).toBe("completed");
    expect(recoveryBrowser.commits).toBe(0);
    expect(recoveryBrowser.verifications).toBe(1);
    expect(completions).toEqual(["task-action-verify:verified"]);
    plane.close();
  });

  test("Yes fails closed before ruling when no standing connector grant exists", async () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-decision-service-grant-"));
    roots.push(root);
    const keys = new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 5) });
    const approval = ApprovalAuthority.generate();
    const graph = new RunGraph(join(root, "runs.sqlite"), keys, approval);
    const records = new EncryptedRecordStore(join(root, "private"), keys);
    const grants = new ConnectorGrantRegistry(records);
    const processes = new EncryptedProcessStore(records);
    const plane: ControlPlane = { stateDir: root, records, graph, approval, grants, processes, close: () => graph.close() };
    const browser = new Browser();
    const adapter = new GuardedBrowserAdapter("purchase", browser);
    const prepared = await adapter.prepare({
      proposalId: "proposal-2", taskId: "task-2", kind: "purchase", origin: "https://shop.example/item",
      selectors: { price: "[data-price]", submit: "button" }, payload: { url: "https://shop.example/item" },
      commitRequests: [{ method: "POST", url: "https://shop.example/checkout", bodyDigest: "d".repeat(64) }],
      connectorScopes: ["merchant:shop"],
      effectCeiling: { maxRequests: 1, maxAmountMinor: 2000, currency: "USD", allowedOrigins: ["https://shop.example"] },
      idempotencyKey: "order-2", preparedAt, expiresAt,
    });
    const card = makeDecisionCard({
      cardId: "card-2", taskId: "task-2", bullets: ["Buy item for USD 20."], proposal: prepared.proposal,
      evidence: makeEvidenceBundle({ items: [], unknowns: [], criticNodeId: "critic-2" }), createdAt: preparedAt, expiresAt,
    });
    const envelope = makeAgentEnvelope({
      rootTaskId: "task-2", nodeId: "node-2", parentNodeId: null, parentGoalDigest: null, goal: "Prepare purchase",
      sourceScopes: ["public:shop"], tools: ["observe_browser", "draft_action"], deadline: "2026-09-02T14:30:00.000Z",
      budget: { tokens: 1000, elapsedMs: 60_000 }, depth: 0, maxChildren: 0,
    });
    graph.createRun(envelope, { request: "private purchase", sources: [], checkpoint: null }, preparedAt);
    graph.transition(envelope.nodeId, "researching", null, preparedAt);
    graph.transition(envelope.nodeId, "verifying", null, preparedAt);
    graph.putDecisionCard(envelope.nodeId, card);
    await expect(new DecisionService(plane, browser).respond(card.cardId, "yes", null, "2026-09-02T14:01:00.000Z"))
      .rejects.toThrow("No standing connector grant");
    expect(graph.getRun(envelope.nodeId)?.state).toBe("awaiting-decision");
    expect(browser.commits).toBe(0);
    plane.close();
  });

  test("Feedback waits for runtime readiness and retries the same encrypted run after a runtime failure", async () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-feedback-resume-"));
    roots.push(root);
    const keys = new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 13) });
    const approval = ApprovalAuthority.generate();
    const path = join(root, "runs.sqlite");
    const records = new EncryptedRecordStore(join(root, "private"), keys);
    const processes = new EncryptedProcessStore(records);
    processes.put(makeProcessRecord({
      processId: "purchase-guidance", level: "kind", scopeId: "purchase",
      instructions: [{ id: "comparison", text: "Compare current terms before drafting.", supersedes: [] }], createdAt: preparedAt,
    }));
    const envelope = makeAgentEnvelope({
      rootTaskId: "task-feedback", nodeId: "node-feedback", parentNodeId: null, parentGoalDigest: null,
      goal: "Prepare a bounded purchase", sourceScopes: ["public:web"], tools: ["search_public"],
      deadline: "2026-09-02T14:30:00.000Z", budget: { tokens: 1000, elapsedMs: 60_000 }, depth: 0, maxChildren: 0,
    });
    const proposal = makeActionProposal({
      proposalId: "feedback-proposal", taskId: envelope.rootTaskId, kind: "purchase", adapter: "guarded-browser/purchase@1",
      exactPayloadBase64: Buffer.from("{}", "utf8").toString("base64"), expectedTerms: {}, connectorScopes: ["merchant:test"],
      effectCeiling: { maxRequests: 1, maxAmountMinor: 100, currency: "USD", allowedOrigins: ["https://shop.example"] },
      idempotencyKey: "feedback-proposal", preparedAt, expiresAt,
    });
    const card = makeDecisionCard({
      cardId: "feedback-card", taskId: envelope.rootTaskId, bullets: ["Review the bounded purchase."], proposal,
      evidence: makeEvidenceBundle({ items: [], unknowns: [], criticNodeId: "critic-feedback" }), createdAt: preparedAt, expiresAt,
    });
    const first = new RunGraph(path, keys, approval);
    first.createRun(envelope, { request: "private initial request", sources: [], checkpoint: { disclosureDigest: "old-disclosure" } }, preparedAt);
    first.transition(envelope.nodeId, "researching", null, preparedAt);
    first.transition(envelope.nodeId, "verifying", null, preparedAt);
    first.putDecisionCard(envelope.nodeId, card);
    first.close();

    const graph = new RunGraph(path, keys, approval);
    const feedback = "FEEDBACK-SENTINEL use the alternate item.";
    let prompt = "";
    let checkpoint: unknown = "not-observed";
    let runtimeCalls = 0;
    const runtime: AgentRuntime = {
      name: "feedback-runtime",
      available: () => Promise.resolve({ ready: true, why: null }),
      run: async (request) => {
        runtimeCalls += 1;
        prompt = request.prompt;
        checkpoint = request.checkpoint;
        if (runtimeCalls === 1) throw new Error("simulated runtime interruption");
        await request.tools[0]!.invoke({ url: "https://source.example/item" });
        return {
          text: JSON.stringify({ kind: "missing-access", finding: { capability: "authenticated-checkout", reason: "No permitted connector.", attempted: ["public source"], exhausted: true } }),
          permittedToolAttempts: 1, tokensUsed: 100,
          checkpoint: { finalText: "missing", disclosureDigest: request.disclosure.digest },
        };
      },
    };
    const plane: ControlPlane = {
      stateDir: root, records, graph, approval, grants: new ConnectorGrantRegistry(records), processes, close: () => graph.close(),
    };
    let runtimeReady = false;
    const resumption = {
      resume: (nodeId: string, directive: { readonly cardId: string; readonly text: string; readonly observedAt: string }) => resumeProductionAgent({
        records, graph, browser: new Browser(), runtime, nodeId, riskClass: "ordinary", processes,
        processSelection: { taskId: "local-task", projectId: null, contextIds: [], kindIds: ["purchase"] },
        feedback: { text: directive.text, observedAt: directive.observedAt },
        fetchPublic: (url: string) => Promise.resolve({ status: 200, url, arrayBuffer: () => Promise.resolve(new TextEncoder().encode("source").buffer) }),
        now: () => "2026-09-02T14:01:01.000Z",
      }),
      ready: () => runtimeReady ? Promise.resolve() : Promise.reject(new Error("runtime not ready")),
      continueAfterProcess: () => Promise.reject(new Error("not a process decision")),
    };
    const service = new DecisionService(plane, new Browser(), null, resumption);
    await expect(service.respond(card.cardId, "feedback", feedback, "2026-09-02T14:01:00.000Z")).rejects.toThrow("runtime not ready");
    expect(graph.getRun(envelope.nodeId)?.state).toBe("awaiting-decision");
    expect(graph.latestFeedback(envelope.nodeId)).toBeNull();
    runtimeReady = true;
    await expect(service.respond(card.cardId, "feedback", feedback, "2026-09-02T14:01:00.000Z")).rejects.toThrow("simulated runtime interruption");
    expect(graph.getRun(envelope.nodeId)?.state).toBe("researching");
    const result = await service.resumeFeedback(envelope.nodeId);
    expect(result.kind).toBe("missing-access");
    expect(prompt).toContain(feedback);
    expect(prompt).toContain("Compare current terms before drafting.");
    expect(checkpoint).toBeNull();
    expect(graph.latestFeedback(envelope.nodeId)?.feedback).toBe(feedback);
    expect(graph.getRun(envelope.nodeId)?.state).toBe("verifying");
    expect(runtimeCalls).toBe(2);
    expect(readFileSync(path).includes(Buffer.from(feedback))).toBe(false);
    plane.close();
  });

  test("process Yes rejects standing-byte drift before issuing a ruling or receipt", async () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-process-drift-"));
    roots.push(root);
    const keys = new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 16) });
    const approval = ApprovalAuthority.generate();
    const graph = new RunGraph(join(root, "runs.sqlite"), keys, approval);
    const records = new EncryptedRecordStore(join(root, "private"), keys);
    const processes = new EncryptedProcessStore(records);
    const original = makeProcessRecord({
      processId: "drifting-process", level: "global", scopeId: "global",
      instructions: [{ id: "shared-rule", text: "Use the reviewed instruction.", supersedes: [] }], createdAt: preparedAt,
    });
    processes.put(original);
    const patch = makeProcessPatch({
      patchId: "drift-patch", processId: original.processId, baseProcessDigest: original.digest,
      operations: [{ op: "remove", instructionId: "shared-rule" }], rationale: "Resolve the reviewed conflict.",
    });
    const card = makeDecisionCard({
      cardId: "drift-card", taskId: "drift-task", bullets: ["Remove the reviewed conflicting process instruction."], proposal: patch,
      evidence: makeEvidenceBundle({ items: [], unknowns: [], criticNodeId: null }), createdAt: preparedAt, expiresAt,
    });
    const envelope = makeAgentEnvelope({
      rootTaskId: card.taskId, nodeId: "drift-node", parentNodeId: null, parentGoalDigest: null, goal: "Resolve process conflict",
      sourceScopes: ["private:processes"], tools: [], deadline: "2026-09-02T14:30:00.000Z",
      budget: { tokens: 1000, elapsedMs: 60_000 }, depth: 0, maxChildren: 0,
    });
    graph.createRun(envelope, { request: "private process review", sources: [], checkpoint: null }, preparedAt);
    graph.transition(envelope.nodeId, "researching", null, preparedAt);
    graph.transition(envelope.nodeId, "verifying", null, preparedAt);
    graph.putDecisionCard(envelope.nodeId, card);
    const changed = makeProcessRecord({
      processId: original.processId, level: original.level, scopeId: original.scopeId,
      instructions: [{ id: "shared-rule", text: "New unreviewed instruction bytes.", supersedes: [] }], createdAt: "2026-09-02T14:00:30.000Z",
    });
    processes.put(changed);
    const plane: ControlPlane = {
      stateDir: root, records, graph, approval, grants: new ConnectorGrantRegistry(records), processes, close: () => graph.close(),
    };
    await expect(new DecisionService(plane, new Browser()).respond(card.cardId, "yes", null, "2026-09-02T14:01:00.000Z"))
      .rejects.toThrow("changed after this decision card");
    expect(graph.getRun(envelope.nodeId)?.state).toBe("awaiting-decision");
    expect(processes.get(original.processId)?.digest).toBe(changed.digest);
    expect(processes.get(original.processId)?.instructions[0]?.text).toBe("New unreviewed instruction bytes.");
    plane.close();
  });

  test("a reusable process lesson preflights its continuation and resumes it after a post-commit runtime failure", async () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-process-decision-"));
    roots.push(root);
    const keys = new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 6) });
    const approval = ApprovalAuthority.generate();
    const graph = new RunGraph(join(root, "runs.sqlite"), keys, approval);
    const records = new EncryptedRecordStore(join(root, "private"), keys);
    const grants = new ConnectorGrantRegistry(records);
    const processes = new EncryptedProcessStore(records);
    const plane: ControlPlane = { stateDir: root, records, graph, approval, grants, processes, close: () => graph.close() };
    const process = makeProcessRecord({
      processId: "shopping", level: "global", scopeId: "global", instructions: [], createdAt: preparedAt,
    });
    processes.put(process);
    const patch = makeProcessPatch({
      patchId: "lesson-1", processId: process.processId,
      baseProcessDigest: process.digest,
      operations: [{ op: "add", instruction: { id: "compare-shipping", text: "Compare shipping terms before purchase.", supersedes: [] } }],
      rationale: "The completed purchase exposed shipping uncertainty.",
    });
    const card = makeDecisionCard({
      cardId: "process-card-1", taskId: "lesson-task-1", bullets: ["Always compare shipping terms before purchases."], proposal: patch,
      evidence: makeEvidenceBundle({ items: [], unknowns: [], criticNodeId: null }), createdAt: preparedAt, expiresAt,
    });
    const envelope = makeAgentEnvelope({
      rootTaskId: "lesson-task-1", nodeId: "lesson-node-1", parentNodeId: null, parentGoalDigest: null, goal: "Review reusable purchase lesson",
      sourceScopes: ["private:outcomes"], tools: [], deadline: "2026-09-02T14:30:00.000Z",
      budget: { tokens: 1000, elapsedMs: 60_000 }, depth: 0, maxChildren: 0,
    });
    graph.createRun(envelope, { request: "private lesson", sources: [], checkpoint: null }, preparedAt);
    graph.transition(envelope.nodeId, "researching", null, preparedAt);
    graph.transition(envelope.nodeId, "verifying", null, preparedAt);
    graph.putDecisionCard(envelope.nodeId, card);
    expect(processes.get(process.processId)?.instructions).toEqual([]);
    const continued: string[] = [];
    let runtimeReady = false;
    const service = new DecisionService(plane, new Browser(), null, {
      ready: () => runtimeReady ? Promise.resolve() : Promise.reject(new Error("runtime not ready")),
      resume: () => Promise.reject(new Error("not feedback")),
      continueAfterProcess: (nodeId) => {
        continued.push(nodeId);
        if (continued.length === 1) return Promise.reject(new Error("post-commit runtime interruption"));
        return Promise.resolve({ kind: "missing-access", finding: { capability: "next-step", reason: "Test continuation.", attempted: ["process update"], exhausted: true } });
      },
    });
    await expect(service.respond(card.cardId, "yes", null, "2026-09-02T14:01:00.000Z")).rejects.toThrow("runtime not ready");
    expect(graph.getRun(envelope.nodeId)?.state).toBe("awaiting-decision");
    expect(processes.get(process.processId)?.instructions).toEqual([]);
    runtimeReady = true;
    await expect(service.respond(card.cardId, "yes", null, "2026-09-02T14:01:00.000Z")).rejects.toThrow("post-commit runtime interruption");
    expect(processes.get(process.processId)?.instructions.map((instruction) => instruction.id)).toEqual(["compare-shipping"]);
    expect(graph.getRun(envelope.nodeId)?.state).toBe("completed");
    const resumed = await service.resumeFeedback(envelope.nodeId);
    expect(resumed.kind).toBe("missing-access");
    expect(continued).toEqual([envelope.nodeId, envelope.nodeId]);
    expect(processes.get(process.processId)?.instructions.map((instruction) => instruction.id)).toEqual(["compare-shipping"]);
    plane.close();
  });

  test("restart reconciliation completes every persisted process commit phase exactly once", async () => {
    const recoveryExpiresAt = "2099-09-02T14:10:00.000Z";
    for (const phase of ["approved", "committing-base", "committing-applied", "verifying-applied"] as const) {
      const root = mkdtempSync(join(tmpdir(), `reckon-process-${phase}-`));
      roots.push(root);
      const keys = new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 17) });
      const approval = ApprovalAuthority.generate();
      const graph = new RunGraph(join(root, "runs.sqlite"), keys, approval);
      const records = new EncryptedRecordStore(join(root, "private"), keys);
      const processes = new EncryptedProcessStore(records);
      const process = makeProcessRecord({ processId: `process-${phase}`, level: "global", scopeId: "global", instructions: [], createdAt: preparedAt });
      processes.put(process);
      const patch = makeProcessPatch({
        patchId: `patch-${phase}`, processId: process.processId, baseProcessDigest: process.digest,
        operations: [{ op: "add", instruction: { id: "durable-rule", text: "Resume an interrupted approved process exactly once.", supersedes: [] } }],
        rationale: "Exercise every durable process commit phase.",
      });
      const card = makeDecisionCard({
        cardId: `card-${phase}`, taskId: `task-${phase}`, bullets: ["Apply the reviewed durable process instruction."], proposal: patch,
        evidence: makeEvidenceBundle({ items: [], unknowns: [], criticNodeId: null }), createdAt: preparedAt, expiresAt: recoveryExpiresAt,
      });
      const envelope = makeAgentEnvelope({
        rootTaskId: card.taskId, nodeId: `node-${phase}`, parentNodeId: null, parentGoalDigest: null, goal: "Apply reviewed process",
        sourceScopes: ["private:processes"], tools: [], deadline: "2099-09-02T14:30:00.000Z",
        budget: { tokens: 1000, elapsedMs: 60_000 }, depth: 0, maxChildren: 0,
      });
      graph.createRun(envelope, { request: "private process", sources: [], checkpoint: null }, preparedAt);
      graph.transition(envelope.nodeId, "researching", null, preparedAt);
      graph.transition(envelope.nodeId, "verifying", null, preparedAt);
      graph.putDecisionCard(envelope.nodeId, card);
      const ruling = graph.respond(card.cardId, "yes", null, "2026-09-02T14:01:00.000Z");
      expect(ruling.receipt).not.toBeNull();
      if (phase !== "approved") {
        graph.consumeReceipt(ruling.receipt!.receiptId, card, "2026-09-02T14:01:00.000Z");
        const target = processes.preview(patch, ruling.receipt!.issuedAt);
        graph.transition(envelope.nodeId, "committing", {
          receiptId: ruling.receipt!.receiptId,
          targetProcessDigest: target.digest,
          appliedAt: ruling.receipt!.issuedAt,
        }, "2026-09-02T14:01:00.000Z");
        if (phase === "committing-applied" || phase === "verifying-applied") processes.apply(patch, ruling.receipt!.issuedAt);
        if (phase === "verifying-applied") graph.transition(envelope.nodeId, "verifying-effect", { processDigest: target.digest }, "2026-09-02T14:01:00.000Z");
      }
      const plane: ControlPlane = {
        stateDir: root, records, graph, approval, grants: new ConnectorGrantRegistry(records), processes, close: () => graph.close(),
      };
      let continuations = 0;
      const service = new DecisionService(plane, new Browser(), null, {
        ready: () => Promise.resolve(),
        resume: () => Promise.reject(new Error("not feedback")),
        continueAfterProcess: () => {
          continuations += 1;
          return Promise.resolve({ kind: "missing-access", finding: { capability: "done", reason: "Reconciled.", attempted: ["process"], exhausted: true } });
        },
      });
      const result = await service.resumeFeedback(envelope.nodeId);
      expect(result.kind).toBe("missing-access");
      expect(graph.getRun(envelope.nodeId)?.state).toBe("completed");
      expect(processes.get(process.processId)?.instructions.map((instruction) => instruction.id)).toEqual(["durable-rule"]);
      expect(continuations).toBe(1);
      plane.close();
    }
  });
});
