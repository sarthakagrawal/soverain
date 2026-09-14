import { createHmac } from "node:crypto";

import type { EncryptedRecordStore } from "@soverain/private-store";

import { digestOf, makeDisclosureManifest, type DisclosureManifest } from "./agent-records.js";

const FORBIDDEN_FIELDS = new Set([
  "name",
  "fullName",
  "email",
  "phone",
  "accountId",
  "contactDetails",
  "recordBytes",
  "rawBytes",
]);

const PRIVATE_HANDLE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

export interface PrivateFactSource {
  readonly sourceId: string;
  readonly kind: string;
  readonly fields: Readonly<Record<string, string | number | boolean | null>>;
}

export interface PseudonymizedFact {
  readonly handle: string;
  readonly kind: string;
  readonly fields: Readonly<Record<string, string | number | boolean | null>>;
}

export function assertPseudonymizedFact(value: unknown, expectedHandle?: string): asserts value is PseudonymizedFact {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Minimized private fact must be an object");
  const source = value as Record<string, unknown>;
  if (Object.keys(source).sort().join(",") !== "fields,handle,kind" ||
    typeof source.handle !== "string" || !PRIVATE_HANDLE.test(source.handle) ||
    typeof source.kind !== "string" || source.kind.trim() === "" ||
    typeof source.fields !== "object" || source.fields === null || Array.isArray(source.fields)) {
    throw new Error("Minimized private fact has an invalid shape");
  }
  if (expectedHandle !== undefined && source.handle !== expectedHandle) throw new Error("Minimized private fact addresses another handle");
  const fields = source.fields as Record<string, unknown>;
  for (const [field, fieldValue] of Object.entries(fields)) {
    if (FORBIDDEN_FIELDS.has(field)) throw new Error("Direct identifiers and raw private records cannot enter an agent response");
    if (fieldValue !== null && typeof fieldValue !== "string" && typeof fieldValue !== "number" && typeof fieldValue !== "boolean") {
      throw new Error("Minimized private fact fields must contain primitive values");
    }
  }
}

export interface DisclosureResult {
  readonly facts: readonly PseudonymizedFact[];
  readonly manifest: DisclosureManifest;
  readonly prompt: string;
}

export class LocalPseudonymizer {
  readonly #secret: Buffer;
  readonly #sources = new Map<string, string>();

  constructor(secret: Uint8Array) {
    this.#secret = Buffer.from(secret);
    if (this.#secret.length < 16) throw new Error("Pseudonymization secret must contain at least 16 bytes");
  }

  handle(sourceId: string, kind: string): string {
    const stem = kind.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "record";
    const handle = `${stem}-${createHmac("sha256", this.#secret).update(sourceId).digest("hex").slice(0, 12)}`;
    this.#sources.set(handle, sourceId);
    return handle;
  }

  resolve(handle: string): string | null {
    return this.#sources.get(handle) ?? null;
  }
}

export class EncryptedHandleVault {
  readonly #records: EncryptedRecordStore;

  constructor(records: EncryptedRecordStore) {
    this.#records = records;
  }

  remember(handle: string, value: string): void {
    if (!PRIVATE_HANDLE.test(handle)) throw new Error("Private handle is invalid");
    if (value === "") throw new Error("Private handle value must not be empty");
    this.#records.putJson(`handle-${handle}`, { value });
  }

  resolve(handle: string): string | null {
    if (!PRIVATE_HANDLE.test(handle)) return null;
    const found = this.#records.getJson<{ value?: unknown }>(`handle-${handle}`);
    return found !== null && typeof found.value === "string" ? found.value : null;
  }
}

export function disclosePrivateFacts(options: {
  readonly taskId: string;
  readonly sources: readonly PrivateFactSource[];
  readonly fieldsBySource: Readonly<Record<string, readonly string[]>>;
  readonly pseudonymizer: LocalPseudonymizer;
  readonly omittedClasses?: readonly string[];
  readonly createdAt?: string;
}): DisclosureResult {
  const facts: PseudonymizedFact[] = [];
  const manifestFacts: DisclosureManifest["facts"][number][] = [];
  for (const source of options.sources) {
    const selected = options.fieldsBySource[source.sourceId] ?? [];
    if (selected.some((field) => FORBIDDEN_FIELDS.has(field))) throw new Error("Direct identifiers and raw private records cannot enter a cloud disclosure");
    const fields: Record<string, string | number | boolean | null> = {};
    for (const field of selected) {
      if (!(field in source.fields)) throw new Error(`Private disclosure requested missing field ${field}`);
      fields[field] = source.fields[field] ?? null;
    }
    const handle = options.pseudonymizer.handle(source.sourceId, source.kind);
    const fact: PseudonymizedFact = { handle, kind: source.kind, fields };
    facts.push(fact);
    manifestFacts.push({
      handle,
      sourceDigest: digestOf(source.sourceId),
      disclosedFields: [...selected],
      factDigest: digestOf(fact),
    });
  }
  const prompt = JSON.stringify({ task: options.taskId, privateFacts: facts });
  const manifest = makeDisclosureManifest({
    taskId: options.taskId,
    promptDigest: digestOf(prompt),
    facts: manifestFacts,
    omittedClasses: options.omittedClasses ?? ["direct-identifiers", "account-identifiers", "contact-details", "record-bytes"],
    createdAt: options.createdAt ?? new Date().toISOString(),
  });
  return { facts, manifest, prompt };
}
