/**
 * `LocalBroker` — the process that authenticates a workspace, re-decodes the
 * policy bytes it is handed, enumerates the resource universe, and issues the
 * grant `ground()` freezes into a `ProtectedManifest`.
 *
 * Contract: specs/contracts/m3-interfaces.rn §2.2 (binding, ADR-0006) — hostile
 * re-decode of the canonical text (pin 1), realpath workspace identity (pin 2),
 * the deterministic sorted enumeration with its pinned skips (pin 3), the
 * grounding sequence and monotone per-workspace revisions (pin 4), and
 * `isCurrent`/`revoke` staleness (pin 5); §4 (HK002/HK004/HK005/HK006/HK007);
 * §1.5.5 (the workspace id).
 * Normative: authority-model-1.0 §2 (**a path string is never a capability**:
 * the spelled root and the definition text are both untrusted inputs, and the
 * transition to ValidatedIR happens *here*, on the bytes, not on an object the
 * caller built), §3 (reject, never approximate — HK006 in advisory mode exactly
 * as in native), §4.1 (fail-closed: a grounding failure is a denial with audit,
 * never a throw through this surface).
 *
 * This module owns real IO — `realpath`, `stat`, `readdir` — which is why it
 * lives in harkness-run and not in core (§0 purity). It touches nothing else:
 * no env, no network, no spawn, no clock (time arrives through the injected
 * `Clock`) and no persistence (records go to the injected `AuditSink`).
 *
 * **Why the re-decode is written out here.** §2.2 pin 1 names ir's
 * `decodeDefinition`, but §0 fixes this package's dependencies to `arktype`,
 * `@soverain/harkness-core` and `@soverain/soverain-sqlite` — `@soverain/soverain-ir`
 * is deliberately not among them, and adding it is a manifest change this task
 * does not own. So the boundary is re-implemented here rather than imported,
 * which is in fact the discipline authority-model §2 asks for: the broker is a
 * *separate authority* that must not take the sender's word for anything, and
 * M12's Rust broker will repeat exactly this validation independently against
 * the same canonical bytes. The checks below mirror ir's decode step for step —
 * closed key sets, the pinned `schemaVersion`, kind/intension admissibility, the
 * closed kernel DSL re-parse, canonical array order, and the re-encode
 * comparison that proves the input *was* the canonical encoding. That last
 * check is what makes `sha256(text)` equal to `digestDefinition(decoded)`
 * (definition-protocol-1.0 §4 rule 7), so `policyDigest` is computed from the
 * bytes that crossed the seam and from nothing the caller asserted.
 */
/**
 * {<`decodeScopeDefinition` below is the side of the hostile re-decode boundary
 * that harkd (M12's Rust broker) independently repeats against the identical
 * canonical bytes — two authorities, not one, computing `policyDigest` from
 * what crossed the seam. ^harkd-redecode>}
 */
