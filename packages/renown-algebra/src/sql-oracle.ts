/**
 * `@soverain/renown-algebra` — `src/sql-oracle.ts`: the mechanical SQL
 * translation over `renown-dataset/1` (the conformance oracle).
 *
 * Contract: specs/contracts/r2-interfaces.rn §1.4 (translation anchors,
 * decimal honesty, RA004), §1.1 (leaves), §5 (RA004/RA005). Normative:
 * renown-extensions-proposal.md §4.3 ("the SQL translation doubles as the
 * conformance oracle"). Consumes r1-interfaces.md §2.5 (the frozen
 * `renown-dataset/1` DDL: `documents`/`sequences`/`occurrences`/`full_pairs`).
 *
 * Independence is the point of this module (§1.4 pin 2): postings,
 * inheritance, composition, and the frontier are computed here by a second,
 * unrelated code path from `eval.ts` — reading the exported dataset tables
 * instead of the live index, and never loading the registry. Only
 * `compareDecimal` (m1-goldened) is the jointly-trusted primitive; everything
 * else below is deliberately reimplemented rather than imported from
 * `eval.ts`, mirroring that file's own stated duplication philosophy.
 *
 * `written(p)` walks level-0 rows (`seq_id NOT NULL`) directly.
 * `scope(p)` walks the same level-0 rows for predicate truth, then fans each
 * match out through `full_pairs` (`provenance_occ → seq_id`) — the dataset's
 * own materialization of upward closure, so the oracle never re-derives
 * ancestor propagation by hand for `scope`. `meta(p)`, wherever it appears in
 * a predicate tree, descends through `occurrences.carrier_occ` (a plain
 * children-by-parent map built off one full-table read, functionally the
 * same closure a recursive `carrier_occ` CTE computes). The maximal frontier
 * climbs `sequences.parent_seq`, stopping before the virtual per-document
 * root (a root row is recognizable by its own `parent_seq IS NULL`).
 *
 * Decimal honesty (§1.4 pin 2, re-deriving the m2 §2.6.3 float-mirror
 * discipline without the dataset ever storing a precomputed float mirror):
 * candidate rows for `overlap`/`dimension` leaves are narrowed by a real SQL
 * `CAST(lo AS REAL)`/`CAST(hi AS REAL)` comparison against epsilon-widened
 * query bounds — an over-approximation that may admit false positives but
 * never a false negative — and every candidate is then exact-rechecked in TS
 * with renown-core `compareDecimal` before it can contribute to any set. Set
 * (`{…}`) modifiers are candidate-widened in TS (no SQLite JSON1 dependency)
 * but pass through the identical exact-recheck step. The dataset's own
 * `occurrences.dimension`/`.scale` columns serve `dimension` leaves directly
 * — this module never opens a registry file and never reads a `declarations`
 * or `dimensions` table.
 *
 * Library module only (§1.4 pin 4) — no CLI, no writes.
 */
import {
  compareDecimal,
  exactEquals,
  type CanonicalDecimal,
  type Modifier,
} from "@soverain/renown-core";
import type { SqliteDatabase, SqliteRow, SqliteValue } from "@soverain/soverain-sqlite";

import {
  astLeaves,
  RenownAlgebraError,
  type AlgebraAst,
  type AlgebraPred,
  type AlgebraSetExpr,
  type RaIssue,
} from "./ast.js";

// ─── §1.4 public surface ─────────────────────────────────────────────────────

export interface OracleMatch {
  readonly sequenceId: string;
  readonly contributions: readonly { readonly leaf: number; readonly occId: string }[];
}

export interface OracleResult {
  /** The denoted set, pre-frontier, sorted `seq_id`. */
  readonly raw: readonly string[];
  /** Post-frontier. */
  readonly matches: readonly OracleMatch[];
}

export type OracleOutcome =
  | { readonly ok: true; readonly result: OracleResult }
  | { readonly ok: false; readonly errors: readonly RaIssue[] };

// ─── RA004: dataset shape guard ──────────────────────────────────────────────

const REQUIRED_TABLES = ["documents", "sequences", "occurrences", "full_pairs"] as const;

