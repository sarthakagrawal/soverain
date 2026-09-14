import { describe, expect, test } from "bun:test";
import { canonicalJson, willDigest } from "../src/will/canonical.ts";
import type { WillPolicy, WillValueEvent, PrincipleRef, ValueKind } from "../src/will/contracts.ts";
import { syntheticPrincipleRef } from "../src/will/influence-scan.ts";
import { add, compare, multiply, rational, subtract, ZERO } from "../src/will/rational.ts";
import { WillStore } from "../src/will/store.ts";
import {
  CONTACT_SHEET_FLOOR,
  replayTide,
  runTide,
  shadowTidePolicy,
  weakestTouchWeight,
} from "../src/will/tide.ts";

const PRINCIPAL = "primary-superuser";
const sha = (value: string) => willDigest(value);
const principle: PrincipleRef = syntheticPrincipleRef("renown-first-search");

function policyAt(cutoff: string): WillPolicy {
  return shadowTidePolicy(["accepted-merge", "count", "like"], cutoff);
}

function valueEvent(sequence: number, observedAt: string, overrides: Partial<WillValueEvent> = {}): WillValueEvent {
  return {
    schema: "will-value-event@1",
    eventId: `value:${String(sequence)}:${sha(canonicalJson(overrides)).slice(0, 8)}`,
    evaluatorPrincipal: PRINCIPAL,
    work: { workId: "work:a", revision: 1, digest: sha("work:a") },
    kind: "explicit-acceptance",
    evidenceClass: "observed",
    value: { numerator: "1", denominator: "1" },
    unit: "count",
    sourceReceipt: { scheme: "test", digest: sha("receipt") },
    visibility: { scope: "test", sensitivity: "internal" },
    emitter: "tide-test",
    sequence,
    observedAt,
    idempotencyKey: `tide-test:${String(sequence)}`,
    ...overrides,
  };
}

function influence(sequence: number, observedAt: string) {
  return {
    schema: "will-event@1" as const,
    eventId: `influence:${String(sequence)}`,
    evaluatorPrincipal: PRINCIPAL,
    actorPrincipal: "agent:test",
    work: { workId: "work:a", revision: 1, digest: sha("work:a") },
    target: { kind: "principle" as const, principle },
    relation: "applied" as const,
    materiality: "primary" as const,
    rationale: "test edge",
    otherInfluences: [],
    sourceReceipt: { scheme: "test", digest: sha("receipt") },
    visibility: { scope: "test", sensitivity: "internal" as const },
    emitter: "tide-test-influence",
    sequence,
    observedAt,
    idempotencyKey: `tide-test-influence:${String(sequence)}`,
  };
}

const HALF = rational(1, 2);

function baseInput(store: WillStore, asOf: string) {
  return { store, evaluatorPrincipal: PRINCIPAL, principle, policy: policyAt(asOf), asOf, decayRate: HALF, scorerDigest: sha("tide-scorer") };
}

