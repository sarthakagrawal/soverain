# ADR-0015: Renown VS Code v0.4 authoring, definition navigation, `.rnd/`, and save history

## Status

accepted

> Accepted 2026-08-18. Extends ADR-0013 and ADR-0014 without changing the
> Renown grammar or the frozen normative language specification. ADR-0016
> amends definition completeness. ADR-0017 supersedes the viewer-hosting and
> interaction decisions for extension v0.4.2. ADR-0019 supersedes §4 and the
> `.rnd`-specific save-history mechanics with regular Git-pinned manifests.

## Context

ADR-0014 introduced canonical `.rn` authoring, coined handles, append-only
definition versions, a resolution panel, and a receipt-backed replay lens. It
left four correctness gaps: a partial name could reach a write path, definitions
were not explicitly pinned in new source, corpus state was global, and registry
and card publication was not repository-atomic. It also did not define the
Reknown note package or deterministic prose-save history required by the v0.4
editor product.

The v0.4 contract is `specs/contracts/renown-vscode-v04-interfaces.md`. The
machine-readable package schemas are
`specs/contracts/reknown-package-1.schema.json` and
`specs/contracts/reknown-generation-1.schema.json`.

## Decision

### 1. Parser-owned authoring and source pins

Authoring discovers occurrences only from the parsed Renown graph. A token is
complete only after a non-name closure, sequence/meta closure, Enter, or paste;
letters, digits, `_`, and `-` never close it. As amended by ADR-0016, registered
entity-card documents and generated direct `def-vN` children are excluded by
context; declaration tags do not suppress cards, and nested meta-rags are
included.

Writes are limited to `file:` documents whose language is `renown` and writable
`reknown-rnd:` projections. Markdown and plain text remain read-only language
clients. Undeclared `prop_*` handles become propositions; other handles become
entities with `kind: null`; every placeholder card contains literal
`undefined`. A defined, unfrozen occurrence gets its active version as a direct
`def-vN` meta child. Existing modifiers and meta children are retained.
Pre-definition uses stay unresolved, frozen handles reject new uses, and
deleting an occurrence never deletes registry identity.

Every document resolves to its nearest ancestor `renown-registry.json`, except
when `renown.corpusRoot` explicitly overrides discovery. Language-server state
is cached by corpus. `renown/audit {}` remains valid; `{uri}` selects the active
document's corpus.

### 2. Semantic writes are repository transactions

Registry, card, and `.renown/lock.json` mutations go through one
repository-scoped coordinator. Its exclusive lock and recovery journal live
under Git private metadata. The coordinator captures target bytes and index
entries, refuses target conflicts, validates the prospective registry with the
real registry reader and cards with the real parser/identity reader, publishes
durably, and stages only named paths through a temporary index.

Semantic commits use Renown Bot as author and the repository's human identity
as committer and co-author. Failure before a commit restores worktree and index
state. On restart an interrupted transaction is finished when its commit
landed, otherwise rolled back. Successful transactions explicitly notify the
language server; watchers are fallback only. Semantic writes take priority over
the asynchronous content-save queue.

### 3. Definitions, navigation, and lenses

As amended by ADR-0017, one URI-keyed `WebviewView` follows the active eligible
source from a native Secondary Side Bar container and names the source inside
the view. It renders unique first-occurrence-ordered rags as literal definition
sequences with a collapsed searchable corpus archive. The legacy
`renown.showResolutionPanel` id remains an alias.

Hover and definition navigation select a version through the document lens.
As Composed chooses an explicit occurrence pin before labelled legacy
resolution; Latest chooses each active version; Custom stores independent
handle choices. Definition links target exact card ranges so VS Code navigation
history supplies Back/Forward.

Definition-card saves may change only the active prose. A change appends
`def-vN+1` and retains history. Form-only normalization may suggest `clarify`;
other edits require explicit clarify/narrow/widen selection. Narrow/widen carry
validated drift kind, likelihood, repository judge identity, and optional
basis. Split/merge freeze the current identity and record their counterpart
judgment in one semantic transaction.

The legacy-pin migration is reviewed: it resolves explicit pins first, then
receipts/Git evidence, previews edits, skips unresolvable occurrences, and
commits selected paths as one semantic transaction.

### 4. `.rnd/` is an immutable-generation package

A regular file ending `.rnd` is invalid. A `.rnd/` directory has a root
`reknown/package@1` manifest pointing to one `reknown/generation@1` manifest.
Generations live under `.generations/<generation-id>/`; each member is a stable
UUID-named `.rn` file containing exactly one top-level canonical sequence and
is protected by SHA-256. Old generations are retained.

The writable `reknown-rnd:` projection consists of one manifest-backed
`# Title`, then ordered sequence bodies. A save validates the whole projection,
matches exact members first and deterministic LCS overlap second, writes and
fsyncs a complete new generation, then atomically swaps the root pointer.
Identical saves are no-ops. On split the greatest-overlap sequence keeps the old
ID; on merge the earliest matched member keeps it. Projection span maps carry
logical member paths into LSP receipts and audit joins.

The Explorer contributes Reknown Notes and Create, Open, Adopt, Preview
commands. Adoption validates source, previews order, creates generation one,
then moves originals into a hidden recoverable backup. Preview is read-only and
is produced by canonical Renown stripping.

### 5. Deterministic manual-save commits

Manual saves of eligible `.rn` sources and changed `.rnd` members are collected
after 250 ms of quiescence. A canonical SHA-256 batch ID covers sorted baseline,
path, before-hash, and saved-hash records. Each changed `.rn` snapshot gets one
commit; package saves add one final activation commit. Auto Save is excluded by
default.

Exact snapshots and retry state live under Git private metadata. Each item uses
a temporary index, respects hooks/signing, and refuses merge conflicts, partial
target staging, validation failures, or a moved baseline without losing saved
bytes. Unrelated worktree and index state is never included.

Commit subjects are conventional and at most 72 characters. Bodies contain no
inferred intent: the real parser and deterministic LCS summary report factual
sequence/rag/pin changes, at most twelve bullets and 160-character stripped
excerpts. Canonical `Renown-Meta` uses `renown-save/1`, includes batch and
validation facts, and permits only validated, sorted custom string metadata
that cannot override reserved fields.

## Consequences

Newly authored content is explicit about the definition version it composes,
while legacy uncertainty remains labelled. Registry identity, definition
history, lock state, and package generations become crash-recoverable. Manual
source saves gain deterministic file-grain history without absorbing unrelated
changes.

The extension now owns more local Git operations and therefore may queue a
commit after a successful editor save. Queueing is visible and retryable; it is
not reported as a failed save. Full webview interaction, keyboard navigation,
and clean-profile VSIX installation remain interactive acceptance checks in
addition to the hermetic contract suites.
