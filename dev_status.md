# dev_status

**As of:** 2026-08-19 · **Program:** **PLAN v2 (consumer inversion) RATIFIED
[ADR-0023]** — `plans/PLAN_consumer-inversion_20260819.rn` supersedes the
M5–M17 graph · **Dogfood level:** D1 (D2–D5 anchors displaced, re-anchor at
O6/O7)

> **R0 EXECUTED 2026-08-19:** gate MERGE APPROVED (1610/0 re-derived, census
> digest chain verified, 0 governance hits, 4 protected paths under direct
> ratification); nine slices; `main` fast-forwarded. **Origin reconcile-merge
> EXECUTED BY FABLE** under explicit delegation (4397246 — account-auth line
> adopted, two auto-merge stitch corruptions caught and reverted, full sweep
> **1624/0**), pushed from the session.
>
> **Three user directives now govern (ADR-0024):** the L5/L6 question-triage
> bar; the design-questions viewer as the ONLY question surface
> (`design-questions/*.rn` + `viewer.html`, published as an Artifact); Fable
> owns Phase 0 and everything physically possible. First triage: R3's Q1–Q6
> ruled (ADR-0025), O4/O5 ruled (ADR-0026); six questions + three physical
> asks + one sign-off filed in the viewer.
>
> **Phase 0.5 first amendment DONE:** per-consumer `nativeization check`
> (suite 9e77d23 → executor 8f7b038 → merge dd5f46e; 10/10 attempt 1;
> re-verified incl. live probes). **R3 boundary proposal DRAFTED + RULED.**
> **Phase 0 wall contract LANDED** (`plans/phase0-wall-contract.rn`): six
> free-path waves W1→W6 (compiler → ABI probe ∥ launcher → harkd → escape
> battery → parity harness), Lima VM pinned as the dev substrate, R1 ceremony
> reduced to two byte-sets, one §7 survivor folded into viewer records o3/o8.
> **PROGRESS BOARD (user directive 2026-08-20):** the live surface for
> Sarthak is `progress/board.html` (Artifact
> https://claude.ai/code/artifact/fe940919-aa3b-41f3-b20c-da4bf793df8d),
> fed by `progress/*.rn` (`soverain/progress-item@1`), oriented to the target
> flow (he only uses finished tools + writes renown). Regenerate/republish at
> each state change, like the questions viewer.
>
> **MODEL POLICY v3 [ADR-0029, 2026-08-20]:** Opus orchestrates · sol
> specifies every stack request as a written `.rn` document · **Fable does ALL
> soverain2 engineering** (`--model claude-fable-5`). Sonnet-5 RETIRED. The
> demand queue is the interface between the tiers.
>
> **SOL WAVE 1 STAGED; BLOCKED on one governance line.** Ten specification
> jobs authored + staged (`/root/sol-prompts/`), evidence repos read-only on
> box, occupying session cleared (user-authorized), authority at edb1879.
> **Root cause pinned:** `bootstrap/linux/bin/host-audit.sh:37-38` runs
> `install -d -o root -g root -m 0700 "$output_parent"` and submit passes
> `--output /var/lib/soverain-build/host-audit.json`, so every audit resets the
> bounded build root to 0700 **before** its own line-123 check that needs
> `soverain-agent` to traverse it — the bounded-credential path could never
> pass. Credential is FINE (agent auths the instant the mode is held; nothing
> copied). **One-line human fix** (governance file): `-g soverain-agent -m 0710`,
> or move the audit output outside the bounded root. Under v3 this delays
> specification only — Fable construction proceeds locally. **NEXT UP:** goodwill
> constitution · Lima + W1 (Fable dispatch) · darksight replica freeze · C4 ·
> Fable acceptance of renown-R4. Anchors: this line + DECISIONS 2026-08-19/20 +
> `HANDOFF-plan-v2.rn` + both viewers.

## Ladder position

- **Phase 0 (the wall, hetzner)** — FABLE-OWNED; **the box is LIVE**
  (`soverain01-8gb-hil` via `ssh soverain-hetzner`: Ubuntu 26.04, kernel 7.0,
  **Landlock ABI 8**, bounded build host pre-bootstrapped, ChatGPT auth live;
  DECISIONS 2026-08-20). Runbook preconditions verified, zero mutations;
  `sol` ≡ `soverain-agent`. Remaining Sarthak-side: R1 ceremony + console
  snapshots. Next: Lima provisioning + W1 dispatch per
  `plans/phase0-wall-contract.rn`.
- **Phase 0.5 (nativeization window)** — OPEN; per-consumer `check` landed;
  census now **11 consumers / 29 candidates** (O7 absorbed rough-harbors 9,
  rsg 10, press 11 — uncharacterized, surfacing as `characterize-consumer`
  work). Next per-consumer step: freeze/classify darksight's replicas.
- **Phase 1 (goodwill v1)** — **UNBLOCKED**: O1 answered (internal value =
  lens house generalized over developer merge/accept/deploy decisions) and O3
  ruled (contact-sheet carryover + goodwill half-life decay, ADR-0027).
  Next land: `principles/goodwill.rn` (constitution-first) + the decay-aware
  invariant property suites (`fleet/src/goodwill/`, unprotected paths).
- **Phase 2 (renown-first authorship)** — darksight renown-workbench demand is
  the priority capability; boundary paths await the R3 ceremony; draft-ahead
  proposal work proceeds in `fleet/type-change-proposals/` (new ones `.rn`).
- **Phase 3 (staged width)** — streams 1–2 = darksight (demand filed), shore
  (draft parked at its activation gate — see below). Fan-out trigger computed
  from the demand queue.

## Ratification queue state

| Item | State |
|---|---|
| R0 commit/gate foundation | **DONE** 2026-08-19 (nine slices; ff to main; origin reconcile-merge 4397246 by Fable, pushed) |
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
  Last full-tree green: **1624/0 across 163 files** (post-reconcile, verified
  this session; 1610 was re-derived exactly at the R0 gate first) · ADRs
  0003–**0026**
