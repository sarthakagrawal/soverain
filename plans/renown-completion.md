# Review + one-shot completion of the renown program

## Context
The renown deep-build program (approved plan: `~/.claude/plans/implement-users-atlantic-01-dev-soverain-lexical-token.md`; 42 dispatched tasks over waves R1–R4 on an R0 floor) was orchestrated from a session that died at the R2-close boundary. The user asks for two things: **(1)** a review of all renown work from that session by a different Fable agent, and **(2)** autonomous completion of the program ("one shot") — human checkpoints get queued, never blocked on.

## Current state (evidence-verified by 3 exploration passes + direct reads)
- **R0 CLOSED** (Wave B, D1 entered) · **R1 CLOSED** (C2 ✓, 909/0 tests, commit 146f071) · **R2 all 19 tasks merged but NOT closed** · **R3 entry packet fully authored, 100% uncommitted, zero tests exist** · **R4 not started** (no contract/ADR-0011/§2.7).
- R2 outstanding: fan-in task 7d5d24e0 subtask 2 incomplete → `checkpoints/r2-demo.sh` + `conformance/node-smoke-r2.mjs` don't exist → [scenarios-composition.test.ts:184](conformance/renown-identity/scenarios-composition.test.ts:184)–216 is 3/5; sixth-inversion (N1) verification queued; R2 gate undone (4 tsconfig refs, build-health extension, tsc, clean-clone demo, Fable gate w/ 4 named laws, §7.8 envelope freeze); C4 packet exists on disk but delivery unrecorded; bookkeeping + worktree pruning pending (`.worktrees/7d5d24e0` fully merged / `.worktrees/1805f5c9` commit 06255ba verified superseded, adjudicated discard).
- R3: 7-task DAG + 8-step checklist in uncommitted architecture.md §2.6 (lines 378–479); binding contract `specs/contracts/r3-interfaces.md` (717 lines); ADR-0010; registry fragment (merge BEFORE scaffolds); 7 manifest-only scaffold files. Recorded dispatch: `--auto-merge --model claude-sonnet-5 --max-concurrent 3 --timeout-min 45`.
- Model policy (DECISIONS.md:32, binding): Sonnet-5 executors; single recorded Opus-5 re-dispatch per 3-attempt lock; design + acceptance = Fable-5 launched with `model: fable` (agents carry `effort: max`). tdd runs as general-purpose+fable.
- Standing law: orchestrator writes only md/json + runs harness scripts + verification; test files only via Fable author path or harness-written `test_content` (byte-exact, mandatory — DECISIONS.md:20); executors denied `**/*.test.ts` edits; harness-touching dispatches never `--auto-merge` (DECISIONS.md:48); extraction ≠ destruction chains (DECISIONS.md:60); dependency-dispatch hole watched manually (DECISIONS.md:58); auto-merge checkouts main in the MAIN repo → keep tree clean of tracked dirt overlapping in-flight task paths during epochs.
- New findings from planning (fix pre-commit): **raw NUL byte at r3-interfaces.md:521** (makes grep silently fail on the whole contract — dispatch-blocking hazard; respell as `\u0000` text); approved-plan discrepancies (r4-demo.sh vs renown-demo.sh; stale ADR map) → adjudicate in ADR-0011; `products/renown-vscode` build script must pin `bun build --format` explicitly whatever the CJS/ESM ruling; build-health "list extension" = per-package dist-import test blocks.

## Execution plan

### Phase 0 — Persistence + session prep (orchestrator, no dispatches)
0. Copy this plan into the repo as `plans/renown-completion.md` and commit (control-file discipline; the goal directive references it; survives plan-file cleanup).
1. New standing practice (fixes the D1 auditability gap — no OrchestrateRequest JSON survived the dead session): every request JSON is committed to `specs/requests/rN/*.json` BEFORE dispatch. One DECISIONS line records it.
2. dev_status.md gets an "in flight" line updated at every dispatch boundary (resumption anchor: requests + sqlite + branches + this line).
3. Baseline verification: `bun test` full tree (expect ~1090 with exactly the 2 known composition reds), `bunx tsc -b --force`, `git worktree list`.

