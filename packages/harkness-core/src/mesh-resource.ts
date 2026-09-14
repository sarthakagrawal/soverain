import { createHash } from "node:crypto";
import { compileTemplate } from "./ground.js";
import { containsNeutral, matches } from "./scope.js";
import { HarknessError, UNGROUNDED_SCOPE_ERROR, type Clock, type PrincipalContext, type ScopeTemplate } from "./types.js";

export const MESH_OPERATIONS = ["mesh.read", "mesh.query", "mesh.entrust", "mesh.publish", "mesh.revoke"] as const;
export type MeshOperation = (typeof MESH_OPERATIONS)[number];
export interface MeshResourceAction { readonly operation: string; readonly resource: string; readonly revision: string; }
export interface MeshResourceEntry { readonly resource: string; readonly revision: string; readonly operations: readonly MeshOperation[]; }
export interface MeshAuthorityGrant {
  readonly domainId: string;
  readonly principal: PrincipalContext;
  readonly groundingRevision: string;
  readonly localPolicyDigest: string;
  readonly delegationDigests: readonly string[];
  readonly expiresAt: string;
  readonly resources: readonly MeshResourceEntry[];
}
export interface MeshGroundRequest { readonly definition: string; readonly domainId: string; readonly principal: PrincipalContext; }
export type MeshBrokerOutcome = { readonly ok: true; readonly grant: MeshAuthorityGrant } | { readonly ok: false; readonly reason: string };

/** {<The injected broker authenticates the principal and resource inventory from local state, independently verifies delegated ceilings, and serializes release against revocation. Remote callers cannot supply a broker implementation. ^contract ^authority>} */
export interface MeshResourceBroker {
  ground(request: MeshGroundRequest): MeshBrokerOutcome;
  isCurrent(grant: MeshAuthorityGrant): boolean;
  release(grant: MeshAuthorityGrant, action: MeshResourceAction, body: Uint8Array): Uint8Array;
}
export type MeshDecisionReason = "allow" | "invalid-action" | "unknown-operation" | "unknown-resource" | "stale-resource" | "stale-grounding" | "expired" | "local-policy-denied" | "scope-denied" | "broker-unavailable";
export interface MeshScopeDecision {
  readonly allowed: boolean;
  readonly reason: MeshDecisionReason;
  readonly domainId: string;
  readonly policyDigest: string;
  readonly localPolicyDigest: string;
  readonly groundingRevision: string;
  readonly resourceEnforcement: "broker";
  readonly action: MeshResourceAction;
}
export interface MeshAuditRecord {
  readonly kind: "mesh-grounding" | "mesh-decision" | "mesh-release";
  readonly observedAt: string;
  readonly principal: PrincipalContext;
  readonly domainId: string;
  readonly groundingRevision: string;
  readonly policyDigest: string;
  readonly allowed: boolean;
  readonly reason: string;
  readonly resource: string | null;
  readonly resourceRevision: string | null;
}
export interface MeshAuditSink { append(record: MeshAuditRecord): void; }
export interface MeshGroundOptions { readonly clock: Clock; readonly sink: MeshAuditSink; readonly principal: PrincipalContext; }
export interface GroundedMeshScope {
  readonly manifest: Readonly<MeshAuthorityGrant & { readonly policyDigest: string; readonly resourceEnforcement: "broker" }>;
  allows(action: MeshResourceAction): MeshScopeDecision;
}
export type MeshGroundOutcome = { readonly ok: true; readonly scope: GroundedMeshScope } | { readonly ok: false; readonly reason: string };

const grounded = new WeakMap<GroundedMeshScope, { broker: MeshResourceBroker; grant: MeshAuthorityGrant; options: MeshGroundOptions }>();
const digest = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const validDigest = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const validText = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 8192 && !/[\u0000-\u001f\u007f]/u.test(value);

function validateGrant(value: MeshAuthorityGrant, domainId: string, principal: PrincipalContext, now: number): MeshAuthorityGrant {
  if (!value || value.domainId !== domainId || value.principal?.principal !== principal.principal || value.principal?.tool !== principal.tool || !/^[1-9][0-9]*$/.test(value.groundingRevision) || !validDigest(value.localPolicyDigest) || !Array.isArray(value.delegationDigests) || !value.delegationDigests.every(validDigest) || !Array.isArray(value.resources) || !Number.isFinite(Date.parse(value.expiresAt)) || Date.parse(value.expiresAt) <= now) throw new Error("mesh-broker-grant-invalid");
  const resources = value.resources.map(entry => {
    if (!validText(entry.resource) || !validDigest(entry.revision) || !Array.isArray(entry.operations) || !entry.operations.length || entry.operations.some((operation: unknown) => typeof operation !== "string" || !(MESH_OPERATIONS as readonly string[]).includes(operation)) || new Set(entry.operations).size !== entry.operations.length) throw new Error("mesh-broker-resource-invalid");
    return Object.freeze({ resource: entry.resource, revision: entry.revision, operations: Object.freeze([...entry.operations]) });
  }).sort((a, b) => a.resource < b.resource ? -1 : a.resource > b.resource ? 1 : 0);
  if (new Set(resources.map(entry => entry.resource)).size !== resources.length) throw new Error("mesh-broker-resource-duplicate");
  return Object.freeze({ domainId, principal: Object.freeze({ ...principal }), groundingRevision: value.groundingRevision, localPolicyDigest: value.localPolicyDigest, delegationDigests: Object.freeze([...value.delegationDigests]), expiresAt: value.expiresAt, resources: Object.freeze(resources) });
}

