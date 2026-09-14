/**
 * `@soverain/renown-algebra` — `src/influence.ts`: the memoir record's
 * influence graph and its compile-time invariants.
 *
 * {<Contract: plans/PLAN_arc-hue-one-substrate_20260902.rn §P1 T1.3 under
 * [ADR-0048] — `influenceGraph(record)` producing the share matrix over the
 * topological order, plus checks that the graph is acyclic (theory review T1's
 * premise), that no row sum exceeds one (T2's premise), and that every
 * `^influence` target resolves to a `^moir` or `^mem` in the same house.
 * Violations are diagnostics with the sequence span. ^contract ^t1-3>}
 *
 * {<Pure module: no IO, no database, no registry. It reads a `RenownGraph` the
 * shipped parser produced and returns records. That is what lets the same
 * checks run over a corpus at index time, over one document in an editor, and
 * inside a test with no filesystem at all. ^rule ^pure>}
 *
 * {<Why the codes live here and not in renown-core's `RnCode`. `RnCode` sits in
 * `packages/renown-core/src/types.ts`, which the protected-surface manifest
 * guards as `packages/*​/src/types.ts`; widening a guarded union to carry codes
 * that only this package raises would spend a receipt-gated change on a
 * cosmetic edit. `RnInvariantCode` is declared here, and `InvariantDiagnostic`
 * is structurally a `RenownDiagnostic` with a widened code, so a future
 * decision to fold RN2xx into the core union is a type alias and not a
 * rewrite. ^decision ^codes-here ^reversible>}
 *
 * {<Why not `renown check`. The plan asks for these to surface there, and they
 * cannot without breaking a frozen contract: `check` is pinned by
 * m1-interfaces §1.7 to partition + parse + `validateGraph`, it loads no
 * registry, and its `--json` shape is byte-cross-checked. `checkRecord` is
 * exported instead, and `conformance/memoir/check-record.ts` is the runnable
 * command. Carried as a gap. ^constraint ^gap ^flagged>}
 *
 * ## The codes
 *
 * {<RN001–RN008, RN101–RN103 and RNL01 belong to renown-core and renown-index
 * (parse, graph and declaration diagnostics). RN2xx is this module's block, and
 * every code in it is a property of the RECORD's shape rather than of one
 * lexeme — which is exactly the half a per-name registry declaration cannot
 * reach. ^fact ^code-block>}
 *
 * - {<`RN201` influence-cycle — the influence graph has a cycle. No ordering of
 *   the carrier makes the share matrix triangular, so the nilpotency premise
 *   fails outright. The diagnostic names the cycle's handles in order and
 *   carries the span of the sequence the cycle was entered at. ^code ^rn201>}
 * - {<`RN202` influence-row-sum — a declaring node's shares sum above one. The
 *   sum is reported as a reduced rational, never a float: `3/2`, not `1.5`.
 *   ^code ^rn202>}
 * - {<`RN203` influence-target-unresolved — a target names no `^moir` or `^mem`
 *   carrying that `^handle` in the same `^house`. ^code ^rn203>}
 * - {<`RN204` influence-share-domain — a share outside the closed unit
 *   interval, or absent. RN006 covers this for handles the corpus registry
 *   declares; this covers every handle. ^code ^rn204>}
 * - {<`RN205` reserved-output-rag — a record wrote `^will` or `^potential`.
 *   ^code ^rn205>}
 * - {<`RN206` mem-kind-unknown — a `^mem` whose kind is outside the seven, or
 *   which carries no kind. ^code ^rn206>}
 * - {<`RN207` value-kind-unknown — a `^value-kind` outside the closed permanent
 *   set and its accepted aliases. ^code ^rn207>}
 * - {<`RN208` influence-not-backward — an edge onto a node whose `^at` is at or
 *   after the declarer's. Value flows backward; an edge that does not is the
 *   will evaluator's "not revision-ordered" rejection, and it is what breaks
 *   the strict triangularity the nilpotency theorem rests on. ^code ^rn208>}
 * - {<`RN209` at-missing — ANY node with no `^at` at all, not merely one on
 *   either end of a declared `^influence` edge: a top-level outcome with no
 *   `^at` and no edge of its own was silently dropped from every tide window
 *   before this widened, since nothing else touched it. The registry's
 *   `required` only means a WRITTEN `^at` must carry a modifier
 *   (`checkDeclarations` is per-occurrence); it cannot require the name be
 *   written at all, so a node that omits `^at` entirely is silent to RN006
 *   and has no place in the topological order — loud here instead.
 *   ^code ^rn209>}
 * - {<`RN210` handle-duplicate — two sequences in the same house write the
 *   same `^handle`. The vocabulary's rule ("a handle is unique within a
 *   house") has no registry mechanism either, for the same reason RN209's
 *   does not: a per-name declaration cannot count occurrences across a
 *   document, only validate one occurrence's modifier. Every occurrence past
 *   the first in a (house, handle) pair is reported. ^code ^rn210>}
 * - {<`RN211` about-unresolved — an `^about(<handle>)` names no `^mem` or
 *   `^moir` in the record — the same failure RN203 reports for `^influence`,
 *   on the sibling rag that names a work without declaring influence on it.
 *   ^code ^rn211>}
 * - {<`RN212` corrects-unresolved — a `^corrects(<handle>)` names no
 *   `^mem(outcome)` in the record, in the declarer's own house, at or before
 *   the declarer's own `^at`: unresolved, resolved to a non-outcome kind, or
 *   resolved to an event that has not happened yet are all this code, because
 *   all three mean "there is nothing here for this correction to correct".
 *   ^code ^rn212>}
 */
