#!/usr/bin/env bun
/**
 * Orchestrator command: provision an isolated git worktree for a Jules subagent.
 *
 * Usage: bun subagent/orchestrator-commands/provision-worktree.ts \
 *          --task-id <id> [--base-branch main]
 *
 * Creates a worktree at .worktrees/<task-id>, configures hooks, writes .task-id.
 */
import { provisionWorktree } from "../worktree";

const args = process.argv;
const taskId = args.includes("--task-id")
  ? args[args.indexOf("--task-id") + 1]
  : null;
const baseBranch = args.includes("--base-branch")
  ? args[args.indexOf("--base-branch") + 1]
  : "main";

if (!taskId) {
  console.error(JSON.stringify({ error: "Missing --task-id" }));
  process.exit(1);
}

const result = provisionWorktree(taskId, baseBranch);

if (result.isErr()) {
  console.error(JSON.stringify({ error: result.error }));
  process.exit(1);
}

const info = result.value;

// Write .task-id into the worktree
await Bun.write(`${info.path}/.task-id`, taskId);

console.log(
  JSON.stringify({
    worktree_path: info.path,
    branch: info.branch,
    task_id: taskId,
    hooks_configured: true,
  }),
);
