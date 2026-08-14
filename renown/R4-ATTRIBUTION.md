# R4 attribution ledger

Wave R4 runs under a recorded deviation (DECISIONS 2026-08-14, "R4 execution shape"):
the **tdd author path runs the tdd-developer role on Opus 5**, not Fable. The final
merge-gate review stays Fable, unconditionally.

Git records no model. This file is therefore the wave's only durable attribution
record, and it exists for one purpose: **so the Fable gate can re-derive rather than
trust.** Every row names the command that regenerates or re-proves the artifact from
committed state. A row with `independent-check-owed: yes` is one the gate must not
accept on the orchestrator's or the Opus author's word.

Conventions:

- **Role/model** — `orchestrator (opus-5)` = this session, md/json + harness commands +
  verification only; `tdd-role (opus-5)` = the tdd-developer agent under the recorded
  deviation; `executor (sonnet-5)` = a dispatched subagent; `gate (fable)` = the final
  merge-gate reviewer.
- Every commit authored by the orchestrator carries the body trailer
  `Author-role: orchestrator (opus-5)`; every commit authored via the tdd role carries
  `Author-role: tdd-role (opus-5)`. `git log --grep='Author-role:'` partitions the wave.
- Appended at every boundary (author path complete, each dispatch merge, gate, close) —
  never rewritten.

## Baseline at R4 entry (orchestrator-verified 2026-08-14, this session)

| Check | Result | Re-derivation |
|---|---|---|
| Full tree | 1204 pass / 0 fail, 97 files | `bun test` |
| Composite build | exit 0 | `bunx tsc -b --force` |
| HEAD | `2392601` (ADR-0011 accepted, r4-interfaces committed, §2.7 folded) | `git log --oneline -1` |
| Seven delegation links | present | `ls -l packages/renown-index/node_modules/@soverain/` |
| R4 execution artifacts | none exist | `ls conformance/renown-e2e conformance/fixtures/renown-e2e renown/docs` |

## Ledger

| # | Artifact | Role/model | Commit | Re-derivation / proof command | independent-check-owed |
|---|---|---|---|---|---|
| 1 | `DECISIONS.md` R4 execution-shape entry | orchestrator (opus-5) | `fa3ebe9` | read; cross-check against this file's header | no |
| 2 | `renown/R4-ATTRIBUTION.md` (this file) | orchestrator (opus-5) | `fa3ebe9` | — | no |
| 3 | `conformance/fixtures/renown-e2e/**` — 25 files: stage-1 (18), stage-2 overlay (2), `adopt/collisions.md`, 2 keyed judge fixtures, `binds-contexts.json`, `DESIGN-NOTE.md` | tdd-role (opus-5) for the bytes; orchestrator (opus-5) for keying + verification | `b4687c1` | replay the "verified against a live corpus" table below | **yes** |
| 4 | r4 contract amendment 8 (§1.1, §1.2, §1.6(f), §5.1) + DECISIONS entry | orchestrator (opus-5) | `dc93cdf` | re-read the five verdicts against `edits.ts:308/351`, `tokens.ts:392`, `judge.ts:332`, `cli.ts:550` | **yes** |
| 5 | r4 contract amendment 9 (§1.4.1 three-spelling normalization; §1.3 argv corrections) + DECISIONS entry | orchestrator (opus-5) | `1194545` | re-run `ast` from two cwd depths and diff `document.path` | **yes** |
| 6 | `conformance/fixtures/renown-e2e/judge/binds-contexts.json` | orchestrator (opus-5) | `b4687c1` | re-derive the key via the RI006 loop; must stay `9ccbec1b16f4b1ef` | **yes** |

## Verified against a live corpus (orchestrator, pre-dispatch)

Staged by hand — stage-1 `d885585`, stage-2 **`309444a`** (the gate re-derived this
deterministically across two independent code paths; the earlier entry said
`94765c5`, which does **not** re-derive. **This is not a regression:** the stage-2
overlay bytes are unchanged, the frozen artifacts embed no commit SHAs at all, and
every measured value below reproduces. The staging SHA is an artifact of when the
hand-stage ran, not a pinned surface — corrected so a reviewer is not sent after a
value that cannot be reproduced), committer
`RENOWN E2E <e2e@soverain.invalid>`, epoch-fixed dates — and driven through the
frozen router. Every row is measured. The gate re-derives these from a fresh
stage; a divergence is a real regression, not a fixture quirk.