function missingTables(db: SqliteDatabase): readonly string[] {
  const present = new Set<string>();
  for (const row of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
    present.add(String(row["name"]));
  }
  return REQUIRED_TABLES.filter((table) => !present.has(table));
}

function ra004(message: string): OracleOutcome {
  return { ok: false, errors: [{ code: "RA004", message }] };
}

// ─── row shapes off the r1 §2.5 DDL ──────────────────────────────────────────

interface OccRow {
  readonly occId: string;
  readonly seqId: string | null;
  readonly carrierOcc: string | null;
  readonly name: string;
  readonly modifierKind: "scalar" | "interval" | "set" | null;
  readonly lo: string | null;
  readonly hi: string | null;
  readonly loOpen: boolean;
  readonly hiOpen: boolean;
  readonly setJson: string | null;
  readonly dimension: string | null;
}

function str(row: SqliteRow, column: string): string {
  return String(row[column]);
}

function optStr(row: SqliteRow, column: string): string | null {
  return row[column] === null ? null : str(row, column);
}

function toOccRow(row: SqliteRow): OccRow {
  const modifierKindRaw = row["modifier_kind"];
  return {
    occId: str(row, "occ_id"),
    seqId: optStr(row, "seq_id"),
    carrierOcc: optStr(row, "carrier_occ"),
    name: str(row, "name"),
    modifierKind: modifierKindRaw === null ? null : (String(modifierKindRaw) as "scalar" | "interval" | "set"),
    lo: optStr(row, "lo"),
    hi: optStr(row, "hi"),
    loOpen: Number(row["lo_open"]) === 1,
    hiOpen: Number(row["hi_open"]) === 1,
    setJson: optStr(row, "set_json"),
    dimension: optStr(row, "dimension"),
  };
}

const OCC_COLUMNS =
  "occ_id, seq_id, carrier_occ, name, modifier_kind, lo, hi, lo_open, hi_open, set_json, dimension";

function loadOccurrences(db: SqliteDatabase): readonly OccRow[] {
  return db.prepare(`SELECT ${OCC_COLUMNS} FROM occurrences ORDER BY occ_id`).all().map(toOccRow);
}

/** `full(v)`'s own fan-out (r1 §2.5 pin 1): `provenance_occ` → every `seq_id` it reaches, itself included. */
function loadAncestorsByOcc(db: SqliteDatabase): ReadonlyMap<string, readonly string[]> {
  const byOcc = new Map<string, Set<string>>();
  for (const row of db
    .prepare("SELECT provenance_occ, seq_id FROM full_pairs ORDER BY provenance_occ, seq_id")
    .all()) {
    const occId = str(row, "provenance_occ");
    const seqId = str(row, "seq_id");
    const set = byOcc.get(occId);
    if (set === undefined) byOcc.set(occId, new Set([seqId]));
    else set.add(seqId);
  }
  const out = new Map<string, readonly string[]>();
  for (const [occId, set] of byOcc) out.set(occId, [...set]);
  return out;
}

function loadSequenceParents(db: SqliteDatabase): ReadonlyMap<string, string | null> {
  const parents = new Map<string, string | null>();
  for (const row of db.prepare("SELECT seq_id, parent_seq FROM sequences").all()) {
    parents.set(str(row, "seq_id"), optStr(row, "parent_seq"));
  }
  return parents;
}

/** `all()` (§1.3/§1.4 pin 1): every non-root sequence — the dataset already excludes failed documents (r1 §2.5 pin 2). */
function loadAllSeqIds(db: SqliteDatabase): readonly string[] {
  return db
    .prepare("SELECT seq_id FROM sequences WHERE parent_seq IS NOT NULL ORDER BY seq_id")
    .all()
    .map((row) => str(row, "seq_id"));
}

function reconstructModifier(row: OccRow): Modifier | null {
  switch (row.modifierKind) {
    case null:
      return null;
    case "scalar":
      return { kind: "scalar", value: row.lo as CanonicalDecimal };
    case "interval":
      return {
        kind: "interval",
        lower: row.lo as CanonicalDecimal,
        upper: row.hi as CanonicalDecimal,
        lowerClosed: !row.loOpen,
        upperClosed: !row.hiOpen,
      };
    case "set":
      return {
        kind: "set",
        values: (JSON.parse(row.setJson as string) as string[]).map((value) => value as CanonicalDecimal),
      };
  }
}