import { createHash } from "node:crypto";
import { readdirSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";

import { planFromUniverse, validateRepresentable } from "./landlock-subset.js";
import type { RepresentabilityViolation } from "./landlock-subset.js";

import type {
  AuditRecord,
  AuditSink,
  Broker,
  BrokerGrant,
  BrokerOutcome,
  Clock,
  EnforcementMode,
  FormExpr,
  GroundRequest,
  HkCode,
  HkIssue,
  PrincipalContext,
  ResourceEntry,
  ResourceUniverse,
  Rule,
  WorkspaceIdentity,
  WorkspaceRef,
} from "@soverain/harkness-core";

// --- §2.2 the declared surface ----------------------------------------------

export interface LocalBrokerOptions {
  readonly clock: Clock;
  readonly sink: AuditSink;
}

/** HK005 — the workspace could not be authenticated. */
export type WorkspaceOutcome =
  | { readonly ok: true; readonly workspace: WorkspaceIdentity }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

/** HK007 — the workspace could not be enumerated. */
export type UniverseOutcome =
  | { readonly ok: true; readonly universe: ResourceUniverse }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

// --- pinned constants --------------------------------------------------------

/** M3 has exactly one mode (§0); M12's native mode reuses these types unchanged. */
const ENFORCEMENT: EnforcementMode = "advisory";

/** Nothing the broker records is ever suppressed; `HARK_SHADOW` lives in `spawnScoped` (§2.4). */
const SHADOWED = false;

/** Denial records carry no authenticated workspace and no granted revision. */
const NO_WORKSPACE_IDENTITY = "-";
const NO_REVISION = "0";
const NO_POLICY_DIGEST = "";

/** The workspace id prefix (§1.5.5): canonical identity, never a spelled path. */
const WORKSPACE_ID_PREFIX = "ws:";

/** Enumeration skips (§2.2.3): any dot-segment — `.git` among them — and `node_modules`. */
const SKIPPED_DIRECTORY = "node_modules";
const DOT = ".";

// --- shared primitives -------------------------------------------------------

type Path = readonly (string | number)[];

function issue(code: HkCode, path: Path, message: string): HkIssue {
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
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Lexicographic by Unicode code point, not by UTF-16 code unit (§1.5.3). */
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

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// --- the definition boundary (§2.2 pin 1) ------------------------------------
//
// Everything from here to `decodeScopeDefinition` is the hostile-input reader.
// It is deliberately total: it returns issues, never throws, because the text it
// reads is by construction something another process wrote.

const SCHEMA_VERSION = "soverain/definition@1";

const DEFINITION_FIELDS: readonly string[] = [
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
];

const PROVENANCE_FIELDS: readonly string[] = ["author", "tool", "source", "createdAt"];
const SOURCE_FIELDS: readonly string[] = ["documentId", "startByte", "endByte"];
const CLAUSE_FIELDS: readonly string[] = ["clauseId", "source", "priority", "text"];
const REF_FIELDS: readonly string[] = ["id", "revision", "digest"];

const EFFECT_TAGS: ReadonlySet<string> = new Set([
  "fs-read",
  "fs-write",
  "spawn",
  "net",
  "clock",
  "env",
]);

/** The kernel's closed WorkAtom vocabulary; a scope may speak about only two of them. */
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

const INT_STRING_PATTERN = /^(0|[1-9][0-9]*)$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const ISO_UTC_PATTERN =
  /^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]Z$/;
/** The v0.9 atom grammar (kernel-1.0 §3), identical to renown-core's `ragNamePattern`. */
const COMPOUND_NOUN_PATTERN = /^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/;

/** `{` must close before the pattern ends and braces never nest (glob-v1 well-formedness). */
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

/**
 * The canonical encoding, rebuilt from the parsed value: one line, keys sorted
 * by code point at every level, `JSON.stringify` escaping, no whitespace
 * (definition-protocol-1.0 §4). Comparing this against the received text is the
 * check that turns "well-formed" into "*was* the canonical encoding", which is
 * what licenses `sha256(text)` as the definition digest.
 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) {
    return `[${(value as readonly unknown[]).map(canonicalJson).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    compareCodePoints(a, b),
  );
  return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${canonicalJson(held)}`).join(",")}}`;
}

function checkKnownKeys(
  value: Record<string, unknown>,
  known: readonly string[],
  path: Path,
  out: HkIssue[],
): void {
  for (const key of Object.keys(value)) {
    if (!known.includes(key)) {
      out.push(issue("HK004", [...path, key], `unknown field ${JSON.stringify(key)}`));
    }
  }
  for (const key of known) {
    if (!(key in value)) out.push(issue("HK004", [...path, key], "required field is absent"));
  }
}

function checkString(value: unknown, path: Path, out: HkIssue[]): void {
  if (typeof value !== "string") {
    out.push(issue("HK004", path, `expected a string, got ${describe(value)}`));
  }
}

function checkPattern(value: unknown, pattern: RegExp, what: string, path: Path, out: HkIssue[]): void {
  if (typeof value !== "string" || !pattern.test(value)) {
    out.push(issue("HK004", path, `expected ${what}, got ${describe(value)}`));
  }
}

/** Canonical array order (definition-protocol-1.0 §4 rule 5): sorted and unique. */
function checkSortedUnique(values: readonly string[], path: Path, what: string, out: HkIssue[]): void {
  for (let index = 1; index < values.length; index += 1) {
    if (compareCodePoints(values[index - 1]!, values[index]!) >= 0) {
      out.push(issue("HK004", path, `${what} must be sorted by code point and unique`));
      return;
    }
  }
}

// --- the closed kernel DSL re-parse ------------------------------------------

function readScalarField(value: unknown, path: Path, out: HkIssue[]): string | undefined {
  if (typeof value !== "string" || !SCALAR_FIELDS.has(value)) {
    out.push(issue("HK004", path, `unknown scalar field: ${describe(value)}`));
    return undefined;
  }
  return value;
}

function readScalar(value: unknown, path: Path, out: HkIssue[]): string | null | undefined {
  if (value !== null && typeof value !== "string") {
    out.push(issue("HK004", path, `expected a string or null, got ${describe(value)}`));
    return undefined;
  }
  return value;
}

/**
 * `in.values` encodes as an array, null first then by code point, unique
 * (definition-protocol-1.0 §4 rule 6). The order is checked, not repaired: a
 * differently ordered array is simply not the canonical encoding.
 */
function readInValues(
  value: unknown,
  path: Path,
  out: HkIssue[],
): ReadonlySet<string | null> | undefined {
  if (!Array.isArray(value)) {
    out.push(issue("HK004", path, `expected an array, got ${describe(value)}`));
    return undefined;
  }
  const members: (string | null)[] = [];
  let sound = true;
  (value as readonly unknown[]).forEach((element: unknown, index: number) => {
    const member = readScalar(element, [...path, index], out);
    if (member === undefined) sound = false;
    else members.push(member);
  });
  if (!sound) return undefined;
  const strings = members.filter((member): member is string => member !== null);
  const nulls = members.length - strings.length;
  if (nulls > 1 || (nulls === 1 && members[0] !== null)) {
    out.push(issue("HK004", path, "in.values must list null first and at most once"));
    return undefined;
  }
  checkSortedUnique(strings, path, "in.values", out);
  return new Set(members);
}

function parseRuleNode(value: unknown, path: Path, out: HkIssue[]): Rule | undefined {
  if (!isPlainObject(value)) {
    out.push(issue("HK004", path, `expected a rule object, got ${describe(value)}`));
    return undefined;
  }
  const op: unknown = value["op"];
  switch (op) {
    case "always":
    case "never":
      checkKnownKeys(value, ["op"], path, out);
      return Object.freeze({ op } as const);
    case "eq": {
      checkKnownKeys(value, ["op", "field", "value"], path, out);
      const field = readScalarField(value["field"], [...path, "field"], out);
      const member = readScalar(value["value"], [...path, "value"], out);
      if (field === undefined || member === undefined) return undefined;
      return Object.freeze({ op: "eq", field, value: member } as const) as Rule;
    }
    case "in": {
      checkKnownKeys(value, ["op", "field", "values"], path, out);
      const field = readScalarField(value["field"], [...path, "field"], out);
      const values = readInValues(value["values"], [...path, "values"], out);
      if (field === undefined || values === undefined) return undefined;
      return Object.freeze({ op: "in", field, values } as const) as Rule;
    }
    case "has": {
      checkKnownKeys(value, ["op", "field", "value"], path, out);
      const field: unknown = value["field"];
      if (typeof field !== "string" || !SET_FIELDS.has(field)) {
        out.push(issue("HK004", [...path, "field"], `unknown set field: ${describe(field)}`));
        return undefined;
      }
      const member: unknown = value["value"];
      if (typeof member !== "string") {
        out.push(issue("HK004", [...path, "value"], `expected a string, got ${describe(member)}`));
        return undefined;
      }
      return Object.freeze({ op: "has", field, value: member } as const) as Rule;
    }
    case "all":
    case "any": {
      checkKnownKeys(value, ["op", "rules"], path, out);
      const raw: unknown = value["rules"];
      if (!Array.isArray(raw)) {
        out.push(issue("HK004", [...path, "rules"], `expected an array, got ${describe(raw)}`));
        return undefined;
      }
      const rules: Rule[] = [];
      let sound = true;
      (raw as readonly unknown[]).forEach((element: unknown, index: number) => {
        const child = parseRuleNode(element, [...path, "rules", index], out);
        if (child === undefined) sound = false;
        else rules.push(child);
      });
      if (!sound) return undefined;
      return Object.freeze({ op, rules: Object.freeze(rules) } as const);
    }
    case "not": {
      checkKnownKeys(value, ["op", "rule"], path, out);
      const child = parseRuleNode(value["rule"], [...path, "rule"], out);
      if (child === undefined) return undefined;
      return Object.freeze({ op: "not", rule: child } as const);
    }
    case "glob": {
      checkKnownKeys(value, ["op", "field", "pattern"], path, out);
      const field = readScalarField(value["field"], [...path, "field"], out);
      const pattern: unknown = value["pattern"];
      if (typeof pattern !== "string" || !isWellFormedGlobV1(pattern)) {
        out.push(issue("HK004", [...path, "pattern"], `invalid glob-v1 pattern: ${describe(pattern)}`));
        return undefined;
      }
      if (field === undefined) return undefined;
      return Object.freeze({ op: "glob", field, pattern } as const) as Rule;
    }
    case "prefix": {
      checkKnownKeys(value, ["op", "field", "value"], path, out);
      const field = readScalarField(value["field"], [...path, "field"], out);
      const member: unknown = value["value"];
      if (typeof member !== "string") {
        out.push(issue("HK004", [...path, "value"], `expected a string, got ${describe(member)}`));
        return undefined;
      }
      if (field === undefined) return undefined;
      return Object.freeze({ op: "prefix", field, value: member } as const) as Rule;
    }
    default:
      out.push(issue("HK004", [...path, "op"], `unknown rule op: ${describe(op)}`));
      return undefined;
  }
}

function parseFormNode(value: unknown, path: Path, out: HkIssue[]): FormExpr | undefined {
  if (!isPlainObject(value)) {
    out.push(issue("HK004", path, `expected a form expression object, got ${describe(value)}`));
    return undefined;
  }
  const op: unknown = value["op"];
  switch (op) {
    case "atom": {
      checkKnownKeys(value, ["op", "value"], path, out);
      const atom: unknown = value["value"];
      if (!isPlainObject(atom)) {
        out.push(issue("HK004", [...path, "value"], `expected a form atom, got ${describe(atom)}`));
        return undefined;
      }
      checkKnownKeys(atom, ["noun", "rule", "guidance"], [...path, "value"], out);
      const noun: unknown = atom["noun"];
      if (typeof noun !== "string" || !COMPOUND_NOUN_PATTERN.test(noun)) {
        out.push(issue("HK004", [...path, "value", "noun"], `invalid compound noun: ${describe(noun)}`));
        return undefined;
      }
      const guidance: unknown = atom["guidance"];
      if (typeof guidance !== "string" || guidance.length === 0) {
        out.push(issue("HK004", [...path, "value", "guidance"], "guidance must be a non-empty string"));
        return undefined;
      }
      const rule = parseRuleNode(atom["rule"], [...path, "value", "rule"], out);
      if (rule === undefined) return undefined;
      return Object.freeze({
        op: "atom",
        value: Object.freeze({ noun, rule, guidance } as const),
      } as const) as FormExpr;
    }
    case "all":
    case "any": {
      checkKnownKeys(value, ["op", "forms"], path, out);
      const raw: unknown = value["forms"];
      if (!Array.isArray(raw) || raw.length === 0) {
        out.push(
          issue("HK004", [...path, "forms"], `expected a non-empty array, got ${describe(raw)}`),
        );
        return undefined;
      }
      const forms: FormExpr[] = [];
      let sound = true;
      (raw as readonly unknown[]).forEach((element: unknown, index: number) => {
        const child = parseFormNode(element, [...path, "forms", index], out);
        if (child === undefined) sound = false;
        else forms.push(child);
      });
      if (!sound) return undefined;
      return Object.freeze({ op, forms: Object.freeze(forms) } as const);
    }
    case "not": {
      checkKnownKeys(value, ["op", "form"], path, out);
      const child = parseFormNode(value["form"], [...path, "form"], out);
      if (child === undefined) return undefined;
      return Object.freeze({ op: "not", form: child } as const);
    }
    default:
      out.push(issue("HK004", [...path, "op"], `unknown form op: ${describe(op)}`));
      return undefined;
  }
}

// --- §1.2.1 the field restriction, re-checked on the decoded form ------------
//
// A scope is a statement about *what operation on what resource*. The template
// constructor enforces this in core (HK002), but a broker that trusted that
// would be trusting the sender: a rule naming `process` or carrying a `has` over
// a set field is a malformed scope no matter who serialized it.

function checkScopeFields(rule: Rule, path: Path, out: HkIssue[]): void {
  switch (rule.op) {
    case "always":
    case "never":
      return;
    case "eq":
    case "in":
    case "glob":
    case "prefix":
      if (rule.field !== "operation" && rule.field !== "resource") {
        out.push(
          issue(
            "HK002",
            [...path, "field"],
            `scope rules may reference only "operation" and "resource"; got ${describe(rule.field)}`,
          ),
        );
      }
      return;
    case "has":
      out.push(
        issue(
          "HK002",
          [...path, "field"],
          `scope rules may not reference set fields; got "has" on ${describe(rule.field)}`,
        ),
      );
      return;
    case "all":
    case "any":
      rule.rules.forEach((operand, index) => checkScopeFields(operand, [...path, "rules", index], out));
      return;
    case "not":
      checkScopeFields(rule.rule, [...path, "rule"], out);
      return;
  }
}

function checkScopeForm(expr: FormExpr, path: Path, out: HkIssue[]): void {
  switch (expr.op) {
    case "atom":
      checkScopeFields(expr.value.rule, [...path, "value", "rule"], out);
      return;
    case "all":
    case "any":
      expr.forms.forEach((operand, index) => checkScopeForm(operand, [...path, "forms", index], out));
      return;
    case "not":
      checkScopeForm(expr.form, [...path, "form"], out);
      return;
  }
}

interface DecodedScope {
  readonly form: FormExpr;
  /** `sha256(utf8(canonical text))` — the definition digest, from the bytes alone. */
  readonly policyDigest: string;
}

type DecodeResult =
  | { readonly ok: true; readonly decoded: DecodedScope }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

/**
 * The whole of §2.2 pin 1: the text is JSON, it is a Definition envelope, its
 * `kind` is `"scope"`, its intension is a closed kernel form, that form obeys
 * the §1.2.1 field restriction, and the text is the *canonical* encoding of what
 * was read back. Structural failures are HK004; a well-formed definition that is
 * not a well-formed *scope* is HK002 (§4).
 */
function decodeScopeDefinition(text: string): DecodeResult {
  if (typeof text !== "string") {
    return { ok: false, errors: Object.freeze([issue("HK004", [], "definition is not text")]) };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, errors: Object.freeze([issue("HK004", [], "definition is not JSON")]) };
  }
  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      errors: Object.freeze([
        issue("HK004", [], `expected a definition object, got ${describe(parsed)}`),
      ]),
    };
  }

  const errors: HkIssue[] = [];
  checkKnownKeys(parsed, DEFINITION_FIELDS, [], errors);

  if (parsed["schemaVersion"] !== SCHEMA_VERSION) {
    errors.push(
      issue(
        "HK004",
        ["schemaVersion"],
        `unknown schemaVersion: ${describe(parsed["schemaVersion"])}`,
      ),
    );
  }
  checkString(parsed["id"], ["id"], errors);
  checkString(parsed["namespace"], ["namespace"], errors);
  checkString(parsed["compilerVersion"], ["compilerVersion"], errors);
  checkPattern(parsed["revision"], INT_STRING_PATTERN, "a canonical integer string", ["revision"], errors);
  checkPattern(parsed["sourceDigest"], SHA256_PATTERN, "64 lowercase hex characters", ["sourceDigest"], errors);

  const provenance: unknown = parsed["provenance"];
  if (!isPlainObject(provenance)) {
    errors.push(issue("HK004", ["provenance"], `expected provenance, got ${describe(provenance)}`));
  } else {
    checkKnownKeys(provenance, PROVENANCE_FIELDS, ["provenance"], errors);
    checkString(provenance["author"], ["provenance", "author"], errors);
    checkString(provenance["tool"], ["provenance", "tool"], errors);
    checkPattern(
      provenance["createdAt"],
      ISO_UTC_PATTERN,
      "YYYY-MM-DDTHH:MM:SSZ",
      ["provenance", "createdAt"],
      errors,
    );
    const source: unknown = provenance["source"];
    if (source !== null) {
      if (!isPlainObject(source)) {
        errors.push(issue("HK004", ["provenance", "source"], `expected a source ref or null, got ${describe(source)}`));
      } else {
        checkKnownKeys(source, SOURCE_FIELDS, ["provenance", "source"], errors);
      }
    }
  }

  const guidance: unknown = parsed["guidance"];
  if (!Array.isArray(guidance)) {
    errors.push(issue("HK004", ["guidance"], `expected an array, got ${describe(guidance)}`));
  } else {
    (guidance as readonly unknown[]).forEach((clause: unknown, index: number) => {
      if (!isPlainObject(clause)) {
        errors.push(issue("HK004", ["guidance", index], `expected a guidance clause, got ${describe(clause)}`));
        return;
      }
      checkKnownKeys(clause, CLAUSE_FIELDS, ["guidance", index], errors);
      checkString(clause["clauseId"], ["guidance", index, "clauseId"], errors);
      checkString(clause["source"], ["guidance", index, "source"], errors);
      checkString(clause["text"], ["guidance", index, "text"], errors);
      checkPattern(
        clause["priority"],
        INT_STRING_PATTERN,
        "a canonical integer string",
        ["guidance", index, "priority"],
        errors,
      );
    });
  }

  const importGraph: unknown = parsed["importGraph"];
  if (!Array.isArray(importGraph)) {
    errors.push(issue("HK004", ["importGraph"], `expected an array, got ${describe(importGraph)}`));
  } else {
    (importGraph as readonly unknown[]).forEach((ref: unknown, index: number) => {
      if (!isPlainObject(ref)) {
        errors.push(issue("HK004", ["importGraph", index], `expected a definition ref, got ${describe(ref)}`));
        return;
      }
      checkKnownKeys(ref, REF_FIELDS, ["importGraph", index], errors);
    });
  }

  const effects: unknown = parsed["requiredEffects"];
  if (!Array.isArray(effects)) {
    errors.push(issue("HK004", ["requiredEffects"], `expected an array, got ${describe(effects)}`));
  } else {
    const tags: string[] = [];
    (effects as readonly unknown[]).forEach((tag: unknown, index: number) => {
      if (typeof tag !== "string" || !EFFECT_TAGS.has(tag)) {
        errors.push(issue("HK004", ["requiredEffects", index], `unknown effect tag: ${describe(tag)}`));
        return;
      }
      tags.push(tag);
    });
    checkSortedUnique(tags, ["requiredEffects"], "requiredEffects", errors);
  }

  // Kind/intension admissibility: the broker grounds scopes and nothing else, so
  // a desk or a sprint arriving here is refused rather than reinterpreted.
  if (parsed["kind"] !== "scope") {
    errors.push(issue("HK004", ["kind"], `expected kind "scope", got ${describe(parsed["kind"])}`));
  }

  const intension: unknown = parsed["intension"];
  let form: FormExpr | undefined;
  if (!isPlainObject(intension)) {
    errors.push(issue("HK004", ["intension"], `expected an intension, got ${describe(intension)}`));
  } else if (intension["expr"] !== "form") {
    errors.push(
      issue("HK004", ["intension", "expr"], `a scope intension must be a form, got ${describe(intension["expr"])}`),
    );
  } else {
    checkKnownKeys(intension, ["expr", "form"], ["intension"], errors);
    form = parseFormNode(intension["form"], ["intension", "form"], errors);
  }

  if (form === undefined || errors.length > 0) {
    if (errors.length === 0) {
      errors.push(issue("HK004", ["intension"], "intension is not a closed form expression"));
    }
    return { ok: false, errors: Object.freeze(errors) };
  }

  // The text must be the canonical encoding of what was just read back; anything
  // else is a record only its sender could reproduce, and its digest would name
  // a policy nobody else computes.
  if (canonicalJson(parsed) !== text) {
    return {
      ok: false,
      errors: Object.freeze([issue("HK004", [], "definition text is not the canonical encoding")]),
    };
  }

  // A well-formed definition can still be a malformed *scope* (§1.2.1) — that is
  // HK002, the template-invalidity code, not an encoding failure.
  const restriction: HkIssue[] = [];
  checkScopeForm(form, ["intension", "form"], restriction);
  if (restriction.length > 0) return { ok: false, errors: Object.freeze(restriction) };

  return { ok: true, decoded: Object.freeze({ form, policyDigest: sha256Hex(text) }) };
}

