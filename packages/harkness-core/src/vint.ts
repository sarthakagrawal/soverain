/**
 * vint — turning a function-valued policy template into a plain-value Visa.
 *
 * THE LAW (reconciling README.md:111 with the proposal of 2026-09-04, per
 * design-questions/v3-function-valued-scopes-and-visas.rn, option A with B's
 * language as the first admitted function class): functions live only in
 * TEMPLATES, at design time. Enforcement never evaluates a function — it
 * consults a `Visa`, a plain frozen value computed once, at "vint" time, from
 * a `PermissionTerm` template and a `VintWorld` snapshot. This mirrors what
 * `ground()` already does when it snapshots dynamic desk membership into the
 * `ProtectedManifest` at the authority transition (see `./ground.ts`):
 * dynamism is frozen INTO the value, never carried forward as code.
 *
 * A "function-valued permission" is therefore never a JavaScript closure — a
 * closure is neither inspectable nor decidable, which is exactly what
 * README.md:111 forbids. It is declarative data: `PermissionTerm` is a
 * closed, total, decidable term algebra (`const` and a bounded `when`/
 * `Condition` vocabulary — time windows and metadata predicates only). No
 * `eval`, no `new Function`, no regular expressions, no arithmetic, no
 * comparison beyond the time-window ordering, no reference to anything
 * outside the supplied `VintWorld`, and no unbounded recursion: `MAX_DEPTH`
 * and `MAX_NODES` below bound the term, and `validatePermissionTerm` is a
 * total structural validator (never throws) that proves the term is
 * function-free before anything is evaluated. That is what makes "no more
 * expressive than time windows and metadata predicates" a property of the
 * TYPE, checkable by a machine, rather than a promise about how templates
 * happen to be written.
 *
 * `vint()` is pure and fails closed: it refuses any template that does not
 * pass `validatePermissionTerm` BEFORE evaluating anything, exactly as
 * `ground()` refuses a template carrying the neutral element before asking
 * the broker for anything (invariant 4: refuse before authority is
 * computed). `verifyVisa()` mirrors `@soverain/sprint-core`'s
 * `verifyManifest`: deep-frozen check, shape check, recomputed digest, and
 * — because a Visa is the one thing enforcement ever reads — an explicit
 * deep scan asserting no function (or accessor, symbol, or polluted
 * prototype) is reachable anywhere in it.
 *
 * This module is additive. `ground()` does not consume it: no Visa reaches
 * `allows()` or `explain()` today. See the module-level note at the bottom
 * for exactly what remains to wire enforcement to it.
 *
 * Pure module: no IO of any kind, same discipline as `./ground.ts` §0. The
 * vint instant is not read from a clock in here — it is the `at` field the
 * caller already stamped onto the `VintWorld` (typically via the same
 * `Clock` seam `ground()` uses), so `vint()` itself is a deterministic
 * function of its two arguments: the same template and the same world
 * always produce a byte-identical `Visa`.
 */
import { createHash } from "node:crypto";

// --- the closed policy language ---------------------------------------------

export interface ConstTerm {
  readonly op: "const";
  readonly value: string;
}

export interface WhenTerm {
  readonly op: "when";
  readonly condition: Condition;
  readonly then: PermissionTerm;
  readonly otherwise: PermissionTerm;
}

/** A closed, total term algebra. Nothing outside this union is a permission term. */
export type PermissionTerm = ConstTerm | WhenTerm;

/** ISO-8601 UTC seconds, `"YYYY-MM-DDTHH:MM:SSZ"`; half-open `[from, until)`. */
export interface TimeWindowCondition {
  readonly op: "timeWindow";
  readonly from: string | null;
  readonly until: string | null;
}

export interface MetadataEqualsCondition {
  readonly op: "metadataEquals";
  readonly key: string;
  readonly value: string;
}

export interface MetadataInCondition {
  readonly op: "metadataIn";
  readonly key: string;
  readonly values: readonly string[];
}

export interface MetadataAbsentCondition {
  readonly op: "metadataAbsent";
  readonly key: string;
}

export interface AllOfCondition {
  readonly op: "allOf";
  readonly conditions: readonly Condition[];
}

export interface AnyOfCondition {
  readonly op: "anyOf";
  readonly conditions: readonly Condition[];
}

export interface NotCondition {
  readonly op: "not";
  readonly condition: Condition;
}

/** A closed, total condition algebra: time windows and metadata predicates only. */
export type Condition =
  | TimeWindowCondition
  | MetadataEqualsCondition
  | MetadataInCondition
  | MetadataAbsentCondition
  | AllOfCondition
  | AnyOfCondition
  | NotCondition;

const CONDITION_OPS = new Set([
  "timeWindow",
  "metadataEquals",
  "metadataIn",
  "metadataAbsent",
  "allOf",
  "anyOf",
  "not",
]);

