/**
 * `ground()` — the one authority transition, and `compileTemplate()`, the pure
 * compilation that precedes it.
 *
 * Contract: specs/contracts/m3-interfaces.md §1.3 (binding, ADR-0006) — the
 * state machine with no skips (pin 1), the byte-pinned compiled Definition
 * (pin 2), the `allows()` decision order (pin 3), re-grounding rather than
 * mutation (pin 4), and `explain()` (pin 5); §1.5 (determinism); §4 (HK003 /
 * HK004, and the fail-closed reminder that operational failures are denials
 * with audit).
 * Normative: authority-model-1.0 §2 (InertTemplate → ValidatedIR →
 * AuthenticatedGroundedPlan → ProtectedManifest; **bytes cross the seam** — the
 * broker re-decodes the canonical text itself and the object never leaves this
 * module), §3 (enforcement labeling: M3 stamps `"advisory"` everywhere), §4
 * (fail-closed), §6 (audit binding), §7 invariants 6 (stable explanation) and 7
 * (snapshot consistency).
 *
 * Pure module: no IO of any kind (§0 purity). Time enters through the injected
 * `Clock`, persistence through the injected `AuditSink`, and the OS through the
 * injected `Broker`; `node:crypto` is permitted here as pure computation.
 * Nothing in this file touches a filesystem, an environment, or a network.
 */
import { createHash } from "node:crypto";

import {
  encodeFormExprCanonical,
  explain as explainForm,
  matchGlobV1,
  normalize,
} from "@soverain/soverain-kernel";
import type {
  ArtifactId,
  Explanation,
  FormAtom,
  FormExpr,
  LabelId,
  MethodId,
  OperationId,
  ProcessId,
  ResourceId,
  Rule,
  WorkAtom,
  WorkAtomId,
} from "@soverain/soverain-kernel";
import { decodeDefinition, digestDefinition, encodeCanonical } from "@soverain/soverain-ir";
import type {
  Definition,
  DefinitionId,
  EffectTag,
  GuidanceClause,
  IntString,
  IsoUtcTimestamp,
  NamespaceId,
  RevisionId,
  Sha256Hex,
} from "@soverain/soverain-ir";

import { containsNeutral, matches } from "./scope.js";
import { CREATION_OPERATIONS, HarknessError, KNOWN_OPERATIONS } from "./types.js";
import type {
  AccessLevel,
  CanonicalAction,
  CanonicalResourceDecision,
  Clock,
  DecisionReason,
  EnforcementMode,
  GroundingPlan,
  HkIssue,
  KnownOperation,
  PrincipalContext,
  ProposedAction,
  ProtectedManifest,
  ResourceUniverse,
  ScopeDecision,
  ScopeTemplate,
  WorkspaceIdentity,
  WorkspaceRef,
} from "./types.js";

// --- §1.3 the declared surface ----------------------------------------------

/** ir `encodeCanonical` text plus its `digestDefinition` — this **is** `policyDigest`. */
export interface CompiledTemplate {
  readonly canonical: string;
  readonly digest: string;
}

export interface GroundRequest {
  /** The `CompiledTemplate.canonical` text — bytes across the trust seam. */
  readonly definition: string;
  readonly workspace: WorkspaceRef;
  readonly principal: PrincipalContext;
}

export interface BrokerGrant {
  readonly workspace: WorkspaceIdentity;
  readonly universe: ResourceUniverse;
  readonly plan: GroundingPlan;
  readonly groundingRevision: string;
}

export type BrokerOutcome =
  | { readonly ok: true; readonly grant: BrokerGrant }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

/** The injection seam; harkness-run's `LocalBroker` implements it. */
export interface Broker {
  ground(request: GroundRequest): BrokerOutcome;
  isCurrent(workspaceId: string, groundingRevision: string): boolean;
}

// The record shape itself is §1.4's (`src/audit.ts`); the sink is named here
// because §1.3 is what consumes it. Declaring the record locally keeps the flat
// index unambiguous — exactly one module exports each name.
type AuditKind = "grounding" | "grounding-denied" | "decision" | "spawn" | "spawn-denied";

