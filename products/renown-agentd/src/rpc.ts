import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { LmStudioError } from "./lm-studio.js";

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function assertPrivateSocket(path: string, expectedUid = typeof process.getuid === "function" ? process.getuid() : 0): void {
  let info;
  try { info = lstatSync(path); } catch { throw new LmStudioError("AI_RPC", "Required certified service socket is absent."); }
  const mode = info.mode & 0o777;
  const currentUid = typeof process.getuid === "function" ? process.getuid() : info.uid;
  const accessible = info.uid === currentUid && mode === 0o600;
  const parent = lstatSync(dirname(path));
  if (!info.isSocket() || info.isSymbolicLink() || info.uid !== expectedUid || !accessible
    || !parent.isDirectory() || parent.isSymbolicLink() || (parent.mode & 0o022) !== 0
    || (parent.uid !== 0 && parent.uid !== currentUid)) {
    throw new LmStudioError("AI_RPC", "Required certified service socket is not an owner-only socket for the configured authority.");
  }
}

export function syncRpc(socketPath: string, method: string, params: unknown, timeoutMs = 10_000, expectedUid?: number): unknown {
  assertPrivateSocket(socketPath, expectedUid);
  const id = randomBytes(16).toString("hex");
  const input = Buffer.from(`${JSON.stringify({ id, method, params })}\n`, "utf8");
  const jsClient = fileURLToPath(new URL("./unix-rpc-client.js", import.meta.url));
  const tsClient = fileURLToPath(new URL("./unix-rpc-client.ts", import.meta.url));
  const client = existsSync(jsClient) ? jsClient : tsClient;
  const environment: NodeJS.ProcessEnv = { LANG: "C", LC_ALL: "C" };
  if (process.env["PATH"] !== undefined) environment["PATH"] = process.env["PATH"];
  const result = spawnSync(process.execPath, [client, socketPath, String(timeoutMs)], {
    input, encoding: "utf8", env: environment, timeout: timeoutMs + 1_000, maxBuffer: 25 * 1024 * 1024,
  });
  if (result.status !== 0) throw new LmStudioError("AI_RPC", "Certified service transport failed.");
  let decoded: unknown;
  try { decoded = JSON.parse(String(result.stdout).trim()) as unknown; } catch { throw new LmStudioError("AI_RPC", "Certified service returned malformed JSON."); }
  const reply = object(decoded);
  if (reply === null || reply["id"] !== id || typeof reply["ok"] !== "boolean") throw new LmStudioError("AI_RPC", "Certified service returned an invalid envelope.");
  if (reply["ok"] !== true) {
    const error = object(reply["error"]);
    throw new LmStudioError(typeof error?.["code"] === "string" ? error["code"] : "AI_RPC", "Certified authority denied the request.");
  }
  return reply["result"];
}

export function rpcObject(value: unknown, label: string): Record<string, unknown> {
  const result = object(value);
  if (result === null) throw new LmStudioError("AI_RPC", `${label} returned a non-object result.`);
  return result;
}