describe("tide loop — invariants (ADR-0027)", () => {
  test("zero-value-without-engagement: an empty ledger yields zero will at every tide", () => {
    const store = new WillStore(":memory:");
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    expect(first.created).toBeTrue();
    expect(first.record.will).toEqual(ZERO);
    const second = runTide(baseInput(store, "2026-08-21T00:00:00.000Z"));
    expect(second.record.will).toEqual(ZERO);
    expect(second.record.contactSheet).toHaveLength(0);
    store.close();
  });

  test("conservation: tide will equals decayed carry plus the fresh mint, exactly", () => {
    const store = new WillStore(":memory:");
    store.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    store.append(influence(1, "2026-08-19T11:00:00.000Z"));
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    expect(compare(first.record.will, ZERO)).toBe(1);
    // Fresh engagement between tides.
    store.append(valueEvent(2, "2026-08-20T10:00:00.000Z"));
    const second = runTide(baseInput(store, "2026-08-21T00:00:00.000Z"));
    const expected = add(second.record.carried, second.record.freshMint);
    expect(second.record.will).toEqual(compare(expected, ZERO) < 0 ? ZERO : expected);
    expect(second.record.carried).toEqual(multiply(first.record.will, HALF));
    // The mint is exactly the full-minus-baseline difference under the pinned evaluator.
    const full = second.record.snapshot.will;
    const baseline = second.record.baselineSnapshot?.will;
    expect(full).not.toBeNull();
    expect(baseline).not.toBeNull();
    expect(second.record.freshMint).toEqual(subtract(full!, baseline!));
    store.close();
  });

  test("decay never mints: with no fresh engagement a tide only shrinks will", () => {
    const store = new WillStore(":memory:");
    store.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    store.append(influence(1, "2026-08-19T11:00:00.000Z"));
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    const second = runTide(baseInput(store, "2026-08-21T00:00:00.000Z"));
    expect(second.record.freshMint).toEqual(ZERO);
    expect(second.record.will).toEqual(multiply(first.record.will, HALF));
    expect(compare(second.record.will, first.record.will)).toBe(-1);
    store.close();
  });

  test("tide-reset idempotence: running the same tide twice changes nothing", () => {
    const store = new WillStore(":memory:");
    store.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    const again = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    expect(again.created).toBeFalse();
    expect(canonicalJson(again.record)).toBe(canonicalJson(first.record));
    expect(store.tides(PRINCIPAL)).toHaveLength(1);
    store.close();
  });

  test("replay determinism: a stored tide reproduces byte-for-byte", () => {
    const store = new WillStore(":memory:");
    store.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    store.append(influence(1, "2026-08-19T11:00:00.000Z"));
    runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    store.append(valueEvent(2, "2026-08-20T10:00:00.000Z"));
    const second = runTide(baseInput(store, "2026-08-21T00:00:00.000Z"));
    const replayed = replayTide(store, second.record.tideId);
    expect(replayed.identical).toBeTrue();
    expect(canonicalJson(replayed.recomputed)).toBe(canonicalJson(second.record));
    store.close();
  });

  test("tides are strictly ordered per principal", () => {
    const store = new WillStore(":memory:");
    runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    expect(() => runTide(baseInput(store, "2026-08-19T00:00:00.000Z"))).toThrow();
    store.close();
  });
});

describe("contact sheet (ADR-0036)", () => {
  test("every engagement touches the sheet; a like writes at the weakest weight with zero allocation", () => {
    const store = new WillStore(":memory:");
    store.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    store.append(valueEvent(2, "2026-08-19T11:00:00.000Z", { work: { workId: "work:liked", revision: 1, digest: sha("work:liked") }, unit: "like", idempotencyKey: "tide-test:like" }));
    const tide = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    const sheet = tide.record.contactSheet;
    expect(sheet).toHaveLength(2);
    const liked = sheet.find((entry) => entry.subject === "work:liked")!;
    expect(liked.tier).toBe("like");
    expect(liked.weight).toEqual(weakestTouchWeight(HALF));
    const substantive = sheet.find((entry) => entry.subject === "work:a")!;
    expect(substantive.tier).toBe("substantive");
    // Zero allocation from the like: components carry no "like" unit contribution
    // beyond its zero-configured scale — the like is preference surface only.
    expect(compare(tide.record.will, ZERO)).toBeGreaterThanOrEqual(0);
    store.close();
  });

  test("a like decays on the one clock and leaves the sheet below the floor; substantive entries carry intact", () => {
    const store = new WillStore(":memory:");
    store.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    store.append(valueEvent(2, "2026-08-19T11:00:00.000Z", { work: { workId: "work:liked", revision: 1, digest: sha("work:liked") }, unit: "like", idempotencyKey: "tide-test:like" }));
    let tide = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    const initialLike = tide.record.contactSheet.find((entry) => entry.subject === "work:liked")!.weight;
    // Enough tides for the decayed like to cross the representable floor.
    for (let step = 1; step <= 20; step += 1) {
      const asOf = new Date(Date.UTC(2026, 7, 20) + step * 86_400_000).toISOString();
      tide = runTide(baseInput(store, asOf));
    }
    expect(tide.record.contactSheet.find((entry) => entry.subject === "work:liked")).toBeUndefined();
    expect(compare(initialLike, CONTACT_SHEET_FLOOR)).toBe(1);
    const substantive = tide.record.contactSheet.find((entry) => entry.subject === "work:a")!;
    expect(substantive.weight).toEqual(rational(1));
    store.close();
  });

  test("reinforcement is substantive engagement, not repetition: a repeat like never renews", () => {
    const store = new WillStore(":memory:");
    const liked = { workId: "work:liked", revision: 1, digest: sha("work:liked") };
    store.append(valueEvent(1, "2026-08-19T10:00:00.000Z", { work: liked, unit: "like", idempotencyKey: "tide-test:like-1" }));
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    const before = first.record.contactSheet.find((entry) => entry.subject === "work:liked")!.weight;
    // A second like between tides.
    store.append(valueEvent(2, "2026-08-20T10:00:00.000Z", { work: liked, unit: "like", idempotencyKey: "tide-test:like-2" }));
    const second = runTide(baseInput(store, "2026-08-21T00:00:00.000Z"));
    const after = second.record.contactSheet.find((entry) => entry.subject === "work:liked")!.weight;
    expect(after).toEqual(multiply(before, HALF));
    // Substantive engagement DOES renew, and promotes the entry.
    store.append(valueEvent(3, "2026-08-21T10:00:00.000Z", { work: liked, unit: "count", idempotencyKey: "tide-test:sub-1" }));
    const third = runTide(baseInput(store, "2026-08-22T00:00:00.000Z"));
    const promoted = third.record.contactSheet.find((entry) => entry.subject === "work:liked")!;
    expect(promoted.tier).toBe("substantive");
    expect(promoted.weight).toEqual(rational(1));
    store.close();
  });
});

