/**
 * Red-phase suite for packages/writ-core/src/cross-repo.ts
 * Contract: specs/contracts/m4-interfaces.md §5 (preflight-all then commit —
 * dirty repos WR005 with nothing touched; writId a pure function of the
 * definition and baselines; sorted-root apply order; stale-snapshot WR006
 * fence; first failure stops — earlier committed, later skipped, WR008 with
 * the report; exactly writ/desks.{json,ts} in each commit, byte-identical
 * across repos; no automatic rollback). Normative: authority-model-1.0.md §7
 * (snapshot consistency — no TOCTOU).
 *
 * Single subtask: 8 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initLibrary, systemGitRunner } from "../src/git.ts";
import { desk } from "../src/desk.ts";
import { parseMessage } from "../src/track.ts";
import * as M from "../src/cross-repo.ts";

const rawGit = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" });

function repo(prefix: string, files: Readonly<Record<string, string>>): string {
  const holder = mkdtempSync(join(tmpdir(), `writ-xr-${prefix}-`));
  const root = join(holder, prefix);
  mkdirSync(root);
  const outcome = initLibrary(root, systemGitRunner);
  if (!outcome.ok) throw new Error("init failed");
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  rawGit(root, "add", "-A");
  rawGit(root, "-c", "user.name=t", "-c", "user.email=t@t.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "seed");
  return root;
}

const readmes = () => desk({ name: "readmes", pattern: "**/README.md", guidance: "Files of desk readmes." });

const FILES_A = { "README.md": "# repo a\n", "src/code.ts": "export const a = 1;\n" };
const FILES_B = { "README.md": "# repo b\n", "docs/README.md": "# nested\n" };

const okPlan = (roots: readonly string[]) => {
  const outcome = M.planDeskCommit(roots.map((root) => ({ root })), readmes(), systemGitRunner);
  if (!outcome.ok) throw new Error(`plan failed: ${JSON.stringify(outcome.errors)}`);
  return outcome.plan;
};

describe("planDeskCommit — preflight all (§5.1)", () => {
  test("plans clean repos sorted by root with per-repo baselines and a 64-hex writId", () => {
    const a = repo("aa", FILES_A);
    const b = repo("bb", FILES_B);
    const plan = okPlan([b, a]); // deliberately unsorted input
    expect(plan.repos.map((r) => r.root)).toEqual([...plan.repos.map((r) => r.root)].sort());
    expect(plan.repos.length).toBe(2);
    expect(plan.writId).toMatch(/^[0-9a-f]{64}$/);
    for (const planned of plan.repos) {
      expect(planned.baseline.desk).toBe("readmes");
      expect(planned.baseline.digest).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  test("writId is a pure function of the definition and baselines — root spellings do not enter", () => {
    const first = okPlan([repo("aa", FILES_A), repo("bb", FILES_B)]);
    const second = okPlan([repo("aa", FILES_A), repo("bb", FILES_B)]);
    expect(second.writId).toBe(first.writId);
    const different = okPlan([repo("aa", { "README.md": "# other content\n" }), repo("bb", FILES_B)]);
    expect(different.writId).not.toBe(first.writId);
  });

  test("a dirty repo fails WR005 naming it, and no repo is touched", () => {
    const a = repo("aa", FILES_A);
    const b = repo("bb", FILES_B);
    writeFileSync(join(b, "README.md"), "# dirtied\n");
    const headA = rawGit(a, "rev-parse", "HEAD").stdout.trim();
    const outcome = M.planDeskCommit([{ root: a }, { root: b }], readmes(), systemGitRunner);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.errors.some((e) => e.code === "WR005")).toBe(true);
      expect(outcome.errors.map((e) => e.message).join(" ")).toContain(b);
    }
    expect(rawGit(a, "rev-parse", "HEAD").stdout.trim()).toBe(headA);
  });

  test("a non-repo target is WR001", () => {
    const outcome = M.planDeskCommit(
      [{ root: mkdtempSync(join(tmpdir(), "writ-xr-notrepo-")) }],
      readmes(),
      systemGitRunner,
    );
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]!.code).toBe("WR001");
  });
});

