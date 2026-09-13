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
 * engagement; a repeated like never renews.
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
import { attentionPools, claimAttentionPools, type AttentionEvent } from "./attention.ts";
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
    hopAttenuation: rational(1, 2),
    maxDepth: 4,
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
  const attentionWindowPools = attentionPools(input.attentionEvents, sliceFloor, Date.parse(input.asOf), decayRate);
  const attentionMint = mintable ? claimAttentionPools(slice, attentionWindowPools) : ZERO;
  const will = maximum(ZERO, add(carried, add(freshMint, attentionMint)));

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
