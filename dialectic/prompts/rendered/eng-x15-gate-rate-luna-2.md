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
id: X15-gate-approves-by-round
canonical-id: X15/experiments
registered: 2026-09-10T06:10Z by orch-buterin-3, the experiments track, BEFORE the third round's verdicts existed
inefficiency: this program has run eighteen gpt-5.6-sol reviews and sixteen of them returned; a gate whose approval rate cannot be told from zero is a gate nobody can calibrate, and every engineering hour it commissions is spent on its word alone
null-hypothesis: a sol reviewer's verdict is independent of the round number of the candidate it reads
alternative: the approval rate rises with the round (one-sided), which is what a converging gate looks like
test: Fisher exact on the two-by-two of verdict by round class, first round against every later round
question: does the review mechanism itself discriminate, and can a third party recompute its record
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha (ADR-0050 §4)
unit: one committed sol review record with a stated verdict, on any dd/eng-* branch
outcome-measurement: for every local ref matching dd/eng-*, git ls-tree the review directory and read the verdict field of each sol-review*.rn; the round is the file's own suffix, absent for one, -2 for two, -3 for three
motivating-observation: 18 verdicts at registration — round one 0 approve and 9 return, round two 1 approve and 7 return, round three 1 approve and 0 return; this is the observation that PROMPTED the registration and it is not a reading of it
why-not-read-now: the null was written after these counts were seen, so reading it on them would be choosing the data; the reading is taken when the third and fourth rounds now running have committed their verdicts
if-falsified: the gate converges rather than refuses, and its returns carry information; the verdict record gains a required round field so the rate can be read without parsing a filename, and dialectic gains the verb below so any third party can recompute the table
if-not-falsified: the verdict does not depend on the round, which means either that the gate refuses everything or that the sample is too small to tell; either way no staged change may be carried on a reviewer's approval alone until a control has been run
engineering-now: dialectic gate-rate — a verb that walks every dd/eng-* ref, reads each sol-review record's verdict and round, prints the two-by-two and the exact p as a rational, exits 0 clean and 1 on a review with no verdict field; it makes the gate's own record cheap for a reader to check, which no present tool does
control-that-would-settle-it: submit to a fresh sol reviewer a change already approved and landed, presented as a first-round candidate, and see whether it approves; a gate that returns a known-good candidate is mis-calibrated whatever its round curve says
min-n: 24 verdicts
what-it-cannot-say: nothing here measures whether a return was CORRECT; the findings of this program have included a symlink escape and a type error that a green suite hid, and a converging approval rate is consistent with a gate that is right every time
^experiment ^x15 ^pre-registered>}

Your task is the experiment's engineering line: dialectic gate-rate — a verb that walks every dd/eng-* ref, reads each sol-review record's verdict and round, prints the two-by-two and the exact p as a rational, exits 0 clean and 1 on a review with no verdict field; it makes the gate's own record cheap for a reader to check, which no present tool does

