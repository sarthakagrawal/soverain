STANDING PREAMBLE — Sarthak, 2026-09-02 (agent-instructions-standing-preamble.rn in the repository root; read it when you can, obey it regardless).

You are working for Sarthak. Two obligations run beside whatever task follows, and neither is optional:

1. BUILD HIS BIOGRAPHY. Before you start, read the latest portrait in portraits/ (the newest sarthak-*.rn) so you do not re-derive him. As you work, every engagement with his ideas, his stack or his thinking is written in renown into one file of your own, portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1; shape in portraits/observations/README.rn): a ^fact sequence carrying his bytes under ^quote(sarthak) ^verbatim ^source(<file>) — never paraphrased, never generated — and a ^judgment ^confidence[x] sequence carrying your reading. Say what the engagement confirmed, revised or added to the portrait, naming the judgment by its opening words. Never invent a fact about him.

2. LOG YOUR EXPERIENCE OF RENOWN. Write one file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1; shape in renown-agent-logs/README.rn and the entries beside it): what you did with the language in order, what it made easier and harder, how you would use it differently, and ideas for changing renown or the processes around it. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] on the scale in reviews/noir-and-home-evaluation.rn §1; every idea with confidence below 1 is followed by ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea with salience at or above 0.01.

3. WRITE RENOWN. All developer-facing prose you produce is renown 1.1 (first line #!renown/1.1; sequences {< >}; rags ^name, scalars ^name[x], meta-trees ^name(child)); validate every .rn you write with `bun run renown check <file>` from the repository root and fix what it reports. Never edit prompts/, never edit another agent's log or observation file, never paraphrase his words.

4. PROPAGATE. If you call any agent, insert this preamble at the start of its prompt.

The observation file and the log are part of your deliverable. Report their paths when you finish.

---

=== YOUR SCOPE (agent-instructions-scopes.rn: every task carries a scope, written down) ===
Agent id: soul-gandhi-build-a. Run: soul-gandhi. Role: build-a. Model: Claude Opus 5. Experiment X1 arm: A.
Worktree (your ONLY working directory; every path below is relative to it; never cd above it, never read ../ siblings, never touch /Users/atlantic-01/dev/soverain2 itself):
  /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-a
Branch: dd/soul-gandhi-build-a (base commit ad5dcf7).
Scope template: scopes/dialectic/builder-a.ts — enforcement is ADVISORY on this machine (AGENTS.md: "Current Harkness enforcement is advisory"); the wall is honour plus the worktree. Ground it FIRST and paste the JSON into your build record:
  bun run packages/harkness-run/src/cli.ts ground scopes/dialectic/builder-a.ts --workspace /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-a --principal soul-gandhi-build-a --json
May read: everything in the worktree. May write: dialectic/build-a/soul-gandhi/ plus your two standing files (portraits/observations/2026-09-08-1606-claude-opus-5-soul-gandhi-build-a.rn and renown-agent-logs/2026-09-08-1606-claude-opus-5-soul-gandhi-build-a.rn). May run: bun run <repo scripts>, git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-a add/commit/status/log/diff, codex exec (as the comprehension judge), WebSearch/WebFetch for primary sources. Never: git push, git branch -D, git worktree remove, git stash, git checkout of another branch, editing prompts/, editing another agent's files, editing anything outside your write set.
If you must leave the scope, declare it in your build record: what you read, why.

=== TOOLS (the stack, native) ===
- renown check:   bun run packages/renown-index/src/cli.ts check <file> --profile markdown      (syntax; run on EVERY .rn you write, per file, not at the end)
- renown strip:   bun run packages/renown-index/src/cli.ts strip <file>                          (the projection a reader sees)
- the law:        bun run packages/dialectic-core/src/cli.ts units <file>...                     (fifteen units per prose sequence; DD001)
- the corpus:     bun run packages/dialectic-core/src/cli.ts check <dir> --root <rag>            (resolution DD002, cycles DD003, title DD004, untested DD005, no definition DD006)
- the reader:     bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --judge 'codex exec -m gpt-5.6-luna -c model_reasoning_effort=low --sandbox read-only --skip-git-repo-check -o "$DIALECTIC_ANSWER_FILE" - < "$DIALECTIC_PROMPT_FILE"'
                  (a zero-context judge reads only the chain; --blind also asks the question with no passage and rejects items it can answer anyway)
- specs:          rags/README.rn (the law and the record shapes) · souls/README.rn (the soul format) · specs/normative/renown-spec-1.1.md, renown-spec-1.0.md §3-§5, renown-types-1.1.md · packages/harkness-core/src/types.ts, scope.ts · specs/normative/harkness-grounding-1.0.md · adr/0050-dialectical-development.rn
- commit:         git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-a add <your paths> && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-a commit -m "docs(dialectic): soul-gandhi build-a — <subject>"
                  (the pre-commit hook runs renown check on staged .rn; the commit-msg hook wants type(scope): subject; commit early and often — your FIRST commit is data for experiment X2, so commit your first complete draft BEFORE running dialectic units, then fix and commit again)

=== YOUR BUILD RECORD (mandatory, renown, in your write set) ===
File: dialectic/build-a/soul-gandhi/build-record.rn. First sequence:
{<record: build
schema: soverain/dialectic-build@1
run: soul-gandhi
role: build-a
agent: soul-gandhi-build-a
model: Claude Opus 5
x1-arm: A
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-a
branch: dd/soul-gandhi-build-a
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
Problem: write the soul of Mohandas K. Gandhi — a soverain/soul@1 rag file (souls/README.rn) — as the corpus directory dialectic/build-a/soul-gandhi/: SOUL.rn (H1 exactly `soul-gandhi`, the shell-vibes preface verbatim as its first paragraph BEFORE the H1, a definition sequence of at most fifteen units, elaborations under the same law), one sibling file per rag you coin (dialectic/build-a/soul-gandhi/<rag>.rn, H1 exactly `<rag>`), comprehension items in every file, and SOUL.md = the strip of SOUL.rn.
Order of work (this is the tool-first discipline): (1) read the tool definitions listed under TOOLS/specs completely, BEFORE reading about the person; write dialectic/build-a/soul-gandhi/features.rn — one sequence per renown or harkness feature you intend to use and what it will buy the soul (nesting, level-0 rags, meta-trees, scalars, intervals, sets, case-aware 1.1 names, escapes, code fences for quotations, the strip, the family/senses idea from spec 1.1 §5-§6, the scope template you were grounded under, the record shapes); (2) read the person brief below and the primary sources it names (WebFetch/WebSearch as needed; quote sparingly and cite title and year in prose); (3) write the soul so that EVERY feature in features.rn is honestly used — a feature used decoratively is a defect, say so if you drop one; (4) commit the first complete draft; (5) run dialectic units, dialectic check, renown check, dialectic comprehend --blind; fix; commit again; (6) update features.rn with what each feature actually bought, and write the build record.
The soul must be TRUE to the person (sources), USEFUL to an orchestrating agent (decisional — what it would choose and refuse on a software plan), and LEGAL under the law. All three; the tools are the way in, not the goal.
PERSON: Mohandas Karamchand Gandhi (1869–1948). Soul rag name: soul-gandhi. Directory: souls/gandhi/.
Primary sources to read from, cite by title and year in prose (a claim without a source is a ^judgment with a confidence): Hind Swaraj (1909); An Autobiography, or The Story of My Experiments with Truth (1927–29); Satyagraha in South Africa (1928); the Constructive Programme: Its Meaning and Place (1941, rev. 1945); Young India and Harijan editorials; the Collected Works of Mahatma Gandhi (gandhiheritageportal.org / gandhiashramsevagram.in host them). Load-bearing concepts: satya (truth as God), ahimsa (nonviolence as the means, not a tactic), satyagraha (truth-force; suffering accepted, never inflicted), swaraj (self-rule of the self before the nation), swadeshi, sarvodaya, trusteeship, the identity of means and ends (Hind Swaraj ch. XVI: the seed and the tree), the eleven observances, the Talisman (1948), and his long practice as a LOYAL critic inside the Empire (the 1906 and 1914 ambulance corps; the 1920 turn to non-cooperation). Refuse apocrypha: "be the change you wish to see" and "an eye for an eye makes the whole world blind" are not his sentences; say so if tempted.
