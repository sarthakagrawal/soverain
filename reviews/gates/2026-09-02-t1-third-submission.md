# Gate verdict, verbatim — 2026-09-02, build/one-substrate-t1 @ fa4dfcb (third submission) + design/one-substrate-fold @ 02de413

Isolated Fable 5.1 merge gate, fresh clone, model policy v7. Final message as delivered to the orchestrator, byte for byte.

---

**T1 (`build/one-substrate-t1` @ fa4dfcb, 13 commits on main @ 0707dcc): APPROVED**
**Fold (`design/one-substrate-fold` @ 02de413, 3 docs commits on fa4dfcb): APPROVED WITH AMENDMENTS** — one phrase (below).

## Baseline and candidate

Fresh clone at `/private/tmp/claude-501/-Users-atlantic-01-dev-soverain2/d0cb996d-fde3-4372-95ed-bbdbe58fcdc4/scratchpad/gate-t1c/gate` (left checked out on `build/one-substrate-t1`, clean; not removed). `bun install`: 19 `@soverain` links.

| | tsc -b | vscode build | pass | skip | fail | tests / files |
|---|---|---|---|---|---|---|
| main @ 0707dcc | 0 | ok (227 modules, server.js 0.90 MB) | 3026 | 12 | 8 | 3046 / 253 |
| T1 @ fa4dfcb | 0 | ok | 3192 | 12 | 8 | 3212 / 257 |

Delta: +166 pass, +4 files, exactly the candidate's own test files — `packages/renown-algebra/test/influence.test.ts` 61, `conformance/memoir/vocabulary.test.ts` 21, `corpus.test.ts` 54, `invariants.test.ts` 30 (61+21+54+30 = 166; 3026+166 = 3192). The 8 fails are byte-identical name-for-name on both sides (`comm` both directions empty): will-service CSP, will-interfaces census, will-sensitivity, 3× will-tide attention pool, 2× will-replay. No pre-existing test turned red. No `.skip`/`.todo`/`.only` in the new files. (The executor's "586 pass / 8 fail" was a partial run; the full number is above.)

## Retag proof (re-derived, not inherited)

