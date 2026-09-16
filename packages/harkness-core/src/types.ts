/**
 * Harkness actions, policy templates, the protected manifest, decisions, and the
 * HK error class.
 *
 * Contract: specs/contracts/m3-interfaces.rn §1.1 (binding, ADR-0006), §4 (HK
 * codes). Normative: specs/normative/harkness-grounding-1.0.md amendment 1 (the
 * contractual rejection string) and amendment 2 (audit binding + the
 * `enforcement` stamp); authority-model-1.0 §2 (state machine), §3 (enforcement
 * labeling), §4 (fail-closed).
 *
 * Pure module: no IO of any kind (§0 purity). Time enters through the injected
 * `Clock`; this file declares the seam and never reads a real one. Nothing here
 * grants authority — `ground()` is the only authority transition, and it lives
 * in `src/ground.ts`.
 */

// --- re-exported kernel types (type-only; the sanctioned surface for harkness-run) ---

export type { Rule, FormExpr, FormAtom, Paper, Explanation } from "@soverain/soverain-kernel";

import type { Paper } from "@soverain/soverain-kernel";

// --- the contractual rejection string ---------------------------------------

/**
 * The message every ungrounded-template misuse carries, verbatim from
 * harkness-grounding-1.0 amendment 1. The two backticks around `ground()` are
 * literal characters in the string; conformance compares with `===`, so this
 * value is byte-contractual and may not be reworded, wrapped, or interpolated.
 */
export const UNGROUNDED_SCOPE_ERROR: string =
  "scope is an ungrounded policy template; call `ground()` with an authenticated workspace";

// --- operation vocabularies (§1.1) ------------------------------------------

/** M3 stamps `"advisory"` on every decision; `"native"` is M12's Landlock mode. */
export type EnforcementMode = "advisory" | "native";

/** The closed operation vocabulary. Anything outside it denies `unknown-operation`. */
export const KNOWN_OPERATIONS: readonly [
  "fs.read",
  "fs.write",
  "fs.create",
  "fs.delete",
  "fs.list",
  "proc.exec",
] = Object.freeze(["fs.read", "fs.write", "fs.create", "fs.delete", "fs.list", "proc.exec"] as const);

export type KnownOperation = (typeof KNOWN_OPERATIONS)[number];

/** The write class (§2.1): the operations whose grants imply not-yet-named files. */
export const CREATION_OPERATIONS: readonly ["fs.write", "fs.create", "fs.delete"] = Object.freeze([
  "fs.write",
  "fs.create",
  "fs.delete",
] as const);

// --- actions ----------------------------------------------------------------

export interface ProposedAction {
  readonly operation: string;
  readonly resource: string;
}

export interface CanonicalAction {
  readonly operation: KnownOperation;
  /** Canonical workspace-relative path (§1.5.3). */
  readonly resource: string;
}

// --- templates and the injected seams ---------------------------------------

/** An inert policy template. kernel-1.0 §6: a Scope requires a Paper. */
export interface ScopeTemplate {
  readonly paper: Paper;
}

export interface PrincipalContext {
  readonly principal: string;
  readonly tool: string;
}

/** ISO-8601 UTC seconds ("YYYY-MM-DDTHH:MM:SSZ"). */
export interface Clock {
  now(): string;
}

// --- workspaces and the resource universe -----------------------------------

/** A spelled path — carries NO authority until a broker authenticates it. */
export interface WorkspaceRef {
  readonly root: string;
}

export interface WorkspaceIdentity {
  /** `"ws:" + sha256hex(canonicalRoot)` (§1.5.5). */
  readonly id: string;
  /** realpath, absolute. */
  readonly canonicalRoot: string;
}

export type ResourceKind = "file" | "directory";

/** Symlinks are never entries (§2.2.2); they are denied and listed instead. */
export interface ResourceEntry {
  readonly path: string;
  readonly kind: ResourceKind;
}

export interface ResourceUniverse {
  readonly entries: readonly ResourceEntry[];
  readonly deniedSymlinks: readonly string[];
}

// --- the grounding plan and the protected manifest --------------------------

export type AccessLevel = "none" | "read" | "write";

export interface CanonicalResourceDecision {
  readonly path: string;
  readonly access: AccessLevel;
}

export interface GroundingPlan {
  /** One per universe file, sorted by path. */
  readonly decisions: readonly CanonicalResourceDecision[];
  /** Dirs where creation is granted, sorted. */
  readonly writeSubtrees: readonly string[];
  /** Dirs where `fs.list` is granted, sorted. */
  readonly listableDirs: readonly string[];
  readonly deniedSymlinks: readonly string[];
  /**
   * {<sha256 of the canonical plan JSON (§1.5.4), computed LOCALLY by `ground()` over the four fields
   * above — never accepted from the broker. If the broker's grant claims a `planDigest` that disagrees
   * with this recomputation, `ground()` denies (HK009) rather than storing the claim. ^contract>}
   */
  readonly planDigest: string;
}

