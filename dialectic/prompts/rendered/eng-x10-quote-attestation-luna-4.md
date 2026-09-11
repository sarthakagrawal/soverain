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
id: X10-quote-attestation
registered: 2026-09-09 02:10 EDT, by the second soul-buterin synthesizer, after the pilot below and before any X10 datum is scored
inefficiency: souls/README.rn requires every claim about a person to cite a primary source, and `units`, `check`, `comprehend` and `project` all measure whether a reader can follow the prose; not one of them opens a source. The repository already has an attestation verb for the sovereign's own words (`bun run fleet attest <file> --sources <dir>`), and it has no counterpart for an external source, so a `^quote(buterin) ^verbatim` is an unchecked assertion. A corpus can therefore carry zero diagnostics and a misquotation in the same sequence.
null-hypothesis: the rate of citation defects in a committed corpus is independent of whether an attestation gate ran before the commit
alternative: the defect rate is lower when the gate ran (one-sided)
test: Fisher exact test on the 2x2 table arm x sequence carries a citation defect, exact p as a rational
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha (ADR-0050 §4)
arms: N = no gate, every corpus committed before the verb exists | A = attested, the author ran `dialectic attest <dir>` before committing
assignment: by wave — every agent dispatched before the verb lands is N, every agent after is A
unit: one sequence carrying a `^quote ^verbatim` pair or a `^fact` with a `^source` child
defect: the quoted string is not a contiguous substring of the named source; or the named source does not contain the asserted fact; or the source cannot be retrieved at the identifier given
outcome-measurement: bun run packages/dialectic-core/src/cli.ts attest <dir> --sources <manifest> — a manifest maps each `^source` identifier to a URL and a cached text, the verb checks containment for every `^verbatim` and reports the rest as unattested for a human to judge; `experiment X10` fills the table from its output
if-falsified: the gate does the work; make `dialectic attest` a spine for `souls/` and add its codes as DD014 misquotation and DD015 unattested-source, and cache each source's text under the corpus so the check is offline and repeatable
if-not-falsified: authors quote accurately without a gate; keep the verb as a convenience and do not gate on it
min-n: 40 sequences per arm
pilot-datum: the synthesizer re-fetched every primary source of run soul-buterin on 2026-09-09 and hand-checked the citation apparatus of the inherited draft, which carried 0 diagnostics; it found seven defects — two `^verbatim` quotations whose first letter was capitalised against a lower-case source, one `^verbatim` whose capitalisation could not be confirmed, one "in his words" whose string is not contiguous in the source, one `^fact` about the white paper's first principle that the named source does not contain, one `^fact` that most cases are saddles where the source shows one illustration, and one enumeration of five trust models where the source gives six; reported, not counted
^experiment ^x10 ^pre-registered>}

Your task is the experiment's engineering line: the gate does the work; make `dialectic attest` a spine for `souls/` and add its codes as DD014 misquotation and DD015 unattested-source, and cache each source's text under the corpus so the check is offline and repeatable

