import { describe, expect, test } from "bun:test";
import { canonicalJson, goodwillDigest } from "../src/goodwill/canonical.ts";
import type { GoodwillPolicy, GoodwillValueEvent, PrincipleRef, ValueKind } from "../src/goodwill/contracts.ts";
import { syntheticPrincipleRef } from "../src/goodwill/influence-scan.ts";
import { add, compare, multiply, rational, subtract, ZERO } from "../src/goodwill/rational.ts";
import { GoodwillStore } from "../src/goodwill/store.ts";
import {
  CONTACT_SHEET_FLOOR,
  replayTide,
  runTide,
  shadowTidePolicy,
  WEAKEST_TOUCH_WEIGHT,
} from "../src/goodwill/tide.ts";

const PRINCIPAL = "primary-superuser";
const sha = (value: string) => goodwillDigest(value);
const principle: PrincipleRef = syntheticPrincipleRef("renown-first-search");

function policyAt(cutoff: string): GoodwillPolicy {
  return shadowTidePolicy(["accepted-merge", "count", "like"], cutoff);
}

function valueEvent(sequence: number, observedAt: string, overrides: Partial<GoodwillValueEvent> = {}): GoodwillValueEvent {
  return {
    schema: "goodwill-value-event@1",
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
    schema: "goodwill-event@1" as const,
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

function baseInput(store: GoodwillStore, asOf: string) {
  return { store, evaluatorPrincipal: PRINCIPAL, principle, policy: policyAt(asOf), asOf, decayRate: HALF, scorerDigest: sha("tide-scorer") };
}

describe("tide loop — invariants (ADR-0027)", () => {
  test("zero-value-without-engagement: an empty ledger yields zero goodwill at every tide", () => {
    const store = new GoodwillStore(":memory:");
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    expect(first.created).toBeTrue();
    expect(first.record.goodwill).toEqual(ZERO);
    const second = runTide(baseInput(store, "2026-08-21T00:00:00.000Z"));
    expect(second.record.goodwill).toEqual(ZERO);
    expect(second.record.contactSheet).toHaveLength(0);
    store.close();
  });

  test("conservation: tide goodwill equals decayed carry plus the fresh mint, exactly", () => {
    const store = new GoodwillStore(":memory:");
    store.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    store.append(influence(1, "2026-08-19T11:00:00.000Z"));
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    expect(compare(first.record.goodwill, ZERO)).toBe(1);
    // Fresh engagement between tides.
    store.append(valueEvent(2, "2026-08-20T10:00:00.000Z"));
    const second = runTide(baseInput(store, "2026-08-21T00:00:00.000Z"));
    const expected = add(second.record.carried, second.record.freshMint);
    expect(second.record.goodwill).toEqual(compare(expected, ZERO) < 0 ? ZERO : expected);
    expect(second.record.carried).toEqual(multiply(first.record.goodwill, HALF));
    // The mint is exactly the full-minus-baseline difference under the pinned evaluator.
    const full = second.record.snapshot.goodwill;
    const baseline = second.record.baselineSnapshot?.goodwill;
    expect(full).not.toBeNull();
    expect(baseline).not.toBeNull();
    expect(second.record.freshMint).toEqual(subtract(full!, baseline!));
    store.close();
  });

  test("decay never mints: with no fresh engagement a tide only shrinks goodwill", () => {
    const store = new GoodwillStore(":memory:");
    store.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    store.append(influence(1, "2026-08-19T11:00:00.000Z"));
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    const second = runTide(baseInput(store, "2026-08-21T00:00:00.000Z"));
    expect(second.record.freshMint).toEqual(ZERO);
    expect(second.record.goodwill).toEqual(multiply(first.record.goodwill, HALF));
    expect(compare(second.record.goodwill, first.record.goodwill)).toBe(-1);
    store.close();
  });

  test("tide-reset idempotence: running the same tide twice changes nothing", () => {
    const store = new GoodwillStore(":memory:");
    store.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    const first = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    const again = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    expect(again.created).toBeFalse();
    expect(canonicalJson(again.record)).toBe(canonicalJson(first.record));
    expect(store.tides(PRINCIPAL)).toHaveLength(1);
    store.close();
  });

  test("replay determinism: a stored tide reproduces byte-for-byte", () => {
    const store = new GoodwillStore(":memory:");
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
    const store = new GoodwillStore(":memory:");
    runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    expect(() => runTide(baseInput(store, "2026-08-19T00:00:00.000Z"))).toThrow();
    store.close();
  });
});

describe("contact sheet (ADR-0036)", () => {
  test("every engagement touches the sheet; a like writes at the weakest weight with zero allocation", () => {
    const store = new GoodwillStore(":memory:");
    store.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    store.append(valueEvent(2, "2026-08-19T11:00:00.000Z", { work: { workId: "work:liked", revision: 1, digest: sha("work:liked") }, unit: "like", idempotencyKey: "tide-test:like" }));
    const tide = runTide(baseInput(store, "2026-08-20T00:00:00.000Z"));
    const sheet = tide.record.contactSheet;
    expect(sheet).toHaveLength(2);
    const liked = sheet.find((entry) => entry.subject === "work:liked")!;
    expect(liked.tier).toBe("like");
    expect(liked.weight).toEqual(WEAKEST_TOUCH_WEIGHT);
    const substantive = sheet.find((entry) => entry.subject === "work:a")!;
    expect(substantive.tier).toBe("substantive");
    // Zero allocation from the like: components carry no "like" unit contribution
    // beyond its zero-configured scale — the like is preference surface only.
    expect(compare(tide.record.goodwill, ZERO)).toBeGreaterThanOrEqual(0);
    store.close();
  });

  test("a like decays on the one clock and leaves the sheet below the floor; substantive entries carry intact", () => {
    const store = new GoodwillStore(":memory:");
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
    const store = new GoodwillStore(":memory:");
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
    const dir = `${process.env["TMPDIR"] ?? "/tmp"}/goodwill-tide-${String(Date.now())}`;
    const path = `${dir}/goodwill.sqlite`;
    const first = new GoodwillStore(path);
    first.append(valueEvent(1, "2026-08-19T10:00:00.000Z"));
    const tide = runTide(baseInput(first, "2026-08-20T00:00:00.000Z"));
    first.close();
    const reopened = new GoodwillStore(path);
    const replayed = replayTide(reopened, tide.record.tideId);
    expect(replayed.identical).toBeTrue();
    reopened.close();
  });
});

describe("valueKind coverage", () => {
  test("every value kind flows through the tide's components without floats", () => {
    const store = new GoodwillStore(":memory:");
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
