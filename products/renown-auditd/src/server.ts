import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";

import { AuditLog, AuditLogError, type AuditAction, type AuditIntentInput, type AuditResultInput } from "@soverain/renown-audit";

const MAX_REQUEST_BYTES = 64 * 1024;

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function removeOwnedSocket(path: string): void {
  try {
    const info = lstatSync(path); const uid = typeof process.getuid === "function" ? process.getuid() : info.uid;
    if (!info.isSocket() || info.uid !== uid) throw new Error(`refusing to replace non-owned audit socket ${path}`);
    unlinkSync(path);
  } catch (error) { if (object(error)?.["code"] !== "ENOENT") throw error; }
}

export class AuditService {
  constructor(readonly log: AuditLog) {}
  handle(method: string, params: unknown): unknown {
    if (method === "status") return this.log.status;
    if (method === "intent.append") return this.log.appendIntent(params as AuditIntentInput);
    if (method === "result.append") return this.log.appendResult(params as AuditResultInput);
    if (method === "intent.assert") {
      const value = object(params);
      if (value === null || typeof value["recordHash"] !== "string" || typeof value["action"] !== "string") throw new AuditLogError("RA001", "invalid intent assertion");
      this.log.assertWitnessedIntent(value["recordHash"], value["action"] as AuditAction);
      return { witnessed: true };
    }
    throw new AuditLogError("RA001", "unknown audit method");
  }
}

export interface RunningAuditServer { readonly server: Server; readonly path: string; close(): Promise<void> }

export async function startAuditServer(options: { readonly path: string; readonly service: AuditService }): Promise<RunningAuditServer> {
  removeOwnedSocket(options.path);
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
        if (request === null || typeof request["id"] !== "string" || request["id"] === "" || typeof request["method"] !== "string") throw new Error("invalid request envelope");
        id = request["id"];
        const result = options.service.handle(request["method"], request["params"]);
        socket.end(`${JSON.stringify({ id, ok: true, result })}\n`);
      } catch (error) {
        const code = error instanceof AuditLogError ? error.code : "AUDIT_PROTOCOL";
        socket.end(`${JSON.stringify({ id, ok: false, error: { code, message: error instanceof Error ? error.message : "audit request failed" } })}\n`);
      }
    });
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(options.path, () => { server.off("error", reject); chmodSync(options.path, 0o600); resolve(); }); });
  return { server, path: options.path, close: async () => { await new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error))); removeOwnedSocket(options.path); } };
}
