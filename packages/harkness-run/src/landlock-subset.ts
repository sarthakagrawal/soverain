/**
 * Representability validation and grounding-plan construction — the v1
 * `landlock-runtime` planner ported to the kernel form vocabulary.
 *
 * Contract: specs/contracts/m3-interfaces.rn §2.1 (binding, ADR-0006) — the
 * three violation kinds verbatim from v1 (pin 1), the conservative syntactic
 * `admitsCreation` (pin 2), reject-never-approximate (pin 3), and the
 * `planFromUniverse` subtree/listable/symlink rules (pin 4); §1.5.4 for
 * `planDigest`. Normative: authority-model-1.0 §3 — an unrepresentable policy
 * is *rejected*, never quietly approximated by a wider one.
 *
 * The v1 rationale is the whole point of this file: a write grant that implies
 * **future files whose names are not yet known** cannot be bounded by a
 * path-anchored ruleset without over-granting the enclosing directory. Reads
 * carry no such limit — a per-file read grant expresses any selector — so only
 * creation-class grants are checked here (§2.1 pin 1).
 *
 * Pure module: no IO (§0 purity). Nothing here touches a filesystem; the
 * resource universe arrives already enumerated and canonicalized, and the only
 * import beyond the core surface is `node:crypto` for the plan digest.
 *
 * Two boundaries are deliberate. First, glob analysis here is **syntactic**
 * (`isSubtreeGlob`): glob-v1 *matching* is the kernel's and is never
 * re-implemented (m1-interfaces §2.2 pin), so every membership question routes
 * through `matches` and its pinned §1.2.2 embedding. Second, the v1 planner
 * file is reference material for this port, not a dependency — nothing here
 * imports it, and nothing here imports the kernel directly: kernel types reach
 * this package only through the §1.1 re-exports.
 */
/**
 * {<This module's `planFromUniverse` is one half of the W6 parity harness's leg
 * 1: harkd's independent Rust re-decode + plan compile is asserted to yield the
 * same `planDigest` this function computes for every conformance template —
 * the TS authority the native compiler is checked against, not the other way
 * round. ^parity>}
 */
import { createHash } from "node:crypto";

import { CREATION_OPERATIONS, matches } from "@soverain/harkness-core";
import type {
  AccessLevel,
  CanonicalResourceDecision,
  FormAtom,
  FormExpr,
  GroundingPlan,
  Paper,
  ResourceEntry,
  ResourceUniverse,
  Rule,
} from "@soverain/harkness-core";

// --- §2.1 the declared surface ----------------------------------------------

export type RepresentabilityViolationKind =
  /** v1 kind, verbatim. */
  | "unsupported-extension-write"
  /** v1 kind, verbatim. */
  | "unsupported-pattern-write"
  /** New: negation over a resource predicate inside a write-admitting atom. */
  | "unsupported-resource-predicate-write";

export interface RepresentabilityViolation {
  readonly kind: RepresentabilityViolationKind;
  readonly noun: string;
  readonly detail: string;
  readonly glob?: string;
}

/** `violations` is sorted by `(noun, kind, glob)`. */
export interface RepresentabilityReport {
  readonly ok: boolean;
  readonly violations: readonly RepresentabilityViolation[];
}

// --- ordering ----------------------------------------------------------------
//
// Comparison is by Unicode code point (§1.5.3), not by UTF-16 code unit, so an
// astral path sorts where the contract says it sorts rather than where the
// surrogate encoding happens to put it.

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

function sortedPaths(values: Iterable<string>): readonly string[] {
  return Object.freeze([...values].sort(compareCodePoints));
}

// --- §2.1 syntactic glob analysis (v1 semantics, verbatim) -------------------

/** `"*"` or `"?"` present anywhere. */
export function globHasWildcard(glob: string): boolean {
  return glob.includes("*") || glob.includes("?");
}

/**
 * `"**"`, or a wildcard-free prefix followed by `"/**"` — the only glob shape
 * that names a whole directory subtree, which is the only write shape a
 * path-anchored ruleset can grant exactly.
 */
export function isSubtreeGlob(glob: string): boolean {
  if (glob === "**") return true;
  if (!glob.endsWith("/**")) return false;
  const prefix = glob.slice(0, -3);
  return prefix.length > 0 && !globHasWildcard(prefix);
}

/**
 * The extension shape: a `*` immediately before a literal dot-suffix in the
 * final segment (`src/**` + `/*.ts`). This is v1's `extensions` grant expressed
 * in glob vocabulary — it names files that do not exist yet, by type.
 *
 * `?` before a suffix (`fixture?.txt`) is *not* this shape: it is an ordinary
 * non-subtree pattern, and the contract classifies the two differently.
 */
function isExtensionGlob(glob: string): boolean {
  const segment = glob.slice(glob.lastIndexOf("/") + 1);
  return /\*\.[^*?/]+$/.test(segment);
}

