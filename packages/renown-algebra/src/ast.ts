/**
 * `@soverain/renown-algebra` — the `renown-algebra/1` JSON AST (the stable API).
 *
 * Contract: specs/contracts/r2-interfaces.md §1.1 (document shape, arktype with
 * unknown-field rejection, layer-1 `Pred` / layer-2 `SetExpr` tables,
 * `astLeaves` pre-order provenance numbering), §1.5 (the I15 hard separation
 * law: no similarity/embedding/judge-shaped node ever validates here — enforced
 * by omission, since no such op is declared in either union), §5 (the `RA`
 * error vocabulary). Modifier JSON is the r1 §2.2 ast-envelope serialization,
 * verbatim. Normative: renown-extensions-proposal.md §4.1–§4.2 (two layers,
 * honest negation).
 *
 * arktype enforces shape (discriminated unions, unknown-field rejection, arg
 * counts); decimal canonicity is re-validated by hand afterward with
 * renown-core's `canonicalDecimal`, exactly as m2's registry boundary does for
 * declaration bounds — arktype's `"string"` cannot itself distinguish `"0.7"`
 * from `"0.70"`.
 *
 * Pure module: no IO of any kind.
 */
import { scope, type } from "arktype";
import { canonicalDecimal, type CanonicalDecimal, type Modifier } from "@soverain/renown-core";

// ─── §5 error vocabulary (this package's one error class) ───────────────────

export type RaCode = "RA001" | "RA002" | "RA003" | "RA004" | "RA005";

export interface RaIssue {
  readonly code: RaCode;
  readonly message: string;
  readonly offset?: number;
}

export class RenownAlgebraError extends Error {
  readonly code: RaCode;

  constructor(code: RaCode, message: string, options?: { readonly cause?: unknown }) {
    super(message, options === undefined ? undefined : { cause: options.cause });
    this.name = "RenownAlgebraError";
    this.code = code;
  }
}

// ─── §1.1 public surface — the stable AST types ──────────────────────────────

/** Layer-1: boolean predicates over one present occurrence. */
export type AlgebraPred =
  | { readonly op: "exact"; readonly name: string; readonly modifier: Modifier | null }
  | { readonly op: "overlap"; readonly name: string; readonly modifier: Modifier }
  | {
      readonly op: "dimension";
      readonly dimension: string;
      readonly denotation: Modifier;
      readonly name: string | null;
    }
  | { readonly op: "and"; readonly args: readonly AlgebraPred[] }
  | { readonly op: "or"; readonly args: readonly AlgebraPred[] }
  | { readonly op: "not"; readonly arg: AlgebraPred }
  | { readonly op: "meta"; readonly arg: AlgebraPred };

/** Layer-2: sets of sequences over one indexed corpus. */
export type AlgebraSetExpr =
  | { readonly op: "written"; readonly pred: AlgebraPred }
  | { readonly op: "scope"; readonly pred: AlgebraPred }
  | { readonly op: "carrier"; readonly pred: AlgebraPred }
  | { readonly op: "all" }
  | { readonly op: "union"; readonly args: readonly AlgebraSetExpr[] }
  | { readonly op: "intersect"; readonly args: readonly AlgebraSetExpr[] }
  | { readonly op: "difference"; readonly left: AlgebraSetExpr; readonly right: AlgebraSetExpr };

export interface AlgebraAst {
  readonly schema: "renown-algebra/1";
  readonly expr: AlgebraSetExpr;
}

export interface AlgebraLeaf {
  readonly index: number;
  readonly pred: AlgebraPred;
}

export type AstOutcome =
  | { readonly ok: true; readonly ast: AlgebraAst }
  | { readonly ok: false; readonly errors: readonly RaIssue[] };

// ─── the arktype shape boundary (§1.1) ───────────────────────────────────────

/**
 * `"+": "reject"` at every level is the "unknown fields reject" pin (mirrors
 * `renown-index/src/registry.ts`'s registry boundary): a typo'd field must
 * surface as RA001 rather than being silently ignored. The two unions
 * (`Pred`, `SetExpr`) are declared once in a shared `scope` so each can
 * recurse through the other and through itself — this is also §1.5's hard
 * separation law in the flesh: `similar`/`embedding`/`judge` are simply never
 * declared as members of either union, so no such node can ever validate.
 */