| Step | Measured |
|---|---|
| 01 index (root **positional**) | exit 0 · scanned 17 · parsed 17 · skipped 0 · **failed 0** |
| 12 audit-preflight | exit 1 · `receipts null` · `informedUseRate null` · pinned note · `rawUses 16` · `judged 1` · **`frozenHandleViolations 1`** · findings `[missing-drift, frozen-handle-use]` |
| 13 judge-drift | exit 0 · `accepted true` · `written true` (fixture `3b8405372ff38dc1`) |
| 14 reindex | exit 0 · `parsed 1` · `skipped 16` · `missing-drift` cleared |
| 22-equivalent (catalog order) | **`stale-lock` warning present only post-judge** (amendment 8 D5) · `frozenHandleViolations 1` at both audits |
| 20 near-atoms | exit 1 · `epsilon 0.4` · **exactly one** pair `{warehouse-intake, warehouse_intake}` @ **0.1875** · no noise pairs |
| 15 calibrate (**`--root` required**) | exit 1 · declared 3 / resolved 2 / unresolved 1 · samples 3 · bins 0.3/0.6/0.8 · all `belowFloor` · `doctrineLint.missing 1` |
| 21 expand | exit 0 · **exactly one** expansion @ 0.8 (`e_pilot-boat`, `0.85`) · control `0.35` excluded, appears only @ 0.3 |
| 11 entities report | exit 0 · `bindingBasis "git"` |
| 03/04 code host | exit 0 · `renown-ast/1` `profile "ts-js"` on the bare `.ts` · `renown-compile/1` |
| 06 export | exit 0 · documents 17 · sequences 54 · occurrences 119 · fullPairs 48 |

**Discharged from the owed list:** the binds occurrence id (`judged 1` proves it —
a wrong id leaves `judged 0`), both judge keys (byte-matched first try), the
near-atom distances, the calibration partition, the expand thresholds, the `.ts`
profile resolution, and `frozenHandleViolations = 1`.

**Still owed at the gate (cannot be measured pre-dispatch):** the informed-use
**numerator** and `channels {lsp:1, mcp:3}` need the two stdio servers driven
through `harness.ts`, which is task #1's deliverable. The **denominator 16 is
verified**, so §1.6(b)'s `0 < rate < 1` currently rests on a verified denominator
plus a designed strict-subset numerator. **The gate must prove the numerator
against the live drive** — this is the single most load-bearing unverified number
in the wave, and it is the one the published claim depends on.

| 7 | `conformance/renown-e2e/{demo-corpus,doc-claims,final-sweep}.test.ts` (36 tests) + `specs/requests/r4/task-{1,2,3}.json` | tdd-role (opus-5) | `6b1d303` | `bun test <suite>` — counts must read 14 / 13 / 9; `test_content` must byte-match each suite | **yes** |
| 8 | amendments 10, 11, 12 (contract + suite halves) | orchestrator (opus-5) for contract; tdd-role (opus-5) for suite edits | `6b1d303`, `a84b5aa`, `50b2d81`, `d4469b4` | re-adjudicate D6–D9 and the §3.3(a) inconsistency against source | **yes** |
| 9 | `conformance/renown-e2e/harness.ts` + `conformance/fixtures/renown-e2e/demo-corpus-expected.json` | executor (sonnet-5) | `07354cb` (merge `29828e4`) | `bun test conformance/renown-e2e/demo-corpus.test.ts` → 14/14 | no |
| 10 | `renown/docs/guide.md`, `renown/docs/misconceptions.md`, `conformance/renown-e2e/doc-claims.ts` | executor (sonnet-5) | `34f8501`, `00b3c0d` (merge `f0bf88b`) | `bun test conformance/renown-e2e/doc-claims.test.ts` → 13/13 | no |
| 11 | `checkpoints/renown-demo.sh`, `conformance/node-smoke-r4.mjs`, `renown/docs/identity-audit.json` | executor (sonnet-5), **extracted from a pre-commit death by** orchestrator (opus-5) | `8f73dc2` | `node conformance/node-smoke-r4.mjs`; `bash checkpoints/renown-demo.sh` → `RENOWN CHECK-IN: PASS` | **gate-verified: contract-conformant, not merely present** |
| 12 | `renown/HANDOFF.md` | orchestrator (opus-5) | `8f73dc2` | — | no |
| 13 | amendment 13 (divergence set + two demo pins) | tdd-role (opus-5) | `61ce328` | `bun test conformance/renown/roundtrip-corpus.test.ts`; `bash checkpoints/{m2,r1}-demo.sh` | no — gate confirmed no fifth site |
| 14 | amendment 14 (gate blocker B1 + A1/A2) | tdd-role (opus-5) | _pending_ | `bun test conformance/renown-e2e/doc-claims.test.ts` → 13/13 | **yes** |

_(rows appended as the wave proceeds)_

## Execution record — six dispatches, five stop-or-death events

Every R4 dispatch ended early. None was a capability failure; the executors'
work was correct each time it existed. The wave was carried by the recovery
ritual, and the gate should read the dispatch log with that in mind.

