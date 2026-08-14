# dev_status

**As of:** 2026-08-14 · **Milestone:** R3 COMPLETE (wave gate MERGE APPROVED; informedUseRate 0.25) → **R4 entry** (integration + close) · **Dogfood level:** D1

> **IN FLIGHT (renown completion run — `plans/renown-completion.md`):** dispatch state: _none in
> flight_ → **R4 task #1 COMPLETE** (harness + frozen expectation merged at 29828e4; suite 14/14
> after amendment 11; informedUseRate **0.1875** measured) → **task #2 dispatching**
> (`specs/requests/r4/task-2.json`, Sonnet-5, --auto-merge, 60min). R4 author path COMPLETE at 6b1d303 (checklist step 5: 25 fixture files + 3 red suites
> 14/13/9 = 36 tests + 3 requests; amendments 8/9/10 landed — nine verified contract defects
> corrected pre-dispatch). Tree is intentionally RED here: 31 of the 36 new tests fail by design
> (5 final-sweep child re-runs pass pre-dispatch). Under the recorded Opus-tdd deviation
> (DECISIONS 2026-08-14, "R4 execution shape"); attribution ledger `renown/R4-ATTRIBUTION.md`.
> Baseline re-verified at entry: 1204/0, `tsc -b --force` exit 0, seven links present. Updated at
> every dispatch boundary; resumption anchors = this line + `specs/requests/` +
> `subagent_tasks.sqlite` + task branches/worktrees + the attribution ledger.

## Check-in ritual

```sh
bash checkpoints/r2-demo.sh && bash checkpoints/r1-demo.sh && cat dev_status.md
```

## R2 close (2026-08-14) — four extensions live behind the frozen router, and the gate paid twice

- **1114 tests green** (`bun test`, 87 files, 0 fail), `tsc -b --force` clean over 13
  packages, demos m1–m4+r1+r2 green from a fresh clone (clone ritual: `bun install` →
  `tsc -b --force` → five delegation links: profiles-code + the four R2 packages).
- Shipped: `renown-algebra` (set algebra with SQL oracle + infix front end),
  `renown-identity` (entity cards, versioned identity, judge with §2.4.5 insert law,
  audit with honesty pins), `renown-calibrate` (calibration/pool/report with
  renown-core decimal canonicality), `renown-embed` (char-n-gram reference adapter,
  content-addressed cache, similar/near-atoms) — all reached ONLY through the frozen
  ADR-0007 router (the fan-in proved the seam: `runCli([verb, ...rest])`, fixed live).
  **r2 §7 pin-8 envelope freeze in force: 17 schema strings, ADR-change-only now.**
- **Wave gate (completion run, Fable-max):** MERGE APPROVED at d801eba, zero blockers.
  Four laws adversarially verified (similarity-separation smuggle probes all rejected;
  judge insert is a true splice with byte-identical-card rejection; audit honesty
  live-probed null-vs-computed; golden non-churn = exactly the one recorded amendment).
  RECORD items carried to R3: receipts-writer strictness (A2), the 0-of-0
  informedUseRate ruling (A4), two bounded hardening candidates (A3/A5).
- **The prior session died at this boundary**; the completion run recovered the fan-in's
  demo artifacts, then the gate machinery itself surfaced three latent one-line defects
  (embed `!`-before-`/` scanner residue breaking repo-corpus indexability; two identity
  `.ts`-specifier dist leaks — one hidden from grep by raw NUL bytes, since respelled).
  All dispatched, merged, and re-verified; the exact-five r1-demo pin holds again.
- **Harness: the completion-state-lie kill race is CLOSED** (`waitForJulesExit` — the
  success path now waits for executor exit before any kill; suite 6/6 + branch-ahead
  5/5). It took three live guard catches — including the fix's own dispatch — and the
  proven attempt-2 reproduce-commit recovery each time.
- **Two-reviewer completion audit (user directive):** Reviewer B — process record
  CLEAN (29 R2-era DB rows fully reconciled; all six amendments commit-verified; both
  escalations transcript-mapped), transcript conduct CLEAN, no PMR owed; R3 packet
  READY-WITH-FIXES (three pre-commit blockers, rulings in hand). Reviewer A — the wave
  gate above.

## Renown deep-build program — state

R0 ✓ (Wave B, D1) · R1 ✓ (C2) · R2 ✓ (envelope freeze) · **R3 ✓ (§6 freeze;
informedUseRate 0.25 — the identity claim's condition is met)** · **R4 next**
(3 serial tasks: e2e demo corpus → docs + doc-claims → final sweep + audit
publication; ADR-0011 drafted, flips to accepted at entry). Human checkpoints
queued: C4 (judge prompt + adapter pin review) · C3 (packaged-extension manual
smoke — vsix is cargo-trimmed and the audit status bar is honest on the no-router
default path) · C5 (final sign-off). Gate RECORDs carried into R4: resolver
freshness divergence note, MCP convention-card fallback note, A3/A5 hardening
candidates.

## Queues

- **Stack gaps:** none. **Locked tasks:** none. **Worktrees:** none in flight
  (branch `task/1805f5c9-*` retained as an inert adjudicated-discard record).
- Chores: record-attempt residuals (defer-completion is FIXED; remaining: B6
  attempts-column stores expect-count not test-count — fold into any future
  record-attempt touch); TASK_STATUS phantom rows (cosmetic); D1 context-injection
  helper + pre-commit `renown check` hook (deferred enhancements).
- Human checkpoints queued (never blocking, per the one-shot ruling): **C4** judge
  prompt + drift vocabulary + adapter pin review · **C3** VS Code manual smoke
  (after R3) · **C5** final sign-off (after R4). Handoff doc lands at program close.
- M12 re-examination items (2026-08-12 gate notes): spawn audit best-effort → decide
  under native enforcement; CF-env guard covers node children only.

## Metrics

- Packages **15** built + referenced (`tsc -b` ×15) · Products **1**/5 shipped
  (renown-vscode: CJS bundles + trimmed vsix; C3 manual smoke queued) · Tests
  **1204** (0 fail) · Program dispatches: 64 DB rows (R1-era 19 · R2-era 29 ·
  completion-run 16 = R2-close 5 + R3 epoch 7 + 4 recoveries/fixes) · Author-path
  amendments: 7 · Locks: 0 · Opus-5 escalations: 2 (both recorded, none this run) ·
  ADRs: 0003–0010 (+0011 drafted) · find-tradeoffs: 28
- Model policy observations: Sonnet-5 executors remain strong on well-specified
  single-purpose tasks (all five completion-run dispatches landed attempt-1 or via
  the lie-race recovery — zero capability failures); Fable-max review again caught
  what enumeration missed (three latent defects, two contract-blocking packet bugs).

## Next: R4 (integration + audit + program close)

Per the drafted §2.7 (specs/contracts/r4-dag-draft.md): fold §2.7 into
architecture.md → flip ADR-0011 to accepted → one `[ADR-0011]` entry commit →
tdd authors r4 fixtures + 3 red suites (~35 tests) + 3 request JSONs → three
SEQUENTIAL `dispatch-task.ts` runs (`--auto-merge --model claude-sonnet-5
--timeout-min 60`), each gated on predecessor merge + full conformance → R4 gate
(audit honesty vs §1.3, doc-claims coverage, freeze integrity, program-wide golden
non-churn, ALL demos clean-clone) → freeze r4 set → program close (HANDOFF.md for
C3/C4/C5, memory update, final report).
