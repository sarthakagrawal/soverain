/**
 * T2.2 — the migration test: `tide()` reproduces the fleet's existing will
 * numbers exactly, on the T1.2 re-expressed fixtures, tide for tide.
 *
 * {<Contract: plan T2.2's done-when and red-first line ("the migration test,
 * red against an empty fold"); verdict constraint 12. Comparison basis, per
 * fixture: the fleet's `will`, `components`, `freshMint`, `carried`,
 * `attentionMint` and `contactSheet` at the handle the fixture maps the
 * fleet's PRINCIPLE onto. Every expected number below is either (a) read
 * straight off the cited fleet test's own pinned assertions, or (b)
 * independently re-derived by hand from `fleet/src/will/{evaluator,tide,
 * attention,decay}.ts`'s own equations against this record's events, with the
 * derivation shown in the comment — never invented. Where a fixture's fleet
 * source test is itself one of the 8 pre-existing will-suite reds named in
 * `DECISIONS.rn`'s 2026-09-02 entry, the expected numbers are marked
 * NOT-FLEET-VERIFIED and are this fold's own internally consistent numbers,
 * because no valid fleet number exists to compare against. ^contract
 * ^migration ^t2-2>}
 *
 * {<**BLOCK 3 of the second gate pass.** Every fixture here predates the
 * 2026-09-02 attention-as-potential amendment, so every `tide()` call pins
 * `likesFeedPotential: false, potentialCarries: false` explicitly —
 * `DEFAULT_POLICY` now defaults BOTH true (`likesFeedPotential` per ruling a2,
 * option A, 2026-09-08 — "true for new houses" is the ruling's own words, not
 * a default-if-unanswered any more; `potentialCarries` per a3's own
 * `defaultIfUnanswered` line, "true for new houses", still open), and this
 * file is what gates that default from silently reaching a historical
 * fixture. ^decision ^block-3 ^pre-amendment>}
 *
 * {<Ruling a1 (`design-questions/a1-hop-attenuation-vs-one-knob.rn`, option
 * C, 2026-09-08) dropped the hop attenuation and, with it, the depth cap
 * from `LedgerPolicy` (and from the fleet's own `WillPolicy` in lockstep).
 * Every number below that crossed one or more work->work (`^mem`) hops moves,
 * since the ×1/2-per-hop factor no longer applies; a bare hop onto a
 * principle (`^moir`) was never attenuated, so those fixtures are unchanged.
 * The "depth-cap truncates the walk" test that used to sit in the
 * will-evaluator-depth.rn block below is DELETED outright, not reworked: its
 * premise — a policy parameter that stops propagation partway down a chain —
 * no longer exists, since there is no depth cap left to configure.
 * ^decision ^a1 ^option-c>}
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { parseDocument, markdownProfile, type DocumentId, type RenownGraph } from "@soverain/renown-core";
import { tide, replay, type LedgerPolicy, type TideCutoff, type TideRecord } from "../src/fold/ledger.js";
import { rational, ZERO } from "../src/fold/rational.js";

const RECORDS_DIR = join(import.meta.dirname, "..", "..", "..", "conformance", "memoir", "records");
const RATE = rational(1, 2);

/** BLOCK 3: every migration fixture predates the amendment; both fields must be pinned false explicitly, never left to the default. */
const PRE_AMENDMENT: Partial<LedgerPolicy> = { likesFeedPotential: false, potentialCarries: false };

function parseRecord(name: string): RenownGraph {
  const source = readFileSync(join(RECORDS_DIR, name), "utf8");
  const outcome = parseDocument(source, { documentId: `records/${name}` as DocumentId, profile: markdownProfile });
  if (!outcome.ok) throw new Error(`${name} did not parse: ${outcome.diagnostics.map((d) => `${d.code} ${d.message}`).join("; ")}`);
  return outcome.graph;
}

function willAt(record: TideRecord, handle: string) {
  return record.nodes.get(handle)?.will ?? ZERO;
}
function componentsAt(record: TideRecord, handle: string) {
  return record.nodes.get(handle)?.components ?? {};
}

describe("T2.2 migration — will-evaluation-example.rn (fleet/examples/will/evaluation.json)", () => {
  // AMENDMENT 4 (second gate pass): this fixture is evaluated under the
  // committed policy (fleet/examples/will/evaluation.json), WIDENED by the
  // three value kinds ratified 2026-08-31 (subscription, rsvp, tool-download,
  // each at signal weight 1 — the fixture's own policy predates them and the
  // verdict's F15/F7(5) already established this widening is owed), with
  // sourceSeed 1 (the fixture's own `sourceSeed`, not the shadow policy's 0).
  test("epsilon's mint at 4/5 share reaches b-and-w-thinking as component 8, will 17, under evaluation.json's own policy widened by subscription/rsvp/tool-download at weight 1, sourceSeed 1", () => {
    const graph = parseRecord("will-evaluation-example.rn");
    const record = tide(graph, RATE, { asOf: "1787133720" }, { ...PRE_AMENDMENT, sourceSeed: rational(1) });
    expect(componentsAt(record, "b-and-w-thinking")).toEqual({ "realized-net-revenue": rational(8) });
    expect(willAt(record, "b-and-w-thinking")).toEqual(rational(17));
  });
});

