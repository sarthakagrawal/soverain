/**
 * `@soverain/renown-index` — three query kinds × three selectors.
 *
 * Contract: specs/contracts/m2-interfaces.rn §2.4 (the selector grammar, the
 * eight semantics pins, RX004/RX005) and §2.6.3 (the float mirrors are
 * *candidate-only*; every candidate is exact-rechecked). Normative:
 * renown-spec-1.0.md §6.1–§6.7 — written search, scope search, inspection, the
 * exact/overlap/dimension selectors, and the §6.7 worked example; §9.8 — a
 * failed document has no query semantics. CONFLICTS.md #2 (canonical decimal
 * strings decide, floats only propose), #3 (exact mode is registry-blind,
 * overlap and dimension modes are registry-aware), #5 (`overlap` is the
 * normative name).
 *
 * Four properties shape everything below:
 *
 * 1. **Nothing here re-derives an identity or a canonical form.** Node ids and
 *    `exact_key`s were written by the indexer from renown-core outputs (§2.6.1–.2)
 *    and are compared as stored; a stored lexeme is re-read with renown-core's
 *    `parseRagLexeme` rather than re-lexed here.
 * 2. **Floats never decide.** The `idx_ivl`/`idx_setv` probes below produce a
 *    *candidate set*; the verdict is always `compareDecimal` over the canonical
 *    decimal strings with each bound's openness honored.
 * 3. **Exact mode never opens the registry.** Only overlap and dimension
 *    selectors read `dimensions`/`declarations` — and they read the environment
 *    the corpus was *indexed under*, which is what the indexer stored.
 * 4. **Failed documents answer nothing.** They contribute no occurrence rows at
 *    all, and every query joins `documents` on `status = 'ok'` anyway, so the
 *    exclusion holds even if a row ever outlived its document.
 *
 * The only IO is `realpathSync` on the corpus root (to reach the identity the
 * indexer recorded) plus the database reads themselves.
 */
import { realpathSync } from "node:fs";
import {
  BASE_FAMILY_ALGORITHM,
  baseAsciiV1,
  canonicalizeModifier,
  compareDecimal,
  exactKey,
  parseRagLexeme,
  type BaseFamilyKey,
  type CanonicalDecimal,
  type Modifier,
  type RagName,
  type RenownGrammarVersion,
} from "@soverain/renown-core";
import type { SqliteDatabase, SqliteRow, SqliteValue } from "@soverain/soverain-sqlite";

import type { RxIssue } from "./errors.js";
import type { IndexHandle } from "./schema.js";

// ─── §2.4 surface ────────────────────────────────────────────────────────────

export type SelectorMode = "exact" | "overlap";

export interface NameSelector {
  readonly kind: "name";
  readonly name: RagName;
  readonly modifier: Modifier | null;
  readonly mode: SelectorMode;
}

export interface DimensionSelector {
  readonly kind: "dimension";
  readonly dimension: string;
  readonly denotation: Modifier;
}

export type Selector = NameSelector | DimensionSelector;

export type SelectorOutcome =
  | { readonly ok: true; readonly selector: Selector }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

export interface SpanOut {
  readonly path: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly startLine: number;
  readonly endLine: number;
}

export interface OccurrenceHit {
  readonly ragId: string;
  readonly name: string;
  readonly lexeme: string;
  readonly span: SpanOut;
}

/** Dimension selectors only (§6.6: "tooling must report that coverage"). */
export interface Coverage {
  readonly declaredNames: readonly string[];
  readonly undeclaredNamesSeen: readonly string[];
}

export interface WrittenMatch {
  readonly sequenceId: string;
  readonly span: SpanOut;
  readonly occurrences: readonly OccurrenceHit[];
}

export interface ScopeContribution {
  readonly occurrence: OccurrenceHit;
  /** The sequence the occurrence was written on. */
  readonly source: string;
}

export interface ScopeMatch {
  readonly sequenceId: string;
  readonly span: SpanOut;
  readonly contributions: readonly ScopeContribution[];
}

export interface RagTreeOut {
  readonly occurrence: OccurrenceHit;
  readonly children: readonly RagTreeOut[];
}

export interface QueryOptions {
  /** Document-path prefix filter. */
  readonly under?: string;
  /** {<Explicit-input corpora use the exact registered identity without filesystem resolution. Omission preserves the existing realpath contract. This is a query-address option, not an authorization grant. ^contract ^document-input-index>} */
  readonly corpusIdentity?: "explicit";
}

export type QueryOutcome<T> =
  | { readonly ok: true; readonly matches: readonly T[]; readonly coverage: Coverage | null }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

/** Additive Renown 1.1 family-query surface; legacy query envelopes are unchanged. */
export interface FamilyOccurrenceHit {
  readonly ragId: string;
  readonly exactName: RagName;
  readonly exactLexeme: string;
  readonly modifier: Modifier | null;
  readonly baseFamily: BaseFamilyKey;
  readonly familyAlgorithm: typeof BASE_FAMILY_ALGORITHM;
  readonly targetId: string;
  readonly targetKind: "sequence" | "rag";
  readonly order: number;
  readonly span: SpanOut;
  readonly grammarVersion: RenownGrammarVersion;
  readonly provenance: {
    readonly corpusRoot: string;
    readonly documentPath: string;
    readonly occurrenceId: string;
  };
}

