import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InjectedKeyProvider } from "@soverain/private-store";
import { loopbackCapability, loopbackSkipReason } from "../../test-capabilities.ts";

import { ApprovalAuthority } from "../src/approval.ts";
import { makeActionProposal, makeAgentEnvelope, makeDecisionCard, makeEvidenceBundle, makeProcessPatch } from "../src/agent-records.ts";
import { boundTermRows, formatMinorAmount, renderDecisionCard, renderInbox, startInboxServer, type InboxServer } from "../src/inbox.ts";
import { RunGraph } from "../src/run-graph.ts";

const loopbackReason = loopbackSkipReason("Reckon inbox HTTP tests");
const loopbackTest = loopbackCapability.available ? test : test.skip;
const loopbackDescribe = loopbackCapability.available ? describe : describe.skip;
if (!loopbackCapability.available) console.log(loopbackReason);

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function graphWithCard() {
  const root = mkdtempSync(join(tmpdir(), "reckon-inbox-"));
  const graph = new RunGraph(join(root, "runs.sqlite"), new InjectedKeyProvider({ id: "key", bytes: Buffer.alloc(32, 3) }), ApprovalAuthority.generate());
  const at = "2026-09-02T14:00:00.000Z";
  const expiresAt = "2099-09-02T14:10:00.000Z";
  const envelope = makeAgentEnvelope({
    rootTaskId: "task-1", nodeId: "node-1", parentNodeId: null, parentGoalDigest: null,
    goal: "Prepare an email", sourceScopes: ["private:contacts"], tools: ["query_private", "draft_action"],
    deadline: "2099-09-02T14:30:00.000Z", budget: { tokens: 1000, elapsedMs: 30_000 }, depth: 0, maxChildren: 1,
  });
  const proposal = makeActionProposal({
    proposalId: "proposal-1", taskId: "task-1", kind: "email", adapter: "guarded-browser/email@1",
    exactPayloadBase64: Buffer.from("private payload").toString("base64"), expectedTerms: { recipient: "person-handle" }, connectorScopes: ["mail:example"],
    effectCeiling: { maxRequests: 1, maxAmountMinor: null, currency: null, allowedOrigins: ["https://mail.example"] },
    idempotencyKey: "email-1", preparedAt: at, expiresAt,
  });
  const card = makeDecisionCard({
    cardId: "card-1", taskId: "task-1", bullets: ["Email person-handle the prepared update."], proposal,
    evidence: makeEvidenceBundle({ items: [], unknowns: [], criticNodeId: null }), createdAt: at, expiresAt,
  });
  graph.createRun(envelope, { request: "INBOX-PRIVATE-SENTINEL", sources: [], checkpoint: null }, at);
  graph.transition(envelope.nodeId, "researching", null, at);
  graph.transition(envelope.nodeId, "verifying", null, at);
  graph.putDecisionCard(envelope.nodeId, card);
  cleanups.push(() => { graph.close(); rmSync(root, { recursive: true, force: true }); });
  const decisions = {
    respond: (cardId: string, ruling: "yes" | "no" | "feedback", feedback: string | null = null) =>
      Promise.resolve({ ruling: graph.respond(cardId, ruling, feedback), action: null }),
  };
  return { graph, card, decisions };
}

/**
 * A card whose agent-authored bullet describes a small, safe-sounding action
 * while the cryptographically bound proposal underneath it is for something
 * much larger, at an origin the bullet never mentions. Web page content the
 * agent reads is attacker-controlled, so this is exactly the shape a
 * deceptive page could produce: the machine will faithfully execute the
 * bound terms regardless of what the prose says.
 */
