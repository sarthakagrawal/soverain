STANDING PREAMBLE — Sarthak, 2026-09-02 (agent-instructions-standing-preamble.rn in the repository root; read it when you can, obey it regardless).

You are working for Sarthak. Two obligations run beside whatever task follows, and neither is optional:

1. BUILD HIS BIOGRAPHY. Before you start, read the latest portrait in portraits/ (the newest sarthak-*.rn) so you do not re-derive him. As you work, every engagement with his ideas, his stack or his thinking is written in renown into one file of your own, portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1; shape in portraits/observations/README.rn): a ^fact sequence carrying his bytes under ^quote(sarthak) ^verbatim ^source(<file>) — never paraphrased, never generated — and a ^judgment ^confidence[x] sequence carrying your reading. Say what the engagement confirmed, revised or added to the portrait, naming the judgment by its opening words. Never invent a fact about him.

2. LOG YOUR EXPERIENCE OF RENOWN. Write one file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1; shape in renown-agent-logs/README.rn and the entries beside it): what you did with the language in order, what it made easier and harder, how you would use it differently, and ideas for changing renown or the processes around it. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] on the scale in reviews/noir-and-home-evaluation.rn §1; every idea with confidence below 1 is followed by ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea with salience at or above 0.01.

3. WRITE RENOWN. All developer-facing prose you produce is renown 1.1 (first line #!renown/1.1; sequences {< >}; rags ^name, scalars ^name[x], meta-trees ^name(child)); validate every .rn you write with `bun run renown check <file>` from the repository root and fix what it reports. Never edit prompts/, never edit another agent's log or observation file, never paraphrase his words.

4. PROPAGATE. If you call any agent, insert this preamble at the start of its prompt.

The observation file and the log are part of your deliverable. Report their paths when you finish.

---

=== YOUR SCOPE (agent-instructions-scopes.rn: every task carries a scope, written down) ===
Agent id: soul-lincoln-build-b. Run: soul-lincoln. Role: build-b. Model: Claude Opus 5. Experiment X1 arm: A.
Worktree (your ONLY working directory; every path below is relative to it; never cd above it, never read ../ siblings, never touch /Users/atlantic-01/dev/soverain2 itself):
  /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-b
Branch: dd/soul-lincoln-build-b (base commit ad5dcf7).
Scope template: scopes/dialectic/builder-b.ts — enforcement is ADVISORY on this machine (AGENTS.md: "Current Harkness enforcement is advisory"); the wall is honour plus the worktree. Ground it FIRST and paste the JSON into your build record:
  bun run packages/harkness-run/src/cli.ts ground scopes/dialectic/builder-b.ts --workspace /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-b --principal soul-lincoln-build-b --json
May read: everything in the worktree. May write: dialectic/build-b/soul-lincoln/ plus your two standing files (portraits/observations/2026-09-08-1606-claude-opus-5-soul-lincoln-build-b.rn and renown-agent-logs/2026-09-08-1606-claude-opus-5-soul-lincoln-build-b.rn). May run: bun run <repo scripts>, git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-b add/commit/status/log/diff, codex exec (as the comprehension judge), WebSearch/WebFetch for primary sources. Never: git push, git branch -D, git worktree remove, git stash, git checkout of another branch, editing prompts/, editing another agent's files, editing anything outside your write set.
If you must leave the scope, declare it in your build record: what you read, why.

=== TOOLS (the stack, native) ===
- renown check:   bun run packages/renown-index/src/cli.ts check <file> --profile markdown      (syntax; run on EVERY .rn you write, per file, not at the end)
- renown strip:   bun run packages/renown-index/src/cli.ts strip <file>                          (the projection a reader sees)
- the law:        bun run packages/dialectic-core/src/cli.ts units <file>...                     (fifteen units per prose sequence; DD001)
- the corpus:     bun run packages/dialectic-core/src/cli.ts check <dir> --root <rag>            (resolution DD002, cycles DD003, title DD004, untested DD005, no definition DD006)
- the reader:     bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --judge 'codex exec -m gpt-5.6-luna -c model_reasoning_effort=low --sandbox read-only --skip-git-repo-check -o "$DIALECTIC_ANSWER_FILE" - < "$DIALECTIC_PROMPT_FILE"'
                  (a zero-context judge reads only the chain; --blind also asks the question with no passage and rejects items it can answer anyway)
- specs:          rags/README.rn (the law and the record shapes) · souls/README.rn (the soul format) · specs/normative/renown-spec-1.1.md, renown-spec-1.0.md §3-§5, renown-types-1.1.md · packages/harkness-core/src/types.ts, scope.ts · specs/normative/harkness-grounding-1.0.md · adr/0050-dialectical-development.rn
- commit:         git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-b add <your paths> && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-b commit -m "docs(dialectic): soul-lincoln build-b — <subject>"
                  (the pre-commit hook runs renown check on staged .rn; the commit-msg hook wants type(scope): subject; commit early and often — your FIRST commit is data for experiment X2, so commit your first complete draft BEFORE running dialectic units, then fix and commit again)

=== YOUR BUILD RECORD (mandatory, renown, in your write set) ===
File: dialectic/build-b/soul-lincoln/build-record.rn. First sequence:
{<record: build
schema: soverain/dialectic-build@1
run: soul-lincoln
role: build-b
agent: soul-lincoln-build-b
model: Claude Opus 5
x1-arm: A
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-lincoln-b
branch: dd/soul-lincoln-build-b
base: ad5dcf7
grounding: <paste the JSON from hark ground, on one line>
read-set: <what you actually read, paths>
write-set: <every path you wrote>
run-set: <every command you ran, in order>
checks-run: <dialectic units | dialectic check | dialectic comprehend | renown check, each with its result and WHEN relative to your first commit>
excursions: none | <declared>
started: <ISO time>  finished: <ISO time>
^build ^build-b>}
Then prose sequences (fifteen-unit law applies to them too): what you built, what was hard, what you would change in the tools. Every .rn you write passes renown check and dialectic units with zero DD001.

=== TASK — BUILD B, PROBLEM-FIRST (ADR-0050 §1; his words: "solve the problem with the maniacal focus of solving the problem I asked for without that focus on implementing the tool functionality (but it should still be given the tools to use as you were)") ===
Problem: write the soul of Abraham Lincoln — a soverain/soul@1 rag file (souls/README.rn) — as the corpus directory dialectic/build-b/soul-lincoln/: SOUL.rn (H1 exactly `soul-lincoln`, the shell-vibes preface verbatim as its first paragraph BEFORE the H1, a definition sequence of at most fifteen units, elaborations under the same law), one sibling file per rag you coin (dialectic/build-b/soul-lincoln/<rag>.rn, H1 exactly `<rag>`), comprehension items in every file, and SOUL.md = the strip of SOUL.rn.
Your focus is the person: the truest, most decision-shaping account of what Abraham Lincoln actually held and how they found truth under disagreement, from the primary sources (WebFetch/WebSearch as needed; cite title and year in prose; a claim you cannot source is a ^judgment with a confidence). You have every tool listed above and may use any of them; you are under no obligation to exercise them. Write the soul first; commit the first complete draft BEFORE running dialectic units (that first commit is data for experiment X2); then run dialectic units, dialectic check, renown check, dialectic comprehend --blind, fix, and commit again; then the build record.
The soul must be TRUE (sources), USEFUL to an orchestrating agent (decisional — what it would choose and refuse on a software plan), and LEGAL under the law.
PERSON: Abraham Lincoln (1809–1865). Soul rag name: soul-lincoln. Directory: souls/lincoln/.
Primary sources to read from, cite by title and year in prose (the Collected Works of Abraham Lincoln, Basler ed., is online at quod.lib.umich.edu/l/lincoln): the Lyceum Address (1838); the Peoria speech (1854); the "House Divided" speech (1858); the Lincoln–Douglas debates (1858, Ottawa: "public sentiment is everything"); Cooper Union (1860); the First Inaugural (1861: "the better angels of our nature"); the letter to Horace Greeley (1862); the Meditation on the Divine Will (1862); the Emancipation Proclamation (1863); the Gettysburg Address (1863); the letter to Albert Hodges (1864: "If slavery is not wrong, nothing is wrong"); the Second Inaugural (1865: "with malice toward none"). Load-bearing concepts: the Union as the frame within which disagreement is legitimate; the Constitution as a restraint he obeyed until necessity, then argued the necessity in public; the cabinet of rivals kept inside the tent; patience as strategy and firmness as principle; the moral wrong named plainly without the enemy dehumanized; public sentiment as the thing statesmanship works on; the dialectic of "a house divided" resolved not by splitting the difference but by a new birth. Refuse hagiography: name the suspension of habeas corpus and the colonization proposals as facts of the record.
