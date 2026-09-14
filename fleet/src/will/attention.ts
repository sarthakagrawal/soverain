/**
 * attention.ts -- the page-view channel (will-rename-proposal.rn §8, the
 * attention-pool amendment, ratified alongside the will rename 2026-08-31).
 *
 * Sarthak, in the ratifying conversation: "I think page views can be
 * measured like likes on public websites... people won't get a chance to
 * like anything on these sites, so simply coming is a sign of interaction.
 * just like likes, pageviews make something more valuable, but that value
 * is divided upon internegatives, citations, confirmed mentions, sales,
 * downloads of tools."
 *
 * Two rules hold this module to the constitution:
 *
 * 1. TRIGGER vs MAGNITUDE (contracts.ts / evaluator.ts's oldest rule,
 *    restated by §8): a confirmed outcome remains the sole trigger. A work
 *    with attention and no outcome this tide mints nothing this tide --
 *    the pool is unclaimed. Before ruling a3 it simply vanished, exactly as
 *    an unclaimed like's weight would; as of a3 (below) an unclaimed pool
 *    instead carries, decayed, into the next tide's pool, gated on
 *    `policy.potentialCarries`. Either way, attention alone mints nothing.
 *
 * RULING a3 (option A, 2026-09-08): unconverted potential on a work carries
 * across tide boundaries, decaying at the same rate r as will, and converts
 * additively at the next confirmed outcome on that work -- one decay law
 * for both quantities, per principles/will.rn's "Attention as potential"
 * amendment and its one-parameter rule. `claimAttentionPoolsDetailed` below
 * reports WHICH works a tide's pools were claimed for, so tide.ts's
 * `computeTideRecord` can carry every unclaimed work's pool forward on
 * `TideRecord.potential` rather than letting `claimAttentionPools`'s plain
 * total silently drop it. This mirrors `computePotential` in
 * `packages/renown-algebra/src/fold/ledger.ts` exactly.
 * 2. TWO TABLES, NOT ONE: a view is anonymous and cannot write a directed
 *    contact-sheet edge the way a named like can. Attention events never
 *    touch turnContactSheet or the contact_sheet table; they live in their
 *    own store table (attention_events) and their own in-memory pool here.
 *
 * RULING a2 (option A, 2026-09-08): a like adds the SAME potential as a
 * view -- `attentionPools`'s `likeValueEvents` parameter below folds a
 * like-unit `WillValueEvent` into this same pool at the same weight, gated
 * by tide.ts on `policy.likesFeedPotential`. This does not disturb rule 2:
 * a like still writes turnContactSheet exactly as before (tide.ts's own,
 * separate code path), a view still never does, and the two tables stay
 * two tables -- only the POOL, not the sheet, now has two contributors.
 *
 * DESIGN NOTE on "the pool sets the magnitude": §8 reads, literally, as
 * replacing the ValueKind-derived magnitude with the pool's. Read that
 * literally, a handful of page views could outweigh -- or, worse, a work
 * with zero attention would have its magnitude ZEROED regardless of a real
 * six-figure sale, since the pool for an unviewed work is empty. That
 * contradicts the signal-weight machinery's entire purpose and would
 * silently destroy real revenue signal, which is a far worse failure mode
 * than the alternative. This module therefore reads §8's mechanism as
 * ADDITIVE: the pool mints ON TOP OF the outcome's normal signal-weighted
 * value, split among a work's qualifying outcomes in the tide by the same
 * proportional-share pattern evaluator.ts already uses for citation
 * attribution ("the existing materiality machinery"). It is conservative,
 * reversible, and fully auditable (TideRecord.attentionMint is its own
 * field, never folded silently into components). Flagged here and in
 * principles/will.rn's changelog for Sarthak to confirm or overrule toward
 * literal replacement.
 */
import { add, compare, divide, multiply, ZERO, type Rational } from "./rational.ts";
import { weakestTouchWeight } from "./decay.ts";
import type { WillValueEvent, WorkRef } from "./contracts.ts";

export interface AttentionEvent {
  readonly schema: "will-attention-event@1";
  readonly evaluatorPrincipal: string;
  readonly work: WorkRef;
  readonly observedAt: string;
  readonly emitter: string;
  readonly sequence: number;
  readonly idempotencyKey: string;
}

