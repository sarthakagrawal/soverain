import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CompatibilityReceipt } from "./model.ts";
import { REPO_ROOT, stableJson } from "./util.ts";

const HEX = /^[0-9a-f]{64}$/;

export function validateReceipt(value: unknown): { ok: true; receipt: CompatibilityReceipt } | { ok: false; errors: readonly string[] } {
  const errors: string[] = [];
  if (!value || typeof value !== "object") return { ok: false, errors: ["Receipt must be an object."] };
  const record = value as Partial<CompatibilityReceipt>;
  if (record.schemaVersion !== 1) errors.push("schemaVersion must be 1.");
  if (!record.activationEpoch || typeof record.activationEpoch !== "string") errors.push("activationEpoch is required.");
  if (!record.consumerId || typeof record.consumerId !== "string") errors.push("consumerId is required.");
  for (const [name, digest] of [
    ["consumerDigest", record.consumerDigest],
    ["stackTreeDigest", record.stackTreeDigest],
    ["protectedManifestDigest", record.protectedManifestDigest],
  ] as const) {
    if (typeof digest !== "string" || !HEX.test(digest)) errors.push(`${name} must be a lowercase SHA-256 digest.`);
  }
  if (!record.environment || typeof record.environment !== "object") errors.push("environment is required.");
  if (!Array.isArray(record.command) || record.command.some((part) => typeof part !== "string")) errors.push("command must be a string array.");
  if (!record.result || !["pass", "fail", "blocked"].includes(record.result)) errors.push("result must be pass, fail, or blocked.");
  if (!record.observedAt || Number.isNaN(Date.parse(record.observedAt))) errors.push("observedAt must be an RFC 3339 timestamp.");
  if (!Array.isArray(record.evidence) || record.evidence.some((item) => typeof item !== "string")) errors.push("evidence must be a string array.");
  return errors.length === 0 ? { ok: true, receipt: record as CompatibilityReceipt } : { ok: false, errors };
}

export function readReceipt(path: string): CompatibilityReceipt {
  const parsed = validateReceipt(JSON.parse(readFileSync(path, "utf8")));
  if (!parsed.ok) throw new Error(parsed.errors.join(" "));
  return parsed.receipt;
}

export function writeLocalReceipt(receipt: CompatibilityReceipt, root = REPO_ROOT): string {
  const validated = validateReceipt(receipt);
  if (!validated.ok) throw new Error(validated.errors.join(" "));
  const path = join(root, "fleet/.local/receipts", `${receipt.activationEpoch}-${receipt.consumerId}.json`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, stableJson(receipt), { encoding: "utf8", mode: 0o600 });
  return path;
}
