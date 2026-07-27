/**
 * Canonical encoding, digest, revision-bound refs, and the validating decode
 * boundary for `@soverain/soverain-ir`.
 *
 * Contract: specs/contracts/m1-interfaces.md §3.2 (the signatures), §3.3
 * (canonical-encoding rules 1–7 — the golden vectors and the M12 Rust broker pin
 * these byte-for-byte), §4.3 (IR001–IR007).
 * Normative: specs/normative/definition-protocol-1.0.md §4 (canonical encoding +
 * digest), §5 (prohibitions). ADR-0005 (integer strings; escaping pinned to
 * ECMAScript `JSON.stringify`; kernel serializer reuse).
 *
 * Purity: `node:crypto.createHash` is the single sanctioned import beyond
 * `arktype`/kernel (§0 "Purity" — permitted in ir as pure computation). No fs,
 * env, clock or net.
 */
import { createHash } from "node:crypto";

import type { FormAtom, FormExpr, Rule } from "@soverain/soverain-kernel";

import {
  KIND_VALUES,
  type ClosedExpr,
  type Definition,
  type DefinitionKind,
  type DefinitionRef,
  type ProcessBody,
  type Sha256Hex,
} from "./types.js";

// ─── §3.2 public error surface ───────────────────────────────────────────────

export type IrCode =
  | "IR001"
  | "IR002"
  | "IR003"
  | "IR004"
  | "IR005"
  | "IR006"
  | "IR007";

export interface IrIssue {
  readonly code: IrCode;
  readonly path: readonly (string | number)[];
  readonly message: string;
}

/** Programmer misuse throws; `decodeDefinition` returns outcomes instead. */
export class IrError extends Error {
  readonly issues: readonly IrIssue[];

  constructor(issues: readonly IrIssue[]) {
    const first = issues[0];
    super(
      first === undefined
        ? "invalid definition record"
        : `${first.code} at ${first.path.length === 0 ? "<root>" : first.path.join(".")}: ${first.message}`,
    );
    this.name = "IrError";
    this.issues = Object.freeze([...issues]);
  }
}

export type DecodeOutcome =
  | { readonly ok: true; readonly definition: Definition }
  | { readonly ok: false; readonly errors: readonly IrIssue[] };

/** The one schema this build speaks (§3.1); anything else rejects with IR002. */
export const SCHEMA_VERSION: "soverain/definition@1" = "soverain/definition@1";

// ─── kernel DSL shim ─────────────────────────────────────────────────────────
//
// §3.3 rule 6 embeds the kernel's canonical DSL payloads and IR004 delegates to
// the kernel's `parseRule`/`parseFormExpr`. The kernel's runtime entry point
// (`@soverain/soverain-kernel` → `src/index.ts`, §2.4) is authored by a sibling
// task and is absent from this worktree, and deep-importing kernel internals is
// forbidden. So the two behaviours this module needs are mirrored below,
// package-private, byte-identical in output and code-for-code in
// discrimination, and deliberately NOT re-exported — the same shape kernel
// `src/rule.ts` uses for its own missing-sibling mirrors. Once §2.4 lands,
// `emitRule`/`emitForm` collapse into the kernel's
// `encodeRuleCanonical`/`encodeFormExprCanonical` and `readRule`/`readForm`
// into `parseRule`/`parseFormExpr`.
//
// glob-v1 *matching* is never re-implemented (the §2.2 pin): only pattern
// well-formedness — the property KR003 reports — is decided here.

const RULE_OPS: ReadonlySet<string> = new Set([
  "always",
  "never",
  "eq",
  "in",
  "has",
  "all",
  "any",
  "not",
  "glob",
  "prefix",
]);
const FORM_OPS: ReadonlySet<string> = new Set(["atom", "all", "any", "not"]);
const SCALAR_FIELDS: ReadonlySet<string> = new Set([
  "id",
  "process",
  "resource",
  "operation",
  "method",
  "before",
  "after",
]);
const SET_FIELDS: ReadonlySet<string> = new Set(["labels", "evidence"]);

/** The v0.9 atom grammar, identical to renown-core's `ragNamePattern`. */
const COMPOUND_NOUN_PATTERN = /^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/;

/** `{` must close before the pattern ends and braces never nest (KR003). */
function isWellFormedGlobV1(pattern: string): boolean {
  let open = false;
  for (const char of pattern) {
    if (char === "{") {
      if (open) return false;
      open = true;
    } else if (char === "}" && open) {
      open = false;
    }
  }
  return !open;
}

// ─── shared primitives ───────────────────────────────────────────────────────

type Path = readonly (string | number)[];

function issue(code: IrCode, path: Path, message: string): IrIssue {
  return Object.freeze({ code, path: Object.freeze([...path]), message });
}

function describe(value: unknown): string {
  if (value === null) return "null";
  const kind = typeof value;
  if (kind === "string" || kind === "number" || kind === "boolean") {
    return JSON.stringify(value) ?? String(value);
  }
  if (Array.isArray(value)) return "array";
  return kind;
}

/** True for a plain JSON object — a class instance is not one. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Lexicographic by Unicode code point — not by UTF-16 code unit (§3.3 rule 2). */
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

