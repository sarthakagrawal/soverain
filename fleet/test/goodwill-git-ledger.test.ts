import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateGoodwillEvent } from "../src/goodwill/contracts.ts";
import {
  deriveDecisionEvents,
  deriveMergeEvents,
  deriveRulingEvents,
  ingestDerivedEvents,
  ingestGitLedger,
} from "../src/goodwill/git-ledger.ts";
import { GoodwillStore } from "../src/goodwill/store.ts";

const PRINCIPAL = "primary-superuser";
const REPO_ROOT = join(import.meta.dir, "../..");

const RULED_NEW_FORM = ["# q record", "", "answer: yes — (Sarthak, 2026-08-27) adopt the recommendation as written", ""].join("\n");

// Verbatim answer lines copied from real, answered design-questions/*.rn
// records — the corpus's actual grammar, not a synthetic approximation of
// it (dogfooding-closure-review-1.rn's finding: the old regex matched
// neither of these). o7 carries the ", verbatim" marker; o8 does not — both
// are legal legacy shapes.
const O7_LEGACY_VERBATIM_ANSWER =
  'answer: (Sarthak, 2026-08-20, verbatim) "move Rough Harbors, RSG, Press to census consumers, make them same priority as others that were listed" — adopted reading: first-class census membership with real priority slots, appended in named order (rough-harbors 9, rsg 10, press 11); repos rough_harbors / feedmind / spectastic. With this the census (now 11) IS the app list, dissolving the reconciliation half of O6; implementation via the census-absorption suite + dispatch (DECISIONS 2026-08-20).';
const O8_LEGACY_ANSWER =
  'answer: (Sarthak, 2026-08-20) "yes-but-decaying — likes write and expire unless reinforced by substantive engagement. Sensitivity without permanence." Overrules the recommendation on file (weakest tier, permanent). Ruled in ADR-0036, which also settles the sub-L6 follow-on under the ADR-0024 bar: the like decays on the ONE tunable half-life of ADR-0027 rather than a second like-specific lifetime, and reinforcement is substantive engagement, never a repeated like.';
// dq1's answer line, verbatim — the one real record using the ADR-0041
// amendment grammar rather than the legacy form.
const DQ1_AMENDED_ANSWER =
  'answer: alternative — (Sarthak, 2026-08-28) "move this text from the spec to a separate document called \'agent instructions for renown\' … and the text that follows in my voice." Executed same sitting: the text (his voice, markup repaired) now lives at agent-instructions-for-renown.rn; the frozen spec is byte-identical to HEAD again; the original bytes are preserved at design-questions/dq1-frozen-spec-llm-preamble.orig.patch.';

function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" });
}

/** A tiny real repository: two commits on main, one merged topic branch. */
function fixtureRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "goodwill-git-ledger-"));
  git(root, "init", "--initial-branch=main");
  git(root, "config", "user.email", "test@example.invalid");
  git(root, "config", "user.name", "Fixture");
  writeFileSync(join(root, "a.txt"), "a\n");
  git(root, "add", "a.txt");
  git(root, "commit", "-m", "root commit");
  git(root, "checkout", "-b", "topic");
  writeFileSync(join(root, "b.txt"), "b\n");
  git(root, "add", "b.txt");
  git(root, "commit", "-m", "topic work");
  git(root, "checkout", "main");
  git(root, "merge", "--no-ff", "-m", "Merge topic into main [ADR-0042]", "topic");
  return root;
}

describe("GitLedger merge reader", () => {
  test("derives one explicit-acceptance event per first-parent merge to main, with the ADR tag in the work ref", () => {
    const root = fixtureRepo();
    const events = deriveMergeEvents(root, PRINCIPAL);
    expect(events).toHaveLength(1);
    const event = events[0]!;
    expect(event.schema).toBe("goodwill-value-event@1");
    expect(event.kind).toBe("explicit-acceptance");
    expect(event.evidenceClass).toBe("observed");
    expect(event.unit).toBe("accepted-merge");
    expect(event.value).toEqual({ numerator: "1", denominator: "1" });
    expect(event.work.workId).toContain(":ADR-0042");
    expect(event.emitter).toBe("git-ledger-merges");
    // Deterministic: same repo state, byte-identical derivation.
    expect(deriveMergeEvents(root, PRINCIPAL)).toEqual(events);
    // The full envelope validates once a sequence is assigned.
    validateGoodwillEvent({ ...event, sequence: 1 });
  });

  test("orders merges oldest-first so re-ingest keeps sequences stable", () => {
    const root = fixtureRepo();
    git(root, "checkout", "-b", "second");
    writeFileSync(join(root, "c.txt"), "c\n");
    git(root, "add", "c.txt");
    git(root, "commit", "-m", "second work");
    git(root, "checkout", "main");
    git(root, "merge", "--no-ff", "-m", "Merge second into main", "second");
    const events = deriveMergeEvents(root, PRINCIPAL);
    expect(events).toHaveLength(2);
    expect(Date.parse(events[0]!.observedAt)).toBeLessThanOrEqual(Date.parse(events[1]!.observedAt));
    expect(events[1]!.work.workId).not.toContain(":ADR-");
  });
});

