# ADR-0019: Git-pinned, visible-head `.rnd` projections

## Status

accepted

> Accepted 2026-08-18. This ADR supersedes ADR-0015 §4 and amends its save
> history rules for `.rnd`. ADR-0015 remains authoritative for v0.4 authoring,
> definition navigation, and ordinary `.rn` save history.

## Context

The immutable-generation `.rnd/` directory format made the current `.rn`
members hidden implementation files. Its projection save rebuilt output only
from parser spans, guessed identity with token LCS overlap, did not compare the
opening state with external changes, and had no real filesystem watcher. Those
properties conflict with a VS Code-first model in which sequences remain
normal, visible files and a document pins explicit historical revisions.

Git is already mandatory for meaning-changing Renown writes. It can provide
content-addressed immutable bytes without introducing a second revision store.

## Decision

### Regular manifest and visible heads

`essay.rnd` is a regular `reknown/document@2` JSON manifest. It owns a corpus
UUID, document UUID, title, order, stable sequence UUIDs, and one pinned Git
blob per member. A newly split-out visible head is placed beside it under
`essay.rnd.parts/<description>--<short-id>.rn`. Paths describe; UUIDs identify.

`.renown/sequences.json` is the corpus authority mapping each stable sequence
UUID to a current corpus-relative path (or `null` when detached) and its most
recent recorded blob. Nested sequences remain inside the one top-level
canonical sequence stored by a visible head. Removing a manifest member never
deletes a head or revision.

### Revision reachability and publication

A sequence revision is `(sequenceId, Git blob OID)`. Blobs published by Renown
are reachable from the append-only commit chain at
`refs/renown/revisions`. The ref is compare-and-swapped. Missing objects,
shallow history, a moved ref, a moved repository baseline, or a corpus UUID
mismatch fail with recovery guidance.

An explicit projection save compares the manifest, sequence index, pinned
blobs, visible heads, repository `HEAD`, and revision ref with the opening
snapshot. It validates that every authored body byte belongs to exactly one
top-level member; prose, headings, malformed regions, or trailing authored
bytes outside members reject before mutation. Changed heads, the manifest,
index, lineage, and the Git revision ref publish through a rollback journal.
Save-history commits stage the manifest, index, changed heads, and lineage as
one unit. Typing, hover, opening, and abandoning an editor perform no durable
write.

Direct saves of tracked `.rn` heads record a newer blob and advance only the
sequence index/ref. Existing `.rnd` manifests remain pinned. They render the
pinned blob, show newer/unrecorded status, and require explicit Compare/Apply.
Unrecorded loose bytes cannot be applied until recorded. When both loose head
and projection diverge, the save requires an explicit choice; replacing an
unrecorded loose head first preserves it in the revision ref.

### Identity, migration, and host boundary

Exact reorders retain UUIDs. Equal one-to-one edit regions retain identity;
addition and removal are direct. Split/merge blocks until the author selects
the retained identity; predecessor/successor records append to
`.renown/sequence-lineage.jsonl`. No similarity/LCS identity guess is made.

Legacy `.rnd/` packages open read-only. Migration is previewed, preserves member
UUIDs, imports the active generation, and moves the whole legacy package to
recoverable `.renown/migrations/` storage. A base `.rn` opens in the same native
authoring/outline experience without writes. Conversion is a separate previewed
command and leaves the original file unchanged.

The revision/projection engine is host-neutral (`@soverain/renown-rnd`). VS Code
is the first shell because its writable virtual filesystem preserves native
editing, language features, Git integration, accessibility, and undo. Workspace
Trust gates every mutation, hook, and validator; untrusted workspaces retain
read-only inspection.

### Security scope

This format is transparent composition storage. Git blobs, manifests, indexes,
and visible heads are not encrypted and enforce no reader permissions. A future
encrypted document product requires a different revision-store backend and
probably a standalone application shell.

## Consequences

Sequences are usable as ordinary `.rn` files while documents remain stable,
historically reproducible compositions. Multiple documents can pin different
revisions of the same sequence. Publication is stricter: Git and a complete
opening baseline are required, ambiguity is surfaced, and missing history never
degrades to last-writer-wins.