export interface FamilyQueryEnvelope {
  readonly schema: "renown-family-query/1";
  readonly baseFamily: BaseFamilyKey;
  readonly familyAlgorithm: typeof BASE_FAMILY_ALGORITHM;
  readonly occurrences: readonly FamilyOccurrenceHit[];
}

export type FamilyQueryOutcome =
  | { readonly ok: true; readonly family: FamilyQueryEnvelope }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

function issue(code: RxIssue["code"], path: string, message: string): RxIssue {
  return { code, path, message };
}

// ─── §2.4 parseSelector ──────────────────────────────────────────────────────

/**
 * The `^` that marks a rag in a document is optional in a selector — a caller
 * who pasted `^deadpan` out of a file and a caller who typed `deadpan` are
 * asking the same question. Everything after it is renown-core's problem: the
 * lexeme grammar lives in exactly one place (§6 note 2), so a name with a bad
 * shape and a modifier with a reversed or empty denotation both fail there and
 * surface here as the one code §4.2 gives an invalid selector, RX004.
 *
 * `mode` defaults to `"exact"` (§6.4: "Exact is the default"). Dimension
 * selectors are not spellable as a lexeme — they name a registry dimension, not
 * a tag — so they are constructed by the caller, never parsed here.
 */
export function parseSelector(
  lexeme: string,
  options?: { readonly mode?: SelectorMode },
): SelectorOutcome {
  const body = lexeme.startsWith("^") ? lexeme.slice(1) : lexeme;
  const parsed = parseRagLexeme(body, "renown/1.1");
  if (parsed === null) {
    return {
      ok: false,
      errors: [issue("RX004", lexeme, `\`${lexeme}\` is not a rag name with an optional modifier`)],
    };
  }
  return {
    ok: true,
    selector: {
      kind: "name",
      name: parsed.name,
      modifier: parsed.modifier,
      mode: options?.mode ?? "exact",
    },
  };
}

// ─── Denotations (§6.5) ──────────────────────────────────────────────────────

/**
 * A denotation is a union of intervals over the canonical decimals: a scalar is
 * the closed singleton `[v,v]`, an interval is itself, and a set is one closed
 * singleton per member. An *empty* union denotes nothing and therefore overlaps
 * nothing — which is how "an absent modifier denotes the empty set" and how an
 * integer restriction that admits no integer both come out right without a
 * special case.
 */
interface Piece {
  readonly lo: CanonicalDecimal;
  readonly hi: CanonicalDecimal;
  readonly loClosed: boolean;
  readonly hiClosed: boolean;
}

function piecesOf(modifier: Modifier): readonly Piece[] {
  switch (modifier.kind) {
    case "scalar":
      return [{ lo: modifier.value, hi: modifier.value, loClosed: true, hiClosed: true }];

    case "interval":
      return [
        {
          lo: modifier.lower,
          hi: modifier.upper,
          loClosed: modifier.lowerClosed,
          hiClosed: modifier.upperClosed,
        },
      ];

    case "set":
      return modifier.values.map((value) => ({
        lo: value,
        hi: value,
        loClosed: true,
        hiClosed: true,
      }));
  }
}

// ─── Integer restriction (§6.5: "intervals first intersect the integers") ────

const decimal = (value: string): CanonicalDecimal => value as CanonicalDecimal;

/** Canonical decimals carry a fraction iff they spell one (trailing zeros trim). */
function isIntegral(value: CanonicalDecimal): boolean {
  return !value.includes(".");
}

/** `199` → `200`. Digit-string arithmetic: canonical decimals are unbounded. */
function addOne(digits: string): string {
  const out = digits.split("");
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const digit = Number(out[i]);
    if (digit < 9) {
      out[i] = String(digit + 1);
      return out.join("");
    }
    out[i] = "0";
  }
  return `1${out.join("")}`;
}

/** `200` → `199`; never called on `0`, whose predecessor changes sign. */
function subOne(digits: string): string {
  const out = digits.split("");
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const digit = Number(out[i]);
    if (digit > 0) {
      out[i] = String(digit - 1);
      break;
    }
    out[i] = "9";
  }
  const trimmed = out.join("").replace(/^0+(?=\d)/, "");
  return trimmed;
}

/** The integer part, truncated toward zero, with `-0` normalized to `0`. */
function truncated(value: CanonicalDecimal): string {
  const whole = value.slice(0, value.indexOf("."));
  return whole === "-0" ? "0" : whole;
}

function increment(value: CanonicalDecimal): CanonicalDecimal {
  if (!value.startsWith("-")) return decimal(addOne(value));
  const magnitude = subOne(value.slice(1));
  return decimal(magnitude === "0" ? "0" : `-${magnitude}`);
}

function decrement(value: CanonicalDecimal): CanonicalDecimal {
  if (value.startsWith("-")) return decimal(`-${addOne(value.slice(1))}`);
  if (value === "0") return decimal("-1");
  return decimal(subOne(value));
}

