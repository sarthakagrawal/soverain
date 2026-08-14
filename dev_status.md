# dev_status

**As of:** 2026-08-13 · **Milestone:** R1 COMPLETE (C2 ✓) → **R2 entry** (four extension streams) · **Dogfood level:** D1

> **IN FLIGHT (renown completion run, 2026-08-14 — `plans/renown-completion.md`):** this file is
> two waves stale below this line (R2's 19 tasks are merged; full rewrite lands at R2 close).
> Live dispatch state: **r2/hygiene-fixes dispatched** (embed manifest.ts bang-slash + identity lock.ts specifier, Sonnet-5, auto-merge, t45 — `specs/requests/r2/hygiene-fixes.json`; fanin-completion merged d33cc15 after a lie-race recovery). Updated at every dispatch boundary; resumption anchors =
> this line + `specs/requests/` + `subagent_tasks.sqlite` + task branches/worktrees.

## Check-in ritual

```sh
bash checkpoints/r1-demo.sh && bash checkpoints/m2-demo.sh && cat dev_status.md
```

## R1 close (2026-08-13) — the P0 delta is real, and the gate earned its keep

- **909 tests green** (`bun test`), `tsc -b --force` clean over 9 packages, demos
  m1–m4+r1 green from a fresh clone (r1 cold-first-pass flake tracked as a chore).
- Shipped: registry@2 (digest byte-stable — both pre-computed hex oracles held);
  the 17-verb router (frozen for the program; verified untouched through five
  subsequent scanner iterations); `ast`/`adopt`/`compile`/`export` +
  `renown-dataset/1`; `@soverain/renown-profiles-code` (ts-js + python wrapper
  profiles over byte-frozen renown-core); fuzz EBNF oracle; G10/G12/G13/G14 suites.
  **C2 envelope freeze in force**: the six schema strings are ADR-change-only now.
- **The F1 campaign** (plan §7 risk 1, five C2 iterations): three enumeration-based
  fixes refuted by constructed conforming readings → differential oracle became the
  spec (ts.createSourceFile comment-trivia reference; prose-never-grows; the bare
  scanner reference was falsified en route) → Opus-5 escalation (policy exception,
  recorded) landed the tail-closure proof → CR/LS/PS alphabet completion (Sonnet).
  Final verdict: PASS with the ratified conditioned claim verified over 2,518
  validity-filtered cases, zero divergences. ADR-0009 institutionalizes the posture:
  conditioned safety claims, published residues (3-direction taxonomy), and a
  reference-differential oracle as the standing definition of "safe" — python and
  every future profile inherit it.
- **Five author-path amendments** (inverted-assertion class; the fifth was the
  orchestrator's own ADR-authoring miss) — standing rule sharpened: every
  sanctioning document ships its sibling-suite mirror sweep.
- **Harness hardened en route**: the completion-state-lie bug (record-attempt
  completes pre-commit; commit-msg rejection after leaves lying DB state) destroyed
  finished work twice; one fix was recovered from a stash object. The branch-ahead
  guard (`verifyBranchAdvanced`) now gates both dispatchers — landed via a recorded
  executor-template exception window. Until the record-attempt defer chore lands:
  harness-touching dispatches never use `--auto-merge`.

## Renown deep-build program — state

R0 ✓ (Wave B closed, D1) · **R1 ✓ (C2)** · R2 next (19 tasks, 4 streams: algebra ∥
identity ∥ calibrate ∥ embed) · R3 (LSP/VS Code/MCP) · R4 (integration + audit).
R2 entry artifacts staged: r2-interfaces.md + ADR-0008 + 4 scaffolds + §2.5 DAG
(uncommitted), ~186 tests pre-authored in scratch with placement ritual, checklist
item 3a (not-installed assertion amendment) mandatory pre-dispatch. Reviewer
conditions: oracle property scoping (landing now, gates R2 dispatch), record-attempt
defer chore (during R2), r1-demo cold-clone chore (before C3).

## Queues

- **Stack gaps:** none. **Locked tasks:** none. **Worktrees:** none in flight.
- Chores: record-attempt defer-completion (harness, during R2); r1-demo cold-clone
  prerequisite builds (before C3); D1 context-injection helper + pre-commit
  `renown check` hook (deferred enhancements); TASK_STATUS phantom rows (stale
  in_progress from recovered/dead tasks — harness has no status-flip; cosmetic);
  **sixth inversion queued** (stream-gate N1): the r1 dataset-and-verbs +
  cli-r1 "not yet installed" byte-pins for calibrate/pool/report (and remaining
  future verbs) invert when packages resolve — author-path amendment planned WITH
  the R2 fan-in, not discovered at the gate. (The 3a amendment already made these
  resolution-conditional — verify the conditional probes flip correctly once
  implementations land, rather than assuming.)
- M12 re-examination items (2026-08-12 gate notes): spawn audit best-effort → decide
  under native enforcement; CF-env guard covers node children only.

## Metrics

- Packages **9**/13 manifests (8 built + profiles-code) · Products 0/5 · Apps 0/4 ·
  Tests **909** (0 fail) · Program dispatches: 19 (13 R1 epoch + spawn fix + export
  remediation + 3 F1 iterations + harness guard; plus 2 destroyed-by-harness-bug,
  recovered/relanded) · Author-path amendments: 5 · Locks: 0 · ADRs: 0003–0009 ·
  find-tradeoffs: 28
- Model policy observations: Sonnet-5 executors 11/13 first-attempt on well-specified
  tasks; the one Opus-5 escalation (lexer-state fix against the oracle) landed
  first-attempt; Fable-max design/review caught every hole enumeration missed.

## Next: R2 (algebra ∥ identity ∥ calibrate ∥ embed)

Per architecture.md §2.5: commit entry artifacts + `bun install` → author-path 3a
amendment → tdd placement resume (suites red on main, byte-mirrored request,
count-verified) → dispatch 19 tasks `--auto-merge --model claude-sonnet-5
--max-concurrent 3 --timeout-min 60` → per-stream Fable gates → r2-demo = C4
(judge prompt + drift vocabulary + adapter pin artifacts for user review).
