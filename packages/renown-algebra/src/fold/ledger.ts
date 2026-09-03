/**
 * `@soverain/renown-algebra` — `src/fold/ledger.ts`: the ledger (Arc/will)
 * algebra — a left fold over the reversed carrier that mints, flows, decays
 * and prints a tide, generalized from `fleet/src/will/{evaluator,tide,
 * attention,decay}.ts` to run over a renown record instead of a `WillStore`.
 *
 * {<Contract: `design-questions/one-substrate-fold.rn` §2 as amended (A1–A5),
 * `reviews/one-substrate-fold-design-verdict.rn` §5 constraints 1–9, plan
 * T2.2 under [ADR-0048]. ^contract ^t2-2 ^adr-0048>}
 *
 * {<**Why every node gets a will, not just "the principle".** The shipped
 * evaluator computes one scalar for one pinned `PrincipleRef`; this fold
 * generalizes that to every node in the carrier, because the memoir algebra
 * (`fold/memoir.ts`) ranks EVERY `^moir` by its own will (constraint 10), and
 * because a `^mem` can itself be an influence TARGET (a diamond's base, a
 * chain's link). The migration test then reads the ONE handle each corpus
 * fixture maps the fleet's principle onto and compares that node's numbers —
 * constraint 12 — while every other node's will is new surface this design
 * needed and the shipped evaluator never had to compute. ^decision ^per-node>}
 *
 * {<**Mint placement and edge inertness (§1, A3).** `resolveWork(node)` is
 * `^about(<handle>)` when written, else the node's own handle. A
 * `^mem(outcome)` mints its unit-scaled amount, under its own `^value-kind`,
 * at `resolveWork(node)`, depth zero. An outcome that carries `^about` has
 * its OWN outgoing `^influence` rags treated as inert (A3's literal scope —
 * "a `^mem(outcome)` carrying `^about(w)` ... its own influence rags are
 * inert"): every corpus outcome that writes `^about` also names that same
 * handle as its sole influence target, so the edge would be a second, empty
 * declaration of the very relationship `^about` already states. An outcome
 * that writes NO `^about` IS its own work (chain-of-four's `chain-four`,
 * `will-evaluator-backward.rn`'s `work-later`) and its outgoing edges flow
 * exactly as any other node's do — this is what makes a chain of length four
 * have three live edges rather than two. ^decision ^mint ^about ^a3>}
 *
 * {<**Flow, the mem/moir asymmetry (§2, A1).** For every surviving node not
 * excluded by the paragraph above, each outgoing `^influence` edge is walked:
 * onto a `^mem` target, the allocation is `share × hopAttenuation`, raises
 * the source's depth by one, and is dropped once the source depth is at or
 * above `maxDepth`; onto a `^moir` target, the allocation is the bare
 * `share`, raises no depth, and is added at every depth the source holds — a
 * `^moir` never declares its own outgoing edges (no corpus record does), so
 * its accumulator is a flat `ValueVector`, matching the shipped evaluator's
 * `principleComponents`. Processing runs latest-`^at`-first (the reversed
 * carrier): by the time a node is visited, every node that could still
 * propagate into it (declared later) has already been processed, so its
 * accumulator is complete before it propagates onward — `fleet/src/will/
 * evaluator.ts`'s own `orderedWorks` (revision descending) is the same rule
 * under a different name for "later". ^decision ^flow ^a1 ^order>}
 *
 * {<**Scalarization (§2, A2).** `will(node) = max(seed, seed + Σ_k weight_k ·
 * cap_k(component_k))`, cap symmetric at `±componentCaps[k]` where a cap is
 * pinned and unbounded otherwise; components are reported UNCAPPED.
 * ^decision ^scalarize ^a2>}
 *
 * {<**Potential (constraint 8).** `^mem(attention)` always, `^mem(like)` iff
 * `policy.likesFeedPotential`, contribute `r³` (`weakestTouchWeight`, ported
 * from `fleet/src/will/decay.ts`'s own derivation — `r·r·r`) to the pool at
 * `resolveWork(node)` for events strictly inside `(priorAsOf, asOf]`. The
 * pool carries decayed at `r` across tides iff `policy.potentialCarries`
 * (else it resets to zero every tide, matching the shipped `vanish`
 * behaviour). It converts at this tide's qualifying outcomes on the SAME
 * work — unit not `like`, raw declared amount strictly positive — as one
 * scalar added directly to `will` (never folded into a component), which is
 * what keeps T4's mint-recovery theorem true once potential exists.
 * ^decision ^potential ^constraint-8>}
 *
 * {<**Contact sheet (constraint 9).** Global to the house, keyed by
 * `resolveWork(node)`, over `^mem(outcome)` and `^mem(like)` nodes only (never
 * `^mem(attention)` — "two tables, not one"). Tier is `like` iff the node is
 * `^mem(like)` or carries `^unit(like)`; every other value-bearing node is
 * substantive. A like creates an entry at `r³` only when the subject is
 * absent and never renews on repetition; a substantive touch always writes
 * weight one and renews. Prior like-tier entries decay by `r` and drop below
 * `CONTACT_SHEET_FLOOR = 1/2²⁰`; prior substantive entries carry intact.
 * ^decision ^contact-sheet ^constraint-9>}
 *
 * {<**Correction (constraint 5).** `^corrects(<handle>)` supersedes its
 * target before any mint, when the target is an outcome in the same house
 * with `target.at ≤ corrector.at` — the record vocabulary has no sensitivity
 * field, so the fleet's fourth check ("not weaker in sensitivity") has
 * nothing to compare and is vacuously satisfied; noted as a gap, not silently
 * dropped. A superseded outcome contributes nothing to `m`; its own outgoing
 * edges (if it writes no `^about`) still flow, because supersession is about
 * the VALUE claim, not the declaring act — `will-evaluator-correction.rn`'s
 * `work-corrected` keeps its edge onto `b-and-w-thinking` after `theta`
 * supersedes its 10-usd mint. ^decision ^corrects ^constraint-5>}
 */
import { metaTree, writtenTags, type RagId, type RenownGraph, type SequenceId } from "@soverain/renown-core";
import {
  influenceGraph,
  canonicalValueKind,
  checkRecord,
  nodeKey,
  resolveTarget,
  writtenSoleMeta as soleMeta,
  type InfluenceGraph,
  type InfluenceNode,
} from "../influence.js";
import { add, bracketed, compare, divide, format, maximum, multiply, negate, rational, subtract, ZERO, ONE, type Rational } from "./rational.js";

// ─── r³, ported verbatim from fleet/src/will/decay.ts's derivation ──────────

/** `weakestTouchWeight`: what a like or an attention event weighs, r·r·r. ADR-0036 / the r³ fix. */
export function weakestTouchWeight(rate: Rational): Rational {
  return multiply(multiply(rate, rate), rate);
}

export const CONTACT_SHEET_FLOOR: Rational = rational(1, 1_048_576); // 1/2^20, fleet/src/will/tide.ts's representable floor
export const SUBSTANTIVE_TOUCH_WEIGHT: Rational = ONE;

// ─── Policy: every pinned input, printed beside the rate (constraint 4, 15) ─

export type ValueVector = Partial<Record<string, Rational>>;

