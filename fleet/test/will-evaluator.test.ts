import { describe, expect, test } from "bun:test";
import { willDigest } from "../src/will/canonical.ts";
import { evaluateWill } from "../src/will/evaluator.ts";
import { rational } from "../src/will/rational.ts";
import { validateWillPolicy, type WillEvidenceEvent, type WillInfluenceEvent, type WillPolicy, type WillValueEvent, type PrincipleRef, type ValueKind, type WorkRef } from "../src/will/contracts.ts";

const sha = (value: string) => willDigest(value);
const principle: PrincipleRef = { principleId: "principle:b-and-w-thinking", displayLabel: "b&w-thinking", handle: "b-and-w-thinking", revision: "1", digest: sha("principle-1"), clauses: ["theme-duality", "influence-honesty"] };
const policy: WillPolicy = {
  schema: "will-policy@1", policyId: "test-policy", version: "1", sourceSeed: rational(1), attributionBudget: rational(1),
  materialityWeights: { primary: rational(4), substantial: rational(2), supporting: rational(1) },
  signalWeights: Object.fromEntries(["realized-net-revenue", "qualified-usage", "explicit-acceptance", "verified-reuse", "deployment", "downstream-citation", "subscription", "rsvp", "tool-download", "refund", "revert", "correction"].map((kind) => [kind, rational(kind === "refund" || kind === "revert" ? -1 : kind === "qualified-usage" ? 1 : kind === "realized-net-revenue" ? 2 : 1)])) as Record<ValueKind, ReturnType<typeof rational>>,
  componentCaps: {},
  unitScales: { usd: rational(1), count: rational(1) },
  likesFeedPotential: false,
  potentialCarries: false,
  cutoff: "2026-08-19T23:59:59Z", eligibleEvidenceClasses: ["observed", "causally-identified"], prohibitedUses: ["person or agent evaluation", "project authority", "runtime authority", "fleet activation"],
};
const work = (id: string, revision: number): WorkRef => ({ workId: id, revision, digest: sha(`${id}:${String(revision)}`) });
const receipt = { scheme: "test", digest: sha("receipt") };
const visibility = { scope: "test", sensitivity: "internal" as const };

function valueEvent(target: WorkRef, value = 10, overrides: Partial<WillValueEvent> = {}): WillValueEvent {
  return { schema: "will-value-event@1", eventId: `value:${target.workId}`, evaluatorPrincipal: "user:a", work: target, kind: "realized-net-revenue", evidenceClass: "observed", value: rational(value), unit: "usd", sourceReceipt: receipt, visibility, emitter: `value:${target.workId}`, sequence: 1, observedAt: "2026-08-19T10:00:00Z", idempotencyKey: `value:${target.digest}`, ...overrides };
}
function influenceEvent(source: WorkRef, target: WillInfluenceEvent["target"], overrides: Partial<WillInfluenceEvent> = {}): WillInfluenceEvent {
  return { schema: "will-event@1", eventId: `influence:${source.workId}:${target.kind}`, evaluatorPrincipal: "user:a", actorPrincipal: "agent:a", work: source, target, relation: "applied", materiality: "primary", rationale: "The principle materially shaped the work.", otherInfluences: [], sourceReceipt: receipt, visibility, emitter: `influence:${source.workId}`, sequence: 1, observedAt: "2026-08-19T10:01:00Z", idempotencyKey: `influence:${source.digest}:${target.kind}`, ...overrides };
}

