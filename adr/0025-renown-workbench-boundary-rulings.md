# ADR-0025: R3 workbench-boundary proposal rulings (Q1–Q6)

## Status

Accepted (Fable rulings under the ADR-0024 triage bar)

## Context

`fleet/type-change-proposals/renown-workbench-boundary.rn` §7 raised six open
questions. Under the question-triage bar all six are L5-decidable: each has a
recommendation already grounded in repo evidence, bounded blast radius, and a
cheap reversal path. None reaches the human; each is ruled here, and the R3
ceremony reviews the resulting bytes anyway.

## Decision

- **Q1 — seventh ceremony path: YES.** The conformance suite lands as
  `conformance/renown/workbench.test.ts` (bun-discoverable), joining the six
  `darksightBoundaryPaths` in the R3 manifest. A plain `.ts` runner would be
  invisible to `bun test` — the vacuous-pass class as a layout choice.
- **Q2 — renown-vscode rewiring: same capability.** Rewiring renown-vscode
  onto the package and deleting its local replica is ordinary post-R3 agent
  work under the same `capabilityDemandDigest`; no second demand. The census
  keeps tracking its replica rows until deletion.
- **Q3 — `"untrusted"` widening: ACCEPTED.** The save request carries
  `trusted` and the outcome vocabulary gains `"untrusted"`: trust is decided
  inside the boundary, consumers only declare. This is the prohibition
  ("no product-local workbench authority") made typable.
- **Q4 — registry reading: identity-now / availability-later.** The 42-row
  registry commits capability *identities* at R3; flipping a row's
  availability is not a ceremony. Matches the operating law: activation
  gates, identity does not churn.
- **Q5 — generated `web/vendor/` bundle: gitignored.** It is a compiled
  artifact under the fleet's compiled-artifact reading; parity receipts, not
  git, account for built bytes.
- **Q6 — R3 product manifest ships lean.** `products/darksight/package.json`
  enters the ceremony without CodeMirror/Playwright/Tauri dependencies; those
  arrive with a later packaging-era ceremony. Keeps `dependency-registry.json`
  untouched at R3 and the ceremony's review surface minimal.

## Consequences

- The R3 manifest path list is seven paths (six + Q1's suite).
- The proposal's §7 is discharged; its §1–§6 design stands as drafted.
- Any of these rulings can be overturned by Sarthak at the R3 sitting; an
  overturn is a superseding ADR plus a proposal amendment, nothing more.
