import { randomUUID } from "node:crypto";
import { type MeshOperation } from "@soverain/harkness-core";
import { parseResourceIdentity, resourceKey, type ResourceIdentity } from "./address.js";
import { projectDocument, contentDigest, OWNER_DISCLOSURE, parseDisclosurePolicy, type DisclosurePolicy, type DocumentProjection } from "./projection.js";
import { signMessage, verifyMessage, publicHouse, type SigningIdentity, type SignedEnvelope } from "./identity.js";
import { canonicalJson, freeze, houseId, identifier, instant, object, sha256Digest, uniqueStrings, TrustError } from "./validation.js";

export interface GrantTerms { readonly id: string; readonly issuer: string; readonly recipient: string; readonly mode: "hosted" | "owner-query"; readonly resource: ResourceIdentity; readonly edition: string; readonly parent: string | null; readonly expiresAt: string; readonly operations: readonly MeshOperation[]; readonly remainingDepth: number; readonly narrowing: DisclosurePolicy; }
export interface Entrustment { readonly schema: "trust-entrustment@1"; readonly envelope: SignedEnvelope; readonly projection: DocumentProjection | null; readonly approval: SignedEnvelope | null; }
export interface VerifiedGrant { readonly digest: string; readonly terms: GrantTerms; readonly projection: DocumentProjection; readonly chain: readonly string[]; }
export interface GrantVerification { readonly now: string; readonly publicKey: (house: string) => string | null; readonly revoked: (digest: string) => boolean; readonly parent: (digest: string) => Entrustment | null; readonly ownerProjection?: (digest: string) => DocumentProjection | null; }
const allowedOps = ["mesh.read", "mesh.query", "mesh.entrust", "mesh.publish"] as const;

function parseTerms(value: unknown): GrantTerms {
  const row = object(value, ["id", "issuer", "recipient", "mode", "resource", "edition", "parent", "expiresAt", "operations", "remainingDepth", "narrowing"]);
  if (row.mode !== "hosted" && row.mode !== "owner-query") throw new TrustError("TRUST_GRANT_MODE_INVALID");
  const operations = uniqueStrings(row.operations, value => { if (!(allowedOps as readonly unknown[]).includes(value)) throw new TrustError("TRUST_GRANT_OPERATION_INVALID"); return value as string; });
  if (!operations.includes("mesh.read") || !Number.isSafeInteger(row.remainingDepth) || Number(row.remainingDepth) < 0 || Number(row.remainingDepth) > 16) throw new TrustError("TRUST_GRANT_CEILING_INVALID");
  if (Number(row.remainingDepth) > 0 && !operations.includes("mesh.entrust")) throw new TrustError("TRUST_GRANT_DELEGATION_INVALID");
  return freeze({ id: identifier(row.id), issuer: houseId(row.issuer), recipient: houseId(row.recipient), mode: row.mode, resource: parseResourceIdentity(row.resource), edition: sha256Digest(row.edition), parent: row.parent === null ? null : sha256Digest(row.parent), expiresAt: instant(row.expiresAt), operations: operations as readonly MeshOperation[], remainingDepth: Number(row.remainingDepth), narrowing: parseDisclosurePolicy(row.narrowing) });
}
export function entrustmentDigest(grant: Entrustment): string { return contentDigest(canonicalJson(grant.envelope)); }

export interface GrantMetadata { readonly digest: string; readonly terms: GrantTerms; readonly chain: readonly string[]; }