export class AttentionValidationError extends Error {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super(`Invalid attention event: ${issues.join("; ")}`);
    this.name = "AttentionValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

function isSequenceOfDigits(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
}

/** Light validation -- an attention event carries no evaluative claim, so it needs none of contracts.ts's policy machinery. */
export function validateAttentionEvent(value: unknown): AttentionEvent {
  const issues: string[] = [];
  if (typeof value !== "object" || value === null) throw new AttentionValidationError(["event must be an object"]);
  const item = value as Record<string, unknown>;
  if (item["schema"] !== "will-attention-event@1") issues.push("schema must be will-attention-event@1");
  if (typeof item["evaluatorPrincipal"] !== "string" || item["evaluatorPrincipal"].trim().length === 0) issues.push("evaluatorPrincipal must be a non-empty string");
  const work = item["work"] as Record<string, unknown> | undefined;
  if (typeof work !== "object" || work === null) issues.push("work must be an object");
  else {
    if (typeof work["workId"] !== "string" || work["workId"].trim().length === 0) issues.push("work.workId must be a non-empty string");
    if (!Number.isInteger(work["revision"]) || Number(work["revision"]) < 0) issues.push("work.revision must be a non-negative integer");
    if (!isSequenceOfDigits(work["digest"])) issues.push("work.digest must be sha256");
  }
  if (typeof item["observedAt"] !== "string" || Number.isNaN(Date.parse(item["observedAt"]))) issues.push("observedAt must be a parseable timestamp");
  if (typeof item["emitter"] !== "string" || item["emitter"].trim().length === 0) issues.push("emitter must be a non-empty string");
  if (!Number.isInteger(item["sequence"]) || Number(item["sequence"]) <= 0) issues.push("sequence must be a positive integer");
  if (typeof item["idempotencyKey"] !== "string" || item["idempotencyKey"].trim().length === 0) issues.push("idempotencyKey must be a non-empty string");
  if (issues.length > 0) throw new AttentionValidationError(issues);
  return Object.freeze(value as AttentionEvent);
}

/**
 * Exported (ruling a3, option A, 2026-09-08): tide.ts's carry needs the same
 * key a pool is keyed by, both to decay a prior tide's unclaimed pool into
 * this tide's carry-in and to key the persisted `TideRecord.potential` map
 * itself -- so this is no longer a private detail of the fresh-pool
 * computation below. will-attention.test.ts already asserts pool keys in
 * exactly this literal form, so the format itself was never private.
 */
export function workKeyOf(work: WorkRef): string {
  return `${work.workId}\0${String(work.revision)}\0${work.digest}`;
}

/**
 * The attention pool per work for one tide window. Each event strictly
 * after `windowStartMs` and no later than `windowEndMs` contributes
 * weakestTouchWeight(decayRate) -- the same r^3 a like writes at. A pool is
 * a per-tide thing: it is computed fresh from the window's raw events every
 * time (idempotent, replayable) and never carried or accumulated across
 * tides -- there is nothing to carry, because an unclaimed pool vanishes.
 *
 * `likeValueEvents` (ruling a2, option A, 2026-09-08): a `WillValueEvent`
 * whose `unit` is `"like"`, observed in the same window, contributes the
 * SAME weakestTouchWeight into the SAME pool as an anonymous attention
 * event -- a like adds the same potential as a view, converting only at a
 * confirmed outcome (ADR-0036's zero-allocation rule for likes is untouched;
 * `claimAttentionPools` below still never treats a like as a qualifying
 * claimant). This module stays free of `WillPolicy` machinery, per its own
 * header -- the caller (tide.ts) is the one that reads
 * `policy.likesFeedPotential` and decides whether to pass any events here at
 * all; an empty array (the default) reproduces the pre-ruling behaviour
 * exactly.
 */
export function attentionPools(
  events: readonly AttentionEvent[],
  windowStartMs: number,
  windowEndMs: number,
  decayRate: Rational,
  likeValueEvents: readonly WillValueEvent[] = [],
): ReadonlyMap<string, Rational> {
  const weight = weakestTouchWeight(decayRate);
  const pools = new Map<string, Rational>();
  for (const event of events) {
    const at = Date.parse(event.observedAt);
    if (at <= windowStartMs || at > windowEndMs) continue;
    const key = workKeyOf(event.work);
    pools.set(key, add(pools.get(key) ?? ZERO, weight));
  }
  for (const event of likeValueEvents) {
    if (event.unit !== "like") continue;
    const at = Date.parse(event.observedAt);
    if (at <= windowStartMs || at > windowEndMs) continue;
    const key = workKeyOf(event.work);
    pools.set(key, add(pools.get(key) ?? ZERO, weight));
  }
  return Object.freeze(pools);
}

/**
 * Divide each work's pool among that tide's own qualifying (non-like,
 * strictly positive-value) events on the same work, proportional to each
 * event's own declared value -- the proportional-share pattern
 * evaluator.ts's attributionWeights already uses. A work with a pool but no
 * qualifying outcome this tide contributes nothing: the trigger rule holds,
 * and the pool is simply dropped, not carried forward.
 *
 * Returns the total additional mint (summed across every work with a
 * claimed pool) so tide.ts can add it to freshMint under its own,
 * separately-tracked field -- see the module doc's design note on why this
 * is additive rather than a replacement of the natural magnitude.
 */
export function claimAttentionPools(
  windowValueEvents: readonly WillValueEvent[],
  pools: ReadonlyMap<string, Rational>,
): Rational {
  return claimAttentionPoolsDetailed(windowValueEvents, pools).total;
}

export interface AttentionClaimResult {
  /** The total additional mint, summed across every work whose pool was claimed this tide. Identical to `claimAttentionPools`'s return. */
  readonly total: Rational;
  /**
   * Ruling a3 (option A, 2026-09-08): which works' pools were actually
   * claimed this tide -- i.e. had >=1 qualifying outcome, so their pool
   * converts and resets to zero rather than carrying forward. A work whose
   * key is absent from this set (but present in `pools`) is UNCLAIMED: its
   * whole pool is what the next tide's carry-in decays from, per
   * `computePotential` in packages/renown-algebra/src/fold/ledger.ts (the
   * reference implementation this mirrors).
   */
  readonly claimedWorkKeys: ReadonlySet<string>;
}

/**
 * Same grouping and proportional-share logic as `claimAttentionPools`, but
 * also reports WHICH works were claimed -- ruling a3 needs this to decide,
 * per work, whether its pool resets to zero (claimed) or carries forward
 * decayed into the next tide (unclaimed). `claimAttentionPools` above is now
 * a thin wrapper over this that keeps its original signature and behaviour
 * exactly, so every existing caller and test is unaffected.
 */
export function claimAttentionPoolsDetailed(
  windowValueEvents: readonly WillValueEvent[],
  pools: ReadonlyMap<string, Rational>,
): AttentionClaimResult {
  if (pools.size === 0) return Object.freeze({ total: ZERO, claimedWorkKeys: Object.freeze(new Set<string>()) });
  const byWork = new Map<string, WillValueEvent[]>();
  for (const event of windowValueEvents) {
    if (event.unit === "like") continue; // likes are never outcomes; zero allocation, per ADR-0036
    if (compare(event.value, ZERO) <= 0) continue; // refunds/reverts/corrections don't compete for a positive pool
    const key = workKeyOf(event.work);
    if (!pools.has(key)) continue;
    const group = byWork.get(key) ?? [];
    group.push(event);
    byWork.set(key, group);
  }
  let total = ZERO;
  const claimedWorkKeys = new Set<string>();
  for (const [key, group] of byWork) {
    if (group.length === 0) continue; // no outcome this tide on this work -> the pool vanishes
    const pool = pools.get(key)!;
    let denominator = ZERO;
    for (const event of group) denominator = add(denominator, event.value);
    if (compare(denominator, ZERO) <= 0) continue;
    claimedWorkKeys.add(key);
    for (const event of group) total = add(total, multiply(pool, divide(event.value, denominator)));
  }
  return Object.freeze({ total, claimedWorkKeys: Object.freeze(claimedWorkKeys) });
}