/** `fleet/src/will/tide.ts`'s `shadowTidePolicy` signal-weight table, ported. */
export const SHADOW_SIGNAL_WEIGHTS: Readonly<Record<string, Rational>> = Object.freeze({
  "realized-net-revenue": rational(2),
  "qualified-usage": ONE,
  "explicit-acceptance": ONE,
  "verified-reuse": ONE,
  deployment: ONE,
  "downstream-citation": rational(1, 2),
  subscription: ONE,
  rsvp: ONE,
  "tool-download": ONE,
  refund: rational(-1),
  revert: rational(-1),
  correction: ZERO,
});

export interface LedgerPolicy {
  /** Never carried from tide to tide; the fold's zero-value baseline. */
  readonly sourceSeed: Rational;
  /** Read by `^value-kind`, never by the record — constraint 6. */
  readonly signalWeights: Readonly<Record<string, Rational>>;
  /** Symmetric cap per `^value-kind`; absent = uncapped. */
  readonly componentCaps: Readonly<Partial<Record<string, Rational>>>;
  /** Per `^unit`; `"auto"` derives it from the record's own units, `like` -> 0, else -> 1 (`shadowTidePolicy`'s own rule). */
  readonly unitScales: Readonly<Record<string, Rational>> | "auto";
  /** β — pinned, printed beside r; open-F1 in the design verdict. */
  readonly hopAttenuation: Rational;
  /** Pinned, printed beside r. */
  readonly maxDepth: number;
  /** open-F2: a like also accumulates potential. Default false — every migration fixture reproduces byte-identically. */
  readonly likesFeedPotential: boolean;
  /** open-F3: unconverted potential carries decayed rather than vanishing. Default false — the migration fixtures predate the amendment. */
  readonly potentialCarries: boolean;
}

/**
 * {<`shadowTidePolicy`-equivalent defaults for sourceSeed, β, maxDepth --
 * but `likesFeedPotential` and `potentialCarries` default to TRUE, per
 * `design-questions/a2-likes-feed-potential.rn` and
 * `design-questions/a3-potential-carries-across-tides.rn`'s own
 * `defaultIfUnanswered` lines (both "A", the design's §8 recommendation) and
 * the design's own ruled §8: "true for new houses" -- these are the
 * defaults a NEW house gets. Every historical fixture predates the
 * 2026-09-02 amendment and must pin BOTH false explicitly to reproduce the
 * fleet's numbers byte for byte (a2's own words: "every migration fixture
 * pins the per-house field likesFeedPotential to false") -- gated by the
 * migration test doing exactly that on every one of its nine `tide()` calls,
 * not by the default. ^decision ^a2 ^a3 ^default-true>}
 */
export const DEFAULT_POLICY: LedgerPolicy = Object.freeze({
  sourceSeed: ZERO,
  signalWeights: SHADOW_SIGNAL_WEIGHTS,
  componentCaps: {},
  unitScales: "auto",
  hopAttenuation: rational(1, 2),
  maxDepth: 4,
  likesFeedPotential: true,
  potentialCarries: true,
});

function resolvePolicy(graph: RenownGraph, overrides?: Partial<LedgerPolicy>): LedgerPolicy {
  const merged: LedgerPolicy = { ...DEFAULT_POLICY, ...overrides };
  if (merged.unitScales !== "auto") return merged;
  const units = new Set<string>();
  for (const id of graph.sequences.keys()) {
    if (graph.ragIds.has(id as RagId)) continue;
    for (const pair of writtenTags(graph, id as SequenceId)) {
      if (pair.name !== "unit") continue;
      const name = metaTree(graph, pair.occurrence).children[0]?.name;
      if (name !== undefined) units.add(name);
    }
  }
  const derived: Record<string, Rational> = {};
  for (const unit of units) derived[unit] = unit === "like" ? ZERO : ONE;
  return { ...merged, unitScales: derived };
}

// ─── Reading a node's own value fields ───────────────────────────────────────
//
// {<`soleMeta` (the `^<rag>(<name>)` reader) and `nodeKey`/the house-scoped
// resolver are `influence.ts`'s own `writtenSoleMeta`/`nodeKey`/
// `resolveTarget`, exported from there rather than ported a second time here
// -- the gate's cleanup finding: one definition each, not three. `nodeFor`
// below is kept as a locally-named alias so every call site downstream reads
// the same as it did before this change. ^decision ^dedup ^one-definition>}

function amountOf(graph: RenownGraph, sequence: SequenceId): Rational | null {
  for (const pair of writtenTags(graph, sequence)) {
    if (pair.name !== "amount") continue;
    const tree = metaTree(graph, pair.occurrence);
    const n = tree.children.find((child) => child.name === "n")?.modifier;
    const d = tree.children.find((child) => child.name === "d")?.modifier;
    if (n === null || n === undefined || n.kind !== "scalar" || d === null || d === undefined || d.kind !== "scalar") return null;
    return rational(BigInt(n.value), BigInt(d.value));
  }
  return null;
}

/** `influence.ts#resolveTarget`, house-scoped-first: own house's `nodesByHouse` entry, any house second (T1's A2). */
function nodeFor(built: InfluenceGraph, declarerHouse: string | null, handle: string): InfluenceNode | undefined {
  return resolveTarget(built, declarerHouse, handle);
}

export interface AboutScopeDiagnostic {
  readonly handle: string;
  readonly aboutHandle: string;
  readonly declaringHouse: string | null;
  readonly resolvedHouse: string | null | "unresolved";
  readonly message: string;
}

export interface HandleScopeDiagnostic {
  readonly handle: string;
  readonly houses: readonly (string | null)[];
  readonly message: string;
}

export interface DuplicateTargetDiagnostic {
  readonly handle: string;
  readonly target: string;
  readonly message: string;
}

export interface OutcomeEdgeDiagnostic {
  readonly handle: string;
  readonly aboutHandle: string;
  readonly message: string;
}

/**
 * {<**AMENDMENT C, third gate pass — one graph build, one `^about`
 * resolution, per `tide()` call.** Before this, `^about` was resolved into
 * three MODULE-LEVEL mutable lets (`aboutCache`, `refusedAbout`, `hasAbout`)
 * primed by `primeAboutCache`, which every one of `checkAboutScope`,
 * `buildContext` and `tide()` called independently — each of THOSE also
 * called `influenceGraph(graph)` fresh — so one `tide()` call rebuilt the
 * graph roughly nine times (the four fold-specific checks, `tide()` itself,
 * and the two `evaluateAt` calls it made, each via their own `buildContext`)
 * and re-ran the `^about` resolution loop four times. Module-level state
 * also made the fold non-re-entrant: two concurrent folds would clobber each
 * other's cache. `FoldGraph` is the fix: `influenceGraph` runs ONCE, in
 * `prepareFoldGraph`, into an object threaded through every check and
 * through the fold itself — `checkAboutScope` and the old
 * `primeAboutCache` were the SAME resolution loop under two names; there is
 * now exactly one, `prepareFoldGraph` itself, and `checkAboutScope` reads
 * its `refusedAbout` set rather than re-deriving it. The four public
 * `check*` functions keep their original `(graph: RenownGraph)` signature
 * for standalone callers (each is a thin `prepareFoldGraph` + a `*On`
 * variant that takes the shared object); `assertFoldable` and `tide()` build
 * ONE `FoldGraph` and pass it to the `*On` variants directly. ^decision
 * ^amendment-c ^one-build ^re-entrant>}
 */
