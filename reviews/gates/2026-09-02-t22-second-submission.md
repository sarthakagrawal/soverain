# Gate verdict, verbatim — 2026-09-02, build/one-substrate-t22 @ cd2ca80 (second submission) + docs/gate-verdicts-2026-09-02

Isolated Fable 5.1 merge gate, fresh clone, model policy v7. Final message as delivered to the orchestrator, byte for byte.

---

**T2.2 (`build/one-substrate-t22` @ cd2ca80 on main @ 66fa199): BLOCK** — one block-grade finding under the brief's own rule 5: a mutation on constraint 8 survives the whole suite (a `^mem(outcome) ^unit(like)` converting potential — the "unit is not `like`" clause has no test; the shape is `checkRecord`-clean and the design's own F5/A5 row contemplates it). Every cure-list item is verified met by its own evidence, every mutation the brief required is killed, and the cure is one test. Take the four amendments below in the same resubmission.
**Verdicts docs (`docs/gate-verdicts-2026-09-02` @ 398bfd1): APPROVED WITH AMENDMENTS** — one dangling hash in the authored README (5a18ea4); and the branch sits on 35ea5db, not 66fa199 (merge is clean).

## Numbers

- Clone: `/private/tmp/claude-501/-Users-atlantic-01-dev-soverain2/d0cb996d-fde3-4372-95ed-bbdbe58fcdc4/scratchpad/gate-t22b/gate` (fresh `git clone --no-hardlinks`, `bun install` → 19 `@soverain` links). Not removed; left on `build/one-substrate-t22`, tree clean (0 dirty after the sweep, `git diff` empty). Worktree `../docs-wt` at 398bfd1. Logs, probes and `mutate.sh` under `scratchpad/gate-t22b/`.
- Baseline main @ 66fa199: `tsc -b` exit 0 (0 lines), vscode build exit 0, **3193 pass / 12 skip / 8 fail**, 19761 expects, 3213 tests / 257 files. (The brief's 3192 was measured on e34c9af; main gained one test with the census merge — no `*.test.ts` changed between e34c9af and 66fa199, so it is a file-driven test such as prompts-immutable.)
- Candidate @ cd2ca80: `git merge-base --is-ancestor main HEAD` exit 0; `tsc -b` exit 0 (0 lines); build exit 0; **3235 / 12 / 8**, 20632 expects, 3255 tests / 259 files. Delta = **+42 tests, +2 files** = fold-migration 13 + fold-properties 29 (two fold files alone: 42/0, 871 expects); `packages/renown-algebra` alone 151/0. The 8 reds are name-for-name identical on both sides (`comm` both directions empty): will-service CSP, will-replay ×2, will-sensitivity, will-tide attention-pool ×3, will-interfaces census. No pre-existing test changed colour. Executor's 3234/3192 → 3235/3193 here, same +42.
- Eight files changed, all under `packages/renown-algebra/` (four fold sources added, `index.ts` +46, `influence.ts` +3/−3 exporting `nodeKey`, `resolveTarget`, `writtenSoleMeta`, two tests).

## Migration numbers hand-checked (fleet source → fold, all nine fixtures; fold probe `fold-nine.b.ts`, every fixture clean under all five checks)

| fixture / handle | derived by hand from the record + fleet code | fold | match |
|---|---|---|---|
| evaluation-example `b-and-w-thinking` | share 4/(4+1) = 4/5 (evaluator.ts:140–148); 10·4/5 = 8 bare onto the moir; will 1+8·2 = 17 | 8 / 17 | yes |
| backward | 10·1·½ = 5 at work-earlier (depth 1), bare onto the principle; will 11 | 5 / 11 | yes |
| depth, maxDepth 4 | 100·½·½ = 25, bare moir hop; 51 | 25 / 51 | yes |
| depth, maxDepth 1 | work-second at depth 1 ≥ 1 → dropped; {} / floors at seed 1 | {} / 1 | yes |
| depth, maxDepth 2, cap 10 | reaches at depth 2; printed 25, will 1+10·2 = 21 | 25 / 21 | yes |
| correction | theta supersedes the 10 (same house, outcome, same `^at`); {rnr 4, refund 100}; 1+8−100 → floor 1 | same | yes (fleet pins 4/9 without the refund and seed-floor with it; combined record consistent) |
| conservation t1 → t2 | 0/1/1 {ea 1}; then carried ½, fresh 2−1 = 1, will 3/2, {ea 3/2} | same | yes |
| contact sheet | work-a substantive 1; work-liked like r³ = 1/8; two subjects | same | yes |
| attention pools (asOf 12:00, theta at the boundary included, as `at > windowEnd` excludes only strictly after) | work-a 2·1/8 = 1/4, work-b 1/8 | same | yes |
| house-ledger (NOT-FLEET-VERIFIED, fairly: the fleet never tides it) | subscription 1 at the moir; zeta's 1/8 converted by epsilon; will 9/8; ursa-two 1/8 unclaimed | same | consistent; unpinned defaults give 5/4 (eta's like feeds the pool), the test pins false → 9/8 |
| **attention-pool, principle `renown-first-search`** | fleet: will-tide.test.ts:275 pins 1/4; my re-run of the fleet `runTide` over the corrected fixture in **my** clone (`fleet-attention-truth.b.ts`): status complete, freshMint 1, **attentionMint 1/4, will 5/4**, components {ea 1} | fresh 1, attn 1/4, will 5/4 at the principle; work-a also 1/4 / 5/4; potential(work-a) 0 | **yes — cured** |

