import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { discoverGoodwillAdapters, adapterInventoryDigest } from "./adapters.ts";
import { decisionCandidateDigest, decisionChangedLines, protectedCandidateBinding, protectedRelocationBinding } from "./candidate.ts";
import { canonicalJson } from "@soverain/goodwill-core";
import { createDecisionReceipt, decisionReceiptSigningBody, validateDecisionPacket, type FleetDecision, type FleetDecisionPacket } from "./decisions.ts";
import { goodwillInterfaceCensusDigest, scanGoodwillInterfaces } from "./interfaces.ts";
import type { GoodwillNotifier } from "./notifier.ts";
import type { DecisionSigner } from "./signer.ts";
import { GoodwillStore } from "./store.ts";

export interface GoodwillServiceContext { readonly root: string; readonly store: GoodwillStore; readonly principal: string; readonly assetsRoot: string; readonly signer?: DecisionSigner; }
const ASSETS: Readonly<Record<string, { readonly file: string; readonly type: string }>> = Object.freeze({ "/": { file: "index.html", type: "text/html; charset=utf-8" }, "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" }, "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" } });
function json(value: unknown, status = 200): Response { return new Response(`${canonicalJson(value)}\n`, { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }); }
async function requestJson(request: Request): Promise<Record<string, unknown>> { const value = await request.json(); if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("request body must be an object"); return value as Record<string, unknown>; }

function expirePresentedPackets(context: GoodwillServiceContext, decidedAt: string): void {
  for (const item of context.store.decisionPackets()) {
    const packet = validateDecisionPacket(item as unknown as FleetDecisionPacket);
    const presentation = context.store.decisionPresentation(packet.packetDigest);
    if (!presentation) continue;
    const duration = Math.max(0, Date.parse(decidedAt) - Date.parse(presentation.presentedAt));
    if (duration < 60_000) continue;
    const receipt = createDecisionReceipt({ packet, requestedDecision: "insufficient", principal: context.principal, reason: "The packet exceeded the 60-second decision contract and must be refined.", decisionDurationMs: duration, decidedAt });
    context.store.appendDecisionReceipt(receipt);
  }
}

function packetPreflight(packet: FleetDecisionPacket, context: GoodwillServiceContext, now: string): string | null {
  if (Date.parse(now) >= Date.parse(packet.expiresAt)) return "Packet expired before presentation.";
  if (packet.schema === "fleet-decision-packet@1") return "Legacy decision packets are read-only and must be regenerated as fleet-decision-packet@2.";
  if (packet.protection === "governance") return "Governance changes require the direct-human workflow outside this inbox.";
  if (packet.protection === "receipt-gated" && !context.signer) return "The required detached-signature provider is unavailable.";
  const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: context.root, encoding: "utf8", timeout: 5_000 });
  if (head.status !== 0 || head.stdout.trim() !== packet.baseCommit) return "The packet base is stale relative to the current Fleet checkout.";
  if (packet.protection === "receipt-gated") {
    const binding = packet.protectedChangeId ? protectedCandidateBinding(context.root, packet.protectedChangeId) : null;
    if (!binding || binding.baseCommit !== packet.baseCommit || binding.candidateDigest !== packet.candidateDigest) return "The protected candidate no longer matches its exact manifest binding.";
    if (packet.schema === "fleet-decision-packet@2") {
      const relocation = packet.protectedChangeId ? protectedRelocationBinding(context.root, packet.protectedChangeId) : null;
      if (binding.manifestDigest !== packet.exactChangeManifestDigest) return "The exact change manifest changed after packet preparation.";
      if (!relocation || relocation.reportDigest !== packet.relocationEvidenceDigest || relocation.baseCommit !== packet.baseCommit || relocation.relocatedLines !== packet.relocatedLines || relocation.novelChangedLines !== packet.novelChangedLines || relocation.exactPaths.join("\0") !== [...packet.exactPaths].sort().join("\0")) return "The relocation evidence changed after packet preparation.";
    }
  } else {
    if (decisionCandidateDigest(context.root, packet.exactPaths) !== packet.candidateDigest) return "The candidate bytes changed after the packet was prepared.";
    const expectedLines = decisionChangedLines(context.root, packet.baseCommit, packet.exactPaths);
    if (packet.relocatedLines !== 0 || expectedLines !== packet.novelChangedLines) return "The candidate line count changed after the packet was prepared.";
  }
  return null;
}

