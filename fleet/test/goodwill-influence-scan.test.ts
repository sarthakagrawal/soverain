import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateGoodwillEvent } from "../src/goodwill/contracts.ts";
import {
  WORD_FORM_MATERIALITY_REASON,
  influenceEventsFromStamps,
  ingestInfluenceStamps,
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
    const { stamps, skipped, warnings } = scanInfluenceSources([{ path: "plans/fixture.rn", text: PLAN_LIKE }]);
    expect(skipped).toHaveLength(0);
    expect(warnings).toHaveLength(0);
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

// Canonical grammar stays bracket-decimal (`^influence(name[0.75])`); the
// comma-word form — already stamped in chorus-proposal.rn ("^influence(name,
// primary)") and documented in the unlanded README — must never resolve
// silently through the bare-atom default. Track T's Mandate-2 finding: it
// used to (a bare "primary" sibling was even read as its own atom).
const WORD_FORM_NO_SPACE = [
  "# A plan",
  "",
  "{<record: plan",
  "schema: soverain/plan@1",
  "authored: 2026-08-28 (Fable)",
  "^plan>}",
  "",
  "## Changelog",
  "",
  "- 2026-08-28: authored. {<word-form example, comma with no space (parses).",
  "  ^influence(appellate_reading_preferred,primary)>}",
  "",
].join("\n");

const WORD_FORM_MIXED = [
  "# A plan",
  "",
  "{<record: plan",
  "schema: soverain/plan@1",
  "authored: 2026-08-28 (Fable)",
  "^plan>}",
  "",
  "## Changelog",
  "",
  "- 2026-08-28: authored. {<one canonical atom beside one word-form atom.",
  "  ^influence(renown-first-search[0.75],appellate_reading_preferred,primary)>}",
  "",
].join("\n");

// The literal chorus-proposal.rn / README spelling — comma THEN a space —
// which the renown grammar itself rejects (RN007: a space after the comma
// stops the meta-tag list before the closing paren). Zero edges result
// either way; the fix is that the reason is now named, not a bare "skipped".
const WORD_FORM_WITH_SPACE = [
  "# A plan",
  "",
  "{<record: plan",
  "schema: soverain/plan@1",
  "authored: 2026-08-28 (Fable)",
  "^plan>}",
  "",
  "## Changelog",
  "",
  "- 2026-08-28: authored. {<word-form example, comma WITH a space (fails to parse — RN007).",
  "  ^influence(appellate_reading_preferred, primary)>}",
  "",
].join("\n");

describe("word-form materiality — non-canonical, never silently tiered", () => {
  test("a bare tier-word sibling is warned, not read as its own atom, and disqualifies the atom it modifies", () => {
    const { stamps, skipped, warnings } = scanInfluenceSources([{ path: "chorus-like/no-space.rn", text: WORD_FORM_NO_SPACE }]);
    expect(skipped).toHaveLength(0);
    expect(stamps).toHaveLength(0); // the atom it modifies is excluded — never silently defaulted to "supporting"
    expect(stamps.some((stamp) => stamp.atom === "primary")).toBeFalse(); // "primary" is never its own influence target
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.path).toBe("chorus-like/no-space.rn");
    expect(warnings[0]!.reason).toBe(WORD_FORM_MATERIALITY_REASON);
    expect(warnings[0]!.reason).toBe("word-form materiality — bracket-decimal is canonical");
    expect(warnings[0]!.span).not.toBeNull();
  });

  test("a tier-word sibling disqualifies only the atom immediately before it — an unrelated bracket-decimal atom in the same tag survives", () => {
    const { stamps, warnings } = scanInfluenceSources([{ path: "chorus-like/mixed.rn", text: WORD_FORM_MIXED }]);
    expect(stamps).toHaveLength(1);
    expect(stamps[0]!.atom).toBe("renown-first-search");
    expect(stamps[0]!.modifier).toBe("0.75");
    expect(stamps.some((stamp) => stamp.atom === "appellate_reading_preferred")).toBeFalse();
    expect(warnings).toHaveLength(1);
  });

  test("the literal chorus-proposal.rn/README spelling (comma-space) fails to parse, and is warned in addition to being skipped", () => {
    const { stamps, skipped, warnings } = scanInfluenceSources([{ path: "chorus-like/with-space.rn", text: WORD_FORM_WITH_SPACE }]);
    expect(stamps).toHaveLength(0);
    expect(skipped).toEqual(["chorus-like/with-space.rn"]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.path).toBe("chorus-like/with-space.rn");
    expect(warnings[0]!.reason).toBe(WORD_FORM_MATERIALITY_REASON);
    expect(warnings[0]!.span).toBeNull(); // the parser never produced a graph to take a real span from — honest, not guessed
  });
});

function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" });
}

describe("ingestInfluenceStamps report — counts warnings instead of burying them", () => {
  test("wordFormWarningCount reflects a non-canonical stamp in the working tree", () => {
    const root = mkdtempSync(join(tmpdir(), "goodwill-influence-scan-"));
    git(root, "init", "--initial-branch=main");
    git(root, "config", "user.email", "test@example.invalid");
    git(root, "config", "user.name", "Fixture");
    writeFileSync(join(root, "fixture.rn"), WORD_FORM_NO_SPACE);
    git(root, "add", "fixture.rn");
    git(root, "commit", "-m", "add a word-form influence stamp");
    const store = new GoodwillStore(":memory:");
    const report = ingestInfluenceStamps(root, store, PRINCIPAL);
    expect(report.stamps).toBe(0);
    expect(report.wordFormWarningCount).toBe(1);
    expect(report.wordFormWarnings).toHaveLength(1);
    expect(report.wordFormWarnings[0]!.reason).toBe(WORD_FORM_MATERIALITY_REASON);
    store.close();
  });
});
