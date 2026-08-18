import { spawnSync } from "node:child_process";
import type {
  ProtectedApprovalBlob,
  ProtectedApprovalV1,
} from "./model.ts";
import { normalizePath, sha256 } from "./util.ts";

const DIGEST = /^[0-9a-f]{64}$/;
const GIT_OBJECT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const REQUIRED_KEYS = [
  "affirmativeResponse",
  "approvedAt",
  "authorization",
  "baseCommit",
  "baseTree",
  "blobs",
  "candidateTree",
  "changedPaths",
  "consent",
  "evidenceDigest",
  "expiresAt",
  "nonce",
  "overviewDigest",
  "patchDigest",
  "protectedDiffDigest",
  "protectedPaths",
  "repositoryIdentity",
  "schemaVersion",
  "taskReference",
  "userFacingDiffDigest",
  "userFacingPaths",
] as const;

export interface ProtectedCandidateEvidence {
  readonly baseCommit: string;
  readonly baseTree: string;
  readonly candidateTree: string;
  readonly changedPaths: readonly string[];
  readonly protectedPaths: readonly string[];
  readonly userFacingPaths: readonly string[];
  readonly blobs: readonly ProtectedApprovalBlob[];
  readonly patchDigest: string;
  readonly protectedDiffDigest: string;
  readonly userFacingDiffDigest: string;
}

export interface ProtectedApprovalCheck {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly approval: ProtectedApprovalV1 | null;
  readonly approvalDigest: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validTimestamp(value: unknown): value is string {
  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function validPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.startsWith("/")) return false;
  if (value.includes("\\") || value.includes("\0")) return false;
  const normalized = normalizePath(value);
  return normalized === value && !normalized.split("/").some((part) => part === "" || part === "." || part === "..");
}

