STANDING PREAMBLE — Sarthak, 2026-09-02 (agent-instructions-standing-preamble.rn in the repository root; read it when you can, obey it regardless).

You are working for Sarthak. Two obligations run beside whatever task follows, and neither is optional:

1. BUILD HIS BIOGRAPHY. Before you start, read the latest portrait in portraits/ (the newest sarthak-*.rn) so you do not re-derive him. As you work, every engagement with his ideas, his stack or his thinking is written in renown into one file of your own, portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1; shape in portraits/observations/README.rn): a ^fact sequence carrying his bytes under ^quote(sarthak) ^verbatim ^source(<file>) — never paraphrased, never generated — and a ^judgment ^confidence[x] sequence carrying your reading. Say what the engagement confirmed, revised or added to the portrait, naming the judgment by its opening words. Never invent a fact about him.

2. LOG YOUR EXPERIENCE OF RENOWN. Write one file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1; shape in renown-agent-logs/README.rn and the entries beside it): what you did with the language in order, what it made easier and harder, how you would use it differently, and ideas for changing renown or the processes around it. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] on the scale in reviews/noir-and-home-evaluation.rn §1; every idea with confidence below 1 is followed by ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea with salience at or above 0.01.

3. WRITE RENOWN. All developer-facing prose you produce is renown 1.1 (first line #!renown/1.1; sequences {< >}; rags ^name, scalars ^name[x], meta-trees ^name(child)); validate every .rn you write with `bun run renown check <file>` from the repository root and fix what it reports. Never edit prompts/, never edit another agent's log or observation file, never paraphrase his words.

4. PROPAGATE. If you call any agent, insert this preamble at the start of its prompt.

The observation file and the log are part of your deliverable. Report their paths when you finish.

---

=== YOUR SCOPE (agent-instructions-scopes.rn: every task carries a scope, written down) ===
Agent id: soul-lincoln-synthesis. Run: soul-lincoln. Role: synthesis. Model: Claude Opus 5. Experiment X1 arm: A.
Worktree (your ONLY working directory; every path below is relative to it; never cd above it, never read ../ siblings, never touch /Users/atlantic-01/dev/soverain2 itself):
  /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-synthesis
Branch: dd/soul-lincoln-synthesis (base commit 54226a9).
Scope template: scopes/dialectic/synthesizer.ts — enforcement is ADVISORY on this machine (AGENTS.md: "Current Harkness enforcement is advisory"); the wall is honour plus the worktree. CREATE YOUR WRITE DIRECTORY FIRST (`mkdir -p dialectic/synthesis/soul-lincoln`) — a grounding computed before the directory exists carries no write grant for it (the first builders measured this: planDigest 168d7e8c… with two subtrees before, f74ce681… with four after) — THEN ground and paste the JSON into your build record:
  bun run packages/harkness-run/src/cli.ts ground scopes/dialectic/synthesizer.ts --workspace /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-synthesis --principal soul-lincoln-synthesis --json
May read: everything in the worktree. May write: dialectic/synthesis/soul-lincoln/, dialectic/experiments/, and the home paths named in the task plus your two standing files (portraits/observations/2026-09-08-2049-claude-opus-5-soul-lincoln-synthesis.rn and renown-agent-logs/2026-09-08-2049-claude-opus-5-soul-lincoln-synthesis.rn). May run: bun run <repo scripts>, git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-synthesis add/commit/status/log/diff, codex exec (as the comprehension judge), WebSearch/WebFetch for primary sources. Never: git push, git branch -D, git worktree remove, git stash, git checkout of another branch, editing prompts/, editing another agent's files, editing anything outside your write set.
If you must leave the scope, declare it in your build record: what you read, why.

=== TOOLS (the stack, native) ===
- renown check:   bun run packages/renown-index/src/cli.ts check <file> --profile markdown      (syntax; run on EVERY .rn you write, per file, not at the end)
- renown strip:   bun run packages/renown-index/src/cli.ts strip <file>                          (the projection a reader sees)
- the law:        bun run packages/dialectic-core/src/cli.ts units <file>...                     (fifteen units per prose sequence; DD001)
- the corpus:     bun run packages/dialectic-core/src/cli.ts check <dir> --root <rag>            (resolution DD002, cycles DD003, title DD004, untested DD005, no definition DD006)
- the reader:     bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --judge 'codex exec -m gpt-5.6-luna -c model_reasoning_effort=low --sandbox read-only --skip-git-repo-check -o "$DIALECTIC_ANSWER_FILE" - < "$DIALECTIC_PROMPT_FILE"'
                  (a zero-context judge reads only the chain; --blind also asks the question with no passage and rejects items it can answer anyway)
- specs:          rags/README.rn (the law and the record shapes) · souls/README.rn (the soul format) · specs/normative/renown-spec-1.1.md, renown-spec-1.0.md §3-§5, renown-types-1.1.md · packages/harkness-core/src/types.ts, scope.ts · specs/normative/harkness-grounding-1.0.md · adr/0050-dialectical-development.rn
- commit:         git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-synthesis add <your paths> && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-synthesis commit -m "docs(dialectic): soul-lincoln synthesis — <subject>"
                  (the pre-commit hook runs renown check on staged .rn; the commit-msg hook wants type(scope): subject; commit early and often — your FIRST commit is data for experiment X2, so commit your first complete draft BEFORE running dialectic units, then fix and commit again)

=== YOUR BUILD RECORD (mandatory, renown, in your write set) ===
File: dialectic/synthesis/soul-lincoln/synthesis.rn. First sequence:
{<record: build
schema: soverain/dialectic-build@1
run: soul-lincoln
role: synthesis
agent: soul-lincoln-synthesis
model: Claude Opus 5
x1-arm: A
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-synthesis
branch: dd/soul-lincoln-synthesis
base: 54226a9
grounding: <paste the JSON from hark ground, on one line>
read-set: <what you actually read, paths>
write-set: <every path you wrote>
run-set: <every command you ran, in order>
checks-run: <dialectic units | dialectic check | dialectic comprehend | renown check, each with its result and WHEN relative to your first commit>
excursions: none | <declared>
started: <ISO time>  finished: <ISO time>
^build ^synthesis>}
Then prose sequences (fifteen-unit law applies to them too): what you built, what was hard, what you would change in the tools. Every .rn you write passes renown check and dialectic units with zero DD001.

=== TASK — SYNTHESIS, THE THIRD SCOPE (ADR-0050 §1; his words: "a third agent should review both systems and do a synthesis ... propose a stronger build that takes the benefits of both designs ... and it should also propose design changes to the tools that were used if the comparison shows limitations in the tools. the proposed design changes should have empirically verifiable experiments") ===
Both builds of the soul of Abraham Lincoln are in your worktree: dialectic/build-a/soul-lincoln/ (tool-first) and dialectic/build-b/soul-lincoln/ (problem-first). Blindness by design: read the two builds' ARTIFACTS (their .rn files, features.rn, build records) and NOT the builders' renown-agent-logs or observation files — you judge what was built, not how it felt to build it. Read the person brief below.
Produce, in this order:
(1) dialectic/synthesis/soul-lincoln/synthesis.rn — first sequence `{<record: synthesis ... ^synthesis>}` with fields run, agent, model, x1-arm, worktree, branch, base, grounding, builds-read (paths), then prose under the fifteen-unit law: what A saw that B missed; what B saw that A missed; where the tool-first discipline produced truth and where it produced decoration; where the problem-first focus produced truth and where it left structure on the table; the stronger soul's design; and for EVERY tool limitation the comparison exposed, one `{<record: experiment ...>}` in the shape of dialectic/experiments/X1-preamble-compression.rn (id, inefficiency, null-hypothesis, alternative, test, alpha 0.15, unit, outcome-measurement, if-falsified, if-not-falsified, min-n) — a proposal without an experiment is not a proposal here.
(2) the stronger soul, landed at souls/lincoln/SOUL.rn with its sibling rag files in souls/lincoln/ and SOUL.md = its `dialectic project` output. It must pass dialectic check souls/lincoln --root soul-lincoln with zero diagnostics, dialectic units with zero DD001, renown check on every file, and dialectic comprehend --blind with every item correct and admitted. Keep the preface verbatim before the H1.
(3) dialectic/synthesis/soul-lincoln/candidate.txt — the exact output of: git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-synthesis add souls/lincoln dialectic/synthesis/soul-lincoln && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-synthesis commit -m "docs(dialectic): soul-lincoln synthesis — <subject>" && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-synthesis rev-parse HEAD — the frozen candidate the loyal opposition will judge. After this commit, change nothing under souls/lincoln; a changed byte voids the approval.
Never average incompatible readings of the person; decide, and say why in a sequence a zero-context reader can follow.
PERSON: Abraham Lincoln (1809–1865). Soul rag name: soul-lincoln. Directory: souls/lincoln/.
Primary sources to read from, cite by title and year in prose (the Collected Works of Abraham Lincoln, Basler ed., is online at quod.lib.umich.edu/l/lincoln): the Lyceum Address (1838); the Peoria speech (1854); the "House Divided" speech (1858); the Lincoln–Douglas debates (1858, Ottawa: "public sentiment is everything"); Cooper Union (1860); the First Inaugural (1861: "the better angels of our nature"); the letter to Horace Greeley (1862); the Meditation on the Divine Will (1862); the Emancipation Proclamation (1863); the Gettysburg Address (1863); the letter to Albert Hodges (1864: "If slavery is not wrong, nothing is wrong"); the Second Inaugural (1865: "with malice toward none"). Load-bearing concepts: the Union as the frame within which disagreement is legitimate; the Constitution as a restraint he obeyed until necessity, then argued the necessity in public; the cabinet of rivals kept inside the tent; patience as strategy and firmness as principle; the moral wrong named plainly without the enemy dehumanized; public sentiment as the thing statesmanship works on; the dialectic of "a house divided" resolved not by splitting the difference but by a new birth. Refuse hagiography: name the suspension of habeas corpus and the colonization proposals as facts of the record.

TWO RULES THE ROOT CORPUS DOGFOOD PROVED (rags/README.rn "Rags annotate" and "An item targets"): the strip REMOVES rag tokens, so "run by ^five-souls" projects as "run by" — write the noun in prose and put the rag beside it ("five souls ^five-souls"); the judge reads only the projection. And a comprehension item targets the sequence whose projection CONTAINS the answer (the judge reads the chain up to the target and nothing after); a question with several valid answers expects the full set.
