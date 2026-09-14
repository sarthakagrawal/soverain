import { groundMeshResources, releaseMeshPayload, scope, type MeshAuditRecord, type MeshResourceAction, type MeshAuthorityGrant, type MeshOperation, type MeshResourceBroker } from "@soverain/harkness-core";
import { contentDigest } from "./projection.js";
import { canonicalJson, TrustError } from "./validation.js";
import { verifyEntrustment, type Entrustment, type GrantVerification } from "./grants.js";
import { resourceKey } from "./address.js";

export interface LocalResourcePermission { readonly resource: string; readonly revision: string; readonly operations: readonly MeshOperation[]; readonly expiresAt: string; readonly grant: Entrustment | null; }
export interface MeshBrokerPolicy { readonly principal: string; readonly permissions: readonly LocalResourcePermission[]; }

/** {<Only the native local host constructs this broker from authenticated session state and local policy. A remote request supplies no principal, clock, sink, policy, or broker implementation. Every release rechecks the current complete delegation chain. ^contract ^local-authority ^application-session>} */
export class LocalMeshBroker implements MeshResourceBroker {
  #revision = 1;
  #policy: MeshBrokerPolicy;
  constructor(readonly domainId: string, policy: MeshBrokerPolicy, private readonly context: () => GrantVerification, private readonly audit: (record: MeshAuditRecord) => void, readonly application = "wholenest") { this.#policy = structuredClone(policy); }
  replacePolicy(policy: MeshBrokerPolicy): void { this.#policy = structuredClone(policy); this.#revision++; }
  #valid(permission: LocalResourcePermission): boolean {
    const context = this.context();
    if (Date.parse(permission.expiresAt) <= Date.parse(context.now)) return false;
    if (!permission.grant) return true;
    try {
      const grant = verifyEntrustment(permission.grant, context);
      return grant.terms.recipient === this.#policy.principal && resourceKey(grant.terms.resource) === permission.resource && permission.operations.every(operation => grant.terms.operations.includes(operation)) && Date.parse(permission.expiresAt) <= Date.parse(grant.terms.expiresAt);
    } catch { return false; }
  }
  ground(request: { definition: string; domainId: string; principal: { principal: string; tool: string } }) {
    if (request.domainId !== this.domainId || request.principal.principal !== this.#policy.principal || request.principal.tool !== this.application) return { ok: false as const, reason: "mesh-local-principal-denied" };
    const permissions = this.#policy.permissions.filter(permission => this.#valid(permission));
    if (!permissions.length) return { ok: false as const, reason: "mesh-local-policy-denied" };
    const chains = permissions.flatMap(permission => permission.grant ? verifyEntrustment(permission.grant, this.context()).chain : []);
    return { ok: true as const, grant: { domainId: this.domainId, principal: request.principal, groundingRevision: String(this.#revision), localPolicyDigest: contentDigest(canonicalJson(this.#policy)), delegationDigests: [...new Set(chains)], expiresAt: permissions.map(permission => permission.expiresAt).sort()[0]!, resources: permissions.map(permission => ({ resource: permission.resource, revision: permission.revision, operations: permission.operations })) } };
  }
  isCurrent(grant: MeshAuthorityGrant): boolean {
    return grant.domainId === this.domainId && grant.principal.principal === this.#policy.principal && grant.principal.tool === this.application && grant.groundingRevision === String(this.#revision) && grant.localPolicyDigest === contentDigest(canonicalJson(this.#policy)) && grant.resources.every(resource => this.#policy.permissions.some(permission => permission.resource === resource.resource && permission.revision === resource.revision && this.#valid(permission)));
  }
  release(grant: MeshAuthorityGrant, action: MeshResourceAction, body: Uint8Array): Uint8Array {
    if (!this.isCurrent(grant) || !grant.resources.some(resource => resource.resource === action.resource && resource.revision === contentDigest(body) && resource.operations.includes(action.operation as MeshOperation))) throw new TrustError("TRUST_RELEASE_REVOKED");
    return new Uint8Array(body);
  }
  authorizeAndRelease(resource: string, operation: MeshOperation, value: unknown): Uint8Array {
    const payload = new TextEncoder().encode(canonicalJson(value)), revision = contentDigest(payload);
    const permission = this.#policy.permissions.find(item => item.resource === resource && item.revision === revision && item.operations.includes(operation));
    if (!permission || !this.#valid(permission)) throw new TrustError("TRUST_DENIED");
    const template = scope({ noun: "mesh-resource", guidance: "{<Release only the locally approved representation. ^contract>}", operations: [operation], resources: { op: "eq", field: "resource", value: resource } });
    const grounded = groundMeshResources(template, this.domainId, this, { principal: { principal: this.#policy.principal, tool: this.application }, clock: { now: () => this.context().now }, sink: { append: this.audit } });
    if (!grounded.ok) throw new TrustError("TRUST_GROUNDING_DENIED", grounded.reason);
    return releaseMeshPayload(grounded.scope, { operation, resource, revision }, payload);
  }
}
