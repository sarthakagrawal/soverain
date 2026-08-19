/**
 * `@soverain/renown-algebra` — `src/eval.ts`: the planner (fragment
 * classification) and the posting-list evaluator.
 *
 * Contract: specs/contracts/r2-interfaces.md §1.3 (planner + evaluator pins),
 * §1.1 (leaves), §5 (RA003/RA005). Normative: renown-extensions-proposal.md
 * §4.2.1 (maximality last), §4.2.2 (fragment reported), §4.3 (posting-list
 * evaluation).
 *
 * Subtask 2's evaluator reads `handle.db` directly (soverain-sqlite
 * statements, positional `?` only) against the m2 §2.1 schema — the same
 * tables `@soverain/renown-index`'s `query.ts` reads, but composed here for
 * the algebra's own per-occurrence boolean semantics (§1.1: "boolean over one
 * occurrence"), which `queryWritten`/`queryScope` cannot express. The
 * candidate-probe-then-exact-recheck discipline (m2 §2.6.3) and the
 * `Piece`/`overlaps`/float-mirror machinery below are deliberately duplicated
 * from `query.ts` rather than shared — same reasoning `query.ts` itself gives
 * for duplicating from the indexer: the widening a query performs must stay
 * pinned in every place it is repeated, so a future edit to one becomes a
 * visible divergence instead of a silent miss.
 *
 * No parsing of `.rn` content anywhere in this package — the index is the
 * only source.
 */
import { realpathSync } from "node:fs";
import {
  canonicalizeModifier,
  compareDecimal,
  exactKey,
  parseRagLexeme,
  type CanonicalDecimal,
  type Modifier,
  type RagName,
} from "@soverain/renown-core";
import type { SqliteDatabase, SqliteRow, SqliteValue } from "@soverain/soverain-sqlite";
import type { IndexHandle, SpanOut, OccurrenceHit, Coverage } from "@soverain/renown-index";

import {
  astLeaves,
  RenownAlgebraError,
  type AlgebraAst,
  type AlgebraLeaf,
  type AlgebraPred,
  type AlgebraSetExpr,
  type RaIssue,
} from "./ast.js";

// ─── §1.3 pin 1 — planner classification (G7, reported, never weakened) ─────

export type Fragment = "monotone" | "terminal";

/**
 * `terminal` iff `difference` or `all` appears anywhere in the expression;
 * layer-1 `not` never affects this (it inspects only the one present
 * occurrence, decidable at close, so it is monotone-safe regardless of where
 * it sits in the predicate tree).
 */
function hasTerminalOp(expr: AlgebraSetExpr): boolean {
  switch (expr.op) {
    case "written":
    case "scope":
    case "carrier":
      return false;
    case "all":
      return true;
    case "union":
    case "intersect":
      return expr.args.some(hasTerminalOp);
    case "difference":
      return true;
  }
}

export function classifyFragment(ast: AlgebraAst): Fragment {
  return hasTerminalOp(ast.expr) ? "terminal" : "monotone";
}

// ─── §1.3 pins 2–6 — the evaluator's public surface ─────────────────────────

export interface AlgebraContribution {
  readonly leaf: number;
  readonly occurrence: OccurrenceHit;
  /** The sequence the contributing occurrence was written on. */
  readonly source: string;
}

export interface AlgebraMatch {
  readonly sequenceId: string;
  readonly span: SpanOut;
  readonly contributions: readonly AlgebraContribution[];
}

export interface AlgebraResult {
  readonly fragment: Fragment;
  readonly matches: readonly AlgebraMatch[];
  /** One entry per `dimension` leaf, keyed by dimension name. */
  readonly coverage: Readonly<Record<string, Coverage>>;
  readonly corpus: { readonly documents: number; readonly failed: number };
}

export type EvalOutcome =
  | { readonly ok: true; readonly result: AlgebraResult }
  | { readonly ok: false; readonly errors: readonly RaIssue[] };

// ─── the query context (declarations/dimensions, read once) ────────────────

interface DimensionRecord {
  readonly scale: string;
  readonly integersOnly: boolean;
}

interface Context {
  readonly db: SqliteDatabase;
  readonly corpusId: number;
  readonly under: string | null;
  readonly declarations: ReadonlyMap<string, string>;
  readonly dimensions: ReadonlyMap<string, DimensionRecord>;
}

function text(row: SqliteRow, column: string): string {
  return String(row[column]);
}

function integer(row: SqliteRow, column: string): number {
  return Number(row[column]);
}