### Phase 1 — R2 completion (1 dispatch; Reviewer B concurrent)
1. **Fan-in completion dispatch** (Sonnet-5): new single-task TaskRequest `specs/requests/r2/fanin-completion.json` — `file: checkpoints/r2-demo.sh`, one subtask writing `checkpoints/r2-demo.sh` (chmod +x, 12 markers) + `conformance/node-smoke-r2.mjs`; `test_suite` = the existing on-main composition suite, `test_content` = byte-exact copy, `number_of_tests: 5`; context = r2-interfaces §6.3 + architecture §2.5; instructions include the FOUR-link delegation ritual (R2 packages only — lsp/mcp scaffolds not yet committed). `dispatch-task.ts --input … --auto-merge --model claude-sonnet-5 --timeout-min 45`. Gate: composition 5/5 on main, then full `conformance/`.
2. **Launch Reviewer B** (concurrent — see Review design).
3. **N1 sixth-inversion verification** (orchestrator): run cli-r1 + dataset-and-verbs suites with 4 links present; confirm resolution-conditional probes take the delegation branch; amendment (if red) via Fable tdd author path + DECISIONS (sixth inversion).
4. **R2 gate mechanics** (architecture.md:369–376 order): orchestrator adds 4 refs to root tsconfig.json (JSON = in scope); Fable tdd extends build-health.test.ts (author path); `bunx tsc -b --force`; full-tree bun test (first full measurement since 909); clean-clone demo batch m1–m4 + r1 + r2.

### Phase 2 — The comprehensive Fable review (user ask #1) → see Review design. Reviewer A's verdict IS the R2 wave gate.

