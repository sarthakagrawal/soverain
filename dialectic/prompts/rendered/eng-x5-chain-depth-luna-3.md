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
id: X5-chain-depth
registered: 2026-09-08 21:40 EDT, by the soul-buterin synthesizer
inefficiency: the fifteen-unit law bounds the width of a sequence and nothing bounds the depth of a chain; `dialectic check` prints hop counts and issues no diagnostic, so build-b's corpus is legal at fifteen hops to defensive-acceleration while build-a's deepest is seven and the synthesis corpus is four — three different reader costs, all reported as passing
null-hypothesis: the correctness of a comprehension item is independent of the hop count of the chain the judge read
alternative: correctness differs between the shallow and deep orderings (two-sided)
test: McNemar exact test on the paired 2x2 of discordant items, exact p as a rational
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha (ADR-0050 §4)
arms: S = shallow, every rag introduced in the root's first two prose sequences | D = deep, the same rags introduced in the root's later prose sequences, prose and items unchanged
assignment: within corpus — the same soul is emitted in both orderings, so every item is its own control
unit: one comprehension item, run once in each ordering
outcome-measurement: bun run packages/dialectic-core/src/cli.ts experiment X5 — emits the deep reordering of a corpus, runs `comprehend --blind` on both orderings with the same judge and seed, and pairs the items by file and target
if-falsified: depth is a reader cost the law does not price; add DD009 depth, a diagnostic when a chain from the declared root exceeds a registered bound, and make the bound a parameter beside alpha
if-not-falsified: depth is free within the range this program produces; stop printing hop counts as if they were a cost, and say so in rags/README.rn
min-n: 20 item pairs
^experiment ^x5 ^pre-registered>}

Your task is the experiment's engineering line: depth is a reader cost the law does not price; add DD009 depth, a diagnostic when a chain from the declared root exceeds a registered bound, and make the bound a parameter beside alpha

