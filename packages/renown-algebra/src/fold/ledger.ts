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
import { influenceGraph, canonicalValueKind, type InfluenceGraph, type InfluenceNode } from "../influence.js";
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

/** `shadowTidePolicy`-equivalent defaults: sourceSeed ZERO, β 1/2, maxDepth 4, both opens off. */
export const DEFAULT_POLICY: LedgerPolicy = Object.freeze({
  sourceSeed: ZERO,
  signalWeights: SHADOW_SIGNAL_WEIGHTS,
  componentCaps: {},
  unitScales: "auto",
  hopAttenuation: rational(1, 2),
  maxDepth: 4,
  likesFeedPotential: false,
  potentialCarries: false,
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

function soleMeta(graph: RenownGraph, sequence: SequenceId, rag: string): string | null {
  for (const pair of writtenTags(graph, sequence)) {
    if (pair.name !== rag) continue;
    return metaTree(graph, pair.occurrence).children[0]?.name ?? null;
  }
  return null;
}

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

/**
 * {<The one place a raw handle string (an edge's `to`, a `^corrects` target)
 * is turned into a node — T1's amended `influenceGraph` now keys `nodes` by
 * bare handle (correct only when a handle is unique across the whole record)
 * and additionally exposes `nodesByHouse`, keyed by `"${house} ${handle}"`,
 * for exact house-scoped resolution (its own `resolveTarget`, A2 of its
 * amendment round, is internal to `influence.ts` and not exported, so this is
 * a same-shaped port). `declarerHouse` is the resolving node's OWN house —
 * own-house-first, falling back to any house so a genuine cross-house
 * reference still resolves TO A NODE (whose `.house` a caller can then
 * compare against the declarer's, exactly as `checkRecord`'s RN203 does) —
 * not to a phantom `undefined` a bare cross-record handle collision would
 * otherwise produce. ^decision ^centralize ^t1-a2>}
 */
function nodeKey(house: string | null, handle: string): string {
  return `${house ?? ""} ${handle}`;
}
function nodeFor(built: InfluenceGraph, declarerHouse: string | null, handle: string): InfluenceNode | undefined {
  return built.nodesByHouse.get(nodeKey(declarerHouse, handle)) ?? built.nodes.get(handle);
}

export interface AboutScopeDiagnostic {
  readonly handle: string;
  readonly aboutHandle: string;
  readonly declaringHouse: string | null;
  readonly resolvedHouse: string | null | "unresolved";
  readonly message: string;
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
export function checkAboutScope(graph: RenownGraph): readonly AboutScopeDiagnostic[] {
  const built = influenceGraph(graph);
  const found: AboutScopeDiagnostic[] = [];
  for (const handle of built.handles) {
    const node = built.nodes.get(handle)!;
    const aboutHandle = soleMeta(graph, node.sequence, "about");
    if (aboutHandle === null) continue;
    const inHouse = built.nodesByHouse.get(nodeKey(node.house, aboutHandle));
    if (inHouse !== undefined) continue;
    const anyHouse = built.nodes.get(aboutHandle);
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
  return found;
}

// `^about` is read once per fold and cached per handle, house-scoped (own
// house first, refusing a cross-house reference outright rather than the
// wrong-house fallback a bare-handle lookup would give) — since it is read
// from the raw graph (not from InfluenceGraph, which does not carry it) and
// every caller needs the same answer. `null` means "no `^about`, or an
// `^about` this fold refuses" (checkAboutScope above is how a caller learns
// which); either way, `resolveWorkOf` falls back to the node's OWN handle
// only when there was no `^about` at all — a refused cross-house one drops
// the node's own contribution instead of guessing (see `resolveWorkOf`).
let aboutCache = new Map<string, string | null>();
let refusedAbout = new Set<string>();
/** Every node that WRITES `^about`, valid or refused — separate from `aboutCache`'s resolved answer, because A3's inertness rule keys off the rag's PRESENCE, not its validity. */
let hasAbout = new Set<string>();

function primeAboutCache(graph: RenownGraph, built: InfluenceGraph): void {
  aboutCache = new Map();
  refusedAbout = new Set();
  hasAbout = new Set();
  for (const handle of built.handles) {
    const node = built.nodes.get(handle)!;
    const aboutHandle = soleMeta(graph, node.sequence, "about");
    if (aboutHandle === null) {
      aboutCache.set(handle, null);
      continue;
    }
    hasAbout.add(handle);
    const inHouse = built.nodesByHouse.get(nodeKey(node.house, aboutHandle));
    if (inHouse !== undefined) {
      aboutCache.set(handle, inHouse.handle);
    } else {
      aboutCache.set(handle, null);
      refusedAbout.add(handle);
    }
  }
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
export function evaluateAt(graph: RenownGraph, cutoffAt: string, policy: LedgerPolicy): LedgerSnapshot {
  const built = influenceGraph(graph);
  primeAboutCache(graph, built);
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
    const targetHandle = correctsOf(graph, node);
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

  // Mint: an outcome's unit-scaled amount lands at resolveWork(node), depth 0.
  const mint = new Map<string, ValueVector>();
  for (const handle of surviving) {
    const node = built.nodes.get(handle)!;
    if (node.kind !== "outcome" || superseded.has(handle)) continue;
    const valueKindRaw = soleMeta(graph, node.sequence, "value-kind");
    const valueKind = valueKindRaw === null ? null : canonicalValueKind(valueKindRaw);
    const unit = soleMeta(graph, node.sequence, "unit");
    const amount = amountOf(graph, node.sequence);
    if (valueKind === null || unit === null || amount === null) continue;
    const scale = policy.unitScales === "auto" ? undefined : policy.unitScales[unit];
    if (scale === undefined) continue; // an unconfigured unit contributes nothing, same failure shape as the fleet's "unconfigured unit"
    const work = resolveWorkOf(built, handle);
    if (work === null) continue; // a refused cross-house `^about` (checkAboutScope's diagnostic): the mint lands nowhere rather than the wrong house
    const vector = mint.get(work) ?? {};
    addComponent(vector, valueKind, multiply(amount, scale));
    mint.set(work, vector);
  }

  // Whether a node's own outgoing edges are inert (A3: outcome + `^about`,
  // keyed off the rag's PRESENCE — `hasAbout` — not whether it resolved).
  const inert = new Set<string>();
  for (const handle of surviving) {
    const node = built.nodes.get(handle)!;
    if (node.kind === "outcome" && hasAbout.has(handle)) inert.add(handle);
  }

  // The accumulator: mem targets keep a depth map; moir targets are flat.
  const memAcc = new Map<string, Accumulated>();
  const moirAcc = new Map<string, ValueVector>();
  for (const handle of surviving) {
    const node = built.nodes.get(handle)!;
    const own = mint.get(handle) ?? {};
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
    // (`mint`, `memAcc`, `moirAcc`, `surviving`, `inert`, and `nodes` in the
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

  // Scalarize every surviving node.
  const nodes = new Map<string, NodeEvaluation>();
  for (const handle of surviving) {
    const flat: ValueVector = {};
    const mem = memAcc.get(handle);
    const moir = moirAcc.get(handle);
    if (mem) for (const vector of mem.depths.values()) addVector(flat, vector, ONE);
    if (moir) addVector(flat, moir, ONE);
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

  return { atCutoff: cutoffAt, nodes };
}

/** `null` means a refused cross-house `^about` — the caller must skip this node's contribution rather than guess. */
function resolveWorkOf(built: InfluenceGraph, handle: string): string | null {
  if (refusedAbout.has(handle)) return null;
  return aboutCache.get(handle) ?? handle;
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
  graph: RenownGraph,
  built: InfluenceGraph,
  priorAt: bigint | null,
  cutoff: bigint,
  rate: Rational,
  policy: LedgerPolicy,
  priorPotential: ReadonlyMap<string, Rational>,
): PotentialResult {
  const window = windowNodes(built, priorAt, cutoff);
  const weight = weakestTouchWeight(rate);
  const fresh = new Map<string, Rational>();
  for (const node of window) {
    const qualifies = node.kind === "attention" || (node.kind === "like" && policy.likesFeedPotential);
    if (!qualifies) continue;
    const work = resolveWorkOf(built, node.handle);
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
    const unit = soleMeta(graph, node.sequence, "unit");
    if (unit === "like") continue;
    const amount = amountOf(graph, node.sequence);
    if (amount === null || compare(amount, ZERO) <= 0) continue;
    const work = resolveWorkOf(built, node.handle);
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
  graph: RenownGraph,
  built: InfluenceGraph,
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
  const window = windowNodes(built, priorAt, cutoff).filter((node) => node.kind === "outcome" || node.kind === "like");
  for (const node of window) {
    const subject = resolveWorkOf(built, node.handle);
    if (subject === null) continue; // a refused cross-house `^about`: no subject to touch the sheet at
    const unit = soleMeta(graph, node.sequence, "unit");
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
  const policy = resolvePolicy(graph, policyOverrides);
  const built = influenceGraph(graph);
  primeAboutCache(graph, built);
  const prior = atTide.prior ?? null;
  const cutoff = BigInt(atTide.asOf);
  const priorAt = prior === null ? null : BigInt(prior.asOf);

  const full = evaluateAt(graph, atTide.asOf, policy);
  const baseline = prior === null ? null : evaluateAt(graph, prior.asOf, policy);

  const { nextPerWork, converted } = computePotential(
    graph,
    built,
    priorAt,
    cutoff,
    rate,
    policy,
    prior?.potential ?? new Map(),
  );
  const contactSheet = turnContactSheet(graph, built, prior?.contactSheet ?? [], priorAt, cutoff, rate);

  const handles = new Set<string>([...full.nodes.keys(), ...(prior?.nodes.keys() ?? [])]);
  const nodes = new Map<string, NodeTide>();
  for (const handle of handles) {
    const priorNode = prior?.nodes.get(handle);
    const carried = priorNode ? multiply(priorNode.will, rate) : ZERO;
    const fullEval = full.nodes.get(handle);
    const baselineEval = baseline?.nodes.get(handle);
    const freshMint = fullEval ? subtract(fullEval.will, baselineEval?.will ?? ZERO) : ZERO;
    // {<**A known simplification, not a fleet-matching gap.** Converted
    // potential is added at `resolveWork(node)` directly, exactly where the
    // fleet's own `attentionMint` is added -- but the fleet has exactly ONE
    // evaluation target (the pinned principle) so that placement IS the
    // principle; this generalized fold has many, and a work's converted
    // potential does not itself flow onward through that work's `^influence`
    // edges to a further principle/moir the way a mint component does. The
    // one corpus record this could matter for, `will-tide-attention-pool.rn`
    // (whose mint is on `work-a` via `^about` and whose principle is the
    // separately-declared `renown-first-search` moir `work-a` flows onto), has
    // no fleet number to match at all: `bun test fleet/test/will-tide.test.ts`
    // shows "attention plus a confirmed outcome ... mints the pool on top of
    // freshMint" is already red on main, independent of this fold, because its
    // fixture reuses `emitter: "tide-test"` at `sequence: 2` with no `sequence:
    // 1` event from that emitter and `WillStore`'s frontier check rejects it
    // ("expected sequence 1, received 2") -- one of the 8 pre-existing
    // will-suite reds this task's brief names. Flowing potential through
    // edges the way a component does (a kind-less, unweighted, uncapped fifth
    // accumulator dimension) is the faithful fix and is left as a named gap
    // rather than built speculatively against a target that does not exist.
    // ^decision ^simplification ^gap ^attention-mint-placement>}
    const attentionMint = converted.get(handle) ?? ZERO;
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