/** {<Ancestor proofs contain signatures and ceilings, never ancestor source. A parent issuer signs the exact narrowed edition after checking it locally; this approval permits verification without disclosing broader parent knowledge. Creating an onward grant therefore requires the parent issuer to be reachable. ^decision ^private-delegation-proof>} */
export function inspectEntrustment(grant: Entrustment, context: GrantVerification, seen = new Set<string>()): GrantMetadata {
  if (grant.schema !== "trust-entrustment@1") throw new TrustError("TRUST_GRANT_SCHEMA_INVALID");
  const digest = entrustmentDigest(grant);
  if (seen.size > 16 || seen.has(digest) || context.revoked(digest)) throw new TrustError("TRUST_GRANT_REVOKED_OR_CYCLIC");
  seen.add(digest);
  const encoded = JSON.parse(Buffer.from(grant.envelope.payload, "base64").toString("utf8"));
  const hintedIssuer = houseId(encoded.issuer), hintedRecipient = houseId(encoded.audience);
  const key = context.publicKey(hintedIssuer);
  if (!key || publicHouse(key) !== hintedIssuer) throw new TrustError("TRUST_GRANT_KEY_UNKNOWN");
  const message = verifyMessage(grant.envelope, key, hintedRecipient, context.now);
  if (message.kind !== "entrust") throw new TrustError("TRUST_GRANT_MESSAGE_INVALID");
  const terms = parseTerms(message.body);
  if (terms.issuer !== message.issuer || terms.recipient !== message.audience || terms.expiresAt !== message.expiresAt) throw new TrustError("TRUST_GRANT_BINDING_INVALID");
  let chain: string[] = [];
  if (terms.parent) {
    const parentEnvelope = context.parent(terms.parent);
    if (!parentEnvelope) throw new TrustError("TRUST_GRANT_PARENT_UNAVAILABLE");
    const parent = inspectEntrustment(parentEnvelope, context, seen);
    if (parent.digest !== terms.parent || terms.issuer !== parent.terms.recipient || resourceKey(terms.resource) !== resourceKey(parent.terms.resource) || terms.mode !== parent.terms.mode || !parent.terms.operations.includes("mesh.entrust") || terms.remainingDepth >= parent.terms.remainingDepth || Date.parse(terms.expiresAt) > Date.parse(parent.terms.expiresAt) || terms.operations.some(operation => !parent.terms.operations.includes(operation))) throw new TrustError("TRUST_GRANT_WIDENING");
    if (grant.approval) {
      const key = context.publicKey(parent.terms.issuer);
      if (!key) throw new TrustError("TRUST_GRANT_KEY_UNKNOWN");
      const approval = verifyMessage(grant.approval, key, terms.recipient, context.now);
      if (approval.kind !== "delegation-approval" || approval.expiresAt !== terms.expiresAt || canonicalJson(approval.body) !== canonicalJson({ child: digest, parent: parent.digest, edition: terms.edition })) throw new TrustError("TRUST_DELEGATION_APPROVAL_INVALID");
    } else if (!parentEnvelope.projection && !context.ownerProjection?.(parent.digest)) throw new TrustError("TRUST_DELEGATION_APPROVAL_REQUIRED");
    chain = [...parent.chain];
  } else if (terms.resource.houseId !== terms.issuer) throw new TrustError("TRUST_GRANT_OWNER_INVALID");
  return freeze({ digest, terms, chain: [...chain, digest] });
}

/** {<Signatures and URL membership are inert. Local byte validation checks a disclosed edition against its signed digest, and checks source narrowing wherever the parent source is locally available. The Harkness broker remains the only release transition. ^invariant ^nested-entrustment>} */
export function verifyEntrustment(grant: Entrustment, context: GrantVerification): VerifiedGrant {
  const metadata = inspectEntrustment(grant, context), { digest, terms } = metadata;
  if ((terms.mode === "hosted") !== (grant.projection !== null)) throw new TrustError("TRUST_GRANT_CUSTODY_INVALID");
  const supplied = grant.projection ?? context.ownerProjection?.(digest);
  if (!supplied) throw new TrustError("TRUST_OWNER_UNAVAILABLE");
  const projection = projectDocument(supplied.source, terms.resource, [OWNER_DISCLOSURE]);
  if (projection.edition !== terms.edition || canonicalJson(projection) !== canonicalJson(supplied)) throw new TrustError("TRUST_GRANT_PROJECTION_INVALID");
  if (terms.parent) {
    const parentGrant = context.parent(terms.parent)!;
    const parentSource = parentGrant.projection ?? context.ownerProjection?.(terms.parent);
    if (parentSource) {
      const parent = inspectEntrustment(parentGrant, context);
      const canonicalParent = projectDocument(parentSource.source, terms.resource, [OWNER_DISCLOSURE]);
      if (canonicalParent.edition !== parent.terms.edition) throw new TrustError("TRUST_GRANT_PROJECTION_INVALID");
      const narrowed = projectDocument(parentSource.source, terms.resource, [terms.narrowing]);
      if (canonicalJson(narrowed) !== canonicalJson(projection)) throw new TrustError("TRUST_GRANT_DISCLOSURE_WIDENING");
    }
  }
  return freeze({ ...metadata, projection });
}

