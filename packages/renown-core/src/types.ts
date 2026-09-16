/**
 * `@soverain/renown-core` — identities, modifiers, graph records, diagnostics.
 *
 * Contract: specs/contracts/m1-interfaces.rn §1.1 (signatures) and §1.9.1
 * (canonical decimal grammar). Normative: specs/normative/renown-types-1.0.md
 * §2–§4 with its frozen-header amendments; specs/normative/renown-spec-1.0.md
 * §3.2–§3.3; CONFLICTS.md #1 (v0.9 name grammar) and #2 (decimal strings).
 *
 * Pure module: no IO of any kind.
 */
import { type, type Type } from "arktype";
import { isRagNameForVersion, ragNamePrefixEnd } from "./name.js";
import type { RenownGrammarVersion } from "./version.js";

// ─── Brands (renown-types-1.0 §2; package-local, never shared) ───────────────

declare const sequenceIdBrand: unique symbol;
declare const ragIdBrand: unique symbol;
declare const ragNameBrand: unique symbol;
declare const ragLexemeBrand: unique symbol;
declare const documentIdBrand: unique symbol;
declare const canonicalDecimalBrand: unique symbol;

export type SequenceId = string & { readonly [sequenceIdBrand]: true };
/** A refinement of `SequenceId`: every rag is a sequence. */
export type RagId = SequenceId & { readonly [ragIdBrand]: true };
export type RagName = string & { readonly [ragNameBrand]: true };
/** Lexer-constructed only — see the `ragLexeme` boundary validator. */
export type RagLexeme = string & { readonly [ragLexemeBrand]: true };
export type DocumentId = string & { readonly [documentIdBrand]: true };
export type CanonicalDecimal = string & { readonly [canonicalDecimalBrand]: true };

// ─── The three-element tuple (renown-types-1.0 §1) ───────────────────────────

export type Sequence = readonly [
  parent: SequenceId | null,
  value: string,
  rags: readonly RagId[],
];

export type Rag = Sequence &
  readonly [target: SequenceId, value: RagLexeme, metaRags: readonly RagId[]];

// ─── Modifiers (renown-spec-1.0 §3.3; payloads are canonical decimals) ───────

export interface ScalarModifier {
  readonly kind: "scalar";
  readonly value: CanonicalDecimal;
}

export interface IntervalModifier {
  readonly kind: "interval";
  readonly lower: CanonicalDecimal;
  readonly upper: CanonicalDecimal;
  readonly lowerClosed: boolean;
  readonly upperClosed: boolean;
}

export interface SetModifier {
  readonly kind: "set";
  readonly values: readonly CanonicalDecimal[];
}

export type Modifier = ScalarModifier | IntervalModifier | SetModifier;

export interface ParsedRagLexeme {
  readonly name: RagName;
  readonly modifier: Modifier | null;
}

// ─── Source and graph records (renown-types-1.0 §6) ──────────────────────────

export type RegionKind = "prose" | "exempt" | "opaque";

export interface SourceSpan {
  readonly documentId: DocumentId;
  /** UTF-8 byte offsets, `[startByte, endByte)`. */
  readonly startByte: number;
  readonly endByte: number;
  /** 1-based, inclusive. */
  readonly startLine: number;
  readonly endLine: number;
}

export interface SequenceRecord {
  readonly id: SequenceId;
  readonly sequence: Sequence;
  /** `null` iff virtual. */
  readonly span: SourceSpan | null;
  readonly virtualKind: "corpus" | "document" | null;
}

export interface RenownGraph {
  /** Present on parser-produced graphs; absent legacy fixtures mean 1.0. */
  readonly grammarVersion?: RenownGrammarVersion;
  readonly corpusRootId: SequenceId;
  readonly sequences: ReadonlyMap<SequenceId, SequenceRecord>;
  readonly ragIds: ReadonlySet<RagId>;
}

// ─── Diagnostics (m1-interfaces §4.1) ────────────────────────────────────────

export type RnCode =
  | "RN001"
  | "RN002"
  | "RN003"
  | "RN004"
  | "RN005"
  | "RN006"
  | "RN007"
  | "RN008"
  | "RN101"
  | "RN102"
  | "RN103"
  | "RNW01"
  | "RNL01";

export interface RenownDiagnostic {
  readonly code: RnCode;
  readonly severity: "error" | "warning" | "lint";
  readonly message: string;
  readonly span: SourceSpan | null;
}

// ─── Rag names (renown-spec-1.0 v0.9 grammar; CONFLICTS #1) ──────────────────

