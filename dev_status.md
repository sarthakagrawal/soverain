# dev_status

**As of:** 2026-08-19 · **Program:** **PLAN v2 (consumer inversion) RATIFIED
[ADR-0023]** — `plans/PLAN_consumer-inversion_20260819.rn` supersedes the
M5–M17 graph · **Dogfood level:** D1 (D2–D5 anchors displaced, re-anchor at
O6/O7)

> **R0 EXECUTED 2026-08-19:** gate MERGE APPROVED (1610/0 tests re-derived,
> census digest chain verified, 0 governance hits, 4 protected paths under
> direct ratification); nine slices committed on `codex/case-aware-renown`,
> `main` fast-forwarded to the tip. **Sarthak pushes — the remote merge is
> non-ff and its 12 differing files are all governance surface: procedure in
> `HANDOFF-plan-v2.rn` §1.**
>
> **Phase 0.5 first amendment DONE:** per-consumer `nativeization check`
> landed (suite 9e77d23 → executor 8f7b038 → merge dd5f46e; 10/10 attempt 1;
> re-verified on main incl. live probes). **R3 boundary proposal DRAFTED:**
> `fleet/type-change-proposals/renown-workbench-boundary.rn` — Sarthak's R3
> sitting reads its §7 first (Q1–Q6 + the R2 parity-schema sequencing note).
> **Nothing in flight.** **QUEUED:** freeze/classify darksight's censused
> replicas (its per-consumer `check` gate now exists) · goodwill invariant
> property-test coverage · everything Sarthak-side in `HANDOFF-plan-v2.rn`.
> Resumption anchors: this line + DECISIONS 2026-08-19 (6 entries) +
> `HANDOFF-plan-v2.rn`.

## Ladder position

- **Phase 0 (the wall, hetzner)** — NOT STARTED; blocked on Sarthak-side box
  work + R1 ceremony. See `HANDOFF-plan-v2.rn`.
- **Phase 0.5 (nativeization window)** — OPEN as of R0. First scheduled work:
  the per-consumer `nativeization check` amendment (adopted, plan §1), then
  per-consumer sequences per the census (8 consumers / 29 candidates).
- **Phase 1 (goodwill v1)** — constitution blocked on O1 (Sarthak's
  internal-value sentence); pure-core invariant property tests are
  draft-ahead-eligible now (`fleet/src/goodwill/`, unprotected paths).
- **Phase 2 (renown-first authorship)** — darksight renown-workbench demand is
  the priority capability; boundary paths await the R3 ceremony; draft-ahead
  proposal work proceeds in `fleet/type-change-proposals/` (new ones `.rn`).
- **Phase 3 (staged width)** — streams 1–2 = darksight (demand filed), shore
  (draft parked at its activation gate — see below). Fan-out trigger computed
  from the demand queue.

## Ratification queue state

| Item | State |
|---|---|
| R0 commit/gate foundation | executing 2026-08-19 (this session) |
| R1 harknessPaths | ratified in principle; **exact-byte ceremony OWED** (first) |
| R2 schemas/controllers | ratified in principle; ceremony OWED; governance-glob portions direct-human-authored |
| R3 workbench boundary | ratified in principle; ceremony OWED; draft-ahead may proceed off-boundary |
| R4 account-auth bootstrap | ratified in principle; ceremony OWED; wholly governance → direct-human |
| R5 plan supersession | **DONE** (DEVELOPMENT_PLAN.md edit, [ADR-0023]) |

## Check-in ritual

```sh
bash checkpoints/renown-demo.sh && cat dev_status.md
```

## Owed (none blocking, carried)

- **Fable acceptance of R4** (renown program) — queued in `renown/HANDOFF.md`
  beside C3/C4/C5. Carried debt, unaffected by the model-policy change.
- **O1–O8** — Sarthak's open decisions, enumerated in the plan §10 and
  `HANDOFF-plan-v2.rn`.
- Chore queue (unchanged from R4 close): shared-suite threshold hole;
  executor turn-end stop pattern (render-prompt hardening); B6
  attempts-column; TASK_STATUS phantom rows.

## Shore (unchanged, parked by design)

`products/shore` holds a locally verified, **unactivated** draft (Writ-read
consent scoping, sealed readings, calibration). Its protected stack boundary is
deliberately not self-ratified — human action recorded in
`fleet/type-change-proposals/shore-stack-boundaries.md` (grandfathered `.md`).
Under PLAN v2 it is stream 2 of Phase 3, parked at its activation gate. The
1-failure repository sweep signature (frozen M4 exact-export check rejecting
the five proposed Writ root exports) remains the intended human-only gate.

## Published claim (frozen, for orientation)

`renown/docs/identity-audit.json`: `informedUseRate` **0.1875**, scope
`demo-corpus`, `repoCorpus` null-with-reason. Any change = new ADR.

## Metrics

- Packages **15** · Products (darksight, shore, renown-vscode in flight) ·
  Last full-tree green: 1,610 claimed by Codex (re-derived at the R0 gate —
  see DECISIONS 2026-08-19 R0 entry for the verified number) · ADRs
  0003–**0023**
