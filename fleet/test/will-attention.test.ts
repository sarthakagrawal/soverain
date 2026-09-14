import { describe, expect, test } from "bun:test";
import { rational, ZERO } from "../src/will/rational.ts";
import type { WillValueEvent } from "../src/will/contracts.ts";
import {
  attentionPools,
  claimAttentionPools,
  validateAttentionEvent,
  AttentionValidationError,
  type AttentionEvent,
} from "../src/will/attention.ts";

const DIGEST = "a".repeat(64);
const work = (id: string, revision = 1) => ({ workId: id, revision, digest: DIGEST });
const HALF = rational(1, 2);

function attentionEvent(workId: string, observedAt: string, sequence: number): AttentionEvent {
  return validateAttentionEvent({
    schema: "will-attention-event@1",
    evaluatorPrincipal: "sarthak",
    work: work(workId),
    observedAt,
    emitter: "site:test",
    sequence,
    idempotencyKey: `${workId}-${sequence}`,
  });
}

function valueEvent(workId: string, value: ReturnType<typeof rational>, unit = "accepted-merge"): WillValueEvent {
  return {
    schema: "will-value-event@1",
    eventId: `v-${workId}-${unit}-${value.numerator}`,
    evaluatorPrincipal: "sarthak",
    work: work(workId),
    kind: "explicit-acceptance",
    evidenceClass: "observed",
    value,
    unit,
    sourceReceipt: { scheme: "test", digest: DIGEST },
    visibility: { scope: "s", sensitivity: "public" },
    emitter: "e",
    sequence: 1,
    observedAt: "2026-08-20T12:00:00.000Z",
    idempotencyKey: `v-${workId}-${unit}-${value.numerator}`,
  } as WillValueEvent;
}

describe("validateAttentionEvent", () => {
  test("accepts a well-formed anonymous view", () => {
    expect(() => attentionEvent("work:a", "2026-08-20T10:00:00.000Z", 1)).not.toThrow();
  });

  test("rejects a missing work ref", () => {
    expect(() =>
      validateAttentionEvent({
        schema: "will-attention-event@1",
        evaluatorPrincipal: "sarthak",
        observedAt: "2026-08-20T10:00:00.000Z",
        emitter: "site:test",
        sequence: 1,
        idempotencyKey: "x",
      }),
    ).toThrow(AttentionValidationError);
  });

  test("carries no evaluatorPrincipal-scoped claim beyond the house it belongs to -- no materiality, no kind, no rationale fields exist to validate", () => {
    const event = attentionEvent("work:a", "2026-08-20T10:00:00.000Z", 1);
    expect(Object.keys(event).sort()).toEqual(
      ["emitter", "evaluatorPrincipal", "idempotencyKey", "observedAt", "schema", "sequence", "work"].sort(),
    );
  });
});

describe("attentionPools -- the per-tide-window pool, r^3 per event", () => {
  test("sums r^3 once per attention event within the window, per work", () => {
    const events = [
      attentionEvent("work:a", "2026-08-20T10:00:00.000Z", 1),
      attentionEvent("work:a", "2026-08-20T11:00:00.000Z", 2),
      attentionEvent("work:b", "2026-08-20T12:00:00.000Z", 3),
    ];
    const pools = attentionPools(events, Date.parse("2026-08-20T00:00:00.000Z"), Date.parse("2026-08-21T00:00:00.000Z"), HALF);
    const keyA = `work:a\0${1}\0${DIGEST}`;
    const keyB = `work:b\0${1}\0${DIGEST}`;
    expect(pools.get(keyA)).toEqual(rational(1, 4)); // 2 events * 1/8
    expect(pools.get(keyB)).toEqual(rational(1, 8)); // 1 event * 1/8
  });

  test("excludes events outside the window (already folded into a prior tide, or not yet due)", () => {
    const events = [
      attentionEvent("work:a", "2026-08-19T09:00:00.000Z", 1), // before window
      attentionEvent("work:a", "2026-08-20T10:00:00.000Z", 2), // in window
      attentionEvent("work:a", "2026-08-22T10:00:00.000Z", 3), // after window
    ];
    const pools = attentionPools(events, Date.parse("2026-08-20T00:00:00.000Z"), Date.parse("2026-08-21T00:00:00.000Z"), HALF);
    const keyA = `work:a\0${1}\0${DIGEST}`;
    expect(pools.get(keyA)).toEqual(rational(1, 8)); // only the one in-window event
  });

  test("a decay rate of zero produces an empty (zero-weighted) pool -- attention weighs nothing when nothing carries", () => {
    const events = [attentionEvent("work:a", "2026-08-20T10:00:00.000Z", 1)];
    const pools = attentionPools(events, Date.parse("2026-08-20T00:00:00.000Z"), Date.parse("2026-08-21T00:00:00.000Z"), ZERO);
    const keyA = `work:a\0${1}\0${DIGEST}`;
    expect(pools.get(keyA)!.numerator).toBe("0");
  });
});

