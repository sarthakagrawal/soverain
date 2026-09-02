/*
{<This module resolves write-time bindings over Writ Lineage. Explicit pins,
historical first-active resolution, worktree fallback, and per-process
memoization preserve the r2 §2.3 behavior while VersionIds replace Git object
ids at the history seam. ^contract ^lineage ^supersedes>}
{<GitHistory remains a compatibility input for existing consumers; Writ owns
all Git process effects and the resolver's internal algorithm does not depend
on the compatibility shape. ^constraint ^compatibility>}
*/
import { realpathSync } from "node:fs";
import { dirname, relative as relativePath, resolve as resolvePath, sep } from "node:path";
import {
  markdownProfile,
  metaTree,
  parseDocument,
  validateGraph,
  writtenTags,
  type DocumentId,
  type Modifier,
  type RagName,
  type SourceSpan,
} from "@soverain/renown-core";
import type { VersionId } from "@soverain/version-core";
import {
  systemGitLineage as createSystemLineage,
  systemLegacyGitHistory,
  runLegacyGit,
  type GitLineage as WritLineage,
  type LineageVersion as WritLineageVersion,
} from "@soverain/writ-core";
import type { EntityCard } from "./cards.js";

// ─── §5 errors ────────────────────────────────────────────────────────────────

export type RiCode = "RI001" | "RI002" | "RI003" | "RI004" | "RI005" | "RI006" | "RI007" | "RI008";

/** Programmer misuse and unexpected environment failures throw; hostile input returns outcomes (§0 style). */
export class RenownIdentityError extends Error {
  readonly code: RiCode;

  constructor(code: RiCode, message: string, options?: { readonly cause?: unknown }) {
    super(message, options === undefined ? undefined : { cause: options.cause });
    this.name = "RenownIdentityError";
    this.code = code;
  }
}

// ─── §2.1/§2.2 sibling surfaces (mirrored in `edits.ts` as placeholders) ───────

export interface LockClass {
  readonly label: string;
  readonly members: readonly string[];
}

export interface LockHandleEntry {
  readonly card: string;
  readonly cardSha256: string | null;
  readonly activeVersion: string | null;
  readonly versions: number;
  readonly classes: readonly LockClass[];
  readonly frozen: boolean;
}

export interface LockFile {
  readonly schema: "renown-lock/1";
  readonly registryDigest: string;
  readonly handles: Readonly<Record<string, LockHandleEntry>>;
}

/** Handle occurrences from the index, supplied by the caller (the CLI derives them). */
export interface HandleOccurrence {
  readonly handle: RagName;
  readonly ragId: string;
  readonly document: string;
  readonly span: SourceSpan;
  readonly pin: string | null;
}

// {<The GitHistory declarations are the r2 compatibility surface; Lineage below is authoritative. ^compatibility ^contract>}

export interface GitCommit {
  readonly sha: string;
  readonly committedAt: string /* ISO-8601 UTC */;
}

export interface GitHistory {
  /** Nearest enclosing worktree root; null = not a repo. */
  repoRoot(pathInside: string): string | null;
  /** Committed blame of the 1-based line; null = uncommitted/untracked. */
  blameLine(repoRoot: string, relPath: string, line: number): GitCommit | null;
  /** Committed history of the file, OLDEST first. */
  log(repoRoot: string, relPath: string): readonly GitCommit[];
  /** File bytes at commit; null = absent. */
  fileAtCommit(repoRoot: string, relPath: string, sha: string): string | null;
  /** Ancestor-or-equal (`merge-base --is-ancestor` semantics). */
  isAncestor(repoRoot: string, ancestor: string, descendant: string): boolean;
}

const ZERO_SHA = "0".repeat(40);