/** Canonical integer strings compare by digit count first, then lexically. */
function compareIntStrings(a: string, b: string): number {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

/**
 * §3.3 rule 3: the input must be well-formed Unicode. A lone surrogate would
 * make `JSON.stringify` emit an unpaired escape, so it rejects (IR003) rather
 * than producing a canonical form no other implementation can reproduce.
 */
function isWellFormedUnicode(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return false;
      i += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }
  }
  return true;
}

// ─── format grammars (§3.1; IR003) ───────────────────────────────────────────

/** `/^(0|[1-9][0-9]*)$/` — the integer subset of the §1.9.1 decimal grammar. */
const INT_STRING_PATTERN = /^(0|[1-9][0-9]*)$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
/** `YYYY-MM-DDTHH:MM:SSZ` exactly — no fractional seconds, no offsets. */
const ISO_UTC_PATTERN =
  /^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]Z$/;

const EFFECT_TAGS: ReadonlySet<string> = new Set([
  "fs-read",
  "fs-write",
  "spawn",
  "net",
  "clock",
  "env",
]);

/** The five canonical p-* fields (definition-protocol-1.0 §2). */
const PROCESS_FIELDS = ["goal", "substrate", "criteria", "method", "scope"] as const;

const DEFINITION_FIELDS = [
  "id",
  "namespace",
  "kind",
  "intension",
  "guidance",
  "revision",
  "provenance",
  "schemaVersion",
  "sourceDigest",
  "compilerVersion",
  "importGraph",
  "requiredEffects",
] as const;

/** Any string is admissible so long as it carries no lone surrogate. */
function checkText(value: unknown, path: Path, out: IrIssue[]): void {
  if (typeof value !== "string") {
    out.push(issue("IR003", path, `expected a string, got ${describe(value)}`));
    return;
  }
  if (!isWellFormedUnicode(value)) {
    out.push(issue("IR003", path, "string is not well-formed Unicode (lone surrogate)"));
  }
}

function checkPattern(
  value: unknown,
  pattern: RegExp,
  path: Path,
  out: IrIssue[],
  what: string,
): void {
  if (typeof value !== "string") {
    out.push(issue("IR003", path, `expected a ${what} string, got ${describe(value)}`));
    return;
  }
  if (!pattern.test(value)) {
    out.push(issue("IR003", path, `malformed ${what}: ${JSON.stringify(value)}`));
  }
}

/** True for whitespace (incl. Unicode) and for C0/C1-range control characters. */
function isBlankOrControl(char: string): boolean {
  const code = char.codePointAt(0)!;
  return code <= 0x20 || (code >= 0x7f && code <= 0x9f) || /\s/u.test(char);
}

/** `DefinitionId` / `NamespaceId`: 1–256 characters, no whitespace, no control. */
function checkIdentifier(value: unknown, path: Path, out: IrIssue[]): void {
  if (typeof value !== "string") {
    out.push(issue("IR003", path, `expected an identifier string, got ${describe(value)}`));
    return;
  }
  if (!isWellFormedUnicode(value)) {
    out.push(issue("IR003", path, "identifier is not well-formed Unicode (lone surrogate)"));
    return;
  }
  const chars = Array.from(value);
  if (chars.length < 1 || chars.length > 256) {
    out.push(issue("IR003", path, `identifier must be 1–256 characters, got ${chars.length}`));
    return;
  }
  if (chars.some(isBlankOrControl)) {
    out.push(issue("IR003", path, "identifier carries whitespace or a control character"));
  }
}

// ─── validation (§4.3) ───────────────────────────────────────────────────────

const ADMISSIBLE_EXPRS: Readonly<Record<DefinitionKind, readonly ClosedExpr["expr"][]>> =
  Object.freeze({
    desk: ["form"],
    scope: ["form"],
    "rag-declaration": ["form"],
    spectacle: ["form"],
    sprint: ["form"],
    process: ["process"],
    setup: ["rule", "form"],
  });

function checkScalarField(value: unknown, path: Path, out: IrIssue[]): void {
  if (typeof value !== "string" || !SCALAR_FIELDS.has(value)) {
    out.push(issue("IR004", path, `unknown scalar field: ${describe(value)}`));
  }
}

function checkSetField(value: unknown, path: Path, out: IrIssue[]): void {
  if (typeof value !== "string" || !SET_FIELDS.has(value)) {
    out.push(issue("IR004", path, `unknown set field: ${describe(value)}`));
  }
}

function checkScalarValue(value: unknown, path: Path, out: IrIssue[]): void {
  if (value === null) return;
  if (typeof value !== "string") {
    out.push(issue("IR004", path, `expected a string or null, got ${describe(value)}`));
    return;
  }
  if (!isWellFormedUnicode(value)) {
    out.push(issue("IR003", path, "string is not well-formed Unicode (lone surrogate)"));
  }
}

/**
 * Structural validation of an in-memory `Rule`. `in.values` is a live
 * `ReadonlySet` here — the serialized array form only ever reaches `readRule`.
 */
