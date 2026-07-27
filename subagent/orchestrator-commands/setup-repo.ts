#!/usr/bin/env bun
/**
 * Sets up the subagent harness in a target repository.
 *
 * Usage:
 *   bun /path/to/principality/subagent/orchestrator-commands/setup-repo.ts [--target /path/to/repo]
 *
 * If --target is omitted, uses the current working directory.
 *
 * Steps:
 *   1. Copies subagent/ directory to target repo
 *   2. Ensures arktype + neverthrow are installed
 *   3. Runs init.ts to bootstrap hooks, DB, etc.
 */

import { resolve, dirname } from "node:path";
import { existsSync } from "node:fs";

const harnessRoot = resolve(dirname(import.meta.dir), "..");
const args = process.argv;
const targetIdx = args.indexOf("--target");
const targetRepo = targetIdx !== -1 ? resolve(args[targetIdx + 1]!) : process.cwd();

function log(msg: string) {
  console.error(`[setup] ${msg}`);
}

// ─── Verify target is a git repo ────────────────────────────────────────────

const gitCheck = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { cwd: targetRepo });
if (gitCheck.exitCode !== 0) {
  log(`ERROR: ${targetRepo} is not a git repository`);
  process.exit(1);
}
const resolvedTarget = new TextDecoder().decode(gitCheck.stdout).trim();
log(`target repo: ${resolvedTarget}`);

// ─── Don't copy into self ───────────────────────────────────────────────────

if (resolve(resolvedTarget) === resolve(harnessRoot)) {
  log("Target is the harness repo itself. Just run init.ts instead.");
  process.exit(1);
}

// ─── Copy subagent/ directory ───────────────────────────────────────────────

const sourceDir = resolve(harnessRoot, "subagent");
const destDir = resolve(resolvedTarget, "subagent");

log(`copying ${sourceDir} → ${destDir}`);

// Use rsync for efficient copy, excluding test files and node_modules
const rsync = Bun.spawnSync([
  "rsync", "-a",
  "--exclude", "*.test.ts",
  "--exclude", "node_modules",
  `${sourceDir}/`,
  `${destDir}/`,
]);

if (rsync.exitCode !== 0) {
  // Fallback to cp if rsync isn't available
  const cp = Bun.spawnSync(["cp", "-R", sourceDir, resolvedTarget]);
  if (cp.exitCode !== 0) {
    log("ERROR: Failed to copy subagent directory");
    process.exit(1);
  }
}
log("copied subagent/ directory");

// ─── Copy adr/ if it exists and target doesn't have one ─────────────────────

const sourceAdr = resolve(harnessRoot, "adr");
const destAdr = resolve(resolvedTarget, "adr");
if (existsSync(sourceAdr) && !existsSync(destAdr)) {
  Bun.spawnSync(["cp", "-R", sourceAdr, resolvedTarget]);
  log("copied adr/ directory");
}

// ─── Ensure dependencies are installed ──────────────────────────────────────

const targetPkgPath = resolve(resolvedTarget, "package.json");
let needsInstall = false;

if (!existsSync(targetPkgPath)) {
  // Create a minimal package.json
  await Bun.write(targetPkgPath, JSON.stringify({
    name: resolve(resolvedTarget).split("/").pop(),
    private: true,
    dependencies: {
      arktype: "^2.2.0",
      neverthrow: "^8.2.0",
    },
    devDependencies: {
      "@types/bun": "latest",
    },
    peerDependencies: {
      typescript: "^5",
    },
  }, null, 2) + "\n");
  needsInstall = true;
  log("created package.json");
} else {
  // Check if deps exist
  const pkg = JSON.parse(await Bun.file(targetPkgPath).text());
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  if (!deps.arktype || !deps.neverthrow) {
    log("installing arktype + neverthrow...");
    Bun.spawnSync(["bun", "add", "arktype", "neverthrow"], { cwd: resolvedTarget });
    Bun.spawnSync(["bun", "add", "-d", "@types/bun"], { cwd: resolvedTarget });
    log("installed dependencies");
  }
}

if (needsInstall) {
  log("running bun install...");
  Bun.spawnSync(["bun", "install"], { cwd: resolvedTarget });
  log("installed dependencies");
}

// ─── Ensure tsconfig.json exists ────────────────────────────────────────────

const tsconfigPath = resolve(resolvedTarget, "tsconfig.json");
if (!existsSync(tsconfigPath)) {
  const sourceTsconfig = resolve(harnessRoot, "tsconfig.json");
  if (existsSync(sourceTsconfig)) {
    Bun.spawnSync(["cp", sourceTsconfig, tsconfigPath]);
    log("copied tsconfig.json");
  }
}

// ─── Run init.ts in the target repo ─────────────────────────────────────────

log("running init...");
const init = Bun.spawnSync(
  ["bun", resolve(destDir, "orchestrator-commands/init.ts")],
  { cwd: resolvedTarget },
);

if (init.exitCode !== 0) {
  log(`init failed: ${new TextDecoder().decode(init.stderr)}`);
  process.exit(1);
}

const initOutput = JSON.parse(new TextDecoder().decode(init.stdout));
log("init complete");

// ─── Summary ────────────────────────────────────────────────────────────────

console.log(JSON.stringify({
  success: true,
  target: resolvedTarget,
  subagent_dir: destDir,
  init: initOutput,
}, null, 2));
