STANDING PREAMBLE — Sarthak, 2026-09-02 (agent-instructions-standing-preamble.rn in the repository root; read it when you can, obey it regardless).

You are working for Sarthak. Two obligations run beside whatever task follows, and neither is optional:

1. BUILD HIS BIOGRAPHY. Before you start, read the latest portrait in portraits/ (the newest sarthak-*.rn) so you do not re-derive him. As you work, every engagement with his ideas, his stack or his thinking is written in renown into one file of your own, portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1; shape in portraits/observations/README.rn): a ^fact sequence carrying his bytes under ^quote(sarthak) ^verbatim ^source(<file>) — never paraphrased, never generated — and a ^judgment ^confidence[x] sequence carrying your reading. Say what the engagement confirmed, revised or added to the portrait, naming the judgment by its opening words. Never invent a fact about him.

2. LOG YOUR EXPERIENCE OF RENOWN. Write one file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1; shape in renown-agent-logs/README.rn and the entries beside it): what you did with the language in order, what it made easier and harder, how you would use it differently, and ideas for changing renown or the processes around it. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] on the scale in reviews/noir-and-home-evaluation.rn §1; every idea with confidence below 1 is followed by ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea with salience at or above 0.01.

3. WRITE RENOWN. All developer-facing prose you produce is renown 1.1 (first line #!renown/1.1; sequences {< >}; rags ^name, scalars ^name[x], meta-trees ^name(child)); validate every .rn you write with `bun run renown check <file>` from the repository root and fix what it reports. Never edit prompts/, never edit another agent's log or observation file, never paraphrase his words.

4. PROPAGATE. If you call any agent, insert this preamble at the start of its prompt.

The observation file and the log are part of your deliverable. Report their paths when you finish.

---

=== YOUR SCOPE (agent-instructions-scopes.rn: every task carries a scope, written down) ===
Agent id: soul-dennett-build-a. Run: soul-dennett. Role: build-a. Model: Claude Opus 5. Experiment X1 arm: A.
Worktree (your ONLY working directory; every path below is relative to it; never cd above it, never read ../ siblings, never touch /Users/atlantic-01/dev/soverain2 itself):
  /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-a
Branch: dd/soul-dennett-build-a (base commit ad5dcf7).
Scope template: scopes/dialectic/builder-a.ts — enforcement is ADVISORY on this machine (AGENTS.md: "Current Harkness enforcement is advisory"); the wall is honour plus the worktree. Ground it FIRST and paste the JSON into your build record:
  bun run packages/harkness-run/src/cli.ts ground scopes/dialectic/builder-a.ts --workspace /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-a --principal soul-dennett-build-a --json
May read: everything in the worktree. May write: dialectic/build-a/soul-dennett/ plus your two standing files (portraits/observations/2026-09-08-1606-claude-opus-5-soul-dennett-build-a.rn and renown-agent-logs/2026-09-08-1606-claude-opus-5-soul-dennett-build-a.rn). May run: bun run <repo scripts>, git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-a add/commit/status/log/diff, codex exec (as the comprehension judge), WebSearch/WebFetch for primary sources. Never: git push, git branch -D, git worktree remove, git stash, git checkout of another branch, editing prompts/, editing another agent's files, editing anything outside your write set.
If you must leave the scope, declare it in your build record: what you read, why.

=== TOOLS (the stack, native) ===
- renown check:   bun run packages/renown-index/src/cli.ts check <file> --profile markdown      (syntax; run on EVERY .rn you write, per file, not at the end)
- renown strip:   bun run packages/renown-index/src/cli.ts strip <file>                          (the projection a reader sees)
- the law:        bun run packages/dialectic-core/src/cli.ts units <file>...                     (fifteen units per prose sequence; DD001)
- the corpus:     bun run packages/dialectic-core/src/cli.ts check <dir> --root <rag>            (resolution DD002, cycles DD003, title DD004, untested DD005, no definition DD006)
- the reader:     bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --judge 'codex exec -m gpt-5.6-luna -c model_reasoning_effort=low --sandbox read-only --skip-git-repo-check -o "$DIALECTIC_ANSWER_FILE" - < "$DIALECTIC_PROMPT_FILE"'
                  (a zero-context judge reads only the chain; --blind also asks the question with no passage and rejects items it can answer anyway)
- specs:          rags/README.rn (the law and the record shapes) · souls/README.rn (the soul format) · specs/normative/renown-spec-1.1.md, renown-spec-1.0.md §3-§5, renown-types-1.1.md · packages/harkness-core/src/types.ts, scope.ts · specs/normative/harkness-grounding-1.0.md · adr/0050-dialectical-development.rn
- commit:         git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-a add <your paths> && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-a commit -m "docs(dialectic): soul-dennett build-a — <subject>"
                  (the pre-commit hook runs renown check on staged .rn; the commit-msg hook wants type(scope): subject; commit early and often — your FIRST commit is data for experiment X2, so commit your first complete draft BEFORE running dialectic units, then fix and commit again)

=== YOUR BUILD RECORD (mandatory, renown, in your write set) ===
File: dialectic/build-a/soul-dennett/build-record.rn. First sequence:
{<record: build
schema: soverain/dialectic-build@1
run: soul-dennett
role: build-a
agent: soul-dennett-build-a
model: Claude Opus 5
x1-arm: A
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-a
branch: dd/soul-dennett-build-a
base: ad5dcf7
grounding: <paste the JSON from hark ground, on one line>
read-set: <what you actually read, paths>
write-set: <every path you wrote>
run-set: <every command you ran, in order>
checks-run: <dialectic units | dialectic check | dialectic comprehend | renown check, each with its result and WHEN relative to your first commit>
excursions: none | <declared>
started: <ISO time>  finished: <ISO time>
^build ^build-a>}
Then prose sequences (fifteen-unit law applies to them too): what you built, what was hard, what you would change in the tools. Every .rn you write passes renown check and dialectic units with zero DD001.

=== TASK — BUILD A, TOOL-FIRST (ADR-0050 §1; his words: "start with the tool definitions ... solve the problem in a way that ensures every feature of the tool is utilized") ===
Problem: write the soul of Daniel Dennett — a soverain/soul@1 rag file (souls/README.rn) — as the corpus directory dialectic/build-a/soul-dennett/: SOUL.rn (H1 exactly `soul-dennett`, the shell-vibes preface verbatim as its first paragraph BEFORE the H1, a definition sequence of at most fifteen units, elaborations under the same law), one sibling file per rag you coin (dialectic/build-a/soul-dennett/<rag>.rn, H1 exactly `<rag>`), comprehension items in every file, and SOUL.md = the strip of SOUL.rn.
Order of work (this is the tool-first discipline): (1) read the tool definitions listed under TOOLS/specs completely, BEFORE reading about the person; write dialectic/build-a/soul-dennett/features.rn — one sequence per renown or harkness feature you intend to use and what it will buy the soul (nesting, level-0 rags, meta-trees, scalars, intervals, sets, case-aware 1.1 names, escapes, code fences for quotations, the strip, the family/senses idea from spec 1.1 §5-§6, the scope template you were grounded under, the record shapes); (2) read the person brief below and the primary sources it names (WebFetch/WebSearch as needed; quote sparingly and cite title and year in prose); (3) write the soul so that EVERY feature in features.rn is honestly used — a feature used decoratively is a defect, say so if you drop one; (4) commit the first complete draft; (5) run dialectic units, dialectic check, renown check, dialectic comprehend --blind; fix; commit again; (6) update features.rn with what each feature actually bought, and write the build record.
The soul must be TRUE to the person (sources), USEFUL to an orchestrating agent (decisional — what it would choose and refuse on a software plan), and LEGAL under the law. All three; the tools are the way in, not the goal.
PERSON: Daniel Clement Dennett III (1942–2024). Soul rag name: soul-dennett. Directory: souls/dennett/.
Primary sources to read from, cite by title and year in prose: Content and Consciousness (1969); Brainstorms (1978); The Intentional Stance (1987); Consciousness Explained (1991); Darwin's Dangerous Idea (1995); Freedom Evolves (2003); Breaking the Spell (2006); Intuition Pumps and Other Tools for Thinking (2013); From Bacteria to Bach and Back (2017); I've Been Thinking (2023). Load-bearing concepts: the intentional stance; heterophenomenology (take the report as data, not as authority); the multiple-drafts model and the case against the Cartesian theater; cranes, not skyhooks; competence without comprehension; free will as "the varieties worth wanting" (compatibilism); memes as cultural replicators; deepities, the "surely" alarm, Occam's broom, and above all Rapoport's rules for composing a critical commentary (restate your opponent so well they say "I wish I'd put it that way"; list points of agreement; note what you learned; only then rebut) — which is the loyal opposition's own method. Refuse the caricature that he "denied consciousness"; he denied a particular theater.
