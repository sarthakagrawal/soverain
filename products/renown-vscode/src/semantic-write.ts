import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

import { markdownProfile, parseDocument } from "../../../packages/renown-core/src/index.ts";
import {
  mergeRegistryLayers,
  parseRegistryFile,
  type RegistryEnvironment,
} from "../../../packages/renown-index/src/registry.ts";
import {
  computeLock,
  encodeLock,
  parseLock,
  readCard,
  type CardOutcome,
} from "../../../packages/renown-identity/src/index.ts";

export const SEMANTIC_META_SCHEMA = "renown-semantic-write/1";
const BOT_NAME = "Renown Bot";
const BOT_EMAIL = "renown-bot@localhost";

export interface SemanticFileWrite {
  readonly path: string;
  readonly contents: string;
  readonly role: "registry" | "card" | "lock" | "migration";
}

export interface SemanticWriteRequest {
  readonly subject: string;
  readonly writes: readonly SemanticFileWrite[];
  readonly operation: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean | null>>;
}

export type SemanticWriteFailureReason =
  | "not-repository"
  | "busy"
  | "dirty-target"
  | "invalid-path"
  | "invalid-registry"
  | "invalid-card"
  | "invalid-lock"
  | "missing-identity"
  | "write-failed"
  | "git-failed";

export type SemanticWriteOutcome =
  | { readonly ok: true; readonly commit: string; readonly paths: readonly string[]; readonly registryDigest: string }
  | { readonly ok: false; readonly reason: SemanticWriteFailureReason; readonly message: string };

interface OriginalFile {
  readonly path: string;
  readonly existed: boolean;
  readonly bytesBase64: string;
  readonly sha256: string | null;
}

interface SemanticJournal {
  readonly schema: "renown-semantic-journal/1";
  readonly corpusRoot: string;
  readonly baselineHead: string;
  readonly originals: readonly OriginalFile[];
  readonly paths: readonly string[];
  readonly nextSha256: Readonly<Record<string, string>>;
}

interface PrivatePaths {
  readonly directory: string;
  readonly lock: string;
  readonly journal: string;
}

function sha256(bytes: string | Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
}

function git(corpusRoot: string, args: readonly string[], extraEnv: Readonly<Record<string, string>> = {}): ReturnType<typeof spawnSync> {
  return spawnSync("git", ["-C", corpusRoot, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...extraEnv },
  });
}

function gitText(corpusRoot: string, args: readonly string[]): string | null {
  const result = git(corpusRoot, args);
  return result.status === 0 ? String(result.stdout ?? "").trim() : null;
}

function repositoryRoot(corpusRoot: string): string | null {
  return gitText(corpusRoot, ["rev-parse", "--show-toplevel"]);
}

function privatePaths(corpusRoot: string): PrivatePaths | null {
  const gitPath = gitText(corpusRoot, ["rev-parse", "--path-format=absolute", "--git-path", "renown"]);
  if (gitPath === null || gitPath.length === 0) return null;
  return { directory: gitPath, lock: join(gitPath, "semantic.lock"), journal: join(gitPath, "semantic-journal.json") };
}

function safeRelativePath(path: string): boolean {
  if (path.length === 0 || isAbsolute(path) || path.includes("\\")) return false;
  return path.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
}

