import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { loadProtectedManifest, isProtectedPath } from "../src/protected.ts";
import { slug, stableJson } from "../src/util.ts";
import type { AdapterJob, DarksightParityState, ParityDebt } from "./model.ts";
import { parityStatePath } from "./reconcile.ts";

const RETRY_AT_MS = [0, 60 * 60 * 1000, 6 * 60 * 60 * 1000, 18 * 60 * 60 * 1000] as const;
const ALLOWED_PATHS = ["products/darksight/src/adapters/", "products/darksight/web/", "products/darksight/test/"] as const;
const FORBIDDEN_PATHS = ["products/renown-vscode/", "packages/", "specs/", "conformance/", "fleet/config/", "fleet/src/model.ts"] as const;

function git(root: string, args: readonly string[]) {
  return spawnSync("git", ["-C", root, ...args], { encoding: "utf8", timeout: 10 * 60_000 });
}

function eligible(debt: ParityDebt, now: string): boolean {
  if (debt.reason !== "presentation-missing" || debt.capabilityId === null || debt.attempts >= RETRY_AT_MS.length) return false;
  return Date.parse(now) >= Date.parse(debt.detectedAt) + (RETRY_AT_MS[debt.attempts] ?? Number.POSITIVE_INFINITY);
}

function jobPrompt(job: AdapterJob): string {
  return [
    `# Darksight parity repair: ${job.capabilityId}`,
    "",
    "Implement a Darksight-native presentation adapter and focused tests for this already-shared Renown capability.",
    "Do not change Renown semantics, shared packages, public contracts, manifests, generators, conformance files, Fleet authority, or protected files.",
    "The generic Darksight presentation must continue to work if the native adapter fails.",
    "",
    `Renown baseline: ${job.baseline.renownVersion} (${job.baseline.renownSourceDigest})`,
    `Due: ${job.dueAt}`,
    `Allowed path prefixes: ${job.allowedPaths.join(", ")}`,
    `Forbidden path prefixes: ${job.forbiddenPaths.join(", ")}`,
    "",
    "Acceptance commands:",
    ...job.acceptanceCommands.map((command) => `- ${command.join(" ")}`),
    "",
  ].join("\n");
}

export function createRepairJobs(root: string, state: DarksightParityState, now = new Date().toISOString()): readonly AdapterJob[] {
  const directory = join(root, "fleet/.local/darksight-jobs");
  mkdirSync(directory, { recursive: true });
  const jobs: AdapterJob[] = [];
  for (const debt of state.debts.filter((item) => eligible(item, now))) {
    const capabilityId = debt.capabilityId as string;
    const id = `${slug(capabilityId)}-${state.baseline.renownSourceDigest.slice(0, 12)}-a${String(debt.attempts + 1)}`;
    const promptFile = join(directory, `${id}.md`);
    const job: AdapterJob = {
      schemaVersion: 1,
      id,
      capabilityId,
      baseline: state.baseline,
      createdAt: now,
      dueAt: debt.dueAt,
      allowedPaths: ALLOWED_PATHS,
      forbiddenPaths: FORBIDDEN_PATHS,
      acceptanceCommands: [
        ["bun", "test", "products/renown-vscode/test", "packages/renown-lsp/test"],
        ["bun", "test", "products/darksight/test", "fleet/test/darksight.test.ts"],
        ["bun", "test", "products/darksight/test/web-workspace.test.ts"],
        ["bun", "test", "products/darksight/test/browser-story.test.ts"],
        ["bunx", "tsc", "-p", "products/darksight/tsconfig.json", "--pretty", "false"],
        ["bunx", "tsc", "-p", "fleet/tsconfig.json", "--pretty", "false"],
        ["bun", "fleet/src/cli.ts", "darksight", "inventory"],
        ["bun", "products/darksight/scripts/build-service.ts", "--target", "bun-darwin-arm64", "--target-triple", "aarch64-apple-darwin"],
        ["bun", "products/darksight/scripts/build-service.ts", "--target", "bun-darwin-x64", "--target-triple", "x86_64-apple-darwin"],
        ["cargo", "check", "--manifest-path", "products/darksight/src-tauri/Cargo.toml"],
      ],
      promptFile,
    };
    writeFileSync(promptFile, jobPrompt(job), { encoding: "utf8", mode: 0o600 });
    writeFileSync(join(directory, `${id}.json`), stableJson(job), { encoding: "utf8", mode: 0o600 });
    jobs.push(job);
  }
  return jobs;
}

function changedPaths(worktree: string): readonly string[] {
  const result = git(worktree, ["status", "--porcelain=v1", "--untracked-files=all"]);
  if (result.status !== 0) throw new Error(`Could not inspect repair diff: ${result.stderr.trim()}`);
  return result.stdout.split(/\r?\n/).filter(Boolean).map((line) => line.slice(3).trim()).map((path) => path.includes(" -> ") ? path.split(" -> ").at(-1) as string : path).sort();
}

export function isRepairPathAllowed(path: string, root: string): boolean {
  const manifest = loadProtectedManifest(root);
  return ALLOWED_PATHS.some((prefix) => path.startsWith(prefix)) && !FORBIDDEN_PATHS.some((prefix) => path.startsWith(prefix)) && !isProtectedPath(path, manifest);
}