export interface FoldGraph {
  readonly graph: RenownGraph;
  readonly built: InfluenceGraph;
  /** Resolved `^about` target handle, house-scoped-first; `null` when absent OR refused (see `refusedAbout`). */
  readonly about: ReadonlyMap<string, string | null>;
  /** Declaring handles whose `^about` failed to resolve within their own house. */
  readonly refusedAbout: ReadonlySet<string>;
  /** Declaring handles that WRITE `^about` at all, valid or refused — A3's inertness rule keys off presence, not validity. */
  readonly hasAbout: ReadonlySet<string>;
}

export function prepareFoldGraph(graph: RenownGraph): FoldGraph {
  const built = influenceGraph(graph);
  const about = new Map<string, string | null>();
  const refusedAbout = new Set<string>();
  const hasAbout = new Set<string>();
  for (const handle of built.handles) {
    const node = built.nodes.get(handle)!;
    const aboutHandle = soleMeta(graph, node.sequence, "about");
    if (aboutHandle === null) {
      about.set(handle, null);
      continue;
    }
    hasAbout.add(handle);
    const inHouse = built.nodesByHouse.get(nodeKey(node.house, aboutHandle));
    if (inHouse !== undefined) about.set(handle, inHouse.handle);
    else {
      about.set(handle, null);
      refusedAbout.add(handle);
    }
  }
  return { graph, built, about, refusedAbout, hasAbout };
}

/**
 * {<T1's RN211 resolves `^about` by BARE handle, unlike RN203 (`^influence`)
 * and RN212 (`^corrects`), which resolve house-scoped — so a `^about` naming
 * only ANOTHER house's node passes `checkRecord` today. This fold's mint
 * placement rule ("the work a mem engages is `^about(<handle>)` when
 * written, else the mem's own handle") must not silently attribute a work's
 * mint, potential or contact-sheet touch to a node in a house it does not
 * belong to — "value is per-house and never pooled" (RN203's own message) is
 * exactly the property a cross-house `^about` would violate. This is the
 * standalone precondition check that closes the gap `checkRecord` leaves:
 * run it alongside `checkRecord(graph)` before folding. ^decision ^about
 * ^cross-house ^gap-closed>}
 */
function checkAboutScopeOn(fg: FoldGraph): readonly AboutScopeDiagnostic[] {
  const found: AboutScopeDiagnostic[] = [];
  for (const handle of fg.refusedAbout) {
    const node = fg.built.nodes.get(handle)!;
    const aboutHandle = soleMeta(fg.graph, node.sequence, "about")!; // non-null: membership in refusedAbout implies hasAbout
    const anyHouse = fg.built.nodes.get(aboutHandle);
    found.push({
      handle,
      aboutHandle,
      declaringHouse: node.house,
      resolvedHouse: anyHouse?.house ?? "unresolved",
      message:
        anyHouse === undefined
          ? `\`^about(${aboutHandle})\` resolves to no \`^mem\` or \`^moir\` in this record`
          : `\`^about(${aboutHandle})\` names a node in house \`${anyHouse.house ?? "(none)"}\`, but \`${handle}\` is in house \`${node.house ?? "(none)"}\`; value is per-house and never pooled`,
    });
  }
  return found.sort((a, b) => a.handle.localeCompare(b.handle));
}

export function checkAboutScope(graph: RenownGraph): readonly AboutScopeDiagnostic[] {
  return checkAboutScopeOn(prepareFoldGraph(graph));
}

/**
 * {<**AMENDMENT 2 of the second gate pass.** Every accumulator this file
 * builds (`mint`, `memAcc`, `moirAcc`, and the `TideRecord.nodes` this
 * module hands back) is keyed by BARE handle — the `^multi-house-gap` note
 * in `propagate` names it. `influence.ts`'s own `shares` map is ALSO keyed
 * by bare handle (its declaring side), so a record where two DIFFERENT
 * houses legally reuse one handle (legal: RN210 scopes uniqueness to a
 * house, not to the record) would have those two houses' accumulations
 * SILENTLY POOL into one bucket — precisely the property "value is per-house
 * and never pooled" (RN203's own words) forbids. Rather than the mechanical
 * rekey of every accumulator to `nodeKey(house, handle)` (T3.1's job, the
 * `^multi-house-gap` note already names it), this is a PRECONDITION: one
 * loop over `nodesByHouse`, grouping by bare handle, refusing any record
 * where a bare handle recurs across more than one distinct house. Run it
 * alongside `checkRecord` and `checkAboutScope` before folding — `tide()`
 * and `evaluate()` do (below). ^decision ^amendment-2 ^multi-house
 * ^precondition>}
 */
function checkHandleScopeOn(built: InfluenceGraph): readonly HandleScopeDiagnostic[] {
  const housesByHandle = new Map<string, Set<string | null>>();
  for (const node of built.nodesByHouse.values()) {
    const houses = housesByHandle.get(node.handle) ?? new Set<string | null>();
    houses.add(node.house);
    housesByHandle.set(node.handle, houses);
  }
  const found: HandleScopeDiagnostic[] = [];
  for (const [handle, houses] of housesByHandle) {
    if (houses.size <= 1) continue;
    const houseList = [...houses].sort((a, b) => (a ?? "").localeCompare(b ?? ""));
    found.push({
      handle,
      houses: houseList,
      message: `\`^handle(${handle})\` is declared in ${String(houses.size)} different houses (${houseList.map((h) => `\`${h ?? "(none)"}\``).join(", ")}); this fold keys its accumulators by bare handle and would silently pool them — value is per-house and never pooled`,
    });
  }
  return found.sort((a, b) => a.handle.localeCompare(b.handle));
}

export function checkHandleScope(graph: RenownGraph): readonly HandleScopeDiagnostic[] {
  return checkHandleScopeOn(influenceGraph(graph));
}

/**
 * {<**AMENDMENT 3, RN214, of the second gate pass.** "One edge per
 * declarer-target pair" — the design's own line 78 wanted this
 * (`design-questions/one-substrate-fold.rn` §2, "one edge per (declarer,
 * target) pair is the record's rule, and a repeat is a diagnostic") but
 * T1's shipped `RN210` turned out to mean something else (`handle-duplicate`
 * — two SEQUENCES sharing one `^handle`, not two EDGES from one declarer
 * onto one target) — the discrepancy this task noted and deferred to T1's
 * own numbering being authoritative. This fold owns the check the design
 * actually wanted, under a number T1 has not used (`RN214`; T1 is at RN212,
 * the design's own opens are RN213-215 for unrelated things — this is
 * this fold's precondition, not a `checkRecord` code, and is named RN214
 * only so the design's citation resolves to something real). Duplicate
 * edges are read straight off `influenceGraph`'s own `shares` map, which
 * already unions every `^influence` occurrence on a sequence, so a repeat
 * within one occurrence's list and a repeat across two occurrences are
 * caught the same way. ^decision ^amendment-3 ^rn214>}
 */
function checkDuplicateTargetsOn(built: InfluenceGraph): readonly DuplicateTargetDiagnostic[] {
  const found: DuplicateTargetDiagnostic[] = [];
  for (const [handle, edges] of built.shares) {
    const seen = new Set<string>();
    for (const edge of edges) {
      if (seen.has(edge.to)) {
        found.push({
          handle,
          target: edge.to,
          message: `\`${handle}\` declares influence on \`${edge.to}\` more than once; one edge per declarer-target pair (RN214)`,
        });
      }
      seen.add(edge.to);
    }
  }
  return found;
}