interface AuditRecord {
  readonly kind: AuditKind;
  readonly timestamp: string;
  readonly policyDigest: string;
  readonly workspaceIdentity: string;
  readonly groundingRevision: string;
  readonly canonicalResourceDecision: string;
  readonly enforcement: EnforcementMode;
  readonly shadowed: boolean;
  readonly principalContext: PrincipalContext;
}

/** Append-only by construction: exactly one method, no update or delete (§1.4). */
export interface AuditSink {
  append(record: AuditRecord): void;
}

export interface GroundOptions {
  readonly clock: Clock;
  readonly sink: AuditSink;
  readonly principal: PrincipalContext;
}

export interface GroundedScope {
  readonly manifest: ProtectedManifest;
  /** Total; never throws; audits every call. */
  allows(action: ProposedAction): ScopeDecision;
  explain(action: ProposedAction): ScopeExplanation;
}

/** The kernel explanation over the §1.2.2 embedding, or `null` before rule evaluation. */
export interface ScopeExplanation {
  readonly decision: ScopeDecision;
  readonly rule: Explanation | null;
}

export type GroundOutcome =
  | { readonly ok: true; readonly scope: GroundedScope }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

// --- pinned constants (§1.3.2) ----------------------------------------------
//
// Every value below is part of `policyDigest`. Real time never enters the
// digest: `createdAt` is the contract's constant, not the clock's reading.

const NAMESPACE = "harkness.local";
const REVISION = "0";
const CLAUSE_PRIORITY = "0";
const COMPILER_VERSION = "m3";
const PROVENANCE_AUTHOR = "harkness";
const PROVENANCE_TOOL = "harkness-core@m3";
const PROVENANCE_CREATED_AT = "2026-07-27T00:00:00Z";

/** M3 has exactly one mode (§0); M12's native mode reuses these types unchanged. */
const ENFORCEMENT: EnforcementMode = "advisory";

/** No decision in M3 is ever suppressed here — `HARK_SHADOW` lives in `spawnScoped` (§2.4). */
const SHADOWED = false;

/** Denial records carry no authenticated workspace and no granted revision. */
const NO_WORKSPACE_IDENTITY = "-";
const NO_REVISION = "0";

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

// --- §1.3.2 the compiled Definition -----------------------------------------

/** Pre-order over the normalized expression: the traversal every pin is stated in. */
function preorderAtoms(expr: FormExpr, out: FormAtom[]): FormAtom[] {
  switch (expr.op) {
    case "atom":
      out.push(expr.value);
      return out;
    case "all":
    case "any":
      for (const operand of expr.forms) preorderAtoms(operand, out);
      return out;
    case "not":
      return preorderAtoms(expr.form, out);
  }
}

const ALL_OPERATIONS: readonly KnownOperation[] = KNOWN_OPERATIONS;

const EFFECT_BY_OPERATION: Readonly<Record<KnownOperation, EffectTag>> = Object.freeze({
  "fs.read": "fs-read",
  "fs.list": "fs-read",
  "fs.write": "fs-write",
  "fs.create": "fs-write",
  "fs.delete": "fs-write",
  "proc.exec": "spawn",
} as const);

function isKnownOperation(value: unknown): value is KnownOperation {
  return typeof value === "string" && (ALL_OPERATIONS as readonly string[]).includes(value);
}

/** A malformed glob is a template that admits nothing through that clause (fail-closed). */
function safeGlob(pattern: string, value: string): boolean {
  try {
    return matchGlobV1(pattern, value);
  } catch {
    return false;
  }
}

/** Does this rule constrain the `operation` field anywhere? Decides `not`'s treatment below. */
function constrainsOperation(rule: Rule): boolean {
  switch (rule.op) {
    case "always":
    case "never":
    case "has":
      return false;
    case "eq":
    case "in":
    case "glob":
    case "prefix":
      return rule.field === "operation";
    case "all":
    case "any":
      return rule.rules.some(constrainsOperation);
    case "not":
      return constrainsOperation(rule.rule);
  }
}

