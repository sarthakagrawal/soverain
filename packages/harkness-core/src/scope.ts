/**
 * The scope template algebra: inert policy templates, their composition, and
 * pure membership. Composition grants nothing.
 *
 * Contract: specs/contracts/m3-interfaces.rn §1.2 (binding, ADR-0006) — the
 * field restriction to `{operation, resource}` (pin 1), the canonical WorkAtom
 * embedding used by `matches` (pin 2), the contractual HK001 throw (pin 3), the
 * neutral element (pin 4), and guidance by clause identity (pin 5); §4 for the
 * HK codes.
 * Normative: harkness-grounding-1.0 ("pure ArkType membership through
 * `matches()`" — membership is not authority); authority-model-1.0 §4.2
 * (composition can only narrow) and §7 invariants 2, 3, 9; kernel-1.0 §4/§5
 * (the brand-preserving combinators; composition never rebrands).
 *
 * Pure module: no IO of any kind (§0 purity). Nothing here consults a
 * filesystem, a registry, a clock or a workspace — `matches` answers template
 * membership and nothing more. `ground()` (src/ground.ts) is the only authority
 * transition, and every template-typed value that reaches a run/enforce entry
 * point throws HK001 instead of deciding.
 *
 * ArkType appears only at `parseScopeTemplate`, the one hostile-input boundary;
 * every other path is a plain typed function over already-validated data.
 */
import { type } from "arktype";

import {
  all as allRule,
  and as andForm,
  compoundNounPattern,
  evaluateForm,
  exclude as excludeForm,
  inSet,
  never as neverRule,
  normalize,
  or as orForm,
  paper,
  parseRule,
} from "@soverain/soverain-kernel";
import type {
  ArtifactId,
  CompoundNoun,
  FormExpr,
  KernelIssue,
  LabelId,
  MethodId,
  OperationId,
  Paper,
  ProcessId,
  ResourceId,
  Rule,
  WorkAtom,
  WorkAtomId,
} from "@soverain/soverain-kernel";

import { HarknessError, UNGROUNDED_SCOPE_ERROR } from "./types.js";
import type { HkIssue, ProposedAction, ScopeTemplate } from "./types.js";

// --- §1.2 the declared surface ----------------------------------------------

export interface ScopeTemplateInput {
  /** Kernel compound-noun grammar. */
  readonly noun: string;
  /** Non-empty. */
  readonly guidance: string;
  /** List sugar → `in("operation", list)`. */
  readonly operations: readonly string[] | Rule;
  /** Rule over the field `"resource"` only. */
  readonly resources: Rule;
}

export type ScopeTemplateOutcome =
  | { readonly ok: true; readonly template: ScopeTemplate }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

// --- the two fields a scope template may speak about (pin 1) ----------------
//
// A scope is a statement about *what operation on what resource*. Every other
// WorkAtom field — `process`, `method`, `id`, `before`, `after`, and both set
// fields — is outside the sort, so a rule naming one is a malformed template
// (HK002) rather than a clause that quietly never fires.

type Path = readonly (string | number)[];

function issue(path: Path, message: string): HkIssue {
  return Object.freeze({ code: "HK002" as const, path: Object.freeze([...path]), message });
}

function describe(value: unknown): string {
  const kind = typeof value;
  if (kind === "string" || kind === "number" || kind === "boolean" || value === null) {
    return JSON.stringify(value) ?? String(value);
  }
  return kind;
}

/** True for a plain JSON object — a class instance is not one. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Walks an already-typed rule and records every reference outside
 * `{operation, resource}`. Exhaustive over the closed DSL, so a future rule op
 * is a compile error here rather than an unchecked hole in the restriction.
 */
function checkFields(rule: Rule, path: Path, issues: HkIssue[]): void {
  switch (rule.op) {
    case "always":
    case "never":
      return;
    case "eq":
    case "in":
    case "glob":
    case "prefix":
      if (rule.field !== "operation" && rule.field !== "resource") {
        issues.push(
          issue(
            [...path, "field"],
            `scope rules may reference only "operation" and "resource"; got ${describe(rule.field)}`,
          ),
        );
      }
      return;
    case "has":
      issues.push(
        issue(
          [...path, "field"],
          `scope rules may not reference set fields; got "has" on ${describe(rule.field)}`,
        ),
      );
      return;
    case "all":
    case "any":
      rule.rules.forEach((operand, index) => checkFields(operand, [...path, "rules", index], issues));
      return;
    case "not":
      checkFields(rule.rule, [...path, "rule"], issues);
      return;
  }
}

// --- shared validation of the four input positions ---------------------------

function checkNoun(value: unknown, issues: HkIssue[]): CompoundNoun | undefined {
  if (typeof value !== "string" || !compoundNounPattern.test(value)) {
    issues.push(issue(["noun"], `invalid compound noun: ${describe(value)}`));
    return undefined;
  }
  return value as CompoundNoun;
}

