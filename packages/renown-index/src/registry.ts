/**
 * `@soverain/renown-index` — declarations, conjunctive merge, and RN006.
 *
 * Contract: specs/contracts/m2-interfaces.md §2.2 — the `renown/registry@1`
 * file format pinned by [ADR-0006], the four layer/merge/RN006/digest pins, and
 * the degenerate theorem of pin 5; §4.2 for RX006 (invalid environment) and
 * RX008 (malformed registry file). Normative: renown-spec-1.0.md §5.1 (the
 * fields are normative even though v0.9 leaves the file format tooling-defined),
 * §5.2 (scales), §4.6 (a conflict between layers is *never* resolved by
 * precedence); renown-types-1.0.md §5 (interval containment is proved
 * bound-by-bound, never sampled).
 *
 * This module completes the M1 deferral: RN006 was reserved in renown-core's
 * `RnCode` and never emitted there, because renown-core is registry-blind by
 * construction (CONFLICTS #3). It goes live here, where a declaration
 * environment exists.
 *
 * Parsing and canonicalization arrive exclusively from `@soverain/renown-core`'s
 * root (§6 note 2): this module never re-lexes a rag lexeme. Its only IO is
 * `loadRegistryEnvironment`'s two `readFileSync` calls.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type } from "arktype";
import { resolveDataDir } from "@soverain/soverain-sqlite";
import {
  canonicalDecimal,
  canonicalizeModifier,
  compareDecimal,
  occurrenceLexeme,
  ragNamePattern,
  type CanonicalDecimal,
  type Modifier,
  type RagId,
  type RagName,
  type RenownDiagnostic,
  type RenownGraph,
  type SourceSpan,
} from "@soverain/renown-core";
import type { RxIssue } from "./errors.js";

// ─── §2.2 record shapes ──────────────────────────────────────────────────────

/** renown-spec-1.0 §5.2. */
export type ScaleType =
  | "nominal-numeric"
  | "ordered-identifier"
  | "ordinal"
  | "interval"
  | "ratio"
  | "probability"
  | "log-odds";

/** A bound of `null` is unbounded on that side; closedness rides each bound. */
export interface DimensionDomain {
  readonly lo: CanonicalDecimal | null;
  readonly hi: CanonicalDecimal | null;
  readonly loClosed: boolean;
  readonly hiClosed: boolean;
}

export interface DimensionDeclaration {
  readonly name: string;
  readonly scale: ScaleType;
  readonly encoding: "unit" | "percent" | null;
  readonly integersOnly: boolean;
  readonly domain: DimensionDomain | null;
  readonly pool: "none";
}

export type ModifierKind = "scalar" | "interval" | "set";

export interface TagDeclaration {
  readonly name: RagName;
  readonly dimension: string;
  readonly required: boolean;
  /** `null` is unconstrained — not "no kind is admissible". */
  readonly modifierKinds: readonly ModifierKind[] | null;
}

export interface RegistryLayer {
  readonly dimensions: readonly DimensionDeclaration[];
  readonly tags: readonly TagDeclaration[];
}

export interface RegistryEnvironment {
  readonly dimensions: ReadonlyMap<string, DimensionDeclaration>;
  readonly tags: ReadonlyMap<RagName, TagDeclaration>;
  readonly digest: string;
}

export type RegistryOutcome =
  | { readonly ok: true; readonly layer: RegistryLayer }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

export type EnvironmentOutcome =
  | { readonly ok: true; readonly environment: RegistryEnvironment }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

function issue(code: RxIssue["code"], path: string, message: string): RxIssue {
  return { code, path, message };
}

// ─── §2.2 `renown/registry@1` — the arktype boundary ─────────────────────────

/**
 * `"+": "reject"` at every level is the "unknown fields reject" pin: a typo'd
 * `integerOnly` must be RX008 rather than a silently-defaulted `false`, because
 * a declaration that quietly loses a restriction is exactly the failure the
 * conjunctive merge exists to prevent.
 */
const domainSchema = type({
  "+": "reject",
  "lo?": "string",
  "hi?": "string",
  "loClosed?": "boolean",
  "hiClosed?": "boolean",
});

const dimensionSchema = type({
  "+": "reject",
  scale:
    "'nominal-numeric'|'ordered-identifier'|'ordinal'|'interval'|'ratio'|'probability'|'log-odds'",
  "encoding?": "'unit'|'percent'",
  "integersOnly?": "boolean",
  "domain?": domainSchema,
  "pool?": "'none'",
});

