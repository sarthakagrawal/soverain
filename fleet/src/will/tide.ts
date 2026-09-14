/**
 * The tide — the periodic pinned will evaluation (ADR-0027, ADR-0036).
 *
 * Contract: ADR-0027 (O3 ruling) — carry state across a tide is exactly two
 * things: the contact sheet, carried intact, and calculated will, carried
 * DECAYED at the one tunable rate (r₀ = ½ per tide); allocations are never
 * carried — they re-derive every tide from the ledger through the pinned
 * evaluator. ADR-0036 (O8 ruling) — a like writes the sheet at the weakest
 * weight with zero allocation, decays on the same clock, and expires below
 * the sheet's representable floor unless reinforced by substantive
 * engagement; a repeated like never renews. Ruling a3 (option A,
 * 2026-09-08) widens the carry set to three: unconverted per-work potential
 * now ALSO carries, decayed at the same one rate, gated on
 * `policy.potentialCarries` (see TideRecord.potential and the attention-pool
 * amendment in principles/will.rn).
 *
 * {<The tide identity: G₀ = M₀ and Gₙ = max(0, r·Gₙ₋₁ + Mₙ), where the mint
 * Mₙ is the pinned evaluator's full-ledger will at this tide's cutoff
 * minus the same evaluator, same policy, at the PRIOR tide's cutoff — so
 * allocations always re-derive from the full ledger, growth enters solely
 * through fresh engagement (Mₙ = 0 when nothing new happened), and carry can
 * only shrink. Decay never mints; a negative mint (reverts, refunds) is
 * fresh evidence, not decay. All arithmetic is exact-rational — no floats
 * anywhere in this module. ^invariant ^tide-identity>}
 *
 * {<The decay rate is the ONE tunable, pinned as evaluator INPUT: it is a
 * field of every tide record, so replaying any historical tide with its
 * recorded rate reproduces the record byte-for-byte, and a rate change is a
 * first-class recorded artifact, never a silent update. ^contract
 * ^one-parameter>}
 *
 * {<Idempotence: a tide is keyed by (principal, asOf). Running the same tide
 * twice returns the stored record unchanged — the store enforces
 * immutability, and `replayTide` recomputes the record from its pinned
 * inputs and compares canonical bytes. Replay is HONEST: if the ledger
 * gained backdated events since the tide ran, replay reports non-identity
 * rather than papering over the changed input. ^invariant ^idempotence>}
 *
 * {<Named narrowings, per the plan's honesty rule: (1) the contact sheet is
 * written and decayed here but nothing READS it yet — preference-weighted
 * allocation ("value compounds through preference") is future work; (2) the
 * sheet's "representable floor" of ADR-0036 §3 is realized as the fixed
 * constant 1/2²⁰, a representation choice and not a second tunable, because
 * exact rationals have no intrinsic floor; (3) negative-kind engagements
 * (refund, revert, correction) touch the sheet as substantive attention —
 * engagement is attention, not approval; (4) elapsed decay is one r per tide
 * RUN, not per wall-clock interval — the tide IS the clock (ADR-0027 "per
 * tide"). ^decision ^narrowings>}
 *
 * {<Prohibitions carry over verbatim from contracts.ts: will is never
 * "person or agent evaluation", "project authority", "runtime authority",
 * or "fleet activation". A tide record ranks and explains; deterministic
 * gates decide. ^contract ^prohibitions>}
 */
import { canonicalJson, willDigest, isUtcTimestamp } from "./canonical.ts";
import {
  REQUIRED_WILL_PROHIBITED_USES,
  type WillEvidenceEvent,
  type WillPolicy,
  type WillSnapshot,
  type WillValueEvent,
  type PrincipleRef,
  type ValueKind,
} from "./contracts.ts";
import { evaluateWill } from "./evaluator.ts";
import { add, compare, maximum, multiply, parseRational, rational, subtract, ZERO, ONE, type Rational } from "./rational.ts";
import { weakestTouchWeight } from "./decay.ts";
import { attentionPools, claimAttentionPoolsDetailed, type AttentionEvent } from "./attention.ts";
import type { WillStore } from "./store.ts";

/** ADR-0036's weakest touch weight, derived from the tide's decay rate -- see decay.ts. */
export { weakestTouchWeight } from "./decay.ts";
/** ADR-0036 §3's "representable floor", realized as a fixed constant (see ^narrowings). */
export const CONTACT_SHEET_FLOOR: Rational = rational(1, 1_048_576);
/** The weight of a substantive engagement touch. */
export const SUBSTANTIVE_TOUCH_WEIGHT: Rational = ONE;

