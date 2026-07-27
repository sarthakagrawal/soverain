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

function run(args: string[], cwd?: string): { exitCode: number; stdout: string; stderr: string } {
  const proc = Bun.spawnSync(args, { cwd });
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
