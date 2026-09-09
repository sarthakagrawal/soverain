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
id: X4-empty-subtree-grant
registered: 2026-09-08, by the soul-lincoln synthesizer, before any X4 datum was read
inefficiency: planFromUniverse (packages/harkness-run/src/landlock-subset.ts) skips any directory with no files under it — `if (under.length === 0) continue;` — so a subtree an agent has been told to write, and has just created, is absent from the plan; both soul-lincoln builders recorded the defect and recorded the wrong remedy for it
pilot-datum: this synthesizer ran the builders' remedy and it failed. After `mkdir -p dialectic/synthesis/soul-lincoln souls/lincoln` the grounding at planDigest a05c8a274e1b3a9184a341ae40b630d8eec076951188a3b57493087e8813c309 listed neither directory; after fifteen files were written into souls/lincoln the grounding at planDigest 643588cf184d21c6b12e6e166a39e0ca3aa4d39aaf85e1c3f1d0bbfcbacf9631 listed souls/lincoln and still not dialectic/synthesis, which has existed since before the base commit and holds no files. Creating the directory does not buy the grant; writing a file into it does, and creating that file is what the grant was for. The pilot is reported and is NOT counted in the test.
null-hypothesis: an agent's FIRST recorded grounding grants a write subtree covering that agent's own mandated output directory, at a rate of at least 0.9
alternative: the rate is below 0.9 (one-sided)
test: exact binomial, k grants of N agent records, p = P(X <= k | N, 0.9), as a rational
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha (ADR-0050 §4)
unit: one dispatched agent's build, synthesis, approval or orchestration record carrying a `grounding` JSON and a declared output directory
outcome-measurement: bun run packages/dialectic-core/src/cli.ts experiment X4 — reads every record under dialectic/, parses the first grounding's writeSubtrees, and tests whether any ancestor of the declared output directory is in that set
if-falsified: make the write plan glob-based rather than directory-enumerated — planFromUniverse emits a write subtree for every prefix the form admits, whether or not files exist under it, and the empty-directory skip is deleted; engineered by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max
if-not-falsified: the enumerated planner stands and the create-the-directory-first instruction stays in every role prompt
min-n: 8
^experiment ^x4 ^pre-registered>}

Your task is the experiment's engineering line: make the write plan glob-based rather than directory-enumerated — planFromUniverse emits a write subtree for every prefix the form admits, whether or not files exist under it, and the empty-directory skip is deleted; engineered by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max

