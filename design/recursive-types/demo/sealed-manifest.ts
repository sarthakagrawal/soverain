/**
 * The four-field repair described in design/recursive-types/THE-VISA-BUILT-TWICE.rn
 * section 4 ("The repair, which is a field list").
 *
 * `SealedManifest` wraps harkness-core's `ProtectedManifest` (packages/harkness-core/
 * src/types.ts:137-147) with the four fields `RunManifest` has and it does not
 * (packages/sprint-core/src/manifest.ts:51-66):
 *
 *   1. `universeDigest` — sha256 over a canonical encoding of the `ResourceUniverse`
 *      the manifest was actually grounded against. `ProtectedManifest` never carries
 *      this at all: `BrokerGrant.universe` (ground.ts:95-100) is read, used to compute
 *      the plan, and dropped (`planOf`, ground.ts:485-496 keeps only `grant.plan`).
 *   2. `planDigest` — recomputed LOCALLY from `manifest.plan`'s four real fields,
 *      never accepted from the broker. Contrast `ground.ts:488,494`: `planOf` reads
 *      `raw["planDigest"]` off the broker's own object and substitutes `""` if it is
 *      not a string — the shipped code never verifies this digest against anything.
 *   3. `digest` — sha256 over the timeless projection of 1+2 plus the manifest's own
 *      timeless fields, mirroring `manifestDigest` (manifest.ts:212-214) exactly:
 *      the digest excludes `groundedAt`, the one field that is a clock reading
 *      rather than content (the "digest boundary" law of THE-VISA-BUILT-TWICE.rn
 *      section 3: "a digest must be over what does not change, and the stamp must
 *      hang outside it").
 *   4. `identity` — `` `seal:${digest}` ``, mirroring `runId` (manifest.ts:220).
 *
 * This file changes NOTHING under packages/. `sealedGround` below calls the real,
 * unmodified `ground()` (ground.ts:566-657) and reads the `BrokerGrant` only by
 * spying on the injected `Broker` seam — the one seam `ground()` already exposes
 * for exactly this kind of wrapping. No shipped file is touched.
 */
import { createHash } from "node:crypto";

import { ground } from "@soverain/harkness-core";
import type {
  Broker,
  BrokerGrant,
  BrokerOutcome,
  EnforcementMode,
  GroundOptions,
  GroundOutcome,
  GroundRequest,
  GroundedScope,
  GroundingPlan,
  HkIssue,
  PrincipalContext,
  ProtectedManifest,
  ResourceUniverse,
  ScopeTemplate,
  WorkspaceIdentity,
  WorkspaceRef,
} from "@soverain/harkness-core";

export const SEALED_MANIFEST_SCHEMA = "demo/sealed-manifest@1" as const;

/**
 * Shaped exactly like harkness-core's `HkIssue` (types.ts:188-192) and sprint-core's
 * `SpIssue` (types.ts:88-92) — code/path/message. Numbered independently: these are
 * demo-local diagnostics, not a claim on the real HK or SP code spaces.
 */
export interface SealIssue {
  readonly code: "SL001" | "SL002" | "SL003";
  readonly path: readonly (string | number)[];
  readonly message: string;
}

/** `GroundingPlan`'s four broker-computed fields, minus its self-reported (untrusted) `planDigest`. */
export interface PlanFields {
  readonly decisions: GroundingPlan["decisions"];
  readonly writeSubtrees: GroundingPlan["writeSubtrees"];
  readonly listableDirs: GroundingPlan["listableDirs"];
  readonly deniedSymlinks: GroundingPlan["deniedSymlinks"];
}

/** Mirrors `RunManifestDraft` (manifest.ts:51-60): every timeless field, nothing stamped. */
export interface SealedManifestDraft {
  readonly schema: typeof SEALED_MANIFEST_SCHEMA;
  readonly policyDigest: string;
  readonly workspace: WorkspaceIdentity;
  readonly groundingRevision: string;
  readonly plan: PlanFields;
  /** Field 2 of the repair: recomputed here, never trusted from the broker. */
  readonly planDigest: string;
  /** Field 1 of the repair: the field `ProtectedManifest` lacks entirely. */
  readonly universeDigest: string;
  readonly principal: PrincipalContext;
  readonly enforcement: EnforcementMode;
}