// ─── §1.4 pin 2 — decimal honesty (Piece/overlaps, duplicated from eval.ts) ──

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

function widenedBounds(pieces: readonly Piece[]): { readonly lo: number; readonly hi: number } | null {
  const first = pieces[0];
  if (first === undefined) return null;
  let lo = first.lo;
  let hi = first.hi;
  for (const piece of pieces) {
    if (compareDecimal(piece.lo, lo) < 0) lo = piece.lo;
    if (compareDecimal(piece.hi, hi) > 0) hi = piece.hi;
  }
  return { lo: floatLo(Number(lo)), hi: floatHi(Number(hi)) };
}

/**
 * The `CAST(… AS REAL)` widened-candidacy step (§1.4 pin 2): scalar/interval
 * rows are narrowed by SQLite's own `CAST` of the stored canonical-decimal
 * text against epsilon-widened query bounds. Set-modifier rows are folded in
 * unfiltered (no SQLite JSON1 dependency) — the exact recheck below is
 * authoritative for every candidate regardless of origin, so this is an
 * over-approximation either way, never a source of a missed match.
 */
function widenedCandidateIds(
  db: SqliteDatabase,
  whereSql: string,
  whereParams: readonly SqliteValue[],
  bounds: { readonly lo: number; readonly hi: number },
): ReadonlySet<string> {
  const sql = `SELECT occ_id FROM occurrences WHERE ${whereSql} AND modifier_kind IN ('scalar','interval') AND CAST(lo AS REAL) <= ? AND CAST(hi AS REAL) >= ?`;
  const ids = new Set<string>();
  for (const row of db.prepare(sql).all(...whereParams, bounds.hi, bounds.lo)) ids.add(str(row, "occ_id"));
  return ids;
}

/** A candidate only proved its widened float bounds could match; this is the exact recheck. */
function exactRecheck(queryPieces: readonly Piece[], row: OccRow): boolean {
  const own = reconstructModifier(row);
  if (own === null) return false;
  return overlaps(queryPieces, piecesOf(own));
}

// ─── §1.4 pin 1 — per-leaf plans ─────────────────────────────────────────────

type LeafPlan =
  | { readonly kind: "exact"; readonly name: string; readonly modifier: Modifier | null }
  | { readonly kind: "overlap"; readonly name: string; readonly queryPieces: readonly Piece[]; readonly candidates: ReadonlySet<string> }
  | {
      readonly kind: "dimension";
      readonly dimension: string;
      readonly name: string | null;
      readonly queryPieces: readonly Piece[];
      readonly candidates: ReadonlySet<string>;
    };

function setKindCandidates(rows: readonly OccRow[], matches: (row: OccRow) => boolean): readonly string[] {
  const ids: string[] = [];
  for (const row of rows) if (row.modifierKind === "set" && matches(row)) ids.push(row.occId);
  return ids;
}

function planLeaves(
  db: SqliteDatabase,
  rows: readonly OccRow[],
  leaves: ReturnType<typeof astLeaves>,
): ReadonlyMap<number, LeafPlan> {
  const plans = new Map<number, LeafPlan>();

  for (const { index, pred } of leaves) {
    switch (pred.op) {
      case "exact":
        plans.set(index, { kind: "exact", name: pred.name, modifier: pred.modifier });
        break;

      case "overlap": {
        const queryPieces = piecesOf(pred.modifier);
        const bounds = widenedBounds(queryPieces);
        const candidates = new Set<string>();
        if (bounds !== null) {
          for (const id of widenedCandidateIds(db, "name = ?", [pred.name], bounds)) candidates.add(id);
          for (const id of setKindCandidates(rows, (row) => row.name === pred.name)) candidates.add(id);
        }
        plans.set(index, { kind: "overlap", name: pred.name, queryPieces, candidates });
        break;
      }

      case "dimension": {
        const queryPieces = piecesOf(pred.denotation);
        const bounds = widenedBounds(queryPieces);
        const candidates = new Set<string>();
        if (bounds !== null) {
          const whereSql = pred.name === null ? "dimension = ?" : "dimension = ? AND name = ?";
          const whereParams: readonly SqliteValue[] = pred.name === null ? [pred.dimension] : [pred.dimension, pred.name];
          for (const id of widenedCandidateIds(db, whereSql, whereParams, bounds)) candidates.add(id);
          const name = pred.name;
          for (const id of setKindCandidates(rows, (row) => row.dimension === pred.dimension && (name === null || row.name === name)))
            candidates.add(id);
        }
        plans.set(index, { kind: "dimension", dimension: pred.dimension, name: pred.name, queryPieces, candidates });
        break;
      }

      default:
        break;
    }
  }

  return plans;
}

