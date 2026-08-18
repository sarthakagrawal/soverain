import { createHmac, randomBytes, type KeyLike } from "node:crypto";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { PublicKeyWitness, type AuditRecord, type Witness, type WitnessAck } from "@soverain/renown-audit";

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
  return JSON.stringify(value);
}

export function remoteWitness(options: { readonly socketPath: string; readonly authKey: Buffer; readonly publicKey: KeyLike }): Witness {
  if (options.authKey.length < 32) throw new Error("remote witness auth key must contain at least 32 bytes");
  return new PublicKeyWitness(options.publicKey, (record: AuditRecord): WitnessAck => {
    const body = { protocol: "renown-witness/1", method: "acknowledge", record, nonce: randomBytes(24).toString("hex") };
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
      throw new Error(`Mac witness returned malformed JSON (${String(result.stdout).trim().slice(0, 120) || "empty"})`);
    }
    if (reply === null || typeof reply !== "object" || Array.isArray(reply) || (reply as Record<string, unknown>)["ok"] !== true) {
      throw new Error("Mac witness denied acknowledgement");
    }
    return (reply as { ack: WitnessAck }).ack;
  });
}