import {
  metaTree,
  writtenTags,
  type Modifier,
  type RagId,
  type RagTree,
  type RenownGraph,
  type SequenceId,
  type SourceSpan,
} from "@soverain/renown-core";

// ─── Codes and diagnostics ───────────────────────────────────────────────────

export type RnInvariantCode =
  | "RN201"
  | "RN202"
  | "RN203"
  | "RN204"
  | "RN205"
  | "RN206"
  | "RN207"
  | "RN208"
  | "RN209"
  | "RN210"
  | "RN211"
  | "RN212";

/** Structurally a `RenownDiagnostic` with the RN2xx block in place of `RnCode`. */
export interface InvariantDiagnostic {
  readonly code: RnInvariantCode;
  readonly severity: "error";
  readonly message: string;
  readonly span: SourceSpan | null;
}

// ─── The closed vocabularies ─────────────────────────────────────────────────

/** `principles/will.rn` and READMEv2 §Hue: the seven kinds a `^mem` admits. */
export const MEM_KINDS: readonly string[] = Object.freeze([
  "thought",
  "decision",
  "result",
  "outcome",
  "attention",
  "like",
  "ruling",
]);

/**
 * The operative value kinds — `fleet/src/will/contracts.ts`'s `ValueKind`.
 * Canonical because P2's migration test must reproduce the fleet's numbers kind
 * for kind, and because the constitution makes every addition permanent.
 */
export const VALUE_KINDS: readonly string[] = Object.freeze([
  "realized-net-revenue",
  "qualified-usage",
  "explicit-acceptance",
  "verified-reuse",
  "deployment",
  "downstream-citation",
  "subscription",
  "rsvp",
  "tool-download",
  "refund",
  "revert",
  "correction",
]);

/**
 * The constitution's prose spellings, accepted for one release and
 * canonicalized on read. `merged` and `accepted` both fold onto
 * `explicit-acceptance`, which is why the operative set is canonical and not
 * the other way round.
 */
export const VALUE_KIND_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  merged: "explicit-acceptance",
  accepted: "explicit-acceptance",
  deployed: "deployment",
  "verifiably-reused": "verified-reuse",
  subscribed: "subscription",
  "realized-net-revenue": "realized-net-revenue",
  rsvp: "rsvp",
  "tool-download": "tool-download",
});

/** A record writes neither: will is what the fold mints, potential what it carries. */
export const RESERVED_OUTPUT_RAGS: readonly string[] = Object.freeze(["will", "potential"]);

export function canonicalValueKind(name: string): string | null {
  if (VALUE_KINDS.includes(name)) return name;
  return VALUE_KIND_ALIASES[name] ?? null;
}

// ─── Exact rationals ─────────────────────────────────────────────────────────

/**
 * {<The shape is `fleet/src/will/rational.ts`'s, deliberately: T2.2 reuses that
 * module and must not have to translate. This module cannot import it — the
 * layering lint forbids a package reaching into `fleet/` — so the three
 * operations T1.3 needs are implemented here over `BigInt` and no more.
 * ^decision ^rational-shape ^layering>}
 */
export interface Rational {
  readonly numerator: string;
  readonly denominator: string;
}

