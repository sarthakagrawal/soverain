# Plan — finish Wave B (M2 renown-index · M3 harkness · M4 writ-core)

**Status at write time (2026-07-27):** 25/27 Wave-B tasks merged green. Repo = 732 tests,
**7 failing**, all from the two tasks that erred. Both erred tasks are **died-post-commit**
(implementation committed + gated in-worktree; the executor died before writing its
completion report — the M1 failure mode, now a known standing rule). Recovery is merge +
verify, not re-implementation.

- Errored branch 1: `task/8111622d-…` — `packages/writ-core/src/git.ts` (committed).
- Errored branch 2: `task/e0d509f6-…` — `packages/harkness-run/src/spawn.ts` (committed).
  ⚠️ **Risk:** this worktree also shows `broker.ts` *modified*, and `broker.ts` already
  merged to main from its own task. Merging may conflict or silently revert broker work.

The 5 visible failures are all `harkness-run` spawn suite (§2.4.1 preflight, §2.4.2
hygiene, §2.4.3 HARK_SHADOW); the remaining 2 are the writ `git` suite. Both resolve when
the two implementations land on main.

## Steps

### 1. Recover the two died-post-commit branches
For each errored branch, in order (writ first — no shared-file risk):

1. `git merge --no-ff task/8111622d-… -m "Merge task/8111622d (writ-core git; died post-commit) [ADR-0006]"`
2. For the spawn branch: **inspect `broker.ts` first** —
   `git diff main task/e0d509f6-… -- packages/harkness-run/src/broker.ts`.
   - If the diff is empty/whitespace → merge straight (`[ADR-0006]`).
   - If the executor genuinely changed `broker.ts`: that is a **contract question**, not a
     merge convenience. Decide whether spawn *needed* a broker change (check m3-interfaces
     §2.4). Resolve by taking main's `broker.ts` unless the change is required, then
     re-run `bun test packages/harkness-run` before committing the merge. If broker truly
     needed changing, that is a stack-gap → record it, don't paper over it.
3. On any conflict (e.g. a shared `index.ts` or `fixtures` substitute, as with M1's
   `fixtures.ts`): resolve to the union, re-run the affected suite, commit the merge.

### 2. Full verification (behavioral floor)
`bun test` must return to green (~750 tests, 0 fail). If either recovered implementation
fails against **current** main (because sibling modules moved under it after its worktree
was cut), that is a real integration failure → **one single-subtask remediation dispatch**
(Opus 5, `--auto-merge`), never a hand-edit of `src/*` (orchestrator writes only md/json;
code lands through the harness). Author its red test from the exact failure.

### 3. Build health (the deferred-to-gate item)
Root `tsconfig.json` still references only the M1 trio (renown-core/kernel/ir); Wave B's
5 packages were deliberately left out so `build-health.test.ts` stayed green all wave
(architecture.md §4 addendum 8). Now, at the gate:

1. Add the 5 Wave-B packages to root `tsconfig.json` `references`, each with correct
   per-package `references` (renown-index→sqlite; harkness-run→harkness-core,sqlite;
   writ-core→kernel).
2. `bunx tsc -b --force` must exit 0. Any `.ts`-specifier / `types:[]` issues are exactly
   what `conformance/build-health.test.ts` already guards — extend that suite to the new
   dist entry points and fix via a single-subtask dispatch if red.

### 4. Cleanup
Remove every `.worktrees/*`; `git branch -d` each merged `task/*` (verify merged first —
`-d`, never `-D`, so an unmerged branch refuses deletion and surfaces lost work).

### 5. Fable merge-gate review (acceptance — the quality floor)
One reviewer pass over M2/M3/M4 (`model: fable`), checklist focused on the frozen
contracts, not restating them:
- **M3 (highest care):** `UNGROUNDED_SCOPE_ERROR` is byte-exact to
  harkness-grounding-1.0; `ground()` is fail-closed on every unknown/stale/unauth path;
  the audit record binds policyDigest+workspaceIdentity+groundingRevision+
  canonicalResourceDecision+enforcement; every decision carries `enforcement:"advisory"`;
  the ten composition invariants (m3 §3) all have live tests; the Landlock-representable
  planner **rejects, never approximates** (advisory too).
- **M2:** renown-index never treats a tag as authority; sqlite seam is zero-native-dep
  (`bun:sqlite`/`node:sqlite` via createRequire); Prop 6 + RN006 now real (registry
  live); exact-mode registry-blindness preserved.
- **M4:** desks never grant authority (the desks-never-grant conformance sweep passes);
  snapshots are content-addressed + deterministic; git only via the injected GitRunner.
- Smell list + `as any` density + any post-dispatch test edits (only sanctioned via the
  author path with a contract citation).
Remediate blockers via single-subtask dispatch, as in M1.

### 6. Demos (the check-in artifacts)
Each `checkpoints/mN-demo.sh` must print PASS from a clean checkout:
- **m2:** `renown index .` over the repo corpus; `renown query --written/--scope/--inspect`.
- **m3:** `hark ground scopes/dev/builder.ts --workspace .` prints decision + digest;
  ungrounded template throws the exact error; fail-closed suite green; `hark audit tail`.
- **m4:** two scratch repos in a temp dir; one `writ` desk commit lands in both; codegen'd
  desks module typechecks.

### 7. Close + enter dogfood gate D1
1. Tick M2/M3/M4 and D1 in `DEVELOPMENT_PLAN.md`; update `dev_status.md`; changelog line.
2. Commit `dogfood/gates/d1.json` + a DECISIONS.md entry.
3. **Wire D1 (real process change):** a small orchestrator helper that runs
   `renown index` over `specs/`, `genAI-tradeoffs/`, `design_questions/`, and the control
   files, and injects the relevant `renown query` output into every future TaskRequest's
   `subagent_context`; pre-commit runs `renown check` on changed annotated docs. This is
   the first point the stack reads its own program — verify by dispatching one trivial M5
   task whose context was machine-selected by `renown query`.

## Decision points (stop and think, don't autopilot)
- **Spawn's `broker.ts` change** (step 1.2): merge convenience vs a real stack change.
- **Any integration red after merge** (step 2): remediation dispatch, not hand-edit.
- **>20% of Wave-B tasks having needed rework** would trip the milestone circuit-breaker
  — it did not (25/27 first-try), so proceed.

## Rough size
~3 recovery/verify cycles + 1 gate pass + 3 demos. Most is mechanical merge + one likely
small remediation dispatch. Wave-B close (through D1 entry) is plausibly within an hour or
two of active orchestration, barring a stubborn integration failure.