const tagSchema = type({
  "+": "reject",
  dimension: "string",
  "required?": "boolean",
  "modifierKinds?": type("'scalar'|'interval'|'set'").array(),
});

const registryFileSchema = type({
  "+": "reject",
  schemaVersion: "'renown/registry@1'",
  dimensions: type({ "[string]": dimensionSchema }),
  tags: type({ "[string]": tagSchema }),
});

/** Canonical kind order — pinned so an intersection and a digest agree. */
const KIND_ORDER: readonly ModifierKind[] = ["scalar", "interval", "set"];

function normalizeKinds(kinds: readonly ModifierKind[]): readonly ModifierKind[] {
  return KIND_ORDER.filter((kind) => kinds.includes(kind));
}

function errorPath(segments: readonly PropertyKey[]): string {
  return segments.map((segment) => (typeof segment === "symbol" ? segment.toString() : segment)).join(".");
}

/**
 * The hostile-input boundary for a registry file (§4.2 RX008): malformed JSON,
 * a `schemaVersion` other than `renown/registry@1`, an unknown field, and a
 * bound that is not a §1.9.1 `real` all land here rather than deeper.
 *
 * Absent optional fields take their pinned defaults — `encoding` and `domain`
 * and `modifierKinds` become `null`, `integersOnly` and `required` become
 * `false`, `pool` becomes `"none"` — so a parsed layer is always in the full
 * declared shape and the merge never has to reason about absence twice.
 */
export function parseRegistryFile(text: string): RegistryOutcome {
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch (thrown) {
    return {
      ok: false,
      errors: [issue("RX008", "", `registry file is not JSON: ${(thrown as Error).message}`)],
    };
  }

  const validated = registryFileSchema(json);
  if (validated instanceof type.errors) {
    return {
      ok: false,
      errors: validated.map((error) =>
        issue("RX008", errorPath(error.path), `invalid registry file: ${error.message}`),
      ),
    };
  }

  const errors: RxIssue[] = [];

  const bound = (raw: string | undefined, path: string): CanonicalDecimal | null => {
    if (raw === undefined) return null;
    const value = canonicalDecimal(raw);
    if (value === null) {
      errors.push(issue("RX008", path, `\`${raw}\` is not a canonical decimal`));
    }
    return value;
  };

  const dimensions: DimensionDeclaration[] = [];
  for (const [name, declared] of Object.entries(validated.dimensions)) {
    const path = `dimensions.${name}`;
    const raw = declared.domain;
    const domain: DimensionDomain | null =
      raw === undefined
        ? null
        : {
            lo: bound(raw.lo, `${path}.domain.lo`),
            hi: bound(raw.hi, `${path}.domain.hi`),
            loClosed: raw.loClosed ?? true,
            hiClosed: raw.hiClosed ?? true,
          };
    dimensions.push({
      name,
      scale: declared.scale,
      encoding: declared.encoding ?? null,
      integersOnly: declared.integersOnly ?? false,
      domain,
      pool: declared.pool ?? "none",
    });
  }

  const tags: TagDeclaration[] = [];
  for (const [name, declared] of Object.entries(validated.tags)) {
    if (!ragNamePattern.test(name)) {
      errors.push(issue("RX008", `tags.${name}`, `\`${name}\` is not a Renown rag name`));
      continue;
    }
    tags.push({
      name: name as RagName,
      dimension: declared.dimension,
      required: declared.required ?? false,
      modifierKinds:
        declared.modifierKinds === undefined ? null : normalizeKinds(declared.modifierKinds),
    });
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, layer: { dimensions, tags } };
}

// ─── §2.2 pin 2 — the conjunctive merge (renown-spec §4.6) ───────────────────

/** The greater lower bound; equal values keep the *stricter* closedness. */
function meetLower(a: DimensionDomain, b: DimensionDomain): Pick<DimensionDomain, "lo" | "loClosed"> {
  if (a.lo === null) return { lo: b.lo, loClosed: b.loClosed };
  if (b.lo === null) return { lo: a.lo, loClosed: a.loClosed };
  const order = compareDecimal(a.lo, b.lo);
  if (order > 0) return { lo: a.lo, loClosed: a.loClosed };
  if (order < 0) return { lo: b.lo, loClosed: b.loClosed };
  return { lo: a.lo, loClosed: a.loClosed && b.loClosed };
}

