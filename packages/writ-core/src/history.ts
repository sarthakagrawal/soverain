/** Desk history as content-addressed changes, without exposing product-side git. [ADR-0020] */
/**
 * {<`deskHistory` is the history projection: content-addressed changes derived
 * per commit from `snapshotDeskAt` pairs, never product-side git objects
 * exposed directly. ^history>}
 */
import { captured, invoke, issue, type Library, type WrIssue } from "./git.js";
import { snapshotDeskAt, type DeskDefinition, type DeskMember } from "./desk.js";

export interface DeskHistoryChange {
  readonly path: string;
  readonly beforeBlobSha: string | null;
  readonly afterBlobSha: string | null;
  readonly kind: "added" | "modified" | "removed";
}

export interface DeskHistoryEntry {
  readonly commitId: string;
  readonly parentId: string | null;
  readonly authoredAt: string;
  readonly subject: string;
  readonly snapshotDigest: string;
  readonly changes: readonly DeskHistoryChange[];
}

export type DeskHistoryOutcome =
  | { readonly ok: true; readonly entries: readonly DeskHistoryEntry[] }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

function memberMap(members: readonly DeskMember[]): Map<string, string> {
  return new Map(members.map((member) => [member.path, member.blobSha]));
}

function changesBetween(before: readonly DeskMember[], after: readonly DeskMember[]): readonly DeskHistoryChange[] {
  const left = memberMap(before);
  const right = memberMap(after);
  const paths = [...new Set([...left.keys(), ...right.keys()])].sort();
  return Object.freeze(paths.flatMap((path): DeskHistoryChange[] => {
    const beforeBlobSha = left.get(path) ?? null;
    const afterBlobSha = right.get(path) ?? null;
    if (beforeBlobSha === afterBlobSha) return [];
    return [Object.freeze({
      path,
      beforeBlobSha,
      afterBlobSha,
      kind: beforeBlobSha === null ? "added" : afterBlobSha === null ? "removed" : "modified",
    })];
  }));
}

export function deskHistory(library: Library, definition: DeskDefinition, limit = 100): DeskHistoryOutcome {
  if (!Number.isInteger(limit) || limit < 1 || limit > 10_000) {
    return { ok: false, errors: [issue("WR003", ["limit"], "history limit must be an integer from 1 through 10000")] };
  }
  const commits = invoke(library.runner, library.root, ["rev-list", `--max-count=${limit}`, "HEAD"]);
  if (commits.exitCode !== 0) {
    const unborn = invoke(library.runner, library.root, ["rev-parse", "--verify", "HEAD"]);
    if (unborn.exitCode !== 0) return { ok: true, entries: Object.freeze([]) };
    return { ok: false, errors: [issue("WR002", ["library"], `git rev-list failed: ${captured(commits)}`)] };
  }

  const entries: DeskHistoryEntry[] = [];
  for (const commitId of commits.stdout.split(/\r?\n/).filter((value) => value.length > 0)) {
    const metadata = invoke(library.runner, library.root, ["show", "-s", "--format=%aI%x00%P%x00%s", commitId]);
    if (metadata.exitCode !== 0) {
      return { ok: false, errors: [issue("WR002", ["commit", commitId], `git show failed: ${captured(metadata)}`)] };
    }
    const [authoredAt = "", parents = "", subject = ""] = metadata.stdout.replace(/\r?\n$/, "").split("\0");
    const parentId = parents.split(" ").filter(Boolean)[0] ?? null;
    const after = snapshotDeskAt(library, definition, commitId);
    if (!after.ok) return after;
    let previousMembers: readonly DeskMember[] = [];
    if (parentId !== null) {
      const before = snapshotDeskAt(library, definition, parentId);
      if (!before.ok) return { ok: false, errors: before.errors };
      previousMembers = before.snapshot.members;
    }
    const changes = changesBetween(previousMembers, after.snapshot.members);
    if (changes.length === 0) continue;
    entries.push(Object.freeze({
      commitId,
      parentId,
      authoredAt,
      subject,
      snapshotDigest: after.snapshot.digest,
      changes,
    }));
  }
  return { ok: true, entries: Object.freeze(entries) };
}
