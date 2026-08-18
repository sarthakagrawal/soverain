import { createHmac, timingSafeEqual } from "node:crypto";

import { canonicalJson, exactKeys, HEX_64, object, SAFE_ID, sha256 } from "./common.js";

export type InsertionPolicy = "machine-zones" | "top-level" | "any-valid-point";
export type WrittenOperation = "propose" | "apply";

export interface WrittenManifestBody {
  readonly schemaVersion: "renown/written-manifest@1";
  readonly manifestId: string;
  readonly sessionId: string;
  readonly repositoryRootDigest: string;
  readonly corpusRootDigest: string;
  readonly path: string;
  readonly baseSha256: string;
  readonly bytePosition: number;
  readonly insertionPolicy: InsertionPolicy;
  readonly registryDigest: string;
  readonly identityLockDigest: string;
  readonly scopeRevision: string;
  readonly policyRevision: string;
  readonly checkpointDigest: string;
  readonly operations: readonly WrittenOperation[];
  readonly notBefore: string;
  readonly expiresAt: string;
}

export interface WrittenManifest extends WrittenManifestBody {
  readonly digest: string;
  readonly signature: string;
}

const BODY_KEYS = [
  "schemaVersion", "manifestId", "sessionId", "repositoryRootDigest", "corpusRootDigest",
  "path", "baseSha256", "bytePosition", "insertionPolicy", "registryDigest",
  "identityLockDigest", "scopeRevision", "policyRevision", "checkpointDigest",
  "operations", "notBefore", "expiresAt",
] as const;

function validDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u.test(value)
    && Number.isFinite(Date.parse(value));
}

function validBody(value: unknown): value is WrittenManifestBody {
  const body = object(value);
  if (body === null || !exactKeys(body, BODY_KEYS)) return false;
  const operations = body["operations"];
  return body["schemaVersion"] === "renown/written-manifest@1"
    && typeof body["manifestId"] === "string" && SAFE_ID.test(body["manifestId"])
    && typeof body["sessionId"] === "string" && SAFE_ID.test(body["sessionId"])
    && typeof body["repositoryRootDigest"] === "string" && HEX_64.test(body["repositoryRootDigest"])
    && typeof body["corpusRootDigest"] === "string" && HEX_64.test(body["corpusRootDigest"])
    && typeof body["path"] === "string" && body["path"].length > 0 && body["path"].length <= 4096
    && typeof body["baseSha256"] === "string" && HEX_64.test(body["baseSha256"])
    && Number.isSafeInteger(body["bytePosition"]) && (body["bytePosition"] as number) >= 0
    && (body["insertionPolicy"] === "machine-zones" || body["insertionPolicy"] === "top-level" || body["insertionPolicy"] === "any-valid-point")
    && typeof body["registryDigest"] === "string" && HEX_64.test(body["registryDigest"])
    && typeof body["identityLockDigest"] === "string" && HEX_64.test(body["identityLockDigest"])
    && typeof body["scopeRevision"] === "string" && SAFE_ID.test(body["scopeRevision"])
    && typeof body["policyRevision"] === "string" && SAFE_ID.test(body["policyRevision"])
    && typeof body["checkpointDigest"] === "string" && HEX_64.test(body["checkpointDigest"])
    && Array.isArray(operations) && operations.length > 0 && operations.length <= 2
    && new Set(operations).size === operations.length
    && operations.every((entry) => entry === "propose" || entry === "apply")
    && typeof body["notBefore"] === "string" && validDate(body["notBefore"])
    && typeof body["expiresAt"] === "string" && validDate(body["expiresAt"])
    && Date.parse(body["expiresAt"]) > Date.parse(body["notBefore"]);
}

function bodyOf(manifest: WrittenManifest): WrittenManifestBody {
  return Object.fromEntries(BODY_KEYS.map((key) => [key, manifest[key]])) as unknown as WrittenManifestBody;
}

export function issueWrittenManifest(key: Buffer, body: WrittenManifestBody): WrittenManifest {
  if (key.length < 32) throw new Error("WRITTEN_KEY: manifest signing key must contain at least 32 bytes");
  if (!validBody(body)) throw new Error("WRITTEN_SCHEMA: invalid Written manifest body");
  const digest = sha256(canonicalJson(body));
  const signature = createHmac("sha256", key).update("renown/written-manifest@1\0").update(digest).digest("hex");
  return Object.freeze({ ...body, operations: Object.freeze([...body.operations]), digest, signature });
}

export function verifyWrittenManifest(
  key: Buffer,
  value: unknown,
  expected: {
    readonly operation: WrittenOperation;
    readonly path: string;
    readonly baseSha256: string;
    readonly bytePosition: number;
    readonly insertionPolicy: InsertionPolicy;
  },
  now = new Date(),
): WrittenManifest {
  if (key.length < 32) throw new Error("WRITTEN_KEY: manifest verification key must contain at least 32 bytes");
  const manifest = object(value);
  if (manifest === null || !exactKeys(manifest, [...BODY_KEYS, "digest", "signature"])) {
    throw new Error("WRITTEN_SCHEMA: invalid Written manifest envelope");
  }
  const candidate = value as WrittenManifest;
  const body = bodyOf(candidate);
  if (!validBody(body) || typeof candidate.digest !== "string" || !HEX_64.test(candidate.digest)
    || typeof candidate.signature !== "string" || !HEX_64.test(candidate.signature)) {
    throw new Error("WRITTEN_SCHEMA: invalid Written manifest fields");
  }
  const digest = sha256(canonicalJson(body));
  const expectedSignature = createHmac("sha256", key).update("renown/written-manifest@1\0").update(digest).digest("hex");
  if (candidate.digest !== digest || !timingSafeEqual(Buffer.from(candidate.signature, "hex"), Buffer.from(expectedSignature, "hex"))) {
    throw new Error("WRITTEN_SIGNATURE: manifest signature does not verify");
  }
  const time = now.getTime();
  if (time < Date.parse(candidate.notBefore) || time >= Date.parse(candidate.expiresAt)) {
    throw new Error("WRITTEN_EXPIRED: manifest is outside its validity interval");
  }
  if (!candidate.operations.includes(expected.operation)) throw new Error(`WRITTEN_DENIED: ${expected.operation} is not authorized`);
  if (candidate.path !== expected.path || candidate.baseSha256 !== expected.baseSha256
    || candidate.bytePosition !== expected.bytePosition || candidate.insertionPolicy !== expected.insertionPolicy) {
    throw new Error("WRITTEN_BINDING: manifest does not bind this insertion target");
  }
  return Object.freeze({ ...candidate, operations: Object.freeze([...candidate.operations]) });
}