export const ZERO_SHARE: Rational = { numerator: "0", denominator: "1" };
export const ONE_SHARE: Rational = { numerator: "1", denominator: "1" };

function gcd(a: bigint, b: bigint): bigint {
  let left = a < 0n ? -a : a;
  let right = b < 0n ? -b : b;
  while (right !== 0n) {
    const next = left % right;
    left = right;
    right = next;
  }
  return left;
}

export function reduceShare(value: Rational): Rational {
  let numerator = BigInt(value.numerator);
  let denominator = BigInt(value.denominator);
  if (denominator === 0n) throw new RangeError("a rational may not have a zero denominator");
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  if (numerator === 0n) return ZERO_SHARE;
  const divisor = gcd(numerator, denominator);
  return { numerator: String(numerator / divisor), denominator: String(denominator / divisor) };
}

export function addShare(left: Rational, right: Rational): Rational {
  const ln = BigInt(left.numerator);
  const ld = BigInt(left.denominator);
  const rn = BigInt(right.numerator);
  const rd = BigInt(right.denominator);
  return reduceShare({ numerator: String(ln * rd + rn * ld), denominator: String(ld * rd) });
}

export function multiplyShare(left: Rational, right: Rational): Rational {
  return reduceShare({
    numerator: String(BigInt(left.numerator) * BigInt(right.numerator)),
    denominator: String(BigInt(left.denominator) * BigInt(right.denominator)),
  });
}

export function compareShare(left: Rational, right: Rational): -1 | 0 | 1 {
  const a = BigInt(left.numerator) * BigInt(right.denominator);
  const b = BigInt(right.numerator) * BigInt(left.denominator);
  return a === b ? 0 : a < b ? -1 : 1;
}

export function isZeroShare(value: Rational): boolean {
  return BigInt(value.numerator) === 0n;
}

/** `3/2`, and `2` when the denominator reduces away — never a decimal. */
export function formatShare(value: Rational): string {
  const reduced = reduceShare(value);
  return reduced.denominator === "1" ? reduced.numerator : `${reduced.numerator}/${reduced.denominator}`;
}

/**
 * {<A quantity written as a decimal is 2-and-5-smooth by construction:
 * `shareFromDecimal` builds its denominator as `10^scale = 2^scale *
 * 5^scale`, and `reduceShare` can only ever divide factors away, never
 * introduce a new prime. So this predicate can never observe a `false` from
 * anything `shareFromDecimal` produces — that is the point. It exists as the
 * EXPLICIT, testable form of an invariant that would otherwise live only in
 * the reader's head, it is what the assertion in `shareFromDecimal` below
 * checks, and it is the reason `^will(n[13],d[32])` is written as two integer
 * modifiers instead of the decimal `0.333`: a third has no terminating
 * decimal, so the one written form that DOES exist for it is a share this
 * predicate rejects. A future `Rational` reaching the share path some way
 * other than a decimal literal — a parsed `n[]/d[]` pair, say — is exactly
 * what this guards, since arithmetic over already-smooth shares
 * (`addShare`, `multiplyShare`) can never leave smoothness either: the LCD of
 * two `2^a 5^b` denominators is again of that form. ^decision ^smoothness
 * ^why-the-bracketed-form-exists>}
 */
export function isTwoFiveSmooth(value: Rational): boolean {
  let denominator = BigInt(reduceShare(value).denominator);
  while (denominator % 2n === 0n) denominator /= 2n;
  while (denominator % 5n === 0n) denominator /= 5n;
  return denominator === 1n;
}

/**
 * A canonical decimal (`renown-types` §1.9.1: `-? (0|[1-9][0-9]*) (\.[0-9]+)?`)
 * as an exact rational. `0.75` is 3/4 and not a float that happens to print as
 * one, which is the whole reason the row sums are trustworthy.
 */
export function shareFromDecimal(text: string): Rational {
  const negative = text.startsWith("-");
  const unsigned = negative ? text.slice(1) : text;
  const dot = unsigned.indexOf(".");
  const digits = dot === -1 ? unsigned : `${unsigned.slice(0, dot)}${unsigned.slice(dot + 1)}`;
  const scale = dot === -1 ? 0 : unsigned.length - dot - 1;
  const numerator = BigInt(digits) * (negative ? -1n : 1n);
  const share = reduceShare({ numerator: String(numerator), denominator: String(10n ** BigInt(scale)) });
  // Cannot fail for a well-formed terminating decimal (see `isTwoFiveSmooth`
  // above) — asserted anyway so a future change to this arithmetic, or to the
  // grammar `canonicalDecimal` accepts upstream, that broke the invariant
  // fails loudly HERE, at the one place a share enters from a decimal
  // literal, instead of silently letting a rounded value like 333/1000 stand
  // in for the share its author actually meant.
  if (!isTwoFiveSmooth(share)) {
    throw new RangeError(
      `shareFromDecimal("${text}") produced ${formatShare(share)}, which is not 2-and-5-smooth; this should be impossible for a terminating decimal`,
    );
  }
  return share;
}

