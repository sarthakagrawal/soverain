/**
 * Shared DB configuration for cross-worktree access.
 *
 * When a worktree is provisioned, a `.subagent-config.json` is written
 * pointing back to the main repo's DB. This ensures hooks running in
 * the worktree read/write the same database as the orchestrator.
 */

import { type } from "arktype";
import { resolve } from "node:path";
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

export function resolveDelegationSettings(cwd?: string): DelegationSettings {
  const dir = cwd ?? process.cwd();
  const configPath = `${dir}/${CONFIG_FILENAME}`;
  if (!existsSync(configPath)) return DEFAULT_DELEGATION_SETTINGS;

  try {
    const raw = JSON.parse(readFileSync(configPath, "utf-8"));
    const validated = SubagentConfig(raw);
    if (validated instanceof type.errors) throw new Error(validated.summary);
    return normalizeDelegationSettings(validated.delegation);
  } catch (error) {
    throw new Error(`Invalid ${CONFIG_FILENAME} at ${configPath}: ${error instanceof Error ? error.message : error}`);
  }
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
  const configPath = `${dir}/${CONFIG_FILENAME}`;

  if (!existsSync(configPath)) {
    return "subagent_tasks.sqlite";
  }

  // A present-but-broken config must not silently fall back: hooks in a
  // worktree would then write attempts to a stray DB the orchestrator
  // never reads.
  try {
    const raw = JSON.parse(readFileSync(configPath, "utf-8"));
    const validated = SubagentConfig(raw);

    if (validated instanceof type.errors) {
      throw new Error(validated.summary);
    }

    return validated.db_path;
  } catch (e) {
    throw new Error(`Invalid ${CONFIG_FILENAME} at ${configPath}: ${e instanceof Error ? e.message : e}`);
  }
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
  let delegation: DelegationSettings = DEFAULT_DELEGATION_SETTINGS;
  const authorityConfigPath = `${repoRoot}/${CONFIG_FILENAME}`;
  if (existsSync(authorityConfigPath)) {
    delegation = resolveDelegationSettings(repoRoot);
  }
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
