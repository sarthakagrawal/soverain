import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";

import {
  acquireRepositoryWrite,
  commitWithPlumbing,
  gitText,
  repositoryPrivatePaths,
  safeRelativePath,
  sha256,
  trackedPathIsClean,
  writeAtomic,
} from "./coordinator.js";

interface OriginalFile {
  readonly path: string;
  readonly existed: boolean;
  readonly bytesBase64: string;
  readonly sha256: string | null;
}

interface SourceJournal {
  readonly schemaVersion: "renown/source-journal@1";
  readonly repositoryRoot: string;
  readonly corpusRoot: string;
  readonly baselineHead: string;
  readonly lockPath: string;
  readonly lockSha256: string;
  readonly paths: readonly string[];
  readonly originals: readonly OriginalFile[];
  readonly nextSha256: Readonly<Record<string, string>>;
}

export type SourceRecoveryAction = "none" | "finished" | "rolled-back" | "blocked";

export interface SourcePublicationInput {
  readonly corpusRoot: string;
  readonly baselineHead: string;
  readonly lockPath: string;
  readonly lockSha256: string;
  readonly writes: readonly { readonly path: string; readonly bytes: Buffer }[];
  readonly message: string;
  readonly authorName: string;
  readonly authorEmail: string;
  readonly timestamp: string;
  readonly beforeWrite?: () => void;
  readonly validateLocked?: () => void;
  readonly fault?: (point: "journal" | "first-write" | "all-writes" | "commit") => void;
}

export type SourcePublicationOutcome =
  | { readonly ok: true; readonly commit: string; readonly paths: readonly string[] }
  | { readonly ok: false; readonly code: string; readonly message: string };

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function capture(root: string, path: string): OriginalFile {
  const absolute = join(root, path);
  if (!existsSync(absolute)) return { path, existed: false, bytesBase64: "", sha256: null };
  const bytes = readFileSync(absolute);
  return { path, existed: true, bytesBase64: bytes.toString("base64"), sha256: sha256(bytes) };
}

function restore(root: string, originals: readonly OriginalFile[]): void {
  for (const original of originals) {
    const absolute = join(root, original.path);
    if (!original.existed) {
      if (existsSync(absolute)) unlinkSync(absolute);
    } else {
      writeAtomic(absolute, Buffer.from(original.bytesBase64, "base64"));
    }
  }
}

function headPathHash(root: string, path: string): string | null {
  const object = gitText(root, ["rev-parse", `HEAD:${path}`]);
  if (object === null) return null;
  const environment: NodeJS.ProcessEnv = { LANG: "C", LC_ALL: "C", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0" };
  if (process.env["PATH"] !== undefined) environment["PATH"] = process.env["PATH"];
  const content = spawnSync("git", ["-C", root, "-c", "core.hooksPath=/dev/null", "cat-file", "blob", object], {
    encoding: "buffer", env: environment, maxBuffer: 64 * 1024 * 1024,
  });
  return content.status === 0 && Buffer.isBuffer(content.stdout) ? sha256(content.stdout) : null;
}

function parseJournal(source: string, corpusRoot: string, repositoryRoot: string): SourceJournal | null {
  let parsed: unknown;
  try { parsed = JSON.parse(source) as unknown; } catch { return null; }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const value = parsed as Record<string, unknown>;
  if (value["schemaVersion"] !== "renown/source-journal@1" || value["corpusRoot"] !== corpusRoot
    || value["repositoryRoot"] !== repositoryRoot || typeof value["baselineHead"] !== "string"
    || !/^[0-9a-f]{40,64}$/u.test(value["baselineHead"]) || typeof value["lockPath"] !== "string"
    || !safeRelativePath(value["lockPath"]) || typeof value["lockSha256"] !== "string" || !/^[0-9a-f]{64}$/u.test(value["lockSha256"])
    || !Array.isArray(value["paths"]) || !Array.isArray(value["originals"]) || value["nextSha256"] === null
    || typeof value["nextSha256"] !== "object" || Array.isArray(value["nextSha256"])) return null;
  const paths = value["paths"] as unknown[];
  if (paths.some((path) => typeof path !== "string" || !safeRelativePath(path)) || new Set(paths).size !== paths.length) return null;
  const pathSet = new Set(paths as string[]);
  const next = value["nextSha256"] as Record<string, unknown>;
  if (Object.keys(next).length !== pathSet.size || Object.entries(next).some(([path, digest]) => !pathSet.has(path) || typeof digest !== "string" || !/^[0-9a-f]{64}$/u.test(digest))) return null;
  const originals: OriginalFile[] = [];
  for (const candidate of value["originals"] as unknown[]) {
    if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) return null;
    const original = candidate as Record<string, unknown>;
    if (typeof original["path"] !== "string" || !pathSet.has(original["path"]) || typeof original["existed"] !== "boolean"
      || typeof original["bytesBase64"] !== "string" || (original["sha256"] !== null && (typeof original["sha256"] !== "string" || !/^[0-9a-f]{64}$/u.test(original["sha256"])))) return null;
    const bytes = Buffer.from(original["bytesBase64"], "base64");
    if (bytes.toString("base64") !== original["bytesBase64"] || (original["existed"]
      ? sha256(bytes) !== original["sha256"] : original["bytesBase64"] !== "" || original["sha256"] !== null)) return null;
    originals.push({ path: original["path"], existed: original["existed"], bytesBase64: original["bytesBase64"], sha256: original["sha256"] as string | null });
  }
  if (originals.length !== paths.length || new Set(originals.map((entry) => entry.path)).size !== paths.length) return null;
  return {
    schemaVersion: "renown/source-journal@1", repositoryRoot, corpusRoot,
    baselineHead: value["baselineHead"], lockPath: value["lockPath"], lockSha256: value["lockSha256"],
    paths: paths as string[], originals, nextSha256: next as Record<string, string>,
  };
}

