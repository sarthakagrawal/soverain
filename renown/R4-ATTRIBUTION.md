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
| 3 | `conformance/fixtures/renown-e2e/**` — 24 files: stage-1 (18), stage-2 overlay (2), `adopt/collisions.md`, 2 placeholder judge fixtures, `DESIGN-NOTE.md` | tdd-role (opus-5) | _uncommitted — pending mechanical verification_ | see "mechanical verification owed" below | **yes** |
| 4 | r4 contract amendment 8 (§1.1, §1.2, §1.6(f), §5.1) + DECISIONS entry | orchestrator (opus-5) | `dc93cdf` | re-read the five verdicts against `edits.ts:308/351`, `tokens.ts:392`, `judge.ts:332`, `cli.ts:550` | **yes** |

_(rows appended as the wave proceeds)_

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