function validateRule(value: unknown, path: Path, out: IrIssue[]): void {
  if (!isPlainObject(value)) {
    out.push(issue("IR004", path, `expected a rule object, got ${describe(value)}`));
    return;
  }
  const op: unknown = value["op"];
  if (typeof op !== "string" || !RULE_OPS.has(op)) {
    out.push(issue("IR004", [...path, "op"], `unknown rule op: ${describe(op)}`));
    return;
  }
  switch (op) {
    case "always":
    case "never":
      return;
    case "eq":
      checkScalarField(value["field"], [...path, "field"], out);
      checkScalarValue(value["value"], [...path, "value"], out);
      return;
    case "in": {
      checkScalarField(value["field"], [...path, "field"], out);
      const members: unknown = value["values"];
      if (!(members instanceof Set)) {
        out.push(issue("IR004", [...path, "values"], `expected a Set, got ${describe(members)}`));
        return;
      }
      let index = 0;
      for (const member of members as ReadonlySet<unknown>) {
        checkScalarValue(member, [...path, "values", index], out);
        index += 1;
      }
      return;
    }
    case "has":
      checkSetField(value["field"], [...path, "field"], out);
      checkText(value["value"], [...path, "value"], out);
      return;
    case "all":
    case "any": {
      const rules: unknown = value["rules"];
      if (!Array.isArray(rules)) {
        out.push(issue("IR004", [...path, "rules"], `expected an array, got ${describe(rules)}`));
        return;
      }
      (rules as readonly unknown[]).forEach((child: unknown, index: number) => {
        validateRule(child, [...path, "rules", index], out);
      });
      return;
    }
    case "not":
      validateRule(value["rule"], [...path, "rule"], out);
      return;
    case "glob": {
      checkScalarField(value["field"], [...path, "field"], out);
      const pattern: unknown = value["pattern"];
      checkText(pattern, [...path, "pattern"], out);
      if (typeof pattern === "string" && !isWellFormedGlobV1(pattern)) {
        out.push(
          issue(
            "IR004",
            [...path, "pattern"],
            `invalid glob-v1 pattern: ${JSON.stringify(pattern)}`,
          ),
        );
      }
      return;
    }
    case "prefix":
      checkScalarField(value["field"], [...path, "field"], out);
      checkText(value["value"], [...path, "value"], out);
      return;
  }
}

function validateFormExpr(value: unknown, path: Path, out: IrIssue[]): void {
  if (!isPlainObject(value)) {
    out.push(issue("IR004", path, `expected a form expression object, got ${describe(value)}`));
    return;
  }
  const op: unknown = value["op"];
  if (typeof op !== "string" || !FORM_OPS.has(op)) {
    out.push(issue("IR004", [...path, "op"], `unknown form op: ${describe(op)}`));
    return;
  }
  switch (op) {
    case "atom": {
      const atom: unknown = value["value"];
      if (!isPlainObject(atom)) {
        out.push(
          issue("IR004", [...path, "value"], `expected a form atom object, got ${describe(atom)}`),
        );
        return;
      }
      const noun: unknown = atom["noun"];
      if (typeof noun !== "string" || !COMPOUND_NOUN_PATTERN.test(noun)) {
        out.push(
          issue("IR004", [...path, "value", "noun"], `invalid compound noun: ${describe(noun)}`),
        );
      }
      const guidance: unknown = atom["guidance"];
      if (typeof guidance !== "string" || guidance.length === 0) {
        out.push(
          issue("IR004", [...path, "value", "guidance"], "guidance must be a non-empty string"),
        );
      } else {
        checkText(guidance, [...path, "value", "guidance"], out);
      }
      validateRule(atom["rule"], [...path, "value", "rule"], out);
      return;
    }
    case "all":
    case "any": {
      const forms: unknown = value["forms"];
      if (!Array.isArray(forms)) {
        out.push(issue("IR004", [...path, "forms"], `expected an array, got ${describe(forms)}`));
        return;
      }
      if (forms.length === 0) {
        out.push(issue("IR004", [...path, "forms"], `FormExpr ${op} requires at least one operand`));
        return;
      }
      (forms as readonly unknown[]).forEach((child: unknown, index: number) => {
        validateFormExpr(child, [...path, "forms", index], out);
      });
      return;
    }
    case "not":
      validateFormExpr(value["form"], [...path, "form"], out);
      return;
  }
}

function validateRef(value: unknown, path: Path, out: IrIssue[]): void {
  if (!isPlainObject(value)) {
    out.push(issue("IR003", path, `expected a definition ref object, got ${describe(value)}`));
    return;
  }
  checkIdentifier(value["id"], [...path, "id"], out);
  checkPattern(value["revision"], INT_STRING_PATTERN, [...path, "revision"], out, "revision");
  checkPattern(value["digest"], SHA256_PATTERN, [...path, "digest"], out, "sha-256 digest");
}

