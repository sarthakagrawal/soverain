/**
 * `@soverain/conformance` — the declaration suite: G8 as a property, the RN006
 * firing table, the conjunctive-merge laws, and the float-widening cross-check.
 *
 * Contract: specs/contracts/m2-interfaces.rn §5.2 (this module), §2.2 pins 2–5
 * (conjunctive merge, the §2.2.3 firing table, the environment digest, and the
 * degenerate Prop 6 theorem), §2.6.3 (`floatLo`/`floatHi`, candidate-only, with
 * a mandatory exact recheck), §4.2 (RX006). Normative:
 * renown-spec-1.0.md §10.2 G8 and §4.6 (a conflict between layers is *never*
 * resolved by precedence); renown-types-1.0.md §5 (interval containment is
 * proved bound-by-bound, never sampled). CONFLICTS #2 (canonical decimals are
 * the identity; float64 mirrors are candidate-index-only).
 *
 * This is where Prop 6 stops being degenerate. At M1 `propositions.ts` could
 * only assert G8 at Γ = Γ′ = ∅, because renown-core is registry-blind by
 * construction (CONFLICTS #3) and RN006 had nowhere to fire. With
 * `@soverain/renown-index` there is a declaration environment, so the real
 * theorem is checkable: *adding* declarations rejects exactly the violating
 * occurrences, and *removing* them never breaks a corpus that compiled.
 *
 * Two properties shape the code below.
 *
 * 1. **The checkers do not trust the implementation to grade itself.** The
 *    §2.2.3 predicate is re-derived here from the contract text
 *    (`oracleViolates`) and `checkDeclarations` is compared against it
 *    occurrence by occurrence. A suite that only asserted monotonicity would
 *    pass against a `checkDeclarations` that returned `[]` always; "exactly the
 *    violating occurrences" is what rules that out.
 * 2. **Packages are reached by relative path, through their front doors.** The
 *    conformance workspace declares no dependencies (m2 §0), so both packages
 *    are imported at `src/index.ts` — never past it. The only files read are
 *    the pre-committed registry layers, addressed by name through
 *    `fixtures-m2.ts`; nothing here touches `~/.renown`, the development repo,
 *    or the network.
 *
 * Every checker returns `null` when its law holds and a human-readable
 * counterexample otherwise (the M1 `propositions.ts` convention), so a failing
 * assertion reports *why* rather than just `false`.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import fc from "fast-check";

import {
  canonicalDecimal,
  canonicalizeModifier,
  compareDecimal,
  markdownProfile,
  occurrenceLexeme,
  parseDocument,
  type CanonicalDecimal,
  type DocumentId,
  type Modifier,
  type RagId,
  type RagName,
  type RenownGraph,
} from "../../packages/renown-core/src/index.ts";
import {
  checkDeclarations,
  EMPTY_ENVIRONMENT,
  mergeRegistryLayers,
  parseRegistryFile,
  type DimensionDeclaration,
  type DimensionDomain,
  type RegistryEnvironment,
  type RegistryLayer,
  type RxIssue,
  type ScaleType,
  type TagDeclaration,
} from "../../packages/renown-index/src/index.ts";
import {
  QUERY_CORPUS_REGISTRY,
  REGISTRY_CONFLICT,
  REGISTRY_USER_LAYER,
} from "../fixtures-m2.ts";

// ─── Registry files, as authored ─────────────────────────────────────────────

type ModifierKind = Modifier["kind"];

interface DomainFile {
  readonly lo?: string;
  readonly hi?: string;
  readonly loClosed?: boolean;
  readonly hiClosed?: boolean;
}

interface DimensionFile {
  readonly scale: ScaleType;
  readonly encoding?: "unit" | "percent";
  readonly integersOnly?: boolean;
  readonly domain?: DomainFile;
  readonly pool?: "none";
}

interface TagFile {
  readonly dimension: string;
  readonly required?: boolean;
  readonly modifierKinds?: readonly ModifierKind[];
}

/** The `renown/registry@1` shape of §2.2, as it is written to disk. */
interface RegistryFile {
  readonly schemaVersion: "renown/registry@1";
  readonly dimensions: Readonly<Record<string, DimensionFile>>;
  readonly tags: Readonly<Record<string, TagFile>>;
}

/**
 * `JSON.stringify` drops `undefined`-valued keys, so an omitted optional here
 * really is an absent field on the far side of arktype's `"+": "reject"` — the
 * suite exercises the pinned defaults rather than restating them.
 */
function registryText(file: RegistryFile): string {
  return JSON.stringify(file);
}

/** A parsed layer, or the RX008 summary that explains the refusal. */
function layerOf(text: string, label: string): RegistryLayer | string {
  const outcome = parseRegistryFile(text);
  if (outcome.ok) return outcome.layer;
  return `${label} does not parse: ${describeIssues(outcome.errors)}`;
}

/** A merged environment, or the RX006 summary that explains the refusal. */
function environmentOf(layers: readonly RegistryLayer[], label: string): RegistryEnvironment | string {
  const outcome = mergeRegistryLayers(layers);
  if (outcome.ok) return outcome.environment;
  return `${label} is an invalid environment: ${describeIssues(outcome.errors)}`;
}

/** One layer, straight from an authored file — the common case below. */
function environmentOfFile(file: RegistryFile, label: string): RegistryEnvironment | string {
  const layer = layerOf(registryText(file), label);
  if (typeof layer === "string") return layer;
  return environmentOf([layer], label);
}

/** Code and path only: the two things §4.2 pins. Sorted, so order cannot leak. */
function describeIssues(errors: readonly RxIssue[]): string {
  return errors
    .map((error) => `${error.code}@${error.path}`)
    .sort()
    .join(", ");
}

function readFixture(url: URL): string {
  return readFileSync(fileURLToPath(url), "utf8");
}

// ─── Documents and their occurrences ─────────────────────────────────────────

const DOCUMENT_ID = "declarations.rn" as DocumentId;

/** Prose fragments: no active digraph, no caret, no escape, no indentation. */
const WORDS: readonly string[] = [
  "alpha",
  "beta",
  "gamma",
  "delta",
  "epsilon",
  "zeta",
  "eta",
  "theta",
  "iota",
  "kappa",
  "lambda",
  "mu",
];

/**
 * One `^`-token per sequence, sequences joined by a single space and the
 * document closed by one newline — so no line ever carries four spaces of
 * indentation and the corpus stays clear of the published divergence set
 * (§1.9.7). Tokens appear in document order, and so do the occurrences they
 * open: a token's root precedes its meta-children, which precede the next
 * token's root.
 */
function documentOf(tokens: readonly string[]): string {
  return `${tokens
    .map((token, index) => `{<${WORDS[index % WORDS.length] ?? "alpha"} ^${token}>}`)
    .join(" ")}\n`;
}

/** The parsed graph, or the diagnostic summary that explains the refusal. */
function graphOf(source: string, label: string): RenownGraph | string {
  const outcome = parseDocument(source, { documentId: DOCUMENT_ID, profile: markdownProfile });
  if (!outcome.ok) {
    const codes = outcome.diagnostics.map((diagnostic) => diagnostic.code).join(", ");
    return `${label} does not parse (${codes}): ${JSON.stringify(source)}`;
  }
  return outcome.graph;
}

/** A rag occurrence, keyed by the start byte RN006 pins its span to. */
interface Occurrence {
  readonly id: RagId;
  readonly name: RagName;
  /** Already canonicalized — `{5}` and `[5,5]` are the scalar `5` (§1.5). */
  readonly modifier: Modifier | null;
  readonly startByte: number;
}