/**
 * {<Deep-frozen at grounding (Object.freeze, recursively); never mutated after.
 * design-questions/t3-does-the-visa-carry-its-world.rn, option A: four fields mirror sprint-core's
 * `RunManifest` (packages/sprint-core/src/manifest.ts:62-66) so the manifest is content-addressed and
 * self-verifying the same way. `digest` is computed over the TIMELESS PROJECTION — every field here
 * except `digest`, `identity`, and `groundedAt` (the clock stamp) — exactly as `manifestDigest`
 * excludes `digest`/`runId`/`frozenAt` there. `groundingRevision` is included: it is a recorded fact
 * about what was granted, not a stamp of when. ^contract>}
 */
export interface ProtectedManifest {
  /** ir `digestDefinition` of the compiled scope Definition. */
  readonly policyDigest: string;
  readonly workspace: WorkspaceIdentity;
  /** Canonical integer string, monotone per broker + workspace. */
  readonly groundingRevision: string;
  readonly plan: GroundingPlan;
  readonly principal: PrincipalContext;
  readonly enforcement: EnforcementMode;
  /**
   * {<sha256 hex over a canonical encoding of the `ResourceUniverse` this scope was actually grounded
   * against (entries sorted by path as `{path, kind}`, `deniedSymlinks` sorted). Computed by `ground()`
   * itself from the broker's grant, never accepted as a broker-supplied value — the field `t3` names as
   * missing entirely before this repair (ground.ts never digested the universe). ^contract>}
   */
  readonly universeDigest: string;
  /**
   * {<The clock's reading at grounding — outside `digest`, like `frozenAt`. ^contract>}
   */
  readonly groundedAt: string;
  /**
   * {<sha256 of the canonical JSON of the timeless projection (see above). ^contract>}
   */
  readonly digest: string;
  /**
   * {<`"visa:" + digest`, mirroring `runId: "run:" + digest`. ^contract>}
   */
  readonly identity: string;
}

// --- decisions --------------------------------------------------------------

export type DecisionReason =
  | "rule-allow"
  | "rule-deny"
  | "invalid-action"
  | "unknown-operation"
  | "unknown-resource"
  | "symlink-denied"
  | "stale-revision";

export interface ScopeDecision {
  readonly allowed: boolean;
  readonly enforcement: EnforcementMode;
  /** True only when a deny was not enforced under HARK_SHADOW (§2.4). */
  readonly shadowed: boolean;
  /** The action as proposed. */
  readonly action: ProposedAction;
  /** Null when the action could not canonicalize. */
  readonly canonical: CanonicalAction | null;
  readonly reason: DecisionReason;
  readonly policyDigest: string;
  readonly workspaceId: string;
  readonly groundingRevision: string;
}

// --- errors (§4) ------------------------------------------------------------

/**
 * {<HK008 and HK009 are new with the t3 repair (design-questions/ t3-does-the-visa-carry-its-world.rn)
 * and are NOT yet in the closed table at specs/contracts/m3-interfaces.rn §4 — that file is a guarded
 * normative artifact this task does not touch, so the two codes are declared here and flagged in the
 * task's own report rather than silently invented: HK008 — `verifyManifest`'s freeze/object check
 * failed: the candidate is not deep-frozen, or is not an object at all. HK009 — either
 * `verifyManifest`'s shape check failed (a required field is missing or mistyped) or its digest
 * recomputation disagreed with the candidate's `digest`/`identity`; OR — at grounding, inside
 * `ground()` itself — the broker's claimed `plan.planDigest` disagreed with the locally recomputed
 * one, in which case grounding is DENIED before any manifest is built. ^contract>}
 */
export type HkCode =
  | "HK001"
  | "HK002"
  | "HK003"
  | "HK004"
  | "HK005"
  | "HK006"
  | "HK007"
  | "HK008"
  | "HK009"
  | "HK101"
  | "HK102";

export interface HkIssue {
  readonly code: HkCode;
  readonly path: readonly (string | number)[];
  readonly message: string;
}

/**
 * Programmer misuse only (m1-interfaces §0 error style). Operational failures —
 * unknown operation, unknown resource, unauthenticated workspace, stale
 * revision, broker errors — are denials with audit, never throws (§4
 * fail-closed reminder).
 */
export class HarknessError extends Error {
  readonly code: HkCode;

  constructor(code: HkCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "HarknessError";
    this.code = code;
  }
}