// --- the broker --------------------------------------------------------------

/** What `evaluate` produced, before anything was audited. */
type Evaluation =
  | { readonly ok: true; readonly grant: BrokerGrant; readonly policyDigest: string }
  | {
      readonly ok: false;
      readonly errors: readonly HkIssue[];
      readonly policyDigest: string;
      readonly workspaceIdentity: string;
    };

function violationDetail(violations: readonly RepresentabilityViolation[]): string {
  return violations.map((violation) => `${violation.noun}:${violation.kind}`).join(",");
}

/**
 * The local workspace broker: the only thing in M3 that turns a spelled path
 * into an authenticated identity and a policy into a concrete grant.
 *
 * Revisions are per workspace identity and monotone within this broker: an
 * identity's first grant is `"1"`, every later grant or `revoke` moves it
 * forward, and no number is ever reused. That is the whole of the staleness
 * story — a manifest names the revision it was issued at, and `isCurrent` is the
 * question `spawnScoped` asks before it enters the enforcement domain (§2.4).
 */
export class LocalBroker implements Broker {
  readonly #clock: Clock;
  readonly #sink: AuditSink;
  /** Workspace identity → its latest revision, as a canonical integer string. */
  readonly #revisions = new Map<string, string>();

  constructor(options: LocalBrokerOptions) {
    this.#clock = options.clock;
    this.#sink = options.sink;
  }

