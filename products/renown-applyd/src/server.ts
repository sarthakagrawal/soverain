import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import type { ValidatedSystemdListener } from "@soverain/renown-secure-ipc";

import { ApplyService, type ApplyProposalRequest, type RegisterProposalRequest } from "./service.js";

const MAX_REQUEST_BYTES = 24 * 1024 * 1024;
const HEX_64 = /^[0-9a-f]{64}$/u;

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

function validEditor(value: unknown): boolean {
  const editor = object(value);
  return editor !== null && exact(editor, [
    "schemaVersion", "targetPath", "baseSha256", "repositoryHead", "saveQueueBarrierDigest",
    "documentVersion", "clean", "observedAt",
  ]) && editor["schemaVersion"] === "renown/editor-clean@1" && typeof editor["targetPath"] === "string"
    && typeof editor["baseSha256"] === "string" && HEX_64.test(editor["baseSha256"])
    && typeof editor["repositoryHead"] === "string" && /^[0-9a-f]{40,64}$/u.test(editor["repositoryHead"])
    && typeof editor["saveQueueBarrierDigest"] === "string" && HEX_64.test(editor["saveQueueBarrierDigest"])
    && Number.isSafeInteger(editor["documentVersion"]) && (editor["documentVersion"] as number) >= 0
    && editor["clean"] === true && typeof editor["observedAt"] === "string" && Number.isFinite(Date.parse(editor["observedAt"]));
}

export async function startApplyServer(options: { readonly path: string; readonly service: ApplyService; readonly listener?: ValidatedSystemdListener }): Promise<RunningApplyServer> {
  if (options.listener === undefined) removeOwnedSocket(options.path);
  else if (options.listener.path !== options.path) throw new Error("validated apply listener path mismatch");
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
          || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(request["id"])
          || typeof request["method"] !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(request["method"])) throw new Error("invalid request envelope");
        id = request["id"];
        let result: unknown;
        if (request["method"] === "hello") {
          if (!exact(request["params"], [])) throw new Error("hello parameters must be empty");
          result = {
          protocol: "renown-apply/1", insertionOnly: true, modelAccess: false,
          writtenPublicKeyDigest: options.service.writtenPublicKeyDigest, quarantined: options.service.quarantined,
          };
        } else if (request["method"] === "proposal.register") {
          if (!exact(request["params"], ["repositoryRoot", "corpusRoot", "proposal", "provenance", "writtenManifest"])) throw new Error("invalid proposal registration parameters");
          result = options.service.register(request["params"] as unknown as RegisterProposalRequest);
        } else if (request["method"] === "proposal.apply") {
          const params = object(request["params"]);
          if (params === null || !exact(params, ["proposalDigest", "approvalToken", "editor"])
            || typeof params["proposalDigest"] !== "string" || !HEX_64.test(params["proposalDigest"])
            || typeof params["approvalToken"] !== "string" || params["approvalToken"].length === 0 || params["approvalToken"].length > 16 * 1024
            || !validEditor(params["editor"])) throw new Error("invalid proposal apply parameters");
          result = options.service.apply(request["params"] as unknown as ApplyProposalRequest);
        } else if (request["method"] === "status") {
          if (!exact(request["params"], [])) throw new Error("status parameters must be empty");
          result = { protocol: "renown-apply/1", quarantined: options.service.quarantined };
        }
        else throw new Error("unknown apply method");
        socket.end(`${JSON.stringify({ id, ok: true, result })}\n`);
      } catch (error) {
        socket.end(`${JSON.stringify({ id, ok: false, error: { code: "APPLY_DENIED", message: error instanceof Error ? error.message : "apply request failed" } })}\n`);
      }
    });
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(options.listener === undefined ? options.path : { fd: options.listener.takeDescriptor() }, () => { server.off("error", reject); if (options.listener === undefined) chmodSync(options.path, 0o600); resolve(); }); });
  return { server, path: options.path, close: async () => { await new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error))); if (options.listener === undefined) removeOwnedSocket(options.path); } };
}