export interface TideContactEntry {
  readonly subject: string;
  readonly tier: "substantive" | "like";
  readonly weight: Rational;
  readonly firstTouchedAt: string;
  readonly lastReinforcedAt: string;
}

export interface TideRecord {
  readonly schema: "will-tide@1";
  readonly tideId: string;
  readonly evaluatorPrincipal: string;
  readonly tideIndex: number;
  readonly asOf: string;
  readonly decayRate: Rational;
  readonly priorTideId: string | null;
  readonly principle: PrincipleRef;
  readonly policy: WillPolicy;
  readonly scorerDigest: string;
  readonly snapshot: WillSnapshot;
  readonly baselineSnapshot: WillSnapshot | null;
  readonly carried: Rational;
  readonly freshMint: Rational;
  readonly attentionMint: Rational;
  readonly will: Rational;
  readonly components: Readonly<Partial<Record<ValueKind, Rational>>>;
  readonly status: "complete" | "insufficient";
  readonly contactSheet: readonly TideContactEntry[];
  /**
   * Ruling a3 (option A, 2026-09-08): the UNCONVERTED potential pool per
   * work at the end of this tide -- the fleet's analogue of
   * `packages/renown-algebra/src/fold/ledger.ts`'s `TideRecord.potential`
   * map, the reference implementation this mirrors. Keyed by
   * `workKeyOf(work)` (fleet/src/will/attention.ts), the same key a pool is
   * already keyed by internally -- `fleet/test/will-attention.test.ts`
   * already asserts pool keys in exactly this literal form, so reusing it
   * here introduces no new observable format. A plain object, not a
   * `Map`: `canonicalJson` (fleet/src/will/canonical.ts) sorts a plain
   * object's own enumerable string keys deterministically, but
   * `Object.entries` on a `Map` instance returns nothing (a `Map`'s
   * entries are not own enumerable string-keyed properties) -- passing a
   * `Map` here would canonicalize silently to `"{}"`, corrupting every
   * digest and every replay without an error. Every entry is strictly
   * positive and keys are emitted sorted (see `computeTideRecord`); a work
   * with nothing unconverted (never attended, or its pool just claimed)
   * is simply absent rather than recorded at zero -- a missing key and an
   * explicit zero decay to the same place next tide, so nothing is lost by
   * dropping them, and the record does not grow forever with dead zero
   * entries for every work ever attended once.
   */
  readonly potential: Readonly<Record<string, Rational>>;
}

export interface TideRunInput {
  readonly store: WillStore;
  readonly evaluatorPrincipal: string;
  readonly principle: PrincipleRef;
  readonly policy: WillPolicy;
  readonly asOf: string;
  readonly decayRate: Rational;
  readonly scorerDigest: string;
}

export interface TideRunOutcome {
  readonly created: boolean;
  readonly record: TideRecord;
}

/**
 * The pinned shadow policy: zero seed (value only ever enters through
 * engagement), unit "like" scaled to ZERO (ADR-0036: a like allocates
 * nothing), every other unit at 1. Derived per run from the ledger's own
 * units and pinned INTO the tide record, so replay never re-derives it.
 * `likesFeedPotential` is true -- ruling a2 (option A, 2026-09-08)'s default
 * for a NEW house; a historical recorded policy pins this false explicitly
 * (see fleet/examples/will/evaluation.json) to reproduce its numbers byte
 * for byte. `potentialCarries` is likewise true -- ruling a3 (option A,
 * 2026-09-08)'s default for a NEW house; the same historical policy pins
 * it false too.
 */
export function shadowTidePolicy(units: readonly string[], cutoff: string): WillPolicy {
  const unitScales = Object.fromEntries([...new Set(units)].sort().map((unit) => [unit, unit === "like" ? ZERO : ONE]));
  return {
    schema: "will-policy@1",
    policyId: "shadow-tide",
    version: "1",
    sourceSeed: ZERO,
    attributionBudget: ONE,
    materialityWeights: { primary: rational(4), substantial: rational(2), supporting: ONE },
    signalWeights: {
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
    },
    componentCaps: {},
    unitScales,
    likesFeedPotential: true,
    potentialCarries: true,
    cutoff,
    eligibleEvidenceClasses: ["observed", "causally-identified"],
    prohibitedUses: [...REQUIRED_WILL_PROHIBITED_USES],
  };
}

