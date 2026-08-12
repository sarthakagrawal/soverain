# dev_status

**As of:** 2026-08-12 · **Milestone:** Wave B COMPLETE (M2/M3/M4 ✓) → **Renown deep-build R1** (in flight) · **Dogfood level:** D1

## Check-in ritual

```sh
bash checkpoints/m2-demo.sh && bash checkpoints/m3-demo.sh && bash checkpoints/m4-demo.sh && cat dev_status.md
```

## Wave-B close (2026-08-12)

- **732 tests green** (`bun test`), **`tsc -b --force` clean over all 8 packages**, m1–m4
  demos PASS from a **clean clone** (m0-demo checks the local harness install — gitignored
  task DB + local hooksPath — so it is green in-repo but structurally cannot pass in a
  virgin clone; noted, not a regression).
- The final Wave-B defect (harkness-run spawn §2.4 audit/preflight drift, 5 failing
  tests) was fixed by the renown program's first dispatch: task e93fbe43, **Sonnet-5
  executor**, 13/13 on attempt 2, single conventional commit, merged as d7884c4. It
  includes a **sanctioned contract addition**: read-only `LocalBroker.sink` getter —
  required because `SpawnRequest` carries no sink while §2.4 pins audit emission; the
  immutable suite wires sinks only through the broker. Flagged to and reviewed by the
  Fable merge-gate pass.
- Fable merge-gate review over M2/M3/M4 ran the wave-b-finish step-5 checklist
  (see TASK notes / DECISIONS for outcome details).
- **D1 entered** (`dogfood/gates/d1.json`): repo corpus indexed — 118 documents, the only
  2 failures are the deliberate divergence fixtures (RN001/RN008, stored with diagnostics
  per spec §9.8); live `renown query` demonstrated; renown-program TaskRequests carry
  queried context (manual injection; automation deferred as dispatched enhancements).

## Renown deep-build program (R1–R4) — approved 2026-08-12

One-shot program executing `renown/renown-implementation-plan.md` as **delta work** on
`packages/*` (user decisions: no `renown-impl/` tree; JSON registry@1→@2, no TOML;
span-derived occurrence IDs stand). Model policy: **Sonnet-5 executors, Fable-max
design/acceptance** (DECISIONS 2026-08-12). Checkpoints C1 ✓ (= plan approval + ADR-0007),
C2 = R1 gate (envelope freeze), C3/C4/C5 = handoff artifacts at close.

- **R1 (13 tasks, in flight):** registry@2 + verb router (15-verb table frozen at birth) +
  ast/adopt/compile/export + `renown-profiles-code` (TS/JS + Python wrapper profiles —
  renown-core stays byte-frozen) + fuzz/EBNF-oracle + G10/G12/G13/G14 hardening.
  Contract: `specs/contracts/r1-interfaces.md` (ADR-0007, commit 235232a). Two stability
  theorems pinned: default-walk byte identity; registry@2 digest byte-stability.
- **R2 (19):** renown-algebra ∥ renown-identity ∥ renown-calibrate ∥ renown-embed.
- **R3 (7):** renown-lsp + products/renown-vscode + renown-mcp (serve-before-accept).
- **R4 (3):** integrated demo corpus + docs + identity audit → program close.

## Queues

- **Stack gaps:** none. **Locked tasks:** none. **Worktrees:** none in flight.
- Deferred enhancements (dispatch later, do not hand-write): D1 context-injection helper;
  pre-commit `renown check` hook on annotated docs; build-health dist-import rows +
  node-smoke coverage for the five Wave-B packages (tsc/build-health already cover
  type-level; m2/m3/m4 node-smokes cover dist imports today).
- M12 re-examination items (merge-gate notes, 2026-08-12): spawn audit is best-effort
  (structural `broker.sink` read; append throws swallowed) — decide whether it becomes
  mandatory under native enforcement; the CF-env guard covers only node children.
- Stale task-DB rows: 11 phantom `in_progress` rows from M1/Wave-B died-post-commit
  recoveries and two abandoned spawn remediations (951f8af6, c2bb90eb) — the harness has
  no status-flip command; TASK_STATUS.md over-reports "in progress" by these. Harmless
  for new dispatches (fresh UUIDs).

## Metrics

- Packages **8**/12 (+ renown-profiles-code scaffolded = 9 manifests) · Products 0/5 ·
  Apps 0/4 · Tests **732** (0 fail) · Dispatches this program: 1 (spawn fix; 1 timeout
  resume, attempt 2 green) · Locks: 0 · ADRs: 0003–0007 · find-tradeoffs: 28
- Sonnet-5 executor observations (first sample): correct contract archaeology and a
  defensible out-of-scope adjudication (broker getter), but slower than the 30-min
  default window on a 5-test integration fix — R1 dispatches run `--timeout-min 60`.

## Next

R1 tdd pass (Fable, max effort): red suites for the 13 tasks pre-committed on main +
byte-exact `test_content` OrchestrateRequest; then dispatch
`--auto-merge --model claude-sonnet-5 --max-concurrent 3 --timeout-min 60`.
Gate = C2: envelope freeze + `checkpoints/r1-demo.sh` green from a clean clone.