describe("T2.2 migration — will-evaluator-backward.rn (fleet/test/will-evaluator.test.ts, backward propagation)", () => {
  // Ruling a1 (option C, 2026-09-08): no hop attenuation. work:later's mint
  // of 10 crosses the one work->work mem-hop to work:earlier at its full
  // declared share (1), unattenuated (10 -> 10), then flows bare onto the
  // principle (10 -> 10). will = sourceSeed(1) + 10 * signalWeights
  // .realized-net-revenue(2) = 21.
  test("work:later's mint crosses one mem-hop to work:earlier unattenuated, then flows bare onto the principle: component 10, will 21", () => {
    const graph = parseRecord("will-evaluator-backward.rn");
    const record = tide(graph, RATE, { asOf: "1787133600" }, { ...PRE_AMENDMENT, sourceSeed: rational(1) });
    expect(componentsAt(record, "b-and-w-thinking")).toEqual({ "realized-net-revenue": rational(10) });
    expect(willAt(record, "b-and-w-thinking")).toEqual(rational(21));
  });
});

describe("T2.2 migration — will-evaluator-depth.rn (fleet/test/will-evaluator.test.ts, hop-depth chain)", () => {
  // Ruling a1 (option C, 2026-09-08): no hop attenuation and no depth cap.
  // The mint of 100 at work:third crosses two work->work mem-hops at their
  // full declared shares (1 each), unattenuated (100 -> 100 -> 100), then
  // flows bare onto the principle (100 -> 100). will = sourceSeed(1) +
  // 100 * signalWeights.realized-net-revenue(2) = 201.
  test("two unattenuated mem-hops (third->second->first) then a bare moir-hop: component 100, will 201", () => {
    const graph = parseRecord("will-evaluator-depth.rn");
    const record = tide(graph, RATE, { asOf: "1787133600" }, { ...PRE_AMENDMENT, sourceSeed: rational(1) });
    expect(componentsAt(record, "b-and-w-thinking")).toEqual({ "realized-net-revenue": rational(100) });
    expect(willAt(record, "b-and-w-thinking")).toEqual(rational(201));
  });

  // DELETED (ruling a1): "a depth cap of 1 truncates before the mint ever
  // reaches the principle" no longer has a premise — there is no depth cap
  // left in `LedgerPolicy` to configure, so no override can truncate the
  // walk partway down the chain. See the module header's ^decision ^a1 note.

  // The component is printed UNCAPPED (`evaluateAt` caps only when folding
  // into the scalar), so it now reads the full uncapped 100 even though the
  // cap binds first for the scalar: will = sourceSeed(1) +
  // min(100, componentCaps.realized-net-revenue=10) * signalWeights
  // .realized-net-revenue(2) = 21 — the cap, not any depth parameter, is
  // what keeps this number unchanged from before the ruling.
  test("a component cap of 10 leaves the printed component uncapped at 100 but scalarizes the will from the capped 10: will 21", () => {
    const graph = parseRecord("will-evaluator-depth.rn");
    const record = tide(graph, RATE, { asOf: "1787133600" }, { ...PRE_AMENDMENT, sourceSeed: rational(1), componentCaps: { "realized-net-revenue": rational(10) } });
    expect(componentsAt(record, "b-and-w-thinking")).toEqual({ "realized-net-revenue": rational(100) });
    expect(willAt(record, "b-and-w-thinking")).toEqual(rational(21));
  });
});

describe("T2.2 migration — will-evaluator-correction.rn (fleet/test/will-evaluator.test.ts, corrections and reversals)", () => {
  test("theta's ^corrects supersedes work-corrected's 10, leaving 4; gamma's refund is a separate component the floor absorbs", () => {
    // Ground truth, both independently pinned by the fleet: the "corrected"
    // sub-scenario (original+correction+influence) gives component 4, will 9
    // (will-evaluator.test.ts:93); the "reversed" sub-scenario (refund alone)
    // gives will === sourceSeed and reversals contains "refund" (:96). This
    // ONE record holds all three outcomes together (T1's re-expression note:
    // "both events are in the record"), so what a single fold over the whole
    // record must produce is the two facts COMBINED: component
    // realized-net-revenue is 4 regardless of the refund (a distinct
    // value-kind bucket, so the two never interact at the component stage);
    // component refund is the raw declared 100 (the sign lives in
    // signalWeights.refund = -1, applied only at scalarization); and the
    // scalar floors at the seed because 1 + 4*2 - 100*1 = -91 < 1, exactly
    // the mechanism the "reversed" sub-scenario pins, just reached with a
    // positive term also present.
    const graph = parseRecord("will-evaluator-correction.rn");
    const record = tide(graph, RATE, { asOf: "1787133600" }, { ...PRE_AMENDMENT, sourceSeed: rational(1) });
    expect(componentsAt(record, "b-and-w-thinking")).toEqual({
      "realized-net-revenue": rational(4),
      refund: rational(100),
    });
    expect(willAt(record, "b-and-w-thinking")).toEqual(rational(1));
  });
});