/**
 * The operations a rule can admit, syntactically and conservatively: a clause
 * that says nothing about `operation` constrains none of them, and a negation
 * over anything but an operation predicate is treated as unconstrained. Erring
 * towards *more* effects is the safe direction — `requiredEffects` is a
 * declaration of what a policy may need, and understating it would let a
 * consumer under-provision authority.
 */
function ruleOperations(rule: Rule): Set<KnownOperation> {
  switch (rule.op) {
    case "always":
      return new Set(ALL_OPERATIONS);
    case "never":
      return new Set();
    case "eq":
      if (rule.field !== "operation") return new Set(ALL_OPERATIONS);
      return new Set(ALL_OPERATIONS.filter((operation) => operation === rule.value));
    case "in":
      if (rule.field !== "operation") return new Set(ALL_OPERATIONS);
      return new Set(ALL_OPERATIONS.filter((operation) => rule.values.has(operation)));
    case "glob":
      if (rule.field !== "operation") return new Set(ALL_OPERATIONS);
      return new Set(ALL_OPERATIONS.filter((operation) => safeGlob(rule.pattern, operation)));
    case "prefix":
      if (rule.field !== "operation") return new Set(ALL_OPERATIONS);
      return new Set(ALL_OPERATIONS.filter((operation) => operation.startsWith(rule.value)));
    case "has":
      return new Set(ALL_OPERATIONS);
    case "all":
      return rule.rules.map(ruleOperations).reduce(intersect, new Set(ALL_OPERATIONS));
    case "any":
      return rule.rules.map(ruleOperations).reduce(unite, new Set<KnownOperation>());
    case "not":
      if (!constrainsOperation(rule.rule)) return new Set(ALL_OPERATIONS);
      return difference(new Set(ALL_OPERATIONS), ruleOperations(rule.rule));
  }
}

function intersect(a: Set<KnownOperation>, b: Set<KnownOperation>): Set<KnownOperation> {
  return new Set([...a].filter((operation) => b.has(operation)));
}

function unite(a: Set<KnownOperation>, b: Set<KnownOperation>): Set<KnownOperation> {
  return new Set([...a, ...b]);
}

function difference(a: Set<KnownOperation>, b: Set<KnownOperation>): Set<KnownOperation> {
  return new Set([...a].filter((operation) => !b.has(operation)));
}

/** The same reading lifted to the composition tree; `not` stays conservative. */
function formOperations(expr: FormExpr): Set<KnownOperation> {
  switch (expr.op) {
    case "atom":
      return ruleOperations(expr.value.rule);
    case "all":
      return expr.forms.map(formOperations).reduce(intersect, new Set(ALL_OPERATIONS));
    case "any":
      return expr.forms.map(formOperations).reduce(unite, new Set<KnownOperation>());
    case "not":
      return new Set(ALL_OPERATIONS);
  }
}

/** Sorted and unique, by Unicode code point — ir rejects any other order (IR005). */
function requiredEffects(expr: FormExpr): readonly EffectTag[] {
  const tags = new Set<EffectTag>();
  for (const operation of formOperations(expr)) tags.add(EFFECT_BY_OPERATION[operation]);
  return [...tags].sort(compareCodePoints);
}

