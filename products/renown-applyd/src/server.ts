import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";

import { ApplyService, type ApplyProposalRequest, type RegisterProposalRequest } from "./service.js";

const MAX_REQUEST_BYTES = 24 * 1024 * 1024;

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function exact(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort(); const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function removeOwnedSocket(path: string): void {
  try {
    const info = lstatSync(path); const uid = typeof process.getuid === "function" ? process.getuid() : info.uid;
    if (!info.isSocket() || info.uid !== uid) throw new Error(`refusing to replace non-owned apply socket ${path}`);
    unlinkSync(path);
  } catch (error) { if (object(error)?.["code"] !== "ENOENT") throw error; }
}

export interface RunningApplyServer { readonly server: Server; readonly path: string; close(): Promise<void> }

export async function startApplyServer(options: { readonly path: string; readonly service: ApplyService }): Promise<RunningApplyServer> {
  removeOwnedSocket(options.path);
  const server = createServer((socket) => {
    socket.setEncoding("utf8"); let input = ""; let bytes = 0; let handled = false;
    socket.on("data", (chunk: string) => {
      if (handled) return;
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_REQUEST_BYTES) { handled = true; socket.end('{"id":"unknown","ok":false,"error":{"code":"APPLY_PROTOCOL","message":"request too large"}}\n'); return; }
      input += chunk; const newline = input.indexOf("\n"); if (newline < 0) return; handled = true; let id = "unknown";
      try {
        if (input.slice(newline + 1).trim() !== "") throw new Error("one request is allowed");
        const request = object(JSON.parse(input.slice(0, newline)) as unknown);
        if (request === null || !exact(request, ["id", "method", "params"]) || typeof request["id"] !== "string"
          || request["id"] === "" || typeof request["method"] !== "string") throw new Error("invalid request envelope");
        id = request["id"];
        let result: unknown;
        if (request["method"] === "hello") result = { protocol: "renown-apply/1", insertionOnly: true, modelAccess: false, quarantined: options.service.quarantined };
        else if (request["method"] === "proposal.register") result = options.service.register(request["params"] as RegisterProposalRequest);
        else if (request["method"] === "proposal.apply") result = options.service.apply(request["params"] as ApplyProposalRequest);
        else if (request["method"] === "status") result = { protocol: "renown-apply/1", quarantined: options.service.quarantined };
        else throw new Error("unknown apply method");
        socket.end(`${JSON.stringify({ id, ok: true, result })}\n`);
      } catch (error) {
        socket.end(`${JSON.stringify({ id, ok: false, error: { code: "APPLY_DENIED", message: error instanceof Error ? error.message : "apply request failed" } })}\n`);
      }
    });
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(options.path, () => { server.off("error", reject); chmodSync(options.path, 0o600); resolve(); }); });
  return { server, path: options.path, close: async () => { await new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error))); removeOwnedSocket(options.path); } };
}