const $ = scope({
  Modifier: "ModScalar | ModInterval | ModSet",
  ModScalar: { "+": "reject", kind: "'scalar'", value: "string" },
  ModInterval: {
    "+": "reject",
    kind: "'interval'",
    lower: "string",
    upper: "string",
    lowerClosed: "boolean",
    upperClosed: "boolean",
  },
  ModSet: { "+": "reject", kind: "'set'", values: "string[]" },

  Pred: "PredExact | PredOverlap | PredDimension | PredAnd | PredOr | PredNot | PredMeta",
  PredExact: { "+": "reject", op: "'exact'", name: "string", modifier: "Modifier | null" },
  PredOverlap: { "+": "reject", op: "'overlap'", name: "string", modifier: "Modifier" },
  PredDimension: {
    "+": "reject",
    op: "'dimension'",
    dimension: "string",
    denotation: "Modifier",
    name: "string | null",
  },
  PredAnd: { "+": "reject", op: "'and'", args: "Pred[]>=2" },
  PredOr: { "+": "reject", op: "'or'", args: "Pred[]>=2" },
  PredNot: { "+": "reject", op: "'not'", arg: "Pred" },
  PredMeta: { "+": "reject", op: "'meta'", arg: "Pred" },

  SetExpr: "SEWritten | SEScope | SECarrier | SEAll | SEUnion | SEIntersect | SEDifference",
  SEWritten: { "+": "reject", op: "'written'", pred: "Pred" },
  SEScope: { "+": "reject", op: "'scope'", pred: "Pred" },
  SECarrier: { "+": "reject", op: "'carrier'", pred: "Pred" },
  SEAll: { "+": "reject", op: "'all'" },
  SEUnion: { "+": "reject", op: "'union'", args: "SetExpr[]>=2" },
  SEIntersect: { "+": "reject", op: "'intersect'", args: "SetExpr[]>=2" },
  SEDifference: { "+": "reject", op: "'difference'", left: "SetExpr", right: "SetExpr" },

  Doc: { "+": "reject", schema: "'renown-algebra/1'", expr: "SetExpr" },
});

const types = $.export();
const DocSchema = types.Doc;

// ─── shapes as arktype hands them back (payload strings, not yet canonical) ──

type JsonModifier =
  | { readonly kind: "scalar"; readonly value: string }
  | {
      readonly kind: "interval";
      readonly lower: string;
      readonly upper: string;
      readonly lowerClosed: boolean;
      readonly upperClosed: boolean;
    }
  | { readonly kind: "set"; readonly values: readonly string[] };

type JsonPred =
  | { readonly op: "exact"; readonly name: string; readonly modifier: JsonModifier | null }
  | { readonly op: "overlap"; readonly name: string; readonly modifier: JsonModifier }
  | {
      readonly op: "dimension";
      readonly dimension: string;
      readonly denotation: JsonModifier;
      readonly name: string | null;
    }
  | { readonly op: "and"; readonly args: readonly JsonPred[] }
  | { readonly op: "or"; readonly args: readonly JsonPred[] }
  | { readonly op: "not"; readonly arg: JsonPred }
  | { readonly op: "meta"; readonly arg: JsonPred };

type JsonSetExpr =
  | { readonly op: "written"; readonly pred: JsonPred }
  | { readonly op: "scope"; readonly pred: JsonPred }
  | { readonly op: "carrier"; readonly pred: JsonPred }
  | { readonly op: "all" }
  | { readonly op: "union"; readonly args: readonly JsonSetExpr[] }
  | { readonly op: "intersect"; readonly args: readonly JsonSetExpr[] }
  | { readonly op: "difference"; readonly left: JsonSetExpr; readonly right: JsonSetExpr };

interface JsonDoc {
  readonly schema: "renown-algebra/1";
  readonly expr: JsonSetExpr;
}

/**
 * `canonicalDecimal` accepts and re-spells non-canonical numerals (`"0.70"` →
 * `"0.7"`, `"-0"` → `"0"`); the AST boundary re-validates canonicity, not just
 * well-formedness, so a written form that round-trips to a *different* string
 * is rejected rather than silently normalized (`"0.70"` reject, per §1.1).
 */
function checkedDecimal(text: string, path: string, issues: RaIssue[]): CanonicalDecimal {
  const value = canonicalDecimal(text);
  if (value === null || value !== text) {
    issues.push({ code: "RA001", message: `\`${text}\` at ${path} is not a canonical decimal` });
    // The document is already headed for `ok: false`; this placeholder is never observed as valid.
    return text as CanonicalDecimal;
  }
  return value;
}

function buildModifier(raw: JsonModifier, path: string, issues: RaIssue[]): Modifier {
  switch (raw.kind) {
    case "scalar":
      return { kind: "scalar", value: checkedDecimal(raw.value, `${path}.value`, issues) };
    case "interval":
      return {
        kind: "interval",
        lower: checkedDecimal(raw.lower, `${path}.lower`, issues),
        upper: checkedDecimal(raw.upper, `${path}.upper`, issues),
        lowerClosed: raw.lowerClosed,
        upperClosed: raw.upperClosed,
      };
    case "set":
      return {
        kind: "set",
        values: raw.values.map((value, index) => checkedDecimal(value, `${path}.values[${index}]`, issues)),
      };
  }
}

