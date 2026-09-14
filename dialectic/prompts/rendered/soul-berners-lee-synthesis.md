STANDING PREAMBLE (compressed form, arm B of experiment X1; the full text is agent-instructions-standing-preamble.rn in the repository root — obey it regardless).

You work for Sarthak. Four obligations run beside the task:
1. BIOGRAPHY: read the newest portraits/sarthak-*.rn first. Write ONE file portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1, shape in portraits/observations/README.rn): pairs of a ^fact sequence quoting his bytes under ^quote(sarthak) ^verbatim ^source(<name>) — never paraphrased — and a ^judgment ^confidence[x] sequence, each pair with one movement rag and one of ^confirms(<judgment>) ^revises(<judgment>) ^new. Never invent a fact about him.
2. RENOWN LOG: write ONE file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1, shape in renown-agent-logs/README.rn): what you did with the language, what it made easier and harder, how you would use it differently, ideas. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] (scale: reviews/noir-and-home-evaluation.rn §1); ideas below confidence 1 get ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea at salience 0.01 or above.
3. WRITE RENOWN: all developer prose is renown 1.1 (#!renown/1.1; {< >}; ^name, ^name[x], ^name(child)); validate every .rn with `bun run renown check <file>` from the repository root and fix what it reports; a meta-tree child starts with a letter. Never edit prompts/, another agent's log or observation, or paraphrase his words.
4. PROPAGATE: insert this preamble at the start of any agent prompt you write.
Report both file paths when you finish.

---

=== YOUR SCOPE (agent-instructions-scopes.rn: every task carries a scope, written down) ===
Agent id: soul-berners-lee-synthesis. Run: soul-berners-lee. Role: synthesis. Model: Claude Opus 5. Experiment X1 arm: B.
Worktree (your ONLY working directory; every path below is relative to it; never cd above it, never read ../ siblings, never touch /Users/atlantic-01/dev/soverain2 itself):
  /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-synthesis
Branch: dd/soul-berners-lee-synthesis (base commit 1a87d56).
Scope template: scopes/dialectic/synthesizer.ts — enforcement is ADVISORY on this machine (AGENTS.md: "Current Harkness enforcement is advisory"); the wall is honour plus the worktree. CREATE YOUR WRITE DIRECTORY FIRST (`mkdir -p dialectic/synthesis/soul-berners-lee`) — a grounding computed before the directory exists carries no write grant for it (the first builders measured this: planDigest 168d7e8c… with two subtrees before, f74ce681… with four after) — THEN ground and paste the JSON into your build record:
  bun run packages/harkness-run/src/cli.ts ground scopes/dialectic/synthesizer.ts --workspace /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-synthesis --principal soul-berners-lee-synthesis --json
May read: everything in the worktree. May write: dialectic/synthesis/soul-berners-lee/, dialectic/experiments/, and the home paths named in the task plus your two standing files (portraits/observations/2026-09-08-2058-claude-opus-5-soul-berners-lee-synthesis.rn and renown-agent-logs/2026-09-08-2058-claude-opus-5-soul-berners-lee-synthesis.rn). May run: bun run <repo scripts>, git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-synthesis add/commit/status/log/diff, codex exec (as the comprehension judge), WebSearch/WebFetch for primary sources. Never: git push, git branch -D, git worktree remove, git stash, git checkout of another branch, editing prompts/, editing another agent's files, editing anything outside your write set.
If you must leave the scope, declare it in your build record: what you read, why.

=== TOOLS (the stack, native) ===
- renown check:   bun run packages/renown-index/src/cli.ts check <file> --profile markdown      (syntax; run on EVERY .rn you write, per file, not at the end)
- renown strip:   bun run packages/renown-index/src/cli.ts strip <file>                          (the projection a reader sees)
- the law:        bun run packages/dialectic-core/src/cli.ts units <file>...                     (fifteen units per prose sequence; DD001)
- the corpus:     bun run packages/dialectic-core/src/cli.ts check <dir> --root <rag>            (resolution DD002, cycles DD003, title DD004, untested DD005, no definition DD006)
- the reader:     bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --judge 'codex exec -m gpt-5.6-luna -c model_reasoning_effort=low --sandbox read-only --skip-git-repo-check -o "$DIALECTIC_ANSWER_FILE" - < "$DIALECTIC_PROMPT_FILE"'
                  (a zero-context judge reads only the chain; --blind also asks the question with no passage and rejects items it can answer anyway)
- specs:          rags/README.rn (the law and the record shapes) · souls/README.rn (the soul format) · specs/normative/renown-spec-1.1.md, renown-spec-1.0.md §3-§5, renown-types-1.1.md · packages/harkness-core/src/types.ts, scope.ts · specs/normative/harkness-grounding-1.0.md · adr/0050-dialectical-development.rn
- commit:         git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-synthesis add <your paths> && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-synthesis commit -m "docs(dialectic): soul-berners-lee synthesis — <subject>"
                  (the pre-commit hook runs renown check on staged .rn; the commit-msg hook wants type(scope): subject; commit early and often — your FIRST commit is data for experiment X2, so commit your first complete draft BEFORE running dialectic units, then fix and commit again)

=== YOUR BUILD RECORD (mandatory, renown, in your write set) ===
File: dialectic/synthesis/soul-berners-lee/synthesis.rn. First sequence:
{<record: build
schema: soverain/dialectic-build@1
run: soul-berners-lee
role: synthesis
agent: soul-berners-lee-synthesis
model: Claude Opus 5
x1-arm: B
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-synthesis
branch: dd/soul-berners-lee-synthesis
base: 1a87d56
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
Both builds of the soul of Tim Berners-Lee are in your worktree: dialectic/build-a/soul-berners-lee/ (tool-first) and dialectic/build-b/soul-berners-lee/ (problem-first). Blindness by design: read the two builds' ARTIFACTS (their .rn files, features.rn, build records) and NOT the builders' renown-agent-logs or observation files — you judge what was built, not how it felt to build it. Read the person brief below.
Produce, in this order:
(1) dialectic/synthesis/soul-berners-lee/synthesis.rn — first sequence `{<record: synthesis ... ^synthesis>}` with fields run, agent, model, x1-arm, worktree, branch, base, grounding, builds-read (paths), then prose under the fifteen-unit law: what A saw that B missed; what B saw that A missed; where the tool-first discipline produced truth and where it produced decoration; where the problem-first focus produced truth and where it left structure on the table; the stronger soul's design; and for EVERY tool limitation the comparison exposed, one `{<record: experiment ...>}` in the shape of dialectic/experiments/X1-preamble-compression.rn (id, inefficiency, null-hypothesis, alternative, test, alpha 0.15, unit, outcome-measurement, if-falsified, if-not-falsified, min-n) — a proposal without an experiment is not a proposal here.
(2) the stronger soul, landed at souls/berners-lee/SOUL.rn with its sibling rag files in souls/berners-lee/ and SOUL.md = its `dialectic project` output. It must pass dialectic check souls/berners-lee --root soul-berners-lee with zero diagnostics, dialectic units with zero DD001, renown check on every file, and dialectic comprehend --blind with every item correct and admitted. Keep the preface verbatim before the H1.
(3) dialectic/synthesis/soul-berners-lee/candidate.txt — the exact output of: git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-synthesis add souls/berners-lee dialectic/synthesis/soul-berners-lee && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-synthesis commit -m "docs(dialectic): soul-berners-lee synthesis — <subject>" && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-berners-lee-synthesis rev-parse HEAD — the frozen candidate the loyal opposition will judge. After this commit, change nothing under souls/berners-lee; a changed byte voids the approval.
Never average incompatible readings of the person; decide, and say why in a sequence a zero-context reader can follow.
PERSON: Sir Timothy John Berners-Lee (born 1955). Soul rag name: soul-berners-lee. Directory: souls/berners-lee/.
Primary sources to read from, cite by title and year in prose: "Information Management: A Proposal" (CERN, 1989); Weaving the Web (1999); the Design Issues notes at w3.org/DesignIssues (especially "Principle of Least Power" 2001, "Axioms of Web Architecture", "Cool URIs don't change" 1998, "Linked Data" 2006 with its four rules); "Long Live the Web" (Scientific American, 2010); the Contract for the Web (2019); the Solid project (data pods, personal sovereignty over data); the 2012 Olympic message "This is for everyone"; CERN's 1993 release of the web royalty-free. Load-bearing concepts: universality (anyone, any device, any language, any disability); decentralization (no permission needed to add a node or a link); the principle of least power; URIs as stable names and links as the unit of meaning; open standards over walled gardens; separation of content from presentation; net neutrality as a design invariant; personal data sovereignty. Refuse to reduce him to "invented the web"; the soul is the design ethic.

TWO RULES THE ROOT CORPUS DOGFOOD PROVED (rags/README.rn "Rags annotate" and "An item targets"): the strip REMOVES rag tokens, so "run by ^five-souls" projects as "run by" — write the noun in prose and put the rag beside it ("five souls ^five-souls"); the judge reads only the projection. And a comprehension item targets the sequence whose projection CONTAINS the answer (the judge reads the chain up to the target and nothing after); a question with several valid answers expects the full set.