function occurrencesOf(graph: RenownGraph): readonly Occurrence[] {
  const found: Occurrence[] = [];
  for (const id of graph.ragIds) {
    const lexeme = occurrenceLexeme(graph, id);
    found.push({
      id,
      name: lexeme.name,
      modifier: lexeme.modifier === null ? null : canonicalizeModifier(lexeme.modifier),
      startByte: graph.sequences.get(id)?.span?.startByte ?? -1,
    });
  }
  return found.sort((a, b) => a.startByte - b.startByte);
}

function describeModifier(modifier: Modifier | null): string {
  if (modifier === null) return "bare";
  switch (modifier.kind) {
    case "scalar":
      return `[${modifier.value}]`;
    case "interval":
      return `${modifier.lowerClosed ? "[" : "("}${modifier.lower},${modifier.upper}${modifier.upperClosed ? "]" : ")"}`;
    case "set":
      return `{${modifier.values.join(",")}}`;
  }
}

function describeOccurrence(occurrence: Occurrence): string {
  return `\`${occurrence.name}${describeModifier(occurrence.modifier)}\`@${String(occurrence.startByte)}`;
}

function describeBytes(bytes: ReadonlySet<number>, occurrences: readonly Occurrence[]): string {
  const named = occurrences
    .filter((occurrence) => bytes.has(occurrence.startByte))
    .map(describeOccurrence);
  return named.length === 0 ? "{}" : `{${named.join(", ")}}`;
}

// ─── The §2.2.3 oracle — re-derived, not borrowed ────────────────────────────

/** Canonical decimals carry a fraction iff they spell one (trailing zeros trim). */
function isFractional(value: CanonicalDecimal): boolean {
  return value.includes(".");
}