describe("T2.2 migration — will-tide-conservation.rn (fleet/test/will-tide.test.ts, conservation)", () => {
  test("tide 1: an empty prior, the whole mint fresh", () => {
    const graph = parseRecord("will-tide-conservation.rn");
    const tide1 = tide(graph, RATE, { asOf: "1787184000" }, PRE_AMENDMENT); // 2026-08-20T00:00:00Z, shadow policy default
    const node = tide1.nodes.get("renown-first-search")!;
    expect(node.carried).toEqual(ZERO);
    expect(node.freshMint).toEqual(rational(1));
    expect(node.will).toEqual(rational(1));
    expect(node.components).toEqual({ "explicit-acceptance": rational(1) });
  });

  test("tide 2: carried is r times tide 1's will, fresh mint is the snapshot difference, exactly fleet's conservation identity", () => {
    const graph = parseRecord("will-tide-conservation.rn");
    const tide1 = tide(graph, RATE, { asOf: "1787184000" }, PRE_AMENDMENT);
    const tide2 = tide(graph, RATE, { asOf: "1787270400", prior: tide1 }, PRE_AMENDMENT); // 2026-08-21T00:00:00Z
    const node = tide2.nodes.get("renown-first-search")!;
    expect(node.carried).toEqual(rational(1, 2));
    expect(node.freshMint).toEqual(rational(1));
    expect(node.will).toEqual(rational(3, 2));
    expect(node.components).toEqual({ "explicit-acceptance": rational(3, 2) });
    // fleet's own stated identity: will === carried + freshMint (clamped at zero)
    expect(node.will).toEqual(rational(3, 2));
  });
});

describe("T2.2 migration — will-tide-contact-sheet.rn (fleet/test/will-tide.test.ts, contact sheet)", () => {
  test("a substantive touch and a like write the sheet at weight one and r^3 respectively; no principle is declared, so the tide's own will is zero", () => {
    const graph = parseRecord("will-tide-contact-sheet.rn");
    const record = tide(graph, RATE, { asOf: "1787184000" }, PRE_AMENDMENT);
    const bySubject = new Map(record.contactSheet.map((entry) => [entry.subject, entry]));
    expect(bySubject.get("work-a")?.tier).toBe("substantive");
    expect(bySubject.get("work-a")?.weight).toEqual(rational(1));
    expect(bySubject.get("work-liked")?.tier).toBe("like");
    expect(bySubject.get("work-liked")?.weight).toEqual(rational(1, 8)); // weakestTouchWeight(1/2)
    expect(record.contactSheet).toHaveLength(2);
  });
});

describe("T2.2 migration — will-attention-pools.rn (fleet/test/will-attention.test.ts, pool-window)", () => {
  test("r^3 once per attention event within the window, per work — matches attentionPools() exactly", () => {
    const graph = parseRecord("will-attention-pools.rn");
    const record = tide(graph, RATE, { asOf: "1787227200" }, PRE_AMENDMENT); // 2026-08-20T12:00:00Z, covers all three events
    expect(record.potential.get("work-a")).toEqual(rational(1, 4)); // 2 events
    expect(record.potential.get("work-b")).toEqual(rational(1, 8)); // 1 event
  });
});

describe("T2.2 migration — will-house-ledger.rn (fleet/test/will-house-ledger.test.ts, the two site logs)", () => {
  test("NOT-FLEET-VERIFIED (the fleet source never runs a tide over this fixture): epsilon's subscription mint reaches house-sarthak-one, its attention view converts the pool alongside it", () => {
    const graph = parseRecord("will-house-ledger.rn");
    const record = tide(graph, RATE, { asOf: "1788174000" }, PRE_AMENDMENT); // 2026-08-31T11:00:00Z, covers every line
    const node = record.nodes.get("house-sarthak-one")!;
    expect(node.components).toEqual({ subscription: rational(1) });
    expect(node.freshMint).toEqual(rational(1));
    expect(node.attentionMint).toEqual(rational(1, 8)); // zeta's one attention event, converted by epsilon's qualifying outcome (both land directly at house-sarthak-one via `^about`, so BLOCK 1's flow makes no difference here)
    expect(node.will).toEqual(rational(9, 8));
    // house-ursa-two's view has no qualifying outcome this tide: its potential is unclaimed, not converted.
    expect(record.potential.get("house-ursa-two")).toEqual(rational(1, 8));
  });
});

