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
id: X4-run-records-in-corpus
registered: 2026-09-08 21:20 EDT, by the soul-gandhi synthesis, before any other synthesis of this wave was read
inefficiency: a builder's scope grants exactly one directory (dialectic/build-a/<run>/), so the corpus and the record ABOUT the corpus share it; loadCorpus reads every .rn in the directory as a rag, so a build record becomes an unreachable rag file (DD008), its comprehension items are put to the judge and error, and in build-a the corpus's only real defect (DD002 on ^SOUL) came from features.rn, a file that is not part of the soul at all
null-hypothesis: no diagnostic and no comprehension error in a soul corpus of this wave is attributable to a file that is a run record rather than a rag
alternative: at least some are (one-sided; any occurrence counts against the null)
test: exact binomial, k corpora of N showing at least one such diagnostic or error, p = P(X >= k | N, 0.05)
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha (ADR-0050 §4)
unit: one soul corpus of the 2026-09-08 wave — ten build corpora and five synthesis corpora
outcome-measurement: bun run packages/dialectic-core/src/cli.ts check <dir> --root soul-<person> and comprehend <dir> --root soul-<person> --blind on each; a diagnostic or error is attributed to a run record when the file's first sequence is a record whose schema is soverain/dialectic-build@1, soverain/dialectic-synthesis@1 or soverain/dialectic-features@1
if-falsified: loadCorpus excludes a file whose FIRST sequence is a record carrying a schema outside the rag-file schema — neither a rag nor a source of items — and dialectic check names the exclusions on one line; engineered by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max
if-not-falsified: run records stay ordinary files and the convention of keeping them out of the corpus directory is enough
min-n: 6 corpora
observed-in-sample, reported and not counted: build-a 2 DD008 notes, 1 DD002, and 3 comprehend errors at its own reading; build-b 1 DD008 note and 1 comprehend error at its own reading
^experiment ^x4 ^pre-registered>}

Your task is the experiment's engineering line: loadCorpus excludes a file whose FIRST sequence is a record carrying a schema outside the rag-file schema — neither a rag nor a source of items — and dialectic check names the exclusions on one line; engineered by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max

