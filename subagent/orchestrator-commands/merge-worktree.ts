#!/usr/bin/env bun
/**
 * Orchestrator command: merge a completed worktree branch and clean up.
 *
 * Usage: bun subagent/orchestrator-commands/merge-worktree.ts \
 *          --worktree-path <path> --branch <branch> \
 *          [--target-branch main] [--delete-branch]
 *
 * Exit codes:
 *   0 = merged successfully
 *   1 = merge conflicts (requires manual resolution)
 *   2 = error
 */
import { mergeWorktree, cleanupWorktree, type WorktreeInfo } from "../worktree";

const args = process.argv;

function getArg(name: string): string | null {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] ?? null : null;
}

const worktreePath = getArg("worktree-path");
const branch = getArg("branch");
const targetBranch = getArg("target-branch") ?? "main";
const deleteBranch = args.includes("--delete-branch");

if (!worktreePath || !branch) {
  console.error(JSON.stringify({ error: "Missing --worktree-path or --branch" }));
  process.exit(2);
}

const repoRoot = new TextDecoder().decode(
  Bun.spawnSync(["git", "rev-parse", "--show-toplevel"]).stdout,
).trim();

const worktreeInfo: WorktreeInfo = {
  path: worktreePath,
  branch,
  repoRoot,
};

// Step 1: Merge
const mergeResult = mergeWorktree(worktreeInfo, targetBranch);

if (mergeResult.isErr()) {
  console.error(JSON.stringify({ error: mergeResult.error }));
  process.exit(2);
}

if (mergeResult.value.conflicts) {
  console.error(
    JSON.stringify({
      status: "conflicts",
      message: "Merge has conflicts that require manual resolution",
      output: mergeResult.value.output,
    }),
  );
  process.exit(1);
}

// Step 2: Cleanup worktree
const cleanupResult = cleanupWorktree(worktreeInfo, deleteBranch);

if (cleanupResult.isErr()) {
  // Merge succeeded but cleanup failed — not fatal
  console.log(
    JSON.stringify({
      status: "merged",
      cleanup_error: cleanupResult.error,
      branch,
      target: targetBranch,
    }),
  );
  process.exit(0);
}

console.log(
  JSON.stringify({
    status: "merged",
    branch,
    target: targetBranch,
    branch_deleted: deleteBranch,
    worktree_removed: true,
  }),
);
