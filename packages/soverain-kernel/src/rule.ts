/**
 * Rule constructors, the pinned glob-v1 matcher, the hostile-input parse
 * boundary, and canonical DSL serialization.
 *
 * Contract: specs/contracts/m1-interfaces.md §2.2 (binding, ADR-0005) for the
 * public surface and the glob-v1 pin (M3's Landlock planner and M4's track
 * rules call `matchGlobV1` — the semantics live here and nowhere else), and
 * §3.3 rules 2, 3 and 6 for the canonical JSON conventions.
 * Normative: specs/normative/kernel-1.0.md §2 (the closed rule language) plus
 * frozen-header amendment 1 (`glob` / `prefix`).
 *
 * Pure module: no IO of any kind. ArkType is used only at the two hostile-input
 * boundaries (`parseRule`, `parseFormExpr`); every internal path is a plain
 * typed function over already-validated data.
 */
import { type } from "arktype";

import type {
  CompoundNoun,
  FormAtom,
  FormExpr,
  KrCode,
  Rule,
  ScalarField,
  SetField,
} from "./types.js";

// --- local mirrors of two `./types.ts` runtime values -----------------------
//
// `KernelError` and `compoundNounPattern` are exported by §2.1 (`src/types.ts`),
// which is authored by a sibling task and is therefore absent from this
// worktree. Importing them as *values* would make this module unloadable, so
// they are mirrored here, package-private and byte-identical in behaviour, and
// deliberately NOT re-exported (the §2.2 surface does not name them). Once
// `src/types.ts` lands these two declarations collapse into a value import.

/** Programmer misuse throws; hostile-input boundaries return outcomes. */
class KernelError extends Error {
  readonly code: KrCode;

  constructor(code: KrCode, message: string) {
    super(message);
    this.name = "KernelError";
    this.code = code;
  }
}

/** The v0.9 atom grammar, identical to renown-core's `ragNamePattern`. */
const compoundNounPattern: RegExp = /^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/;

// --- §2.2 constructors -------------------------------------------------------

export const always: Rule = Object.freeze({ op: "always" } as const);

export const never: Rule = Object.freeze({ op: "never" } as const);

export function eq(field: ScalarField, value: string | null): Rule {
  return Object.freeze({ op: "eq", field, value } as const);
}

/** Materializes a deduplicated `ReadonlySet` from any iterable; `null` admitted. */
export function inSet(field: ScalarField, values: Iterable<string | null>): Rule {
  return Object.freeze({ op: "in", field, values: new Set(values) } as const);
}

export function has(field: SetField, value: string): Rule {
  return Object.freeze({ op: "has", field, value } as const);
}

/** Rule-level `all()` takes zero operands and evaluates true. */
export function all(...rules: readonly Rule[]): Rule {
  return Object.freeze({ op: "all", rules: Object.freeze([...rules]) } as const);
}

/** Rule-level `any()` takes zero operands and evaluates false. */
export function any(...rules: readonly Rule[]): Rule {
  return Object.freeze({ op: "any", rules: Object.freeze([...rules]) } as const);
}

export function not(rule: Rule): Rule {
  return Object.freeze({ op: "not", rule } as const);
}

/** Validates `pattern` eagerly: an invalid glob-v1 pattern throws KR003. */
export function glob(field: ScalarField, pattern: string): Rule {
  compileGlobV1(pattern);
  return Object.freeze({ op: "glob", field, pattern } as const);
}

export function prefix(field: ScalarField, value: string): Rule {
  return Object.freeze({ op: "prefix", field, value } as const);
}

// --- glob-v1 (pinned; shared with M3/M4 — never re-implement) ----------------
//
// Anchored whole-string match over the field value. `?` = exactly one char ≠ `/`;
// `*` = zero+ chars ≠ `/`; `**` = zero+ chars including `/`; `{a,b}` = alternation
// (alternatives may contain `*`, `?` and literals; no nested braces; empty
// alternatives allowed). No character classes, no escapes. `{` without a matching
// `}` is invalid (KR003); `}` and `,` outside braces are literals. Comparison is
// by Unicode code point, so both sides are split into code points, never units.

type GlobToken =
  | { readonly kind: "lit"; readonly char: string }
  | { readonly kind: "one" }
  | { readonly kind: "star" }
  | { readonly kind: "globstar" }
  | { readonly kind: "alt"; readonly branches: readonly (readonly GlobToken[])[] };

function compileGlobV1(pattern: string): readonly GlobToken[] {
  return compileGlobTokens(Array.from(pattern), pattern, true);
}