Float sweep (`Number(`, `parseFloat`, `toFixed`, `Math.`) over the four fold files and both tests: zero hits (only `Number.MAX_SAFE_INTEGER` as a gauge sentinel at ledger.ts:773 and memoir.ts:70, not a conversion). Both test-side tables carry `PRE_AMENDMENT` on all 13 `tide()` calls and all 9 replay cases; `NOT-FLEET-VERIFIED` survives only on house-ledger and in the header.

## Cure list, item by item

- **BLOCK 1 — met.** `flowPotential` (ledger.ts:701–737) seeds `propagate` with the converted amount under `POTENTIAL_KIND = "__potential__"`, reads the flattened vector back with neither weight nor cap (scalarization never sees it); `propagate` is the traversal `evaluateAt` uses, so it is bare over a `^moir` hop and β-attenuated over a `^mem` hop. Test re-pinned to 1/4 and 5/4 at `renown-first-search`, label dropped, title cites will-tide.test.ts:275. The mem-hop attenuation of potential is stated as "pinned by no fixture" (ledger.ts:714–720). M20 (potential stays at the work) → killed by exactly that test.
- **BLOCK 2 — met.** Tests (a)/(b)/(c) at fold-properties.test.ts:587–654. M5 → 41/1 on (a); M6c (live: planted `^signal-weight[2]` moves root 4 → 8 under the mutant, 4 on the candidate) → 41/1 on (b); M12 → 41/1 on (c). Test (c)'s note about `l1`/`l2` lexing onto one handle is credible and the renamed handles make the second tide real (1/16, firstTouchedAt "10").
- **BLOCK 3 — met.** `DEFAULT_POLICY` true/true (ledger.ts:171–172), citing a2/a3's `defaultIfUnanswered` lines (which I read: "A for new houses" / "A"). Flipping `likesFeedPotential` → false: 42/0 and package 151/0; flipping `potentialCarries` → false: same. Nothing outside `packages/renown-algebra` imports the fold (grep: only the design doc mentions the paths), so the package run is the whole blast radius.
- **A1 — met.** `printTide` emits `^sourceSeed(n[..],d[..])`, `^componentCap(<kind>) ^value(..)` per pinned cap, `^unitScale(<unit>) ^value(..)` per resolved unit (probe header shows all three); M18/M19 killed by the print test.
- **A2 — met.** `checkHandleScope` (ledger.ts:287–306) loops `nodesByHouse` by bare handle; test at :658–683 (`["other","root"]`, `tide()` and `evaluate()` both throw); the named note leaving the rekey to T3.1 is the `^multi-house-gap` paragraph (:613–629) and the amendment header (:270–285). M13/M14 killed.
- **A3 — met.** `assertFoldable` runs `checkRecord` + `checkAboutScope` + `checkHandleScope` + `checkDuplicateTargets` (RN214) + `checkOutcomeEdges` (A3) and throws with every violation; `tide()` calls it first (:930), `evaluate()` calls `tide()`. Tests: RN214 refused, A3 refused, only-`^about`/only-`^influence` unaffected, RN203 surfaced through the gate (:685–722). M15/M16/M17 killed (M17: 4 red). `evaluateAt` ungated by design and documented (:389–402) — weighed below.
- **A4 — met.** The evaluation.json test title names the widened policy (subscription/rsvp/tool-download at 1, sourceSeed 1) and the comment above it says why.
- **A5 — met, one caveat.** Describe/test titles say "by construction"; the mutation test now asserts against `memoir()`'s real output and `expect(correctOrder).not.toEqual(["light","heavy"])`. I applied the executor's claimed mutation (M7b: drop the `-` in `rankSiblings`) → 41/1, exactly that test. Caveat: the mutation is "sort ascending by will", not the table's "run the memoir half in ascending order" — the latter cannot be applied to a two-pass design; the row is discharged by construction, as the first gate ruled, and the test is now real.
- **A6 — met.** `writtenSoleMeta`, `nodeKey`, `resolveTarget` exported from influence.ts (the only change there); `ledger.ts` and `memoir.ts` import `writtenSoleMeta as soleMeta`; no local `soleMeta`/`nodeKey` definitions remain (grep).

