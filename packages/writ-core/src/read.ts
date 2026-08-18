/** Generic content, staging, and path-commit verbs needed by read-oriented products. [ADR-0020] */
import { captured, invoke, issue, type Library, type WrIssue } from "./git.js";
import { renderMessage, type CommitOutcome, type WritMessage } from "./track.js";

export type BlobTextOutcome =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

export interface StagedEntry {
  readonly path: string;
  readonly blobSha: string | null;
}

export type StagedOutcome =
  | { readonly ok: true; readonly entries: readonly StagedEntry[] }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

const IDENTITY = [
  "-c",
  "user.name=Soverain Writ",
  "-c",
  "user.email=writ@soverain.local",
  "-c",
  "commit.gpgsign=false",
] as const;

export function readBlobText(library: Library, blobSha: string): BlobTextOutcome {
  if (!/^[0-9a-f]{40,64}$/.test(blobSha)) {
    return { ok: false, errors: [issue("WR002", ["blobSha"], `invalid git object id ${JSON.stringify(blobSha)}`)] };
  }
  const result = invoke(library.runner, library.root, ["cat-file", "blob", blobSha]);
  if (result.exitCode !== 0) {
    return { ok: false, errors: [issue("WR002", ["blobSha"], `git cat-file failed: ${captured(result)}`)] };
  }
  return { ok: true, text: result.stdout };
}

export function stagedEntries(library: Library): StagedOutcome {
  const changed = invoke(library.runner, library.root, ["diff", "--cached", "--name-only", "-z"]);
  if (changed.exitCode !== 0) {
    return { ok: false, errors: [issue("WR002", ["library"], `git diff --cached failed: ${captured(changed)}`)] };
  }
  const entries: StagedEntry[] = [];
  for (const path of changed.stdout.split("\0").filter((entry) => entry.length > 0)) {
    const blob = invoke(library.runner, library.root, ["rev-parse", "--verify", `:${path}`]);
    if (blob.exitCode === 0 && blob.stdout.trim() !== "") {
      entries.push(Object.freeze({ path, blobSha: blob.stdout.trim() }));
      continue;
    }
    const deleted = invoke(library.runner, library.root, ["ls-files", "--deleted", "-z", "--", path]);
    if (deleted.exitCode !== 0) {
      return { ok: false, errors: [issue("WR002", ["path", path], `cannot inspect staged entry: ${captured(blob)}`)] };
    }
    entries.push(Object.freeze({ path, blobSha: null }));
  }
  entries.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  return { ok: true, entries: Object.freeze(entries) };
}

function currentHead(library: Library): CommitOutcome {
  const head = invoke(library.runner, library.root, ["rev-parse", "--verify", "HEAD"]);
  if (head.exitCode !== 0 || head.stdout.trim() === "") {
    return { ok: false, errors: [issue("WR002", ["library"], `no HEAD commit to return: ${captured(head)}`)] };
  }
  return { ok: true, commitId: head.stdout.trim() };
}

export function commitPaths(library: Library, paths: readonly string[], message: WritMessage): CommitOutcome {
  const unique = [...new Set(paths)];
  if (unique.length === 0 || unique.some((path) => typeof path !== "string" || path.length === 0 || path.includes("\0"))) {
    return { ok: false, errors: [issue("WR003", ["paths"], "commitPaths requires one or more valid repository-relative paths")] };
  }
  const added = invoke(library.runner, library.root, ["add", "--", ...unique]);
  if (added.exitCode !== 0) {
    return { ok: false, errors: [issue("WR002", ["paths"], `git add failed: ${captured(added)}`)] };
  }
  const staged = invoke(library.runner, library.root, ["diff", "--cached", "--quiet", "--exit-code"]);
  if (staged.exitCode === 0) return currentHead(library);
  if (staged.exitCode !== 1) {
    return { ok: false, errors: [issue("WR002", ["paths"], `cannot inspect staged paths: ${captured(staged)}`)] };
  }
  const committed = invoke(library.runner, library.root, [...IDENTITY, "commit", "-m", renderMessage(message)]);
  if (committed.exitCode !== 0) {
    return { ok: false, errors: [issue("WR002", ["library"], `git commit failed: ${captured(committed)}`)] };
  }
  return currentHead(library);
}