export function checkDuplicateTargets(graph: RenownGraph): readonly DuplicateTargetDiagnostic[] {
  return checkDuplicateTargetsOn(influenceGraph(graph));
}

/**
 * {<**AMENDMENT 3, A3's outcome-edge check, of the second gate pass.** A3
 * (design §1, verdict constraint 3) reads an outcome-with-`^about`'s OWN
 * `^influence` rags as inert — a silent no-op, not a refusal. This
 * precondition makes the shape a REFUSAL instead: an outcome carrying
 * `^about` may not also write `^influence` at all. T1's own corpus (A8 of
 * its amendment round) already dropped every such redundant rag from the
 * re-expressed fixtures, so this check is not a change in behaviour for any
 * fixture this task owns — it closes the shape off at the door rather than
 * silently tolerating it, matching the letter of A3 rather than the
 * permissive reading of it. `evaluateAt`'s own `inert` handling stays as
 * defense in depth for a caller that skipped this precondition. ^decision
 * ^amendment-3 ^a3 ^outcome-edge>}
 */
function checkOutcomeEdgesOn(fg: FoldGraph): readonly OutcomeEdgeDiagnostic[] {
  const { built } = fg;
  const found: OutcomeEdgeDiagnostic[] = [];
  for (const handle of fg.hasAbout) {
    const node = built.nodes.get(handle)!;
    if (node.kind !== "outcome") continue;
    if ((built.shares.get(handle) ?? []).length === 0) continue;
    const aboutHandle = soleMeta(fg.graph, node.sequence, "about")!;
    found.push({
      handle,
      aboutHandle,
      message: `\`${handle}\` is a \`^mem(outcome)\` carrying \`^about(${aboutHandle})\` and also writing \`^influence\`; an outcome that redirects its mint via \`^about\` may not also declare an edge of its own (A3)`,
    });
  }
  return found.sort((a, b) => a.handle.localeCompare(b.handle));
}

export function checkOutcomeEdges(graph: RenownGraph): readonly OutcomeEdgeDiagnostic[] {
  return checkOutcomeEdgesOn(prepareFoldGraph(graph));
}

/**
 * {<**AMENDMENT 3's third clause.** `tide()` and `evaluate()` run every
 * precondition this package's checks cover — `checkRecord` (T1's RN2xx),
 * `checkAboutScope`, `checkHandleScope`, `checkDuplicateTargets` (RN214) and
 * `checkOutcomeEdges` (A3) — and throw, naming every violation, rather than
 * documenting that a caller must run them first. `evaluateAt` stays callable
 * directly without this gate (it is `tide()`'s own building block, called
 * twice per tide for the freshMint diff, and re-validating a graph that
 * `tide()` already validated on every internal call would be wasted work);
 * a caller reaching `evaluateAt` directly is assumed to already be behind
 * `tide()`'s gate or to be a test that constructs its precondition
 * deliberately (as several in `fold-properties.test.ts` do, to exercise
 * `evaluateAt` under a graph shape `tide()` would refuse). `assertFoldable`
 * builds its OWN `FoldGraph` (a caller running it standalone, ahead of a
 * separate `tide()` call, pays two builds total — `tide()` itself takes an
 * already-built one via `assertFoldableOn`, paying only one). ^decision
 * ^amendment-3 ^precondition-enforced>}
 */
function assertFoldableOn(fg: FoldGraph): void {
  const violations = [
    ...checkRecord(fg.graph).map((d) => `${d.code}: ${d.message}`),
    ...checkAboutScopeOn(fg).map((d) => d.message),
    ...checkHandleScopeOn(fg.built).map((d) => d.message),
    ...checkDuplicateTargetsOn(fg.built).map((d) => d.message),
    ...checkOutcomeEdgesOn(fg).map((d) => d.message),
  ];
  if (violations.length > 0) {
    throw new Error(`record is not foldable — ${String(violations.length)} violation(s): ${violations.join("; ")}`);
  }
}

export function assertFoldable(graph: RenownGraph): void {
  assertFoldableOn(prepareFoldGraph(graph));
}

function correctsOf(graph: RenownGraph, node: InfluenceNode): string | null {
  return soleMeta(graph, node.sequence, "corrects");
}

const atOf = (node: InfluenceNode): bigint | null => (node.at === null ? null : BigInt(node.at));

// ─── One full-ledger evaluation at a cutoff, every node's will and components ─

export interface NodeEvaluation {
  readonly will: Rational;
  readonly components: ValueVector; // uncapped
}

export interface LedgerSnapshot {
  readonly atCutoff: string;
  readonly nodes: ReadonlyMap<string, NodeEvaluation>;
}

interface Accumulated {
  /** `^mem` targets: depth -> kind -> Rational. `^moir` targets: flat, always depth 0. */
  readonly depths: Map<number, ValueVector>;
}

function addComponent(vector: ValueVector, kind: string, value: Rational): void {
  vector[kind] = add(vector[kind] ?? ZERO, value);
}

function addVector(target: ValueVector, source: ValueVector, scale: Rational): void {
  for (const [kind, value] of Object.entries(source)) if (value !== undefined) addComponent(target, kind, multiply(value, scale));
}

/**
 * The full-ledger fold at one cutoff: every surviving node's `(depth -> kind
 * -> Rational)` accumulator, then scalarized per node. Corresponds to one
 * call of `fleet/src/will/evaluator.ts#evaluateWill`, generalized off one
 * principle onto every node.
 */
interface GraphContext {
  readonly built: InfluenceGraph;
  readonly surviving: ReadonlySet<string>;
  readonly inert: ReadonlySet<string>;
  readonly superseded: ReadonlySet<string>;
}

/**
 * Everything a cutoff decides, once: which nodes exist yet, which outcomes a
 * `^corrects` has superseded, and whose own outgoing edges are inert (A3).
 * Shared by `evaluateAt` (the value-kind mint) and `flowPotential` (BLOCK 1
 * below) so a converted-potential flow sees exactly the same graph a mint
 * would at the same cutoff. Takes an already-built `FoldGraph` (AMENDMENT C)
 * rather than a bare `RenownGraph`, so calling this a second time for a
 * second cutoff (`tide()`'s baseline snapshot) does not re-run
 * `influenceGraph` or `^about` resolution — only the cheap, cutoff-dependent
 * set computation below is redone.
 */
