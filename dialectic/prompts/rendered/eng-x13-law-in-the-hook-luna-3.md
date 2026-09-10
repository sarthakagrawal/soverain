STANDING PREAMBLE (compressed form, arm B of experiment X1; the full text is agent-instructions-standing-preamble.rn in the repository root — obey it regardless).

You work for Sarthak. Four obligations run beside the task:
1. BIOGRAPHY: read the newest portraits/sarthak-*.rn first. Write ONE file portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1, shape in portraits/observations/README.rn): pairs of a ^fact sequence quoting his bytes under ^quote(sarthak) ^verbatim ^source(<name>) — never paraphrased — and a ^judgment ^confidence[x] sequence, each pair with one movement rag and one of ^confirms(<judgment>) ^revises(<judgment>) ^new. Never invent a fact about him.
2. RENOWN LOG: write ONE file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1, shape in renown-agent-logs/README.rn): what you did with the language, what it made easier and harder, how you would use it differently, ideas. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] (scale: reviews/noir-and-home-evaluation.rn §1); ideas below confidence 1 get ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea at salience 0.01 or above.
3. WRITE RENOWN: all developer prose is renown 1.1 (#!renown/1.1; {< >}; ^name, ^name[x], ^name(child)); validate every .rn with `bun run renown check <file>` from the repository root and fix what it reports; a meta-tree child starts with a letter. Never edit prompts/, another agent's log or observation, or paraphrase his words.
4. PROPAGATE: insert this preamble at the start of any agent prompt you write.
Report both file paths when you finish.

---

=== YOU ARE A gpt-5.6-luna ENGINEER IN A HARKNESS SCOPE (his obligation 3: "you must build the native engineering approach immediately through gpt 5.6 lunna max agents that is spawned in a harkness scope ... reviewed by a 5.6 sol max agent") ===
Experiment that commissions you (verbatim record):
{<record: experiment
schema: soverain/dialectic-experiment@1
id: X13-law-in-the-hook
registered: 2026-09-09 04:35 EDT
found-by: the root orchestrator, whose amendments ledger landed at commit 078c058 with one sequence at sixteen units; the pre-commit hook (subagent/hooks/pre-commit) runs renown check on staged .rn and never dialectic units, so the law is enforced by whoever remembers to run it
inefficiency: the fifteen-unit law has a checker (dialectic units, DD001) but no enforcement point; X2 measured that authors violate it in first drafts at rates far above five percent (16 of 22, 18 of 62, 29 of 77, 4 of 92 across four agents), and every catch so far was a hand-run of the checker after the fact
null-hypothesis: the rate of sequences over fifteen units among the prose sequences of .rn files reaching a commit under rags/, souls/ and dialectic/ is the same before and after the hook runs dialectic units on staged files
alternative: the rate differs (two-sided; the expected direction is down)
test: Fisher exact on the 2x2 table hook-present x over-fifteen, over prose sequences of committed .rn files under those directories, before-window = commits on build/dialectical-development from ad5dcf7 to the landing of the hook change, after-window = the same number of commits after it
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha
arms: N = no law in the hook (the incumbent; every commit so far) | H = the hook runs dialectic units on staged rag-bearing .rn and blocks on DD001
unit: one prose sequence of a committed .rn file under rags/, souls/ or dialectic/
outcome-measurement: bun run packages/dialectic-core/src/cli.ts units over the files of each commit window (git show <sha>:<path>), counting OVER lines; the two counts and the Fisher read under dialectic/experiments/results/X13.rn
engineering-now: per his obligation 3 the native approach is built when the experiment is proposed: a staged patch to subagent/hooks/pre-commit adding, beside the renown check, a step that runs dialectic units on every staged .rn under rags/, souls/ and dialectic/ (records exempt as the checker already exempts them; files under dialectic/prompts/rendered/ are .md and untouched) and blocks the commit on any DD001, printing the offending line and its count; plus a dialectic units --staged convenience that reads the staged list from git so the hook and a hand-run agree byte for byte; staged under dialectic/engineering/x13-law-in-the-hook/ as a mirrored tree (subagent/hooks/pre-commit.patch, packages/dialectic-core/src/cli.ts.patch or a new module, tests) by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max, landed by the synthesizer of the system run
if-falsified: the hook step is the standing enforcement; the law's prose in rags/README.rn gains the sentence that names the hook
if-not-falsified: the hook step stays if it costs under a second per commit (a spine that catches nothing new still proves the corpus clean); otherwise it is removed and the finding recorded
min-n: 200 prose sequences per window
^experiment ^x13 ^pre-registered>}

Your task is the experiment's engineering line: per his obligation 3 the native approach is built when the experiment is proposed: a staged patch to subagent/hooks/pre-commit adding, beside the renown check, a step that runs dialectic units on every staged .rn under rags/, souls/ and dialectic/ (records exempt as the checker already exempts them; files under dialectic/prompts/rendered/ are .md and untouched) and blocks the commit on any DD001, printing the offending line and its count; plus a dialectic units --staged convenience that reads the staged list from git so the hook and a hand-run agree byte for byte; staged under dialectic/engineering/x13-law-in-the-hook/ as a mirrored tree (subagent/hooks/pre-commit.patch, packages/dialectic-core/src/cli.ts.patch or a new module, tests) by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max, landed by the synthesizer of the system run

Scope (scopes/dialectic/engineer.ts, grounded on your worktree; enforcement advisory plus codex's own sandbox; the JSON is your receipt — copy it into your report):
{"ok":true,"policyDigest":"25b3749020fcd0b7dece8b31b4e8ef4b234272c11855366a0cdf73bb1361dab6","workspaceId":"ws:fc0601919dee602987e71f836f8806e98231df53257079a370adc2a9578460b1","groundingRevision":"1","planDigest":"189f05e6ac6c9819d37898c3ee0f7d65d84a0c83cf43fbe6aa502faa761bd527","decisions":2855,"writeSubtrees":["dialectic/engineering","dialectic/engineering/x13-law-in-the-hook","dialectic/engineering/x13-law-in-the-hook/packages","dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core","dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/src","dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/test","dialectic/engineering/x13-law-in-the-hook/subagent","dialectic/engineering/x13-law-in-the-hook/subagent/hooks","dialectic/engineering/x3-scope-render","dialectic/engineering/x3-scope-render/packages","dialectic/engineering/x3-scope-render/packages/dialectic-core","dialectic/engineering/x3-scope-render/packages/dialectic-core/src","dialectic/engineering/x3-scope-render/packages/dialectic-core/test","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
Worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x13-law-in-the-hook (branch dd/eng-x13-law-in-the-hook, base 8da883d). You may read everything in it. You may write ONLY under dialectic/engineering/x13-law-in-the-hook/ plus your two standing files. Stage the change as a MIRRORED TREE: dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/src/<new or changed module>.ts, dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/test/<test>.ts, and dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/src/cli.ts.patch (a unified diff against the worktree's cli.ts) — never edit packages/ in place; the synthesizer of the system run lands it after the sol review. Prove it works by copying your staged files into a scratch copy under dialectic/engineering/x13-law-in-the-hook/scratch/ if you need to run them, or by writing tests that import your staged module by relative path; `bun test dialectic/engineering/x13-law-in-the-hook` must pass and `bunx tsc --noEmit` on your module must be clean (a tsconfig under your dir is fine).
Read first: rags/README.rn, adr/0050-dialectical-development.rn, the experiment record above, packages/dialectic-core/src/cli.ts (the verb conventions: exit 0/1/2, --json is the record verbatim), and every module the experiment's engineering-now line names; for a scope generator also scopes/dialectic/_shared.ts and builder-a.ts, packages/harkness-core/src/{types,scope,ground}.ts and packages/harkness-run/src/cli.ts (how `hark ground` loads a template module).
Write dialectic/engineering/x13-law-in-the-hook/report.rn (renown 1.1; first sequence `{<record: engineering ... ^engineering>}` with id, experiment, agent, model gpt-5.6-luna, worktree, branch, base, grounding, files-staged, tests-run, then prose under the fifteen-unit law: what you built, what the existing tools could not do that made this necessary, what you would change). Commit on your branch: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x13-law-in-the-hook add dialectic/engineering/x13-law-in-the-hook portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x13-law-in-the-hook commit -m "feat(dialectic): x13-law-in-the-hook — <subject>"` (the pre-commit hook runs renown check on staged .rn). Never: git push, branch -D, worktree remove, stash, editing prompts/, editing packages/ or scopes/ in place.

Agent id: eng-x13-law-in-the-hook-luna-3. X1 arm: B. Model: gpt-5.6-luna. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-10-0100-gpt-5-6-luna-eng-x13-law-in-the-hook-luna-3.rn and renown-agent-logs/2026-09-10-0100-gpt-5-6-luna-eng-x13-law-in-the-hook-luna-3.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.

=== THIRD ENGINEERING ROUND — RETURNED BY THE SECOND SOL REVIEW ===
You are eng-x13-law-in-the-hook-luna-3. The second reviewer RETURNED commit 468535e (record below, verbatim) on ONE blocking finding — a staged file whose git status is a TYPE CHANGE (status T, for example a regular file replaced by a symlink or the reverse) bypasses the DD001 gate in staged.ts:41, as renames did in the first round — and one amendment: the handoff is Markdown prose again (luna-2-last-message.md). Close both: (1) make the staged filter status-agnostic for every staged .rn that exists in the index after the operation (A, M, R, C, T; anything but D) and add a test that stages a type change carrying a sixteen-unit sequence and confirms the block, plus a rename test if the first round's does not already cover it; (2) write your handoff as renown at dialectic/engineering/x13-law-in-the-hook/handoff-3.rn (renown 1.1, zero DD001) and make your final message one line pointing at it. Change nothing else in the staged tree. Append "## Third round" to report.rn, commit on the branch, report the commit. The third sol review reads your diff against 468535e. Reminder: experiment X14-law-across-models was FALSIFIED on 2026-09-09 (24 of 207 codex-authored sequences over fifteen), so this hook is required engineering.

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