/**
 * The v0.9 atom grammar, which supersedes renown-types-1.0 §3's hyphen-only
 * pattern (CONFLICTS #1): a leading letter run, then any number of `-`/`_`
 * separated segments that are each wholly letters or wholly digits. So
 * `vintage-1996` is one atom while `model_year1996` is `model_year` carrying
 * the bare-integer modifier `1996`.
 *
 * The lexer, not this regex, remains the deciding authority (renown-types-1.0
 * §4); the pattern is the shape it enforces.
 */
export const ragNamePattern: RegExp = /^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/;

// ─── Canonical decimals (m1-interfaces §1.9.1) ───────────────────────────────

/**
 * The grammar of §1.9.1:
 *   real    ::= "-"? integer ("." digit+)?
 *   integer ::= "0" | nonzero digit*
 *
 * Anchored, so exponents, `+`, leading zeros, `.5`, `1.`, `NaN` and `Infinity`
 * all fall outside it.
 */
const realPattern = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;

const trailingZeros = /0+$/;

/**
 * Canonicalizes a grammar-`real` numeral: optional `-` (never on zero), integer
 * part `0` or nonzero-led digits, optional fraction with no trailing zeros.
 * Returns `null` for anything the grammar does not admit.
 *
 * Exact identity between two canonical decimals is string equality.
 */
export function canonicalDecimal(text: string): CanonicalDecimal | null {
  if (!realPattern.test(text)) return null;

  const negative = text.startsWith("-");
  const unsigned = negative ? text.slice(1) : text;
  const dot = unsigned.indexOf(".");
  const integerPart = dot === -1 ? unsigned : unsigned.slice(0, dot);
  const fraction =
    dot === -1 ? "" : unsigned.slice(dot + 1).replace(trailingZeros, "");

  const magnitude = fraction.length > 0 ? `${integerPart}.${fraction}` : integerPart;
  const isZero = integerPart === "0" && fraction.length === 0;

  return (negative && !isZero ? `-${magnitude}` : magnitude) as CanonicalDecimal;
}

/** Exact decimal order over the unsigned canonical magnitudes. */
function compareMagnitude(a: string, b: string): -1 | 0 | 1 {
  const aDot = a.indexOf(".");
  const bDot = b.indexOf(".");
  const aInteger = aDot === -1 ? a : a.slice(0, aDot);
  const bInteger = bDot === -1 ? b : b.slice(0, bDot);

  // Canonical integer parts carry no leading zeros, so digit count orders them.
  if (aInteger.length !== bInteger.length) {
    return aInteger.length < bInteger.length ? -1 : 1;
  }
  if (aInteger !== bInteger) return aInteger < bInteger ? -1 : 1;

  const aFraction = aDot === -1 ? "" : a.slice(aDot + 1);
  const bFraction = bDot === -1 ? "" : b.slice(bDot + 1);
  const width = Math.max(aFraction.length, bFraction.length);
  const aPadded = aFraction.padEnd(width, "0");
  const bPadded = bFraction.padEnd(width, "0");

  if (aPadded === bPadded) return 0;
  return aPadded < bPadded ? -1 : 1;
}

/**
 * Exact decimal comparison — string arithmetic only, never floats. `0` is
 * returned exactly when the two canonical spellings are identical.
 */
export function compareDecimal(a: CanonicalDecimal, b: CanonicalDecimal): -1 | 0 | 1 {
  if (a === b) return 0;

  const aNegative = a.startsWith("-");
  const bNegative = b.startsWith("-");
  if (aNegative !== bNegative) return aNegative ? -1 : 1;

  const magnitude = compareMagnitude(
    aNegative ? a.slice(1) : a,
    bNegative ? b.slice(1) : b,
  );
  if (magnitude === 0) return 0;
  return aNegative ? ((-magnitude) as -1 | 1) : magnitude;
}

// ─── Rag lexemes (renown-spec-1.0 §3.2–§3.3; m1-interfaces §1.1) ─────────────

/**
 * Maximal munch of the name, leaving whatever the name grammar cannot absorb as
 * the modifier text. `vintage-1996` is consumed whole; `wink5` leaves `5`.
 */
/** `integer ::= "0" | nonzero digit*` — the bare, unsigned modifier form. */
const bareIntegerPattern = /^(?:0|[1-9][0-9]*)$/;

/** Numeral placeholder: anything that is not modifier punctuation. */
const numeralSource = "[^,\\[\\]{}()]+";
const scalarPattern = new RegExp(`^\\[(${numeralSource})\\]$`);
const intervalPattern = new RegExp(
  `^([[(])(${numeralSource}),(${numeralSource})([\\])])$`,
);
const setPattern = /^\{([^{}]*)\}$/;

