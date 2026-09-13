import { generateKeyPairSync, randomBytes, randomUUID, scryptSync, createCipheriv, createDecipheriv } from "node:crypto";
import { b64, canonical, demand, digest, hash, house, identifier, keyId, list, natural, record, signEnvelope, text, timestamp, unb64, verifyEnvelope, type Envelope } from "./protocol-codec.js";

export interface KeyPair { readonly publicKey: string; readonly privateKey: string; }
export interface RootIdentity extends KeyPair { readonly house: string; }
export type DeviceOperation = "release" | "grant" | "revoke" | "peer" | "request";
export interface DeviceCertificate { readonly schema: "trust-device@1"; readonly issuer: string; readonly device: string; readonly application: string; readonly serial: string; readonly generation: number; readonly issuedAt: string; readonly expiresAt: string; readonly operations: readonly DeviceOperation[]; }
export interface DeviceSigner { readonly root: string; readonly certificate: Envelope; readonly keys: KeyPair; }
export interface DeviceProof { readonly root: string; readonly certificate: Envelope; readonly envelope: Envelope; }
export interface VerificationContext { readonly now: string; readonly expectedIssuer?: string; readonly pinnedRoots?: ReadonlyMap<string, string>; readonly status?: RootStatus; readonly statuses?: ReadonlyMap<string, RootStatus>; }
export interface RootStatus { readonly schema: "trust-status@1"; readonly issuer: string; readonly sequence: number; readonly asOf: string; readonly revokedDevices: readonly string[]; }