function validateProvenance(value: unknown, path: Path, out: IrIssue[]): void {
  if (!isPlainObject(value)) {
    out.push(issue("IR003", path, `expected a provenance object, got ${describe(value)}`));
    return;
  }
  checkText(value["author"], [...path, "author"], out);
  checkText(value["tool"], [...path, "tool"], out);
  checkPattern(value["createdAt"], ISO_UTC_PATTERN, [...path, "createdAt"], out, "UTC timestamp");
  const source: unknown = value["source"];
  if (source === null) return;
  if (!isPlainObject(source)) {
    out.push(
      issue("IR003", [...path, "source"], `expected a source ref or null, got ${describe(source)}`),
    );
    return;
  }
  checkText(source["documentId"], [...path, "source", "documentId"], out);
  checkPattern(
    source["startByte"],
    INT_STRING_PATTERN,
    [...path, "source", "startByte"],
    out,
    "integer",
  );
  checkPattern(source["endByte"], INT_STRING_PATTERN, [...path, "source", "endByte"], out, "integer");
}

function validateGuidance(value: unknown, path: Path, out: IrIssue[]): void {
  if (!Array.isArray(value)) {
    out.push(issue("IR003", path, `expected a guidance array, got ${describe(value)}`));
    return;
  }
  (value as readonly unknown[]).forEach((clause: unknown, index: number) => {
    if (!isPlainObject(clause)) {
      out.push(issue("IR003", [...path, index], `expected a guidance clause, got ${describe(clause)}`));
      return;
    }
    checkText(clause["clauseId"], [...path, index, "clauseId"], out);
    checkText(clause["source"], [...path, index, "source"], out);
    checkPattern(clause["priority"], INT_STRING_PATTERN, [...path, index, "priority"], out, "integer");
    checkText(clause["text"], [...path, index, "text"], out);
  });
}

/**
 * §3.3 rule 5: `importGraph` is sorted by (`id` asc, `revision` numeric asc) with
 * no duplicate `(id, revision)`. The encoder *rejects* violations and never
 * re-sorts — array order is significance, and silently repairing it would change
 * the digest of a record its author already committed to.
 */
function validateImportGraph(value: unknown, path: Path, out: IrIssue[]): void {
  if (!Array.isArray(value)) {
    out.push(issue("IR003", path, `expected an importGraph array, got ${describe(value)}`));
    return;
  }
  const refs = value as readonly unknown[];
  refs.forEach((ref: unknown, index: number) => validateRef(ref, [...path, index], out));

  for (let i = 1; i < refs.length; i += 1) {
    const previous = refs[i - 1];
    const current = refs[i];
    if (!isPlainObject(previous) || !isPlainObject(current)) continue;
    const previousId: unknown = previous["id"];
    const currentId: unknown = current["id"];
    const previousRevision: unknown = previous["revision"];
    const currentRevision: unknown = current["revision"];
    if (
      typeof previousId !== "string" ||
      typeof currentId !== "string" ||
      typeof previousRevision !== "string" ||
      typeof currentRevision !== "string"
    ) {
      continue;
    }
    const byId = compareCodePoints(previousId, currentId);
    const order = byId !== 0 ? byId : compareIntStrings(previousRevision, currentRevision);
    if (order > 0) {
      out.push(
        issue("IR005", [...path, i], "importGraph is not sorted by (id asc, revision numeric asc)"),
      );
    } else if (order === 0) {
      out.push(
        issue(
          "IR005",
          [...path, i],
          `duplicate importGraph entry (${JSON.stringify(currentId)}, ${JSON.stringify(currentRevision)})`,
        ),
      );
    }
  }
}

/** §3.3 rule 5: `requiredEffects` is sorted lexicographically and unique. */
function validateRequiredEffects(value: unknown, path: Path, out: IrIssue[]): void {
  if (!Array.isArray(value)) {
    out.push(issue("IR003", path, `expected a requiredEffects array, got ${describe(value)}`));
    return;
  }
  const tags = value as readonly unknown[];
  tags.forEach((tag: unknown, index: number) => {
    if (typeof tag !== "string" || !EFFECT_TAGS.has(tag)) {
      out.push(issue("IR003", [...path, index], `unknown effect tag: ${describe(tag)}`));
    }
  });
  for (let i = 1; i < tags.length; i += 1) {
    const previous = tags[i - 1];
    const current = tags[i];
    if (typeof previous !== "string" || typeof current !== "string") continue;
    const order = compareCodePoints(previous, current);
    if (order > 0) {
      out.push(issue("IR005", [...path, i], "requiredEffects is not sorted lexicographically"));
    } else if (order === 0) {
      out.push(issue("IR005", [...path, i], `duplicate effect tag: ${JSON.stringify(current)}`));
    }
  }
}

function validateIntension(value: unknown, kind: unknown, path: Path, out: IrIssue[]): void {
  if (!isPlainObject(value)) {
    out.push(issue("IR004", path, `expected an intension object, got ${describe(value)}`));
    return;
  }
  const expr: unknown = value["expr"];
  if (expr !== "rule" && expr !== "form" && expr !== "process") {
    out.push(issue("IR004", [...path, "expr"], `unknown closed-expr tag: ${describe(expr)}`));
    return;
  }
  switch (expr) {
    case "rule":
      validateRule(value["rule"], [...path, "rule"], out);
      break;
    case "form":
      validateFormExpr(value["form"], [...path, "form"], out);
      break;
    case "process": {
      const body: unknown = value["process"];
      if (!isPlainObject(body)) {
        out.push(
          issue("IR004", [...path, "process"], `expected a process body, got ${describe(body)}`),
        );
        break;
      }
      for (const field of PROCESS_FIELDS) {
        validateRef(body[field], [...path, "process", field], out);
      }
      break;
    }
  }

  // IR007: kind/intension admissibility (§3.1).
  if (typeof kind === "string" && (KIND_VALUES as readonly string[]).includes(kind)) {
    const admissible = ADMISSIBLE_EXPRS[kind as DefinitionKind];
    if (!admissible.includes(expr)) {
      out.push(
        issue(
          "IR007",
          path,
          `kind ${JSON.stringify(kind)} admits ${admissible
            .map((tag) => JSON.stringify(tag))
            .join(" | ")}, got ${JSON.stringify(expr)}`,
        ),
      );
    }
  }
}