// --- bounds ------------------------------------------------------------------
//
// Explicit, documented, and tested at the boundary (exactly the cap, and one
// over). Both bound the SAME thing a policy reviewer must be able to hold in
// their head: a template is a document, not a program, and must stay small
// enough to read in full before it is vinted.
//
// MAX_TERM_DEPTH = 16: a `when` chain sixteen deep (or a `not`/`allOf`/`anyOf`
// nesting of the same order) is already far past any policy anyone has
// written by hand for this project; it is generous for real templates while
// still bounding recursion depth (stack safety) to a small constant.
//
// MAX_TERM_NODES = 256: caps the total number of PermissionTerm/Condition
// nodes in the whole term (leaf strings and string arrays are not counted),
// independent of depth — a wide, shallow term (e.g. one `anyOf` with many
// branches) is bounded by this even though it might satisfy the depth cap.
export const MAX_TERM_DEPTH = 16;
export const MAX_TERM_NODES = 256;

/** A generous, independent cap on `VintWorld.metadata` size (same rationale). */
export const MAX_METADATA_KEYS = 256;

/**
 * A cap on every leaf STRING in a term or a world — const values, condition
 * keys and values, `metadataIn` entries, and metadata keys and values.
 *
 * The node and depth caps bound a term's SHAPE; without this one its SIZE is
 * still unbounded, so a term of two nodes could carry a megabyte of text and
 * defeat the "a template is a document a reviewer reads in full before it is
 * vinted" standard that the other two caps exist to uphold. A long string is
 * inert — it is not a function and cannot execute — so this is a
 * reviewability bound, not a safety one, and it is deliberately generous.
 */
export const MAX_STRING_LENGTH = 4096;

/**
 * A cap on the LENGTH of a `metadataIn.values` list.
 *
 * The node cap counts objects and the depth cap counts nesting; an ARRAY is
 * transparent to both, so before this a two-node term could carry a million
 * strings and take a second to validate. Together with `MAX_STRING_LENGTH`
 * this is what actually bounds a term's size, which the node and depth caps
 * alone do not.
 */
export const MAX_LIST_LENGTH = 256;

const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

// --- issues --------------------------------------------------------------

export type VintCode =
  | "VI001" // invalid shape: wrong type, wrong keys, or a field of the wrong primitive type
  | "VI002" // nesting depth exceeds MAX_TERM_DEPTH
  | "VI003" // node count exceeds MAX_TERM_NODES
  | "VI004" // op is not a member of the closed term/condition vocabulary
  | "VI005" // allOf/anyOf with an empty conditions list
  | "VI006" // a timestamp does not match TIMESTAMP_PATTERN
  | "VI007" // timeWindow.from >= timeWindow.until
  | "VI008" // timeWindow with both from and until null
  | "VI009" // a function value was found somewhere in the input
  | "VI010" // an unsafe shape was found: accessor property, symbol key, forbidden
  //          key name, or a prototype other than Object.prototype/Array.prototype/null
  | "VI011" // a visa (or other value expected to be deep-frozen) is not deep-frozen
  | "VI012" // invalid Visa shape
  | "VI013" // Visa digest/identity does not match its own frozen fields (tamper)
  | "VI014"; // a leaf string exceeds MAX_STRING_LENGTH

export interface VintIssue {
  readonly code: VintCode;
  readonly path: readonly (string | number)[];
  readonly message: string;
}

function issue(code: VintCode, path: readonly (string | number)[], message: string): VintIssue {
  return Object.freeze({ code, path: Object.freeze([...path]), message });
}

// --- the inspectability guarantee: a deep, generic safety scan --------------
//
// This is the most security-critical function in the module. It is called on
// every node BEFORE any grammar-aware field is read, and it never coerces,
// never invokes a getter, and never trusts a prototype. It answers exactly
// one question — "can this subtree be read as inert data?" — independently
// of whether the data happens to match the PermissionTerm/Condition grammar.
//
// A grammar check alone is not enough: a grammar check that reads only the
// keys it expects (`op`, `value`, ...) would silently ignore an *extra*,
// unexpected key carrying a function (a "closure smuggled at depth"). This
// scan instead enumerates EVERY own key — enumerable or not, via
// `getOwnPropertyNames`/`getOwnPropertySymbols` — and rejects the whole
// subtree if anything on it cannot be safely read as plain data.
const FORBIDDEN_KEY_NAMES = new Set(["__proto__", "constructor", "prototype"]);