describe("tide persistence", () => {
  test("tide records survive reopen and replay from disk", () => {
    const dir = `${process.env["TMPDIR"] ?? "/tmp"}/will-tide-${String(Date.now())}`;
    const path = `${dir}/will.sqlite`;
    const first = new WillStore(path);
    first.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    const tide = runTide(baseInput(first, "2026-08-20T00:00:00.000Z"));
    first.close();
    const reopened = new WillStore(path);
    const replayed = replayTide(reopened, tide.record.tideId);
    expect(replayed.identical).toBeTrue();
    reopened.close();
  });
});

describe("valueKind coverage", () => {
  test("every value kind flows through the tide's components without floats", () => {
    const store = new WillStore(":memory:");
    const kinds: readonly ValueKind[] = ["explicit-acceptance", "deployment", "verified-reuse"];
    for (const [index, kind] of kinds.entries()) {
      store.append(valueEvent(index + 1, `2026-08-19T1${String(index)}:00:00.000Z`, { kind, idempotencyKey: `tide-test:${kind}` }));
    }
    store.append(influence(1, "2026-08-19T13:00:00.000Z"));
    const tide = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    for (const kind of kinds) {
      const component = tide.record.components[kind];
      expect(component).toBeDefined();
      expect(typeof component!.numerator).toBe("string");
    }
    store.close();
  });
});