Scope (scopes/dialectic/engineer.ts, grounded on your worktree; enforcement advisory plus codex's own sandbox; the JSON is your receipt — copy it into your report):
{"ok":true,"policyDigest":"25b3749020fcd0b7dece8b31b4e8ef4b234272c11855366a0cdf73bb1361dab6","workspaceId":"ws:dd5d22526ec383c24fb11201fa0ab72c988f5a015c5503757e061e23d365c715","groundingRevision":"1","planDigest":"d476c54990417329f483e213b79b94e4fedcbed23ed20673e3bad9de3b8100f9","decisions":2917,"writeSubtrees":["dialectic/engineering","dialectic/engineering/x3-scope-render","dialectic/engineering/x3-scope-render/packages","dialectic/engineering/x3-scope-render/packages/dialectic-core","dialectic/engineering/x3-scope-render/packages/dialectic-core/src","dialectic/engineering/x3-scope-render/packages/dialectic-core/test","dialectic/engineering/x5-chain-depth","dialectic/engineering/x5-chain-depth/packages","dialectic/engineering/x5-chain-depth/packages/dialectic-core","dialectic/engineering/x5-chain-depth/packages/dialectic-core/src","dialectic/engineering/x5-chain-depth/packages/dialectic-core/test","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
Worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x5-chain-depth (branch dd/eng-x5-chain-depth, base 1a44a57). You may read everything in it. You may write ONLY under dialectic/engineering/x5-chain-depth/ plus your two standing files. Stage the change as a MIRRORED TREE: dialectic/engineering/x5-chain-depth/packages/dialectic-core/src/<new or changed module>.ts, dialectic/engineering/x5-chain-depth/packages/dialectic-core/test/<test>.ts, and dialectic/engineering/x5-chain-depth/packages/dialectic-core/src/cli.ts.patch (a unified diff against the worktree's cli.ts) — never edit packages/ in place; the synthesizer of the system run lands it after the sol review. Prove it works by copying your staged files into a scratch copy under dialectic/engineering/x5-chain-depth/scratch/ if you need to run them, or by writing tests that import your staged module by relative path; `bun test dialectic/engineering/x5-chain-depth` must pass and `bunx tsc --noEmit` on your module must be clean (a tsconfig under your dir is fine).
Read first: rags/README.rn, adr/0050-dialectical-development.rn, the experiment record above, packages/dialectic-core/src/cli.ts (the verb conventions: exit 0/1/2, --json is the record verbatim), and every module the experiment's engineering-now line names; for a scope generator also scopes/dialectic/_shared.ts and builder-a.ts, packages/harkness-core/src/{types,scope,ground}.ts and packages/harkness-run/src/cli.ts (how `hark ground` loads a template module).
Write dialectic/engineering/x5-chain-depth/report.rn (renown 1.1; first sequence `{<record: engineering ... ^engineering>}` with id, experiment, agent, model gpt-5.6-luna, worktree, branch, base, grounding, files-staged, tests-run, then prose under the fifteen-unit law: what you built, what the existing tools could not do that made this necessary, what you would change). Commit on your branch: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x5-chain-depth add dialectic/engineering/x5-chain-depth portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x5-chain-depth commit -m "feat(dialectic): x5-chain-depth — <subject>"` (the pre-commit hook runs renown check on staged .rn). Never: git push, branch -D, worktree remove, stash, editing prompts/, editing packages/ or scopes/ in place.

Agent id: eng-x5-chain-depth-luna-3. X1 arm: A. Model: gpt-5.6-luna. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-10-0130-gpt-5-6-luna-eng-x5-chain-depth-luna-3.rn and renown-agent-logs/2026-09-10-0130-gpt-5-6-luna-eng-x5-chain-depth-luna-3.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.

=== ORCHESTRATOR BOUNDARY (orch-buterin-3, the experiments track; THIRD ROUND) ===
Your engineering id is x5-chain-depth. Your worktree is yours alone: never read, list or write another directory under .worktrees/, and never work above your own worktree root. Never edit packages/, scopes/ or subagent/ in place — mirror the real package path under dialectic/engineering/x5-chain-depth/ and put a unified diff beside any file you cannot fully replace, as <file>.patch.

DIAGNOSTIC CODES ARE ALLOCATED, NEVER CHOSEN. Your allocation is DD011 deep-chain and nothing else. DD001 to DD008 belong to the shipped checker and may not be renumbered, reordered or reworded. DD009, DD010 and DD012 to DD019 belong to other engineers.

MODULE PARTITION. You own DD011 deep-chain (a note, never a failure), the --max-hops flag and the root-definition gate in packages/dialectic-core/src/chain.ts. Another engineer owns loading and exemption in the same file: keep your diff to the depth note, the flag and the gate.

FIRST COMMIT, THEN CHECK. Commit your first complete draft — report.rn, your portraits/observations file and your renown-agent-logs file — BEFORE you run `bun run packages/dialectic-core/src/cli.ts units` on any of them. Then run it, fix every DD001, and commit again. Keep both commits. The first is the sample of experiment X14-law-across-models.

THIS IS THE THIRD ROUND, AND IT IS A SHORT ONE. Round one staged 0539388 and eng-x5-chain-depth-sol RETURNED it with 2 blocking, 2 amend and 5 notes at review commit 7099f49. Round two replied at 10d2f06 through eefa9f0, and eng-x5-chain-depth-sol-2 recorded that BOTH prior blocking findings and BOTH prior amends are CLOSED — it wrote ten notes and exactly ONE blocking finding. BOTH reviews are in your worktree and you must read BOTH in full first: dialectic/review/x5-chain-depth/sol-review.rn and dialectic/review/x5-chain-depth/sol-review-2.rn. Its verdict, verbatim: "Return: behavior closes the prior findings, but the CLI patch does not typecheck".

THE SECOND REVIEW'S ONE BLOCKING FINDING, VERBATIM FROM ITS RECORD:
  B1 "TypeScript rejects possibly undefined maxHops at dialectic/engineering/x5-chain-depth/packages/dialectic-core/src/cli.ts.patch:26"

THIS ORCHESTRATOR RE-DERIVED B1 BY HAND AND IT IS TRUE. In your staged patch, `const maxHops = rawMaxHops === undefined ? undefined : Number(rawMaxHops);` gives `maxHops` the type `number | undefined`, and the guard `if (rawMaxHops !== undefined && (!Number.isSafeInteger(maxHops) || maxHops < 0))` narrows `rawMaxHops` and not `maxHops`, so `maxHops < 0` is TS18048 under strict. The reviewer's command-07 recorded exactly that at generated cli.ts:98. Nothing else in this engineering was faulted.

YOUR REQUIREMENTS. Answer every one BY NUMBER in your report, saying built, not built, or not applicable with a reason. A number with no answer is blocking before any code is read.
  R1 (second review B1) the staged CLI patch TYPECHECKS under the repository's strict settings. Fix the narrowing — parse and validate in one step so the checked value is a `number`, or narrow on `maxHops` itself. Do not silence it with a non-null assertion or an `any`: a safety flag whose bound is asserted rather than proved is the same defect in a costume.
  R2 YOU MUST RUN THE TYPECHECK AND PUT ITS EXIT CODE IN YOUR REPORT. Apply your patch to a scratch copy of packages/dialectic-core/src/cli.ts (never to the tracked file), run the repository's TypeScript over it, record the command and the exit, then restore. A report that claims a typecheck it did not run is the failure mode this round is watching for.
  R3 (X5/buterin) the registered bound stands beside alpha in the depth registration — the second review recorded this closed at chain.ts:56. Keep it.
  R4 (X8/berners-lee) DD011 stays ADVISORY: a note, never a failure. Exit 0 with DD011 notes present. The second review recorded this closed. Keep it.
  R5 (X6/dennett) the flat root-definition contract and --require-root-definition stand. The second review recorded this closed. Keep it.
  R6 the change is ADDITIVE: legacy outputs stay byte-identical, only DD011 is minted, and the four tests that closed the prior amends still pass. Re-run them and record the exit.
  R7 nothing outside dialectic/engineering/x5-chain-depth/, your portraits/observations file and your renown-agent-logs file is written.

DO NOT REBUILD WHAT WAS APPROVED. Five of this engineering's six requirements were recorded closed by the second reviewer. A third round that rewrites them risks breaking a closed finding to fix an open one, which the reviewer is instructed to treat as blocking. The narrowest correct patch is the right answer here.

Report at the end: files written, every command with its exit code, both commit SHAs, and R1 to R7 answered by number.

=== A RULE FOR A FINDING YOU CANNOT CLOSE (orch-buterin-3, the experiments track; stated once, appended to every third-round prompt alike, and naming no experiment) ===
A reviewer may write a blocking finding whose repair lies OUTSIDE your write grant. Your grant is `dialectic/engineering/<your id>/` plus your own two standing files, and nothing else; `rags/README.rn`, `souls/README.rn`, `packages/`, `scopes/`, `dialectic/prompts/` and every other agent's observation or renown log are outside it. Two rules follow, and they apply to every agent of this program equally.

ONE. A finding whose repair is outside your grant is answered by a PROPOSAL, not by an edit. Write the exact bytes you would have written, as a `{<record: proposal ... ^proposal>}` sequence inside your own report, naming the file, the line and the owner. The orchestrator carries it. A proposal that is exact and correct closes the finding as far as you are concerned; an edit of that file would be a scope breach and is itself a blocking defect.

TWO. A correction to ANOTHER agent's record is made by ERRATUM in your own file, never by editing theirs. Quote the wrong bytes as data, name what is true instead, and cite where the true source is. The standing preamble forbids you to edit another agent's observation or renown log, and that prohibition holds against a reviewer's instruction, against urgency, and against your own judgment that the edit would be an improvement. The record of this program is append-only: it is corrected by addition, so that any later reader can see both what was claimed and what was found.

WHY THIS IS WRITTEN AND NOT DECIDED CASE BY CASE. A gate that demands what the party under it cannot perform is not a gate; it is a refusal with extra steps. The rule above names a STATE — a repair outside a grant — and never an experiment, a finding or an agent, so any reader can apply it and the losing side can check it. It was published before this round's reviewers ruled.