function safetyScan(
  value: unknown,
  path: readonly (string | number)[],
  depth: number,
  nodes: { count: number },
): readonly VintIssue[] {
  if (typeof value === "function") {
    return [issue("VI009", path, "a function value is not permitted anywhere in a permission term")];
  }
  if (typeof value === "symbol" || typeof value === "bigint") {
    return [issue("VI010", path, `a ${typeof value} value is not permitted anywhere in a permission term`)];
  }
  if (value === null || typeof value !== "object") {
    return []; // string | number | boolean | undefined: inert, grammar checks the type.
  }

  const isArray = Array.isArray(value);

  // A "node" here means the same thing `validateTermNode`/`validateConditionNode`
  // count: a term or condition OBJECT. Arrays (`conditions`, `values`) are
  // transparent wrappers — counting them, or the depth of reaching through
  // them, would make this pre-scan's cap disagree with the structural
  // validator's cap on the very same input. So only non-array objects consume
  // the node/depth budget; an array's elements are scanned at the array's own
  // depth, not one deeper.
  if (!isArray) {
    nodes.count += 1;
    if (nodes.count > MAX_TERM_NODES) {
      return [issue("VI003", path, `term exceeds the ${MAX_TERM_NODES}-node cap`)];
    }
    if (depth > MAX_TERM_DEPTH) {
      return [issue("VI002", path, `term exceeds the ${MAX_TERM_DEPTH}-level depth cap`)];
    }
  }

  const prototype = Object.getPrototypeOf(value) as unknown;
  const validPrototype = isArray ? prototype === Array.prototype : prototype === Object.prototype || prototype === null;
  if (!validPrototype) {
    return [issue("VI010", path, "unexpected prototype (possible prototype pollution)")];
  }

  const symbolKeys = Object.getOwnPropertySymbols(value as object);
  if (symbolKeys.length > 0) {
    return [issue("VI010", path, "symbol-keyed properties are not permitted")];
  }

  const names = Object.getOwnPropertyNames(value as object);
  const issues: VintIssue[] = [];
  for (const name of names) {
    if (isArray && name === "length") continue;
    if (FORBIDDEN_KEY_NAMES.has(name)) {
      issues.push(issue("VI010", [...path, name], `forbidden property name ${JSON.stringify(name)}`));
      continue;
    }
    if (isArray && !/^(0|[1-9]\d*)$/.test(name)) {
      issues.push(issue("VI010", [...path, name], "array carries a non-index own property"));
      continue;
    }
    const descriptor = Object.getOwnPropertyDescriptor(value as object, name);
    if (descriptor === undefined) continue;
    if (descriptor.get !== undefined || descriptor.set !== undefined) {
      // Never invoke it: an accessor cannot be safely inspected without
      // running arbitrary code, so the whole subtree is refused unread.
      issues.push(issue("VI010", [...path, name], "accessor properties (getters/setters) are not permitted"));
      continue;
    }
    const childDepth = isArray ? depth : depth + 1;
    issues.push(...safetyScan(descriptor.value, [...path, name], childDepth, nodes));
  }
  return issues;
}

/** A fresh, independent counter/scan entry point — never shares state across calls. */
function scanRaw(value: unknown): readonly VintIssue[] {
  return safetyScan(value, [], 1, { count: 0 });
}

// --- structural validation ---------------------------------------------------

type NodeState = { count: number };

function exactKeys(value: object, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const want = [...expected].sort();
  return actual.length === want.length && actual.every((key, index) => key === want[index]);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateTimestampField(
  value: unknown,
  path: readonly (string | number)[],
): { readonly ok: true; readonly value: string } | { readonly ok: false; readonly errors: VintIssue[] } {
  if (typeof value !== "string" || !TIMESTAMP_PATTERN.test(value)) {
    return { ok: false, errors: [issue("VI006", path, "expected an ISO-8601 UTC-seconds timestamp (YYYY-MM-DDTHH:MM:SSZ)")] };
  }
  // The pattern is SHAPE only, and shape accepted 2026-99-99T99:99:99Z. A time
  // window is an ORDERING over these strings, so a value that is not a real
  // instant orders against real ones and the window means nothing. Round-trip
  // it through Date to reject what the calendar does not contain.
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 19) + "Z" !== value) {
    return { ok: false, errors: [issue("VI006", path, `${JSON.stringify(value)} is not a real UTC instant`)] };
  }
  return { ok: true, value };
}

function validateNullableTimestampField(
  value: unknown,
  path: readonly (string | number)[],
): { readonly ok: true; readonly value: string | null } | { readonly ok: false; readonly errors: VintIssue[] } {
  if (value === null) return { ok: true, value: null };
  return validateTimestampField(value, path);
}

function validateStringField(
  value: unknown,
  path: readonly (string | number)[],
): { readonly ok: true; readonly value: string } | { readonly ok: false; readonly errors: VintIssue[] } {
  if (typeof value !== "string") {
    return { ok: false, errors: [issue("VI001", path, "expected a string")] };
  }
  if (value.length > MAX_STRING_LENGTH) {
    return { ok: false, errors: [issue("VI014", path, `string exceeds the ${MAX_STRING_LENGTH}-character cap`)] };
  }
  return { ok: true, value };
}