## Constraints 1–15

1. Carrier = `influenceGraph(record).order` reversed (`propagate`); precondition enforced by `tide()`/`evaluate()` via `assertFoldable`; RN214 and the A3 outcome-edge check present. **Met for the public fold entry points; `evaluateAt` is the exception (amendment A below).**
2. Rationals: same adapter over influence.ts's share ops as the first gate verified. **Acceptable, deviation unchanged.**
3. Mint at `^about` else own handle, depth 0, outcomes only, unit like → 0 under `"auto"`. **Met** (M3 kills 10).
4. Mem hop ×β, depth+1, dropped at ≥ maxDepth; moir hop bare, every depth. **Met** (M1, M3, M11 killed).
5. Supersession with three of four checks, sensitivity vacuous and named. **Met.**
6. Scalarization only in `evaluateAt`; weights from policy by kind; `^signal-weight` now tested inert. **Met** (M4, M6c killed).
7. Tide identity verbatim (:962–989). **Met** (M2 killed).
8. r³, likes iff field, carry iff field, conversion at qualifying outcomes, reset. **Met in code; the "unit is not `like`" clause is untested — M21 survives (BLOCK).** Note: the fold checks the raw amount, as the fleet's `claimAttentionPools` does; the constraint's "unit-scaled" is the paraphrase.
9. Contact sheet verbatim; repetition-never-renews now tested. **Met** (M12 killed).
10. Memoir ranks by own w then `(at, startByte)`; roots under a mem; members passed in; no writ import. **Met** (M7 killed).
11. Bracketed spelling; `^observable`, `^shadow`, `^ordering`; r, β, maxDepth, both fields, sourceSeed, caps, unitScales printed. **Met for what the fold computes**; tier masses/multipliers/floor remain T3.1's, as ruled.
12. Comparison basis right on all nine, attention-pool now at the principle. **Met.**
13. Every row present. **Met in form, with T5's main test vacuous (amendment B).**
14. Fold imports only `@soverain/renown-core`, `../influence.js`, `./rational.js`, sibling fold modules. **Met.**
15. Defaults true/true, fixtures pin false, flips change nothing. **Met.**

## Mutations (control 42/0; each applied, run on the two fold files, reverted; tree clean after)