/** Recover only from hash-unambiguous states; otherwise certified writes stay blocked. */
export function recoverSourcePublication(corpusRoot: string): { readonly recovered: boolean; readonly action: SourceRecoveryAction } {
  const paths = repositoryPrivatePaths(corpusRoot);
  if (paths === null || !existsSync(paths.sourceJournal)) return { recovered: false, action: "none" };
  const journal = parseJournal(readFileSync(paths.sourceJournal, "utf8"), corpusRoot, paths.repositoryRoot);
  if (journal === null) return { recovered: false, action: "blocked" };
  const lock = join(paths.repositoryRoot, journal.lockPath);
  if (!existsSync(lock) || sha256(readFileSync(lock)) !== journal.lockSha256) return { recovered: false, action: "blocked" };
  const headMatchesNext = journal.paths.every((path) => headPathHash(paths.repositoryRoot, path) === journal.nextSha256[path]);
  if (headMatchesNext) {
    // Refreshing the real index can be retried safely and leaves unrelated
    // staged entries untouched.
    for (const path of journal.paths) {
      const object = gitText(paths.repositoryRoot, ["rev-parse", `HEAD:${path}`]);
      const listing = gitText(paths.repositoryRoot, ["ls-tree", "HEAD", "--", path]);
      const mode = listing?.split(/\s+/u, 1)[0];
      if (object === null || (mode !== "100644" && mode !== "100755")
        || gitText(paths.repositoryRoot, ["update-index", "--add", "--cacheinfo", `${mode},${object},${path}`]) === null) {
        return { recovered: false, action: "blocked" };
      }
    }
    unlinkSync(paths.sourceJournal);
    return { recovered: true, action: "finished" };
  }
  if (gitText(paths.repositoryRoot, ["rev-parse", "HEAD"]) !== journal.baselineHead) return { recovered: false, action: "blocked" };
  const headMatchesOriginal = journal.originals.every((original) => headPathHash(paths.repositoryRoot, original.path) === original.sha256);
  const worktreeRecoverable = journal.originals.every((original) => {
    const absolute = join(paths.repositoryRoot, original.path);
    const current = existsSync(absolute) ? sha256(readFileSync(absolute)) : null;
    return current === original.sha256 || current === journal.nextSha256[original.path];
  });
  if (!headMatchesOriginal || !worktreeRecoverable) return { recovered: false, action: "blocked" };
  try { restore(paths.repositoryRoot, journal.originals); } catch { return { recovered: false, action: "blocked" }; }
  unlinkSync(paths.sourceJournal);
  return { recovered: true, action: "rolled-back" };
}