function scalar(value: CanonicalDecimal): ScalarModifier {
  return { kind: "scalar", value };
}

/**
 * Interval semantics (renown-spec-1.0 §3.3): reversed and empty denotations are
 * rejected; a closed singleton `[x,x]` is scalar sugar.
 */
function parseInterval(
  lowerText: string,
  upperText: string,
  lowerClosed: boolean,
  upperClosed: boolean,
): Modifier | null {
  const lower = canonicalDecimal(lowerText);
  const upper = canonicalDecimal(upperText);
  if (lower === null || upper === null) return null;

  const order = compareDecimal(lower, upper);
  if (order > 0) return null;
  if (order === 0) {
    return lowerClosed && upperClosed ? scalar(lower) : null;
  }
  return { kind: "interval", lower, upper, lowerClosed, upperClosed };
}

/**
 * Sets keep their written kind — `{5}` stays a `SetModifier` — but are sorted
 * ascending and deduplicated by canonical spelling.
 */
function parseSet(body: string): Modifier | null {
  const values: CanonicalDecimal[] = [];
  for (const part of body.split(",")) {
    const value = canonicalDecimal(part);
    if (value === null) return null;
    values.push(value);
  }

  values.sort(compareDecimal);
  const unique = values.filter((value, index) => index === 0 || value !== values[index - 1]);
  return { kind: "set", values: unique };
}

function parseModifier(text: string): Modifier | null {
  if (bareIntegerPattern.test(text)) {
    const value = canonicalDecimal(text);
    return value === null ? null : scalar(value);
  }

  const asScalar = scalarPattern.exec(text);
  if (asScalar !== null) {
    const value = canonicalDecimal(asScalar[1] as string);
    return value === null ? null : scalar(value);
  }

  const asInterval = intervalPattern.exec(text);
  if (asInterval !== null) {
    return parseInterval(
      asInterval[2] as string,
      asInterval[3] as string,
      asInterval[1] === "[",
      asInterval[4] === "]",
    );
  }

  const asSet = setPattern.exec(text);
  if (asSet !== null) return parseSet(asSet[1] as string);

  return null;
}

/**
 * Parses a rag lexeme — one name plus at most one modifier. Comma-separated
 * siblings and parenthesized meta-trees are graph edges, not lexeme syntax, so
 * they are not accepted here.
 *
 * Numerals canonicalize (`-0` → `0`, trailing-zero trim) and sets normalize,
 * but the written kind is preserved, with the two documented sugars: a bare
 * integer and a closed singleton interval parse straight to a `ScalarModifier`.
 */
export function parseRagLexeme(value: string, version: RenownGrammarVersion = "renown/1.0"): ParsedRagLexeme | null {
  const nameEnd = ragNamePrefixEnd(value, version);
  if (nameEnd === null) return null;

  const name = value.slice(0, nameEnd);
  const modifierText = value.slice(nameEnd);
  if (modifierText.length === 0) {
    return { name: name as RagName, modifier: null };
  }

  const modifier = parseModifier(modifierText);
  if (modifier === null) return null;
  return { name: name as RagName, modifier };
}

// ─── ArkType boundary validators (renown-types-1.0 §4) ───────────────────────

export const sequenceId: Type<SequenceId> = type("string").as<SequenceId>();

export const ragId: Type<RagId> = type("string").as<RagId>();

export const ragName: Type<RagName> = type("string")
  .narrow(
    (value, ctx) =>
      ragNamePattern.test(value) ||
      ctx.reject({ expected: "a lowercase Renown rag name", actual: value }),
  )
  .as<RagName>();

/** Version-aware boundary used by 1.1 registries and authoring tools. */
export function ragNameForVersion(value: string, version: RenownGrammarVersion): RagName | null {
  return isRagNameForVersion(value, version) ? value as RagName : null;
}

/**
 * The enforcement boundary that keeps an unvalidated string from acquiring the
 * `RagLexeme` brand: it narrows through `parseRagLexeme`, so semantic
 * rejections (reversed and empty denotations) fail here too.
 */
export const ragLexeme: Type<RagLexeme> = type("string")
  .narrow(
    (value, ctx) =>
      parseRagLexeme(value) !== null ||
      ctx.reject({
        expected: "a Renown rag name with an optional valid modifier",
        actual: value,
      }),
  )
  .as<RagLexeme>();

export const sequence: Type<Sequence> = type([
  sequenceId.or(type("null")),
  "string",
  ragId.array(),
]).as<Sequence>();

export const rag: Type<Rag> = type([
  sequenceId,
  ragLexeme,
  ragId.array(),
]).as<Rag>();
