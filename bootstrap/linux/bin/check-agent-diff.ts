#!/usr/bin/env bun

import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const candidatePrefix = "/var/lib/soverain-build/candidates/";
const jobPrefix = "/var/lib/soverain-build/jobs/";
const jobId = process.argv[2] ?? "";

if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(jobId)) {
  throw new Error("expected one validated job identifier");
}

const candidate = `${candidatePrefix}${jobId}`;
const jobRoot = `${jobPrefix}${jobId}`;
const request = JSON.parse(readFileSync(join(jobRoot, "request.json"), "utf8")) as {
  candidateBaselineCommit?: string;
  protectedChange?: { changeId?: string; manifestDigest?: string };
};
if (!/^[0-9a-f]{40,64}$/.test(request.candidateBaselineCommit ?? "")) {
  throw new Error("request has no valid candidate baseline commit");
}
const baseline = request.candidateBaselineCommit as string;

function git(args: string[]): string {
  const result = spawnSync("git", ["-C", candidate, ...args], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout;
}

function globRegex(glob: string): RegExp {
  let pattern = "^";
  for (let index = 0; index < glob.length; index += 1) {
    const character = glob[index] ?? "";
    if (character === "*" && glob[index + 1] === "*") {
      pattern += ".*";
      index += 1;
    } else if (character === "*") {
      pattern += "[^/]*";
    } else if (character === "?") {
      pattern += "[^/]";
    } else {
      pattern += character.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
    }
  }
  return new RegExp(`${pattern}$`);
}

const manifestText = git(["show", `${baseline}:fleet/config/protected-surface.manifest.json`]);
const manifest = JSON.parse(manifestText) as { protectedGlobs?: unknown; governancePaths?: unknown; governanceGlobs?: unknown };
if (!Array.isArray(manifest.protectedGlobs) || !manifest.protectedGlobs.every((value) => typeof value === "string")) {
  throw new Error("baseline protected-surface manifest is invalid");
}
if (!Array.isArray(manifest.governancePaths) || !manifest.governancePaths.every((value) => typeof value === "string")) {
  throw new Error("baseline protected-surface governance paths are invalid");
}
if (!Array.isArray(manifest.governanceGlobs) || !manifest.governanceGlobs.every((value) => typeof value === "string")) {
  throw new Error("baseline protected-surface governance globs are invalid");
}

const intrinsicProtected = [
  "AGENTS.md",
  ".codex/**",
  ".github/workflows/**",
  ".gitattributes",
  ".gitignore",
  "bun.lock",
  "package.json",
  "tsconfig.json",
  "tsconfig.base.json",
  "bootstrap-linux.sh",
  "bootstrap/**",
  "fleet/config/**",
  "fleet/src/gate.ts",
  "fleet/src/protected.ts",
  "fleet/src/promotion.ts",
  "fleet/src/linux-promotion-entry.ts",
];
const protectedPatterns = [...intrinsicProtected, ...manifest.protectedGlobs];
const protectedRegexes = protectedPatterns.map(globRegex);
const isProtected = (path: string) => protectedRegexes.some((regex) => regex.test(path));

const changed = new Set<string>();
for (const line of git(["diff", "--name-only", "--diff-filter=ACDMRTUXB", baseline, "--"]).split(/\r?\n/)) {
  if (line.trim()) changed.add(line.trim());
}
for (const line of git(["ls-files", "--others", "--exclude-standard"]).split(/\r?\n/)) {
  if (line.trim()) changed.add(line.trim());
}
const changedFiles = [...changed].sort();
const protectedPathSet = new Set(changedFiles.filter(isProtected));

// Compare baseline protected bytes directly. This does not trust index flags,
// stat caching, .gitignore, or the candidate's current manifest.
const baselineFiles = git(["ls-tree", "-r", "--name-only", baseline])
  .split(/\r?\n/)
  .filter((path) => path && isProtected(path));
for (const path of baselineFiles) {
  const expected = spawnSync("git", ["-C", candidate, "show", `${baseline}:${path}`]);
  if (expected.status !== 0) throw new Error(`cannot read baseline protected path ${path}`);
  try {
    const metadata = lstatSync(join(candidate, path));
    if (!metadata.isFile() || !readFileSync(join(candidate, path)).equals(expected.stdout)) protectedPathSet.add(path);
  } catch {
    protectedPathSet.add(path);
  }
}

const scanSkips = new Set([".git", "node_modules", "dist", "build", "coverage", ".next", ".cache"]);
const baselineSet = new Set(baselineFiles);
const walk = (directory: string, relative: string) => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (scanSkips.has(entry.name)) continue;
    const path = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walk(join(directory, entry.name), path);
    else if (isProtected(path) && !baselineSet.has(path)) protectedPathSet.add(path);
  }
};
walk(candidate, "");
const protectedFiles = [...protectedPathSet].sort();
const symlinkFiles = changedFiles.filter((path) => {
  try {
    return lstatSync(join(candidate, path)).isSymbolicLink();
  } catch {
    return false;
  }
});