function checkGuidance(value: unknown, issues: HkIssue[]): string | undefined {
  if (typeof value !== "string" || value.length === 0) {
    issues.push(issue(["guidance"], "guidance must be a non-empty string"));
    return undefined;
  }
  return value;
}

/**
 * Accepts an already-typed rule from the kernel constructors. The parse
 * boundary never routes through here — `parseRule` owns hostile input, and its
 * `in` rules carry a `Set` that no JSON literal can express.
 */
function checkRule(value: unknown, path: Path, issues: HkIssue[]): Rule | undefined {
  if (!isPlainObject(value) || typeof value["op"] !== "string") {
    issues.push(issue(path, `expected a rule object, got ${describe(value)}`));
    return undefined;
  }
  const before = issues.length;
  checkFields(value as unknown as Rule, path, issues);
  return issues.length === before ? (value as unknown as Rule) : undefined;
}

/** List sugar (§1.2): `["fs.read", …]` becomes `in("operation", …)`. */
function checkOperations(value: unknown, issues: HkIssue[]): Rule | undefined {
  if (!Array.isArray(value)) return checkRule(value, ["operations"], issues);
  let sound = true;
  value.forEach((element: unknown, index: number) => {
    if (typeof element !== "string") {
      sound = false;
      issues.push(issue(["operations", index], `expected an operation string, got ${describe(element)}`));
    }
  });
  return sound ? inSet("operation", value as readonly string[]) : undefined;
}

/**
 * The atom every template is built from. `operations` and `resources` are two
 * clauses of one conjunction, and the whole atom keeps its `guidance` verbatim
 * so that composition can carry it by identity (pin 5).
 */
function makePaper(noun: CompoundNoun, guidance: string, operations: Rule, resources: Rule): Paper {
  return paper({ noun, rule: allRule(operations, resources), guidance });
}

function template(paperForm: Paper): ScopeTemplate {
  return Object.freeze({ paper: paperForm });
}

// --- §1.2 scope() ------------------------------------------------------------

/**
 * Builds an inert policy template. Programmer misuse — a bad noun, empty
 * guidance, or any rule reaching outside `{operation, resource}` — throws
 * `HarknessError` HK002 (§0 error style: this is a construction path, not a
 * decision path).
 */
export function scope(input: ScopeTemplateInput): ScopeTemplate {
  const issues: HkIssue[] = [];
  if (typeof input !== "object" || input === null) {
    throw new HarknessError("HK002", `expected a scope template input, got ${describe(input)}`);
  }
  const noun = checkNoun(input.noun, issues);
  const guidance = checkGuidance(input.guidance, issues);
  const operations = checkOperations(input.operations, issues);
  const resources = checkRule(input.resources, ["resources"], issues);
  if (noun === undefined || guidance === undefined || operations === undefined || resources === undefined) {
    throw new HarknessError("HK002", `invalid scope template: ${issues.map((e) => e.message).join("; ")}`);
  }
  return template(makePaper(noun, guidance, operations, resources));
}

// --- §1.2 composition (invariants 2, 3, 9) -----------------------------------
//
// Each combinator is the corresponding brand-preserving kernel operation over
// the operands' Papers, so the result is still a Paper (kernel-1.0: composition
// never rebrands) and every atom keeps its own clause — `andScope(x, y)` holds
// both guidance strings intact and nothing joins prose (pin 5, invariant 9).

/** Conjunction: admits only what both operands admit (invariant 2). */
export function andScope(x: ScopeTemplate, y: ScopeTemplate): ScopeTemplate {
  return template(andForm(x.paper, y.paper));
}

/**
 * Union. Deliberately a *visibly distinct* constructor (invariant 3): widening
 * is never a side effect of composing, it is something a caller must name.
 */
export function orScope(x: ScopeTemplate, y: ScopeTemplate): ScopeTemplate {
  return template(orForm(x.paper, y.paper));
}

/** Subtraction `x − y`: admits the `x`-actions `y` does not admit. */
export function excludeScope(x: ScopeTemplate, y: ScopeTemplate): ScopeTemplate {
  return template(excludeForm(x.paper, y.paper));
}

// --- §1.2.4 the neutral element ----------------------------------------------

/** Pinned by the contract; `ground()` rejects any template still carrying it. */
const NEUTRAL_NOUN = "neutral-base";

/**
 * The placeholder clause. `rule: never` keeps it fail-closed inside `matches`,
 * so an unreplaced neutral element admits nothing rather than everything; it
 * composes normally, and `ground()` refuses it with HK003.
 */
export const neutralScope: ScopeTemplate = template(
  paper({
    noun: NEUTRAL_NOUN as CompoundNoun,
    rule: neverRule,
    guidance: "Neutral placeholder: admits nothing. Replace this clause before grounding.",
  }),
);

