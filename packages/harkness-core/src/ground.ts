/**
 * `ground()` — the one authority transition, and `compileTemplate()`, the pure
 * compilation that precedes it.
 *
 * Contract: specs/contracts/m3-interfaces.rn §1.3 (binding, ADR-0006) — the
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
  HkCode,
  HkIssue,
  KnownOperation,
  PrincipalContext,
  ProposedAction,
  ProtectedManifest,
  ResourceEntry,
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

// {<--- t3 repair: canonical JSON shared by universeDigest, planDigest and manifestDigest below.
// Byte-for-byte the same algorithm as harkness-run's private `canonicalJson`
// (landlock-subset.ts:386-393) — sorted keys by code point, `JSON.stringify` escaping, no whitespace —
// so a correct broker's planDigest and this module's local recomputation agree exactly. Duplicated
// rather than imported: harkness-core must not depend on harkness-run. `compareCodePoints` is already
// declared below (§1.3.2, used by `requiredEffects`) and is reused here rather than redeclared. ^why>}

/**
 * {<STRICT, and the strictness is load-bearing rather than fastidious.  `JSON.stringify` returns
 * `undefined` — the VALUE, which template-literals then render as the four characters `undefined` —
 * for a function, for `undefined`, and for a symbol. An earlier draft passed that straight through, so
 * `{run: () => {}}` and `{run: undefined}` and `{run: Symbol()}` all digested identically, and a
 * `Date` digested as `{}`. A digest that cannot distinguish a function from a missing field is not a
 * digest of the value it claims to cover, and `verifyManifest` would happily certify a manifest
 * carrying executable behaviour.  So anything that is not plain JSON data THROWS. `verifyManifest`
 * already maps an inert-data failure to an HK008 diagnostic, and `ground()` never reaches this with an
 * unvalidated value because `planFieldsOf`, `universeOf` and `workspaceOf` refuse a malformed grant
 * before the digest is taken. ^contract>}
 */
function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  const kind = typeof value;
  if (kind === "function" || kind === "undefined" || kind === "symbol" || kind === "bigint") {
    throw new HarknessError("HK009", `a ${kind} value cannot appear in a canonically digested record`);
  }
  if (kind === "number") {
    if (!Number.isFinite(value as number)) {
      throw new HarknessError("HK009", "a non-finite number cannot appear in a canonically digested record");
    }
    return JSON.stringify(value) as string;
  }
  if (kind !== "object") return JSON.stringify(value) as string;
  if (Array.isArray(value)) {
    // {<Only dense native arrays of own enumerable data slots are attested. Inspect descriptors before reading values; never invoke array methods or accessors. ^invariant ^inert-data>}
    if (Object.getPrototypeOf(value) !== Array.prototype || Object.getOwnPropertySymbols(value).length > 0) {
      throw new HarknessError("HK009", "only native arrays without symbol keys can appear in a canonically digested record");
    }
    const descriptors = Object.getOwnPropertyDescriptors(value as object);
    const length = descriptors["length"]?.value as unknown;
    if (typeof length !== "number" || !Number.isSafeInteger(length) || length < 0 || Object.getOwnPropertyNames(value).length !== length + 1) {
      throw new HarknessError("HK009", "arrays must be dense and carry no extra properties in a canonically digested record");
    }
    const elements: string[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = descriptors[String(index)];
      if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) {
        throw new HarknessError("HK009", "array slots must be own enumerable data properties in a canonically digested record");
      }
      elements.push(canonicalJson(descriptor.value));
    }
    return `[${elements.join(",")}]`;
  }
  const prototype: unknown = Object.getPrototypeOf(value as object);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new HarknessError("HK009", "only plain objects can appear in a canonically digested record");
  }
  const names = Object.getOwnPropertyNames(value as object);
  if (Object.getOwnPropertySymbols(value as object).length > 0) {
    throw new HarknessError("HK009", "symbol-keyed properties cannot appear in a canonically digested record");
  }
  const entries: [string, unknown][] = [];
  for (const name of names) {
    const descriptor = Object.getOwnPropertyDescriptor(value as object, name);
    if (descriptor === undefined) continue;
    if (descriptor.get !== undefined || descriptor.set !== undefined) {
      throw new HarknessError("HK009", "accessor properties cannot appear in a canonically digested record");
    }
    entries.push([name, descriptor.value]);
  }
  entries.sort(([a], [b]) => compareCodePoints(a, b));
  return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${canonicalJson(held)}`).join(",")}}`;
}