describe("GitLedger DECISIONS reader", () => {
  const decisions = [
    "# Decisions",
    "",
    "- **2026-08-19 — R0 EXECUTED and gated.** Fable merge-gate verdict **MERGE APPROVED** on branch x.",
    "- **2026-08-21 — SVRN gate round one.** Verdict: SEND BACK — eight vacuous tests.",
    "- **2026-08-22 — a note with no verdict.** Nothing decided here.",
    "- **not-a-date — MERGE APPROVED without a date.** Must be ignored.",
    "",
  ].join("\n");

  test("parses only entries whose date and verdict both parse cleanly", () => {
    const events = deriveDecisionEvents(decisions, PRINCIPAL);
    expect(events).toHaveLength(2);
    expect(events[0]!.kind).toBe("explicit-acceptance");
    expect(events[0]!.observedAt).toBe("2026-08-19T00:00:00.000Z");
    expect(events[1]!.kind).toBe("correction");
    expect(events[1]!.observedAt).toBe("2026-08-21T00:00:00.000Z");
    for (const [index, event] of events.entries()) validateGoodwillEvent({ ...event, sequence: index + 1 });
    expect(deriveDecisionEvents(decisions, PRINCIPAL)).toEqual(events);
  });
});

describe("GitLedger SVRN ruling reader", () => {
  test("parses the ADR-0041 amendment grammar (dq1, verbatim) as a correction — 'alternative' overrules", () => {
    const events = deriveRulingEvents([{ path: "design-questions/dq1-frozen-spec-llm-preamble.rn", text: DQ1_AMENDED_ANSWER }], PRINCIPAL);
    expect(events).toHaveLength(1);
    const event = events[0]!;
    expect(event.kind).toBe("correction");
    expect(event.observedAt).toBe("2026-08-28T00:00:00.000Z");
    expect(event.work.workId).toBe("svrn-ruling:design-questions/dq1-frozen-spec-llm-preamble.rn#0");
    expect(event.emitter).toBe("git-ledger-rulings");
    validateGoodwillEvent({ ...event, sequence: 1 });
  });

  test("parses the corpus's REAL legacy grammar (o7, o8 verbatim) as explicit-acceptance, not as nothing", () => {
    const events = deriveRulingEvents(
      [
        { path: "design-questions/o7-portfolio-disposition.rn", text: O7_LEGACY_VERBATIM_ANSWER },
        { path: "design-questions/o8-like-contact-sheet.rn", text: O8_LEGACY_ANSWER },
      ],
      PRINCIPAL,
    );
    expect(events).toHaveLength(2);
    const paths = ["design-questions/o7-portfolio-disposition.rn", "design-questions/o8-like-contact-sheet.rn"];
    for (const [index, event] of events.entries()) {
      expect(event.kind).toBe("explicit-acceptance");
      expect(event.observedAt).toBe("2026-08-20T00:00:00.000Z");
      expect(event.unit).toBe("svrn-ruling");
      expect(event.emitter).toBe("git-ledger-rulings");
      expect(event.work.workId).toBe(`svrn-ruling:${paths[index]}#0`);
      validateGoodwillEvent({ ...event, sequence: index + 1 });
    }
    // Distinct idempotency keys even though both share a date (path is part of the key).
    expect(new Set(events.map((event) => event.idempotencyKey)).size).toBe(2);
  });

  test("maps no and alternative verdicts (amendment grammar) to correction engagements", () => {
    const events = deriveRulingEvents(
      [
        { path: "a.rn", text: "answer: no — (Sarthak, 2026-08-27) the default stands" },
        { path: "b.rn", text: "answer: alternative — (Sarthak, 2026-08-27) his own words" },
      ],
      PRINCIPAL,
    );
    expect(events.map((event) => event.kind)).toEqual(["correction", "correction"]);
  });

  test("matchAll: a file carrying more than one dated ruling line yields one event per line, not just the first", () => {
    const amendedFile = [
      "# a record ADR-0041 lets be re-ruled",
      "",
      O8_LEGACY_ANSWER,
      "",
      "amendment: — (Sarthak, 2026-08-25) later reconsidered",
      RULED_NEW_FORM,
    ].join("\n");
    const events = deriveRulingEvents([{ path: "design-questions/twice-ruled.rn", text: amendedFile }], PRINCIPAL);
    expect(events).toHaveLength(2);
    expect(events[0]!.work.workId).toBe("svrn-ruling:design-questions/twice-ruled.rn#0");
    expect(events[1]!.work.workId).toBe("svrn-ruling:design-questions/twice-ruled.rn#1");
    expect(events[0]!.idempotencyKey).not.toBe(events[1]!.idempotencyKey);
    expect(events[0]!.observedAt).toBe("2026-08-20T00:00:00.000Z");
    expect(events[1]!.observedAt).toBe("2026-08-27T00:00:00.000Z");
    for (const [index, event] of events.entries()) validateGoodwillEvent({ ...event, sequence: index + 1 });
  });

  test("a line shaped like neither grammar contributes zero events (parse-not-guess)", () => {
    const events = deriveRulingEvents([{ path: "malformed.rn", text: "answer: (Sarthak) missing the date entirely" }], PRINCIPAL);
    expect(events).toHaveLength(0);
  });
});

