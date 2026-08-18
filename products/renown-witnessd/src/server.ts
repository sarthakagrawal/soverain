import { createHmac, timingSafeEqual } from "node:crypto";
import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";

import { type AuditRecord, type FileWitness } from "@soverain/renown-audit";

const MAX_REQUEST_BYTES = 64 * 1024;

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
  return JSON.stringify(value);
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function exact(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort(); const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function removeOwnedSocket(path: string): void {
  try {
    const info = lstatSync(path);
    const uid = typeof process.getuid === "function" ? process.getuid() : info.uid;
    if (!info.isSocket() || info.uid !== uid) throw new Error(`refusing to replace non-owned witness socket ${path}`);
    unlinkSync(path);
  } catch (error) {
    if (object(error)?.["code"] !== "ENOENT") throw error;
  }
}

function reject(socket: Socket, message: string): void {
  socket.end(`${JSON.stringify({ ok: false, error: { code: "WITNESS_DENIED", message } })}\n`);
}

export interface RunningWitnessServer {
  readonly server: Server;
  readonly path: string;
  close(): Promise<void>;
}

export async function startWitnessServer(options: {
  readonly path: string;
  readonly authKey: Buffer;
  readonly witness: Pick<FileWitness, "acknowledge">;
}): Promise<RunningWitnessServer> {
  if (options.authKey.length < 32) throw new Error("witness transport key must contain at least 32 bytes");
  removeOwnedSocket(options.path);
  const seen = new Set<string>();
  const server = createServer((socket) => {
    socket.setEncoding("utf8");
    let input = ""; let bytes = 0; let handled = false;
    socket.on("data", (chunk: string) => {
      if (handled) return;
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_REQUEST_BYTES) { handled = true; reject(socket, "request too large"); return; }
      input += chunk;
      const newline = input.indexOf("\n");
      if (newline < 0) return;
      handled = true;
      try {
        if (input.slice(newline + 1).trim() !== "") throw new Error("one request is allowed");
        const parsed = object(JSON.parse(input.slice(0, newline)) as unknown);
        if (parsed === null || !exact(parsed, ["protocol", "method", "record", "nonce", "auth"])
          || parsed["protocol"] !== "renown-witness/1" || (parsed["method"] !== "acknowledge" && parsed["method"] !== "health")
          || typeof parsed["nonce"] !== "string" || !/^[0-9a-f]{48}$/u.test(parsed["nonce"])
          || typeof parsed["auth"] !== "string" || !/^[0-9a-f]{64}$/u.test(parsed["auth"])) throw new Error("invalid request envelope");
        if (seen.has(parsed["nonce"])) throw new Error("replayed witness request");
        const body = { protocol: parsed["protocol"], method: parsed["method"], record: parsed["record"], nonce: parsed["nonce"] };
        const expected = createHmac("sha256", options.authKey).update("renown-witness/1\0").update(canonicalJson(body)).digest("hex");
        if (!timingSafeEqual(Buffer.from(parsed["auth"], "hex"), Buffer.from(expected, "hex"))) throw new Error("request authentication failed");
        seen.add(parsed["nonce"]);
        if (seen.size > 100_000) seen.clear();
        if (parsed["method"] === "health") {
          if (parsed["record"] !== null) throw new Error("health request must not contain a record");
          const health = { schemaVersion: "renown-witness-health@1", nonce: parsed["nonce"], witnessedAudit: true };
          const proof = createHmac("sha256", options.authKey).update("renown-witness-health/1\0").update(canonicalJson(health)).digest("hex");
          socket.end(`${JSON.stringify({ ok: true, health, proof })}\n`);
        } else {
          const ack = options.witness.acknowledge(parsed["record"] as AuditRecord);
          socket.end(`${JSON.stringify({ ok: true, ack })}\n`);
        }
      } catch (error) {
        reject(socket, error instanceof Error ? error.message : "witness request failed");
      }
    });
  });
  await new Promise<void>((resolve, rejectPromise) => {
    server.once("error", rejectPromise);
    server.listen(options.path, () => { server.off("error", rejectPromise); chmodSync(options.path, 0o600); resolve(); });
  });
  return {
    server, path: options.path,
    close: async () => { await new Promise<void>((resolve, rejectPromise) => server.close((error) => error === undefined ? resolve() : rejectPromise(error))); removeOwnedSocket(options.path); },
  };
}
