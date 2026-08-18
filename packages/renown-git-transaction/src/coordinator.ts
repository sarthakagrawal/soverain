import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

export interface RepositoryPrivatePaths {
  readonly repositoryRoot: string;
  readonly directory: string;
  readonly lock: string;
  readonly semanticJournal: string;
  readonly sourceJournal: string;
}

export interface RepositoryWriteLease {
  readonly paths: RepositoryPrivatePaths;
  release(): void;
}

export type LeaseOutcome =
  | { readonly ok: true; readonly lease: RepositoryWriteLease }
  | { readonly ok: false; readonly message: string };

export function sha256(bytes: string | Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function minimalGitEnvironment(extra: Readonly<Record<string, string>> = {}): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    LANG: "C",
    LC_ALL: "C",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_OPTIONAL_LOCKS: "0",
    ...extra,
  };
  if (process.env["PATH"] !== undefined) environment["PATH"] = process.env["PATH"];
  return environment;
}

function git(
  root: string,
  args: readonly string[],
  options: { readonly env?: Readonly<Record<string, string>>; readonly input?: string | Buffer; readonly encoding?: "utf8" | "buffer" } = {},
): SpawnSyncReturns<string | Buffer> {
  const encoding = options.encoding ?? "utf8";
  return spawnSync("git", ["-C", root, "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false", ...args], {
    encoding: encoding === "buffer" ? "buffer" : "utf8",
    env: minimalGitEnvironment(options.env),
    input: options.input,
    maxBuffer: 64 * 1024 * 1024,
  }) as SpawnSyncReturns<string | Buffer>;
}

function text(result: SpawnSyncReturns<string | Buffer>): string | null {
  return result.status === 0 ? String(result.stdout ?? "").trim() : null;
}

export function safeRelativePath(path: string): boolean {
  return path.length > 0 && path.length <= 4096 && !isAbsolute(path) && !/[\\\0\r\n]/u.test(path)
    && path.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
}

export function repositoryPrivatePaths(corpusRoot: string): RepositoryPrivatePaths | null {
  const repositoryRoot = text(git(corpusRoot, ["rev-parse", "--show-toplevel"]));
  const directory = text(git(corpusRoot, ["rev-parse", "--path-format=absolute", "--git-path", "renown"]));
  if (repositoryRoot === null || directory === null || repositoryRoot === "" || directory === "") return null;
  return {
    repositoryRoot,
    directory,
    lock: join(directory, "semantic.lock"),
    semanticJournal: join(directory, "semantic-journal.json"),
    sourceJournal: join(directory, "source-journal.json"),
  };
}

function processAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export function acquireRepositoryWrite(corpusRoot: string): LeaseOutcome {
  const paths = repositoryPrivatePaths(corpusRoot);
  if (paths === null) return { ok: false, message: `Renown: "${corpusRoot}" is not inside a Git repository.` };
  mkdirSync(paths.directory, { recursive: true });
  if (existsSync(paths.lock)) {
    try {
      const owner = JSON.parse(readFileSync(paths.lock, "utf8")) as { pid?: number };
      if (typeof owner.pid === "number" && processAlive(owner.pid)) {
        return { ok: false, message: `Renown: another semantic write (process ${String(owner.pid)}) is active.` };
      }
      unlinkSync(paths.lock);
    } catch {
      return { ok: false, message: "Renown: the semantic-write lock is unreadable; inspect the repository's Git metadata." };
    }
  }
  try {
    const fd = openSync(paths.lock, "wx", 0o600);
    try {
      writeFileSync(fd, `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    return { ok: false, message: `Renown: could not acquire the semantic-write lock (${String(error)}).` };
  }
  return {
    ok: true,
    lease: {
      paths,
      release(): void {
        try { unlinkSync(paths.lock); } catch { /* Missing already means released. */ }
      },
    },
  };
}

function fsyncDirectory(path: string): void {
  let fd: number | null = null;
  try { fd = openSync(path, "r"); fsyncSync(fd); } catch { /* The containing file was still fsynced. */ }
  finally { if (fd !== null) closeSync(fd); }
}

export function writeAtomic(path: string, contents: string | Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = join(dirname(path), `.${randomBytes(12).toString("hex")}.tmp`);
  const fd = openSync(temporary, "wx", 0o600);
  try { writeFileSync(fd, contents); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temporary, path);
  fsyncDirectory(dirname(path));
}

export function gitText(root: string, args: readonly string[]): string | null {
  return text(git(root, args));
}

/** Exact stdout bytes from a hook-disabled, prompt-disabled Git plumbing read. */
export function gitBytes(root: string, args: readonly string[]): Buffer | null {
  const result = git(root, args, { encoding: "buffer" });
  return result.status === 0 && Buffer.isBuffer(result.stdout) ? result.stdout : null;
}

export function trackedPathIsClean(root: string, path: string, mustExist: boolean): boolean {
  if (!safeRelativePath(path)) return false;
  if (mustExist && git(root, ["ls-files", "--error-unmatch", "--", path]).status !== 0) return false;
  if (git(root, ["diff", "--cached", "--quiet", "--", path]).status !== 0) return false;
  return !mustExist || git(root, ["diff", "--quiet", "--", path]).status === 0;
}

export interface PlumbingCommitInput {
  readonly repositoryRoot: string;
  readonly privateDirectory: string;
  readonly baselineHead: string;
  readonly writes: readonly { readonly path: string; readonly bytes: Buffer; readonly existed: boolean }[];
  readonly message: string;
  readonly authorName: string;
  readonly authorEmail: string;
  readonly timestamp: string;
}

export type PlumbingCommitOutcome =
  | { readonly ok: true; readonly commit: string; readonly blobs: Readonly<Record<string, string>> }
  | { readonly ok: false; readonly message: string; readonly headMoved: boolean };

function gitFailure(result: SpawnSyncReturns<string | Buffer>, fallback: string): string {
  return String(result.stderr ?? "").trim() || result.error?.message || fallback;
}

function modeAtHead(root: string, head: string, path: string, existed: boolean): string | null {
  if (!existed) return "100644";
  const listing = text(git(root, ["ls-tree", head, "--", path]));
  const mode = listing?.split(/\s+/u, 1)[0];
  return mode === "100644" || mode === "100755" ? mode : null;
}

/**
 * Hook-free Git plumbing commit. Blob hashes are computed with `--no-filters`,
 * identity exists only in this process environment, and HEAD moves by CAS.
 */
export function commitWithPlumbing(input: PlumbingCommitInput): PlumbingCommitOutcome {
  const temporaryIndex = join(input.privateDirectory, `source-index-${randomBytes(12).toString("hex")}`);
  const identity = {
    GIT_INDEX_FILE: temporaryIndex,
    GIT_AUTHOR_NAME: input.authorName,
    GIT_AUTHOR_EMAIL: input.authorEmail,
    GIT_AUTHOR_DATE: input.timestamp,
    GIT_COMMITTER_NAME: input.authorName,
    GIT_COMMITTER_EMAIL: input.authorEmail,
    GIT_COMMITTER_DATE: input.timestamp,
  };
  try {
    const readTree = git(input.repositoryRoot, ["read-tree", input.baselineHead], { env: identity });
    if (readTree.status !== 0) return { ok: false, message: gitFailure(readTree, "git read-tree failed"), headMoved: false };
    const blobs: Record<string, string> = {};
    for (const write of input.writes) {
      const mode = modeAtHead(input.repositoryRoot, input.baselineHead, write.path, write.existed);
      if (mode === null) return { ok: false, message: `unsupported or missing Git mode for ${write.path}`, headMoved: false };
      const hashed = git(input.repositoryRoot, ["hash-object", "-w", "--no-filters", "--stdin"], { input: write.bytes, encoding: "buffer" });
      const blob = text(hashed);
      if (blob === null || !/^[0-9a-f]{40,64}$/u.test(blob)) return { ok: false, message: gitFailure(hashed, `git hash-object failed for ${write.path}`), headMoved: false };
      blobs[write.path] = blob;
      const update = git(input.repositoryRoot, ["update-index", "--add", "--cacheinfo", `${mode},${blob},${write.path}`], { env: identity });
      if (update.status !== 0) return { ok: false, message: gitFailure(update, `git update-index failed for ${write.path}`), headMoved: false };
    }
    const tree = text(git(input.repositoryRoot, ["write-tree"], { env: identity }));
    if (tree === null || !/^[0-9a-f]{40,64}$/u.test(tree)) return { ok: false, message: "git write-tree failed", headMoved: false };
    const committed = git(input.repositoryRoot, ["commit-tree", tree, "-p", input.baselineHead], { env: identity, input: input.message });
    const commit = text(committed);
    if (commit === null || !/^[0-9a-f]{40,64}$/u.test(commit)) return { ok: false, message: gitFailure(committed, "git commit-tree failed"), headMoved: false };
    const moved = git(input.repositoryRoot, ["update-ref", "HEAD", commit, input.baselineHead]);
    if (moved.status !== 0) return { ok: false, message: gitFailure(moved, "git update-ref compare-and-swap failed"), headMoved: false };

    // Bring only the committed entries in the user's real index to the new
    // HEAD. Unrelated staged entries keep their exact blob and stage values.
    for (const write of input.writes) {
      const mode = modeAtHead(input.repositoryRoot, commit, write.path, true);
      const blob = blobs[write.path];
      if (mode === null || blob === undefined) return { ok: false, message: `commit landed but ${write.path} could not refresh`, headMoved: true };
      const refresh = git(input.repositoryRoot, ["update-index", "--add", "--cacheinfo", `${mode},${blob},${write.path}`]);
      if (refresh.status !== 0) return { ok: false, message: gitFailure(refresh, `commit landed but index refresh failed for ${write.path}`), headMoved: true };
    }
    return { ok: true, commit, blobs: Object.freeze(blobs) };
  } finally {
    try { if (existsSync(temporaryIndex)) unlinkSync(temporaryIndex); } catch { /* best effort */ }
    try { if (existsSync(`${temporaryIndex}.lock`)) unlinkSync(`${temporaryIndex}.lock`); } catch { /* best effort */ }
  }
}

export function assertOwnedRegularFile(path: string): void {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Renown: ${path} is not a regular non-symlink file.`);
}