export function runSourcePublication(input: SourcePublicationInput): SourcePublicationOutcome {
  const paths = repositoryPrivatePaths(input.corpusRoot);
  if (paths === null) return { ok: false, code: "TX_REPOSITORY", message: "corpus root is not in a Git repository" };
  const recovery = recoverSourcePublication(input.corpusRoot);
  if (recovery.action === "blocked") return { ok: false, code: "TX_RECOVERY", message: "source transaction recovery is blocked" };
  const acquired = acquireRepositoryWrite(input.corpusRoot);
  if (!acquired.ok) return { ok: false, code: "TX_BUSY", message: acquired.message };
  try {
    if (!/^[0-9a-f]{40,64}$/u.test(input.baselineHead) || !/^[0-9a-f]{64}$/u.test(input.lockSha256)
      || !safeRelativePath(input.lockPath) || input.writes.length !== 2
      || input.writes.some((write) => !safeRelativePath(write.path))
      || new Set(input.writes.map((write) => write.path)).size !== input.writes.length) {
      return { ok: false, code: "TX_INPUT", message: "source transaction inputs are invalid" };
    }
    if (gitText(paths.repositoryRoot, ["rev-parse", "HEAD"]) !== input.baselineHead) {
      return { ok: false, code: "TX_STALE", message: "repository HEAD changed before publication" };
    }
    const lockAbsolute = join(paths.repositoryRoot, input.lockPath);
    if (!existsSync(lockAbsolute) || sha256(readFileSync(lockAbsolute)) !== input.lockSha256) {
      return { ok: false, code: "TX_LOCK", message: "identity lock bytes changed before publication" };
    }
    input.beforeWrite?.();
    input.validateLocked?.();
    const originals = input.writes.map((write) => capture(paths.repositoryRoot, write.path));
    for (const original of originals) {
      if (!trackedPathIsClean(paths.repositoryRoot, original.path, original.existed)) {
        return { ok: false, code: "TX_DIRTY", message: `publication target ${original.path} is untracked or dirty` };
      }
    }
    const journal: SourceJournal = {
      schemaVersion: "renown/source-journal@1",
      repositoryRoot: paths.repositoryRoot,
      corpusRoot: input.corpusRoot,
      baselineHead: input.baselineHead,
      lockPath: input.lockPath,
      lockSha256: input.lockSha256,
      paths: input.writes.map((write) => write.path),
      originals,
      nextSha256: Object.fromEntries(input.writes.map((write) => [write.path, sha256(write.bytes)])),
    };
    writeAtomic(paths.sourceJournal, `${canonicalJson(journal)}\n`);
    let committed = false;
    try {
      input.fault?.("journal");
      for (const [index, write] of input.writes.entries()) {
        const original = originals[index]!;
        const absolute = join(paths.repositoryRoot, write.path);
        const current = existsSync(absolute) ? sha256(readFileSync(absolute)) : null;
        if (current !== original.sha256) throw new Error(`target ${write.path} changed after preflight`);
        writeAtomic(absolute, write.bytes);
        if (index === 0) input.fault?.("first-write");
      }
      input.fault?.("all-writes");
      const lockAfter = existsSync(lockAbsolute) ? sha256(readFileSync(lockAbsolute)) : null;
      if (lockAfter !== input.lockSha256) throw new Error("identity lock changed during publication");
      const outcome = commitWithPlumbing({
        repositoryRoot: paths.repositoryRoot,
        privateDirectory: paths.directory,
        baselineHead: input.baselineHead,
        writes: input.writes.map((write, index) => ({ ...write, existed: originals[index]!.existed })),
        message: input.message,
        authorName: input.authorName,
        authorEmail: input.authorEmail,
        timestamp: input.timestamp,
      });
      committed = outcome.ok || outcome.headMoved;
      if (!outcome.ok) throw new Error(outcome.message);
      input.fault?.("commit");
      unlinkSync(paths.sourceJournal);
      return { ok: true, commit: outcome.commit, paths: journal.paths };
    } catch (error) {
      if (committed) return { ok: false, code: "TX_RECOVERY", message: `publication committed but needs recovery (${String(error)})` };
      const head = gitText(paths.repositoryRoot, ["rev-parse", "HEAD"]);
      if (head !== input.baselineHead) return { ok: false, code: "TX_RECOVERY", message: `repository moved during publication (${String(error)})` };
      try {
        restore(paths.repositoryRoot, originals);
        if (existsSync(paths.sourceJournal)) unlinkSync(paths.sourceJournal);
        return { ok: false, code: "TX_ROLLBACK", message: `publication rolled back (${String(error)})` };
      } catch (rollbackError) {
        return { ok: false, code: "TX_RECOVERY", message: `publication rollback needs recovery (${String(error)}; ${String(rollbackError)})` };
      }
    }
  } finally {
    acquired.lease.release();
  }
}
