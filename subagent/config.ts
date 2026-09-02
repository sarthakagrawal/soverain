/**
 * Shared DB configuration for cross-worktree access.
 *
 * When a worktree is provisioned, a `.subagent-config.json` is written
 * pointing back to the main repo's DB. This ensures hooks running in
 * the worktree read/write the same database as the orchestrator.
 */

import { type } from "arktype";
import { dirname, resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import {
  DEFAULT_DELEGATION_SETTINGS,
  DelegationSettingsInput,
  normalizeDelegationSettings,
  type DelegationSettings,
} from "./delegation";

// ─── Config schema ──────────────────────────────────────────────────────────

export const SubagentConfig = type({
  db_path: "string > 0",
  repo_root: "string > 0",
  "delegation?": DelegationSettingsInput,
});

export type SubagentConfig = typeof SubagentConfig.infer;

const CONFIG_FILENAME = ".subagent-config.json";

function readConfig(dir: string): SubagentConfig | null {
  const configPath = `${dir}/${CONFIG_FILENAME}`;
  if (!existsSync(configPath)) return null;
  try {
    const validated = SubagentConfig(JSON.parse(readFileSync(configPath, "utf-8")));
    if (validated instanceof type.errors) throw new Error(validated.summary);
    return validated;
  } catch (error) {
    throw new Error(`Invalid ${CONFIG_FILENAME} at ${configPath}: ${error instanceof Error ? error.message : error}`);
  }
}

function gitCommonRepoRoot(dir: string): string | null {
  const result = Bun.spawnSync(
    ["git", "-C", dir, "rev-parse", "--path-format=absolute", "--git-common-dir"],
  );
  if (result.exitCode !== 0) return null;
  const commonDirectory = new TextDecoder().decode(result.stdout).trim();
  return commonDirectory === "" ? null : dirname(commonDirectory);
}

// ─── Resolve DB path ────────────────────────────────────────────────────────

/**
 * Determines the correct SQLite DB path for the current working directory.
 *
 * 1. Look for `.subagent-config.json` in `cwd`
 * 2. If found and valid, return `config.db_path`
 * 3. Fallback: `"subagent_tasks.sqlite"` (backward compat)
 */
export function resolveDbPath(cwd?: string): string {
  const dir = cwd ?? process.cwd();
  return readConfig(dir)?.db_path ?? "subagent_tasks.sqlite";
}

export function resolveRepoRoot(cwd?: string): string {
  const dir = cwd ?? process.cwd();
  return gitCommonRepoRoot(dir) ?? readConfig(dir)?.repo_root ?? dir;
}

export function resolveAuthoritativeDbPath(cwd?: string): string {
  const root = resolveRepoRoot(cwd);
  return readConfig(root)?.db_path ?? resolve(root, "subagent_tasks.sqlite");
}

export function resolveDelegationSettings(cwd?: string): DelegationSettings {
  return normalizeDelegationSettings(readConfig(cwd ?? process.cwd())?.delegation);
}

/** The main checkout is authoritative; a child cannot widen its local copy. */
export function resolveAuthoritativeDelegationSettings(cwd?: string): DelegationSettings {
  const root = resolveRepoRoot(cwd);
  return normalizeDelegationSettings(readConfig(root)?.delegation ?? DEFAULT_DELEGATION_SETTINGS);
}

// ─── Write config ───────────────────────────────────────────────────────────

/**
 * Writes `.subagent-config.json` into a worktree directory,
 * pointing to the main repo's database.
 */
export async function writeConfig(
  worktreePath: string,
  repoRoot: string,
): Promise<void> {
  const dbPath = resolve(repoRoot, "subagent_tasks.sqlite");
  const delegation = normalizeDelegationSettings(readConfig(repoRoot)?.delegation);
  const config: SubagentConfig = {
    db_path: dbPath,
    repo_root: repoRoot,
    delegation,
  };

  await Bun.write(
    `${worktreePath}/${CONFIG_FILENAME}`,
    JSON.stringify(config, null, 2) + "\n",
  );
}