function validatePathList(value: unknown, field: string, errors: string[]): readonly string[] {
  if (!Array.isArray(value) || !value.every(validPath)) {
    errors.push(`${field} must contain repository-relative paths.`);
    return [];
  }
  const paths = value as string[];
  const sorted = [...new Set(paths)].sort();
  if (paths.length !== sorted.length || paths.some((path, index) => path !== sorted[index])) {
    errors.push(`${field} must be unique and sorted.`);
  }
  return paths;
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameBlobs(left: readonly ProtectedApprovalBlob[], right: readonly ProtectedApprovalBlob[]): boolean {
  return left.length === right.length && left.every((value, index) => {
    const expected = right[index];
    return expected !== undefined && value.path === expected.path &&
      value.oldBlob === expected.oldBlob && value.newBlob === expected.newBlob;
  });
}

function git(root: string, args: readonly string[]): string {
  const result = spawnSync("git", ["-C", root, ...args], {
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
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout;
}

function gitObject(root: string, ref: string, path: string): string | null {
  const output = git(root, ["ls-tree", "-z", ref, "--", path]);
  if (output.length === 0) return null;
  const entries = output.split("\0").filter(Boolean);
  if (entries.length !== 1) throw new Error(`Expected one Git object for ${path}.`);
  const match = entries[0]?.match(/^100(?:644|755)\s+blob\s+([0-9a-f]+)\t/);
  if (!match || !GIT_OBJECT.test(match[1] ?? "")) {
    throw new Error(`Expected ${path} to resolve to a regular Git blob at ${ref}.`);
  }
  return match[1] ?? null;
}

function canonicalJson(value: unknown): string {
  function canonical(input: unknown): unknown {
    if (Array.isArray(input)) return input.map(canonical);
    if (isRecord(input)) {
      return Object.fromEntries(
        Object.keys(input)
          .sort()
          .map((key) => [key, canonical(input[key])]),
      );
    }
    return input;
  }
  return `${JSON.stringify(canonical(value), null, 2)}\n`;
}

function canonicalDiff(root: string, base: string, candidate: string, paths: readonly string[]): string {
  if (paths.length === 0) return "";
  return git(root, [
    "-c", "diff.noprefix=false",
    "-c", "diff.mnemonicPrefix=false",
    "-c", "core.quotePath=true",
    "diff",
    "--binary",
    "--full-index",
    "--no-color",
    "--no-ext-diff",
    "--no-renames",
    "--diff-algorithm=myers",
    base,
    candidate,
    "--",
    ...paths,
  ]);
}

export function protectedApprovalDigest(approval: ProtectedApprovalV1): string {
  return sha256(canonicalJson(approval));
}

export function validateProtectedApproval(value: unknown): ProtectedApprovalCheck {
  const errors: string[] = [];
  if (!isRecord(value)) {
    return { ok: false, errors: ["Protected approval must be a protected-approval-v1 object."], approval: null, approvalDigest: null };
  }
  const keys = Object.keys(value).sort();
  const required = [...REQUIRED_KEYS].sort();
  if (!sameStrings(keys, required)) errors.push("Protected approval has missing or unexpected fields.");
  if (value.schemaVersion !== "protected-approval-v1") errors.push("schemaVersion must be protected-approval-v1.");
  if (typeof value.repositoryIdentity !== "string" || value.repositoryIdentity.trim() === "") errors.push("repositoryIdentity is required.");
  for (const field of ["baseCommit", "baseTree", "candidateTree"] as const) {
    if (typeof value[field] !== "string" || !GIT_OBJECT.test(value[field])) errors.push(`${field} must be a Git object ID.`);
  }
  for (const field of ["patchDigest", "protectedDiffDigest", "userFacingDiffDigest", "overviewDigest", "evidenceDigest"] as const) {
    if (typeof value[field] !== "string" || !DIGEST.test(value[field])) errors.push(`${field} must be a SHA-256 digest.`);
  }
  const changedPaths = validatePathList(value.changedPaths, "changedPaths", errors);
  const protectedPaths = validatePathList(value.protectedPaths, "protectedPaths", errors);
  const userFacingPaths = validatePathList(value.userFacingPaths, "userFacingPaths", errors);
  for (const path of [...protectedPaths, ...userFacingPaths]) {
    if (!changedPaths.includes(path)) errors.push(`${path} is classified but is not a changed path.`);
  }
  const blobs: ProtectedApprovalBlob[] = [];
  if (!Array.isArray(value.blobs)) {
    errors.push("blobs must be an array.");
  } else {
    for (const [index, item] of value.blobs.entries()) {
      if (!isRecord(item) || Object.keys(item).sort().join("\0") !== "newBlob\0oldBlob\0path") {
        errors.push(`blobs[${index}] has missing or unexpected fields.`);
        continue;
      }
      if (!validPath(item.path)) errors.push(`blobs[${index}].path is invalid.`);
      if (item.oldBlob !== null && (typeof item.oldBlob !== "string" || !GIT_OBJECT.test(item.oldBlob))) errors.push(`blobs[${index}].oldBlob is invalid.`);
      if (item.newBlob !== null && (typeof item.newBlob !== "string" || !GIT_OBJECT.test(item.newBlob))) errors.push(`blobs[${index}].newBlob is invalid.`);
      if (validPath(item.path) && (item.oldBlob === null || typeof item.oldBlob === "string") && (item.newBlob === null || typeof item.newBlob === "string")) {
        blobs.push({ path: item.path, oldBlob: item.oldBlob, newBlob: item.newBlob });
      }
    }
  }
  if (!sameStrings(blobs.map((item) => item.path), changedPaths)) errors.push("blobs must cover each changed path exactly once and in order.");
  if (!validTimestamp(value.approvedAt)) errors.push("approvedAt must be an RFC 3339 UTC timestamp.");
  if (!validTimestamp(value.expiresAt)) errors.push("expiresAt must be an RFC 3339 UTC timestamp.");
  if (validTimestamp(value.approvedAt) && validTimestamp(value.expiresAt) && Date.parse(value.expiresAt) <= Date.parse(value.approvedAt)) errors.push("expiresAt must be later than approvedAt.");
  if (value.taskReference !== null && (typeof value.taskReference !== "string" || value.taskReference.trim() === "")) errors.push("taskReference must be null or a non-empty string.");
  if (typeof value.affirmativeResponse !== "string" || value.affirmativeResponse.trim() === "") errors.push("affirmativeResponse is required.");
  if (typeof value.affirmativeResponse === "string" && !/\b(?:approve|approved|consent|yes)\b/i.test(value.affirmativeResponse)) errors.push("affirmativeResponse must express approval or consent.");
  if (typeof value.candidateTree === "string" && typeof value.affirmativeResponse === "string" && !value.affirmativeResponse.includes(value.candidateTree)) errors.push("affirmativeResponse must include the displayed candidate tree digest.");
  if (value.consent !== true) errors.push("consent must be true.");
  if (value.authorization !== "merge-only") errors.push("authorization must be merge-only.");
  if (typeof value.nonce !== "string" || value.nonce.length < 16 || value.nonce.length > 256) errors.push("nonce must contain 16 to 256 characters.");
  if (errors.length > 0) return { ok: false, errors, approval: null, approvalDigest: null };
  const approval = value as unknown as ProtectedApprovalV1;
  return { ok: true, errors: [], approval, approvalDigest: protectedApprovalDigest(approval) };
}

export function collectProtectedCandidateEvidence(options: {
  readonly root: string;
  readonly base: string;
  readonly candidate: string;
  readonly protectedPaths: readonly string[];
  readonly userFacingPaths: readonly string[];
}): ProtectedCandidateEvidence {
  const baseCommit = git(options.root, ["rev-parse", `${options.base}^{commit}`]).trim();
  const baseTree = git(options.root, ["rev-parse", `${baseCommit}^{tree}`]).trim();
  const candidateType = git(options.root, ["cat-file", "-t", options.candidate]).trim();
  if (candidateType === "commit") {
    const ancestry = spawnSync("git", ["-C", options.root, "merge-base", "--is-ancestor", baseCommit, options.candidate], {
      encoding: "utf8",
      timeout: 60_000,
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_NO_REPLACE_OBJECTS: "1", GIT_OPTIONAL_LOCKS: "0" },
    });
    if (ancestry.status !== 0) throw new Error("Protected candidate commit is not descended from its exact base.");
  } else if (candidateType !== "tree") {
    throw new Error("Protected candidate must be an exact Git commit or tree.");
  }
  const candidateTree = git(options.root, ["rev-parse", `${options.candidate}^{tree}`]).trim();
  const changedPaths = git(options.root, ["diff", "--name-only", "--diff-filter=ACDMRTUXB", baseCommit, options.candidate, "--"])
    .split(/\r?\n/)
    .map((path) => path.trim())
    .filter(Boolean)
    .sort();
  const protectedPaths = [...new Set(options.protectedPaths)].sort();
  const userFacingPaths = [...new Set(options.userFacingPaths)].sort();
  for (const path of [...protectedPaths, ...userFacingPaths]) {
    if (!changedPaths.includes(path)) throw new Error(`${path} is classified but is not changed by the candidate.`);
  }
  const blobs = changedPaths.map((path) => ({
    path,
    oldBlob: gitObject(options.root, baseCommit, path),
    newBlob: gitObject(options.root, options.candidate, path),
  }));
  return {
    baseCommit,
    baseTree,
    candidateTree,
    changedPaths,
    protectedPaths,
    userFacingPaths,
    blobs,
    patchDigest: sha256(canonicalDiff(options.root, baseCommit, options.candidate, changedPaths)),
    protectedDiffDigest: sha256(canonicalDiff(options.root, baseCommit, options.candidate, protectedPaths)),
    userFacingDiffDigest: sha256(canonicalDiff(options.root, baseCommit, options.candidate, userFacingPaths)),
  };
}

export function verifyProtectedApproval(options: {
  readonly approval: unknown;
  readonly repositoryIdentity: string;
  readonly evidence: ProtectedCandidateEvidence;
  readonly overviewDigest: string;
  readonly evidenceDigest: string;
  readonly taskReference?: string | null;
  readonly now?: Date;
}): ProtectedApprovalCheck {
  const validated = validateProtectedApproval(options.approval);
  if (!validated.ok || validated.approval === null || validated.approvalDigest === null) return validated;
  const approval = validated.approval;
  const evidence = options.evidence;
  const errors: string[] = [];
  if (approval.repositoryIdentity !== options.repositoryIdentity) errors.push("Approval targets a different repository.");
  if (approval.baseCommit !== evidence.baseCommit || approval.baseTree !== evidence.baseTree) errors.push("Approval targets a stale or different base.");
  if (approval.candidateTree !== evidence.candidateTree) errors.push("Approval targets a different candidate tree.");
  if (!sameStrings(approval.changedPaths, evidence.changedPaths)) errors.push("Approval changed-path scope does not match the candidate.");
  if (!sameStrings(approval.protectedPaths, evidence.protectedPaths)) errors.push("Approval protected-path scope does not match the candidate.");
  if (!sameStrings(approval.userFacingPaths, evidence.userFacingPaths)) errors.push("Approval user-facing path scope does not match the candidate.");
  if (!sameBlobs(approval.blobs, evidence.blobs)) errors.push("Approval blob identities do not match the candidate.");
  if (approval.patchDigest !== evidence.patchDigest) errors.push("Approval patch digest does not match the candidate.");
  if (approval.protectedDiffDigest !== evidence.protectedDiffDigest) errors.push("Approval protected diff digest does not match the candidate.");
  if (approval.userFacingDiffDigest !== evidence.userFacingDiffDigest) errors.push("Approval user-facing diff digest does not match the candidate.");
  if (approval.overviewDigest !== options.overviewDigest) errors.push("Approval overview digest does not match.");
  if (approval.evidenceDigest !== options.evidenceDigest) errors.push("Approval verification-evidence digest does not match.");
  if (options.taskReference !== undefined && approval.taskReference !== options.taskReference) errors.push("Approval task reference does not match.");
  const now = (options.now ?? new Date()).getTime();
  if (!Number.isFinite(now)) errors.push("Approval verification time is invalid.");
  if (Date.parse(approval.approvedAt) > now) errors.push("Approval timestamp is in the future.");
  if (Date.parse(approval.expiresAt) <= now) errors.push("Approval has expired.");
  return {
    ok: errors.length === 0,
    errors,
    approval: errors.length === 0 ? approval : null,
    approvalDigest: validated.approvalDigest,
  };
}
