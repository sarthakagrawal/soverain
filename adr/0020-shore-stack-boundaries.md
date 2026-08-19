# ADR-0020: Shore stack boundaries and Writ read/history verbs

## Status

Accepted

## Context

Shore's pre-existing reading and resolution work needs content-addressed reads,
inspection of the Git index, exact-path commits, snapshots at a named tree, and
desk history.  Those are generic Git-backed library operations.  Implementing
them inside Shore would bypass `@soverain/writ-core`'s injected `GitRunner` seam
and create a second repository authority.

The mixed-worktree baseline already contained the Writ implementations and the
Shore consumer.  The M4 export-surface conformance test still described the
older surface and therefore rejected the implemented exports.

## Decision

Accept the additive M4 contract delta in
`specs/contracts/m4-read-history-delta.md`.

`@soverain/writ-core` owns five additive operations:

- `snapshotDeskAt` for a snapshot at an explicit tree-ish;
- `readBlobText` for content-addressed UTF-8 reads;
- `stagedEntries` for a deterministic view of the Git index;
- `commitPaths` for commits that stage an explicit non-empty path set; and
- `deskHistory` for content-addressed changes to desk membership.

The operations use the existing `GitRunner`; they do not grant authority,
interpret prose, or expose product-specific Shore concepts.  Existing M4
operations and their behavior remain unchanged.

## Consequences

- The M4 root-export conformance list expands by exactly these five runtime
  names and their declared types.
- Shore can consume repository history without invoking Git directly.
- Other products may reuse the generic verbs, but must not treat Writ as an
  authorization system.
- The contract delta is additive; current callers need no migration.
