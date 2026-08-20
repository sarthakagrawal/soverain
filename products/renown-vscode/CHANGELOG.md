# Changelog

All notable changes to the Renown extension are recorded here.

## [0.6.0]

### Added

- Parser-independent TextMate highlighting for direct rags, meta-rags,
  modifiers, directives, escapes, and structural punctuation, including
  unfinished sequences.
- Host-safe TypeScript, JavaScript, and Python support restricted to canonical
  comment and docstring prose regions.
- Cached strict analysis with provisional cursor-local completion, hover, and
  definition recovery while unrelated syntax is incomplete.
- Declared-tag constraint documentation, modifier snippets, native inline
  diagnostics, and optional Renown Obsidian and Renown Paper themes.

### Changed

- Replace delimiter-opacity decorations with grammar-owned syntax roles that
  work with any VS Code theme and without the language server.
- Keep ordinary workspaces without a Renown registry silent while retaining an
  actionable missing-registry warning for native `.rn` documents.

## [0.5.0]

### Added

- Host-neutral `@soverain/renown-rnd` engine with snapshot-token planning, compare-and-swap publication, Git blob pins, revision-ref reachability, rollback journals, update inspection/application, base `.rn` projection, and legacy migration preview.
- Compact sequence outline with title/path/save state, visible head paths, pin abbreviations, update badges, Compare/Apply actions, current rag meanings, and corpus search.
- Default physical `*.rnd` opener into the native projection editor; raw JSON remains available through **Open With → Text Editor**.
- Workspace Trust gating for revision/definition writes, hooks, validators, conversion, migration, and update application.

### Changed

- Replace hidden immutable-generation `.rnd/` directories with regular `reknown/document@2` manifests, visible `<name>.rnd.parts/*.rn` heads, `.renown/sequences.json`, and append-only `refs/renown/revisions` reachability.
- Make projection saves lossless and concurrency-safe: unaccounted bytes reject, direct `.rn` saves do not advance pins, and split/merge or two-sided divergence requires explicit reconciliation.
- Publish one save-history commit containing the manifest, sequence index, changed heads, and lineage instead of per-generation commits.

### Security

- Document that transparent `.rnd` composition storage is neither encrypted nor permission-enforcing.

## [0.4.2]

### Changed

- Replace the editor-tab definition viewer with one lowercase `renown` webview in a native Secondary Side Bar container, requiring VS Code 1.106 or newer.
- Render each followed-source rag once in first-occurrence order as literal Renown definition syntax, with nesting, restrained repeat counts, unresolved/blocked rules, and a collapsed searchable corpus archive.
- Make missing and active meanings inline-editable with Enter to commit, Shift+Enter for a line break, Escape to restore, URI/handle-scoped drafts, keyed refresh, and inline pending/success/failure feedback.
- Make both definition-viewer command IDs reveal the same persistent native view and make rag selection reveal the first use in the tracked source.
- Publish a missing rag's registry entry, `def-v1(active)` card, and lock update in one semantic transaction and one commit while preserving the append-only revision path for existing definitions.
- Show useful hover for every parsed rag: versioned meaning for defined identities, registry constraints for declared tags, and an explicit needs-definition state for unresolved rags.
- Explain an empty Reknown Notes view and offer direct Create and Adopt actions instead of presenting a blank tree.
- Raise the VS Code engine and ambient API pins to 1.106 and keep packaging smoke output away from the existing VSIX artifact.

## [0.4.1]

### Fixed

- Treat `tags` declarations as modifier constraints rather than canonical definitions, so typed single-word rags receive their own cards.
- Discover direct and nested/meta-rag definition obligations from complete parser trees while excluding generated `def-vN` pins and card protocol documents.
- Create multi-rag placeholder cards, registry mappings, and the lock in one fail-closed, idempotent semantic commit without adopting conflicts or rewriting the existing `tags` block.
- Follow the active Renown source by URI in the definition viewer, name that source in the panel title/header, preserve it across webview/card focus, and refresh it after every semantic write.
- Add one active-document action that creates all missing definition files transactionally.

## [0.4.0]

### Added

- Parser-owned automatic rag registration with explicit `def-vN` source pins.
- Nearest-registry multi-corpus language-server contexts and per-document As Composed, Latest, and Custom definition lenses.
- A live, searchable definition viewer with exact-version hover and definition navigation; the former resolution-panel command remains an alias.
- Append-only definition-card save handling, reviewed legacy-pin migration, and split/merge definition operations.
- Immutable-generation `.rnd/` directory packages, writable projections, the Reknown Notes view, and Create/Open/Adopt/Preview commands.
- Deterministic, file-grain manual-save commits with factual summaries, canonical `Renown-Meta`, validators, and a Git-private retry queue.
- Repository-scoped semantic write transactions with private locking/journaling, prospective validation, recovery, and targeted language-server reloads.

### Changed

- Markdown and plain text keep read-only language intelligence; corpus writes are limited to `.rn` and editable `.rnd/` projections.
- Registry, definition-card, and lock updates now commit as one validated transaction without including unrelated staged work.

## [0.3.0]

### Added

- Canonical whole-line `.rn` authoring, coined rag placeholders, append-only definition versions, the resolution panel, and the original version lens.
- `renown.authoring.enabled`.

## [0.2.0]

### Added

- Completion for the approved tags in a project folder, driven by `renown-registry.json`.
- Hover text with the meaning of a tag, its version, and any warning.
- Marks on a tag that is not on the approved list.
- Short labels beside a tag.
- `Renown: Show Entity Card` — the full record for the tag at the cursor.
- `Renown: Show Audit Report` — the audit numbers, in the Renown output panel.
- `Renown: Refresh Audit Status` — a new count for the bottom bar.
- `Renown: Restart Language Server` — restarts the background helper.
- The audit status item in the bottom bar, with the `no receipts` and `audit unavailable` messages.
- The settings `renown.corpusRoot`, `renown.receipts.enabled`, and `renown.serverPath`.
- The **Get Started with Renown** walkthrough.
- A user guide, a word list, and four diagrams, in `docs/`.
