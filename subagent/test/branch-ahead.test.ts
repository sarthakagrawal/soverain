/**
 * Red-phase guard suite for the harness bug of DECISIONS.md 2026-08-13 —
 * "completion state can lie when commit-msg rejects post-gate": record-attempt
 * (running inside pre-commit) marks the subtask completed as soon as tests
 * pass, the commit-msg hook then rejects the commit, and the dispatcher —
 * trusting the DB alone — reports success, "merges" a branch that never moved
 * (already-up-to-date, exit 0) and deletes it, silently discarding the work
 * (hit by F1 remediation task 5eeff99a; the executor's bytes were recovered
 * from stash object fd202fe).
 *
 * Target design (reviewer-required before any R2 dispatch):
 * `subagent/worktree.ts` exports
 *   verifyBranchAdvanced(repoRoot: string, baseBranch: string, branch: string)
 *     : { ahead: number; advanced: boolean }
 * with ahead = `git rev-list --count <base>..<branch>` and advanced =
 * ahead > 0. BOTH dispatchers (orchestrator-commands/dispatch-task.ts and
 * orchestrator-commands/orchestrate.ts) call it when the DB reports task
 * completion, BEFORE reporting success or merging: if !advanced the outcome
 * becomes "error" with a `completion-state-lie` marker in the log line, the
 * worktree and branch are preserved for triage, the exit code is 2, and the
 * merge path is unreachable.
 *
 * The scratch-repo tests shell out to git with an explicit cwd (the
 * writ-suite pattern): test-preload.ts strips GIT_* from the environment at
 * startup, so children address their own temp repos and never the
 * development repo; commit identity rides -c flags, never the environment.
 * Structural pins use readFileSync source inspection, the house pattern for
 * "this file wires that seam" (cli-r1 computed-specifier style).
 *
 * 5 tests, all red at authoring: the export does not exist and neither
 * dispatcher references it.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as W from "../worktree.ts";

const DISPATCH_TASK = fileURLToPath(new URL("../orchestrator-commands/dispatch-task.ts", import.meta.url));
const ORCHESTRATE = fileURLToPath(new URL("../orchestrator-commands/orchestrate.ts", import.meta.url));

/** The guard under test, reached through the namespace so the suite is red
 * (failing tests, not a load error) while the export does not exist yet. */
const verifyBranchAdvanced = (W as Record<string, unknown>)["verifyBranchAdvanced"] as (
  repoRoot: string,
  baseBranch: string,
  branch: string,
) => { readonly ahead: number; readonly advanced: boolean };

const IDENTITY = [
  "-c",
  "user.name=branch-ahead-suite",
  "-c",
  "user.email=suite@soverain.invalid",
  "-c",
  "commit.gpgsign=false",
] as const;

function git(cwd: string, ...args: readonly string[]): string {
  const result = spawnSync("git", [...IDENTITY, ...args], { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`scratch git ${args.join(" ")} failed in ${cwd}: ${(result.stderr ?? "").trim()}`);
  }
  return result.stdout ?? "";
}

/** A temp repo with one base commit on `main` and a task branch at base. */
function scratchRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "branch-ahead-"));
  git(root, "init", "-b", "main");
  writeFileSync(join(root, "base.txt"), "base\n");
  git(root, "add", "base.txt");
  git(root, "commit", "-m", "base");
  git(root, "checkout", "-b", "task/lie-check");
  return root;
}

function advance(root: string, commits: number): void {
  for (let i = 0; i < commits; i++) {
    writeFileSync(join(root, `work-${i}.txt`), `work ${i}\n`);
    git(root, "add", ".");
    git(root, "commit", "-m", `work ${i}`);
  }
}

describe("verifyBranchAdvanced — the completion-state-lie guard (DECISIONS 2026-08-13)", () => {
  test("worktree.ts exports the guard", () => {
    expect(typeof (W as Record<string, unknown>)["verifyBranchAdvanced"]).toBe("function");
  });

  test("a branch still at base has not advanced: ahead 0, advanced false", () => {
    // Exactly the lying-DB shape: the branch exists, the DB would say
    // completed, and rev-list counts nothing between base and branch.
    const root = scratchRepo();
    expect(verifyBranchAdvanced(root, "main", "task/lie-check")).toEqual({ ahead: 0, advanced: false });
  });

  test("one commit ahead: ahead 1, advanced true", () => {
    const root = scratchRepo();
    advance(root, 1);
    expect(verifyBranchAdvanced(root, "main", "task/lie-check")).toEqual({ ahead: 1, advanced: true });
  });

  test("three commits ahead: ahead 3, advanced true", () => {
    const root = scratchRepo();
    advance(root, 3);
    expect(verifyBranchAdvanced(root, "main", "task/lie-check")).toEqual({ ahead: 3, advanced: true });
  });
});

describe("dispatcher wiring — the guard runs before success/merge (source pins)", () => {
  test("both dispatchers import the guard from ../worktree, call it, and carry the completion-state-lie marker before their merge call", () => {
    for (const path of [DISPATCH_TASK, ORCHESTRATE]) {
      const source = readFileSync(path, "utf8");
      // Imported from the single owner, alongside the existing worktree seam.
      expect(/import\s*\{[^}]*\bverifyBranchAdvanced\b[^}]*\}\s*from\s*["']\.\.\/worktree["']/.test(source)).toBe(true);
      // Called (paren distinguishes the call site from the import line)…
      const guardCall = source.indexOf("verifyBranchAdvanced(");
      expect(guardCall).toBeGreaterThan(-1);
      // …BEFORE the one merge call site: a lying completion state must make
      // the merge path unreachable, so the guard cannot sit after it.
      const mergeCall = source.indexOf("mergeWorktree(");
      expect(mergeCall).toBeGreaterThan(-1);
      expect(guardCall).toBeLessThan(mergeCall);
      // The triage marker the log line must carry when !advanced.
      expect(source.includes("completion-state-lie")).toBe(true);
    }
  });
});
