#!/usr/bin/env bun
/**
 * Orchestrator command: spawn a Jules subagent in a worktree.
 *
 * Usage: bun subagent/orchestrator-commands/spawn-jules.ts \
 *          --task-id <id> --worktree-path <path> \
 *          [--claude-bin claude] [--model claude-sonnet-4-6]
 *
 * Renders the prompt from the task DB, spawns the claude CLI, returns the PID.
 */
import type { TaskId } from "../schema";
import { createDb } from "../db";
import { loadPromptContext, renderPrompt } from "../render-prompt";
import { spawnJules } from "../spawn-jules";

const args = process.argv;

function getArg(name: string): string | null {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] ?? null : null;
}

const taskId = getArg("task-id") as TaskId | null;
const worktreePath = getArg("worktree-path");
const claudeBin = getArg("claude-bin") ?? "claude";
const model = getArg("model");

if (!taskId || !worktreePath) {
  console.error(JSON.stringify({ error: "Missing --task-id or --worktree-path" }));
  process.exit(1);
}

const db = createDb();
const ctx = loadPromptContext(db, taskId, worktreePath);

if (!ctx) {
  console.error(JSON.stringify({ error: `Could not load task context for ${taskId}` }));
  process.exit(1);
}

const prompt = renderPrompt(ctx);

const extraArgs: string[] = [];
if (model) {
  extraArgs.push("--model", model);
}

const jules = spawnJules({
  prompt,
  cwd: worktreePath,
  claudeBin,
  extraArgs,
});

console.log(
  JSON.stringify({
    pid: jules.pid,
    task_id: taskId,
    worktree_path: worktreePath,
    claude_bin: claudeBin,
    model: model ?? "default",
  }),
);