Scope (scopes/dialectic/engineer.ts, grounded on your worktree; enforcement advisory plus codex's own sandbox; the JSON is your receipt — copy it into your report):
{"ok":true,"policyDigest":"25b3749020fcd0b7dece8b31b4e8ef4b234272c11855366a0cdf73bb1361dab6","workspaceId":"ws:186445faf0de3974b2fad248a3f3d8b6a47851ba0e0ca67595cf9dd29d2a5fa1","groundingRevision":"1","planDigest":"0390e19cad5cb98107b8887a7a09670a9527c4480d1f489712fcb847b5869411","decisions":2880,"writeSubtrees":["dialectic/engineering","dialectic/engineering/x3-scope-render","dialectic/engineering/x3-scope-render/packages","dialectic/engineering/x3-scope-render/packages/dialectic-core","dialectic/engineering/x3-scope-render/packages/dialectic-core/src","dialectic/engineering/x3-scope-render/packages/dialectic-core/test","dialectic/engineering/x4-run-records-in-corpus","dialectic/engineering/x4-run-records-in-corpus/packages","dialectic/engineering/x4-run-records-in-corpus/packages/dialectic-core","dialectic/engineering/x4-run-records-in-corpus/packages/dialectic-core/src","dialectic/engineering/x4-run-records-in-corpus/packages/dialectic-core/test","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
Worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-run-records-in-corpus (branch dd/eng-x4-run-records-in-corpus, base a0cceee). You may read everything in it. You may write ONLY under dialectic/engineering/x4-run-records-in-corpus/ plus your two standing files. Stage the change as a MIRRORED TREE: dialectic/engineering/x4-run-records-in-corpus/packages/dialectic-core/src/<new or changed module>.ts, dialectic/engineering/x4-run-records-in-corpus/packages/dialectic-core/test/<test>.ts, and dialectic/engineering/x4-run-records-in-corpus/packages/dialectic-core/src/cli.ts.patch (a unified diff against the worktree's cli.ts) — never edit packages/ in place; the synthesizer of the system run lands it after the sol review. Prove it works by copying your staged files into a scratch copy under dialectic/engineering/x4-run-records-in-corpus/scratch/ if you need to run them, or by writing tests that import your staged module by relative path; `bun test dialectic/engineering/x4-run-records-in-corpus` must pass and `bunx tsc --noEmit` on your module must be clean (a tsconfig under your dir is fine).
Read first: rags/README.rn, adr/0050-dialectical-development.rn, the experiment record above, packages/dialectic-core/src/cli.ts (the verb conventions: exit 0/1/2, --json is the record verbatim), and every module the experiment's engineering-now line names; for a scope generator also scopes/dialectic/_shared.ts and builder-a.ts, packages/harkness-core/src/{types,scope,ground}.ts and packages/harkness-run/src/cli.ts (how `hark ground` loads a template module).
Write dialectic/engineering/x4-run-records-in-corpus/report.rn (renown 1.1; first sequence `{<record: engineering ... ^engineering>}` with id, experiment, agent, model gpt-5.6-luna, worktree, branch, base, grounding, files-staged, tests-run, then prose under the fifteen-unit law: what you built, what the existing tools could not do that made this necessary, what you would change). Commit on your branch: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-run-records-in-corpus add dialectic/engineering/x4-run-records-in-corpus portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-run-records-in-corpus commit -m "feat(dialectic): x4-run-records-in-corpus — <subject>"` (the pre-commit hook runs renown check on staged .rn). Never: git push, branch -D, worktree remove, stash, editing prompts/, editing packages/ or scopes/ in place.

Agent id: eng-x4-run-records-in-corpus-luna-4. X1 arm: B. Model: gpt-5.6-luna. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-10-0530-gpt-5-6-luna-eng-x4-run-records-in-corpus-luna-4.rn and renown-agent-logs/2026-09-10-0530-gpt-5-6-luna-eng-x4-run-records-in-corpus-luna-4.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.

=== ORCHESTRATOR BOUNDARY (orch-buterin-3, the experiments track; FOURTH ROUND, AND A SMALL ONE) ===
Your engineering id is x4-run-records-in-corpus. Your worktree is yours alone. Never edit packages/, scopes/ or subagent/ in place — the staged tree already mirrors packages/dialectic-core under dialectic/engineering/x4-run-records-in-corpus/. Your allocation is NO diagnostic code: your change alters what is LOADED, not what is reported, and DD001 to DD008 may not be renumbered, reordered or reworded. Another engineer owns DD011 and --max-hops in the same file; keep your diff to loading and exemption.

FIRST COMMIT, THEN CHECK. Commit your first complete draft — report.rn, your portraits/observations file and your renown-agent-logs file — BEFORE you run `bun run packages/dialectic-core/src/cli.ts units` on any of them. Then run it, fix every DD001, and commit again. Keep both commits.

THREE REVIEWS HAVE READ THIS ENGINEERING. Read all three in your worktree before touching anything: dialectic/review/x4-run-records-in-corpus/sol-review.rn, sol-review-2.rn and sol-review-3.rn. The third recorded nine notes and TWO blocking findings, and it did NOT reopen R1 through R4, which the second review had already recorded accurately answered. Keep all of that; the loader boundary is settled.

THE THIRD REVIEW'S TWO BLOCKING FINDINGS, VERBATIM:
  B1 "The migration proposals are not byte-exact: build-record range at dialectic/engineering/x4-run-records-in-corpus/report.rn:65 contradicts digest at dialectic/engineering/x4-run-records-in-corpus/report.rn:119"
  B2 "The candidate ledger at dialectic/engineering/x4-run-records-in-corpus/report.rn:16 omits commits 6c0c475 and 5a9201b."

BOTH FINDINGS ARE ABOUT YOUR RECORD, NOT ABOUT YOUR CODE, AND THAT IS WHY THEY MATTER. Your third round's code was not faulted at all. What was faulted is that your report made two claims a reader could check, and both were wrong in a way that would have been invisible had you not made them.
  B1 is the sharper one. You were told to answer an out-of-grant repair with EXACT BYTES, because neither you nor this orchestrator may write dialectic/build-a/soul-gandhi/. A proposal is only worth anything if applying it verbatim produces the file it claims. Yours states a line range in one place and a digest in another and the two do not describe the same result. Recompute the proposals from the CURRENT files: read each target, state the exact line range you would move, state the resulting bytes, and state a digest that a reader gets by applying your own instructions to the current file. Then verify it yourself — apply your proposal to a SCRATCH COPY (never to the tracked file), take the digest of the scratch result, and show that it equals the digest you published. Put that command and its output in your report.
  B2 is bookkeeping, and it is bookkeeping I asked for after making the same mistake myself: a reviewer of your second round was sent a candidate sha that your branch had amended away, and it wasted a finding on bytes nobody carried. Your report must name EVERY commit of the round it describes. List all four of your third round's commits and both of this round's.

YOUR REQUIREMENTS — answer each BY NUMBER, saying built, not built, or not applicable with a reason:
  R1 loadCorpus excludes a file whose FIRST top-level sequence is a record with a non-rag schema — settled, keep it.
  R2 dialectic check names the exclusions on one line — settled, keep it.
  R3 an excluded file's rags are not resolved, its prose is not counted, it is not held to DD005 or DD006, and its items are not read — settled, keep it.
  R4 code, fixtures and report state the same boundary in the same words — settled, keep it.
  R5 the migration proposals are BYTE-EXACT and self-verified against a scratch application, per B1 above. They remain proposals: do NOT edit dialectic/build-a/soul-gandhi/ or any file outside your grant.
  R6 the run was made and its exact output and exit are in the report.
  R7 additive: existing diagnostics byte-identical, no code minted, the mutation test still catches a silent regression.
  R8 your report names every commit of every round it describes, per B2 above.

DO NOT REBUILD THE LOADER. Three reviews have settled R1 to R4. A fourth round that touches them to tidy the record is the failure the reviewer is told to treat as blocking.

Report at the end: files written, every command with its exit code, both commit SHAs, and R1 to R8 answered by number.

=== A RULE FOR A FINDING YOU CANNOT CLOSE (orch-buterin-3, the experiments track; stated once, appended to every third-round prompt alike, and naming no experiment) ===
A reviewer may write a blocking finding whose repair lies OUTSIDE your write grant. Your grant is `dialectic/engineering/<your id>/` plus your own two standing files, and nothing else; `rags/README.rn`, `souls/README.rn`, `packages/`, `scopes/`, `dialectic/prompts/` and every other agent's observation or renown log are outside it. Two rules follow, and they apply to every agent of this program equally.

ONE. A finding whose repair is outside your grant is answered by a PROPOSAL, not by an edit. Write the exact bytes you would have written, as a `{<record: proposal ... ^proposal>}` sequence inside your own report, naming the file, the line and the owner. The orchestrator carries it. A proposal that is exact and correct closes the finding as far as you are concerned; an edit of that file would be a scope breach and is itself a blocking defect.

TWO. A correction to ANOTHER agent's record is made by ERRATUM in your own file, never by editing theirs. Quote the wrong bytes as data, name what is true instead, and cite where the true source is. The standing preamble forbids you to edit another agent's observation or renown log, and that prohibition holds against a reviewer's instruction, against urgency, and against your own judgment that the edit would be an improvement. The record of this program is append-only: it is corrected by addition, so that any later reader can see both what was claimed and what was found.

WHY THIS IS WRITTEN AND NOT DECIDED CASE BY CASE. A gate that demands what the party under it cannot perform is not a gate; it is a refusal with extra steps. The rule above names a STATE — a repair outside a grant — and never an experiment, a finding or an agent, so any reader can apply it and the losing side can check it. It was published before this round's reviewers ruled.