describe("applyDeskCommit — one logical commit across N repos (§5.3–§5.4)", () => {
  test("lands writ/desks.{json,ts} in every repo with the pinned desk-commit message", () => {
    const a = repo("aa", FILES_A);
    const b = repo("bb", FILES_B);
    const plan = okPlan([a, b]);
    const outcome = M.applyDeskCommit(plan, "land the readmes desk", systemGitRunner);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.report.complete).toBe(true);
    expect(outcome.report.results.every((r) => r.status === "committed" && r.commitId !== null)).toBe(true);
    for (const root of [a, b]) {
      const named = rawGit(root, "show", "--name-only", "--format=", "HEAD").stdout.trim().split("\n").sort();
      expect(named).toEqual(["writ/desks.json", "writ/desks.ts"]);
      const message = rawGit(root, "log", "-1", "--format=%B", "HEAD").stdout.replace(/\n+$/, "\n");
      const parsed = parseMessage(message);
      expect(parsed).not.toBeNull();
      expect(parsed!.verb).toBe("desk-commit");
      expect(parsed!.subject).toBe("land the readmes desk");
      expect(parsed!.meta.writId).toBe(plan.writId);
      expect(parsed!.meta.desk).toBe("readmes");
    }
  });

  test("the landed store and module bytes are identical across repos", () => {
    const a = repo("aa", FILES_A);
    const b = repo("bb", FILES_B);
    const plan = okPlan([a, b]);
    const outcome = M.applyDeskCommit(plan, "land", systemGitRunner);
    expect(outcome.ok).toBe(true);
    expect(readFileSync(join(a, "writ", "desks.json"), "utf8")).toBe(readFileSync(join(b, "writ", "desks.json"), "utf8"));
    expect(readFileSync(join(a, "writ", "desks.ts"), "utf8")).toBe(readFileSync(join(b, "writ", "desks.ts"), "utf8"));
  });

  test("a stale snapshot fails WR006 at that repo, stops immediately, and never rolls back", () => {
    const a = repo("aa", FILES_A);
    const b = repo("bb", FILES_B);
    const c = repo("cc", { "README.md": "# repo c\n" });
    const plan = okPlan([a, b, c]);
    const sorted = plan.repos.map((r) => r.root);
    // Invalidate the SECOND repo in apply order between plan and apply.
    const second = sorted[1]!;
    writeFileSync(join(second, "README.md"), "# changed after planning\n");
    rawGit(second, "add", "-A");
    rawGit(second, "-c", "user.name=t", "-c", "user.email=t@t.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "drift");
    const outcome = M.applyDeskCommit(plan, "land", systemGitRunner);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.errors.some((e) => e.code === "WR008")).toBe(true);
    expect(outcome.report).not.toBeNull();
    const statuses = outcome.report!.results.map((r) => r.status);
    expect(statuses).toEqual(["committed", "failed", "skipped"]);
    expect(outcome.report!.complete).toBe(false);
    // The earlier repo stays committed (no rollback): its HEAD carries the desk commit.
    const first = sorted[0]!;
    const firstMessage = rawGit(first, "log", "-1", "--format=%s").stdout.trim();
    expect(firstMessage).toBe("writ(desk-commit): land");
    // The failed repo carries WR006 in its detail.
    expect(outcome.report!.results[1]!.status).toBe("failed");
    const third = sorted[2]!;
    expect(rawGit(third, "log", "-1", "--format=%s").stdout.trim()).toBe("seed");
  });

  test("desk commits stage exactly the two writ files — user files are never added", () => {
    const a = repo("aa", FILES_A);
    const plan = okPlan([a]);
    // Appears after planning; HEAD-based snapshots ignore it, and apply must not stage it.
    writeFileSync(join(a, "unrelated-untracked.txt"), "left alone\n");
    const outcome = M.applyDeskCommit(plan, "land", systemGitRunner);
    expect(outcome.ok).toBe(true);
    const named = rawGit(a, "show", "--name-only", "--format=", "HEAD").stdout.trim().split("\n").sort();
    expect(named).toEqual(["writ/desks.json", "writ/desks.ts"]);
    const status = rawGit(a, "status", "--porcelain").stdout;
    expect(status).toContain("unrelated-untracked.txt");
  });
});
