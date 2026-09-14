import { canonical, CONTROL_LIMIT, demand, identifier, list, parseCanonical, record, text, type Envelope } from "./protocol-codec.js";
import type { GrantOperation } from "./protocol-release.js";
import type { TrustService } from "./standalone-service.js";

export interface LocalRequest { readonly schema: "trust-local-request@1"; readonly id: string; readonly method: string; readonly params: Record<string, unknown>; }
export type LocalReply = { readonly schema: "trust-local-reply@1"; readonly id: string | null; readonly ok: true; readonly value: unknown } | { readonly schema: "trust-local-reply@1"; readonly id: string | null; readonly ok: false; readonly error: { readonly code: string } };
export function publicError(error: unknown): string {
  const row = error as { code?: unknown; message?: unknown } | null;
  for (const value of [row?.code, row?.message]) if (typeof value === "string" && /^TRUST_[A-Z0-9_]+$/.test(value)) return value;
  return "TRUST_OPERATION_FAILED";
}
export function encodeRequest(id: string, method: string, params: Record<string, unknown> = {}): string { return `${canonical({ schema: "trust-local-request@1", id: identifier(id), method, params })}\n`; }
export async function dispatchTrustRequest(service: TrustService, input: unknown): Promise<unknown> {
  const request = record(input, ["schema", "id", "method", "params"]); demand(request.schema === "trust-local-request@1", "TRUST_LOCAL_SCHEMA"); identifier(request.id);
  switch (request.method) {
    case "capabilities": record(request.params, []); return service.capabilities();
    case "contact": record(request.params, []); return service.contact;
    case "list": record(request.params, []); return service.list();
    case "accept-contact": { const p = record(request.params, ["contact", "fingerprint"]); return service.approveContact(p.contact, text(p.fingerprint)); }
    case "release": { const p = record(request.params, ["files"], ["subject", "predecessor", "claims"]); return service.release(list(p.files).map(value => text(value)), { ...(p.subject !== undefined ? { subject: text(p.subject) } : {}), ...(p.predecessor !== undefined ? { predecessor: text(p.predecessor) } : {}), ...(p.claims !== undefined ? { claims: text(p.claims, 131072) } : {}) }); }
    case "verify": { const p = record(request.params, ["release"]); return service.verify(text(p.release)); }
    case "share": { const p = record(request.params, ["release", "recipient", "output", "expiresAt"], ["mode", "remainingDepth", "operations"]); demand(p.mode === undefined || p.mode === "snapshot" || p.mode === "owner-query", "TRUST_SHARE_MODE"); demand(p.remainingDepth === undefined || typeof p.remainingDepth === "number", "TRUST_GRANT_DEPTH"); return service.share(text(p.release), text(p.recipient), p.output === null ? null : text(p.output), { expiresAt: text(p.expiresAt), ...(p.mode ? { mode: p.mode } : {}), ...(typeof p.remainingDepth === "number" ? { remainingDepth: p.remainingDepth } : {}), ...(p.operations !== undefined ? { operations: list(p.operations, 3).map(value => text(value)) as GrantOperation[] } : {}) }); }
    case "query-request": { const p = record(request.params, ["offer"]); return service.createQuery(p.offer as import("./protocol-query.js").QueryOffer); }
    case "query-answer": { const p = record(request.params, ["query", "output"]); await service.answerQuery(p.query as import("./protocol-query.js").QueryRequest, text(p.output)); return { answered: true }; }
    case "query-receive": { const p = record(request.params, ["input", "request", "file", "output"]); return service.receiveQuery(text(p.input), text(p.request), text(p.file), text(p.output)); }
    case "publish": { const p = record(request.params, ["release", "output"]); return service.publish(text(p.release), text(p.output)); }
    case "receive": { const p = record(request.params, ["input"]); return service.receive(text(p.input)); }
    case "export-file": { const p = record(request.params, ["release", "file", "output"]); await service.exportFile(text(p.release), text(p.file), text(p.output)); return { exported: true }; }
    case "export-proof": { const p = record(request.params, ["release", "output"]); await service.exportProof(text(p.release), text(p.output)); return { exported: true }; }
    case "revoke": { const p = record(request.params, ["grant"]); return service.revoke(text(p.grant)); }
    case "import-revocation": { const p = record(request.params, ["grant", "proof"]); await service.importRevocation(p.proof, text(p.grant)); return { imported: true }; }
    case "import-status": { const p = record(request.params, ["root", "envelope"]); await service.importStatus(text(p.root), p.envelope as Envelope); return { imported: true }; }
    default: throw new Error("TRUST_METHOD_UNKNOWN");
  }
}
/** {<Private framed IPC never accepts a caller-supplied application session or initialization secret. Duplicate request IDs replay a cached response only for identical request bytes; changed bytes or evicted IDs cannot repeat a mutation. Error replies omit local paths and secret material. ^contract ^local-ipc ^application-session>} */
export async function serveTrustIPC(service: TrustService, input: AsyncIterable<Uint8Array>, output: (line: string) => Promise<void>): Promise<void> {
  let pending = Buffer.alloc(0), cacheBytes = 0; const seen = new Map<string, { digest: string; reply?: string }>();
  const { hash } = await import("./protocol-codec.js");
  async function handle(bytes: Buffer): Promise<void> {
    let id: string | null = null, requestDigest: string | undefined, reserved = false, reply: string;
    try {
      const request = parseCanonical(bytes), row = record(request, ["schema", "id", "method", "params"]); id = identifier(row.id); requestDigest = hash(bytes);
      const previous = seen.get(id);
      if (previous) { demand(previous.digest === requestDigest && previous.reply !== undefined, "TRUST_REQUEST_REPLAY"); await output(previous.reply); return; }
      demand(seen.size < 4096, "TRUST_SESSION_REQUEST_LIMIT"); seen.set(id, { digest: requestDigest }); reserved = true;
      const value = await dispatchTrustRequest(service, request); reply = `${canonical({ schema: "trust-local-reply@1", id, ok: true, value })}\n`;
    } catch (error) { reply = `${canonical({ schema: "trust-local-reply@1", id, ok: false, error: { code: publicError(error) } })}\n`; }
    if (reserved && id && requestDigest) {
      seen.set(id, { digest: requestDigest, reply }); cacheBytes += Buffer.byteLength(reply);
      if (cacheBytes > 4 * CONTROL_LIMIT) for (const [key, value] of seen) { if (key === id || !value.reply) continue; cacheBytes -= Buffer.byteLength(value.reply); seen.set(key, { digest: value.digest }); if (cacheBytes <= 4 * CONTROL_LIMIT) break; }
    }
    await output(reply);
  }
  for await (const value of input) {
    const chunk = Buffer.from(value); let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(10, start), end = newline < 0 ? chunk.length : newline;
      demand(pending.length + end - start <= CONTROL_LIMIT, "TRUST_CONTROL_LIMIT"); pending = Buffer.concat([pending, chunk.subarray(start, end)]);
      if (newline >= 0) { await handle(pending); pending = Buffer.alloc(0); start = newline + 1; } else start = chunk.length;
    }
  }
  demand(pending.length === 0, "TRUST_LOCAL_INCOMPLETE_FRAME");
}