Scope (scopes/dialectic/engineer.ts, grounded on your worktree; enforcement advisory plus codex's own sandbox; the JSON is your receipt — copy it into your report):
{"ok":true,"policyDigest":"25b3749020fcd0b7dece8b31b4e8ef4b234272c11855366a0cdf73bb1361dab6","workspaceId":"ws:92492e7d59e89f8e87c52f4e0ae7b1a59f8e41e33e522d275dc29041c0d08a07","groundingRevision":"1","planDigest":"c2c5e0c6cf8509f78cdc0b4f4bcd9f7514f80407d4f88e321dd979c0c391bf93","decisions":2863,"writeSubtrees":["dialectic/engineering","dialectic/engineering/x3-scope-render","dialectic/engineering/x3-scope-render/packages","dialectic/engineering/x3-scope-render/packages/dialectic-core","dialectic/engineering/x3-scope-render/packages/dialectic-core/src","dialectic/engineering/x3-scope-render/packages/dialectic-core/test","dialectic/engineering/x4-empty-subtree-grant","dialectic/engineering/x4-empty-subtree-grant/packages","dialectic/engineering/x4-empty-subtree-grant/packages/harkness-run","dialectic/engineering/x4-empty-subtree-grant/packages/harkness-run/src","dialectic/engineering/x4-empty-subtree-grant/packages/harkness-run/test","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
Worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant (branch dd/eng-x4-empty-subtree-grant, base e6f39c6af1df5a8cfc3f759e29f6e4a347f6bea8). You may read everything in it. You may write ONLY under dialectic/engineering/x4-empty-subtree-grant/ plus your two standing files. Stage the change as a MIRRORED TREE: dialectic/engineering/x4-empty-subtree-grant/packages/dialectic-core/src/<new or changed module>.ts, dialectic/engineering/x4-empty-subtree-grant/packages/dialectic-core/test/<test>.ts, and dialectic/engineering/x4-empty-subtree-grant/packages/dialectic-core/src/cli.ts.patch (a unified diff against the worktree's cli.ts) — never edit packages/ in place; the synthesizer of the system run lands it after the sol review. Prove it works by copying your staged files into a scratch copy under dialectic/engineering/x4-empty-subtree-grant/scratch/ if you need to run them, or by writing tests that import your staged module by relative path; `bun test dialectic/engineering/x4-empty-subtree-grant` must pass and `bunx tsc --noEmit` on your module must be clean (a tsconfig under your dir is fine).
Read first: rags/README.rn, adr/0050-dialectical-development.rn, the experiment record above, packages/dialectic-core/src/cli.ts (the verb conventions: exit 0/1/2, --json is the record verbatim), and every module the experiment's engineering-now line names; for a scope generator also scopes/dialectic/_shared.ts and builder-a.ts, packages/harkness-core/src/{types,scope,ground}.ts and packages/harkness-run/src/cli.ts (how `hark ground` loads a template module).
Write dialectic/engineering/x4-empty-subtree-grant/report.rn (renown 1.1; first sequence `{<record: engineering ... ^engineering>}` with id, experiment, agent, model gpt-5.6-luna, worktree, branch, base, grounding, files-staged, tests-run, then prose under the fifteen-unit law: what you built, what the existing tools could not do that made this necessary, what you would change). Commit on your branch: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant add dialectic/engineering/x4-empty-subtree-grant portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant commit -m "feat(dialectic): x4-empty-subtree-grant — <subject>"` (the pre-commit hook runs renown check on staged .rn). Never: git push, branch -D, worktree remove, stash, editing prompts/, editing packages/ or scopes/ in place.

Agent id: eng-x4-empty-subtree-grant-luna-2. X1 arm: A. Model: gpt-5.6-luna. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-09-0600-gpt-5-6-luna-eng-x4-empty-subtree-grant-luna-2.rn and renown-agent-logs/2026-09-09-0600-gpt-5-6-luna-eng-x4-empty-subtree-grant-luna-2.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.

=== ORCHESTRATOR BOUNDARY (orch-buterin-2; SECOND ROUND) ===
Your engineering id is x4-empty-subtree-grant. This is the SECOND round. The first round's engineer, eng-x4-empty-subtree-grant-luna, staged a change at 4ecf42e; the gpt-5.6-sol reviewer eng-x4-empty-subtree-grant-sol RETURNED it with 5 blocking findings, 1 amend and 6 notes. Its review is at dialectic/review/x4-empty-subtree-grant/sol-review.rn in your worktree — READ IT IN FULL FIRST, then repair the staged tree in place (same paths, same mirrored package path packages/harkness-run/...), and commit. You are continuing that work, not starting over: keep everything the review did not fault.

THE FIVE BLOCKING FINDINGS, verbatim from the review:
  {<The folded member's granted and materialized fields are absent at dialectic/engineering/x4-empty-subtree-grant/packages/harkness-run/src/landlock-subset.ts:402. ^blocking>}
  {<Accepted excludeScope forms lose every write root at dialectic/engineering/x4-empty-subtree-grant/packages/harkness-run/src/landlock-subset.ts:362. ^blocking>}
  {<Lexical resource prefixes lose sibling-prefixed directories at dialectic/engineering/x4-empty-subtree-grant/packages/harkness-run/src/landlock-subset.ts:251. ^blocking>}
  {<The mirror replaces thirteen canonical tests with six at dialectic/engineering/x4-empty-subtree-grant/packages/harkness-run/test/landlock-subset.test.ts:1. ^blocking>}
  {<The established not-write diagnostic is reworded at dialectic/engineering/x4-empty-subtree-grant/packages/harkness-run/src/landlock-subset.ts:172. ^blocking>}

THE ORCHESTRATOR'S OWN DEFECT, WHICH THE FIRST BLOCKING FINDING IS. The first round's prompt went out with an empty sibling set. The registry's dedupe folds a SECOND registration into this experiment — X4/dennett, grounding-receipt-materialization — and the first engineer never saw it. Its record is below, verbatim, and its requirement is the first blocking finding. Build one mechanism that answers BOTH members: X4/lincoln (an admitted prefix is granted whether or not a file exists beneath it) and X4/dennett (ground() reports `granted`, the template's prefixes materialized or not, and `materialized`, what exists, as TWO fields, so an agent can tell a policy from a filesystem).

{<record: experiment
schema: soverain/dialectic-experiment@1
id: X4-grounding-receipt-materialization
registered: 2026-09-08 21:20 EDT, by the soul-dennett synthesis, before any receipt of wave 3 was read
inefficiency: an agent is told to paste its grounding receipt into its build record and to treat the receipt as the statement of what it may write; both soul-dennett builders received receipts listing only writeSubtrees ["portraits/observations","renown-agent-logs"] (planDigest 168d7e8c…) although scopes/dialectic/builder-a.ts and builder-b.ts each name a build subtree, so the receipt denied each builder the directory it was dispatched to fill
incumbent-repair-and-why-it-is-short: commit 54226a9 already answers this in prose — "grounding before the write directory exists carries no write grant (two subtrees before, four after) — templates now say mkdir first, and the stage script pre-creates the synthesis and approval directories"; the measurement below shows that mkdir is NOT sufficient, because a directory that exists and is empty still produces no grant in the receipt, so the standing repair does not close the gap it names
measurement-that-isolated-it: this synthesis grounded scopes/dialectic/synthesizer.ts twice in one worktree — once with dialectic/synthesis/soul-dennett and souls/dennett created but EMPTY (planDigest 614da0df…, dialectic/synthesis absent from writeSubtrees), once after one file existed in each (planDigest b013003f…, both dialectic/synthesis and dialectic/synthesis/soul-dennett present); the templates, principal and workspace were identical across the two runs
null-hypothesis: whether a prefix named by a role template appears in the grounding receipt's writeSubtrees is independent of whether that prefix contained a file at grounding time
alternative: the two are dependent (two-sided)
test: Fisher exact on the 2x2 table populated x reported, exact p as a rational
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha (ADR-0050 §4)
unit: one (grounding, template-named prefix) pair, over every grounding this program records in a build record
outcome-measurement: bun run packages/dialectic-core/src/cli.ts experiment X4 — parses each `grounding:` line under dialectic/, reads the role template's prefixes, and asks git whether each prefix held a tracked file at that agent's base commit
if-falsified: ground() reports two fields, `granted` (the template's prefixes, materialized or not) and `materialized` (what exists), so an agent can tell a policy from a filesystem; the prompt line telling agents to mkdir before grounding is then retired, engineered by gpt-5.6-luna at max and reviewed by gpt-5.6-sol at max
if-not-falsified: the receipt already answers the question and the builders' two-subtree receipts had some other cause, which the reading must then name
min-n: 12 pairs
^experiment ^x4 ^pre-registered>}

DIAGNOSTIC CODES: this experiment holds NO code block. Do not mint a diagnostic. DD001 to DD008 belong to the shipped checker and may not be renumbered or reworded — the fifth blocking finding is that the established not-write diagnostic was reworded, so restore its exact wording.

MODULE PARTITION unchanged: you own the write-plan construction in packages/harkness-run. Mirror the real path. Never edit packages/, scopes/ or subagent/ in place. Write only under dialectic/engineering/x4-empty-subtree-grant/, portraits/observations/ and renown-agent-logs/.

TEST COVERAGE: the fourth blocking finding is that the mirrored test file replaced thirteen canonical tests with six. Carry every canonical test forward and add yours beside them.

THE LAW: the first round's first draft carried 13 DD001 and its final state carried none. Commit your first complete draft BEFORE running `bun run packages/dialectic-core/src/cli.ts units`, then run it, fix every DD001, and commit again — both commits stay. Write NEW standing files with the suffix -luna-2; do not edit the first engineer's observation or renown log.

Report at the end: files changed, every command with its exit code, both commit SHAs, and one line per blocking finding saying how it is closed.
