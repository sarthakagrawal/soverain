import { closeSync, openSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import type { ProtectedSurfaceManifest } from "./model.ts";
import {
  collectProtectedCandidateEvidence,
  verifyProtectedApproval,
} from "./protected-approval.ts";
import { consumeProtectedApproval } from "./protected-approval-ledger.ts";
import { REPO_ROOT, isInside, normalizePath, sha256, stableJson } from "./util.ts";

export interface ProtectedCheck {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly changedFiles: readonly string[];
  readonly protectedFiles: readonly string[];
  readonly userFacingFiles: readonly string[];
  readonly manifestDigest: string;
  readonly approvalDigest: string | null;
  readonly approvalConsumed: boolean;
}

const INTRINSIC_PROTECTED = [
  "AGENTS.md",
  "fleet/config/authority.json",
  "fleet/config/protected-surface.manifest.json",
  "fleet/config/signer-policy.json",
  "fleet/src/gate.ts",
  "fleet/src/protected-approval-ledger.ts",
  "fleet/src/protected-approval.ts",
  "fleet/src/protected.ts",
  "fleet/src/promotion.ts",
  "fleet/src/linux-promotion-entry.ts",
] as const;

function git(root: string, args: readonly string[]) {
  return spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false", "-C", root, ...args], {
    encoding: "utf8",
    timeout: 60_000,
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_NO_REPLACE_OBJECTS: "1",
      GIT_OPTIONAL_LOCKS: "0",
    },
  });
}