function validateDefinition(value: unknown, out: IrIssue[]): void {
  if (!isPlainObject(value)) {
    out.push(issue("IR003", [], `expected a definition object, got ${describe(value)}`));
    return;
  }
  if (value["schemaVersion"] !== SCHEMA_VERSION) {
    out.push(
      issue(
        "IR002",
        ["schemaVersion"],
        `unsupported schemaVersion: ${describe(value["schemaVersion"])}`,
      ),
    );
  }
  checkIdentifier(value["id"], ["id"], out);
  checkIdentifier(value["namespace"], ["namespace"], out);
  const kind: unknown = value["kind"];
  if (typeof kind !== "string" || !(KIND_VALUES as readonly string[]).includes(kind)) {
    out.push(issue("IR003", ["kind"], `unknown definition kind: ${describe(kind)}`));
  }
  checkPattern(value["revision"], INT_STRING_PATTERN, ["revision"], out, "revision");
  checkPattern(value["sourceDigest"], SHA256_PATTERN, ["sourceDigest"], out, "sha-256 digest");
  checkText(value["compilerVersion"], ["compilerVersion"], out);
  validateProvenance(value["provenance"], ["provenance"], out);
  validateGuidance(value["guidance"], ["guidance"], out);
  validateImportGraph(value["importGraph"], ["importGraph"], out);
  validateRequiredEffects(value["requiredEffects"], ["requiredEffects"], out);
  validateIntension(value["intension"], kind, ["intension"], out);
}

// ─── emission (§3.3 rules 1–4, 6) ────────────────────────────────────────────
//
// Every emitter returns JSON *text*, so a kernel serializer's output can be
// spliced in verbatim (rule 6) and nothing is ever round-tripped through an
// intermediate object. Emitters assume `validateDefinition` has already run.

/** Emits `{…}` with keys sorted by code point; escaping via `JSON.stringify`. */
function emitObject(entries: readonly (readonly [string, string])[]): string {
  return `{${[...entries]
    .sort((a, b) => compareCodePoints(a[0], b[0]))
    .map(([key, encoded]) => `${JSON.stringify(key)}:${encoded}`)
    .join(",")}}`;
}

function emitScalar(value: string | null): string {
  return value === null ? "null" : JSON.stringify(value);
}

/** §3.3 rule 6: `in.values` encodes null-first, then by code point, unique. */
function emitInValues(values: ReadonlySet<string | null>): string {
  const members = [...values];
  const strings = members.filter((member): member is string => member !== null);
  strings.sort(compareCodePoints);
  const ordered: readonly (string | null)[] = members.some((member) => member === null)
    ? [null, ...strings]
    : strings;
  return `[${ordered.map(emitScalar).join(",")}]`;
}

function emitRule(rule: Rule): string {
  switch (rule.op) {
    case "always":
    case "never":
      return emitObject([["op", JSON.stringify(rule.op)]]);
    case "eq":
      return emitObject([
        ["op", JSON.stringify(rule.op)],
        ["field", JSON.stringify(rule.field)],
        ["value", emitScalar(rule.value)],
      ]);
    case "in":
      return emitObject([
        ["op", JSON.stringify(rule.op)],
        ["field", JSON.stringify(rule.field)],
        ["values", emitInValues(rule.values)],
      ]);
    case "has":
    case "prefix":
      return emitObject([
        ["op", JSON.stringify(rule.op)],
        ["field", JSON.stringify(rule.field)],
        ["value", JSON.stringify(rule.value)],
      ]);
    case "glob":
      return emitObject([
        ["op", JSON.stringify(rule.op)],
        ["field", JSON.stringify(rule.field)],
        ["pattern", JSON.stringify(rule.pattern)],
      ]);
    case "all":
    case "any":
      return emitObject([
        ["op", JSON.stringify(rule.op)],
        ["rules", `[${rule.rules.map(emitRule).join(",")}]`],
      ]);
    case "not":
      return emitObject([
        ["op", JSON.stringify(rule.op)],
        ["rule", emitRule(rule.rule)],
      ]);
  }
}

function emitForm(expr: FormExpr): string {
  switch (expr.op) {
    case "atom":
      return emitObject([
        ["op", JSON.stringify(expr.op)],
        [
          "value",
          emitObject([
            ["noun", JSON.stringify(expr.value.noun)],
            ["rule", emitRule(expr.value.rule)],
            ["guidance", JSON.stringify(expr.value.guidance)],
          ]),
        ],
      ]);
    case "all":
    case "any":
      return emitObject([
        ["op", JSON.stringify(expr.op)],
        ["forms", `[${expr.forms.map(emitForm).join(",")}]`],
      ]);
    case "not":
      return emitObject([
        ["op", JSON.stringify(expr.op)],
        ["form", emitForm(expr.form)],
      ]);
  }
}

