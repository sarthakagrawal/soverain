# dev_status

**As of:** 2026-07-27 · **Milestone:** M0 COMPLETE → M1 starting · **Dogfood level:** D0 (entered)

## Check-in ritual

```sh
bash checkpoints/m0-demo.sh && cat dev_status.md
```

## M0 outcome (all green)

- **Spec baseline** committed in 4 ordered commits and tagged `spec-baseline-1.0`.
- **Harness live**: installed from the principality copy; hooks enforce conventional
  commits, dependency governance, ADR guards, test gating. Two recorded harness
  accommodations (ADR filename lookup; find-tradeoffs commit prefix) — see DECISIONS.md.
- **v1 contract frozen** [ADR-0004]: 8 documents in `specs/normative/` incl. CONFLICTS.md
  (12 resolved drifts); decision recorded in the store as `renown-1-0-freeze` (466c137).
- **Planning chain complete**: `dev_plan.md` (project-planner, Fable) → `architecture.md`
  + `specs/contracts/m1-interfaces.md` + ADR-0005 (system-architect, Fable). M1 is a
  14-task dispatch DAG with binding public interfaces, RN/KR/IR error-code tables, and
  pinned golden-vector rules.
- **Dispatch pipeline proven end-to-end**: smoke task built `checkpoints/m0-demo.sh`
  under an Opus 5 executor — 6/6 tests, attempt 1, auto-merged (`1884d2f`), worktree
  cleaned. First dispatch attempt failed by design and taught two standing rules
  (pre-commit-phase test semantics; test suites must land on main) — both now in
  DEVELOPMENT_PLAN.md.
- **Model policy active**: Opus 5 executes; Fable designs and reviews (DECISIONS.md).

## Next: M1 (Wave A) — renown-core ∥ soverain-kernel ∥ soverain-ir

1. Orchestrator pre-commits the trio scaffolds (package.json/tsconfig) + the five golden
   fixture files from `specs/contracts/m1-interfaces.md` §5 with `[ADR-0005]`.
2. tdd-developer (Fable) authors and commits the red test suites (test: commits) from
   the interface contract; `test_content` mirrors the committed bytes.
3. Dispatch the M1 OrchestrateRequest (architecture.md §2.1): 14 tasks, Opus 5
   executors, `--max-concurrent 3`, `--auto-merge`.
4. M1 demo: `bun renown check` / `strip | diff` on fixture #1; RN001 vs RN008 behavior.

## Queues

- **Stack gaps:** none.
- **Locked tasks:** none. Task DB history: 1 abandoned task (bb396b44, bad test design —
  mine, not the executor's), 1 succeeded (84bca9c4).
- **Deferred decisions:** owner milestones listed in DEVELOPMENT_PLAN.md; M1 ships Prop 6
  / RN006 degenerately pending the M2 registry (architecture.md Discrepancies).

## Metrics

- Packages 0/12 · Products 0/5 · Apps 0/4 · Conformance fixtures: #1 committed
- Dispatches: 2 (1 success, 1 abandoned-by-triage) · Locks: 0
- find-tradeoffs analyses: 28 (newest: renown-1-0-freeze) · ADRs: 5 (0003–0005 this program)