function fsyncDirectory(path: string): void {
  let fd: number | null = null;
  try {
    fd = openSync(path, "r");
    fsyncSync(fd);
  } catch {
    // Some platforms/filesystems do not admit directory fsync. The file data
    // itself has already been flushed, so this remains an atomic rename.
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

function writeAtomic(path: string, contents: string | Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = join(dirname(path), `.${randomBytes(12).toString("hex")}.tmp`);
  const fd = openSync(temporary, "wx", 0o600);
  try {
    writeFileSync(fd, contents);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(temporary, path);
  fsyncDirectory(dirname(path));
}

function captureOriginal(corpusRoot: string, path: string): OriginalFile {
  const absolute = join(corpusRoot, path);
  if (!existsSync(absolute)) return { path, existed: false, bytesBase64: "", sha256: null };
  const bytes = readFileSync(absolute);
  return { path, existed: true, bytesBase64: bytes.toString("base64"), sha256: sha256(bytes) };
}

function restoreOriginals(corpusRoot: string, originals: readonly OriginalFile[]): void {
  for (const original of originals) {
    const absolute = join(corpusRoot, original.path);
    if (!original.existed) {
      if (existsSync(absolute)) unlinkSync(absolute);
      continue;
    }
    writeAtomic(absolute, Buffer.from(original.bytesBase64, "base64"));
  }
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquire(paths: PrivatePaths): { readonly ok: true; release(): void } | { readonly ok: false; readonly message: string } {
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
    writeFileSync(fd, `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`);
    fsyncSync(fd);
    closeSync(fd);
  } catch (error) {
    return { ok: false, message: `Renown: could not acquire the semantic-write lock (${String(error)}).` };
  }
  return {
    ok: true,
    release(): void {
      try {
        unlinkSync(paths.lock);
      } catch {
        // A missing lock already means released.
      }
    },
  };
}

type RecoveryAction = "none" | "finished" | "rolled-back" | "blocked";

function parseJournal(source: string, corpusRoot: string): SemanticJournal | null {
  let raw: unknown;
  try { raw = JSON.parse(source); } catch { return null; }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (value.schema !== "renown-semantic-journal/1" || value.corpusRoot !== corpusRoot || typeof value.baselineHead !== "string" || !/^[0-9a-f]{40,64}$/.test(value.baselineHead) || !Array.isArray(value.paths) || !Array.isArray(value.originals) || typeof value.nextSha256 !== "object" || value.nextSha256 === null || Array.isArray(value.nextSha256)) return null;
  const paths = value.paths;
  if (paths.some((path) => typeof path !== "string" || !safeRelativePath(path)) || new Set(paths).size !== paths.length) return null;
  const pathSet = new Set(paths as string[]);
  const next = value.nextSha256 as Record<string, unknown>;
  if (Object.keys(next).length !== pathSet.size || Object.entries(next).some(([path, digest]) => !pathSet.has(path) || typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest))) return null;
  const originals: OriginalFile[] = [];
  for (const candidate of value.originals) {
    if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) return null;
    const original = candidate as Record<string, unknown>;
    if (typeof original.path !== "string" || !pathSet.has(original.path) || typeof original.existed !== "boolean" || typeof original.bytesBase64 !== "string" || (original.sha256 !== null && (typeof original.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(original.sha256)))) return null;
    const bytes = Buffer.from(original.bytesBase64, "base64");
    if (bytes.toString("base64") !== original.bytesBase64 || (original.existed ? sha256(bytes) !== original.sha256 : original.bytesBase64 !== "" || original.sha256 !== null)) return null;
    originals.push({ path: original.path, existed: original.existed, bytesBase64: original.bytesBase64, sha256: original.sha256 as string | null });
  }
  if (originals.length !== pathSet.size || new Set(originals.map((original) => original.path)).size !== pathSet.size) return null;
  return { schema: "renown-semantic-journal/1", corpusRoot, baselineHead: value.baselineHead, originals, paths: paths as string[], nextSha256: next as Record<string, string> };
}

function headPathHash(corpusRoot: string, path: string): string | null {
  const result = spawnSync("git", ["-C", corpusRoot, "show", `HEAD:${path}`], { encoding: "buffer" });
  return result.status === 0 ? sha256(Buffer.from(result.stdout ?? [])) : null;
}

/** Finish or roll back only when exact target hashes make the action unambiguous. */
export function recoverSemanticTransaction(corpusRoot: string): { readonly recovered: boolean; readonly action: RecoveryAction } {
  const paths = privatePaths(corpusRoot);
  if (paths === null || !existsSync(paths.journal)) return { recovered: false, action: "none" };
  const journal = parseJournal(readFileSync(paths.journal, "utf8"), corpusRoot);
  if (journal === null) return { recovered: false, action: "blocked" };
  const headMatchesNext = journal.paths.every((path) => headPathHash(corpusRoot, path) === journal.nextSha256[path]);
  if (headMatchesNext) {
    unlinkSync(paths.journal);
    return { recovered: true, action: "finished" };
  }
  const headMatchesOriginal = journal.originals.every((original) => headPathHash(corpusRoot, original.path) === original.sha256);
  const worktreeRecoverable = journal.originals.every((original) => {
    const absolute = join(corpusRoot, original.path);
    const current = existsSync(absolute) ? sha256(readFileSync(absolute)) : null;
    return current === original.sha256 || current === journal.nextSha256[original.path];
  });
  if (!headMatchesOriginal || !worktreeRecoverable) return { recovered: false, action: "blocked" };
  try { restoreOriginals(journal.corpusRoot, journal.originals); } catch { return { recovered: false, action: "blocked" }; }
  unlinkSync(paths.journal);
  return { recovered: true, action: "rolled-back" };
}

function registryEnvironment(text: string): { readonly ok: true; readonly environment: RegistryEnvironment } | { readonly ok: false; readonly message: string } {
  const parsed = parseRegistryFile(text);
  if (!parsed.ok) return { ok: false, message: parsed.errors.map((error) => `${error.path}: ${error.message}`).join("; ") };
  const merged = mergeRegistryLayers([parsed.layer]);
  if (!merged.ok) return { ok: false, message: merged.errors.map((error) => `${error.path}: ${error.message}`).join("; ") };
  return { ok: true, environment: merged.environment };
}

function placeholderCard(source: string): boolean {
  return /^(?:#!renown\/1\.1\n)?# [^\n]+\n\nCurrent definition:\n\nundefined\n$/.test(source);
}

export function validateAndAddLock(
  corpusRoot: string,
  requested: readonly SemanticFileWrite[],
): { readonly ok: true; readonly writes: readonly SemanticFileWrite[]; readonly registryDigest: string } | { readonly ok: false; readonly reason: SemanticWriteFailureReason; readonly message: string } {
  const byPath = new Map(requested.map((write) => [write.path, write]));
  const registryText = byPath.get("renown-registry.json")?.contents ?? readFileSync(join(corpusRoot, "renown-registry.json"), "utf8");
  const environmentOutcome = registryEnvironment(registryText);
  if (!environmentOutcome.ok) return { ok: false, reason: "invalid-registry", message: `Renown: prospective registry is invalid (${environmentOutcome.message}).` };
  const environment = environmentOutcome.environment;
  const declarations = [
    ...[...environment.entities.values()].map((value) => ({ handle: value.handle, card: value.card })),
    ...[...environment.propositions.values()].flatMap((value) => (value.card === null ? [] : [{ handle: value.handle, card: value.card }])),
  ];
  const handleByCard = new Map(declarations.map((declaration) => [declaration.card, declaration.handle]));

  for (const write of requested.filter((candidate) => candidate.role === "card")) {
    const parsed = parseDocument(write.contents, { documentId: write.path as never, profile: markdownProfile });
    if (!parsed.ok) return { ok: false, reason: "invalid-card", message: `Renown: prospective card "${write.path}" does not parse.` };
    const handle = handleByCard.get(write.path) ?? write.path.split("/").at(-1)?.replace(/\.rn$/, "") ?? "";
    const card = readCard(write.contents, write.path, handle as never, environment);
    if (!card.ok && !placeholderCard(write.contents)) {
      return { ok: false, reason: "invalid-card", message: `Renown: prospective card "${write.path}" fails identity validation.` };
    }
  }

  const cardOutcomes: CardOutcome[] = [];
  for (const declaration of declarations) {
    const source = byPath.get(declaration.card)?.contents ?? (existsSync(join(corpusRoot, declaration.card)) ? readFileSync(join(corpusRoot, declaration.card), "utf8") : null);
    if (source === null) continue;
    cardOutcomes.push(readCard(source, declaration.card, declaration.handle, environment));
  }
  const lockText = encodeLock(computeLock(cardOutcomes, environment));
  if (!parseLock(lockText).ok) return { ok: false, reason: "invalid-lock", message: "Renown: prospective lock failed its canonical schema." };
  const writes = [...requested.filter((write) => write.path !== ".renown/lock.json"), { path: ".renown/lock.json", contents: lockText, role: "lock" as const }];
  return { ok: true, writes, registryDigest: environment.digest };
}

export function repositoryHumanIdentity(corpusRoot: string): { readonly name: string; readonly email: string } | null {
  const name = gitText(corpusRoot, ["config", "--get", "user.name"]);
  const email = gitText(corpusRoot, ["config", "--get", "user.email"]);
  return name === null || name.length === 0 || email === null || email.length === 0 ? null : { name, email };
}

export function setRepositoryHumanIdentity(corpusRoot: string, name: string, email: string): boolean {
  return git(corpusRoot, ["config", "--local", "user.name", name]).status === 0
    && git(corpusRoot, ["config", "--local", "user.email", email]).status === 0;
}

export function repositoryJudgmentAuthor(corpusRoot: string): string | null {
  return gitText(corpusRoot, ["config", "--local", "--get", "renown.judgmentAuthor"]);
}

export function setRepositoryJudgmentAuthor(corpusRoot: string, author: string): boolean {
  return git(corpusRoot, ["config", "--local", "renown.judgmentAuthor", author]).status === 0;
}

function targetIsDirty(corpusRoot: string, path: string, existed: boolean): boolean {
  if (existed && git(corpusRoot, ["ls-files", "--error-unmatch", "--", path]).status !== 0) return true;
  const staged = git(corpusRoot, ["diff", "--cached", "--quiet", "--", path]);
  if (staged.status !== 0) return true;
  if (!existed) return false;
  return git(corpusRoot, ["diff", "--quiet", "--", path]).status !== 0;
}

function commitWithTemporaryIndex(
  corpusRoot: string,
  privateDir: string,
  paths: readonly string[],
  message: string,
): { readonly ok: true; readonly commit: string } | { readonly ok: false; readonly message: string } {
  const index = join(privateDir, `semantic-index-${randomBytes(10).toString("hex")}`);
  const environment = {
    GIT_INDEX_FILE: index,
    GIT_AUTHOR_NAME: BOT_NAME,
    GIT_AUTHOR_EMAIL: BOT_EMAIL,
  };
  try {
    const readTree = git(corpusRoot, ["read-tree", "HEAD"], environment);
    if (readTree.status !== 0) return { ok: false, message: String(readTree.stderr ?? "").trim() || "git read-tree failed" };
    const add = git(corpusRoot, ["add", "--", ...paths], environment);
    if (add.status !== 0) return { ok: false, message: String(add.stderr ?? "").trim() || "git add failed" };
    const commit = git(corpusRoot, ["commit", "--quiet", "-m", message], environment);
    if (commit.status !== 0) return { ok: false, message: String(commit.stderr ?? "").trim() || "git commit failed" };
    // HEAD moved while the user's real index intentionally stayed untouched.
    // Refresh only the committed paths so they remain logically clean against
    // the new HEAD; unrelated staged entries retain their exact blobs.
    const refreshRealIndex = git(corpusRoot, ["reset", "--quiet", "HEAD", "--", ...paths]);
    if (refreshRealIndex.status !== 0) return { ok: false, message: String(refreshRealIndex.stderr ?? "").trim() || "commit landed but target index refresh failed" };
    const head = gitText(corpusRoot, ["rev-parse", "HEAD"]);
    return head === null ? { ok: false, message: "commit landed but HEAD could not be resolved" } : { ok: true, commit: head };
  } finally {
    if (existsSync(index)) unlinkSync(index);
    if (existsSync(`${index}.lock`)) unlinkSync(`${index}.lock`);
  }
}

/**
 * Repository-scoped, journaled semantic publication. The real index is never
 * touched: a temporary index gives hooks/signing a normal `git commit` while
 * preserving unrelated staged work byte-for-byte.
 */
export function runSemanticWrite(corpusRoot: string, request: SemanticWriteRequest): SemanticWriteOutcome {
  const repoRoot = repositoryRoot(corpusRoot);
  const paths = privatePaths(corpusRoot);
  if (repoRoot === null || paths === null) return { ok: false, reason: "not-repository", message: `Renown: "${corpusRoot}" is not inside a Git repository.` };
  const recovery = recoverSemanticTransaction(corpusRoot);
  if (recovery.action === "blocked") return { ok: false, reason: "busy", message: "Renown: semantic recovery is blocked by an invalid journal or conflicting target changes; inspect the repository's Git metadata." };
  const acquired = acquire(paths);
  if (!acquired.ok) return { ok: false, reason: "busy", message: acquired.message };
  try {
    if (request.writes.length === 0) return { ok: false, reason: "write-failed", message: "Renown: the semantic transaction contains no writes." };
    if (request.writes.some((write) => !safeRelativePath(write.path))) {
      return { ok: false, reason: "invalid-path", message: "Renown: a semantic target is absolute or traverses outside the corpus." };
    }
    const identity = repositoryHumanIdentity(corpusRoot);
    if (identity === null) return { ok: false, reason: "missing-identity", message: "Renown: configure repository-local Git user.name and user.email before semantic writes." };
    const validated = validateAndAddLock(corpusRoot, request.writes);
    if (!validated.ok) return validated;
    const relativePaths = [...new Set(validated.writes.map((write) => write.path))].sort();
    const originals = relativePaths.map((path) => captureOriginal(corpusRoot, path));
    for (const original of originals) {
      if (targetIsDirty(corpusRoot, original.path, original.existed)) {
        return { ok: false, reason: "dirty-target", message: `Renown: semantic target "${original.path}" has staged or working-tree edits; commit or restore it first.` };
      }
    }
    const baselineHead = gitText(corpusRoot, ["rev-parse", "HEAD"]);
    if (baselineHead === null) return { ok: false, reason: "git-failed", message: "Renown: the repository has no resolvable HEAD." };
    const journal: SemanticJournal = {
      schema: "renown-semantic-journal/1",
      corpusRoot,
      baselineHead,
      originals,
      paths: relativePaths,
      nextSha256: Object.fromEntries(validated.writes.map((write) => [write.path, sha256(write.contents)])),
    };
    writeAtomic(paths.journal, `${canonicalJson(journal)}\n`);

    try {
      for (const write of validated.writes) {
        const original = originals.find((candidate) => candidate.path === write.path);
        const currentHash = existsSync(join(corpusRoot, write.path)) ? sha256(readFileSync(join(corpusRoot, write.path))) : null;
        if (currentHash !== (original?.sha256 ?? null)) throw new Error(`target "${write.path}" changed after preflight`);
        writeAtomic(join(corpusRoot, write.path), write.contents);
      }
      const meta = {
        schema: SEMANTIC_META_SCHEMA,
        generator: "renown-vscode/0.5.0",
        operation: request.operation,
        registryDigest: validated.registryDigest,
        paths: relativePaths,
        ...request.metadata,
      };
      const message = `${request.subject}\n\nRenown-Meta: ${canonicalJson(meta)}\n\nCo-authored-by: ${identity.name} <${identity.email}>`;
      const committed = commitWithTemporaryIndex(corpusRoot, paths.directory, relativePaths, message);
      if (!committed.ok) throw new Error(committed.message);
      unlinkSync(paths.journal);
      return { ok: true, commit: committed.commit, paths: relativePaths, registryDigest: validated.registryDigest };
    } catch (error) {
      const head = gitText(corpusRoot, ["rev-parse", "HEAD"]);
      const detail = error instanceof Error ? error.message : String(error);
      if (head !== baselineHead) {
        // A hook or Git-side failure can still move HEAD (for example, the
        // commit landed but refreshing the user's real index failed). Keep
        // the journal so startup recovery can prove whether the intended
        // target hashes landed; guessing here could discard a valid commit.
        return { ok: false, reason: "git-failed", message: `Renown: semantic publication needs recovery (${detail}).` };
      }
      try {
        restoreOriginals(corpusRoot, originals);
        if (existsSync(paths.journal)) unlinkSync(paths.journal);
        return { ok: false, reason: "git-failed", message: `Renown: semantic write rolled back (${detail}).` };
      } catch (rollbackError) {
        return {
          ok: false,
          reason: "git-failed",
          message: `Renown: semantic rollback needs recovery (${detail}; ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}).`,
        };
      }
    }
  } finally {
    acquired.release();
  }
}

export function repoRelativePath(corpusRoot: string, corpusPath: string): string | null {
  const repoRoot = repositoryRoot(corpusRoot);
  if (repoRoot === null) return null;
  const rel = relative(repoRoot, join(corpusRoot, corpusPath));
  return rel.startsWith("..") || isAbsolute(rel) ? null : rel.split(sep).join("/");
}
