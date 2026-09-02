import { describe, expect, test } from "bun:test";
import { createGoodwillEvaluator, evaluateGoodwill, goodwillDigest, rational, validateGoodwillPolicy, type GoodwillEvidenceEvent, type GoodwillInfluenceEvent, type GoodwillPolicy, type GoodwillValueEvent, type PrincipleRef, type ValueKind, type WorkRef } from "../src/index.ts";

const sha = (value: string) => goodwillDigest(value);
const principle: PrincipleRef = { principleId: "principle:b-and-w-thinking", displayLabel: "b&w-thinking", handle: "b-and-w-thinking", revision: "1", digest: sha("principle-1"), clauses: ["theme-duality", "influence-honesty"] };
const policy: GoodwillPolicy = {
  schema: "goodwill-policy@1", policyId: "test-policy", version: "1", sourceSeed: rational(1), attributionBudget: rational(1),
  materialityWeights: { primary: rational(4), substantial: rational(2), supporting: rational(1) },
  signalWeights: Object.fromEntries(["realized-net-revenue", "qualified-usage", "explicit-acceptance", "verified-reuse", "deployment", "downstream-citation", "refund", "revert", "correction"].map((kind) => [kind, rational(kind === "refund" || kind === "revert" ? -1 : kind === "qualified-usage" ? 1 : kind === "realized-net-revenue" ? 2 : 1)])) as Record<ValueKind, ReturnType<typeof rational>>,
  componentCaps: {},
  unitScales: { usd: rational(1), count: rational(1) }, hopAttenuation: rational(1, 2), maxDepth: 4,
  cutoff: "2026-08-19T23:59:59Z", eligibleEvidenceClasses: ["observed", "causally-identified"], prohibitedUses: ["person or agent evaluation", "project authority", "runtime authority", "fleet activation"],
};
const work = (id: string, revision: number): WorkRef => ({ workId: id, revision, digest: sha(`${id}:${String(revision)}`) });
const receipt = { scheme: "test", digest: sha("receipt") };
const visibility = { scope: "test", sensitivity: "internal" as const };

function valueEvent(target: WorkRef, value = 10, overrides: Partial<GoodwillValueEvent> = {}): GoodwillValueEvent {
  return { schema: "goodwill-value-event@1", eventId: `value:${target.workId}`, evaluatorPrincipal: "user:a", work: target, kind: "realized-net-revenue", evidenceClass: "observed", value: rational(value), unit: "usd", sourceReceipt: receipt, visibility, emitter: `value:${target.workId}`, sequence: 1, observedAt: "2026-08-19T10:00:00Z", idempotencyKey: `value:${target.digest}`, ...overrides };
}
function influenceEvent(source: WorkRef, target: GoodwillInfluenceEvent["target"], overrides: Partial<GoodwillInfluenceEvent> = {}): GoodwillInfluenceEvent {
  return { schema: "goodwill-event@1", eventId: `influence:${source.workId}:${target.kind}`, evaluatorPrincipal: "user:a", actorPrincipal: "agent:a", work: source, target, relation: "applied", materiality: "primary", rationale: "The principle materially shaped the work.", otherInfluences: [], sourceReceipt: receipt, visibility, emitter: `influence:${source.workId}`, sequence: 1, observedAt: "2026-08-19T10:01:00Z", idempotencyKey: `influence:${source.digest}:${target.kind}`, ...overrides };
}