function emitRef(ref: DefinitionRef): string {
  return emitObject([
    ["id", JSON.stringify(ref.id)],
    ["revision", JSON.stringify(ref.revision)],
    ["digest", JSON.stringify(ref.digest)],
  ]);
}

function emitIntension(intension: ClosedExpr): string {
  switch (intension.expr) {
    case "rule":
      return emitObject([
        ["expr", JSON.stringify(intension.expr)],
        ["rule", emitRule(intension.rule)],
      ]);
    case "form":
      return emitObject([
        ["expr", JSON.stringify(intension.expr)],
        ["form", emitForm(intension.form)],
      ]);
    case "process":
      return emitObject([
        ["expr", JSON.stringify(intension.expr)],
        [
          "process",
          emitObject(
            PROCESS_FIELDS.map(
              (field) => [field, emitRef(intension.process[field])] as const,
            ),
          ),
        ],
      ]);
  }
}

function emitDefinition(d: Definition): string {
  const { source } = d.provenance;
  return emitObject([
    ["id", JSON.stringify(d.id)],
    ["namespace", JSON.stringify(d.namespace)],
    ["kind", JSON.stringify(d.kind)],
    ["intension", emitIntension(d.intension)],
    [
      "guidance",
      `[${d.guidance
        .map((clause) =>
          emitObject([
            ["clauseId", JSON.stringify(clause.clauseId)],
            ["source", JSON.stringify(clause.source)],
            ["priority", JSON.stringify(clause.priority)],
            ["text", JSON.stringify(clause.text)],
          ]),
        )
        .join(",")}]`,
    ],
    ["revision", JSON.stringify(d.revision)],
    [
      "provenance",
      emitObject([
        ["author", JSON.stringify(d.provenance.author)],
        ["tool", JSON.stringify(d.provenance.tool)],
        [
          "source",
          source === null
            ? "null"
            : emitObject([
                ["documentId", JSON.stringify(source.documentId)],
                ["startByte", JSON.stringify(source.startByte)],
                ["endByte", JSON.stringify(source.endByte)],
              ]),
        ],
        ["createdAt", JSON.stringify(d.provenance.createdAt)],
      ]),
    ],
    ["schemaVersion", JSON.stringify(d.schemaVersion)],
    ["sourceDigest", JSON.stringify(d.sourceDigest)],
    ["compilerVersion", JSON.stringify(d.compilerVersion)],
    ["importGraph", `[${d.importGraph.map(emitRef).join(",")}]`],
    ["requiredEffects", `[${d.requiredEffects.map((tag) => JSON.stringify(tag)).join(",")}]`],
  ]);
}

// ─── §3.2 public surface ─────────────────────────────────────────────────────

/**
 * The canonical encoding of `d` (§3.3): one UTF-8 JSON object on a single line,
 * keys sorted by code point at every level, `JSON.stringify` escaping, every
 * numeric a canonical integer string, no trailing newline.
 *
 * An invalid record is programmer error, not hostile input, so this throws
 * `IrError` carrying every issue found (§0 "Error style").
 */
export function encodeCanonical(d: Definition): string {
  const issues: IrIssue[] = [];
  validateDefinition(d, issues);
  if (issues.length > 0) throw new IrError(issues);
  return emitDefinition(d);
}

/** §3.3 rule 7: `sha256(utf8(encodeCanonical(d)))`, 64 lowercase hex characters. */
export function digestDefinition(d: Definition): Sha256Hex {
  return createHash("sha256").update(encodeCanonical(d), "utf8").digest("hex") as Sha256Hex;
}

/** The revision-bound reference every `importGraph` entry is made of. */
export function refOf(d: Definition): DefinitionRef {
  return Object.freeze({ id: d.id, revision: d.revision, digest: digestDefinition(d) });
}

// ─── decode (hostile-input boundary) ─────────────────────────────────────────

/**
 * Rejects any key outside `known` (IR001) and reports absent ones (IR003). Only
 * the envelope objects are swept here; stray keys inside kernel DSL payloads are
 * caught by the re-encode comparison (IR006), which is strictly stronger.
 */
function checkKnownKeys(
  value: Record<string, unknown>,
  known: readonly string[],
  path: Path,
  out: IrIssue[],
): void {
  for (const key of Object.keys(value)) {
    if (!known.includes(key)) {
      out.push(issue("IR001", [...path, key], `unknown field: ${JSON.stringify(key)}`));
    }
  }
  for (const key of known) {
    if (!(key in value)) {
      out.push(issue("IR003", [...path, key], `missing field: ${JSON.stringify(key)}`));
    }
  }
}

/**
 * §3.3 rule 6 in reverse: a serialized `in.values` array must already be
 * null-first, ascending and unique (IR005) before it is rebuilt as a
 * `ReadonlySet`.
 */
