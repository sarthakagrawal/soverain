# Implementation plan: Invariant-preserving delivery sequence

## Operating rule

Keep the complete paid, privacy-explicit, opt-in-memory product specification as the target, but release only coherent vertical slices. Every shipped claim must already have server enforcement plus its applicable recovery, abuse, deletion, and accounting paths. Unready features must be explicitly unavailable—not simulated or partially enforced.

Progress is measured by gate evidence, not feature count:

- Negative-access and ordinary-client denial coverage
- Invariant, migration, model-based, and adversarial authorization tests
- Reconciliation difference
- Recovery, erasure, rollback, and fail-closed drills
- Founder acceptance and decision latency
- Independent review and remediation status

Re-estimate after every phase. Current estimates are 157–273 engineering person-months and 220–400 person-months for whole-program readiness, with approximately ±50% uncertainty until Phase 1 passes.

## Phase 0 — Establish invariant and release controls

### Deliverables

- Executable acceptance catalog mapping each planned claim to authorization, recovery, abuse, deletion, and accounting obligations
- Invariant suite covering:
  - `ShipScope` as an exclusive union
  - Balanced allocations after deterministic rounding
  - Memore creation only through explicit user action
  - Feature flags suppressing transitions without bypassing authorization
- Feature-state matrix distinguishing enabled, disabled, and unavailable capabilities
- Gate evidence and founder-decision records
- Mandatory human review assignments for security, privacy, payments, moderation, and releases

### Dependencies and gate

Requires sufficiently stable scope, timely founder decisions, and agreement that automated tests are release gates. Proceed only when each Phase 1 claim has executable acceptance criteria and fail-closed behavior. Stop if unavailable functionality cannot be distinguished from partially enforced functionality.

## Phase 1 — Boundary-disproving Matrix prototype

Target duration: four to eight weeks.

### Deliverables

- Minimal end-to-end prototype attempting to disprove the paired-principal Matrix boundary
- Server-side identity and authorization enforcement independent of the UI
- Ordinary-client and adversarial bypass harness
- Recovery and fail-closed exercises
- Written conclusion that the boundary held, failed, or remains unresolved
- Reusable semantics and tests without premature broad APIs

### Required tests and gate

Run negative-access, ordinary-client bypass, adversarial authorization, state-transition, recovery, rollback, and feature-flag tests.

Go only if the boundary survives bypass attempts, remains enforceable without UI-only rules, and yields reusable semantics. Stop and redesign if ordinary clients can violate it, recovery weakens authorization, or enforcement exists only in the UI.

If no trusted cohort will accept a partial or Managed-only product, switch to platform-first integration before pilots.

## Phase 2 — Freeze executable domain and Soverain contracts

### Deliverables

- Executable domain transitions and narrow Soverain contracts
- Frozen authorization predicates
- Typed exclusive `ShipScope`
- Deterministic allocation and rounding rules
- Explicit Memore-creation transition
- Versioning, migration, rollback, and narrow API contracts

### Required tests and gate

Run property tests for `ShipScope`, allocation balance, deterministic rounding, and explicit Memore creation; model-based transition tests; adversarial authorization tests; flag-disabled transition tests; and migration, rollback, and compatibility tests.

Proceed only when all invariants are executable and pass, migrations and rollback work, and no feature flag bypasses authorization. Stop if unresolved product or governance decisions prevent stable contracts or require throwaway semantics.

## Phase 3 — Invited Managed Harbor pilot

### Deliverables

- Managed-only invited pilot built on frozen contracts
- Explicit privacy profile and feature-limit disclosure
- Server-enforced identity and access boundaries
- Recovery, deletion, abuse-response, support, and incident procedures
- Feedback tied to gate evidence
- Founder product, governance, privacy, and release acceptance

### Required tests and gate

Run full negative-access and ordinary-client denial tests, recovery and deletion drills, abuse and incident exercises, migration rehearsal, fail-closed dependency tests, and pilot-surface accessibility checks.

