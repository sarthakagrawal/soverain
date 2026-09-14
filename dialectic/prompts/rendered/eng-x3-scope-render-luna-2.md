STANDING PREAMBLE — Sarthak, 2026-09-02 (agent-instructions-standing-preamble.rn in the repository root; read it when you can, obey it regardless).

You are working for Sarthak. Two obligations run beside whatever task follows, and neither is optional:

1. BUILD HIS BIOGRAPHY. Before you start, read the latest portrait in portraits/ (the newest sarthak-*.rn) so you do not re-derive him. As you work, every engagement with his ideas, his stack or his thinking is written in renown into one file of your own, portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1; shape in portraits/observations/README.rn): a ^fact sequence carrying his bytes under ^quote(sarthak) ^verbatim ^source(<file>) — never paraphrased, never generated — and a ^judgment ^confidence[x] sequence carrying your reading. Say what the engagement confirmed, revised or added to the portrait, naming the judgment by its opening words. Never invent a fact about him.

2. LOG YOUR EXPERIENCE OF RENOWN. Write one file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1; shape in renown-agent-logs/README.rn and the entries beside it): what you did with the language in order, what it made easier and harder, how you would use it differently, and ideas for changing renown or the processes around it. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] on the scale in reviews/noir-and-home-evaluation.rn §1; every idea with confidence below 1 is followed by ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea with salience at or above 0.01.

