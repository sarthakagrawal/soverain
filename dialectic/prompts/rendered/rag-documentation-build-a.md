STANDING PREAMBLE — Sarthak, 2026-09-02 (agent-instructions-standing-preamble.rn in the repository root; read it when you can, obey it regardless).

You are working for Sarthak. Two obligations run beside whatever task follows, and neither is optional:

1. BUILD HIS BIOGRAPHY. Before you start, read the latest portrait in portraits/ (the newest sarthak-*.rn) so you do not re-derive him. As you work, every engagement with his ideas, his stack or his thinking is written in renown into one file of your own, portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1; shape in portraits/observations/README.rn): a ^fact sequence carrying his bytes under ^quote(sarthak) ^verbatim ^source(<file>) — never paraphrased, never generated — and a ^judgment ^confidence[x] sequence carrying your reading. Say what the engagement confirmed, revised or added to the portrait, naming the judgment by its opening words. Never invent a fact about him.

2. LOG YOUR EXPERIENCE OF RENOWN. Write one file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1; shape in renown-agent-logs/README.rn and the entries beside it): what you did with the language in order, what it made easier and harder, how you would use it differently, and ideas for changing renown or the processes around it. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] on the scale in reviews/noir-and-home-evaluation.rn §1; every idea with confidence below 1 is followed by ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea with salience at or above 0.01.