// ─── The graph ───────────────────────────────────────────────────────────────

export interface InfluenceNode {
  readonly handle: string;
  readonly sequence: SequenceId;
  readonly house: string | null;
  /** A `^mem`'s kind, or the literal `moir`, or `null` when neither. */
  readonly kind: string | null;
  readonly at: string | null;
  readonly span: SourceSpan | null;
}

export interface InfluenceEdge {
  readonly from: string;
  readonly to: string;
  /** `null` when the target carried no modifier at all. */
  readonly share: Rational | null;
  readonly occurrence: RagId;
  readonly span: SourceSpan | null;
}

export interface InfluenceGraph {
  /** The carrier, topologically ordered: `^at` ascending, ties by start byte. */
  readonly order: readonly SequenceId[];
  /** The same order, by handle. */
  readonly handles: readonly string[];
  /** First-occurrence-wins by bare handle: correct whenever a handle is unique
   * across the record, which RN210 makes the common case. Ambiguous when the
   * same handle is legally reused in two different houses — use `nodesByHouse`
   * to resolve a `^influence`/`^corrects` target, which never is. */
  readonly nodes: ReadonlyMap<string, InfluenceNode>;
  /** Every node keyed by `nodeKey(house, handle)` — exact, never ambiguous
   * across houses, because a handle is unique WITHIN a house (RN210) even when
   * it repeats across two different ones. */
  readonly nodesByHouse: ReadonlyMap<string, InfluenceNode>;
  /** The sparse share matrix: rows keyed by the DECLARING node's handle. */
  readonly shares: ReadonlyMap<string, readonly InfluenceEdge[]>;
}

/** {<`nodes` cannot be keyed by bare handle alone: two different houses may
 * legally share one (RN210 scopes uniqueness to a house), and "first
 * occurrence wins" silently resolved a declarer's own in-house target to the
 * WRONG house's node, raising a false RN203. This is the exact key every
 * house-scoped lookup uses instead. ^decision ^house-scoped-keys ^why>} */
export function nodeKey(house: string | null, handle: string): string {
  return `${house ?? ""} ${handle}`;
}

/**
 * Resolves a `^influence`/`^corrects` target: the declarer's OWN house first
 * (exact, via `nodesByHouse`), any house second — for the cross-house
 * diagnostic, and ONLY for that; the returned node's `.house` still names
 * where it actually lives, so a caller comparing it against the declarer's
 * own house catches the mismatch. `undefined` when the handle resolves
 * nowhere in the record at all.
 */
export function resolveTarget(built: InfluenceGraph, declarerHouse: string | null, handle: string): InfluenceNode | undefined {
  return built.nodesByHouse.get(nodeKey(declarerHouse, handle)) ?? built.nodes.get(handle);
}

function spanOf(graph: RenownGraph, id: SequenceId): SourceSpan | null {
  return graph.sequences.get(id)?.span ?? null;
}

function isRag(graph: RenownGraph, id: SequenceId): boolean {
  return graph.ragIds.has(id as RagId);
}

function textSequences(graph: RenownGraph): readonly SequenceId[] {
  const ids: SequenceId[] = [];
  for (const id of graph.sequences.keys()) if (!isRag(graph, id)) ids.push(id);
  return ids;
}

/** The first meta-rag name under a `^<rag>(<name>)` written on `sequence`. */
export function writtenSoleMeta(graph: RenownGraph, sequence: SequenceId, rag: string): string | null {
  for (const pair of writtenTags(graph, sequence)) {
    if (pair.name !== rag) continue;
    const child = metaTree(graph, pair.occurrence).children[0];
    return child?.name ?? null;
  }
  return null;
}