/** Exact containment of a point, openness included. */
function holdsScalar(domain: DimensionDomain, value: CanonicalDecimal): boolean {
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
 * renown-types-1.0 §5: containment of an interval is *proved* bound-by-bound.
 * A bound meeting the domain's bound at the same value is contained only when
 * the interval is no more inclusive there — so `[0,1] ⊄ [0,1)` on the strength
 * of its closed upper bound alone, a fact no amount of interior sampling can
 * discover.
 */
function holdsInterval(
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
 * The §2.2.3 firing table as a predicate, written from the contract rather than
 * read off `registry.ts`. Rows (a)–(f), with the pins that surround them:
 * undeclared names never violate (the caller filters those), a dimension the
 * environment does not declare leaves only the tag-level rows in force, and
 * `integersOnly` is deliberately not consulted for intervals — an interval on
 * an integer dimension is legal and denotes the integers it admits.
 */
function oracleViolates(
  modifier: Modifier | null,
  tag: TagDeclaration,
  dimension: DimensionDeclaration | undefined,
): boolean {
  // (f) `required: true` and a bare occurrence.
  if (modifier === null) return tag.required;

  // (a) modifier kind outside `modifierKinds` — on the *canonicalized* kind, so
  // `{5}` and `[5,5]` are judged as the scalar they denote.
  if (tag.modifierKinds !== null && !tag.modifierKinds.includes(modifier.kind)) return true;
  if (dimension === undefined) return false;

  // (b) interval syntax on a `nominal-numeric` dimension (spec §6.5).
  if (dimension.scale === "nominal-numeric" && modifier.kind === "interval") return true;

  const domain = dimension.domain;
  switch (modifier.kind) {
    case "scalar":
      // (c) outside the domain; (e) fractional on an integers-only dimension.
      if (domain !== null && !holdsScalar(domain, modifier.value)) return true;
      return dimension.integersOnly && isFractional(modifier.value);

    case "set":
      for (const value of modifier.values) {
        // (c) a member outside the domain; (e) a fractional member.
        if (domain !== null && !holdsScalar(domain, value)) return true;
        if (dimension.integersOnly && isFractional(value)) return true;
      }
      return false;

    case "interval":
      // (d) not *wholly* contained, compared bound-by-bound.
      return (
        domain !== null &&
        !holdsInterval(
          domain,
          modifier.lower,
          modifier.upper,
          modifier.lowerClosed,
          modifier.upperClosed,
        )
      );
  }
}

/** The occurrences the oracle says violate, by start byte. */
function oracleBytes(
  occurrences: readonly Occurrence[],
  environment: RegistryEnvironment,
): ReadonlySet<number> {
  const bytes = new Set<number>();
  for (const occurrence of occurrences) {
    const tag = environment.tags.get(occurrence.name);
    if (tag === undefined) continue;
    if (oracleViolates(occurrence.modifier, tag, environment.dimensions.get(tag.dimension))) {
      bytes.add(occurrence.startByte);
    }
  }
  return bytes;
}

/**
 * The occurrences `checkDeclarations` rejects, by start byte — with the
 * record-shape pins of §2.2 pin 3 checked on the way through: the code is
 * RN006, the severity is `error`, and the span is the offending occurrence's,
 * one diagnostic per occurrence.
 */
function reportedBytes(
  graph: RenownGraph,
  environment: RegistryEnvironment,
  occurrences: readonly Occurrence[],
  label: string,
): ReadonlySet<number> | string {
  const known = new Set(occurrences.map((occurrence) => occurrence.startByte));
  const bytes = new Set<number>();
  const diagnostics = checkDeclarations(graph, environment);

  for (const diagnostic of diagnostics) {
    if (diagnostic.code !== "RN006") {
      return `${label}: checkDeclarations emitted ${diagnostic.code}, not RN006`;
    }
    if (diagnostic.severity !== "error") {
      return `${label}: RN006 carries severity \`${diagnostic.severity}\`, not \`error\``;
    }
    if (diagnostic.span === null) {
      return `${label}: RN006 carries no span; §2.2 pin 3 pins it to the occurrence lexeme`;
    }
    if (!known.has(diagnostic.span.startByte)) {
      return `${label}: RN006 spans byte ${String(diagnostic.span.startByte)}, which opens no occurrence`;
    }
    bytes.add(diagnostic.span.startByte);
  }

  if (bytes.size !== diagnostics.length) {
    return `${label}: ${String(diagnostics.length)} RN006 records cover only ${String(bytes.size)} occurrences — one occurrence was reported twice`;
  }
  return bytes;
}

function firstMissing(left: ReadonlySet<number>, right: ReadonlySet<number>): number | null {
  for (const byte of left) if (!right.has(byte)) return byte;
  return null;
}

function sameBytes(left: ReadonlySet<number>, right: ReadonlySet<number>): boolean {
  return left.size === right.size && firstMissing(left, right) === null;
}

/**
 * The core cross-check: `checkDeclarations` rejects *exactly* the occurrences
 * the §2.2.3 predicate condemns under this environment — no fewer (a missed
 * violation would let a corpus compile that must not) and no more (a spurious
 * rejection would break a corpus that must compile).
 */
function checkRejectsExactly(
  graph: RenownGraph,
  environment: RegistryEnvironment,
  occurrences: readonly Occurrence[],
  label: string,
): ReadonlySet<number> | string {
  const reported = reportedBytes(graph, environment, occurrences, label);
  if (typeof reported === "string") return reported;
  const expected = oracleBytes(occurrences, environment);

  const missed = firstMissing(expected, reported);
  if (missed !== null) {
    const occurrence = occurrences.find((entry) => entry.startByte === missed);
    return `${label}: ${occurrence === undefined ? `byte ${String(missed)}` : describeOccurrence(occurrence)} violates §2.2.3 but was accepted (reported ${describeBytes(reported, occurrences)}, expected ${describeBytes(expected, occurrences)})`;
  }
  const spurious = firstMissing(reported, expected);
  if (spurious !== null) {
    const occurrence = occurrences.find((entry) => entry.startByte === spurious);
    return `${label}: ${occurrence === undefined ? `byte ${String(spurious)}` : describeOccurrence(occurrence)} satisfies every declaration but was rejected (reported ${describeBytes(reported, occurrences)}, expected ${describeBytes(expected, occurrences)})`;
  }
  return reported;
}

// ─── Prop 6 / G8 — the generator ─────────────────────────────────────────────

/**
 * The two dimension names the generated corpora use. `tally` is
 * `nominal-numeric` so row (b) is reachable; `score` is `ordinal` so the domain
 * and `integersOnly` rows are.
 */
const DIMENSION_SCALES: Readonly<Record<string, ScaleType>> = {
  score: "ordinal",
  tally: "nominal-numeric",
};

/**
 * A containment chain of domains, each entry a subset of its predecessors, and
 * every entry a superset of `[40,45]` — so any choice along the chain leaves a
 * non-empty effective domain and the environment stays valid (§2.2 pin 2).
 *
 *   ⊤ (absent) ⊇ A `[0,100]` ⊇ { B `(10,100]`, C `[0,50)` } ⊇ D `[40,45]`
 *
 * B and C are deliberately incomparable and differ from A only in one bound's
 * *openness* or value, so the narrowings the generator draws include the ones
 * that only a bound-by-bound containment test can tell apart.
 */
const DOMAIN_CHAIN: Readonly<Record<string, DomainFile | null>> = {
  T: null,
  A: { lo: "0", hi: "100", loClosed: true, hiClosed: true },
  B: { lo: "10", hi: "100", loClosed: false, hiClosed: true },
  C: { lo: "0", hi: "50", loClosed: true, hiClosed: false },
  D: { lo: "40", hi: "45", loClosed: true, hiClosed: true },
};

/** Which domains are at least as restrictive as the key — the narrowings. */
const DOMAIN_NARROWINGS: Readonly<Record<string, readonly string[]>> = {
  T: ["T", "A", "B", "C", "D"],
  A: ["A", "B", "C", "D"],
  B: ["B", "D"],
  C: ["C", "D"],
  D: ["D"],
};

const ALL_KINDS: readonly ModifierKind[] = ["scalar", "interval", "set"];

const TAG_NAMES: readonly string[] = ["judgment", "salience", "model_year", "deadpan"];

/** Names no generated registry ever declares — the "undeclared never violates" arm. */
const FREE_NAMES: readonly string[] = ["wink", "posh"];

/**
 * Modifier spellings spanning every row of the table against the domain chain:
 * inside and outside `[40,45]`, fractional and integral, all four interval
 * bracketings, and the two sugars that collapse to a scalar (§1.5).
 */
const LEXEME_MODIFIERS: readonly string[] = [
  "",
  "42",
  "45",
  "10",
  "0",
  "100",
  "200",
  "[42.5]",
  "[45.5]",
  "{40,45}",
  "{40,45.5}",
  "{0,200}",
  "{45}",
  "[45,45]",
  "[40,45]",
  "[0,100]",
  "(10,50)",
  "[0,50)",
  "[45,120]",
  "[-5,42]",
];

interface DimensionDraw {
  readonly declaredInBase: boolean;
  readonly integersOnlyInBase: boolean;
  readonly integersOnlyAdded: boolean;
  readonly baseDomain: string;
  readonly narrowedDomain: string;
}

interface TagDraw {
  /** `"absent"` in neither layer, `"narrowedOnly"` added by the narrowing. */
  readonly presence: "absent" | "narrowedOnly" | "both";
  readonly dimension: string;
  readonly requiredInBase: boolean;
  readonly requiredAdded: boolean;
  /** `-1` is "unconstrained" (`modifierKinds` absent); otherwise a kind mask. */
  readonly baseKindMask: number;
  readonly narrowedKindPick: number;
}

/**
 * A generated corpus paired with two declaration environments, `base` (Γ) and
 * `narrowed` (Γ′), where Γ′ was built by *adding* constraints to Γ and never by
 * removing one. The shape is module-private: the test treats a spec as opaque
 * and hands it straight back to `checkProp6Restriction`.
 */
export interface DeclaredDocSpec {
  readonly source: string;
  readonly base: RegistryFile;
  readonly narrowed: RegistryFile;
}

function kindsFromMask(mask: number): readonly ModifierKind[] {
  return ALL_KINDS.filter((_, index) => (mask & (1 << index)) !== 0);
}

const arbLexeme: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom(...TAG_NAMES, ...FREE_NAMES),
    fc.constantFrom(...LEXEME_MODIFIERS),
  )
  .map(([name, modifier]) => `${name}${modifier}`);

/** One `^`-token: a level-0 rag, optionally carrying a one-level meta-tree. */
const arbToken: fc.Arbitrary<string> = fc
  .tuple(arbLexeme, fc.array(arbLexeme, { maxLength: 2 }))
  .map(([root, children]) => (children.length === 0 ? root : `${root}(${children.join(",")})`));

const arbDimensionDraw: fc.Arbitrary<DimensionDraw> = fc
  .record({
    declaredInBase: fc.boolean(),
    integersOnlyInBase: fc.boolean(),
    integersOnlyAdded: fc.boolean(),
    baseDomain: fc.constantFrom("T", "A", "B", "C", "D"),
    narrowingPick: fc.nat({ max: 4 }),
  })
  .map((draw) => {
    const narrowings = DOMAIN_NARROWINGS[draw.baseDomain] ?? ["T"];
    return {
      declaredInBase: draw.declaredInBase,
      integersOnlyInBase: draw.integersOnlyInBase,
      integersOnlyAdded: draw.integersOnlyAdded,
      baseDomain: draw.baseDomain,
      narrowedDomain: narrowings[draw.narrowingPick % narrowings.length] ?? draw.baseDomain,
    };
  });

const arbTagDraw: fc.Arbitrary<TagDraw> = fc.record({
  presence: fc.constantFrom("absent" as const, "narrowedOnly" as const, "both" as const),
  dimension: fc.constantFrom("score", "tally"),
  requiredInBase: fc.boolean(),
  requiredAdded: fc.boolean(),
  baseKindMask: fc.constantFrom(-1, 1, 2, 4, 3, 5, 6, 7),
  narrowedKindPick: fc.nat({ max: 6 }),
});

function buildRegistries(
  dimensions: Readonly<Record<string, DimensionDraw>>,
  tags: readonly TagDraw[],
): { readonly base: RegistryFile; readonly narrowed: RegistryFile } {
  const baseDimensions: Record<string, DimensionFile> = {};
  const narrowedDimensions: Record<string, DimensionFile> = {};

  for (const [name, draw] of Object.entries(dimensions)) {
    const scale = DIMENSION_SCALES[name] ?? "ordinal";
    const narrowed: DimensionFile = {
      scale,
      integersOnly: draw.integersOnlyInBase || draw.integersOnlyAdded,
      ...(DOMAIN_CHAIN[draw.narrowedDomain] === null
        ? {}
        : { domain: DOMAIN_CHAIN[draw.narrowedDomain] as DomainFile }),
    };
    narrowedDimensions[name] = narrowed;
    if (!draw.declaredInBase) continue;
    baseDimensions[name] = {
      scale,
      integersOnly: draw.integersOnlyInBase,
      ...(DOMAIN_CHAIN[draw.baseDomain] === null
        ? {}
        : { domain: DOMAIN_CHAIN[draw.baseDomain] as DomainFile }),
    };
  }

  const baseTags: Record<string, TagFile> = {};
  const narrowedTags: Record<string, TagFile> = {};

  tags.forEach((draw, index) => {
    const name = TAG_NAMES[index];
    if (name === undefined || draw.presence === "absent") return;

    const baseKinds = draw.baseKindMask === -1 ? null : kindsFromMask(draw.baseKindMask);
    const candidates = baseKinds ?? ALL_KINDS;
    // A non-empty subset of the base kinds: the narrowing may drop kinds but
    // never admit one the base excluded, and never empties the set (an empty
    // `modifierKinds` is not "no kind is admissible", it is an invalid layer).
    const masks: number[] = [];
    for (let mask = 1; mask < 1 << candidates.length; mask++) masks.push(mask);
    const chosen = masks[draw.narrowedKindPick % masks.length] ?? masks.length;
    const narrowedKinds = candidates.filter((_, position) => (chosen & (1 << position)) !== 0);

    narrowedTags[name] = {
      dimension: draw.dimension,
      required: draw.requiredInBase || draw.requiredAdded,
      modifierKinds: narrowedKinds,
    };
    if (draw.presence !== "both") return;
    baseTags[name] = {
      dimension: draw.dimension,
      required: draw.requiredInBase,
      ...(baseKinds === null ? {} : { modifierKinds: baseKinds }),
    };
  });

  return {
    base: { schemaVersion: "renown/registry@1", dimensions: baseDimensions, tags: baseTags },
    narrowed: {
      schemaVersion: "renown/registry@1",
      dimensions: narrowedDimensions,
      tags: narrowedTags,
    },
  };
}

/**
 * §5.2's generated instances: a valid corpus, a declaration environment Γ, and
 * a Γ′ built from Γ by adding constraints — tightening a domain along the
 * containment chain, turning on `integersOnly`, marking a tag `required`,
 * shrinking `modifierKinds`, declaring a dimension Γ left open, or declaring a
 * tag Γ never named at all. Every narrowing direction G8 talks about is
 * reachable; none of them can loosen Γ, which `containmentFailure` re-checks
 * rather than assumes.
 */
export const arbDeclaredDoc: fc.Arbitrary<DeclaredDocSpec> = fc
  .tuple(
    fc.array(arbToken, { minLength: 1, maxLength: 4 }),
    arbDimensionDraw,
    arbDimensionDraw,
    fc.array(arbTagDraw, { minLength: TAG_NAMES.length, maxLength: TAG_NAMES.length }),
  )
  .map(([tokens, score, tally, tags]) => {
    const registries = buildRegistries({ score, tally }, tags);
    return { source: documentOf(tokens), base: registries.base, narrowed: registries.narrowed };
  });

// ─── Prop 6 / G8 — the containment hypothesis ────────────────────────────────

/** Is `inner` at least as restrictive a domain as `outer`? Bounds, then openness. */
function domainSubset(inner: DimensionDomain | null, outer: DimensionDomain | null): boolean {
  if (outer === null) return true;
  if (inner === null) return false;
  if (outer.lo !== null) {
    if (inner.lo === null) return false;
    const order = compareDecimal(inner.lo, outer.lo);
    if (order < 0) return false;
    if (order === 0 && inner.loClosed && !outer.loClosed) return false;
  }
  if (outer.hi !== null) {
    if (inner.hi === null) return false;
    const order = compareDecimal(inner.hi, outer.hi);
    if (order > 0) return false;
    if (order === 0 && inner.hiClosed && !outer.hiClosed) return false;
  }
  return true;
}

/**
 * G8's hypothesis, checked rather than assumed: does Γ′ contain all constraints
 * of Γ and possibly more? Every declaration Γ makes must survive into Γ′ at
 * least as strictly — same scale and encoding (a *change* there is a conflict,
 * not a narrowing), `integersOnly` and `required` may only turn on,
 * `modifierKinds` may only shrink, and a domain may only tighten. Γ′ is free to
 * declare names Γ never mentioned; that is the "possibly more".
 *
 * Returns `null` when the containment holds, else why it does not.
 */
function containmentFailure(base: RegistryLayer, narrowed: RegistryLayer): string | null {
  const narrowedDimensions = new Map(narrowed.dimensions.map((entry) => [entry.name, entry]));
  for (const declaration of base.dimensions) {
    const stronger = narrowedDimensions.get(declaration.name);
    if (stronger === undefined) {
      return `Γ′ drops the dimension \`${declaration.name}\` that Γ declares`;
    }
    if (stronger.scale !== declaration.scale || stronger.encoding !== declaration.encoding) {
      return `Γ′ re-declares \`${declaration.name}\` rather than narrowing it (scale/encoding moved)`;
    }
    if (declaration.integersOnly && !stronger.integersOnly) {
      return `Γ′ loosens \`integersOnly\` on \`${declaration.name}\``;
    }
    if (!domainSubset(stronger.domain, declaration.domain)) {
      return `Γ′ widens the domain of \`${declaration.name}\``;
    }
  }

  const narrowedTags = new Map(narrowed.tags.map((entry) => [entry.name, entry]));
  for (const declaration of base.tags) {
    const stronger = narrowedTags.get(declaration.name);
    if (stronger === undefined) {
      return `Γ′ drops the tag \`${declaration.name}\` that Γ declares`;
    }
    if (stronger.dimension !== declaration.dimension) {
      return `Γ′ points \`${declaration.name}\` at a different dimension`;
    }
    if (declaration.required && !stronger.required) {
      return `Γ′ loosens \`required\` on \`${declaration.name}\``;
    }
    if (declaration.modifierKinds !== null) {
      const permitted = declaration.modifierKinds;
      if (stronger.modifierKinds === null) {
        return `Γ′ unconstrains \`modifierKinds\` on \`${declaration.name}\``;
      }
      for (const kind of stronger.modifierKinds) {
        if (!permitted.includes(kind)) {
          return `Γ′ admits the \`${kind}\` kind on \`${declaration.name}\`, which Γ excludes`;
        }
      }
    }
  }
  return null;
}

function asSpec(spec: unknown): DeclaredDocSpec | null {
  if (typeof spec !== "object" || spec === null) return null;
  const candidate = spec as Partial<DeclaredDocSpec>;
  if (typeof candidate.source !== "string") return null;
  if (typeof candidate.base !== "object" || candidate.base === null) return null;
  if (typeof candidate.narrowed !== "object" || candidate.narrowed === null) return null;
  return candidate as DeclaredDocSpec;
}

/**
 * G8 (renown-spec §10.2), at last non-degenerately. For Γ ⊆ Γ′ over a corpus
 * that compiles as renown:
 *
 *   1. under Γ, Γ′ and ∅ alike, RN006 rejects **exactly** the occurrences the
 *      §2.2.3 predicate condemns — the "adding declarations rejects exactly
 *      violations" half, and the half a monotonicity check alone cannot see;
 *   2. every occurrence Γ rejects, Γ′ rejects too, so a corpus compiling under
 *      Γ′ compiles under Γ — "removing declarations never breaks a compiling
 *      corpus";
 *   3. `checkDeclarations(graph, EMPTY_ENVIRONMENT)` is `[]`, so the M1
 *      degenerate instance survives as the theorem §2.2 pin 5 claims, not as a
 *      special case that a real environment invalidated.
 */
export function checkProp6Restriction(spec: unknown): string | null {
  const drawn = asSpec(spec);
  if (drawn === null) return `G8 needs a {source, base, narrowed} spec; got ${JSON.stringify(spec)}`;

  const baseLayer = layerOf(registryText(drawn.base), "Γ");
  if (typeof baseLayer === "string") return baseLayer;
  const narrowedLayer = layerOf(registryText(drawn.narrowed), "Γ′");
  if (typeof narrowedLayer === "string") return narrowedLayer;

  const containment = containmentFailure(baseLayer, narrowedLayer);
  if (containment !== null) {
    return `G8 hypothesis fails — Γ ⊄ Γ′: ${containment} (Γ = ${registryText(drawn.base)}, Γ′ = ${registryText(drawn.narrowed)})`;
  }

  const base = environmentOf([baseLayer], "Γ");
  if (typeof base === "string") return base;
  const narrowed = environmentOf([narrowedLayer], "Γ′");
  if (typeof narrowed === "string") return narrowed;

  const graph = graphOf(drawn.source, "the generated corpus");
  if (typeof graph === "string") return graph;
  const occurrences = occurrencesOf(graph);

  const empty = checkRejectsExactly(graph, EMPTY_ENVIRONMENT, occurrences, "G8 at Γ = ∅");
  if (typeof empty === "string") return empty;
  if (empty.size > 0) {
    return `G8 fails at §2.2 pin 5: the empty environment rejected ${describeBytes(empty, occurrences)} in ${JSON.stringify(drawn.source)}`;
  }

  const underBase = checkRejectsExactly(graph, base, occurrences, "G8 under Γ");
  if (typeof underBase === "string") return `${underBase} — Γ = ${registryText(drawn.base)}`;
  const underNarrowed = checkRejectsExactly(graph, narrowed, occurrences, "G8 under Γ′");
  if (typeof underNarrowed === "string") return `${underNarrowed} — Γ′ = ${registryText(drawn.narrowed)}`;

  const lost = firstMissing(underBase, underNarrowed);
  if (lost !== null) {
    const occurrence = occurrences.find((entry) => entry.startByte === lost);
    return `G8 monotonicity fails: ${occurrence === undefined ? `byte ${String(lost)}` : describeOccurrence(occurrence)} violates Γ but not the stricter Γ′ — removing declarations broke a compiling corpus (Γ = ${registryText(drawn.base)}, Γ′ = ${registryText(drawn.narrowed)}, source ${JSON.stringify(drawn.source)})`;
  }

  if (underNarrowed.size === 0 && underBase.size !== 0) {
    return `G8 acceptance fails: the corpus compiles under Γ′ but not under Γ (${describeBytes(underBase, occurrences)} rejected)`;
  }

  return null;
}

// ─── The RN006 firing table (§2.2.3) ─────────────────────────────────────────

interface Candidate {
  /** The `^`-token, one per sequence. */
  readonly token: string;
  /** Per occurrence the token opens, in document order: does RN006 fire? */
  readonly expected: readonly boolean[];
}

interface Rn006Case {
  readonly what: string;
  readonly registry: RegistryFile;
  readonly candidates: readonly Candidate[];
}

const UNIT_JUDGMENT: DimensionFile = {
  scale: "probability",
  encoding: "unit",
  integersOnly: false,
  domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true },
  pool: "none",
};