/**
 * A bad `corpusRoot`/unindexed corpus is caller misuse (the test suite always
 * indexes before evaluating), not a hostile-input case the evaluator's
 * `EvalOutcome` vocabulary covers — so it throws, per the package's own
 * `RenownAlgebraError` convention, rather than returning `ok: false`.
 */
function openContext(
  handle: IndexHandle,
  corpusRoot: string,
  options: { readonly under?: string } | undefined,
): Context {
  let root: string;
  try {
    root = realpathSync(corpusRoot);
  } catch (thrown) {
    throw new RenownAlgebraError("RA005", `corpus root is not resolvable: ${(thrown as Error).message}`, {
      cause: thrown,
    });
  }

  const db = handle.db;
  const found = db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(root);
  if (found === undefined) {
    throw new RenownAlgebraError("RA005", `corpus root is not indexed: ${root}`);
  }
  const corpusId = integer(found, "corpus_id");

  const declarations = new Map<string, string>();
  for (const row of db.prepare("SELECT tag_name, dimension FROM declarations WHERE corpus_id = ?").all(corpusId)) {
    declarations.set(text(row, "tag_name"), text(row, "dimension"));
  }

  const dimensions = new Map<string, DimensionRecord>();
  for (const row of db
    .prepare("SELECT name, scale, integers_only FROM dimensions WHERE corpus_id = ?")
    .all(corpusId)) {
    dimensions.set(text(row, "name"), { scale: text(row, "scale"), integersOnly: integer(row, "integers_only") !== 0 });
  }

  const under = options?.under;
  return {
    db,
    corpusId,
    under: under === undefined || under === "" ? null : under,
    declarations,
    dimensions,
  };
}

function underClause(ctx: Context, column: string): { readonly sql: string; readonly params: SqliteValue[] } {
  if (ctx.under === null) return { sql: "", params: [] };
  return { sql: ` AND substr(${column}, 1, ?) = ?`, params: [ctx.under.length, ctx.under] };
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// ─── m2 §2.6.3, verbatim (Piece/pieces/restrict/overlaps/float mirrors) ─────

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
        { lo: modifier.lower, hi: modifier.upper, loClosed: modifier.lowerClosed, hiClosed: modifier.upperClosed },
      ];
    case "set":
      return modifier.values.map((value) => ({ lo: value, hi: value, loClosed: true, hiClosed: true }));
  }
}

const decimal = (value: string): CanonicalDecimal => value as CanonicalDecimal;

function isIntegral(value: CanonicalDecimal): boolean {
  return !value.includes(".");
}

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
  return out.join("").replace(/^0+(?=\d)/, "");
}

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