function readInValues(
  raw: readonly unknown[],
  path: Path,
  out: IrIssue[],
): ReadonlySet<string | null> {
  const members: (string | null)[] = [];
  raw.forEach((member: unknown, index: number) => {
    if (member !== null && typeof member !== "string") {
      out.push(issue("IR004", [...path, index], `expected a string or null, got ${describe(member)}`));
      return;
    }
    if (member === null && index !== 0) {
      out.push(issue("IR005", [...path, index], "in.values must place null first"));
    }
    members.push(member);
  });
  for (let i = 1; i < members.length; i += 1) {
    const previous = members[i - 1];
    const current = members[i];
    if (typeof previous !== "string" || typeof current !== "string") continue;
    const order = compareCodePoints(previous, current);
    if (order > 0) {
      out.push(issue("IR005", [...path, i], "in.values is not sorted by code point"));
    } else if (order === 0) {
      out.push(issue("IR005", [...path, i], `duplicate in.values member: ${JSON.stringify(current)}`));
    }
  }
  return new Set(members);
}

/**
 * Rebuilds a `Rule` from parsed JSON. Only structural impossibilities
 * short-circuit here (IR004); field and value discrimination is left to
 * `validateRule`, which runs over the rebuilt tree via `encodeCanonical`.
 */
function readRule(value: unknown, path: Path, out: IrIssue[]): Rule | undefined {
  if (!isPlainObject(value)) {
    out.push(issue("IR004", path, `expected a rule object, got ${describe(value)}`));
    return undefined;
  }
  const op: unknown = value["op"];
  if (typeof op !== "string" || !RULE_OPS.has(op)) {
    out.push(issue("IR004", [...path, "op"], `unknown rule op: ${describe(op)}`));
    return undefined;
  }
  const rebuilt: Record<string, unknown> = { op };
  switch (op) {
    case "always":
    case "never":
      break;
    case "eq":
      rebuilt["field"] = value["field"];
      rebuilt["value"] = value["value"];
      break;
    case "in": {
      const raw: unknown = value["values"];
      if (!Array.isArray(raw)) {
        out.push(issue("IR004", [...path, "values"], `expected an array, got ${describe(raw)}`));
        return undefined;
      }
      rebuilt["field"] = value["field"];
      rebuilt["values"] = readInValues(raw as readonly unknown[], [...path, "values"], out);
      break;
    }
    case "has":
    case "prefix":
      rebuilt["field"] = value["field"];
      rebuilt["value"] = value["value"];
      break;
    case "glob":
      rebuilt["field"] = value["field"];
      rebuilt["pattern"] = value["pattern"];
      break;
    case "all":
    case "any": {
      const raw: unknown = value["rules"];
      if (!Array.isArray(raw)) {
        out.push(issue("IR004", [...path, "rules"], `expected an array, got ${describe(raw)}`));
        return undefined;
      }
      const rules: Rule[] = [];
      let sound = true;
      (raw as readonly unknown[]).forEach((child: unknown, index: number) => {
        const parsed = readRule(child, [...path, "rules", index], out);
        if (parsed === undefined) sound = false;
        else rules.push(parsed);
      });
      if (!sound) return undefined;
      rebuilt["rules"] = rules;
      break;
    }
    case "not": {
      const child = readRule(value["rule"], [...path, "rule"], out);
      if (child === undefined) return undefined;
      rebuilt["rule"] = child;
      break;
    }
  }
  return rebuilt as unknown as Rule;
}

/** Rebuilds a `FormExpr` from parsed JSON; IR004 for anything outside the DSL. */
function readForm(value: unknown, path: Path, out: IrIssue[]): FormExpr | undefined {
  if (!isPlainObject(value)) {
    out.push(issue("IR004", path, `expected a form expression object, got ${describe(value)}`));
    return undefined;
  }
  const op: unknown = value["op"];
  if (typeof op !== "string" || !FORM_OPS.has(op)) {
    out.push(issue("IR004", [...path, "op"], `unknown form op: ${describe(op)}`));
    return undefined;
  }
  switch (op) {
    case "atom": {
      const atom: unknown = value["value"];
      if (!isPlainObject(atom)) {
        out.push(
          issue("IR004", [...path, "value"], `expected a form atom object, got ${describe(atom)}`),
        );
        return undefined;
      }
      checkKnownKeys(atom, ["noun", "rule", "guidance"], [...path, "value"], out);
      const rule = readRule(atom["rule"], [...path, "value", "rule"], out);
      if (rule === undefined) return undefined;
      const rebuilt = {
        noun: atom["noun"],
        rule,
        guidance: atom["guidance"],
      } as unknown as FormAtom;
      return { op: "atom", value: rebuilt };
    }
    case "all":
    case "any": {
      const raw: unknown = value["forms"];
      if (!Array.isArray(raw)) {
        out.push(issue("IR004", [...path, "forms"], `expected an array, got ${describe(raw)}`));
        return undefined;
      }
      const forms: FormExpr[] = [];
      let sound = true;
      (raw as readonly unknown[]).forEach((child: unknown, index: number) => {
        const parsed = readForm(child, [...path, "forms", index], out);
        if (parsed === undefined) sound = false;
        else forms.push(parsed);
      });
      if (!sound) return undefined;
      return { op, forms };
    }
    case "not": {
      const child = readForm(value["form"], [...path, "form"], out);
      return child === undefined ? undefined : { op: "not", form: child };
    }
  }
  return undefined;
}