/** {<Every own data value, including a non-enumerable one, must be frozen recursively. Accessors are never invoked. ^invariant ^inert-data>} */
function isDeepFrozen(value: unknown): boolean {
  if (value === null || typeof value !== "object") return true;
  if (!Object.isFrozen(value)) return false;
  return Reflect.ownKeys(value).every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && "value" in descriptor && isDeepFrozen(descriptor.value);
  });
}

function hkIssue(code: HkCode, path: readonly (string | number)[], message: string): HkIssue {
  return Object.freeze({ code, path: Object.freeze([...path]), message });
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

// {<--- the broker grant, read fail-closed ---------------------------------------  The broker is the
// authority, but a grant is still data. It used to read as "nothing granted" when missing or misshapen
// — `stringList`, `accessLevel` and `decisionList` narrowed a malformed grant to the part this module
// could parse. Those three helpers are DELETED rather than left unused, because the narrowing they
// performed is precisely what let four different plans reach one digest (see `planFieldsOf`). A grant
// that cannot be read in full is now refused whole, by `planFieldsOf` and `universeOf`, and nothing in
// this file silently shrinks one again. ^why>}

/**
 * {<`GroundingPlan`'s four broker-computed fields, minus the digest over them (§1.5.4). ^contract>}
 */
export type GroundingPlanFields = Omit<GroundingPlan, "planDigest">;

/**
 * {<FAIL-CLOSED, for the same reason `universeOf` is, and found the same way.  This function used to
 * NARROW the broker's plan — `decisionList` dropped any decision that was not an object or whose
 * `path` was not a string and coerced an unrecognized `access` to `"none"`, while `stringList` dropped
 * non-string entries from the three path lists — and then the plan digest was computed over what
 * survived. Where the broker also CLAIMED a digest, the claim disagreed with the narrowed
 * recomputation and the grant was denied, which hid the hole; but a grant carrying NO claim was
 * digested over the narrowed plan and grounded, so four materially different plans produced one
 * byte-identical manifest. That is the t3 defect a third time.  A plan this module cannot read in full
 * is therefore a REFUSAL. `null` means deny, and the narrowing helpers below are no longer reachable
 * from here. ^contract>}
 */
function planFieldsOf(plan: unknown): GroundingPlanFields | null {
  if (typeof plan !== "object" || plan === null) return null;
  const raw = plan as Record<string, unknown>;

  const rawDecisions: unknown = raw["decisions"];
  if (!Array.isArray(rawDecisions)) return null;
  const decisions: CanonicalResourceDecision[] = [];
  for (const entry of rawDecisions as readonly unknown[]) {
    if (typeof entry !== "object" || entry === null) return null;
    const path: unknown = (entry as Record<string, unknown>)["path"];
    const access: unknown = (entry as Record<string, unknown>)["access"];
    if (typeof path !== "string") return null;
    if (access !== "none" && access !== "read" && access !== "write") return null;
    decisions.push({ path, access });
  }

  const lists: Record<"writeSubtrees" | "listableDirs" | "deniedSymlinks", string[]> = {
    writeSubtrees: [],
    listableDirs: [],
    deniedSymlinks: [],
  };
  for (const key of ["writeSubtrees", "listableDirs", "deniedSymlinks"] as const) {
    const value: unknown = raw[key];
    if (!Array.isArray(value)) return null;
    for (const entry of value as readonly unknown[]) {
      if (typeof entry !== "string") return null;
      lists[key].push(entry);
    }
  }

  return freezeDeep({
    decisions,
    writeSubtrees: lists.writeSubtrees,
    listableDirs: lists.listableDirs,
    deniedSymlinks: lists.deniedSymlinks,
  });
}

/**
 * {<Whatever the broker's grant *claims* its plan digest is, read fail-closed: `undefined` when the
 * field is absent or not a string, never `""`. This value is compared against — never stored as — the
 * local recomputation (see the fail-closed check in `ground()` below). ^contract>}
 */
function claimedPlanDigestOf(plan: unknown): string | undefined {
  const raw = (typeof plan === "object" && plan !== null ? plan : {}) as Record<string, unknown>;
  const digest: unknown = raw["planDigest"];
  return typeof digest === "string" ? digest : undefined;
}

/**
 * {<sha256 of the canonical JSON of the four plan fields — reproduces harkness-run's `planDigest()`
 * (landlock-subset.ts:401-413) byte for byte for a correct broker, via the shared `canonicalJson`
 * above. Exported so consumers and conformance tests can recompute it independently of `ground()`.
 * ^contract>}
 */
export function planDigest(fields: GroundingPlanFields): string {
  return sha256Hex(
    canonicalJson({
      decisions: fields.decisions,
      writeSubtrees: fields.writeSubtrees,
      listableDirs: fields.listableDirs,
      deniedSymlinks: fields.deniedSymlinks,
    }),
  );
}

// {<--- t3 repair: the resource universe, digested ------------------------------
// `BrokerGrant.universe` (§1.3's declared surface) enters grounding, is used to compute the plan, and
// — before this repair — was never recorded anywhere in `ProtectedManifest`. Read fail-closed for the
// same reason `grant.plan` is: `Broker` is an injected interface an external implementer satisfies at
// runtime, and TypeScript's structural types are not a runtime guarantee. ^why>}

/**
 * {<FAIL-CLOSED, and the reason is the whole point of the universe digest.  An earlier draft of this
 * repair SANITIZED the grant's universe — dropping an entry whose `path` was not a string or whose
 * `kind` was not `"file"` or `"directory"` — and then digested what survived. That reintroduced, on
 * the malformed path, exactly the defect t3 was filed to remove:  1. `ground()` stored the digest of
 * the SANITIZED universe while the exported `universeDigest()` digests its argument as given, so an
 * independent re-verification against the universe actually granted DISAGREED with the manifest — the
 * one operation ADR-0051 exists to make possible, failing on the one input where it matters. 2. Two
 * different granted universes — one carrying a dropped entry, one without it — produced the SAME
 * `universeDigest`, which is the indistinguishability the whole repair is against.  So a universe this
 * module cannot read in full is a REFUSAL, not a subset. `null` here means "deny the grounding",
 * consistent with the plan-digest rule below and with authority-model §4: refuse before authority is
 * computed. ^contract>}
 */
/**
 * {<`workspace` and `groundingRevision` cross the same seam as the plan and the universe, and were the
 * last two fields `ground()` copied out of the grant without reading them. A function on `workspace`
 * survived into the frozen manifest, and `groundingRevision` could be a number; both then entered the
 * digest. Same rule as everything else on this seam: read it, or refuse it. ^contract>}
 */
function workspaceOf(grant: BrokerGrant): WorkspaceIdentity | null {
  const workspace: unknown = grant.workspace;
  if (typeof workspace !== "object" || workspace === null) return null;
  const raw = workspace as Record<string, unknown>;
  const id: unknown = raw["id"];
  const canonicalRoot: unknown = raw["canonicalRoot"];
  if (typeof id !== "string" || typeof canonicalRoot !== "string") return null;
  return freezeDeep({ id, canonicalRoot });
}

function universeOf(grant: BrokerGrant): ResourceUniverse | null {
  const universe: unknown = grant.universe;
  if (typeof universe !== "object" || universe === null) return null;
  const raw = universe as Record<string, unknown>;

  const rawEntries: unknown = raw["entries"];
  if (!Array.isArray(rawEntries)) return null;
  const entries: ResourceEntry[] = [];
  for (const entry of rawEntries as readonly unknown[]) {
    if (typeof entry !== "object" || entry === null) return null;
    const path: unknown = (entry as Record<string, unknown>)["path"];
    const kind: unknown = (entry as Record<string, unknown>)["kind"];
    if (typeof path !== "string") return null;
    if (kind !== "file" && kind !== "directory") return null;
    entries.push({ path, kind });
  }

  const rawDenied: unknown = raw["deniedSymlinks"];
  if (!Array.isArray(rawDenied)) return null;
  // {<Retain each validated value during the first iteration; a changing array accessor or iterator cannot replace it during a second pass. ^invariant ^snapshot>}
  const deniedSymlinks: string[] = [];
  for (const denied of rawDenied as readonly unknown[]) {
    if (typeof denied !== "string") return null;
    deniedSymlinks.push(denied);
  }

  return freezeDeep({ entries, deniedSymlinks });
}

/**
 * {<Canonical encoding of a `ResourceUniverse`: `entries` sorted by path as `{path, kind}`,
 * `deniedSymlinks` sorted — sorted here regardless of the input's own order, so the digest does not
 * depend on a broker's iteration order. ^contract>}
 */
function canonicalUniverse(universe: ResourceUniverse): string {
  const entries = [...universe.entries]
    .map((entry) => ({ path: entry.path, kind: entry.kind }))
    .sort((a, b) => compareCodePoints(a.path, b.path));
  const deniedSymlinks = [...universe.deniedSymlinks].sort(compareCodePoints);
  return canonicalJson({ entries, deniedSymlinks });
}

/**
 * {<sha256 hex over the canonical encoding of the resource universe a scope was grounded against — the
 * field `ProtectedManifest` lacked entirely before this repair. Exported so consumers and conformance
 * tests can recompute it. ^contract>}
 */
export function universeDigest(universe: ResourceUniverse): string {
  return sha256Hex(canonicalUniverse(universe));
}

// {<--- t3 repair: the manifest's own digest and identity ------------------------ ^why>}

/**
 * {<The seven fields `digest` is computed over — everything but `digest`, `identity` and the
 * `groundedAt` clock stamp. ^contract>}
 */
export interface ManifestProjectionFields {
  readonly policyDigest: string;
  readonly workspace: WorkspaceIdentity;
  readonly groundingRevision: string;
  readonly plan: GroundingPlan;
  readonly principal: PrincipalContext;
  readonly enforcement: EnforcementMode;
  readonly universeDigest: string;
}

/**
 * {<COMPILE-TIME GUARD. `manifestProjection` names its fields by hand, so a field added to
 * `ProtectedManifest` would fall outside `digest` silently — the record would gain an uncovered field
 * and nothing would fail. This mapping makes that a type error instead: add a field to
 * `ProtectedManifest` and `tsc` refuses this literal until the projection is updated too. ^contract>}
 */
type TimelessKey = Exclude<keyof ProtectedManifest, "groundedAt" | "digest" | "identity">;
const TIMELESS_KEYS: Record<TimelessKey, true> = Object.freeze({
  policyDigest: true,
  workspace: true,
  groundingRevision: true,
  plan: true,
  principal: true,
  enforcement: true,
  universeDigest: true,
});

function manifestProjection(value: ManifestProjectionFields): Record<string, unknown> {
  void TIMELESS_KEYS;
  return {
    policyDigest: value.policyDigest,
    workspace: value.workspace,
    groundingRevision: value.groundingRevision,
    plan: value.plan,
    principal: value.principal,
    enforcement: value.enforcement,
    universeDigest: value.universeDigest,
  };
}

/**
 * {<sha256 of the canonical JSON of the manifest's timeless projection — mirrors sprint-core's
 * `manifestDigest` (manifest.ts:212-214) exactly, one package over. Accepts any value with at least
 * these seven fields, so a full `ProtectedManifest` (which also carries `groundedAt`, `digest`,
 * `identity`) can be passed straight through for recomputation, as `verifyManifest` does. ^contract>}
 */
export function manifestDigest(value: ManifestProjectionFields): string {
  return sha256Hex(canonicalJson(manifestProjection(value)));
}

export type ManifestOutcome =
  | { readonly ok: true; readonly manifest: ProtectedManifest }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

/**
 * {<Mirrors sprint-core's `verifyManifest` (manifest.ts:227-254) field for field: deep-frozen check,
 * object check, shape check, recompute, compare `digest` AND `identity`, and a clear diagnostic
 * (HK009) on mismatch. HK008 is the shape/freeze-check code; HK009 is the digest/identity-mismatch
 * code — both new with this repair (see the doc comment on `HkCode` in types.ts for why they are
 * declared rather than reusing an existing code). ^contract>}
 */
const MANIFEST_KEYS: readonly string[] = Object.freeze([
  "policyDigest",
  "workspace",
  "groundingRevision",
  "plan",
  "principal",
  "enforcement",
  "universeDigest",
  "groundedAt",
  "digest",
  "identity",
]);

export function verifyManifest(value: unknown): ManifestOutcome {
  // {<FIRST, before any field is read for its meaning: is this inert data at all? A frozen object can
  // still carry a non-configurable ACCESSOR, and an accessor is a function — so a "frozen" manifest
  // could return the real plan for the reads the verifier makes and a different plan on the next read,
  // verifying clean and then presenting something else to enforcement. `canonicalJson` throws on
  // accessors, functions and foreign prototypes; running it here, and mapping the throw to a diagnostic,
  // is what makes "verified" mean the value cannot change its answer. `verifyVisa` already refuses
  // exactly this; the two verifiers in this package now agree. ^why>}
  try {
    canonicalJson(value);
  } catch (error) {
    return {
      ok: false,
      errors: [hkIssue("HK008", [], `protected manifest is not inert data: ${error instanceof Error ? error.message : String(error)}`)],
    };
  }
  if (!isDeepFrozen(value)) {
    return { ok: false, errors: [hkIssue("HK008", [], "protected manifest and every reachable value must be frozen")] };
  }
  if (value === null || typeof value !== "object") {
    return { ok: false, errors: [hkIssue("HK008", [], "protected manifest must be an object")] };
  }
  // {<An extra field is unattested data on a record the verifier is about to call verified: the digest
  // covers seven named fields, so anything else rides along uncovered. Refuse it rather than certify it.
  // ^invariant ^closed-shape>}
  const keys = Reflect.ownKeys(value);
  if (keys.length !== MANIFEST_KEYS.length || !keys.every((key) => typeof key === "string" && MANIFEST_KEYS.includes(key))) {
    return { ok: false, errors: [hkIssue("HK009", [], "protected manifest carries fields outside its declared shape")] };
  }
  const candidate = value as Partial<ProtectedManifest>;
  if (
    typeof candidate.policyDigest !== "string" ||
    typeof candidate.workspace !== "object" ||
    candidate.workspace === null ||
    typeof candidate.groundingRevision !== "string" ||
    typeof candidate.plan !== "object" ||
    candidate.plan === null ||
    typeof candidate.principal !== "object" ||
    candidate.principal === null ||
    typeof candidate.enforcement !== "string" ||
    typeof candidate.universeDigest !== "string" ||
    typeof candidate.groundedAt !== "string" ||
    typeof candidate.digest !== "string" ||
    typeof candidate.identity !== "string"
  ) {
    return { ok: false, errors: [hkIssue("HK009", [], "invalid protected manifest shape")] };
  }
  let recomputed: string;
  try {
    recomputed = manifestDigest(candidate as ProtectedManifest);
  } catch (error) {
    return { ok: false, errors: [hkIssue("HK009", [], error instanceof Error ? error.message : String(error))] };
  }
  if (recomputed !== candidate.digest || candidate.identity !== `visa:${candidate.digest}`) {
    return {
      ok: false,
      errors: [hkIssue("HK009", ["digest"], "protected manifest digest does not match its frozen fields")],
    };
  }
  return { ok: true, manifest: candidate as ProtectedManifest };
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

  // {<Fail-closed rule (t3, option A): the plan digest stored is ALWAYS the one recomputed here, over
  // the plan's own four fields. If the broker's grant claimed a `planDigest` and it disagrees with that
  // recomputation, the broker is lying about (or has corrupted) the plan it granted — grounding is
  // denied, exactly like any other broker-side defect, rather than the manifest silently recording
  // either the lie or an overwritten value. ^why>}
  // {<Validate and compare the same captured plan; a broker accessor must not substitute a different digest claim on a second read. ^invariant ^snapshot>}
  const rawPlan: unknown = grant.plan;
  const planFields = planFieldsOf(rawPlan);
  if (planFields === null) {
    return denied(
      [
        hkIssue(
          "HK009",
          ["plan"],
          'broker grant carries a malformed grounding plan (decisions must each be {path: string, access: "none" | "read" | "write"}; writeSubtrees, listableDirs and deniedSymlinks must be string arrays)',
        ),
      ],
      compiled.digest,
      "HK009",
    );
  }
  const localPlanDigest = planDigest(planFields);
  const claimedPlanDigest = claimedPlanDigestOf(rawPlan);
  if (claimedPlanDigest !== undefined && claimedPlanDigest !== localPlanDigest) {
    return denied(
      [
        hkIssue(
          "HK009",
          ["plan", "planDigest"],
          `broker-claimed plan digest ${claimedPlanDigest} disagrees with the locally recomputed digest ${localPlanDigest}`,
        ),
      ],
      compiled.digest,
      "HK009",
    );
  }
  const plan: GroundingPlan = freezeDeep({ ...planFields, planDigest: localPlanDigest });

  // {<t3 field 1: the universe itself, digested here — never accepted from the broker, and never present
  // anywhere in the pre-repair manifest at all. A universe this module cannot read in full is DENIED
  // rather than silently narrowed, so the digest `ground()` stores is always the digest of exactly what
  // it was granted, and an independent `universeDigest()` over that same universe always reproduces it.
  // ^why>}
  const universe = universeOf(grant);
  if (universe === null) {
    return denied(
      [
        hkIssue(
          "HK009",
          ["universe"],
          "broker grant carries a malformed resource universe (entries must each be {path: string, kind: \"file\" | \"directory\"}, deniedSymlinks must be strings)",
        ),
      ],
      compiled.digest,
      "HK009",
    );
  }
  const uDigest = universeDigest(universe);

  const workspaceIdentity = workspaceOf(grant);
  // {<The revision placed in the manifest is the exact value that passed validation, captured once across the broker seam. ^invariant ^snapshot>}
  const groundingRevision: unknown = grant.groundingRevision;
  if (workspaceIdentity === null || typeof groundingRevision !== "string") {
    return denied(
      [
        hkIssue(
          "HK009",
          ["workspace"],
          "broker grant carries a malformed workspace identity or grounding revision (workspace must be {id: string, canonicalRoot: string}; groundingRevision must be a string)",
        ),
      ],
      compiled.digest,
      "HK009",
    );
  }

  // {<The digest is taken over the FROZEN clone, never over the draft as assembled. Digesting the draft
  // would read each field once for the hash and again when freezing, so a getter that answered
  // differently between the two reads could make ground() emit a manifest its own verifier rejects.
  // ^why>}
  const draft: ManifestProjectionFields = freezeDeep({
    policyDigest: compiled.digest,
    workspace: workspaceIdentity,
    groundingRevision,
    plan,
    principal: freezeDeep({ principal: principal.principal, tool: principal.tool }),
    enforcement: ENFORCEMENT,
    universeDigest: uDigest,
  });
  let digest: string;
  try {
    digest = manifestDigest(draft);
  } catch (error) {
    return denied(
      [hkIssue("HK009", [], `grant does not canonically digest: ${error instanceof Error ? error.message : String(error)}`)],
      compiled.digest,
      "HK009",
    );
  }
  const manifest: ProtectedManifest = freezeDeep({
    ...draft,
    groundedAt: clock.now(),
    digest,
    identity: `visa:${digest}`,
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
