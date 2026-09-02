/**
 * Git worktree provisioning and management.
 *
 * Creates isolated worktrees for Jules subagents, configures hooks,
 * and handles merge/cleanup after task completion.
 */

import { ok, err, Result } from "neverthrow";
import { resolve, sep } from "node:path";

export interface WorktreeInfo {
  path: string;
  branch: string;
  repoRoot: string;
}

export interface MergeResult {
  merged: boolean;
  conflicts: boolean;
  output: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const GIT_ENV_KEPT = new Set(["GIT_EXEC_PATH"]);

/**
 * git exports absolute GIT_DIR/GIT_INDEX_FILE to hooks it runs, which outrank
 * `cwd` during repository discovery. Every call here passes an explicit repo
 * location via `cwd`, so an inherited GIT_DIR can only make it address the
 * wrong repository (concretely: this process runs from inside the pre-commit
 * hook while gating this very guard's own tests).
 */
function hermeticEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key.startsWith("GIT_") && !GIT_ENV_KEPT.has(key)) continue;
    env[key] = value;
  }
  return env;
}

function run(args: string[], cwd?: string): { exitCode: number; stdout: string; stderr: string } {
  const proc = Bun.spawnSync(args, { cwd, env: hermeticEnv() });
  return {
    exitCode: proc.exitCode,
    stdout: new TextDecoder().decode(proc.stdout).trim(),
    stderr: new TextDecoder().decode(proc.stderr).trim(),
  };
}

function getRepoRoot(): string {
  return run(["git", "rev-parse", "--show-toplevel"]).stdout;
}

/**
 * Resolve a task-supplied relative path against a worktree root, rejecting
 * anything that escapes it (absolute paths, `..` traversal).
 */
export function resolveInsideWorktree(
  worktreeRoot: string,
  relPath: string,
): Result<string, string> {
  const root = resolve(worktreeRoot);
  const resolved = resolve(root, relPath);
  if (resolved !== root && !resolved.startsWith(root + sep)) {
    return err(`Path escapes worktree: ${relPath}`);
  }
  return ok(resolved);
}

// ─── Provision ───────────────────────────────────────────────────────────────

export function provisionWorktree(
  taskId: string,
  baseBranch = "main",
  repoRootOverride?: string,
): Result<WorktreeInfo, string> {
  const repoRoot = repoRootOverride ?? getRepoRoot();
  const branchName = `task/${taskId}`;
  const worktreePath = `${repoRoot}/.worktrees/${taskId}`;

  // Create worktree with a new branch off baseBranch
  const result = run(
    ["git", "worktree", "add", "-b", branchName, worktreePath, baseBranch],
    repoRoot,
  );

  if (result.exitCode !== 0) {
    return err(`Failed to create worktree: ${result.stderr}`);
  }

  // Configure hooks path so the worktree uses our hooks
  const hooksConfig = run(
    ["git", "config", "core.hooksPath", `${repoRoot}/subagent/hooks`],
    worktreePath,
  );

  if (hooksConfig.exitCode !== 0) {
    return err(`Failed to configure hooks: ${hooksConfig.stderr}`);
  }

  return ok({ path: worktreePath, branch: branchName, repoRoot });
}

// ─── Verify ──────────────────────────────────────────────────────────────────

/**
 * Ground truth for "did the task branch actually move" — the DB's completion
 * status can lie when commit-msg rejects a commit after record-attempt (which
 * runs inside pre-commit) has already marked the subtask completed. Callers
 * must check this before trusting a completed status enough to merge.
 */
export function verifyBranchAdvanced(
  repoRoot: string,
  baseBranch: string,
  branch: string,
): { ahead: number; advanced: boolean } {
  const result = run(["git", "rev-list", "--count", `${baseBranch}..${branch}`], repoRoot);
  const ahead = parseInt(result.stdout, 10) || 0;
  return { ahead, advanced: ahead > 0 };
}

// ─── Merge ───────────────────────────────────────────────────────────────────