/**
 * The six rows of §2.2.3, each as a handcrafted document whose every occurrence
 * is pinned legal or violating. Each row carries its own near-misses: the
 * spelling that looks like the violation but is not is what makes the row a
 * test of the rule rather than of the name.
 */
const RN006_CASES: Readonly<Record<string, Rn006Case>> = {
  a: {
    what: "(a) modifier kind outside `modifierKinds`",
    registry: {
      schemaVersion: "renown/registry@1",
      dimensions: { "unit-judgment": UNIT_JUDGMENT },
      tags: { judgment: { dimension: "unit-judgment", modifierKinds: ["scalar"] } },
    },
    candidates: [
      // `required` is false, so a bare occurrence is not "a kind outside the
      // declared kinds" — row (a) is about the kind a modifier *has*.
      { token: "judgment", expected: [false] },
      { token: "judgment[0.5]", expected: [false] },
      // Both sugars of §1.5 canonicalize to a scalar before the kind is judged.
      { token: "judgment[1,1]", expected: [false] },
      { token: "judgment{1}", expected: [false] },
      // …and these do not: the members and the interval are inside `[0,1]`, so
      // the kind is the only thing that can be rejecting them.
      { token: "judgment{0,1}", expected: [true] },
      { token: "judgment[0,1]", expected: [true] },
      // Undeclared names never violate, whatever they carry.
      { token: "wink{0,1}", expected: [false] },
    ],
  },

  b: {
    what: "(b) interval syntax on a `nominal-numeric` dimension",
    registry: {
      schemaVersion: "renown/registry@1",
      dimensions: { tally: { scale: "nominal-numeric", pool: "none" } },
      tags: { model_year: { dimension: "tally" } },
    },
    candidates: [
      { token: "model_year1996", expected: [false] },
      { token: "model_year{1996,1997}", expected: [false] },
      // Written with brackets, but a closed degenerate interval *is* a scalar —
      // the row rejects the kind, not the punctuation.
      { token: "model_year[1996,1996]", expected: [false] },
      { token: "model_year[1990,2000]", expected: [true] },
      { token: "model_year", expected: [false] },
    ],
  },

  c: {
    what: "(c) scalar or set member outside the domain",
    registry: {
      schemaVersion: "renown/registry@1",
      dimensions: {
        "unit-judgment": UNIT_JUDGMENT,
        "open-unit": {
          scale: "probability",
          encoding: "unit",
          domain: { lo: "0", hi: "1", loClosed: false, hiClosed: false },
          pool: "none",
        },
      },
      tags: { judgment: { dimension: "unit-judgment" }, confidence: { dimension: "open-unit" } },
    },
    candidates: [
      { token: "judgment[0.7]", expected: [false] },
      // The closed bounds themselves are inside.
      { token: "judgment[0]", expected: [false] },
      { token: "judgment[1]", expected: [false] },
      { token: "judgment[2]", expected: [true] },
      { token: "judgment[-0.5]", expected: [true] },
      { token: "judgment{0,1}", expected: [false] },
      // One member outside condemns the whole set.
      { token: "judgment{0,2}", expected: [true] },
      // The same values against open bounds: containment is exact, so `0` and
      // `1` fall outside `(0,1)` even though they touch it.
      { token: "confidence[0.5]", expected: [false] },
      { token: "confidence[0]", expected: [true] },
      { token: "confidence[1]", expected: [true] },
    ],
  },

  d: {
    what: "(d) interval not wholly contained, openness included",
    registry: {
      schemaVersion: "renown/registry@1",
      // `[0,1)` — a domain whose upper bound is open, so containment there can
      // only be settled by comparing openness, never by sampling points.
      dimensions: {
        span: { scale: "ratio", domain: { lo: "0", hi: "1", loClosed: true, hiClosed: false }, pool: "none" },
      },
      tags: { judgment: { dimension: "span" } },
    },
    candidates: [
      { token: "judgment[0,1)", expected: [false] },
      { token: "judgment(0,1)", expected: [false] },
      // Open below a closed domain bound is still contained.
      { token: "judgment(0,0.5]", expected: [false] },
      { token: "judgment[0,0.5]", expected: [false] },
      // Every point of `[0,1]` that a sampler could draw lies in `[0,1)`; only
      // the bound-by-bound proof of renown-types §5 sees the escape at 1.
      { token: "judgment[0,1]", expected: [true] },
      { token: "judgment(0,1]", expected: [true] },
      { token: "judgment[-1,0.5]", expected: [true] },
      { token: "judgment[0.5,2]", expected: [true] },
    ],
  },

  e: {
    what: "(e) `integersOnly` fractional members; integer intervals stay legal",
    registry: {
      schemaVersion: "renown/registry@1",
      dimensions: {
        salience: {
          scale: "ordinal",
          integersOnly: true,
          domain: { lo: "0", hi: "100", loClosed: true, hiClosed: true },
          pool: "none",
        },
      },
      tags: { salience: { dimension: "salience" } },
    },
    candidates: [
      { token: "salience30", expected: [false] },
      { token: "salience{1,2}", expected: [false] },
      // An interval on an integer dimension is legal and denotes the integers
      // it admits — `integersOnly` is never consulted for the interval kind,
      // even when the written bounds are themselves fractional.
      { token: "salience[0,10]", expected: [false] },
      { token: "salience[0.5,10.5]", expected: [false] },
      { token: "salience[0.5]", expected: [true] },
      { token: "salience{1,2.5}", expected: [true] },
    ],
  },

  f: {
    what: "(f) `required` tags reject bare occurrences",
    registry: {
      schemaVersion: "renown/registry@1",
      dimensions: { "unit-judgment": UNIT_JUDGMENT },
      tags: {
        judgment: { dimension: "unit-judgment", required: true },
        wink: { dimension: "unit-judgment" },
      },
    },
    candidates: [
      { token: "judgment[0.5]", expected: [false] },
      { token: "judgment", expected: [true] },
      { token: "wink", expected: [false] },
      { token: "posh", expected: [false] },
      // Meta-rag occurrences are checked identically: declarations are
      // per-name, and a name does not change meaning by being written on a rag.
      { token: "wink[0.5](judgment)", expected: [false, true] },
    ],
  },
};

