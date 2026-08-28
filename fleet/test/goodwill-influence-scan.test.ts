import { describe, expect, test } from "bun:test";
import { validateGoodwillEvent } from "../src/goodwill/contracts.ts";
import {
  influenceEventsFromStamps,
  materialityTier,
  scanInfluenceSources,
  syntheticPrincipleRef,
} from "../src/goodwill/influence-scan.ts";
import { ingestDerivedEvents } from "../src/goodwill/git-ledger.ts";
import { GoodwillStore } from "../src/goodwill/store.ts";

const PRINCIPAL = "primary-superuser";

const PLAN_LIKE = [
  "# A plan",
  "",
  "{<record: plan",
  "schema: soverain/plan@1",
  "authored: 2026-08-28 (Fable)",
  "^plan>}",
  "",
  "## Changelog",
  "",
  "- 2026-08-28: authored. {<This work applies the ratchet to itself.",
  "  ^influence(renown-first-search[0.75],consumer-inversion-plan[0.5])>}",
  "",
].join("\n");

describe("influence stamp scanner", () => {
  test("extracts one stamp per meta-tag atom via the renown parser, never regex", () => {
    const { stamps, skipped } = scanInfluenceSources([{ path: "plans/fixture.rn", text: PLAN_LIKE }]);
    expect(skipped).toHaveLength(0);
    expect(stamps).toHaveLength(2);
    expect(stamps[0]!.atom).toBe("renown-first-search");
    expect(stamps[0]!.modifier).toBe("0.75");
    expect(stamps[0]!.actor).toBe("Fable");
    expect(stamps[0]!.observedAt).toBe("2026-08-28T00:00:00.000Z");
    expect(stamps[1]!.atom).toBe("consumer-inversion-plan");
    expect(stamps[1]!.modifier).toBe("0.5");
  });

  test("an unparseable renown document is skipped and named, not guessed at", () => {
    const { stamps, skipped } = scanInfluenceSources([
      { path: "bad.rn", text: "{<unterminated sequence ^influence(a[0.5])" },
      { path: "plans/fixture.rn", text: PLAN_LIKE },
    ]);
    expect(stamps).toHaveLength(2);
    expect(skipped).toEqual(["bad.rn"]);
  });

  test("a document with no authored line and no derivable timestamp is skipped and named", () => {
    const text = "{<A decision without provenance. ^influence(some-principle[0.9])>}\n";
    const { stamps, skipped } = scanInfluenceSources([{ path: "orphan.rn", text }]);
    expect(stamps).toHaveLength(0);
    expect(skipped).toEqual(["orphan.rn"]);
  });
});

describe("materiality mapping", () => {
  test("maps the decimal modifier onto the contract's three tiers, exactly", () => {
    expect(materialityTier("0.75")).toBe("primary");
    expect(materialityTier("0.7")).toBe("primary");
    expect(materialityTier("0.5")).toBe("substantial");
    expect(materialityTier("0.4")).toBe("substantial");
    expect(materialityTier("0.39")).toBe("supporting");
    expect(materialityTier("0.1")).toBe("supporting");
    expect(materialityTier(null)).toBe("supporting");
  });
});

describe("influence events", () => {
  test("builds valid GoodwillInfluenceEvents targeting synthetic unratified principles", () => {
    const { stamps } = scanInfluenceSources([{ path: "plans/fixture.rn", text: PLAN_LIKE }]);
    const events = influenceEventsFromStamps(stamps, PRINCIPAL);
    expect(events).toHaveLength(2);
    const event = events[0]!;
    expect(event.schema).toBe("goodwill-event@1");
    expect(event.actorPrincipal).toBe("Fable");
    expect(event.relation).toBe("applied");
    expect(event.materiality).toBe("primary");
    expect(event.work.workId).toBe("rn:plans/fixture.rn");
    const target = event.target;
    if (target.kind !== "principle") throw new Error("expected a principle target");
    expect(target.principle).toEqual(syntheticPrincipleRef("renown-first-search"));
    expect(target.principle.revision).toBe("unratified");
    for (const [index, item] of events.entries()) validateGoodwillEvent({ ...item, sequence: index + 1 });
  });

  test("ingestion is idempotent across rescans", () => {
    const store = new GoodwillStore(":memory:");
    const { stamps } = scanInfluenceSources([{ path: "plans/fixture.rn", text: PLAN_LIKE }]);
    const first = ingestDerivedEvents(store, influenceEventsFromStamps(stamps, PRINCIPAL));
    expect(first.inserted).toBe(2);
    const second = ingestDerivedEvents(store, influenceEventsFromStamps(stamps, PRINCIPAL));
    expect(second.inserted).toBe(0);
    expect(second.skipped).toBe(2);
    store.close();
  });
});
