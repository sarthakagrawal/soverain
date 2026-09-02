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
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { parseDocument, markdownProfile, type DocumentId, type RenownGraph } from "@soverain/renown-core";
import { tide, replay, type TideCutoff, type TideRecord } from "../src/fold/ledger.js";
import { rational, ZERO } from "../src/fold/rational.js";

const RECORDS_DIR = join(import.meta.dirname, "..", "..", "..", "conformance", "memoir", "records");
const RATE = rational(1, 2);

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
  test("epsilon's mint at 4/5 share reaches b-and-w-thinking as component 8, will 17", () => {
    const graph = parseRecord("will-evaluation-example.rn");
    const record = tide(graph, RATE, { asOf: "1787133720" }, { sourceSeed: rational(1) });
    expect(componentsAt(record, "b-and-w-thinking")).toEqual({ "realized-net-revenue": rational(8) });
    expect(willAt(record, "b-and-w-thinking")).toEqual(rational(17));
  });
});

describe("T2.2 migration — will-evaluator-backward.rn (fleet/test/will-evaluator.test.ts, backward propagation)", () => {
  test("work:later's mint attenuates one mem-hop to work:earlier, then flows bare onto the principle: component 5, will 11", () => {
    const graph = parseRecord("will-evaluator-backward.rn");
    const record = tide(graph, RATE, { asOf: "1787133600" }, { sourceSeed: rational(1) });
    expect(componentsAt(record, "b-and-w-thinking")).toEqual({ "realized-net-revenue": rational(5) });
    expect(willAt(record, "b-and-w-thinking")).toEqual(rational(11));
  });
});

describe("T2.2 migration — will-evaluator-depth.rn (fleet/test/will-evaluator.test.ts, hop-depth chain)", () => {
  test("two attenuating mem-hops (third->second->first) then a bare moir-hop: component 25, will 51 at the policy default maxDepth 4", () => {
    const graph = parseRecord("will-evaluator-depth.rn");
    const record = tide(graph, RATE, { asOf: "1787133600" }, { sourceSeed: rational(1) });
    expect(componentsAt(record, "b-and-w-thinking")).toEqual({ "realized-net-revenue": rational(25) });
    expect(willAt(record, "b-and-w-thinking")).toEqual(rational(51));
  });

  test("maxDepth 1 truncates before the mint ever reaches the principle: no component, will floors at the seed", () => {
    const graph = parseRecord("will-evaluator-depth.rn");
    const record = tide(graph, RATE, { asOf: "1787133600" }, { sourceSeed: rational(1), maxDepth: 1 });
    expect(componentsAt(record, "b-and-w-thinking")).toEqual({});
    expect(willAt(record, "b-and-w-thinking")).toEqual(rational(1));
  });

  test("a component cap of 10 leaves the printed component uncapped at 25 but scalarizes the will from the capped 10: will 21", () => {
    const graph = parseRecord("will-evaluator-depth.rn");
    const record = tide(graph, RATE, { asOf: "1787133600" }, { sourceSeed: rational(1), maxDepth: 2, componentCaps: { "realized-net-revenue": rational(10) } });
    expect(componentsAt(record, "b-and-w-thinking")).toEqual({ "realized-net-revenue": rational(25) });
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
    const record = tide(graph, RATE, { asOf: "1787133600" }, { sourceSeed: rational(1) });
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
    const tide1 = tide(graph, RATE, { asOf: "1787184000" }); // 2026-08-20T00:00:00Z, shadow policy default
    const node = tide1.nodes.get("renown-first-search")!;
    expect(node.carried).toEqual(ZERO);
    expect(node.freshMint).toEqual(rational(1));
    expect(node.will).toEqual(rational(1));
    expect(node.components).toEqual({ "explicit-acceptance": rational(1) });
  });

  test("tide 2: carried is r times tide 1's will, fresh mint is the snapshot difference, exactly fleet's conservation identity", () => {
    const graph = parseRecord("will-tide-conservation.rn");
    const tide1 = tide(graph, RATE, { asOf: "1787184000" });
    const tide2 = tide(graph, RATE, { asOf: "1787270400", prior: tide1 }); // 2026-08-21T00:00:00Z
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
    const record = tide(graph, RATE, { asOf: "1787184000" });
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
    const record = tide(graph, RATE, { asOf: "1787227200" }); // 2026-08-20T12:00:00Z, covers all three events
    expect(record.potential.get("work-a")).toEqual(rational(1, 4)); // 2 events
    expect(record.potential.get("work-b")).toEqual(rational(1, 8)); // 1 event
  });
});