function compileGlobTokens(
  chars: readonly string[],
  pattern: string,
  bracesAllowed: boolean,
): readonly GlobToken[] {
  const tokens: GlobToken[] = [];
  let i = 0;
  while (i < chars.length) {
    const char = chars[i]!;
    if (char === "*") {
      if (chars[i + 1] === "*") {
        tokens.push({ kind: "globstar" });
        i += 2;
      } else {
        tokens.push({ kind: "star" });
        i += 1;
      }
      continue;
    }
    if (char === "?") {
      tokens.push({ kind: "one" });
      i += 1;
      continue;
    }
    if (char === "{") {
      if (!bracesAllowed) {
        throw new KernelError("KR003", `nested { in glob-v1 pattern: ${JSON.stringify(pattern)}`);
      }
      const alternatives: string[][] = [[]];
      let j = i + 1;
      let closed = false;
      for (; j < chars.length; j += 1) {
        const inner = chars[j]!;
        if (inner === "}") {
          closed = true;
          break;
        }
        if (inner === "{") {
          throw new KernelError("KR003", `nested { in glob-v1 pattern: ${JSON.stringify(pattern)}`);
        }
        if (inner === ",") {
          alternatives.push([]);
          continue;
        }
        alternatives[alternatives.length - 1]!.push(inner);
      }
      if (!closed) {
        throw new KernelError("KR003", `unmatched { in glob-v1 pattern: ${JSON.stringify(pattern)}`);
      }
      tokens.push({
        kind: "alt",
        branches: alternatives.map((alt) => compileGlobTokens(alt, pattern, false)),
      });
      i = j + 1;
      continue;
    }
    tokens.push({ kind: "lit", char });
    i += 1;
  }
  return tokens;
}

/**
 * Continuation-passing matcher: `cont` receives the offset reached after the
 * token list is consumed, which lets an alternation branch hand control back to
 * the tokens that follow the closing brace without splicing token arrays.
 */
function matchTokens(
  tokens: readonly GlobToken[],
  ti: number,
  chars: readonly string[],
  si: number,
  cont: (at: number) => boolean,
): boolean {
  if (ti === tokens.length) return cont(si);
  const token = tokens[ti]!;
  const next = (at: number): boolean => matchTokens(tokens, ti + 1, chars, at, cont);
  switch (token.kind) {
    case "lit":
      return si < chars.length && chars[si] === token.char && next(si + 1);
    case "one":
      return si < chars.length && chars[si] !== "/" && next(si + 1);
    case "star": {
      let k = si;
      for (;;) {
        if (next(k)) return true;
        if (k >= chars.length || chars[k] === "/") return false;
        k += 1;
      }
    }
    case "globstar": {
      for (let k = si; k <= chars.length; k += 1) {
        if (next(k)) return true;
      }
      return false;
    }
    case "alt":
      return token.branches.some((branch) => matchTokens(branch, 0, chars, si, next));
  }
}

/** Anchored glob-v1 match. Throws KernelError KR003 on an invalid pattern. */
export function matchGlobV1(pattern: string, value: string): boolean {
  const tokens = compileGlobV1(pattern);
  const chars = Array.from(value);
  return matchTokens(tokens, 0, chars, 0, (at) => at === chars.length);
}

// --- §2.2 hostile-input boundary --------------------------------------------

export interface KernelIssue {
  readonly code: KrCode;
  readonly path: readonly (string | number)[];
  readonly message: string;
}

export type RuleOutcome =
  | { readonly ok: true; readonly rule: Rule }
  | { readonly ok: false; readonly errors: readonly KernelIssue[] };

export type FormExprOutcome =
  | { readonly ok: true; readonly form: FormExpr }
  | { readonly ok: false; readonly errors: readonly KernelIssue[] };

const ruleOpSchema = type(
  "'always' | 'never' | 'eq' | 'in' | 'has' | 'all' | 'any' | 'not' | 'glob' | 'prefix'",
);
const formOpSchema = type("'atom' | 'all' | 'any' | 'not'");
const scalarFieldSchema = type(
  "'id' | 'process' | 'resource' | 'operation' | 'method' | 'before' | 'after'",
);
const setFieldSchema = type("'labels' | 'evidence'");
const scalarValueSchema = type("string | null");
const stringSchema = type("string");

type Path = readonly (string | number)[];