function componentDelta(full: WillSnapshot, baseline: WillSnapshot | null): Partial<Record<ValueKind, Rational>> {
  const kinds = new Set<ValueKind>([
    ...(Object.keys(full.components) as ValueKind[]),
    ...(baseline ? (Object.keys(baseline.components) as ValueKind[]) : []),
  ]);
  const delta: Partial<Record<ValueKind, Rational>> = {};
  for (const kind of [...kinds].sort()) {
    const value = subtract(full.components[kind] ?? ZERO, baseline?.components[kind] ?? ZERO);
    if (value.numerator !== "0") delta[kind] = value;
  }
  return delta;
}

function isLike(event: WillValueEvent): boolean {
  return event.unit === "like";
}

/**
 * One turn of the sheet: like-tier entries decay by r and leave below the
 * floor; substantive entries carry intact (ADR-0027); then the tide's fresh
 * engagement slice touches — substantive touches write weight 1 and renew,
 * likes create-at-weakest only (repetition never renews, ADR-0036 §4).
 */
function turnContactSheet(
  prior: readonly TideContactEntry[],
  slice: readonly WillValueEvent[],
  decayRate: Rational,
): readonly TideContactEntry[] {
  const sheet = new Map<string, TideContactEntry>();
  for (const entry of prior) {
    if (entry.tier === "like") {
      const decayed = multiply(parseRational(entry.weight), decayRate);
      if (compare(decayed, CONTACT_SHEET_FLOOR) < 0) continue;
      sheet.set(entry.subject, { ...entry, weight: decayed });
    } else {
      sheet.set(entry.subject, { ...entry, weight: parseRational(entry.weight) });
    }
  }
  const ordered = [...slice].sort(
    (left, right) =>
      left.observedAt.localeCompare(right.observedAt) ||
      left.emitter.localeCompare(right.emitter) ||
      left.sequence - right.sequence ||
      left.eventId.localeCompare(right.eventId),
  );
  for (const event of ordered) {
    const subject = event.work.workId;
    const existing = sheet.get(subject);
    if (isLike(event)) {
      if (!existing) sheet.set(subject, { subject, tier: "like", weight: weakestTouchWeight(decayRate), firstTouchedAt: event.observedAt, lastReinforcedAt: event.observedAt });
      continue;
    }
    sheet.set(subject, {
      subject,
      tier: "substantive",
      weight: SUBSTANTIVE_TOUCH_WEIGHT,
      firstTouchedAt: existing?.firstTouchedAt ?? event.observedAt,
      lastReinforcedAt: event.observedAt,
    });
  }
  return Object.freeze([...sheet.values()].sort((left, right) => left.subject.localeCompare(right.subject)));
}

interface ComputeInput {
  readonly evaluatorPrincipal: string;
  readonly principle: PrincipleRef;
  readonly policy: WillPolicy;
  readonly asOf: string;
  readonly decayRate: Rational;
  readonly scorerDigest: string;
  readonly events: readonly WillEvidenceEvent[];
  readonly attentionEvents: readonly AttentionEvent[];
  readonly prior: TideRecord | null;
}