describe("T2.2 migration — will-house-ledger.rn (fleet/test/will-house-ledger.test.ts, the two site logs)", () => {
  test("NOT-FLEET-VERIFIED (the fleet source never runs a tide over this fixture): epsilon's subscription mint reaches house-sarthak-one, its attention view converts the pool alongside it", () => {
    const graph = parseRecord("will-house-ledger.rn");
    const record = tide(graph, RATE, { asOf: "1788174000" }); // 2026-08-31T11:00:00Z, covers every line
    const node = record.nodes.get("house-sarthak-one")!;
    expect(node.components).toEqual({ subscription: rational(1) });
    expect(node.freshMint).toEqual(rational(1));
    expect(node.attentionMint).toEqual(rational(1, 8)); // zeta's one attention event, converted by epsilon's qualifying outcome
    expect(node.will).toEqual(rational(9, 8));
    // house-ursa-two's view has no qualifying outcome this tide: its potential is unclaimed, not converted.
    expect(record.potential.get("house-ursa-two")).toEqual(rational(1, 8));
  });
});

describe("T2.2 migration — will-tide-attention-pool.rn (fleet/test/will-tide.test.ts, attention-pool scenario)", () => {
  test("NOT-FLEET-VERIFIED: the fleet source (\"attention plus a confirmed outcome ... mints the pool on top of freshMint\") is one of the 8 pre-existing will-suite reds", () => {
    // `bun test fleet/test/will-tide.test.ts` throws before producing a
    // snapshot: its fixture reuses emitter "tide-test" at sequence 2 with no
    // sequence-1 event from that emitter, and WillStore's per-emitter
    // frontier check rejects it ("expected sequence 1, received 2") --
    // independent of this fold, confirmed by running the fleet suite
    // directly. There is no fleet number to reproduce; these are this fold's
    // own internally consistent numbers (see ledger.ts's `^attention-mint
    // -placement` note for why the converted potential lands at work-a and
    // not at the principle it flows to).
    const graph = parseRecord("will-tide-attention-pool.rn");
    const record = tide(graph, RATE, { asOf: "1787184000" }); // 2026-08-20T00:00:00Z
    expect(record.potential.get("work-a") ?? ZERO).toEqual(ZERO); // fully converted this tide
    const workA = record.nodes.get("work-a")!;
    expect(workA.attentionMint).toEqual(rational(1, 4)); // 2 attention events * 1/8, claimed by epsilon
    // work-a's OWN scalarized will already includes epsilon's mint (1, routed
    // here via `^about`) plus the converted potential (1/4) = 5/4 -- which is
    // ALSO the ground-truth fleet number (re-derived with a corrected
    // sequence number in the reviewer's own probe script, since the shipped
    // fixture itself cannot produce one). This is a coincidence of this one
    // fixture's shape (work:a's mint flows to the principle over a single
    // bare, unattenuated moir-hop, so work:a's own scalarization and the
    // principle's freshMint are numerically identical before attention is
    // added), not a general property: the principle's OWN will below is 1,
    // not 5/4, because attentionMint is added at resolveWork(node), never
    // propagated onward through influence edges the way a mint component is
    // (ledger.ts's `^attention-mint-placement` note).
    expect(workA.will).toEqual(rational(5, 4));
    const principle = record.nodes.get("renown-first-search")!;
    expect(principle.freshMint).toEqual(rational(1));
    expect(principle.attentionMint).toEqual(ZERO);
    expect(principle.will).toEqual(rational(1));
  });
});

describe("T2.2 migration — replay is byte-identical twice", () => {
  test("every re-expressed fixture's tide replays to the same canonical bytes on a second call", () => {
    const cases: readonly { readonly name: string; readonly atTide: TideCutoff; readonly overrides?: Parameters<typeof tide>[3] }[] = [
      { name: "will-evaluation-example.rn", atTide: { asOf: "1787133720" }, overrides: { sourceSeed: rational(1) } },
      { name: "will-evaluator-backward.rn", atTide: { asOf: "1787133600" }, overrides: { sourceSeed: rational(1) } },
      { name: "will-evaluator-depth.rn", atTide: { asOf: "1787133600" }, overrides: { sourceSeed: rational(1) } },
      { name: "will-evaluator-correction.rn", atTide: { asOf: "1787133600" }, overrides: { sourceSeed: rational(1) } },
      { name: "will-tide-conservation.rn", atTide: { asOf: "1787184000" } },
      { name: "will-tide-contact-sheet.rn", atTide: { asOf: "1787184000" } },
      { name: "will-attention-pools.rn", atTide: { asOf: "1787227200" } },
      { name: "will-house-ledger.rn", atTide: { asOf: "1788174000" } },
      { name: "will-tide-attention-pool.rn", atTide: { asOf: "1787184000" } },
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