function isoFromUnixSeconds(seconds: number): string {
  return new Date(seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** `git blame --porcelain`'s first header line names the sha; `committer-time` is a UTC unix timestamp. */
function parseBlamePorcelain(stdout: string): GitCommit | null {
  const lines = stdout.split("\n");
  const sha = (lines[0] ?? "").split(" ")[0] ?? "";
  if (sha === "" || sha === ZERO_SHA) return null;
  for (const line of lines) {
    if (line.startsWith("committer-time ")) {
      const seconds = Number(line.slice("committer-time ".length).trim());
      return { sha, committedAt: isoFromUnixSeconds(seconds) };
    }
  }
  return null;
}

/** `git log --format=%H%x1f%ct --reverse`: one `sha<US>epoch-seconds` line per commit, oldest first. */
function parseLog(stdout: string): readonly GitCommit[] {
  const trimmed = stdout.trim();
  if (trimmed === "") return [];
  return trimmed.split("\n").map((line) => {
    const [sha, ct] = line.split("");
    return { sha: sha ?? "", committedAt: isoFromUnixSeconds(Number(ct ?? "0")) };
  });
}

/**
 * `pathInside` may traverse a symlinked ancestor (e.g. macOS `/tmp` ->
 * `/private/tmp`) that `cwd`-based git resolves through; git's `--show-toplevel`
 * then reports the physical path even though this module must hand back a
 * root that is *equal to* whatever logical path the caller used. The fix
 * walks up `pathInside` (untouched) by exactly as many segments as separate
 * the physical toplevel from the physical `pathInside` — the two walks cover
 * the same directories, only the symlinked prefix differs.
 */
function logicalRepoRoot(pathInside: string, physicalTop: string): string {
  let physicalInside: string;
  try {
    physicalInside = realpathSync(pathInside);
  } catch {
    return physicalTop;
  }
  const suffix = relativePath(physicalTop, physicalInside);
  const segments = suffix === "" ? [] : suffix.split(sep).filter((segment) => segment.length > 0 && segment !== ".");
  let logical = resolvePath(pathInside);
  for (let i = 0; i < segments.length; i += 1) logical = dirname(logical);
  return logical;
}

/**
 * Shells the system `git` binary (§0.2's designated seam). Any git failure
 * other than the pinned null cases (outside a repo; an uncommitted/untracked
 * line; a file absent at a commit) throws `RenownIdentityError` RI005.
 */
export function systemGitHistory(env: Readonly<Record<string, string | undefined>>): GitHistory {
  const spawnEnv: Record<string, string> = {};
  for (const key of Object.keys(env)) {
    const value = env[key];
    if (value !== undefined) spawnEnv[key] = value;
  }

  function run(cwd: string, args: readonly string[]): { readonly status: number; readonly stdout: string; readonly stderr: string } {
    const result = runLegacyGit(cwd, args, spawnEnv);
    if (result.error) {
      throw new RenownIdentityError("RI005", `git ${args.join(" ")} could not be run: ${result.error.message}`);
    }
    return { status: result.status ?? 128, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  }

  function unexpected(args: readonly string[], result: { readonly status: number; readonly stderr: string }): never {
    const stderr = result.stderr.trim();
    throw new RenownIdentityError(
      "RI005",
      `git ${args.join(" ")} failed unexpectedly (exit ${String(result.status)}): ${stderr === "" ? "(no stderr)" : stderr}`,
    );
  }

  return Object.freeze({
    repoRoot(pathInside: string): string | null {
      const args = ["rev-parse", "--show-toplevel"];
      const result = run(pathInside, args);
      if (result.status !== 0) {
        if (/not a git repository/i.test(result.stderr)) return null;
        unexpected(args, result);
      }
      return logicalRepoRoot(pathInside, result.stdout.trim());
    },

    blameLine(repoRoot: string, relPath: string, line: number): GitCommit | null {
      const args = ["blame", "--porcelain", "-L", `${String(line)},${String(line)}`, "--", relPath];
      const result = run(repoRoot, args);
      if (result.status !== 0) {
        if (/no such path|does not exist|has only \d+ lines?/i.test(result.stderr)) return null;
        unexpected(args, result);
      }
      return parseBlamePorcelain(result.stdout);
    },

    log(repoRoot: string, relPath: string): readonly GitCommit[] {
      const args = ["log", "--format=%H%x1f%ct", "--reverse", "--", relPath];
      const result = run(repoRoot, args);
      if (result.status !== 0) unexpected(args, result);
      return parseLog(result.stdout);
    },

    fileAtCommit(repoRoot: string, relPath: string, sha: string): string | null {
      const args = ["show", `${sha}:${relPath}`];
      const result = run(repoRoot, args);
      if (result.status !== 0) {
        if (/does not exist|exists on disk, but not in/i.test(result.stderr)) return null;
        unexpected(args, result);
      }
      return result.stdout;
    },

    isAncestor(repoRoot: string, ancestor: string, descendant: string): boolean {
      const args = ["merge-base", "--is-ancestor", ancestor, descendant];
      const result = run(repoRoot, args);
      if (result.status === 0) return true;
      if (result.status === 1) return false;
      unexpected(args, result);
    },
  });
}

export type LineageVersion = WritLineageVersion;
export interface Lineage extends WritLineage {}

export function systemLineage(env: Readonly<Record<string, string | undefined>>): Lineage {
  return createSystemLineage(env);
}

export function lineageAsGitHistory(lineage: Lineage): GitHistory {
  return Object.freeze({
    repoRoot(pathInside: string): string | null {
      return lineage.shelf(pathInside)?.root ?? null;
    },
    blameLine(repoRoot: string, relPath: string, line: number): GitCommit | null {
      const value = lineage.blameLine(repoRoot, relPath, line);
      return value === null ? null : Object.freeze({ sha: value.id, committedAt: value.recordedAt });
    },
    log(repoRoot: string, relPath: string): readonly GitCommit[] {
      return lineage.was(repoRoot, relPath).map((value) => Object.freeze({ sha: value.id, committedAt: value.recordedAt }));
    },
    fileAtCommit(repoRoot: string, relPath: string, sha: string): string | null {
      return lineage.fileAtVersion(repoRoot, relPath, sha as VersionId);
    },
    isAncestor(repoRoot: string, ancestor: string, descendant: string): boolean {
      return lineage.isAncestor(repoRoot, ancestor as VersionId, descendant as VersionId);
    },
  });
}

interface BindingLineageVersion {
  readonly id: string;
  readonly recordedAt: string;
}

interface BindingLineageReader {
  root(pathInside: string): string | null;
  blameLine(root: string, path: string, line: number): BindingLineageVersion | null;
  was(root: string, path: string): readonly BindingLineageVersion[];
  fileAtVersion(root: string, path: string, id: string): string | null;
  isAncestor(root: string, ancestor: string, descendant: string): boolean;
}

function bindingLineage(lineage: Lineage): BindingLineageReader {
  return Object.freeze({
    root: (pathInside: string) => lineage.shelf(pathInside)?.root ?? null,
    blameLine: (root: string, path: string, line: number) => lineage.blameLine(root, path, line),
    was: (root: string, path: string) => lineage.was(root, path),
    fileAtVersion: (root: string, path: string, id: string) => lineage.fileAtVersion(root, path, id as VersionId),
    isAncestor: (root: string, ancestor: string, descendant: string) => lineage.isAncestor(root, ancestor as VersionId, descendant as VersionId),
  });
}

function compatibilityLineage(git: GitHistory): BindingLineageReader {
  return Object.freeze({
    root: (pathInside: string) => git.repoRoot(pathInside),
    blameLine: (root: string, path: string, line: number) => {
      const value = git.blameLine(root, path, line);
      return value === null ? null : Object.freeze({ id: value.sha, recordedAt: value.committedAt });
    },
    was: (root: string, path: string) => git.log(root, path).map((value) => Object.freeze({ id: value.sha, recordedAt: value.committedAt })),
    fileAtVersion: (root: string, path: string, id: string) => git.fileAtCommit(root, path, id),
    isAncestor: (root: string, ancestor: string, descendant: string) => git.isAncestor(root, ancestor, descendant),
  });
}

// ─── §2.3 resolution ────────────────────────────────────────────────────────────

export type BindingOutcome =
  | { readonly bound: true; readonly version: string; readonly class: string; readonly basis: "history" | "pin" | "worktree" }
  | { readonly bound: false; readonly reason: "no-git" | "predates-card" | "no-versions" | "invalid-pin" };

export interface BindingResolver {
  resolve(occ: HandleOccurrence): BindingOutcome;
}

const EXPLICIT_PIN = /^def-v[1-9][0-9]*$/;
const DEF_V_NAME = "def-v";
const BARE_POSITIVE_INTEGER = /^[1-9][0-9]*$/;

/** Mirrors `cards.ts`'s private `def-vN` reading: `v1` rides the modifier, never the name (module-private duplication, not importable). */
function defVersionNumber(name: string, modifier: Modifier | null): number | null {
  if (name !== DEF_V_NAME || modifier === null || modifier.kind !== "scalar") return null;
  return BARE_POSITIVE_INTEGER.test(modifier.value) ? Number(modifier.value) : null;
}

function defVersionAtom(n: number): string {
  return `def-v${String(n)}`;
}

/**
 * `firstActive`'s "parses as a card with that version active" (§2.3 pin 1)
 * needs no `RegistryEnvironment` — only whether some historical def-vN sequence
 * carries `active`, read with the same renown-core primitives `readCard` uses
 * (parse + graph validity), skipping the RN006 declaration check entirely.
 */
function historicalActiveVersion(source: string, path: string): string | null {
  const parsed = parseDocument(source, { documentId: path as DocumentId, profile: markdownProfile });
  if (!parsed.ok) return null;
  if (validateGraph(parsed.graph).length > 0) return null;

  const graph = parsed.graph;
  const topLevel = [...graph.sequences.values()].filter(
    (record) => record.virtualKind === null && record.sequence[0] === parsed.documentRootId,
  );
  for (const record of topLevel) {
    for (const pair of writtenTags(graph, record.id)) {
      const n = defVersionNumber(pair.name, pair.modifier);
      if (n === null) continue;
      const tree = metaTree(graph, pair.occurrence);
      if (tree.children.some((child) => child.name === "active")) return defVersionAtom(n);
    }
  }
  return null;
}

/** The class label (§2.1 rule 4) covering a version atom; the atom itself if the card has no matching class. */
function classLabelFor(card: EntityCard, versionAtom: string): string {
  const found = card.classes.find((klass) => klass.members.includes(versionAtom));
  return found === undefined ? versionAtom : found.label;
}

function lockActiveVersion(lock: LockFile | null, handle: RagName): string | null {
  if (lock === null) return null;
  return lock.handles[handle]?.activeVersion ?? null;
}

/* {<A resolver fixes corpusRoot, Lineage, card, and lock for its process
lifetime and memoizes per occurrence; r2 persists no binding cache.
^invariant ^contract>} */
export function createBindingResolver(options: {
  readonly corpusRoot: string;
  readonly git?: GitHistory | null;
  readonly lineage?: Lineage | null;
  readonly card: EntityCard | null;
  readonly lock: LockFile | null;
}): BindingResolver {
  const { corpusRoot, card, lock } = options;
  const lineage = options.lineage === undefined
    ? options.git === undefined || options.git === null ? null : compatibilityLineage(options.git)
    : options.lineage === null ? null : bindingLineage(options.lineage);

  // §2.3 pin 1, memoized once per card per process: one full walk of the
  // card's committed history builds every version's `firstActive` commit in a
  // single `log` + one `fileAtCommit` per commit, reused by every subsequent
  // `resolve` call regardless of which version it needs.
  let repoRootCache: string | null | undefined;
  let cardHistoryCache: ReadonlyMap<string, string> | undefined;

  function resolvedRepoRoot(): string | null {
    if (repoRootCache === undefined) repoRootCache = lineage === null ? null : lineage.root(corpusRoot);
    return repoRootCache;
  }

  function cardHistory(activeLineage: BindingLineageReader, repoRoot: string): ReadonlyMap<string, string> {
    if (cardHistoryCache !== undefined) return cardHistoryCache;
    const map = new Map<string, string>();
    if (card !== null) {
      for (const version of activeLineage.was(repoRoot, card.path)) {
        const content = activeLineage.fileAtVersion(repoRoot, card.path, version.id);
        if (content === null) continue;
        const active = historicalActiveVersion(content, card.path);
        if (active !== null && !map.has(active)) map.set(active, version.id);
      }
    }
    cardHistoryCache = map;
    return map;
  }

  // §2.3 pin 4: (documentPath, startByte, endByte) already determines the
  // introduction commit for committed content within one process lifetime —
  // the git history a resolver observes does not change underneath it — so
  // caching on the occurrence's span is equivalent to keying on the
  // introduction commit sha too, without forcing a `blameLine` call just to
  // form the key.
  const resultCache = new Map<string, BindingOutcome>();

  function resolveUncached(occ: HandleOccurrence): BindingOutcome {
    if (card === null || card.versions.length === 0) return { bound: false, reason: "no-versions" };

    if (occ.pin !== null && EXPLICIT_PIN.test(occ.pin)) {
      const version = card.versions.find((v) => v.atom === occ.pin);
      if (version === undefined) return { bound: false, reason: "invalid-pin" };
      return { bound: true, version: version.atom, class: classLabelFor(card, version.atom), basis: "pin" };
    }

    if (lineage === null) return { bound: false, reason: "no-git" };
    const repoRoot = resolvedRepoRoot();
    if (repoRoot === null) return { bound: false, reason: "no-git" };

    const introduction = lineage.blameLine(repoRoot, occ.document, occ.span.startLine);
    if (introduction === null) {
      const active = lockActiveVersion(lock, occ.handle) ?? card.versions.find((v) => v.active)?.atom ?? null;
      if (active === null) return { bound: false, reason: "no-versions" };
      return { bound: true, version: active, class: classLabelFor(card, active), basis: "worktree" };
    }

    const history = cardHistory(lineage, repoRoot);
    const candidates = [...card.versions].sort((a, b) => b.n - a.n);
    for (const version of candidates) {
      const firstActive = history.get(version.atom);
      if (firstActive === undefined) continue;
      if (lineage.isAncestor(repoRoot, firstActive, introduction.id)) {
        return { bound: true, version: version.atom, class: classLabelFor(card, version.atom), basis: "history" };
      }
    }
    return { bound: false, reason: "predates-card" };
  }

  return {
    resolve(occ: HandleOccurrence): BindingOutcome {
      const key = `${occ.document}\u0000${String(occ.span.startByte)}\u0000${String(occ.span.endByte)}\u0000${occ.pin ?? ""}`;
      const cached = resultCache.get(key);
      if (cached !== undefined) return cached;
      const outcome = resolveUncached(occ);
      resultCache.set(key, outcome);
      return outcome;
    },
  };
}