  /**
   * Published so `spawnScoped` (§2.4) can audit `"spawn"`/`"spawn-denied"`
   * through the same trail this broker's own `"grounding"` records use.
   * `SpawnRequest` carries no sink of its own (§2.4's declared surface), and
   * this broker is the only other party a caller hands to `spawnScoped` that
   * was ever given one — a read-only view, no new mutation surface.
   */
  get sink(): AuditSink {
    return this.#sink;
  }

  /**
   * §2.2.2: the root must exist and be a directory, and the identity is its
   * `realpath` — so every symlinked spelling of one workspace authenticates to
   * one `WorkspaceIdentity` (authority-model §2: canonical identity, never a
   * spelled path). A missing root, a file, or anything `realpath` refuses is
   * HK005.
   */
  authenticateWorkspace(ref: WorkspaceRef): WorkspaceOutcome {
    const spelled: unknown = ref?.root;
    if (typeof spelled !== "string" || spelled.length === 0) {
      return {
        ok: false,
        errors: Object.freeze([
          issue("HK005", ["root"], `workspace root must be a non-empty path, got ${describe(spelled)}`),
        ]),
      };
    }

    let canonicalRoot: string;
    try {
      canonicalRoot = realpathSync(spelled);
    } catch (error) {
      return {
        ok: false,
        errors: Object.freeze([
          issue("HK005", ["root"], `workspace root cannot be resolved: ${reason(error)}`),
        ]),
      };
    }

    try {
      if (!statSync(canonicalRoot).isDirectory()) {
        return {
          ok: false,
          errors: Object.freeze([
            issue("HK005", ["root"], `workspace root is not a directory: ${canonicalRoot}`),
          ]),
        };
      }
    } catch (error) {
      return {
        ok: false,
        errors: Object.freeze([
          issue("HK005", ["root"], `workspace root cannot be inspected: ${reason(error)}`),
        ]),
      };
    }

    return {
      ok: true,
      workspace: Object.freeze({
        id: `${WORKSPACE_ID_PREFIX}${sha256Hex(canonicalRoot)}`,
        canonicalRoot,
      }),
    };
  }

