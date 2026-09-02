# ADR-0027: Tide semantics — contact-sheet carryover, goodwill half-life decay

## Status

Accepted (Sarthak's O3 ruling, 2026-08-20, via the design-questions protocol)

## Context

O3 asked what survives a tide reset. The ruling, verbatim: "Contact-sheet
carryover — revealed-preference memory survives, allocations still re-derive;
value compounds through preference only" and "calculated goodwill decays.
initialized at half life (half of good will is lost every tide) but the decay
rate itself is a free parameter the system can modify to improve."

## Decision

Recorded interpretation (composed from both clauses; cheap to correct):

1. **Carry state across a tide is exactly two things**: the contact sheet
   (revealed-preference memory, carried intact) and calculated goodwill
   (carried **decayed** at rate *r*, initialized *r₀ = ½* per tide).
   Allocations are never carried — they re-derive every tide from the ledger
   plus the carry state.
2. **Carry never mints.** "Value compounds through preference only" is read
   as: carried goodwill can only shrink; growth enters solely through fresh
   engagement recorded in the ledger. Every unit of value therefore traces to
   engagement through a decay chain — the zero-value-without-engagement
   invariant restated over provenance.
3. **The decay rate is the ONE system-tunable parameter.** This supersedes
   ADR-0026's blanket "the engine never self-tunes" for exactly this
   parameter; every other floating parameter stays Sarthak-tuned. Guardrails,
   so the exception cannot quietly widen: the v1 tuning objective is
   **next-tide revealed-preference fit** (the rate that makes decayed-goodwill
   rankings best agree with the following tide's actual revealed preferences —
   the ledger supplies its own target; a Fable-decided default under the
   triage bar, one line to overturn); every rate change is a first-class,
   recorded tide artifact (the drift-log discipline), never a silent update;
   and the rate is a parameter of the pinned evaluator's *input*, so replaying
   any historical tide with its recorded rate byte-reproduces it.
4. **The idempotence invariant is restated, not weakened**: replaying a tide
   over identical inputs (ledger slice, carried contact sheet, carried
   goodwill, recorded rate) reproduces identical allocations AND identical
   outgoing carry state, byte-for-byte. Decay application is deterministic and
   exact-rational (½ and its successors are exact in the rational core — no
   float drift).

## Consequences

- The Phase 1 property suites gain decay vectors: per-tier conservation holds
  over fresh + decayed-carry; provenance-tracing replaces the naive
  zero-without-engagement check; a rate-change replay vector pins guardrail 3.
- O3 leaves the open queue; with it, half of the wall contract's §7 survivor
  (the ledger READ grant) is settled — the tide sprint's scope reads the root
  ledger; O8 still gates the contact-sheet WRITE semantics.
- The o3 record is folded (status answered); the viewer republished.