describe("GitLedger ruling health signal (rulingLikeLinesSkipped)", () => {
  test("a fully-legacy-matched ruling is never counted as skipped", () => {
    const root = fixtureRepo();
    mkdirSync(join(root, "design-questions"), { recursive: true });
    writeFileSync(join(root, "design-questions/o7-portfolio-disposition.rn"), `${O7_LEGACY_VERBATIM_ANSWER}\n`);
    git(root, "add", "design-questions/o7-portfolio-disposition.rn");
    git(root, "commit", "-m", "add a real legacy ruling");
    const store = new GoodwillStore(":memory:");
    const report = ingestGitLedger(root, store, PRINCIPAL);
    expect(report.rulings).toBe(1);
    expect(report.rulingLikeLinesSkipped).toBe(0);
    store.close();
  });

  test("a ruling-shaped-but-malformed line (no date) is counted as skipped, and contributes no event", () => {
    const root = fixtureRepo();
    mkdirSync(join(root, "design-questions"), { recursive: true });
    writeFileSync(join(root, "design-questions/broken.rn"), "answer: (Sarthak) missing the date entirely\n");
    git(root, "add", "design-questions/broken.rn");
    git(root, "commit", "-m", "add a malformed ruling line");
    const store = new GoodwillStore(":memory:");
    const report = ingestGitLedger(root, store, PRINCIPAL);
    expect(report.rulings).toBe(0);
    expect(report.rulingLikeLinesSkipped).toBe(1);
    store.close();
  });
});

describe("GitLedger ruling reader — live corpus integration (Track T acceptance)", () => {
  test("ingesting this repo's design-questions/ yields at least the eleven real ratified answers", () => {
    const store = new GoodwillStore(":memory:");
    const report = ingestGitLedger(REPO_ROOT, store, PRINCIPAL);
    expect(report.rulings).toBeGreaterThanOrEqual(11);
    expect(report.inserted).toBeGreaterThanOrEqual(11);
    const rulingEvents = store.events().filter((event) => event.emitter === "git-ledger-rulings");
    expect(rulingEvents.length).toBe(report.rulings);
    expect(rulingEvents.length).toBeGreaterThanOrEqual(11);
    store.close();
  });
});

describe("idempotent ingestion", () => {
  test("re-ingest of the same repo state inserts nothing new", () => {
    const root = fixtureRepo();
    mkdirSync(join(root, "design-questions"), { recursive: true });
    writeFileSync(join(root, "DECISIONS.rn"), "- **2026-08-19 — gate.** verdict **MERGE APPROVED** here.\n");
    writeFileSync(join(root, "design-questions/q.rn"), "answer: yes — (Sarthak, 2026-08-27) ship it\n");
    git(root, "add", "DECISIONS.rn", "design-questions/q.rn");
    git(root, "commit", "-m", "add records");
    const store = new GoodwillStore(":memory:");
    const first = ingestGitLedger(root, store, PRINCIPAL);
    expect(first.inserted).toBe(3);
    const second = ingestGitLedger(root, store, PRINCIPAL);
    expect(second.inserted).toBe(0);
    expect(second.skipped).toBe(3);
    expect(store.events()).toHaveLength(3);
    store.close();
  });

  test("new engagements extend the tail without renumbering earlier events", () => {
    const root = fixtureRepo();
    const store = new GoodwillStore(":memory:");
    ingestDerivedEvents(store, deriveMergeEvents(root, PRINCIPAL));
    const before = store.events();
    git(root, "checkout", "-b", "late");
    writeFileSync(join(root, "d.txt"), "d\n");
    git(root, "add", "d.txt");
    git(root, "commit", "-m", "late work");
    git(root, "checkout", "main");
    git(root, "merge", "--no-ff", "-m", "Merge late into main", "late");
    const outcome = ingestDerivedEvents(store, deriveMergeEvents(root, PRINCIPAL));
    expect(outcome.inserted).toBe(1);
    const after = store.events();
    expect(after.slice(0, before.length)).toEqual([...before]);
    expect(after.at(-1)!.sequence).toBe(before.length + 1);
    store.close();
  });
});