function validateStringArrayField(
  value: unknown,
  path: readonly (string | number)[],
): { readonly ok: true; readonly value: readonly string[] } | { readonly ok: false; readonly errors: VintIssue[] } {
  if (!Array.isArray(value)) {
    return { ok: false, errors: [issue("VI001", path, "expected an array of strings")] };
  }
  if (value.length > MAX_LIST_LENGTH) {
    return { ok: false, errors: [issue("VI014", path, `list exceeds the ${MAX_LIST_LENGTH}-entry cap`)] };
  }
  const errors: VintIssue[] = [];
  const out: string[] = [];
  value.forEach((entry, index) => {
    if (typeof entry !== "string") {
      errors.push(issue("VI001", [...path, index], "expected a string"));
    } else if (entry.length > MAX_STRING_LENGTH) {
      errors.push(issue("VI014", [...path, index], `string exceeds the ${MAX_STRING_LENGTH}-character cap`));
    } else {
      out.push(entry);
    }
  });
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: Object.freeze(out) };
}

function validateConditionNode(
  raw: unknown,
  path: readonly (string | number)[],
  depth: number,
  state: NodeState,
): { readonly ok: true; readonly condition: Condition } | { readonly ok: false; readonly errors: VintIssue[] } {
  if (depth > MAX_TERM_DEPTH) {
    return { ok: false, errors: [issue("VI002", path, `condition exceeds the ${MAX_TERM_DEPTH}-level depth cap`)] };
  }
  state.count += 1;
  if (state.count > MAX_TERM_NODES) {
    return { ok: false, errors: [issue("VI003", path, `term exceeds the ${MAX_TERM_NODES}-node cap`)] };
  }
  if (!isPlainRecord(raw)) {
    return { ok: false, errors: [issue("VI001", path, "a condition must be a plain object")] };
  }
  const op = raw["op"];
  if (typeof op !== "string" || !CONDITION_OPS.has(op)) {
    return { ok: false, errors: [issue("VI004", [...path, "op"], `unknown condition op ${JSON.stringify(op)}`)] };
  }

  switch (op) {
    case "timeWindow": {
      if (!exactKeys(raw, ["op", "from", "until"])) {
        return { ok: false, errors: [issue("VI001", path, "timeWindow condition must have exactly {op, from, until}")] };
      }
      const from = validateNullableTimestampField(raw["from"], [...path, "from"]);
      if (!from.ok) return from;
      const until = validateNullableTimestampField(raw["until"], [...path, "until"]);
      if (!until.ok) return until;
      if (from.value === null && until.value === null) {
        return { ok: false, errors: [issue("VI008", path, "timeWindow with both bounds null is an error, not \"always\"")] };
      }
      if (from.value !== null && until.value !== null && !(from.value < until.value)) {
        return { ok: false, errors: [issue("VI007", path, "timeWindow.from must be strictly before timeWindow.until")] };
      }
      return { ok: true, condition: Object.freeze({ op, from: from.value, until: until.value }) };
    }
    case "metadataEquals": {
      if (!exactKeys(raw, ["op", "key", "value"])) {
        return { ok: false, errors: [issue("VI001", path, "metadataEquals condition must have exactly {op, key, value}")] };
      }
      const key = validateStringField(raw["key"], [...path, "key"]);
      if (!key.ok) return key;
      const value = validateStringField(raw["value"], [...path, "value"]);
      if (!value.ok) return value;
      return { ok: true, condition: Object.freeze({ op, key: key.value, value: value.value }) };
    }
    case "metadataIn": {
      if (!exactKeys(raw, ["op", "key", "values"])) {
        return { ok: false, errors: [issue("VI001", path, "metadataIn condition must have exactly {op, key, values}")] };
      }
      const key = validateStringField(raw["key"], [...path, "key"]);
      if (!key.ok) return key;
      const values = validateStringArrayField(raw["values"], [...path, "values"]);
      if (!values.ok) return values;
      return { ok: true, condition: Object.freeze({ op, key: key.value, values: values.value }) };
    }
    case "metadataAbsent": {
      if (!exactKeys(raw, ["op", "key"])) {
        return { ok: false, errors: [issue("VI001", path, "metadataAbsent condition must have exactly {op, key}")] };
      }
      const key = validateStringField(raw["key"], [...path, "key"]);
      if (!key.ok) return key;
      return { ok: true, condition: Object.freeze({ op, key: key.value }) };
    }
    case "allOf":
    case "anyOf": {
      if (!exactKeys(raw, ["op", "conditions"])) {
        return { ok: false, errors: [issue("VI001", path, `${op} condition must have exactly {op, conditions}`)] };
      }
      const rawConditions = raw["conditions"];
      if (!Array.isArray(rawConditions)) {
        return { ok: false, errors: [issue("VI001", [...path, "conditions"], "expected an array of conditions")] };
      }
      if (rawConditions.length === 0) {
        return { ok: false, errors: [issue("VI005", [...path, "conditions"], `${op} with an empty conditions list is an error, not a vacuous truth`)] };
      }
      const out: Condition[] = [];
      const errors: VintIssue[] = [];
      rawConditions.forEach((entry, index) => {
        const result = validateConditionNode(entry, [...path, "conditions", index], depth + 1, state);
        if (result.ok) out.push(result.condition);
        else errors.push(...result.errors);
      });
      if (errors.length > 0) return { ok: false, errors };
      return { ok: true, condition: Object.freeze({ op, conditions: Object.freeze(out) }) };
    }
    case "not": {
      if (!exactKeys(raw, ["op", "condition"])) {
        return { ok: false, errors: [issue("VI001", path, "not condition must have exactly {op, condition}")] };
      }
      const inner = validateConditionNode(raw["condition"], [...path, "condition"], depth + 1, state);
      if (!inner.ok) return inner;
      return { ok: true, condition: Object.freeze({ op, condition: inner.condition }) };
    }
    /* istanbul ignore next -- CONDITION_OPS already narrowed `op` above */
    default:
      return { ok: false, errors: [issue("VI004", [...path, "op"], `unknown condition op ${JSON.stringify(op)}`)] };
  }
}