// --- §2.1 pin 2: admitsCreation ---------------------------------------------

const CREATION_SET: ReadonlySet<string> = Object.freeze(
  new Set<string>(CREATION_OPERATIONS),
) as ReadonlySet<string>;

/**
 * Conservative, syntactic and deterministic: `false` only when a top-level
 * conjunct *pins* the operation outside the creation class. Everything else —
 * a bare resource predicate, `always`, a disjunction, an operation clause
 * buried under `any` — says `true`, so the write rules apply and the analysis
 * fails closed (§2.1 pin 2).
 */
export function admitsCreation(rule: Rule): boolean {
  if (rule.op !== "all") return true;
  for (const conjunct of rule.rules) {
    if (conjunct.op === "eq" && conjunct.field === "operation") {
      if (conjunct.value === null || !CREATION_SET.has(conjunct.value)) return false;
    }
    if (conjunct.op === "in" && conjunct.field === "operation") {
      let intersects = false;
      for (const value of conjunct.values) {
        if (value !== null && CREATION_SET.has(value)) intersects = true;
      }
      if (!intersects) return false;
    }
  }
  return true;
}

// --- §2.1 pin 1: representability -------------------------------------------

/**
 * The atoms of a composition, in authored order.
 *
 * The contract phrases the walk over kernel `normalize(form)`; normalization
 * only flattens, dedupes and reorders operands, so the *set* of atoms it can
 * reach is exactly this one. Duplicate operands are handled where they matter —
 * violations are deduplicated below — which keeps this package free of a kernel
 * import it does not declare.
 */
function collectAtoms(expr: FormExpr, out: FormAtom[]): void {
  switch (expr.op) {
    case "atom":
      out.push(expr.value);
      return;
    case "all":
    case "any":
      for (const operand of expr.forms) collectAtoms(operand, out);
      return;
    case "not":
      collectAtoms(expr.form, out);
      return;
  }
}

/** Does this rule speak about the resource field anywhere? */
function mentionsResource(rule: Rule): boolean {
  switch (rule.op) {
    case "always":
    case "never":
    case "has":
      return false;
    case "eq":
    case "in":
    case "glob":
    case "prefix":
      return rule.field === "resource";
    case "all":
    case "any":
      return rule.rules.some(mentionsResource);
    case "not":
      return mentionsResource(rule.rule);
  }
}

const EXTENSION_DETAIL =
  "extension-based write grants imply creating future files of that extension, " +
  "which a path-anchored ruleset cannot bound without over-granting the directory";

/**
 * Every resource predicate inside a creation-admitting atom must be `eq`, `in`,
 * `prefix`, a subtree `glob`, or an `all`/`any` of those. Predicates over
 * `operation` are not resource predicates and pass through untouched.
 */
function checkResourcePredicates(
  rule: Rule,
  noun: string,
  out: RepresentabilityViolation[],
): void {
  switch (rule.op) {
    case "always":
    case "never":
    case "has":
    case "eq":
    case "in":
    case "prefix":
      return;
    case "glob": {
      if (rule.field !== "resource") return;
      // A wildcard-free glob is an exact path; a subtree glob is a whole
      // directory. Both are expressible, so only the rest is a violation.
      if (!globHasWildcard(rule.pattern) || isSubtreeGlob(rule.pattern)) return;
      out.push(
        Object.freeze(
          isExtensionGlob(rule.pattern)
            ? {
                kind: "unsupported-extension-write" as const,
                noun,
                detail: EXTENSION_DETAIL,
                glob: rule.pattern,
              }
            : {
                kind: "unsupported-pattern-write" as const,
                noun,
                detail: `write glob ${rule.pattern} can match future names without granting a whole directory subtree`,
                glob: rule.pattern,
              },
        ),
      );
      return;
    }
    case "all":
    case "any":
      for (const operand of rule.rules) checkResourcePredicates(operand, noun, out);
      return;
    case "not":
      // A negated resource predicate describes a complement — an open-ended set
      // of not-yet-named files — which no path-anchored grant can bound.
      if (mentionsResource(rule.rule)) {
        out.push(
          Object.freeze({
            kind: "unsupported-resource-predicate-write" as const,
            noun,
            detail:
              "negation over a resource predicate in a creation-admitting clause describes an " +
              "open complement, which a path-anchored ruleset cannot bound without over-granting",
          }),
        );
      }
      return;
  }
}

function violationKey(violation: RepresentabilityViolation): string {
  return `${violation.noun} ${violation.kind} ${violation.glob ?? ""} ${violation.detail}`;
}

/**
 * Walks the composition and reports every creation-class grant this subset
 * cannot express faithfully. `ok: false` means the broker refuses to ground
 * (HK006) — in advisory mode exactly as in native mode, so advisory and native
 * accept the same policy set and M12's parity suite has no drift to explain
 * (§2.1 pin 3).
 */