function readIntension(value: unknown, path: Path, out: IrIssue[]): ClosedExpr | undefined {
  if (!isPlainObject(value)) {
    out.push(issue("IR004", path, `expected an intension object, got ${describe(value)}`));
    return undefined;
  }
  const expr: unknown = value["expr"];
  if (expr !== "rule" && expr !== "form" && expr !== "process") {
    out.push(issue("IR004", [...path, "expr"], `unknown closed-expr tag: ${describe(expr)}`));
    return undefined;
  }
  switch (expr) {
    case "rule": {
      checkKnownKeys(value, ["expr", "rule"], path, out);
      const rule = readRule(value["rule"], [...path, "rule"], out);
      return rule === undefined ? undefined : { expr: "rule", rule };
    }
    case "form": {
      checkKnownKeys(value, ["expr", "form"], path, out);
      const form = readForm(value["form"], [...path, "form"], out);
      return form === undefined ? undefined : { expr: "form", form };
    }
    case "process": {
      checkKnownKeys(value, ["expr", "process"], path, out);
      const body: unknown = value["process"];
      if (!isPlainObject(body)) {
        out.push(
          issue("IR004", [...path, "process"], `expected a process body, got ${describe(body)}`),
        );
        return undefined;
      }
      checkKnownKeys(body, PROCESS_FIELDS, [...path, "process"], out);
      const refs: Record<string, unknown> = {};
      for (const field of PROCESS_FIELDS) {
        const ref: unknown = body[field];
        if (!isPlainObject(ref)) {
          out.push(
            issue(
              "IR003",
              [...path, "process", field],
              `expected a definition ref, got ${describe(ref)}`,
            ),
          );
          return undefined;
        }
        checkKnownKeys(ref, ["id", "revision", "digest"], [...path, "process", field], out);
        refs[field] = { id: ref["id"], revision: ref["revision"], digest: ref["digest"] };
      }
      return { expr: "process", process: refs as unknown as ProcessBody };
    }
  }
}

/**
 * Decoding is validating and fail-closed (§3.2): unknown fields reject (IR001),
 * unknown `schemaVersion` rejects (IR002), formats reject (IR003), the intension
 * is re-parsed against the closed kernel DSL (IR004), canonical array order is
 * checked (IR005), kind/intension admissibility is checked (IR007), and finally
 * the rebuilt record is re-encoded and compared: a mismatch means the input was
 * not the canonical encoding (IR006). The Rust broker (M12) repeats exactly this
 * discipline independently.
 */
export function decodeDefinition(text: string): DecodeOutcome {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, errors: Object.freeze([issue("IR006", [], "input is not JSON")]) };
  }
  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      errors: Object.freeze([issue("IR003", [], `expected a JSON object, got ${describe(parsed)}`)]),
    };
  }

  const errors: IrIssue[] = [];
  checkKnownKeys(parsed, DEFINITION_FIELDS, [], errors);

  const provenance: unknown = parsed["provenance"];
  if (isPlainObject(provenance)) {
    checkKnownKeys(provenance, ["author", "tool", "source", "createdAt"], ["provenance"], errors);
    const source: unknown = provenance["source"];
    if (isPlainObject(source)) {
      checkKnownKeys(
        source,
        ["documentId", "startByte", "endByte"],
        ["provenance", "source"],
        errors,
      );
    }
  }
  const guidance: unknown = parsed["guidance"];
  if (Array.isArray(guidance)) {
    (guidance as readonly unknown[]).forEach((clause: unknown, index: number) => {
      if (isPlainObject(clause)) {
        checkKnownKeys(
          clause,
          ["clauseId", "source", "priority", "text"],
          ["guidance", index],
          errors,
        );
      }
    });
  }
  const importGraph: unknown = parsed["importGraph"];
  if (Array.isArray(importGraph)) {
    (importGraph as readonly unknown[]).forEach((ref: unknown, index: number) => {
      if (isPlainObject(ref)) {
        checkKnownKeys(ref, ["id", "revision", "digest"], ["importGraph", index], errors);
      }
    });
  }

  const intension = readIntension(parsed["intension"], ["intension"], errors);
  if (intension === undefined || errors.length > 0) {
    if (errors.length === 0) {
      errors.push(issue("IR004", ["intension"], "intension is not a closed expression"));
    }
    return { ok: false, errors: Object.freeze(errors) };
  }

  const candidate = { ...parsed, intension } as unknown as Definition;

  let reencoded: string;
  try {
    reencoded = encodeCanonical(candidate);
  } catch (error) {
    return {
      ok: false,
      errors: Object.freeze(
        error instanceof IrError
          ? [...error.issues]
          : [issue("IR006", [], "record could not be re-encoded canonically")],
      ),
    };
  }
  if (reencoded !== text) {
    return {
      ok: false,
      errors: Object.freeze([issue("IR006", [], "input is not the canonical encoding")]),
    };
  }
  return { ok: true, definition: candidate };
}
