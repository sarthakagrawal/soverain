/**
 * Repo-wide `bun test` preload: make every suite hermetic with respect to git.
 *
 * Standing rule (DEVELOPMENT_PLAN.md; m4-interfaces §9.1): tests never run git
 * against the development repo — scratch repos in temp dirs only. Library code
 * already honours this (writ's `systemGitRunner` passes a minimal `PATH`/`HOME`
 * environment, m4 §1 pin 2), but a suite that shells out to git *directly*
 * inherits whatever the runner's environment happens to hold.
 *
 * That is not hypothetical here. Tests run from the pre-commit hook inside a
 * linked worktree, and git exports absolute `GIT_DIR` and `GIT_INDEX_FILE` to
 * its hooks. Those outrank `cwd` during repository discovery, so a plain
 * `spawnSync("git", …, { cwd: scratchRepo })` silently addresses the
 * development repo instead — reading its HEAD, failing to find scratch objects,
 * and standing one `git add` away from writing to it.
 *
 * Mutating `process.env` cannot fix this: Bun snapshots the real environment at
 * startup, so neither `delete process.env.GIT_DIR` nor reassigning
 * `process.env` reaches a spawned child. The environment has to be passed
 * explicitly, so the spawn seam is wrapped instead — a child that was going to
 * inherit the ambient environment inherits the sanitized one. Callers that pass
 * their own `env` are left completely alone.
 *
 * Only `GIT_EXEC_PATH` survives the filter: it locates git's own helper
 * programs rather than naming a repository. Everything location- or
 * identity-relevant must be passed explicitly — as a `cwd`, or as a `-c` flag
 * on the invocation.
 */
import { createRequire } from "node:module";

const KEPT = new Set(["GIT_EXEC_PATH"]);

const hermeticEnv: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (value === undefined) continue;
  if (key.startsWith("GIT_") && !KEPT.has(key)) continue;
  hermeticEnv[key] = value;
}

/**
 * `spawn`/`spawnSync` take `(command[, args][, options])`, so the options
 * object is the trailing argument when it is present at all.
 */
function withHermeticEnv(args: readonly unknown[]): unknown[] {
  const applied = [...args];
  const last = applied.length > 1 ? applied[applied.length - 1] : undefined;
  if (typeof last === "object" && last !== null && !Array.isArray(last)) {
    const options = last as Record<string, unknown>;
    if (options["env"] === undefined) {
      applied[applied.length - 1] = { ...options, env: hermeticEnv };
    }
    return applied;
  }
  applied.push({ env: hermeticEnv });
  return applied;
}

type Spawner = (...args: unknown[]) => unknown;

const childProcess = createRequire(import.meta.url)("node:child_process") as Record<string, Spawner>;

for (const name of ["spawn", "spawnSync"] as const) {
  const original = childProcess[name];
  if (typeof original !== "function") continue;
  childProcess[name] = function hermetic(this: unknown, ...args: unknown[]): unknown {
    return original.apply(this, withHermeticEnv(args));
  };
}
