# ADR-0024: Question-triage bar and the design-questions viewer

## Status

Accepted (user directive 2026-08-19)

## Context

Program handoffs were accumulating prose lists of mixed-altitude questions —
fundamental portfolio decisions beside L5-decidable engineering calls. The
user directed: only questions that answer fundamental design constraints or
approaches are worth his time; anything an L5-but-not-L6 engineer could
decide, Fable must decide and record; and what does reach him arrives through
one HTML viewer populated from a standard `.rn` format, both Fable-authored.
Physical impossibilities are shown in the same viewer rather than as prose
handoffs.

## Decision

1. **The bar.** Before any question surfaces to Sarthak it is triaged:
   implementation questions never surface; sub-L6 design calls are decided by
   Fable and recorded as ADRs (with the rationale, so an overturn is cheap);
   only fundamental design constraints, approach choices, vision seeds,
   sign-offs that must not be self-certified, and physical impossibilities
   survive.

2. **The format.** A surviving item is one record in `design-questions/`,
   conforming to `soverain/design-question@1` as specified in
   `design-questions/FORMAT.rn`: a single renown sequence
   `{<record: design-question … ^design-question>}` of `key: value` lines —
   `schema`, `id`, `kind` (`question` | `physical-ask` | `sign-off`),
   `status` (`open` | `answered` | `done`), `phase`, `title`, `question`,
   `whyFundamental`, `options` (` || `-separated, each `label — tradeoff`),
   `recommendation`, `defaultIfUnanswered`, `unblocks`, `answer` (empty until
   ruled). One record per file, filename = `id`.

3. **The viewer.** `design-questions/viewer.html` is a single self-contained
   file: it embeds the record bytes verbatim in `text/renown` script blocks,
   parses the record format in-page, and renders cards grouped by kind and
   status with the recommendation and default-if-unanswered visible. The
   viewer is regenerated (records re-embedded) whenever the queue changes,
   and republished to the same Artifact URL so Sarthak always has one link.

4. **Answering.** Sarthak answers in chat or by filling a record's `answer:`
   line; Fable folds the ruling back (status → `answered`, then `done` when
   acted on), records consequential rulings as ADRs or DECISIONS entries, and
   republishes.

## Consequences

- `HANDOFF-plan-v2.rn`-style prose blocker lists are superseded as a question
  surface; handoff documents remain as procedure references only.
- The bar binds every agent in the program: architect and tdd passes must
  decide-and-record rather than ask, and their contracts say so.
- Wrong sub-L6 calls are corrected by superseding ADRs, not by widening what
  reaches the human.
- First triage under the bar: ADR-0025 (six R3 proposal questions decided),
  ADR-0026 (O4, O5 decided); O1/O2/O3/O6-visions/O7/O8 plus the physical
  asks and sign-offs populate the viewer.
