#!/usr/bin/env bun
/**
 * `bun run dialectic/prompts/orchestrate.ts --soul <person> --run <run> --target <target-key> --track <track-file> [--role orchestrator|experimenter] [--stamp YYYY-MM-DD-HHMM]`
 *
 * {<Creates the souled orchestrator's worktree off the integration branch
 * (.worktrees/dd-orch-<soul> on dd/orch-<run>), pre-creates its write
 * directory with its record file so the grounding carries the grant, and
 * renders its prompt with its SOUL.rn inline and its track. The orchestrator
 * then owns its run from that worktree; the root orchestrator lands its branch
 * when the run's approval reads approve. ^decision ^why>}
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const argv = process.argv.slice(2);
function flag(name: string, fallback?: string): string {
  const i = argv.indexOf(name);
  if (i === -1 || argv[i + 1] === undefined) {
    if (fallback !== undefined) return fallback;
    process.stderr.write(`orchestrate: ${name} is required\n`);
    process.exit(2);
  }
  return argv[i + 1]!;
}
const soul = flag("--soul");
const run = flag("--run");
const target = flag("--target");
const track = flag("--track");
const role = flag("--role", "orchestrator");
const stamp = flag("--stamp", new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", ""));
const REPO = "/Users/atlantic-01/dev/soverain2";
const INTEGRATION = "build/dialectical-development";
const wt = `${REPO}/.worktrees/dd-orch-${soul}`;
const branch = `dd/orch-${run}`;
function git(args: string[], cwd = REPO) {
  const p = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: new TextDecoder().decode(p.stdout).trim(), err: new TextDecoder().decode(p.stderr).trim() };
}
const base = git(["rev-parse", "--short", INTEGRATION]).out;
if (!existsSync(wt)) {
  const add = git(["worktree", "add", "-q", wt, "-b", branch, INTEGRATION]);
  if (add.code !== 0) {
    process.stderr.write(`orchestrate: worktree add failed: ${add.err}\n`);
    process.exit(1);
  }
}
const recordDir = `${wt}/dialectic/orchestration/${run}`;
mkdirSync(recordDir, { recursive: true });
if (!existsSync(`${recordDir}/orchestration.rn`)) writeFileSync(`${recordDir}/orchestration.rn`, "#!renown/1.1\n", "utf8");
const render = Bun.spawnSync(
  ["bun", "run", "dialectic/prompts/render.ts", "--kind", "rag", "--target", target, "--agent", `orch-${soul}`, "--role", role, "--soul", soul, "--track", track, "--worktree", wt, "--branch", branch, "--base", base, "--stamp", stamp],
  { cwd: process.cwd(), stdout: "inherit", stderr: "inherit" },
);
if (render.exitCode !== 0) process.exit(1);
process.stdout.write(`${wt}\t${branch}\t${base}\n`);