  /**
   * §2.2.3: a deterministic sorted walk of the authenticated root. Dot-segments
   * (`.git` among them) and `node_modules` are skipped wholesale; directories
   * are entries so the planner can decide listability and write subtrees;
   * symlinks are recorded in `deniedSymlinks` and are **never** followed and
   * never entries — a link is a second name for a file the universe may not
   * contain, and following one would let a spelled path smuggle in authority.
   * Any IO failure is HK007.
   */
  enumerateUniverse(workspace: WorkspaceIdentity): UniverseOutcome {
    const root: unknown = workspace?.canonicalRoot;
    if (typeof root !== "string" || root.length === 0) {
      return {
        ok: false,
        errors: Object.freeze([
          issue("HK007", ["canonicalRoot"], `workspace has no canonical root: ${describe(root)}`),
        ]),
      };
    }

    const entries: ResourceEntry[] = [];
    const deniedSymlinks: string[] = [];
    try {
      walk(root, "", entries, deniedSymlinks);
    } catch (error) {
      return {
        ok: false,
        errors: Object.freeze([
          issue("HK007", [], `workspace could not be enumerated: ${reason(error)}`),
        ]),
      };
    }

    entries.sort((left, right) => compareCodePoints(left.path, right.path));
    deniedSymlinks.sort(compareCodePoints);
    return {
      ok: true,
      universe: Object.freeze({
        entries: Object.freeze(entries),
        deniedSymlinks: Object.freeze(deniedSymlinks),
      }),
    };
  }

