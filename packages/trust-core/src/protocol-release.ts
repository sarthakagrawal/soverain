import { randomUUID } from "node:crypto";
import { canonical, demand, digest, hash, house, identifier, list, natural, record, text, timestamp, unique } from "./protocol-codec.js";
import { authorizeSigner, deviceSign, deviceVerify, type DeviceProof, type DeviceSigner, type VerificationContext } from "./protocol-identity.js";

export interface ReleaseFile { readonly id: string; readonly name: string; readonly mediaType: string; readonly digest: string; readonly size: number; }
export interface ProtectedOccurrence { readonly rag: string; readonly start: number; readonly end: number; readonly sequenceDigest: string; readonly definitionDigest: string; readonly file: string; }
export interface RenownClaims { readonly profile: "renown/1.1"; readonly source: string; readonly definitions: readonly { readonly digest: string; readonly source: string }[]; readonly protected: readonly ProtectedOccurrence[]; }
export interface ReleaseManifest { readonly schema: "trust-release@1"; readonly subject: string; readonly issuer: string; readonly application: string; readonly createdAt: string; readonly predecessor: string | null; readonly files: readonly ReleaseFile[]; readonly claims: RenownClaims | null; }
export interface SignedRelease { readonly schema: "trust-signed-release@1"; readonly manifest: ReleaseManifest; readonly proof: DeviceProof; }
export interface ReleaseVerification { readonly release: string; readonly issuer: string; readonly identity: "pinned" | "self-certified"; readonly signature: "verified"; readonly content: "not-checked" | "verified"; readonly semantics: "none" | "unverified" | "verified"; readonly keyStatus: "revoked" | "expired" | "not-yet-valid" | "known-as-of" | "unknown"; readonly statusAsOf: string | null; }
export type ClaimsVerifier = (claims: RenownClaims, files: readonly ReleaseFile[]) => void | boolean;

function parseClaims(value: unknown, files: readonly ReleaseFile[]): RenownClaims | null {
  if (value === null) return null;
  const row = record(value, ["profile", "source", "definitions", "protected"]);
  demand(row.profile === "renown/1.1", "TRUST_CLAIMS_PROFILE");
  const source = text(row.source, 131072), bytes = Buffer.byteLength(source);
  const definitions = list(row.definitions, 128).map(value => { const row = record(value, ["digest", "source"]); const source = text(row.source, 8192); demand(hash(source) === digest(row.digest), "TRUST_DEFINITION_DIGEST"); return { digest: digest(row.digest), source }; });
  unique(definitions.map(value => value.digest));
  const occurrences = list(row.protected, 1024).map(value => {
    const row = record(value, ["rag", "start", "end", "sequenceDigest", "definitionDigest", "file"]);
    const item = { rag: identifier(row.rag), start: natural(row.start, bytes), end: natural(row.end, bytes), sequenceDigest: digest(row.sequenceDigest), definitionDigest: digest(row.definitionDigest), file: identifier(row.file) };
    demand(item.start < item.end && definitions.some(value => value.digest === item.definitionDigest) && files.some(value => value.id === item.file), "TRUST_CLAIM_BINDING"); return item;
  });
  unique(occurrences.map(item => `${item.start}:${item.end}:${item.file}`));
  return { profile: "renown/1.1", source, definitions, protected: occurrences };
}
export function parseManifest(value: unknown): ReleaseManifest {
  const row = record(value, ["schema", "subject", "issuer", "application", "createdAt", "predecessor", "files", "claims"]);
  demand(row.schema === "trust-release@1", "TRUST_SCHEMA");
  const files = list(row.files, 1024).map(value => {
    const row = record(value, ["id", "name", "mediaType", "digest", "size"]), name = text(row.name, 255), mediaType = text(row.mediaType, 255);
    demand(name.length > 0 && !/[\\/\r\n]/u.test(name) && name !== "." && name !== ".." && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(mediaType), "TRUST_FILE_METADATA");
    return { id: identifier(row.id), name, mediaType, digest: digest(row.digest), size: natural(row.size) };
  });
  demand(files.length > 0, "TRUST_RELEASE_EMPTY"); unique(files.map(file => file.id));
  return { schema: "trust-release@1", subject: identifier(row.subject), issuer: house(row.issuer), application: identifier(row.application), createdAt: timestamp(row.createdAt), predecessor: row.predecessor === null ? null : digest(row.predecessor), files, claims: parseClaims(row.claims, files) };
}
export function releaseId(release: SignedRelease): string { return hash(canonical(parseManifest(release.manifest))); }
/** {<The release proof authenticates the exact manifest, file digests, source claims, occurrence scopes, and pinned definitions. It never grants access. Actual file bytes must be checked separately before content is reported verified. ^contract ^release-proof ^protected-rag>} */
export function createRelease(signer: DeviceSigner, files: readonly ReleaseFile[], options: { readonly now: string; readonly subject?: string; readonly predecessor?: string | null; readonly claims?: RenownClaims | null }): SignedRelease {
  const cert = authorizeSigner(signer, "release", options.now);
  const manifest = parseManifest({ schema: "trust-release@1", subject: options.subject ?? randomUUID(), issuer: cert.issuer, application: cert.application, createdAt: options.now, predecessor: options.predecessor ?? null, files, claims: options.claims ?? null });
  return { schema: "trust-signed-release@1", manifest, proof: deviceSign(signer, "release", manifest, options.now) };
}
export function verifyRelease(input: unknown, context: VerificationContext, claimsVerifier?: ClaimsVerifier): { artifact: SignedRelease; verification: ReleaseVerification } {
  const row = record(input, ["schema", "manifest", "proof"]); demand(row.schema === "trust-signed-release@1", "TRUST_SCHEMA");
  const manifest = parseManifest(row.manifest), verified = deviceVerify("release", row.proof, { ...context, expectedIssuer: manifest.issuer });
  demand(!context.expectedIssuer || context.expectedIssuer === manifest.issuer, "TRUST_ISSUER");
  demand(canonical(verified.body) === canonical(manifest) && manifest.issuer === verified.certificate.issuer && manifest.application === verified.certificate.application, "TRUST_RELEASE_BINDING");
  demand(manifest.createdAt >= verified.certificate.issuedAt && manifest.createdAt < verified.certificate.expiresAt && manifest.createdAt <= context.now, "TRUST_RELEASE_TIME");
  const semanticsVerified = manifest.claims && claimsVerifier ? claimsVerifier(manifest.claims, manifest.files) !== false : false;
  const artifact: SignedRelease = { schema: "trust-signed-release@1", manifest, proof: row.proof as DeviceProof };
  return { artifact, verification: { release: releaseId(artifact), issuer: manifest.issuer, identity: verified.identity, signature: "verified", content: "not-checked", semantics: !manifest.claims ? "none" : semanticsVerified ? "verified" : "unverified", keyStatus: verified.keyStatus, statusAsOf: verified.statusAsOf } };
}

