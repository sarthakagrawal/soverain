# Gate verdict, verbatim — 2026-09-02, build/one-substrate-t22 @ 6c7628d (first submission) + census + ledger docs

Isolated Fable 5.1 merge gate, fresh clone, model policy v7. Final message as delivered to the orchestrator, byte for byte.

---

**T2.2 (`build/one-substrate-t22` @ 6c7628d on main @ e34c9af): BLOCK** — three independent block-grade findings under the brief's own rules: (1) the migration test pins a rational at the compared handle that differs from the fleet's (attention-pool fixture: principle `attentionMint` 0 / `will` 1 where the fleet's own test pins 1/4 and the fleet code yields 1/4 and 5/4); (2) three of my mutations on constraints 6, 8 and 9 survive the whole suite; (3) `DEFAULT_POLICY` inverts the a2/a3 defaults and the migration fixtures pin neither field, so the migration test depends on the wrong default (constraint 15). Everything else is right and the cure is mechanical — one resubmission.
**Census (`analysis/convergence` @ c48d9cc): APPROVED WITH AMENDMENTS** — settled clause 5 misstates the opens; the stated base commit is inexact.
**Ledger docs (`docs/ledger-t1-landed` @ 98713b6): APPROVED** — one note on two counts no file on main can source.

## Numbers

- Clone: `/private/tmp/claude-501/-Users-atlantic-01-dev-soverain2/d0cb996d-fde3-4372-95ed-bbdbe58fcdc4/scratchpad/gate-t22/gate` (fresh `git clone --no-hardlinks`, `bun install` → 19 `@soverain` links). Not removed; left on `build/one-substrate-t22`, tree clean. Worktrees `../census-wt` (analysis/convergence rebased to 5be688a for measurement only) and `../docs-wt`. Logs and probes under `scratchpad/gate-t22/*.log` and `scratchpad/probes/`.
- Baseline main @ e34c9af: `tsc -b` exit 0, vscode build exit 0, **3192 pass / 12 skip / 8 fail** (19758 expects). The 8: will-service (1), interfaces census (1), sensitivity (1), will-tide attention-pool (3), will-replay (2).
- Candidate @ 6c7628d: `git merge-base --is-ancestor main HEAD` exit 0; `tsc -b` exit 0 (zero output lines); build exit 0; **3225 / 12 / 8**, 20598 expects. Delta = +33 tests = fold-migration 13 + fold-properties 20 (18 + the two print smoke tests), no other file. The same 8 reds, name for name. Executor's claims (3225/12/8 vs 3192/12/8, 13/13, 18/18 seeded 20260902) verified.
- Two fold files alone (control): 33 pass / 0 fail.

## Migration numbers hand-checked (fleet source → fold output)

| fixture / handle | fleet, derived by hand | fold (probe) | match |
|---|---|---|---|
| evaluation-example, `b-and-w-thinking` | 10·(4/(4+1)) = 8; will 1+8·2 = 17 (evaluator.ts:140–148, :228–237) | component 8, will 17 | yes |
| backward | 10·1·½ = 5 at earlier, bare onto principle; will 11 | 5 / 11 | yes |
| depth, maxDepth 4 | 100·½·½ = 25, bare moir hop; will 51 | 25 / 51 | yes |
| depth, maxDepth 1 | skipped at depth 1 ≥ 1 → undefined; will floors at seed 1 | {} / 1 | yes |
| depth, maxDepth 2, cap 10 | printed 25, will 1+10·2 = 21 | 25 / 21 | yes |
| correction, refund removed (my probe) | component 4, will 9 (will-evaluator.test.ts:93) | 4 / 9 | yes |
| correction, full record | 4 and refund 100; 1+8−100 → floor 1 | {rnr 4, refund 100} / 1 | consistent (fleet never evaluates all four together) |
| conservation t1 → t2 | carried ½·1, fresh 2−1 = 1, will 3/2, components {ea 3/2} | 0/1/1 then ½/1/3/2 | yes |
| contact sheet | work-a substantive 1; work-liked like r³ = 1/8; two subjects | same | yes |
| attention pools | work-a 1/4, work-b 1/8 (will-attention.test.ts:83–84) | same | yes |
| **attention-pool, principle `renown-first-search`** | **attentionMint 1/4, will 5/4, fresh 1** — will-tide.test.ts:275 pins 1/4; my probe running fleet `runTide` with the fixture's sequence corrected (`scratchpad/probes/fleet-attention-truth.run.ts`) returns status complete, attentionMint 1/4, will 5/4 | **attentionMint 0, will 1** (the fold puts 1/4 and 5/4 at `work-a`) | **NO — two differing rationals at the compared handle; the test asserts the fold's own numbers under a NOT-FLEET-VERIFIED label** |
| house-ledger | fleet never tides it (NOT-FLEET-VERIFIED is fair) | 9/8 with both fields false; 5/4 with a2/a3 defaults true | n/a |

Policy for evaluation.json: the test evaluates under `SHADOW_SIGNAL_WEIGHTS` + `sourceSeed 1` (the shadow table coincides with the fixture on `realized-net-revenue = 2`, the only kind exercised). The test does **not** say so — only its describe title names the fixture; a comment naming "the fixture's policy widened by `subscription`, `rsvp`, `tool-download` at 1" is owed (verdict F15).

Float sweep: `Number(`, `parseFloat`, `toFixed`, `Math.` — zero hits across the four fold files and both tests. All nine fixtures pass `checkRecord` and `checkAboutScope` (probe).

## The six deviations

1. **Constraint 2 (rationals) — acceptable.** Verified: a raw `../../../../fleet/src/will/rational.ts` import under `packages/renown-algebra/src/fold/` fails `bunx tsc -b` with TS6059 (not under rootDir `src`), TS6307 (not in the project's file list) and TS5097 (`.ts` extension); removed, tsc clean again (the probe emitted four artefacts into `fleet/src/will/`, deleted). `renown-recall`'s raw import survives only because that package is outside the root `references`. The adapter's algorithm is the fleet's: same Euclid gcd on absolute values, denominator sign flipped onto the numerator, zero → `0/1`, denominator ≥ 1, reduced on every operation's output; `divide` throws on zero. One difference, harmless to values: fleet's `add`/`multiply` validate operands via `parseRational`, the adapter's do not (a float still fails closed — `BigInt(0.5)` throws). T3.1 owns the move.
2. **Constraint 8 (propagation) — amendment, block-grade.** The design requires the converted potential to reach the principle on this corpus: will.rn's amendment (design §2 quotes it) makes "the minted value ... plus the carried potential" one mint, and mint flows along edges; constraint 12 compares `attentionMint` at the principle handle; constraint 8 says the fixtures "must reproduce `attentionMint` exactly"; the fleet's own assertion (will-tide.test.ts:275) is 1/4 at the principle. The T4 formula in §4 is agnostic on placement (A_t may be read as the arrived amount). Cure: the executor's own named fix — converted potential enters the flow at the work as a kind-less, unweighted, uncapped component (bare over the moir hop, so 1/4 arrives here); re-pin the test to 1/4 and 5/4 at `renown-first-search`, drop the label. Attenuation of potential through a mem hop is pinned by no fixture — say so in the code.
3. **Constraint 5 (sensitivity) — acceptable.** Three of the fleet's four checks are implemented (same house; target is an outcome; corrector not earlier — evaluator.ts:80–92); the vocabulary has no sensitivity field, named in the header. Owed the day `^sensitivity` is declared.
4. **Multi-house gap — amendment now, not later.** Concrete failure on a legal record (RN210 scopes uniqueness per house): `built.shares` (T1's, keyed by bare handle) merges both houses' edges; `mint` keyed by bare handle pools two houses' `^about(w)` outcomes; `surviving` drops the second node. That is silent pooling — the property RN203 and `checkAboutScope` exist to protect. T1's A2 and design §6 make `(house, handle)` the identity now. Cheapest cure for T2.2: a precondition diagnostic refusing a record whose bare handle recurs across houses (one loop over `nodesByHouse`); the rekey, which also touches T1's `shares`, at T3.1.
5. **Two passes — acceptable, with the honest note.** Design §4 (v3) reduces the fusion claim to two laws, π₁ = tide and π₂ = memoirGiven(tide); two sequential linear passes satisfy both by construction. The T6/A6 test as written **cannot** distinguish fused from separate: `fused.ts#evaluate` *is* `foldTide` then `foldMemoir(…, tide)`, and the test compares it to the same two calls; the A6 "mutation" test compares a hard-coded array to the correct order and mutates nothing. Record the row as discharged by construction.
6. **Prints — tier masses, multipliers, Campbell floor: owed at T3.1, not here** (the plan gives the ledger print to T3.1; tier masses are derivable from the fold's per-depth accumulator, the other two need quantities the fold does not compute). **But sourceSeed is owed now** — see below.

## The two suspected defects

- **`DEFAULT_POLICY` (ledger.ts:149–150) — confirmed, amendment.** None of the nine `tide()` calls in `fold-migration.test.ts` passes `likesFeedPotential` or `potentialCarries`; the fixtures are unpinned. Mutation M8 (`likesFeedPotential: true`) reddens will-house-ledger (9/8 → 5/4: eta's like adds 1/8 potential, converted by epsilon) — the migration test passes only because of the default. a2/a3 `defaultIfUnanswered`, design v3 §8 F2/F3 and constraint 15 all say true/true for new houses with the fixtures pinned false. Effect of the correct defaults on every non-migration test: none — under both flips fold-properties stays 20/20 (no `^mem(like)` in it; no potential carried across its two-tide cases). M9 (`potentialCarries: true`) changes no migration number at all: no fixture carries potential across two tides, so a3's default is free. Cure: defaults true/true; every migration call pins both false explicitly.
- **Fourth parameter `sourceSeed` — pinned per fixture (yes), printed (no).** The four evaluator-family fixtures pass `{ sourceSeed: rational(1) }` explicitly; the five shadow-policy fixtures take ZERO; the whole `LedgerPolicy` rides in `TideRecord.policy`. But `printTide` prints only `rate`, `beta`, `maxDepth`, `potentialCarries`, `likesFeedPotential` — `sourceSeed` (which moves every will), `componentCaps` and `unitScales` are absent. Amendment: print them as pinned inputs.

## Constraints 1–15

1. Carrier = `influenceGraph(record).order` reversed: yes. `checkRecord`/`checkAboutScope` are documented as the caller's precondition but `tide()`/`evaluate()` never run them; RN213, RN214 and the A3 outcome-edge check are added nowhere (`RnInvariantCode` ends at RN212). RN213 is moot for this memoir (tree built by containment lookup, not traversal order); RN214 and the A3 check are owed. **Partial — amendment.**
2. See deviation 1. **Acceptable with the deviation named.**
3. Mint at `^about` else own handle, depth 0; `^unit(like)` → 0 under `"auto"`; only outcomes mint. **Met.**
4. Mem hop × β, depth+1, skipped at ≥ maxDepth; moir hop bare, all depths, no depth (ledger.ts:441–463); β and maxDepth pinned and printed. **Met** (M3, M11 killed).
5. **Met, sensitivity vacuous** (deviation 3).
6. Scalarization only at print/compare, cap symmetric, components uncapped, weights from policy by kind (ledger.ts:476–485). The "no-op equal to one" check is superseded on main: T1 withdrew `^signal-weight` (vocabulary/memoir.rn:24; vocabulary.test.ts:226–229) and the fold has no reader. **Met in code; untested** — M6c survives.
7. Tide identity verbatim (ledger.ts:707–750): carried r·prior, fresh = full − baseline under one policy, will = max(0, Σ), components decayed + delta, clamp once last. **Met** (M2 killed).
8. r³ per attention, likes iff field, carry iff field, conversion only at non-like strictly-positive outcomes, reset (ledger.ts:534–585). **Met in code; the refund exclusion is untested (M5 survives), and the placement fails the migration at one handle** (deviation 2).
9. Contact sheet verbatim (ledger.ts:587–627). **Met in code; "repetition never renews" untested** (M12 survives).
10. Every moir by its own w, then `(at, startByte)` gauge; roots = moirs under a mem; `about`/`limit` after ranking; members passed in; no writ import; provenance copied. **Met** (M7 killed).
11. Bracketed spelling everywhere; `^observable` on per-node will and per-work potential; `^shadow` unconditional; `^ordering` on ties. **Partial**: sourceSeed/caps/unitScales unprinted (amendment now); tier masses, multipliers, floor at T3.1.
12. Six corpus records fixed by T1 (share 0.8, `^corrects`, positive refund, o2 as a note, like without `^about`, `work-b` gone) — confirmed on main. Comparison basis right on eight fixtures; **breached on will-tide-attention-pool.rn** (deviation 2). **Not met.**
13. All rows present; T1c, T3, T4, T5, replay, cross-house and prints exercise the fold; T1 and T2 exercise `influence.ts` and the test's own matrix arithmetic, not `ledger.ts`; T6/A6 is tautological (deviation 5). **Met in form; two rows are not tests of the fold.**
14. Fold imports only `@soverain/renown-core`, `../influence.js`, `./rational.js`; no fleet/, hue-core, arc-core, products, writ-core. **Met** (constraint 2's reuse being the named exception).
15. Fields exist for both opens and β/maxDepth are printed; **but the field defaults are the inverse of the rulings and the fixtures do not pin them — not met** (defect 1).

## Mutations (each applied to the candidate, run on the two fold files, reverted with `git checkout --`; control 33/0)

| # | mutation | fate |
|---|---|---|
| M1 (plan) | share product → sum on the mem hop | **killed** (28/5: T1c ×2, backward, depth ×2) |
| M2 (plan) | r → r² for `carried` | **killed** (31/2: conservation tide 2, replay r² test) |
| M3 | attenuate the hop onto a `^moir` | **killed** (24/9) |
| M4 | drop the cap | **killed** (32/1: depth cap 21) |
| M5 | convert potential at a refund (drop `amount ≤ 0` skip) | **SURVIVED** (33/0) — constraint 8 |
| M6c | at mint, scale by the outcome's own `^signal-weight[n]` when written — verified live: a planted record moves 4 → 12 | **SURVIVED** (33/0) — constraint 6 (my first M6 read a meta child and was not live; discarded) |
| M7 | rank a moir by its mem's will | **killed** (31/2: T6/A6 mutation test, print test) |
| M8 | `likesFeedPotential` default true | **killed** (32/1: will-house-ledger) — which is the constraint-15 defect, not a fixture pin |
| M9 (informational) | `potentialCarries` default true | survived (33/0) — no migration number depends on it |
| M10 | drop the cross-house `^about` refusal | **killed** (32/1) |
| M11 | moir hop honours maxDepth | **killed** (32/1) |
| M12 | a repeated like renews the sheet | **SURVIVED** (33/0) — constraint 9 |

Three survivors on constraints 6, 8 and 9: owed tests — a refund on a work carrying attention converts nothing; a planted `^signal-weight[2]` moves no number; two likes across two tides leave the like-tier weight at r·r³ with `firstTouchedAt` unchanged.

## Protected globs and tags

Changed paths × `fleet/config/protected-surface.manifest.json` globs (computed): T2.2 = 1 hit, `packages/renown-algebra/src/index.ts` (`packages/*/src/index.ts`), both commits touching it carry `[ADR-0048]` in the subject line (9d0c5ae, 6c7628d) — admissible under the ADR-tag regime DECISIONS.rn records; the brief's own protected list: 0 hits; `fleet/src/will/**`, `fleet/test/will-*`: untouched. Red-first commit 583764b adds only the two test files (the fold did not exist). Census: 0 hits; docs: 0 hits.

## Duplication (6a)

Reuses `influence.ts`'s share arithmetic, not `fleet/src/will/rational.ts` (deviation 1). Knowing, by design: `weakestTouchWeight` (decay.ts), `CONTACT_SHEET_FLOOR`, `SUBSTANTIVE_TOUCH_WEIGHT`, `SHADOW_SIGNAL_WEIGHTS`, `componentDelta`, `turnContactSheet` (tide.ts), the accumulation loop (evaluator.ts). Unaware: `soleMeta` is defined identically in `ledger.ts` and `memoir.ts` and is `influence.ts`'s unexported `writtenSoleMeta` — three copies in one package; `nodeKey` copied from `influence.ts` (unexported); the migration test's `canonicalStringify` beside fleet's `canonicalJson`; whether `conformance/memoir/harness.ts` already loads records as `parseRecord` does — unchecked (not read).

## Census (analysis/convergence @ c48d9cc → rebased in my clone only to 5be688a on e34c9af, clean)

- `bun run renown check shared-capabilities-analysis.rn` exit 0. Files: the prompt `.md` and the `.rn`; protected hits 0. Counts verified: 51 capability records (8/14/16/8/5 by band; the 52nd match is the code-fenced template), 5 settled, 10 asks, 5 falsifiers.
- Spot-checks, 28 `path:line` citations at cd724f4 and main: 26 resolve identically at both (adr/0048 :14 :16 :20 :22 :32; will.rn :97 :217 :219 :221; plan :8 :21; DECISIONS :266 :304; README :701 :756 :806 :819; shore resolution:57, calibration:27, evidence:55, reading:244, README:8; adapters.ts:27; shore-stack-boundaries:84; w3:14). Two — `reviews/one-substrate-fold-design-verdict.rn:168` and `:206` — do not exist at the stated base cd724f4 and resolve only from d1edb6b (the commit's parent) onward; `dev_status.rn:397` matches at cd724f4/d1edb6b and has drifted on main.
- Settled clauses vs main: clauses 1–4 match DECISIONS:304/306, will.rn:217–225 (carry flagged as default), w3:14 and adr/0048. **Clause 5 does not**: it says "five questions above the L6 bar ... and whether hue-core may depend on writ at all" and then "four further records a1 to a4" — the verdict rates open-F5 sub-L6 (verdict:203) and DECISIONS' afternoon entry files exactly four L6+ opens *as* a1–a4; and it cites a1–a4 "on branch design/print-proposal" when they are on main at d1edb6b. Amendments: restate clause 5 as four L6+ opens filed as a1–a4 plus one sub-L6 layering ruling; header `base:` → d1edb6b. The dated `state:` lines ("T2.2 NOT started", "being amended live") were true at 16:11 and are stale now — not defects.

## Ledger docs (docs/ledger-t1-landed @ 98713b6, main is its ancestor)

`renown check` exit 0 on both files; DECISIONS.rn one hunk at the end (306 → 308 lines, no removals); dev_status.rn one hunk at the head (+12, no removals). Hashes c3c39e0 (13 commits on its second parent, first parent 0707dcc, on main), e34c9af, fa4dfcb, d1edb6b, 0707dcc, 6953cdb all exist. 3192/12/8 equals my own pristine baseline on e34c9af; +166 = 3192 − 3026 and "four files" are exactly the four test files the merge adds; RN201–RN212 confirmed in `influence.ts`. Note: 3026/12/8 and 20/20 are the T1 gate's numbers and no file on main carries them — the T1 gate verdict was never committed to `reviews/` (an owed file, not a defect of this entry). Protected hits 0.

## Files I did not read (or read only in part)

`packages/renown-algebra/src/influence.ts` (header list, lines 271–470, and `checkRecord` by grep only); `shared-capabilities-analysis.rn` (about 300 of 993 lines: header, §0–2, the five settled and the SETTLED-marked capability records, the ask lines, §7–8, the close); `principles/will.rn` (lines 200–240 and the cited lines only); `DECISIONS.rn` and `dev_status.rn` (the diffs and entry heads only); `adr/0048` (greps only); the plan (T2.2–T5 region only); `conformance/memoir/{harness,corpus,invariants,vocabulary}.test.ts`; `fleet/src/will/{store,contracts,canonical,house-ledger,influence-scan}.ts`; `fleet/test/will-{store,git-ledger,influence-scan,decay,service,interfaces,sensitivity}.test.ts`; `packages/renown-core`; the census's prompt `.md`; the vscode build output beyond its exit code. Read in full: all four fold files, both fold tests, the design v3, the verdict, a1–a4, w3, fleet tide/attention/evaluator/decay/rational, will-evaluator/will-tide/will-attention/will-house-ledger/will-replay tests, the nine corpus records, the fleet protected manifest.