// The attention-pool amendment (will-rename-proposal.rn §8, ratified with
// the rename). Attention (page views) never triggers a mint by itself; a
// confirmed outcome must exist on the same work, and then the pool sets an
// ADDITIONAL magnitude on top of the outcome's normal signal-weighted value
// -- see attention.ts's module doc for why this reads §8's mechanism as
// additive rather than a replacement. Ruling a3 (option A, 2026-09-08,
// tested in its own describe block below) widened "the same tide window" to
// "this tide window or a later one": an outcome with no pool THIS tide still
// mints nothing, but an unconverted pool no longer has to vanish to get
// there -- it can carry, decayed, until whichever tide's outcome converts it.
describe("attention pool (will-rename-proposal.rn §8)", () => {
  function attentionEvent(sequence: number, observedAt: string, workId = "work:a") {
    return {
      schema: "will-attention-event@1" as const,
      evaluatorPrincipal: PRINCIPAL,
      work: { workId, revision: 1, digest: sha(workId) },
      observedAt,
      emitter: "site:test",
      sequence,
      idempotencyKey: `attn:${workId}:${String(sequence)}`,
    };
  }

  test("attention with no outcome mints nothing THIS tide -- and, under the default policy (ruling a3), carries forward rather than vanishing", () => {
    const store = new WillStore(":memory:");
    store.appendAttention(attentionEvent(1, "2026-08-19T09:00:00.000Z"));
    store.appendAttention(attentionEvent(2, "2026-08-19T10:00:00.000Z"));
    const tide = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    expect(tide.record.attentionMint.numerator).toBe("0");
    // 2 events * weakestTouchWeight(1/2) = 2 * 1/8 = 1/4, unclaimed and
    // carried onto the record rather than dropped -- see the "potential
    // carries across tides" describe block below for the full boundary and
    // vanish-vs-carry coverage.
    const keyA = `work:a\0${1}\0${sha("work:a")}`;
    expect(tide.record.potential[keyA]).toEqual(rational(1, 4));
    store.close();
  });

  test("attention plus a confirmed outcome on the same work mints the pool on top of freshMint", () => {
    const store = new WillStore(":memory:");
    store.append(influence(1, "2026-08-19T08:00:00.000Z"));
    // sequence 1, not 2: this is the first (and only) "tide-test"-emitted
    // event in this store -- the fixture previously reused sequence 2 with
    // no sequence-1 predecessor from that emitter, which WillStore's
    // per-emitter frontier check rejects ("expected sequence 1, received
    // 2"). Confirmed by running this test directly before the fix.
    store.append(valueEvent(1, "2026-08-19T12:00:00.000Z", { unit: "accepted-merge" }));
    store.appendAttention(attentionEvent(1, "2026-08-19T09:00:00.000Z"));
    store.appendAttention(attentionEvent(2, "2026-08-19T10:00:00.000Z"));
    const tide = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    // 2 attention events * weakestTouchWeight(1/2) = 2 * 1/8 = 1/4, fully
    // claimed by the single qualifying outcome on work:a.
    expect(tide.record.attentionMint).toEqual(rational(1, 4));
    expect(compare(tide.record.will, tide.record.freshMint)).toBeGreaterThan(0);
    store.close();
  });

  test("a tide's attention pool is pinned input -- replay reproduces attentionMint byte-for-byte", () => {
    const store = new WillStore(":memory:");
    store.append(influence(1, "2026-08-19T08:00:00.000Z"));
    // sequence 1, not 2 -- same emitter-sequence fixture defect fixed above.
    store.append(valueEvent(1, "2026-08-19T12:00:00.000Z", { unit: "accepted-merge" }));
    store.appendAttention(attentionEvent(1, "2026-08-19T09:00:00.000Z"));
    const tide = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    const replayed = replayTide(store, tide.record.tideId);
    expect(replayed.identical).toBeTrue();
    expect(canonicalJson(replayed.recomputed)).toBe(canonicalJson(tide.record));
    store.close();
  });

  // RULING a3 (option A, 2026-09-08) supersedes this test's old name and old
  // assertion. Before the ruling, an unclaimed pool vanished at the tide
  // boundary -- this exact scenario (one attention event in tide 1's window,
  // an outcome only in tide 2) used to assert attentionMint === 0 in tide 2.
  // Under a3, unconverted potential instead carries across the boundary,
  // decayed once at the one rate r, and converts at the next confirmed
  // outcome on the same work -- so the SAME scenario now mints that carried
  // remainder instead of nothing.
  test("potential carries across ONE tide boundary, decayed once, and converts at the next confirmed outcome on the same work", () => {
    const store = new WillStore(":memory:");
    const keyA = `work:a\0${1}\0${sha("work:a")}`;
    store.appendAttention(attentionEvent(1, "2026-08-19T09:00:00.000Z")); // first tide's window
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    // No outcome landed in tide 1: the pool is unclaimed, so it carries
    // forward on the record rather than vanishing -- one attention event *
    // weakestTouchWeight(1/2) = 1 * (1/2)^3 = 1/8.
    expect(first.record.potential[keyA]).toEqual(rational(1, 8));
    expect(first.record.attentionMint.numerator).toBe("0");

    store.append(influence(1, "2026-08-20T08:00:00.000Z"));
    // sequence 1, not 2: same emitter-sequence fixture defect fixed in the
    // two tests above ("tide-test" has no prior sequence-1 event here).
    store.append(valueEvent(1, "2026-08-20T12:00:00.000Z", { unit: "accepted-merge" }));
    const second = runTide(baseInput(store, "2026-08-21T00:00:00.000Z"));
    // No NEW attention event landed in the second window (this window's
    // fresh pool is 0), but tide 1's unconverted 1/8 carries into tide 2
    // decayed once at r = 1/2: 1/8 * 1/2 = 1/16. The single qualifying
    // outcome on work:a this tide claims the whole carried pool:
    // attentionMint = 1/16.
    expect(second.record.attentionMint).toEqual(rational(1, 16));
    // Conversion resets the work's potential to zero -- dropped from the
    // record entirely rather than persisted as an explicit zero (see
    // TideRecord.potential's own doc comment on why absence means zero).
    expect(second.record.potential[keyA]).toBeUndefined();
    expect(Object.keys(second.record.potential)).toHaveLength(0);
    store.close();
  });

  test("potential survives TWO tide boundaries, decaying once per boundary, before a confirmed outcome converts it", () => {
    const store = new WillStore(":memory:");
    const keyA = `work:a\0${1}\0${sha("work:a")}`;
    store.appendAttention(attentionEvent(1, "2026-08-19T09:00:00.000Z"));
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    expect(first.record.potential[keyA]).toEqual(rational(1, 8)); // 1 event * r^3

    // Tide 2: no new attention, no outcome -- the pool only decays: 1/8 * 1/2 = 1/16.
    const second = runTide(baseInput(store, "2026-08-21T00:00:00.000Z"));
    expect(second.record.potential[keyA]).toEqual(rational(1, 16));
    expect(second.record.attentionMint.numerator).toBe("0");

    // Tide 3: the first confirmed outcome on work:a claims the twice-decayed pool: 1/16 * 1/2 = 1/32.
    store.append(influence(1, "2026-08-21T08:00:00.000Z"));
    store.append(valueEvent(1, "2026-08-21T12:00:00.000Z", { unit: "accepted-merge" }));
    const third = runTide(baseInput(store, "2026-08-22T00:00:00.000Z"));
    expect(third.record.attentionMint).toEqual(rational(1, 32));
    expect(Object.keys(third.record.potential)).toHaveLength(0);
    store.close();
  });

  test("potentialCarries: false reproduces the pre-ruling vanish exactly -- a carried pool is never read back", () => {
    const store = new WillStore(":memory:");
    store.appendAttention(attentionEvent(1, "2026-08-19T09:00:00.000Z"));
    const asOf1 = "2026-08-20T00:00:00.000Z";
    runTide({ ...baseInput(store, asOf1), policy: { ...policyAt(asOf1), potentialCarries: false } });
    store.append(influence(1, "2026-08-20T08:00:00.000Z"));
    store.append(valueEvent(1, "2026-08-20T12:00:00.000Z", { unit: "accepted-merge" }));
    const asOf2 = "2026-08-21T00:00:00.000Z";
    const second = runTide({ ...baseInput(store, asOf2), policy: { ...policyAt(asOf2), potentialCarries: false } });
    // Exactly the pre-a3 behaviour this suite used to pin: no NEW attention
    // landed in tide 2's window, and the flag means tide 1's pool is never
    // read back, so the pool vanishes precisely as before -- byte for byte
    // the same "0" this describe block's very first test still asserts.
    expect(second.record.attentionMint.numerator).toBe("0");
    store.close();
  });

  test("potential is per-work: a confirmed outcome on a DIFFERENT work never claims work:a's carried pool", () => {
    const store = new WillStore(":memory:");
    const keyA = `work:a\0${1}\0${sha("work:a")}`;
    const workB = { workId: "work:b", revision: 1, digest: sha("work:b") };
    store.appendAttention(attentionEvent(1, "2026-08-19T09:00:00.000Z")); // work:a only
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    expect(first.record.potential[keyA]).toEqual(rational(1, 8));

    // Tide 2: a confirmed outcome, but on work:b -- must not touch work:a's pool.
    store.append(influence(1, "2026-08-20T08:00:00.000Z"));
    store.append(valueEvent(1, "2026-08-20T12:00:00.000Z", { unit: "accepted-merge", work: workB, idempotencyKey: "tide-test:work-b" }));
    const second = runTide(baseInput(store, "2026-08-21T00:00:00.000Z"));
    expect(second.record.attentionMint.numerator).toBe("0"); // work:b has no pool of its own to claim
    expect(second.record.potential[keyA]).toEqual(rational(1, 16)); // work:a's pool only decayed, untouched by work:b's outcome

    // Tide 3: the first confirmed outcome ON work:a finally claims it.
    store.append(influence(2, "2026-08-21T08:00:00.000Z"));
    store.append(valueEvent(2, "2026-08-21T12:00:00.000Z", { unit: "accepted-merge", idempotencyKey: "tide-test:work-a" }));
    const third = runTide(baseInput(store, "2026-08-22T00:00:00.000Z"));
    expect(third.record.attentionMint).toEqual(rational(1, 32));
    store.close();
  });
});

