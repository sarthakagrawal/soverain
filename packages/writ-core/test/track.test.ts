/**
 * Red-phase suite for packages/writ-core/src/track.ts
 * Contract: specs/contracts/m4-interfaces.md §2 (track rules over kernel
 * glob-v1 with last-match-wins; planTracking over untracked candidates;
 * applyTracking commits exactly plan.toAdd with the writ identity; the pinned
 * message bytes and parseMessage∘renderMessage identity; empty-plan no-op),
 * §1.1 (commit identity flags), §7 (WR002/WR003). Normative: m4 §9.2
 * (matchGlobV1 is never re-implemented).
 *
 * Single subtask: 11 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initLibrary, systemGitRunner, type Library } from "../src/git.ts";
import * as M from "../src/track.ts";

const rawGit = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" });

function library(): Library {
  const root = mkdtempSync(join(tmpdir(), "writ-track-"));
  const outcome = initLibrary(root, systemGitRunner);
  if (!outcome.ok) throw new Error("init failed");
  return outcome.library;
}

function seed(lib: Library): void {
  writeFileSync(join(lib.root, "readme.md"), "# top\n");
  mkdirSync(join(lib.root, "docs"));
  writeFileSync(join(lib.root, "docs", "guide.md"), "guide\n");
  mkdirSync(join(lib.root, "drafts"));
  writeFileSync(join(lib.root, "drafts", "wip.md"), "wip\n");
  writeFileSync(join(lib.root, "notes.txt"), "notes\n");
}

const okRules = (value: unknown): readonly M.TrackRule[] => {
  const outcome = M.parseTrackRules(value);
  if (!outcome.ok) throw new Error(`rules rejected: ${JSON.stringify(outcome.errors)}`);
  return outcome.rules;
};

const okPlan = (lib: Library, rules: readonly M.TrackRule[]): M.TrackPlan => {
  const outcome = M.planTracking(lib, rules);
  if (!outcome.ok) throw new Error(`plan failed: ${JSON.stringify(outcome.errors)}`);
  return outcome.plan;
};

describe("parseTrackRules (§2)", () => {
  test("accepts well-formed rules and rejects bad shapes with WR003", () => {
    const rules = okRules([
      { pattern: "**/*.md", effect: "track" },
      { pattern: "drafts/**", effect: "ignore" },
    ]);
    expect(rules.length).toBe(2);
    const badEffect = M.parseTrackRules([{ pattern: "**", effect: "keep" }]);
    expect(badEffect.ok).toBe(false);
    if (!badEffect.ok) expect(badEffect.errors[0]!.code).toBe("WR003");
  });

  test("invalid glob-v1 patterns are WR003 (wrapping kernel KR003)", () => {
    const badGlob = M.parseTrackRules([{ pattern: "{unclosed", effect: "track" }]);
    expect(badGlob.ok).toBe(false);
    if (!badGlob.ok) expect(badGlob.errors[0]!.code).toBe("WR003");
  });
});

describe("planTracking (§2.1)", () => {
  test("last match wins and no match means untracked: toAdd and ignored are sorted", () => {
    const lib = library();
    seed(lib);
    const plan = okPlan(lib, okRules([
      { pattern: "**/*.md", effect: "track" },
      { pattern: "drafts/**", effect: "ignore" },
    ]));
    expect(plan.toAdd).toEqual(["docs/guide.md", "readme.md"]);
    expect(plan.ignored).toEqual(["drafts/wip.md"]);
    expect(plan.toAdd.includes("notes.txt")).toBe(false);
    expect(plan.ignored.includes("notes.txt")).toBe(false);
  });

  test("a later track rule overrides an earlier ignore", () => {
    const lib = library();
    seed(lib);
    const plan = okPlan(lib, okRules([
      { pattern: "**", effect: "ignore" },
      { pattern: "docs/**", effect: "track" },
    ]));
    expect(plan.toAdd).toEqual(["docs/guide.md"]);
  });

  test("candidates come from untracked files only: tracked files never reappear", () => {
    const lib = library();
    seed(lib);
    const rules = okRules([{ pattern: "**/*.md", effect: "track" }]);
    const first = okPlan(lib, rules);
    const applied = M.applyTracking(lib, first, "track the markdown");
    expect(applied.ok).toBe(true);
    const second = okPlan(lib, rules);
    expect(second.toAdd).toEqual([] as never);
  });
});

describe("applyTracking (§2)", () => {
  test("commits exactly plan.toAdd under the writ identity", () => {
    const lib = library();
    seed(lib);
    const plan = okPlan(lib, okRules([
      { pattern: "**/*.md", effect: "track" },
      { pattern: "drafts/**", effect: "ignore" },
    ]));
    const outcome = M.applyTracking(lib, plan, "track the markdown");
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const listed = rawGit(lib.root, "show", "--name-only", "--format=", outcome.commitId)
      .stdout.trim()
      .split("\n")
      .sort();
    expect(listed).toEqual(["docs/guide.md", "readme.md"]);
    const author = rawGit(lib.root, "show", "--format=%an <%ae>", "--no-patch", outcome.commitId).stdout.trim();
    expect(author).toBe("writ <writ@soverain.local>");
    const subject = rawGit(lib.root, "show", "--format=%s", "--no-patch", outcome.commitId).stdout.trim();
    expect(subject).toBe("writ(track): track the markdown");
  });

  test("an empty toAdd is a no-op returning the current head; unborn head is WR002", () => {
    const lib = library();
    seed(lib);
    const rules = okRules([{ pattern: "**/*.md", effect: "track" }]);
    M.applyTracking(lib, okPlan(lib, rules), "first");
    const head = rawGit(lib.root, "rev-parse", "HEAD").stdout.trim();
    const noop = M.applyTracking(lib, { toAdd: [], ignored: [] }, "nothing");
    expect(noop.ok).toBe(true);
    if (noop.ok) expect(noop.commitId).toBe(head);
    const unborn = library();
    const failed = M.applyTracking(unborn, { toAdd: [], ignored: [] }, "nothing");
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.errors[0]!.code).toBe("WR002");
  });

  test("a bad subject (empty, multiline, or over 72 chars) is refused", () => {
    const lib = library();
    seed(lib);
    const plan = okPlan(lib, okRules([{ pattern: "**/*.md", effect: "track" }]));
    for (const subject of ["", "two\nlines", "x".repeat(73)]) {
      const outcome = M.applyTracking(lib, plan, subject);
      expect(outcome.ok).toBe(false);
    }
  });
});

describe("structured messages (§2.2 — pinned bytes)", () => {
  test("renderMessage emits the exact byte format with sorted canonical meta", () => {
    const rendered = M.renderMessage({
      verb: "desk-commit",
      subject: "land the desk",
      meta: { writId: "abc", desk: "readmes" },
    });
    expect(rendered).toBe('writ(desk-commit): land the desk\n\nWrit-Meta: {"desk":"readmes","writId":"abc"}\n');
  });

  test("parseMessage inverts renderMessage for both verbs", () => {
    for (const message of [
      { verb: "track" as const, subject: "add files", meta: { a: "1", b: "2" } },
      { verb: "desk-commit" as const, subject: "cross repo", meta: { writId: "x".repeat(64) } },
    ]) {
      expect(M.parseMessage(M.renderMessage(message))).toEqual(message as never);
    }
  });

  test("parseMessage returns null on anything that is not a writ message — it never throws", () => {
    for (const text of ["fix: ordinary commit\n", "", "writ(unknown): verb\n\nWrit-Meta: {}\n", "writ(track): no meta\n"]) {
      expect(M.parseMessage(text)).toBeNull();
    }
  });
});