function intersects(a: Piece, b: Piece): boolean {
  const lowOrder = compareDecimal(a.lo, b.lo);
  const low = lowOrder >= 0 ? a.lo : b.lo;
  const lowClosed = lowOrder === 0 ? a.loClosed && b.loClosed : lowOrder > 0 ? a.loClosed : b.loClosed;

  const highOrder = compareDecimal(a.hi, b.hi);
  const high = highOrder <= 0 ? a.hi : b.hi;
  const highClosed = highOrder === 0 ? a.hiClosed && b.hiClosed : highOrder < 0 ? a.hiClosed : b.hiClosed;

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

function floatLo(value: number): number {
  return value === 0 ? -Number.MIN_VALUE : value - Math.abs(value) * Number.EPSILON * 4;
}

function floatHi(value: number): number {
  return value === 0 ? Number.MIN_VALUE : value + Math.abs(value) * Number.EPSILON * 4;
}

/** The rag ids whose stored mirrors could possibly meet the query (§2.6.3). */
function candidatesFor(ctx: Context, names: readonly string[], pieces: readonly Piece[]): ReadonlySet<string> {
  const ids = new Set<string>();
  const first = pieces[0];
  if (first === undefined || names.length === 0) return ids;

  let lo = first.lo;
  let hi = first.hi;
  for (const piece of pieces) {
    if (compareDecimal(piece.lo, lo) < 0) lo = piece.lo;
    if (compareDecimal(piece.hi, hi) > 0) hi = piece.hi;
  }
  const queryLo = floatLo(Number(lo));
  const queryHi = floatHi(Number(hi));
  const placeholders = names.map(() => "?").join(",");

  for (const row of ctx.db
    .prepare(`SELECT rag_id FROM modifier_intervals WHERE corpus_id = ? AND name IN (${placeholders}) AND lo_f <= ? AND hi_f >= ?`)
    .all(ctx.corpusId, ...names, queryHi, queryLo)) {
    ids.add(text(row, "rag_id"));
  }
  for (const row of ctx.db
    .prepare(`SELECT rag_id FROM modifier_set_values WHERE corpus_id = ? AND name IN (${placeholders}) AND value_f >= ? AND value_f <= ?`)
    .all(ctx.corpusId, ...names, queryLo, queryHi)) {
    ids.add(text(row, "rag_id"));
  }
  return ids;
}

/** §6.6's coverage report, respecting `under` — dimension leaves only. */
function coverageFor(ctx: Context, dimension: string): Coverage {
  const declaredNames: string[] = [];
  for (const [tag, named] of ctx.declarations) if (named === dimension) declaredNames.push(tag);

  const filter = underClause(ctx, "o.document_path");
  const undeclaredNamesSeen: string[] = [];
  for (const row of ctx.db
    .prepare(
      `SELECT DISTINCT o.name FROM occurrences o JOIN documents d ON d.corpus_id = o.corpus_id AND d.path = o.document_path AND d.status = 'ok' WHERE o.corpus_id = ?${filter.sql}`,
    )
    .all(ctx.corpusId, ...filter.params)) {
    const name = text(row, "name");
    if (!ctx.declarations.has(name)) undeclaredNamesSeen.push(name);
  }

  return { declaredNames: declaredNames.sort(compareText), undeclaredNamesSeen: undeclaredNamesSeen.sort(compareText) };
}

// ─── §1.3 pin 2 — per-leaf plans (RA003 pre-check + candidate probes) ───────

interface ExactPlan {
  readonly kind: "exact";
  readonly name: string;
  readonly exactKeyFilter: string | null;
}

interface OverlapPlan {
  readonly kind: "overlap";
  readonly name: string;
  readonly pieces: readonly Piece[];
  readonly integersOnly: boolean;
  readonly candidates: ReadonlySet<string>;
}

interface DimensionPlan {
  readonly kind: "dimension";
  readonly names: readonly string[];
  readonly pieces: readonly Piece[];
  readonly integersOnly: boolean;
  readonly candidates: ReadonlySet<string>;
}

type LeafPlan = ExactPlan | OverlapPlan | DimensionPlan;

interface PlanResult {
  readonly plans: ReadonlyMap<number, LeafPlan>;
  readonly coverage: Readonly<Record<string, Coverage>>;
  readonly errors: readonly RaIssue[];
}

/**
 * §1.1: "an overlap/dimension leaf whose modifier is an interval on a
 * nominal-numeric dimension is RA003 at evaluation" — checked once per leaf
 * here, before any occurrence is ever tested, so a doomed query fails fast
 * and reports every offending leaf rather than the first.
 */
function planLeaves(ctx: Context, leaves: readonly AlgebraLeaf[]): PlanResult {
  const plans = new Map<number, LeafPlan>();
  const coverage: Record<string, Coverage> = {};
  const errors: RaIssue[] = [];

  for (const { index, pred } of leaves) {
    switch (pred.op) {
      case "exact": {
        const name = pred.name as RagName;
        plans.set(index, {
          kind: "exact",
          name: pred.name,
          exactKeyFilter: pred.modifier === null ? null : exactKey(name, pred.modifier),
        });
        break;
      }

      case "overlap": {
        const dimensionName = ctx.declarations.get(pred.name);
        const record = dimensionName === undefined ? undefined : ctx.dimensions.get(dimensionName);
        const canonical = canonicalizeModifier(pred.modifier);
        if (record !== undefined && record.scale === "nominal-numeric" && canonical.kind === "interval") {
          errors.push({
            code: "RA003",
            message: `an interval selector is meaningless on the nominal-numeric dimension \`${dimensionName}\``,
          });
          break;
        }
        const integersOnly = record?.integersOnly ?? false;
        const pieces = restrict(piecesOf(canonical), integersOnly);
        plans.set(index, {
          kind: "overlap",
          name: pred.name,
          pieces,
          integersOnly,
          candidates: candidatesFor(ctx, [pred.name], pieces),
        });
        break;
      }

      case "dimension": {
        const record = ctx.dimensions.get(pred.dimension);
        const canonical = canonicalizeModifier(pred.denotation);
        if (record !== undefined && record.scale === "nominal-numeric" && canonical.kind === "interval") {
          errors.push({
            code: "RA003",
            message: `an interval selector is meaningless on the nominal-numeric dimension \`${pred.dimension}\``,
          });
          break;
        }
        const cov = coverageFor(ctx, pred.dimension);
        coverage[pred.dimension] = cov;
        const restrictName = pred.name;
        const names = restrictName === null ? cov.declaredNames : cov.declaredNames.includes(restrictName) ? [restrictName] : [];
        const integersOnly = record?.integersOnly ?? false;
        const pieces = restrict(piecesOf(canonical), integersOnly);
        plans.set(index, {
          kind: "dimension",
          names,
          pieces,
          integersOnly,
          candidates: candidatesFor(ctx, names, pieces),
        });
        break;
      }

      // `astLeaves` only ever yields exact/overlap/dimension nodes (§1.1); the
      // remaining combinators are never selector-bearing leaves.
      default:
        break;
    }
  }

  return { plans, coverage, errors };
}

// ─── occurrence rows (the corpus's posting lists, read straight off the DDL) ─

interface OccRow {
  readonly ragId: string;
  readonly path: string;
  readonly targetId: string;
  readonly name: string;
  readonly lexeme: string;
  readonly exactKey: string;
  readonly bare: boolean;
  readonly startByte: number;
  readonly endByte: number;
  readonly seq: number;
}

const OCC_COLUMNS =
  "o.rag_id, o.document_path, o.target_id, o.name, o.lexeme, o.modifier_kind, o.exact_key, o.start_byte, o.end_byte, o.seq";
const OCC_FROM = "FROM occurrences o JOIN documents d ON d.corpus_id = o.corpus_id AND d.path = o.document_path AND d.status = 'ok'";

function toOccRow(row: SqliteRow): OccRow {
  return {
    ragId: text(row, "rag_id"),
    path: text(row, "document_path"),
    targetId: text(row, "target_id"),
    name: text(row, "name"),
    lexeme: text(row, "lexeme"),
    exactKey: text(row, "exact_key"),
    bare: row["modifier_kind"] === null,
    startByte: integer(row, "start_byte"),
    endByte: integer(row, "end_byte"),
    seq: integer(row, "seq"),
  };
}

/** Level-0 occurrences (`target_kind='sequence'`) — the `written`/`scope` universe. */
function fetchLevel0Occurrences(ctx: Context): readonly OccRow[] {
  const filter = underClause(ctx, "o.document_path");
  const sql = `SELECT ${OCC_COLUMNS} ${OCC_FROM} WHERE o.corpus_id = ? AND o.target_kind = 'sequence'${filter.sql} ORDER BY o.document_path, o.seq`;
  return ctx.db.prepare(sql).all(ctx.corpusId, ...filter.params).map(toOccRow);
}

/** The occurrences directly written on one meta-tree node (§1.1 `meta`, depth 1). */
function fetchRagChildren(ctx: Context, ragId: string): readonly OccRow[] {
  const sql = `SELECT ${OCC_COLUMNS} ${OCC_FROM} WHERE o.corpus_id = ? AND o.target_id = ? AND o.target_kind = 'rag' ORDER BY o.seq`;
  return ctx.db.prepare(sql).all(ctx.corpusId, ragId).map(toOccRow);
}

/** Every non-virtual sequence of an `ok` document (I13; `all()`, §1.3 pin 6). */
function fetchAllSequenceIds(ctx: Context): readonly string[] {
  const filter = underClause(ctx, "s.document_path");
  const sql = `SELECT s.sequence_id FROM sequences s JOIN documents d ON d.corpus_id = s.corpus_id AND d.path = s.document_path AND d.status = 'ok' WHERE s.corpus_id = ? AND s.virtual_kind IS NULL${filter.sql}`;
  return ctx.db.prepare(sql).all(ctx.corpusId, ...filter.params).map((row) => text(row, "sequence_id"));
}

function occurrenceMatchesLeaf(plan: LeafPlan, occ: OccRow): boolean {
  switch (plan.kind) {
    case "exact":
      return occ.name === plan.name && (plan.exactKeyFilter === null || occ.exactKey === plan.exactKeyFilter);
    case "overlap":
      if (occ.name !== plan.name || occ.bare || !plan.candidates.has(occ.ragId)) return false;
      return exactRecheck(plan.pieces, plan.integersOnly, occ);
    case "dimension":
      if (occ.bare || !plan.names.includes(occ.name) || !plan.candidates.has(occ.ragId)) return false;
      return exactRecheck(plan.pieces, plan.integersOnly, occ);
  }
}

/** The exact recheck (m2 §2.6.3): a candidate only proved its float mirror could match. */
function exactRecheck(queryPieces: readonly Piece[], integersOnly: boolean, occ: OccRow): boolean {
  const parsed = parseRagLexeme(occ.lexeme, "renown/1.1");
  if (parsed === null || parsed.modifier === null) return false;
  const written = restrict(piecesOf(canonicalizeModifier(parsed.modifier)), integersOnly);
  return overlaps(queryPieces, written);
}

// ─── spans (occurrence lines are derived from the sequence anchors, §2.1) ───

interface Anchors {
  readonly bytes: readonly number[];
  readonly lines: readonly number[];
}

function anchorsFor(ctx: Context, path: string, cache: Map<string, Anchors>): Anchors {
  const cached = cache.get(path);
  if (cached !== undefined) return cached;

  const points: { byte: number; line: number }[] = [];
  for (const row of ctx.db
    .prepare(
      "SELECT start_byte, end_byte, start_line, end_line FROM sequences WHERE corpus_id = ? AND document_path = ? AND start_byte IS NOT NULL",
    )
    .all(ctx.corpusId, path)) {
    points.push({ byte: integer(row, "start_byte"), line: integer(row, "start_line") });
    points.push({ byte: integer(row, "end_byte"), line: integer(row, "end_line") });
  }
  points.sort((a, b) => a.byte - b.byte || a.line - b.line);

  const anchors: Anchors = { bytes: points.map((p) => p.byte), lines: points.map((p) => p.line) };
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

interface Spans {
  occurrence(row: OccRow): SpanOut;
  sequence(sequenceId: string): SpanOut | null;
  parentOf(sequenceId: string): { readonly parentId: string | null; readonly virtual: boolean };
}

function spansFor(ctx: Context): Spans {
  const anchorCache = new Map<string, Anchors>();
  const sequenceCache = new Map<string, SpanOut | null>();
  const parentCache = new Map<string, { readonly parentId: string | null; readonly virtual: boolean }>();
  const sequenceStatement = ctx.db.prepare(
    "SELECT document_path, start_byte, end_byte, start_line, end_line FROM sequences WHERE corpus_id = ? AND sequence_id = ?",
  );
  const parentStatement = ctx.db.prepare(
    "SELECT parent_id, virtual_kind FROM sequences WHERE corpus_id = ? AND sequence_id = ?",
  );

  return {
    occurrence(row: OccRow): SpanOut {
      const anchors = anchorsFor(ctx, row.path, anchorCache);
      const line = lineAt(anchors, row.startByte);
      return { path: row.path, startByte: row.startByte, endByte: row.endByte, startLine: line, endLine: line };
    },

    sequence(sequenceId: string): SpanOut | null {
      const cached = sequenceCache.get(sequenceId);
      if (cached !== undefined) return cached;
      const row = sequenceStatement.get(ctx.corpusId, sequenceId);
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

    parentOf(sequenceId: string): { readonly parentId: string | null; readonly virtual: boolean } {
      const cached = parentCache.get(sequenceId);
      if (cached !== undefined) return cached;
      const row = parentStatement.get(ctx.corpusId, sequenceId);
      const info =
        row === undefined
          ? { parentId: null, virtual: false }
          : { parentId: row["parent_id"] === null ? null : text(row, "parent_id"), virtual: row["virtual_kind"] !== null };
      parentCache.set(sequenceId, info);
      return info;
    },
  };
}

function hitFor(spans: Spans, row: OccRow): OccurrenceHit {
  return { ragId: row.ragId, name: row.name, lexeme: row.lexeme, span: spans.occurrence(row) };
}

/** `sequenceId` itself, then its real ancestors up to (excluding) the virtual document root. */
function ancestorsInclusive(spans: Spans, sequenceId: string): readonly string[] {
  const chain: string[] = [sequenceId];
  let current = sequenceId;
  for (;;) {
    const info = spans.parentOf(current);
    if (info.parentId === null) break;
    const parentInfo = spans.parentOf(info.parentId);
    if (parentInfo.virtual) break;
    chain.push(info.parentId);
    current = info.parentId;
  }
  return chain;
}

// ─── §1.1 layer-1: predicates evaluated per occurrence ──────────────────────

interface LeafHit {
  readonly leaf: number;
  readonly occurrence: OccurrenceHit;
}

interface PredResult {
  readonly holds: boolean;
  readonly hits: readonly LeafHit[];
}

/**
 * Every recursive call goes through this wrapper, which is where "not-failures
 * / difference right sides contribute no provenance" (§1.3 pin 4) actually
 * lives: a node that does not hold contributes no hits, full stop — including
 * a `not` that succeeded (its argument's hits, already zeroed since the
 * argument failed, propagate nothing) and an `and`/`or` branch that failed.
 * Everything below only has to compute the natural boolean; this is the one
 * place that enforces "absence has no witnesses".
 */
function evalPred(
  pred: AlgebraPred,
  occ: OccRow,
  ctx: Context,
  plans: ReadonlyMap<number, LeafPlan>,
  leafIndexOf: ReadonlyMap<AlgebraPred, number>,
  spans: Spans,
): PredResult {
  const result = evalPredInner(pred, occ, ctx, plans, leafIndexOf, spans);
  return result.holds ? result : { holds: false, hits: [] };
}

function evalPredInner(
  pred: AlgebraPred,
  occ: OccRow,
  ctx: Context,
  plans: ReadonlyMap<number, LeafPlan>,
  leafIndexOf: ReadonlyMap<AlgebraPred, number>,
  spans: Spans,
): PredResult {
  switch (pred.op) {
    case "exact":
    case "overlap":
    case "dimension": {
      const index = leafIndexOf.get(pred);
      if (index === undefined) throw new RenownAlgebraError("RA005", "unindexed predicate leaf");
      const plan = plans.get(index);
      if (plan === undefined) return { holds: false, hits: [] };
      const holds = occurrenceMatchesLeaf(plan, occ);
      return { holds, hits: holds ? [{ leaf: index, occurrence: hitFor(spans, occ) }] : [] };
    }
    case "and": {
      const subs = pred.args.map((arg) => evalPred(arg, occ, ctx, plans, leafIndexOf, spans));
      const holds = subs.every((s) => s.holds);
      return { holds, hits: subs.flatMap((s) => s.hits) };
    }
    case "or": {
      const subs = pred.args.map((arg) => evalPred(arg, occ, ctx, plans, leafIndexOf, spans));
      const holds = subs.some((s) => s.holds);
      return { holds, hits: subs.flatMap((s) => s.hits) };
    }
    case "not": {
      const sub = evalPred(pred.arg, occ, ctx, plans, leafIndexOf, spans);
      return { holds: !sub.holds, hits: [] };
    }
    case "meta": {
      const hits = metaTreeHits(pred.arg, occ.ragId, ctx, plans, leafIndexOf, spans);
      return { holds: hits.length > 0, hits };
    }
  }
}

/**
 * §1.1 `meta`: proper meta-descendants only (depth ≥ 1 — `occ` itself never
 * counts), matching the r2 §1.4 oracle's recursive CTE over `carrier_occ`. No
 * inheritance closure (§6.3): only `target_kind='rag'` edges are walked.
 */
function metaTreeHits(
  arg: AlgebraPred,
  ragId: string,
  ctx: Context,
  plans: ReadonlyMap<number, LeafPlan>,
  leafIndexOf: ReadonlyMap<AlgebraPred, number>,
  spans: Spans,
): readonly LeafHit[] {
  const hits: LeafHit[] = [];
  for (const child of fetchRagChildren(ctx, ragId)) {
    const r = evalPred(arg, child, ctx, plans, leafIndexOf, spans);
    hits.push(...r.hits);
    hits.push(...metaTreeHits(arg, child.ragId, ctx, plans, leafIndexOf, spans));
  }
  return hits;
}

// ─── §1.1 layer-2 / §1.3 pin 3 — set composition (frontier normalizes last) ──

/**
 * Pre-frontier: sequenceId → member. `protected` marks a member that must
 * survive the frontier untouched regardless of what ancestors are also
 * present — every direct fact (`written`/`carrier`/`all`) is protected;
 * `scope`'s ancestor-propagated members are not, which is what lets a bare
 * `scope(p)` collapse to exactly `queryScope`'s `top_id` groups (§1.3 pin 3)
 * while `all()` — an explicit, deliberately *flat* enumeration (extensions
 * §4.1: the finite universe a difference subtracts against) — never does,
 * even though it is by construction full of ancestor/descendant pairs.
 * Protection is sticky through composition: a `union`/`intersect` member is
 * protected if *any* contributing branch marked it so; `difference` inherits
 * only from `left` (the side that survives).
 */
interface RawMember {
  protected: boolean;
  readonly contributions: Map<string, AlgebraContribution>;
}
type RawSet = Map<string, RawMember>;

function contribKey(c: AlgebraContribution): string {
  return `${c.leaf}|${c.occurrence.ragId}|${c.source}`;
}

function addContribs(
  raw: RawSet,
  sequenceId: string,
  contribs: readonly AlgebraContribution[],
  protectedFlag: boolean,
): void {
  let member = raw.get(sequenceId);
  if (member === undefined) {
    member = { protected: protectedFlag, contributions: new Map() };
    raw.set(sequenceId, member);
  } else if (protectedFlag) {
    member.protected = true;
  }
  for (const c of contribs) member.contributions.set(contribKey(c), c);
}

function contributionsFor(hits: readonly LeafHit[], source: string): readonly AlgebraContribution[] {
  return hits.map((h) => ({ leaf: h.leaf, occurrence: h.occurrence, source }));
}

/** `written(pred)` (§1.1): sequences with a level-0 occurrence satisfying `pred`. */
function evalWritten(
  pred: AlgebraPred,
  ctx: Context,
  plans: ReadonlyMap<number, LeafPlan>,
  leafIndexOf: ReadonlyMap<AlgebraPred, number>,
  spans: Spans,
): RawSet {
  const raw: RawSet = new Map();
  for (const occ of fetchLevel0Occurrences(ctx)) {
    const r = evalPred(pred, occ, ctx, plans, leafIndexOf, spans);
    if (r.holds) addContribs(raw, occ.targetId, contributionsFor(r.hits, occ.targetId), true);
  }
  return raw;
}

/**
 * `scope(pred)` (§1.1, m2 §2.4.2 full-pair semantics): unlike `written`, a
 * matching occurrence's contribution propagates to every real ancestor of its
 * target, inclusive — so the raw set is upward-closed here specifically, and
 * every member it adds is unprotected. That is what lets the *generic*
 * frontier step (below) reduce a scope-only expression to exactly
 * `queryScope`'s `top_id` groups, and what lets `scope` compose correctly
 * inside `union`/`intersect`/`difference` before the frontier ever runs
 * (§1.3 pin 3: composition first, maximality last).
 */
function evalScope(
  pred: AlgebraPred,
  ctx: Context,
  plans: ReadonlyMap<number, LeafPlan>,
  leafIndexOf: ReadonlyMap<AlgebraPred, number>,
  spans: Spans,
): RawSet {
  const raw: RawSet = new Map();
  for (const occ of fetchLevel0Occurrences(ctx)) {
    const r = evalPred(pred, occ, ctx, plans, leafIndexOf, spans);
    if (!r.holds) continue;
    const contribs = contributionsFor(r.hits, occ.targetId);
    for (const ancestorId of ancestorsInclusive(spans, occ.targetId)) addContribs(raw, ancestorId, contribs, false);
  }
  return raw;
}

function evalAll(ctx: Context): RawSet {
  const raw: RawSet = new Map();
  for (const sequenceId of fetchAllSequenceIds(ctx)) addContribs(raw, sequenceId, [], true);
  return raw;
}

function evalSetExpr(
  expr: AlgebraSetExpr,
  ctx: Context,
  plans: ReadonlyMap<number, LeafPlan>,
  leafIndexOf: ReadonlyMap<AlgebraPred, number>,
  spans: Spans,
): RawSet {
  switch (expr.op) {
    case "written":
      return evalWritten(expr.pred, ctx, plans, leafIndexOf, spans);
    case "scope":
      return evalScope(expr.pred, ctx, plans, leafIndexOf, spans);
    case "carrier":
      // Theorem (§1.1, conformance-checked): carrier(p) ≡ written(meta(p)).
      // `expr.pred` is reused by reference, so its leaves resolve through the
      // same `leafIndexOf` map built from the original AST.
      return evalWritten({ op: "meta", arg: expr.pred }, ctx, plans, leafIndexOf, spans);
    case "all":
      return evalAll(ctx);
    case "union": {
      const raw: RawSet = new Map();
      for (const arg of expr.args) {
        const sub = evalSetExpr(arg, ctx, plans, leafIndexOf, spans);
        for (const [id, member] of sub) addContribs(raw, id, [...member.contributions.values()], member.protected);
      }
      return raw;
    }
    case "intersect": {
      const subs = expr.args.map((arg) => evalSetExpr(arg, ctx, plans, leafIndexOf, spans));
      const raw: RawSet = new Map();
      const [first, ...rest] = subs;
      if (first === undefined) return raw;
      for (const id of first.keys()) {
        if (rest.some((s) => !s.has(id))) continue;
        for (const s of subs) {
          const member = s.get(id);
          if (member !== undefined) addContribs(raw, id, [...member.contributions.values()], member.protected);
        }
      }
      return raw;
    }
    case "difference": {
      const left = evalSetExpr(expr.left, ctx, plans, leafIndexOf, spans);
      const right = evalSetExpr(expr.right, ctx, plans, leafIndexOf, spans);
      const raw: RawSet = new Map();
      // Right contributes no provenance rows (§1.3 pin 4: absence has no witnesses).
      for (const [id, member] of left) {
        if (!right.has(id)) addContribs(raw, id, [...member.contributions.values()], member.protected);
      }
      return raw;
    }
  }
}

// ─── §1.3 pin 3 — maximal-frontier normalization, the LAST step ────────────

function byPosition(a: SpanOut, b: SpanOut): number {
  return compareText(a.path, b.path) || a.startByte - b.startByte;
}

function contributionOrder(a: AlgebraContribution, b: AlgebraContribution): number {
  return a.leaf - b.leaf || compareText(a.occurrence.span.path, b.occurrence.span.path) || a.occurrence.span.startByte - b.occurrence.span.startByte;
}

/**
 * The maximal elements of `raw` under containment (parent-chain walk):
 * laminarity (I4) guarantees a unique nearest surviving ancestor for every
 * dominated id, so folding is a single upward walk, no fixpoint needed. A
 * protected member is never dominated (its `root` is always itself); an
 * unprotected one folds into the outermost *present* ancestor, protected or
 * not. A survivor's contributions are the union of its own plus every id
 * folded into it (§1.3 pin 4).
 */
function frontierMatches(ctx: Context, raw: RawSet, spans: Spans): readonly AlgebraMatch[] {
  const grouped = new Map<string, Map<string, AlgebraContribution>>();

  for (const [id, member] of raw) {
    let root = id;
    if (!member.protected) {
      for (const ancestor of ancestorsInclusive(spans, id)) if (raw.has(ancestor)) root = ancestor;
    }

    let target = grouped.get(root);
    if (target === undefined) {
      target = new Map();
      grouped.set(root, target);
    }
    for (const c of member.contributions.values()) target.set(contribKey(c), c);
  }

  const matches: AlgebraMatch[] = [];
  for (const [sequenceId, entry] of grouped) {
    const span = spans.sequence(sequenceId);
    if (span === null) continue;
    matches.push({ sequenceId, span, contributions: [...entry.values()].sort(contributionOrder) });
  }
  matches.sort((a, b) => byPosition(a.span, b.span));
  return matches;
}

function corpusCounts(ctx: Context): { readonly documents: number; readonly failed: number } {
  const total = ctx.db.prepare("SELECT COUNT(*) AS n FROM documents WHERE corpus_id = ?").get(ctx.corpusId);
  const failed = ctx.db.prepare("SELECT COUNT(*) AS n FROM documents WHERE corpus_id = ? AND status = 'failed'").get(ctx.corpusId);
  return {
    documents: total === undefined ? 0 : integer(total, "n"),
    failed: failed === undefined ? 0 : integer(failed, "n"),
  };
}

// ─── §1.3 pin 2 — evaluate ───────────────────────────────────────────────────

/**
 * Posting-list composition over the m2 §2.1 index (§1.3 pins 2–6): compose
 * the full expression first (`evalSetExpr`), normalize the maximal frontier
 * last (`frontierMatches`), and report the fragment honestly regardless of
 * how it was computed (`classifyFragment` — v1 always evaluates over the
 * completed index).
 */
export function evaluate(
  handle: IndexHandle,
  corpusRoot: string,
  ast: AlgebraAst,
  options?: { readonly under?: string },
): EvalOutcome {
  const ctx = openContext(handle, corpusRoot, options);
  const leaves = astLeaves(ast);
  const leafIndexOf = new Map<AlgebraPred, number>(leaves.map((l) => [l.pred, l.index]));

  const planned = planLeaves(ctx, leaves);
  if (planned.errors.length > 0) return { ok: false, errors: planned.errors };

  const spans = spansFor(ctx);
  const raw = evalSetExpr(ast.expr, ctx, planned.plans, leafIndexOf, spans);
  const matches = frontierMatches(ctx, raw, spans);

  return {
    ok: true,
    result: {
      fragment: classifyFragment(ast),
      matches,
      coverage: planned.coverage,
      corpus: corpusCounts(ctx),
    },
  };
}