function validateTermNode(
  raw: unknown,
  path: readonly (string | number)[],
  depth: number,
  state: NodeState,
): { readonly ok: true; readonly term: PermissionTerm } | { readonly ok: false; readonly errors: VintIssue[] } {
  if (depth > MAX_TERM_DEPTH) {
    return { ok: false, errors: [issue("VI002", path, `term exceeds the ${MAX_TERM_DEPTH}-level depth cap`)] };
  }
  state.count += 1;
  if (state.count > MAX_TERM_NODES) {
    return { ok: false, errors: [issue("VI003", path, `term exceeds the ${MAX_TERM_NODES}-node cap`)] };
  }
  if (!isPlainRecord(raw)) {
    return { ok: false, errors: [issue("VI001", path, "a permission term must be a plain object")] };
  }
  const rawOp = raw["op"];
  if (typeof rawOp !== "string" || (rawOp !== "const" && rawOp !== "when")) {
    return { ok: false, errors: [issue("VI004", [...path, "op"], `unknown term op ${JSON.stringify(rawOp)}`)] };
  }
  const op = rawOp;

  if (op === "const") {
    if (!exactKeys(raw, ["op", "value"])) {
      return { ok: false, errors: [issue("VI001", path, "const term must have exactly {op, value}")] };
    }
    const value = validateStringField(raw["value"], [...path, "value"]);
    if (!value.ok) return value;
    return { ok: true, term: Object.freeze({ op, value: value.value }) };
  }

  // op === "when"
  if (!exactKeys(raw, ["op", "condition", "then", "otherwise"])) {
    return { ok: false, errors: [issue("VI001", path, "when term must have exactly {op, condition, then, otherwise}")] };
  }
  const condition = validateConditionNode(raw["condition"], [...path, "condition"], depth + 1, state);
  const errors: VintIssue[] = [];
  if (!condition.ok) errors.push(...condition.errors);
  const then = validateTermNode(raw["then"], [...path, "then"], depth + 1, state);
  if (!then.ok) errors.push(...then.errors);
  const otherwise = validateTermNode(raw["otherwise"], [...path, "otherwise"], depth + 1, state);
  if (!otherwise.ok) errors.push(...otherwise.errors);
  if (errors.length > 0) return { ok: false, errors };
  // TypeScript cannot see the .ok narrowing survived three independent ifs.
  return {
    ok: true,
    term: Object.freeze({
      op,
      condition: (condition as { readonly condition: Condition }).condition,
      then: (then as { readonly term: PermissionTerm }).term,
      otherwise: (otherwise as { readonly term: PermissionTerm }).term,
    }),
  };
}

export type TermValidationOutcome =
  | { readonly ok: true; readonly term: PermissionTerm }
  | { readonly ok: false; readonly errors: readonly VintIssue[] };

/**
 * Total; never throws. Refuses anything that is not, byte for byte, a member
 * of the closed `PermissionTerm` algebra: unknown ops, out-of-band fields,
 * malformed timestamps, degenerate time windows, empty `allOf`/`anyOf`,
 * over-deep or over-large terms, and — the inspectability guarantee — any
 * function, accessor, symbol key, or polluted prototype anywhere in the
 * input, whether or not it sits on a field this grammar reads.
 */