/**
 * §5.2's firing table. One document per row, every occurrence pinned; the
 * environment is built the way a corpus builds one — `parseRegistryFile` then
 * `mergeRegistryLayers` — so a row also exercises the file boundary and the
 * pinned defaults for the fields it leaves absent.
 */
export function checkRn006Case(which: string): string | null {
  const row = RN006_CASES[which];
  if (row === undefined) {
    return `§2.2.3 has no case \`${which}\`; the table runs a–f`;
  }

  const environment = environmentOfFile(row.registry, `the ${which} registry`);
  if (typeof environment === "string") return environment;

  const source = documentOf(row.candidates.map((candidate) => candidate.token));
  const graph = graphOf(source, `the ${which} corpus`);
  if (typeof graph === "string") return graph;

  const occurrences = occurrencesOf(graph);
  const expected = row.candidates.flatMap((candidate) => candidate.expected);
  if (occurrences.length !== expected.length) {
    return `${row.what}: the corpus opened ${String(occurrences.length)} occurrences, but the table pins ${String(expected.length)} — ${JSON.stringify(source)}`;
  }

  // The pinned verdicts and the re-derived §2.2.3 predicate must agree before
  // either is used to grade `checkDeclarations`: a table transcribed wrongly
  // would otherwise fail as an implementation bug.
  const pinned = new Set<number>();
  for (const [index, occurrence] of occurrences.entries()) {
    const verdict = expected[index] ?? false;
    if (verdict) pinned.add(occurrence.startByte);

    const tag = environment.tags.get(occurrence.name);
    const oracle =
      tag !== undefined &&
      oracleViolates(occurrence.modifier, tag, environment.dimensions.get(tag.dimension));
    if (oracle !== verdict) {
      return `${row.what}: the §2.2.3 predicate says ${describeOccurrence(occurrence)} ${oracle ? "violates" : "is legal"}, but the row pins it ${verdict ? "violating" : "legal"}`;
    }
  }

  const reported = checkRejectsExactly(graph, environment, occurrences, row.what);
  if (typeof reported === "string") return reported;
  if (!sameBytes(reported, pinned)) {
    return `${row.what}: RN006 fired on ${describeBytes(reported, occurrences)}, the row pins ${describeBytes(pinned, occurrences)}`;
  }

  // §2.2 pin 5 again, per row: the same corpus under no declarations at all.
  const degenerate = reportedBytes(graph, EMPTY_ENVIRONMENT, occurrences, row.what);
  if (typeof degenerate === "string") return degenerate;
  if (degenerate.size > 0) {
    return `${row.what}: the empty environment rejected ${describeBytes(degenerate, occurrences)}`;
  }

  return null;
}

