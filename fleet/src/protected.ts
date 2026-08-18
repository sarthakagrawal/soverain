import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import type { ProtectedSurfaceManifest } from "./model.ts";
import { REPO_ROOT, normalizePath, sha256, stableJson } from "./util.ts";

export interface ProtectedCheck {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly changedFiles: readonly string[];
  readonly protectedFiles: readonly string[];
  readonly manifestDigest: string;
}

const INTRINSIC_PROTECTED = [
  "AGENTS.md",
  "fleet/config/authority.json",
  "fleet/config/allowed_signers",
  "fleet/config/protected-surface.manifest.json",
  "fleet/config/signer-policy.json",
  "fleet/src/gate.ts",
  "fleet/src/protected.ts",
  "fleet/src/protected-change.ts",
  "fleet/src/promotion.ts",
  "fleet/src/linux-promotion-entry.ts",
] as const;

function git(root: string, args: readonly string[]) {
  return spawnSync("git", ["-C", root, ...args], { encoding: "utf8", timeout: 60_000 });
}

export function loadProtectedManifest(root = REPO_ROOT): ProtectedSurfaceManifest {
  const path = join(root, "fleet/config/protected-surface.manifest.json");
  const value = JSON.parse(readFileSync(path, "utf8")) as Partial<ProtectedSurfaceManifest>;
  if (
    value.schemaVersion !== 2 ||
    typeof value.humanRatified !== "boolean" ||
    typeof value.authorityRoot !== "string" ||
    typeof value.allowedSignersFile !== "string" ||
    value.requiredKeyType !== "ssh-ed25519" ||
    !Array.isArray(value.protectedGlobs) ||
    typeof value.proposalRoot !== "string" ||
    typeof value.renownAuthorityRecord !== "string" ||
    !Array.isArray(value.defaultReceiptGatedPaths) ||
    !Array.isArray(value.governancePaths) ||
    !Array.isArray(value.governanceGlobs) ||
    !Array.isArray(value.allowedGateIds) ||
    !value.defaultReceiptGatedPaths.every((path) => typeof path === "string") ||
    !value.governancePaths.every((path) => typeof path === "string") ||
    !value.governanceGlobs.every((path) => typeof path === "string") ||
    !value.allowedGateIds.every((id) => typeof id === "string") ||
    typeof value.explanation !== "string"
  ) {
    throw new Error("Protected-surface manifest is invalid or incomplete.");
  }
  return value as ProtectedSurfaceManifest;
}

export function protectedManifestDigest(manifest: ProtectedSurfaceManifest): string {
  return sha256(stableJson(manifest));
}

function globRegex(glob: string): RegExp {
  let pattern = "^";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index] ?? "";
    if (char === "*" && glob[index + 1] === "*") {
      pattern += ".*";
      index += 1;
    } else if (char === "*") {
      pattern += "[^/]*";
    } else if (char === "?") {
      pattern += "[^/]";
    } else {
      pattern += char.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
    }
  }
  return new RegExp(`${pattern}$`);
}

export function isProtectedPath(path: string, manifest: ProtectedSurfaceManifest): boolean {
  const normalized = normalizePath(path).replace(/^\.\//, "");
  return INTRINSIC_PROTECTED.includes(normalized as typeof INTRINSIC_PROTECTED[number]) ||
    manifest.protectedGlobs.some((glob) => globRegex(glob).test(normalized));
}

export function isGovernancePath(path: string, manifest: ProtectedSurfaceManifest): boolean {
  const normalized = normalizePath(path).replace(/^\.\//, "");
  return manifest.governancePaths.includes(normalized) || manifest.governanceGlobs.some((glob) => globRegex(glob).test(normalized));
}

export function changedFiles(root: string, base: string, candidate = "HEAD"): readonly string[] {
  const result = git(root, ["diff", "--name-only", "--diff-filter=ACDMRTUXB", `${base}...${candidate}`, "--"]);
  if (result.status !== 0) throw new Error(`Unable to determine protected diff: ${(result.stderr || result.stdout).trim()}`);
  return result.stdout.split(/\r?\n/).map((value) => value.trim()).filter(Boolean).sort();
}

function commitsTouching(root: string, base: string, candidate: string, files: readonly string[]): readonly string[] {
  if (files.length === 0) return [];
  const result = git(root, ["log", "--format=%H", `${base}..${candidate}`, "--", ...files]);
  if (result.status !== 0) throw new Error(`Unable to inspect protected commits: ${(result.stderr || result.stdout).trim()}`);
  return [...new Set(result.stdout.split(/\r?\n/).map((value) => value.trim()).filter(Boolean))];
}

function verifyHumanCommit(root: string, commit: string, manifest: ProtectedSurfaceManifest): string | null {
  const allowedSignersFile = resolve(root, manifest.allowedSignersFile);
  let allowed: string;
  try {
    allowed = readFileSync(allowedSignersFile, "utf8");
  } catch (error) {
    return `Cannot read allowlisted human signers file: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (!allowed.includes(manifest.requiredKeyType)) {
    return `Allowed signers file does not contain the required key type ${manifest.requiredKeyType}.`;
  }
  const result = git(root, [
    "-c",
    `gpg.ssh.allowedSignersFile=${allowedSignersFile}`,
    "verify-commit",
    "--raw",
    commit,
  ]);
  if (result.status !== 0) return `Protected commit ${commit} failed SSH signature verification.`;
  const output = `${result.stdout}\n${result.stderr}`;
  if (!/Good "git" signature|Good SSH signature/i.test(output)) {
    return `Protected commit ${commit} did not produce a recognized good SSH signature result.`;
  }
  return null;
}

export function checkProtectedSurface(options: {
  readonly root?: string;
  readonly base: string;
  readonly candidate?: string;
  readonly submitter: "agent" | "human";
  readonly requireRatification?: boolean;
  readonly receiptValidated?: boolean;
}): ProtectedCheck {
  const root = options.root ?? REPO_ROOT;
  const candidate = options.candidate ?? "HEAD";
  const manifest = loadProtectedManifest(root);
  const files = changedFiles(root, options.base, candidate);
  const protectedFiles = files.filter((path) => isProtectedPath(path, manifest));
  const errors: string[] = [];
  if ((options.requireRatification ?? true) && !manifest.humanRatified) {
    errors.push("Protected-surface manifest has not been personally ratified by the human owner.");
  }
  if (protectedFiles.length > 0 && options.submitter === "agent") {
    const governanceFiles = protectedFiles.filter((path) => isGovernancePath(path, manifest));
    if (governanceFiles.length > 0) {
      errors.push(`Agent submission touches direct-human governance paths: ${governanceFiles.join(", ")}`);
    } else if (!options.receiptValidated) {
      errors.push(`Agent submission touches protected paths without a validated protected-change receipt: ${protectedFiles.join(", ")}`);
    }
  }
  if (protectedFiles.length > 0 && options.submitter === "human") {
    for (const commit of commitsTouching(root, options.base, candidate, protectedFiles)) {
      const error = verifyHumanCommit(root, commit, manifest);
      if (error) errors.push(error);
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    changedFiles: files,
    protectedFiles,
    manifestDigest: protectedManifestDigest(manifest),
  };
}

export function repositoryRelative(root: string, path: string): string {
  return normalizePath(relative(root, path));
}