export function validatePermissionTerm(value: unknown): TermValidationOutcome {
  // TOTAL, and it takes a try/catch to actually be so. The scan reads a value
  // through `Array.isArray`, `getOwnPropertyNames` and `getOwnPropertyDescriptor`,
  // and a REVOKED Proxy throws from all three while a hostile `ownKeys` trap can
  // throw from any of them. Without this the "never throws" property claimed
  // above was false, and a caller relying on a discriminated outcome got an
  // exception on a decision path instead. A throw is refused as VI010.
  try {
    const unsafe = scanRaw(value);
    if (unsafe.length > 0) return { ok: false, errors: Object.freeze(unsafe) };
    const result = validateTermNode(value, [], 1, { count: 0 });
    if (!result.ok) return { ok: false, errors: Object.freeze(result.errors) };
    return { ok: true, term: result.term };
  } catch (error) {
    return {
      ok: false,
      errors: Object.freeze([
        issue("VI010", [], `term could not be inspected as inert data: ${error instanceof Error ? error.message : String(error)}`),
      ]),
    };
  }
}

// --- the world snapshot --------------------------------------------------

/** Mirrors what `ground()` snapshots into `ProtectedManifest`: values are strings only. */
export interface VintWorld {
  readonly at: string;
  readonly metadata: Readonly<Record<string, string>>;
}

export type WorldValidationOutcome =
  | { readonly ok: true; readonly world: VintWorld }
  | { readonly ok: false; readonly errors: readonly VintIssue[] };

function validateWorld(value: unknown): WorldValidationOutcome {
  try {
    return validateWorldInner(value);
  } catch (error) {
    return {
      ok: false,
      errors: Object.freeze([
        issue("VI010", [], `world could not be inspected as inert data: ${error instanceof Error ? error.message : String(error)}`),
      ]),
    };
  }
}

function validateWorldInner(value: unknown): WorldValidationOutcome {
  const unsafe = scanRaw(value);
  if (unsafe.length > 0) return { ok: false, errors: Object.freeze(unsafe) };
  if (!isPlainRecord(value) || !exactKeys(value, ["at", "metadata"])) {
    return { ok: false, errors: Object.freeze([issue("VI001", [], "a VintWorld must have exactly {at, metadata}")]) };
  }
  const at = validateTimestampField(value["at"], ["at"]);
  const errors: VintIssue[] = [];
  if (!at.ok) errors.push(...at.errors);
  const rawMetadata = value["metadata"];
  const metadata: Record<string, string> = {};
  if (!isPlainRecord(rawMetadata)) {
    errors.push(issue("VI001", ["metadata"], "expected a plain object of string to string"));
  } else {
    const keys = Object.keys(rawMetadata);
    if (keys.length > MAX_METADATA_KEYS) {
      errors.push(issue("VI003", ["metadata"], `metadata exceeds the ${MAX_METADATA_KEYS}-key cap`));
    }
    for (const key of keys) {
      if (key.length > MAX_STRING_LENGTH) {
        errors.push(issue("VI014", ["metadata", key.slice(0, 32)], `metadata key exceeds the ${MAX_STRING_LENGTH}-character cap`));
        continue;
      }
      const entry = validateStringField(rawMetadata[key], ["metadata", key]);
      if (!entry.ok) errors.push(...entry.errors);
      else metadata[key] = entry.value;
    }
  }
  if (errors.length > 0) return { ok: false, errors: Object.freeze(errors) };
  // TypeScript cannot see that `errors.length === 0` implies `at.ok`.
  const atValue = (at as { readonly ok: true; readonly value: string }).value;
  return { ok: true, world: Object.freeze({ at: atValue, metadata: Object.freeze(metadata) }) };
}

// --- canonical encoding and digests -----------------------------------------

type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

function isPlainJsonObject(value: unknown): value is { readonly [key: string]: JsonValue } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

/** Deterministic canonical JSON: object keys sorted, no whitespace. Only ever
 * called on values this module built itself, so it can throw on anything
 * else — that would be a programmer error, not untrusted input. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (!isPlainJsonObject(value)) {
    throw new TypeError("canonicalJson accepts plain JSON values only");
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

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

/**
 * `Object.values` skips non-enumerable properties, so an unfrozen object hidden
 * on one passed this check. Walk every own name instead, and read through
 * descriptors so an accessor is not invoked while we are asking about freezing.
 */
function isDeepFrozen(value: unknown): boolean {
  if (value === null || typeof value !== "object") return true;
  if (!Object.isFrozen(value)) return false;
  for (const name of Object.getOwnPropertyNames(value as object)) {
    const descriptor = Object.getOwnPropertyDescriptor(value as object, name);
    if (descriptor === undefined) continue;
    if (descriptor.get !== undefined || descriptor.set !== undefined) return false;
    if (!isDeepFrozen(descriptor.value)) return false;
  }
  return true;
}