function compareCodePoints(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * InertTemplate → ValidatedIR. Deterministic per §1.5.1: the normalized form,
 * the constant provenance and the pinned envelope make `digest` a pure function
 * of the template, so `policyDigest` names the policy and nothing else.
 *
 * The round-trip is hostile-input discipline, not a formality: the very bytes
 * handed to the broker are decoded back through the ir boundary here, so a
 * record that only *this* process could read never reaches the seam (HK004).
 */
export function compileTemplate(template: ScopeTemplate): CompiledTemplate {
  const form = normalize(template.paper);
  const atoms = preorderAtoms(form, []);
  const root = atoms[0];
  if (root === undefined) {
    throw new HarknessError("HK004", "scope template has no clause to compile");
  }

  const guidance: readonly GuidanceClause[] = atoms.map((atom, index) => ({
    clauseId: `atom:${index}`,
    source: atom.noun,
    priority: CLAUSE_PRIORITY as IntString,
    text: atom.guidance,
  }));

  const definition: Definition<"scope"> = {
    id: `scope/${root.noun}` as DefinitionId,
    namespace: NAMESPACE as NamespaceId,
    kind: "scope",
    intension: { expr: "form", form },
    guidance,
    revision: REVISION as RevisionId,
    provenance: {
      author: PROVENANCE_AUTHOR,
      tool: PROVENANCE_TOOL,
      source: null,
      createdAt: PROVENANCE_CREATED_AT as IsoUtcTimestamp,
    },
    schemaVersion: "soverain/definition@1",
    sourceDigest: sha256Hex(encodeFormExprCanonical(template.paper)) as Sha256Hex,
    compilerVersion: COMPILER_VERSION,
    importGraph: [],
    requiredEffects: requiredEffects(form),
  };

  let canonical: string;
  let digest: string;
  try {
    canonical = encodeCanonical(definition);
    digest = digestDefinition(definition);
  } catch (error) {
    throw new HarknessError(
      "HK004",
      `scope definition does not encode canonically: ${String(error)}`,
      { cause: error },
    );
  }

  const decoded = decodeDefinition(canonical);
  if (!decoded.ok) {
    throw new HarknessError(
      "HK004",
      `compiled scope definition does not round-trip: ${decoded.errors.map((e) => e.message).join("; ")}`,
    );
  }
  if (digestDefinition(decoded.definition) !== digest) {
    throw new HarknessError("HK004", "compiled scope definition round-trips to a different digest");
  }

  return Object.freeze({ canonical, digest });
}

// --- §1.5.3 canonical action resources ---------------------------------------

/**
 * Pure lexical normalization — forward slashes, no `.`/`..` segments, no empty
 * segments, no leading `./`. No filesystem is consulted: `allows()` decides
 * against the frozen snapshot, so resolving a path against the live disk would
 * be exactly the TOCTOU invariant 7 forbids. `null` means the action cannot
 * canonicalize (empty, absolute, or escaping the workspace).
 */
function canonicalizeResource(spelled: string): string | null {
  if (spelled.length === 0) return null;
  if (spelled.startsWith("/")) return null;
  const segments: string[] = [];
  for (const segment of spelled.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (segments.length === 0) return null;
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  return segments.join("/");
}

// --- the §1.2.2 embedding (needed here for the kernel explanation) ------------

const NO_LABELS: ReadonlySet<LabelId> = Object.freeze(new Set<LabelId>()) as ReadonlySet<LabelId>;
const NO_EVIDENCE: ReadonlySet<ArtifactId> = Object.freeze(
  new Set<ArtifactId>(),
) as ReadonlySet<ArtifactId>;

/** Verbatim from §1.2.2; `matches()` uses the same embedding for the verdict. */
function embed(action: CanonicalAction): WorkAtom {
  return Object.freeze({
    id: `action:${action.operation}:${action.resource}` as WorkAtomId,
    process: "harkness" as ProcessId,
    resource: action.resource as ResourceId,
    operation: action.operation as OperationId,
    method: "propose" as MethodId,
    before: null,
    after: null,
    labels: NO_LABELS,
    evidence: NO_EVIDENCE,
  });
}

// --- deep freezing (§1.3.4) ---------------------------------------------------

/**
 * Clones and freezes recursively. Cloning matters as much as freezing: the
 * manifest must not alias structures the broker still holds, or "snapshotted at
 * grounding" would depend on the broker's manners.
 */
function freezeDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return Object.freeze(value.map((element: unknown) => freezeDeep(element))) as unknown as T;
  }
  if (typeof value === "object" && value !== null) {
    const clone: Record<string, unknown> = {};
    for (const [key, element] of Object.entries(value as Record<string, unknown>)) {
      clone[key] = freezeDeep(element);
    }
    return Object.freeze(clone) as T;
  }
  return value;
}