function buildContext(fg: FoldGraph, cutoffAt: string): GraphContext {
  const { built } = fg;
  const cutoff = BigInt(cutoffAt);

  const surviving = new Set<string>();
  for (const handle of built.handles) {
    const node = built.nodes.get(handle)!;
    const at = atOf(node);
    if (at !== null && at <= cutoff) surviving.add(handle);
  }

  // Corrections: an outcome carrying `^corrects(<target>)` supersedes the
  // target's mint (same house, target is an outcome, corrector not earlier).
  const superseded = new Set<string>();
  for (const handle of surviving) {
    const node = built.nodes.get(handle)!;
    if (node.kind !== "outcome") continue;
    const targetHandle = correctsOf(fg.graph, node);
    if (targetHandle === null) continue;
    // RN212 (T1's amended influence.ts) already guarantees this resolves to
    // an outcome in the declarer's own house at or before the declarer's own
    // `^at` — `checkRecord(graph)` is this fold's precondition, so a record
    // that reached here already passed RN212. `target === undefined` and the
    // three re-checks below are defense in depth for a caller that skipped
    // the precondition, not something a valid record can fail.
    const target = nodeFor(built, node.house, targetHandle);
    if (target === undefined || !surviving.has(target.handle) || target.kind !== "outcome") continue;
    if (target.house !== node.house) continue;
    const targetAt = atOf(target);
    const correctorAt = atOf(node);
    if (targetAt === null || correctorAt === null || correctorAt < targetAt) continue;
    superseded.add(target.handle);
  }

  // Whether a node's own outgoing edges are inert (A3: outcome + `^about`,
  // keyed off the rag's PRESENCE — `hasAbout` — not whether it resolved).
  const inert = new Set<string>();
  for (const handle of surviving) {
    const node = built.nodes.get(handle)!;
    if (node.kind === "outcome" && fg.hasAbout.has(handle)) inert.add(handle);
  }

  return { built, surviving, inert, superseded };
}

/** An outcome's unit-scaled amount, under its own `^value-kind`, seeded at resolveWork(node), depth zero. */
function seedMint(fg: FoldGraph, context: GraphContext, policy: LedgerPolicy): Map<string, ValueVector> {
  const { surviving, superseded } = context;
  const mint = new Map<string, ValueVector>();
  for (const handle of surviving) {
    const node = fg.built.nodes.get(handle)!;
    if (node.kind !== "outcome" || superseded.has(handle)) continue;
    const valueKindRaw = soleMeta(fg.graph, node.sequence, "value-kind");
    const valueKind = valueKindRaw === null ? null : canonicalValueKind(valueKindRaw);
    const unit = soleMeta(fg.graph, node.sequence, "unit");
    const amount = amountOf(fg.graph, node.sequence);
    if (valueKind === null || unit === null || amount === null) continue;
    const scale = policy.unitScales === "auto" ? undefined : policy.unitScales[unit];
    if (scale === undefined) continue; // an unconfigured unit contributes nothing, same failure shape as the fleet's "unconfigured unit"
    const work = resolveWorkOf(fg, handle);
    if (work === null) continue; // a refused cross-house `^about` (checkAboutScope's diagnostic): the mint lands nowhere rather than the wrong house
    const vector = mint.get(work) ?? {};
    addComponent(vector, valueKind, multiply(amount, scale));
    mint.set(work, vector);
  }
  return mint;
}

/**
 * Propagates an arbitrary per-work seed `ValueVector` through the graph — a
 * `^mem` target's hop is attenuated by β and depth-incremented (dropped past
 * `maxDepth`); a `^moir` target's hop is bare and receives every depth the
 * source holds (A1) — and returns the FLATTENED (summed across depth),
 * UNWEIGHTED, UNCAPPED vector at every surviving node. Weighting and capping
 * (A2's scalarization) is the caller's business, done per-kind AFTER this
 * returns — which is what lets `flowPotential` below read its pseudo-kind
 * straight off the flattened vector with neither applied (BLOCK 1: converted
 * potential is kind-less, unweighted, uncapped, and travels the edges like a
 * mint). `evaluateAt` and `flowPotential` are this function's only two
 * callers, seeded from `seedMint` and from a converted-potential map
 * respectively — one traversal shape, two seeds. ^decision ^shared-flow>}
 */
function propagate(context: GraphContext, seed: ReadonlyMap<string, ValueVector>, policy: LedgerPolicy): ReadonlyMap<string, ValueVector> {
  const { built, surviving, inert } = context;

  // The accumulator: mem targets keep a depth map; moir targets are flat.
  const memAcc = new Map<string, Accumulated>();
  const moirAcc = new Map<string, ValueVector>();
  for (const handle of surviving) {
    const node = built.nodes.get(handle)!;
    const own = seed.get(handle) ?? {};
    if (node.kind === "moir") moirAcc.set(handle, { ...own });
    else memAcc.set(handle, { depths: new Map([[0, { ...own }]]) });
  }

  // Reverse-order traversal: latest `^at` first, so a node's own accumulator
  // is complete (nothing later can still propagate in) before it propagates.
  // Built from `nodesByHouse` (complete: one entry per actual node), not
  // `nodes` (first-occurrence-wins by bare handle, which would silently skip
  // a SECOND house's node sharing that handle) — see the `^multi-house-gap`
  // note below for the remaining limitation this does not close.
  const reversedOrder = [...built.order].reverse();
  const handleOfSequence = new Map<SequenceId, string>();
  for (const node of built.nodesByHouse.values()) handleOfSequence.set(node.sequence, node.handle);

  for (const sequenceId of reversedOrder) {
    const handle = handleOfSequence.get(sequenceId);
    if (handle === undefined || !surviving.has(handle) || inert.has(handle)) continue;
    // {<^multi-house-gap: every downstream accumulator in this function
    // (`memAcc`, `moirAcc`, `surviving`, `inert`, and `nodes` in the
    // returned `TideRecord`) is keyed by BARE handle, not by `nodeKey(house,
    // handle)`. Every corpus fixture and every fold test this task built is
    // single-house, where that is exact; a genuine multi-house record with a
    // handle reused across two houses (legal under RN210, which scopes
    // uniqueness to one house) would have its two same-handle nodes'
    // accumulations collide here. `nodeFor` above resolves a REFERENCE
    // (an edge's `to`, a `^corrects` target) house-scoped-first, correctly,
    // but the accumulator maps this function builds do not carry a
    // per-house identity the way `nodesByHouse` does. Closing this is a
    // mechanical rekey of every map in this function to `nodeKey(node.house,
    // node.handle)`, including the public `TideRecord.nodes` surface (which
    // would then need every caller, migration and property test alike, to
    // read it house-scoped too) — left as a named gap rather than a
    // half-migrated key scheme, since no fixture this task owns exercises
    // two houses in one record. ^decision ^gap ^multi-house>}
    const node = built.nodes.get(handle)!;
    const edges = built.shares.get(handle) ?? [];
    const sourceMem = memAcc.get(handle);
    const sourceMoir = moirAcc.get(handle);
    for (const edge of edges) {
      if (edge.share === null) continue;
      const target = nodeFor(built, node.house, edge.to);
      if (target === undefined || !surviving.has(target.handle)) continue;
      if (target.kind === "moir") {
        const targetVector = moirAcc.get(target.handle) ?? {};
        if (sourceMem) for (const vector of sourceMem.depths.values()) addVector(targetVector, vector, edge.share);
        if (sourceMoir) addVector(targetVector, sourceMoir, edge.share); // a moir declaring onto another moir: same bare rule
        moirAcc.set(target.handle, targetVector);
      } else {
        const targetAcc = memAcc.get(target.handle) ?? { depths: new Map() };
        const scale = multiply(edge.share, policy.hopAttenuation);
        if (sourceMem) {
          for (const [depth, vector] of sourceMem.depths) {
            if (depth >= policy.maxDepth) continue;
            const targetVector = targetAcc.depths.get(depth + 1) ?? {};
            addVector(targetVector, vector, scale);
            targetAcc.depths.set(depth + 1, targetVector);
          }
        }
        if (sourceMoir) {
          // A moir never declares influence in this corpus; kept total for a future record that does, at depth 1.
          const targetVector = targetAcc.depths.get(1) ?? {};
          addVector(targetVector, sourceMoir, scale);
          targetAcc.depths.set(1, targetVector);
        }
        memAcc.set(target.handle, targetAcc);
      }
    }
  }

  const flat = new Map<string, ValueVector>();
  for (const handle of surviving) {
    const vector: ValueVector = {};
    const mem = memAcc.get(handle);
    const moir = moirAcc.get(handle);
    if (mem) for (const v of mem.depths.values()) addVector(vector, v, ONE);
    if (moir) addVector(vector, moir, ONE);
    flat.set(handle, vector);
  }
  return flat;
}

