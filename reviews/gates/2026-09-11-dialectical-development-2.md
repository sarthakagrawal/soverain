Verdict: APPROVE-WITH-FINDINGS

{<record: gate
schema: soverain/merge-gate@1
subject: the dialectical-development program (ADR-0050) after the first gate's return — the B-1/B-2 repairs, the A-1/A-3/A-5 records, the x60 and x22 landings, the round-nine track merge, and the A-2 census ruling applied
branch: build/dialectical-development toward main
commit: e3a62d7f50d532bfbe9c8b5080721b027a96109f (34 commits over 8b883b1, 53 files, +3024 −67; 1306 commits over main 4148c63, 315 first-parent, 81 merges; merge-base 4148c63, so a fast-forward; `git merge-tree --write-tree main HEAD` returns one tree oid 411724a and exit 0; 1307 files, 139159 insertions, 2 deletions — both in conformance/renown/roundtrip-and-guarantees.ts, the A-2 texts 5 and 6 a fresh scope ruled)
reviewer: isolated Fable 5.1 gate, second, fresh single-branch clone
verdict: APPROVE-WITH-FINDINGS
blocking: 0
non-blocking: 12 (5 amend, 7 note)
tests: `bun install --frozen-lockfile` exit 0 | `bun test --cwd packages/dialectic-core` 120 pass 2 skip 0 fail, 122 across 17 files, with ZERO dd/* refs in the clone (`git for-each-ref 'refs/heads/dd/*' | wc -l` → 0); the two skips are the live-ref probes and the file prints why | `bunx tsc -b packages/dialectic-core` exit 0 | `bun test conformance/renown/roundtrip-corpus.test.ts` 8 pass 0 fail | root `bun test` 3633 pass 14 skip 12 fail, then 3633/14/11 on a second run (conformance/renown-e2e/vscode-doc-claims flaked); the same seven main-class files at 4148c63 in a detached worktree of the clone: 10 fail — branch-attributable is exactly the two frozen staged copies, x12 (inherited from 8b883b1) and x3 (NEW since 8b883b1) | landed `dialectic experiment X1 --root . --in-flight orch-buterin-10`: A 45/103, B 54/110, p 0.492279, SURVIVES — against the record's A 102/103, B 107/109
^gate ^verdict>}

## Blocking

None.

## Amend

**A-1. The merge card's step 1 aborts as written, and the first gate's collision check could not see why.** His primary checkout holds an untracked copy of `prompts/2026-09-08-1532-dialectical-development-loyal-opposition-five-souls.md`, a file the branch ADDS; `cmp` against `git show HEAD:prompts/…` → identical, 7975 bytes both. `git merge --ff-only` refuses an untracked file at an added path even when byte-identical — proved in a scratch repository (`error: The following untracked working tree files would be overwritten by merge: new.md … Aborting`, exit 1), and it is what the root's own self-fault record saw ("Updating 4148c63..f67f0a1 … ABORTED"). The first verdict's step-3 check printed 8 lines here, 7 of them tracked files the branch merely modifies (DECISIONS.rn, approvals/items.rn, bun.lock, roundtrip-and-guarantees.ts, dev_status.rn, subagent/hooks/pre-commit, tsconfig.json) because it lacked `--diff-filter=A`; filtered, it prints exactly the prompt. `git --no-optional-locks -C <his> status --porcelain` intersected with `git diff --name-only main HEAD`: that one path is the whole intersection, and no tracked file he has modified is touched by the branch. Repair: the instruction below — filtered check, cmp, move the duplicate aside, re-check, then ff-only.

**A-2. The card's step 4 deletes twelve branches whose files exist nowhere else — 401 of them.** Read-only over his 81 dd/* refs (`git -C <his> ls-tree -r --name-only <ref>` per ref, minus HEAD's tree, minus every KEEP ref's tree): 186 standing files (portraits/observations/ and renown-agent-logs/ of about ninety-three luna, sol and system-run agents), 94 review records — the fresh-scope approvals behind eight landings in packages/dialectic-core (x5, x37, x44, x4-run-records, x15) and the return records of x29, x6, x7 and x10 — and 121 staged engineering files, spread over dd/eng-x4-run-records-in-corpus (65), x10-quote-attestation (51), x10…-r7-review-2 (47), x4-empty-subtree-grant (44), x7-decisional-soul (40), x29-lint-subject (40), x6-answer-matching (39), x15-gate-rate (39), x44-citation-universe (33), x5-chain-depth (32), x10…-r7-review (29), x37-only-reachable (18). Both landed readers list local branches only — `packages/dialectic-core/src/readings.ts:271` (`git branch --format=%(refname:short)`) and `gate-rate.ts:466` (`refs/heads/dd/eng-*`) — so after step 4 his own X1 reading falls to what I read here and the FALSIFIED X15 reading that landed gate-rate.ts becomes unreproducible anywhere. His directive: the chain must be inspectable "at whatever depth and level they need to"; his standing order: every agent adds to the biography. Repair: before any `branch -D`, either a records-only landing of those files onto main (the root's act) or `git -C <his> tag archive/dd/<name> dd/<name>` for each of the twelve (the repository's own `refs/tags/archive/*` convention — noting the readers do not read tags); and add `dd/eng-x63-staged-test-discovery`, opened by orch-buterin-10 after the card was written, to the KEEP list.

**A-3. The landed X1 reader's reading depends on the refs in hand and says nothing about it.** `dialectic experiment X1 --root . --in-flight orch-buterin-10` in this clone: `A 45/103, B 54/110; p 0.492279; duplicate rows dropped 6; SURVIVES` — the root's reading at b06d4b6 was `A 102/102, B 107/109`. Neither the text line nor the JSON carries the refs searched or their count (`X1Reading` at readings.ts:286 has no such field), so the 114 MISS rows here are indistinguishable from real non-compliance; ADR-0050's second amendment already states the dependence for the trace check ("two clones answer differently"). Also: the root's note named orch-buterin-10 as the sole in-flight agent, but this gate is itself a unit (rendered prompt at e3a62d7, ledger row at 6c484e8) and scores MISS unless passed; with `--in-flight orch-buterin-10,gate-dialectical-development-2`: B 54/109, p 0.411558, SURVIVES. The decision is unmoved either way. Repair: print and emit the refs searched and their count on every reading — X61's registered "published ref count" is the home, two lines otherwise; a reading taken by an agent that is a unit of the experiment passes itself in-flight.

**A-4. A new frozen-staged-copy failure since 8b883b1.** `dialectic/engineering/x3-scope-render/packages/dialectic-core/test/scope-render.test.ts` reads 7 pass 0 fail in a worktree at 8b883b1 and fails at HEAD (`patch does not apply` at cli.ts:31 — the x60 and x22 landings moved the import lines its frozen patch anchors on). Same class as the X12 copy DECISIONS.rn:362 predicts; X63 is registered with its null fallen and ranked first for orch-buterin-10. Repair: X63's rename lands; until then the DECISIONS "two suite facts" sequence names both copies.

**A-5. The first gate's A-3 is one-third closed.** X2's erratum is filed in dialectic/orchestration/root/evidence/t5-x2-reread.rn (appended record, names ad5dcf7 at 16:06:07 as the registration instant) — honest, because X2-law-without-checker.rn:22 carries a 48-unit pre-law sequence and the hook (X13) checks the whole staged file; the root neither edited history nor bypassed the hook, and the record says so. X15's (`X15-gate-approves-by-round.rn:8` still reads 06:10Z against commit 05:18:19Z) and X29's (`:7` 10:00Z against 09:16Z) are still owed — no erratum in dialectic/experiments/results/X15.rn or X29.rn — dispatched to orch-buterin-10 on the track.

## Notes

**N-1.** The x60 and x22 approvals are not in the tree (no dialectic/review/x60-x1-reader-identity/, no …/x22-unpriced-heading/; dialectic/review holds x12, x13, x3, x32 only). Their commits ARE in this clone's object store — `git cat-file -t` says commit for 2d037df, 058d042, 1edf981, 58cca4c, 54e09d0, fc0fc49 — but only because a local-path clone copies every pack: `git for-each-ref --contains` is empty for both and `fsck --unreachable --no-reflogs` counts 818 unreachable commits. A network single-branch clone would show the registry's prose and nothing else. Read from the store: sol-review-2 → `verdict: approve`, blocking 0, `reviewed-tip: 058d042…` (ancestor of 2d037df, yes); x22 sol-review.rn → `verdict: approve`, 0/0/2, `reviewed-tip: 58cca4c…` (ancestor of 1edf981, yes). This is the pattern the first gate accepted for x5/x37/x44/x4rr/x15; acceptable when the registry names path, commit, reviewer and tip as it does here — and A-2 is what keeps it recoverable.

**N-2.** `gate-rate.test.ts:71` and `x32-judge-variance.test.ts:17` create scratch directories inside the tracked tree (`dialectic/engineering/x15-gate-rate/scratch`, `…/x32-judge-variance/scratch`), not gitignored (`git check-ignore` exit 1); empty after cleanup so `git status` stays clean, but a run that dies mid-test leaves untracked directories.

**N-3.** Unit accounting for A-4 of the first gate: 233 `record: assignment` sequences, 228 distinct ids (5 ids duplicated: orch-gandhi-2..5, rag-loyal-opposition-synthesis-2; the verb drops 6 rows because eng-x7-decisional-soul-luna appears at lines 582 and 785), 13 `assignment-void` records, orch-buterin-10 not-a-unit (its render is on the track) → 214 units by the ledger's rule; the verb carries 213 — the fused `eng-x12-packet-title-sol-2` row (lines 780–789, named by the assignment-repair record at 1042) still dropped without a word. The root's X67 disposition is right: a landed reader is not the root's to patch by hand, and one unit cannot move p across 0.15.

**N-4.** DECISIONS' addendum corrects 103→102 at 1ded0fe; HEAD stands at 120 pass + 2 skip after the two landings, and the registry's root-landing record carries "120 pass, 2 skip … at b06d4b6", so the number is sourced to its commit.

**N-5.** The a2 approver's one declared excursion (applying the six texts in its own worktree for the TEST step, restored before commit) lies outside its write grant (`dialectic/approval/*`, the two standing dirs) under advisory enforcement; declared in both the approval and the root ledger, and the landed bytes match the sidecar.

**N-6.** Reader (the first gate's N-4): `git diff --stat 8b883b1..HEAD -- rags/ souls/` is empty; rags/hegelian-dialectic.rn still opens with its `record: corpus` block and souls/buterin/SOUL.rn with its unattributed paragraph. Nothing changed for a zero-context reader.

**N-7.** The receipts refreshed before this gate read 29 approval rows, 22 passing every check; the seven failing are the first gate's N-3 class (three unpinned early approvals with attestations beside, their three attestation files, and the corpus reject's on-branch check) — none an approval defect.

## What is right, re-derived

- **B-1 CLOSED.** `packages/dialectic-core/test/gate-rate.test.ts:121-134` builds two X15 rows and three X99 rows inside the fixture repository through `commitFixture()`, with the registrations beside them so `canonical-id: X15/experiments` resolves; `:242-266` and `:324-339` assert what the live tests asserted — row count, removed rows all X15 and one under `dialectic/review/x15-gate-rate/`, `causal-self-measurement` ignores equal to removed, the excluded table equal to a recomputation, and the CLI flag's JSON equal to the reader's. The live pair sits at `:268` and `:341` under `test.skipIf(!LIVE_REFS)`, `LIVE_REFS = process.env["DIALECTIC_LIVE_REFS"] === "1"` at `:138`, console.info at `:139` naming the variable (it printed in every run). No package test reads a ref outside the clone: `repositoryRoot()` feeds only in-tree paths (`runtime()`, x32's scratch and src copy); readings-identity, readings-refs and headings build their own repositories under the system tmpdir; headings reads the two frozen build corpora from the tree (arms 83 against 377 reproduced in-suite).
- **B-2 CLOSED.** The four lexeme cards lost `#!renown/1.1` (`git diff 8b883b1..HEAD` shows `-1` each; `renown check` exit 0 on all four before and after); the two aborted-approval stubs gained a `record: aborted-approval` body naming the abort, the replacement id and why the body exists. `bun test conformance/renown/roundtrip-corpus.test.ts` → 8 pass 0 fail: G10 tracked-prose, the strip fixpoint and the census all green — better than the first gate's acceptance (which allowed main's census failure to stand).
- **A-1 CLOSED** — `packages/dialectic-core/package.json` `"typecheck": "tsc -b"`; `bunx tsc -b packages/dialectic-core` exit 0 in the fresh clone.
- **A-2 CLOSED, byte for byte.** `dialectic/approval/process-a2-prose-census/texts-as-approved.txt` hashes to `662db6279313ffd4b2c62d5e308dcc9c98b315b49876816d8a8281f69b451893`, the value approval.rn:20 carries; a scratch program parsing that file's OLD/NEW/INSERT blocks and applying them to `git show 8b883b1:<file>` reproduces HEAD's `dialectic/prompts/role-common.md` (4667 B), `dialectic/prompts/render.ts` (9361 B) and `conformance/renown/roundtrip-and-guarantees.ts` (40323 B) IDENTICALLY, all six anchors occurring once. The approver (Claude Opus 5, arm A, grounding present, principal distinct from the root) ruled approve-amended at f67f0a1 with 0 blocking, 3 amend, 10 note; the six texts landed at 9856c82; its byte-equivalence field records two roles rendered before and after texts 1–2 to the same sha256.
- **A-4 (first gate) landed as X60**: readings.ts now dedupes rows and counts them, resolves identity by header token before the anchored suffix, carries in-flight and not-a-unit states, and every git call throws instead of returning "" (readings.ts:86-95).
- **A-5 CLOSED** — `plans/PLAN_dialectical-development_20260908.rn:81-87` `record: plan-status` as of 2026-09-11 20:03 with tracks and his acts, the earlier records left as written; DECISIONS.rn:364 the gate addendum.
- **A-6**: `git -C /Users/atlantic-01/dev/soverain2 rev-parse build/dialectical-development` → e3a62d7f50d532bfbe9c8b5080721b027a96109f at 00:57:37Z and again at 01:19:07Z. The branch did not move.
- **The two landings**: `git log 8b883b1..HEAD -- packages/dialectic-core/src packages/dialectic-core/test` → exactly 50a179e (the gate's repairs), d6db935 (x60), b06d4b6 (x22). chain.ts exports `markdownHeadings` (two lines); headings.ts is new (43 lines, DD028 advisory); cli.ts gains `readUnitInputs` for directories, `--headings`, `--in-flight`, and `process.exitCode` for units. readings-identity.test.ts:10-13 states it carries no comparison against 54e09d0 and that string appears only in that comment; readings-refs.test.ts writes the side agent's rendered prompt (+4). The round-nine track commits 252199a and 731e168 are ancestors of HEAD.
- **The process since 8b883b1**: `git diff --stat 8b883b1..HEAD -- adr/ scopes/ subagent/ rags/README.rn dialectic/prompts/*.md dialectic/prompts/*.ts conformance/ souls/ rags/` → only role-common.md, render.ts and roundtrip-and-guarantees.ts — all three through process-a2-prose-census-approval. Nine `dialectic/approval/process-*/approval.rn`, nine `verdict: approve-amended`, the newest f67f0a1. The B-1, B-2 and A-1 repairs changed a test, six files and a script line — files, not rules — as the first gate's instruction allowed the root to do.
- **His constraints**: `git log --diff-filter=M --format=%h -- prompts/` → 0 lines (D and R also 0); his `refs/heads/main` 4148c63 and `refs/remotes/origin/main` c8cf022, `merge-base --is-ancestor e3a62d7 origin/main` → no; his checkout `log -1` → 4148c63 on `main` (the self-fault touched nothing, as the ledger records). The newest five observations and five logs each have exactly one commit, whose subject names the file's own agent (a96b26e orch-buterin-9, 808a409 orch-buterin-8, f67f0a1 the a2 approver, af31cfb the first gate, 4421a3a t6-portrait-fold). Every `.rn` changed since 8b883b1 passes `renown check`.
- **What moved since 8b883b1, all accounted for**: 8 repair files; 3 A-2 files; 5 A-2 process files (proposal, texts, approval, sidecar, rendered prompt); 7 landing files; the track's records (registry +221, X61–X66, X38's appended observation, results/X2.rn, orchestration.rn, two rendered prompts, X1-assignments +40); the root's records (amendments.rn +50, t5-x2-reread, plan, DECISIONS, three receipts, two rendered gate prompts, the first verdict, six standing files); approvals/payloads/dialectical-development-merge.txt (8587c5d, before af31cfb — the first gate's A-6 named it). Nothing else.

## The merge instruction for his hand

The gate reads APPROVE-WITH-FINDINGS, so the first verdict's steps 3 and 4 apply with e3a62d7 in the placeholder, amended by A-1 and A-2. In order, from any shell, running nothing here:

1. Confirm the tip this gate read is the tip being merged:
   ```
   git -C /Users/atlantic-01/dev/soverain2 rev-parse build/dialectical-development
   ```
   Expect `e3a62d7f50d532bfbe9c8b5080721b027a96109f`. Anything above it that is not a record needs the single-branch checks again.

2. The collision check, restricted to files the branch adds:
   ```
   git -C /Users/atlantic-01/dev/soverain2 diff --name-only --diff-filter=A main build/dialectical-development | while read f; do test -e "/Users/atlantic-01/dev/soverain2/$f" && echo "COLLIDES $f"; done
   ```
   Expect exactly one line: `COLLIDES prompts/2026-09-08-1532-dialectical-development-loyal-opposition-five-souls.md`.

3. Confirm the duplicate is the same bytes, then move it out of the checkout (the branch carries them):
   ```
   cmp <(git -C /Users/atlantic-01/dev/soverain2 show build/dialectical-development:prompts/2026-09-08-1532-dialectical-development-loyal-opposition-five-souls.md) /Users/atlantic-01/dev/soverain2/prompts/2026-09-08-1532-dialectical-development-loyal-opposition-five-souls.md && echo identical
   mv /Users/atlantic-01/dev/soverain2/prompts/2026-09-08-1532-dialectical-development-loyal-opposition-five-souls.md ~/prompt-1532-duplicate.md
   ```
   If `cmp` does not print `identical`, stop: the two copies differ and which is his verbatim capture is his to say.

4. Re-run step 2; it must print nothing. Then:
   ```
   git -C /Users/atlantic-01/dev/soverain2 merge --ff-only build/dialectical-development
   git -C /Users/atlantic-01/dev/soverain2 push origin main
   ```

5. Only after the push, and BEFORE any command from approvals/payloads/dialectical-development-merge.txt steps 3–4, preserve what those deletions would destroy — one of:
   - the root lands the 401 files (standing, review, engineering) from the twelve branches onto main by a records-only commit, gated like any other landing; or
   - archive each branch as a tag first:
     ```
     for b in eng-x10-quote-attestation eng-x10-quote-attestation-r7-review eng-x10-quote-attestation-r7-review-2 eng-x15-gate-rate eng-x29-lint-subject eng-x37-only-reachable eng-x4-empty-subtree-grant eng-x4-run-records-in-corpus eng-x44-citation-universe eng-x5-chain-depth eng-x6-answer-matching eng-x7-decisional-soul; do git -C /Users/atlantic-01/dev/soverain2 tag "archive/dd/$b" "dd/$b"; done
     ```
     (the X1 and gate-rate readers do not read tags; the files survive, the readings do not until they are landed).

6. Then the payload's worktree removals and branch deletions, with two changes: keep `dd/eng-x63-staged-test-discovery` and its worktree (opened by orch-buterin-10 after the card), and run none of the dd-orch-buterin / dd-eng-* removals until orch-buterin-10 has stopped.

Standing files, written inside the clone and uncommitted, for the root to copy:
- /private/tmp/claude-501/-Users-atlantic-01-dev-soverain2/7876a3c7-d54b-42ff-bc9a-0bfff017a2c8/scratchpad/root/gate-clone-2/portraits/observations/2026-09-11-2054-claude-fable-5-1-gate-dialectical-development-2.rn (renown check exit 0; dialectic units 20 prose sequences, max 15, 0 over; fleet attest 5 of 5 quotations against prompts/)
- /private/tmp/claude-501/-Users-atlantic-01-dev-soverain2/7876a3c7-d54b-42ff-bc9a-0bfff017a2c8/scratchpad/root/gate-clone-2/renown-agent-logs/2026-09-11-2054-claude-fable-5-1-gate-dialectical-development-2.rn (renown check exit 0; dialectic units 40 prose sequences, max 15, 0 over)

The clone's `git status --short` shows only those two untracked files; HEAD is e3a62d7; `main` was fetched into the clone only (4148c63) for `merge-tree`; the two detached worktrees I used for baselines (4148c63 and 8b883b1) are removed and `git worktree list` shows one entry. Every command against /Users/atlantic-01/dev/soverain2 was a read (`rev-parse`, `log -1`, `for-each-ref`, `branch --no-merged`, `ls-tree`, `--no-optional-locks status`, `cmp`, `test -e`); nothing there was touched, and his uncommitted files are not listed here beyond the one path the collision check itself prints.