// ─── The conjunctive-merge laws (§2.2 pin 2, renown-spec §4.6) ───────────────

/** The two pre-committed layers of §5.1, parsed. */
function fixtureLayers(): { readonly corpus: RegistryLayer; readonly user: RegistryLayer } | string {
  const corpus = layerOf(readFixture(QUERY_CORPUS_REGISTRY), "the corpus layer");
  if (typeof corpus === "string") return corpus;
  const user = layerOf(readFixture(REGISTRY_USER_LAYER), "the user layer");
  if (typeof user === "string") return user;
  return { corpus, user };
}

function describeDomain(domain: DimensionDomain | null): string {
  if (domain === null) return "unbounded";
  const lo = domain.lo ?? "-∞";
  const hi = domain.hi ?? "+∞";
  return `${domain.loClosed ? "[" : "("}${lo},${hi}${domain.hiClosed ? "]" : ")"}`;
}

/** Do these occurrences violate under this environment? Keyed by token. */
function verdicts(
  tokens: readonly string[],
  environment: RegistryEnvironment,
  label: string,
): ReadonlyMap<string, boolean> | string {
  const map = new Map<string, boolean>();
  for (const token of tokens) {
    const source = documentOf([token]);
    const graph = graphOf(source, `${label} probe \`${token}\``);
    if (typeof graph === "string") return graph;
    const occurrences = occurrencesOf(graph);
    const reported = checkRejectsExactly(graph, environment, occurrences, `${label} probe \`${token}\``);
    if (typeof reported === "string") return reported;
    map.set(token, reported.size > 0);
  }
  return map;
}

/**
 * §2.2 pin 2 / renown-spec §4.6, first law: the effective declaration is at
 * least as restrictive as *each* layer. The pre-committed vectors carry it —
 * the corpus layer declares `salience` over `[0,100]`, the user layer narrows
 * it to `[0,50]` — and the law is checked where it is observable: an occurrence
 * legal under the wider layer alone must be rejected once the narrower layer
 * joins it, whichever layer "came first".
 *
 * The handcrafted half covers the other two combinators pin 2 names, which no
 * fixture exercises: `required` OR-combines and `modifierKinds` intersect.
 */
