# ADR-0004: Normative spec freeze — the v1 implementation contract

## Status

accepted (2026-07-27)

## Context

The spec corpus mixes vocabulary and semantics from five Renown draft generations, an
aspirational README, and 30+ analyses; multiple documents flag "which document is
normative" as the program's #1 risk (`design_questions/rust-vs-typescript/README.md`
§14). Implementation by dispatched subagents requires one frozen, citable contract with
fixtures as tie-breakers. Sources are at git tag `spec-baseline-1.0`.

## Decision

`specs/normative/` is the v1 contract, consisting of:

- **renown-spec-1.0.md** (frozen copy of `renown/renown-spec-0.9.md`) and
  **renown-types-1.0.md** (frozen copy of `renown-types.md`) — with v0.9 winning the
  identifier grammar, canonical decimal strings for numeric storage, and the seven
  mathematical-review defects adjudicated in the file headers.
- **kernel-1.0.md** (frozen copy of `design_questions/five-form-kernel/README.md`, Rule
  DSL extended with pinned `glob-v1` + `prefix`).
- **harkness-grounding-1.0.md** (frozen copy of `memore/harkness-unscoped-agents.md`;
  error string contractual).
- **authority-model-1.0.md** and **definition-protocol-1.0.md** (new distillations: the
  authority state machine, advisory/native labeling, disjoint governed regions, the
  Definition record, 7 sorts, 8 named operations, canonical encoding + digest).
- **products-1.0.md** (from `soverain-build-spec.md` with naming corrections) and
  **CONFLICTS.md** (12 resolved drifts, one line each).

Decision recorded in the find-tradeoffs store as `renown-1.0-freeze`. The freeze is
enforced three ways: this path is ADR-guarded (commit-msg hook), conformance fixtures
encode its semantics (`conformance/`), and from dogfood gate D3 the files are hash-locked
via Written.

## Consequences

- Every TaskRequest cites `specs/normative/*` — never the historical drafts — and
  fixture disagreements are resolved in favor of the frozen text plus CONFLICTS.md.
- Changing any frozen file requires a new accepted ADR (and post-D3, an unlock commit);
  v1.1 drafts accumulate in `specs/drafts/` instead.
- The historical corpus (renown/, design_questions/, readme-*.md, root spec files) is
  never edited retroactively; it remains the provenance trail.