/** The lesser upper bound; equal values keep the *stricter* closedness. */
function meetUpper(a: DimensionDomain, b: DimensionDomain): Pick<DimensionDomain, "hi" | "hiClosed"> {
  if (a.hi === null) return { hi: b.hi, hiClosed: b.hiClosed };
  if (b.hi === null) return { hi: a.hi, hiClosed: a.hiClosed };
  const order = compareDecimal(a.hi, b.hi);
  if (order < 0) return { hi: a.hi, hiClosed: a.hiClosed };
  if (order > 0) return { hi: b.hi, hiClosed: b.hiClosed };
  return { hi: a.hi, hiClosed: a.hiClosed && b.hiClosed };
}

function intersectDomains(
  a: DimensionDomain | null,
  b: DimensionDomain | null,
): DimensionDomain | null {
  if (a === null) return b;
  if (b === null) return a;
  return { ...meetLower(a, b), ...meetUpper(a, b) };
}

/** A domain denotes nothing when its bounds cross, or touch without both closing. */
function isEmptyDomain(domain: DimensionDomain | null): boolean {
  if (domain === null || domain.lo === null || domain.hi === null) return false;
  const order = compareDecimal(domain.lo, domain.hi);
  if (order > 0) return true;
  return order === 0 && !(domain.loClosed && domain.hiClosed);
}

function mergeDimension(
  a: DimensionDeclaration,
  b: DimensionDeclaration,
  errors: RxIssue[],
): DimensionDeclaration {
  const path = `dimensions.${a.name}`;
  // Compatible iff identical `scale`, `encoding`, `integersOnly` — a mismatch
  // is a contradiction between layers, and §4.6 forbids resolving it by
  // precedence, so the environment is invalid however the layers were ordered.
  if (a.scale !== b.scale) {
    errors.push(issue("RX006", path, `incompatible scales \`${a.scale}\` and \`${b.scale}\``));
  }
  if (a.encoding !== b.encoding) {
    errors.push(
      issue("RX006", path, `incompatible encodings \`${String(a.encoding)}\` and \`${String(b.encoding)}\``),
    );
  }
  if (a.integersOnly !== b.integersOnly) {
    errors.push(issue("RX006", path, "layers disagree on `integersOnly`"));
  }
  return { ...a, domain: intersectDomains(a.domain, b.domain) };
}

function mergeTag(a: TagDeclaration, b: TagDeclaration, errors: RxIssue[]): TagDeclaration {
  const path = `tags.${a.name}`;
  if (a.dimension !== b.dimension) {
    errors.push(
      issue("RX006", path, `the tag names two dimensions, \`${a.dimension}\` and \`${b.dimension}\``),
    );
  }
  let modifierKinds: readonly ModifierKind[] | null;
  if (a.modifierKinds === null) modifierKinds = b.modifierKinds;
  else if (b.modifierKinds === null) modifierKinds = a.modifierKinds;
  else {
    const kinds = b.modifierKinds;
    modifierKinds = a.modifierKinds.filter((kind) => kinds.includes(kind));
    if (modifierKinds.length === 0) {
      errors.push(issue("RX006", path, "the effective `modifierKinds` intersection is empty"));
    }
  }
  // `required` OR-combines: restriction added by any layer survives the merge.
  return { ...a, required: a.required || b.required, modifierKinds };
}

/**
 * §2.2 pin 2. The effective declaration is at least as restrictive as each
 * layer — a meet, not an override — so the result is independent of layer order
 * and no layer can loosen another. Any incompatibility is RX006.
 */
