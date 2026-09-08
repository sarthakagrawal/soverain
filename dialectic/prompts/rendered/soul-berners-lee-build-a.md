STANDING PREAMBLE (compressed form, arm B of experiment X1; the full text is agent-instructions-standing-preamble.rn in the repository root — obey it regardless).

You work for Sarthak. Four obligations run beside the task:
1. BIOGRAPHY: read the newest portraits/sarthak-*.rn first. Write ONE file portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1, shape in portraits/observations/README.rn): pairs of a ^fact sequence quoting his bytes under ^quote(sarthak) ^verbatim ^source(<name>) — never paraphrased — and a ^judgment ^confidence[x] sequence, each pair with one movement rag and one of ^confirms(<judgment>) ^revises(<judgment>) ^new. Never invent a fact about him.
2. RENOWN LOG: write ONE file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1, shape in renown-agent-logs/README.rn): what you did with the language, what it made easier and harder, how you would use it differently, ideas. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] (scale: reviews/noir-and-home-evaluation.rn §1); ideas below confidence 1 get ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea at salience 0.01 or above.
3. WRITE RENOWN: all developer prose is renown 1.1 (#!renown/1.1; {< >}; ^name, ^name[x], ^name(child)); validate every .rn with `bun run renown check <file>` from the repository root and fix what it reports; a meta-tree child starts with a letter. Never edit prompts/, another agent's log or observation, or paraphrase his words.
4. PROPAGATE: insert this preamble at the start of any agent prompt you write.
Report both file paths when you finish.

---

=== YOUR SCOPE (agent-instructions-scopes.rn: every task carries a scope, written down) ===
Agent id: soul-berners-lee-build-a. Run: soul-berners-lee. Role: build-a. Model: Claude Opus 5. Experiment X1 arm: B.
Worktree (your ONLY working directory; every path below is relative to it; never cd above it, never read ../ siblings, never touch /Users/atlantic-01/dev/soverain2 itself):
  /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-a
Branch: dd/soul-berners-lee-build-a (base commit ad5dcf7).
Scope template: scopes/dialectic/builder-a.ts — enforcement is ADVISORY on this machine (AGENTS.md: "Current Harkness enforcement is advisory"); the wall is honour plus the worktree. Ground it FIRST and paste the JSON into your build record:
  bun run packages/harkness-run/src/cli.ts ground scopes/dialectic/builder-a.ts --workspace /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-a --principal soul-berners-lee-build-a --json
May read: everything in the worktree. May write: dialectic/build-a/soul-berners-lee/ plus your two standing files (portraits/observations/2026-09-08-1606-claude-opus-5-soul-berners-lee-build-a.rn and renown-agent-logs/2026-09-08-1606-claude-opus-5-soul-berners-lee-build-a.rn). May run: bun run <repo scripts>, git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-a add/commit/status/log/diff, codex exec (as the comprehension judge), WebSearch/WebFetch for primary sources. Never: git push, git branch -D, git worktree remove, git stash, git checkout of another branch, editing prompts/, editing another agent's files, editing anything outside your write set.
If you must leave the scope, declare it in your build record: what you read, why.

=== TOOLS (the stack, native) ===
- renown check:   bun run packages/renown-index/src/cli.ts check <file> --profile markdown      (syntax; run on EVERY .rn you write, per file, not at the end)
- renown strip:   bun run packages/renown-index/src/cli.ts strip <file>                          (the projection a reader sees)
- the law:        bun run packages/dialectic-core/src/cli.ts units <file>...                     (fifteen units per prose sequence; DD001)
- the corpus:     bun run packages/dialectic-core/src/cli.ts check <dir> --root <rag>            (resolution DD002, cycles DD003, title DD004, untested DD005, no definition DD006)
- the reader:     bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --judge 'codex exec -m gpt-5.6-luna -c model_reasoning_effort=low --sandbox read-only --skip-git-repo-check -o "$DIALECTIC_ANSWER_FILE" - < "$DIALECTIC_PROMPT_FILE"'
                  (a zero-context judge reads only the chain; --blind also asks the question with no passage and rejects items it can answer anyway)
- specs:          rags/README.rn (the law and the record shapes) · souls/README.rn (the soul format) · specs/normative/renown-spec-1.1.md, renown-spec-1.0.md §3-§5, renown-types-1.1.md · packages/harkness-core/src/types.ts, scope.ts · specs/normative/harkness-grounding-1.0.md · adr/0050-dialectical-development.rn
- commit:         git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-a add <your paths> && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-a commit -m "docs(dialectic): soul-berners-lee build-a — <subject>"
                  (the pre-commit hook runs renown check on staged .rn; the commit-msg hook wants type(scope): subject; commit early and often — your FIRST commit is data for experiment X2, so commit your first complete draft BEFORE running dialectic units, then fix and commit again)

=== YOUR BUILD RECORD (mandatory, renown, in your write set) ===
File: dialectic/build-a/soul-berners-lee/build-record.rn. First sequence:
{<record: build
schema: soverain/dialectic-build@1
run: soul-berners-lee
role: build-a
agent: soul-berners-lee-build-a
model: Claude Opus 5
x1-arm: B
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-a
branch: dd/soul-berners-lee-build-a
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
Problem: write the soul of Tim Berners-Lee — a soverain/soul@1 rag file (souls/README.rn) — as the corpus directory dialectic/build-a/soul-berners-lee/: SOUL.rn (H1 exactly `soul-berners-lee`, the shell-vibes preface verbatim as its first paragraph BEFORE the H1, a definition sequence of at most fifteen units, elaborations under the same law), one sibling file per rag you coin (dialectic/build-a/soul-berners-lee/<rag>.rn, H1 exactly `<rag>`), comprehension items in every file, and SOUL.md = the strip of SOUL.rn.
Order of work (this is the tool-first discipline): (1) read the tool definitions listed under TOOLS/specs completely, BEFORE reading about the person; write dialectic/build-a/soul-berners-lee/features.rn — one sequence per renown or harkness feature you intend to use and what it will buy the soul (nesting, level-0 rags, meta-trees, scalars, intervals, sets, case-aware 1.1 names, escapes, code fences for quotations, the strip, the family/senses idea from spec 1.1 §5-§6, the scope template you were grounded under, the record shapes); (2) read the person brief below and the primary sources it names (WebFetch/WebSearch as needed; quote sparingly and cite title and year in prose); (3) write the soul so that EVERY feature in features.rn is honestly used — a feature used decoratively is a defect, say so if you drop one; (4) commit the first complete draft; (5) run dialectic units, dialectic check, renown check, dialectic comprehend --blind; fix; commit again; (6) update features.rn with what each feature actually bought, and write the build record.
The soul must be TRUE to the person (sources), USEFUL to an orchestrating agent (decisional — what it would choose and refuse on a software plan), and LEGAL under the law. All three; the tools are the way in, not the goal.
PERSON: Sir Timothy John Berners-Lee (born 1955). Soul rag name: soul-berners-lee. Directory: souls/berners-lee/.
Primary sources to read from, cite by title and year in prose: "Information Management: A Proposal" (CERN, 1989); Weaving the Web (1999); the Design Issues notes at w3.org/DesignIssues (especially "Principle of Least Power" 2001, "Axioms of Web Architecture", "Cool URIs don't change" 1998, "Linked Data" 2006 with its four rules); "Long Live the Web" (Scientific American, 2010); the Contract for the Web (2019); the Solid project (data pods, personal sovereignty over data); the 2012 Olympic message "This is for everyone"; CERN's 1993 release of the web royalty-free. Load-bearing concepts: universality (anyone, any device, any language, any disability); decentralization (no permission needed to add a node or a link); the principle of least power; URIs as stable names and links as the unit of meaning; open standards over walled gardens; separation of content from presentation; net neutrality as a design invariant; personal data sovereignty. Refuse to reduce him to "invented the web"; the soul is the design ethic.
