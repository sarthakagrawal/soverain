import { realpathSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import type { DeskId, VersionId } from "@soverain/version-core";
import { adopt, type AdoptReceipt, type AdoptedCommit } from "./git-bridge.js";
import { captured, invoke, invokeBytes, systemGitRunner, type GitRunner } from "./git.js";
import { MemoryShelf, type Shelf } from "./shelf.js";

export interface LineageVersion {
  readonly id: VersionId;
  readonly recordedAt: string;
}

export interface LineageShelf {
  readonly root: string;
  readonly shelf: Shelf;
}

export interface GitLineage {
  shelf(pathInside: string): LineageShelf | null;
  blameLine(root: string, path: string, line: number): LineageVersion | null;
  was(root: string, path: string): readonly LineageVersion[];
  fileAtVersion(root: string, path: string, id: VersionId): string | null;
  isAncestor(root: string, ancestor: VersionId, descendant: VersionId): boolean;
}

export interface LegacyGitCommit {
  readonly sha: string;
  readonly committedAt: string;
}

export interface LegacySequenceRevision {
  readonly commit: string;
  readonly sequenceId: string;
  readonly blobOid: string;
}

export interface LegacyGitHistory {
  repoRoot(pathInside: string): string | null;
  blameLine(repoRoot: string, relPath: string, line: number): LegacyGitCommit | null;
  log(repoRoot: string, relPath: string): readonly LegacyGitCommit[];
  fileAtCommit(repoRoot: string, relPath: string, sha: string): string | null;
  isAncestor(repoRoot: string, ancestor: string, descendant: string): boolean;
}

export function runLegacyGit(
  cwd: string,
  args: readonly string[],
  _env: Readonly<Record<string, string | undefined>> = process.env,
): { readonly status: number; readonly stdout: string; readonly stderr: string; readonly error?: Error } {
  const result = invoke(systemGitRunner, cwd, args);
  return Object.freeze({ status: result.exitCode, stdout: result.stdout, stderr: result.stderr });
}

export function readGitBlob(root: string, objectId: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(objectId)) throw new Error(`invalid git blob id ${objectId}`);
  const result = invokeBytes(systemGitRunner, root, ["cat-file", "blob", objectId]);
  return result.exitCode === 0 ? result.stdout : null;
}

export function retireRenownRevisionRef(root: string): boolean {
  const ref = "refs/renown/revisions";
  const present = invoke(systemGitRunner, root, ["rev-parse", "--verify", "--quiet", ref]);
  if (present.exitCode !== 0) return false;
  const deleted = invoke(systemGitRunner, root, ["update-ref", "-d", ref, present.stdout.trim()]);
  if (deleted.exitCode !== 0) throw new Error(`cannot retire ${ref}: ${captured(deleted)}`);
  return true;
}

export function readRenownRevisionHistory(root: string): readonly LegacySequenceRevision[] {
  const ref = "refs/renown/revisions";
  const commits = invoke(systemGitRunner, root, ["rev-list", "--reverse", "--topo-order", ref]);
  if (commits.exitCode !== 0) throw new Error(`cannot read ${ref}: ${captured(commits)}`);
  const result: LegacySequenceRevision[] = [];
  for (const commit of commits.stdout.split(/\r?\n/).filter(Boolean)) {
    const listed = invokeBytes(systemGitRunner, root, ["ls-tree", "-r", "-z", commit]);
    if (listed.exitCode !== 0) throw new Error(`cannot read Renown revision ${commit}: ${captured({ ...listed, stdout: "" })}`);
    const source = new TextDecoder("utf-8", { fatal: true }).decode(listed.stdout);
    for (const row of source.split("\0").filter(Boolean)) {
      const match = /^\d+\s+blob\s+([0-9a-f]{40}|[0-9a-f]{64})\t(.+)-(\d+)\.rn$/.exec(row);
      if (match === null) throw new Error(`invalid Renown revision member in ${commit}: ${row}`);
      result.push(Object.freeze({ commit, blobOid: match[1]!, sequenceId: match[2]! }));
    }
  }
  return Object.freeze(result);
}

function logicalRoot(pathInside: string, physicalTop: string): string {
  let physicalInside: string;
  try {
    physicalInside = realpathSync(pathInside);
  } catch {
    return physicalTop;
  }
  const suffix = relative(physicalTop, physicalInside);
  const segments = suffix === "" ? [] : suffix.split(sep).filter((part) => part !== "" && part !== ".");
  let logical = resolve(pathInside);
  for (let index = 0; index < segments.length; index += 1) logical = dirname(logical);
  return logical;
}

function repoRoot(runner: GitRunner, pathInside: string): string | null {
  const result = invoke(runner, pathInside, ["rev-parse", "--show-toplevel"]);
  if (result.exitCode !== 0) {
    if (/not a git repository/i.test(result.stderr)) return null;
    throw new Error(`git repository discovery failed: ${captured(result)}`);
  }
  return logicalRoot(pathInside, result.stdout.trim());
}