function gitText(root: string, args: readonly string[], input?: string): string {
  const result = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false", "-C", root, ...args], {
    encoding: "utf8",
    timeout: 60_000,
    ...(input === undefined ? {} : { input }),
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_NO_REPLACE_OBJECTS: "1",
      GIT_OPTIONAL_LOCKS: "0",
    },
  });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`);
  return result.stdout.trim();
}

export function loadProtectedManifest(root = REPO_ROOT): ProtectedSurfaceManifest {
  const path = join(root, "fleet/config/protected-surface.manifest.json");
  const value = JSON.parse(readFileSync(path, "utf8")) as Partial<ProtectedSurfaceManifest>;
  if (
    value.schemaVersion !== 1 ||
    typeof value.humanRatified !== "boolean" ||
    typeof value.authorityRoot !== "string" ||
    typeof value.allowedSignersFile !== "string" ||
    typeof value.approvalLedgerPath !== "string" ||
    value.approvalLedgerPath.startsWith("/") ||
    normalizePath(value.approvalLedgerPath) !== value.approvalLedgerPath ||
    value.approvalLedgerPath.split("/").some((part) => part === "" || part === "." || part === "..") ||
    value.requiredKeyType !== "sk-ssh-ed25519@openssh.com" ||
    !Array.isArray(value.protectedGlobs) ||
    !Array.isArray(value.userFacingGlobs) ||
    typeof value.proposalRoot !== "string" ||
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

export function isUserFacingPath(path: string, manifest: ProtectedSurfaceManifest): boolean {
  const normalized = normalizePath(path).replace(/^\.\//, "");
  return manifest.userFacingGlobs.some((glob) => globRegex(glob).test(normalized));
}

export function changedFiles(root: string, base: string, candidate = "HEAD"): readonly string[] {
  const result = git(root, ["diff", "--name-only", "--diff-filter=ACDMRTUXB", `${base}...${candidate}`, "--"]);
  if (result.status !== 0) throw new Error(`Unable to determine protected diff: ${(result.stderr || result.stdout).trim()}`);
  return result.stdout.split(/\r?\n/).map((value) => value.trim()).filter(Boolean).sort();
}

export interface ProtectedCommitResult extends ProtectedCheck {
  readonly commit: string | null;
}

export function commitProtectedCandidate(options: {
  readonly root?: string;
  readonly base: string;
  readonly approval: unknown;
  readonly repositoryIdentity: string;
  readonly overviewDigest: string;
  readonly evidenceDigest: string;
  readonly taskReference?: string | null;
  readonly now?: Date;
  readonly commitSubject: string;
}): ProtectedCommitResult {
  const root = options.root ?? REPO_ROOT;
  const manifest = loadProtectedManifest(root);
  const errors: string[] = [];
  let files: readonly string[] = [];
  let protectedFiles: readonly string[] = [];
  let userFacingFiles: readonly string[] = [];
  let approvalDigest: string | null = null;
  let approvalConsumed = false;
  let commit: string | null = null;
  let controllerLock = -1;
  let controllerLockPath: string | null = null;
  let ledgerPath: string | null = null;
  try {
    if (options.commitSubject.trim() === "" || /[\r\n]/.test(options.commitSubject)) {
      throw new Error("Protected commit subject must be one non-empty line.");
    }
    const commonDirectory = realpathSync(resolve(root, gitText(root, ["rev-parse", "--git-common-dir"])));
    ledgerPath = resolve(commonDirectory, manifest.approvalLedgerPath);
    if (!isInside(commonDirectory, ledgerPath)) throw new Error("Approval ledger path escapes the Git common directory.");
    controllerLockPath = resolve(dirname(ledgerPath), "protected-commit.lock");
    controllerLock = openSync(controllerLockPath, "wx", 0o600);
    const baseCommit = gitText(root, ["rev-parse", `${options.base}^{commit}`]);
    const headCommit = gitText(root, ["rev-parse", "HEAD^{commit}"]);
    if (headCommit !== baseCommit) throw new Error("Protected candidate base is stale; HEAD no longer equals the approved base.");
    const unstaged = gitText(root, ["diff", "--name-only", "--"]);
    if (unstaged !== "") throw new Error("Protected candidate has unstaged tracked changes.");
    const untracked = gitText(root, ["ls-files", "--others", "--exclude-standard", "--"]);
    if (untracked !== "") throw new Error("Protected candidate has untracked files.");
    const candidateTree = gitText(root, ["write-tree"]);
    files = gitText(root, ["diff", "--name-only", "--diff-filter=ACDMRTUXB", baseCommit, candidateTree, "--"])
      .split(/\r?\n/).map((value) => value.trim()).filter(Boolean).sort();
    if (files.length === 0) throw new Error("Protected candidate has no staged changes.");
    protectedFiles = files.filter((path) => isProtectedPath(path, manifest));
    userFacingFiles = files.filter((path) => isUserFacingPath(path, manifest));
    if (protectedFiles.length === 0 && userFacingFiles.length === 0) {
      throw new Error("Protected commit controller requires a protected or user-facing change.");
    }
    const evidence = collectProtectedCandidateEvidence({
        root,
        base: options.base,
        candidate: candidateTree,
        protectedPaths: protectedFiles,
        userFacingPaths: userFacingFiles,
    });
    const approval = verifyProtectedApproval({
        approval: options.approval,
        repositoryIdentity: options.repositoryIdentity,
        evidence,
        overviewDigest: options.overviewDigest,
        evidenceDigest: options.evidenceDigest,
        ...(options.taskReference === undefined ? {} : { taskReference: options.taskReference }),
        ...(options.now === undefined ? {} : { now: options.now }),
    });
    approvalDigest = approval.approvalDigest;
    if (!approval.ok || approval.approval === null || approval.approvalDigest === null) {
      errors.push(...approval.errors);
    } else {
      const consumedAt = (options.now ?? new Date()).toISOString();
      if (ledgerPath === null) throw new Error("Approval ledger path was not resolved.");
      const consumption = consumeProtectedApproval({
          ledgerPath,
          approvalDigest: approval.approvalDigest,
          candidateTree: approval.approval.candidateTree,
          consumedAt,
      });
      if (!consumption.ok) {
        errors.push(`Approval consumption failed: ${consumption.error}`);
      } else {
        approvalConsumed = true;
        if (gitText(root, ["write-tree"]) !== candidateTree) throw new Error("Staged candidate changed while consent was being consumed.");
        if (gitText(root, ["rev-parse", "HEAD^{commit}"]) !== baseCommit) throw new Error("Protected candidate base changed while consent was being consumed.");
        const message = `${options.commitSubject.trim()}\n\nAI-Authored: true\nProtected-Approval: ${approval.approvalDigest}\nConsent-Authorization: merge-only\n`;
        commit = gitText(root, ["commit-tree", candidateTree, "-p", baseCommit, "-F", "-"], message);
        gitText(root, ["update-ref", "-m", "protected consent commit", "HEAD", commit, baseCommit]);
      }
    }
  } catch (error) {
    errors.push(`Unable to commit protected candidate: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    if (controllerLock >= 0) {
      closeSync(controllerLock);
      if (controllerLockPath !== null) rmSync(controllerLockPath, { force: true });
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    changedFiles: files,
    protectedFiles,
    userFacingFiles,
    manifestDigest: protectedManifestDigest(manifest),
    approvalDigest,
    approvalConsumed,
    commit,
  };
}

export function checkProtectedActivation(options: {
  readonly root?: string;
  readonly base: string;
  readonly candidate?: string;
}): ProtectedCheck {
  const root = options.root ?? REPO_ROOT;
  const candidate = options.candidate ?? "HEAD";
  const manifest = loadProtectedManifest(root);
  const files = changedFiles(root, options.base, candidate);
  const protectedFiles = files.filter((path) => isProtectedPath(path, manifest));
  const userFacingFiles = files.filter((path) => isUserFacingPath(path, manifest));
  const errors: string[] = [];
  if (!manifest.humanRatified) errors.push("Protected-surface manifest has not been ratified for activation.");
  if (protectedFiles.length > 0) {
    errors.push("Hardware-backed activation authorization for consent-gated protected commits is not implemented; activation remains blocked.");
  }
  return {
    ok: errors.length === 0,
    errors,
    changedFiles: files,
    protectedFiles,
    userFacingFiles,
    manifestDigest: protectedManifestDigest(manifest),
    approvalDigest: null,
    approvalConsumed: false,
  };
}

export function repositoryRelative(root: string, path: string): string {
  return normalizePath(relative(root, path));
}
