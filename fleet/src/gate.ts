import { lstatSync, readFileSync, realpathSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import type { FleetSnapshot } from "./model.ts";
import { checkProtectedSurface } from "./protected.ts";
import { REPO_ROOT, normalizePath, readBoundedText } from "./util.ts";

export interface GateStep {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface GateResult {
  readonly ok: boolean;
  readonly steps: readonly GateStep[];
}

const SCAN_SKIP = new Set([".git", "node_modules", "dist", "build", "out-tsc", ".next", "coverage", ".worktrees", "fleet/.local", "fleet/test", "fleet/fixtures"]);

function run(root: string, command: string, args: readonly string[], timeout = 600_000): GateStep {
  const result = spawnSync(command, [...args], { cwd: root, encoding: "utf8", timeout });
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim();
  return {
    name: `${command} ${args.join(" ")}`,
    ok: result.status === 0,
    detail: output.slice(-4_000) || `exit ${result.status ?? "unknown"}`,
  };
}

function git(root: string, args: readonly string[]) {
  return spawnSync("git", ["-C", root, ...args], { encoding: "utf8", timeout: 60_000 });
}

export function cleanTreeStep(root: string): GateStep {
  const result = git(root, ["status", "--porcelain=v1", "--untracked-files=all"]);
  if (result.status !== 0) return { name: "clean-authority", ok: false, detail: (result.stderr || result.stdout).trim() };
  const dirty = result.stdout.trim();
  return {
    name: "clean-authority",
    ok: dirty === "",
    detail: dirty === "" ? "Candidate tree is clean." : `Candidate tree contains staged, unstaged, or untracked paths:\n${dirty.slice(0, 4_000)}`,
  };
}

export function authorityIdentityStep(root: string, registeredRoot: string | undefined): GateStep {
  let actual: string;
  try {
    actual = realpathSync(root);
  } catch (error) {
    return { name: "authority-identity", ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
  if (!registeredRoot) {
    return { name: "authority-identity", ok: true, detail: `Static candidate check at ${actual}; no active authority requested.` };
  }
  let expected: string;
  try {
    expected = realpathSync(registeredRoot);
  } catch (error) {
    return { name: "authority-identity", ok: false, detail: `Registered authority cannot be resolved: ${error instanceof Error ? error.message : String(error)}` };
  }
  return { name: "authority-identity", ok: actual === expected, detail: actual === expected ? actual : `candidate ${actual} is not registered authority ${expected}` };
}

function forbiddenImportsStep(root: string): GateStep {
  const findings: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const relativePath = normalizePath(relative(root, path));
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (SCAN_SKIP.has(entry.name) || SCAN_SKIP.has(relativePath)) continue;
        walk(path);
        continue;
      }
      if (!entry.isFile() || !/\.(?:ts|tsx|js|mjs|cjs|json)$/.test(entry.name)) continue;
      const text = readBoundedText(path);
      if (text === null) continue;
      const productImport = text.match(/(?:from\s+|import\s*\(|require\s*\()["'][^"']*products\/[^"']*\/src\//);
      const packageSourceImport = text.match(/(?:from\s+|import\s*\(|require\s*\()["'][^"']*packages\/[^"']*\/src\//);
      if (productImport) findings.push(`${relativePath}: product-source import`);
      if (packageSourceImport) findings.push(`${relativePath}: package-source deep import`);
    }
  };
  walk(root);
  return {
    name: "public-package-boundaries",
    ok: findings.length === 0,
    detail: findings.length === 0 ? "No product-source or package-source deep imports detected." : findings.slice(0, 100).join("\n"),
  };
}

export function fleetComplianceStep(snapshot: FleetSnapshot): GateStep {
  const governed = snapshot.projects.filter((project) =>
    project.id === "soverain2" || ["linked", "integrated", "operational"].includes(project.usageLevel)
  );
  const violations = governed.flatMap((project) => project.violations.map((violation) => `${project.id}: ${violation}`));
  return {
    name: "fleet-single-authority-compliance",
    ok: violations.length === 0,
    detail: violations.length === 0
      ? "No authority or registered active-consumer violations. Legacy evidence repositories remain ineligible providers."
      : violations.slice(0, 200).join("\n"),
  };
}

function untrackedTypeBearingStep(root: string): GateStep {
  const result = git(root, ["ls-files", "--others", "--exclude-standard"]);
  if (result.status !== 0) return { name: "untracked-type-bearing-files", ok: false, detail: (result.stderr || result.stdout).trim() };
  const candidates = result.stdout
    .split(/\r?\n/)
    .filter((path) => path && !path.startsWith("fleet/type-change-proposals/"))
    .filter((path) => /(?:types?|schema|contract|canonical|error|golden)/i.test(path));
  return {
    name: "untracked-type-bearing-files",
    ok: candidates.length === 0,
    detail: candidates.length === 0 ? "No untracked type-bearing paths." : candidates.join("\n"),
  };
}

export function gateCandidate(options: {
  readonly root?: string;
  readonly base: string;
  readonly submitter: "agent" | "human";
  readonly snapshot: FleetSnapshot;
  readonly registeredAuthorityRoot?: string;
  readonly runFullSuite?: boolean;
  readonly requireRatification?: boolean;
}): GateResult {
  const root = realpathSync(resolve(options.root ?? REPO_ROOT));
  const steps: GateStep[] = [];
  steps.push(authorityIdentityStep(root, options.registeredAuthorityRoot));
  steps.push(cleanTreeStep(root));
  steps.push(untrackedTypeBearingStep(root));
  const protectedCheck = checkProtectedSurface({
    root,
    base: options.base,
    submitter: options.submitter,
    ...(options.requireRatification === undefined ? {} : { requireRatification: options.requireRatification }),
  });
  steps.push({
    name: "protected-surface",
    ok: protectedCheck.ok,
    detail: protectedCheck.ok
      ? `Protected manifest ${protectedCheck.manifestDigest}; ${protectedCheck.protectedFiles.length} protected changed paths.`
      : protectedCheck.errors.join("\n"),
  });
  steps.push(forbiddenImportsStep(root));
  steps.push(fleetComplianceStep(options.snapshot));
  if (options.runFullSuite ?? true) {
    steps.push(run(root, "bun", ["test", "--max-concurrency", "1", "--timeout", "120000"]));
    steps.push(run(root, "bunx", ["tsc", "-b", "--force"]));
    steps.push(run(root, "bun", ["test", "conformance/build-health.test.ts"]));
  }
  return { ok: steps.every((step) => step.ok), steps };
}

export function formatGateResult(result: GateResult): string {
  return result.steps.map((step) => `${step.ok ? "PASS" : "FAIL"} ${step.name}\n${step.detail}`).join("\n\n");
}