Proceed only if the pilot is coherent and privacy-explicit, all claimed rules hold outside the UI, operational drills pass, and founder decisions are timely. Stop if Managed-only operation is unacceptable or privacy limits cannot be stated honestly. Switch to platform-first integration if the cohort assumption fails; use capped concierge validation if founder capacity or production confidence is insufficient.

## Phase 4 — Paid access and private knowledge

Deliver as separately gated slices.

### 4A: Paid access and allocations

Deliver licensed-provider integration for acquiring, KYC, sanctions, tax reporting, and money movement; balanced internal ledger behavior; deterministic allocations; reconciliation, reversal, recovery, and incident procedures. Keep automated payouts disabled.

Test zero unexplained reconciliation difference, deterministic rounding, allocation balance, duplicate/replay/reversal/partial failures, rollback, recovery, and adversarial authorization.

Proceed only after human payments, privacy, security, legal, and release review and successful reconciliation and recovery. If licensed providers cannot carry the required responsibilities, stop production automation and use capped concierge validation.

### 4B: Writ, Memore, and search

Deliver authorization and provenance contracts, explicit Memore creation, and complete erasure, recovery, and search-index removal paths.

Test that no implicit action creates Memore; verify creation, access, search, and deletion authorization; exercise end-to-end erasure, stale-index prevention, recovery, migration, rollback, and adversarial privacy behavior.

Proceed only when erasure covers every affected representation, recovery cannot restore intentionally erased material, and all private-knowledge transitions pass authorization and explicit-action tests.

## Phase 5 — Sealed E2EE

### Dependencies and deliverables

Requires stable identity and authorization contracts, proven recovery, pilot evidence, and an independent reviewer. Deliver Sealed E2EE; key, identity, recovery, deletion, and incident procedures; explicit Managed-versus-Sealed claims; independent security/privacy review; and remediation evidence.

### Required tests and gate

Run adversarial confidentiality and authorization tests, key and identity recovery drills, deletion and device-loss scenarios, migration and rollback tests, and fail-closed invalid-state tests.

Sealed remains unavailable until independent review is complete and material findings are remediated. Never represent Managed behavior as Sealed.

## Phase 6 — Extensions, automated payouts, and paid-Harbor federation

### Deliverables and dependencies

Keep all three disabled by default. Deliver, independently:

- Extension authorization, abuse containment, recovery, isolation, and rollback
- Automated payout authorization, reconciliation, reversal, recovery, and accounting
- Federation identity, authorization, abuse, recovery, accounting, partition handling, and failure isolation
- Required legal, support, incident, accessibility, and operational procedures

### Required tests and gate

Run cross-boundary adversarial authorization, extension isolation, payout replay/reversal/reconciliation, federation partition and recovery, expanded model-based transition, migration, rollback, and disaster-recovery tests.

Enable each capability independently only after its authorization, abuse, recovery, and accounting gates pass. Failure in one must leave it disabled without weakening shared predicates.

## Principal risks

- Matrix boundary fails: stop after Phase 1 and redesign.
- Cohort or Managed-only assumptions fail: use platform-first integration.
- Founder decisions lag: freeze affected transitions; consider capped concierge validation.
- Licensed providers are unavailable: keep payment automation disabled.
- Scope expands: re-baseline before accepting new work.
- AI creates false confidence: retain mandatory human review.
- Feature flags create maintenance debt: remove temporary paths after gates while retaining safety-required disabled states.
- Premature APIs create migration debt: expose only gate-approved contracts.
- UI outruns server enforcement: block release.
- Estimates appear overly precise: preserve wide ranges and re-estimate at every gate.

## Explicit non-goals

- Replacing the complete target with a thin demo
- Treating feature count or pilot speed as correctness
- UI-only simulation of authorization, privacy, accounting, or Memore rules
- Partially enforced Sealed, payout, extension, or federation transitions
- Voice/video
- A general Matrix inbox
- Multi-Harbor Ship ownership
- Rough Harbors becoming a regulated financial rail
- Early federation, extensions, or automated payouts
- Removing human review from critical decisions