/** The actual work, given an already-built `FoldGraph` and `GraphContext` — `tide()`'s own call, avoiding a fresh `influenceGraph` rebuild per snapshot; returns just the per-node map, since a bare `LedgerSnapshot`'s `atCutoff` is the caller's to attach. */
function evaluateAtOn(fg: FoldGraph, context: GraphContext, policy: LedgerPolicy): ReadonlyMap<string, NodeEvaluation> {
  const mint = seedMint(fg, context, policy);
  const flattened = propagate(context, mint, policy);

  // Scalarize every surviving node (A2): weighted and capped per kind, here and ONLY here.
  const nodes = new Map<string, NodeEvaluation>();
  for (const handle of context.surviving) {
    const flat = flattened.get(handle) ?? {};
    let scalar = policy.sourceSeed;
    for (const [kind, component] of Object.entries(flat)) {
      if (component === undefined) continue;
      const cap = policy.componentCaps[kind];
      const capped = cap === undefined ? component : compare(component, cap) > 0 ? cap : compare(component, negate(cap)) < 0 ? negate(cap) : component;
      const weight = policy.signalWeights[kind] ?? ZERO;
      scalar = add(scalar, multiply(capped, weight));
    }
    scalar = maximum(policy.sourceSeed, scalar);
    nodes.set(handle, { will: scalar, components: flat });
  }

  return nodes;
}

export function evaluateAt(graph: RenownGraph, cutoffAt: string, policy: LedgerPolicy): LedgerSnapshot {
  const fg = prepareFoldGraph(graph);
  const context = buildContext(fg, cutoffAt);
  return { atCutoff: cutoffAt, nodes: evaluateAtOn(fg, context, policy) };
}

/**
 * {<**BLOCK 1 of the second gate pass.** Converted potential is not a
 * value-kind component (constraint 7: "never folded silently into a
 * component") but it DOES travel the same edges a mint does — the gate's
 * finding, against `fleet/test/will-tide.test.ts:275` and the fleet code run
 * directly over the corrected fixture: `attentionMint` and `will` are both
 * 1/4 and 5/4 at the PRINCIPLE `renown-first-search`, not at the work the
 * attention landed on. `POTENTIAL_KIND` is a reserved pseudo-kind that rides
 * through the exact same `propagate` traversal a real mint uses — attenuated
 * by β and depth-incremented over a `^mem` hop, bare and depth-unbounded
 * over a `^moir` hop (A1) — and is read back UNWEIGHTED and UNCAPPED
 * (`evaluateAt`'s scalarization loop never sees it, because `flowPotential`
 * reads `propagate`'s flattened output directly rather than scalarizing).
 * No corpus fixture has an attention-fed work whose principle is reached
 * through an ATTENUATED `^mem` hop rather than a bare `^moir` one — every
 * re-expressed fixture's attention sits one bare hop from its principle — so
 * that specific case (does potential attenuate through a `^mem` hop the same
 * way a component does) is this fold's own consistent extrapolation of A1,
 * pinned by no fixture, not a verified fact. ^decision ^block-1 ^potential
 * -flows ^pinned-by-no-fixture>}
 */
const POTENTIAL_KIND = "__potential__";

function flowPotential(context: GraphContext, converted: ReadonlyMap<string, Rational>, policy: LedgerPolicy): ReadonlyMap<string, Rational> {
  const seed = new Map<string, ValueVector>();
  for (const [work, amount] of converted) {
    if (!context.surviving.has(work) || amount.numerator === "0") continue;
    seed.set(work, { [POTENTIAL_KIND]: amount });
  }
  const flattened = propagate(context, seed, policy);
  const result = new Map<string, Rational>();
  for (const [handle, vector] of flattened) {
    const value = vector[POTENTIAL_KIND];
    if (value !== undefined && value.numerator !== "0") result.set(handle, value);
  }
  return result;
}

/** `null` means a refused cross-house `^about` — the caller must skip this node's contribution rather than guess. */
function resolveWorkOf(fg: FoldGraph, handle: string): string | null {
  if (fg.refusedAbout.has(handle)) return null;
  return fg.about.get(handle) ?? handle;
}

// ─── Potential and the contact sheet: the two per-tide side channels ────────

export interface PotentialState {
  readonly perWork: ReadonlyMap<string, Rational>;
}

export interface ContactEntry {
  readonly subject: string;
  readonly tier: "substantive" | "like";
  readonly weight: Rational;
  readonly firstTouchedAt: string;
  readonly lastReinforcedAt: string;
}

function windowNodes(built: InfluenceGraph, priorAt: bigint | null, cutoff: bigint): readonly InfluenceNode[] {
  const nodes: InfluenceNode[] = [];
  for (const handle of built.handles) {
    const node = built.nodes.get(handle)!;
    const at = atOf(node);
    if (at === null) continue;
    if (priorAt !== null && at <= priorAt) continue;
    if (at > cutoff) continue;
    nodes.push(node);
  }
  return nodes.sort((a, b) => {
    const left = atOf(a)!;
    const right = atOf(b)!;
    if (left !== right) return left < right ? -1 : 1;
    return (a.span?.startByte ?? Number.MAX_SAFE_INTEGER) - (b.span?.startByte ?? Number.MAX_SAFE_INTEGER);
  });
}

interface PotentialResult {
  readonly nextPerWork: ReadonlyMap<string, Rational>;
  readonly converted: ReadonlyMap<string, Rational>;
}

