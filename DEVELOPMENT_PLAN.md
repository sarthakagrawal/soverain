# DEVELOPMENT PLAN

Authoritative backlog for the Soverain implementation program. Source plans:
`~/.claude/plans/review-the-soverain-build-spec-md-docume-squishy-marble.md` (approved
2026-07-27, governs the completed M0–M4 + R0–R4 record below) and
`plans/PLAN_consumer-inversion_20260819.rn` (**PLAN v2, ratified 2026-08-19
[ADR-0023]** — canonical `.rn` source; its sections below supersede the former
M5–M17 graph). Edited only at gates; every delta gets one line in the changelog
at the bottom.

Model policy **v3 [ADR-0029, 2026-08-20]** — three roles, and the seam between
two of them is renown:

- **Orchestration = Opus 5** — planning, triage, dispatch, gate adjudication,
  the two viewers.
- **Specification = sol (gpt-5.6-sol, xhigh) on soverain-hetzner** — works the
  consumer side; **every request it makes of the stack is a written renown
  document** (`fleet/capability-demand@1` demands and characterizations). Sol
  writes no soverain2 stack code.
- **Engineering = Fable** — ALL implementation inside soverain2, dispatched
  `--model claude-fable-5`. Supersedes the Sonnet-5 interim executor ruling;
  Sonnet-5 is retired from this program.

The demand queue is literally the interface between specification and
construction. Acceptance independence holds: gate agents run fresh, with no
session context, and re-derive rather than trust.

## Completed graph (historical, 2026-07-27 plan)

```
M0 bootstrap
 └─ Wave A: M1 renown-core ∥ soverain-kernel ∥ soverain-ir
     └─ Wave B: M2 renown-index ∥ M3 harkness-core+run ∥ M4 writ-core
          └─ R0–R4 renown deep-build (closed 2026-08-14; Fable acceptance OWED)
```

## PLAN v2 ladder (ratified 2026-08-19)

```
Phase 0  (the wall — hetzner)        ∥   Phase 0.5 (nativeization window — repo)
   → Phase 1  (goodwill v1, P12)
   → Phase 2  (renown-first authorship + drift pushes)
   → Phase 3  (staged width: 2 streams → 7)
   [five-agent philosophy swarm: gated on O2 + Phase 0 + Phase 1 — not scheduled]
```

### Operating law

{<P2-as-law: consumer apps draft ahead against unactivated capabilities; the block is at ACTIVATION, never at build. ^decision ^law>}

- A demand is one `.rn` record in `fleet/nativeization/demands/` conforming to
  `fleet/capability-demand@1` — the one queue format (`failingFixture`,
  `prohibition`, `acceptanceCommand`, consumer/capability digests).