/** Mirrors `RunManifest` (manifest.ts:62-66): draft + digest + identity + the stamp, hung outside. */
export interface SealedManifest extends SealedManifestDraft {
  /** Field 3 of the repair. */
  readonly digest: string;
  /** Field 4 of the repair. */
  readonly identity: string;
  /** The stamp: `manifest.groundedAt`, carried along but excluded from `digest`. */
  readonly groundedAt: string;
}

export type SealOutcome =
  | { readonly ok: true; readonly sealed: SealedManifest }
  | { readonly ok: false; readonly errors: readonly SealIssue[] };

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Sorted keys, `JSON.stringify` escaping, no whitespace. This is the THIRD
 * independent implementation of this exact algorithm found while building this
 * demo — sprint-core's `canonicalJson` (packages/sprint-core/src/types.ts:270-283),
 * harkness-run's private `canonicalJson` in broker.ts:234-243, and again in
 * landlock-subset.ts:386-393 — and this file makes a fourth. The duplication is
 * itself evidence for THE-VISA-BUILT-TWICE.rn section 4's closing claim: a shared
 * type (and the one canonical-encoding helper under it) is the real deliverable,
 * not just this field list.
 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) as string;
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (!isPlainObject(value)) throw new TypeError("canonicalJson accepts plain JSON values only");
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${canonicalJson(held)}`).join(",")}}`;
}

/**
 * Canonicalizes a `ResourceUniverse` for digesting. Sorted defensively by path —
 * a real broker (packages/harkness-run/src/broker.ts:861-862) already sorts before
 * freezing, but a sealer with only the `Broker` interface's contract to go on
 * should not have to trust that every implementation does.
 */