function computePotential(
  fg: FoldGraph,
  priorAt: bigint | null,
  cutoff: bigint,
  rate: Rational,
  policy: LedgerPolicy,
  priorPotential: ReadonlyMap<string, Rational>,
): PotentialResult {
  const window = windowNodes(fg.built, priorAt, cutoff);
  const weight = weakestTouchWeight(rate);
  const fresh = new Map<string, Rational>();
  for (const node of window) {
    const qualifies = node.kind === "attention" || (node.kind === "like" && policy.likesFeedPotential);
    if (!qualifies) continue;
    const work = resolveWorkOf(fg, node.handle);
    if (work === null) continue; // a refused cross-house `^about`: no work to pool the potential at
    fresh.set(work, add(fresh.get(work) ?? ZERO, weight));
  }

  const works = new Set<string>([...fresh.keys(), ...(policy.potentialCarries ? priorPotential.keys() : [])]);
  const available = new Map<string, Rational>();
  for (const work of works) {
    const carriedIn = policy.potentialCarries ? multiply(priorPotential.get(work) ?? ZERO, rate) : ZERO;
    available.set(work, add(carriedIn, fresh.get(work) ?? ZERO));
  }

  // Qualifying outcomes this window, per work: unit not "like", raw amount strictly positive.
  const qualifyingByWork = new Map<string, boolean>();
  for (const node of window) {
    if (node.kind !== "outcome") continue;
    const unit = soleMeta(fg.graph, node.sequence, "unit");
    if (unit === "like") continue;
    const amount = amountOf(fg.graph, node.sequence);
    if (amount === null || compare(amount, ZERO) <= 0) continue;
    const work = resolveWorkOf(fg, node.handle);
    if (work === null) continue;
    qualifyingByWork.set(work, true);
  }

  const converted = new Map<string, Rational>();
  const next = new Map<string, Rational>();
  for (const [work, pool] of available) {
    if (qualifyingByWork.get(work) === true) {
      converted.set(work, pool);
      next.set(work, ZERO);
    } else {
      next.set(work, pool);
    }
  }
  return { nextPerWork: next, converted };
}

function turnContactSheet(
  fg: FoldGraph,
  prior: readonly ContactEntry[],
  priorAt: bigint | null,
  cutoff: bigint,
  rate: Rational,
): readonly ContactEntry[] {
  const sheet = new Map<string, ContactEntry>();
  for (const entry of prior) {
    if (entry.tier === "like") {
      const decayed = multiply(entry.weight, rate);
      if (compare(decayed, CONTACT_SHEET_FLOOR) < 0) continue;
      sheet.set(entry.subject, { ...entry, weight: decayed });
    } else {
      sheet.set(entry.subject, entry);
    }
  }
  const window = windowNodes(fg.built, priorAt, cutoff).filter((node) => node.kind === "outcome" || node.kind === "like");
  for (const node of window) {
    const subject = resolveWorkOf(fg, node.handle);
    if (subject === null) continue; // a refused cross-house `^about`: no subject to touch the sheet at
    const unit = soleMeta(fg.graph, node.sequence, "unit");
    const isLikeTier = node.kind === "like" || unit === "like";
    const existing = sheet.get(subject);
    const at = String(atOf(node)!);
    if (isLikeTier) {
      if (existing !== undefined) continue; // repetition never renews
      sheet.set(subject, { subject, tier: "like", weight: weakestTouchWeight(rate), firstTouchedAt: at, lastReinforcedAt: at });
      continue;
    }
    sheet.set(subject, {
      subject,
      tier: "substantive",
      weight: SUBSTANTIVE_TOUCH_WEIGHT,
      firstTouchedAt: existing?.firstTouchedAt ?? at,
      lastReinforcedAt: at,
    });
  }
  return [...sheet.values()].sort((a, b) => (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0));
}

// ─── The tide: constraint 7's identity, per node ─────────────────────────────

export interface NodeTide {
  readonly carried: Rational;
  readonly freshMint: Rational;
  readonly attentionMint: Rational; // constraint 8's `^potential-converted`, T4's A_t
  readonly will: Rational;
  readonly components: ValueVector; // uncapped, decayed-and-summed
}

export interface TideRecord {
  readonly schema: "renown-algebra/tide-fold@1";
  readonly asOf: string;
  readonly rate: Rational;
  readonly policy: LedgerPolicy;
  readonly prior: TideRecord | null;
  readonly nodes: ReadonlyMap<string, NodeTide>;
  readonly potential: ReadonlyMap<string, Rational>;
  readonly contactSheet: readonly ContactEntry[];
}

export interface TideCutoff {
  readonly asOf: string;
  readonly prior?: TideRecord | null;
}

function componentDelta(full: ValueVector, baseline: ValueVector | undefined): ValueVector {
  const kinds = new Set<string>([...Object.keys(full), ...(baseline ? Object.keys(baseline) : [])]);
  const delta: ValueVector = {};
  for (const kind of [...kinds].sort()) {
    const value = subtract(full[kind] ?? ZERO, baseline?.[kind] ?? ZERO);
    if (value.numerator !== "0") delta[kind] = value;
  }
  return delta;
}

/**
 * `tide(record, rate, atTide, policy?)` — plan T2.2's exported name. `atTide`
 * bundles the cutoff and (for a second-or-later tide) the prior tide's own
 * record, since the record alone does not encode a tide SCHEDULE — tides are
 * discrete admin actions in the shipped model (`WillStore.tideByAsOf`), not a
 * clock derivable from event moments; `will-tide-conservation.rn`'s two-tide
 * scenario needs the caller to say when the first tide ran, exactly as
 * `fleet/test/will-tide.test.ts` chose "2026-08-20T00:00:00Z". `policy` is an
 * optional widening past the plan's literal 3-arg signature: the T1.2 corpus
 * mixes fixtures re-expressing `shadowTidePolicy` runs (sourceSeed ZERO) with
 * fixtures re-expressing `fleet/test/will-evaluator.test.ts`'s own local
 * policy (sourceSeed ONE); constraint 4 and 7 both call sourceSeed, β,
 * maxDepth, componentCaps and unitScales "pinned policy inputs of the fold,
 * printed beside the rate" — this is that field, defaulted to the shadow
 * policy so every OTHER call site is unaffected.
 */