function issue(code: KrCode, path: Path, message: string): KernelIssue {
  return Object.freeze({ code, path: Object.freeze([...path]), message });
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
 * KR001: a rule must be closed — no functions, no thunks, no class instances,
 * no exotic objects anywhere in the tree. Runs before any shape validation so a
 * class instance carrying an otherwise-valid `op` is still rejected.
 */
function scanClosed(value: unknown, path: Path, issues: KernelIssue[]): void {
  const kind = typeof value;
  if (kind === "function" || kind === "symbol") {
    issues.push(issue("KR001", path, `not a closed rule: ${kind} present`));
    return;
  }
  if (kind !== "object" || value === null) return;
  if (Array.isArray(value)) {
    value.forEach((element, index) => scanClosed(element, [...path, index], issues));
    return;
  }
  if (!isPlainObject(value)) {
    issues.push(issue("KR001", path, "not a closed rule: non-plain object present"));
    return;
  }
  for (const key of Object.keys(value)) scanClosed(value[key], [...path, key], issues);
}

function readScalarField(value: unknown, path: Path, issues: KernelIssue[]): ScalarField | undefined {
  const out = scalarFieldSchema(value);
  if (out instanceof type.errors) {
    issues.push(issue("KR002", path, `unknown scalar field: ${describe(value)}`));
    return undefined;
  }
  return out as ScalarField;
}

function readSetField(value: unknown, path: Path, issues: KernelIssue[]): SetField | undefined {
  const out = setFieldSchema(value);
  if (out instanceof type.errors) {
    issues.push(issue("KR002", path, `unknown set field: ${describe(value)}`));
    return undefined;
  }
  return out as SetField;
}

function readScalarValue(value: unknown, path: Path, issues: KernelIssue[]): string | null | undefined {
  const out = scalarValueSchema(value);
  if (out instanceof type.errors) {
    issues.push(issue("KR002", path, `expected a string or null, got ${describe(value)}`));
    return undefined;
  }
  return out;
}

function readString(value: unknown, path: Path, issues: KernelIssue[]): string | undefined {
  const out = stringSchema(value);
  if (out instanceof type.errors) {
    issues.push(issue("KR002", path, `expected a string, got ${describe(value)}`));
    return undefined;
  }
  return out;
}

function parseRuleNode(value: unknown, path: Path, issues: KernelIssue[]): Rule | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue("KR002", path, `expected a rule object, got ${describe(value)}`));
    return undefined;
  }
  const op = ruleOpSchema(value["op"]);
  if (op instanceof type.errors) {
    issues.push(issue("KR002", [...path, "op"], `unknown rule op: ${describe(value["op"])}`));
    return undefined;
  }
  switch (op) {
    case "always":
    case "never":
      return Object.freeze({ op } as const);
    case "eq": {
      const field = readScalarField(value["field"], [...path, "field"], issues);
      const scalar = readScalarValue(value["value"], [...path, "value"], issues);
      if (field === undefined || scalar === undefined) return undefined;
      return Object.freeze({ op: "eq", field, value: scalar } as const);
    }
    case "in": {
      const field = readScalarField(value["field"], [...path, "field"], issues);
      const raw = value["values"];
      if (!Array.isArray(raw)) {
        issues.push(issue("KR002", [...path, "values"], `expected an array, got ${describe(raw)}`));
        return undefined;
      }
      const members: (string | null)[] = [];
      let sound = true;
      raw.forEach((element: unknown, index: number) => {
        const member = readScalarValue(element, [...path, "values", index], issues);
        if (member === undefined) sound = false;
        else members.push(member);
      });
      if (field === undefined || !sound) return undefined;
      return Object.freeze({ op: "in", field, values: new Set(members) } as const);
    }
    case "has": {
      const field = readSetField(value["field"], [...path, "field"], issues);
      const member = readString(value["value"], [...path, "value"], issues);
      if (field === undefined || member === undefined) return undefined;
      return Object.freeze({ op: "has", field, value: member } as const);
    }
    case "all":
    case "any": {
      const raw = value["rules"];
      if (!Array.isArray(raw)) {
        issues.push(issue("KR002", [...path, "rules"], `expected an array, got ${describe(raw)}`));
        return undefined;
      }
      const rules: Rule[] = [];
      let sound = true;
      raw.forEach((element: unknown, index: number) => {
        const child = parseRuleNode(element, [...path, "rules", index], issues);
        if (child === undefined) sound = false;
        else rules.push(child);
      });
      if (!sound) return undefined;
      return Object.freeze({ op, rules: Object.freeze(rules) } as const);
    }
    case "not": {
      const child = parseRuleNode(value["rule"], [...path, "rule"], issues);
      if (child === undefined) return undefined;
      return Object.freeze({ op: "not", rule: child } as const);
    }
    case "glob": {
      const field = readScalarField(value["field"], [...path, "field"], issues);
      const pattern = readString(value["pattern"], [...path, "pattern"], issues);
      if (pattern !== undefined) {
        try {
          compileGlobV1(pattern);
        } catch (error) {
          issues.push(
            issue(
              "KR003",
              [...path, "pattern"],
              error instanceof Error ? error.message : `invalid glob-v1 pattern: ${pattern}`,
            ),
          );
          return undefined;
        }
      }
      if (field === undefined || pattern === undefined) return undefined;
      return Object.freeze({ op: "glob", field, pattern } as const);
    }
    case "prefix": {
      const field = readScalarField(value["field"], [...path, "field"], issues);
      const member = readString(value["value"], [...path, "value"], issues);
      if (field === undefined || member === undefined) return undefined;
      return Object.freeze({ op: "prefix", field, value: member } as const);
    }
  }
}

