# DEVELOPMENT PLAN

Authoritative backlog for the Soverain implementation program. Source plan:
`~/.claude/plans/review-the-soverain-build-spec-md-docume-squishy-marble.md` (approved
2026-07-27). Edited only at milestone gates; every delta gets one line in the changelog at
the bottom. A milestone is **done** when its `checkpoints/mN-demo.sh` runs green from a
clean checkout.

Model policy: executors = Opus 5 (`--model claude-opus-5`); design + acceptance = Fable
(project-planner / system-architect / tdd-developer / merge-gate-reviewer with `model: fable`).

## Milestone graph

```
M0 bootstrap
 └─ Wave A: M1 renown-core ∥ soverain-kernel ∥ soverain-ir
     ├─ Wave B: M2 renown-index ∥ M3 harkness-core+run ∥ M4 writ-core
     │    ├─ Wave C: M5 memore-core ∥ M6 sprint-core ∥ M7 Harken ∥ M8 Written
     │    │    └─ Wave D: M9 Reknown ∥ M10 Mesmer ∥ M11 Print
     │    └─ (background from M7) M12 Linux grounding+Landlock → M13 hark sessions
     └─ Apps (serialized): M14 Athena-rn → M15 Rough Harbors → M16 RSG → M17 Press
```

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
- [ ] **M5 — memore-core**: spectacles {never, guarantee(IR-ref), guidance, modify},
      clause-structured composition, command shims. Demo: precedence laws; shimmed command.
- [ ] **M6 — sprint-core**: sprint {spine, tissue, next}; frozen run manifest; run-log DB;
      injected Spawner/Judge; no auto-promotion. Demo: hello sprint run, resumable.
- [ ] **M7 — Harken** (product): `hark run <scope> -- cmd`, `hark explain/ground/audit`,
      HARK_SHADOW mode, advisory labeling. Demo: allow vs deny+audit; claude under scope.
      → opens **D2**.
- [ ] **M8 — Written** (product): desk browser, search, cryptographic lock manifest +
      verify hook. Demo: lock frozen spec; dispatched edit attempt blocked. → opens **D3**.
- [ ] **M9 — Reknown** (product): .rnd container; permissions over **disjoint governed
      regions only**; localhost agent API; uninstall-independence with Written absent.
- [ ] **M10 — Mesmer** (product): instruction → spectacle tree (situations as rags); RAG
      retrieval over rag index; recorded LLM fixtures in CI. → opens **D4**.
- [ ] **M11 — Print** (product): register scripts as sprints; runs logged; spine
      improvements proposal-only. Demo: dispatch-task run through Print. → opens **D5**.
- [ ] **M12 — Linux grounding + Landlock subset** (background from M7): Lima VM + Linux CI;
      Gate 0's 8 ADR artifacts; Rust harkd + minimal launcher (`packages/harkness-native/`);
      landlock-representable subset; conformance passes identically advisory vs enforced.
- [ ] **M13 — hark session semantics** (background): frozen launch transaction, 12-step
      launcher, PTY/session lifecycle, revocation fence (per proposed plan; phased).
- [ ] **M14 — Athena-rn**: execute `athena/renown-mvp-plan.md` (renown vocabulary,
      deterministic ragraph, typed QueryPlan, gates G1–G4); graph scripts in Print; notes
      in Reknown.
- [ ] **M15 — Rough Harbors**: Reknown base app; Ship's-Log → Mesmer atomization; Written
      search; acceptance per rough_harbors README-AI §20 (Matrix deferred).
- [ ] **M16 — RSG**: feedmind rebuild TS-local-first; feeds as desks; per-source
      verbatim/summarize/analyze grants (anchor-table separation); preferences as
      spectacles; vector store decided at entry (find-tradeoffs).
- [ ] **M17 — Press**: spectastic extension; memore-backed tooling knowledge; sprint
      decomposition; persona spectacles; harkness knowledge boundaries.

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
wraps the dev process, never gates it.

## Standing rules

- **Stack-first**: app/product executors fail honestly on stack gaps (`stack-gap.md` in
  worktree → `stack-gaps/NNN-*.md` → generic conformance test → stack fix → app resumes
  with unchanged test_content). No app-side workarounds — merge-gate smell list applies.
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
