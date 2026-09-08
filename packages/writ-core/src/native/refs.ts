/**
 * A native git reference store: loose ref files, packed-refs (read AND
 * rewrite), and git's own transient `<ref>.lock` protocol, implemented
 * directly against the filesystem. No subprocess is ever spawned — no `git`
 * binary, no `child_process` — on any read or write path.
 *
 * See packages/writ-core/test/native/refs.test.ts for the acceptance
 * criteria this file exists to satisfy.
 */
import {
  closeSync,
  fsyncSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { syncDirectory } from "./durable.js";
import { dirname, join, resolve } from "node:path";

const STALE_LOCK_MS = 30_000;
const MAX_LOCK_ATTEMPTS = 8;
const INITIAL_BACKOFF_MS = 5;

/** Synchronous sleep with no subprocess involved: blocks via Atomics.wait. */
function sleepSync(ms: number): void {
  const sab = new SharedArrayBuffer(4);
  const view = new Int32Array(sab);
  Atomics.wait(view, 0, 0, ms);
}

function errorCode(err: unknown): string | undefined {
  return (err as { code?: string } | null)?.code;
}

/**
 * If `gitDir` is itself a file (the linked-worktree `.git` pointer, e.g.
 * `gitdir: /repo/.git/worktrees/wt`), resolves and returns the path it
 * points at. Returns null when `gitDir` is a real directory (or missing).
 */
function readGitdirPointer(gitDir: string): string | null {
  let isFile: boolean;
  try {
    isFile = statSync(gitDir).isFile();
  } catch {
    return null;
  }
  if (!isFile) return null;
  const contents = readFileSync(gitDir, "utf8").trim();
  const match = /^gitdir:\s*(.+)$/.exec(contents);
  const pointee = (match?.[1] ?? contents).trim();
  return resolve(dirname(gitDir), pointee);
}

/** Resolves the repository's COMMON git directory, without a subprocess. */
function resolveCommonGitDir(gitDir: string): string {
  const actual = readGitdirPointer(gitDir) ?? gitDir;
  const commondirFile = join(actual, "commondir");
  if (existsSync(commondirFile)) {
    const pointee = readFileSync(commondirFile, "utf8").trim();
    return resolve(actual, pointee);
  }
  return actual;
}

/** Per-chain pending refs have exactly one writer by construction. */
function isAutoBreakableRef(name: string): boolean {
  return name.startsWith("refs/writ/pending/");
}

/** Parses one packed-refs content line; null for comments/peeled/blank lines. */
function parsePackedRefsLine(line: string): { oid: string; name: string } | null {
  if (line.length === 0 || line.startsWith("#") || line.startsWith("^")) return null;
  const spaceIdx = line.indexOf(" ");
  if (spaceIdx === -1) return null;
  return { oid: line.slice(0, spaceIdx), name: line.slice(spaceIdx + 1).trim() };
}

export class RefCasError extends Error {
  ref: string;
  expected: string | null;
  found: string | null;

  constructor(ref: string, expected: string | null, found: string | null) {
    super(
      `ref CAS mismatch on ${ref}: expected ${expected === null ? "null" : expected}, found ${
        found === null ? "null" : found
      }`,
    );
    this.name = "RefCasError";
    this.ref = ref;
    this.expected = expected;
    this.found = found;
  }
}

export class RefStore {
  readonly commonGitDir: string;

  constructor(gitDir: string) {
    this.commonGitDir = resolveCommonGitDir(gitDir);
  }

  private assertNamespace(name: string): void {
    if (!name.startsWith("refs/writ/")) {
      throw new Error(`refusing ref outside refs/writ/: ${name}`);
    }
  }

  private readLoose(name: string): string | null {
    const loosePath = join(this.commonGitDir, name);
    if (!existsSync(loosePath)) return null;
    const contents = readFileSync(loosePath, "utf8").trim();
    return contents.length > 0 ? contents : null;
  }

  private readPacked(name: string): string | null {
    const packedPath = join(this.commonGitDir, "packed-refs");
    if (!existsSync(packedPath)) return null;
    const contents = readFileSync(packedPath, "utf8");
    for (const line of contents.split("\n")) {
      const parsed = parsePackedRefsLine(line);
      if (parsed && parsed.name === name) return parsed.oid;
    }
    return null;
  }

  private readInternal(name: string): string | null {
    return this.readLoose(name) ?? this.readPacked(name);
  }

  read(name: string): string | null {
    this.assertNamespace(name);
    return this.readInternal(name);
  }

  update(
    name: string,
    next: string | null,
    expectedOld: string | null,
  ): { brokeStaleLock?: boolean } | undefined {
    this.assertNamespace(name);
    const refPath = join(this.commonGitDir, name);
    const lockPath = `${refPath}.lock`;
    mkdirSync(dirname(refPath), { recursive: true });

    const { fd, brokeStaleLock } = this.acquireLock(name, lockPath);
    let fdOpen = true;
    const closeFd = (): void => {
      if (fdOpen) {
        fdOpen = false;
        try {
          closeSync(fd);
        } catch {
          /* already closed */
        }
      }
    };
    const discardLock = (): void => {
      closeFd();
      try {
        unlinkSync(lockPath);
      } catch {
        /* already gone */
      }
    };

    try {
      const found = this.readInternal(name);
      if (found !== expectedOld) {
        // Narrowing: the value is already what the caller wants — this is the
        // motion already taken by a previous attempt of the same request, not
        // a mismatch.
        if (found === next) {
          discardLock();
          return brokeStaleLock ? { brokeStaleLock } : undefined;
        }
        throw new RefCasError(name, expectedOld, found);
      }

      if (next === null) {
        // Retirement: drop the loose file (if any) and rewrite packed-refs so
        // a packed entry can never resurrect the value on a later read.
        closeFd();
        if (existsSync(refPath)) unlinkSync(refPath);
        this.rewritePackedRefsRemoving(name);
        syncDirectory(dirname(refPath));
        try {
          unlinkSync(lockPath);
        } catch {
          /* already gone */
        }
      } else {
        writeSync(fd, `${next}\n`);
        fsyncSync(fd);
        closeFd();
        renameSync(lockPath, refPath);
        syncDirectory(dirname(refPath));
      }
      return brokeStaleLock ? { brokeStaleLock } : undefined;
    } catch (err) {
      discardLock();
      throw err;
    }
  }

  list(prefix: string): Array<{ name: string; oid: string }> {
    const results = new Map<string, string>();
    this.walkLoose(join(this.commonGitDir, prefix), prefix, results);

    const packedPath = join(this.commonGitDir, "packed-refs");
    if (existsSync(packedPath)) {
      const contents = readFileSync(packedPath, "utf8");
      for (const line of contents.split("\n")) {
        const parsed = parsePackedRefsLine(line);
        if (parsed && parsed.name.startsWith(prefix) && !results.has(parsed.name)) {
          results.set(parsed.name, parsed.oid);
        }
      }
    }

    return Array.from(results.entries())
      .map(([name, oid]) => ({ name, oid }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  private walkLoose(dir: string, namePrefix: string, out: Map<string, string>): void {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        this.walkLoose(full, `${namePrefix}${entry.name}/`, out);
        continue;
      }
      if (entry.name.endsWith(".lock")) continue;
      const contents = readFileSync(full, "utf8").trim();
      if (contents.length === 0) continue;
      const name = `${namePrefix}${entry.name}`;
      if (!out.has(name)) out.set(name, contents);
    }
  }

  /**
   * Takes `<lockPath>` with O_CREAT|O_EXCL. Failing to take it is contention:
   * retried up to MAX_LOCK_ATTEMPTS with exponential backoff from
   * INITIAL_BACKOFF_MS. A lock older than STALE_LOCK_MS is either broken
   * automatically (per-chain pending refs — exactly one writer by
   * construction) or surfaced as an error naming the clearing command
   * (shared lineage refs and everything else — never auto-broken).
   */
  private acquireLock(name: string, lockPath: string): { fd: number; brokeStaleLock: boolean } {
    let brokeStaleLock = false;
    let delayMs = INITIAL_BACKOFF_MS;

    for (let attempt = 1; attempt <= MAX_LOCK_ATTEMPTS; attempt++) {
      try {
        const fd = openSync(lockPath, "wx");
        return { fd, brokeStaleLock };
      } catch (err) {
        if (errorCode(err) !== "EEXIST") throw err;
      }

      let ageMs: number | null = null;
      try {
        ageMs = Date.now() - statSync(lockPath).mtimeMs;
      } catch {
        ageMs = null; // vanished between our EEXIST and stat -- just retry
      }

      if (ageMs !== null && ageMs > STALE_LOCK_MS) {
        if (isAutoBreakableRef(name)) {
          try {
            unlinkSync(lockPath);
          } catch {
            /* raced with another breaker; fall through and retry the open */
          }
          brokeStaleLock = true;
          continue;
        }
        const ageSec = (ageMs / 1000).toFixed(1);
        throw new Error(
          `ref ${name} is blocked by a stale lock (${ageSec}s old, ${lockPath}); ` +
            `run \`writ unlock ${name}\` to clear it`,
        );
      }

      if (attempt < MAX_LOCK_ATTEMPTS) {
        sleepSync(delayMs);
        delayMs *= 2;
      }
    }

    throw new Error(`contention: could not acquire lock for ref ${name} after ${MAX_LOCK_ATTEMPTS} attempts`);
  }

  /** Same contention retry as acquireLock, without the stale-break/surface split. */
  private acquireSimpleLock(lockPath: string): number {
    let delayMs = INITIAL_BACKOFF_MS;
    for (let attempt = 1; attempt <= MAX_LOCK_ATTEMPTS; attempt++) {
      try {
        return openSync(lockPath, "wx");
      } catch (err) {
        if (errorCode(err) !== "EEXIST") throw err;
      }
      if (attempt < MAX_LOCK_ATTEMPTS) {
        sleepSync(delayMs);
        delayMs *= 2;
      }
    }
    throw new Error(`contention: could not acquire lock at ${lockPath} after ${MAX_LOCK_ATTEMPTS} attempts`);
  }

  /**
   * Rewrites packed-refs with the line for `refName` removed (and its
   * peeled `^` line, if it had one), preserving every other line and the
   * header comment verbatim. No-op if packed-refs does not exist.
   */
  private rewritePackedRefsRemoving(refName: string): void {
    const packedPath = join(this.commonGitDir, "packed-refs");
    if (!existsSync(packedPath)) return;

    const packedLockPath = `${packedPath}.lock`;
    const fd = this.acquireSimpleLock(packedLockPath);
    try {
      const original = readFileSync(packedPath, "utf8");
      const endsWithNewline = original.endsWith("\n");
      const lines = (endsWithNewline ? original.slice(0, -1) : original).split("\n");

      const kept: string[] = [];
      let dropNextPeeled = false;
      for (const line of lines) {
        if (line.startsWith("^")) {
          if (dropNextPeeled) {
            dropNextPeeled = false;
          } else {
            kept.push(line);
          }
          continue;
        }
        dropNextPeeled = false;
        const parsed = parsePackedRefsLine(line);
        if (parsed && parsed.name === refName) {
          dropNextPeeled = true;
          continue;
        }
        kept.push(line);
      }

      const output = kept.join("\n") + (endsWithNewline ? "\n" : "");
      writeSync(fd, output);
    } finally {
      closeSync(fd);
    }
    renameSync(packedLockPath, packedPath);
  }
}
