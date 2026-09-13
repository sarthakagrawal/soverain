import canonicalize from "canonicalize";
import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";

export const CONTROL_LIMIT = 1_048_576;
export class ProtocolFault extends Error {
  constructor(readonly code: string, detail = code) { super(detail); this.name = "ProtocolFault"; }
}
export function demand(value: unknown, code: string): asserts value { if (!value) throw new ProtocolFault(code); }
export function record(value: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  demand(value !== null && typeof value === "object" && !Array.isArray(value), "TRUST_OBJECT");
  const row = value as Record<string, unknown>;
  demand(required.every(key => Object.hasOwn(row, key)) && Object.keys(row).every(key => required.includes(key) || optional.includes(key)), "TRUST_FIELDS");
  return row;
}
export function text(value: unknown, maximum = 4096): string {
  demand(typeof value === "string" && value.length <= maximum && !/[\u0000]/u.test(value) && value.isWellFormed(), "TRUST_TEXT");
  return value;
}
export function digest(value: unknown): string { const result = text(value, 64); demand(/^[a-f0-9]{64}$/.test(result), "TRUST_DIGEST"); return result; }
export function identifier(value: unknown): string { const result = text(value, 128); demand(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(result), "TRUST_IDENTIFIER"); return result; }
export function house(value: unknown): string { const result = text(value, 66); demand(/^h-[a-f0-9]{64}$/.test(result), "TRUST_HOUSE"); return result; }
export function timestamp(value: unknown): string {
  const result = text(value, 32), time = Date.parse(result);
  demand(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/.test(result) && Number.isFinite(time) && new Date(time).toISOString() === result, "TRUST_TIMESTAMP"); return result;
}
export function natural(value: unknown, maximum = Number.MAX_SAFE_INTEGER): number { demand(typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maximum, "TRUST_INTEGER"); return value; }
export function list(value: unknown, maximum = 1024): unknown[] { demand(Array.isArray(value) && value.length <= maximum, "TRUST_LIST"); return value; }
export function unique(values: readonly string[]): void { demand(new Set(values).size === values.length, "TRUST_DUPLICATE"); }
export const hash = (value: Uint8Array | string): string => createHash("sha256").update(value).digest("hex");
export const b64 = (value: Uint8Array): string => Buffer.from(value).toString("base64url");
export function unb64(value: unknown, maximum = CONTROL_LIMIT): Buffer {
  const source = text(value, Math.ceil(maximum * 4 / 3) + 4), bytes = Buffer.from(source, "base64url");
  demand(bytes.length <= maximum && b64(bytes) === source, "TRUST_BASE64"); return bytes;
}
/** {<New protocol envelopes use RFC 8785, with safe integers and well-formed Unicode as the closed profile. Legacy mesh encodings remain unchanged. Comparing encoded bytes rejects duplicate keys and noncanonical representations before interpretation. ^contract ^protocol-boundary ^canonical-wire>} */
export function canonical(value: unknown): string {
  function check(item: unknown, depth: number): void {
    demand(depth <= 32, "TRUST_DEPTH");
    if (item === null || typeof item === "boolean") return;
    if (typeof item === "string") { text(item, CONTROL_LIMIT); return; }
    if (typeof item === "number") { demand(Number.isSafeInteger(item), "TRUST_INTEGER"); return; }
    demand(typeof item === "object" && item !== null, "TRUST_CANONICAL");
    if (Array.isArray(item)) { demand(item.length <= 16384, "TRUST_LIST"); for (const child of item) check(child, depth + 1); }
    else { demand(Object.getPrototypeOf(item) === Object.prototype || Object.getPrototypeOf(item) === null, "TRUST_CANONICAL"); for (const [key, child] of Object.entries(item)) { text(key); check(child, depth + 1); } }
  }
  check(value, 0); const encoded = canonicalize(value); demand(typeof encoded === "string", "TRUST_CANONICAL");
  demand(Buffer.byteLength(encoded) <= CONTROL_LIMIT, "TRUST_CONTROL_LIMIT"); return encoded;
}
export function parseCanonical(bytes: Uint8Array): unknown {
  demand(bytes.byteLength <= CONTROL_LIMIT, "TRUST_CONTROL_LIMIT");
  try { const encoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes), value: unknown = JSON.parse(encoded); demand(canonical(value) === encoded, "TRUST_CANONICAL"); return value; }
  catch (error) { if (error instanceof ProtocolFault) throw error; throw new ProtocolFault("TRUST_JSON"); }
}
export interface Envelope { readonly payloadType: string; readonly payload: string; readonly signatures: readonly { readonly keyid: string; readonly sig: string }[]; }
export type ProofKind = "device" | "release" | "grant" | "revocation" | "status" | "read-request" | "query-response" | "peer";
const media = (kind: ProofKind) => `application/vnd.soverain.trust.${kind}.v1+json`;
const pae = (kind: ProofKind, bytes: Uint8Array): Buffer => Buffer.concat([Buffer.from(`DSSEv1 ${Buffer.byteLength(media(kind))} ${media(kind)} ${bytes.byteLength} `), bytes]);
export function keyId(publicKey: string): string {
  const key = createPublicKey({ key: unb64(publicKey, 256), format: "der", type: "spki" });
  demand(key.asymmetricKeyType === "ed25519", "TRUST_KEY_ALGORITHM");
  demand(b64(key.export({ format: "der", type: "spki" })) === publicKey, "TRUST_KEY_ENCODING");
  return `h-${hash(unb64(publicKey))}`;
}
export function signEnvelope(kind: ProofKind, body: unknown, publicKey: string, privateKey: string): Envelope {
  const key = createPrivateKey({ key: unb64(privateKey, 256), format: "der", type: "pkcs8" });
  demand(b64(createPublicKey(key).export({ format: "der", type: "spki" })) === publicKey, "TRUST_KEY_PAIR");
  const payload = Buffer.from(canonical(body));
  return { payloadType: media(kind), payload: b64(payload), signatures: [{ keyid: keyId(publicKey), sig: b64(sign(null, pae(kind, payload), key)) }] };
}
export function verifyEnvelope(kind: ProofKind, input: unknown, publicKey: string): unknown {
  const row = record(input, ["payloadType", "payload", "signatures"]), signatures = list(row.signatures, 1);
  demand(row.payloadType === media(kind) && signatures.length === 1, "TRUST_PROOF_TYPE");
  const signature = record(signatures[0], ["keyid", "sig"]), payload = unb64(row.payload);
  demand(signature.keyid === keyId(publicKey) && verify(null, pae(kind, payload), createPublicKey({ key: unb64(publicKey), format: "der", type: "spki" }), unb64(signature.sig, 64)), "TRUST_SIGNATURE");
  return parseCanonical(payload);
}