- {<Unblock is per-consumer, not global: a consumer resumes draft-ahead once its replicas are frozen and classified; each capability's activation still gates on parity receipt. The global exit-2 of `nativeization check` is amended to per-consumer scope. ^decision ^amendment>}
- Ratification cadence: Sarthak drains the demand queue in batches; the
  fan-out trigger (Phase 3) is computed from this queue.

### Phase 0 — the wall (M12 + M13 promoted; soverain-hetzner)

{<Provable harkness separation on soverain-hetzner is the keystone gate: Landlock + harkd + launcher, scope system solid, conformance identical advisory-vs-enforced, PLUS an escape-attempt battery per channel — fs, /proc, git history, renown index query — as the written definition of "provable". ^decision ^phase0>}

- {<First scope set: sol executors read code, specs, and principles/ read-only; the contact sheet / root ledger is readable only by the tide sprint's scope and writable by nothing but the spine. ^decision ^scope-set>}
- Interim containment while the wall is built: dedicated Unix service user,
  snapshot/rollback, no secrets on box beyond the bounded auth cache.
- Step 1: confirm the hetzner kernel's Landlock ABI; pair with per-user
  separation where network/signal scoping is absent.
- The `harknessPaths` items in the governance demand are ratification item
  **R1** and go first — unbundled from the rest of its approval batch.

### Phase 0.5 — nativeization window (runs alongside Phase 0)

- After R0, execute the per-consumer sequence, adopted verbatim: failing
  fixture → native implementation → cutover → parity receipt → duplicate
  deletion.
- The census (**11 consumers** / 29 candidates / 40 RND members as of
  2026-08-20 — O7 absorbed rough-harbors, rsg, press at priorities 9–11,
  uncharacterized) is the authoritative consumer registry and IS the app
  list; the old reconciliation question is dissolved (O6 remains open only
  for the three seed visions).
- {<Queue unification: new proposals and demands are authored .rn; the two existing fleet/type-change-proposals/*.md (shore-stack-boundaries, goodwill-derived-analytics) are grandfathered but indexed by the census. ^decision>}

### Phase 1 — goodwill v1 (P12 — one lighthouse first)

{<The goodwill-core extraction is reshaped by P12: the public package ships the gift-economy graph engine rooted at ONE preference ledger — Sarthak's — behind a LedgerSource seam: GitLedger now, over git-recorded engagements; WritLedger the day writ activates. ^decision ^goodwill>}

- Invariants as property tests on the exact-rational core: per-tier
  conservation (outer ≤ inner), zero-value-without-engagement, replay
  determinism, tide-reset idempotence.
- The tide is a sprint: pinned evaluator, periodic; cadence = Sarthak's review
  sessions (O3).
- Constitution first: land the gift-economy prose as `principles/goodwill.rn`
  (lens house, tide, long hall, contact sheet as canonical nomenclature);
  complete the truncated internal-value sequence (O1); ratify the prohibition
  split in the same change — KEEP never-grants-authority, WIDEN accounting to
  agents, receive-side only (drift-channel entry #1).
- Layering: goodwill-core stays pure (records, rational arithmetic, canonical
  encoding, evaluator) with no dependency on fleet governance controllers;
  fleet is the only decision consumer at first release. Goodwill ranks and
  explains; deterministic gates decide.
- Phase acceptance: the root ledger ingests real git engagements; allocation
  reproduces byte-identically under replay; invariants green; one full tide
  runs end-to-end on the live corpus.

### Phase 2 — renown-first authorship

- Sarthak's development surface = `.rn`: philosophy and principles, type
  definitions in README (human route, protected surface), and proposals — the
  demand queue IS his corpus. VS Code extension now; **darksight's
  renown-workbench demand is the priority capability**.
- Drift-push spine: per commit, extract the type definitions from README + the
  renown spec; arktype relation compare old vs new (`old.extends(new)` →
  widening; `new.extends(old)` → narrowing; neither → drift); push the
  classified decision to Sarthak (channel O4).

### Phase 3 — staged width (P4)

- Streams 1–2 (ratifiable defaults): **darksight** (demand already filed) and
  **shore** (draft parked at its activation gate).
- The other five run as `.rn` demand manifests; wholenest-studio browser,
  shell vibes, and bshown need seed repos/specs (O6).
- {<Fan-out trigger: widen toward seven when a ratification batch is mostly app-specific rather than shared-core — measured from the demand queue; a number, not a vibe. ^decision>}

### Ratification queue (each item its own decision — not one batch)

1. **R0** — commit/gate the untracked nativeization foundation; landing
   branch `codex/case-aware-renown` → `main` via Fable gate; Sarthak pushes.
   *(executed 2026-08-19 — see DECISIONS)*
2. **R1** — native harkness enforcement paths (the wall). First.
   *(ratified in principle 2026-08-19; exact-byte ceremony owed — HANDOFF)*
3. **R2** — protected fleet schemas/controllers (`closedSchemaPaths` +
   `genericControlPaths`, incl. systemd units). *(same status as R1;
   governance-glob portions direct-human-only)*
4. **R3** — public renown workbench boundary (`darksightBoundaryPaths`).
   *(same status as R1)*
5. **R4** — account-authenticated bootstrap (`accountAuthPaths`) per plan §8.
   *(same status as R1; governance-glob portions direct-human-only)*
6. **R5** — this plan replaces DEVELOPMENT_PLAN.md's M5–M17 graph. *(DONE
   2026-08-19, this edit, [ADR-0023])*

### Open decisions (O1–O8)

Surfaced ONLY through the design-questions viewer (`design-questions/*.rn`,
ADR-0024). State as of 2026-08-20: **O1 answered** (internal value = lens
house generalized over developer merge/accept/deploy decisions), **O2 ruled**
(five blind + observer, ADR-0028), **O3 ruled** (contact-sheet carryover +
goodwill half-life decay, ADR-0027), **O4/O5 ruled by Fable** (ADR-0026),
**O7 ruled + implemented** (census 11). Open: **O6** (three seed visions),
**O8** (the like's contact-sheet role).

## Milestones

- [x] **M0 — Bootstrap** (2026-07-27): baseline commits; harness installed (`subagent/`, hooksPath, DB);
      workspaces + governance scaffold; ADR-0003; spec freeze (`specs/normative/`, ADR-0004,
      CONFLICTS.md, find-tradeoffs `renown-1.0-freeze`); dev_plan.md (project-planner) +
      stream decomposition (system-architect); smoke dispatch with `--auto-merge`.
      Demo: `bash checkpoints/m0-demo.sh`.
- [x] **M1 — renown-core ∥ soverain-kernel ∥ soverain-ir** (Wave A, 2026-07-27). renown-core: modal
      lexer, parser → branded 3-tuple forest, laminarity, strip, canonicalization, RN00x
      errors; Props 1–7 property tests; fixture #1 round-trip green. kernel: WorkAtom,
      closed Rule DSL (+glob-v1/prefix), FormExpr, five brands, evaluate/compile/explain.
      ir: Definition protocol, canonical encoding + digest, golden vectors.
      Demo: `bun renown check` / `strip | diff` on fixture #1.
- [x] **M2 — renown-index** (SQLite, posting lists + interval index, incremental reindex,
      query CLI) (Wave B, closed 2026-08-12). Demo: index the repo corpus; `--written/--scope/--inspect` queries.
      → opened **D1** (2026-08-12).
- [x] **M3 — harkness-core + harkness-run** (Wave B, closed 2026-08-12): scope algebra, ground(), GroundedScope,
      fail-closed, exact ADR error string, audit triple-binding; LocalBroker, spawnScoped,
      superviseAgent; Landlock-representable planner rules ported from v1. Conformance:
      grounding contract + 10 composition invariants. Demo: `hark ground` decision + digest;
      fail-closed suite.
- [x] **M4 — writ-core** (Wave B, closed 2026-08-12): library via system git, track rules, desks + deterministic
      snapshot + codegen module, cross-repo desk commit. Demo: two scratch repos, one desk
      commit lands in both.
- [x] **R1 — Renown P0 delta** (closed 2026-08-13): registry@2 (kinds + pool, digest
      byte-stable — both hex oracles green), 17-verb router (computed-specifier lazy
      seams, frozen for the program), ast/adopt/compile/export + `renown-dataset/1`,
      `@soverain/renown-profiles-code` (conservative ts-js/python scanners as a wrapper
      over byte-frozen renown-core, H11 divergence sets frozen), fuzz EBNF oracle +
      G10/G12/G13/G14 suites. 13 tasks: 11 first-attempt, 1 two-attempt, 1 remediation
      cycle that correctly refused a suite bug (export). The C2 gate then ran FIVE
      adversarial iterations on the ts-js scanner (plan §7 risk 1): three
      enumeration-based fixes refuted by constructed conforming readings
      (bracket-class family; four counterexamples incl. bracket-free escaped-slash;
      mid-construct resync + ASI cross-line state), then the differential oracle
      (ts.createSourceFile comment-trivia reference; bare-scanner reference falsified
      en route; Opus-5 escalation per policy exception: "prove the division tail
      line-closed before resyncing"), then the oracle's own alphabet completed
      (CR/LS/PS line terminators). ADR-0009 ratifies the conditioned H11 claim +
      a third divergence direction. One sanctioned golden refreeze; honest divergence
      set (7 entries, 3 directions); 23-test safety suite + 4-test oracle; FIVE
      author-path amendments (the inverted-assertion class — standing rule sharpened:
      every sanctioning document ships its sibling-suite mirror sweep; the fifth miss
      was the orchestrator's own). En route: harness completion-state-lie bug (ate a
      fix of its own twice); branch-ahead guard landed under a recorded
      sandbox-exception window (DECISIONS 2026-08-13 ×8). 909/909 green; tsc -b clean
      ×9 packages; demos m1–m4+r1 green from a fresh clone. C2 envelope freeze per
      merge-gate review.
- [x] **R2–R4 — Renown deep-build program** (closed 2026-08-14; R4 gate green on every
      mechanical leg, **Fable acceptance OWED** — see changelog) (inserted 2026-08-12, user-approved plan:
      `~/.claude/plans/implement-users-atlantic-01-dev-soverain-lexical-token.md`; source:
      `renown/renown-implementation-plan.md`; contracts `specs/contracts/rN-interfaces.md`,
      ADRs 0007–0010; architecture.md §2.4+). Delta on M1/M2: code profiles, dataset
      export, verb router + ast/adopt/compile, fuzz/property hardening (R1); algebra ∥
      versioned identity ∥ calibration ∥ embeddings (R2); LSP + VS Code extension + MCP
      serve-before-accept (R3); integrated demo corpus + identity audit (R4). Runs between
      Wave B and Wave C; Wave C entry unchanged otherwise. Model policy for this program:
      Sonnet-5 executors, Fable-max design/acceptance (DECISIONS 2026-08-12).
> **M5–M17 SUPERSEDED by PLAN v2 (2026-08-19, [ADR-0023]).** The former
> M5/M6 contract material survives as pre-committed `specs/contracts/m5`–
> `m8-interfaces.md` (Wave C entry work, now draft-ahead inputs under the
> operating law); M12+M13 are promoted into Phase 0 (the wall); M14 Athena is
> a census consumer; M15–M17 (Rough Harbors, RSG, Press) were absorbed as
> census consumers 9–11 by **O7's ruling (2026-08-20)**; the census-vs-list
> reconciliation dissolved with it, and **O6** remains open only for the
> three seed visions.

## Dogfood ratchet

- [x] **D0** (M0, entered 2026-07-27): decisions via DECISIONS/find-tradeoffs; harness worktree audit. Enter at M0 gate.
- [x] **D1** (after M2, entered 2026-08-12, `dogfood/gates/d1.json`): repo corpus indexed
      (118 docs); renown-program TaskRequests carry `renown query` context (manual
      injection; helper + pre-commit `renown check` hook deferred as dispatched
      enhancements).
- [ ] **D2** (after M7 + 1wk clean HARK_SHADOW): dispatch spawns executors via `hark run`
      with per-task scopes; audit attached to TaskReports.
- [ ] **D3** (after M8): frozen specs hash-locked (Written); spec edits need unlock + ADR.
- [ ] **D4** (after M10): PMR output → Mesmer spectacles matched into task context.
- [ ] **D5** (after M11): orchestrator commands registered as Print sprints; dev_status
      metrics from the Print run DB.

Gate mechanics: entering = commit `dogfood/gates/dN.json` + DECISIONS entry; leaving needs
an explicit DECISIONS reversal. Until a package has 2 milestones without a P0, dogfooding
wraps the dev process, never gates it. **D2–D5 anchors (M7/M8/M10/M11) are displaced by
PLAN v2; they re-anchor when O6/O7 resolve.**

## Standing rules

- **Operating law (replaces "Stack-first", [ADR-0023])**: consumer apps draft ahead
  against unactivated capabilities; the block is at ACTIVATION, never at build. A stack
  gap becomes one `.rn` demand in `fleet/nativeization/demands/`
  (`fleet/capability-demand@1`: `failingFixture`, `prohibition`, `acceptanceCommand`,
  digests) — never an app-side workaround (merge-gate smell list still applies). Unblock
  is per-consumer; each capability's activation gates on its parity receipt and, where
  paths are protected, on the exact-byte signed approval (ADR-0022).
- **Authoring rule [ADR-0023, extended by ADR-0030]**: any file that would be `.md` or
  `.json` is authored `.rn` (or projected `.rnd`); ecosystem-mandated files
  (package.json, tsconfig) are checked-in projections with `.rn` canonical. The two
  pre-existing `fleet/type-change-proposals/*.md` are grandfathered but indexed by the
  census.
- **Renown is the language of developer prose [ADR-0030]**: {<every natural-language artifact written for developers — ADRs, DECISIONS entries, plans, contracts, handoffs, proposals, demands, request briefs, and comments inside source code — is authored AS renown, with sequences bounding load-bearing claims and rags naming their kind (`^decision`, `^constraint`, `^assumption`, `^risk`, `^evidence`, `^reversal`; in code `^invariant`, `^why`, `^hazard`, `^contract`). Text shown to an app's end user is excluded. ^decision ^authoring>} {<Source files stay `.ts`/`.rs` and compile unchanged — renown lives in their comments, scanned by `renown-profiles-code`, never by the markdown profile. ^constraint>} Annotate what binds later work, not every paragraph.
- **Credentials rule [ADR-0023]**: credentials and auth material live outside every
  groundable workspace and every executor-readable scope, except the executor's own
  bounded cache.
- **Question-triage bar [user directive 2026-08-19, ADR-0024]**: only questions that
  answer fundamental design constraints or approaches reach Sarthak — and only as
  `design-questions/*.rn` records rendered by the single viewer. A question an
  L5-but-not-L6 engineer could decide is Fable's to decide, recorded as an ADR.
  Implementation questions never surface. Anything physically impossible for agents
  appears in the same viewer as a `physical-ask` record; Fable executes everything
  else itself (Phase 0 included).
- **Task shape**: TaskRequest = one module boundary; 3–7 subtasks; 5–15 tests each;
  wave 0 = interfaces + fixtures; one manifest-owner task per wave; `--max-concurrent 3`.
- **3-attempt locks**: never re-dispatch verbatim; triage (tests wrong / too big / spec
  ambiguity / human-handoff). >20% locked tasks in a milestone halts it for re-architecture.
- **Every subtask has real `test_content`** (process rule; schema does not enforce it).
- **`test_content` must pass at pre-commit time**: hooks run tests while new files are
  *staged, uncommitted* — never assert a clean `git status`; assert unchanged
  before/after snapshots instead. (Learned from the first smoke dispatch, 2026-07-27.)
- **Test suites must land on main**: the harness writes `test_content` into the worktree
  but nothing commits it — from M1, tdd-developer pre-commits suites on main (red phase)
  before dispatch, `test_content` mirrors the committed bytes (integrity-checked), and
  executor instructions include staging the suite if untracked. (Learned from the smoke
  merge, 2026-07-27: `m0-demo.test.ts` was left behind in the discarded worktree.)
- **Never blanket-remove `.worktrees/*` while any dispatch is in flight**: cleanup must
  target only worktrees of *completed or dead* tasks, by id. A `for wt in .worktrees/*/`
  sweep will delete a live executor's worktree out from under it and orphan the process.
  (Learned 2026-07-27: a cleanup loop raced a remediation dispatch; the executor was
  killed and re-dispatched.)
- **`number_of_tests` must equal the declared suite's actual test count, mechanically
  verified** (`bun test <suite>` parsed total) by the tdd role before dispatch. The gate
  passes on `passing >= number_of_tests`, so an under-count silently admits a partially
  failing suite. (Learned 2026-08-13: R1 export shipped 12/13 through a 12-threshold;
  the 13th — a contract-pinned exit code — needed a remediation dispatch.)
- **Contract stability-law audits must grep existing suites for inverted assertions**:
  when a new contract makes a previously-invalid input valid (or vice versa), some older
  suite may assert the old behavior. Sweep `packages/*/test` + `conformance/`
  **including node-smoke `.mjs` files and demo scripts** (exact-export sweeps live
  there) for affected literals at contract-authoring time and schedule author-path
  amendments at the wave boundary. Gate demos must run from a **fresh clone** — stale
  `dist/` masks surface-sweep inversions in-repo. (Learned 2026-08-13, three instances:
  m2's `registry@2` wrong-version probe; R1's not-installed byte-checks — caught
  pre-dispatch as checklist 3a; node-smoke-m2's exact-16 export set vs the five
  ADR-0007 additions — caught only by the clean-clone run.)
- **One commit per subtask, and prefer single-subtask tasks**: `.task-report.json` (the
  completion signal) is written by `record-attempt` only when the FINAL subtask's commit
  succeeds — an executor that lands multi-subtask work in fewer commits, or stalls on a
  later subtask, exits report-less and the watcher declares it dead even though its
  commits are gated and mergeable. Instructions must mandate one commit per subtask in
  order; recovery for died-post-commit tasks is: verify the branch's gated commits, merge
  manually, clean up. (Learned across six M1 executor deaths, 2026-07-27.)

## Changelog

- 2026-08-19: **PLAN v2 (consumer inversion) ratified [ADR-0023]** — this file's M5–M17
  milestone graph is superseded by the sections above; canonical source
  `plans/PLAN_consumer-inversion_20260819.rn`; DECISIONS 2026-08-19 records the
  ratification queue dispositions, the interim-executor ruling, and R0.
- 2026-08-14: **R4 closed — the renown deep-build program (R0–R4) is complete in code.**
  The e2e demo corpus drives all four R2 extensions and the R3 write-time surface end to
  end; the published documents are machine-verified against the shipped CLI; the
  program-wide seeded sweep runs deep in the demo; and the identity audit is **published**
  at `renown/docs/identity-audit.json` — `informedUseRate` **0.1875** (3 informed of 16
  level-0 occurrences), `channels {lsp:1, mcp:3}`, `receipts {records:4, malformed:0,
  files:2}`, `repoCorpus` null with a machine-readable reason, `unsupported []`. Gate:
  1240/1240 tests, `tsc -b --force` clean in repo and clone, **all eight demos green from
  a fresh clone at a different path depth with an empty `git status`**. r4 §6 freeze in
  force — **the program's whole envelope corpus is now closed**; any later change to any
  frozen renown surface is a new ADR.
  **Seventeen author-path amendments**, each adjudicated against source or live
  measurement. Nine were found before dispatch, eight during. The two most consequential
  were silent passes: a pinned step whose `filtered` non-null assertion was satisfied by
  its own failure mode, and a regeneration clause that would have published an audit taken
  from a *shorter run than the demo performs*. Five more coverage gaps were found by
  **mutation testing** at the gate — all five were green for reasons unrelated to what
  they claimed, including one (`split-into` successor naming) with literally zero coverage.
  **Execution honesty:** six dispatches produced five stop-or-death events; no capability
  failures — every executor's work was correct where it existed, and the wave was carried
  by the recovery ritual. **Two deviations recorded, neither silent:** the tdd author path
  ran the tdd-developer role on **Opus** (Fable capacity exhausted), and the final
  merge-gate ran on a **fresh Opus agent** for the same reason — so **Fable acceptance
  remains OWED** and is queued alongside C3/C4/C5 in `renown/HANDOFF.md`. Per-artifact
  authorship and re-derivation commands are in `renown/R4-ATTRIBUTION.md`.
- 2026-08-14: R3 closed (Fable wave gate: MERGE APPROVED, zero blockers) — the
  write-time surface is live: renown-lsp (server/features/receipts), renown-mcp
  (NDJSON protocol, seven tools, serve-before-accept), and the renown-vscode
  product (CJS bundles, vsix). The identity claim's condition is met: first
  non-null informedUseRate 0.25 over real two-channel receipts. r3 §6 freeze in
  force. Seven tasks via one epoch + four turn-end-stop recoveries (the stop
  pattern is now diagnosed and mitigated by the standard run-to-completion
  clause); the gate's one AMEND (NaN status bar on the packaged-install default
  path) fixed same-day. 1204 tests, tsc clean ×15 + product standalone,
  r1+r2+r3 demos green from a fresh clone (seven-link ritual). C3 queued. R4
  entry begins.
- 2026-08-14: R2 closed (Fable wave gate: MERGE APPROVED, zero blockers). All 19 tasks
  merged + completion-run remediations (fan-in demo artifacts recovered from the prior
  session's death; three one-line hygiene fixes the gate machinery itself surfaced —
  embed bang-slash indexability, two identity `.ts`-specifier dist leaks — plus raw-NUL
  respells that had been hiding a file from grep). The r2 §7 pin-8 envelope set (17
  schemas) is frozen; C4 packet queued for user review per the one-shot deviation
  ruling. Four per-stream Fable gates + the wave gate; two Opus-5 escalations total
  (recorded). The completion-state-lie kill race is closed harness-side
  (waitForJulesExit, suite 6/6) after three live guard catches. 1114/1114 tests,
  tsc clean ×13, m1–m4+r1+r2 demos green from a fresh clone (five-link ritual
  documented). R3 entry begins under plans/renown-completion.md.
- 2026-08-13: R1 closed (C2 ✓, envelope freeze in force). Five-iteration adversarial
  gate campaign on the ts-js scanner ended PASS: differential oracle
  (ts.createSourceFile reference) is the permanent conformance mechanism (ADR-0009 —
  conditioned claims, 3-direction divergence taxonomy). Five author-path amendments;
  harness completion-state-lie bug fixed (branch-ahead guard); one Opus-5 escalation
  per policy exception. 909/909; fresh-clone demos green. R2 entry begins.
- 2026-08-12: Wave B closed (M2/M3/M4 ✓): the two died-post-commit recoveries had
  been merged earlier; the remaining spawn §2.4 drift was fixed by the renown program's
  first dispatch (task e93fbe43, Sonnet-5, 13/13 attempt 2, merge d7884c4 — includes a
  sanctioned read-only `LocalBroker.sink` getter required by the immutable suite);
  root tsconfig now references all 8 packages, `tsc -b --force` clean; 732/0 tests;
  m1–m4 demos green from a clean clone (m0 is green in-repo; its demo checks the
  local harness install, absent from a virgin clone by design). D1 entered. Renown
  deep-build program R1–R4 inserted between Wave B and Wave C (user-approved
  2026-08-12; DECISIONS entry; ADR-0007 + r1-interfaces pre-committed).
- 2026-07-27: Plan created at M0 start.
- 2026-07-27: M1 complete: 421 tests green, tsc -b clean, fixture #1 round-trip
  byte-identical, Fable merge-gate FAIL(2 blockers)->remediated->green. Three more
  harness lessons became standing rules (merge-commit prefix; suites-on-main;
  one-commit-per-subtask). Prop 6/RN006 degenerate until M2 registry (planned).
- 2026-07-27: M0 complete; D0 entered. Two standing rules added from smoke-dispatch
  lessons. M1 contract: specs/contracts/m1-interfaces.md + ADR-0005 (architect note:
  ir depends on kernel; Prop 6/RN006 degenerate until M2 registry).
