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
import type {
  Form,
  FormExpr,
  KernelBrand,
  Rule,
  ScalarField,
  SetField,
  SnapshotId,
  WorkAtom,
  WorkAtomId,
  WorkSnapshot,
} from "./types.js";
import { KernelError } from "./types.js";
import { encodeFormExprCanonical, matchGlobV1 } from "./rule.js";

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

// --- §2.3 evaluateForm -------------------------------------------------------

/**
 * The denotation of a composition tree at a single atom: an `atom` node defers
 * to its rule, and the three connectives are ordinary Boolean semantics. Nothing
 * is normalized first — normalization preserves denotation (§4), so evaluating
 * the expression as authored gives the same answer for less work.
 */
export function evaluateForm(expr: FormExpr, atom: WorkAtom): boolean {
  switch (expr.op) {
    case "atom":
      return evaluate(expr.value.rule, atom);
    case "all":
      return expr.forms.every((operand) => evaluateForm(operand, atom));
    case "any":
      return expr.forms.some((operand) => evaluateForm(operand, atom));
    case "not":
      return !evaluateForm(expr.form, atom);
  }
}

// --- §2.3 normalize ----------------------------------------------------------

/** Lexicographic by Unicode code point — not by UTF-16 code unit. */
function compareCodePoints(a: string, b: string): number {
  const left = Array.from(a);
  const right = Array.from(b);
  const shared = Math.min(left.length, right.length);
  for (let index = 0; index < shared; index += 1) {
    const x = left[index]!.codePointAt(0)!;
    const y = right[index]!.codePointAt(0)!;
    if (x !== y) return x < y ? -1 : 1;
  }
  if (left.length === right.length) return 0;
  return left.length < right.length ? -1 : 1;
}

/**
 * Canonicalizes a composition tree. The four pins of §2.3, applied bottom-up so
 * one pass suffices and the result is a fixed point (`normalize ∘ normalize =
 * normalize`):
 *
 * 1. flatten nested same-op `all`/`any`;
 * 2. drop duplicate operands and sort what remains by `encodeFormExprCanonical`
 *    (which is why commutativity and associativity hold on the nose);
 * 3. eliminate double negation;
 * 4. collapse a single-operand `all`/`any` to that operand.
 *
 * FormExpr-level `all`/`any` require ≥1 operand: an empty composition is a
 * programmer error and throws `KernelError` KR006. Rule-level `all()`/`any()`
 * are unaffected — those are the *rule* language's vacuous cases (§2.2).
 */
export function normalize(expr: FormExpr): FormExpr {
  switch (expr.op) {
    case "atom":
      return Object.freeze({ op: "atom", value: expr.value } as const);
    case "not": {
      const inner = normalize(expr.form);
      // Pin 3: ¬¬x = x. `inner` is already normalized, so it is returned as is.
      if (inner.op === "not") return inner.form;
      return Object.freeze({ op: "not", form: inner } as const);
    }
    case "all":
    case "any": {
      if (expr.forms.length === 0) {
        throw new KernelError("KR006", `empty FormExpr composition: ${expr.op}`);
      }
      // Pin 1: normalized operands of the same op contribute their own operands.
      const flattened: FormExpr[] = [];
      for (const operand of expr.forms) {
        const normalized = normalize(operand);
        if (normalized.op === expr.op) flattened.push(...normalized.forms);
        else flattened.push(normalized);
      }
      // Pin 2: dedupe and order by canonical encoding. Two operands are the same
      // operand exactly when they serialize identically.
      const byEncoding = new Map<string, FormExpr>();
      for (const operand of flattened) {
        const encoded = encodeFormExprCanonical(operand);
        if (!byEncoding.has(encoded)) byEncoding.set(encoded, operand);
      }
      const ordered = [...byEncoding.keys()]
        .sort(compareCodePoints)
        .map((encoded) => byEncoding.get(encoded)!);
      // Pin 4: a lone operand is the composition.
      if (ordered.length === 1) return ordered[0]!;
      return Object.freeze({ op: expr.op, forms: Object.freeze(ordered) } as const);
    }
  }
}

// --- §2.3 compilation and extension comparison -------------------------------

/**
 * A form's extension at one frozen snapshot: `Extσ(x) ⊆ Ωσ` (kernel-1.0 §2),
 * carried together with the snapshot id it was computed against so that §8's
 * boundary — "two forms compiled against different snapshots are not compared"
 * — can be enforced rather than merely documented.
 */
export interface CompiledForm {
  readonly snapshot: SnapshotId;
  readonly members: ReadonlySet<WorkAtomId>;
}

/**
 * `compileσ : F → P(Ωσ)`. Because membership is decided atom-by-atom by a
 * denotation-preserving evaluator, this is automatically the Boolean-algebra
 * homomorphism of kernel-1.0 §4: `compileσ(x ∧ y) = compileσ(x) ∩ compileσ(y)`,
 * `∨` ↦ `∪`, and `¬x` ↦ `Ωσ − compileσ(x)`.
 */