  /**
   * §2.2.4, in order and with no skips: authenticate → re-decode the definition
   * text as hostile input → `validateRepresentable` → enumerate →
   * `planFromUniverse` → allocate the revision → audit. Every failure is a
   * denial carrying HK issues plus exactly one `"grounding-denied"` record;
   * nothing here throws through the broker surface (§4.1 fail-closed).
   */
  ground(request: GroundRequest): BrokerOutcome {
    const principal = principalOf(request);
    const evaluation = this.#evaluate(request);

    if (evaluation.ok) {
      this.#audit({
        kind: "grounding",
        timestamp: this.#clock.now(),
        policyDigest: evaluation.policyDigest,
        workspaceIdentity: evaluation.grant.workspace.id,
        groundingRevision: evaluation.grant.groundingRevision,
        canonicalResourceDecision: `ground - ok ${evaluation.grant.plan.planDigest}`,
        enforcement: ENFORCEMENT,
        shadowed: SHADOWED,
        principalContext: principal,
      });
      return { ok: true, grant: evaluation.grant };
    }

    this.#audit({
      kind: "grounding-denied",
      timestamp: this.#clock.now(),
      policyDigest: evaluation.policyDigest,
      workspaceIdentity: evaluation.workspaceIdentity,
      groundingRevision: NO_REVISION,
      canonicalResourceDecision: `ground - deny ${evaluation.errors[0]?.code ?? "HK005"}`,
      enforcement: ENFORCEMENT,
      shadowed: SHADOWED,
      principalContext: principal,
    });
    return { ok: false, errors: evaluation.errors };
  }

  /** §2.2.5: a manifest is live only at the workspace's latest revision. */
  isCurrent(workspaceId: string, groundingRevision: string): boolean {
    if (typeof workspaceId !== "string" || typeof groundingRevision !== "string") return false;
    return this.#revisions.get(workspaceId) === groundingRevision;
  }

  /**
   * §2.2.5: revocation moves the workspace forward, so every manifest issued at
   * an earlier revision is stale from this moment on. Mid-session fencing of an
   * already running child is explicitly out of scope until M13 — this is
   * advisory honesty, not containment.
   */
  revoke(workspaceId: string): void {
    if (typeof workspaceId !== "string" || workspaceId.length === 0) return;
    this.#advance(workspaceId);
  }

  // --- internals -------------------------------------------------------------

  /**
   * Total: the §2.2.4 sequence with every stage's failure turned into issues.
   * The catch-all is the fail-closed floor — an unforeseen throw anywhere in
   * decoding or planning becomes a denial, never an exception on the authority
   * path.
   */
  #evaluate(request: GroundRequest): Evaluation {
    try {
      // 1. Authenticate. A path string carries no authority until this returns.
      const authenticated = this.authenticateWorkspace(request?.workspace ?? { root: "" });
      if (!authenticated.ok) {
        return {
          ok: false,
          errors: authenticated.errors,
          policyDigest: NO_POLICY_DIGEST,
          workspaceIdentity: NO_WORKSPACE_IDENTITY,
        };
      }
      const workspace = authenticated.workspace;

      // 2. Re-decode the bytes. The caller's object never crossed the seam.
      const decoded = decodeScopeDefinition(request?.definition as string);
      if (!decoded.ok) {
        return {
          ok: false,
          errors: decoded.errors,
          policyDigest: NO_POLICY_DIGEST,
          workspaceIdentity: workspace.id,
        };
      }
      const { form, policyDigest } = decoded.decoded;

      // 3. Reject, never approximate (authority-model §3) — in advisory mode
      //    exactly as in native, so both accept the same policy set.
      const report = validateRepresentable(form);
      if (!report.ok) {
        return {
          ok: false,
          errors: Object.freeze([
            issue(
              "HK006",
              ["intension", "form"],
              `policy is outside the Landlock-representable subset: ${violationDetail(report.violations)}`,
            ),
          ]),
          policyDigest,
          workspaceIdentity: workspace.id,
        };
      }

      // 4. Enumerate, then 5. plan against that snapshot.
      const enumerated = this.enumerateUniverse(workspace);
      if (!enumerated.ok) {
        return {
          ok: false,
          errors: enumerated.errors,
          policyDigest,
          workspaceIdentity: workspace.id,
        };
      }
      const universe = enumerated.universe;
      const plan = planFromUniverse(form, universe);

      // 6. Allocate the revision — monotone, per workspace identity, from "1".
      const groundingRevision = this.#advance(workspace.id);

      return {
        ok: true,
        policyDigest,
        grant: Object.freeze({ workspace, universe, plan, groundingRevision }),
      };
    } catch (error) {
      return {
        ok: false,
        errors: Object.freeze([issue("HK006", [], `grounding failed: ${reason(error)}`)]),
        policyDigest: NO_POLICY_DIGEST,
        workspaceIdentity: NO_WORKSPACE_IDENTITY,
      };
    }
  }

  /** The next canonical integer string for this workspace; `"1"` the first time. */
  #advance(workspaceId: string): string {
    const current = this.#revisions.get(workspaceId);
    const next = String((current === undefined ? 0 : Number(current)) + 1);
    this.#revisions.set(workspaceId, next);
    return next;
  }

  #audit(record: AuditRecord): void {
    this.#sink.append(Object.freeze(record));
  }
}