| # | mutation | fate |
|---|---|---|
| M1 (plan) | share product → sum on the mem hop | killed 37/5 (T1c ×2, backward, depth ×2) |
| M2 (plan) | r → r² for carried | killed 40/2 (replay r² test, conservation t2) |
| M3 | attenuate the moir hop | killed 32/10 |
| M4 | drop the cap | killed 41/1 (depth cap 21) |
| M5 | convert potential at a refund | **killed** 41/1 (BLOCK 2a) |
| M6c | scale the mint by the record's `^signal-weight[n]` (verified live, 4 → 8) | **killed** 41/1 (BLOCK 2b) |
| M7 | rank a moir by its mem's will | killed 40/2 |
| M7b | remove the descending sign in `rankSiblings` | killed 41/1 (the T6/A6 mutation test) |
| M8 | `likesFeedPotential` default → false | no change: 42/0, package 151/0 |
| M9 | `potentialCarries` default → false | no change: 42/0, package 151/0 |
| M10 | drop the cross-house `^about` refusal | killed 41/1 |
| M11 | moir hop honours maxDepth | killed 41/1 |
| M12 | a repeated like renews the sheet | **killed** 41/1 (BLOCK 2c) |
| M13 (mine) | `checkHandleScope` never fires for two houses | killed 41/1 |
| M14 (mine) | `assertFoldable` drops `checkHandleScope` | killed 41/1 |
| M15 (mine) | `checkDuplicateTargets` never fires | killed 41/1 |
| M16 (mine) | `checkOutcomeEdges` never fires | killed 41/1 |
| M17 (mine) | `tide()` drops `assertFoldable` | killed 38/4 |
| M18 (mine) | `printTide` drops sourceSeed | killed 41/1 |
| M19 (mine) | `printTide` drops unitScales | killed 41/1 |
| M20 (mine) | converted potential does not flow | killed 41/1 (attention-pool at the principle) |
| **M21 (mine)** | drop `if (unit === "like") continue;` in `computePotential` — a `^mem(outcome) ^unit(like)` with amount 1 converts the pool | **SURVIVED 42/0** |
| M22 (informational) | gate `evaluateAt` with `assertFoldable` | 40/2: T5 main test, cross-house test |

M21's shape today (probe `pool.b.ts`): `checkRecord` CLEAN; potential(work) stays 1/8, attentionMint 0, sheet `work:like:1/8` — constraint 9's `^unit(like)` tier works and constraint 8's exclusion works, unpinned. Cure: one test asserting exactly those three numbers (the mutant converts the 1/8).

## The two things weighed

- **`evaluateAt` ungated.** Exported from ledger.ts **and re-exported at the package index** (`packages/renown-algebra/src/index.ts`, in the `export { … evaluateAt … }` list). The contract is documented (ledger.ts:389–402) and tested: the cross-house test calls it on a record `tide()` refuses and asserts the mint lands nowhere; M22 shows gating it reddens exactly that test and T5 main. It **is** a hole for the other checks: on a `checkRecord`-clean record where houses `root` and `other` both declare `^handle(shared)` and each mints onto its own (3 and 5), `tide()` throws and `evaluateAt` returns `shared` = {deployment 8}, will 8 — the silent pooling the first gate named. **Amendment A:** either drop `evaluateAt` from index.ts (keep it package-internal; `tide`/`evaluateFold` are the entry points) or split into an internal unchecked function that `tide()` calls and a gated export; also re-export `assertFoldable`, `checkHandleScope`, `checkDuplicateTargets`, `checkOutcomeEdges` and their diagnostic types from index.ts — the commit message says "exported" but only ledger.ts exports them. index.ts is guarded, so a tagged commit.
- **The four restructured tests.** T5 mutation, T6/A6 mutation, printMemoir `^ordering` (RN208-legal now via `standaloneMoir`/`shelter`) and the cross-house test (restructured for the throw) still test what the table names: heavy 3 > light 1 and the sign mutation reverses them; a/b tie at 2 and `^ordering` prints. But **T5's main test was not restructured**: its record raises RN208 twice (`work` at 20 declares onto moirs inheriting 20) and is folded only because `evaluateAt` is ungated; and with `signalWeights: {}` every will is 0, so its three assertions compare 0 to 0 (the comment "both get 4·0.5 = 2" is false — components are 2, wills 0). No mutation survives the two files because of it (T1c and the printMemoir test pin multi-target shares), so **amendment B**: rebuild it on standalone containers, permute their document order (the gauge), give `deployment` a non-zero weight, and compare components as well as wills.

## Protected globs and tags

Changed paths × manifest globs: 1 hit, `packages/renown-algebra/src/index.ts` (`packages/*/src/index.ts`), touched only by 7c567b7 and f15da56, both `[ADR-0048]`; all four commit subjects carry the tag; the brief's own list, `fleet/src/will/**`, `fleet/test/will-*`, `conformance/**`, governance paths: 0 hits. Red-first commit 4f48f93 adds only the two test files.