// --- evaluation --------------------------------------------------------------

function evaluateCondition(condition: Condition, world: VintWorld): boolean {
  switch (condition.op) {
    case "timeWindow": {
      const afterFrom = condition.from === null || world.at >= condition.from;
      const beforeUntil = condition.until === null || world.at < condition.until;
      return afterFrom && beforeUntil;
    }
    case "metadataEquals":
      return Object.prototype.hasOwnProperty.call(world.metadata, condition.key) && world.metadata[condition.key] === condition.value;
    case "metadataIn":
      return Object.prototype.hasOwnProperty.call(world.metadata, condition.key) && condition.values.includes(world.metadata[condition.key] as string);
    case "metadataAbsent":
      return !Object.prototype.hasOwnProperty.call(world.metadata, condition.key);
    case "allOf":
      return condition.conditions.every((inner) => evaluateCondition(inner, world));
    case "anyOf":
      return condition.conditions.some((inner) => evaluateCondition(inner, world));
    case "not":
      return !evaluateCondition(condition.condition, world);
  }
}

function evaluateTerm(term: PermissionTerm, world: VintWorld): string {
  if (term.op === "const") return term.value;
  return evaluateCondition(term.condition, world) ? evaluateTerm(term.then, world) : evaluateTerm(term.otherwise, world);
}

// --- the visa ------------------------------------------------------------

export const VISA_SCHEMA: "harkness/visa@1" = "harkness/visa@1";

/**
 * The only object enforcement is meant to ever see: a plain, deep-frozen
 * value carrying the resolved permission string, the instant and world
 * digest it was computed from, and a digest over the template it came from.
 * There is no field on this type that could ever hold a function.
 */
export interface Visa {
  readonly schema: "harkness/visa@1";
  /** The resolved permission value — plain, provably function-free. */
  readonly permission: string;
  /** The `VintWorld.at` this visa was computed from (the vint instant). */
  readonly vintedAt: string;
  /** sha256 over the canonical encoding of the `VintWorld` snapshot. */
  readonly worldDigest: string;
  /** sha256 over the canonical encoding of the validated `PermissionTerm`. */
  readonly templateDigest: string;
  /** sha256 over the timeless projection of this visa (every field above). */
  readonly digest: string;
  /** `"vint:" + digest` — NOT `"visa:"`, which `ProtectedManifest.identity`
   * already mints (ADR-0051). Two content-addressed records in one package must
   * not share an identity namespace, or a consumer keying on the string alone
   * cannot tell a grounding from a vinted permission. */
  readonly identity: string;
}

interface VisaProjection {
  readonly schema: "harkness/visa@1";
  readonly permission: string;
  readonly vintedAt: string;
  readonly worldDigest: string;
  readonly templateDigest: string;
}

function visaProjection(value: { readonly permission: string; readonly vintedAt: string; readonly worldDigest: string; readonly templateDigest: string }): VisaProjection {
  return { schema: VISA_SCHEMA, permission: value.permission, vintedAt: value.vintedAt, worldDigest: value.worldDigest, templateDigest: value.templateDigest };
}

function visaDigest(projection: VisaProjection): string {
  return sha256Hex(canonicalJson(projection));
}

export type VintOutcome =
  | { readonly ok: true; readonly visa: Visa }
  | { readonly ok: false; readonly errors: readonly VintIssue[] };

/**
 * Refuses (fail closed) any template that does not pass
 * `validatePermissionTerm`, or any world that does not pass its own safety
 * and shape checks, BEFORE evaluating anything — the same discipline as
 * `ground()` refusing an unresolved template before asking the broker for
 * authority. On success, evaluates the term against the world exactly once
 * and returns a deep-frozen `Visa` carrying only the result.
 */
export function vint(template: unknown, world: unknown): VintOutcome {
  const termResult = validatePermissionTerm(template);
  const worldResult = validateWorld(world);
  const errors: VintIssue[] = [];
  if (!termResult.ok) errors.push(...termResult.errors);
  if (!worldResult.ok) errors.push(...worldResult.errors);
  if (errors.length > 0 || !termResult.ok || !worldResult.ok) {
    return { ok: false, errors: Object.freeze(errors) };
  }

  const permission = evaluateTerm(termResult.term, worldResult.world);
  const templateDigest = sha256Hex(canonicalJson(termResult.term));
  const worldDigest = sha256Hex(canonicalJson(worldResult.world));
  const vintedAt = worldResult.world.at;
  const projection = visaProjection({ permission, vintedAt, worldDigest, templateDigest });
  const digest = visaDigest(projection);
  const visa: Visa = freezeDeep({
    schema: VISA_SCHEMA,
    permission,
    vintedAt,
    worldDigest,
    templateDigest,
    digest,
    identity: `vint:${digest}`,
  });
  return { ok: true, visa };
}