/** Pure derivation of one tide record — everything replay needs, nothing more. */
export function computeTideRecord(input: ComputeInput): TideRecord {
  if (!isUtcTimestamp(input.asOf)) throw new Error("tide asOf must be an RFC3339 UTC timestamp");
  const decayRate = parseRational(input.decayRate);
  if (compare(decayRate, ZERO) < 0 || compare(decayRate, ONE) > 0) throw new Error("tide decay rate must be between zero and one");
  const policy: WillPolicy = { ...input.policy, cutoff: input.asOf };
  const events = input.events.filter((event) => Date.parse(event.observedAt) <= Date.parse(input.asOf));
  const snapshot = evaluateWill({ evaluatorPrincipal: input.evaluatorPrincipal, principle: input.principle, policy, events, scorerDigest: input.scorerDigest });
  const baselineSnapshot = input.prior === null
    ? null
    : evaluateWill({ evaluatorPrincipal: input.evaluatorPrincipal, principle: input.principle, policy: { ...policy, cutoff: input.prior.asOf }, events, scorerDigest: input.scorerDigest });

  const carried = input.prior === null ? ZERO : multiply(parseRational(input.prior.will), decayRate);
  const mintable = snapshot.status === "complete" && (baselineSnapshot === null || baselineSnapshot.status === "complete");
  const freshMint = mintable ? subtract(snapshot.will ?? ZERO, baselineSnapshot?.will ?? ZERO) : ZERO;

  const sliceFloor = input.prior === null ? Number.NEGATIVE_INFINITY : Date.parse(input.prior.asOf);
  const slice = events.filter(
    (event): event is WillValueEvent => event.schema === "will-value-event@1" && Date.parse(event.observedAt) > sliceFloor,
  );
  const contactSheet = turnContactSheet(input.prior?.contactSheet ?? [], slice, decayRate);

  // The attention-pool amendment (will-rename-proposal.rn §8): a confirmed
  // outcome remains the sole trigger (gated on `mintable`, same as freshMint);
  // attention only sets an ADDITIONAL magnitude on top of it -- see
  // attention.ts's module doc for why this is additive rather than a
  // replacement of the natural signal-weighted value.
  //
  // Ruling a2 (option A, 2026-09-08): a like adds the SAME potential as a
  // view, gated on `policy.likesFeedPotential` -- it still allocates nothing
  // on its own (ADR-0036's zero-allocation rule is untouched; a like is
  // still never a qualifying claimant, see claimAttentionPools). `slice` is
  // already this exact window's value events; attentionPools filters it down
  // to `unit === "like"` itself, so the gate below is an empty array when the
  // policy is off, not a second filter re-derived here.
  const attentionWindowPools = attentionPools(
    input.attentionEvents,
    sliceFloor,
    Date.parse(input.asOf),
    decayRate,
    policy.likesFeedPotential ? slice : [],
  );

  // Ruling a3 (option A, 2026-09-08): the pool available to claim THIS tide
  // is the prior tide's unconverted potential, decayed at the one rate r
  // (gated on `policy.potentialCarries` -- false reproduces the pre-ruling
  // vanish exactly), plus this window's fresh contributions. Mirrors
  // `computePotential` in packages/renown-algebra/src/fold/ledger.ts (the
  // reference implementation) key for key.
  const priorPotential = input.prior?.potential ?? {};
  const decayedCarryIn = new Map<string, Rational>();
  if (policy.potentialCarries) {
    for (const [key, value] of Object.entries(priorPotential)) decayedCarryIn.set(key, multiply(value, decayRate));
  }
  const availableWorkKeys = new Set<string>([...decayedCarryIn.keys(), ...attentionWindowPools.keys()]);
  const availablePools = new Map<string, Rational>();
  for (const key of availableWorkKeys) {
    availablePools.set(key, add(decayedCarryIn.get(key) ?? ZERO, attentionWindowPools.get(key) ?? ZERO));
  }

  // The trigger rule still holds, gated on `mintable` exactly as freshMint
  // is: when nothing is mintable this tide, no work's pool converts either
  // -- everything available simply carries forward whole, decayed next
  // tide, rather than being silently claimed or dropped.
  const claim = mintable
    ? claimAttentionPoolsDetailed(slice, availablePools)
    : { total: ZERO, claimedWorkKeys: new Set<string>() as ReadonlySet<string> };
  const attentionMint = claim.total;
  const will = maximum(ZERO, add(carried, add(freshMint, attentionMint)));

  const potential: Record<string, Rational> = {};
  for (const [key, pool] of availablePools) {
    if (claim.claimedWorkKeys.has(key)) continue; // converted this tide -- resets to zero, not carried
    if (pool.numerator === "0") continue; // nothing unconverted to carry
    potential[key] = pool;
  }
  const sortedPotential = Object.freeze(
    Object.fromEntries(Object.entries(potential).sort(([left], [right]) => left.localeCompare(right))),
  );

  const components: Partial<Record<ValueKind, Rational>> = {};
  if (input.prior !== null) {
    for (const [kind, value] of Object.entries(input.prior.components) as [ValueKind, Rational][]) {
      const decayed = multiply(parseRational(value), decayRate);
      if (decayed.numerator !== "0") components[kind] = decayed;
    }
  }
  if (mintable) {
    for (const [kind, value] of Object.entries(componentDelta(snapshot, baselineSnapshot)) as [ValueKind, Rational][]) {
      const sum = add(components[kind] ?? ZERO, value);
      if (sum.numerator === "0") delete components[kind];
      else components[kind] = sum;
    }
  }

  const tideIndex = (input.prior?.tideIndex ?? 0) + 1;
  const priorTideId = input.prior?.tideId ?? null;
  const tideId = `tide:${willDigest({ evaluatorPrincipal: input.evaluatorPrincipal, asOf: input.asOf, tideIndex, priorTideId })}`;

  return Object.freeze({
    schema: "will-tide@1",
    tideId,
    evaluatorPrincipal: input.evaluatorPrincipal,
    tideIndex,
    asOf: input.asOf,
    decayRate,
    priorTideId,
    principle: input.principle,
    policy,
    scorerDigest: input.scorerDigest,
    snapshot,
    baselineSnapshot,
    carried,
    freshMint,
    attentionMint,
    will,
    components: Object.freeze(components),
    status: mintable ? "complete" : "insufficient",
    contactSheet,
    potential: sortedPotential,
  });
}