function parseTime(seconds: string): string {
  return new Date(Number(seconds) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function systemLegacyGitHistory(_env: Readonly<Record<string, string | undefined>> = process.env): LegacyGitHistory {
  const runner = systemGitRunner;
  return Object.freeze({
    repoRoot: (pathInside: string) => repoRoot(runner, pathInside),
    blameLine(root: string, path: string, line: number): LegacyGitCommit | null {
      const result = invoke(runner, root, ["blame", "--porcelain", "-L", `${String(line)},${String(line)}`, "--", path]);
      if (result.exitCode !== 0) {
        if (/no such path|does not exist|has only \d+ lines?/i.test(result.stderr)) return null;
        throw new Error(`git blame failed: ${captured(result)}`);
      }
      const lines = result.stdout.split("\n");
      const sha = (lines[0] ?? "").split(" ")[0] ?? "";
      if (sha === "" || /^0+$/.test(sha)) return null;
      const time = lines.find((entry) => entry.startsWith("committer-time "))?.slice("committer-time ".length).trim();
      return time === undefined ? null : Object.freeze({ sha, committedAt: parseTime(time) });
    },
    log(root: string, path: string): readonly LegacyGitCommit[] {
      const result = invoke(runner, root, ["log", "--format=%H%x1f%ct", "--reverse", "--", path]);
      if (result.exitCode !== 0) throw new Error(`git log failed: ${captured(result)}`);
      return Object.freeze(result.stdout.trim().split(/\r?\n/).filter(Boolean).map((row) => {
        const [sha = "", seconds = "0"] = row.split("\x1f");
        return Object.freeze({ sha, committedAt: parseTime(seconds) });
      }));
    },
    fileAtCommit(root: string, path: string, sha: string): string | null {
      const result = invokeBytes(runner, root, ["show", `${sha}:${path}`]);
      if (result.exitCode !== 0) {
        if (/does not exist|exists on disk, but not in/i.test(result.stderr)) return null;
        throw new Error(`git show failed: ${captured({ ...result, stdout: "" })}`);
      }
      return new TextDecoder().decode(result.stdout);
    },
    isAncestor(root: string, ancestor: string, descendant: string): boolean {
      const result = invoke(runner, root, ["merge-base", "--is-ancestor", ancestor, descendant]);
      if (result.exitCode === 0) return true;
      if (result.exitCode === 1) return false;
      throw new Error(`git ancestry failed: ${captured(result)}`);
    },
  });
}

interface Imported {
  readonly shelf: MemoryShelf;
  readonly receipt: AdoptReceipt;
  readonly commitsByDesk: ReadonlyMap<DeskId, AdoptedCommit>;
  readonly commitsByOid: ReadonlyMap<string, AdoptedCommit>;
}

export function systemGitLineage(_env: Readonly<Record<string, string | undefined>> = process.env): GitLineage {
  const runner = systemGitRunner;
  const cache = new Map<string, Imported>();

  const imported = (root: string): Imported => {
    const present = cache.get(root);
    if (present !== undefined) return present;
    const shelf = new MemoryShelf();
    const receipt = adopt({ root, runner }, shelf, "renown-lineage");
    const value: Imported = Object.freeze({
      shelf,
      receipt,
      commitsByDesk: new Map(receipt.commits.map((commit) => [commit.deskId, commit])),
      commitsByOid: new Map(receipt.commits.map((commit) => [commit.oid, commit])),
    });
    cache.set(root, value);
    return value;
  };

  return Object.freeze({
    shelf(pathInside: string): LineageShelf | null {
      const root = repoRoot(runner, pathInside);
      if (root === null) return null;
      return Object.freeze({ root, shelf: imported(root).shelf });
    },
    blameLine(root: string, path: string, line: number): LineageVersion | null {
      const legacy = systemLegacyGitHistory().blameLine(root, path, line);
      if (legacy === null) return null;
      const commit = imported(root).commitsByOid.get(legacy.sha);
      return commit === undefined ? null : Object.freeze({ id: commit.deskId, recordedAt: legacy.committedAt });
    },
    was(root: string, path: string): readonly LineageVersion[] {
      const source = imported(root);
      const result: LineageVersion[] = [];
      let prior: VersionId | null | undefined;
      for (const commit of source.receipt.commits) {
        const current = commit.files.find((file) => file.path === path)?.versionId ?? null;
        if (current === prior) continue;
        prior = current;
        if (current !== null) result.push(Object.freeze({ id: commit.deskId, recordedAt: commit.committedAt }));
      }
      return Object.freeze(result);
    },
    fileAtVersion(root: string, path: string, id: VersionId): string | null {
      const source = imported(root);
      const commit = source.commitsByDesk.get(id as DeskId);
      const file = commit?.files.find((entry) => entry.path === path);
      if (file === undefined) return null;
      const version = source.shelf.getVersion(file.versionId);
      const bytes = version === null ? null : source.shelf.getBytes(version[1] as never);
      return bytes === null ? null : new TextDecoder().decode(bytes);
    },
    isAncestor(root: string, ancestor: VersionId, descendant: VersionId): boolean {
      const source = imported(root);
      const start = source.commitsByDesk.get(descendant as DeskId);
      const target = source.commitsByDesk.get(ancestor as DeskId);
      if (start === undefined || target === undefined) return false;
      const pending = [start.oid];
      const seen = new Set<string>();
      while (pending.length > 0) {
        const oid = pending.pop();
        if (oid === undefined || seen.has(oid)) continue;
        if (oid === target.oid) return true;
        seen.add(oid);
        pending.push(...(source.commitsByOid.get(oid)?.parents ?? []));
      }
      return false;
    },
  });
}