## Duplication (6a)

`soleMeta` and `nodeKey` now have one definition each (`writtenSoleMeta`, `nodeKey` in influence.ts); `nodeFor` is a one-line alias of `resolveTarget`. Unaware duplicates remaining: `checkAboutScope` and `primeAboutCache` repeat the same `^about` resolution loop; `influenceGraph(graph)` is rebuilt about nine times per `tide()` (four checks, `tide` itself, three `buildContext`s) and `primeAboutCache` four times, over module-level mutable caches (`aboutCache`, `refusedAbout`, `hasAbout`) — deterministic today, not re-entrant; the migration test's `canonicalStringify` beside fleet's `canonicalJson` (known). Knowing ports (`weakestTouchWeight`, floors, `SHADOW_SIGNAL_WEIGHTS`, `componentDelta`, `turnContactSheet`) unchanged.

## Docs addendum (`docs/gate-verdicts-2026-09-02` @ 398bfd1)

- The commit adds exactly five files (323 insertions, 0 deletions): `reviews/gates/README.rn` + four `.md`. `bun run renown check` on README.rn: exit 0 both in the worktree and on the extracted copy. NUL count 0 in all four (the t1-second file spells its original NUL as `\u0000`, as it says). Protected hits 0.
- **Base:** parent is 35ea5db (the docs/ledger-t1-landed merge); main is **not** its ancestor (`--is-ancestor` exit 1; main has c48d9cc, c305ab1, 66fa199 past it). `git merge-tree --write-tree main docs/…` exit 0 — clean, no conflicts; lands by merge or rebase. The brief's "one commit on main @ 66fa199" is inexact, not a branch defect.
- Counts vs git, where checkable: T1 third — 13 commits on c3c39e0's second parent, 54 files, 16,133 insertions, 0 deletions (53 A + 1 M index.ts; "54 added" is the original gate's loose word); linker-fix — 15d174e is 1 commit, `bunfig.toml | 12 +`; reckon-cli-mode — 70bdbf8 is the mode change; print-proposal — 5 commits (a47ac17…859ae40 all resolve), 8 files, 7 A + 1 M, viewer.html +69/−1; t22-first — 583764b adds only the two tests, 9d0c5ae and 6c7628d are the index.ts touchers, 7 files/2078 insertions; 3192/12/8 equals the T1-third gate's number. Unreachable in a fresh clone (rebased/retagged tips, inside verbatim records so left alone): 5a18ea4, 60a3e15, ec9de9f, c136475, 80c7327, 2b04446, c64e544, e4006ca, c8dfe03, f2d5299, 2fbe5a0, 5be688a.
- **Amendment (README.rn, authored prose):** "build/one-substrate-t1 @ 5a18ea4" resolves from no branch; cite fa4dfcb and label 5a18ea4 as the pre-retag tip — the standard the day's gates applied to dangling hashes. The rest of the index paragraph matches the four files' verdict lines.

## Files not read

`packages/renown-algebra/src/influence.ts` beyond its 6-line diff and greps; the conformance vocabulary file (not located; `checkRecord` and design §2's F5/A5 row settled the `^unit(like)` question); `fleet/src/will/{evaluator,tide,attention,decay}.ts` beyond the cited lines (attention.ts:100–160, tide.ts:118–130/178–270, evaluator.ts:130–150/185–240, decay.ts:15–25); `fleet/test/will-tide.test.ts` beyond 225–300; `will-attention.test.ts`, `will-house-ledger.test.ts`, `will-evaluator.test.ts` (numbers derived from the records and the fleet code, cross-checked against the first gate's table); design §1–3, §6–8; `adr/0048`; the plan; `DECISIONS.rn`; `dev_status.rn`; a2/a3 beyond their `defaultIfUnanswered` lines; renown-core internals beyond the `modifier` shape; `conformance/memoir/*.test.ts`; the vscode build output beyond its exit code. Read in full: all four fold files, both fold tests (and cd2ca80's diff of them), the nine records, the four saved verdicts, README.rn, design §4 and §5, the protected manifest, my predecessor's probes.
