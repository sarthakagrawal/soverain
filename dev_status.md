# dev_status

**As of:** 2026-08-14 · **Milestone:** **R4 COMPLETE — the renown deep-build program
(R0–R4) is closed in code** · **Dogfood level:** D1

> **IN FLIGHT:** _nothing_. The program is closed. **One acceptance is OWED, not done:**
> the R4 wave gate ran on a fresh **Opus** agent because Fable capacity was exhausted —
> **Fable acceptance remains outstanding** and is queued in `renown/HANDOFF.md` beside
> C3/C4/C5. Resumption anchors = this line + `specs/requests/` + `subagent_tasks.sqlite`
> + `renown/R4-ATTRIBUTION.md`.

## Check-in ritual

```sh
bash checkpoints/renown-demo.sh && cat dev_status.md
```

## The published claim

`renown/docs/identity-audit.json` (`renown-audit-publication/1`, frozen `[ADR-0011]`):

| Field | Value |
|---|---|
| `claim.informedUseRate` | **0.1875** — 3 informed of 16 level-0 occurrences |
| `channels` | `{lsp: 1, mcp: 3}` (strict receipt line counts) |
| `audit.receipts` | `{records: 4, malformed: 0, files: 2}` |
| `claim.scope` | `demo-corpus` — **not** the repository's own corpus |
| `repoCorpus.informedUseRate` | `null`, with a machine-readable reason |
| `unsupported` | `[]` |

The claim is deliberately narrow: strict within `(handle, identity-class, informed use)`,
measured over one demo corpus, with four named residuals it does not resolve. The gate
re-derived every number with an **independent implementation** of the measurement — its
own occurrence scan, its own receipts parse, its own span join, never calling the
product's `isInformed()` — and got 16 / 3 / 0.1875 / 4. All three informed occurrences
match by **exact span**, not document grain. `0 < rate < 1` is structural at both ends:
13 of 16 occurrences live in documents the drive never opens.

## R4 close — what shipped

- `conformance/fixtures/renown-e2e/` — the staged two-overlay demo corpus (25 files),
  exercising all four R2 extensions plus the R3 write-time surface in one flow.
- `conformance/renown-e2e/` — `harness.ts` (staging, normalization, dual-server receipt
  driver), `demo-corpus.test.ts` (14), `doc-claims.ts` + `doc-claims.test.ts` (13),
  `final-sweep.test.ts` (9).
- `renown/docs/` — `guide.md` (13 sections), `misconceptions.md` (M-1…M-9), and the
  frozen `identity-audit.json`.
- `checkpoints/renown-demo.sh` (ten pinned steps, deep sweep, `RENOWN CHECK-IN: PASS`)
  and `conformance/node-smoke-r4.mjs`.

## Gate result

1240/1240 tests · `tsc -b --force` clean in repo **and** in a fresh clone · **all eight
demos green from a clean clone at a different path depth**, clone `git status` empty
(program-wide golden non-churn) · node-smoke exit 0. Verdict: BLOCKED on one defect,
cleared by amendment 14; the four AMENDs closed or declined-with-reason.

## What is owed (none blocking)

- **Fable acceptance of R4** — the gate ran on an Opus substitute. This is the one
  outstanding review of the program.
- **C3** packaged-extension manual smoke · **C4** judge prompt + drift vocabulary +
  adapter pin · **C5** demo + audit-numbers sign-off. All in `renown/HANDOFF.md`.
- Recorded, not fixed (deliberate scope cap at amendment 17): the clarify chain's
  "one class" is unread by any assertion (partly defended — changing `edit(clarify)`
  fires `missing-drift`, which test 6 pins exactly); `salience` and `outcome` declaration
  shapes are name-deep.
- Chore queue: the shared-suite threshold hole (three variants — `passing >=
  number_of_tests` cannot gate a suite split across subtasks); the executor turn-end stop
  pattern (six instances; the run-to-completion clause reduces but does not eliminate it);
  `products/renown-vscode/out-tsc/` untracked and outside the indexer's skip set;
  B6 attempts-column; TASK_STATUS phantom rows.

## Metrics

- Packages **15** · Products **1**/5 · Tests **1240** (0 fail) · ADRs 0003–**0011**
- Program dispatches: 70 DB rows (R4 = 6, of which 5 ended in a stop or death — **zero
  capability failures**; every executor's work was correct where it existed)
- Author-path amendments: **17** (7 through R3, 10 in R4)
- Model policy this wave (both recorded deviations): executors Sonnet-5; tdd author path
  **Opus**; final gate **Opus substitute** — Fable exhausted.

## Method note worth keeping

Mutation testing at the gate found **five** coverage gaps that reading, reviewing, and a
continuously-green suite all missed — including one sub-pin with literally zero coverage,
invisible even to the byte-freeze. Any gate that freezes an artifact should mutation-test
the pins that artifact is supposed to protect.

## Next

Wave C (M5 memore-core, M6 sprint-core, M7 Harken, M8 Written) per `DEVELOPMENT_PLAN.md`.
The renown program's envelope corpus is closed: any later change to any frozen renown
surface is a new ADR under architecture.md §5.