// --- the broker grant, read fail-closed ---------------------------------------
//
// The broker is the authority, but a grant is still data: anything missing or
// misshapen reads as "nothing granted" rather than as an exception on a
// decision path.

function stringList(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function accessLevel(value: unknown): AccessLevel {
  return value === "read" || value === "write" ? value : "none";
}

function decisionList(value: unknown): readonly CanonicalResourceDecision[] {
  if (!Array.isArray(value)) return [];
  const out: CanonicalResourceDecision[] = [];
  for (const entry of value as readonly unknown[]) {
    if (typeof entry !== "object" || entry === null) continue;
    const path: unknown = (entry as Record<string, unknown>)["path"];
    if (typeof path !== "string") continue;
    out.push({ path, access: accessLevel((entry as Record<string, unknown>)["access"]) });
  }
  return out;
}

function planOf(grant: BrokerGrant): GroundingPlan {
  const plan: unknown = grant.plan;
  const raw = (typeof plan === "object" && plan !== null ? plan : {}) as Record<string, unknown>;
  const digest: unknown = raw["planDigest"];
  return freezeDeep({
    decisions: decisionList(raw["decisions"]),
    writeSubtrees: stringList(raw["writeSubtrees"]),
    listableDirs: stringList(raw["listableDirs"]),
    deniedSymlinks: stringList(raw["deniedSymlinks"]),
    planDigest: typeof digest === "string" ? digest : "",
  });
}

// --- §1.3.3 the decision ------------------------------------------------------

const ACCESS_RANK: Readonly<Record<AccessLevel, number>> = Object.freeze({
  none: 0,
  read: 1,
  write: 2,
});

function requiredAccess(operation: KnownOperation): AccessLevel {
  return (CREATION_OPERATIONS as readonly string[]).includes(operation) ? "write" : "read";
}

function isCreation(operation: KnownOperation): boolean {
  return (CREATION_OPERATIONS as readonly string[]).includes(operation);
}

/** Every proper ancestor directory of a path, plus the workspace root (`""`). */
function ancestors(path: string): readonly string[] {
  const segments = path.split("/");
  const out: string[] = [""];
  for (let i = 1; i < segments.length; i += 1) out.push(segments.slice(0, i).join("/"));
  return out;
}

/** What `allows()` decided, and whether the template rule was consulted at all. */
interface Resolution {
  readonly allowed: boolean;
  readonly reason: DecisionReason;
  readonly canonical: CanonicalAction | null;
  readonly ruleConsulted: boolean;
}

function resolution(
  allowed: boolean,
  reason: DecisionReason,
  canonical: CanonicalAction | null,
  ruleConsulted: boolean,
): Resolution {
  return { allowed, reason, canonical, ruleConsulted };
}

/** The plan, indexed once at grounding so every decision is a lookup over the snapshot. */
interface PlanIndex {
  readonly access: ReadonlyMap<string, AccessLevel>;
  readonly writeSubtrees: ReadonlySet<string>;
  readonly listableDirs: ReadonlySet<string>;
  readonly deniedSymlinks: ReadonlySet<string>;
  /** Directories the universe is known to contain — inferred from the plan itself. */
  readonly directories: ReadonlySet<string>;
}

function indexPlan(plan: GroundingPlan): PlanIndex {
  const access = new Map<string, AccessLevel>();
  const directories = new Set<string>(plan.listableDirs);
  for (const subtree of plan.writeSubtrees) directories.add(subtree);
  for (const decision of plan.decisions) {
    access.set(decision.path, decision.access);
    for (const ancestor of ancestors(decision.path)) directories.add(ancestor);
  }
  return Object.freeze({
    access,
    writeSubtrees: new Set(plan.writeSubtrees),
    listableDirs: new Set(plan.listableDirs),
    deniedSymlinks: new Set(plan.deniedSymlinks),
    directories,
  });
}

export function ground(
  template: ScopeTemplate,
  workspace: WorkspaceRef,
  broker: Broker,
  options: GroundOptions,
): GroundOutcome {
  const { clock, sink, principal } = options;

  const denied = (errors: readonly HkIssue[], policyDigest: string, detail: string): GroundOutcome => {
    append(sink, {
      kind: "grounding-denied",
      timestamp: clock.now(),
      policyDigest,
      workspaceIdentity: NO_WORKSPACE_IDENTITY,
      groundingRevision: NO_REVISION,
      canonicalResourceDecision: `ground - deny ${detail}`,
      enforcement: ENFORCEMENT,
      shadowed: SHADOWED,
      principalContext: principal,
    });
    return { ok: false, errors: Object.freeze([...errors]) };
  };

  // InertTemplate → ValidatedIR.
  let compiled: CompiledTemplate;
  try {
    compiled = compileTemplate(template);
  } catch (error) {
    const issue: HkIssue = {
      code: error instanceof HarknessError ? error.code : "HK004",
      path: Object.freeze([]),
      message: error instanceof Error ? error.message : String(error),
    };
    return denied([issue], "", issue.code);
  }

  // Fail-closed finalization (§1.2.4, invariant 4): an unresolved placeholder is
  // refused *before* the broker is asked for anything, so no authority is ever
  // computed for a policy its author has not finished writing.
  if (containsNeutral(template)) {
    return denied(
      [
        {
          code: "HK003",
          path: Object.freeze([]),
          message:
            'template contains the neutral element (atom "neutral-base"); replace it before grounding',
        },
      ],
      compiled.digest,
      "HK003",
    );
  }

  // ValidatedIR → AuthenticatedGroundedPlan. The *text* crosses the seam: the
  // broker re-decodes it itself, so nothing this module believes about the
  // definition is taken on trust on the other side (authority-model §2).
  let outcome: BrokerOutcome;
  try {
    outcome = broker.ground({ definition: compiled.canonical, workspace, principal });
  } catch (error) {
    return denied(
      [
        {
          code: "HK005",
          path: Object.freeze([]),
          message: `broker failed to ground: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
      compiled.digest,
      "HK005",
    );
  }
  if (!outcome.ok) {
    const errors = Array.isArray(outcome.errors) ? outcome.errors : [];
    return denied(errors, compiled.digest, errors[0]?.code ?? "HK005");
  }

  // AuthenticatedGroundedPlan → ProtectedManifest.
  const grant = outcome.grant;
  const manifest: ProtectedManifest = freezeDeep({
    policyDigest: compiled.digest,
    workspace: grant.workspace,
    groundingRevision: grant.groundingRevision,
    plan: planOf(grant),
    principal,
    enforcement: ENFORCEMENT,
    groundedAt: clock.now(),
  });

  return { ok: true, scope: groundedScope(template, manifest, clock, sink) };
}

function append(sink: AuditSink, record: AuditRecord): void {
  sink.append(Object.freeze(record));
}

/**
 * The grounded scope: a frozen manifest, a total decision function over it, and
 * an explanation. There is deliberately no composition method and no mutator —
 * a policy change is a new `ground()` at a new revision (pin 4, invariant 3).
 */
function groundedScope(
  template: ScopeTemplate,
  manifest: ProtectedManifest,
  clock: Clock,
  sink: AuditSink,
): GroundedScope {
  const plan = indexPlan(manifest.plan);

  /** The template rule over the pinned embedding; a malformed clause admits nothing. */
  const admits = (action: CanonicalAction): boolean => {
    try {
      return matches(template, action);
    } catch {
      return false;
    }
  };

  const resolve = (action: ProposedAction): Resolution => {
    const operation: unknown = action?.operation;
    const spelled: unknown = action?.resource;

    // (a) shape.
    if (typeof operation !== "string" || typeof spelled !== "string") {
      return resolution(false, "invalid-action", null, false);
    }
    // A spelled external command is the one resource that is legitimately not a
    // workspace-relative path (§2.4.1(c)); everything else must canonicalize.
    const external = operation === "proc.exec" && spelled.startsWith("/");
    const path = external ? spelled : canonicalizeResource(spelled);
    if (path === null) return resolution(false, "invalid-action", null, false);

    // (b) vocabulary.
    if (!isKnownOperation(operation)) return resolution(false, "unknown-operation", null, false);
    const canonical: CanonicalAction = { operation, resource: path };

    // (c) the frozen plan.
    if (plan.deniedSymlinks.has(path)) return resolution(false, "symlink-denied", canonical, false);

    if (operation === "fs.list") {
      // Plan-decided, and it skips (d): resource rules quantify over files, so a
      // directory path satisfies none of them. Listing authority comes from the
      // plan, which derived it from every contained file (§2.1.4).
      if (plan.listableDirs.has(path)) return resolution(true, "rule-allow", canonical, false);
      if (plan.directories.has(path)) return resolution(false, "rule-deny", canonical, false);
      return resolution(false, "unknown-resource", canonical, false);
    }

    const granted = plan.access.get(path);

    if (operation === "proc.exec") {
      // The template decides which commands may run. A command outside the
      // universe is not an unknown resource — it is a grant the template either
      // spells out or does not (§2.4.1(c)); the plan can only take away.
      if (granted !== undefined && ACCESS_RANK[granted] < ACCESS_RANK["read"]) {
        return resolution(false, "rule-deny", canonical, false);
      }
      return admits(canonical)
        ? resolution(true, "rule-allow", canonical, true)
        : resolution(false, "rule-deny", canonical, true);
    }

    if (granted === undefined) {
      // Not in the universe: only the creation class can reach a name that does
      // not exist yet, and only inside a subtree where creation was granted.
      const creatable =
        isCreation(operation) && ancestors(path).some((dir) => plan.writeSubtrees.has(dir));
      if (!creatable) return resolution(false, "unknown-resource", canonical, false);
    } else if (ACCESS_RANK[granted] < ACCESS_RANK[requiredAccess(operation)]) {
      return resolution(false, "rule-deny", canonical, false);
    }

    // (d)/(e) both the plan and the rule must say yes.
    return admits(canonical)
      ? resolution(true, "rule-allow", canonical, true)
      : resolution(false, "rule-deny", canonical, true);
  };

  const decide = (action: ProposedAction): { decision: ScopeDecision; resolved: Resolution } => {
    const resolved = resolve(action);
    const proposed: ProposedAction = Object.freeze({
      operation: action?.operation,
      resource: action?.resource,
    } as ProposedAction);
    const decision: ScopeDecision = Object.freeze({
      allowed: resolved.allowed,
      enforcement: ENFORCEMENT,
      shadowed: SHADOWED,
      action: proposed,
      canonical: resolved.canonical === null ? null : Object.freeze(resolved.canonical),
      reason: resolved.reason,
      policyDigest: manifest.policyDigest,
      workspaceId: manifest.workspace.id,
      groundingRevision: manifest.groundingRevision,
    });
    append(sink, {
      kind: "decision",
      timestamp: clock.now(),
      policyDigest: manifest.policyDigest,
      workspaceIdentity: manifest.workspace.id,
      groundingRevision: manifest.groundingRevision,
      canonicalResourceDecision: `${String(proposed.operation)} ${resolved.canonical?.resource ?? "-"} ${
        resolved.allowed ? "allow" : "deny"
      } ${resolved.reason}`,
      enforcement: ENFORCEMENT,
      shadowed: SHADOWED,
      principalContext: manifest.principal,
    });
    return { decision, resolved };
  };

  return Object.freeze({
    manifest,
    allows(action: ProposedAction): ScopeDecision {
      return decide(action).decision;
    },
    explain(action: ProposedAction): ScopeExplanation {
      const { decision, resolved } = decide(action);
      // Denied before the rule ran ⇒ there is no rule trace to show (pin 5).
      if (!resolved.ruleConsulted || resolved.canonical === null) {
        return Object.freeze({ decision, rule: null });
      }
      let trace: Explanation | null;
      try {
        trace = explainForm(template.paper, embed(resolved.canonical));
      } catch {
        trace = null;
      }
      return Object.freeze({ decision, rule: trace });
    },
  });
}