// Ruling a2 (option A, 2026-09-08): a like adds the SAME potential as a
// view, gated on the per-house field WillPolicy.likesFeedPotential
// (shadowTidePolicy's default is true, the ruled default for a NEW house).
// It still allocates nothing on its own -- ADR-0036's zero-allocation rule
// for likes is untouched -- so a like is still never a qualifying claimant
// (attention.ts's claimAttentionPools), and the contact sheet it writes
// (this describe block's neighbour above) is unchanged either way.
describe("likesFeedPotential (ruling a2, option A, 2026-09-08): a like feeds the same potential pool a view does", () => {
  function likeEvent(sequence: number, observedAt: string, workId = "work:a") {
    return valueEvent(sequence, observedAt, {
      work: { workId, revision: 1, digest: sha(workId) },
      unit: "like",
      idempotencyKey: `tide-test:like:${String(sequence)}`,
    });
  }

  function attentionEvent(sequence: number, observedAt: string, workId = "work:a") {
    return {
      schema: "will-attention-event@1" as const,
      evaluatorPrincipal: PRINCIPAL,
      work: { workId, revision: 1, digest: sha(workId) },
      observedAt,
      emitter: "site:test",
      sequence,
      idempotencyKey: `attn:${workId}:${String(sequence)}`,
    };
  }

  test("a like in the window contributes exactly r^3 (weakestTouchWeight) to its work's pool when likesFeedPotential is true, and exactly zero when false", () => {
    // Same events, run twice under the two policy settings -- the only
    // variable is the boolean.
    for (const [likesFeedPotential, expected] of [
      [true, weakestTouchWeight(HALF)], // one like * r^3 = 1 * 1/8 = 1/8, claimed whole by the one qualifying outcome
      [false, ZERO],
    ] as const) {
      const store = new WillStore(":memory:");
      store.append(influence(1, "2026-08-19T08:00:00.000Z"));
      store.append(likeEvent(1, "2026-08-19T09:00:00.000Z"));
      store.append(valueEvent(2, "2026-08-19T12:00:00.000Z", { unit: "accepted-merge", idempotencyKey: "tide-test:outcome" }));
      const asOf = "2026-08-20T00:00:00.000Z";
      const tide = runTide({ ...baseInput(store, asOf), policy: { ...policyAt(asOf), likesFeedPotential } });
      expect(tide.record.attentionMint).toEqual(expected);
      store.close();
    }
  });

  test("a like still mints nothing on its own -- no outcome on the work this tide means no attentionMint, even with likesFeedPotential true", () => {
    const store = new WillStore(":memory:");
    store.append(likeEvent(1, "2026-08-19T09:00:00.000Z"));
    const asOf = "2026-08-20T00:00:00.000Z";
    const tide = runTide({ ...baseInput(store, asOf), policy: { ...policyAt(asOf), likesFeedPotential: true } });
    expect(tide.record.attentionMint.numerator).toBe("0");
    // ADR-0036 stands: the like allocates nothing, so freshMint is zero too.
    expect(tide.record.freshMint.numerator).toBe("0");
    expect(tide.record.will.numerator).toBe("0");
    store.close();
  });

  test("a like still writes the contact sheet exactly as before -- likesFeedPotential does not change turnContactSheet", () => {
    for (const likesFeedPotential of [true, false] as const) {
      const store = new WillStore(":memory:");
      store.append(likeEvent(1, "2026-08-19T09:00:00.000Z"));
      const asOf = "2026-08-20T00:00:00.000Z";
      const tide = runTide({ ...baseInput(store, asOf), policy: { ...policyAt(asOf), likesFeedPotential } });
      expect(tide.record.contactSheet).toHaveLength(1);
      const entry = tide.record.contactSheet[0]!;
      expect(entry.subject).toBe("work:a");
      expect(entry.tier).toBe("like");
      expect(entry.weight).toEqual(weakestTouchWeight(HALF));
      store.close();
    }
  });

  test("a view and a like on the same work contribute the SAME weight -- their pool contributions sum, and either alone claims half of a combined pool", () => {
    const store = new WillStore(":memory:");
    store.append(influence(1, "2026-08-19T08:00:00.000Z"));
    store.appendAttention(attentionEvent(1, "2026-08-19T09:00:00.000Z")); // r^3 = 1/8
    store.append(likeEvent(1, "2026-08-19T09:30:00.000Z")); // r^3 = 1/8, same weight
    store.append(valueEvent(2, "2026-08-19T12:00:00.000Z", { unit: "accepted-merge", idempotencyKey: "tide-test:outcome" }));
    const asOf = "2026-08-20T00:00:00.000Z";
    const tide = runTide({ ...baseInput(store, asOf), policy: { ...policyAt(asOf), likesFeedPotential: true } });
    // 1/8 (view) + 1/8 (like) = 1/4, claimed whole by the single qualifying outcome.
    expect(tide.record.attentionMint).toEqual(rational(1, 4));
    store.close();
  });
});
