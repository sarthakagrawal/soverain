# Gate verdict, verbatim — 2026-09-02, build/one-substrate-t22 @ 928af24 (third submission) + review/noir-tournoir-evaluation @ f7a9cc9

Isolated Fable 5.1 merge gate, fresh clone, model policy v7. Final message as delivered to the orchestrator, byte for byte.

---

**T2.2 (`build/one-substrate-t22` @ 928af24 on main @ b9b8c27): APPROVED** — every cure-list item is met by its own evidence in my clone; all 24 mutations (the plan's two, the second gate's fourteen required, two informational, six of mine) are killed with no survivor; the two-house `^handle(shared)` record is refused by every public entry; all nine migration fixtures reproduce the second gate's table exactly under clean preconditions; delta is exactly the candidate's own tests; the eight reds are name-for-name identical. Five small items are noted below as owed at T3.1 — none moves a number or opens the surface, so none is a condition of this merge.
**Noir docs (`review/noir-tournoir-evaluation` @ f7a9cc9): APPROVED** — every Method-6 check passes; both errata counts re-derive exactly; not on main (merge-base dddd523) but `merge-tree` is clean.

## Numbers

- Clone: `/private/tmp/claude-501/-Users-atlantic-01-dev-soverain2/d0cb996d-fde3-4372-95ed-bbdbe58fcdc4/scratchpad/gate-t22c/gate` (fresh `git clone --no-hardlinks`, `bun install` → 19 `@soverain` links). Not removed; left on `build/one-substrate-t22` @ 928af24, dirty 0 after the mutation sweep (`git diff` empty). Docs worktree `../docs-wt` @ f7a9cc9 (node_modules symlinked to the clone's), clean. Logs, probes (`fold-nine.c.ts`, `two-house.c.ts`, `t5.c.ts`, `reenter.c.ts`, `plant.c.ts`, `igcount.c.ts`, `astcount.ts`) and `mutate.c.sh` under `scratchpad/gate-t22c/`.
- Baseline main @ b9b8c27: `tsc -b` exit 0 (0 lines), vscode build exit 0, **3193 pass / 12 skip / 8 fail**, 19769 expects, 3213 tests / 257 files. Equal to the second gate's 3193 on 66fa199 — the two docs commits since (4fc7f67, b9b8c27) added no test.
- Candidate @ 928af24: `git merge-base --is-ancestor main HEAD` exit 0; six commits over main, all six subjects `[ADR-0048]`; tsc exit 0 (0 lines); build exit 0; **3240 / 12 / 8**, 20736 expects, 3260 tests / 259 files. Delta = **+47 tests, +2 files, +967 expects** = fold-migration 13 + fold-properties 34 (the two files alone: 47/0, control run); `packages/renown-algebra` alone 156/0. The 8 reds: `comm` in both directions empty (will-service CSP, will-replay ×2, will-sensitivity, will-tide attention-pool ×3, will-interfaces census). No pre-existing test changed colour; the svrn-vscode `ruling.test.ts` property the executor flagged as flaky did not redden in my run. Executor's 3239/12/8 → 3240 here, same eight reds; its 156/0 package count matches.
- Eight files changed, all under `packages/renown-algebra/`; `conformance/` untouched by the branch and unchanged on main since 66fa199, so the nine records are the second gate's bytes.

## Migration — all nine, fold probe against the second gate's table (every fixture: `checkRecord` [], `checkAboutScope` 0, `checkHandleScope` 0, `checkDuplicateTargets` 0, `checkOutcomeEdges` 0)

| fixture / handle | second gate's table | fold @ 928af24 | match |
|---|---|---|---|
| evaluation-example `b-and-w-thinking` | 8 / 17 | rnr 8, will 17, fresh 17 | yes |
| backward | 5 / 11 | 5 / 11 | yes |
| depth, maxDepth 4 | 25 / 51 | 25 / 51 | yes |
| depth, maxDepth 1 | {} / 1 | {} / 1 | yes |
| depth, maxDepth 2, cap 10 | 25 / 21 | 25 / 21 | yes |
| correction | {rnr 4, refund 100} / 1 | same | yes |
| conservation t1 → t2 | 0/1/1 {ea 1}; ½ / 1 / 3/2 {ea 3/2} | same | yes |
| contact sheet | work-a substantive 1; work-liked like 1/8; two subjects | same (firstTouched 1787133600 / 1787137200) | yes |
| attention pools | work-a 1/4, work-b 1/8 | same | yes |
| house-ledger (NOT-FLEET-VERIFIED) | subscription 1, fresh 1, attn 1/8, will 9/8; ursa-two 1/8 unclaimed; 5/4 under unpinned defaults | same; 5/4 with attn 1/4 under DEFAULT_POLICY | yes |
| attention-pool, principle `renown-first-search` | fresh 1, attn 1/4, will 5/4; work-a the same; potential(work-a) 0 | same | yes |

This re-derives the fold side against the table; I did not re-run the fleet code this pass (the second gate's `fleet-attention-truth.b.ts` run stands as the fleet side). Float sweep (`Number(`, `parseFloat`, `toFixed`, `Math.`) over the four fold files and both tests: zero hits. All 13 `tide()` calls and all 9 replay cases in the migration test spread `PRE_AMENDMENT` (23 occurrences = 1 definition + 13 + 9).

## Cure list, item by item

- **BLOCK (constraint 8, `^unit(like)`) — met.** Test (d) at fold-properties.test.ts:627–644 asserts exactly the three numbers the second gate named: potential(work) 1/8, attentionMint 0, contact sheet `work` at the like tier weight 1/8. M21 (drop `if (unit === "like") continue;`, ledger.ts:859) → **46/1, that test alone**.
- **A (`evaluateAt` off the surface) — met.** index.ts @ 928af24 has no `evaluateAt` in its export list (read; runtime probe over `Object.keys` of the package: absent — and so are `prepareFoldGraph`, `ledgerPolicyFor`, `workOf`, `FoldGraph`, which stay module-internal); `assertFoldable`, `checkHandleScope`, `checkDuplicateTargets`, `checkOutcomeEdges` and the three diagnostic types are re-exported (:104–118). index.ts touched by b2cf823, 5f2e081, 180e51a, all `[ADR-0048]`. My two-house `^handle(shared)` probe (root mints 3, other mints 5, `checkRecord` []): `tide`, `replay`, `evaluateFold` and `assertFoldable` all throw "`^handle(shared)` is declared in 2 different houses"; `checkHandleScope` reports `[shared, [other, root]]`; the ungated primitive via the module path still returns `shared = 3` (drops the 5), which is the test at :714–753's own documented probe. M22b (re-add `evaluateAt` to index.ts) → 46/1, exactly that test's `not.toContain("evaluateAt")`.
- **B (T5 rebuilt) — met.** Test at :351–393: two `standaloneMoir` containers at `^at[1]`, `work` at 20 the separate declarer; `build(["moir-a","moir-b"])` vs `build(["moir-b","moir-a"])` permutes the document order; `{ sourceSeed: ZERO }` leaves `SHADOW_SIGNAL_WEIGHTS.deployment = 1`; asserts wills equal across orders, equal to each other, equal to 2, and components `{deployment: 2}` both orders. My probe: `checkRecord` [] for both orders (the old cd2ca80 record returns `["RN208","RN208"]` and `tide()` refuses it with two violations); `tide()` on the new record folds moir-a 2, moir-b 2, work 4, both orders. Not zero-to-zero.
- **C (per-call context) — met, with one residual named.** Grep of the four fold files: no module-level `let`/`var`, no module-level `Map`/`Set`; `aboutCache`/`refusedAbout`/`hasAbout`/`primeAboutCache` survive only in comments. Reading `tide()` (:973–1049): `prepareFoldGraph` once (:984), `assertFoldableOn(fg)`, two `buildContext`s (full and baseline cutoffs), `evaluateAtOn`, `computePotential`, `flowPotential` (reusing `context`), `turnContactSheet` — all threaded from `fg`. One `^about` resolution loop: `prepareFoldGraph` (:283–297), the only `nodesByHouse.get(nodeKey(house, about))` in the file. Re-entrancy: the test at :824–931 (Proxy re-entering `tide()` on record B every 97th `sequences` read, plus strict alternation across two tides each, plus stateless standalone checks); my replica: 2893 sequence reads, **29 nested folds**, interleaved A byte-equal to A alone, every nested B equal to B alone. M23 (module-level `ABOUT`/`REFUSED` restored, `resolveWorkOf` reading them) → **46/1, the re-entrancy test alone** — the executor's claim holds and the test has teeth. **Residual:** instrumented count — `tide()` calls `influenceGraph` **twice**, not once: once in `prepareFoldGraph`, once inside T1's `checkRecord(fg.graph)` (influence.ts:600, which takes a raw graph); `evaluate()` adds a third in `memoir()` (memoir.ts:95). Down from roughly nine; performance only; closing it needs a `checkRecordOn(built)` on influence.ts and `memoir` taking the built graph — owed at T3.1, not a defect of the cure's substance.

## Constraints 1–15

1. Carrier = `built.order` reversed (`propagate` :646); `assertFoldableOn` enforces `checkRecord` + the four fold checks in `tide()`; RN214 and A3's check present. **Met** (M17 kills 5).
2. Rationals: the same adapter over influence.ts's share ops (rational.ts read in full); no float. **Acceptable, deviation unchanged.**
3. Mint at `^about` else own handle, depth 0, outcomes only, `like` unit → 0 under `"auto"` (:188, :591–611). **Met.**
4. Mem hop × β, depth+1, dropped at ≥ maxDepth; moir hop bare, all depths (:674–702). **Met** (M1, M3, M11 killed).
5. Supersession, three of four checks, sensitivity vacuous and named (:556–577). **Met.**
6. Scalarization only in `evaluateAtOn` (:722–735); weights from policy; `^signal-weight` inert. **Met** (M4, M6c killed; M6c verified live: planted `^signal-weight[2]` moves root 4 → 8 under the mutant, 4 on the candidate).
7. Tide identity verbatim (:1011–1037). **Met** (M2, M24 killed).
8. r³, likes iff field, carry iff field, conversion at non-like strictly-positive outcomes, flow, reset (:828–878). **Met and now fully tested** (M5, M20, M21 all killed).
9. Contact sheet verbatim (:880–919). **Met** (M12 killed).
10. Memoir by own w then `(at, startByte)`; roots under a mem; members passed in; no writ import. **Met** (M7 kills 2).
11. Bracketed spelling; `^observable`, `^shadow`, `^ordering`; r, β, maxDepth, both fields, sourceSeed, caps, unitScales printed (:1096–1111). **Met for what the fold computes**; tier masses/multipliers/floor remain T3.1's.
12. All nine at the right handle, attention-pool at the principle. **Met.**
13. Every row present; T5 main now real; T6/A6 by construction with a real mutation test. **Met** (one note below on the T5 mutation test).
14. Fold imports only `@soverain/renown-core`, `../influence.js`, `./rational.js`, sibling fold modules (all four headers read). **Met.**
15. Defaults true/true (:171–172), fixtures pin false, flips change nothing (M8/M9: 47/0, package 156/0). **Met.**

## Mutations (control 47/0; each applied by anchored replace, run on the two fold files, reverted; tree clean after)

| # | mutation | fate |
|---|---|---|
| M1 (plan) | share product → sum on the mem hop | killed 42/5 |
| M2 (plan) | r → r² for carried | killed 45/2 |
| M3 | attenuate the moir hop | killed 36/11 |
| M4 | drop the cap | killed 46/1 |
| M5 | convert potential at a refund | killed 46/1 (test a) |
| M6c | scale the mint by the record's `^signal-weight[n]` (live, 4 → 8) | killed 46/1 (test b) |
| M7 | rank a moir by its mem's will | killed 45/2 |
| M8 / M9 (informational) | `likesFeedPotential` / `potentialCarries` default → false | no change: 47/0, package 156/0 |
| M10 | drop the refusal in `resolveWorkOf` | killed 46/1 |
| M10b (mine) | `prepareFoldGraph` resolves `^about` by any house | killed 45/2 |
| M11 | moir hop honours maxDepth | killed 46/1 |
| M12 | a repeated like renews the sheet | killed 46/1 (test c) |
| M13 | `checkHandleScope` never fires for two houses | killed 45/2 |
| M14 | `assertFoldableOn` drops `checkHandleScopeOn` | killed 45/2 |
| M15 | `checkDuplicateTargets` never fires | killed 46/1 |
| M16 | `checkOutcomeEdges` never fires | killed 46/1 |
| M17 | `tide()` drops `assertFoldableOn` | killed 42/5 |
| M20 | converted potential does not flow | killed 46/1 (attention-pool at the principle) |
| **M21** | drop the `unit === "like"` skip — **the BLOCK** | **killed 46/1 (test d)** |
| M22b (mine, gated export) | re-add `evaluateAt` to index.ts | killed 46/1 |
| M23 (mine, context) | module-level about maps restored | killed 46/1 — the re-entrancy test alone |
| M24 (mine, context) | baseline snapshot reuses the full cutoff's `GraphContext` | killed 46/1 (conservation t2) |
| M25 (mine, context) | a `FoldGraph` cache surviving across `tide()` calls, keyed by sequence count | killed 40/7 |

No survivor. Not re-run: the second gate's M7b (sign in `rankSiblings`), M18/M19 (prints) — not on the brief's list; the executor's "share-ignoring moir hop" mutation was not reproduced in that exact form (my M3 is the attenuated form).

## Protected globs and tags

Changed paths × manifest globs (computed with `Bun.Glob`): T2.2 = 1 hit, `packages/renown-algebra/src/index.ts` (`packages/*/src/index.ts`), every commit touching it tagged; the brief's own list, `fleet/src/will/**`, `fleet/test/will-*`, `conformance/**`, governance paths: 0. Red-first commit 06d0474 adds only the two test files (750 insertions). Docs branch: 0 hits on both lists.

## Public surface — the fold block of index.ts, and what is gated

Types: `LedgerPolicy, TideCutoff, TideRecord, NodeTide, NodeEvaluation, LedgerSnapshot, ValueVector, ContactEntry, AboutScopeDiagnostic, HandleScopeDiagnostic, DuplicateTargetDiagnostic, OutcomeEdgeDiagnostic, MemoirPrint, MemoirNode, MemoirProjection, FusedResult`. Runtime: **gated fold entries** — `tide`, `replay` (= `tide`), `evaluateFold` (= `tide` then `memoir`); **the checks themselves** — `checkAboutScope`, `checkHandleScope`, `checkDuplicateTargets`, `checkOutcomeEdges`, `assertFoldable`; **fold no value** — `printTide` (takes a `TideRecord`), `memoir`/`flatten`/`relevance`/`printMemoir` (rank over a caller-supplied `TideRecord`), `ledgerOf`, `memoirOf`, `weakestTouchWeight`, `foldRational`, `foldBracketed`, `DEFAULT_POLICY`, `SHADOW_SIGNAL_WEIGHTS`, `CONTACT_SHEET_FLOOR`, `SUBSTANTIVE_TOUCH_WEIGHT`. Absent: `evaluateAt`, `prepareFoldGraph`, `ledgerPolicyFor`, `workOf`, `FoldGraph`. (`NodeEvaluation`/`LedgerSnapshot` are exported as types with no exported producer — harmless.)

## Duplication (6a)

One `^about` resolution (`prepareFoldGraph`). Unaware duplicates remaining: `checkAboutScopeOn` (:318) and `checkOutcomeEdgesOn` (:441) re-read the raw `^about` string via `soleMeta` for their messages — a duplicated rag read, not a second resolution (storing the written handle on `FoldGraph` removes it); the `(at, startByte)` gauge comparator is written twice — `memoir.ts` `gaugeKey`/`rankSiblings` (:68–84) and `ledger.ts` `windowNodes`' sort (:815–820), same `MAX_SAFE_INTEGER` sentinel; `influenceGraph` has five call sites reachable from the package (`prepareFoldGraph`, the standalone `checkHandleScope`/`checkDuplicateTargets` wrappers, `memoir()`, and T1's `checkRecord`); `nodeFor` is a one-line alias of `resolveTarget`; the migration test's `canonicalStringify` beside fleet's `canonicalJson` (known). Knowing ports unchanged.

## Owed at T3.1 (notes, not merge conditions)

1. `checkRecordOn(built)` in influence.ts and `memoir(fg, …)` so `tide()`/`evaluate()` build the graph once (today 2 / 3).
2. Store the written `^about` handle on `FoldGraph`; drop the two re-reads.
3. The T5 main test folds through the module-path `evaluateAt` and pins nothing about `checkRecord` — one `expect(checkRecord(original)).toEqual([])` would keep an RN208 record from creeping back unnoticed; the T5 *mutation* test's value-tie half is still under `signalWeights: {}` (0 = 0), though its ranking half runs under real weights via `tide()`.
4. `evaluateAt` stays exported from `fold/ledger.ts` with a comment inviting a future `arc-core` to import the ungated primitive "on purpose" — if it does, the hole moves rather than closes; the arc-core design should take `tide` or a gated variant.
5. `memoir(graph, projection, tide)` accepts any `TideRecord` with no check it came from `graph` — it computes no value, so no pooling hazard, but a mismatched tide ranks silently.

## Docs addendum (`review/noir-tournoir-evaluation` @ f7a9cc9)

- Two commits over merge-base dddd523 (317bc17 + f7a9cc9); main is **not** an ancestor (main has 4fc7f67, b9b8c27 past it — a third agent log and `portraits/composite-review/`); `git merge-tree --write-tree main f7a9cc9` exit 0, result tree d58cc68 carries all three agent logs plus the README. Seven files: 6 A + 1 M (`portraits/viewer.html` +204/−0); 1144 insertions, 0 deletions.
- `bun run renown check` exit 0 on all five `.rn` the branch adds. `bun run portraits/build-viewer.ts` in the worktree: exit 0, "2 portrait(s), 4 derived reading(s)", `viewer.html` sha256 `2b2b747c…` before and after, `git status`/`git diff` on `portraits/` empty — byte-identical. `prompts/`: exactly one `A`, nothing else; `bun test fleet/test/prompts-immutable.test.ts` 46/0 on that tree. Secret grep over `renown-agent-logs/` (token, password, bearer, secret, api-key, `sk-`, and `key` as a word): the only hit is "rag tokens" in a measurement line — no credential.
- **Errata re-derived by AST** (`renown ast --json`, occurrences joined to sequences): 244 non-virtual sequences; **55 `^idea`** (not 57), 2 `^pointer`; change rags stack 38 / prompting 10 / renown 6 / no-change 5 = **59**, with **exactly four ideas carrying two** (lines 158, 233, 387, 463 — the prompting+stack and renown+prompting pairs the errata names), none with zero; ideas at drift ≥ 0.2: **four** (three at 0.2, one at 0.3). Both discrepancies and the errata's own numbers hold.
- **Portrait vs FORMAT.rn** (74 sequences by AST): 9 `^fact`, 45 `^judgment` — all 45 carry `^confidence`; 14 quotes, all `^verbatim` and all `^quote(...)`, 0 `^recorded`; 6 ideas each with `^primitive ^consumer ^cost ^confidence`; 5 strays each with `^salience`; no fact-and-judgment overlap. The eight sequences carrying neither are the two record headers (`portrait`/`portrait-close`, as the format's own template shows) and the six `^idea` sequences — the same convention as 22 of the first portrait's 23 ideas on main, so a wording gap in FORMAT.rn's fact-or-judgment rule, not a defect of this branch. Header note: `status:` and `supersedes:` carry prose after the enum value (`DRAFT — …`, `none — …`).
- Protected hits 0. Orchestrator's own note stands: the merge waits on the author's untracked duplicates in the primary checkout (I saw them in `git status` at the start: `portraits/viewer.html` M, `lexemes/`, `plans/…`, `portraits/sarthak-2026-09-02-1752.rn`, `prompts/2026-09-02-1752-…`, `renown-agent-logs/`, `reviews/noir-and-home-evaluation.rn`).

## Files not read (or read only in part)

`packages/renown-algebra/src/influence.ts` beyond its 6-line diff, `checkRecord`'s head (:598–600) and `influenceGraph`'s signature (:400); `fleet/src/will/*` and `fleet/test/will-*` (not re-read — the fleet side of the migration basis is the second gate's, not re-run); the nine corpus records (not re-read — unchanged bytes since the second gate, verified by diff); `reviews/noir-and-home-evaluation.rn` (571 lines — counted by AST only); the second portrait beyond its header (checked by AST only); the first portrait (AST only); `portraits/viewer.html`, `portraits/build-viewer.ts`, the prompt capture `.md`; `renown-agent-logs/2026-09-02-1752-…rn` beyond its header and `README.rn` beyond ~400 chars per sequence; `fleet/test/prompts-immutable.test.ts` (run, not read); renown-core internals beyond `metaTree`/`writtenTags`/`RagTree.modifier` signatures; design §1–3, §6–8; `adr/0048`; the plan; `DECISIONS.rn`; `dev_status.rn`; a2/a3; `conformance/memoir/*.test.ts`; the vscode build output beyond its exit code; main's own agent log (not checked against the README the branch introduces). Read in full: all four fold files, index.ts, both fold tests, the third-pass diff of ledger.ts/index.ts, both prior gate verdicts, design verdict §5, the errata, FORMAT.rn, the protected manifest's globs, the second gate's `mutate.sh`.