function hasNeutralAtom(expr: FormExpr): boolean {
  switch (expr.op) {
    case "atom":
      return expr.value.noun === NEUTRAL_NOUN;
    case "all":
    case "any":
      return expr.forms.some(hasNeutralAtom);
    case "not":
      return hasNeutralAtom(expr.form);
  }
}

/**
 * Detects the neutral element anywhere in a composition. Normalizing first
 * means flattening, dedup and operand order cannot hide the placeholder from
 * the fail-closed check in `ground()`.
 */
export function containsNeutral(templateValue: ScopeTemplate): boolean {
  return hasNeutralAtom(normalize(templateValue.paper));
}

// --- §1.2.2 the pinned WorkAtom embedding ------------------------------------

const NO_LABELS: ReadonlySet<LabelId> = Object.freeze(new Set<LabelId>()) as ReadonlySet<LabelId>;
const NO_EVIDENCE: ReadonlySet<ArtifactId> = Object.freeze(
  new Set<ArtifactId>(),
) as ReadonlySet<ArtifactId>;

/** The canonical embedding, verbatim from pin 2. Every field is fixed. */
function embed(action: ProposedAction): WorkAtom {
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

/**
 * Pure membership: does this template's extension contain the embedded action?
 *
 * Registry- and workspace-blind by construction — no path is resolved, no
 * snapshot is consulted, no principal is involved. **This is not an authority
 * decision.** A `true` here says the template *describes* the action, not that
 * anyone may perform it; only a grounded scope decides that.
 */
export function matches(templateValue: ScopeTemplate, action: ProposedAction): boolean {
  return evaluateForm(templateValue.paper, embed(action));
}

// --- §1.2.3 the contractual throw --------------------------------------------

/**
 * The pinned exception to "decision paths never throw": asking an ungrounded
 * template to decide is programmer misuse, and answering it at all would be a
 * soft escalation. The message is byte-contractual — conformance compares with
 * `===`, so it is `UNGROUNDED_SCOPE_ERROR` itself and never a reworded copy.
 */
export function templateAllows(_template: ScopeTemplate): never {
  throw new HarknessError("HK001", UNGROUNDED_SCOPE_ERROR);
}

// --- §1.2 the hostile-input boundary -----------------------------------------

const envelopeSchema = type({
  noun: "unknown",
  guidance: "unknown",
  operations: "unknown",
  resources: "unknown",
});

const operationListSchema = type("string[]");

/**
 * Every kernel issue is an HK002 here: from a template author's point of view
 * a function in a rule, an unknown op and a bad glob are the same failure —
 * this is not a well-formed template.
 */
function liftKernelIssues(errors: readonly KernelIssue[], path: Path, issues: HkIssue[]): void {
  for (const error of errors) issues.push(issue([...path, ...error.path], error.message));
}

function parseRuleAt(value: unknown, path: Path, issues: HkIssue[]): Rule | undefined {
  const outcome = parseRule(value);
  if (!outcome.ok) {
    liftKernelIssues(outcome.errors, path, issues);
    return undefined;
  }
  const before = issues.length;
  checkFields(outcome.rule, path, issues);
  return issues.length === before ? outcome.rule : undefined;
}

/**
 * The one place hostile input enters. Accepts plain `ScopeTemplateInput`-shaped
 * JSON — rules as literals such as `{ op: "prefix", field: "resource", value:
 * "src/" }` — and returns an outcome rather than throwing, because the caller
 * is a boundary and not a programmer. Functions and closures are rejected
 * (`parseRule`'s closedness scan), as is any field outside `{operation,
 * resource}`.
 */
export function parseScopeTemplate(value: unknown): ScopeTemplateOutcome {
  const issues: HkIssue[] = [];
  const envelope = envelopeSchema(value);
  if (envelope instanceof type.errors) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([issue([], `expected a scope template object: ${envelope.summary}`)]),
    } as const);
  }

  const noun = checkNoun(envelope.noun, issues);
  const guidance = checkGuidance(envelope.guidance, issues);

  const rawOperations: unknown = envelope.operations;
  let operations: Rule | undefined;
  if (Array.isArray(rawOperations)) {
    const list = operationListSchema(rawOperations);
    if (list instanceof type.errors) {
      issues.push(issue(["operations"], `expected an array of operation strings: ${list.summary}`));
    } else {
      operations = inSet("operation", list);
    }
  } else {
    operations = parseRuleAt(rawOperations, ["operations"], issues);
  }

  const resources = parseRuleAt(envelope.resources, ["resources"], issues);

  if (noun === undefined || guidance === undefined || operations === undefined || resources === undefined) {
    if (issues.length === 0) issues.push(issue([], "not a well-formed scope template"));
    return Object.freeze({ ok: false, errors: Object.freeze(issues) } as const);
  }
  return Object.freeze({
    ok: true,
    template: template(makePaper(noun, guidance, operations, resources)),
  } as const);
}