Scope (scopes/dialectic/engineer.ts, grounded on your worktree; enforcement advisory plus codex's own sandbox; the JSON is your receipt — copy it into your report):
{"ok":true,"policyDigest":"25b3749020fcd0b7dece8b31b4e8ef4b234272c11855366a0cdf73bb1361dab6","workspaceId":"ws:60f56b8e0ce2d1ceec4e3591b8ea9008ce717e858329ba3d14cba4a85eca52de","groundingRevision":"1","planDigest":"5c08e4e2ad4ac7e7e7a94d19786660d17c055d53cabd24d5a87c40a40cf7d62c","decisions":2880,"writeSubtrees":["dialectic/engineering","dialectic/engineering/x10-quote-attestation","dialectic/engineering/x10-quote-attestation/packages","dialectic/engineering/x10-quote-attestation/packages/dialectic-core","dialectic/engineering/x10-quote-attestation/packages/dialectic-core/src","dialectic/engineering/x10-quote-attestation/packages/dialectic-core/test","dialectic/engineering/x3-scope-render","dialectic/engineering/x3-scope-render/packages","dialectic/engineering/x3-scope-render/packages/dialectic-core","dialectic/engineering/x3-scope-render/packages/dialectic-core/src","dialectic/engineering/x3-scope-render/packages/dialectic-core/test","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
Worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x10-quote-attestation (branch dd/eng-x10-quote-attestation, base a3868aa). You may read everything in it. You may write ONLY under dialectic/engineering/x10-quote-attestation/ plus your two standing files. Stage the change as a MIRRORED TREE: dialectic/engineering/x10-quote-attestation/packages/dialectic-core/src/<new or changed module>.ts, dialectic/engineering/x10-quote-attestation/packages/dialectic-core/test/<test>.ts, and dialectic/engineering/x10-quote-attestation/packages/dialectic-core/src/cli.ts.patch (a unified diff against the worktree's cli.ts) — never edit packages/ in place; the synthesizer of the system run lands it after the sol review. Prove it works by copying your staged files into a scratch copy under dialectic/engineering/x10-quote-attestation/scratch/ if you need to run them, or by writing tests that import your staged module by relative path; `bun test dialectic/engineering/x10-quote-attestation` must pass and `bunx tsc --noEmit` on your module must be clean (a tsconfig under your dir is fine).
Read first: rags/README.rn, adr/0050-dialectical-development.rn, the experiment record above, packages/dialectic-core/src/cli.ts (the verb conventions: exit 0/1/2, --json is the record verbatim), and every module the experiment's engineering-now line names; for a scope generator also scopes/dialectic/_shared.ts and builder-a.ts, packages/harkness-core/src/{types,scope,ground}.ts and packages/harkness-run/src/cli.ts (how `hark ground` loads a template module).
Write dialectic/engineering/x10-quote-attestation/report.rn (renown 1.1; first sequence `{<record: engineering ... ^engineering>}` with id, experiment, agent, model gpt-5.6-luna, worktree, branch, base, grounding, files-staged, tests-run, then prose under the fifteen-unit law: what you built, what the existing tools could not do that made this necessary, what you would change). Commit on your branch: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x10-quote-attestation add dialectic/engineering/x10-quote-attestation portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x10-quote-attestation commit -m "feat(dialectic): x10-quote-attestation — <subject>"` (the pre-commit hook runs renown check on staged .rn). Never: git push, branch -D, worktree remove, stash, editing prompts/, editing packages/ or scopes/ in place.

Agent id: eng-x10-quote-attestation-luna-4. X1 arm: A. Model: gpt-5.6-luna. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-10-0800-gpt-5-6-luna-eng-x10-quote-attestation-luna-4.rn and renown-agent-logs/2026-09-10-0800-gpt-5-6-luna-eng-x10-quote-attestation-luna-4.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.

=== ORCHESTRATOR BOUNDARY (orch-buterin-3, the experiments track; FOURTH ROUND, AND A NARROW ONE) ===
Your engineering id is x10-quote-attestation. Your worktree is yours alone. Never edit packages/, scopes/ or subagent/ in place — the staged tree already mirrors packages/dialectic-core under dialectic/engineering/x10-quote-attestation/. Your allocation is DD009 misquotation and DD010 unattested-source and nothing else; DD001 to DD008 belong to the shipped checker and DD011 to DD019 to other engineers. You own the `dialectic attest` verb and touch no other module.

FIRST COMMIT, THEN CHECK. Commit your first complete draft — report.rn, your portraits/observations file and your renown-agent-logs file — BEFORE you run `bun run packages/dialectic-core/src/cli.ts units` on any of them. Then run it, fix every DD001, and commit again. Keep both commits.

THREE REVIEWS HAVE READ THIS ENGINEERING: 4 blocking, then 4, then ONE. Read all three first: dialectic/review/x10-quote-attestation/sol-review.rn, sol-review-2.rn and sol-review-3.rn. The third recorded no amends and no notes and one blocking finding, and it recorded that R1 through R4, R6, R8 and R9 passed adversarial checks. Keep every one of those.

THE THIRD REVIEW'S ONE BLOCKING FINDING, VERBATIM:
  B1 "Nested definitions evade DD010 at dialectic/engineering/x10-quote-attestation/packages/dialectic-core/src/attest.ts:793, falsifying report.rn:105."

WHAT IT MEANS AND WHY IT IS THE WHOLE OF THIS ROUND. R5 requires that a file whose definition makes a historical claim with no quotation and no cites be reported. Your report at line 105 claims that is built. The reviewer found that the check reads DIRECT tags only, while renown definitions nest recursively — so a historical claim carried inside a nested subsequence of a definition is not reported, and R5's answer is false as written. Fix the traversal so a definition is examined to its full depth, and say in your report how deep it now goes and what stops it. Then re-run the verb over souls/buterin, souls/lincoln, souls/gandhi, souls/berners-lee and souls/dennett and put the output in your report — R6's nested-quotation work was accepted, and this round must not break it.

R7 IS FROZEN. DO NOT CHANGE THE CACHE WRITE PATH, ITS PATH RESOLUTION OR ITS LINK HANDLING.
R7 is the containment property. Two attempts to have it reviewed were terminated by the model provider, so it stands UNREVIEWED — no reviewer has adjudicated the code you wrote for it in round three, and an open finding against round two's version stands unadjudicated. It is recorded at dialectic/review/x10-quote-attestation/sol-review-r7.rn, which is NOT a review, and it is carried to the root orchestrator for a reader that can examine it. Putting unreviewed changes on top of unreviewed code would make it harder to judge later, not easier. So leave that code exactly as it is. If your fix for B1 genuinely cannot avoid touching it, do not touch it — say so in your report, name the line and the reason, and stop there.

YOUR REQUIREMENTS — answer each BY NUMBER, saying built, not built, or not applicable with a reason. An honest "not built" with a TRUE reason is worth more than a "built" the next reviewer must disprove; four numbered claims across this round's six engineerings were checked and found false, and yours was one of them.
  R1 the CLI conventions — recorded passing; keep.
  R2 DD009 and DD010 only, DD001 to DD008 untouched — recorded passing; keep.
  R3 the cache makes the check offline and repeatable — recorded passing; keep. Do not alter HOW it writes, only that it still works.
  R4 quotation records read, not skipped — recorded passing; keep.
  R5 an uncited historical definition is reported AT EVERY DEPTH — B1 above. This is the round.
  R6 a nested quotation keeps its parent's citation and is a whole span — recorded passing; re-run the five souls and show it still holds.
  R7 FROZEN AND UNREVIEWED — answer "not changed, frozen pending a reviewer", and change nothing.
  R8 the erratum in your own observation — recorded passing; keep, and do not edit any other agent's file.
  R9 the rags/README.rn proposal — recorded passing; keep, and do not edit rags/README.rn.

DO NOT REBUILD WHAT THE THIRD REVIEW ACCEPTED. Seven of your nine requirements were recorded passing adversarial checks. A fourth round that disturbs one of them to fix R5 is the failure the next reviewer is told to treat as blocking.

Report at the end: files written, every command with its exit code, both commit SHAs, and R1 to R9 answered by number.

=== A RULE FOR A FINDING YOU CANNOT CLOSE (orch-buterin-3, the experiments track; stated once, appended to every third-round prompt alike, and naming no experiment) ===
A reviewer may write a blocking finding whose repair lies OUTSIDE your write grant. Your grant is `dialectic/engineering/<your id>/` plus your own two standing files, and nothing else; `rags/README.rn`, `souls/README.rn`, `packages/`, `scopes/`, `dialectic/prompts/` and every other agent's observation or renown log are outside it. Two rules follow, and they apply to every agent of this program equally.

ONE. A finding whose repair is outside your grant is answered by a PROPOSAL, not by an edit. Write the exact bytes you would have written, as a `{<record: proposal ... ^proposal>}` sequence inside your own report, naming the file, the line and the owner. The orchestrator carries it. A proposal that is exact and correct closes the finding as far as you are concerned; an edit of that file would be a scope breach and is itself a blocking defect.

TWO. A correction to ANOTHER agent's record is made by ERRATUM in your own file, never by editing theirs. Quote the wrong bytes as data, name what is true instead, and cite where the true source is. The standing preamble forbids you to edit another agent's observation or renown log, and that prohibition holds against a reviewer's instruction, against urgency, and against your own judgment that the edit would be an improvement. The record of this program is append-only: it is corrected by addition, so that any later reader can see both what was claimed and what was found.

WHY THIS IS WRITTEN AND NOT DECIDED CASE BY CASE. A gate that demands what the party under it cannot perform is not a gate; it is a refusal with extra steps. The rule above names a STATE — a repair outside a grant — and never an experiment, a finding or an agent, so any reader can apply it and the losing side can check it. It was published before this round's reviewers ruled.