export function tide(graph: RenownGraph, rate: Rational, atTide: TideCutoff, policyOverrides?: Partial<LedgerPolicy>): TideRecord {
  // AMENDMENT C (third gate pass): ONE `influenceGraph` build and ONE
  // `^about` resolution for this whole call — `fg` is threaded through
  // `assertFoldableOn`, both `buildContext` calls (full and baseline, at
  // their own cutoffs, since surviving/superseded/inert genuinely differ by
  // cutoff and cannot be shared) and `computePotential`/`turnContactSheet`.
  // Before this, `assertFoldable`, `buildContext` (called separately from
  // `evaluateAt`, at the SAME cutoff `full` also needed) and each of
  // `evaluateAt`'s two internal calls rebuilt the graph independently —
  // roughly nine `influenceGraph` calls and four `^about` resolutions per
  // `tide()` call; this is two graph-cheap `buildContext`s over one build.
  const fg = prepareFoldGraph(graph);
  assertFoldableOn(fg); // AMENDMENT 3: checkRecord, checkAboutScope, checkHandleScope, RN214, A3 -- all five, thrown together, not left to the caller.
  const policy = resolvePolicy(graph, policyOverrides);
  const prior = atTide.prior ?? null;
  const cutoff = BigInt(atTide.asOf);
  const priorAt = prior === null ? null : BigInt(prior.asOf);

  const context = buildContext(fg, atTide.asOf);
  const full: LedgerSnapshot = { atCutoff: atTide.asOf, nodes: evaluateAtOn(fg, context, policy) };
  const baseline: LedgerSnapshot | null =
    prior === null ? null : { atCutoff: prior.asOf, nodes: evaluateAtOn(fg, buildContext(fg, prior.asOf), policy) };

  const { nextPerWork, converted } = computePotential(fg, priorAt, cutoff, rate, policy, prior?.potential ?? new Map());
  // BLOCK 1 (second gate pass): converted potential flows through the graph
  // the way a mint does — bare over a `^moir` hop, attenuated over a `^mem`
  // hop — rather than sitting only at the work it converted on. See
  // `flowPotential`'s own header for the fixture this is checked against
  // (`will-tide-attention-pool.rn`, matching `fleet/test/will-tide.test.ts:275`
  // exactly once the fixture's own pre-existing sequence-number defect is
  // corrected) and the one case no fixture confirms (attenuation through a
  // `^mem` hop). Reuses `context` (the SAME one `full` was computed with,
  // both at `atTide.asOf`) rather than building a third one.
  const potentialFlow = flowPotential(context, converted, policy);
  const contactSheet = turnContactSheet(fg, prior?.contactSheet ?? [], priorAt, cutoff, rate);

  const handles = new Set<string>([...full.nodes.keys(), ...(prior?.nodes.keys() ?? [])]);
  const nodes = new Map<string, NodeTide>();
  for (const handle of handles) {
    const priorNode = prior?.nodes.get(handle);
    const carried = priorNode ? multiply(priorNode.will, rate) : ZERO;
    const fullEval = full.nodes.get(handle);
    const baselineEval = baseline?.nodes.get(handle);
    const freshMint = fullEval ? subtract(fullEval.will, baselineEval?.will ?? ZERO) : ZERO;
    const attentionMint = potentialFlow.get(handle) ?? ZERO;
    const will = maximum(ZERO, add(carried, add(freshMint, attentionMint)));

    const components: ValueVector = {};
    if (priorNode) {
      for (const [kind, value] of Object.entries(priorNode.components)) {
        if (value === undefined) continue;
        const decayed = multiply(value, rate);
        if (decayed.numerator !== "0") components[kind] = decayed;
      }
    }
    const delta = componentDelta(fullEval?.components ?? {}, baselineEval?.components);
    for (const [kind, value] of Object.entries(delta)) {
      if (value === undefined) continue;
      const sum = add(components[kind] ?? ZERO, value);
      if (sum.numerator === "0") delete components[kind];
      else components[kind] = sum;
    }

    nodes.set(handle, { carried, freshMint, attentionMint, will, components });
  }

  return {
    schema: "renown-algebra/tide-fold@1",
    asOf: atTide.asOf,
    rate,
    policy,
    prior,
    nodes,
    potential: nextPerWork,
    contactSheet,
  };
}

/**
 * Recomputes the tide at `atTide` fresh from the record and the pinned
 * inputs. A pure function of its arguments, so two calls are byte-identical
 * by construction; the property test asserts that explicitly rather than
 * trusting referential transparency alone.
 */
export function replay(graph: RenownGraph, rate: Rational, atTide: TideCutoff, policyOverrides?: Partial<LedgerPolicy>): TideRecord {
  return tide(graph, rate, atTide, policyOverrides);
}

// ─── The print: constraint 11's bracketed spelling, ^observable, ^shadow ────

/**
 * {<Renders a `TideRecord` as a `soverain/tide@1` renown document. Every
 * signed rational is `bracketed` (`^name(n[<int>],d[<int>])`, reduced and
 * sign-normalized — `fold/rational.ts`); `^observable` marks every per-node
 * will and per-work potential (the two observables this fold actually
 * computes — theory §4's fuller list, tier masses, multipliers and the
 * Campbell floor, is not yet built here and is a named gap, not a silent
 * one); `^shadow` marks the whole print, per `will.rn`'s wall precondition,
 * unconditionally — Harkness provable separation has not landed. r, β,
 * maxDepth, `potentialCarries` and `likesFeedPotential` print as pinned
 * inputs (constraint 4, 15) beside the tide's own `^at`. This is a modest,
 * honest subset of constraint 11's full print, not a claim of completeness:
 * `^ordering` is the memoir print's concern (`printMemoir` below), since
 * nothing here has a tie-break of its own to mark. ^decision ^print
 * ^constraint-11 ^partial>}
 */
export function printTide(record: TideRecord): string {
  // AMENDMENT 1 (second gate pass): sourceSeed, componentCaps and
  // unitScales print beside rate, beta, maxDepth and the two potential
  // fields -- every pinned input constraint 4 and 15 name, not a subset of
  // them. `record.policy.unitScales` is always resolved by this point
  // (`resolvePolicy` runs before a `LedgerPolicy` is stored on a
  // `TideRecord`), never the `"auto"` sentinel `LedgerPolicy` itself allows.
  const componentCaps = Object.entries(record.policy.componentCaps)
    .filter((entry): entry is [string, Rational] => entry[1] !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([kind, cap]) => `^componentCap(${kind}) ${bracketed("value", cap)}`)
    .join(" ");
  const unitScalesTable = record.policy.unitScales === "auto" ? {} : record.policy.unitScales;
  const unitScales = Object.entries(unitScalesTable)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([unit, scale]) => `^unitScale(${unit}) ${bracketed("value", scale)}`)
    .join(" ");
  const lines: string[] = [
    "#!renown/1.1",
    "# tide print",
    "",
    `{<record: tide`,
    `schema: soverain/tide@1`,
    `at[${record.asOf}]`,
    `rate[${format(record.rate)}]`,
    `beta[${format(record.policy.hopAttenuation)}]`,
    `maxDepth[${String(record.policy.maxDepth)}]`,
    `potentialCarries[${String(record.policy.potentialCarries)}]`,
    `likesFeedPotential[${String(record.policy.likesFeedPotential)}]`,
    bracketed("sourceSeed", record.policy.sourceSeed),
    ...(componentCaps === "" ? [] : [componentCaps]),
    ...(unitScales === "" ? [] : [unitScales]),
    `^shadow ^tide>}`,
    "",
  ];
  for (const [handle, node] of [...record.nodes.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const components = Object.entries(node.components)
      .filter((entry): entry is [string, Rational] => entry[1] !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([kind, value]) => `^component(${kind}) ${bracketed("value", value)}`)
      .join(" ");
    lines.push(
      `{<work ${handle}. handle(${handle}) ${bracketed("will", node.will)} ^observable ` +
        `${bracketed("carried", node.carried)} ${bracketed("freshMint", node.freshMint)} ` +
        `${bracketed("attentionMint", node.attentionMint)}${components === "" ? "" : ` ${components}`}>}`,
    );
  }
  for (const potentialWork of [...record.potential.keys()].sort()) {
    lines.push(`{<potential ${potentialWork}. handle(${potentialWork}) ${bracketed("potential", record.potential.get(potentialWork)!)} ^observable>}`);
  }
  for (const entry of record.contactSheet) {
    lines.push(`{<contact ${entry.subject}. ^contact(${entry.tier}) ${bracketed("weight", entry.weight)} ^observable>}`);
  }
  return `${lines.join("\n")}\n`;
}

export { resolvePolicy as ledgerPolicyFor, resolveWorkOf as workOf };