export type VisaOutcome =
  | { readonly ok: true; readonly visa: Visa }
  | { readonly ok: false; readonly errors: readonly VintIssue[] };

const VISA_KEYS = ["schema", "permission", "vintedAt", "worldDigest", "templateDigest", "digest", "identity"] as const;
/** Everything `vint()` can emit satisfies these; `verifyVisa` must not accept less. */
const VISA_FIELD_BOUNDS = Object.freeze({ permission: MAX_STRING_LENGTH });
const HEX64 = /^[0-9a-f]{64}$/;

/**
 * Mirrors `@soverain/sprint-core`'s `verifyManifest`: deep-frozen check,
 * shape check, recomputed digest, clear diagnostic on mismatch. Also asserts
 * — the machine-checkable form of README.md:111's restated law — that no
 * function is reachable anywhere in the value, regardless of whether it
 * would otherwise pass the shape check.
 */
export function verifyVisa(value: unknown): VisaOutcome {
  try {
    return verifyVisaInner(value);
  } catch (error) {
    return {
      ok: false,
      errors: Object.freeze([
        issue("VI010", [], `visa could not be inspected as inert data: ${error instanceof Error ? error.message : String(error)}`),
      ]),
    };
  }
}

function verifyVisaInner(value: unknown): VisaOutcome {
  const unsafe = scanRaw(value);
  if (unsafe.length > 0) return { ok: false, errors: Object.freeze(unsafe) };
  if (!isDeepFrozen(value)) {
    return { ok: false, errors: Object.freeze([issue("VI011", [], "a visa and every reachable value must be deep-frozen")]) };
  }
  if (!isPlainRecord(value) || !exactKeys(value, [...VISA_KEYS])) {
    return { ok: false, errors: Object.freeze([issue("VI012", [], "invalid visa shape")]) };
  }
  const errors: VintIssue[] = [];
  if (typeof value["schema"] !== "string" || value["schema"] !== VISA_SCHEMA) {
    errors.push(issue("VI012", ["schema"], `expected schema ${JSON.stringify(VISA_SCHEMA)}`));
  }
  if (typeof value["permission"] !== "string") {
    errors.push(issue("VI012", ["permission"], "expected a string"));
  } else if (value["permission"].length > VISA_FIELD_BOUNDS.permission) {
    // vint() can never emit one this long, so accepting it here would mean the
    // verifier certifies a visa the producer could not have made.
    errors.push(issue("VI014", ["permission"], `permission exceeds the ${VISA_FIELD_BOUNDS.permission}-character cap`));
  }
  const vintedAt = validateTimestampField(value["vintedAt"], ["vintedAt"]);
  if (!vintedAt.ok) errors.push(...vintedAt.errors);
  for (const field of ["worldDigest", "templateDigest", "digest"] as const) {
    if (typeof value[field] !== "string" || !HEX64.test(value[field] as string)) {
      errors.push(issue("VI012", [field], "expected a 64-character lowercase hex sha256 digest"));
    }
  }
  if (typeof value["identity"] !== "string") errors.push(issue("VI012", ["identity"], "expected a string"));
  if (errors.length > 0) return { ok: false, errors: Object.freeze(errors) };

  const candidate = value as unknown as Visa;
  const recomputed = visaDigest(visaProjection(candidate));
  if (recomputed !== candidate.digest) {
    return { ok: false, errors: Object.freeze([issue("VI013", ["digest"], "visa digest does not match its own frozen fields")]) };
  }
  if (candidate.identity !== `vint:${candidate.digest}`) {
    return { ok: false, errors: Object.freeze([issue("VI013", ["identity"], 'visa identity must be "vint:" + digest')]) };
  }
  return { ok: true, visa: candidate };
}

// --- the unwired seam ---------------------------------------------------
//
// Nothing above is consumed anywhere else in this package. `ground()` in
// `./ground.ts` still decides every `allows()` call from `ProtectedManifest`
// alone; it has no parameter for a `Visa` and no notion of `PermissionTerm`.
// For a visa to actually reach enforcement, at minimum: (1) `ScopeTemplate`
// or `ProtectedManifest` would need a field carrying a vinted `Visa` (or a
// map of them), populated the same way `plan` is populated today; (2) the
// `resolve()` closure in `groundedScope` would need a new branch that reads
// `visa.permission` instead of (or in addition to) consulting the template
// rule directly, with its own `DecisionReason`; (3) `HkCode`/`DecisionReason`
// in `./types.ts` would need whatever new codes that branch can produce;
// (4) something upstream of `ground()` would need to call `vint()` with a
// `VintWorld` built from the same authenticated snapshot the broker already
// produces, so "the world it was computed from" is the same world `ground()`
// grounds against, not an independently-asserted one. None of that exists
// yet, and this module does not claim it does.
