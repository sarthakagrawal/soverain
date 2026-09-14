import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { analyze, claimedShas, isExcluded, landingClaims, listTrackedProse, looksLikeCommitRef, measure, report } from "./claim-provenance.ts";

const NOW = "2026-09-09T06:00:00Z";

function git(root: string, ...args: string[]): string {
  const proc = Bun.spawnSync(["git", ...args], {
    cwd: root,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Fixture",
      GIT_AUTHOR_EMAIL: "fixture@example.invalid",
      GIT_COMMITTER_NAME: "Fixture",
      GIT_COMMITTER_EMAIL: "fixture@example.invalid",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
    },
  });
  const out = new TextDecoder().decode(proc.stdout);
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${new TextDecoder().decode(proc.stderr)}`);
  return out;
}

function write(root: string, rel: string, text: string): void {
  const p = join(root, rel);
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, text, "utf8");
}

/**
 * A scratch repository, never this one: a spine test that reads the live history is not reproducible.
 * Two merges — one carrying a change, one taken with `-s ours` so its diff against the first parent
 * is empty, which is exactly the darksight shape the sprint exists for.
 */
function fixture(prose: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "ss-claim-"));
  git(root, "init", "-q", "-b", "main");
  write(root, "a.md", "# A\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "first");

  git(root, "checkout", "-qb", "feature");
  write(root, "b.md", "# B\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "the feature");
  git(root, "checkout", "-q", "main");
  git(root, "merge", "-q", "--no-ff", "-m", "merge the feature", "feature");

  git(root, "checkout", "-qb", "already-in");
  write(root, "c.md", "# C\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "already applied elsewhere");
  git(root, "checkout", "-q", "main");
  git(root, "merge", "-q", "--no-ff", "-s", "ours", "-m", "merge already-in — ancestry only", "already-in");

  for (const [rel, text] of Object.entries(prose)) write(root, rel, text);
  if (Object.keys(prose).length > 0) {
    git(root, "add", "-A");
    git(root, "commit", "-qm", "prose");
  }
  return root;
}

/** A repository with one honest merge and no claims at all. */
function cleanFixture(): string {
  const root = mkdtempSync(join(tmpdir(), "ss-claim-clean-"));
  git(root, "init", "-q", "-b", "main");
  write(root, "a.md", "# A\n\nNothing is claimed here.\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "first");
  git(root, "checkout", "-qb", "feature");
  write(root, "b.md", "# B\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "the feature");
  git(root, "checkout", "-q", "main");
  git(root, "merge", "-q", "--no-ff", "-m", "merge the feature", "feature");
  return root;
}

describe("the claim-provenance spine", () => {
  /** Kills a constant-returning stub. */
  test("counts an empty merge and names it", () => {
    const root = fixture();
    const a = analyze(root);
    expect(a.merges).toBe(2);
    expect(a.emptyMerges.length).toBe(1);
    expect(a.emptyMerges[0]!.subject).toContain("ancestry only");
    const r = report(a);
    expect(r.value).toBe(1);
    expect(r.evidence).toContain("empty-merge-present");
    expect(String(r.summary["empty-merge-list"])).toBe(a.emptyMerges[0]!.sha.slice(0, 8));
  });

  /** Kills a flipped emptiness comparison. */
  test("does not count a merge that carries changes", () => {
    const root = fixture();
    const a = analyze(root);
    const subjects = a.emptyMerges.map((m) => m.subject);
    expect(subjects.some((s) => s.includes("the feature"))).toBe(false);
  });

  /** Kills a skipped resolution call. */
  test("counts a claimed sha that does not resolve", () => {
    const root = fixture({ "notes.rn": "#!renown/1.1\n# Notes\n\n{<The repair landed at abc1234def0 last night. ^note>}\n" });
    const a = analyze(root);
    expect(a.unresolved.map((u) => u.token)).toEqual(["abc1234def0"]);
    const r = report(a);
    expect(r.value).toBe(2);
    expect(r.evidence).toContain("unresolved-commit-claim-present");
  });

  /** Kills a dropped claim-context guard — the mutant that would turn a real reading of 0 into a false flood. */
  test("does not count a hex token that is not claimed as a commit", () => {
    const digest = "2a98a4d78d2219ca76adfd2e278fb129a057f5b60deae933425b75a906a16479";
    const root = fixture({ "notes.rn": `#!renown/1.1\n# Notes\n\n{<The record digest is ${digest} and the tally reads 1a2b3c4d overall. ^note>}\n` });
    const a = analyze(root);
    expect(a.unresolved).toEqual([]);
    expect(report(a).value).toBe(1);
  });

  /** Kills a dropped exclusion — the fifth section's law that the instrument does not measure itself. */
  test("excludes the program's own directory and his prompts", () => {
    const root = fixture({
      "research/stack-sprints/requests/x.rn": "#!renown/1.1\n# R\n\n{<merged at abc1234def0 ^r>}\n",
      "prompts/2026-01-01-x.md": "landed at fedcba98765\n",
    });
    expect(isExcluded("research/stack-sprints/requests/x.rn")).toBe(true);
    expect(isExcluded("prompts/2026-01-01-x.md")).toBe(true);
    expect(isExcluded("DECISIONS.rn")).toBe(false);
    expect(listTrackedProse(root).some((f) => f.startsWith("research/stack-sprints/"))).toBe(false);
    const a = analyze(root);
    expect(a.unresolved).toEqual([]);
    expect(report(a).value).toBe(1);
  });

  /**
   * A-2 of the 2026-09-09 merge gate: the summary printed `unresolved-claims: 10` beside a
   * deduplicated, capped list of seven, and a reader could not reach the count from the list. The
   * per-occurrence count stays — two files asserting one unresolvable commit are two claims — and the
   * distinct count is named beside it. The summary is the judge key, so this shape is under test.
   */
  test("the summary names the distinct token count beside the deduplicated list", () => {
    const claim = "{<The repair landed at abc1234def0 last night. ^note>}";
    const root = fixture({ "one.rn": `#!renown/1.1\n# One\n\n${claim}\n`, "two.rn": `#!renown/1.1\n# Two\n\n${claim}\n` });
    const r = report(analyze(root));

    expect(r.summary["unresolved-claims"]).toBe(2);
    expect(r.summary["unresolved-tokens"]).toBe(1);
    expect(String(r.summary["unresolved-list"])).toBe("abc1234def0");
    expect(String(r.summary["unresolved-list"]).split(" ")).toHaveLength(Number(r.summary["unresolved-tokens"]));
    expect(r.fields["unresolved-tokens"]).toBe(1);
  });

  /** Kills a list that truncates in silence: a reader must be able to tell a complete list from a capped one. */
  test("a list longer than its cap says how many tokens it hides", () => {
    const tokens = ["deadbee0", "deadbee1", "deadbee2", "deadbee3", "deadbee4", "deadbee5", "deadbee6", "deadbee7", "deadbee8", "deadbee9", "deadbea0", "deadbea1"];
    const root = fixture({ "many.rn": `#!renown/1.1\n# Many\n\n${tokens.map((t) => `{<The work landed at ${t} yesterday. ^note>}`).join("\n\n")}\n` });
    const r = report(analyze(root));

    expect(r.summary["unresolved-tokens"]).toBe(tokens.length);
    const list = String(r.summary["unresolved-list"]);
    expect(list.split(" ").filter((w) => /^[0-9a-f]{7,12}$/.test(w))).toHaveLength(10);
    expect(list).toContain("+2 more");
  });

  /**
   * A-3 of the 2026-09-09 merge gate: the exclusion was tested inward only, so widening it from
   * research/stack-sprints/ to research/ left all sixteen tests green while the live reading fell
   * from 15 to 14. The fifth section's law is that the instrument does not measure ITSELF; a sibling
   * program's prose is exactly what it must measure.
   */
  test("a sibling research program's prose is inside the domain, not outside it", () => {
    const rel = "research/process-integrity/theories/T3-harness-bypass.rn";
    expect(isExcluded(rel)).toBe(false);
    expect(isExcluded("research/stack-sprints/requests/x.rn")).toBe(true);

    const root = fixture({ [rel]: "#!renown/1.1\n# T3\n\n{<The bypass landed at abc1234def0. ^theory>}\n" });
    expect(listTrackedProse(root)).toContain(rel);
    const a = analyze(root);
    expect(a.unresolved.map((u) => u.file)).toContain(rel);
    expect(report(a).value).toBe(2); // the empty merge and this claim
  });

  /** Kills a spine that only speaks when it finds something. */
  test("reports measured with a value of zero on a clean repository", () => {
    const a = analyze(cleanFixture());
    const r = report(a);
    expect(r.value).toBe(0);
    expect(r.evidence).toEqual(["measured"]);
    expect(String(r.summary["empty-merge-list"])).toBe("none");
  });

  /** Kills a leg three that counts a sha it could not resolve, which leg two already counts. */
  test("a landing claim on a sha that is not on main counts once, and an unresolvable one counts only as unresolved", () => {
    const root = fixture();
    const side = git(root, "rev-parse", "feature").trim();
    // `feature` IS an ancestor of main here, so it must not count; the unresolvable token must.
    write(root, "notes.rn", `#!renown/1.1\n# Notes\n\n{<It merged as ${side.slice(0, 8)} and the other landed at abc1234def0. ^note>}\n`);
    git(root, "add", "-A");
    git(root, "commit", "-qm", "prose");
    const a = analyze(root);
    expect(a.unlanded).toEqual([]);
    expect(a.unresolved.map((u) => u.token)).toEqual(["abc1234def0"]);
    expect(report(a).value).toBe(2);
  });

  /** Kills a leg three that never fires: a sha off main under a landing verb is the whole point. */
  test("counts a landing verb beside a sha that is not an ancestor of main", () => {
    const root = fixture();
    git(root, "checkout", "-qb", "orphan");
    write(root, "d.md", "# D\n");
    git(root, "add", "-A");
    git(root, "commit", "-qm", "never merged");
    const orphan = git(root, "rev-parse", "HEAD").trim();
    git(root, "checkout", "-q", "main");
    write(root, "notes.rn", `#!renown/1.1\n# Notes\n\n{<The branch merged as ${orphan.slice(0, 10)} on Tuesday. ^note>}\n`);
    git(root, "add", "-A");
    git(root, "commit", "-qm", "prose");

    const a = analyze(root);
    expect(a.unlanded.map((u) => u.token)).toEqual([orphan.slice(0, 10)]);
    expect(a.unresolved).toEqual([]);
    const r = report(a);
    expect(r.value).toBe(2);
    expect(r.evidence).toContain("unlanded-claim-present");
  });

  test("the claim scanner reads the window, not the whole line", () => {
    expect(claimedShas("merged at abc1234", "f").map((c) => c.token)).toEqual(["abc1234"]);
    expect(claimedShas("the tally is abc1234", "f")).toEqual([]);
    expect(claimedShas(`${"x".repeat(60)} merged ${"y".repeat(45)} abc1234`, "f")).toEqual([]);
    expect(landingClaims("landed as abc1234", "f").map((c) => c.token)).toEqual(["abc1234"]);
    expect(landingClaims("read at abc1234", "f")).toEqual([]);
  });

  /** The spine writes a reading and prints its tags, like every other spine. */
  test("measure runs end to end and appends a reading", () => {
    const root = fixture();
    const ledger = join(root, "ledger.rn");
    const r = measure({ root, ledger, now: NOW, json: false, rest: {} });
    expect(r.sprint).toBe("claim-provenance");
    expect(r.metric).toBe("git-claims-history-refutes");
    expect(r.unit).toBe("count");
    expect(r.direction).toBe("lower");
    expect(r.inputsDigest).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("the guards the corpus taught", () => {
  const at = (text: string, token: string): boolean => looksLikeCommitRef(text, text.indexOf(token), token);

  /** Kills a dropped hex-letter guard: a UNIX timestamp is a number, and `at 1787137200` is not a commit claim. */
  test("a decimal run is a number, not a short sha", () => {
    expect(at("the run started at 1787137200 sharp", "1787137200")).toBe(false);
    expect(at("merged at 8c81797a and shipped", "8c81797a")).toBe(true);
  });

  /** Kills a dropped qualifier guard: the corpus calls sha256 prefixes, blobs, trees, tasks and worktrees by name. */
  test("a token the prose calls something other than a commit is not a commit claim", () => {
    expect(at("certified at sha256 `7eb3ed02` today", "7eb3ed02")).toBe(false);
    expect(at("2 commits and 1 blob (2e0cfbf) here", "2e0cfbf")).toBe(false);
    expect(at("the first (task 89fda8af) died", "89fda8af")).toBe(false);
    expect(at("committed as 2e0cfbf1 on main", "2e0cfbf1")).toBe(true);
  });

  /** Kills the readmission of `sha` as a claim word, which is what actually keeps renown examples out. */
  test("`sha` alone does not claim a commit, which is what excludes the grammar examples", () => {
    expect(at("the sha rag `^sha:deadbeef` parses", "deadbeef")).toBe(false);
    expect(at("the sha is abc1234f here", "abc1234f")).toBe(false);
    expect(at("committed abc1234f here", "abc1234f")).toBe(true);
  });

  /** Kills a dropped truncation guard. */
  test("a token closed by an ellipsis is a truncated digest", () => {
    expect(at("the commit now hashes 235802d4…d7a8 at length", "235802d4")).toBe(false);
    // the same words without the ellipsis ARE a claim: the ellipsis is the whole difference
    expect(at("the commit now hashes 235802d4 exactly", "235802d4")).toBe(true);
  });

  /** Kills weak markers that fire from anywhere in the window rather than from beside the token. */
  test("`at` and `@` claim only what they touch", () => {
    expect(at("certified at some length and then abc1234f follows", "abc1234f")).toBe(false);
    expect(at("main @ b66b592a today", "b66b592a")).toBe(true);
    expect(at("landed at `abc1234f` yesterday", "abc1234f")).toBe(true);
  });

  test("the landing scanner obeys the same guards", () => {
    expect(landingClaims("landed at 1787137200 sharp", "f")).toEqual([]);
    expect(landingClaims("landed at abc1234f", "f").map((c) => c.token)).toEqual(["abc1234f"]);
  });
});