3. WRITE RENOWN. All developer-facing prose you produce is renown 1.1 (first line #!renown/1.1; sequences {< >}; rags ^name, scalars ^name[x], meta-trees ^name(child)); validate every .rn you write with `bun run renown check <file>` from the repository root and fix what it reports. Never edit prompts/, never edit another agent's log or observation file, never paraphrase his words.

4. PROPAGATE. If you call any agent, insert this preamble at the start of its prompt.

The observation file and the log are part of your deliverable. Report their paths when you finish.

---

=== YOUR SCOPE (agent-instructions-scopes.rn: every task carries a scope, written down) ===
Agent id: rag-documentation-build-a. Run: rag-documentation. Role: build-a. Model: gpt-5.6-sol. Experiment X1 arm: A.
Worktree (your ONLY working directory; every path below is relative to it; never cd above it, never read ../ siblings, never touch /Users/atlantic-01/dev/soverain2 itself):
  /Users/atlantic-01/dev/soverain2/.worktrees/job-rag-documentation-build-a
Branch: job/rag-documentation-build-a (base commit 1cf010a).
Scope template: scopes/dialectic/builder-a.ts — enforcement is ADVISORY on this machine (AGENTS.md: "Current Harkness enforcement is advisory"); the wall is honour plus the worktree. CREATE YOUR WRITE DIRECTORY AND A FILE IN IT FIRST (`mkdir -p dialectic/build-a/rag-documentation && printf '#!renown/1.1\n' > dialectic/build-a/rag-documentation/build-record.rn`) — the grounding universe enumerates FILES, so an empty directory carries no write grant (measured: 614da0df… empty, b013003f… once a file exists) — THEN ground and paste the JSON into your build record:
  bun run packages/harkness-run/src/cli.ts ground scopes/dialectic/builder-a.ts --workspace /Users/atlantic-01/dev/soverain2/.worktrees/job-rag-documentation-build-a --principal rag-documentation-build-a --json
May read: everything in the worktree. May write: dialectic/build-a/rag-documentation/ plus your two standing files (portraits/observations/2026-09-13-0806-gpt-5-6-sol-rag-documentation-build-a.rn and renown-agent-logs/2026-09-13-0806-gpt-5-6-sol-rag-documentation-build-a.rn). May run: bun run <repo scripts>, git -C /Users/atlantic-01/dev/soverain2/.worktrees/job-rag-documentation-build-a add/commit/status/log/diff, codex exec (as the comprehension judge), WebSearch/WebFetch for primary sources. Never: git push, git branch -D, git worktree remove, git stash, git checkout of another branch, editing prompts/, editing another agent's files, editing anything outside your write set.
Scratch files: every agent of this program shares one session scratchpad, so a sibling can overwrite yours — use ONLY a subdirectory named after you (`$SCRATCHPAD/rag-documentation-build-a/`) and never read a sibling's. If you must leave the scope, declare it in your build record: what you read, why.

=== TOOLS (the stack, native) ===
- renown check:   bun run packages/renown-index/src/cli.ts check <file> --profile markdown      (syntax; run on EVERY .rn you write, per file, not at the end)
- renown strip:   bun run packages/renown-index/src/cli.ts strip <file>                          (the projection a reader sees)
- the law:        bun run packages/dialectic-core/src/cli.ts units <file>...                     (fifteen units per prose sequence; DD001)
- the corpus:     bun run packages/dialectic-core/src/cli.ts check <dir> --root <rag>            (resolution DD002, cycles DD003, title DD004, untested DD005, no definition DD006)
- the reader:     bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --judge 'codex exec -m gpt-5.6-luna -c model_reasoning_effort=low --sandbox read-only --skip-git-repo-check -o "$DIALECTIC_ANSWER_FILE" - < "$DIALECTIC_PROMPT_FILE"'
                  (a zero-context judge reads only the chain; --blind also asks the question with no passage and rejects items it can answer anyway)
- specs:          rags/README.rn (the law and the record shapes) · souls/README.rn (the soul format) · specs/normative/renown-spec-1.1.md, renown-spec-1.0.md §3-§5, renown-types-1.1.md · packages/harkness-core/src/types.ts, scope.ts · specs/normative/harkness-grounding-1.0.md · adr/0050-dialectical-development.rn
- commit:         git -C /Users/atlantic-01/dev/soverain2/.worktrees/job-rag-documentation-build-a add <your paths> && git -C /Users/atlantic-01/dev/soverain2/.worktrees/job-rag-documentation-build-a commit -m "docs(dialectic): rag-documentation build-a — <subject>"
                  (the pre-commit hook runs renown check on staged .rn; the commit-msg hook wants type(scope): subject; commit early and often — your FIRST commit is data for experiment X2, so commit your first complete draft BEFORE running dialectic units, then fix and commit again)

=== YOUR BUILD RECORD (mandatory, renown, in your write set) ===
File: dialectic/build-a/rag-documentation/build-record.rn. First sequence:
{<record: build
schema: soverain/dialectic-build@1
run: rag-documentation
role: build-a
agent: rag-documentation-build-a
model: gpt-5.6-sol
x1-arm: A
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/job-rag-documentation-build-a
branch: job/rag-documentation-build-a
base: 1cf010a
grounding: <paste the JSON from hark ground, on one line>
read-set: <what you actually read, paths>
write-set: <every path you wrote>
run-set: <every command you ran, in order>
checks-run: <dialectic units | dialectic check | dialectic comprehend | renown check, each with its result and WHEN relative to your first commit>
excursions: none | <declared>
started: <ISO time>
finished: <ISO time>
^build ^build-a>}
Then prose sequences (fifteen-unit law applies to them too): what you built, what was hard, what you would change in the tools. Every .rn you write passes renown check and dialectic units with zero DD001.

=== TASK — BUILD A, TOOL-FIRST (ADR-0050 §1; his words: "start with the tool definitions ... solve the problem in a way that ensures every feature of the tool is utilized") ===
TARGET: the rag `documentation` — the recursive rag structure that defines all documentation in this repository, including every README of every project, experimental and not — as a corpus of rag files under the fifteen-unit law (rags/README.rn). Home: rags/documentation.rn plus one sibling file per rag it coins under rags/ (expected, not prescribed: readme, entry, purpose, maturity, index, contract, how-to-verify, owner, status-line, first-screen, compile-equal — coin what the definition needs and no more), plus a specification the tree can be checked against: dialectic/synthesis/rag-documentation/apply.rn (how the rag applies to a real tree; the spine `fleet docs check` is built from it by a later task, cm-r04).

His words (prompts/2026-09-12-1914-clean-main-recursive-rag-docs-landlock-agents-agent-experience.md): "I want the recursive rag structure that defines all documentation (including all README's for projects, experimental and not) to be built using the dialectical development system for rags, and for this to consistently be dogfooded by measuring the ability of sonnet and/or haiku agents depending on what you find more effective to find things. this up to date repo ecosystem that you create MUST not only be comprehensive, but be 100x more easy to work in." And, from the same prompt, the labels the structure must carry: "honestly identify whether a project is being shipped as complete or an alpha, beta, or experiment".

What the rag must settle, TRUE to its sources, USEFUL to a zero-context reader, LEGAL under the law:
1. What documentation IS here: prose written for people and agents who work on this repository (AGENTS.md "Author natural language only in renown"), authored as renown (ADR-0030), with the exceptions ADR-0035 names (README.md files that npm and the marketplace resolve by name; governance files; frozen specs). A README.md that must stay Markdown is the COMPILE of a README.rn (renown strip / compile: the words survive, the rags do not), and compile-equality is checkable — read how plans/d2f/layer0-his-words.rn and t-010's spine prove compile-equality on this tree, and specs/normative/renown-spec-1.1.md for the strip.
2. The recursion: a README.rn is a rag file whose H1 names the project; its definition (first prose sequence) says what the project is; its elaborations carry, each as a sequence with a rag beside it, the purpose, the maturity level with its evidence, the entry (where to start reading and the one command that proves it), the contract (what it exports or promises), how to verify, who owns it, and an index — one sequence per child project, carrying an ^index(<relative path>) meta-tree that MUST resolve to that child's README.rn. The root README.rn indexes the top; every leaf is reached by index edges; the graph is acyclic on index edges; a project no index edge reaches is an orphan, DD-coded by the spine. The recursion IS the index edge; say so in the definition.
3. Resolution across the tree: rags/README.rn's rule is that a level-0 rag resolves to rags/<name>.rn — the vocabulary; apply.rn must say how a README.rn far from rags/ resolves its rags (the vocabulary is global: rags/ at the root; an ^index(...) child is the one edge that resolves to a path, not a vocabulary file) and how the comprehension test is run over a README chain (root README → index edge → child README, read from its top through the target).
4. Maturity: the four levels are defined in plans/PLAN_clean-main-agent-experience_20260912.rn (task cm-x01: complete, beta, alpha, experiment, each with the evidence that earns it) and reviews/clean-main/maturity-survey.rn if it exists on your tree; the rag `maturity` carries the definition and the rule that the level is a claim with evidence and a date, never a hope.
5. Findability as the objective: fleet/findability/questions.rn holds forty questions a new engineer asks; a documentation structure is good exactly when a cheap finder answers them from the README chain. The brief asks each builder to state, per question kind (entry, law, tool, status, history, decision), which README sequence answers it after the rag is applied — that table is the builder's own evidence and the synthesizer's comparison instrument.

Sources to read and cite: AGENTS.md; adr/0030 (prose is renown), adr/0035 (what stays .md), adr/0021 (renown 1.1), adr/0050 (dialectical development, the law); rags/README.rn (the law and record shapes); specs/normative/renown-spec-1.1.md §3–§5; README.md (the root, his bytes — never edited, only annotated by a root README.rn beside it); readme-renown.rn and readme-roadmap.rn (earlier renown twins of the root README); every existing README.md and README.rn under packages/, products/, fleet/, research/, catscript/, dialectic/, rags/, souls/ (count them; name the ones missing); portraits/observations/README.rn and renown-agent-logs/README.rn (two format records that already work as documentation rags); plans/d2f/README.rn (a plan directory's README as a record); research/stack-sprints/program.rn (spines and tissues, the sprint shape a docs check will take); fleet/findability/questions.rn and README.rn.

Comprehension items: at least one admitted item per rag file, targeting the definition, in the record shape rags/README.rn gives; the judge is codex gpt-5.6-luna as role-common names it, or, when the judge cannot be run in your sandbox, the items are written and marked `judge: not-run` in your build record and the orchestrator runs them.

Out of scope for this run: rewriting any README (that is cm-r04), building the spine (cm-r04), editing README.md at the root (his bytes), editing AGENTS.md or specs/normative/**.
Build it under dialectic/build-a/rag-documentation/ as a self-contained corpus directory: the target's defining file dialectic/build-a/rag-documentation/documentation.rn (H1 exactly `documentation`, first prose sequence the definition, at most fifteen units, elaborations under the same law), one sibling file per rag it uses (dialectic/build-a/rag-documentation/<rag>.rn), comprehension items in every file. Where the brief names files elsewhere (lexemes/, code under packages/), write them under dialectic/build-a/rag-documentation/<mirrored path> — the synthesizer lands them at their home.
Order of work (the tool-first discipline): (1) read the tool definitions listed under TOOLS/specs completely, BEFORE the subject; write dialectic/build-a/rag-documentation/features.rn — one sequence per renown, harkness, sprint-core, writ or memore feature you intend to use and what it will buy the target; (2) read the sources the brief names (WebFetch/WebSearch as needed; cite title and year or section in prose); (3) build so that EVERY feature in features.rn is honestly used — a feature used decoratively is a defect, say so if you drop one; (4) commit the first complete draft BEFORE running dialectic units (that commit is experiment X2 data); (5) run dialectic units, dialectic check <your dir> --root documentation, renown check on every file, dialectic comprehend --blind; fix; commit again; (6) update features.rn with what each feature actually bought, and write the build record.
The result must be TRUE (sources), USEFUL (a zero-context reader understands every sequence down every chain; the concept does work in the system it governs), and LEGAL under the law. All three; the tools are the way in, not the goal.

TWO RULES THE ROOT CORPUS DOGFOOD PROVED (rags/README.rn "Rags annotate" and "An item targets"): the strip REMOVES rag tokens, so "run by ^five-souls" projects as "run by" — write the noun in prose and put the rag beside it ("five souls ^five-souls"); the judge reads only the projection. And a comprehension item targets the sequence whose projection CONTAINS the answer (the judge reads the chain up to the target and nothing after); a question with several valid answers expects the full set.

---

B. AN INDEPENDENT MODEL OF HIM. His words: "all of those agents and you must create a model of me as they work that is independent from one another". Read the latest portrait (the newest portraits/sarthak-*.rn) as the preamble requires, and the prompt named above. Do NOT read any portraits/observations/ file dated 2026-09-12 19:00 or later — those are other agents of this program and your model must be independent of theirs. Your observation file is your own model of him, built from his bytes you meet in this task; judgments carry ^confidence[x]; every quotation of his is ^quote(sarthak) ^verbatim ^source(<file>).

C. YOUR EXPERIENCE OF THE SYSTEM. His words: "all of you agents must document your own experience of working in this system and how it can be improved to maximize your productivity to meet my goals". Your renown-agent-log carries, beside the renown-experience sections the README asks for, a section titled "The system" — what in the repository, the tools, the prompt, the sandbox, or the lane helped or cost you, measured where you can (minutes, commands, retries, dead ends), and ideas in his convention (^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, ^drift[x]; below-1 confidence gets ^alt-1 ^alt-2). Coin ^system-change beside ^stack-change for ideas about the harness, the lane, or the workflow. Write the log in the same turn as the work, never after.


VENUE NOTE. This job runs on the local codex lane (gpt-5.6-sol, model_reasoning_effort max, codex workspace-write sandbox with network enabled for the judge command); the two walled builds of this run are two worktrees on this machine that cannot see each other. The comprehension judge is available: run it as role-common names it. Your job id is rag-documentation-build-a; your two standing files use the model slug gpt-5-6-sol.