export function mergeWorktree(
  worktreeInfo: WorktreeInfo,
  targetBranch = "main",
): Result<MergeResult, string> {
  const { repoRoot, branch, path } = worktreeInfo;

  // Check that we're not already on the target branch
  const currentBranch = run(["git", "rev-parse", "--abbrev-ref", "HEAD"], repoRoot).stdout;
  if (currentBranch !== targetBranch) {
    const checkout = run(["git", "checkout", targetBranch], repoRoot);
    if (checkout.exitCode !== 0) {
      return err(`Failed to checkout ${targetBranch}: ${checkout.stderr}`);
    }
  }

  // Merge the task branch
  const merge = run(["git", "merge", "--no-ff", branch, "-m", `Merge ${branch} into ${targetBranch ?? "main"}`], repoRoot);

  if (merge.exitCode !== 0) {
    // Check if it's a conflict
    const status = run(["git", "status", "--porcelain"], repoRoot);
    const hasConflicts = status.stdout.includes("UU") || status.stdout.includes("AA");
    // Abort so the main worktree is never left mid-merge with conflict markers
    run(["git", "merge", "--abort"], repoRoot);
    if (hasConflicts) {
      return ok({ merged: false, conflicts: true, output: merge.stdout + "\n" + merge.stderr });
    }
    return err(`Merge failed: ${merge.stderr}`);
  }

  return ok({ merged: true, conflicts: false, output: merge.stdout });
}

export function mergeWorktreeInto(
  worktreeInfo: WorktreeInfo,
  targetWorktreePath: string,
): Result<MergeResult, string> {
  const dirty = run(["git", "status", "--porcelain", "--untracked-files=all"], targetWorktreePath);
  if (dirty.exitCode !== 0) return err(`Failed to inspect parent worktree: ${dirty.stderr}`);
  const harnessState = new Set([
    "?? .claude/settings.json",
    "?? .jules-stdout.log",
    "?? .jules-stderr.log",
  ]);
  const substantive = dirty.stdout.split("\n").filter((line) => line !== "" && !harnessState.has(line));
  if (substantive.length > 0) return err("Parent worktree is dirty; delegated work is preserved for triage");
  const targetBranch = run(["git", "rev-parse", "--abbrev-ref", "HEAD"], targetWorktreePath);
  if (targetBranch.exitCode !== 0) return err(`Failed to identify parent branch: ${targetBranch.stderr}`);
  if (targetBranch.stdout === "HEAD") return err("Parent worktree is detached; delegated work is preserved for triage");
  const merge = run(
    ["git", "merge", "--no-ff", worktreeInfo.branch, "-m", `Merge delegated ${worktreeInfo.branch} into ${targetBranch.stdout}`],
    targetWorktreePath,
  );
  if (merge.exitCode === 0) return ok({ merged: true, conflicts: false, output: merge.stdout });
  const status = run(["git", "status", "--porcelain"], targetWorktreePath);
  const conflicts = /^(UU|AA|DD|AU|UA|DU|UD) /m.test(status.stdout);
  run(["git", "merge", "--abort"], targetWorktreePath);
  if (conflicts) return ok({ merged: false, conflicts: true, output: `${merge.stdout}\n${merge.stderr}` });
  return err(`Delegated merge failed: ${merge.stderr}`);
}

// ─── Cleanup ─────────────────────────────────────────────────────────────────

export function cleanupWorktree(
  worktreeInfo: WorktreeInfo,
  deleteBranch = true,
): Result<void, string> {
  const { repoRoot, branch, path } = worktreeInfo;

  // Remove the worktree
  const remove = run(["git", "worktree", "remove", path, "--force"], repoRoot);
  if (remove.exitCode !== 0) {
    return err(`Failed to remove worktree: ${remove.stderr}`);
  }

  // Optionally delete the branch
  if (deleteBranch) {
    const del = run(["git", "branch", "-d", branch], repoRoot);
    if (del.exitCode !== 0) {
      // Try force delete if already merged
      run(["git", "branch", "-D", branch], repoRoot);
    }
  }

  return ok(undefined);
}

// ─── List ────────────────────────────────────────────────────────────────────

export function listWorktrees(): { path: string; branch: string; head: string }[] {
  const result = run(["git", "worktree", "list", "--porcelain"]);
  if (result.exitCode !== 0) return [];

  const worktrees: { path: string; branch: string; head: string }[] = [];
  let current: Record<string, string> = {};

  for (const line of result.stdout.split("\n")) {
    if (line === "") {
      if (current.path) worktrees.push({
        path: current.path,
        branch: current.branch ?? "",
        head: current.head ?? "",
      });
      current = {};
    } else if (line.startsWith("worktree ")) {
      current.path = line.slice("worktree ".length);
    } else if (line.startsWith("HEAD ")) {
      current.head = line.slice("HEAD ".length);
    } else if (line.startsWith("branch ")) {
      current.branch = line.slice("branch ".length).replace("refs/heads/", "");
    }
  }
  if (current.path) worktrees.push({
    path: current.path,
    branch: current.branch ?? "",
    head: current.head ?? "",
  });

  return worktrees;
}