function parseTide(payload: string): TideRecord {
  const record = JSON.parse(payload) as TideRecord;
  if (record.schema !== "will-tide@1") throw new Error("stored tide payload has an unexpected schema");
  return record;
}

/** `tide run --as-of <ts>`: idempotent per (principal, asOf); persists record + sheet. */
export function runTide(input: TideRunInput): TideRunOutcome {
  const existing = input.store.tideByAsOf(input.evaluatorPrincipal, input.asOf);
  if (existing !== null) return Object.freeze({ created: false, record: parseTide(existing) });
  const priorPayload = input.store.latestTide(input.evaluatorPrincipal);
  const prior = priorPayload === null ? null : parseTide(priorPayload);
  if (prior !== null && Date.parse(input.asOf) <= Date.parse(prior.asOf)) {
    throw new Error(`tide asOf ${input.asOf} does not advance past the prior tide ${prior.asOf}`);
  }
  const events = input.store.events({ evaluatorPrincipal: input.evaluatorPrincipal });
  const attentionEvents = input.store.attentionEvents(input.evaluatorPrincipal);
  const record = computeTideRecord({
    evaluatorPrincipal: input.evaluatorPrincipal,
    principle: input.principle,
    policy: input.policy,
    asOf: input.asOf,
    decayRate: input.decayRate,
    scorerDigest: input.scorerDigest,
    events,
    attentionEvents,
    prior,
  });
  const payloadJson = canonicalJson(record);
  input.store.appendTide(
    { tideId: record.tideId, evaluatorPrincipal: record.evaluatorPrincipal, asOf: record.asOf, tideIndex: record.tideIndex, payloadJson, payloadDigest: willDigest(record) },
    new Date().toISOString(),
  );
  input.store.replaceContactSheet(
    record.evaluatorPrincipal,
    record.tideId,
    record.contactSheet.map((entry) => ({
      subject: entry.subject,
      tier: entry.tier,
      weightNumerator: entry.weight.numerator,
      weightDenominator: entry.weight.denominator,
      firstTouchedAt: entry.firstTouchedAt,
      lastReinforcedAt: entry.lastReinforcedAt,
    })),
  );
  return Object.freeze({ created: true, record });
}

export interface TideReplayOutcome {
  readonly identical: boolean;
  readonly stored: TideRecord;
  readonly recomputed: TideRecord;
}

/**
 * Recompute a stored tide from its pinned inputs and compare canonical
 * bytes. Honest by construction: the ledger is re-read, so backdated
 * evidence ingested after the tide ran surfaces as non-identity.
 */
export type WillTideReader = Pick<WillStore, "tideById" | "events" | "attentionEvents">;

/** {<Replay consumes only the canonical store's three read methods. This permits a native read-only adapter without granting ledger writes or changing evaluator semantics. ^contract ^read-only-will>} */
export function replayTide(store: WillTideReader, tideId: string): TideReplayOutcome {
  const payload = store.tideById(tideId);
  if (payload === null) throw new Error(`unknown tide ${tideId}`);
  const stored = parseTide(payload);
  const prior = stored.priorTideId === null ? null : parseTide(store.tideById(stored.priorTideId) ?? (() => { throw new Error(`tide ${tideId} references missing prior ${String(stored.priorTideId)}`); })());
  const events = store.events({ evaluatorPrincipal: stored.evaluatorPrincipal });
  const attentionEvents = store.attentionEvents(stored.evaluatorPrincipal);
  const recomputed = computeTideRecord({
    evaluatorPrincipal: stored.evaluatorPrincipal,
    principle: stored.principle,
    policy: stored.policy,
    asOf: stored.asOf,
    decayRate: stored.decayRate,
    scorerDigest: stored.scorerDigest,
    events,
    attentionEvents,
    prior,
  });
  return Object.freeze({ identical: canonicalJson(recomputed) === canonicalJson(stored), stored, recomputed });
}
