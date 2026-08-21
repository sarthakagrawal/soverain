# Renown VS Code v0.5 `.rnd` contract amendment

> Status: **accepted** · ADR-0019 · 2026-08-18. This document supersedes
> `renown-vscode-v04-interfaces.md` §§2 and the `.rnd` portions of §§3–6.

## Storage

- A current `.rnd` is a regular `reknown/document@2` manifest described by
  `reknown-document-2.schema.json`.
- `.renown/sequences.json` obeys `reknown-sequences-1.schema.json` and maps one
  stable UUID to a nullable current path and recorded Git blob.
- Every manifest member pins a Git blob. The blob and every Renown-created
  sequence revision remain reachable from `refs/renown/revisions`.
- A visible head contains exactly one top-level canonical sequence. Nested
  sequences stay inside that head. Paths never determine identity.
- Transparent `.rnd` storage is not encryption or permission enforcement.

## Host-neutral engine

`@soverain/renown-rnd` exposes `openRnd`, `project`, snapshot-token
`planPublish`/`publish`, `inspectUpdates`/`applyUpdates`, `openRnProjection`,
and previewed legacy migration. Its source imports no editor API.

Projection spans carry `sequenceId`, `pinnedBlob`, nullable current path, and
exact UTF-8 projection/member ranges. The protocol retains `memberId` and
`memberPath` aliases during v0.4-client compatibility.

## Save and concurrency

- A projection body is lossless: every non-whitespace byte after the title is
  owned by exactly one top-level canonical sequence. Otherwise Save rejects
  before mutation.
- Save compare-and-swaps the opening manifest, index, loose heads, repository
  baseline, and Renown revision ref. External changes require reload/compare.
- Changed heads, manifest, index, lineage, and revision reachability use a
  recoverable journal. Save history stages publication paths in one commit.
- A direct tracked `.rn` save records a new loose-head revision but advances no
  `.rnd`. Unrecorded external bytes are visible but not applicable.
- Split/merge requires explicit retained identity and appends lineage. Exact
  reorder and unambiguous one-to-one edits retain identity automatically.
- Typing, hover, open, and abandoned buffers create no durable files/commits.

## VS Code surface and trust

The default custom opener for physical `*.rnd` manifests redirects to the
native `reknown-rnd:` text editor; **Open With → Text Editor** remains the raw
JSON escape hatch. The sidecar shows title/path/status, ordered sequence
excerpts and paths, pin abbreviations, newer/unrecorded badges, Compare/Apply,
current-rag meanings/status, repair, and searchable corpus archive.

Workspace Trust is mandatory for definition writes, revision recording,
publication, update application, migration, hooks, and validators. Untrusted
workspaces can parse, project, hover, navigate, and inspect.

Legacy `.rnd/` packages open read-only. Migration previews UUID/path mapping,
preserves member UUIDs, creates visible heads/pins, and retains the directory
under `.renown/migrations/`. `.rn` conversion is separate, previewed, and never
deletes the source.
