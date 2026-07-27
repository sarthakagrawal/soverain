/**
 * The kernel evaluator: `evaluate` / `evaluateForm`, `normalize`, `compileForm`,
 * extension comparison, `explain`, and the brand-preserving combinators.
 *
 * Contract: specs/contracts/m1-interfaces.md §2.3 (binding, ADR-0005) for the
 * public surface, the normalization pins, and the conformance properties.
 * Normative: specs/normative/kernel-1.0.md §2 (`evaluate : Rule × WorkAtom →
 * Boolean`, total and pure), §4 (the five forms are isomorphic; compilation is a
 * Boolean-algebra homomorphism onto `P(Ωσ)`), §8 (computational consequences,
 * including the snapshot boundary that KR010 guards).
 *
 * Pure module: no IO of any kind. Every path here is a plain typed function over
 * data that has already crossed the `src/rule.ts` hostile-input boundary, so no
 * ArkType appears in this file.
 */
import type { Rule, ScalarField, SetField, WorkAtom } from "./types.ts";
import { matchGlobV1 } from "./rule.ts";

// --- field access ------------------------------------------------------------
//
// The two accessors are the only place the WorkAtom shape is destructured. Both
// switches are exhaustive over their closed field union, so adding a field to
// §2.1 is a compile error here rather than a silent `undefined`.

/** The (possibly null) value of a scalar field. Brands erase to `string`. */
function scalarValue(atom: WorkAtom, field: ScalarField): string | null {
  switch (field) {
    case "id":
      return atom.id;
    case "process":
      return atom.process;
    case "resource":
      return atom.resource;
    case "operation":
      return atom.operation;
    case "method":
      return atom.method;
    case "before":
      return atom.before;
    case "after":
      return atom.after;
  }
}

/** The (never null) value of a set field. */
function setValue(atom: WorkAtom, field: SetField): ReadonlySet<string> {
  switch (field) {
    case "labels":
      return atom.labels;
    case "evidence":
      return atom.evidence;
  }
}

// --- §2.3 evaluate -----------------------------------------------------------

/**
 * Total, pure, deterministic. Pinned semantics (§2.2 of the contract):
 * `eq`/`in` compare with `===` and admit `null`; `glob`/`prefix`/`has` against a
 * `null` field value are `false`; rule-level `all([])` is `true` and `any([])`
 * is `false`; `glob` delegates to `matchGlobV1` — the glob-v1 semantics live in
 * `src/rule.ts` and are never re-implemented here.
 */
export function evaluate(rule: Rule, atom: WorkAtom): boolean {
  switch (rule.op) {
    case "always":
      return true;
    case "never":
      return false;
    case "eq":
      return scalarValue(atom, rule.field) === rule.value;
    case "in":
      return rule.values.has(scalarValue(atom, rule.field));
    case "has":
      return setValue(atom, rule.field).has(rule.value);
    case "all":
      return rule.rules.every((operand) => evaluate(operand, atom));
    case "any":
      return rule.rules.some((operand) => evaluate(operand, atom));
    case "not":
      return !evaluate(rule.rule, atom);
    case "glob": {
      const value = scalarValue(atom, rule.field);
      return value !== null && matchGlobV1(rule.pattern, value);
    }
    case "prefix": {
      const value = scalarValue(atom, rule.field);
      return value !== null && value.startsWith(rule.value);
    }
  }
}
