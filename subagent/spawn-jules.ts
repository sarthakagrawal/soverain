/**
 * Spawns a Jules subagent (claude CLI process) in a worktree.
 *
 * The spawned process runs autonomously — its commits are gated by
 * the pre-commit hook. The orchestrator monitors via watch-task.ts.
 */

import type { Subprocess } from "bun";

export interface SpawnOptions {
  /** Full prompt string for Jules */
  prompt: string;
  /** Working directory (the worktree path) */
  cwd: string;
  /** Path to claude CLI binary (default: "claude") */
  claudeBin?: string;
  /** Additional CLI flags for claude */
  extraArgs?: string[];
  /** Whether to allow dangerous permissions (--dangerously-skip-permissions) */
  allowDangerousPermissions?: boolean;
  /** Directory for stdout/stderr log files (default: cwd) */
  logDir?: string;
}

export interface SpawnedJules {
  /** The subprocess handle */
  process: Subprocess;
  /** Process ID */
  pid: number;
  /** The prompt that was sent */
  prompt: string;
  /** Working directory */
  cwd: string;
}

/**
 * Spawn a Jules subagent process.
 *
 * Uses the `claude` CLI in print mode with the rendered prompt.
 * The process runs in the worktree directory so all its git operations
 * (commits, file creation) happen in the isolated worktree.
 */
export function spawnJules(options: SpawnOptions): SpawnedJules {
  const {
    prompt,
    cwd,
    claudeBin = "claude",
    extraArgs = [],
    allowDangerousPermissions = true,
    logDir = cwd,
  } = options;

  const args: string[] = [claudeBin];

  // --print makes claude run non-interactively and exit when done
  args.push("--print");

  // Skip permission prompts so Jules can work autonomously
  if (allowDangerousPermissions) {
    args.push("--dangerously-skip-permissions");
  }

  // Add any extra args (e.g., --model, --max-turns)
  args.push(...extraArgs);

  // Pass prompt as the positional argument
  args.push(prompt);

  // Stream output to files: an undrained "pipe" blocks the child once the
  // OS pipe buffer fills, and the log files double as provenance.
  const proc = Bun.spawn(args, {
    cwd,
    stdout: Bun.file(`${logDir}/.jules-stdout.log`),
    stderr: Bun.file(`${logDir}/.jules-stderr.log`),
    // Own process group, so killJules can signal claude AND its children
    detached: true,
    env: {
      ...process.env,
      // Ensure Jules sees the correct repo root
      GIT_WORK_TREE: cwd,
    },
  });
  proc.unref();

  return {
    process: proc,
    pid: proc.pid,
    prompt,
    cwd,
  };
}

/**
 * Check if a Jules process is still running.
 */
export function isJulesAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Wait for a Jules process to exit on its own, without signaling it.
 *
 * Polls `isJulesAlive` every `pollMs` until the process is gone (resolves
 * true, immediately for an already-dead pid) or `graceMs` elapses with it
 * still alive (resolves false). Pure observation — no DB access, never
 * sends a signal. Callers decide what to do on false (e.g. kill).
 */
export async function waitForJulesExit(pid: number, graceMs: number, pollMs = 500): Promise<boolean> {
  const start = Date.now();
  while (isJulesAlive(pid)) {
    if (Date.now() - start >= graceMs) return false;
    await Bun.sleep(pollMs);
  }
  return true;
}

/**
 * Kill a Jules process gracefully, then forcefully if needed.
 *
 * Signals the process group (Jules is spawned detached, so its pid is the
 * group id) so child processes it spawned die too; falls back to the single
 * pid if group signaling fails.
 */
export async function killJules(pid: number, timeoutMs = 5000): Promise<boolean> {
  const signal = (sig: NodeJS.Signals): boolean => {
    try {
      process.kill(-pid, sig);
      return true;
    } catch {
      try {
        process.kill(pid, sig);
        return true;
      } catch {
        return false;
      }
    }
  };

  if (!signal("SIGTERM")) {
    return false; // Already dead
  }

  // Wait for graceful shutdown
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (!isJulesAlive(pid)) return true;
    await Bun.sleep(200);
  }

  // Force kill
  return signal("SIGKILL");
}