describe("Will deterministic projection", () => {
  test("preserves a component vector and applies one fixed attribution budget", () => {
    const item = work("work:one", 1);
    const influence = influenceEvent(item, { kind: "principle", principle }, { otherInfluences: ["David Parnas — modularity"] });
    const snapshot = evaluateWill({ evaluatorPrincipal: "user:a", principle, policy, events: [influence, valueEvent(item)], scorerDigest: sha("scorer") });
    expect(snapshot.status).toBe("complete");
    expect(snapshot.components["realized-net-revenue"]).toEqual(rational(8));
    expect(snapshot.will).toEqual(rational(17));
    expect(snapshot.prohibitedUses).toContain("runtime authority");
  });

  test("propagates later work backward and rejects non-ordered edges", () => {
    const earlier = work("work:earlier", 1); const later = work("work:later", 2);
    const events: WillEvidenceEvent[] = [valueEvent(later), influenceEvent(later, { kind: "work", work: earlier }), influenceEvent(earlier, { kind: "principle", principle })];
    const snapshot = evaluateWill({ evaluatorPrincipal: "user:a", principle, policy, events, scorerDigest: sha("scorer") });
    // Ruling a1 (option C, 2026-09-08): no hop attenuation. The mint of 10 at
    // work:later crosses the one work->work hop to work:earlier unattenuated
    // (allocation 1, no ×1/2), then the bare hop onto the principle: 10 -> 10.
    // will = sourceSeed(1) + component(10) * signalWeights.realized-net-revenue(2) = 21.
    expect(snapshot.components["realized-net-revenue"]).toEqual(rational(10));
    expect(snapshot.will).toEqual(rational(21));
    const invalid = influenceEvent(earlier, { kind: "work", work: later });
    const rejected = evaluateWill({ evaluatorPrincipal: "user:a", principle, policy, events: [valueEvent(earlier), invalid], scorerDigest: sha("scorer") });
    expect(rejected.status).toBe("insufficient");
    expect(rejected.will).toBeNull();
    expect(rejected.missingness.join(" ")).toContain("not revision-ordered");
  });

  test("deduplicates exact replays and never pools another principal", () => {
    const item = work("work:one", 1); const value = valueEvent(item); const influence = influenceEvent(item, { kind: "principle", principle });
    const other = valueEvent(item, 999, { eventId: "other", evaluatorPrincipal: "user:b", emitter: "other", idempotencyKey: "other" });
    const snapshot = evaluateWill({ evaluatorPrincipal: "user:a", principle, policy, events: [value, value, influence, other], scorerDigest: sha("scorer") });
    expect(snapshot.will).toEqual(rational(21));
    expect(snapshot.exclusions.some((item) => item.includes("duplicate event"))).toBeTrue();
    expect(snapshot.exclusions.some((item) => item.includes("another principal"))).toBeTrue();
  });

  test("sequence gaps and unsupported units fail closed", () => {
    const item = work("work:one", 1);
    const gap = valueEvent(item, 10, { sequence: 2, unit: "unknown" });
    const snapshot = evaluateWill({ evaluatorPrincipal: "user:a", principle, policy, events: [gap, influenceEvent(item, { kind: "principle", principle })], scorerDigest: sha("scorer") });
    expect(snapshot.status).toBe("insufficient");
    expect(snapshot.missingness).toHaveLength(2);
  });

  // Ruling a1 (option C, 2026-09-08) dropped both the hop attenuation and
  // the depth cap: without a per-hop factor, the depth cap was the only
  // thing left of the second knob, so it went too. The premise of the former
  // "shallow" case (a depth-cap override truncating the walk before it
  // reaches the principle) no longer exists — there is no policy parameter
  // left to enforce a hop depth — so that half of the test is deleted rather
  // than reworked.
  test("caps projection components without limiting propagation depth", () => {
    const first = work("work:first", 1); const second = work("work:second", 2); const third = work("work:third", 3);
    const events: WillEvidenceEvent[] = [
      valueEvent(third, 100),
      influenceEvent(third, { kind: "work", work: second }),
      influenceEvent(second, { kind: "work", work: first }),
      influenceEvent(first, { kind: "principle", principle }),
    ];
    // The mint of 100 at work:third crosses two work->work hops unattenuated
    // (allocation 1 at each single-edge node), then the bare hop onto the
    // principle: 100 -> 100 -> 100 -> 100. The component is printed UNCAPPED
    // (evaluateWill caps only when folding into the scalar), so it reads 100
    // even though the cap binds first for the scalar: will = sourceSeed(1) +
    // min(100, componentCaps.realized-net-revenue=10) * signalWeights.realized-net-revenue(2) = 21.
    const capped = evaluateWill({ evaluatorPrincipal: "user:a", principle, policy: { ...policy, componentCaps: { "realized-net-revenue": rational(10) } }, events, scorerDigest: sha("scorer") });
    expect(capped.components["realized-net-revenue"]).toEqual(rational(100));
    expect(capped.will).toEqual(rational(21));
  });

  test("rejects policies that let usage outrank money or omit prohibited uses", () => {
    expect(() => validateWillPolicy({ ...policy, signalWeights: { ...policy.signalWeights, "realized-net-revenue": rational(1), "qualified-usage": rational(1) } })).toThrow("realized-net-revenue > qualified-usage");
    expect(() => validateWillPolicy({ ...policy, prohibitedUses: ["runtime authority"] })).toThrow("person or agent evaluation");
  });

  test("corrections preserve provenance while reversals cannot erase the source seed", () => {
    const item = work("work:corrected", 1); const original = valueEvent(item, 10);
    const correction = valueEvent(item, 4, { eventId: "value:corrected:replacement", sequence: 2, idempotencyKey: "value:corrected:replacement", correctsEventId: original.eventId });
    const influence = influenceEvent(item, { kind: "principle", principle });
    const corrected = evaluateWill({ evaluatorPrincipal: "user:a", principle, policy, events: [original, correction, influence], scorerDigest: sha("scorer") });
    expect(corrected.components["realized-net-revenue"]).toEqual(rational(4)); expect(corrected.will).toEqual(rational(9));
    const refund = valueEvent(item, 100, { eventId: "refund", kind: "refund", idempotencyKey: "refund" });
    const reversed = evaluateWill({ evaluatorPrincipal: "user:a", principle, policy, events: [refund, influence], scorerDigest: sha("scorer") });
    expect(reversed.will).toEqual(policy.sourceSeed); expect(reversed.reversals).toContain("refund");
  });
});
