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
id: X6-answer-matching
registered: 2026-09-08 21:40 EDT, by the soul-buterin synthesizer, after the pilot below and before any X6 datum is scored
inefficiency: `comprehend` scores an answer by requiring every non-stop word of the expected string to appear in the judge's answer (packages/dialectic-core/src/comprehend.ts, answerMatches), so a correct answer in other words is a miss and the author's cheapest repair is to tune the key rather than the prose
null-hypothesis: the measured score of a corpus is independent of the matcher, word containment or judge-graded equivalence
alternative: the two matchers disagree in one direction more often than the other (two-sided)
test: McNemar exact test on the discordant cells of the paired table matcher x correct, exact p as a rational
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha (ADR-0050 §4)
arms: W = word containment, the incumbent | G = a grader asked whether the answer means what the expected answer means, given both strings and no passage
assignment: none needed — every recorded answer is scored by both matchers
unit: one recorded (expected, answer) pair from any `comprehend --out` run of this program
outcome-measurement: bun run packages/dialectic-core/src/cli.ts experiment X6 — reads every comprehend JSON under dialectic/, re-scores each pair under both matchers, and fills the paired table
if-falsified: the matcher is measuring the key; add `comprehend --grade judge`, keep word containment as the default for speed, and record which matcher scored a run in its output
if-not-falsified: word containment is adequate and free; keep it, and put the key-writing rule into rags/README.rn — expect one to three distinctive content words, never a pronoun and never a phrase
min-n: 30 pairs
pilot-datum: souls/buterin first comprehension run, 35 items, 31 correct — of the four misses three were correct answers failing a word match ("The reward for mining a block." against "mines a block"; "The losers." against "loser"; "Alice sees that Bob sees" against "common knowledge") and one was genuine prose ambiguity the test caught; reported, not counted
^experiment ^x6 ^pre-registered>}

Your task is the experiment's engineering line: the matcher is measuring the key; add `comprehend --grade judge`, keep word containment as the default for speed, and record which matcher scored a run in its output

