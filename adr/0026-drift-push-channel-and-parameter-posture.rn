# ADR-0026: Drift-push channel (O4) and floating-parameter posture (O5)

## Status

Accepted (Fable rulings under the ADR-0024 triage bar)

## Context

PLAN v2 §10 left O4 (which channel carries drift-push decisions to Sarthak,
per-commit or batched) and O5 (who tunes the goodwill engine's floating
parameters) open. Both are sub-L6: O4 is preference plumbing with a trivial
reversal, and O5's recommendation was already stated in the ratified plan.

## Decision

- **O4 — channel:** drift classifications are recorded per-commit into an
  append-only in-repo log, `design-questions/drift-log.rn` (same record
  discipline as the question queue), and *notified* batched — a local system
  notification via the goodwill-inbox notifier pattern at most once per
  session/day, pointing at the log. No new external service, no email, no
  ntfy dependency. Genuine narrowing/drift entries that meet the ADR-0024 bar
  additionally become design-question records (widenings never do — they are
  safe by construction).
- **O5 — posture:** adopted as recommended and ratified here: floating
  parameters (tier fractions, revenue-vs-usage weight) are Sarthak-tuned;
  v1 ships with sensitivity runs presented alongside the defaults; the engine
  never self-tunes. Parameter *values* are set by Sarthak at the v1 sitting —
  that sitting is already in the queue as Phase 1 acceptance, not a new ask.

## Consequences

- O4 and O5 leave the open-decisions list; the viewer carries O1, O2, O3,
  O6-visions, O7, O8 only.
- The Phase 2 drift-push spine implements against the log + batched-notify
  contract; changing channels later touches one notifier seam.
- If Sarthak wants a different channel he says so once; a superseding ADR
  swaps the seam.