export function approveDelegation(identity: SigningIdentity, grant: Entrustment, context: GrantVerification): { readonly grant: Entrustment; readonly projection: DocumentProjection } {
  const metadata = inspectEntrustment(grant, context);
  if (!metadata.terms.parent) throw new TrustError("TRUST_GRANT_PARENT_REQUIRED");
  const parentGrant = context.parent(metadata.terms.parent)!;
  const parent = verifyEntrustment(parentGrant, context);
  if (parent.terms.issuer !== identity.house || parent.terms.recipient !== metadata.terms.issuer) throw new TrustError("TRUST_APPROVAL_ISSUER_INVALID");
  const projection = projectDocument(parent.projection.source, metadata.terms.resource, [metadata.terms.narrowing]);
  if (projection.edition !== metadata.terms.edition) throw new TrustError("TRUST_GRANT_DISCLOSURE_WIDENING");
  verifyEntrustment(grant, { ...context, ownerProjection: digest => digest === metadata.digest ? projection : context.ownerProjection?.(digest) ?? null });
  const approval = signMessage(identity, { audience: metadata.terms.recipient, issuedAt: context.now, expiresAt: metadata.terms.expiresAt, kind: "delegation-approval", body: { child: metadata.digest, parent: parent.digest, edition: metadata.terms.edition } });
  return freeze({ grant: { ...grant, approval }, projection });
}

export function exportGrantProof(grant: Entrustment): Entrustment { return freeze({ schema: grant.schema, envelope: grant.envelope, approval: grant.approval, projection: null }); }

export interface CreateEntrustment { readonly recipient: string; readonly mode: "hosted" | "owner-query"; readonly resource: ResourceIdentity; readonly source: string; readonly disclosure: DisclosurePolicy; readonly now: string; readonly expiresAt: string; readonly operations: readonly MeshOperation[]; readonly remainingDepth: number; readonly parent?: VerifiedGrant; }
export function createEntrustment(identity: SigningIdentity, input: CreateEntrustment): Entrustment {
  const parent = input.parent;
  if (parent && (parent.terms.recipient !== identity.house || parent.projection.source !== input.source || resourceKey(parent.terms.resource) !== resourceKey(input.resource))) throw new TrustError("TRUST_GRANT_PARENT_INVALID");
  if (!parent && input.resource.houseId !== identity.house) throw new TrustError("TRUST_GRANT_OWNER_INVALID");
  const projection = projectDocument(input.source, input.resource, [input.disclosure]);
  const terms = parseTerms({ id: randomUUID(), issuer: identity.house, recipient: input.recipient, mode: input.mode, resource: input.resource, edition: projection.edition, parent: parent?.digest ?? null, expiresAt: input.expiresAt, operations: input.operations, remainingDepth: input.remainingDepth, narrowing: parent ? input.disclosure : OWNER_DISCLOSURE });
  if (parent && (terms.mode !== parent.terms.mode || !parent.terms.operations.includes("mesh.entrust") || terms.remainingDepth >= parent.terms.remainingDepth || Date.parse(terms.expiresAt) > Date.parse(parent.terms.expiresAt) || terms.operations.some(operation => !parent.terms.operations.includes(operation)))) throw new TrustError("TRUST_GRANT_WIDENING");
  if (Date.parse(instant(input.now)) >= Date.parse(terms.expiresAt)) throw new TrustError("TRUST_GRANT_EXPIRED");
  return freeze({ schema: "trust-entrustment@1", envelope: signMessage(identity, { audience: terms.recipient, issuedAt: input.now, expiresAt: terms.expiresAt, kind: "entrust", body: terms }), projection: terms.mode === "hosted" ? projection : null, approval: null });
}