export function checkMergeNarrowerWins(): string | null {
  const layers = fixtureLayers();
  if (typeof layers === "string") return layers;

  const wide = environmentOf([layers.corpus], "the corpus layer alone");
  if (typeof wide === "string") return wide;
  const merged = environmentOf([layers.corpus, layers.user], "the merged environment");
  if (typeof merged === "string") return merged;

  const effective = merged.dimensions.get("salience");
  if (effective === undefined) return "the merge lost the `salience` dimension";
  const domain = effective.domain;
  if (
    domain === null ||
    domain.lo !== "0" ||
    domain.hi !== "50" ||
    !domain.loClosed ||
    !domain.hiClosed
  ) {
    return `the narrower layer did not win: effective \`salience\` domain is ${describeDomain(domain)}, expected [0,50]`;
  }

  const probes = ["salience30", "salience75"];
  const before = verdicts(probes, wide, "the corpus layer alone");
  if (typeof before === "string") return before;
  const after = verdicts(probes, merged, "the merged environment");
  if (typeof after === "string") return after;

  if (before.get("salience30") !== false || after.get("salience30") !== false) {
    return "`salience30` lies inside both layers' domains and must be legal before and after the merge";
  }
  if (before.get("salience75") !== false) {
    return "`salience75` lies inside the corpus layer's `[0,100]` and must be legal under it alone";
  }
  if (after.get("salience75") !== true) {
    return "the narrower layer did not gate: `salience75` is outside the merged `[0,50]` but was accepted";
  }

  // `required` OR-combines and `modifierKinds` intersect — the same "at least as
  // restrictive as each layer" law on the two tag-level fields.
  const permissive: RegistryFile = {
    schemaVersion: "renown/registry@1",
    dimensions: { "unit-judgment": UNIT_JUDGMENT },
    tags: {
      judgment: { dimension: "unit-judgment", modifierKinds: ["scalar", "interval", "set"] },
    },
  };
  const strict: RegistryFile = {
    schemaVersion: "renown/registry@1",
    dimensions: { "unit-judgment": UNIT_JUDGMENT },
    tags: { judgment: { dimension: "unit-judgment", required: true, modifierKinds: ["scalar"] } },
  };

  const permissiveLayer = layerOf(registryText(permissive), "the permissive layer");
  if (typeof permissiveLayer === "string") return permissiveLayer;
  const strictLayer = layerOf(registryText(strict), "the strict layer");
  if (typeof strictLayer === "string") return strictLayer;

  const alone = environmentOf([permissiveLayer], "the permissive layer alone");
  if (typeof alone === "string") return alone;
  const both = environmentOf([permissiveLayer, strictLayer], "the tag-level merge");
  if (typeof both === "string") return both;

  const tagProbes = ["judgment", "judgment{0,1}", "judgment[0.5]"];
  const loose = verdicts(tagProbes, alone, "the permissive layer alone");
  if (typeof loose === "string") return loose;
  const tight = verdicts(tagProbes, both, "the tag-level merge");
  if (typeof tight === "string") return tight;

  if (loose.get("judgment") !== false || tight.get("judgment") !== true) {
    return "`required` did not OR-combine: a bare `judgment` must be legal under the permissive layer and rejected after the merge";
  }
  if (loose.get("judgment{0,1}") !== false || tight.get("judgment{0,1}") !== true) {
    return "`modifierKinds` did not intersect: a set modifier must be legal under the permissive layer and rejected after the merge";
  }
  if (loose.get("judgment[0.5]") !== false || tight.get("judgment[0.5]") !== false) {
    return "the merge over-restricted: `judgment[0.5]` satisfies both layers and must stay legal";
  }

  return null;
}

/**
 * §2.2 pin 2, second law: an empty intersection is an invalid environment
 * (RX006), never a silently-emptied declaration. Three shapes carry it — bounds
 * that cross, bounds that merely *touch* without both closing (the openness
 * case, which only exact bound comparison catches), and an empty
 * `modifierKinds` intersection — against the boundary that must stay valid: two
 * domains touching at a bound both layers close still denote that one point.
 */
export function checkMergeEmptyIntersectionInvalid(): string | null {
  const dimensionLayer = (lo: string, hi: string, hiClosed: boolean): RegistryFile => ({
    schemaVersion: "renown/registry@1",
    dimensions: {
      salience: {
        scale: "ordinal",
        integersOnly: true,
        domain: { lo, hi, loClosed: true, hiClosed },
        pool: "none",
      },
    },
    tags: { salience: { dimension: "salience" } },
  });

  const kindLayer = (kinds: readonly ModifierKind[]): RegistryFile => ({
    schemaVersion: "renown/registry@1",
    dimensions: { "unit-judgment": UNIT_JUDGMENT },
    tags: { judgment: { dimension: "unit-judgment", modifierKinds: kinds } },
  });

  const invalid: readonly { readonly what: string; readonly files: readonly RegistryFile[]; readonly path: string }[] = [
    {
      what: "disjoint domains",
      files: [dimensionLayer("0", "50", true), dimensionLayer("60", "100", true)],
      path: "dimensions.salience",
    },
    {
      what: "domains touching at an open bound",
      files: [dimensionLayer("0", "1", false), dimensionLayer("1", "2", true)],
      path: "dimensions.salience",
    },
    {
      what: "an empty `modifierKinds` intersection",
      files: [kindLayer(["scalar"]), kindLayer(["set"])],
      path: "tags.judgment",
    },
  ];

  for (const vector of invalid) {
    const parsed: RegistryLayer[] = [];
    for (const file of vector.files) {
      const layer = layerOf(registryText(file), `a layer of the ${vector.what} vector`);
      if (typeof layer === "string") return layer;
      parsed.push(layer);
    }

    const outcome = mergeRegistryLayers(parsed);
    if (outcome.ok) {
      return `${vector.what}: the merge produced a valid environment (digest ${outcome.environment.digest}) instead of RX006`;
    }
    const matching = outcome.errors.filter(
      (error) => error.code === "RX006" && error.path === vector.path,
    );
    if (matching.length === 0) {
      return `${vector.what}: expected RX006 at \`${vector.path}\`, got ${describeIssues(outcome.errors)}`;
    }
  }

  // The boundary: a shared *closed* bound is a one-point domain, not an empty
  // one, and must merge cleanly.
  const touching: RegistryLayer[] = [];
  for (const file of [dimensionLayer("0", "1", true), dimensionLayer("1", "2", true)]) {
    const layer = layerOf(registryText(file), "a layer of the touching-closed vector");
    if (typeof layer === "string") return layer;
    touching.push(layer);
  }
  const outcome = mergeRegistryLayers(touching);
  if (!outcome.ok) {
    return `domains touching at a bound both layers close denote that point and must merge: ${describeIssues(outcome.errors)}`;
  }
  const shared = outcome.environment.dimensions.get("salience");
  if (shared === undefined || describeDomain(shared.domain) !== "[1,1]") {
    return `the touching-closed merge should leave \`salience\` at [1,1], not ${describeDomain(shared?.domain ?? null)}`;
  }

  return null;
}

/**
 * §2.2 pin 2 / renown-spec §4.6, third law: "an implementation may not choose
 * one by precedence and continue." Both directions are checked, because a
 * meet-based merge can only be order-independent if *both* halves are:
 *
 *   - a conflict is RX006 in **both** orders, with the same codes at the same
 *     paths — never resolved in favour of whichever layer was read first;
 *   - a compatible merge produces the **same digest** under every permutation,
 *     so §2.3's "the declarations really moved" test cannot be tripped by the
 *     order the layers happened to be loaded in.
 */
