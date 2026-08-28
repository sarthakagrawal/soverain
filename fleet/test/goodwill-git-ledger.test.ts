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
  const ruled = [
    "# q record",
    "",
    "answer: yes — (Sarthak, 2026-08-27) adopt the recommendation as written",
    "",
  ].join("\n");
  const legacy = [
    "# older record",
    "",
    'answer: (Sarthak, 2026-08-20, verbatim) "no clean verdict token here"',
    "",
  ].join("\n");

  test("parses the ADR-0041 amendment grammar and skips legacy answer lines", () => {
    const events = deriveRulingEvents(
      [
        { path: "design-questions/f1-fixture.rn", text: ruled },
        { path: "design-questions/o1-legacy.rn", text: legacy },
      ],
      PRINCIPAL,
    );
    expect(events).toHaveLength(1);
    const event = events[0]!;
    expect(event.kind).toBe("explicit-acceptance");
    expect(event.observedAt).toBe("2026-08-27T00:00:00.000Z");
    expect(event.work.workId).toBe("svrn-ruling:design-questions/f1-fixture.rn");
    validateGoodwillEvent({ ...event, sequence: 1 });
  });

  test("maps no and alternative verdicts to correction engagements", () => {
    const events = deriveRulingEvents(
      [
        { path: "a.rn", text: "answer: no — (Sarthak, 2026-08-27) the default stands" },
        { path: "b.rn", text: "answer: alternative — (Sarthak, 2026-08-27) his own words" },
      ],
      PRINCIPAL,
    );
    expect(events.map((event) => event.kind)).toEqual(["correction", "correction"]);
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