export type GrantOperation = "read" | "delegate" | "publish";
export interface AccessGrant { readonly schema: "trust-access@1"; readonly nonce: string; readonly issuer: string; readonly recipient: string; readonly release: string; readonly mode: "snapshot" | "owner-query"; readonly issuedAt: string; readonly expiresAt: string; readonly parent: string | null; readonly remainingDepth: number; readonly operations: readonly GrantOperation[]; }
export interface SignedGrant { readonly schema: "trust-signed-access@1"; readonly terms: AccessGrant; readonly proof: DeviceProof; }
export interface GrantContext extends VerificationContext { readonly recipient: string; readonly release: SignedRelease; readonly parents?: ReadonlyMap<string, SignedGrant>; readonly revoked?: ReadonlySet<string>; }
export function parseGrant(value: unknown): AccessGrant {
  const row = record(value, ["schema", "nonce", "issuer", "recipient", "release", "mode", "issuedAt", "expiresAt", "parent", "remainingDepth", "operations"]);
  demand(row.schema === "trust-access@1" && ["snapshot", "owner-query"].includes(String(row.mode)), "TRUST_SCHEMA");
  const operations = list(row.operations, 3).map(value => text(value)); unique(operations);
  demand(operations.includes("read") && operations.every(op => ["read", "delegate", "publish"].includes(op)), "TRUST_GRANT_OPERATIONS");
  const issuedAt = timestamp(row.issuedAt), expiresAt = timestamp(row.expiresAt); demand(issuedAt < expiresAt, "TRUST_GRANT_EXPIRY");
  const remainingDepth = natural(row.remainingDepth, 16); demand(remainingDepth === 0 || operations.includes("delegate"), "TRUST_GRANT_DEPTH");
  return { schema: "trust-access@1", nonce: identifier(row.nonce), issuer: house(row.issuer), recipient: house(row.recipient), release: digest(row.release), mode: row.mode as AccessGrant["mode"], issuedAt, expiresAt, parent: row.parent === null ? null : digest(row.parent), remainingDepth, operations: operations as GrantOperation[] };
}
export function grantId(grant: SignedGrant): string { return hash(canonical(parseGrant(grant.terms))); }
export function createGrant(signer: DeviceSigner, release: SignedRelease, recipient: string, options: { readonly now: string; readonly expiresAt: string; readonly mode?: AccessGrant["mode"]; readonly parent?: SignedGrant; readonly remainingDepth?: number; readonly operations?: readonly GrantOperation[] }): SignedGrant {
  const cert = authorizeSigner(signer, "grant", options.now), parent = options.parent;
  demand(parent ? parent.terms.recipient === cert.issuer : release.manifest.issuer === cert.issuer, "TRUST_GRANT_OWNER");
  const terms = parseGrant({ schema: "trust-access@1", nonce: randomUUID(), issuer: cert.issuer, recipient, release: releaseId(release), mode: options.mode ?? parent?.terms.mode ?? "snapshot", issuedAt: options.now, expiresAt: options.expiresAt, parent: parent ? grantId(parent) : null, remainingDepth: options.remainingDepth ?? 0, operations: options.operations ?? ["read"] });
  demand(terms.expiresAt <= cert.expiresAt, "TRUST_GRANT_CERTIFICATE_EXPIRY");
  if (parent) narrowing(terms, parent.terms);
  return { schema: "trust-signed-access@1", terms, proof: deviceSign(signer, "grant", terms, options.now) };
}
function narrowing(child: AccessGrant, parent: AccessGrant): void {
  demand(child.issuer === parent.recipient && child.release === parent.release && child.mode === parent.mode && parent.operations.includes("delegate") && child.remainingDepth < parent.remainingDepth && child.expiresAt <= parent.expiresAt && child.issuedAt >= parent.issuedAt && child.operations.every(op => parent.operations.includes(op)), "TRUST_GRANT_WIDENING");
}
export function verifyGrant(input: unknown, context: GrantContext, seen = new Set<string>()): SignedGrant {
  const row = record(input, ["schema", "terms", "proof"]); demand(row.schema === "trust-signed-access@1", "TRUST_SCHEMA");
  const terms = parseGrant(row.terms), verified = deviceVerify("grant", row.proof, { ...context, expectedIssuer: terms.issuer });
  demand(verified.identity === "pinned", "TRUST_GRANT_UNPINNED");
  demand(!["revoked", "expired", "not-yet-valid"].includes(verified.keyStatus), "TRUST_GRANT_DEVICE_UNAVAILABLE");
  demand(canonical(verified.body) === canonical(terms) && terms.issuedAt >= verified.certificate.issuedAt && terms.expiresAt <= verified.certificate.expiresAt, "TRUST_GRANT_BINDING");
  demand(terms.recipient === context.recipient && terms.release === releaseId(context.release), "TRUST_GRANT_AUDIENCE");
  demand(terms.issuedAt <= context.now && context.now < terms.expiresAt, "TRUST_GRANT_EXPIRED");
  const grant: SignedGrant = { schema: "trust-signed-access@1", terms, proof: row.proof as DeviceProof }, id = grantId(grant);
  demand(seen.size < 17 && !seen.has(id) && !context.revoked?.has(id), "TRUST_GRANT_REVOKED_OR_CYCLIC"); seen.add(id);
  if (terms.parent) { const parent = context.parents?.get(terms.parent); demand(parent && grantId(parent) === terms.parent, "TRUST_GRANT_PARENT"); verifyGrant(parent, { ...context, recipient: terms.issuer }, seen); narrowing(terms, parent.terms); }
  else demand(terms.issuer === context.release.manifest.issuer, "TRUST_GRANT_OWNER");
  return grant;
}
export interface Revocation { readonly schema: "trust-revocation@1"; readonly grant: string; readonly issuer: string; readonly issuedAt: string; }
export function revokeGrant(signer: DeviceSigner, grant: SignedGrant, now: string): DeviceProof {
  const cert = authorizeSigner(signer, "revoke", now); demand(cert.issuer === grant.terms.issuer, "TRUST_REVOKE_ISSUER");
  return deviceSign(signer, "revocation", { schema: "trust-revocation@1", grant: grantId(grant), issuer: cert.issuer, issuedAt: timestamp(now) }, now);
}
export function verifyRevocation(input: unknown, grant: SignedGrant, context: VerificationContext): Revocation {
  const verified = deviceVerify("revocation", input, { ...context, expectedIssuer: grant.terms.issuer });
  const row = record(verified.body, ["schema", "grant", "issuer", "issuedAt"]);
  demand(row.schema === "trust-revocation@1" && row.grant === grantId(grant) && row.issuer === grant.terms.issuer && verified.identity === "pinned" && verified.keyStatus !== "revoked", "TRUST_REVOCATION");
  const issuedAt = timestamp(row.issuedAt); demand(issuedAt <= context.now && issuedAt >= verified.certificate.issuedAt && issuedAt < verified.certificate.expiresAt, "TRUST_REVOCATION_TIME");
  return { schema: "trust-revocation@1", grant: digest(row.grant), issuer: house(row.issuer), issuedAt };
}