/**
 * The integers a piece admits, as a closed integer interval — `null` when it
 * admits none. Truncation toward zero is `ceil` on the negative side and
 * `floor` on the positive side, which is why each bound branches on its sign
 * rather than on a shared rounding helper.
 */
function integersIn(piece: Piece): Piece | null {
  const lo = isIntegral(piece.lo)
    ? piece.loClosed
      ? piece.lo
      : increment(piece.lo)
    : piece.lo.startsWith("-")
      ? decimal(truncated(piece.lo))
      : increment(decimal(truncated(piece.lo)));
  const hi = isIntegral(piece.hi)
    ? piece.hiClosed
      ? piece.hi
      : decrement(piece.hi)
    : piece.hi.startsWith("-")
      ? decrement(decimal(truncated(piece.hi)))
      : decimal(truncated(piece.hi));

  if (compareDecimal(lo, hi) > 0) return null;
  return { lo, hi, loClosed: true, hiClosed: true };
}

function restrict(pieces: readonly Piece[], integersOnly: boolean): readonly Piece[] {
  if (!integersOnly) return pieces;
  const kept: Piece[] = [];
  for (const piece of pieces) {
    const integers = integersIn(piece);
    if (integers !== null) kept.push(integers);
  }
  return kept;
}

/**
 * Nonempty intersection, decided exactly (§2.6.3, CONFLICTS #2). The meet of
 * the lower bounds and the join of the upper bounds carry their own closedness,
 * so two pieces that touch at a single value overlap only when *both* close
 * there — which is what makes `wink(0,1)` miss `wink1`.
 */
function intersects(a: Piece, b: Piece): boolean {
  const lowOrder = compareDecimal(a.lo, b.lo);
  const low = lowOrder >= 0 ? a.lo : b.lo;
  const lowClosed =
    lowOrder === 0 ? a.loClosed && b.loClosed : lowOrder > 0 ? a.loClosed : b.loClosed;

  const highOrder = compareDecimal(a.hi, b.hi);
  const high = highOrder <= 0 ? a.hi : b.hi;
  const highClosed =
    highOrder === 0 ? a.hiClosed && b.hiClosed : highOrder < 0 ? a.hiClosed : b.hiClosed;

  const order = compareDecimal(low, high);
  if (order < 0) return true;
  return order === 0 && lowClosed && highClosed;
}

function overlaps(query: readonly Piece[], written: readonly Piece[]): boolean {
  for (const q of query) {
    for (const w of written) {
      if (intersects(q, w)) return true;
    }
  }
  return false;
}

// ─── §2.6.3 the candidate probe ──────────────────────────────────────────────

/**
 * §2.6.3 verbatim, and deliberately duplicated from the indexer rather than
 * shared: the widening a query performs must be the *same* widening the rows
 * were stored with, and pinning it in both places is how a future edit to one
 * side becomes a visible divergence instead of a silent miss. The mirrors are
 * candidate-only — `floatLo(v) < v < floatHi(v)` exactly — so a non-strict
 * comparison over them can never exclude a row the exact recheck would accept.
 */
function floatLo(value: number): number {
  return value === 0 ? -Number.MIN_VALUE : value - Math.abs(value) * Number.EPSILON * 4;
}

function floatHi(value: number): number {
  return value === 0 ? Number.MIN_VALUE : value + Math.abs(value) * Number.EPSILON * 4;
}

// ─── Row access ──────────────────────────────────────────────────────────────

function text(row: SqliteRow, column: string): string {
  return String(row[column]);
}

function integer(row: SqliteRow, column: string): number {
  return Number(row[column]);
}

interface OccurrenceRow {
  readonly ragId: string;
  readonly path: string;
  readonly targetId: string;
  readonly targetKind: "sequence" | "rag";
  readonly level0Id: string;
  readonly name: string;
  readonly lexeme: string;
  readonly bare: boolean;
  readonly startByte: number;
  readonly endByte: number;
  readonly seq: number;
}

const OCCURRENCE_COLUMNS =
  "o.rag_id, o.document_path, o.target_id, o.target_kind, o.level0_id, o.name, o.lexeme, o.modifier_kind, o.start_byte, o.end_byte, o.seq";

/** Every occurrence read joins `documents` on `status = 'ok'` — §9.8, pin 5. */
const OCCURRENCE_FROM =
  "FROM occurrences o JOIN documents d ON d.corpus_id = o.corpus_id AND d.path = o.document_path AND d.status = 'ok'";