export function compileForm(expr: FormExpr, snapshot: WorkSnapshot): CompiledForm {
  const members = new Set<WorkAtomId>();
  for (const atom of snapshot.atoms) {
    if (evaluateForm(expr, atom)) members.add(atom.id);
  }
  return Object.freeze({ snapshot: snapshot.id, members: members as ReadonlySet<WorkAtomId> });
}

/** §8's boundary: comparison is meaningful only within one snapshot. */
function requireSameSnapshot(a: CompiledForm, b: CompiledForm): void {
  if (a.snapshot !== b.snapshot) {
    throw new KernelError(
      "KR010",
      `snapshot mismatch in extension comparison: ${JSON.stringify(a.snapshot)} vs ${JSON.stringify(b.snapshot)}`,
    );
  }
}

/** Extensional equivalence `a ~σ b` (kernel-1.0 §4). Throws KR010 across snapshots. */
export function sameExtension(a: CompiledForm, b: CompiledForm): boolean {
  requireSameSnapshot(a, b);
  if (a.members.size !== b.members.size) return false;
  for (const id of a.members) {
    if (!b.members.has(id)) return false;
  }
  return true;
}

/** Monotone narrowing `a ⊆ b` (kernel-1.0 §8). Throws KR010 across snapshots. */
export function subsetOf(a: CompiledForm, b: CompiledForm): boolean {
  requireSameSnapshot(a, b);
  for (const id of a.members) {
    if (!b.members.has(id)) return false;
  }
  return true;
}

// --- §2.3 explain ------------------------------------------------------------

/** One node of the trace, addressed by its root-relative operand path. */
export interface ExplainNode {
  readonly path: readonly number[];
  readonly op: string;
  readonly verdict: boolean;
}

/** The root verdict plus every node responsible for it (kernel-1.0 §8). */
export interface Explanation {
  readonly verdict: boolean;
  readonly nodes: readonly ExplainNode[];
}

function explainNode(path: readonly number[], op: string, verdict: boolean): ExplainNode {
  return Object.freeze({ path: Object.freeze([...path]), op, verdict });
}

/**
 * Traces one subtree. Each case computes *every* child before combining, so no
 * operand is skipped once the answer is already determined — the explanation is
 * a complete record of the expression, not of one evaluation strategy. Nodes are
 * emitted in pre-order: the node itself, then each operand's subtree in operand
 * order, which makes `path` both the address and the emission order.
 */
function trace(expr: FormExpr, atom: WorkAtom, path: readonly number[]): Explanation {
  switch (expr.op) {
    case "atom": {
      const verdict = evaluate(expr.value.rule, atom);
      return { verdict, nodes: [explainNode(path, expr.op, verdict)] };
    }
    case "all":
    case "any": {
      const children = expr.forms.map((operand, index) => trace(operand, atom, [...path, index]));
      const verdict =
        expr.op === "all"
          ? children.every((child) => child.verdict)
          : children.some((child) => child.verdict);
      return {
        verdict,
        nodes: [explainNode(path, expr.op, verdict), ...children.flatMap((child) => child.nodes)],
      };
    }
    case "not": {
      const child = trace(expr.form, atom, [...path, 0]);
      const verdict = !child.verdict;
      return { verdict, nodes: [explainNode(path, expr.op, verdict), ...child.nodes] };
    }
  }
}

/**
 * Deterministic: identical inputs give a deep-equal Explanation, because the
 * traversal is structural and nothing here consults ambient state. The root
 * verdict always agrees with `evaluateForm` on the same expression and atom, and
 * like `evaluateForm` the expression is traced as authored — normalizing first
 * would reorder operands and so change every path.
 */
export function explain(expr: FormExpr, atom: WorkAtom): Explanation {
  const traced = trace(expr, atom, []);
  return Object.freeze({ verdict: traced.verdict, nodes: Object.freeze(traced.nodes) });
}

// --- §2.3 brand-preserving combinators ---------------------------------------
//
// The five brands share one runtime shape and one set of normalized operations
// (kernel-1.0 §4), so each combinator is literally its §2.3 definition. The
// casts re-apply the operands' brand: rebranding is not offered, and these
// functions are the only sanctioned way to build a composite branded form.

/** `x ∧ y = normalize(all(x, y))`. */
export function and<B extends KernelBrand>(x: Form<B>, y: Form<B>): Form<B> {
  return normalize({ op: "all", forms: [x, y] }) as Form<B>;
}

/** `x ∨ y = normalize(any(x, y))`. */
export function or<B extends KernelBrand>(x: Form<B>, y: Form<B>): Form<B> {
  return normalize({ op: "any", forms: [x, y] }) as Form<B>;
}

/** `x − y = normalize(all(x, not(y)))`. */
export function exclude<B extends KernelBrand>(x: Form<B>, y: Form<B>): Form<B> {
  return normalize({ op: "all", forms: [x, { op: "not", form: y }] }) as Form<B>;
}

/** `¬x = normalize(not(x))`; compiles to the snapshot complement. */
export function notForm<B extends KernelBrand>(x: Form<B>): Form<B> {
  return normalize({ op: "not", form: x }) as Form<B>;
}
