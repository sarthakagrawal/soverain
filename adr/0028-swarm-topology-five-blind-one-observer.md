# ADR-0028: Philosophy swarm topology — five blind, one observer

## Status

Accepted (Sarthak's O2 ruling, 2026-08-20, via the design-questions protocol;
defaults delegated to Fable — "take your defaults for everything else")

## Context

O2 asked what the five philosophy agents may see of each other and whether
barriers cover coordination metadata. The ruling (verbatim in the o2 record)
goes further than the listed options: it adds a sixth agent — an observer of
all five with private-only writes, existing to study how the five interact
inside the goodwill gift economy, how each is doing on its goals, whether
they drift toward one another, and to keep living biographies of them. Its
character brief: someone who fundamentally studies power relationships and
social interactions and appreciates extraordinary beauty — it wants beautiful
things created and pursues that by studying and improving the system it is
obsessed with.

## Decision

1. **The five are mutually blind, metadata included** (the delegated default,
   matching the record's recommendation): no agent among the five can read
   another's workspace, git history, task DB rows, or renown index entries.
   These are exactly the four escape-battery channels of the wall — the
   topology is enforceable, not aspirational, once Phase 0 lands.
2. **The sixth — working name "the biographer" (default; one line to
   rename)** — holds read-all over the five's workspaces AND their
   coordination metadata, and write access to exactly one place: its own
   private space, invisible to the five. It produces, in that space:
   interaction analyses in the gift-economy frame, per-agent goal
   assessments, drift-toward-one-another findings, and living (longitudinally
   updated, `.rn`) biographies of each of the five.
3. **Influence is Sarthak-mediated, always** (default): the sixth has zero
   write path into the five's worlds — no injection, no feedback, no shared
   artifacts. "Improving the system" happens exclusively through its
   recommendations to Sarthak; only his rulings change the swarm.
4. **The observer never enters the economy** (default): the sixth's writings
   mint no goodwill, write no contact sheet, and are not ledger engagements —
   an observer that participated would Goodhart the very gradient it studies.
   Its private corpus is visible to Sarthak alone (and to the spine as pure
   transport).
5. **Scheduling is unchanged**: the swarm remains gated on Phase 0 (the
   barriers must be real) and Phase 1 (the economy it is studied within must
   exist). This ADR removes O2 from the gate list; it does not schedule.

## Consequences

- The wall's scope compiler gains a required expressiveness class: six-scope
  sets of five disjoint scopes plus one read-all/write-private observer, over
  fs AND metadata channels. This lands as test vectors in the existing W1/W5
  waves of `plans/phase0-wall-contract.rn`, not as a new wave.
- The biographer's character brief is preserved verbatim in the o2 record and
  seeds its eventual agent definition; drift detection will want the renown
  embedding machinery (implementation detail, deferred to scheduling).
- O2 leaves the open queue; the swarm's gate list is now Phase 0 + Phase 1.
