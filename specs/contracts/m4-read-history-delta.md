# M4 contract delta: content, index, exact-path commit, and desk history

> Status: accepted by ADR-0020. This document is additive to
> `specs/contracts/m4-interfaces.md`; any conflict is resolved in favor of the
> original M4 contract unless this document names the affected surface.

## 1. Boundary

All operations below execute through the `Library`'s injected `GitRunner`.
They add no authority, scope, permission, or product vocabulary to Writ.

## 2. Snapshot at a tree

```ts
export function snapshotDeskAt(
  library: Library,
  definition: DeskDefinition,
  treeish: string,
): SnapshotOutcome;
```

The result has the same canonical membership, ordering, and digest rules as
`snapshotDesk`; only the Git tree used for observation differs.

## 3. Content and staged-index reads

```ts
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

export function readBlobText(library: Library, blobSha: string): BlobTextOutcome;
export function stagedEntries(library: Library): StagedOutcome;
```

`readBlobText` accepts a hexadecimal object identifier and returns the exact
UTF-8 text decoded by the runner. `stagedEntries` is sorted by path; a staged
deletion has `blobSha: null`.

## 4. Exact-path commits

```ts
export function commitPaths(
  library: Library,
  paths: readonly string[],
  message: WritMessage,
): CommitOutcome;
```

The path list must be non-empty and contain no NUL. Duplicate paths collapse.
Only the listed paths are passed after Git's `--` separator. An empty resulting
diff is an idempotent success returning the current `HEAD`.

## 5. Desk history

```ts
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

export function deskHistory(
  library: Library,
  definition: DeskDefinition,
  limit?: number,
): DeskHistoryOutcome;
```

History is newest-first, ignores commits with no change to the desk, and uses
`snapshotDeskAt` to derive each content-addressed transition. `limit` is an
integer from 1 through 10,000 and defaults to 100.

## 6. Compatibility

The delta is additive. Existing names, messages, snapshot digests, tracking
rules, commit behavior, and the "desks never grant" boundary are unchanged.