export function checkMergeOrderIndependent(): string | null {
  const layers = fixtureLayers();
  if (typeof layers === "string") return layers;
  const conflict = layerOf(readFixture(REGISTRY_CONFLICT), "the conflict layer");
  if (typeof conflict === "string") return conflict;

  const forward = mergeRegistryLayers([layers.corpus, conflict]);
  const backward = mergeRegistryLayers([conflict, layers.corpus]);
  if (forward.ok || backward.ok) {
    const resolved = forward.ok ? "corpus-then-conflict" : "conflict-then-corpus";
    return `precedence resolved a conflict: the ${resolved} order produced a valid environment instead of RX006`;
  }
  if (!forward.errors.some((error) => error.code === "RX006")) {
    return `the corpus-then-conflict order reported ${describeIssues(forward.errors)}, not RX006`;
  }
  if (describeIssues(forward.errors) !== describeIssues(backward.errors)) {
    return `the two orders disagree about the conflict: ${describeIssues(forward.errors)} vs ${describeIssues(backward.errors)}`;
  }

  // A third compatible layer, so order-independence is checked over all six
  // permutations rather than over the one swap a two-layer test can make.
  const third: RegistryFile = {
    schemaVersion: "renown/registry@1",
    dimensions: {
      confidence: {
        scale: "probability",
        encoding: "unit",
        integersOnly: false,
        domain: { lo: "0", hi: "0.8", loClosed: true, hiClosed: false },
        pool: "none",
      },
    },
    tags: { confidence: { dimension: "confidence", required: true } },
  };
  const extra = layerOf(registryText(third), "the third layer");
  if (typeof extra === "string") return extra;

  const named: readonly (readonly [string, RegistryLayer])[] = [
    ["corpus", layers.corpus],
    ["user", layers.user],
    ["extra", extra],
  ];

  let digest: string | null = null;
  let witness = "";
  for (const [i, first] of named.entries()) {
    for (const [j, second] of named.entries()) {
      if (j === i) continue;
      for (const [k, third_] of named.entries()) {
        if (k === i || k === j) continue;
        const order = `${first[0]}→${second[0]}→${third_[0]}`;
        const outcome = mergeRegistryLayers([first[1], second[1], third_[1]]);
        if (!outcome.ok) {
          return `the compatible layers failed to merge in the ${order} order: ${describeIssues(outcome.errors)}`;
        }
        if (digest === null) {
          digest = outcome.environment.digest;
          witness = order;
          continue;
        }
        if (outcome.environment.digest !== digest) {
          return `the merge is order-dependent: ${witness} digests ${digest}, ${order} digests ${outcome.environment.digest}`;
        }
      }
    }
  }
  if (digest === null) return "no permutation of the compatible layers was merged";

  return null;
}

// ─── Float mirrors are candidate-only (§2.6.3, CONFLICTS #2) ─────────────────

/**
 * §2.6.3 verbatim. The mirrors are *pre-widened* so a non-strict SQL comparison
 * on them can never discard a row the exact recheck would have kept; they are
 * never the answer, only the candidate set.
 */
function floatLo(x: number): number {
  return x === 0 ? -Number.MIN_VALUE : x - Math.abs(x) * Number.EPSILON * 4;
}

function floatHi(x: number): number {
  return x === 0 ? Number.MIN_VALUE : x + Math.abs(x) * Number.EPSILON * 4;
}

const doubleView = new DataView(new ArrayBuffer(8));

/**
 * The *exact* decimal a double denotes — not `toString`'s shortest round-tripping
 * spelling. Every finite double is `m · 2^e` for integers `m, e`, and for `e < 0`
 * that is `m · 5^|e| / 10^|e|`, which terminates. Reading the IEEE-754 fields and
 * doing the arithmetic in `BigInt` is what makes "exactly" in §2.6.3 mean
 * exactly: the comparison below is between two canonical decimals, decided by
 * renown-core's `compareDecimal`, with no float in the loop.
 */
function exactDecimalOf(value: number): CanonicalDecimal | null {
  if (!Number.isFinite(value)) return null;
  doubleView.setFloat64(0, value);
  const bits = doubleView.getBigUint64(0);

  const negative = (bits >> 63n) === 1n;
  const exponent = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & 0xf_ffff_ffff_ffffn;

  const mantissa = exponent === 0 ? fraction : fraction | (1n << 52n);
  const scale = exponent === 0 ? -1074 : exponent - 1075;

  let magnitude: string;
  if (mantissa === 0n) {
    magnitude = "0";
  } else if (scale >= 0) {
    magnitude = (mantissa << BigInt(scale)).toString();
  } else {
    const places = -scale;
    const digits = (mantissa * 5n ** BigInt(places)).toString().padStart(places + 1, "0");
    const split = digits.length - places;
    magnitude = `${digits.slice(0, split)}.${digits.slice(split)}`;
  }

  return canonicalDecimal(negative && mantissa !== 0n ? `-${magnitude}` : magnitude);
}

/**
 * Canonical decimals in the range the mirrors are meaningful over: magnitudes
 * from about 1e-17 to 1e17, both signs, up to nine fractional digits. Both ends
 * stay well inside the normal doubles — the widening is a *relative* four-ulp
 * step, which has nothing left to bite on once a value is subnormal, and
 * §2.6.3's mirrors index corpus modifiers, not the floating-point extremes.
 */
export const arbCanonicalDecimal: fc.Arbitrary<string> = fc
  .record({
    negative: fc.boolean(),
    whole: fc.nat({ max: 999_999_999 }),
    digits: fc.array(fc.integer({ min: 0, max: 9 }), { maxLength: 9 }),
    scaleUp: fc.nat({ max: 8 }),
    scaleDown: fc.nat({ max: 8 }),
  })
  .map((draw) => {
    const integerPart = `${String(draw.whole)}${"0".repeat(draw.scaleUp)}`;
    const fraction = `${"0".repeat(draw.scaleDown)}${draw.digits.join("")}`;
    const magnitude = fraction.length === 0 ? integerPart : `${integerPart}.${fraction}`;
    const value = canonicalDecimal(draw.negative ? `-${magnitude}` : magnitude);
    return value === null ? "0" : (value as string);
  });

/**
 * §2.6.3's property: `floatLo(v) < v < floatHi(v)` for every canonical decimal
 * `v`, proved against the exact decimal order rather than against float
 * comparison. That strictness is the whole safety argument for CONFLICTS #2 —
 * the mirrors may only ever *over*-collect, so the mandatory exact recheck on
 * `compareDecimal` decides membership and the float layer can never silently
 * drop a match. Zero is the interesting case and the reason §2.6.3 special-cases
 * it: a relative widening of `0` is `0`, so the bracket has to be the two
 * denormal neighbours instead.
 */
export function checkFloatWidening(decimal: string): string | null {
  const value = canonicalDecimal(decimal);
  if (value === null) return `\`${decimal}\` is not a §1.9.1 canonical decimal`;

  const mirror = Number(value);
  if (!Number.isFinite(mirror)) {
    return `the float mirror of \`${value}\` is ${String(mirror)}, not a finite double`;
  }

  const lo = exactDecimalOf(floatLo(mirror));
  const hi = exactDecimalOf(floatHi(mirror));
  if (lo === null || hi === null) {
    return `the widened bounds of \`${value}\` are not finite doubles (lo ${String(floatLo(mirror))}, hi ${String(floatHi(mirror))})`;
  }

  if (compareDecimal(lo, value) >= 0) {
    return `floatLo widening fails: floatLo(${value}) = ${lo}, which is not strictly below ${value}`;
  }
  if (compareDecimal(value, hi) >= 0) {
    return `floatHi widening fails: floatHi(${value}) = ${hi}, which is not strictly above ${value}`;
  }

  // …and the mirror itself is bracketed, so a candidate scan on the widened
  // bounds keeps the row whether it compares against the stored mirror or
  // against the exact value it stands for.
  const exact = exactDecimalOf(mirror);
  if (exact === null) return `the float mirror of \`${value}\` has no exact decimal`;
  if (compareDecimal(lo, exact) > 0 || compareDecimal(exact, hi) > 0) {
    return `the widened bounds ${lo}…${hi} do not contain the mirror ${exact} of ${value}`;
  }

  return null;
}