- `git merge-base --is-ancestor main fa4dfcb` → 0; fold on top of T1 → 0.
- `git log main..fa4dfcb -- conformance/ packages/renown-algebra/src/index.ts | grep -v '\[ADR-0048\]'` → empty; same for every `packages/*/src/index.ts` → empty; every one of the 13 subjects ends in `[ADR-0048]` as its last token; `grep -c Co-Authored-By` over bodies = 13, and each commit's last body line is the trailer.
- Byte identity: blocked tip 5a18ea4 and retagged tip 60a3e15 (both in the source repo's reflog) have `git diff --stat` **empty** — same tree, 11 subjects paired one-for-one with only the tag appended. The amendments then went on as two commits (f2d5299 algebra side, 2fbe5a0 corpus side, rebased to a3ce100 / fa4dfcb); `git diff main...fa4dfcb` is exactly 54 added files, 16,133 insertions, 0 deletions.

## Protected globs and tags

`git diff --name-only main...fa4dfcb` against README.md, AGENTS.md, specs/normative/**, fleet/config/**, fleet/src/protected*.ts, fleet/schemas/**, bootstrap/**, subagent/hooks/**, products/*/package.json → **no hits**. 50 files under `conformance/**`, 1 guarded `packages/renown-algebra/src/index.ts` (31 added export lines, listed explicitly, no star-export); per-commit sweep: every commit touching a guarded path is tagged (13/13).

## Per-amendment evidence

- **A1** `od -c | grep -c '\\0'` on influence.ts @fa4dfcb = **0** (was 1 @5a18ea4: the RN210 key used a literal NUL separator; now `nodeKey()` with a space). Sweep of all 54 T1 files: 0 NUL bytes. Note: I could find only ONE NUL-carrying line in T1's files at the blocked tip, not "two copies"; the two other NUL-carrying files in the tree (`packages/harkness-run/src/landlock-subset.ts`, `packages/renown-index/test/export.test.ts`) are pre-existing on main and outside T1. Requirement met either way.
- **A2** Probe: twin handle in houses `other`+`h`, `h`-declarer → own twin: **CLEAN**; mirror (declarer in house `c`) → **RN203** "names a node in house `other`… `beta` is in house `c`"; second mirror (`h`-declarer, only `other`'s twin exists) → RN203. `nodesByHouse` keyed by `nodeKey(house, handle)`, `resolveTarget` own-house-first (influence.ts:313-327); unit tests at influence.test.ts:475-502.
- **A3** Probe: top-level `^mem(outcome)` with `^about`, no `^at`, no edge → **RN209**; bare handle-only node → RN209. RN209 loops `nodesByHouse.values()` (influence.ts:720). Test at influence.test.ts:507.
- **A4** chain-of-four: degree 4 / longest 3; diamond: 3 / 2; will-evaluator-depth: 4 / 3 — all `deg === lp+1` true; three exact tests at influence.test.ts:632-653; M5 (return 1) kills them (3 red).
- **A5** will-attention-pools.rn document order `work-a,work-b,theta,zeta,eta` vs derived `^at` order `work-a,work-b,zeta,eta,theta`; committed golden matches derived; it is the only record whose two orders differ. M9 (golden document order) → 1 red, exactly that golden.
- **A6** `shareFromDecimal("0.1234567")` = `{1234567, 10000000}`; `a[0.5000004],b[0.4999997]` → RN202 "sum to 10000001/10000000". Tests at influence.test.ts:201-218; M13 (round at 1e-6) → both red.
- **A7** grep for `Number(`, `parseFloat`, `toFixed`, `Math.` in corpus.test.ts, golden.ts, invariants.test.ts, harness.ts, check-record.ts → none; leakage test sums with `addShare`/`compareShare` over `shareFromDecimal`.
- **A8** Programmatic sweep: outcome nodes carrying `^about(w)` that also declare `^influence` → **0 hits** across all 14 records; `EXPECTED_ROUND_TRIP` has no `from: "epsilon"`; `regenerate-goldens.ts` wrote 14 goldens and `git diff` is **EMPTY**.
- **A9** `bun run conformance/memoir/check-record.ts conformance/memoir/adversarial/corrects-unresolved.rn` → `:4: error RN212: ^corrects(nowhere) resolves to no ^mem(outcome)`, exit 1. Five unit tests (unresolved / non-outcome / future / other house / valid-at-same-moment) at influence.test.ts:523-573; documented as the 12th bullet beside RN209–RN211 (influence.ts:82-87) and in `invariants.test.ts`'s fixture-to-code table.
- Every adversarial fixture raises its named code (13/13, via both `checkRecord` and the CLI); every corpus record is CLEAN; `bun run renown check` exit 0 on all 14 records, 13 adversarial fixtures, and `vocabulary/memoir.rn`.

## Mutations — 20 applied, 20 killed, all reverted clean (control: 166 pass / 0 fail)

M1 drop RN202 → 3 red · M2 invert RN208 → 21 · M3 influenceGraph document order → 1 · M4 float row-sum → 3 · M5 nilpotency=1 → 3 · M6 RN209 narrowed to declarers → 2 · M7 RN210 house ignored → 1 · M8 RN211 dropped → 2 · M9 golden document order → 1 · M10a share 1 reintroduced → 2 (golden + round-trip) · M10b refund −100 reintroduced → 2 · M11 RN208 dropped → 4 · M12 acyclicity dropped → 4 · M13 shareFromDecimal rounded → 2 · M14a RN212 cross-house → 1 · M14b RN212 non-outcome → 1 · M14c RN212 future target → 1 · M14d RN212 dropped → 5 · M15 resolveTarget first-occurrence-wins → 1 · M16 nodeKey ignores house → 1. No survivor. Log: `gate-t1c/mutations.log`; runner `gate-t1c/mutate.sh`.

## Round-trip hand-check (against fleet source, read directly)

`bun test conformance/memoir` → 105 pass / 0 fail. (1) `fleet/examples/will/evaluation.json`: primary (4) + one `otherInfluences` string → `attributionWeights` denominator 5, share 4/5; record writes `[0.8]` = 4/5; the same structure in `will-evaluator.test.ts` pins component 8, will 17. (2) depth chain: 100 → ×½ → ×½ = 25 at depth 2, bare hop onto the principle; `maxDepth 2`, cap 10 → component 25, will 21; record has the three unit edges and `n[100]`. (3) correction: 4 supersedes 10 → component 4, will 1+2·4 = 9; refund is the fleet's positive 100 with policy weight −1 → will = seed; record carries `n[10]`, `n[4] ^corrects(work-corrected)`, `n[100]`.

## Fold (docs, method 6)

`renown check` exit 0 (in-tree and on the extracted file); `questions-lint` exit 0, `ok: true`, 7 records checked, 0 violations; `build-viewer` reports **28 records, 5 candidate files** on both main and the fold branch (`record: design` is skipped as intended). Diff vs T1 is `design-questions/one-substrate-fold.rn` only. RN213/RN214/RN215 named for its own three checks (lines 32, 78, 176, 283, 291) and "RN209–RN212 are T1's codes" stated (291). Hashes: `cd724f4`, `e5b0e3e` resolve; `e4006ca` is cited only as "unreachable after the rebase" (labelled). Changelog v2 table lists F1–F15, one row each.

**Amendment (one phrase):** changelog v3 row "gate (1)" glosses RN209 as "(a node on either end of a declared edge with no `^at` at all)" — that is the pre-A3 meaning; T1's a3ce100 widened RN209 to ANY node with no `^at` (a top-level outcome with no edge included). Replace the parenthetical with "(any node with no `^at` at all — T1's A3 widened it from edge endpoints)". Can ride with the owed F13 DECISIONS line.

## Duplication note (gate-brief 6a)

- `fleet/src/will/influence-scan.ts` is the shipped reader of `^influence(name[0.75])` in `.rn` docs (same `parseDocument`+`writtenTags`+`metaTree` primitives) and maps the decimal to a materiality tier (≥7/10 primary…); T1's `influenceGraph` is a second reader of the same rag that takes the decimal as an exact share. Differs with reason (record model, resolved shares — the fold's §2 says so), but T1 nowhere cites `influence-scan.ts`: **differs unaware**; the same token now means "materiality→tier" to one reader and "share 3/4" to the other.
- `fleet/src/will/rational.ts`: T1 reuses the shape and re-implements 7 ops, citing the layering lint (influence.ts ^rational-shape); fold §4 already asks T2.2 to collapse them. Differs with reason.
- `conformance/renown-algebra/oracle.ts` hermetic-`SOVERAIN_HOME` indexing: `harness.ts` follows and cites it. Reuses.
- Fleet `valueEvent`/`influenceEvent`/`attentionEvent` builders are file-local and export nothing; T1 hand-transcribes and says why. Differs with reason.
- `golden.ts` and `influence.ts` both carry `scopedSoleMeta`/`scopedScalar`: deliberate (goldens must not depend on the algebra), cross-checked by a test. Duplicates with reason.
- `fleet/src/biographer.ts` writes bare `^mem` and `^moir ^confidence[..]` into `portraits/derived/memoir-*.rn` (38 occurrences) — same rag names, different shape (no kind, `^handle`, `^house`, `^at`); RN206 would reject every one if `checkRecord` ever ran there. Not mentioned by T1's vocabulary (its T4.2 deferral covers `^memory`/`^narrative`, not this). **Duplicates unaware** — a naming collision to record, not a defect today.