function occurrenceRow(row: SqliteRow): OccurrenceRow {
  return {
    ragId: text(row, "rag_id"),
    path: text(row, "document_path"),
    targetId: text(row, "target_id"),
    targetKind: text(row, "target_kind") === "rag" ? "rag" : "sequence",
    level0Id: text(row, "level0_id"),
    name: text(row, "name"),
    lexeme: text(row, "lexeme"),
    bare: row["modifier_kind"] === null,
    startByte: integer(row, "start_byte"),
    endByte: integer(row, "end_byte"),
    seq: integer(row, "seq"),
  };
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Pin 7, everywhere: `(path asc, startByte asc)`. */
function byPosition(
  a: { readonly path: string; readonly startByte: number },
  b: { readonly path: string; readonly startByte: number },
): number {
  return compareText(a.path, b.path) || a.startByte - b.startByte;
}

// ─── The query context ───────────────────────────────────────────────────────

interface DimensionRecord {
  readonly scale: string;
  readonly integersOnly: boolean;
}

interface Context {
  readonly db: SqliteDatabase;
  readonly corpusId: number;
  readonly corpusRoot: string;
  readonly under: string | null;
  /** Tag name → dimension, as the corpus was indexed (§2.3's stored environment). */
  readonly declarations: ReadonlyMap<string, string>;
  readonly dimensions: ReadonlyMap<string, DimensionRecord>;
}

type ContextOutcome =
  | { readonly ok: true; readonly context: Context }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

/**
 * A corpus is identified by the realpath the indexer walked, so a caller may
 * name it however their shell did. A root that does not resolve, or that
 * resolves to a directory this index has never seen, is RX003 (§4.2): the
 * honest answer to "what is written here?" for an unindexed corpus is not
 * "nothing".
 */
function openContext(
  handle: IndexHandle,
  corpusRoot: string,
  options: QueryOptions | undefined,
): ContextOutcome {
  let root: string;
  try {
    root = options?.corpusIdentity === "explicit" ? corpusRoot : realpathSync(corpusRoot);
  } catch (thrown) {
    return {
      ok: false,
      errors: [
        issue("RX003", corpusRoot, `corpus root is not resolvable: ${(thrown as Error).message}`),
      ],
    };
  }

  const db = handle.db;
  const found = db
    .prepare("SELECT corpus_id, family_algorithm FROM corpora WHERE root = ?")
    .get(root);
  if (found === undefined) {
    return { ok: false, errors: [issue("RX003", root, "corpus root is not indexed")] };
  }
  if (found["family_algorithm"] !== BASE_FAMILY_ALGORITHM) {
    return {
      ok: false,
      errors: [
        issue(
          "RX002",
          root,
          `index family algorithm ${String(found["family_algorithm"])} is unsupported (expected ${BASE_FAMILY_ALGORITHM})`,
        ),
      ],
    };
  }
  const corpusId = Number(found["corpus_id"]);

  const declarations = new Map<string, string>();
  for (const row of db
    .prepare("SELECT tag_name, dimension FROM declarations WHERE corpus_id = ?")
    .all(corpusId)) {
    declarations.set(text(row, "tag_name"), text(row, "dimension"));
  }

  const dimensions = new Map<string, DimensionRecord>();
  for (const row of db
    .prepare("SELECT name, scale, integers_only FROM dimensions WHERE corpus_id = ?")
    .all(corpusId)) {
    dimensions.set(text(row, "name"), {
      scale: text(row, "scale"),
      integersOnly: integer(row, "integers_only") !== 0,
    });
  }

  const under = options?.under;
  return {
    ok: true,
    context: {
      db,
      corpusId,
      corpusRoot: root,
      under: under === undefined || under === "" ? null : under,
      declarations,
      dimensions,
    },
  };
}

/** `options.under` is a plain document-path prefix, applied in SQL. */
function underClause(context: Context): { readonly sql: string; readonly params: SqliteValue[] } {
  if (context.under === null) return { sql: "", params: [] };
  return {
    sql: " AND substr(o.document_path, 1, ?) = ?",
    params: [context.under.length, context.under],
  };
}

// ─── The plan a selector compiles to ─────────────────────────────────────────

/**
 * `names === null` means "no name restriction"; `exact` short-circuits the whole
 * denotation machinery (§6.4 is `exact_key` equality and nothing else);
 * `denotation === null` means "any modifier, bare included", which is what a
 * modifier-free exact selector asks for.
 */
interface Plan {
  readonly names: readonly string[] | null;
  readonly exact: string | null;
  readonly denotation: readonly Piece[] | null;
  readonly integersOnly: boolean;
  readonly candidates: ReadonlySet<string> | null;
  readonly coverage: Coverage | null;
}

type PlanOutcome =
  | { readonly ok: true; readonly plan: Plan }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

/** The rag ids whose stored mirrors could possibly meet the query (§2.6.3). */
function candidatesFor(
  context: Context,
  names: readonly string[] | null,
  pieces: readonly Piece[],
): ReadonlySet<string> {
  const ids = new Set<string>();
  const first = pieces[0];
  if (first === undefined) return ids;

  let lo = first.lo;
  let hi = first.hi;
  for (const piece of pieces) {
    if (compareDecimal(piece.lo, lo) < 0) lo = piece.lo;
    if (compareDecimal(piece.hi, hi) > 0) hi = piece.hi;
  }
  const queryLo = floatLo(Number(lo));
  const queryHi = floatHi(Number(hi));

  const restriction = names === null ? "" : ` AND name IN (${names.map(() => "?").join(",")})`;
  const nameParams: SqliteValue[] = names === null ? [] : [...names];

  // `idx_ivl`: scalars are stored as the closed `[v,v]` row, so one probe
  // answers for scalars and ranges alike.
  for (const row of context.db
    .prepare(
      `SELECT rag_id FROM modifier_intervals WHERE corpus_id = ?${restriction} AND lo_f <= ? AND hi_f >= ?`,
    )
    .all(context.corpusId, ...nameParams, queryHi, queryLo)) {
    ids.add(text(row, "rag_id"));
  }
  // `idx_setv`: set postings are joined explicitly (§6.5) — a set is not an
  // interval, and its members are indexed one by one.
  for (const row of context.db
    .prepare(
      `SELECT rag_id FROM modifier_set_values WHERE corpus_id = ?${restriction} AND value_f >= ? AND value_f <= ?`,
    )
    .all(context.corpusId, ...nameParams, queryLo, queryHi)) {
    ids.add(text(row, "rag_id"));
  }
  return ids;
}

/**
 * §6.6's coverage report. `declaredNames` are the tags bound to the dimension;
 * `undeclaredNamesSeen` are the names the corpus actually writes that no layer
 * declares — the measure of how incomplete the answer is. Both sorted (pin 6).
 */
function coverageFor(context: Context, dimension: string): Coverage {
  const declaredNames: string[] = [];
  for (const [tag, named] of context.declarations) {
    if (named === dimension) declaredNames.push(tag);
  }

  const filter = underClause(context);
  const undeclaredNamesSeen: string[] = [];
  for (const row of context.db
    .prepare(`SELECT DISTINCT o.name ${OCCURRENCE_FROM} WHERE o.corpus_id = ?${filter.sql}`)
    .all(context.corpusId, ...filter.params)) {
    const name = text(row, "name");
    if (!context.declarations.has(name)) undeclaredNamesSeen.push(name);
  }

  return {
    declaredNames: declaredNames.sort(compareText),
    undeclaredNamesSeen: undeclaredNamesSeen.sort(compareText),
  };
}

/**
 * Compiles a selector against the stored environment.
 *
 * Pin 8 fires here rather than at match time: an interval on a
 * `nominal-numeric` dimension is not a query that finds nothing, it is a query
 * that has no meaning — §6.5 rejects it "rather than pretending codes have
 * order" — so it is RX004 whether or not the corpus holds such a code.
 */
function planFor(context: Context, selector: Selector): PlanOutcome {
  if (selector.kind === "dimension") {
    const record = context.dimensions.get(selector.dimension);
    const denotation = canonicalizeModifier(selector.denotation);
    if (record !== undefined && record.scale === "nominal-numeric" && denotation.kind === "interval") {
      return {
        ok: false,
        errors: [
          issue(
            "RX004",
            selector.dimension,
            `an interval selector is meaningless on the nominal-numeric dimension \`${selector.dimension}\``,
          ),
        ],
      };
    }

    const coverage = coverageFor(context, selector.dimension);
    const integersOnly = record?.integersOnly ?? false;
    const pieces = restrict(piecesOf(denotation), integersOnly);
    return {
      ok: true,
      plan: {
        names: coverage.declaredNames,
        exact: null,
        denotation: pieces,
        integersOnly,
        candidates: candidatesFor(context, coverage.declaredNames, pieces),
        coverage,
      },
    };
  }

  const names = [selector.name as string];

  // §6.4, CONFLICTS #3: registry-blind. The declaration environment is not
  // consulted at all on this path, not even to reject.
  if (selector.mode === "exact") {
    return {
      ok: true,
      plan: {
        names,
        exact: selector.modifier === null ? null : exactKey(selector.name, selector.modifier),
        denotation: null,
        integersOnly: false,
        candidates: null,
        coverage: null,
      },
    };
  }

  // §6.5 overlap: registry-aware, because `integersOnly` and the
  // nominal-numeric rejection both live in the declaration.
  const dimension = context.declarations.get(selector.name as string);
  const record = dimension === undefined ? undefined : context.dimensions.get(dimension);
  const denotation = selector.modifier === null ? null : canonicalizeModifier(selector.modifier);
  if (
    record !== undefined &&
    record.scale === "nominal-numeric" &&
    denotation !== null &&
    denotation.kind === "interval"
  ) {
    return {
      ok: false,
      errors: [
        issue(
          "RX004",
          selector.name as string,
          `an interval selector is meaningless on the nominal-numeric dimension \`${dimension ?? ""}\``,
        ),
      ],
    };
  }

  const integersOnly = record?.integersOnly ?? false;
  // "An absent modifier denotes the empty set" (§6.5) — an overlap query with
  // no modifier matches nothing, which the empty union says directly.
  const pieces = denotation === null ? [] : restrict(piecesOf(denotation), integersOnly);
  return {
    ok: true,
    plan: {
      names,
      exact: null,
      denotation: pieces,
      integersOnly,
      candidates: candidatesFor(context, names, pieces),
      coverage: null,
    },
  };
}

/**
 * The exact recheck (§2.6.3). A candidate has only proved that its *float*
 * mirror could meet the query; the verdict re-reads the stored lexeme through
 * renown-core and decides on canonical decimals.
 */
function satisfies(plan: Plan, row: OccurrenceRow): boolean {
  if (plan.denotation === null) return true;
  // §6.5: "No overlap query matches an unmodified occurrence."
  if (row.bare) return false;
  if (plan.candidates !== null && !plan.candidates.has(row.ragId)) return false;

  const parsed = parseRagLexeme(row.lexeme, "renown/1.1");
  if (parsed === null || parsed.modifier === null) return false;
  const written = restrict(piecesOf(canonicalizeModifier(parsed.modifier)), plan.integersOnly);
  return overlaps(plan.denotation, written);
}

/** The occurrence rows a plan selects, at one target kind, in written order. */
function selectOccurrences(
  context: Context,
  plan: Plan,
  targetKind: "sequence" | "rag",
): readonly OccurrenceRow[] {
  if (plan.names !== null && plan.names.length === 0) return [];

  const params: SqliteValue[] = [context.corpusId, targetKind];
  let sql = `SELECT ${OCCURRENCE_COLUMNS} ${OCCURRENCE_FROM} WHERE o.corpus_id = ? AND o.target_kind = ?`;

  if (plan.names !== null) {
    sql += ` AND o.name IN (${plan.names.map(() => "?").join(",")})`;
    params.push(...plan.names);
  }
  if (plan.exact !== null) {
    sql += " AND o.exact_key = ?";
    params.push(plan.exact);
  }
  const filter = underClause(context);
  sql += filter.sql;
  params.push(...filter.params);
  sql += " ORDER BY o.document_path, o.seq";

  return context.db
    .prepare(sql)
    .all(...params)
    .map(occurrenceRow)
    .filter((row) => satisfies(plan, row));
}

// ─── Spans ───────────────────────────────────────────────────────────────────

interface Anchors {
  readonly bytes: readonly number[];
  readonly lines: readonly number[];
}

/**
 * Occurrence rows carry byte offsets but no line numbers (§2.1) — the schema
 * stores lines only for sequences. Every sequence row therefore contributes two
 * exact `(byte, line)` anchors, and an occurrence's line is read off the last
 * anchor at or before it. A rag lexeme cannot contain a newline and always lies
 * inside a sequence, so this is the occurrence's real line whenever the sequence
 * it sits in opens on that line — and a monotone lower bound otherwise.
 */
function anchorsFor(context: Context, path: string, cache: Map<string, Anchors>): Anchors {
  const cached = cache.get(path);
  if (cached !== undefined) return cached;

  const points: { byte: number; line: number }[] = [];
  for (const row of context.db
    .prepare(
      "SELECT start_byte, end_byte, start_line, end_line FROM sequences WHERE corpus_id = ? AND document_path = ? AND start_byte IS NOT NULL",
    )
    .all(context.corpusId, path)) {
    points.push({ byte: integer(row, "start_byte"), line: integer(row, "start_line") });
    points.push({ byte: integer(row, "end_byte"), line: integer(row, "end_line") });
  }
  points.sort((a, b) => a.byte - b.byte || a.line - b.line);

  const anchors: Anchors = {
    bytes: points.map((point) => point.byte),
    lines: points.map((point) => point.line),
  };
  cache.set(path, anchors);
  return anchors;
}

function lineAt(anchors: Anchors, byte: number): number {
  let line = 1;
  for (let i = 0; i < anchors.bytes.length; i += 1) {
    const at = anchors.bytes[i];
    if (at === undefined || at > byte) break;
    line = anchors.lines[i] ?? line;
  }
  return line;
}

/** The whole read side of a query, threaded so nothing is loaded twice. */
interface Spans {
  occurrence(row: OccurrenceRow): SpanOut;
  sequence(sequenceId: string): SpanOut | null;
}

function spansFor(context: Context): Spans {
  const anchorCache = new Map<string, Anchors>();
  const sequenceCache = new Map<string, SpanOut | null>();
  const statement = context.db.prepare(
    "SELECT document_path, start_byte, end_byte, start_line, end_line FROM sequences WHERE corpus_id = ? AND sequence_id = ?",
  );

  return {
    occurrence(row: OccurrenceRow): SpanOut {
      const anchors = anchorsFor(context, row.path, anchorCache);
      const line = lineAt(anchors, row.startByte);
      return {
        path: row.path,
        startByte: row.startByte,
        endByte: row.endByte,
        startLine: line,
        endLine: line,
      };
    },

    sequence(sequenceId: string): SpanOut | null {
      const cached = sequenceCache.get(sequenceId);
      if (cached !== undefined) return cached;

      const row = statement.get(context.corpusId, sequenceId);
      const span: SpanOut | null =
        row === undefined || row["start_byte"] === null
          ? null
          : {
              path: text(row, "document_path"),
              startByte: integer(row, "start_byte"),
              endByte: integer(row, "end_byte"),
              startLine: integer(row, "start_line"),
              endLine: integer(row, "end_line"),
            };
      sequenceCache.set(sequenceId, span);
      return span;
    },
  };
}

function hitFor(spans: Spans, row: OccurrenceRow): OccurrenceHit {
  return { ragId: row.ragId, name: row.name, lexeme: row.lexeme, span: spans.occurrence(row) };
}

// ─── Renown 1.1 family search ────────────────────────────────────────────────

/**
 * Retrieves the independently indexed base-family posting list. Exact names,
 * lexemes, identities, multiplicity, order, target, grammar, and provenance
 * are returned without conversion; only the lookup key is projected.
 */
export function queryFamily(
  handle: IndexHandle,
  corpusRoot: string,
  name: string,
  options?: QueryOptions,
): FamilyQueryOutcome {
  const parsed = parseRagLexeme(name.startsWith("^") ? name.slice(1) : name, "renown/1.1");
  if (parsed === null || parsed.modifier !== null) {
    return {
      ok: false,
      errors: [issue("RX004", name, "a family selector must be one Renown name without a modifier")],
    };
  }

  const opened = openContext(handle, corpusRoot, options);
  if (!opened.ok) return { ok: false, errors: opened.errors };
  const context = opened.context;
  const family = baseAsciiV1(parsed.name);
  const filter = underClause(context);
  const rows = context.db
    .prepare(
      `SELECT ${OCCURRENCE_COLUMNS}, o.base_family, o.family_algorithm, o.start_line AS family_start_line, o.end_line AS family_end_line, d.grammar_version ${OCCURRENCE_FROM} WHERE o.corpus_id = ? AND o.base_family = ? AND o.family_algorithm = ?${filter.sql} ORDER BY o.document_path, o.seq`,
    )
    .all(context.corpusId, family, BASE_FAMILY_ALGORITHM, ...filter.params);
  const spans = spansFor(context);
  const occurrences: FamilyOccurrenceHit[] = rows.map((stored) => {
    const row = occurrenceRow(stored);
    const grammarVersion = text(stored, "grammar_version") as RenownGrammarVersion;
    const lexeme = parseRagLexeme(row.lexeme, grammarVersion);
    const fallbackSpan = spans.occurrence(row);
    const startLine = stored["family_start_line"];
    const endLine = stored["family_end_line"];
    return {
      ragId: row.ragId,
      exactName: row.name as RagName,
      exactLexeme: row.lexeme,
      modifier: lexeme?.modifier === undefined || lexeme.modifier === null
        ? null
        : canonicalizeModifier(lexeme.modifier),
      baseFamily: text(stored, "base_family") as BaseFamilyKey,
      familyAlgorithm: BASE_FAMILY_ALGORITHM,
      targetId: row.targetId,
      targetKind: row.targetKind,
      order: row.seq,
      span:
        typeof startLine === "number" && typeof endLine === "number"
          ? { ...fallbackSpan, startLine, endLine }
          : fallbackSpan,
      grammarVersion,
      provenance: {
        corpusRoot: context.corpusRoot,
        documentPath: row.path,
        occurrenceId: row.ragId,
      },
    };
  });

  return {
    ok: true,
    family: {
      schema: "renown-family-query/1",
      baseFamily: family,
      familyAlgorithm: BASE_FAMILY_ALGORITHM,
      occurrences,
    },
  };
}

// ─── §2.4.1 written search (§6.1) ────────────────────────────────────────────

/**
 * Level-0 occurrences satisfying the selector, grouped by the sequence they were
 * written on. Inheritance is ignored, and repeats are preserved: two writings of
 * the same tag on one sequence are two entries, because §6.1 says a deliberate
 * repetition is data.
 *
 * Meta-tags never answer a written search — they are written on a rag, not on a
 * sequence — which is the whole of "scope `confidence` → no result" in §6.7.
 */
export function queryWritten(
  handle: IndexHandle,
  corpusRoot: string,
  selector: Selector,
  options?: QueryOptions,
): QueryOutcome<WrittenMatch> {
  const opened = openContext(handle, corpusRoot, options);
  if (!opened.ok) return { ok: false, errors: opened.errors };
  const context = opened.context;

  const planned = planFor(context, selector);
  if (!planned.ok) return { ok: false, errors: planned.errors };
  const plan = planned.plan;

  const spans = spansFor(context);
  const grouped = new Map<string, OccurrenceRow[]>();
  for (const row of selectOccurrences(context, plan, "sequence")) {
    const held = grouped.get(row.targetId);
    if (held === undefined) grouped.set(row.targetId, [row]);
    else held.push(row);
  }

  const matches: WrittenMatch[] = [];
  for (const [sequenceId, rows] of grouped) {
    const span = spans.sequence(sequenceId);
    if (span === null) continue;
    matches.push({
      sequenceId,
      span,
      occurrences: [...rows].sort((a, b) => a.seq - b.seq).map((row) => hitFor(spans, row)),
    });
  }

  matches.sort((a, b) => byPosition(a.span, b.span));
  return { ok: true, matches, coverage: plan.coverage };
}

// ─── §2.4.2 scope search (§6.2) ──────────────────────────────────────────────

/**
 * The maximal matching sequences, which pin 2 resolves to the distinct `top_id`s
 * of the matching occurrences: a virtual root never answers (I13), so the
 * maximal matching sequence containing any match is always the top-level one.
 * That is why §6.7's scope `deadpan` is S1 alone — S3 and S4 are inside it —
 * and why both of them still appear, as the contributions that produced it.
 */
export function queryScope(
  handle: IndexHandle,
  corpusRoot: string,
  selector: Selector,
  options?: QueryOptions,
): QueryOutcome<ScopeMatch> {
  const opened = openContext(handle, corpusRoot, options);
  if (!opened.ok) return { ok: false, errors: opened.errors };
  const context = opened.context;

  const planned = planFor(context, selector);
  if (!planned.ok) return { ok: false, errors: planned.errors };
  const plan = planned.plan;

  const topOf = context.db.prepare(
    "SELECT top_id FROM sequences WHERE corpus_id = ? AND sequence_id = ?",
  );
  const spans = spansFor(context);
  const grouped = new Map<string, OccurrenceRow[]>();

  for (const row of selectOccurrences(context, plan, "sequence")) {
    const found = topOf.get(context.corpusId, row.targetId);
    const top = found === undefined || found["top_id"] === null ? null : text(found, "top_id");
    if (top === null) continue;
    const held = grouped.get(top);
    if (held === undefined) grouped.set(top, [row]);
    else held.push(row);
  }

  const matches: ScopeMatch[] = [];
  for (const [sequenceId, rows] of grouped) {
    const span = spans.sequence(sequenceId);
    if (span === null) continue;
    matches.push({
      sequenceId,
      span,
      contributions: [...rows]
        .sort(byPosition)
        .map((row) => ({ occurrence: hitFor(spans, row), source: row.targetId })),
    });
  }

  matches.sort((a, b) => byPosition(a.span, b.span));
  return { ok: true, matches, coverage: plan.coverage };
}

// ─── §2.4.3 inspection (§6.3) ────────────────────────────────────────────────

/**
 * Forward inspection: the ordered meta-tree written *on* one occurrence. No
 * inheritance closure is applied — meta-tags stay on their rag (I8) — so this
 * reads the `target_kind='rag'` edges and nothing else.
 *
 * An unknown reference is RX005 (§4.2) rather than an empty result: "there is no
 * such occurrence" and "that occurrence carries no meta-tags" are different
 * answers, and collapsing them would make a typo look like a finding.
 */
export function inspectOccurrence(
  handle: IndexHandle,
  corpusRoot: string,
  ragId: string,
): QueryOutcome<RagTreeOut> {
  const opened = openContext(handle, corpusRoot, undefined);
  if (!opened.ok) return { ok: false, errors: opened.errors };
  const context = opened.context;

  const root = context.db
    .prepare(`SELECT ${OCCURRENCE_COLUMNS} ${OCCURRENCE_FROM} WHERE o.corpus_id = ? AND o.rag_id = ?`)
    .get(context.corpusId, ragId);
  if (root === undefined) {
    return { ok: false, errors: [issue("RX005", ragId, `no indexed occurrence \`${ragId}\``)] };
  }

  const childrenOf = context.db.prepare(
    `SELECT ${OCCURRENCE_COLUMNS} ${OCCURRENCE_FROM} WHERE o.corpus_id = ? AND o.target_id = ? AND o.target_kind = 'rag' ORDER BY o.seq`,
  );
  const spans = spansFor(context);
  const visiting = new Set<string>();

  const build = (row: OccurrenceRow): RagTreeOut => {
    // A rag inside its own meta-tree is impossible in a validated graph (GI9);
    // the guard keeps a corrupted row from spinning rather than reporting.
    if (visiting.has(row.ragId)) return { occurrence: hitFor(spans, row), children: [] };
    visiting.add(row.ragId);
    const children = childrenOf
      .all(context.corpusId, row.ragId)
      .map(occurrenceRow)
      .map(build);
    visiting.delete(row.ragId);
    return { occurrence: hitFor(spans, row), children };
  };

  return { ok: true, matches: [build(occurrenceRow(root))], coverage: null };
}

/**
 * Reverse inspection: the occurrences whose meta-tree contains a match. The
 * selector is applied to `target_kind='rag'` rows — meta-tags — and each hit
 * answers with its `level0_id`, the occurrence the meta-tree hangs from, paired
 * with the sequence that occurrence was written on.
 *
 * This is §6.7's last line: dimension `confidence` overlapping `[0,0.8]` finds
 * the meta-tag `confidence[0.7]` and reports S3's `deadpan`.
 */
export function inspectReverse(
  handle: IndexHandle,
  corpusRoot: string,
  selector: Selector,
  options?: QueryOptions,
): QueryOutcome<ScopeContribution> {
  const opened = openContext(handle, corpusRoot, options);
  if (!opened.ok) return { ok: false, errors: opened.errors };
  const context = opened.context;

  const planned = planFor(context, selector);
  if (!planned.ok) return { ok: false, errors: planned.errors };
  const plan = planned.plan;

  const level0Of = context.db.prepare(
    `SELECT ${OCCURRENCE_COLUMNS} ${OCCURRENCE_FROM} WHERE o.corpus_id = ? AND o.rag_id = ?`,
  );
  const spans = spansFor(context);
  const found: { readonly row: OccurrenceRow; readonly contribution: ScopeContribution }[] = [];

  for (const match of selectOccurrences(context, plan, "rag")) {
    const held = level0Of.get(context.corpusId, match.level0Id);
    if (held === undefined) continue;
    const level0 = occurrenceRow(held);
    found.push({
      row: level0,
      contribution: { occurrence: hitFor(spans, level0), source: level0.targetId },
    });
  }

  found.sort((a, b) => byPosition(a.row, b.row) || a.row.seq - b.row.seq);
  return { ok: true, matches: found.map((entry) => entry.contribution), coverage: plan.coverage };
}