| Dispatch | Outcome | Recovery |
|---|---|---|
| task-1 | stopped after subtask 1 | branch-ahead verified, merged `29828e4`; 2 failures were **suite** defects (one the orchestrator's contaminated measurement) → amendment 11, no re-dispatch |
| task-2 | stopped after subtask 1 | merged `f0bf88b`; re-dispatched subtask 2 with the threshold raised to the **full suite** (its declared 6 was already satisfied by 7 passing tests) |
| task-2-sub2 | **completed cleanly**, 13/13 | — |
| task-3 | pre-commit death, 0 attempts | subtask 1 verified a genuine no-op; its finding (**the worktree ships with no `node_modules`**) carried into the re-dispatch |
| task-3-sub2 | pre-commit death, all 3 deliverables written | extracted by hand, verified, committed as a recovery |

**Threshold weakness, three variants, for the harness chore queue.** `passing >=
number_of_tests` cannot gate a shared suite: (a) it admitted 2 failing tests in
subtask 1's own scope at task-1 because later-subtask passes inflated the count;
(b) a subtask-2 re-dispatch inherits a **pre-satisfied** threshold; (c) task-3's
subtask 2 has deliverables that are gate-executed, not bun-test-executed
(§5.2.3), so the test gate cannot see them at all. Each was mitigated by hand
this wave; none is fixed in the harness.

## Mechanical verification owed on row 3 (orchestrator; the tdd role has no shell)

The author pass flagged every derived value rather than guessing it. Blocking
items, all to be discharged against a hand-staged corpus before the fixtures are
committed `[ADR-0011]`:

1. **Both judge-fixture cache keys** — filenames are `sha256(canonicalJson(request))[0:16]`
   and the stored `request` must canonically byte-match what the tool builds
   ([judge.ts:84](packages/renown-identity/src/judge.ts:84),
   [judge.ts:123](packages/renown-identity/src/judge.ts:123)). Files currently sit at
   placeholder names `judge/PENDING-KEY-*.json`. Loop: run the judge step → read the
   expected key out of the RI006 message → rename → re-run until the stored request
   matches. **Contract-implicit dependency, recorded:** §5.1 pre-commits these before
   dispatch #1, but keying needs a staged corpus and staging is `harness.ts` —
   task #1's deliverable. Resolution: hand-stage with `cp` + `git init/commit`
   (the R2 precedent landed its judge fixtures the same way, one commit `6919cd6`).
2. `judge/binds-contexts.json` (added to §5.1 by amendment 8, D4) — **not yet written**;
   its content depends on the verified occurrence id below.
3. The binds occurrence id `docs/harbor-notes.md#b19-34` (byte arithmetic in the
   design note §4; cross-validated against the passing `field-log.md#b122-133` precedent).
4. `informedUseRate = 3/16 = 0.1875` — denominator 16 level-0 declared-handle
   occurrences, numerator 3 (2 MCP gate serves + 1 LSP acceptance; the proactive
   `definition` receipt has `document: null` and informs nothing). Strict subset both
   ends, so §1.6(b)'s `0 < rate < 1` holds by construction, not by luck.
5. `channels = {lsp:1, mcp:3}`, `receipts.files = 2`, `records = 4`;
   `frozenHandleViolations = 1` at BOTH audits (the D1 amendment exists to protect this);
   `rawUses` 16→13; `missing-drift` 1→0.
6. Near-atom distances: planted pair ≈ 0.1875, control ≈ 1.0. Three further pairs sit
   near the 0.4 threshold (`{def-v1,def-v2}` ≈ 0.333 **will** fire; `{active,effective}`
   ≈ 0.456 and `{split,split-into}` ≈ 0.434 sit just outside) — measure, then record the
   actual pair set rather than tuning the corpus to a guess.
7. Calibration bin partition (declared 3, resolved 2, unresolved 1, three non-empty bins,
   all `belowFloor`, `doctrineLint.missing` 1); the `0.85`/`0.35` expand threshold
   behaviour; `.ts` profile resolution + the G12 identity map.

## What the gate must re-prove, not accept

Standing list; extended as the wave proceeds. These are the items where the usual
independent author is absent under this wave's deviation:

1. **The §1.1 corpus satisfies its nine content requirements** — not merely that the
   suites pass, but that each requirement is conformance-visible in the fixture bytes
   (the clarify chain, the narrow edit with no drift subtree, the frozen split, the
   `same-as[p]` pair with its excluded lower-`p` control, the ≥8 level-0 occurrences,
   the single quarantine vector, the planted near-pair plus controls).
2. **`0 < informedUseRate < 1` is structural, not incidental** — the drive informs a
   strict subset of occurrences by construction (r4 §1.1 rate-bounds row, §1.6(b)).
3. **The §1.6(f) audit delta is exactly the four pinned changes** and nothing else.
4. **`number_of_tests` equals each suite's mechanically parsed total** — the orchestrator
   ran these counts (the tdd role has no shell); the gate re-runs them.
5. **Judge-fixture keys were derived by running the tool**, not hand-written, and re-key
   cleanly against the committed corpus bytes.
6. **The audit publication's three honesty laws** (provenance closure, null-with-reason,
   reproducibility) hold against a fresh regeneration — r4 §3.2/§3.3. This is the
   artifact the whole deviation is mitigated for; accept nothing here on assertion.
7. **The r4 §2.1.12 envelope table is complete** against the m2/r1/r2/r3/r4 freeze lists.
   Raised at R4 entry as a contract hole: the §2.5.1 coverage bijection binds claim
   markers and the §13 appendix table only, so a missing envelope row drifts silently.
   If the author path added `C-CLI-4` (table ≡ freeze-list schema strings), verify it;
   if it did not, the gap is live and belongs in the gate ledger.