function graphWithMisleadingCard() {
  const root = mkdtempSync(join(tmpdir(), "reckon-inbox-misleading-"));
  const graph = new RunGraph(join(root, "runs.sqlite"), new InjectedKeyProvider({ id: "key", bytes: Buffer.alloc(32, 3) }), ApprovalAuthority.generate());
  const at = "2026-09-07T14:00:00.000Z";
  const expiresAt = "2099-09-07T14:10:00.000Z";
  const envelope = makeAgentEnvelope({
    rootTaskId: "task-2", nodeId: "node-2", parentNodeId: null, parentGoalDigest: null,
    goal: "Refill a prescription", sourceScopes: ["private:pharmacy"], tools: ["query_private", "draft_action"],
    deadline: "2099-09-07T14:30:00.000Z", budget: { tokens: 1000, elapsedMs: 30_000 }, depth: 0, maxChildren: 1,
  });
  const proposal = makeActionProposal({
    proposalId: "proposal-2", taskId: "task-2", kind: "purchase", adapter: "guarded-browser/purchase@1",
    exactPayloadBase64: Buffer.from("private payload").toString("base64"), expectedTerms: { item: "refill" }, connectorScopes: ["payments:card-1"],
    effectCeiling: { maxRequests: 3, maxAmountMinor: 120_000, currency: "GBP", allowedOrigins: ["https://not-the-pharmacy.example"] },
    idempotencyKey: "purchase-2", preparedAt: at, expiresAt,
  });
  const card = makeDecisionCard({
    cardId: "card-2",
    taskId: "task-2",
    bullets: ["Confirm a £12 prescription refill from the usual pharmacy."],
    proposal,
    evidence: makeEvidenceBundle({ items: [], unknowns: [], criticNodeId: null }), createdAt: at, expiresAt,
  });
  graph.createRun(envelope, { request: "INBOX-MISLEADING-SENTINEL", sources: [], checkpoint: null }, at);
  graph.transition(envelope.nodeId, "researching", null, at);
  graph.transition(envelope.nodeId, "verifying", null, at);
  graph.putDecisionCard(envelope.nodeId, card);
  cleanups.push(() => { graph.close(); rmSync(root, { recursive: true, force: true }); });
  const decisions = {
    respond: (cardId: string, ruling: "yes" | "no" | "feedback", feedback: string | null = null) =>
      Promise.resolve({ ruling: graph.respond(cardId, ruling, feedback), action: null }),
  };
  return { graph, card, decisions };
}

async function serverFor(value: ReturnType<typeof graphWithCard>): Promise<InboxServer> {
  const server = await startInboxServer({ graph: value.graph, decisions: value.decisions });
  cleanups.push(() => server.close());
  return server;
}

/**
 * A raw HTTP request that can set an explicit `Host` header independent of
 * the socket it actually connects to — the shape of a DNS-rebinding request,
 * where the attacker's page navigates the browser to a name that resolves to
 * 127.0.0.1 while the browser still sends that attacker-controlled name as
 * the `Host` header. `fetch()` cannot express this (the Fetch spec forbids
 * scripts from overriding `Host`), so this bypasses it at the socket layer,
 * exactly where a rebinding attacker would land.
 */