function occurrenceMatchesLeaf(plan: LeafPlan, row: OccRow): boolean {
  switch (plan.kind) {
    case "exact":
      return row.name === plan.name && (plan.modifier === null || exactEquals(reconstructModifier(row), plan.modifier));
    case "overlap":
      if (row.name !== plan.name || row.modifierKind === null || !plan.candidates.has(row.occId)) return false;
      return exactRecheck(plan.queryPieces, row);
    case "dimension":
      if (row.dimension !== plan.dimension || row.modifierKind === null) return false;
      if (plan.name !== null && row.name !== plan.name) return false;
      if (!plan.candidates.has(row.occId)) return false;
      return exactRecheck(plan.queryPieces, row);
  }
}

// ─── §1.1 layer-1: predicates evaluated per occurrence (meta via carrier_occ) ─

interface LeafHit {
  readonly leaf: number;
  readonly occId: string;
}

interface PredResult {
  readonly holds: boolean;
  readonly hits: readonly LeafHit[];
}

interface PredContext {
  readonly plans: ReadonlyMap<number, LeafPlan>;
  readonly leafIndexOf: ReadonlyMap<AlgebraPred, number>;
  readonly childrenByCarrier: ReadonlyMap<string, readonly OccRow[]>;
}

/** A node that does not hold contributes no hits — absence has no witnesses (mirrors eval.ts §1.3 pin 4). */
function evalPred(pred: AlgebraPred, row: OccRow, ctx: PredContext): PredResult {
  const result = evalPredInner(pred, row, ctx);
  return result.holds ? result : { holds: false, hits: [] };
}

function evalPredInner(pred: AlgebraPred, row: OccRow, ctx: PredContext): PredResult {
  switch (pred.op) {
    case "exact":
    case "overlap":
    case "dimension": {
      const index = ctx.leafIndexOf.get(pred);
      if (index === undefined) throw new RenownAlgebraError("RA005", "unindexed predicate leaf");
      const plan = ctx.plans.get(index);
      if (plan === undefined) return { holds: false, hits: [] };
      const holds = occurrenceMatchesLeaf(plan, row);
      return { holds, hits: holds ? [{ leaf: index, occId: row.occId }] : [] };
    }
    case "and": {
      const subs = pred.args.map((arg) => evalPred(arg, row, ctx));
      return { holds: subs.every((s) => s.holds), hits: subs.flatMap((s) => s.hits) };
    }
    case "or": {
      const subs = pred.args.map((arg) => evalPred(arg, row, ctx));
      return { holds: subs.some((s) => s.holds), hits: subs.flatMap((s) => s.hits) };
    }
    case "not": {
      const sub = evalPred(pred.arg, row, ctx);
      return { holds: !sub.holds, hits: [] };
    }
    case "meta": {
      const hits = metaHits(pred.arg, row.occId, ctx);
      return { holds: hits.length > 0, hits };
    }
  }
}

/** Proper meta-descendants only (depth ≥ 1) — walked through `carrier_occ` children, any depth. */
function metaHits(arg: AlgebraPred, occId: string, ctx: PredContext): readonly LeafHit[] {
  const hits: LeafHit[] = [];
  for (const child of ctx.childrenByCarrier.get(occId) ?? []) {
    const r = evalPred(arg, child, ctx);
    hits.push(...r.hits);
    hits.push(...metaHits(arg, child.occId, ctx));
  }
  return hits;
}

// ─── §1.1 layer-2 / §1.4 pin 1 — set composition (frontier normalizes last) ──

interface RawMember {
  protected: boolean;
  readonly contributions: Map<string, LeafHit>;
}
type RawSet = Map<string, RawMember>;

