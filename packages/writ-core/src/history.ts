/** {<Desk history preserves the m4 byte shape while deriving its line through Shelf `head` and `was`; adopted parent records supplement the single-antecedent line at Git merges. ^contract ^compatibility ^why>} */
import { issue, type Library, type WrIssue } from "./git.js";
import { projectGitHistory, type AdoptedCommit } from "./git-bridge.js";
import { snapshotDeskAt, type DeskDefinition, type DeskMember } from "./desk.js";
import { MemoryShelf } from "./shelf.js";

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
  try {
    const shelf = new MemoryShelf();
    const projection = projectGitHistory(library, shelf, definition.name);
    const head = shelf.head(projection.ruleId);
    if (head === null || projection.headCommit === null) return { ok: true, entries: Object.freeze([]) };
    const byOid = new Map<string, AdoptedCommit>(projection.commits.map((commit) => [commit.oid, commit]));
    const byDesk = new Map<string, AdoptedCommit>(projection.commits.map((commit) => [commit.deskId, commit]));
    for (const deskId of shelf.was(head)) {
      if (!byDesk.has(deskId)) throw new Error(`desk version ${deskId} has no Git commit projection`);
    }
    const reachable = new Set<string>();
    const visit = (oid: string): void => {
      if (reachable.has(oid)) return;
      const commit = byOid.get(oid);
      if (commit === undefined) throw new Error(`Git parent ${oid} has no Version projection`);
      reachable.add(oid);
      for (const parent of commit.parents) visit(parent);
    };
    visit(projection.headCommit);
    const ordered = projection.headOrder.slice(0, limit).map((oid) => {
      if (!reachable.has(oid)) throw new Error(`Git history row ${oid} is not reachable from its projected head`);
      const commit = byOid.get(oid);
      if (commit === undefined) throw new Error(`Git history row ${oid} has no Version projection`);
      return commit;
    });
    const entries: DeskHistoryEntry[] = [];
    for (const commit of ordered) {
      const parentId = commit.parents[0] ?? null;
      const after = snapshotDeskAt(library, definition, commit.oid);
      if (!after.ok) return { ok: false, errors: after.errors };
      const before = parentId === null ? null : byOid.get(parentId) ?? null;
      let previousMembers: readonly DeskMember[] = [];
      if (before !== null) {
        const previous = snapshotDeskAt(library, definition, before.oid);
        if (!previous.ok) return { ok: false, errors: previous.errors };
        previousMembers = previous.snapshot.members;
      }
      const changes = changesBetween(previousMembers, after.snapshot.members);
      if (changes.length === 0) continue;
      entries.push(Object.freeze({
        commitId: commit.oid,
        parentId,
        authoredAt: commit.authoredAt,
        subject: commit.subject,
        snapshotDigest: after.snapshot.digest,
        changes,
      }));
    }
    return { ok: true, entries: Object.freeze(entries) };
  } catch (cause) {
    return { ok: false, errors: [issue("WR002", ["library"], `cannot derive desk history from versions: ${cause instanceof Error ? cause.message : String(cause)}`)] };
  }
}