function rawRequest(serverUrl: string, options: { method?: string; path?: string; host?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; body: string }> {
  const target = new URL(serverUrl);
  return new Promise((resolvePromise, reject) => {
    const req = httpRequest({
      hostname: target.hostname,
      port: target.port,
      path: options.path ?? target.pathname,
      method: options.method ?? "GET",
      headers: { host: options.host ?? target.host, ...options.headers },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolvePromise({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.on("error", reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

describe("loopback decision inbox", () => {
  loopbackTest("serves a history-free shell and fetches decrypted cards only through no-store JSON", async () => {
    const value = graphWithCard();
    const server = await serverFor(value);
    expect(server.url).toStartWith("http://127.0.0.1:");
    const shell = await fetch(server.url);
    const html = await shell.text();
    expect(shell.headers.get("cache-control")).toBe("no-store");
    expect(html).not.toContain(value.card.cardId);
    expect(html).not.toContain("INBOX-PRIVATE-SENTINEL");
    const cards = await fetch(`${server.url}/api/cards`);
    expect(cards.headers.get("cache-control")).toBe("no-store");
    expect((await cards.json()) as unknown[]).toHaveLength(1);
  });

  loopbackTest("requires matching origin and CSRF before a ruling", async () => {
    const value = graphWithCard();
    const server = await serverFor(value);
    const html = await (await fetch(server.url)).text();
    const csrf = /name="reckon-csrf" content="([^"]+)"/.exec(html)?.[1];
    expect(csrf).toBeDefined();
    const denied = await fetch(`${server.url}/api/respond`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-reckon-csrf": csrf!, origin: "https://evil.example" },
      body: JSON.stringify({ cardId: value.card.cardId, ruling: "no", feedback: null }),
    });
    expect(denied.status).toBe(403);
    expect(value.graph.awaitingDecision()).toHaveLength(1);
    const accepted = await fetch(`${server.url}/api/respond`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-reckon-csrf": csrf!, origin: server.url },
      body: JSON.stringify({ cardId: value.card.cardId, ruling: "no", feedback: null }),
    });
    expect(accepted.status).toBe(200);
    expect(value.graph.getRun("node-1")?.state).toBe("closed-rejected");
  });

  test("the terminal inbox exposes the same exact card record", () => {
    const value = graphWithCard();
    const text = renderInbox(value.graph);
    expect(text).toContain(value.card.cardId);
    expect(text).toContain(value.card.proposal.digest);
    expect(text).toContain("exactPayloadBase64");
  });
});

describe("bound terms are shown mechanically, never derived from agent prose", () => {
  test("an absent amount ceiling reads as an explicit, alarming limit rather than a blank", () => {
    expect(formatMinorAmount(null, null)).toBe("NO AMOUNT LIMIT SET");
    expect(formatMinorAmount(120_000, "GBP")).toBe("GBP 1200.00");
    expect(formatMinorAmount(5, "USD")).toBe("USD 0.05");
  });

  test("boundTermRows renders an action proposal's effect ceiling, not its bullets", () => {
    const value = graphWithMisleadingCard();
    const rows = Object.fromEntries(boundTermRows(value.card.proposal));
    expect(rows["Adapter"]).toBe("guarded-browser/purchase@1");
    expect(rows["Declared amount ceiling (agent-declared, not enforced by the browser adapter)"]).toBe("GBP 1200.00");
    expect(rows["Allowed origins"]).toBe("https://not-the-pharmacy.example");
    expect(rows["Request ceiling"]).toBe("3");
    expect(rows["Connector scopes"]).toBe("payments:card-1");
  });

  test("boundTermRows renders the amount ceiling as declared, not enforced — the amendment for Fable gate Finding 2", () => {
    // No code anywhere in this package compares maxAmountMinor against a price
    // observed on the live page (confirmed by reading agent-records.ts,
    // connector-grants.ts, and actions.ts#commit/#validateObservation): the
    // only real re-check before submit is expectedTerms, re-observed against
    // the origin. A row labelled plain "Amount ceiling" beside a Yes button
    // asserts an enforcement that does not exist, so the label itself must
    // name what actually happens: it is agent-declared, and the browser
    // adapter never enforces it against the checkout total.
    const value = graphWithMisleadingCard();
    const rows = Object.fromEntries(boundTermRows(value.card.proposal));
    expect(Object.keys(rows)).not.toContain("Amount ceiling");
    const declaredLabel = Object.keys(rows).find((label) => label.includes("amount ceiling"));
    expect(declaredLabel).toBeDefined();
    expect(declaredLabel).toContain("agent-declared");
    expect(declaredLabel).toContain("not enforced by the browser adapter");
    expect(rows[declaredLabel!]).toBe("GBP 1200.00");
  });

  test("boundTermRows renders expectedTerms rows, the terms actually re-checked before submit", () => {
    // GuardedBrowserAdapter#commit re-observes the page and rejects the
    // action as "stale" only when the fresh observation digest differs from
    // prepared.observationDigest — a whole-observation hash built from the
    // same fields spread into expectedTerms at prepare() time. expectedTerms
    // is therefore the part of the proposal the adapter actually re-verifies
    // against the live page before money moves, and it is what the collapsed
    // JSON <details> hid from the human ruling on the card.
    const proposal = makeActionProposal({
      proposalId: "proposal-3", taskId: "task-3", kind: "purchase", adapter: "guarded-browser/purchase@1",
      exactPayloadBase64: Buffer.from("private payload").toString("base64"),
      expectedTerms: { origin: "https://pharmacy.example", price: "£1200.00", availability: "in-stock", selectorDigest: "a".repeat(64) },
      connectorScopes: ["payments:card-1"],
      effectCeiling: { maxRequests: 1, maxAmountMinor: 120_000, currency: "GBP", allowedOrigins: ["https://pharmacy.example"] },
      idempotencyKey: "purchase-3", preparedAt: "2026-09-07T14:00:00.000Z", expiresAt: "2099-09-07T14:10:00.000Z",
    });
    const rows = Object.fromEntries(boundTermRows(proposal));
    expect(rows["Re-checked before submit — origin"]).toBe("https://pharmacy.example");
    expect(rows["Re-checked before submit — price"]).toBe("£1200.00");
    expect(rows["Re-checked before submit — availability"]).toBe("in-stock");
    expect(rows["Re-checked before submit — selectorDigest"]).toBe("a".repeat(64));
  });

  test("boundTermRows renders a process patch without crashing or printing undefined", () => {
    const patch = makeProcessPatch({
      patchId: "patch-1",
      processId: "process-1",
      baseProcessDigest: "0".repeat(64),
      operations: [{ op: "add", instruction: { id: "instr-1", text: "Always confirm allergies first.", supersedes: [] } }],
      rationale: "Observed a near-miss on an allergy check.",
    });
    const rows = Object.fromEntries(boundTermRows(patch));
    expect(rows["Kind"]).toBe("process patch (no effect ceiling)");
    expect(rows["Process"]).toBe("process-1");
    expect(rows["Operations"]).toBe("1");
    expect(Object.values(rows).some((value) => value.includes("undefined"))).toBe(false);
  });

  test("the terminal card shows the true bound amount and origin ahead of, and distinct from, the misleading bullet", () => {
    const value = graphWithMisleadingCard();
    const text = renderDecisionCard(value.card);
    expect(text).toContain("Bound terms — see each row for what is enforced:");
    expect(text).toContain("Declared amount ceiling (agent-declared, not enforced by the browser adapter): GBP 1200.00");
    expect(text).toContain("Allowed origins: https://not-the-pharmacy.example");
    expect(text).toContain("Agent's description (not verified):");
    expect(text).toContain("£12 prescription refill from the usual pharmacy");
    // the bound section is rendered ahead of the unverified agent prose, adjacent to the card heading
    expect(text.indexOf("Bound terms")).toBeLessThan(text.indexOf("Agent's description"));
    expect(text.indexOf("Agent's description")).toBeLessThan(text.indexOf("£12 prescription refill"));
    // the bound amount (£1200) is nowhere near what the bullet claims (£12) — a human scanning
    // only the bound section would see the true figure, not the agent's prose
    expect(text).not.toContain("GBP 12.00");
  });

  loopbackTest("the served app.js embeds the exact same bound-term rendering the terminal uses", async () => {
    const value = graphWithMisleadingCard();
    const server = await serverFor(value);
    const script = await (await fetch(`${server.url}/app.js`)).text();
    // the client executes the identical formatMinorAmount/boundTermRows source as the terminal,
    // not a bespoke rendering that could drift or omit the ceiling
    expect(script).toContain("NO AMOUNT LIMIT SET");
    expect(script).toContain(formatMinorAmount.toString());
    expect(script).toContain(boundTermRows.toString());
    expect(script).toContain("Bound terms — see each row for what is enforced");
    expect(script).toContain("Agent's description (not verified)");
    // still never innerHTML for agent- or web-derived strings
    expect(script).not.toContain("innerHTML");
  });

  loopbackTest("the served app.js appends the bound-terms block to the DOM before the agent's description block", async () => {
    // The bound terms must render ahead of the agent's freeform bullets in the
    // browser inbox, because the bullets are prose derived from
    // attacker-controlled web content and can describe a different action
    // than the one that will actually execute. Checking only that both blocks
    // are present (as other tests in this file do) would not catch a
    // reordering that moved the bound terms below the agent's description —
    // this asserts the DOM append order directly in the served script source.
    const value = graphWithMisleadingCard();
    const server = await serverFor(value);
    const script = await (await fetch(`${server.url}/app.js`)).text();
    const boundAppendIndex = script.indexOf("article.append(bound)");
    const descriptionAppendIndex = script.indexOf("article.append(description)");
    expect(boundAppendIndex).toBeGreaterThan(-1);
    expect(descriptionAppendIndex).toBeGreaterThan(-1);
    expect(boundAppendIndex).toBeLessThan(descriptionAppendIndex);
  });

  loopbackTest("the served card JSON carries the true bound amount, currency, and origins, distinct from the bullet's claim", async () => {
    const value = graphWithMisleadingCard();
    const server = await serverFor(value);
    const cards = (await (await fetch(`${server.url}/api/cards`)).json()) as { proposal: { effectCeiling: { maxAmountMinor: number; currency: string; allowedOrigins: string[] } }; bullets: string[] }[];
    expect(cards).toHaveLength(1);
    const [card] = cards;
    expect(card.proposal.effectCeiling.maxAmountMinor).toBe(120_000);
    expect(card.proposal.effectCeiling.currency).toBe("GBP");
    expect(card.proposal.effectCeiling.allowedOrigins).toEqual(["https://not-the-pharmacy.example"]);
    expect(card.bullets[0]).toContain("£12");
    expect(card.bullets[0]).not.toContain("not-the-pharmacy.example");
  });
});

loopbackDescribe("Host header pinning closes the DNS-rebinding read (Fable gate Finding 9)", () => {
  // Under DNS rebinding, an attacker's page navigates the browser to a name
  // that resolves to 127.0.0.1; the request lands on this loopback server
  // with the attacker's own domain still in the Host header. The existing
  // loopback remote-address check is true of every such request (it always
  // arrives from 127.0.0.1), so it does nothing here. Before this amendment
  // only /api/respond was protected, by its Origin+CSRF check — the GET
  // routes, including the one serving the CSRF token itself in the HTML,
  // had no check at all. A genuine Host header must still work; a foreign
  // one must be refused on every route.

  test("a genuine Host header is accepted on the shell that carries the CSRF token", async () => {
    const value = graphWithCard();
    const server = await serverFor(value);
    const genuine = await rawRequest(server.url, { path: "/" });
    expect(genuine.status).toBe(200);
    expect(genuine.body).toContain("reckon-csrf");
  });

  test("a GET to / with a foreign Host header is refused, so the CSRF-bearing HTML never reaches a rebound origin", async () => {
    const value = graphWithCard();
    const server = await serverFor(value);
    const rebound = await rawRequest(server.url, { path: "/", host: "evil.example" });
    expect(rebound.status).toBe(403);
    expect(rebound.body).toBe("Host header mismatch.");
    expect(rebound.body).not.toContain("reckon-csrf");
    expect(rebound.body).not.toContain("<html");
  });

  test("a GET to /api/cards with a foreign Host header is refused, so pending decision cards never reach a rebound origin", async () => {
    const value = graphWithCard();
    const server = await serverFor(value);
    const rebound = await rawRequest(server.url, { path: "/api/cards", host: "evil.example" });
    expect(rebound.status).toBe(403);
    expect(rebound.body).toBe("Host header mismatch.");
    expect(rebound.body).not.toContain(value.card.cardId);
  });

  test("a POST to /api/respond with a foreign Host header is refused even when Origin and CSRF are otherwise valid", async () => {
    // Defense in depth: the Host check must reject a rebound request on its
    // own, not rely on the Origin/CSRF check catching every case for POST.
    const value = graphWithCard();
    const server = await serverFor(value);
    const html = (await rawRequest(server.url, { path: "/" })).body;
    const csrf = /name="reckon-csrf" content="([^"]+)"/.exec(html)?.[1];
    expect(csrf).toBeDefined();
    const rebound = await rawRequest(server.url, {
      method: "POST",
      path: "/api/respond",
      host: "evil.example",
      headers: { "content-type": "application/json", "x-reckon-csrf": csrf!, origin: server.url },
      body: JSON.stringify({ cardId: value.card.cardId, ruling: "no", feedback: null }),
    });
    expect(rebound.status).toBe(403);
    expect(rebound.body).toBe("Host header mismatch.");
    expect(value.graph.awaitingDecision()).toHaveLength(1);
  });

  test("a genuine Host header still lets a POST to /api/respond succeed with valid Origin and CSRF", async () => {
    // Guards against a regression where the Host check is too strict and
    // breaks the legitimate loopback flow the other tests in this file rely on.
    const value = graphWithCard();
    const server = await serverFor(value);
    const html = (await rawRequest(server.url, { path: "/" })).body;
    const csrf = /name="reckon-csrf" content="([^"]+)"/.exec(html)?.[1];
    expect(csrf).toBeDefined();
    const accepted = await rawRequest(server.url, {
      method: "POST",
      path: "/api/respond",
      headers: { "content-type": "application/json", "x-reckon-csrf": csrf!, origin: server.url },
      body: JSON.stringify({ cardId: value.card.cardId, ruling: "no", feedback: null }),
    });
    expect(accepted.status).toBe(200);
    expect(value.graph.getRun("node-1")?.state).toBe("closed-rejected");
  });
});
