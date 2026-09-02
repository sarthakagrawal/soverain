import { rational, ZERO, compare } from "./rational.ts";
import { computeTideRecord, shadowTidePolicy } from "./tide.ts";

const DIGEST = "a".repeat(64);
const work = (id, rev=1) => ({ workId: id, revision: rev, digest: DIGEST });
const principle = { principleId: "p1", displayLabel: "p", handle: "p", revision: "r1", digest: DIGEST, clauses: ["c"] };

const valueEvent = (id, workId, value, at, unit="accepted-merge", seq=1) => ({
  schema: "will-value-event@1", eventId: id, evaluatorPrincipal: "sarthak", work: work(workId),
  kind: "explicit-acceptance", evidenceClass: "observed", value, unit,
  sourceReceipt: { scheme: "test", digest: DIGEST },
  visibility: { scope: "s", sensitivity: "public" },
  emitter: "e1", sequence: seq, observedAt: at, idempotencyKey: id,
});

const attentionEvent = (workId, at, seq) => ({
  schema: "will-attention-event@1", evaluatorPrincipal: "sarthak", work: work(workId),
  observedAt: at, emitter: "site:test", sequence: seq, idempotencyKey: `att-${workId}-${seq}`,
});

const policy = shadowTidePolicy(["accepted-merge"], "2026-08-20T00:00:00.000Z");
const HALF = rational(1, 2);

// Tide 1: one outcome on work:a, three attention events on work:a in the same window -> pool 3/8 claimed
const events1 = [valueEvent("v1", "work:a", rational(1), "2026-08-19T12:00:00.000Z")];
const attn1 = [
  attentionEvent("work:a", "2026-08-19T10:00:00.000Z", 1),
  attentionEvent("work:a", "2026-08-19T11:00:00.000Z", 2),
  attentionEvent("work:a", "2026-08-19T13:00:00.000Z", 3),
];
const tide1 = computeTideRecord({
  evaluatorPrincipal: "sarthak", principle, policy, asOf: "2026-08-20T00:00:00.000Z",
  decayRate: HALF, scorerDigest: "sd1", events: events1, attentionEvents: attn1, prior: null,
});
console.log("tide1 status:", tide1.status, "freshMint:", tide1.freshMint, "attentionMint:", tide1.attentionMint, "will:", tide1.will);
// 3 attention events * r^3 (1/8) = 3/8; single outcome claims the whole pool
console.assert(tide1.attentionMint.numerator === "3" && tide1.attentionMint.denominator === "8", "expected attentionMint 3/8");
console.assert(compare(tide1.will, tide1.freshMint) > 0, "will should exceed freshMint alone (attention added on top)");

// Tide 2 (from tide1): attention on work:b but NO outcome on work:b this tide -> vanishes, contributes 0
const attn2 = [attentionEvent("work:b", "2026-08-20T05:00:00.000Z", 1)];
const tide2 = computeTideRecord({
  evaluatorPrincipal: "sarthak", principle, policy: shadowTidePolicy(["accepted-merge"], "2026-08-21T00:00:00.000Z"),
  asOf: "2026-08-21T00:00:00.000Z", decayRate: HALF, scorerDigest: "sd1",
  events: events1, attentionEvents: [...attn1, ...attn2], prior: tide1,
});
console.log("tide2 status:", tide2.status, "attentionMint (expect 0/1, vanished):", tide2.attentionMint);
console.assert(tide2.attentionMint.numerator === "0", "unclaimed pool on work:b should vanish, not carry");

console.log("ALL TIDE+ATTENTION INTEGRATION CHECKS PASSED");
