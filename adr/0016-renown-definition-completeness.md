# ADR-0016: Renown definition completeness and viewer focus

## Status

accepted

> Accepted 2026-08-18. Amends ADR-0015 and the Renown VS Code v0.4
> interface contract for extension version 0.4.1. ADR-0017 supersedes its
> viewer-hosting and interaction paragraphs for extension v0.4.2. Neither
> decision changes Renown grammar, the normative 1.0 language specification,
> the registry schema, or the LSP wire protocol.

## Context

The v0.4 extension incorrectly treated a `tags` registry declaration as a
canonical definition, inspected only level-zero rags, and maintained two
definition-panel hosts. Consequently, typed single-word rags could disappear
from authoring repair, meta-rags did not receive definition identities, and the
live viewer could retain the wrong document after editor or corpus changes.

Registry roles are separate. `tags[name]` constrains modifier and dimension
syntax. `entities[name]` or `propositions[name]` locates the canonical
definition card. A used, typed rag can therefore appear in both maps.

## Decision

Every user-authored rag atom used in an eligible `.rn` document or writable
`.rnd/` projection owes exactly one canonical definition card. The active
meaning is the text of the card's `def-vN(active)` sequence. This invariant
applies equally to direct rags and nested meta-rags; spelling, hyphens,
underscores, and word count have no semantic role.

The parser graph owns definition obligations. Discovery waits for a complete,
valid token and collects its entire authored rag tree. It excludes generated
direct `def-vN` pins and registered definition-card protocol documents by
structural context. A `tags` declaration never suppresses an obligation.

One `ensureCanonicalDefinitionCards` operation handles automatic completion,
explicit document repair, compatibility coining calls, and counterpart
creation for split/merge. It reuses a declared custom card path, otherwise uses
`entities/<handle>.rn`, and registers `prop_*` handles as propositions. New
cards contain a title, `Current definition:`, and literal `undefined`; only the
first authored meaning mints `def-v1(active)`. It never adopts or overwrites a
conflicting file.

A multi-handle repair is one fail-closed semantic transaction over all new
cards, the registry, and `.renown/lock.json`, followed by one commit and one
corpus notification. Target paths, repository identity, registry/card
validity, and hashes are preflight conditions. Existing `tags` bytes and
unrelated worktree/index state are preserved.

One URI-keyed definition-viewer controller replaces the legacy snapshot host;
`renown.showResolutionPanel` remains an alias. ADR-0017 retains that focus rule
while moving the host to a native Secondary Side Bar `WebviewView`, keeping the
title lowercase `renown`, and placing the corpus-relative source path inside the
view. Its keyed row refresh and inline transaction rules replace the grouped
section renderer described by the original revision of this ADR.

Existing definitions remain append-only, the document-level repair action
creates literal-`undefined` cards transactionally, and direct pin insertion
retains other direct/meta children.

## Consequences

Typed single-word rags and nested meta-rags can no longer evade identity
repair. Newly completed trees repair automatically; existing documents change
only through the explicit batch action. Literal `undefined` honestly records a
meaning still owed. Viewer focus and semantic refresh now have one controller
and one corpus-change path.