/** {<This additive grounding transition is distinct from template membership. Its public export and canonical contract remain receipt-gated until the candidate is approved. The legacy filesystem ground function is unchanged. ^constraint ^protected-change>} */
export function groundMeshResources(template: ScopeTemplate, domainId: string, broker: MeshResourceBroker, options: MeshGroundOptions): MeshGroundOutcome {
  if (!validText(domainId) || !validText(options.principal.principal) || !validText(options.principal.tool)) return { ok: false, reason: "mesh-principal-required" };
  const observedAt = options.clock.now();
  const now = Date.parse(observedAt);
  if (!Number.isFinite(now)) return { ok: false, reason: "mesh-clock-invalid" };
  let grant: MeshAuthorityGrant;
  let policyDigest: string;
  try {
    if (containsNeutral(template)) return { ok: false, reason: "mesh-neutral-scope" };
    const compiled = compileTemplate(template);
    policyDigest = compiled.digest;
    const outcome = broker.ground({ definition: compiled.canonical, domainId, principal: options.principal });
    if (!outcome.ok) return { ok: false, reason: outcome.reason };
    grant = validateGrant(outcome.grant, domainId, options.principal, now);
    if (!broker.isCurrent(grant)) return { ok: false, reason: "mesh-stale-grounding" };
  } catch (error) { return { ok: false, reason: error instanceof Error ? error.message : "mesh-grounding-failed" }; }
  const resources = new Map(grant.resources.map(entry => [entry.resource, entry]));
  options.sink.append({ kind: "mesh-grounding", observedAt, principal: grant.principal, domainId, groundingRevision: grant.groundingRevision, policyDigest, allowed: true, reason: "grounded", resource: null, resourceRevision: null });
  const scope: GroundedMeshScope = Object.freeze({
    manifest: Object.freeze({ ...grant, policyDigest, resourceEnforcement: "broker" as const }),
    allows(action: MeshResourceAction): MeshScopeDecision {
      let reason: MeshDecisionReason = "allow";
      const time = options.clock.now();
      const safeAction = action && typeof action === "object" ? { operation: action.operation, resource: action.resource, revision: action.revision } : { operation: "", resource: "", revision: "" };
      if (!validText(safeAction.operation) || !validText(safeAction.resource) || !validDigest(safeAction.revision)) reason = "invalid-action";
      else if (!(MESH_OPERATIONS as readonly string[]).includes(safeAction.operation)) reason = "unknown-operation";
      else if (!Number.isFinite(Date.parse(time)) || Date.parse(time) >= Date.parse(grant.expiresAt)) reason = "expired";
      else {
        try {
          if (!broker.isCurrent(grant)) reason = "stale-grounding";
          else {
            const resource = resources.get(safeAction.resource);
            if (!resource) reason = "unknown-resource";
            else if (resource.revision !== safeAction.revision) reason = "stale-resource";
            else if (!(resource.operations as readonly string[]).includes(safeAction.operation)) reason = "local-policy-denied";
            else if (compileTemplate(template).digest !== policyDigest || !matches(template, { operation: safeAction.operation, resource: safeAction.resource })) reason = "scope-denied";
          }
        } catch { reason = "broker-unavailable"; }
      }
      const decision = Object.freeze({ allowed: reason === "allow", reason, domainId, policyDigest, localPolicyDigest: grant.localPolicyDigest, groundingRevision: grant.groundingRevision, resourceEnforcement: "broker" as const, action: Object.freeze(safeAction) });
      options.sink.append({ kind: "mesh-decision", observedAt: time, principal: grant.principal, domainId, groundingRevision: grant.groundingRevision, policyDigest, allowed: decision.allowed, reason, resource: validText(safeAction.resource) ? safeAction.resource : null, resourceRevision: validDigest(safeAction.revision) ? safeAction.revision : null });
      return decision;
    },
  });
  grounded.set(scope, { broker, grant, options });
  return { ok: true, scope };
}

/** {<The broker releases only the exact digest-bound bytes covered by the current grounded resource revision. Fake scope-shaped objects, changed payloads, audit failure, expiration, or revocation cannot release bytes. ^invariant ^release-boundary>} */
export function releaseMeshPayload(scope: GroundedMeshScope, action: MeshResourceAction, payload: Uint8Array): Uint8Array {
  const state = grounded.get(scope);
  if (!state) throw new HarknessError("HK001", UNGROUNDED_SCOPE_ERROR);
  const body = new Uint8Array(payload);
  if (digest(body) !== action.revision) throw new Error("mesh-payload-revision-mismatch");
  const decision = scope.allows(action);
  if (!decision.allowed) throw new Error(`mesh-release-denied:${decision.reason}`);
  state.options.sink.append({ kind: "mesh-release", observedAt: state.options.clock.now(), principal: state.grant.principal, domainId: state.grant.domainId, groundingRevision: state.grant.groundingRevision, policyDigest: scope.manifest.policyDigest, allowed: true, reason: "authorized-release", resource: action.resource, resourceRevision: action.revision });
  const released = state.broker.release(state.grant, action, body);
  if (digest(released) !== action.revision) throw new Error("mesh-broker-release-mismatch");
  return new Uint8Array(released);
}