let protectedChange: { changeId: string; manifestDigest: string; allowedPaths: string[] } | null = null;
if (protectedFiles.length > 0) {
  const changeId = request.protectedChange?.changeId ?? "";
  const expectedDigest = request.protectedChange?.manifestDigest ?? "";
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(changeId) || !/^[0-9a-f]{64}$/.test(expectedDigest)) {
    throw new Error("protected candidate requires a fixed change id and manifest digest in the broker request");
  }
  const manifestPath = `fleet/protected-changes/${changeId}/manifest.json`;
  const bytes = readFileSync(join(candidate, manifestPath));
  const actualDigest = createHash("sha256").update(bytes).digest("hex");
  if (actualDigest !== expectedDigest) throw new Error("protected change manifest differs from the broker-request digest");
  const change = JSON.parse(bytes.toString("utf8")) as {
    schema?: unknown;
    changeId?: unknown;
    repository?: { baseCommit?: unknown };
    payloadPaths?: { path?: unknown }[];
    controllerArtifacts?: { manifest?: unknown };
  };
  if (
    change.schema !== "protected-change-manifest@1" ||
    change.changeId !== changeId ||
    change.repository?.baseCommit !== baseline ||
    change.controllerArtifacts?.manifest !== manifestPath ||
    !Array.isArray(change.payloadPaths) ||
    !change.payloadPaths.every((entry) => typeof entry.path === "string")
  ) {
    throw new Error("protected change manifest is invalid or bound to a different base");
  }
  const allowedPaths = [...change.payloadPaths.map((entry) => entry.path as string), manifestPath].sort();
  if (new Set(allowedPaths).size !== allowedPaths.length || changedFiles.length !== allowedPaths.length || changedFiles.some((path, index) => path !== allowedPaths[index])) {
    throw new Error("agent candidate path set does not exactly equal the broker-approved protected manifest");
  }
  const governanceRegexes = (manifest.governanceGlobs as string[]).map(globRegex);
  const governance = protectedFiles.filter((path) => (manifest.governancePaths as string[]).includes(path) || governanceRegexes.some((regex) => regex.test(path)));
  if (governance.length > 0) throw new Error(`protected receipt route cannot change governance paths: ${governance.join(", ")}`);
  if (protectedFiles.some((path) => !allowedPaths.includes(path))) throw new Error("protected path falls outside the broker-approved manifest");
  protectedChange = { changeId, manifestDigest: actualDigest, allowedPaths };
}

const remoteNames = git(["remote"]).split(/\r?\n/).filter(Boolean);
const unsafeIndexFlags = git(["ls-files", "-v"])
  .split(/\r?\n/)
  .filter((line) => /^[a-zS]/.test(line));
const report = {
  schemaVersion: 1,
  jobId,
  baseline,
  changedFiles,
  protectedFiles,
  symlinkFiles,
  remoteNames,
  unsafeIndexFlags,
  protectedChange,
  ok: (protectedFiles.length === 0 || protectedChange !== null) && symlinkFiles.length === 0 && remoteNames.length === 0 && unsafeIndexFlags.length === 0,
};
writeFileSync(join(jobRoot, "output", "agent-diff.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");

if (protectedFiles.length > 0 && protectedChange === null) {
  console.error(`agent candidate touched protected control/type paths:\n${protectedFiles.join("\n")}`);
}
if (symlinkFiles.length > 0) {
  console.error(`agent candidate introduced or changed symlinks:\n${symlinkFiles.join("\n")}`);
}
if (remoteNames.length > 0) {
  console.error(`agent candidate has prohibited Git remotes: ${remoteNames.join(", ")}`);
}
if (unsafeIndexFlags.length > 0) {
  console.error(`agent candidate uses prohibited assume-unchanged/skip-worktree flags:\n${unsafeIndexFlags.join("\n")}`);
}
if (!report.ok) process.exit(1);

console.log(`PASS agent diff: ${changedFiles.length} exact manifest paths, no governance paths, symlinks, or remotes`);