/** Hostile-input boundary: KR001 functions/classes, KR002 unknown op or field, KR003 bad glob. */
export function parseRule(value: unknown): RuleOutcome {
  const issues: KernelIssue[] = [];
  scanClosed(value, [], issues);
  if (issues.length > 0) return Object.freeze({ ok: false, errors: Object.freeze(issues) } as const);
  const rule = parseRuleNode(value, [], issues);
  if (rule === undefined || issues.length > 0) {
    if (issues.length === 0) issues.push(issue("KR002", [], "not a well-formed rule"));
    return Object.freeze({ ok: false, errors: Object.freeze(issues) } as const);
  }
  return Object.freeze({ ok: true, rule } as const);
}

function parseFormAtom(value: unknown, path: Path, issues: KernelIssue[]): FormAtom | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue("KR002", path, `expected a form atom object, got ${describe(value)}`));
    return undefined;
  }
  const rawNoun: unknown = value["noun"];
  let noun: CompoundNoun | undefined;
  if (typeof rawNoun !== "string" || !compoundNounPattern.test(rawNoun)) {
    issues.push(issue("KR004", [...path, "noun"], `invalid compound noun: ${describe(rawNoun)}`));
  } else {
    noun = rawNoun as CompoundNoun;
  }
  const rawGuidance: unknown = value["guidance"];
  let guidance: string | undefined;
  if (typeof rawGuidance !== "string" || rawGuidance.length === 0) {
    issues.push(issue("KR005", [...path, "guidance"], "guidance must be a non-empty string"));
  } else {
    guidance = rawGuidance;
  }
  const rule = parseRuleNode(value["rule"], [...path, "rule"], issues);
  if (noun === undefined || guidance === undefined || rule === undefined) return undefined;
  return Object.freeze({ noun, rule, guidance } as const);
}

function parseFormExprNode(value: unknown, path: Path, issues: KernelIssue[]): FormExpr | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue("KR002", path, `expected a form expression object, got ${describe(value)}`));
    return undefined;
  }
  const op = formOpSchema(value["op"]);
  if (op instanceof type.errors) {
    issues.push(issue("KR002", [...path, "op"], `unknown form op: ${describe(value["op"])}`));
    return undefined;
  }
  switch (op) {
    case "atom": {
      const atom = parseFormAtom(value["value"], [...path, "value"], issues);
      if (atom === undefined) return undefined;
      return Object.freeze({ op: "atom", value: atom } as const);
    }
    case "all":
    case "any": {
      const raw = value["forms"];
      if (!Array.isArray(raw)) {
        issues.push(issue("KR002", [...path, "forms"], `expected an array, got ${describe(raw)}`));
        return undefined;
      }
      if (raw.length === 0) {
        issues.push(issue("KR006", [...path, "forms"], `FormExpr ${op} requires at least one operand`));
        return undefined;
      }
      const forms: FormExpr[] = [];
      let sound = true;
      raw.forEach((element: unknown, index: number) => {
        const child = parseFormExprNode(element, [...path, "forms", index], issues);
        if (child === undefined) sound = false;
        else forms.push(child);
      });
      if (!sound) return undefined;
      return Object.freeze({ op, forms: Object.freeze(forms) } as const);
    }
    case "not": {
      const child = parseFormExprNode(value["form"], [...path, "form"], issues);
      if (child === undefined) return undefined;
      return Object.freeze({ op: "not", form: child } as const);
    }
  }
}

/**
 * Hostile-input boundary: KR001 functions/classes, KR002 unknown op or field,
 * KR003 bad glob, KR004 bad compound noun, KR005 empty guidance, KR006 empty
 * `all`/`any` composition.
 */
