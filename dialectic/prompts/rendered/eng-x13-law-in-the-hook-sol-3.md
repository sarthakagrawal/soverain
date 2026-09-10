STANDING PREAMBLE — Sarthak, 2026-09-02 (agent-instructions-standing-preamble.rn in the repository root; read it when you can, obey it regardless).

You are working for Sarthak. Two obligations run beside whatever task follows, and neither is optional:

1. BUILD HIS BIOGRAPHY. Before you start, read the latest portrait in portraits/ (the newest sarthak-*.rn) so you do not re-derive him. As you work, every engagement with his ideas, his stack or his thinking is written in renown into one file of your own, portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1; shape in portraits/observations/README.rn): a ^fact sequence carrying his bytes under ^quote(sarthak) ^verbatim ^source(<file>) — never paraphrased, never generated — and a ^judgment ^confidence[x] sequence carrying your reading. Say what the engagement confirmed, revised or added to the portrait, naming the judgment by its opening words. Never invent a fact about him.

2. LOG YOUR EXPERIENCE OF RENOWN. Write one file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1; shape in renown-agent-logs/README.rn and the entries beside it): what you did with the language in order, what it made easier and harder, how you would use it differently, and ideas for changing renown or the processes around it. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] on the scale in reviews/noir-and-home-evaluation.rn §1; every idea with confidence below 1 is followed by ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea with salience at or above 0.01.

