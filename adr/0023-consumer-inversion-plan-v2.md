# ADR-0023: Consumer-inversion program plan (PLAN v2)

## Status

Accepted (user ratification 2026-08-19, in-chat: "approve this plan and implement")

## Context

The M0–M4 stack floor, the renown deep-build program (R0–R4), and Wave C entry
were executed under the 2026-07-27 plan, whose remaining M5–M17 graph assumed
stack-first, milestone-serialized development. Since then two bodies of work
arrived consumer-first and in-flight: the Codex nativeization foundation
(census, freeze/scan controllers, `fleet/capability-demand@1` queue) and the
goodwill-core extraction. Both were untracked on `codex/case-aware-renown`,
and the fleet control plane (ADR-0022) had already made "consumer demands a
capability, human ratifies exact bytes, activation gates on parity receipts"
the operative governance shape. The plan and the practice had diverged.

`plans/PLAN_consumer-inversion_20260819.rn` is the co-designed v2 draft
(yes-and ledger provenance recorded in the document). The user ratified it.

## Decision

PLAN v2 replaces the M5–M17 milestone graph in `DEVELOPMENT_PLAN.md`. Its
operative content:

- **Operating law (P2-as-law)**: consumer apps draft ahead against unactivated
  capabilities; the block is at ACTIVATION, never at build. One demand queue
  format: `.rn` records conforming to `fleet/capability-demand@1` under
  `fleet/nativeization/demands/`. Unblock is per-consumer, not global — the
  global exit-2 of `nativeization check` is amended to per-consumer scope.
- **Ladder**: Phase 0 (the wall — provable harkness separation on
  soverain-hetzner, M12+M13 promoted) ∥ Phase 0.5 (nativeization window in
  repo) → Phase 1 (goodwill v1 rooted at the superuser's ledger) → Phase 2
  (renown-first authorship + drift pushes) → Phase 3 (staged width 2→7
  streams). The five-agent philosophy swarm is gated on O2 + Phase 0 +
  Phase 1 and is not scheduled.
- **Ratification queue** (each item its own decision): R0 commit/gate the
  untracked foundation; R1 harkness enforcement paths first; R2 protected
  fleet schemas/controllers; R3 renown workbench boundary; R4
  account-authenticated bootstrap; R5 this supersession.
- **Model policy**: design and review-before-merge gates: Fable. All
  implementation: gpt5.6 sol max on the soverain-hetzner machine — operative
  once Phase 0 and ratification item R4 land; the recorded local harness
  policy remains the interim executor (DECISIONS 2026-08-19).
- **Authoring rule**: any file that would be `.md` or `.json` is authored
  `.rn` (or projected `.rnd`); ecosystem-mandated files are checked-in
  projections with `.rn` canonical.
- **Credentials rule**: credentials and auth material live outside every
  groundable workspace and every executor-readable scope, except the
  executor's own bounded cache.

"master" in the plan's R0 resolves to this repository's mainline `main`
(no `master` branch exists).

## Consequences

- The M5–M17 backlog entries are superseded; disposition of displaced
  M15–M17 is open decision O7. Dogfood gates D2–D5 lose their milestone
  anchors and re-anchor when O6/O7 resolve.
- The "Stack-first" standing rule is replaced by the operating law; stack
  gaps become capability demands in the one queue.
- Ratification of R1–R4 in principle does not authorize any protected write:
  each protected change still requires the exact-byte, signed approval
  receipt (ADR-0022), and governance-control paths remain direct-human-only.
- Open decisions O1–O8 stay open; nothing in this ADR resolves them.
- R4's owed Fable acceptance (`renown/HANDOFF.md`) is carried, unaffected.