/**
 * {<Renown inheritance runs UPWARD: `fullTags` walks a sequence's DESCENDANTS,
 * because §3.3's closure is "what content is in scope of this tag" and a
 * containing sequence acquires what its children wrote. A nested `^moir` does
 * NOT acquire its mem's `^house` that way — the arrow points the other
 * direction — so scope is resolved here by walking the ANCESTOR chain and
 * taking the nearest written occurrence. Getting this backwards is a silent
 * bug: every nested narrative would land in house `null` and every edge onto
 * one would look cross-house. ^rule ^scope-walk ^why>}
 */
function scopedSoleMeta(graph: RenownGraph, sequence: SequenceId, rag: string): string | null {
  for (let cursor: SequenceId | null = sequence; cursor !== null; cursor = graph.sequences.get(cursor)?.sequence[0] ?? null) {
    if (isRag(graph, cursor)) continue;
    const found = writtenSoleMeta(graph, cursor, rag);
    if (found !== null) return found;
  }
  return null;
}

function scopedScalar(graph: RenownGraph, sequence: SequenceId, rag: string): string | null {
  for (let cursor: SequenceId | null = sequence; cursor !== null; cursor = graph.sequences.get(cursor)?.sequence[0] ?? null) {
    if (isRag(graph, cursor)) continue;
    for (const pair of writtenTags(graph, cursor)) {
      if (pair.name !== rag) continue;
      if (pair.modifier !== null && pair.modifier.kind === "scalar") return pair.modifier.value;
    }
  }
  return null;
}

function hasWrittenRag(graph: RenownGraph, sequence: SequenceId, rag: string): boolean {
  return writtenTags(graph, sequence).some((pair) => pair.name === rag);
}

function shareOf(modifier: Modifier | null): Rational | null {
  return modifier !== null && modifier.kind === "scalar" ? shareFromDecimal(modifier.value) : null;
}

/**
 * The record's carrier and its share matrix.
 *
 * A node is any text sequence carrying `^handle(<name>)`. Its house and moment
 * are resolved by walking its ANCESTORS to the nearest written occurrence, so a
 * `^moir` nested inside a `^mem` belongs to the mem's house and moment. An edge
 * is read from the written tags alone: declaring influence is an act by one
 * sequence, never something a container performs on a child's behalf.
 */
export function influenceGraph(graph: RenownGraph): InfluenceGraph {
  const nodes = new Map<string, InfluenceNode>();
  const nodesByHouse = new Map<string, InfluenceNode>();
  const ordered: InfluenceNode[] = [];
  for (const id of textSequences(graph)) {
    const handle = writtenSoleMeta(graph, id, "handle");
    // A handle-less sequence is still a node when it WRITES `^influence`: the
    // act of declaring is real even when nothing else can ever target it back.
    // `golden.ts#influenceEdges` already falls back to the raw sequence id
    // (`from ?? id`) for exactly this case; this reader must agree with that
    // one, or the two "readers" of the same record disagree on what a node is.
    if (handle === null && !hasWrittenRag(graph, id, "influence")) continue;
    const key = handle ?? id;
    const node: InfluenceNode = {
      handle: key,
      sequence: id,
      house: scopedSoleMeta(graph, id, "house"),
      kind: writtenSoleMeta(graph, id, "mem") ?? (hasWrittenRag(graph, id, "moir") ? "moir" : null),
      at: scopedScalar(graph, id, "at"),
      span: spanOf(graph, id),
    };
    if (!nodes.has(key)) nodes.set(key, node);
    // Last-occurrence-wins here is a non-issue: RN210 is the diagnostic for two
    // sequences sharing (house, handle), so a well-formed record never collides
    // at this key; an ill-formed one raises RN210 regardless of which survives.
    nodesByHouse.set(nodeKey(node.house, key), node);
    ordered.push(node);
  }

  const startByte = (node: InfluenceNode): number => node.span?.startByte ?? Number.MAX_SAFE_INTEGER;
  const sorted = [...ordered].sort((a, b) => {
    if (a.at !== b.at) {
      if (a.at === null) return 1;
      if (b.at === null) return -1;
      const left = BigInt(a.at);
      const right = BigInt(b.at);
      if (left !== right) return left < right ? -1 : 1;
    }
    return startByte(a) - startByte(b);
  });

  const shares = new Map<string, InfluenceEdge[]>();
  for (const node of ordered) {
    for (const pair of writtenTags(graph, node.sequence)) {
      if (pair.name !== "influence") continue;
      const tree: RagTree = metaTree(graph, pair.occurrence);
      for (const child of tree.children) {
        const edge: InfluenceEdge = {
          from: node.handle,
          to: child.name,
          share: shareOf(child.modifier),
          occurrence: child.occurrence,
          span: spanOf(graph, child.occurrence),
        };
        shares.set(node.handle, [...(shares.get(node.handle) ?? []), edge]);
      }
    }
  }

  return {
    order: sorted.map((node) => node.sequence),
    handles: sorted.map((node) => node.handle),
    nodes,
    nodesByHouse,
    shares,
  };
}