export function createKeys(): KeyPair {
  const keys = generateKeyPairSync("ed25519");
  return { publicKey: b64(keys.publicKey.export({ type: "spki", format: "der" })), privateKey: b64(keys.privateKey.export({ type: "pkcs8", format: "der" })) };
}
export function createRoot(): RootIdentity { const keys = createKeys(); return { ...keys, house: keyId(keys.publicKey) }; }
export function parseCertificate(value: unknown): DeviceCertificate {
  const row = record(value, ["schema", "issuer", "device", "application", "serial", "generation", "issuedAt", "expiresAt", "operations"]);
  demand(row.schema === "trust-device@1", "TRUST_SCHEMA");
  const issuedAt = timestamp(row.issuedAt), expiresAt = timestamp(row.expiresAt), operations = list(row.operations, 5).map(value => text(value));
  demand(operations.length > 0 && new Set(operations).size === operations.length && operations.every(op => ["release", "grant", "revoke", "peer", "request"].includes(op)) && issuedAt < expiresAt, "TRUST_DEVICE_SCOPE");
  const device = text(row.device, 256); keyId(device);
  return { schema: "trust-device@1", issuer: house(row.issuer), device, application: identifier(row.application), serial: identifier(row.serial), generation: natural(row.generation), issuedAt, expiresAt, operations: operations as DeviceCertificate["operations"] };
}
/** {<Only the offline root ceremony creates a device certificate. A service receives the delegated device and public root, never the root secret. Application identity is part of the root-signed delegation. ^contract ^root-delegation ^application-session>} */
export function delegateDevice(root: RootIdentity, application: string, now: string, expiresAt: string, generation = 1): DeviceSigner {
  const keys = createKeys();
  const body = parseCertificate({ schema: "trust-device@1", issuer: root.house, device: keys.publicKey, application, serial: randomUUID(), generation, issuedAt: now, expiresAt, operations: ["release", "grant", "revoke", "peer", "request"] });
  return { root: root.publicKey, keys, certificate: signEnvelope("device", body, root.publicKey, root.privateKey) };
}
export function certificate(signer: Pick<DeviceSigner, "root" | "certificate">): DeviceCertificate {
  const result = parseCertificate(verifyEnvelope("device", signer.certificate, signer.root));
  demand(result.issuer === keyId(signer.root), "TRUST_ISSUER"); return result;
}
export function authorizeSigner(signer: DeviceSigner, operation: DeviceOperation, now: string, application?: string): DeviceCertificate {
  const cert = certificate(signer); timestamp(now);
  demand(cert.device === signer.keys.publicKey && cert.operations.includes(operation) && cert.issuedAt <= now && now < cert.expiresAt && (!application || cert.application === application), "TRUST_SIGNER_AUTHORITY"); return cert;
}
export function deviceSign(signer: DeviceSigner, kind: "release" | "grant" | "revocation" | "peer" | "read-request" | "query-response", body: unknown, now: string): DeviceProof {
  authorizeSigner(signer, kind === "revocation" ? "revoke" : kind === "read-request" ? "request" : kind === "query-response" ? "release" : kind, now);
  return { root: signer.root, certificate: signer.certificate, envelope: signEnvelope(kind, body, signer.keys.publicKey, signer.keys.privateKey) };
}
export function deviceVerify(kind: "release" | "grant" | "revocation" | "peer" | "read-request" | "query-response", input: unknown, context: VerificationContext): { body: unknown; certificate: DeviceCertificate; identity: "pinned" | "self-certified"; keyStatus: "revoked" | "expired" | "not-yet-valid" | "known-as-of" | "unknown"; statusAsOf: string | null } {
  const row = record(input, ["root", "certificate", "envelope"]), root = text(row.root, 256);
  const cert = certificate({ root, certificate: row.certificate as Envelope }), issuer = keyId(root);
  demand(!context.expectedIssuer || issuer === context.expectedIssuer, "TRUST_ISSUER");
  const pinned = context.pinnedRoots?.get(issuer); demand(!pinned || pinned === root, "TRUST_ROOT_SUBSTITUTION");
  const operation = kind === "revocation" ? "revoke" : kind === "read-request" ? "request" : kind === "query-response" ? "release" : kind;
  demand(cert.operations.includes(operation), "TRUST_DEVICE_SCOPE");
  const now = timestamp(context.now), status = context.statuses?.get(issuer) ?? context.status;
  demand(!status || status.issuer === issuer, "TRUST_STATUS_ISSUER");
  const keyStatus = status?.revokedDevices.includes(cert.serial) ? "revoked" : now < cert.issuedAt ? "not-yet-valid" : now >= cert.expiresAt ? "expired" : status ? "known-as-of" : "unknown";
  return { body: verifyEnvelope(kind, row.envelope, cert.device), certificate: cert, identity: pinned ? "pinned" : "self-certified", keyStatus, statusAsOf: status?.asOf ?? null };
}
export function signRootStatus(root: RootIdentity, sequence: number, asOf: string, revokedDevices: readonly string[]): Envelope {
  return signEnvelope("status", { schema: "trust-status@1", issuer: root.house, sequence: natural(sequence), asOf: timestamp(asOf), revokedDevices: [...new Set(revokedDevices.map(identifier))].sort() }, root.publicKey, root.privateKey);
}
export function verifyRootStatus(envelope: unknown, root: string, previous?: RootStatus): RootStatus {
  const row = record(verifyEnvelope("status", envelope, root), ["schema", "issuer", "sequence", "asOf", "revokedDevices"]);
  demand(row.schema === "trust-status@1" && row.issuer === keyId(root), "TRUST_STATUS_ISSUER");
  const result: RootStatus = { schema: "trust-status@1", issuer: house(row.issuer), sequence: natural(row.sequence), asOf: timestamp(row.asOf), revokedDevices: list(row.revokedDevices).map(identifier) };
  if (previous) demand(result.sequence > previous.sequence && result.asOf >= previous.asOf && previous.revokedDevices.every(id => result.revokedDevices.includes(id)), "TRUST_STATUS_ROLLBACK");
  return result;
}
export function protectSecret(value: unknown, password: string, purpose: string): string {
  demand(password.length >= 16 && password.length <= 1024, "TRUST_PASSWORD_LENGTH");
  const salt = randomBytes(16), iv = randomBytes(12), key = scryptSync(password, salt, 32), cipher = createCipheriv("aes-256-gcm", key, iv);
  try { cipher.setAAD(Buffer.from(purpose)); return canonical({ schema: "trust-secret@1", purpose, salt: b64(salt), iv: b64(iv), body: b64(Buffer.concat([cipher.update(canonical(value)), cipher.final()])), tag: b64(cipher.getAuthTag()) }); }
  finally { key.fill(0); }
}
export function unprotectSecret(encoded: string, password: string, purpose: string): unknown {
  demand(password.length >= 16 && password.length <= 1024 && encoded.length <= 1_048_576, "TRUST_SECRET");
  const row = record(JSON.parse(encoded), ["schema", "purpose", "salt", "iv", "body", "tag"]);
  demand(row.schema === "trust-secret@1" && row.purpose === purpose, "TRUST_SECRET_PURPOSE");
  const salt = unb64(row.salt, 16), iv = unb64(row.iv, 12), tag = unb64(row.tag, 16);
  demand(salt.length === 16 && iv.length === 12 && tag.length === 16, "TRUST_SECRET");
  const key = scryptSync(password, salt, 32);
  try { const decipher = createDecipheriv("aes-256-gcm", key, iv); decipher.setAAD(Buffer.from(purpose)); decipher.setAuthTag(tag); return JSON.parse(Buffer.concat([decipher.update(unb64(row.body)), decipher.final()]).toString("utf8")); }
  finally { key.fill(0); }
}
export function recoveryExport(root: RootIdentity, password: string): string { return protectSecret(root, password, "trust-offline-root@1"); }
export function recoveryImport(encoded: string, password: string): RootIdentity {
  const row = record(unprotectSecret(encoded, password, "trust-offline-root@1"), ["house", "publicKey", "privateKey"]);
  const root = { house: house(row.house), publicKey: text(row.publicKey, 256), privateKey: text(row.privateKey, 256) };
  demand(keyId(root.publicKey) === root.house, "TRUST_ROOT_SUBSTITUTION");
  signEnvelope("status", { challenge: hash("recovery") }, root.publicKey, root.privateKey); return root;
}
