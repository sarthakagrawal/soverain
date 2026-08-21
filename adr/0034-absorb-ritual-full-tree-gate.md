# ADR-0034: An absorb is gated by the whole tree, never by its own product

## Status

Accepted (2026-08-20, orchestrator ruling under the ADR-0024 triage bar)

## Context

A concurrent Codex session authored voice + ASL multimodal input inside the
working tree. It was absorbed under direct user ratification as `2aa4de9`, and
its gate ran **130/130 product tests** — the `products/renown-vscode` suites —
green, `tsc -b --force` clean, no secrets, no governance paths. The commit
message records exactly that scope, honestly.

Three hours later a full-tree run showed **1694 pass / 2 fail across 171
files**. Both failures were caused by the absorb, and neither was reachable
from the product suites:

- `fleet/test/darksight.test.ts` pins the Renown extension manifest against
  the Darksight capability catalog. The absorb added ten commands and one
  setting to the manifest and to the extension's registrations, but not to the
  catalog or to `fleet/darksight/source-ownership.json`. The fleet's own
  classifier rates the result `manifest-drift … release-blocking` and
  `unclassified-source … release-blocking`. {<This was real cross-product drift, not a stale count: Darksight claimed a bijection with a surface it had never seen. ^evidence>}
- `conformance/renown-e2e/vscode-doc-claims.test.ts` runs `VSC-SETTINGS-V4-1`,
  which pins the manifest's settings keys to exactly the set documented in the
  user guide. The eleventh setting had no documentation and no checker entry.

{<The program already holds the rule that would have caught this — R4 lesson 4: a gate scoped to a subtask cannot see repo-wide pins, so `passing >= number_of_tests` over a subtask's own suite proves nothing about the pins that suite does not run. The rule existed; the absorb path was simply never bound by it. ^rationale ^recurrence>}

## Decision

**1 — The absorb gate is the full tree.** {<No absorb of externally-authored work commits until `bun test` has been run over the WHOLE repository and its pass/fail counts are recorded in the commit body — not the product suite, not the touched package, the tree. A product-scoped run may be used to iterate; it may never be the gate. ^decision ^gate>}

**2 — The counts are stated, and stated as a delta.** {<The absorb commit body records `before → after` totals (files, pass, fail) against the last recorded full-tree green. A green claim with no number is not a green claim. ^decision ^evidence>}

**3 — Cross-surface propagation is part of the absorb, not follow-up work.** {<When absorbed work adds a command, setting, capability, exported symbol, or documented claim, the absorbing agent propagates it to every registry that mirrors that surface — the Darksight capability catalog, `source-ownership.json`, the documentation claim checkers — in the same commit or an immediately following one, before the tree is left. A surface added in one place and mirrored nowhere is drift the moment it lands. ^decision ^propagation>}

**4 — Where the mirrors are.** {<The known mirror set today: `products/darksight/src/capabilities.json` (+ its `baseline` counts), `fleet/darksight/source-ownership.json`, `products/darksight/src/adapters/native-adapters.json`, `conformance/renown-e2e/vscode-doc-claims.ts` (VSCODE_CLAIMS), `conformance/renown-e2e/doc-claims.ts` (CLAIMS), and the `node-smoke-*.mjs` exact-export sweeps. This list is maintained here; an absorb that finds a mirror missing from it adds it. ^contract ^registry>}

**5 — Honest labelling survives.** {<Absorbed work keeps its provenance line and its authoring model; this ADR changes the gate's SCOPE, not the practice of recording who wrote what. ^constraint>}

## Consequences

- Absorbs get slower — a full-tree run is ~3 minutes on this machine. {<That is the correct price: the two defects this rule would have caught were both release-blocking by the repository's own classifier, and both sat on `main` through five subsequent commits. ^rationale>}
- {<The same reasoning applies to any commit that lands work the orchestrator did not itself dispatch through the harness — the harness path already re-derives the full tree at the gate. The absorb path was the hole. ^scope>}
- Reversal: a superseding ADR, or a mechanical pre-commit hook that makes the rule unnecessary by enforcing it.

## Amendment 1 (2026-08-20, same session)

{<The mirror list in decision 4 was incomplete on first authoring. `products/darksight/test/catalog.test.ts` holds a SECOND copy of the catalog baseline counts and of the per-kind capability counts; it belongs to the mirror set. It was found by the full-tree gate this ADR mandates, minutes after the ADR was written — the rule catching its own author is the cleanest available evidence that scope, not care, was the missing thing. ^amendment ^mirror ^evidence>}