// ─── Nilpotency, for the property tests and for T2's premise ─────────────────

/** The dense share matrix over `handles`, zeros included. Row = declarer. */
export function shareMatrix(built: InfluenceGraph): readonly (readonly Rational[])[] {
  const index = new Map(built.handles.map((handle, position) => [handle, position]));
  const size = built.handles.length;
  const rows: Rational[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => ZERO_SHARE));
  for (const [from, edges] of built.shares) {
    const row = index.get(from);
    if (row === undefined) continue;
    for (const edge of edges) {
      const column = index.get(edge.to);
      if (column === undefined || edge.share === null) continue;
      rows[row]![column] = addShare(rows[row]![column]!, edge.share);
    }
  }
  return rows;
}

function multiplyMatrix(
  left: readonly (readonly Rational[])[],
  right: readonly (readonly Rational[])[],
): readonly (readonly Rational[])[] {
  const size = left.length;
  const rows: Rational[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => ZERO_SHARE));
  for (let i = 0; i < size; i += 1) {
    for (let k = 0; k < size; k += 1) {
      const scale = left[i]![k]!;
      if (isZeroShare(scale)) continue;
      for (let j = 0; j < size; j += 1) {
        const term = right[k]![j]!;
        if (isZeroShare(term)) continue;
        rows[i]![j] = addShare(rows[i]![j]!, multiplyShare(scale, term));
      }
    }
  }
  return rows;
}

function isZeroMatrix(matrix: readonly (readonly Rational[])[]): boolean {
  return matrix.every((row) => row.every(isZeroShare));
}

/**
 * The least `k` with `N^k = 0`, or `null` when the matrix is not nilpotent
 * within `n` powers — which, for a matrix over a finite carrier, means a cycle.
 */
export function nilpotencyDegree(built: InfluenceGraph): number | null {
  const size = built.handles.length;
  if (size === 0) return 0;
  let power = shareMatrix(built);
  if (isZeroMatrix(power)) return 1;
  const base = power;
  for (let k = 2; k <= size + 1; k += 1) {
    power = multiplyMatrix(power, base);
    if (isZeroMatrix(power)) return k;
  }
  return null;
}

/** Edges in the longest directed path, over the edge set alone (0 when acyclic and empty). */
export function longestPath(built: InfluenceGraph): number {
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (handle: string): number => {
    const cached = memo.get(handle);
    if (cached !== undefined) return cached;
    if (visiting.has(handle)) return 0; // a cycle: RN201's business, not this one's
    visiting.add(handle);
    let best = 0;
    for (const edge of built.shares.get(handle) ?? []) {
      if (!built.nodes.has(edge.to)) continue;
      best = Math.max(best, 1 + depth(edge.to));
    }
    visiting.delete(handle);
    memo.set(handle, best);
    return best;
  };
  let longest = 0;
  for (const handle of built.handles) longest = Math.max(longest, depth(handle));
  return longest;
}

// ─── The checks ──────────────────────────────────────────────────────────────

function diagnostic(
  code: RnInvariantCode,
  message: string,
  span: SourceSpan | null,
): InvariantDiagnostic {
  return { code, severity: "error", message, span };
}

/** The first cycle reachable from `handles`, as the handles on it, or `null`. */
function firstCycle(built: InfluenceGraph): readonly string[] | null {
  const state = new Map<string, "open" | "closed">();
  const stack: string[] = [];

  const walk = (handle: string): readonly string[] | null => {
    const seen = state.get(handle);
    if (seen === "closed") return null;
    if (seen === "open") return stack.slice(stack.indexOf(handle));
    state.set(handle, "open");
    stack.push(handle);
    for (const edge of built.shares.get(handle) ?? []) {
      if (!built.nodes.has(edge.to)) continue;
      const found = walk(edge.to);
      if (found !== null) return found;
    }
    stack.pop();
    state.set(handle, "closed");
    return null;
  };

  for (const handle of built.handles) {
    const found = walk(handle);
    if (found !== null) return found;
  }
  return null;
}