export function parseFormExpr(value: unknown): FormExprOutcome {
  const issues: KernelIssue[] = [];
  scanClosed(value, [], issues);
  if (issues.length > 0) return Object.freeze({ ok: false, errors: Object.freeze(issues) } as const);
  const form = parseFormExprNode(value, [], issues);
  if (form === undefined || issues.length > 0) {
    if (issues.length === 0) issues.push(issue("KR002", [], "not a well-formed form expression"));
    return Object.freeze({ ok: false, errors: Object.freeze(issues) } as const);
  }
  return Object.freeze({ ok: true, form } as const);
}

// --- canonical DSL serialization (§3.3 rules 2, 3 and 6) ---------------------

/** Lexicographic by Unicode code point — not by UTF-16 code unit. */
function compareCodePoints(a: string, b: string): number {
  const left = Array.from(a);
  const right = Array.from(b);
  const shared = Math.min(left.length, right.length);
  for (let i = 0; i < shared; i += 1) {
    const x = left[i]!.codePointAt(0)!;
    const y = right[i]!.codePointAt(0)!;
    if (x !== y) return x < y ? -1 : 1;
  }
  if (left.length === right.length) return 0;
  return left.length < right.length ? -1 : 1;
}

/** Emits `{...}` with keys sorted by code point; §3.3 rule 3 escaping via JSON.stringify. */
function encodeObject(entries: readonly (readonly [string, string])[]): string {
  const sorted = [...entries].sort((a, b) => compareCodePoints(a[0], b[0]));
  return `{${sorted.map(([key, encoded]) => `${JSON.stringify(key)}:${encoded}`).join(",")}}`;
}

function encodeScalar(value: string | null): string {
  return value === null ? "null" : JSON.stringify(value);
}

/** §3.3 rule 6: `in.values` encodes as an array sorted null-first then by code point, unique. */
function encodeInValues(values: ReadonlySet<string | null>): string {
  const members = [...values];
  const hasNull = members.some((member) => member === null);
  const strings = members.filter((member): member is string => member !== null);
  strings.sort(compareCodePoints);
  const ordered: (string | null)[] = hasNull ? [null, ...strings] : strings;
  return `[${ordered.map(encodeScalar).join(",")}]`;
}

export function encodeRuleCanonical(rule: Rule): string {
  switch (rule.op) {
    case "always":
    case "never":
      return encodeObject([["op", JSON.stringify(rule.op)]]);
    case "eq":
      return encodeObject([
        ["op", JSON.stringify(rule.op)],
        ["field", JSON.stringify(rule.field)],
        ["value", encodeScalar(rule.value)],
      ]);
    case "in":
      return encodeObject([
        ["op", JSON.stringify(rule.op)],
        ["field", JSON.stringify(rule.field)],
        ["values", encodeInValues(rule.values)],
      ]);
    case "has":
    case "prefix":
      return encodeObject([
        ["op", JSON.stringify(rule.op)],
        ["field", JSON.stringify(rule.field)],
        ["value", JSON.stringify(rule.value)],
      ]);
    case "glob":
      return encodeObject([
        ["op", JSON.stringify(rule.op)],
        ["field", JSON.stringify(rule.field)],
        ["pattern", JSON.stringify(rule.pattern)],
      ]);
    case "all":
    case "any":
      return encodeObject([
        ["op", JSON.stringify(rule.op)],
        ["rules", `[${rule.rules.map(encodeRuleCanonical).join(",")}]`],
      ]);
    case "not":
      return encodeObject([
        ["op", JSON.stringify(rule.op)],
        ["rule", encodeRuleCanonical(rule.rule)],
      ]);
  }
}

/** Serializes as authored: operand order is significant and is never normalized here. */
export function encodeFormExprCanonical(expr: FormExpr): string {
  switch (expr.op) {
    case "atom":
      return encodeObject([
        ["op", JSON.stringify(expr.op)],
        [
          "value",
          encodeObject([
            ["noun", JSON.stringify(expr.value.noun)],
            ["rule", encodeRuleCanonical(expr.value.rule)],
            ["guidance", JSON.stringify(expr.value.guidance)],
          ]),
        ],
      ]);
    case "all":
    case "any":
      return encodeObject([
        ["op", JSON.stringify(expr.op)],
        ["forms", `[${expr.forms.map(encodeFormExprCanonical).join(",")}]`],
      ]);
    case "not":
      return encodeObject([
        ["op", JSON.stringify(expr.op)],
        ["form", encodeFormExprCanonical(expr.form)],
      ]);
  }
}
