import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { ConsumerId } from "./nativeization.ts";
import { canonicalJson, sha256 } from "./nativeization.ts";

export interface FrozenPathV1 {
  readonly path: string;
  readonly kind: "file" | "symlink" | "absent";
  readonly mode: string;
  readonly size: number;
  readonly byteDigest: string | "absent";
  readonly gitState: string;
}

export interface FrozenGitStatusV1 {
  readonly code: string;
  readonly path: string;
  readonly sourcePath?: string;
}

export interface RepositoryFreezeV1 {
  readonly schema: "fleet/repository-freeze@1";
  readonly consumerId: ConsumerId;
  readonly source: string;
  readonly gitRoot: string | null;
  readonly gitScope: string | null;
  readonly headCommit: string | null;
  readonly headTree: string | null;
  readonly stagedPatchDigest: string;
  readonly unstagedPatchDigest: string;
  readonly gitStatusDigest: string;
  readonly worktreeDigest: string;
  readonly paths: readonly FrozenPathV1[];
  readonly gitStatus: readonly FrozenGitStatusV1[];
  readonly observedAt: string;
  readonly freezeDigest: string;
}

function normalizePath(value: string): string {
  return value.split(sep).join("/");
}

function symbolicPath(path: string, authorityRoot: string, devRoot: string): string {
  const resolved = realpathSync(path);
  const authority = realpathSync(authorityRoot);
  const dev = realpathSync(devRoot);
  if (resolved === authority || resolved.startsWith(`${authority}${sep}`)) {
    const suffix = normalizePath(relative(authority, resolved));
    return suffix === "" ? "$SOVERAIN2_ROOT" : `$SOVERAIN2_ROOT/${suffix}`;
  }
  if (resolved === dev || resolved.startsWith(`${dev}${sep}`)) {
    const suffix = normalizePath(relative(dev, resolved));
    return suffix === "" ? "$DEV_ROOT" : `$DEV_ROOT/${suffix}`;
  }
  return `external:sha256:${sha256(resolved)}`;
}

function runGit(root: string, args: readonly string[]): Buffer {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "buffer", maxBuffer: 512 * 1024 * 1024 });
  if (result.status !== 0) {
    const message = Buffer.from(result.stderr ?? []).toString("utf8").trim();
    throw new Error(`git ${args[0] ?? "command"} failed: ${message}`);
  }
  return Buffer.from(result.stdout ?? []);
}

function gitRootFor(path: string): string | null {
  const base = statSync(path).isDirectory() ? path : dirname(path);
  const result = spawnSync("git", ["-C", base, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (result.status !== 0) return null;
  return realpathSync(result.stdout.trim());
}

function gitStatuses(buffer: Buffer): readonly FrozenGitStatusV1[] {
  const records = buffer.toString("utf8").split("\0");
  const statuses: FrozenGitStatusV1[] = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (record === undefined || record.length === 0) continue;
    const code = record.slice(0, 2);
    const path = record.slice(3);
    if (code.includes("R") || code.includes("C")) {
      const sourcePath = records[index + 1];
      if (sourcePath === undefined || sourcePath.length === 0) throw new Error(`git status rename ${path} has no source path.`);
      statuses.push({ code, path: normalizePath(path), sourcePath: normalizePath(sourcePath) });
      index += 1;
    } else {
      statuses.push({ code, path: normalizePath(path) });
    }
  }
  return statuses.sort((left, right) => left.path.localeCompare(right.path));
}

function statusFor(path: string, statuses: readonly FrozenGitStatusV1[]): string {
  return statuses.find((status) => status.path === path)?.code ?? "clean";
}

function freezePath(root: string, relativePath: string, gitState: string): FrozenPathV1 {
  const absolute = resolve(root, relativePath);
  let info;
  try {
    info = lstatSync(absolute);
  } catch {
    return { path: normalizePath(relativePath), kind: "absent", mode: "absent", size: 0, byteDigest: "absent", gitState };
  }
  if (info.isSymbolicLink()) {
    const target = readlinkSync(absolute);
    return {
      path: normalizePath(relativePath),
      kind: "symlink",
      mode: "symlink",
      size: Buffer.byteLength(target),
      byteDigest: sha256(target),
      gitState,
    };
  }
  if (!info.isFile()) throw new Error(`freeze path is not a regular file or symlink: ${relativePath}`);
  const bytes = readFileSync(absolute);
  return {
    path: normalizePath(relativePath),
    kind: "file",
    mode: (info.mode & 0o777).toString(8).padStart(3, "0"),
    size: info.size,
    byteDigest: createHash("sha256").update(bytes).digest("hex"),
    gitState,
  };
}

function directoryFiles(root: string): readonly string[] {
  const files: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.name === ".git") continue;
      const absolute = join(directory, entry.name);
      const path = normalizePath(relative(root, absolute));
      if (entry.isSymbolicLink() || entry.isFile()) files.push(path);
      else if (entry.isDirectory()) visit(absolute);
    }
  };
  const info = lstatSync(root);
  if (info.isDirectory()) visit(root);
  else files.push(normalizePath(root.split(sep).at(-1) as string));
  return files.sort((left, right) => left.localeCompare(right));
}

function nulPaths(buffer: Buffer): readonly string[] {
  return buffer
    .toString("utf8")
    .split("\0")
    .filter((path) => path.length > 0)
    .map(normalizePath)
    .sort((left, right) => left.localeCompare(right));
}