export function validateRepresentable(form: FormExpr): RepresentabilityReport {
  const atoms: FormAtom[] = [];
  collectAtoms(form, atoms);

  const found: RepresentabilityViolation[] = [];
  for (const atom of atoms) {
    if (!admitsCreation(atom.rule)) continue;
    checkResourcePredicates(atom.rule, atom.noun, found);
  }

  const unique = new Map<string, RepresentabilityViolation>();
  for (const violation of found) {
    const key = violationKey(violation);
    if (!unique.has(key)) unique.set(key, violation);
  }

  const violations = [...unique.values()].sort(
    (left, right) =>
      compareCodePoints(left.noun, right.noun) ||
      compareCodePoints(left.kind, right.kind) ||
      compareCodePoints(left.glob ?? "", right.glob ?? ""),
  );
  return Object.freeze({
    ok: violations.length === 0,
    violations: Object.freeze(violations),
  } as const);
}

// --- §2.1 pin 4: planFromUniverse -------------------------------------------

const READ_OPERATION = "fs.read";

function pathUnder(path: string, dir: string): boolean {
  return dir === "." ? true : path === dir || path.startsWith(`${dir}/`);
}

/**
 * The highest level the form admits for one file, decided through the pinned
 * §1.2.2 embedding — never through a private glob matcher.
 */
function accessFor(template: { readonly paper: Paper }, resource: string): AccessLevel {
  for (const operation of CREATION_OPERATIONS) {
    if (matches(template, { operation, resource })) return "write";
  }
  return matches(template, { operation: READ_OPERATION, resource }) ? "read" : "none";
}

const RANK: Readonly<Record<AccessLevel, number>> = Object.freeze({ none: 0, read: 1, write: 2 });

/**
 * Compiles a form plus an enumerated workspace into the concrete grant set.
 *
 * Per-file access is the highest level the form admits. A directory all of
 * whose files (recursively, at least one) are `write` becomes a write subtree —
 * new siblings are creatable there, v1's `WRITE_SUBTREE_RIGHTS`. A directory
 * all of whose files are at least `read` becomes listable, because listing it
 * leaks no name the caller cannot already see (v1's `isListable`). Symlinks are
 * never resources: they are denied and listed (v1's `symlink-unsupported`).
 * Everything is sorted, and `planDigest` seals the result (§1.5.4).
 */
export function planFromUniverse(form: FormExpr, universe: ResourceUniverse): GroundingPlan {
  const template = { paper: form as Paper };

  const files: ResourceEntry[] = [];
  const directories: ResourceEntry[] = [];
  for (const entry of universe.entries) {
    if (entry.kind === "file") files.push(entry);
    else directories.push(entry);
  }

  const access = new Map<string, AccessLevel>();
  for (const file of files) access.set(file.path, accessFor(template, file.path));

  const decisions: CanonicalResourceDecision[] = files
    .map((file) => Object.freeze({ path: file.path, access: access.get(file.path)! }))
    .sort((left, right) => compareCodePoints(left.path, right.path));

  const writeSubtrees: string[] = [];
  const listableDirs: string[] = [];
  for (const directory of directories) {
    const under = files.filter((file) => pathUnder(file.path, directory.path));
    if (under.length === 0) continue;
    if (under.every((file) => access.get(file.path) === "write")) writeSubtrees.push(directory.path);
    if (under.every((file) => RANK[access.get(file.path)!] >= RANK.read)) {
      listableDirs.push(directory.path);
    }
  }

  const plan = {
    decisions: Object.freeze(decisions),
    writeSubtrees: sortedPaths(writeSubtrees),
    listableDirs: sortedPaths(listableDirs),
    deniedSymlinks: sortedPaths(universe.deniedSymlinks),
  } as const;

  return Object.freeze({ ...plan, planDigest: planDigest(plan) } as const);
}

// --- §1.5.4 planDigest -------------------------------------------------------

/** Sorted keys, `JSON.stringify` escaping, no whitespace. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) as string;
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    compareCodePoints(a, b),
  );
  return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${canonicalJson(held)}`).join(",")}}`;
}

/**
 * sha256 (lowercase hex) of the canonical JSON of the four grant fields — the
 * v1 planner's `rulesetHash` discipline. `planDigest` is not part of its own
 * input, so the same policy against the same universe seals to the same 64 hex
 * characters on every machine.
 */
function planDigest(plan: Omit<GroundingPlan, "planDigest">): string {
  return createHash("sha256")
    .update(
      canonicalJson({
        decisions: plan.decisions,
        writeSubtrees: plan.writeSubtrees,
        listableDirs: plan.listableDirs,
        deniedSymlinks: plan.deniedSymlinks,
      }),
      "utf8",
    )
    .digest("hex");
}