/**
 * Every invariant of one record, in code order, each carrying the offending
 * sequence's span.
 *
 * The order is deliberate: the vocabulary checks (RN205–RN207) read one
 * sequence at a time and the graph checks (RN201–RN204, RN208) read the whole
 * record, but they are reported together and sorted by span so a reader sees
 * the document's own order.
 */
export function checkRecord(graph: RenownGraph): readonly InvariantDiagnostic[] {
  const found: InvariantDiagnostic[] = [];
  const built = influenceGraph(graph);

  // RN205 — a reserved output rag, anywhere in the document, written or meta.
  for (const id of graph.ragIds) {
    const tree = metaTree(graph, id);
    if (!RESERVED_OUTPUT_RAGS.includes(tree.name)) continue;
    found.push(
      diagnostic(
        "RN205",
        `\`^${tree.name}\` is a reserved output rag: a record may not write it, because it is what the fold produces`,
        spanOf(graph, id),
      ),
    );
  }

  // RN206 / RN207 — the closed sets, per text sequence.
  for (const id of textSequences(graph)) {
    for (const pair of writtenTags(graph, id)) {
      if (pair.name === "mem") {
        const kind = metaTree(graph, pair.occurrence).children[0]?.name ?? null;
        if (kind === null) {
          found.push(diagnostic("RN206", "`^mem` carries no kind; the seven are thought, decision, result, outcome, attention, like, ruling", spanOf(graph, pair.occurrence)));
        } else if (!MEM_KINDS.includes(kind)) {
          found.push(diagnostic("RN206", `\`^mem(${kind})\` is outside the seven kinds: ${MEM_KINDS.join(", ")}`, spanOf(graph, pair.occurrence)));
        }
      }
      if (pair.name === "value-kind") {
        const kind = metaTree(graph, pair.occurrence).children[0]?.name ?? null;
        if (kind === null || canonicalValueKind(kind) === null) {
          found.push(
            diagnostic(
              "RN207",
              `\`^value-kind(${kind ?? ""})\` is outside the closed, permanent set; a kind that was never ratified cannot mint`,
              spanOf(graph, pair.occurrence),
            ),
          );
        }
      }
    }
  }

  // RN203 / RN204 / RN208 — per edge.
  for (const [from, edges] of built.shares) {
    const declarer = built.nodes.get(from);
    for (const edge of edges) {
      const target = declarer !== undefined ? resolveTarget(built, declarer.house, edge.to) : built.nodes.get(edge.to);
      if (target === undefined) {
        found.push(diagnostic("RN203", `\`^influence(${edge.to})\` resolves to no \`^mem\` or \`^moir\` in this record`, edge.span));
      } else if (declarer !== undefined && declarer.house !== target.house) {
        found.push(
          diagnostic(
            "RN203",
            `\`^influence(${edge.to})\` names a node in house \`${target.house ?? "(none)"}\`, but \`${from}\` is in house \`${declarer.house ?? "(none)"}\`; value is per-house and never pooled`,
            edge.span,
          ),
        );
      }

      if (edge.share === null) {
        found.push(diagnostic("RN204", `\`^influence(${edge.to})\` carries no share; an edge without a share is not a declaration`, edge.span));
      } else if (compareShare(edge.share, ZERO_SHARE) < 0 || compareShare(edge.share, ONE_SHARE) > 0) {
        found.push(
          diagnostic(
            "RN204",
            `the share ${formatShare(edge.share)} on \`^influence(${edge.to})\` lies outside the closed unit interval`,
            edge.span,
          ),
        );
      }

      if (
        target !== undefined &&
        declarer !== undefined &&
        declarer.at !== null &&
        target.at !== null &&
        BigInt(target.at) >= BigInt(declarer.at)
      ) {
        found.push(
          diagnostic(
            "RN208",
            `\`${from}\` at ${declarer.at} declares influence on \`${edge.to}\` at ${target.at}: value flows strictly backward, and an edge that does not breaks the order the fold evaluates in`,
            edge.span,
          ),
        );
      }
    }
  }

  // RN202 — per row.
  for (const [from, edges] of built.shares) {
    let sum: Rational = ZERO_SHARE;
    for (const edge of edges) if (edge.share !== null) sum = addShare(sum, edge.share);
    if (compareShare(sum, ONE_SHARE) > 0) {
      found.push(
        diagnostic(
          "RN202",
          `the shares declared by \`${from}\` sum to ${formatShare(sum)}, above one; a node cannot pass on more than it received`,
          built.nodes.get(from)?.span ?? null,
        ),
      );
    }
  }

  // RN201 — once per record, not once per node on the cycle.
  const cycle = firstCycle(built);
  if (cycle !== null) {
    found.push(
      diagnostic(
        "RN201",
        `the influence graph has a cycle: ${[...cycle, cycle[0]!].join(" -> ")}; no ordering of the carrier makes this share matrix triangular`,
        built.nodes.get(cycle[0]!)?.span ?? null,
      ),
    );
  }

  // RN209 — every node with no `^at` at all, not merely ones touching a
  // declared edge: a top-level outcome with no ^at and no edge is silently
  // dropped from every tide window today, with nothing else to catch it.
  // `nodesByHouse` gives one entry per (house, handle) pair, which is every
  // distinct node in a record RN210 has not already flagged.
  for (const node of built.nodesByHouse.values()) {
    if (node.at === null) {
      found.push(
        diagnostic(
          "RN209",
          `\`${node.handle}\` carries no \`^at\` at all; a node with no moment has no place in the topological order`,
          node.span,
        ),
      );
    }
  }

  // RN210 — the same `^handle` written more than once in the same house.
  // Reported for every occurrence past the first in a (house, handle) pair.
  const firstHandleOccurrence = new Map<string, SourceSpan | null>();
  for (const id of textSequences(graph)) {
    const handle = writtenSoleMeta(graph, id, "handle");
    if (handle === null) continue;
    const house = scopedSoleMeta(graph, id, "house");
    const key = nodeKey(house, handle);
    const span = spanOf(graph, id);
    if (!firstHandleOccurrence.has(key)) {
      firstHandleOccurrence.set(key, span);
      continue;
    }
    found.push(
      diagnostic(
        "RN210",
        `\`^handle(${handle})\` is declared more than once in house \`${house ?? "(none)"}\`; a handle must be unique within its house`,
        span,
      ),
    );
  }

  // RN211 — an `^about(<handle>)` names no `^mem` or `^moir` in this record.
  for (const id of textSequences(graph)) {
    for (const pair of writtenTags(graph, id)) {
      if (pair.name !== "about") continue;
      const targetHandle = metaTree(graph, pair.occurrence).children[0]?.name ?? null;
      if (targetHandle === null || built.nodes.has(targetHandle)) continue;
      found.push(
        diagnostic(
          "RN211",
          `\`^about(${targetHandle})\` resolves to no \`^mem\` or \`^moir\` in this record`,
          spanOf(graph, pair.occurrence),
        ),
      );
    }
  }

  // RN212 — `^corrects(<handle>)` names no `^mem(outcome)` in this record, in
  // the declarer's own house, at or before the declarer's own `^at`.
  for (const id of textSequences(graph)) {
    const declarerHouse = scopedSoleMeta(graph, id, "house");
    const declarerAt = scopedScalar(graph, id, "at");
    for (const pair of writtenTags(graph, id)) {
      if (pair.name !== "corrects") continue;
      const targetHandle = metaTree(graph, pair.occurrence).children[0]?.name ?? null;
      const span = spanOf(graph, pair.occurrence);
      if (targetHandle === null) continue;
      const target = resolveTarget(built, declarerHouse, targetHandle);
      if (target === undefined || target.house !== declarerHouse) {
        found.push(diagnostic("RN212", `\`^corrects(${targetHandle})\` resolves to no \`^mem(outcome)\` in this record`, span));
        continue;
      }
      if (target.kind !== "outcome") {
        found.push(
          diagnostic(
            "RN212",
            `\`^corrects(${targetHandle})\` names \`${targetHandle}\`, a \`^mem(${target.kind ?? "?"})\`, not a \`^mem(outcome)\`; only an outcome mints, so only an outcome can be corrected`,
            span,
          ),
        );
        continue;
      }
      if (declarerAt !== null && target.at !== null && BigInt(target.at) > BigInt(declarerAt)) {
        found.push(
          diagnostic(
            "RN212",
            `\`^corrects(${targetHandle})\` names an event at ${target.at}, after the declarer's own ${declarerAt}; a correction cannot correct an event that has not happened yet`,
            span,
          ),
        );
      }
    }
  }

  return found.sort((a, b) => (a.span?.startByte ?? Number.MAX_SAFE_INTEGER) - (b.span?.startByte ?? Number.MAX_SAFE_INTEGER));
}
