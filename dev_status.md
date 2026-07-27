# dev_status

**As of:** 2026-07-27 · **Milestone:** M1 COMPLETE → M2/M3/M4 (Wave B) next · **Dogfood level:** D0

## Check-in ritual

```sh
bash checkpoints/m1-demo.sh && cat dev_status.md     # (m0-demo.sh also still green)
```

## M1 outcome — the stack's first three packages are real

- **421 tests green** (`bun test`), **`tsc -b` clean**, Node dist imports verified, and
  the headline demo: fixture #1 (597 lines, 78 sequences) parses, satisfies graph
  invariants GI1–GI10, and **strips byte-identically** to its Markdown twin — the Renown
  superset guarantee, running.
- `@soverain/renown-core` (lexer/parser/graph/canonicalization/strip/CLI, RN001–RN008),
  `@soverain/soverain-kernel` (WorkAtom, closed Rule DSL + glob-v1/prefix, five branded
  Forms, evaluate/compile/explain), `@soverain/soverain-ir` (Definition protocol,
  canonical encoding + SHA-256 digests, **five frozen golden vectors** — the future
  TypeScript↔Rust anchor).
- **Acceptance**: Fable merge-gate review ran the full checklist — behavioral surface
  PASS (independent digest recomputation, determinism double-runs, boundary compliance,
  smell-list clean) with **two blocking findings**, both remediated and now permanently
  regression-guarded by `conformance/build-health.test.ts` and
  `conformance/ir/kernel-serializer-crosscheck.test.ts`.
- Build order integrity held: every line of implementation was written by dispatched
  Opus 5 executors against pre-committed immutable red suites; design and acceptance were
  Fable agents; the orchestrator wrote only markdown/JSON.

## Harness intelligence gathered this milestone (all standing rules now)

1. Worktree merge commits needed the hook-exempt `Merge` prefix (fixed in
   `subagent/worktree.ts`).
2. Six "executor died" events were all **died-post-commit**: work finished, gated, and
   mergeable — the completion report is written by `record-attempt` only at the final
   subtask's successful commit. Hence: one commit per subtask, prefer single-subtask
   tasks, and recover dead tasks by merging their gated branches.
3. One immutable-test bug each way: mine (`text()` wrapper; executor proved the collapse
   byte-safe and correctly refused to edit the suite) and the tdd agent's (`platonic9`
   glued-digit expectation) — both fixed via the sanctioned author path with citations.

## Queues

- **Stack gaps:** none. **Locked tasks:** none. **Task branches/worktrees:** none.
- **M2-entry work items** (from the merge-gate + architect): Prop 6 real suite + RN006
  with the M2 registry; ~5 `as unknown as` decoder seams noted as acceptable; demo
  scripts now build-first (done in remediation).

## Metrics

- Packages **3**/12 · Products 0/5 · Apps 0/4 · Tests **421** (0 fail) · Conformance
  suites: fixture #1 round-trip, Props 1–5+7 (+6 degenerate), GI1–GI10, decimals ×18,
  golden vectors ×5, build-health, serializer crosscheck
- Dispatches this program: 18 tasks (14 M1 + smoke + 2 remediation + 1 abandoned);
  attempts overwhelmingly first-try · Locks: 0 · ADRs: 0003–0005 · find-tradeoffs: 28

## Next: Wave B (M2 renown-index ∥ M3 harkness-core+run ∥ M4 writ-core)

Per architecture.md §2.2: system-architect pre-commits `specs/contracts/m2-interfaces.md`
(and m3/m4) first; `@soverain/soverain-sqlite` leads M2; M2 closes with **D1** — the
renown index over this repo's own docs feeding `renown query` context into TaskRequests:
the first moment the stack starts reading its own program.