describe("T2.2 migration — will-tide-attention-pool.rn (fleet/test/will-tide.test.ts, attention-pool scenario)", () => {
  test("fleet-verified against fleet/test/will-tide.test.ts:275 and the fleet code re-run over the corrected fixture: attentionMint 1/4 and will 5/4 land at the principle renown-first-search, having flowed there bare over work-a's own moir hop (BLOCK 1)", () => {
    // The shipped fixture cannot itself produce this number: it reuses
    // emitter "tide-test" at sequence 2 with no sequence-1 event from that
    // emitter, and WillStore's per-emitter frontier check rejects it
    // ("expected sequence 1, received 2") — one of the 8 pre-existing
    // will-suite reds this task's brief names, confirmed by running
    // `bun test fleet/test/will-tide.test.ts` directly. The NUMBER is still
    // fleet-verified: it is exactly what fleet/test/will-tide.test.ts:275
    // asserts (`expect(tide.record.attentionMint).toEqual(rational(1, 4))`)
    // and what the fleet's own evaluator produces when the fixture's
    // sequence number is corrected — the defect is in the FIXTURE's
    // construction, not in the number fleet computes.
    const graph = parseRecord("will-tide-attention-pool.rn");
    const record = tide(graph, RATE, { asOf: "1787184000" }, PRE_AMENDMENT); // 2026-08-20T00:00:00Z
    expect(record.potential.get("work-a") ?? ZERO).toEqual(ZERO); // fully converted this tide
    const workA = record.nodes.get("work-a")!;
    // work-a's own mint (1) plus the potential it seeds (1/4, before flowing onward): both land here too, since work-a is where the potential is seeded.
    expect(workA.attentionMint).toEqual(rational(1, 4));
    expect(workA.will).toEqual(rational(5, 4));
    const principle = record.nodes.get("renown-first-search")!;
    expect(principle.freshMint).toEqual(rational(1));
    // BLOCK 1: the converted potential flows bare over work-a's own moir hop onto the principle, exactly as its mint component does.
    expect(principle.attentionMint).toEqual(rational(1, 4));
    expect(principle.will).toEqual(rational(5, 4));
  });
});

describe("T2.2 migration — replay is byte-identical twice", () => {
  test("every re-expressed fixture's tide replays to the same canonical bytes on a second call", () => {
    const cases: readonly { readonly name: string; readonly atTide: TideCutoff; readonly overrides: Parameters<typeof tide>[3] }[] = [
      { name: "will-evaluation-example.rn", atTide: { asOf: "1787133720" }, overrides: { ...PRE_AMENDMENT, sourceSeed: rational(1) } },
      { name: "will-evaluator-backward.rn", atTide: { asOf: "1787133600" }, overrides: { ...PRE_AMENDMENT, sourceSeed: rational(1) } },
      { name: "will-evaluator-depth.rn", atTide: { asOf: "1787133600" }, overrides: { ...PRE_AMENDMENT, sourceSeed: rational(1) } },
      { name: "will-evaluator-correction.rn", atTide: { asOf: "1787133600" }, overrides: { ...PRE_AMENDMENT, sourceSeed: rational(1) } },
      { name: "will-tide-conservation.rn", atTide: { asOf: "1787184000" }, overrides: PRE_AMENDMENT },
      { name: "will-tide-contact-sheet.rn", atTide: { asOf: "1787184000" }, overrides: PRE_AMENDMENT },
      { name: "will-attention-pools.rn", atTide: { asOf: "1787227200" }, overrides: PRE_AMENDMENT },
      { name: "will-house-ledger.rn", atTide: { asOf: "1788174000" }, overrides: PRE_AMENDMENT },
      { name: "will-tide-attention-pool.rn", atTide: { asOf: "1787184000" }, overrides: PRE_AMENDMENT },
    ];
    for (const { name, atTide, overrides } of cases) {
      const graph = parseRecord(name);
      const first = replay(graph, RATE, atTide, overrides);
      const second = replay(graph, RATE, atTide, overrides);
      expect(canonicalStringify(second)).toBe(canonicalStringify(first));
    }
  });
});

/** A deterministic, sorted-key JSON stringify — `Map`s sorted by key, everything else by insertion. */
function canonicalStringify(value: unknown): string {
  return JSON.stringify(value, (_key, v) => {
    if (v instanceof Map) return Object.fromEntries([...v.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    return v;
  });
}

export { parseRecord, RATE, canonicalStringify };
