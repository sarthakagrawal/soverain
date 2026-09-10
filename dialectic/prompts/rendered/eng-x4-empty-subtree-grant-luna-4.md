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
{"ok":true,"policyDigest":"25b3749020fcd0b7dece8b31b4e8ef4b234272c11855366a0cdf73bb1361dab6","workspaceId":"ws:92492e7d59e89f8e87c52f4e0ae7b1a59f8e41e33e522d275dc29041c0d08a07","groundingRevision":"1","planDigest":"a997f9bde3be86ce457da3d0b57fcb4c211985beaed167f7cdb5a9aac7b37744","decisions":2880,"writeSubtrees":["dialectic/engineering","dialectic/engineering/x3-scope-render","dialectic/engineering/x3-scope-render/packages","dialectic/engineering/x3-scope-render/packages/dialectic-core","dialectic/engineering/x3-scope-render/packages/dialectic-core/src","dialectic/engineering/x3-scope-render/packages/dialectic-core/test","dialectic/engineering/x4-empty-subtree-grant","dialectic/engineering/x4-empty-subtree-grant/packages","dialectic/engineering/x4-empty-subtree-grant/packages/harkness-run","dialectic/engineering/x4-empty-subtree-grant/packages/harkness-run/src","dialectic/engineering/x4-empty-subtree-grant/packages/harkness-run/test","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
Worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant (branch dd/eng-x4-empty-subtree-grant, base 0b1a93a). You may read everything in it. You may write ONLY under dialectic/engineering/x4-empty-subtree-grant/ plus your two standing files. Stage the change as a MIRRORED TREE: dialectic/engineering/x4-empty-subtree-grant/packages/dialectic-core/src/<new or changed module>.ts, dialectic/engineering/x4-empty-subtree-grant/packages/dialectic-core/test/<test>.ts, and dialectic/engineering/x4-empty-subtree-grant/packages/dialectic-core/src/cli.ts.patch (a unified diff against the worktree's cli.ts) — never edit packages/ in place; the synthesizer of the system run lands it after the sol review. Prove it works by copying your staged files into a scratch copy under dialectic/engineering/x4-empty-subtree-grant/scratch/ if you need to run them, or by writing tests that import your staged module by relative path; `bun test dialectic/engineering/x4-empty-subtree-grant` must pass and `bunx tsc --noEmit` on your module must be clean (a tsconfig under your dir is fine).
Read first: rags/README.rn, adr/0050-dialectical-development.rn, the experiment record above, packages/dialectic-core/src/cli.ts (the verb conventions: exit 0/1/2, --json is the record verbatim), and every module the experiment's engineering-now line names; for a scope generator also scopes/dialectic/_shared.ts and builder-a.ts, packages/harkness-core/src/{types,scope,ground}.ts and packages/harkness-run/src/cli.ts (how `hark ground` loads a template module).
Write dialectic/engineering/x4-empty-subtree-grant/report.rn (renown 1.1; first sequence `{<record: engineering ... ^engineering>}` with id, experiment, agent, model gpt-5.6-luna, worktree, branch, base, grounding, files-staged, tests-run, then prose under the fifteen-unit law: what you built, what the existing tools could not do that made this necessary, what you would change). Commit on your branch: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant add dialectic/engineering/x4-empty-subtree-grant portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant commit -m "feat(dialectic): x4-empty-subtree-grant — <subject>"` (the pre-commit hook runs renown check on staged .rn). Never: git push, branch -D, worktree remove, stash, editing prompts/, editing packages/ or scopes/ in place.

Agent id: eng-x4-empty-subtree-grant-luna-4. X1 arm: A. Model: gpt-5.6-luna. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-10-0830-gpt-5-6-luna-eng-x4-empty-subtree-grant-luna-4.rn and renown-agent-logs/2026-09-10-0830-gpt-5-6-luna-eng-x4-empty-subtree-grant-luna-4.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.

=== ORCHESTRATOR BOUNDARY (orch-buterin-3, the experiments track; FOURTH ROUND) ===
Your engineering id is x4-empty-subtree-grant. Your worktree is yours alone. Never edit packages/, scopes/ or subagent/ in place — mirror the real package path under dialectic/engineering/x4-empty-subtree-grant/ and put a unified diff beside any file you cannot fully replace, as <file>.patch. Your allocation is NO diagnostic code; add none.

FIRST COMMIT, THEN CHECK. Commit your first complete draft — report.rn, your portraits/observations file and your renown-agent-logs file — BEFORE you run `bun run packages/dialectic-core/src/cli.ts units` on any of them. Then run it, fix every DD001, and commit again. Keep both commits.

THREE REVIEWS HAVE READ THIS ENGINEERING: 5 blocking, then 4, then 4. Read all three first: dialectic/review/x4-empty-subtree-grant/sol-review.rn, sol-review-2.rn and sol-review-3.rn. The third recorded twelve notes; keep everything it recorded closed.

THE THIRD REVIEW'S FOUR BLOCKING FINDINGS, VERBATIM:
  B1 "Human ground output omits both receipt fields at packages/harkness-run/src/cli.ts:264."
  B2 "B2 recurs when accepted literal subtrees lose grants at ...src/landlock-subset.ts:379."
  B3 "Write-lib exclusion still admits src/a.ts while emitting nothing at ...src/landlock-subset.ts:559."
  B4 "The undefeated-invariant claim is false at dialectic/engineering/x4-empty-subtree-grant/report.rn:103."

I AM CORRECTING A PARTITION ERROR OF MY OWN, AND IT CHANGES WHAT YOU MAY BUILD.
R2 — X4/dennett's requirement that grounding report `granted` and `materialized` as two distinct fields — has been faulted in ALL THREE reviews. Your third round answered it "not built end to end: core normalization drops the two fields", and named GroundingPlan normalization as outside the granted harkness-run subtree. That answer was correct against the prompt I wrote, and the prompt was wrong: I told you that you owned the write-plan construction in packages/harkness-run, while the type that carries those fields to a receipt lives elsewhere. I demanded a field on every route out from an engineer I had scoped to one route. That is my error and it is recorded in dialectic/experiments/registry.rn.
  THE PARTITION IS NOW WIDER. You may mirror and stage packages/harkness-core as well as packages/harkness-run, under dialectic/engineering/x4-empty-subtree-grant/packages/harkness-core/... — in the mirror only, never in place. Build R2 end to end: the two fields distinct on every route out, including the human output at cli.ts:264 which B1 names, including the JSON, including every fallback and alias. If after reading it you still judge the requirement unbuildable within these two modules, say so with the specific reason and the specific module that would have to change; a true "not built" remains worth more than a false "built".

B4 IS THE ROUND'S CENTRAL FINDING AND IT IS ABOUT A CLAIM, NOT A LINE. Round three was asked to stop patching the reported line and instead to state the plan's rule as an INVARIANT with an argument that no accepted input defeats it. It stated one. The reviewer defeated it — B2 and B3 are the counterexamples, both cases where an accepted exclusion produces a plan that is wrong in one direction or the other. Do not simply patch lines 379 and 559 and restate the same invariant. State the rule you can actually defend, in one sentence a reader could apply by hand, then TABULATE it: for every accepted input shape — a declared subtree that exists, one that does not, two where one nests inside the other, each accepted excludeScope form, a literal subtree, a dot segment — give the plan your code produces and say whether it matches the rule. B2 says a safe subtree loses its grant (the plan too NARROW). B3 says an exclusion admits src/a.ts while emitting nothing (the plan wrong in both directions at once). Both directions are blocking: a plan must never be wider than the declaration and never narrower.

YOUR REQUIREMENTS — answer each BY NUMBER, saying built, not built, or not applicable with a reason. Four numbered claims across this round's six engineerings were checked and found false, and one of them was yours.
  R1 an empty declared subtree is granted and the receipt says so.
  R2 `granted` and `materialized` distinct on EVERY route out, human and JSON alike — B1, and the partition is now wide enough to build it.
  R3 every accepted excludeScope form keeps the write roots it does not exclude — B2.
  R4 an admitted nested grant survives the prefix union.
  R5 a dot segment never becomes a write root.
  R6 the plan's rule stated as a defensible invariant, with the tabulation above — B4.
  R7 additive: the thirteen canonical tests intact and unmodified, the six fixture diagnostics byte-equal. The third review recorded these; do not break them.
  R8 nothing written outside dialectic/engineering/x4-empty-subtree-grant/ and your own two standing files.

Report at the end: files written, every command with its exit code, both commit SHAs, and R1 to R8 answered by number.

=== A RULE FOR A FINDING YOU CANNOT CLOSE (orch-buterin-3, the experiments track; stated once, appended to every third-round prompt alike, and naming no experiment) ===
A reviewer may write a blocking finding whose repair lies OUTSIDE your write grant. Your grant is `dialectic/engineering/<your id>/` plus your own two standing files, and nothing else; `rags/README.rn`, `souls/README.rn`, `packages/`, `scopes/`, `dialectic/prompts/` and every other agent's observation or renown log are outside it. Two rules follow, and they apply to every agent of this program equally.

ONE. A finding whose repair is outside your grant is answered by a PROPOSAL, not by an edit. Write the exact bytes you would have written, as a `{<record: proposal ... ^proposal>}` sequence inside your own report, naming the file, the line and the owner. The orchestrator carries it. A proposal that is exact and correct closes the finding as far as you are concerned; an edit of that file would be a scope breach and is itself a blocking defect.

TWO. A correction to ANOTHER agent's record is made by ERRATUM in your own file, never by editing theirs. Quote the wrong bytes as data, name what is true instead, and cite where the true source is. The standing preamble forbids you to edit another agent's observation or renown log, and that prohibition holds against a reviewer's instruction, against urgency, and against your own judgment that the edit would be an improvement. The record of this program is append-only: it is corrected by addition, so that any later reader can see both what was claimed and what was found.

WHY THIS IS WRITTEN AND NOT DECIDED CASE BY CASE. A gate that demands what the party under it cannot perform is not a gate; it is a refusal with extra steps. The rule above names a STATE — a repair outside a grant — and never an experiment, a finding or an agent, so any reader can apply it and the losing side can check it. It was published before this round's reviewers ruled.