describe("attentionPools -- likeValueEvents (ruling a2, option A, 2026-09-08): a like adds the same potential as a view", () => {
  const WINDOW_START = Date.parse("2026-08-20T00:00:00.000Z");
  const WINDOW_END = Date.parse("2026-08-21T00:00:00.000Z");
  const keyA = `work:a\0${1}\0${DIGEST}`;

  test("a like-unit value event inside the window contributes exactly r^3 to its work's pool", () => {
    const likeEvent = { ...valueEvent("work:a", rational(1), "like"), observedAt: "2026-08-20T10:00:00.000Z" };
    const pools = attentionPools([], WINDOW_START, WINDOW_END, HALF, [likeEvent]);
    // weakestTouchWeight(1/2) = (1/2)^3 = 1/8, exactly what one anonymous
    // attention event would contribute (decay.ts's weakestTouchWeight,
    // shared by both channels).
    expect(pools.get(keyA)).toEqual(rational(1, 8));
  });

  test("a view and a like on the same work in the same window contribute the SAME weight, and sum", () => {
    const attention = [attentionEvent("work:a", "2026-08-20T09:00:00.000Z", 1)];
    const likeEvent = { ...valueEvent("work:a", rational(1), "like"), observedAt: "2026-08-20T10:00:00.000Z" };
    const pools = attentionPools(attention, WINDOW_START, WINDOW_END, HALF, [likeEvent]);
    // Both channels write weakestTouchWeight(1/2) = 1/8 into the same pool:
    // 1/8 (the view) + 1/8 (the like) = 1/4.
    expect(pools.get(keyA)).toEqual(rational(1, 4));
  });

  test("a non-like unit in likeValueEvents is ignored -- only unit === 'like' feeds the pool", () => {
    const substantive = { ...valueEvent("work:a", rational(1), "accepted-merge"), observedAt: "2026-08-20T10:00:00.000Z" };
    const pools = attentionPools([], WINDOW_START, WINDOW_END, HALF, [substantive]);
    expect(pools.has(keyA)).toBeFalse();
  });

  test("a like-unit value event outside the window is excluded, same as an attention event would be", () => {
    const before = { ...valueEvent("work:a", rational(1), "like"), observedAt: "2026-08-19T09:00:00.000Z" };
    const after = { ...valueEvent("work:a", rational(1), "like"), observedAt: "2026-08-22T10:00:00.000Z" };
    const pools = attentionPools([], WINDOW_START, WINDOW_END, HALF, [before, after]);
    expect(pools.has(keyA)).toBeFalse();
  });

  test("omitting likeValueEvents entirely reproduces the pre-ruling behaviour -- no fourth-argument regression", () => {
    const attention = [attentionEvent("work:a", "2026-08-20T09:00:00.000Z", 1)];
    const pools = attentionPools(attention, WINDOW_START, WINDOW_END, HALF);
    expect(pools.get(keyA)).toEqual(rational(1, 8));
  });
});

describe("claimAttentionPools -- trigger vs magnitude (contracts.ts's oldest rule, restated by §8)", () => {
  test("a pool with no qualifying outcome on its work this tide vanishes -- attention alone mints nothing", () => {
    const pools = new Map([[`work:a\0${1}\0${DIGEST}`, rational(1, 4)]]);
    const total = claimAttentionPools([], pools);
    expect(total.numerator).toBe("0");
  });

  test("a single substantive outcome on the pooled work claims the whole pool", () => {
    const pools = new Map([[`work:a\0${1}\0${DIGEST}`, rational(1, 4)]]);
    const total = claimAttentionPools([valueEvent("work:a", rational(1))], pools);
    expect(total).toEqual(rational(1, 4));
  });

  test("two outcomes on the same work split the pool proportional to their own declared value ('the existing materiality machinery')", () => {
    const pools = new Map([[`work:a\0${1}\0${DIGEST}`, rational(1, 4)]]);
    const total = claimAttentionPools(
      [valueEvent("work:a", rational(3)), valueEvent("work:a", rational(1))],
      pools,
    );
    // the total minted from the pool is conserved regardless of how it's split
    expect(total).toEqual(rational(1, 4));
  });

  test("a like-unit event is never a qualifying outcome -- ADR-0036's zero-allocation rule holds under attention too", () => {
    const pools = new Map([[`work:a\0${1}\0${DIGEST}`, rational(1, 4)]]);
    const total = claimAttentionPools([valueEvent("work:a", rational(1), "like")], pools);
    expect(total.numerator).toBe("0");
  });

  test("a refund/revert (non-positive declared value) does not compete for the pool", () => {
    const pools = new Map([[`work:a\0${1}\0${DIGEST}`, rational(1, 4)]]);
    const total = claimAttentionPools([valueEvent("work:a", rational(-1), "refund")], pools);
    expect(total.numerator).toBe("0");
  });

  test("attention on an unpooled work contributes nothing, and an empty pool map is a no-op", () => {
    const total = claimAttentionPools([valueEvent("work:z", rational(1))], new Map());
    expect(total.numerator).toBe("0");
  });
});
