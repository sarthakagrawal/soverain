# Gate verdict, verbatim — 2026-09-07, merge/clean-state-2026-09-07 @ d997f8b on main @ 0d43b56

Isolated Fable 5.1 merge gate, fresh clone, model policy v7. Final message as delivered to the orchestrator, byte for byte. Amendments 1–3 were applied in the commit that carries this file; the branch then fast-forwarded main.

---

**VERDICT: APPROVE WITH AMENDMENTS** — merge/clean-state-2026-09-07 @ d997f8b on main @ 0d43b56. Zero new test failures, tsc clean, 237/237 renown files clean, no protected surface touched; two ledger claims are wrong and one committed viewer is not the builder's output at the tip.

## Numbers

Clone: `/private/tmp/claude-501/-Users-atlantic-01-dev-soverain2/6acfd776-a404-4961-8f9c-f8455555ccea/scratchpad/gate-clean-state/clone` (fresh `git clone --no-hardlinks`, `bun install --frozen-lockfile`, 19 `@soverain` links, hoisted linker).

- **Baseline 0d43b56:** 3248 pass / 12 skip / 10 fail, 3270 tests / 259 files (11 distinct `(fail)` lines). `bunx tsc -b` exit 0, 0 errors.
- **Candidate d997f8b:** 3271 pass / 12 skip / 9 fail, 3292 tests / 260 files. `bunx tsc -b` exit 0, 0 errors.
- **Delta:** +23 pass, +22 tests (the added `design/recursive-types/demo/visa-provenance.test.ts`), −1 fail. `comm baseline-fails candidate-fails`: candidate-only set **empty**; 9 common; 2 baseline-only — `VS Code documentation claims > run the mock-backed claim bijection in an isolated Bun process` and `§2 install, reach, and the registry sentinel > 4. VSC-REACH-1, VSC-INSTALL-1, VSC-REGISTRY-1, VSC-CORPUS-1` — the known first-run vscode doc-claims artifact (green on the second run).
- **Pre-existing reds (9, identical both ends):** Fleet Will inbox service › serves a CSP-bound b&w-thinking interface; G10 over the real corpus › known-divergence fixtures fail loudly; Will deterministic replay › byte-identical across Bun and Node; Will deterministic replay › invariant to input order; Will policy-weight sensitivity › decision breakpoints and the 90 percent stability gate; attention pool (will-rename-proposal.rn §8) × 3 (pinned input replay; prior tide window does not leak; attention plus confirmed outcome mints on top of freshMint); stack-wide b&w-thinking interface census › verifies the Fleet inbox.
- The producer's 3259/14/14 over 3287/260 does not reproduce in a clean tree; it was measured in the primary checkout with another session's untracked files present.

## Checks

1. Baseline in fresh clone: done, numbers above.
2. Candidate at `d997f8b` (verified by `rev-parse`): done; zero new reds; failing-name sets identical modulo the vscode first-run artifact.
3. `git merge-base --is-ancestor 0d43b56 HEAD` exit 0. First-parent log: 50eb2fe (darksight merge), ef6599a/9b82a11/df0ee14/b4e15d2/109111b (five worktree-agent merges), 2167948 (recursive-types merge, parents 109111b + e4d9dcd), d997f8b (ledger docs); 81 commits total. Shape as described; svrn3-math and all five worktree-agent tips are ancestors.
4. (a) DECISIONS.rn: no conflict markers; lines 316–318 carry the three `2026-09-04 —` entries, line 320 the `## 2026-09-07 — one checkout per session` section; `git diff 0d43b56 HEAD -- DECISIONS.rn | grep '^-'` empty. **(b) Viewers: `portraits/build-viewer.ts` reproduces the committed file byte-for-byte; `design-questions/build-viewer.ts` does NOT — see Finding 2.** (c) All 246 paths inside the allowed set; `products/darksight/` contributes zero paths (Finding 1); no README/adr/specs/fleet/packages/json touched.
5. `bun run renown check` over 235 added + 2 modified .rn: **237 checked, 0 failures** (loop verified against a deliberately broken file).
6. Darksight: `tsc -p products/darksight/tsconfig.json --noEmit` gives **5 errors on both ends, byte-identical output** (1 in packages/renown-rnd/src/index.ts, 4 in products/darksight/src/service/public-package.ts; 0 in src/oversight/). Oversight suite 16/0 both ends. "Strictly fewer" is unmet because the fix is already on main (Finding 1).
7. Streams table: every named tip matches the clone's origin ref — writ/native-oneshot a276a6d, build/svrn3-rust 47c3ea3, feat/reckon-recursive-agent-loop 9795daf, sol/credential-anchor 6eff26a, wall/r1-ceremony-candidate bcc2585, wip/codex-2026-09-02 16f3402, merge/writ-all 07d43ab. The 21 branches `--no-merged d997f8b` are all accounted for by a row or the delete-only row. "13+ ahead of origin": the primary's `rev-list --count origin/main..main` is 16.
8. Nothing committed, pushed, merged or deleted; clone `git status` clean; primary checkout not touched (its 17 porcelain lines pre-date this gate).

## Findings

1. **amendment** — Commit 50eb2fe "merge fix/darksight-oversight-tsc" is an **empty merge**: `git diff --stat 0d43b56 50eb2fe` is empty; `git cherry 0d43b56 dcb1dd9` reports `-` (the identical 5-file patch is already on main as 19284cb). The DECISIONS/dev_status claim that the fix "merged" is vacuous, and dev_status's "the two remaining darksight tsc errors" is wrong: five errors in two files, unchanged. Amend the ledger wording; `fix/darksight-oversight-tsc` is delete-only.
2. **amendment** — `design-questions/viewer.html` (sha b954d87) is not the builder's output at the tip (rebuild sha 37a4487, deterministic across two runs). Difference: one JSON island, six `effective-since` keys n1–n6 read `2026-09-03` committed vs `2026-09-04` rebuilt. Cause: the builder's `firstCommittedDate` runs `git log --diff-filter=A` on HEAD; the producer regenerated during conflict resolution, before the merge commit existed, so n1–n6 had no adding commit and fell back to the phase date. Rebuild at the tip and amend.
3. **amendment** — The ledger's `^quoted-run` baseline (3259/14/14, "six more reds than 09-02, all pre-existing") is unreproducible in a clean tree (3248/12/10; two of the ten are the vscode first-run artifact, so eight real reds). Annotate as measured in a shared checkout or replace with the clean-clone numbers.
4. **note** — The producer's worktree holds two staged, uncommitted files (`portraits/observations/2026-09-07-1917-fable-5-1-clean-working-state.rn`, `renown-agent-logs/2026-09-07-1917-…rn`) not part of d997f8b; they should ride the amendment commit with mine.

Preamble files (validated, exit 0 each):
- `/Users/atlantic-01/dev/soverain2/.worktrees/clean-state/portraits/observations/2026-09-07-2010-fable-5-1-clean-state-gate.rn`
- `/Users/atlantic-01/dev/soverain2/.worktrees/clean-state/renown-agent-logs/2026-09-07-2010-fable-5-1-clean-state-gate.rn`
