#!/usr/bin/env bun
/**
 * One-time idempotent bootstrap for the subagent harness.
 *
 * Usage:
 *   bun subagent/orchestrator-commands/init.ts
 *
 * Steps:
 *   1. Verify git repo
 *   2. Set core.hooksPath to subagent/hooks
 *   3. chmod +x on all hook files
 *   4. Initialize subagent_tasks.sqlite
 *   5. Create adr/ dir if missing
 *   6. Create dependency-registry.json if missing
 *   7. Write .subagent-config.json at repo root
 *   8. Ensure .gitignore has sentinel entries
 *   9. Output JSON summary
 */

import { createDb } from "../db";
import { writeConfig } from "../config";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

function run(args: string[], cwd?: string): { exitCode: number; stdout: string; stderr: string } {
  const proc = Bun.spawnSync(args, { cwd });
  return {
    exitCode: proc.exitCode,
    stdout: new TextDecoder().decode(proc.stdout).trim(),
    stderr: new TextDecoder().decode(proc.stderr).trim(),
  };
}

const steps: string[] = [];

// ─── Step 1: Verify git repo ────────────────────────────────────────────────

const repoCheck = run(["git", "rev-parse", "--show-toplevel"]);
if (repoCheck.exitCode !== 0) {
  console.error(JSON.stringify({ error: "Not a git repository" }));
  process.exit(1);
}
const repoRoot = repoCheck.stdout;
steps.push("verified git repo");

// ─── Step 2: Set hooks path ────────────────────────────────────────────────

// Relative, not absolute: git resolves a relative core.hooksPath against the
// top-level of the working tree (verified at depth), so the same value works in
// every clone whatever its path, and in every linked worktree. An absolute path
// is silently wrong the moment the repo is moved, copied, or cloned elsewhere —
// and a hooksPath that points nowhere disables every gate without saying so.
const HOOKS_RELATIVE = "subagent/hooks";
const hooksDir = resolve(repoRoot, HOOKS_RELATIVE);
const hooksResult = run(["git", "config", "core.hooksPath", HOOKS_RELATIVE], repoRoot);
if (hooksResult.exitCode !== 0) {
  console.error(JSON.stringify({ error: `Failed to set hooksPath: ${hooksResult.stderr}` }));
  process.exit(1);
}
steps.push("set core.hooksPath");

// ─── Step 3: chmod +x on hook files ────────────────────────────────────────

const hookFiles = ["pre-commit", "commit-msg", "post-commit"];
for (const hook of hookFiles) {
  const hookPath = `${hooksDir}/${hook}`;
  if (existsSync(hookPath)) {
    run(["chmod", "+x", hookPath]);
  }
}
steps.push("chmod +x on hooks");

// ─── Step 4: Initialize database ────────────────────────────────────────────

const dbPath = resolve(repoRoot, "subagent_tasks.sqlite");
const db = createDb(dbPath);
db.close();
steps.push("initialized database");

// ─── Step 5: Create adr/ dir ───────────────────────────────────────────────

const adrDir = resolve(repoRoot, "adr");
if (!existsSync(adrDir)) {
  await Bun.$`mkdir -p ${adrDir}`;
  steps.push("created adr/ directory");
} else {
  steps.push("adr/ directory exists");
}

// ─── Step 6: Create dependency-registry.json ────────────────────────────────

const depRegistryPath = resolve(repoRoot, "dependency-registry.json");
if (!existsSync(depRegistryPath)) {
  await Bun.write(
    depRegistryPath,
    JSON.stringify({ capabilities: {} }, null, 2) + "\n",
  );
  steps.push("created dependency-registry.json");
} else {
  steps.push("dependency-registry.json exists");
}

// ─── Step 7: Write config at repo root ──────────────────────────────────────

await writeConfig(repoRoot, repoRoot);
steps.push("wrote .subagent-config.json");

// ─── Step 8: Ensure .gitignore entries ──────────────────────────────────────

const gitignorePath = resolve(repoRoot, ".gitignore");
const requiredEntries = [
  "subagent_tasks.sqlite",
  ".worktrees/",
  ".task-id",
  ".task-failed",
  ".task-report.json",
  ".subagent-config.json",
  ".test-cache.sqlite",
];

let gitignoreContent = "";
if (existsSync(gitignorePath)) {
  gitignoreContent = await Bun.file(gitignorePath).text();
}

const missing = requiredEntries.filter((entry) => !gitignoreContent.includes(entry));
if (missing.length > 0) {
  const additions = "\n# Subagent harness (auto-added by init)\n" + missing.join("\n") + "\n";
  await Bun.write(gitignorePath, gitignoreContent + additions);
  steps.push(`added ${missing.length} .gitignore entries`);
} else {
  steps.push(".gitignore entries present");
}

// ─── Step 9: Output summary ────────────────────────────────────────────────

console.log(JSON.stringify({
  success: true,
  repo_root: repoRoot,
  hooks_path: hooksDir,
  db_path: dbPath,
  steps,
}, null, 2));
