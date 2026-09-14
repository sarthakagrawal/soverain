import { generateKeyPairSync, createPublicKey, createPrivateKey, sign, verify, randomBytes, scryptSync, createCipheriv, createDecipheriv, type KeyObject } from "node:crypto";
import { contentDigest } from "./projection.js";
import { canonicalJson, freeze, houseId, identifier, instant, object, text, TrustError } from "./validation.js";

export interface SigningIdentity { readonly house: string; readonly publicKey: string; readonly privateKey: KeyObject; }
export interface SignedEnvelope { readonly payloadType: "application/vnd.trust+json"; readonly payload: string; readonly signatures: readonly { readonly keyid: string; readonly sig: string }[]; }
export interface SignedMessage { readonly schema: "trust-message@1"; readonly issuer: string; readonly audience: string; readonly nonce: string; readonly issuedAt: string; readonly expiresAt: string; readonly kind: string; readonly body: unknown; }
export interface ReplayLedger { consume(issuer: string, nonce: string, expiresAt: string): boolean; }

const TYPE = "application/vnd.trust+json" as const;
const b64 = (value: Uint8Array) => Buffer.from(value).toString("base64");
function bytes(value: unknown): Buffer {
  const encoded = text(value, 16_000_000);
  const decoded = Buffer.from(encoded, "base64");
  if (decoded.toString("base64") !== encoded) throw new TrustError("TRUST_BASE64_INVALID");
  return decoded;
}
function pae(payload: Uint8Array): Buffer { return Buffer.concat([Buffer.from(`DSSEv1 ${Buffer.byteLength(TYPE)} ${TYPE} ${payload.byteLength} `), payload]); }
export function publicHouse(publicKey: string): string {
  const key = createPublicKey({ key: bytes(publicKey), format: "der", type: "spki" });
  if (key.asymmetricKeyType !== "ed25519") throw new TrustError("TRUST_KEY_TYPE_INVALID");
  return `h-${contentDigest(key.export({ format: "der", type: "spki" }))}`;
}
export function createIdentity(): SigningIdentity {
  const keys = generateKeyPairSync("ed25519");
  const publicKey = b64(keys.publicKey.export({ format: "der", type: "spki" }));
  return Object.freeze({ house: publicHouse(publicKey), publicKey, privateKey: keys.privateKey });
}
export function signMessage(identity: SigningIdentity, input: Omit<SignedMessage, "schema" | "issuer" | "nonce">): SignedEnvelope {
  const message = parseMessage({ ...input, schema: "trust-message@1", issuer: identity.house, nonce: randomBytes(24).toString("hex") });
  const payload = Buffer.from(canonicalJson(message));
  if (payload.length > 8_000_000) throw new TrustError("TRUST_MESSAGE_TOO_LARGE");
  return freeze({ payloadType: TYPE, payload: b64(payload), signatures: [{ keyid: identity.house, sig: b64(sign(null, pae(payload), identity.privateKey)) }] });
}
function parseMessage(value: unknown): SignedMessage {
  const row = object(value, ["schema", "issuer", "audience", "nonce", "issuedAt", "expiresAt", "kind", "body"]);
  if (row.schema !== "trust-message@1") throw new TrustError("TRUST_MESSAGE_SCHEMA_INVALID");
  const issuedAt = instant(row.issuedAt), expiresAt = instant(row.expiresAt);
  if (Date.parse(expiresAt) <= Date.parse(issuedAt)) throw new TrustError("TRUST_EXPIRY_INVALID");
  return freeze({ schema: "trust-message@1", issuer: houseId(row.issuer), audience: houseId(row.audience), nonce: identifier(row.nonce), issuedAt, expiresAt, kind: identifier(row.kind), body: row.body });
}
/** {<Verify DSSE against an independently pinned key, then validate the intended audience, time and replay ledger. The unauthenticated keyid never selects authority. A verified message is still inert data. ^invariant ^message-verification>} */
export function verifyMessage(envelope: unknown, publicKey: string, audience: string, now: string, replay?: ReplayLedger): SignedMessage {
  const row = object(envelope, ["payloadType", "payload", "signatures"]);
  if (row.payloadType !== TYPE || !Array.isArray(row.signatures) || row.signatures.length !== 1) throw new TrustError("TRUST_SIGNATURE_INVALID");
  const signature = object(row.signatures[0], ["keyid", "sig"]);
  const issuer = publicHouse(publicKey), payload = bytes(row.payload);
  if (payload.byteLength > 8_000_000 || signature.keyid !== issuer || !verify(null, pae(payload), createPublicKey({ key: bytes(publicKey), type: "spki", format: "der" }), bytes(signature.sig))) throw new TrustError("TRUST_SIGNATURE_INVALID");
  const message = parseMessage(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payload)));
  if (message.issuer !== issuer || message.audience !== houseId(audience)) throw new TrustError("TRUST_AUDIENCE_INVALID");
  const time = Date.parse(instant(now));
  if (Date.parse(message.issuedAt) > time || Date.parse(message.expiresAt) <= time) throw new TrustError("TRUST_MESSAGE_EXPIRED");
  if (replay && !replay.consume(issuer, message.nonce, message.expiresAt)) throw new TrustError("TRUST_REPLAY");
  return message;
}
export function exportRecovery(identity: SigningIdentity, password: string): string {
  if (password.length < 16 || password.length > 1024) throw new TrustError("TRUST_RECOVERY_PASSWORD_REQUIRED");
  const salt = randomBytes(16), iv = randomBytes(12), key = scryptSync(password, salt, 32);
  const cipher = createCipheriv("aes-256-gcm", key, iv); cipher.setAAD(Buffer.from(identity.house));
  const sealed = Buffer.concat([cipher.update(identity.privateKey.export({ format: "der", type: "pkcs8" })), cipher.final()]);
  key.fill(0);
  return canonicalJson({ schema: "trust-recovery@1", house: identity.house, salt: b64(salt), iv: b64(iv), body: b64(sealed), tag: b64(cipher.getAuthTag()) });
}
export function recoverIdentity(recovery: string, password: string): SigningIdentity {
  if (recovery.length > 16_384 || password.length < 16 || password.length > 1024) throw new TrustError("TRUST_RECOVERY_INVALID");
  const row = object(JSON.parse(recovery), ["schema", "house", "salt", "iv", "body", "tag"]);
  if (row.schema !== "trust-recovery@1") throw new TrustError("TRUST_RECOVERY_INVALID");
  const salt = bytes(row.salt), iv = bytes(row.iv), body = bytes(row.body), tag = bytes(row.tag);
  if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16 || body.length < 32 || body.length > 1024) throw new TrustError("TRUST_RECOVERY_INVALID");
  const expectedHouse = houseId(row.house), key = scryptSync(password, salt, 32);
  try {
    const cipher = createDecipheriv("aes-256-gcm", key, iv); cipher.setAAD(Buffer.from(expectedHouse)); cipher.setAuthTag(tag);
    const privateKey = createPrivateKey({ key: Buffer.concat([cipher.update(body), cipher.final()]), format: "der", type: "pkcs8" });
    const publicKey = b64(createPublicKey(privateKey).export({ format: "der", type: "spki" }));
    if (publicHouse(publicKey) !== expectedHouse) throw new TrustError("TRUST_RECOVERY_INVALID");
    return Object.freeze({ house: expectedHouse, publicKey, privateKey });
  } finally { key.fill(0); }
}
