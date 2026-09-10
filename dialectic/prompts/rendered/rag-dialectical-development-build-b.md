STANDING PREAMBLE (compressed form, arm B of experiment X1; the full text is agent-instructions-standing-preamble.rn in the repository root — obey it regardless).

You work for Sarthak. Four obligations run beside the task:
1. BIOGRAPHY: read the newest portraits/sarthak-*.rn first. Write ONE file portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1, shape in portraits/observations/README.rn): pairs of a ^fact sequence quoting his bytes under ^quote(sarthak) ^verbatim ^source(<name>) — never paraphrased — and a ^judgment ^confidence[x] sequence, each pair with one movement rag and one of ^confirms(<judgment>) ^revises(<judgment>) ^new. Never invent a fact about him.
2. RENOWN LOG: write ONE file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1, shape in renown-agent-logs/README.rn): what you did with the language, what it made easier and harder, how you would use it differently, ideas. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] (scale: reviews/noir-and-home-evaluation.rn §1); ideas below confidence 1 get ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea at salience 0.01 or above.
3. WRITE RENOWN: all developer prose is renown 1.1 (#!renown/1.1; {< >}; ^name, ^name[x], ^name(child)); validate every .rn with `bun run renown check <file>` from the repository root and fix what it reports; a meta-tree child starts with a letter. Never edit prompts/, another agent's log or observation, or paraphrase his words.
4. PROPAGATE: insert this preamble at the start of any agent prompt you write.
Report both file paths when you finish.

---

=== YOUR SCOPE (agent-instructions-scopes.rn: every task carries a scope, written down) ===
Agent id: rag-dialectical-development-build-b. Run: rag-dialectical-development. Role: build-b. Model: Claude Opus 5. Experiment X1 arm: B.
Worktree (your ONLY working directory; every path below is relative to it; never cd above it, never read ../ siblings, never touch /Users/atlantic-01/dev/soverain2 itself):
  /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-dialectical-development-b
Branch: dd/rag-dialectical-development-build-b (base commit e8e6d86).
Scope template: scopes/dialectic/builder-b.ts — enforcement is ADVISORY on this machine (AGENTS.md: "Current Harkness enforcement is advisory"); the wall is honour plus the worktree. CREATE YOUR WRITE DIRECTORY AND A FILE IN IT FIRST (`mkdir -p dialectic/build-b/rag-dialectical-development && printf '#!renown/1.1\n' > dialectic/build-b/rag-dialectical-development/build-record.rn`) — the grounding universe enumerates FILES, so an empty directory carries no write grant (measured: 614da0df… empty, b013003f… once a file exists) — THEN ground and paste the JSON into your build record:
  bun run packages/harkness-run/src/cli.ts ground scopes/dialectic/builder-b.ts --workspace /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-dialectical-development-b --principal rag-dialectical-development-build-b --json
May read: everything in the worktree. May write: dialectic/build-b/rag-dialectical-development/ plus your two standing files (portraits/observations/2026-09-10-1050-claude-opus-5-rag-dialectical-development-build-b.rn and renown-agent-logs/2026-09-10-1050-claude-opus-5-rag-dialectical-development-build-b.rn). May run: bun run <repo scripts>, git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-dialectical-development-b add/commit/status/log/diff, codex exec (as the comprehension judge), WebSearch/WebFetch for primary sources. Never: git push, git branch -D, git worktree remove, git stash, git checkout of another branch, editing prompts/, editing another agent's files, editing anything outside your write set.
Scratch files: every agent of this program shares one session scratchpad, so a sibling can overwrite yours — use ONLY a subdirectory named after you (`$SCRATCHPAD/rag-dialectical-development-build-b/`) and never read a sibling's. If you must leave the scope, declare it in your build record: what you read, why.

=== TOOLS (the stack, native) ===
- renown check:   bun run packages/renown-index/src/cli.ts check <file> --profile markdown      (syntax; run on EVERY .rn you write, per file, not at the end)
- renown strip:   bun run packages/renown-index/src/cli.ts strip <file>                          (the projection a reader sees)
- the law:        bun run packages/dialectic-core/src/cli.ts units <file>...                     (fifteen units per prose sequence; DD001)
- the corpus:     bun run packages/dialectic-core/src/cli.ts check <dir> --root <rag>            (resolution DD002, cycles DD003, title DD004, untested DD005, no definition DD006)
- the reader:     bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --judge 'codex exec -m gpt-5.6-luna -c model_reasoning_effort=low --sandbox read-only --skip-git-repo-check -o "$DIALECTIC_ANSWER_FILE" - < "$DIALECTIC_PROMPT_FILE"'
                  (a zero-context judge reads only the chain; --blind also asks the question with no passage and rejects items it can answer anyway)
- specs:          rags/README.rn (the law and the record shapes) · souls/README.rn (the soul format) · specs/normative/renown-spec-1.1.md, renown-spec-1.0.md §3-§5, renown-types-1.1.md · packages/harkness-core/src/types.ts, scope.ts · specs/normative/harkness-grounding-1.0.md · adr/0050-dialectical-development.rn
- commit:         git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-dialectical-development-b add <your paths> && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-dialectical-development-b commit -m "docs(dialectic): rag-dialectical-development build-b — <subject>"
                  (the pre-commit hook runs renown check on staged .rn; the commit-msg hook wants type(scope): subject; commit early and often — your FIRST commit is data for experiment X2, so commit your first complete draft BEFORE running dialectic units, then fix and commit again)

=== YOUR BUILD RECORD (mandatory, renown, in your write set) ===
File: dialectic/build-b/rag-dialectical-development/build-record.rn. First sequence:
{<record: build
schema: soverain/dialectic-build@1
run: rag-dialectical-development
role: build-b
agent: rag-dialectical-development-build-b
model: Claude Opus 5
x1-arm: B
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-dialectical-development-b
branch: dd/rag-dialectical-development-build-b
base: e8e6d86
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
TARGET: the rag `dialectical-development` — the development principle his prompt describes, as a corpus of rag files under the fifteen-unit law, GOVERNED by the two rags already landed (rags/hegelian-dialectic.rn and rags/loyal-opposition.rn) and rooted in the prompt rag. Home: rags/dialectical-development.rn plus sibling files. Its definition sequence MUST carry ^prompt-2026-09-08-1532-dialectical-development (the rag that describes his prompt — "the defining renown file contains a rag that is named after the rag that describes this prompt"), ^hegelian-dialectic and ^loyal-opposition; the existing root files rags/prompt-2026-09-08-1532-dialectical-development.rn, four-invariants.rn, five-souls.rn already reference ^dialectical-development and currently fail DD002 for its absence — landing this rag must make `dialectic check rags --root prompt-2026-09-08-1532-dialectical-development` read zero diagnostics. His words, which the elaborations must define one sibling rag at a time (walled build, tool-first build, problem-first build, synthesis, tool-change proposal, falsifiable experiment at alpha 0.15, cascading scopes, fresh-scope approval): "whenever I ask for something to be built using specific tools, I want two indepenedent, walled off (through harkness scopes) builds. the first build should start with the tool definitions ... the second build should solve the problem with the maniacal focus ... a third agent should review both systems and do a synthesis ... propose a stronger build that takes the benefits of both designs ... propose design changes to the tools ... empirically verifiable experiments ... p-value 0.15 (not 0.05 because we have a stronger restriction on what counts as significant; that is not an invariant and can itself be tested in this system) ... approved by the scope that owns the process ... when the scope is an AI scope, then a fresh scope must be created for approval, NEVER the scope that built it itself." Read adr/0050-dialectical-development.rn (the cured names and enforcement shape), the two governing rag corpora in full, and portraits/sarthak-2026-09-08-1532.rn E67 on how alpha 0.15 is to be read (the burden sits on the incumbent). Where Hegel's Aufhebung and the loyal opposition's shared-goal-disowned-draft meet, say so in a sequence; where they pull apart (the synthesis preserves both builds' truths, the opposition may reject the synthesis), say that too. Reuse the rags the governing corpora already define (^aufhebung, ^determinate-negation, whatever they are named) rather than coining duplicates — one rag, one file. Zero-context readability down every chain from the prompt rag is the test.
Build it under dialectic/build-b/rag-dialectical-development/ as a self-contained corpus directory: the target's defining file dialectic/build-b/rag-dialectical-development/dialectical-development.rn (H1 exactly `dialectical-development`, first prose sequence the definition, at most fifteen units, elaborations under the same law), one sibling file per rag it uses, comprehension items in every file. Where the brief names files elsewhere (lexemes/, code under packages/), write them under dialectic/build-b/rag-dialectical-development/<mirrored path>.
Your focus is the subject: the truest, most useful account, from the sources the brief names (WebFetch/WebSearch as needed; cite in prose; an unsourced claim is a ^judgment with a confidence). You have every tool listed above and may use any of them; you are under no obligation to exercise them. Build first; commit the first complete draft BEFORE running dialectic units (experiment X2 data); then run dialectic units, dialectic check <your dir> --root dialectical-development, renown check, dialectic comprehend --blind; fix; commit again; then the build record.
The result must be TRUE, USEFUL to a zero-context reader down every chain, and LEGAL under the law.

TWO RULES THE ROOT CORPUS DOGFOOD PROVED (rags/README.rn "Rags annotate" and "An item targets"): the strip REMOVES rag tokens, so "run by ^five-souls" projects as "run by" — write the noun in prose and put the rag beside it ("five souls ^five-souls"); the judge reads only the projection. And a comprehension item targets the sequence whose projection CONTAINS the answer (the judge reads the chain up to the target and nothing after); a question with several valid answers expects the full set.

=== WHAT THE ORCHESTRATOR MEASURED BEFORE DISPATCHING YOU (orch-lincoln, soul-lincoln, 2026-09-10) ===

Everything in this section is a measurement I ran in my own worktree at your base commit, with the command written beside it so you can re-run it and disbelieve me. It is terrain, not design. Nothing here tells you what the concept `dialectical-development` MEANS or which sibling rags it needs — that is your build, and the other build is being given exactly this same section and nothing more.

**1. The landing bar, and the state of the corpus today.**
`bun run packages/dialectic-core/src/cli.ts check rags --root prompt-2026-09-08-1532-dialectical-development` today reads **53 diagnostics**: three DD002 (`^dialectical-development` has no sibling file — the rag YOU are building), and fifty DD008 notes. Fifty-seven rag files exist under `rags/`. The bar this run must meet is that this command reads **zero diagnostics**.

**2. The fifty unreached files partition exactly, and both halves are already clean.**
Measured with `check rags --root hegelian-dialectic` and `--root loyal-opposition`, differencing the DD008 lists: 27 files are reachable only from `hegelian-dialectic`, 23 only from `loyal-opposition`, 7 are the prompt tree, and the two governing sets are **disjoint** and cover all fifty. Under its own root each governing corpus reads zero DD002/DD005/DD006. Consequence you can rely on: when your rag cites `^hegelian-dialectic` and `^loyal-opposition`, all fifty become reachable from the prompt root and come under DD005/DD006 **for the first time** — and they already pass. The bridge imports no defect of that kind. (DD005 and DD006 are checked only for REACHABLE files; DD002 is checked for every file regardless — `packages/dialectic-core/src/chain.ts:236-244`.)

**3. THE CONTRADICTION. The brief commands something the law forbids. Read this twice.**
Your brief says the definition sequence MUST carry `^prompt-2026-09-08-1532-dialectical-development`, `^hegelian-dialectic` and `^loyal-opposition`. But `rags/prompt-2026-09-08-1532-dialectical-development.rn:4` — its own *definition* sequence — already names `^dialectical-development`. DD003 ("definition cycle") walks **`definitionEdges` only**: the rags used inside a file's FIRST top-level prose sequence and its nested descendants (`chain.ts:257`). Reachability, by contrast, walks **every** reference in every sequence (`chain.ts:221`).

I built the file both ways and ran the checker over a merged copy of the whole corpus plus my stub:
- `^prompt-...` **inside** the definition sequence → **2 × DD003**: `dialectical-development -> prompt-2026-09-08-1532-dialectical-development -> dialectical-development`, and `... -> four-invariants -> dialectical-development`.
- `^prompt-...` in a **later top-level sequence**, with only `^hegelian-dialectic` and `^loyal-opposition` in the definition → **0 diagnostics, exit 0**, and zero DD008 remaining: every one of the 57 files reached.

So the bar is reachable and the brief's literal reading is not. I am telling you both, in public, rather than letting either of you discover it after the build is written. **How you honour the brief's intent — that the rag be rooted in his prompt — while staying inside the law is yours to design.** I am not prescribing the shape of your file.

**4. The preflight that measures the REAL bar (validated — I ran it).**
Your own directory is self-contained, so `check <your dir> --root dialectical-development` will report DD002 for `^hegelian-dialectic` and `^loyal-opposition` (no sibling files in your dir). **Those two are expected and are not defects.** To see what landing will actually do, copy the corpus and your files into one scratch directory and check that:
```
S=<your scratchpad>/preflight ; mkdir -p $S && cp rags/*.rn $S/ && cp dialectic/build-b/rag-dialectical-development/*.rn $S/
bun run packages/dialectic-core/src/cli.ts check $S --root prompt-2026-09-08-1532-dialectical-development
```
Copy only your rag files, not `build-record.rn`/`features.rn`. This preflight is also the mechanical check for the brief's "one rag, one file" rule: if you coin a rag that already exists under `rags/`, the copy collides and DD004 names it.

**5. Reuse, do not re-coin. The 57 names that already exist:**
Hegel corpus (27): abstract-and-concrete, aufhebung, being-nothing-becoming, concrete-universal, contradiction, cunning-of-reason, determinate-negation, dialectical-synthesis, freedom-at-home-in-the-other, geist, hegelian-dialectic, in-itself-and-for-itself, lordship-and-bondage, mediation, moment, negation-of-the-negation, owl-of-minerva, phenomenology-of-spirit, recognition, science-of-logic, speculative-sentence, the-concept, the-true-is-the-whole, thesis-antithesis-synthesis, three-sides-of-the-logical, translating-hegel, wirklichkeit.
Loyal-opposition corpus (23): american-loyal-opposition, apocrypha, approving-scope, compliant-opposition, controlled-opposition, costly-dissent, devils-advocate, disloyal-opposition, his-majestys-opposition, loyal, loyal-opposition, nine-senses, official-opposition, opposition, opposition-to-the-government, organizational-dissent, organized-skepticism, polity, red-team, shadow-cabinet, team-of-rivals, the-unprotected-dissenter, unreached-sources.
Prompt tree (7): falsifiable-experiment, five-souls, four-invariants, model-of-sarthak, prompt-2026-09-08-1532-dialectical-development, renown-native-thought, soul.
Note especially that `falsifiable-experiment`, `approving-scope` and `dialectical-synthesis` **already exist**. Your brief names "falsifiable experiment at alpha 0.15" and "fresh-scope approval" among the things to define; read those three files before you decide whether you are extending them or coining something genuinely new. If an existing rag is close but wrong for your use, say so in prose — do not silently coin a near-duplicate.

**6. Citations — required of you from the first file.**
`bun run packages/dialectic-core/src/cli.ts citations <dir> --root <rag>` (DD020 unresolved identifier, DD021 bare citation rag, DD022 note-only, DD023 quotation with no source, DD024 orphaned item target). Every `^cites`/`^source` identifier you write must resolve to a `record: citation` (shape in `rags/README.rn`). Citation records resolve **corpus-wide**, not per file. Measured today: your corpus must produce **zero** DD020 of its own.
- The prompt tree carries 6 DD020, all naming the same missing record: `prompt-1532`. **One `record: citation` with id `prompt-1532` (his prompt file `prompts/2026-09-08-1532-dialectical-development-loyal-opposition-five-souls.md`) written in your own corpus closes all six.** You will be citing it constantly; write the record.
- The Hegel corpus carries **21 DD020** (aufhebung:8, being-nothing-becoming:8, cunning-of-reason:8 and :10, determinate-negation:8 and :10, freedom-at-home-in-the-other:8, lordship-and-bondage:8/:18/:20, owl-of-minerva:8, recognition:8, the-concept:12, thesis-antithesis-synthesis:24, three-sides-of-the-logical:10/:12/:14/:16, wirklichkeit:10/:12/:14). **These are not yours to fix and not your defect.** That scope has closed. Do NOT write citation records asserting bibliographic facts for passages your run did not open — that is exactly the "edition year read off a neighbouring line" defect the Hegel approver already caught. If you want them repaired, write a `{<record: proposal ... ^proposal>}` with exact old and new bytes, addressed to the root orchestrator.

**7. You may not edit the two landed corpora.** `rags/hegelian-dialectic.rn`, `rags/loyal-opposition.rn` and their sibling files are approved and their scopes are closed. Same route as above (a `record: proposal`) if you need a repair there.

**8. Inherited amendments — the T2 approvers' findings, verbatim by file:line. Read these BEFORE you cite either corpus, so you do not build on a sequence already known to be defective.**
From the Hegel run: `mediation.rn:18` (a sequence a zero-context reader cannot read); `speculative-sentence.rn:8` (an attributed phrase with no source); `the-true-is-the-whole.rn:20` (a second-hand claim marked `^fact`); `cunning-of-reason.rn:17` (an edition year read off a neighbouring line); `thesis-antithesis-synthesis.rn:41` (one quoted field of sixteen not exact).
From the loyal-opposition run: `opposition.rn:16` (contradicts the root's own line 14); `official-opposition.rn:34` ("first to name" refuted by the Chequers Estate Act 1917); `devils-advocate.rn:28` and `:30` (giving the 2001 paper a prior study's result); plus five more amends and twelve notes in `dialectic/approval/rag-loyal-opposition/approval-2.rn`.

**9. Facts about the tools that post-date your role template.**
- **X13 landed**: the pre-commit hook runs `dialectic units --staged` and **BLOCKS** any prose sequence over fifteen units under `rags/`, `souls/` and `dialectic/`. Your first draft will very likely be blocked — mine was, in 11 of 22 sequences. That block is the X2 measurement; per your role template, still write and attempt the first complete draft BEFORE you run `dialectic units` yourself, then fix and commit again. The hook prints its whole clean listing, which is a known amendment, not an error.
- **X12 landed**: the comprehension packet carries each file's headings. **X22**: headings are text the reader pays for and the law does not price — so do NOT move content into headings to duck the unit count. That is gaming the instrument and an approver will name it.
- **X32 is FALSIFIED**: a bare comprehension score is not a property of a corpus. Report **median and range over at least three blind runs** of `dialectic comprehend`, and diagnose every miss. Edit an item only where the ITEM is at fault — never to please the matcher, whose recurring faults (inflection, cardinal vs ordinal, dropped function words) are ledgered.
- A unit is a direct word, a direct level-0 rag, **or a direct nested subsequence**. `^judgment ^confidence[0.9]` is two units, not one. Records are exempt.
- I left you a stub `build-record.rn` (H1 `build-record`) so the grounding universe grants your write subtree — an empty directory grants nothing. Overwrite it. Keep its H1 a legal rag name so it reads only DD008 in your corpus check, as the prior runs' records do.

**9a. Ground your scope FIRST**, before you write anything else, and paste the JSON into your build record. Your write directory and its stub file already exist, so the grant is there.

**10. What I am not telling you.** I have not told you what the rag means, which siblings it needs, how to render his eight named ideas (walled build, tool-first build, problem-first build, synthesis, tool-change proposal, falsifiable experiment at alpha 0.15, cascading scopes, fresh-scope approval), what to reuse versus coin, or how to reconcile Hegel's Aufhebung with the loyal opposition's disowned draft. Those are the build. Make it TRUE, USEFUL to a zero-context reader down every chain, and LEGAL — all three.