3. WRITE RENOWN. All developer-facing prose you produce is renown 1.1 (first line #!renown/1.1; sequences {< >}; rags ^name, scalars ^name[x], meta-trees ^name(child)); validate every .rn you write with `bun run renown check <file>` from the repository root and fix what it reports. Never edit prompts/, never edit another agent's log or observation file, never paraphrase his words.

4. PROPAGATE. If you call any agent, insert this preamble at the start of its prompt.

The observation file and the log are part of your deliverable. Report their paths when you finish.

---

=== YOU ARE A gpt-5.6-luna ENGINEER IN A HARKNESS SCOPE (his obligation 3: "you must build the native engineering approach immediately through gpt 5.6 lunna max agents that is spawned in a harkness scope ... reviewed by a 5.6 sol max agent") ===
Experiment that commissions you (verbatim record):
{<record: experiment
schema: soverain/dialectic-experiment@1
id: X3-scope-declaration
registered: 2026-09-08 16:20 EDT
inefficiency: every scope is a hand-written TypeScript module plus a `hark ground` invocation whose JSON the agent must paste into its record; eight templates were written by hand for this program, and a per-run template (build-a for THIS run only) is not expressible without one more module per run
null-hypothesis: the completeness of an agent's scope declaration (read set named, write set named, run set named, grounding digest recorded) is independent of whether the agent was given `dialectic scope render <role> <run>` or told to write the template and run `hark ground` by hand
alternative: completeness differs between arms (two-sided)
test: Fisher exact on the 2x2 table arm x complete, where complete = all four elements present in the build record
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha
arms: H = hand (this program's wave 1 and wave 2, who have no generator) | G = generator (the first wave dispatched after `dialectic scope render` exists)
unit: one dispatched agent's build record
outcome-measurement: bun run packages/dialectic-core/src/cli.ts experiment X3 — reads every `record: build` under dialectic/ and classifies completeness
engineering-now: per his obligation 3 the native approach is built when the experiment is proposed, not after: `dialectic scope render <role> <run> --workspace <path>` emits a per-run template module whose write subtree is `dialectic/<role>/<run>/**`, grounds it, and prints the record lines — staged under dialectic/engineering/x3-scope-render/ by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max, landed by the synthesizer of the system run
if-falsified: the generator is the standing route; the hand route is retired from the prompts
if-not-falsified: keep both; the generator stays as a convenience
min-n: 8 per arm
^experiment ^x3 ^pre-registered>}

Your task is the experiment's engineering line: per his obligation 3 the native approach is built when the experiment is proposed, not after: `dialectic scope render <role> <run> --workspace <path>` emits a per-run template module whose write subtree is `dialectic/<role>/<run>/**`, grounds it, and prints the record lines — staged under dialectic/engineering/x3-scope-render/ by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max, landed by the synthesizer of the system run

Scope (scopes/dialectic/engineer.ts, grounded on your worktree; enforcement advisory plus codex's own sandbox; the JSON is your receipt — copy it into your report):
{"ok":true,"policyDigest":"25b3749020fcd0b7dece8b31b4e8ef4b234272c11855366a0cdf73bb1361dab6","workspaceId":"ws:c289b5a00344912b3376d0596f28bc4a78c0baa7066b3b13182707581391d5bd","groundingRevision":"1","planDigest":"80bcf4d39930705001892a5af87cb9bcd52b01f58de61f382dec01c0a6fc6747","decisions":2484,"writeSubtrees":["dialectic/engineering","dialectic/engineering/x3-scope-render","dialectic/engineering/x3-scope-render/packages","dialectic/engineering/x3-scope-render/packages/dialectic-core","dialectic/engineering/x3-scope-render/packages/dialectic-core/src","dialectic/engineering/x3-scope-render/packages/dialectic-core/test","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
Worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x3-scope-render (branch dd/eng-x3-scope-render, base c902c9d). You may read everything in it. You may write ONLY under dialectic/engineering/x3-scope-render/ plus your two standing files. Stage the change as a MIRRORED TREE: dialectic/engineering/x3-scope-render/packages/dialectic-core/src/<new or changed module>.ts, dialectic/engineering/x3-scope-render/packages/dialectic-core/test/<test>.ts, and dialectic/engineering/x3-scope-render/packages/dialectic-core/src/cli.ts.patch (a unified diff against the worktree's cli.ts) — never edit packages/ in place; the synthesizer of the system run lands it after the sol review. Prove it works by copying your staged files into a scratch copy under dialectic/engineering/x3-scope-render/scratch/ if you need to run them, or by writing tests that import your staged module by relative path; `bun test dialectic/engineering/x3-scope-render` must pass and `bunx tsc --noEmit` on your module must be clean (a tsconfig under your dir is fine).
Read first: rags/README.rn, adr/0050-dialectical-development.rn, scopes/dialectic/_shared.ts and builder-a.ts (the template shape you generate), packages/harkness-core/src/{types,scope,ground}.ts, packages/harkness-run/src/cli.ts (how `hark ground` loads a template module), packages/dialectic-core/src/cli.ts (the verb conventions: exit 0/1/2, --json is the record verbatim).
Write dialectic/engineering/x3-scope-render/report.rn (renown 1.1; first sequence `{<record: engineering ... ^engineering>}` with id, experiment, agent, model gpt-5.6-luna, worktree, branch, base, grounding, files-staged, tests-run, then prose under the fifteen-unit law: what you built, what the existing tools could not do that made this necessary, what you would change). Commit on your branch: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x3-scope-render add dialectic/engineering/x3-scope-render portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x3-scope-render commit -m "feat(dialectic): x3-scope-render — <subject>"` (the pre-commit hook runs renown check on staged .rn). Never: git push, branch -D, worktree remove, stash, editing prompts/, editing packages/ or scopes/ in place.

Agent id: eng-x3-scope-render-luna-2. X1 arm: A. Model: gpt-5.6-luna. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-08-2140-gpt-5-6-luna-eng-x3-scope-render-luna-2.rn and renown-agent-logs/2026-09-08-2140-gpt-5-6-luna-eng-x3-scope-render-luna-2.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.

=== RETURNED BY THE SOL REVIEWER — SECOND ROUND ===
Your predecessor (agent eng-x3-scope-render-luna) staged this engineering at dialectic/engineering/x3-scope-render/ (commit d4a43e2); the gpt-5.6-sol reviewer returned it (dialectic/review/x3-scope-render/sol-review.rn, commit 3b5fdb2) with three BLOCKING findings and one amendment. Read the review in full first — it records every command it ran and the exit codes. Then repair the STAGED files in place (they are in your write set; packages/ itself stays untouched), re-run the tests, and commit. The findings, quoted from the review:
1. "Grounding accepts a wider role subtree while recording the requested run" (scope-render.ts:205) — the generated template must grant ONLY dialectic/<role>/<run>/** for the run it names, never the whole role subtree; a run's authority may not widen to a sibling run's directory.
2. "Generated scopes omit both standing write grants" (scope-render.ts:100) — every generated template must also grant portraits/observations/** and renown-agent-logs/** with fs.write and fs.create, exactly as scopes/dialectic/_shared.ts's STANDING_WRITES does; compose from _shared.ts rather than re-stating it.
3. "The module write follows escaping symlinks" (scope-render.ts:187) — resolve the target's real path and refuse to write when it escapes the workspace root (AGENTS.md: "Resolve paths before any mutation and reject symlink escapes").
Amend: "Tests bypass the staged CLI patch" (scope-render.test.ts:23) — add a test that applies cli.ts.patch to a scratch copy of packages/dialectic-core/src/cli.ts and runs the resulting `scope render` verb end to end.
Add to your report.rn a section "Second round" naming each finding and the exact change that closes it, and re-run: bun test on your staged tests, the direct tsc check, `hark ground` on a generated module, and a symlink-escape probe that must now be refused. Commit on the branch with message "feat(dialectic): x3-scope-render — second round, closes three blocking findings".
