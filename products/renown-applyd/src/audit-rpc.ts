import { randomBytes } from "node:crypto";
import { existsSync, lstatSync } from "node:fs";
import { dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import type { AuditIntentInput, AuditRecord, AuditResultInput } from "@soverain/renown-audit";
import type { ApplyAuditSink } from "./service.js";

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export class AuditRpcClient implements ApplyAuditSink {
  constructor(private readonly socketPath: string) {
    if (socketPath === "") throw new Error("audit socket path is required");
  }

  private request(method: string, params: unknown): unknown {
    const socket = lstatSync(this.socketPath); const parent = lstatSync(dirname(this.socketPath));
    const uid = typeof process.getuid === "function" ? process.getuid() : socket.uid;
    if (!socket.isSocket() || socket.isSymbolicLink() || socket.uid !== uid || (socket.mode & 0o777) !== 0o600
      || !parent.isDirectory() || parent.isSymbolicLink() || (parent.mode & 0o022) !== 0
      || (parent.uid !== 0 && parent.uid !== uid)) throw new Error("AUDIT_RPC: audit socket is not owner-controlled");
    const id = randomBytes(12).toString("hex");
    const input = Buffer.from(`${JSON.stringify({ id, method, params })}\n`, "utf8");
    const jsClient = fileURLToPath(new URL("./audit-client.js", import.meta.url));
    const tsClient = fileURLToPath(new URL("./audit-client.ts", import.meta.url));
    const client = existsSync(jsClient) ? jsClient : tsClient;
    const environment: NodeJS.ProcessEnv = { LANG: "C", LC_ALL: "C" };
    if (process.env["PATH"] !== undefined) environment["PATH"] = process.env["PATH"];
    const result = spawnSync(process.execPath, [client, this.socketPath], {
      input, encoding: "utf8", env: environment, timeout: 10_000, maxBuffer: 256 * 1024,
    });
    if (result.status !== 0) throw new Error("AUDIT_RPC: audit service transport failed");
    let parsed: unknown;
    try { parsed = JSON.parse(String(result.stdout).trim()) as unknown; } catch { throw new Error("AUDIT_RPC: audit service returned malformed JSON"); }
    const reply = object(parsed);
    if (reply === null || reply["id"] !== id || typeof reply["ok"] !== "boolean") throw new Error("AUDIT_RPC: invalid audit response envelope");
    if (reply["ok"] !== true) throw new Error(`AUDIT_RPC: ${object(reply["error"])?.["code"] as string ?? "denied"}`);
    return reply["result"];
  }

  assertWitnessedIntent(recordHash: string, action: "proposal"): void {
    const result = object(this.request("intent.assert", { recordHash, action }));
    if (result?.["witnessed"] !== true) throw new Error("AUDIT_RPC: intent assertion failed");
  }

  appendIntent(input: AuditIntentInput): AuditRecord {
    const record = object(this.request("intent.append", input));
    if (record === null || record["phase"] !== "intent" || typeof record["recordHash"] !== "string" || !/^[0-9a-f]{64}$/u.test(record["recordHash"])) {
      throw new Error("AUDIT_RPC: invalid audit intent response");
    }
    return record as unknown as AuditRecord;
  }

  appendResult(input: AuditResultInput): AuditRecord {
    const record = object(this.request("result.append", input));
    if (record === null || record["phase"] !== "result" || record["intentHash"] !== input.intentHash
      || typeof record["recordHash"] !== "string" || !/^[0-9a-f]{64}$/u.test(record["recordHash"])) {
      throw new Error("AUDIT_RPC: invalid audit result response");
    }
    return record as unknown as AuditRecord;
  }
}
