# ADR-0017: Renown Secondary Side Bar sidecar and inline definition transactions

## Status

accepted

> Accepted 2026-08-18. Amends ADR-0015, ADR-0016, and the Renown VS Code
> v0.4 interface contract for extension version 0.4.2. It does not change the
> Renown grammar, registry schema, LSP protocol, settings, or public commands.

## Context

The definition viewer occupied an editor column and repeated the same rags
across five status sections. Opening, hiding, or focusing that panel could
compete with the source being followed. Definition repair was available, but a
rag with no registry/card identity needed a placeholder commit before its first
meaning could be recorded.

VS Code 1.106 adds the stable `viewsContainers.secondarySidebar` contribution
point. A native view there can remain present without consuming an editor tab
and lets VS Code preserve user visibility and placement choices.

## Decision

The extension contributes exactly one container titled `renown` in the native
Secondary Side Bar and exactly one webview view titled `renown`. Both existing
definition-viewer command IDs reveal that view. The extension registers a
`WebviewViewProvider`; it does not create an editor `WebviewPanel` for this
experience. VS Code owns visibility and placement persistence.

The controller tracks the source by URI. Active `.rn` editors and writable
`.rnd/` projections retarget it. Markdown, plain text, webview focus, transient
undefined editor events, and registered canonical cards do not. Hiding or
closing an editor does not discard the tracked model. Selecting a rag reveals
its first occurrence in the tracked source.

The view shows current-document rags once in first-occurrence order. Meta-rag
nesting is indentation plus hairline structure; repeated occurrences use a
small count. Each row is composed as an oversized `^rag` and a literal
`{<meaning ^def-vN(active)>}` sequence. The archive of other corpus identities
is collapsed and searchable. There are no cards, white input surfaces,
textareas, gradients, rounded corners, shadows, external fonts, or decorative
images. Missing meanings are empty focusable rules in the unresolved theme
color. Blocked meanings use a broken rule and show their exact reason.

Missing meanings and the selected active version are contenteditable.
Historical lens versions and frozen identities are read-only. Enter commits,
Shift+Enter inserts a line break, and Escape restores the prior text. Drafts
are keyed by source URI and handle in retained webview state. Model refreshes
patch rows by key and leave the active editor node and selection intact.
Pending, success, and failure messages belong to the affected sequence; a
failure retains its draft.

An explicit first meaning for a missing card passes to the existing semantic
coordinator as one prospective registry, `def-v1(active)` card, and lock
update. Proposition routing, typed tag declarations, declared custom paths,
identity checks, target conflict checks, hooks, rollback, and unrelated
worktree/index preservation remain coordinator invariants. Automatic completed-
rag registration still creates literal-`undefined` placeholders. Existing
cards continue through append-only clarify/narrow/widen revision logic.

The view is deterministic and local. It introduces no network, telemetry, AI,
or generated prose behavior. It uses VS Code theme tokens, visible keyboard
focus, live status regions, responsive layout, forced-color support, and no
motion dependency.

## Consequences

Renown remains present as a quiet co-pilot without displacing source editors.
The primary repair gesture is the missing meaning itself, while batch repair
remains a small utility. First definitions no longer require two commits, and
all successful writes still use the single corpus-change notification path.
VS Code 1.106 becomes the extension engine and ambient-type floor.