## Notes, non-blocking

- RN211 resolves `^about` by bare handle (`built.nodes.has`), not house-scoped like RN203/RN212; a `^about` naming only another house's node passes. Meets its own doc; worth a check in T2.2 alongside the fold's `^about` work rule.
- `influence.test.ts:405` describe title still says "on either end of a declared edge" (cosmetic).

## Files not read

The 14 golden JSON files (verified by byte-identical regeneration instead); `adversarial/renown-registry.json` (verified byte-identical to the records one, which I read); `packages/renown-algebra/src/index.ts` beyond its diff; `reviews/one-substrate-fold-design-verdict.rn` (grepped F1–F15 only); `fleet/src/will/evaluator.ts` beyond `attributionWeights`; `fleet/test/will-tide.test.ts`, `will-attention.test.ts`, `will-house-ledger.test.ts` (their five round-trip rows were not hand-checked — only evaluator.test.ts and evaluation.json were); `influence-scan.ts` past line 80 except greps; `fleet/src/questions-lint.ts`, `design-questions/build-viewer.ts` bodies; the rebase-range changes to DECISIONS.rn/dev_status.rn/plans (main's, not T1's).

Scratch artifacts: `gate-t1c/{baseline-main.log, candidate-t1.log, baseline-fails.txt, candidate-fails.txt, mutations.log, mutate.sh, probes.ts, fold-v3.rn, questions-lint-fold.txt}`.