function canonicalUniverse(universe: ResourceUniverse): string {
  const entries = [...universe.entries]
    .map((entry) => ({ path: entry.path, kind: entry.kind }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const deniedSymlinks = [...universe.deniedSymlinks].sort();
  return canonicalJson({ entries, deniedSymlinks });
}

/** The digest `ProtectedManifest` never carries — over the raw resource universe. */
export function universeDigest(universe: ResourceUniverse): string {
  return sha256Hex(canonicalUniverse(universe));
}

function planFields(plan: GroundingPlan): PlanFields {
  return {
    decisions: [...plan.decisions].map((decision) => ({ ...decision })),
    writeSubtrees: [...plan.writeSubtrees],
    listableDirs: [...plan.listableDirs],
    deniedSymlinks: [...plan.deniedSymlinks],
  };
}

/**
 * The broker's own claim (`plan.planDigest`) is never read here. This recomputes
 * sha256 over the same four fields harkness-run's own `planDigest()` function digests
 * (landlock-subset.ts:401-413) — so a correct broker's number is reproduced exactly,
 * and an incorrect or fabricated one is caught rather than propagated (contrast
 * `planOf`, ground.ts:485-496, which does neither).
 */
export function localPlanDigest(plan: GroundingPlan): string {
  return sha256Hex(canonicalJson(planFields(plan)));
}

function draftOf(manifest: ProtectedManifest, universe: ResourceUniverse): SealedManifestDraft {
  return {
    schema: SEALED_MANIFEST_SCHEMA,
    policyDigest: manifest.policyDigest,
    workspace: { ...manifest.workspace },
    groundingRevision: manifest.groundingRevision,
    plan: planFields(manifest.plan),
    planDigest: localPlanDigest(manifest.plan),
    universeDigest: universeDigest(universe),
    principal: { ...manifest.principal },
    enforcement: manifest.enforcement,
  };
}

/** Mirrors `manifestDigest` (manifest.ts:212-214): sha256 of the canonical draft. */
export function sealDigest(draft: SealedManifestDraft): string {
  return sha256Hex(canonicalJson(draft));
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function isDeepFrozen(value: unknown): boolean {
  if (value === null || typeof value !== "object") return true;
  if (!Object.isFrozen(value)) return false;
  return Object.values(value as Record<string, unknown>).every(isDeepFrozen);
}

/**
 * Builds a `SealedManifest` from a `ProtectedManifest` and the `ResourceUniverse` it
 * is claimed to have been grounded against.
 *
 * IMPORTANT / an honest limit, not a bug: this function trusts its second argument.
 * Called directly (as opposed to through `sealedGround` below, which always supplies
 * the universe from the SAME grounding call) with a universe that was never actually
 * grounded, it will produce an internally consistent seal over a lie. The repair
 * proves internal consistency — the digest matches the recorded fields — never
 * external fidelity — the recorded fields match reality. See the "honest limits"
 * tests in visa-provenance.test.ts.
 */
export function sealManifest(manifest: ProtectedManifest, universe: ResourceUniverse): SealedManifest {
  const draft = draftOf(manifest, universe);
  const digest = sealDigest(draft);
  return deepFreeze({ ...draft, digest, identity: `seal:${digest}`, groundedAt: manifest.groundedAt });
}

/** Mirrors `verifyManifest` (manifest.ts:227-254) and its SP004 diagnostic, field for field. */
export function verifySealedManifest(value: unknown): SealOutcome {
  if (!isDeepFrozen(value)) {
    return { ok: false, errors: [{ code: "SL001", path: [], message: "sealed manifest and every reachable value must be frozen" }] };
  }
  if (value === null || typeof value !== "object") {
    return { ok: false, errors: [{ code: "SL001", path: [], message: "sealed manifest must be an object" }] };
  }
  const candidate = value as Partial<SealedManifest>;
  if (
    candidate.schema !== SEALED_MANIFEST_SCHEMA ||
    typeof candidate.digest !== "string" ||
    typeof candidate.identity !== "string" ||
    typeof candidate.groundedAt !== "string" ||
    typeof candidate.universeDigest !== "string" ||
    typeof candidate.planDigest !== "string"
  ) {
    return { ok: false, errors: [{ code: "SL002", path: [], message: "invalid sealed manifest shape" }] };
  }
  const { digest, identity, groundedAt, ...draft } = candidate as SealedManifest;
  void groundedAt;
  let recomputed: string;
  try {
    recomputed = sealDigest(draft);
  } catch (error) {
    return { ok: false, errors: [{ code: "SL002", path: [], message: error instanceof Error ? error.message : String(error) }] };
  }
  if (recomputed !== digest || identity !== `seal:${digest}`) {
    return { ok: false, errors: [{ code: "SL003", path: ["digest"], message: "sealed manifest digest does not match its frozen fields" }] };
  }
  return { ok: true, sealed: candidate as SealedManifest };
}

/** The failure branch of `GroundOutcome`, reused so it can never drift from ground()'s own. */
type GroundFailure = Extract<GroundOutcome, { readonly ok: false }>;

export type SealedGroundOutcome =
  | { readonly ok: true; readonly scope: GroundedScope; readonly sealed: SealedManifest }
  | GroundFailure;

/**
 * Wraps the real, unmodified `ground()` (ground.ts:566-657). `GroundOutcome` hands a
 * caller only `scope.manifest` — a `ProtectedManifest` with no universe field
 * (types.ts:137-147) — so the universe `ground()` itself read and discarded is gone
 * by the time this function's caller could see it. The only way to recover it
 * without touching packages/ is to spy on the injected `Broker` seam, which is what
 * this does: the spy forwards every call unchanged and stashes the `BrokerGrant`
 * `ground()`'s own broker call produces, purely as a side channel.
 */
export function sealedGround(
  template: ScopeTemplate,
  workspace: WorkspaceRef,
  broker: Broker,
  options: GroundOptions,
): SealedGroundOutcome {
  let captured: BrokerGrant | null = null;
  const spy: Broker = {
    ground(request: GroundRequest): BrokerOutcome {
      const outcome = broker.ground(request);
      if (outcome.ok) captured = outcome.grant;
      return outcome;
    },
    isCurrent(workspaceId: string, groundingRevision: string): boolean {
      return broker.isCurrent(workspaceId, groundingRevision);
    },
  };
  const outcome = ground(template, workspace, spy, options);
  if (!outcome.ok) return outcome;
  if (captured === null) {
    // Cannot happen if `ground()` behaves as documented (it calls broker.ground()
    // exactly once on the success path, ground.ts:625) — a thrown Error here would
    // itself be a finding about ground()'s contract, not a legitimate outcome shape.
    throw new Error("sealedGround: ground() reported ok but no BrokerGrant was captured");
  }
  const grant: BrokerGrant = captured;
  return { ok: true, scope: outcome.scope, sealed: sealManifest(outcome.scope.manifest, grant.universe) };
}

export type { HkIssue };