/** A denial still names who asked; a misshapen request names nobody, not somebody wrong. */
function principalOf(request: GroundRequest): PrincipalContext {
  const principal: unknown = request?.principal;
  if (!isPlainObject(principal)) return Object.freeze({ principal: "-", tool: "-" });
  const who: unknown = principal["principal"];
  const tool: unknown = principal["tool"];
  return Object.freeze({
    principal: typeof who === "string" ? who : "-",
    tool: typeof tool === "string" ? tool : "-",
  });
}

/**
 * Depth-first over the workspace, collecting workspace-relative paths. The
 * ordering here is incidental — `enumerateUniverse` sorts both lists by code
 * point afterwards, because a pre-order walk is not the same order as a sorted
 * one (`src-x` sorts before `src/app.ts`, but the walk emits it after).
 */
function walk(root: string, relative: string, entries: ResourceEntry[], denied: string[]): void {
  const absolute = relative === "" ? root : join(root, relative);
  for (const dirent of readdirSync(absolute, { withFileTypes: true })) {
    const name = dirent.name;
    if (name.startsWith(DOT) || name === SKIPPED_DIRECTORY) continue;
    const path = relative === "" ? name : `${relative}/${name}`;

    // Checked before `isDirectory`/`isFile`, which are false for a link anyway —
    // stating the order makes the "never followed" guarantee legible.
    if (dirent.isSymbolicLink()) {
      denied.push(path);
      continue;
    }
    if (dirent.isDirectory()) {
      entries.push(Object.freeze({ path, kind: "directory" as const }));
      walk(root, path, entries, denied);
      continue;
    }
    if (dirent.isFile()) {
      entries.push(Object.freeze({ path, kind: "file" as const }));
    }
    // Anything else — a socket, a fifo, a device — is not a resource this
    // vocabulary can describe, so it is simply not in the universe.
  }
}