function contribKey(hit: LeafHit): string {
  return `${hit.leaf}|${hit.occId}`;
}

function addContribs(raw: RawSet, seqId: string, hits: readonly LeafHit[], protectedFlag: boolean): void {
  let member = raw.get(seqId);
  if (member === undefined) {
    member = { protected: protectedFlag, contributions: new Map() };
    raw.set(seqId, member);
  } else if (protectedFlag) {
    member.protected = true;
  }
  for (const hit of hits) member.contributions.set(contribKey(hit), hit);
}

interface EvalContext extends PredContext {
  readonly level0Rows: readonly OccRow[];
  readonly ancestorsByOcc: ReadonlyMap<string, readonly string[]>;
  readonly allSeqIds: readonly string[];
}

/** `written(pred)` (§1.4 pin 1): level-0 rows satisfying `pred`, projected to `seq_id`. */
function evalWritten(pred: AlgebraPred, ctx: EvalContext): RawSet {
  const raw: RawSet = new Map();
  for (const row of ctx.level0Rows) {
    const r = evalPred(pred, row, ctx);
    if (r.holds && row.seqId !== null) addContribs(raw, row.seqId, r.hits, true);
  }
  return raw;
}

/**
 * `scope(pred)` (§1.4 pin 1): level-0 rows satisfying `pred`, fanned out
 * through `full_pairs` (`provenance_occ → seq_id`) — the dataset's own
 * upward closure, never re-derived by walking `parent_seq` by hand. Every
 * member this adds is unprotected (mirrors eval.ts's `scope`/frontier split).
 */
function evalScope(pred: AlgebraPred, ctx: EvalContext): RawSet {
  const raw: RawSet = new Map();
  for (const row of ctx.level0Rows) {
    const r = evalPred(pred, row, ctx);
    if (!r.holds) continue;
    const seqIds = ctx.ancestorsByOcc.get(row.occId) ?? (row.seqId === null ? [] : [row.seqId]);
    for (const seqId of seqIds) addContribs(raw, seqId, r.hits, false);
  }
  return raw;
}

function evalAll(allSeqIds: readonly string[]): RawSet {
  const raw: RawSet = new Map();
  for (const seqId of allSeqIds) addContribs(raw, seqId, [], true);
  return raw;
}

function evalSetExpr(expr: AlgebraSetExpr, ctx: EvalContext): RawSet {
  switch (expr.op) {
    case "written":
      return evalWritten(expr.pred, ctx);
    case "scope":
      return evalScope(expr.pred, ctx);
    case "carrier":
      // Theorem (conformance-checked): carrier(p) ≡ written(meta(p)).
      return evalWritten({ op: "meta", arg: expr.pred }, ctx);
    case "all":
      return evalAll(ctx.allSeqIds);
    case "union": {
      const raw: RawSet = new Map();
      for (const arg of expr.args) {
        const sub = evalSetExpr(arg, ctx);
        for (const [id, member] of sub) addContribs(raw, id, [...member.contributions.values()], member.protected);
      }
      return raw;
    }
    case "intersect": {
      const subs = expr.args.map((arg) => evalSetExpr(arg, ctx));
      const raw: RawSet = new Map();
      const [first, ...rest] = subs;
      if (first === undefined) return raw;
      for (const id of first.keys()) {
        if (rest.some((s) => !s.has(id))) continue;
        for (const sub of subs) {
          const member = sub.get(id);
          if (member !== undefined) addContribs(raw, id, [...member.contributions.values()], member.protected);
        }
      }
      return raw;
    }
    case "difference": {
      const left = evalSetExpr(expr.left, ctx);
      const right = evalSetExpr(expr.right, ctx);
      const raw: RawSet = new Map();
      // Right contributes no provenance (§1.3 pin 4 precedent: absence has no witnesses).
      for (const [id, member] of left) {
        if (!right.has(id)) addContribs(raw, id, [...member.contributions.values()], member.protected);
      }
      return raw;
    }
  }
}

// ─── §1.4 pin 1 — maximal-frontier normalization (recursive climb of parent_seq) ─

