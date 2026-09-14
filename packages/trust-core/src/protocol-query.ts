import { randomUUID } from "node:crypto";
import { canonical, demand, digest, hash, house, identifier, record, timestamp } from "./protocol-codec.js";
import { deviceSign, deviceVerify, type DeviceProof, type DeviceSigner, type VerificationContext } from "./protocol-identity.js";
import { grantId, releaseId, verifyGrant, verifyRelease, type GrantContext, type SignedGrant, type SignedRelease } from "./protocol-release.js";

export interface ReadRequest { readonly schema: "trust-read-request@1"; readonly nonce: string; readonly owner: string; readonly recipient: string; readonly release: string; readonly grant: string; readonly issuedAt: string; readonly expiresAt: string; }
export interface QueryOffer { readonly release: SignedRelease; readonly grant: SignedGrant; readonly parents: readonly SignedGrant[]; }
export interface QueryRequest extends QueryOffer { readonly request: DeviceProof; }
export interface QueryResponse { readonly request: DeviceProof; readonly receipt: DeviceProof; }
export const requestId = (request: DeviceProof): string => hash(canonical(request));
/** {<Each owner query is a recipient-signed, one-minute request for one exact release and grant. The owner persists its nonce before answering and signs the response binding. It is a fresh admission decision, never a promise that a recipient cannot keep delivered plaintext. ^contract ^owner-query ^replay>} */
export function createReadRequest(signer: DeviceSigner, offer: QueryOffer, now: string): DeviceProof {
  demand(offer.grant.terms.mode === "owner-query", "TRUST_QUERY_MODE");
  const issuedAt = timestamp(now), expiresAt = new Date(Math.min(Date.parse(now) + 60_000, Date.parse(offer.grant.terms.expiresAt))).toISOString();
  demand(issuedAt < expiresAt, "TRUST_QUERY_EXPIRED");
  return deviceSign(signer, "read-request", { schema: "trust-read-request@1", nonce: randomUUID(), owner: offer.release.manifest.issuer, recipient: offer.grant.terms.recipient, release: releaseId(offer.release), grant: grantId(offer.grant), issuedAt, expiresAt }, now);
}
export function verifyReadRequest(proof: unknown, offer: QueryOffer, context: VerificationContext & Pick<GrantContext, "revoked">): ReadRequest {
  const release = verifyRelease(offer.release, context).artifact;
  const grant = verifyGrant(offer.grant, { ...context, release, recipient: offer.grant.terms.recipient, parents: new Map(offer.parents.map(parent => [grantId(parent), parent])) });
  const verified = deviceVerify("read-request", proof, { ...context, expectedIssuer: grant.terms.recipient });
  demand(verified.identity === "pinned" && !["expired", "revoked", "not-yet-valid"].includes(verified.keyStatus), "TRUST_QUERY_DEVICE");
  const row = record(verified.body, ["schema", "nonce", "owner", "recipient", "release", "grant", "issuedAt", "expiresAt"]);
  demand(row.schema === "trust-read-request@1" && grant.terms.mode === "owner-query" && row.owner === release.manifest.issuer && row.recipient === grant.terms.recipient && row.release === releaseId(release) && row.grant === grantId(grant), "TRUST_QUERY_BINDING");
  const issuedAt = timestamp(row.issuedAt), expiresAt = timestamp(row.expiresAt);
  demand(issuedAt >= verified.certificate.issuedAt && issuedAt <= context.now && context.now < expiresAt && expiresAt <= verified.certificate.expiresAt && expiresAt <= grant.terms.expiresAt && Date.parse(expiresAt) - Date.parse(issuedAt) <= 60_000, "TRUST_QUERY_EXPIRED");
  return { schema: "trust-read-request@1", nonce: identifier(row.nonce), owner: house(row.owner), recipient: house(row.recipient), release: digest(row.release), grant: digest(row.grant), issuedAt, expiresAt };
}
export function createQueryResponse(signer: DeviceSigner, request: DeviceProof, now: string): QueryResponse {
  return { request, receipt: deviceSign(signer, "query-response", { schema: "trust-query-response@1", request: requestId(request), issuedAt: timestamp(now) }, now) };
}
export function verifyQueryResponse(input: unknown, offer: QueryOffer, context: VerificationContext & Pick<GrantContext, "revoked">, expectedRequest: string): QueryResponse {
  const row = record(input, ["request", "receipt"]), request = row.request as DeviceProof;
  demand(requestId(request) === digest(expectedRequest), "TRUST_QUERY_UNSOLICITED");
  const checked = verifyReadRequest(request, offer, context), verified = deviceVerify("query-response", row.receipt, { ...context, expectedIssuer: checked.owner });
  demand(verified.identity === "pinned" && !["expired", "revoked", "not-yet-valid"].includes(verified.keyStatus), "TRUST_QUERY_OWNER_UNAVAILABLE");
  const receipt = record(verified.body, ["schema", "request", "issuedAt"]), at = timestamp(receipt.issuedAt);
  demand(receipt.schema === "trust-query-response@1" && receipt.request === expectedRequest && at >= checked.issuedAt && at <= context.now && at < checked.expiresAt && at >= verified.certificate.issuedAt, "TRUST_QUERY_RESPONSE");
  return { request, receipt: row.receipt as DeviceProof };
}