function buildPred(raw: JsonPred, path: string, issues: RaIssue[]): AlgebraPred {
  switch (raw.op) {
    case "exact":
      return {
        op: "exact",
        name: raw.name,
        modifier: raw.modifier === null ? null : buildModifier(raw.modifier, `${path}.modifier`, issues),
      };
    case "overlap":
      return { op: "overlap", name: raw.name, modifier: buildModifier(raw.modifier, `${path}.modifier`, issues) };
    case "dimension":
      return {
        op: "dimension",
        dimension: raw.dimension,
        denotation: buildModifier(raw.denotation, `${path}.denotation`, issues),
        name: raw.name,
      };
    case "and":
      return { op: "and", args: raw.args.map((arg, index) => buildPred(arg, `${path}.args[${index}]`, issues)) };
    case "or":
      return { op: "or", args: raw.args.map((arg, index) => buildPred(arg, `${path}.args[${index}]`, issues)) };
    case "not":
      return { op: "not", arg: buildPred(raw.arg, `${path}.arg`, issues) };
    case "meta":
      return { op: "meta", arg: buildPred(raw.arg, `${path}.arg`, issues) };
  }
}

function buildSetExpr(raw: JsonSetExpr, path: string, issues: RaIssue[]): AlgebraSetExpr {
  switch (raw.op) {
    case "written":
      return { op: "written", pred: buildPred(raw.pred, `${path}.pred`, issues) };
    case "scope":
      return { op: "scope", pred: buildPred(raw.pred, `${path}.pred`, issues) };
    case "carrier":
      return { op: "carrier", pred: buildPred(raw.pred, `${path}.pred`, issues) };
    case "all":
      return { op: "all" };
    case "union":
      return {
        op: "union",
        args: raw.args.map((arg, index) => buildSetExpr(arg, `${path}.args[${index}]`, issues)),
      };
    case "intersect":
      return {
        op: "intersect",
        args: raw.args.map((arg, index) => buildSetExpr(arg, `${path}.args[${index}]`, issues)),
      };
    case "difference":
      return {
        op: "difference",
        left: buildSetExpr(raw.left, `${path}.left`, issues),
        right: buildSetExpr(raw.right, `${path}.right`, issues),
      };
  }
}

function errorPath(segments: readonly PropertyKey[]): string {
  return segments.map((segment) => (typeof segment === "symbol" ? segment.toString() : segment)).join(".");
}

/**
 * The hostile-input boundary for a `renown-algebra/1` document (§1.1 RA001):
 * malformed shape, wrong/missing `schema`, an unknown field anywhere, a
 * mis-laid Pred/SetExpr (layer discipline), `and`/`or`/`union`/`intersect`
 * under two args, or a non-canonical decimal payload.
 */
export function validateAst(value: unknown): AstOutcome {
  const validated = DocSchema(value);
  if (validated instanceof type.errors) {
    return {
      ok: false,
      errors: validated.map((error) => ({
        code: "RA001",
        message: `invalid renown-algebra/1 document: ${errorPath(error.path)}: ${error.message}`,
      })),
    };
  }

  const issues: RaIssue[] = [];
  const ast = buildSetExpr((validated as unknown as JsonDoc).expr, "expr", issues);
  if (issues.length > 0) return { ok: false, errors: issues };
  return { ok: true, ast: { schema: "renown-algebra/1", expr: ast } };
}

export function parseAstJson(text: string): AstOutcome {
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch (thrown) {
    return {
      ok: false,
      errors: [{ code: "RA001", message: `renown-algebra/1 document is not JSON: ${(thrown as Error).message}` }],
    };
  }
  return validateAst(json);
}

// ─── §1.1 / §1.3 provenance key: pre-order leaf numbering ───────────────────

/**
 * Selector-bearing `Pred` leaves only (`exact` | `overlap` | `dimension`);
 * combinators (`and`/`or`/`not`/`meta`) are transparent and contribute no leaf
 * of their own. Pre-order, left to right over the whole expression — `written`
 * / `scope` / `carrier` descend into `pred`, `union`/`intersect` walk `args` in
 * order, `difference` walks `left` then `right`, `all` contributes nothing.
 */
function collectPredLeaves(pred: AlgebraPred, out: AlgebraPred[]): void {
  switch (pred.op) {
    case "exact":
    case "overlap":
    case "dimension":
      out.push(pred);
      return;
    case "and":
    case "or":
      for (const arg of pred.args) collectPredLeaves(arg, out);
      return;
    case "not":
    case "meta":
      collectPredLeaves(pred.arg, out);
      return;
  }
}

function collectSetExprLeaves(expr: AlgebraSetExpr, out: AlgebraPred[]): void {
  switch (expr.op) {
    case "written":
    case "scope":
    case "carrier":
      collectPredLeaves(expr.pred, out);
      return;
    case "all":
      return;
    case "union":
    case "intersect":
      for (const arg of expr.args) collectSetExprLeaves(arg, out);
      return;
    case "difference":
      collectSetExprLeaves(expr.left, out);
      collectSetExprLeaves(expr.right, out);
      return;
  }
}

export function astLeaves(ast: AlgebraAst): readonly AlgebraLeaf[] {
  const preds: AlgebraPred[] = [];
  collectSetExprLeaves(ast.expr, preds);
  return preds.map((pred, index) => ({ index, pred }));
}