Scope (scopes/dialectic/engineer.ts, grounded on your worktree; enforcement advisory plus codex's own sandbox; the JSON is your receipt — copy it into your report):
{"ok":true,"policyDigest":"25b3749020fcd0b7dece8b31b4e8ef4b234272c11855366a0cdf73bb1361dab6","workspaceId":"ws:e288e4b192ee7f501ecaf032fdcfac44c537868910b2e5f04a2cf194a8d49e21","groundingRevision":"1","planDigest":"fec0bd2085bd8dd9142298f1ee7948846df89e86056122f2b627f139276a3523","decisions":2880,"writeSubtrees":["dialectic/engineering","dialectic/engineering/x3-scope-render","dialectic/engineering/x3-scope-render/packages","dialectic/engineering/x3-scope-render/packages/dialectic-core","dialectic/engineering/x3-scope-render/packages/dialectic-core/src","dialectic/engineering/x3-scope-render/packages/dialectic-core/test","dialectic/engineering/x6-answer-matching","dialectic/engineering/x6-answer-matching/packages","dialectic/engineering/x6-answer-matching/packages/dialectic-core","dialectic/engineering/x6-answer-matching/packages/dialectic-core/src","dialectic/engineering/x6-answer-matching/packages/dialectic-core/test","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
Worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x6-answer-matching (branch dd/eng-x6-answer-matching, base a431c66). You may read everything in it. You may write ONLY under dialectic/engineering/x6-answer-matching/ plus your two standing files. Stage the change as a MIRRORED TREE: dialectic/engineering/x6-answer-matching/packages/dialectic-core/src/<new or changed module>.ts, dialectic/engineering/x6-answer-matching/packages/dialectic-core/test/<test>.ts, and dialectic/engineering/x6-answer-matching/packages/dialectic-core/src/cli.ts.patch (a unified diff against the worktree's cli.ts) — never edit packages/ in place; the synthesizer of the system run lands it after the sol review. Prove it works by copying your staged files into a scratch copy under dialectic/engineering/x6-answer-matching/scratch/ if you need to run them, or by writing tests that import your staged module by relative path; `bun test dialectic/engineering/x6-answer-matching` must pass and `bunx tsc --noEmit` on your module must be clean (a tsconfig under your dir is fine).
Read first: rags/README.rn, adr/0050-dialectical-development.rn, the experiment record above, packages/dialectic-core/src/cli.ts (the verb conventions: exit 0/1/2, --json is the record verbatim), and every module the experiment's engineering-now line names; for a scope generator also scopes/dialectic/_shared.ts and builder-a.ts, packages/harkness-core/src/{types,scope,ground}.ts and packages/harkness-run/src/cli.ts (how `hark ground` loads a template module).
Write dialectic/engineering/x6-answer-matching/report.rn (renown 1.1; first sequence `{<record: engineering ... ^engineering>}` with id, experiment, agent, model gpt-5.6-luna, worktree, branch, base, grounding, files-staged, tests-run, then prose under the fifteen-unit law: what you built, what the existing tools could not do that made this necessary, what you would change). Commit on your branch: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x6-answer-matching add dialectic/engineering/x6-answer-matching portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x6-answer-matching commit -m "feat(dialectic): x6-answer-matching — <subject>"` (the pre-commit hook runs renown check on staged .rn). Never: git push, branch -D, worktree remove, stash, editing prompts/, editing packages/ or scopes/ in place.

Agent id: eng-x6-answer-matching-luna-4. X1 arm: B. Model: gpt-5.6-luna. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-10-0630-gpt-5-6-luna-eng-x6-answer-matching-luna-4.rn and renown-agent-logs/2026-09-10-0630-gpt-5-6-luna-eng-x6-answer-matching-luna-4.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.

=== ORCHESTRATOR BOUNDARY (orch-buterin-3, the experiments track; FOURTH ROUND) ===
Your engineering id is x6-answer-matching. Your worktree is yours alone. Never edit packages/, scopes/, subagent/ or dialectic/prompts/ in place — the staged tree already mirrors packages/dialectic-core under dialectic/engineering/x6-answer-matching/. Your allocation is NO diagnostic code; DD001 to DD008 belong to the shipped checker and DD009 to DD019 to other engineers.

FIRST COMMIT, THEN CHECK. Commit your first complete draft — report.rn, your portraits/observations file and your renown-agent-logs file — BEFORE you run `bun run packages/dialectic-core/src/cli.ts units` on any of them. Then run it, fix every DD001, and commit again. Keep both commits.

THREE REVIEWS HAVE READ THIS ENGINEERING AND ALL THREE RETURNED IT: 3 blocking, then 5, then 4. Read all three in your worktree before touching anything: dialectic/review/x6-answer-matching/sol-review.rn, sol-review-2.rn and sol-review-3.rn.

THE THIRD REVIEW'S FOUR BLOCKING FINDINGS, VERBATIM:
  B1 "Patched CLI typechecking fails at dialectic/engineering/x6-answer-matching/packages/dialectic-core/src/cli.ts.patch:83."
  B2 "Approval callers omit `--approval` at dialectic/prompts/role-approval.md:4."
  B3 "Equivalent judge commands bypass identity at dialectic/engineering/x6-answer-matching/packages/dialectic-core/src/comprehend.ts:210."
  B4 "The proposal leaves “short” at rags/README.rn:54."

B2 IS THE END OF A THREE-ROUND ARGUMENT AND YOU SHOULD READ IT CAREFULLY. X5/dennett asked that judge scoring BE the gate for a soul's approval. Round one gave a selectable mode; round two gave a selectable mode; round three gave a producer-side refusal — `resolveGrade` throws when a run declares itself an approval and asks for word grading. That refusal is real, and the reviewer accepted it as far as it goes. What it found is that the refusal binds only a caller that DECLARES itself an approval, and the fleet's actual approval caller — the approval role prompt — never passes the flag. So the gate binds nobody today. This orchestrator read the same thing in your code before that review existed and recorded it; the reviewer found it independently and named the caller.
  A rule enforced by the caller's honesty is not a mechanism. But no verb can know why it was invoked, so the producer-side refusal is not the wrong thing — it is half the thing.
  THE OTHER HALF IS THE CONSUMER, AND IT IS OUTSIDE YOUR GRANT. `dialectic/prompts/role-approval.md` is not yours to edit, and neither is whatever check decides a soul may land. What IS yours: R2 already puts the matcher that scored a run into every record, human and JSON alike. A consumer can therefore refuse a comprehension record whose matcher reads `word` — and a consumer cannot lie about a field it did not write.
  So answer B2 in two parts. Part one, inside your grant: make the recorded matcher unambiguous and impossible to omit, and say in your report exactly which field a landing check should read and what value it must refuse. Part two, outside your grant: write a `{<record: proposal ... ^proposal>}` with the exact bytes for `dialectic/prompts/role-approval.md` and for the landing check, addressed to their owners. Do NOT edit either file.

B4 IS YOUR SECOND PROPOSAL AND IT WAS JUDGED AND FOUND INCOMPLETE. Your round-three proposal for rags/README.rn left the word "short" standing at line 54. A proposal is worth exactly what applying it verbatim produces. Recompute it against the CURRENT file, state the exact old bytes and the exact new bytes, and verify it yourself: apply your proposal to a SCRATCH COPY (never the tracked file), show the result no longer contains the requirement you meant to strike, and put that command and its output in your report. Two of the three engineerings that have had a proposal judged this round were found wanting; do not be the third.

B3 IS AN INSTRUMENT GRADING ITSELF. Two judges constructed from the same command, model and settings are one judge wearing two names. Say in your report what makes two judges distinct, and enforce it.

B1 IS THE SAME CLASS AS x5-chain-depth's: a staged CLI patch that does not typecheck. Apply your patch to a scratch copy, run the repository's TypeScript, put the command and its exit in your report, restore. State the claim about the WHOLE PATCH, not about one function — that narrowing is exactly what cost x5 a round.

YOUR REQUIREMENTS — answer each BY NUMBER, saying built, not built, or not applicable with a reason. An honest "not built" with a TRUE reason is worth more than a "built" the next reviewer must disprove.
  R1 `--grade judge` beside word containment. R2 EVERY run records its matcher, and the report names the field a landing check reads and the value it refuses. R3 the producer-side refusal stands AND the consumer-side proposal is written — B2 above. R4 a successful adjudication does not report failure. R5 two judges are distinct by construction — B3. R6 the rags/README.rn proposal, byte-exact and self-verified — B4. R7 the patch typechecks, whole — B1. R8 additive: legacy commands print what they printed; no canonical decision deleted.

Report at the end: files written, every command with its exit code, both commit SHAs, and R1 to R8 answered by number.

=== A RULE FOR A FINDING YOU CANNOT CLOSE (orch-buterin-3, the experiments track; stated once, appended to every third-round prompt alike, and naming no experiment) ===
A reviewer may write a blocking finding whose repair lies OUTSIDE your write grant. Your grant is `dialectic/engineering/<your id>/` plus your own two standing files, and nothing else; `rags/README.rn`, `souls/README.rn`, `packages/`, `scopes/`, `dialectic/prompts/` and every other agent's observation or renown log are outside it. Two rules follow, and they apply to every agent of this program equally.

ONE. A finding whose repair is outside your grant is answered by a PROPOSAL, not by an edit. Write the exact bytes you would have written, as a `{<record: proposal ... ^proposal>}` sequence inside your own report, naming the file, the line and the owner. The orchestrator carries it. A proposal that is exact and correct closes the finding as far as you are concerned; an edit of that file would be a scope breach and is itself a blocking defect.

TWO. A correction to ANOTHER agent's record is made by ERRATUM in your own file, never by editing theirs. Quote the wrong bytes as data, name what is true instead, and cite where the true source is. The standing preamble forbids you to edit another agent's observation or renown log, and that prohibition holds against a reviewer's instruction, against urgency, and against your own judgment that the edit would be an improvement. The record of this program is append-only: it is corrected by addition, so that any later reader can see both what was claimed and what was found.

WHY THIS IS WRITTEN AND NOT DECIDED CASE BY CASE. A gate that demands what the party under it cannot perform is not a gate; it is a refusal with extra steps. The rule above names a STATE — a repair outside a grant — and never an experiment, a finding or an agent, so any reader can apply it and the losing side can check it. It was published before this round's reviewers ruled.