export function freezeRepositoryState(options: {
  readonly consumerId: ConsumerId;
  readonly source: string;
  readonly authorityRoot: string;
  readonly devRoot: string;
  readonly now?: string;
}): RepositoryFreezeV1 {
  const source = realpathSync(resolve(options.source));
  const gitRoot = gitRootFor(source);
  let headCommit: string | null = null;
  let headTree: string | null = null;
  let gitScope: string | null = null;
  let stagedPatch: Buffer = Buffer.alloc(0);
  let unstagedPatch: Buffer = Buffer.alloc(0);
  let statusBuffer: Buffer = Buffer.alloc(0);
  let statuses: readonly FrozenGitStatusV1[] = [];
  let pathRoot = source;
  let files: readonly string[];

  if (gitRoot !== null) {
    const sourceInfo = lstatSync(source);
    gitScope = normalizePath(relative(gitRoot, source));
    if (gitScope === "") gitScope = ".";
    const scopeArgs = ["--", gitScope];
    headCommit = runGit(gitRoot, ["rev-parse", "HEAD"]).toString("utf8").trim();
    headTree = runGit(gitRoot, ["rev-parse", "HEAD^{tree}"]).toString("utf8").trim();
    stagedPatch = runGit(gitRoot, ["diff", "--cached", "--binary", "--full-index", "--no-ext-diff", ...scopeArgs]);
    unstagedPatch = runGit(gitRoot, ["diff", "--binary", "--full-index", "--no-ext-diff", ...scopeArgs]);
    statusBuffer = runGit(gitRoot, ["status", "--porcelain=v1", "-z", "--untracked-files=all", ...scopeArgs]);
    statuses = gitStatuses(statusBuffer);
    files = nulPaths(runGit(gitRoot, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", ...scopeArgs]));
    pathRoot = gitRoot;
    if (!sourceInfo.isDirectory() && !files.includes(gitScope)) files = [...files, gitScope].sort((left, right) => left.localeCompare(right));
  } else {
    const sourceInfo = lstatSync(source);
    pathRoot = sourceInfo.isDirectory() ? source : dirname(source);
    files = sourceInfo.isDirectory() ? directoryFiles(source) : [normalizePath(relative(pathRoot, source))];
  }

  const frozenPaths = files.map((path) => freezePath(pathRoot, path, statusFor(path, statuses)));
  const observedAt = options.now ?? new Date().toISOString();
  const unsigned = {
    schema: "fleet/repository-freeze@1" as const,
    consumerId: options.consumerId,
    source: symbolicPath(source, options.authorityRoot, options.devRoot),
    gitRoot: gitRoot === null ? null : symbolicPath(gitRoot, options.authorityRoot, options.devRoot),
    gitScope,
    headCommit,
    headTree,
    stagedPatchDigest: sha256(stagedPatch),
    unstagedPatchDigest: sha256(unstagedPatch),
    gitStatusDigest: sha256(statusBuffer),
    worktreeDigest: sha256(canonicalJson(frozenPaths)),
    paths: frozenPaths,
    gitStatus: statuses,
    observedAt,
  };
  return { ...unsigned, freezeDigest: sha256(canonicalJson(unsigned)) };
}

function rnValue(value: string): string {
  return encodeURIComponent(value).replaceAll("%20", "+");
}

export function repositoryFreezeRn(freeze: RepositoryFreezeV1): string {
  const lines = [
    "This Renown record freezes a consumer source without reproducing its file contents.",
    "",
    "{<record: repository-freeze",
    `schema: ${freeze.schema}`,
    `consumerId: ${freeze.consumerId}`,
    `source: ${rnValue(freeze.source)}`,
    `gitRoot: ${freeze.gitRoot === null ? "none" : rnValue(freeze.gitRoot)}`,
    `gitScope: ${freeze.gitScope === null ? "none" : rnValue(freeze.gitScope)}`,
    `headCommit: ${freeze.headCommit ?? "none"}`,
    `headTree: ${freeze.headTree ?? "none"}`,
    `stagedPatchDigest: ${freeze.stagedPatchDigest}`,
    `unstagedPatchDigest: ${freeze.unstagedPatchDigest}`,
    `gitStatusDigest: ${freeze.gitStatusDigest}`,
    `worktreeDigest: ${freeze.worktreeDigest}`,
    `pathCount: ${freeze.paths.length}`,
    `statusCount: ${freeze.gitStatus.length}`,
    `observedAt: ${freeze.observedAt}`,
    `freezeDigest: ${freeze.freezeDigest}`,
    "^fleet-freeze>}",
    "",
  ];
  for (const path of freeze.paths) {
    lines.push(
      "{<record: frozen-path",
      `path: ${rnValue(path.path)}`,
      `kind: ${path.kind}`,
      `mode: ${path.mode}`,
      `size: ${path.size}`,
      `byteDigest: ${path.byteDigest}`,
      `gitState: ${rnValue(path.gitState)}`,
      "^fleet-freeze>}",
      "",
    );
  }
  for (const status of freeze.gitStatus) {
    lines.push(
      "{<record: frozen-git-status",
      `code: ${rnValue(status.code)}`,
      `path: ${rnValue(status.path)}`,
      `sourcePath: ${status.sourcePath === undefined ? "none" : rnValue(status.sourcePath)}`,
      "^fleet-freeze>}",
      "",
    );
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export function writeRepositoryFreeze(freeze: RepositoryFreezeV1, authorityRoot: string): string {
  const root = resolve(authorityRoot, "fleet/.local/nativeization-freezes");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const path = join(root, `${freeze.consumerId}-${freeze.freezeDigest.slice(0, 16)}.rn`);
  writeFileSync(path, repositoryFreezeRn(freeze), { encoding: "utf8", mode: 0o600, flag: "wx" });
  return path;
}
