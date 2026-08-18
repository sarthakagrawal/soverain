import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer, type Server, type Socket } from "node:net";
import type { ValidatedSystemdListener } from "@soverain/renown-secure-ipc";

import {
  AccessReceiptStore, AuditLog, AuditLogError,
  type AuditAction, type AuditIntentInput, type AuditResultInput,
} from "@soverain/renown-audit";

const MAX_REQUEST_BYTES = 64 * 1024;
export type AuditClientRole = "agent" | "apply" | "all";

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function exact(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  const node = object(value); if (node === null) return false;
  const actual = Object.keys(node).sort(); const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function removeOwnedSocket(path: string): void {
  try {
    const info = lstatSync(path); const uid = typeof process.getuid === "function" ? process.getuid() : info.uid;
    if (!info.isSocket() || info.uid !== uid) throw new Error(`refusing to replace non-owned audit socket ${path}`);
    unlinkSync(path);
  } catch (error) { if (object(error)?.["code"] !== "ENOENT") throw error; }
}

export class AuditService {
  constructor(
    readonly log: AuditLog,
    private readonly witnessHealth?: () => unknown,
    private readonly role: AuditClientRole = "all",
    private readonly receipts?: AccessReceiptStore,
  ) {}

  private permits(action: AuditAction): boolean {
    return this.role === "all"
      || (this.role === "agent" && (action === "fragment-release" || action === "proposal" || action === "checkpoint" || action === "revocation"))
      || (this.role === "apply" && action === "apply");
  }

  private assertPermittedResult(params: unknown): void {
    const value = object(params);
    if (value === null || typeof value["intentHash"] !== "string") throw new AuditLogError("RA001", "invalid audit result");
    const candidates: readonly AuditAction[] = this.role === "agent"
      ? ["fragment-release", "proposal", "checkpoint", "revocation"]
      : this.role === "apply" ? ["apply"] : ["fragment-release", "proposal", "apply", "checkpoint", "revocation"];
    if (!candidates.some((action) => {
      try { this.log.assertWitnessedIntent(value["intentHash"] as string, action); return true; }
      catch { return false; }
    })) throw new AuditLogError("RA004", "result intent is not authorized for this audit client");
  }

  handle(method: string, params: unknown): unknown {
    if (method === "hello") {
      if (!exact(params, [])) throw new AuditLogError("RA001", "hello parameters must be empty");
      if (this.witnessHealth === undefined) throw new AuditLogError("RA003", "witness health is not configured");
      const health = this.witnessHealth();
      return {
        protocol: "renown-audit/2", witnessedAudit: true,
        witnessEvidenceDigest: createHash("sha256").update(JSON.stringify(health)).digest("hex"),
      };
    }
    if (method === "status") {
      if (!exact(params, [])) throw new AuditLogError("RA001", "status parameters must be empty");
      this.receipts?.assertPresent(this.log.referencedWritReceiptDigests);
      return this.log.status;
    }
    if (method === "receipt.put") {
      if (this.role !== "agent" || this.receipts === undefined) throw new AuditLogError("RA004", "receipt storage is not authorized for this client");
      const receipt = this.receipts.put(params);
      return { digest: receipt.digest };
    }
    if (method === "receipt.list") {
      if (this.role !== "agent" || this.receipts === undefined || !exact(params, [])) throw new AuditLogError("RA004", "receipt inventory is not authorized for this client");
      return { schemaVersion: "renown/access-receipt-inventory@1", receipts: this.receipts.list() };
    }
    if (method === "intent.append") {
      const value = object(params);
      if (value === null || typeof value["action"] !== "string" || !this.permits(value["action"] as AuditAction)) {
        throw new AuditLogError("RA004", "audit action is not authorized for this client");
      }
      if (typeof value["writReceiptDigest"] === "string") this.receipts?.assertPresent([value["writReceiptDigest"]]);
      return this.log.appendIntent(params as AuditIntentInput);
    }
    if (method === "result.append") {
      this.assertPermittedResult(params);
      return this.log.appendResult(params as AuditResultInput);
    }
    if (method === "intent.assert") {
      const value = object(params);
      if (value === null || !exact(value, ["recordHash", "action"])
        || typeof value["recordHash"] !== "string"
        || !(value["action"] === "fragment-release" || value["action"] === "proposal" || value["action"] === "apply"
          || value["action"] === "checkpoint" || value["action"] === "revocation")) throw new AuditLogError("RA001", "invalid intent assertion");
      if (this.role !== "all" && (this.role !== "apply" || value["action"] !== "proposal")) {
        throw new AuditLogError("RA004", "intent assertion is not authorized for this client");
      }
      this.log.assertWitnessedIntent(value["recordHash"], value["action"] as AuditAction);
      return { witnessed: true };
    }
    throw new AuditLogError("RA001", "unknown audit method");
  }
}

export interface RunningAuditServer { readonly server: Server; readonly path: string; close(): Promise<void> }

export async function startAuditServer(options: { readonly path: string; readonly service: AuditService; readonly listener?: ValidatedSystemdListener }): Promise<RunningAuditServer> {
  if (options.listener === undefined) removeOwnedSocket(options.path);
  else if (options.listener.path !== options.path) throw new Error("validated audit listener path mismatch");
  const server = createServer((socket) => {
    socket.setEncoding("utf8"); let input = ""; let bytes = 0; let handled = false;
    socket.on("data", (chunk: string) => {
      if (handled) return;
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_REQUEST_BYTES) { handled = true; socket.end('{"ok":false,"error":{"code":"AUDIT_PROTOCOL","message":"request too large"}}\n'); return; }
      input += chunk; const newline = input.indexOf("\n"); if (newline < 0) return; handled = true;
      let id = "unknown";
      try {
        if (input.slice(newline + 1).trim() !== "") throw new Error("one request is allowed");
        const request = object(JSON.parse(input.slice(0, newline)) as unknown);
        if (request === null || !exact(request, ["id", "method", "params"])
          || typeof request["id"] !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(request["id"])
          || typeof request["method"] !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(request["method"])) throw new Error("invalid request envelope");
        id = request["id"];
        const result = options.service.handle(request["method"], request["params"]);
        socket.end(`${JSON.stringify({ id, ok: true, result })}\n`);
      } catch (error) {
        const code = error instanceof AuditLogError ? error.code : "AUDIT_PROTOCOL";
        socket.end(`${JSON.stringify({ id, ok: false, error: { code, message: error instanceof Error ? error.message : "audit request failed" } })}\n`);
      }
    });
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(options.listener === undefined ? options.path : { fd: options.listener.takeDescriptor() }, () => { server.off("error", reject); if (options.listener === undefined) chmodSync(options.path, 0o600); resolve(); }); });
  return { server, path: options.path, close: async () => { await new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error))); if (options.listener === undefined) removeOwnedSocket(options.path); } };
}