export function mergeRegistryLayers(layers: readonly RegistryLayer[]): EnvironmentOutcome {
  const errors: RxIssue[] = [];
  const dimensions = new Map<string, DimensionDeclaration>();
  const tags = new Map<RagName, TagDeclaration>();

  for (const layer of layers) {
    for (const declaration of layer.dimensions) {
      const existing = dimensions.get(declaration.name);
      dimensions.set(
        declaration.name,
        existing === undefined ? declaration : mergeDimension(existing, declaration, errors),
      );
    }
    for (const declaration of layer.tags) {
      const existing = tags.get(declaration.name);
      tags.set(
        declaration.name,
        existing === undefined ? declaration : mergeTag(existing, declaration, errors),
      );
    }
  }

  for (const declaration of dimensions.values()) {
    if (isEmptyDomain(declaration.domain)) {
      errors.push(
        issue("RX006", `dimensions.${declaration.name}`, "the effective domain denotes nothing"),
      );
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, environment: { dimensions, tags, digest: environmentDigest({ dimensions, tags }) } };
}

// ─── §2.2 pin 4 — the environment digest ─────────────────────────────────────

/** Sorted keys, no whitespace, `JSON.stringify` escaping — one LF-free line. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) as string;
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${canonicalJson(held)}`).join(",")}}`;
}

function byName(a: { readonly name: string }, b: { readonly name: string }): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

/**
 * §2.2 pin 4: `sha256` (lowercase hex) of the canonical JSON of the *effective*
 * shape, with map entries sorted by name and every field in its declared shape.
 *
 * Sorting is what makes the digest a function of the environment rather than of
 * the order its layers happened to be read in, which is in turn what lets the
 * indexer treat a digest change as "the declarations really moved" (§2.3).
 */
export function environmentDigest(environment: Omit<RegistryEnvironment, "digest">): string {
  const shape = {
    schemaVersion: "renown/registry-effective@1",
    dimensions: [...environment.dimensions.values()].sort(byName),
    tags: [...environment.tags.values()].sort(byName),
  };
  return createHash("sha256").update(canonicalJson(shape), "utf8").digest("hex");
}

/**
 * §2.2 pin 4: a real digest of the empty shape, never a sentinel — so a corpus
 * with no registry at all and a corpus whose registries merged to nothing are
 * the same environment, and compare equal by digest.
 */
export const EMPTY_ENVIRONMENT: RegistryEnvironment = {
  dimensions: new Map<string, DimensionDeclaration>(),
  tags: new Map<RagName, TagDeclaration>(),
  digest: environmentDigest({
    dimensions: new Map<string, DimensionDeclaration>(),
    tags: new Map<RagName, TagDeclaration>(),
  }),
};

// ─── §2.2 pin 1 — the two layers ─────────────────────────────────────────────

const EMPTY_LAYER: RegistryLayer = { dimensions: [], tags: [] };

/** A missing file is an empty layer (pin 1); anything else read-side is RX008. */
function readLayer(path: string, errors: RxIssue[]): RegistryLayer {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (thrown) {
    const code = (thrown as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return EMPTY_LAYER;
    errors.push(issue("RX008", path, `registry file is unreadable: ${(thrown as Error).message}`));
    return EMPTY_LAYER;
  }

  const outcome = parseRegistryFile(text);
  if (outcome.ok) return outcome.layer;
  for (const error of outcome.errors) {
    errors.push(issue(error.code, error.path === "" ? path : `${path}:${error.path}`, error.message));
  }
  return EMPTY_LAYER;
}

/**
 * §2.2 pin 1. Reads, in order, the user layer at
 * `resolveDataDir("renown", env)/registry.json` and the corpus layer at
 * `<corpusRoot>/renown-registry.json`, then merges them conjunctively. The
 * order is documentation, not precedence: the merge is a meet (pin 2).
 */
export function loadRegistryEnvironment(
  corpusRoot: string,
  env: Readonly<Record<string, string | undefined>>,
): EnvironmentOutcome {
  const errors: RxIssue[] = [];
  const user = readLayer(join(resolveDataDir("renown", env), "registry.json"), errors);
  const corpus = readLayer(join(corpusRoot, "renown-registry.json"), errors);
  if (errors.length > 0) return { ok: false, errors };
  return mergeRegistryLayers([user, corpus]);
}

// ─── §2.2 pin 3 — RN006 ──────────────────────────────────────────────────────

/** Canonical decimals carry a fraction iff they spell one (trailing zeros trim). */
function isFractional(value: CanonicalDecimal): boolean {
  return value.includes(".");
}

/** Is `value` inside the domain? Bounds are compared exactly, openness included. */
function containsScalar(domain: DimensionDomain, value: CanonicalDecimal): boolean {
  if (domain.lo !== null) {
    const order = compareDecimal(value, domain.lo);
    if (order < 0 || (order === 0 && !domain.loClosed)) return false;
  }
  if (domain.hi !== null) {
    const order = compareDecimal(value, domain.hi);
    if (order > 0 || (order === 0 && !domain.hiClosed)) return false;
  }
  return true;
}

/**
 * renown-types-1.0 §5: containment of an interval is *proved* bound-by-bound,
 * never sampled. A bound that meets the domain's bound at the same value is
 * contained only when the interval is no more inclusive there than the domain —
 * so `[0,1] ⊄ [0,1)` on the strength of its closed upper bound alone.
 */
function containsInterval(
  domain: DimensionDomain,
  lower: CanonicalDecimal,
  upper: CanonicalDecimal,
  lowerClosed: boolean,
  upperClosed: boolean,
): boolean {
  if (domain.lo !== null) {
    const order = compareDecimal(lower, domain.lo);
    if (order < 0 || (order === 0 && lowerClosed && !domain.loClosed)) return false;
  }
  if (domain.hi !== null) {
    const order = compareDecimal(upper, domain.hi);
    if (order > 0 || (order === 0 && upperClosed && !domain.hiClosed)) return false;
  }
  return true;
}

/**
 * The §2.2.3 firing table, in its lettered order, for one occurrence. At most
 * one violation is reported per occurrence: the first reason it fails is the
 * reason, and piling on adds noise rather than information.
 */
function violation(
  modifier: Modifier | null,
  tag: TagDeclaration,
  dimension: DimensionDeclaration | undefined,
): string | null {
  // (f) `required: true` and a bare occurrence.
  if (modifier === null) {
    return tag.required ? `\`${tag.name}\` is declared \`required\` and carries no modifier` : null;
  }

  // (a) modifier kind outside `modifierKinds`.
  if (tag.modifierKinds !== null && !tag.modifierKinds.includes(modifier.kind)) {
    return `a ${modifier.kind} modifier is outside the declared kinds for \`${tag.name}\``;
  }
  if (dimension === undefined) return null;

  // (b) interval syntax on a `nominal-numeric` dimension (spec §6.5).
  if (dimension.scale === "nominal-numeric" && modifier.kind === "interval") {
    return `an interval is meaningless on the nominal-numeric dimension \`${dimension.name}\``;
  }

  const domain = dimension.domain;
  switch (modifier.kind) {
    case "scalar":
      // (c) a scalar outside the domain, then (e) a fractional scalar.
      if (domain !== null && !containsScalar(domain, modifier.value)) {
        return `\`${modifier.value}\` lies outside the domain of \`${dimension.name}\``;
      }
      if (dimension.integersOnly && isFractional(modifier.value)) {
        return `\`${dimension.name}\` admits integers only, and \`${modifier.value}\` is fractional`;
      }
      return null;

    case "set":
      for (const value of modifier.values) {
        // (c) a set member outside the domain.
        if (domain !== null && !containsScalar(domain, value)) {
          return `the set member \`${value}\` lies outside the domain of \`${dimension.name}\``;
        }
        // (e) a fractional set member — intervals are exempt, members are not.
        if (dimension.integersOnly && isFractional(value)) {
          return `\`${dimension.name}\` admits integers only, and the set member \`${value}\` is fractional`;
        }
      }
      return null;

    case "interval":
      // (d) an interval not wholly contained in the domain. `integersOnly` is
      // deliberately not consulted: an interval on an integer dimension is
      // legal and denotes the integers it admits.
      if (
        domain !== null &&
        !containsInterval(
          domain,
          modifier.lower,
          modifier.upper,
          modifier.lowerClosed,
          modifier.upperClosed,
        )
      ) {
        return `the interval is not wholly contained in the domain of \`${dimension.name}\``;
      }
      return null;
  }
}

/**
 * §2.2 pin 3. RN006 (`declaration-violation`), severity `error`, span pinned to
 * the offending occurrence's lexeme.
 *
 * Undeclared names never violate, which is what makes pin 5 a theorem rather
 * than a special case: under `EMPTY_ENVIRONMENT` every name is undeclared, so
 * the result is `[]` for every valid graph. Meta-rag occurrences are checked
 * identically — declarations are per-name, and a name does not change meaning
 * by being written on a rag instead of on a text sequence.
 */
export function checkDeclarations(
  graph: RenownGraph,
  environment: RegistryEnvironment,
): readonly RenownDiagnostic[] {
  if (environment.tags.size === 0) return [];

  const found: { readonly span: SourceSpan | null; readonly diagnostic: RenownDiagnostic }[] = [];
  for (const id of graph.ragIds as ReadonlySet<RagId>) {
    const { name, modifier } = occurrenceLexeme(graph, id);
    const tag = environment.tags.get(name);
    if (tag === undefined) continue;

    const message = violation(
      modifier === null ? null : canonicalizeModifier(modifier),
      tag,
      environment.dimensions.get(tag.dimension),
    );
    if (message === null) continue;

    const span = graph.sequences.get(id)?.span ?? null;
    found.push({ span, diagnostic: { code: "RN006", severity: "error", message, span } });
  }

  // Document order; spanless occurrences (there are none in a parsed graph)
  // sort last rather than throwing.
  return found
    .sort((a, b) => (a.span?.startByte ?? Number.MAX_SAFE_INTEGER) - (b.span?.startByte ?? Number.MAX_SAFE_INTEGER))
    .map((entry) => entry.diagnostic);
}