function runAcceptance(worktree: string, commands: AdapterJob["acceptanceCommands"]): void {
  for (const [command, ...args] of commands) {
    const result = spawnSync(command, args, { cwd: worktree, encoding: "utf8", timeout: 20 * 60_000 });
    if (result.status !== 0) throw new Error(`Repair acceptance failed: ${command} ${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
  }
}

function runnerCommand(): readonly [string, ...string[]] {
  const source = process.env.DARKSIGHT_AI_RUNNER;
  if (source === undefined) throw new Error("DARKSIGHT_AI_RUNNER must be a JSON argv array naming the configured AI worker");
  const parsed: unknown = JSON.parse(source);
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.some((item) => typeof item !== "string" || item.length === 0)) throw new Error("DARKSIGHT_AI_RUNNER must be a non-empty JSON array of strings");
  return parsed as [string, ...string[]];
}

export function executeRepair(root: string, job: AdapterJob): { readonly branch: string; readonly commit: string; readonly changedPaths: readonly string[] } {
  if (process.env.DARKSIGHT_FLEET_AUTHORITY !== "1") throw new Error("Repair execution is allowed only in a dedicated checkout with DARKSIGHT_FLEET_AUTHORITY=1");
  const clean = git(root, ["status", "--porcelain=v1"]);
  if (clean.status !== 0 || clean.stdout.trim().length > 0) throw new Error("The Fleet authority checkout must be clean before autonomous repair");
  const base = git(root, ["rev-parse", "HEAD"]).stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(base)) throw new Error("Could not resolve the Fleet authority base commit");
  const branch = `codex/darksight-parity-${slug(job.capabilityId)}-${Date.parse(job.createdAt).toString(36)}`;
  const worktreeRoot = resolve(root, ".worktrees");
  mkdirSync(worktreeRoot, { recursive: true });
  const worktree = mkdtempSync(join(worktreeRoot, "darksight-"));
  const added = git(root, ["worktree", "add", "-b", branch, worktree, "HEAD"]);
  if (added.status !== 0) throw new Error(`Could not create repair worktree: ${added.stderr.trim()}`);
  try {
    const [runner, ...runnerArgs] = runnerCommand();
    const run = spawnSync(runner, [...runnerArgs, "--worktree", worktree, "--prompt-file", job.promptFile], { cwd: root, encoding: "utf8", timeout: 60 * 60_000 });
    if (run.status !== 0) throw new Error(`AI repair worker failed (${String(run.status)}):\n${run.stdout}\n${run.stderr}`);
    const paths = changedPaths(worktree);
    if (paths.length === 0) throw new Error("AI repair worker produced no changes");
    const rejected = paths.filter((path) => !isRepairPathAllowed(path, root));
    if (rejected.length > 0) throw new Error(`AI repair touched forbidden or protected paths: ${rejected.join(", ")}`);
    runAcceptance(worktree, job.acceptanceCommands);
    const staged = git(worktree, ["add", "--", ...paths]);
    if (staged.status !== 0) throw new Error(`Could not stage repair: ${staged.stderr.trim()}`);
    const committed = git(worktree, ["commit", "-m", `fix(darksight): restore ${job.capabilityId} parity`]);
    if (committed.status !== 0) throw new Error(`Could not commit repair: ${committed.stderr.trim()}`);
    const commit = git(worktree, ["rev-parse", "HEAD"]).stdout.trim();
    const fleetGate = spawnSync("bun", ["fleet/src/cli.ts", "gate", "--base", base, "--candidate", worktree, "--full", "--submitter", "agent"], {
      cwd: worktree,
      encoding: "utf8",
      timeout: 30 * 60_000,
    });
    if (fleetGate.status !== 0) throw new Error(`Fleet rejected the autonomous repair:\n${fleetGate.stdout}\n${fleetGate.stderr}`);
    const merged = git(root, ["merge", "--ff-only", commit]);
    if (merged.status !== 0) throw new Error(`Could not fast-forward Fleet authority: ${merged.stderr.trim()}`);
    return { branch, commit, changedPaths: paths };
  } finally {
    git(root, ["worktree", "remove", "--force", worktree]);
  }
}

export function recordRepairAttempts(root: string, state: DarksightParityState, jobs: readonly AdapterJob[], now: string): DarksightParityState {
  const attempted = new Set(jobs.map((job) => job.capabilityId));
  const next: DarksightParityState = {
    ...state,
    reconciledAt: now,
    state: jobs.length === 0 ? state.state : "repairing",
    debts: state.debts.map((debt) => attempted.has(debt.capabilityId ?? "") ? { ...debt, state: "repairing", attempts: debt.attempts + 1, lastAttemptAt: now } : debt),
  };
  writeFileSync(parityStatePath(root), stableJson(next), { encoding: "utf8", mode: 0o600 });
  return next;
}

export function readJob(path: string): AdapterJob {
  return JSON.parse(readFileSync(path, "utf8")) as AdapterJob;
}
