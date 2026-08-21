# ADR-0003: M0 bootstrap — monorepo home, toolchain, harness, and governance surfaces

## Status

accepted (2026-07-27)

## Context

soverain2 was a spec-only repository (~19k lines of design markdown, zero code). The
approved implementation program (see `DEVELOPMENT_PLAN.md` and the user-approved plan of
2026-07-27) requires: implementation inside soverain2 as a monorepo; TypeScript-first with
a narrow Rust broker later; all code written by dispatched subagents through the
`subagent/` orchestrator harness with test-first `test_content`; a conformance suite that
protects stack invariants from app-driven erosion; and ADR-guarded architecture surfaces.

The subagent harness pre-commit hook runs diff-scoped `bun test`, which forces the
dev-time test runner. The product runtime target is independently fixed by the specs
(strict TypeScript on Node >= 24; `design_questions/rust-vs-typescript/README.md` §1.5:
no Bun commitment for the product runtime).

## Decision

1. **Monorepo home:** soverain2 itself. Workspaces: `packages/*`, `products/*`,
   `conformance`. Existing spec directories stay in place; normative contracts are frozen
   by copy into `specs/normative/` (ADR-0002).
2. **Toolchain:** bun 1.3.x as dev-time runner (`bun:test` in all tests; forced by the
   harness); products ship ESM for Node >= 24 with `#!/usr/bin/env node`; strict
   `tsconfig.base.json` (NodeNext, noUncheckedIndexedAccess, exactOptionalPropertyTypes);
   ArkType ^2.2 pinned at root; fast-check for property tests; SQLite through a dual seam
   (`bun:sqlite` under bun, `node:sqlite` under Node) so products stay
   zero-native-dependency.
3. **Harness:** installed from `/Users/atlantic-01/dev/soverain/packages/principality/subagent`
   via its `setup-repo.ts`; `core.hooksPath` = `subagent/hooks`. The principality schema
   makes `test_content` optional; **this program re-imposes it as mandatory by process
   rule** — the merge gate rejects any dispatched subtask lacking real `test_content`.
4. **Governance surfaces:** `dependency-registry.json` governs every dependency by
   capability class. ADR-guarded patterns (substring match, see
   `subagent/hooks/adr-config.json`): the harness contract files, every package public
   entry (`/src/index.ts`), `specs/normative/`, `conformance/fixtures/`, and
   `dogfood/gates/`. Commits touching these require an `[ADR-NNNN]` reference.
5. **Conformance fixture #1:** `conformance/fixtures/renown/rag-as-rule.{rn,md}` — a
   byte-copy of `design_questions/codex-analysis/renown-for-code/RAG-AS-RULE-ANALYSIS.{rn,md}`,
   the only real Renown-syntax document in the corpus. The strip round-trip over this pair
   is the first compiler gate (M1).

## Consequences

- Every dependency addition needs a `dependency-registry.json` entry before commit.
- Every commit touching a guarded surface needs an accepted ADR reference, including
  commits made by dispatched subagents (their `subagent_instructions` must name the ADR).
- Tests import `bun:test` and run under the harness hook unchanged; Node compatibility of
  shipped code is proven separately by `conformance/node-smoke.mjs` at merge gates (from
  M1 onward).
- The frozen-spec and fixture surfaces cannot drift silently; changing them is a visible,
  ADR-bearing act.