export async function handleGoodwillRequest(request: Request, context: GoodwillServiceContext): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && ASSETS[url.pathname]) {
    const asset = ASSETS[url.pathname]!;
    return new Response(readFileSync(join(context.assetsRoot, asset.file)), { headers: { "content-type": asset.type, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" } });
  }
  if (request.method === "GET" && url.pathname === "/api/health") return json({ ok: true, authority: "none", enforcement: "advisory" });
  if (request.method === "GET" && url.pathname === "/api/state") {
    expirePresentedPackets(context, new Date().toISOString());
    const adapters = discoverGoodwillAdapters(context.root); const interfaces = scanGoodwillInterfaces(context.root); const packets = context.store.decisionPackets();
    const pending = packets[0] as unknown as FleetDecisionPacket | undefined;
    const blockedReason = pending ? packetPreflight(pending, context, new Date().toISOString()) : null;
    const activePacket = blockedReason ? undefined : pending;
    const presentation = activePacket ? context.store.presentDecisionPacket(activePacket.packetDigest, new Date().toISOString()) : null;
    return json({ schema: "fleet-goodwill-inbox-state@1", activePacket: activePacket ?? null, blockedReason, presentation, queued: Math.max(0, packets.length - 1), adapters, adapterInventoryDigest: adapterInventoryDigest(adapters), interfaces, interfaceCensusDigest: goodwillInterfaceCensusDigest(interfaces), principal: context.principal, decisionBudgetMs: 60_000 });
  }
  if (request.method === "POST" && url.pathname === "/api/packets") {
    try { const packet = validateDecisionPacket(await requestJson(request) as unknown as FleetDecisionPacket); if (packet.schema === "fleet-decision-packet@1") throw new Error("legacy decision packets are read-only and cannot enter the inbox"); const created = context.store.appendDecisionPacket({ ...packet, createdAt: packet.createdAt }); return json({ created, packetDigest: packet.packetDigest }, created ? 201 : 200); }
    catch (error) { return json({ error: error instanceof Error ? error.message : String(error) }, 400); }
  }
  if (request.method === "POST" && url.pathname === "/api/decisions") {
    try {
      const input = await requestJson(request); if (Object.keys(input).some((key) => !["packetDigest", "decision", "reason"].includes(key))) throw new Error("decision request contains an unknown field");
      const packet = context.store.decisionPackets().map((item) => validateDecisionPacket(item as unknown as FleetDecisionPacket)).find((item) => item.packetDigest === input["packetDigest"]);
      if (!packet) return json({ error: "decision packet is not pending" }, 404);
      const requestedDecision = input["decision"] as FleetDecision; if (!(["approve", "reject", "insufficient"] as const).includes(requestedDecision)) throw new Error("decision is invalid");
      const decidedAt = new Date().toISOString(); const presentation = context.store.decisionPresentation(packet.packetDigest); if (!presentation) throw new Error("decision packet was never presented");
      const duration = Math.max(0, Date.parse(decidedAt) - Date.parse(presentation.presentedAt)); const reason = String(input["reason"] ?? "No additional comment supplied.");
      let signature; if (requestedDecision === "approve" && packet.protection === "receipt-gated" && context.signer && duration < 60_000 && Date.parse(decidedAt) <= Date.parse(packet.expiresAt)) signature = context.signer.sign(decisionReceiptSigningBody({ packet, principal: context.principal, reason, decisionDurationMs: duration, decidedAt }));
      const receipt = createDecisionReceipt({ packet, requestedDecision, principal: context.principal, reason, decisionDurationMs: duration, decidedAt, ...(signature ? { signature } : {}) });
      context.store.appendDecisionReceipt(receipt); return json(receipt, 201);
    } catch (error) { return json({ error: error instanceof Error ? error.message : String(error) }, 400); }
  }
  return json({ error: "not found" }, 404);
}

export function startGoodwillInbox(options: GoodwillServiceContext & { readonly host: string; readonly port: number; readonly notifier?: GoodwillNotifier }): { readonly url: string; stop(): void } {
  const server = Bun.serve({ hostname: options.host, port: options.port, fetch: (request) => handleGoodwillRequest(request, options) }); const url = `http://${options.host}:${String(server.port)}`; const notified = new Set<string>();
  const notify = () => { const now = new Date().toISOString(); expirePresentedPackets(options, now); const packet = options.store.decisionPackets()[0] as FleetDecisionPacket | undefined; if (!packet || packetPreflight(packet, options, now) || notified.has(packet.packetDigest) || !options.notifier) return; options.notifier.notify(packet, url); notified.add(packet.packetDigest); };
  notify(); const interval = setInterval(notify, 2_000); return Object.freeze({ url, stop: () => { clearInterval(interval); server.stop(true); } });
}
