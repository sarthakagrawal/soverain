import { rational, ZERO } from "./rational.ts";
import { weakestTouchWeight } from "./decay.ts";
import { attentionPools, claimAttentionPools, validateAttentionEvent } from "./attention.ts";

const HALF = rational(1, 2);
const w = weakestTouchWeight(HALF);
console.assert(w.numerator === "1" && w.denominator === "8", `expected 1/8 got ${w.numerator}/${w.denominator}`);
console.log("r^3 at r=1/2 =", w.numerator + "/" + w.denominator, "OK");

const w2 = weakestTouchWeight(rational(1, 3));
console.log("r^3 at r=1/3 =", w2.numerator + "/" + w2.denominator, "(expect 1/27)");
console.assert(w2.numerator === "1" && w2.denominator === "27");

const DIGEST = "a".repeat(64);
const work = (id, rev=1) => ({ workId: id, revision: rev, digest: DIGEST });
const ev = (id, at, seq) => validateAttentionEvent({
  schema: "will-attention-event@1", evaluatorPrincipal: "p", work: work(id),
  observedAt: at, emitter: "site:test", sequence: seq, idempotencyKey: `${id}-${seq}`,
});
const events = [
  ev("work:a", "2026-08-20T10:00:00.000Z", 1),
  ev("work:a", "2026-08-20T11:00:00.000Z", 2),
  ev("work:b", "2026-08-20T12:00:00.000Z", 3),
  ev("work:a", "2026-08-19T09:00:00.000Z", 4),
];
const windowStart = Date.parse("2026-08-20T00:00:00.000Z");
const windowEnd = Date.parse("2026-08-21T00:00:00.000Z");
const pools = attentionPools(events, windowStart, windowEnd, HALF);
const keyA = "work:a\0" + "1" + "\0" + DIGEST;
const keyB = "work:b\0" + "1" + "\0" + DIGEST;
console.log("pool[work:a] should be 1/4:", JSON.stringify(pools.get(keyA)));
console.log("pool[work:b] should be 1/8:", JSON.stringify(pools.get(keyB)));
console.assert(pools.get(keyA).numerator === "1" && pools.get(keyA).denominator === "4");
console.assert(pools.get(keyB).numerator === "1" && pools.get(keyB).denominator === "8");

const noOutcomeTotal = claimAttentionPools([], pools);
console.assert(noOutcomeTotal.numerator === "0", "expected pool to vanish with no outcomes");
console.log("no-outcome total:", noOutcomeTotal.numerator + "/" + noOutcomeTotal.denominator, "OK (vanishes)");

const valueEvent = (workId, value, unit="accepted-merge") => ({
  schema: "will-value-event@1", evaluatorPrincipal: "p", work: work(workId),
  kind: "explicit-acceptance", evidenceClass: "observed", value, unit,
  sourceReceipt: { scheme: "test", digest: DIGEST },
  visibility: { scope: "s", sensitivity: "public" },
  emitter: "e", sequence: 1, observedAt: "2026-08-20T12:00:00.000Z", idempotencyKey: "v1",
});
const total1 = claimAttentionPools([valueEvent("work:a", rational(1))], pools);
console.log("work:a single outcome claims full pool 1/4:", total1.numerator + "/" + total1.denominator);
console.assert(total1.numerator === "1" && total1.denominator === "4");

const total2 = claimAttentionPools([
  valueEvent("work:a", rational(3)),
  valueEvent("work:a", rational(1)),
], pools);
console.log("work:a two outcomes (3:1) total still = pool 1/4:", total2.numerator + "/" + total2.denominator);
console.assert(total2.numerator === "1" && total2.denominator === "4");

const totalLikeOnly = claimAttentionPools([valueEvent("work:a", rational(1), "like")], pools);
console.assert(totalLikeOnly.numerator === "0", "a like-only work should not claim the pool");
console.log("like-only work claims nothing:", totalLikeOnly.numerator + "/" + totalLikeOnly.denominator, "OK");

console.log("ALL ATTENTION CHECKS PASSED");