describe("Goodwill deterministic projection", () => {
  test("binds scorer identity once for repeated tool evaluations", () => {
    const item = work("work:bound", 1);
    const scorerDigest = sha("bound-scorer");
    const evaluator = createGoodwillEvaluator({ scorerDigest });
    const snapshot = evaluator.evaluate({ evaluatorPrincipal: "user:a", principle, policy, events: [valueEvent(item), influenceEvent(item, { kind: "principle", principle })] });
    expect(snapshot.scorerDigest).toBe(scorerDigest);
    expect(snapshot.status).toBe("complete");
  });

  test("preserves a component vector and applies one fixed attribution budget", () => {
    const item = work("work:one", 1);
    const influence = influenceEvent(item, { kind: "principle", principle }, { otherInfluences: ["David Parnas — modularity"] });
    const snapshot = evaluateGoodwill({ evaluatorPrincipal: "user:a", principle, policy, events: [influence, valueEvent(item)], scorerDigest: sha("scorer") });
    expect(snapshot.status).toBe("complete");
    expect(snapshot.components["realized-net-revenue"]).toEqual(rational(8));
    expect(snapshot.goodwill).toEqual(rational(17));
    expect(snapshot.prohibitedUses).toContain("runtime authority");
  });

  test("propagates later work backward and rejects non-ordered edges", () => {
    const earlier = work("work:earlier", 1); const later = work("work:later", 2);
    const events: GoodwillEvidenceEvent[] = [valueEvent(later), influenceEvent(later, { kind: "work", work: earlier }), influenceEvent(earlier, { kind: "principle", principle })];
    const snapshot = evaluateGoodwill({ evaluatorPrincipal: "user:a", principle, policy, events, scorerDigest: sha("scorer") });
    expect(snapshot.components["realized-net-revenue"]).toEqual(rational(5));
    const invalid = influenceEvent(earlier, { kind: "work", work: later });
    const rejected = evaluateGoodwill({ evaluatorPrincipal: "user:a", principle, policy, events: [valueEvent(earlier), invalid], scorerDigest: sha("scorer") });
    expect(rejected.status).toBe("insufficient");
    expect(rejected.goodwill).toBeNull();
    expect(rejected.missingness.join(" ")).toContain("not revision-ordered");
  });

  test("rejects citation rings instead of assigning circular credit", () => {
    const earlier = work("work:ring-earlier", 1); const later = work("work:ring-later", 2);
    const forward = influenceEvent(later, { kind: "work", work: earlier });
    const closing = influenceEvent(earlier, { kind: "work", work: later }, { eventId: "influence:ring-closing", emitter: "influence:ring-closing", idempotencyKey: "influence:ring-closing" });
    const snapshot = evaluateGoodwill({ evaluatorPrincipal: "user:a", principle, policy, events: [valueEvent(later), forward, closing], scorerDigest: sha("scorer") });
    expect(snapshot.status).toBe("insufficient"); expect(snapshot.goodwill).toBeNull();
    expect(snapshot.missingness.some((item) => item.includes("not revision-ordered"))).toBeTrue();
  });

  test("deduplicates exact replays and never pools another principal", () => {
    const item = work("work:one", 1); const value = valueEvent(item); const influence = influenceEvent(item, { kind: "principle", principle });
    const other = valueEvent(item, 999, { eventId: "other", evaluatorPrincipal: "user:b", emitter: "other", idempotencyKey: "other" });
    const snapshot = evaluateGoodwill({ evaluatorPrincipal: "user:a", principle, policy, events: [value, value, influence, other], scorerDigest: sha("scorer") });
    expect(snapshot.goodwill).toEqual(rational(21));
    expect(snapshot.exclusions.some((item) => item.includes("duplicate event"))).toBeTrue();
    expect(snapshot.exclusions.some((item) => item.includes("another principal"))).toBeTrue();
  });

  test("sequence gaps and unsupported units fail closed", () => {
    const item = work("work:one", 1);
    const gap = valueEvent(item, 10, { sequence: 2, unit: "unknown" });
    const snapshot = evaluateGoodwill({ evaluatorPrincipal: "user:a", principle, policy, events: [gap, influenceEvent(item, { kind: "principle", principle })], scorerDigest: sha("scorer") });
    expect(snapshot.status).toBe("insufficient");
    expect(snapshot.missingness).toHaveLength(2);
  });

  test("caps projection components and enforces the configured hop depth", () => {
    const first = work("work:first", 1); const second = work("work:second", 2); const third = work("work:third", 3);
    const events: GoodwillEvidenceEvent[] = [
      valueEvent(third, 100),
      influenceEvent(third, { kind: "work", work: second }),
      influenceEvent(second, { kind: "work", work: first }),
      influenceEvent(first, { kind: "principle", principle }),
    ];
    const shallow = evaluateGoodwill({ evaluatorPrincipal: "user:a", principle, policy: { ...policy, maxDepth: 1 }, events, scorerDigest: sha("scorer") });
    expect(shallow.components["realized-net-revenue"]).toBeUndefined();
    const capped = evaluateGoodwill({ evaluatorPrincipal: "user:a", principle, policy: { ...policy, maxDepth: 2, componentCaps: { "realized-net-revenue": rational(10) } }, events, scorerDigest: sha("scorer") });
    expect(capped.components["realized-net-revenue"]).toEqual(rational(25));
    expect(capped.goodwill).toEqual(rational(21));
  });

  test("rejects policies that let usage outrank money or omit prohibited uses", () => {
    expect(() => validateGoodwillPolicy({ ...policy, signalWeights: { ...policy.signalWeights, "realized-net-revenue": rational(1), "qualified-usage": rational(1) } })).toThrow("realized-net-revenue > qualified-usage");
    expect(() => validateGoodwillPolicy({ ...policy, prohibitedUses: ["runtime authority"] })).toThrow("person or agent evaluation");
  });

  test("corrections preserve provenance while reversals cannot erase the source seed", () => {
    const item = work("work:corrected", 1); const original = valueEvent(item, 10);
    const correction = valueEvent(item, 4, { eventId: "value:corrected:replacement", sequence: 2, idempotencyKey: "value:corrected:replacement", correctsEventId: original.eventId });
    const influence = influenceEvent(item, { kind: "principle", principle });
    const corrected = evaluateGoodwill({ evaluatorPrincipal: "user:a", principle, policy, events: [original, correction, influence], scorerDigest: sha("scorer") });
    expect(corrected.components["realized-net-revenue"]).toEqual(rational(4)); expect(corrected.goodwill).toEqual(rational(9));
    const refund = valueEvent(item, 100, { eventId: "refund", kind: "refund", idempotencyKey: "refund" });
    const reversed = evaluateGoodwill({ evaluatorPrincipal: "user:a", principle, policy, events: [refund, influence], scorerDigest: sha("scorer") });
    expect(reversed.goodwill).toEqual(policy.sourceSeed); expect(reversed.reversals).toContain("refund");
  });
});
