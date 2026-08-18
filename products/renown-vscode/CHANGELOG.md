# Changelog

All notable changes to the Renown extension are recorded here.

## [0.5.0]

### Added

- An opt-in local AI surface with `off`, read-only Mac `local-preview`, and
  fail-closed `certified-linux` modes; the default remains `off`.
- Authenticated LM Studio routing for exact `local-math` and `local-writer`
  aliases, including formal-first mixed work and code-enforced corpus
  vocabulary checks.
- Certified exact-path Writ disclosures from committed `.rn` Git objects,
  independently verified and recorded as durable content-addressed access
  receipts without plaintext.
- Native Linux isolation attestation, service-UID separation, owner-only Unix
  sockets, signed write authority, witnessed append-only audit, cgroup
  revocation, and encrypted identity checkpoints.
- Reviewable insertion proposals whose trusted apply path preserves every
  original byte and adds `^machine-provenance1` to every inserted sequence.

### Changed

- The LSP client import now passes through a local test seam; the production
  runtime and packaged behavior are unchanged.
- Documentation conformance now proves the additive v0.5 surface while keeping
  all eight v0.4 settings, ten v0.4 commands, Reknown Notes view, and existing
  editor behavior pinned.

### Security

- Broker protocols reject unknown fields, stale or incomplete editor evidence,
  oversized requests, ambiguous replies, unauthorized audit roles, model tool
  calls, endpoint/model substitutions, and certified-to-preview downgrade.
- Closing or cancelling a VS Code request aborts the broker request and the
  underlying LM Studio HTTP stream.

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