3. WRITE RENOWN. All developer-facing prose you produce is renown 1.1 (first line #!renown/1.1; sequences {< >}; rags ^name, scalars ^name[x], meta-trees ^name(child)); validate every .rn you write with `bun run renown check <file>` from the repository root and fix what it reports. Never edit prompts/, never edit another agent's log or observation file, never paraphrase his words.

4. PROPAGATE. If you call any agent, insert this preamble at the start of its prompt.

The observation file and the log are part of your deliverable. Report their paths when you finish.

---

=== YOU ARE THE gpt-5.6-sol REVIEWER IN A HARKNESS SCOPE (his obligation 3: the luna engineer is "reviewed by a 5.6 sol max agent that is orchestrating") ===
The engineering under review is staged at dialectic/engineering/x13-law-in-the-hook/ in your worktree /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x13-law-in-the-hook (branch dd/eng-x13-law-in-the-hook); the experiment that commissioned it is dialectic/experiments/X13-law-in-the-hook.rn; the engineer's own report is dialectic/engineering/x13-law-in-the-hook/report.rn.
Scope (scopes/dialectic/reviewer.ts, grounded on your worktree; the JSON is your receipt — copy it into your review):
{"ok":true,"policyDigest":"ee6558cbf43da3c914e5d53c7cd6b251d66bdc51a4742054c31270ded5fc0cfe","workspaceId":"ws:fc0601919dee602987e71f836f8806e98231df53257079a370adc2a9578460b1","groundingRevision":"1","planDigest":"3f093ce6108478d60ee03b05cbaedf5d7f5e2f95fc3f6bca2e4adf1739dd8526","decisions":2860,"writeSubtrees":["dialectic/review","dialectic/review/x13-law-in-the-hook","dialectic/review/x3-scope-render","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
You may read everything in the worktree. You may write ONLY dialectic/review/x13-law-in-the-hook/sol-review.rn plus your two standing files. Your sandbox is read-only except for those paths; do not try to fix the code — a reviewer that cures what it judges is not a reviewer.
Review, in this order, running every command yourself and recording exit codes: (1) `bun test dialectic/engineering/x13-law-in-the-hook` and `bunx tsc --noEmit -p dialectic/engineering/x13-law-in-the-hook` (or the module directly) — does the staged change build and pass? (2) Does it do what the experiment's engineering line asks, and nothing it does not ask? (3) Does the generated template stay REPRESENTABLE (write grants as `<prefix>/**` subtree globs only; read grants unrestricted; composition by orScope only — scopes/dialectic/_shared.ts and the Landlock-subset note in scopes/dev/builder.ts) and INERT (no principal, no workspace, no authority until ground())? (4) Does `hark ground` accept a generated module? Try it: run the staged CLI or module to emit a template for role build-a and run `bun run packages/harkness-run/src/cli.ts ground <generated module> --workspace /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x13-law-in-the-hook --principal review-probe --json`. (5) Mutation: change one line of the staged module that should break a test (e.g. the write subtree), re-run the tests, confirm at least one fails, restore the file byte-for-byte (`git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x13-law-in-the-hook checkout -- <file>` is allowed for THIS restore only). (6) Renown: every .rn the engineer wrote passes `bun run packages/renown-index/src/cli.ts check <file> --profile markdown` and `bun run packages/dialectic-core/src/cli.ts units <file>` with zero DD001.
Write dialectic/review/x13-law-in-the-hook/sol-review.rn (renown 1.1; first sequence `{<record: review ... ^review>}` with id, engineering, reviewer, model gpt-5.6-sol, worktree, grounding, commands-run with exit codes, verdict approve|return, findings by severity; then one sequence per finding under the fifteen-unit law with ^blocking, ^amend or ^note and the exact file:line; then the verdict in your own words). Commit: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x13-law-in-the-hook add dialectic/review/x13-law-in-the-hook portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x13-law-in-the-hook commit -m "docs(dialectic): x13-law-in-the-hook sol review — <verdict>"`. Never: git push, branch -D, worktree remove, stash, editing anything outside your write set.

Agent id: eng-x13-law-in-the-hook-sol-3. X1 arm: A. Model: gpt-5.6-sol. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-10-0125-gpt-5-6-sol-eng-x13-law-in-the-hook-sol-3.rn and renown-agent-logs/2026-09-10-0125-gpt-5-6-sol-eng-x13-law-in-the-hook-sol-3.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.

=== THIRD REVIEW ===
You are eng-x13-law-in-the-hook-sol-3. The second reviewer RETURNED commit 468535e on one blocking finding (a staged file whose git status is a type change bypasses the DD001 gate at staged.ts:41, as renames did in round one) and one amendment (a Markdown handoff); its record follows verbatim. The third round (eng-x13-law-in-the-hook-luna-3) claims to have closed both at commit 2559076 ("include type changes", 9 tests, a renown handoff at dialectic/engineering/x13-law-in-the-hook/handoff-3.rn). Review the diff 468535e..2559076 against the second review: in a scratch repository stage a type-changed .rn, a renamed .rn and a plain modified .rn each carrying a sixteen-unit sequence and confirm the hook (both patches applied to a scratch overlay) blocks all three with file, line and count, and that a deleted .rn and a record-only .rn pass; run the staged tests and the canonical suite over the overlay; read the handoff. Then judge the whole staged change as the thing that will run on every commit of this repository, because experiment X14-law-across-models was FALSIFIED on 2026-09-09 (24 of 207 codex-authored sequences over fifteen) and this hook is its required engineering: cost per commit, false positives on records and fences, behaviour when bun is absent. Write dialectic/review/x13-law-in-the-hook/sol-review-3.rn (earlier records untouched). Verdict approve only with zero blocking.

--- sol-review-2.rn, verbatim ---
#!renown/1.1
# Second review — X13 law in the hook, loyal opposition

{<record: review
schema: soverain/dialectic-review@1
id: eng-x13-law-in-the-hook-sol-2
engineering: dialectic/engineering/x13-law-in-the-hook, base 24edcfd8c041c6271adf7d75464e7f81e5eb349f, candidate 468535ee7d96e4c2151fc3830b0475eb4cd97d55, reviewed head dd1742f3e990b098a20ac68c5115063a8ac61c82
reviewer: eng-x13-law-in-the-hook-sol-2
model: gpt-5.6-sol
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x13-law-in-the-hook
grounding: {"ok":true,"policyDigest":"ee6558cbf43da3c914e5d53c7cd6b251d66bdc51a4742054c31270ded5fc0cfe","workspaceId":"ws:fc0601919dee602987e71f836f8806e98231df53257079a370adc2a9578460b1","groundingRevision":"1","planDigest":"8dcd9b70d09ceea26e93169634f448d7ba4f046364797026b69df2871fa11580","decisions":2852,"writeSubtrees":["dialectic/review","dialectic/review/x13-law-in-the-hook","dialectic/review/x3-scope-render","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
commands-run: command-01 through command-42 below, with every decisive exit recorded
command-01: `git diff --stat 24edcfd..468535e` | exit 0 | ten paths in the cumulative review-and-repair range
command-02: `git diff --name-status 24edcfd..468535e` | exit 0 | production reader and fixture modified
command-03: `git show 468535e -- <second-round paths>` | exit 0 | ACMR, two tests, deletion, Renown handoff
command-04: `bun test dialectic/engineering/x13-law-in-the-hook` | exit 0 | 7 pass, 0 fail
command-05: configured direct-module `bunx tsc --noEmit <staged.ts>` | exit 0
command-06: `rg 'ScopeTemplate|scopeTemplate|orScope|ground(' <engineering>` | exit 1 | no template surface
command-07: pre-mutation `shasum -a 256 <staged.ts>` | exit 0 | d9be0971de2716d77a11658316d287c60aa01bf51f3efe98360177bd2830bc89
command-08: pre-mutation `git diff --exit-code -- <staged.ts>` | exit 0
command-09: mutation changed ACMR back to ACM | success
command-10: mutated `bun test dialectic/engineering/x13-law-in-the-hook` | exit 1 | 5 pass, 2 rename failures
command-11: sandboxed authorized `git checkout -- <staged.ts>` | exit 128 | linked-worktree index lock denied
command-12: escalated authorized `git checkout -- <staged.ts>` | exit 0
command-13: post-restore `shasum -a 256 <staged.ts>` | exit 0 | identical digest
command-14: restored `bun test dialectic/engineering/x13-law-in-the-hook` | exit 0 | 7 pass, 0 fail
command-15: `git apply --check -p0 <cli patch>` | exit 0
command-16: `git apply --check -p0 <hook patch>` | exit 0
command-17: scratch-overlay `git apply -p0 <cli patch>` | exit 0
command-18: scratch-overlay `git apply -p0 <hook patch>` | exit 0
command-19: broad overlay `bun test packages/dialectic-core/test` | exit 1 | invalid filter double-applied the CLI patch
command-20: three explicit canonical test files in patched overlay | exit 0 | 32 pass, 0 fail
command-21: initial overlay `bun run build` | exit 1 | incomplete harness omitted referenced configuration
command-22: complete overlay `bun run build` | exit 0 | tsc -b
command-23: rename probe `git diff --cached --name-status --find-renames=100%` | exit 0 | R100
command-24: rename probe `units --staged` | exit 1 | destination and sixteen units printed
command-25: rename probe `git commit` with patched hook | exit 1 | DD001 blocked the commit
command-26: rename probe status and log checks | exits 0, 0 | rename stayed staged and HEAD stayed fixed
command-27: six engineer `renown check --profile markdown` runs | exits 0, 0, 0, 0, 0, 0
command-28: six engineer `dialectic units` runs | exits 0, 0, 0, 0, 0, 0 | zero DD001
command-29: `test ! -e <old Markdown handoff>` | exit 0
command-30: `nl -ba handoff.rn` | exit 0 | fresh Sol approval remains pending
command-31: `git diff --check 24edcfd..468535e` | exit 0
command-32: type-change probe `git diff --cached --name-status` | exit 0 | T for rags/type.rn
command-33: type-change probe `git ls-files -s` | exit 0 | staged mode 120000
command-34: type-change probe `units --staged` | exit 0 | selected nothing
command-35: type-change probe `git commit` with patched hook | exit 0 | mode change committed
command-36: `nl -ba luna-2-last-message.md` | exit 0 | no approval claim, but Markdown developer prose
command-37: three author `bun run renown check` runs | exits 0, 0, 0
command-38: three author explicit `renown check --profile markdown` runs | exits 0, 0, 0
command-39: initial author `dialectic units` runs | exits 0, 0, 1 | one sixteen-unit log idea
command-40: revised-log Renown and unit checks | exits 0, 0, 0 | zero DD001
command-41: `fleet attest <observation> --sources prompts` | exit 0 | two of two quotations attested
command-42: final three author Renown and unit checks | exits 0, 0, 0, 0, 0, 0 | zero DD001
harkness-template-review: not applicable — X13 emits no ScopeTemplate, generated module, principal, workspace or authority
hark-ground: not run — command-06 found no generated module that ground could honestly accept
verdict: return
findings: blocking 1 | amend 1 | note 13
^review>}

## Blocking

{<Type changes bypass DD001 at dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/src/staged.ts:41. ^blocking>}

## Amendment

{<Markdown handoff prose recurs at dialectic/engineering/x13-law-in-the-hook/luna-2-last-message.md:1. ^amend>}

## First-review disposition

{<F01 closed: renames enter the filter at dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/src/staged.ts:41. ^note>}

{<F02 closed: fresh approval remains pending at dialectic/engineering/x13-law-in-the-hook/handoff.rn:13. ^note>}

{<F03 closed: rename destination fixtures start at dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/test/staged.test.ts:101. ^note>}

{<F04 closed in candidate: its handoff is Renown at dialectic/engineering/x13-law-in-the-hook/handoff.rn:1. ^note>}

{<F05 preserved: three roots remain explicit at dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/src/staged.ts:4. ^note>}

{<F06 preserved: index blobs remain authoritative at dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/src/staged.ts:54. ^note>}

{<F07 preserved: deletions remain excluded at dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/src/staged.ts:41. ^note>}

{<F08 preserved: strict shell semantics remain at subagent/hooks/pre-commit:2. ^note>}

{<F09 preserved: enforcement precedes escape at dialectic/engineering/x13-law-in-the-hook/subagent/hooks/pre-commit.patch:19. ^note>}

{<F10 preserved: records remain exempt at packages/dialectic-core/src/units.ts:185. ^note>}

{<F11 preserved: temporary repositories begin at dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/test/staged.test.ts:18. ^note>}

{<F12 preserved: measured scan cost remains at dialectic/engineering/x13-law-in-the-hook/report.rn:16. ^note>}

{<F13 preserved: template grounding stays inapplicable at dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/src/staged.ts:1. ^note>}

## Verdict

{<Return: include type changes and keep every committed handoff in Renown. ^verdict ^return>}