Scope (scopes/dialectic/engineer.ts, grounded on your worktree; enforcement advisory plus codex's own sandbox; the JSON is your receipt — copy it into your report):
{"ok":true,"policyDigest":"25b3749020fcd0b7dece8b31b4e8ef4b234272c11855366a0cdf73bb1361dab6","workspaceId":"ws:42b3baae684f456bd131e0120e3745b9c252127814e7e004cd59f8bddebd06b7","groundingRevision":"1","planDigest":"6257d83b60a44a07a2d905d0fc38505d9bc711eb3289876c7b7386c3489cc704","decisions":3057,"writeSubtrees":["dialectic/engineering","dialectic/engineering/x15-gate-rate","dialectic/engineering/x15-gate-rate/packages","dialectic/engineering/x15-gate-rate/packages/dialectic-core","dialectic/engineering/x15-gate-rate/packages/dialectic-core/src","dialectic/engineering/x15-gate-rate/packages/dialectic-core/test","dialectic/engineering/x15-gate-rate/scratch","dialectic/engineering/x15-gate-rate/scratch/sol-review-cli","dialectic/engineering/x15-gate-rate/scratch/sol-review-cli/dialectic","dialectic/engineering/x15-gate-rate/scratch/sol-review-cli/dialectic/review","dialectic/engineering/x15-gate-rate/scratch/sol-review-cli/dialectic/review/verdictless","dialectic/engineering/x15-gate-rate/scratch/sol-review-cli/packages","dialectic/engineering/x15-gate-rate/scratch/sol-review-cli/packages/dialectic-core","dialectic/engineering/x15-gate-rate/scratch/sol-review-cli/packages/dialectic-core/src","dialectic/engineering/x3-scope-render","dialectic/engineering/x3-scope-render/packages","dialectic/engineering/x3-scope-render/packages/dialectic-core","dialectic/engineering/x3-scope-render/packages/dialectic-core/src","dialectic/engineering/x3-scope-render/packages/dialectic-core/test","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
Worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x15-gate-rate (branch dd/eng-x15-gate-rate, base 3af3ee9). You may read everything in it. You may write ONLY under dialectic/engineering/x15-gate-rate/ plus your two standing files. Stage the change as a MIRRORED TREE: dialectic/engineering/x15-gate-rate/packages/dialectic-core/src/<new or changed module>.ts, dialectic/engineering/x15-gate-rate/packages/dialectic-core/test/<test>.ts, and dialectic/engineering/x15-gate-rate/packages/dialectic-core/src/cli.ts.patch (a unified diff against the worktree's cli.ts) — never edit packages/ in place; the synthesizer of the system run lands it after the sol review. Prove it works by copying your staged files into a scratch copy under dialectic/engineering/x15-gate-rate/scratch/ if you need to run them, or by writing tests that import your staged module by relative path; `bun test dialectic/engineering/x15-gate-rate` must pass and `bunx tsc --noEmit` on your module must be clean (a tsconfig under your dir is fine).
Read first: rags/README.rn, adr/0050-dialectical-development.rn, the experiment record above, packages/dialectic-core/src/cli.ts (the verb conventions: exit 0/1/2, --json is the record verbatim), and every module the experiment's engineering-now line names; for a scope generator also scopes/dialectic/_shared.ts and builder-a.ts, packages/harkness-core/src/{types,scope,ground}.ts and packages/harkness-run/src/cli.ts (how `hark ground` loads a template module).
Write dialectic/engineering/x15-gate-rate/report.rn (renown 1.1; first sequence `{<record: engineering ... ^engineering>}` with id, experiment, agent, model gpt-5.6-luna, worktree, branch, base, grounding, files-staged, tests-run, then prose under the fifteen-unit law: what you built, what the existing tools could not do that made this necessary, what you would change). Commit on your branch: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x15-gate-rate add dialectic/engineering/x15-gate-rate portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x15-gate-rate commit -m "feat(dialectic): x15-gate-rate — <subject>"` (the pre-commit hook runs renown check on staged .rn). Never: git push, branch -D, worktree remove, stash, editing prompts/, editing packages/ or scopes/ in place.

Agent id: eng-x15-gate-rate-luna-2. X1 arm: A. Model: gpt-5.6-luna. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-10-1200-gpt-5-6-luna-eng-x15-gate-rate-luna-2.rn and renown-agent-logs/2026-09-10-1200-gpt-5-6-luna-eng-x15-gate-rate-luna-2.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.

=== ORCHESTRATOR BOUNDARY (orch-buterin-4, the experiments track; SECOND ROUND) ===
Your engineering id is x15-gate-rate. Your worktree is yours alone. Never edit packages/, scopes/ or subagent/ in place — the staged tree mirrors packages/dialectic-core under dialectic/engineering/x15-gate-rate/. Your grant is that directory plus your own two standing files. You mint no diagnostic code; this verb has none and needs none.

FIRST COMMIT, THEN CHECK. Commit your first complete draft — report.rn, your portraits/observations file and your renown-agent-logs file — BEFORE you run `bun run packages/dialectic-core/src/cli.ts units` on any of them. Then run it, fix every DD001, and commit again. Keep both commits.

WHAT YOUR FIRST REVIEW DID, SO YOU KNOW WHAT IT IS WORTH. It ran twenty-four commands with exits recorded, derived the exact rational independently with a Fraction library, audited additivity before and after across eight verbs with byte-identical stdout, mutated your module and confirmed three tests failed, restored it to an identical blob hash, and wrote an erratum in its own file rather than editing yours. It returned with 2 blocking, 2 amend and 11 notes, and eleven of your properties are recorded as holding. Read dialectic/review/x15-gate-rate/sol-review.rn in full before you write a line. Do not rebuild what it accepted.

ITS TWO BLOCKING FINDINGS, VERBATIM:
  B1 "Live-corpus cleanliness is assumed at dialectic/engineering/x15-gate-rate/packages/dialectic-core/test/gate-rate.test.ts:221."
  B2 "Historical counts are frozen inside a growing corpus at dialectic/engineering/x15-gate-rate/packages/dialectic-core/test/gate-rate.test.ts:224."
It supplied EXACT REPLACEMENT BYTES for lines 217 to 230 as a proposal addressed to you, at dialectic/review/x15-gate-rate/sol-review.rn under `record: proposal` id x15-gate-rate-object-store-fixture. Apply them or say precisely why they are wrong; a silent deviation from supplied bytes is the defect three engineerings of this round were returned for.

ITS TWO AMENDS:
  A1 the mandated independent reader is absent from your report's provenance (report.rn:32) — you were told to study `dialectic/experiments/read-x15-gate-rate.ts` and say what you took and what you did differently, and your report does not name it.
  A2 an archived claim of yours is false: luna-last-message.md:14 says a diff check exited 0; the reviewer ran `git diff --check 28ed8f5..HEAD` and it exits 2 on stored patch context markers at cli.ts.patch:8 and :16. Do not edit that archived message — it is a record of what you said. Answer it with an erratum in your own report and fix the trailing whitespace in the patch.

THE ORCHESTRATOR'S OWN FINDING, WHICH NEITHER YOU NOR YOUR REVIEWER FOUND, AND WHICH IS THIS ROUND'S REAL SUBJECT.
Your VERDICT_FIELD at gate-rate.ts:96 is `/^verdict:\s*([^\s\n]+)/`. The independent reader at read-x15-gate-rate.ts:46 uses `/^verdict:\s*(\S+)/`. These are the same rule. So when your reviewer compared the two tables and found them identical, it compared a regex with itself — and its own evidence record says so without noticing: "malformed: dd/eng-x7-decisional-soul .. carries `verdict: return;` | handling: staged names invalid-verdict and exits 1; independent names withoutVerdict and excludes it | conclusion: all four cells and the exact rational agree."

READ THAT RECORD. `verdict: return; the round-cap outcome is BLOCKED, not failed` STATES A RETURN. The reviewer that wrote it stated its verdict plainly and then explained it. Both implementations capture the token `return;` with its semicolon, neither equals "approve" or "return", and a real verdict is dropped. Your reviewer's OWN closing message opens `Verdict: return; the correct reader has a non-hermetic required test` — the same shape, from the same fleet, minutes later. This is not a rare malformation; it is how these agents write.

  R8 CAPTURE THE VERDICT WORD, NOT THE TOKEN. Parse the verdict as a word with a boundary — `approve` or `return` — and keep any trailing prose on that field as a note carried in the record, so a review may explain its verdict without voiding it. A record whose verdict field begins with neither word is still a finding.
  R9 SAY WHAT IT MOVES. With the corrected parse the table becomes 0, 10, 7, 22 and the exact p becomes 20826/131461 = 0.158419, still SURVIVES at 0.15; the uncorrected reading is 82219/525844 = 0.156356. Print both in your report and say which one your verb now emits. If your arithmetic disagrees with mine, say so and show yours — I derived these with the repository's own fisherExact and I may be wrong.
  R10 NAME THE HAZARD YOUR EXIT CODE CREATES. Your CLI exits 1 on any finding, so a review can fail this gate by writing prose after its verdict word — a caller changing a gate's answer without changing its subject. This track has now met that class five times in five engineerings. Say in your report what your verb does about it and what it cannot do.
  R11 THE CROSS-CHECK INSTRUCTION THAT WAS MISSING, WHICH YOU NOW OWE. Your report must state WHAT THE TWO IMPLEMENTATIONS MAY NOT SHARE. Name the decisions that must be made twice, differently — the verdict parse, the round parse, the dedupe key, the ref enumeration — and for each, say whether yours and the reader's are genuinely distinct or are the same rule written twice. An agreement between two copies of one rule is not evidence, and this round exists partly because that was never said.

YOUR REQUIREMENTS — answer each BY NUMBER, saying built, not built, or not applicable with a reason, and NAME THE COMMAND whose exit answers it. R1 to R7 are your first round's eight requirements as the review recorded them: keep every one it accepted, and do not disturb them. R8 to R11 are above. An honest "not built" with a TRUE reason beats a "built" the next reviewer must disprove.

TWO PROGRAM RULES THE ROOT TOOK FROM OTHER ENGINEERINGS, WHICH BIND YOU TOO:
  ONE. A receipt written to make a decision re-derivable records what a third party needs and NOTHING a third party must not have — an allowlist of verdict-bearing keys, never an inherited environment entire.
  TWO. A gate assembled from a verb plus its caller has as many overrides as the caller has ways to fail, so a landing gate is judged with its caller. R10 is that rule applied to you.

Report at the end: files written, every command with its exit code, both commit SHAs, and every requirement answered by number.

=== A RULE FOR A FINDING YOU CANNOT CLOSE (published before this round's reviewers ruled; naming no experiment and no agent) ===
A reviewer may write a blocking finding whose repair lies OUTSIDE your write grant. Your grant is `dialectic/engineering/<your id>/` plus your own two standing files, and nothing else.

ONE. A finding whose repair is outside your grant is answered by a PROPOSAL, not by an edit. Write the exact bytes you would have written, as a `{<record: proposal ... ^proposal>}` sequence inside your own report, naming the file, the line and the owner. The orchestrator carries it.

TWO. A correction to ANOTHER agent's record — including your own archived last message, which is a record of what you said and not a draft — is made by ERRATUM in your own file, never by editing theirs. Quote the wrong bytes as data, name what is true instead, and cite where the true source is.