### Phase 3 — R2 close bookkeeping (orchestrator)
C4 packet **queued** for user review (deviation ruling recorded — one-shot mode; paths in DECISIONS + handoff doc; dispatch doesn't block). Freeze r2 §7.8 envelope set. Worktree hygiene in separate chains: extract+commit `7d5d24e0`'s `.jules-stdout.log` → then remove worktree + `git branch -d`; re-verify 06255ba supersession → DECISIONS line → then remove `1805f5c9` + `git branch -D`. Bookkeeping commit: DEVELOPMENT_PLAN changelog, dev_status rewrite (folds the stale sixth-inversion hunk here, keeping it out of `[ADR-0010]` commits), DECISIONS entries.

### Phase 4 — R3 entry (architecture.md:432–479 checklist, exact order)
0. Fable architect micro-pass applies Reviewer B's R3-packet fixes to the still-uncommitted files (NUL respell at :521, `--format` pin ruling, fixture-home ruling, any other findings).
1. Step 1 discharged by Phases 1–3. 
2. Merge 5 capability keys into `dependency-registry.json`, commit BEFORE scaffolds.
3. Commit ADR-0010 + r3-interfaces.md + §2.6 (one commit, `[ADR-0010]`).
4. Commit 3 scaffolds + `bun install`. No root tsconfig/package.json edits (gate-only).
5. Six delegation links (§0.7 verbatim); verify not-installed branch still holds for lsp/mcp; dry-run delegation with throwaway `src/index.ts`, remove it.
6. Fable tdd authors §5.1 fixtures `[ADR-0010]` + pre-commits all 7 suites red on main (~84 tests, `number_of_tests` mechanically verified) + emits the epoch request.
7. Commit `specs/requests/r3/epoch.json` (deps: #2←#1, #3←#2, #4←#3, #6←#5, #7←{#6,#4}); dispatch `orchestrate.ts --input … --auto-merge --model claude-sonnet-5 --max-concurrent 3 --timeout-min 45`.

### Phase 5 — R3 epoch ops + pipelined R4 drafting
Watch loop: full `conformance/` after every merge-back; dependency-hole watch — on any lock/death of #1/#2/#3/#5/#6, hold/kill dependents before they burn attempts; died-post-commit recovery ritual per §2.6 step 7. Concurrently, Fable architect drafts ADR-0011 + `specs/contracts/r4-interfaces.md` + §2.7 text **as new untracked files only** (tracked files stay clean while auto-merge can fire; precedent: R3 packet authored during the R2 fan-in).

### Phase 6 — R3 gate (architecture.md:471–479)
All merges + `checkpoints/r3-demo.sh` clean-clone green → orchestrator adds 3 tsconfig refs; Fable tdd build-health extension → `tsc -b --force` + full tree → Fable merge-gate review (6 injected checks: stdout law over recorded sessions, EOF-exit law, receipt append-onlyness + pre-write validation, serve-set vs §3.3.4 oracle, vsix listing floor, no MCP corpus writes beyond receipts) → freeze r3 §6 set → queue C3 handoff → close bookkeeping (first non-null informedUseRate recorded).

### Phase 7 — R4 entry
Architect finalizes ADR-0011 (adjudicates: demo = `checkpoints/renown-demo.sh`; R4 tag = `[ADR-0011]`; expected-JSON freeze governance; doc-claims mechanism; audit-number publication rule "exactly as far as receipts support") + r4-interfaces.md (§1 demo corpus + expected schema; §2 guide claims table + doc-claims.ts executing every claim; §3 final-sweep = program-wide seeded fuzz/property re-run + identity-audit report artifact + demo content law; §4 freeze list) + architecture.md §2.7 (3-task chain: demo-corpus.ts → guide.md + doc-claims.ts → final-sweep.ts owning renown-demo.sh). Commit `[ADR-0011]`; Fable tdd authors fixtures + red suites (~30–40 tests) + 3 request JSONs.

### Phase 8 — R4 execution + gate
**Three sequential `dispatch-task.ts` runs** (not one epoch — strict chain + dependency-dispatch hole makes orchestrate risky here), `--auto-merge --model claude-sonnet-5 --timeout-min 60`, each after predecessor merges + full conformance. Gate: full tree; clean-clone batch of ALL demos (m1–m4, r1, r2, r3, renown-demo); Fable final merge-gate review (audit-number honesty vs plan §1.3, doc-claims coverage, freeze integrity, program-wide golden non-churn); freeze r4 set.

### Phase 9 — Program close
Publish identity audit numbers exactly as far as supported. Human-handoff doc `renown/HANDOFF.md` (human-handoff agent): C3 VS Code manual smoke steps, C4 judge-prompt/adapter-pin review paths, C5 final sign-off checklist. Bookkeeping: DEVELOPMENT_PLAN R2–R4 tick + changelog, dev_status final rewrite, DECISIONS close entries, memory update (incl. correcting the stale "Opus executes" memory). PMR: skip with recorded reason unless reviews surfaced un-PMR'd corrections. Final report to user: wave outcomes, review verdicts + findings disposition, audit numbers, queued C3/C4/C5, deviations, residual chores.

## Review design (user ask #1) — two fresh Fable-max agents, disjoint scopes, staged
Both launched via Agent tool with `model: fable` (fresh agents ≠ this orchestrator; frontmatter effort: max).
- **Reviewer A — merged-work audit ≡ the pending R2 wave gate** (merge-gate-reviewer type; after Phase 1): the 4 named R2 laws (similarity-separation r2 §1.5/§4.3.7, append-only judge §2.4.5, audit honesty pins §2.5, digest/golden non-churn); full-depth R2 surface vs r2-interfaces + ADR-0008 (19 tasks, 71a77f9..HEAD); R0/R1 verify-don't-redo (green demos/suites + spot-check the five R1 amendments' sibling-mirror rule against prior PASS verdicts); independent test/tsc/demo runs. Verdict PASS/BLOCKED + severity-typed ledger (BLOCKER / AMEND / RECORD).
- **Reviewer B — process-record + R3-packet pre-commit review** (general-purpose type; concurrent with Phase 1): DECISIONS ↔ git log ↔ subagent_tasks.sqlite cross-check (dispatch tally, six amendments have commit+DECISIONS pairs, both Opus escalations recorded, recoveries reference real branches); bounded transcript mining of `561070ff-*.jsonl` + 4 continuation sessions (extract `isSidechain:true` gate VERDICT blocks + the two escalation adjudications; map each to DECISIONS); R3 packet review pre-commit (ADR-0010, r3-interfaces incl. NUL fix, registry fragment, scaffolds, §2.6) with seeded flags (CJS/ESM + `--format`, fixture-home asymmetry, DAG↔contract↔scaffold consistency); confirm-and-close the OrchestrateRequest-retention finding via Phase 0's practice.
- **Findings routing (binding)**: BLOCKER on merged code → remediation dispatch before R3 dispatch + delta re-review; AMEND on contracts/tests → Fable author path + DECISIONS; R3-packet findings → architect micro-pass pre-commit; process findings → DECISIONS (PMR-relevant held for Phase 9). Review does NOT re-litigate closed adjudications absent new evidence.

## Failure-mode playbook (binding)
- 3-attempt lock → read-only triage → environmental (fix env, fresh Sonnet re-dispatch) / capability (single Opus-5 re-dispatch, recorded) / spec defect (author-path amendment then re-dispatch).
- Death post-commit → verify gated commits + branch-ahead → `merge-worktree.ts` (`Merge …` prefix, ADR tag when guarded staged) → full conformance → cleanup only after verified extraction, separate chains. Death pre-commit → extract patch, verify NON-EMPTY, land as recovery commit or re-dispatch.
- Auto-merge conflict → harness aborts+preserves → adjudicate by gate-equivalence (R2 cards precedent), record.
- completion-state-lie → guard blocks merge → recover bytes from worktree/stash, land as recovery commit.
- Stall (>1.5× timeout, no attempt progress) → kill, treat as death. >2 simultaneous locks → halt epoch, find shared cause, fix, resume.
- Review BLOCKED → remediation dispatch + delta re-review; 3rd refutation same surface → Opus once; 4th → STOP, queue for user.
- Session death → resume from committed request JSONs + sqlite + branches/worktrees + dev_status in-flight line.
- **Stop-and-hand-to-user guards** (tree left green): wave exceeds 2× dispatch estimate in re-dispatches; 4th same-surface refutation; any decision touching the approved plan's locked user decisions; wall-clock > ~2 working days.

## Estimates
~11 planned dispatches (+0–9 contingency) · ~13–21 h wall · Phases: 0:15m · 1:45–90m · 2:60–90m · 3:30–45m · 4:2–3.5h · 5:4–7h · 6:1–1.5h · 7:1–2h · 8:2.5–4.5h · 9:1–1.5h.

## Verification (end-to-end)
Full-tree `bun test` 0 fail at every gate; `bunx tsc -b --force` clean (12 packages + product by R3 gate); clean-clone demo batch m1–m4 + r1 + r2 + r3 + renown-demo all green at Phase 8; composition suite 5/5; non-null informedUseRate in the final audit report; both Fable review verdicts PASS with all BLOCKERs closed; DECISIONS/dev_status/DEVELOPMENT_PLAN consistent with git at close.

## Critical files
[architecture.md:369](architecture.md:369)–479 (R2 gate + R3 DAG/checklist — execution spine) · [specs/contracts/r3-interfaces.md](specs/contracts/r3-interfaces.md) (binding R3 contract; NUL fix at :521) · [conformance/renown-identity/scenarios-composition.test.ts:184](conformance/renown-identity/scenarios-composition.test.ts:184) (Phase-1 acceptance) · [DECISIONS.md:20](DECISIONS.md:20),:32,:48,:58,:60 (process law) · [subagent/orchestrator-commands/orchestrate.ts](subagent/orchestrator-commands/orchestrate.ts) + dispatch-task.ts (harness) · `specs/contracts/r2-interfaces.md` §6.3, §7.8 · `subagent_tasks.sqlite` + `~/.claude/projects/-Users-atlantic-01-dev-soverain2/561070ff-*.jsonl` (review evidence).