/**
 * `sequenceId` itself, then real ancestors up to (excluding) the virtual
 * per-document root. A root row is recognizable by its own `parent_seq IS
 * NULL` (r1 §2.5 DDL comment) — so a candidate ancestor is skipped exactly
 * when *its own* `parent_seq` is null, i.e. the candidate itself is that
 * root. This is the transitive closure a recursive CTE over `parent_seq`
 * would compute, walked here over one prefetched adjacency map.
 */
function ancestorsInclusive(seqParents: ReadonlyMap<string, string | null>, seqId: string): readonly string[] {
  const chain: string[] = [seqId];
  let current = seqId;
  for (;;) {
    const parent = seqParents.get(current) ?? null;
    if (parent === null) break;
    if ((seqParents.get(parent) ?? null) === null) break; // parent is itself the virtual document root
    chain.push(parent);
    current = parent;
  }
  return chain;
}

function hitOrder(a: LeafHit, b: LeafHit): number {
  if (a.leaf !== b.leaf) return a.leaf - b.leaf;
  return a.occId < b.occId ? -1 : a.occId > b.occId ? 1 : 0;
}

function seqOrder(a: OracleMatch, b: OracleMatch): number {
  return a.sequenceId < b.sequenceId ? -1 : a.sequenceId > b.sequenceId ? 1 : 0;
}

/**
 * The maximal elements of `raw` under sequence containment: a protected
 * member is never dominated; an unprotected one folds into the outermost
 * *present* ancestor (protected or not). A survivor's contributions are the
 * union of its own plus everything folded into it.
 */
function frontierMatches(raw: RawSet, seqParents: ReadonlyMap<string, string | null>): readonly OracleMatch[] {
  const grouped = new Map<string, Map<string, LeafHit>>();

  for (const [id, member] of raw) {
    let root = id;
    if (!member.protected) {
      for (const ancestor of ancestorsInclusive(seqParents, id)) if (raw.has(ancestor)) root = ancestor;
    }

    let target = grouped.get(root);
    if (target === undefined) {
      target = new Map();
      grouped.set(root, target);
    }
    for (const hit of member.contributions.values()) target.set(contribKey(hit), hit);
  }

  const matches: OracleMatch[] = [];
  for (const [sequenceId, entry] of grouped) {
    matches.push({ sequenceId, contributions: [...entry.values()].sort(hitOrder) });
  }
  matches.sort(seqOrder);
  return matches;
}

// ─── §1.4 — evaluateOnDataset ────────────────────────────────────────────────

/**
 * `db` = `dataset.db` opened readonly. RA004 when the required
 * `renown-dataset/1` tables are absent (a foreign or empty database) or when
 * anything else about its shape makes evaluation impossible — never a crash.
 */
export function evaluateOnDataset(db: SqliteDatabase, ast: AlgebraAst): OracleOutcome {
  const missing = missingTables(db);
  if (missing.length > 0) {
    return ra004(`dataset database is missing renown-dataset/1 tables: ${missing.join(", ")}`);
  }

  try {
    const rows = loadOccurrences(db);
    const level0Rows = rows.filter((row) => row.seqId !== null);

    const childrenByCarrier = new Map<string, OccRow[]>();
    for (const row of rows) {
      if (row.carrierOcc === null) continue;
      const list = childrenByCarrier.get(row.carrierOcc);
      if (list === undefined) childrenByCarrier.set(row.carrierOcc, [row]);
      else list.push(row);
    }

    const leaves = astLeaves(ast);
    const leafIndexOf = new Map<AlgebraPred, number>(leaves.map((leaf) => [leaf.pred, leaf.index]));
    const plans = planLeaves(db, rows, leaves);

    const ctx: EvalContext = {
      plans,
      leafIndexOf,
      childrenByCarrier,
      level0Rows,
      ancestorsByOcc: loadAncestorsByOcc(db),
      allSeqIds: loadAllSeqIds(db),
    };

    const seqParents = loadSequenceParents(db);
    const raw = evalSetExpr(ast.expr, ctx);
    const matches = frontierMatches(raw, seqParents);

    return { ok: true, result: { raw: [...raw.keys()].sort(), matches } };
  } catch (thrown) {
    if (thrown instanceof RenownAlgebraError) throw thrown;
    return ra004(`dataset database is not a valid renown-dataset/1 database: ${(thrown as Error).message}`);
  }
}
