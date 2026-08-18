import { createHmac, randomBytes, timingSafeEqual, type KeyLike } from "node:crypto";
import { existsSync, lstatSync } from "node:fs";
import { dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { PublicKeyWitness, type AuditRecord, type Witness, type WitnessAck } from "@soverain/renown-audit";

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
  return JSON.stringify(value);
}

export interface RemoteWitness extends Witness {
  health(): { readonly schemaVersion: "renown-witness-health@1"; readonly nonce: string; readonly witnessedAudit: true };
}

export function remoteWitness(options: { readonly socketPath: string; readonly authKey: Buffer; readonly publicKey: KeyLike }): RemoteWitness {
  if (options.authKey.length < 32) throw new Error("remote witness auth key must contain at least 32 bytes");
  function send(method: "acknowledge" | "health", record: AuditRecord | null): { readonly reply: Record<string, unknown>; readonly nonce: string } {
    const socket = lstatSync(options.socketPath); const parent = lstatSync(dirname(options.socketPath));
    const uid = typeof process.getuid === "function" ? process.getuid() : socket.uid;
    if (!socket.isSocket() || socket.isSymbolicLink() || socket.uid !== uid || (socket.mode & 0o777) !== 0o600
      || !parent.isDirectory() || parent.isSymbolicLink() || (parent.mode & 0o022) !== 0
      || (parent.uid !== 0 && parent.uid !== uid)) throw new Error("Mac witness socket is not owner-controlled");
    const nonce = randomBytes(24).toString("hex");
    const body = { protocol: "renown-witness/1", method, record, nonce };
    const auth = createHmac("sha256", options.authKey).update("renown-witness/1\0").update(canonicalJson(body)).digest("hex");
    const request = Buffer.from(`${canonicalJson({ ...body, auth })}\n`, "utf8");
    const jsClient = fileURLToPath(new URL("./witness-client.js", import.meta.url));
    const tsClient = fileURLToPath(new URL("./witness-client.ts", import.meta.url));
    const client = existsSync(jsClient) ? jsClient : tsClient;
    const environment: NodeJS.ProcessEnv = { LANG: "C", LC_ALL: "C" };
    if (process.env["PATH"] !== undefined) environment["PATH"] = process.env["PATH"];
    const result = spawnSync(process.execPath, [client, options.socketPath], {
      input: request, encoding: "utf8", env: environment, timeout: 10_000, maxBuffer: 128 * 1024,
    });
    if (result.status !== 0) throw new Error("Mac witness transport failed");
    let reply: unknown;
    try { reply = JSON.parse(String(result.stdout).trim()) as unknown; } catch {
      throw new Error("Mac witness returned malformed JSON");
    }
    if (reply === null || typeof reply !== "object" || Array.isArray(reply) || (reply as Record<string, unknown>)["ok"] !== true) {
      throw new Error("Mac witness denied acknowledgement");
    }
    return { reply: reply as Record<string, unknown>, nonce };
  }
  const verifier = new PublicKeyWitness(options.publicKey, (record: AuditRecord): WitnessAck => send("acknowledge", record).reply["ack"] as WitnessAck);
  return Object.assign(verifier, {
    health: () => {
      const exchange = send("health", null);
      const reply = exchange.reply;
      const health = reply["health"];
      const proof = reply["proof"];
      if (health === null || typeof health !== "object" || Array.isArray(health) || typeof proof !== "string" || !/^[0-9a-f]{64}$/u.test(proof)) {
        throw new Error("Mac witness returned invalid health evidence");
      }
      const expected = createHmac("sha256", options.authKey).update("renown-witness-health/1\0").update(canonicalJson(health)).digest("hex");
      if (!timingSafeEqual(Buffer.from(proof, "hex"), Buffer.from(expected, "hex"))) throw new Error("Mac witness health authentication failed");
      const value = health as Record<string, unknown>;
      if (value["schemaVersion"] !== "renown-witness-health@1" || value["witnessedAudit"] !== true
        || value["nonce"] !== exchange.nonce) throw new Error("Mac witness health binding is invalid");
      return value as unknown as { readonly schemaVersion: "renown-witness-health@1"; readonly nonce: string; readonly witnessedAudit: true };
    },
  });
}
