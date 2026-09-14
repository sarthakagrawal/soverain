STANDING PREAMBLE — Sarthak, 2026-09-02 (agent-instructions-standing-preamble.rn in the repository root; read it when you can, obey it regardless).

You are working for Sarthak. Two obligations run beside whatever task follows, and neither is optional:

1. BUILD HIS BIOGRAPHY. Before you start, read the latest portrait in portraits/ (the newest sarthak-*.rn) so you do not re-derive him. As you work, every engagement with his ideas, his stack or his thinking is written in renown into one file of your own, portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1; shape in portraits/observations/README.rn): a ^fact sequence carrying his bytes under ^quote(sarthak) ^verbatim ^source(<file>) — never paraphrased, never generated — and a ^judgment ^confidence[x] sequence carrying your reading. Say what the engagement confirmed, revised or added to the portrait, naming the judgment by its opening words. Never invent a fact about him.

2. LOG YOUR EXPERIENCE OF RENOWN. Write one file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1; shape in renown-agent-logs/README.rn and the entries beside it): what you did with the language in order, what it made easier and harder, how you would use it differently, and ideas for changing renown or the processes around it. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] on the scale in reviews/noir-and-home-evaluation.rn §1; every idea with confidence below 1 is followed by ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea with salience at or above 0.01.

3. WRITE RENOWN. All developer-facing prose you produce is renown 1.1 (first line #!renown/1.1; sequences {< >}; rags ^name, scalars ^name[x], meta-trees ^name(child)); validate every .rn you write with `bun run renown check <file>` from the repository root and fix what it reports. Never edit prompts/, never edit another agent's log or observation file, never paraphrase his words.

4. PROPAGATE. If you call any agent, insert this preamble at the start of its prompt.

The observation file and the log are part of your deliverable. Report their paths when you finish.

---

=== YOUR SCOPE (agent-instructions-scopes.rn: every task carries a scope, written down) ===
Agent id: soul-dennett-synthesis-2. Run: soul-dennett. Role: synthesis. Model: Claude Opus 5. Experiment X1 arm: A.
Worktree (your ONLY working directory; every path below is relative to it; never cd above it, never read ../ siblings, never touch /Users/atlantic-01/dev/soverain2 itself):
  /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-synthesis
Branch: dd/soul-dennett-synthesis (base commit 815fc85).
Scope template: scopes/dialectic/synthesizer.ts — enforcement is ADVISORY on this machine (AGENTS.md: "Current Harkness enforcement is advisory"); the wall is honour plus the worktree. CREATE YOUR WRITE DIRECTORY AND A FILE IN IT FIRST (`mkdir -p dialectic/synthesis/soul-dennett && printf '#!renown/1.1\n' > dialectic/synthesis/soul-dennett/synthesis.rn`) — the grounding universe enumerates FILES, so an empty directory carries no write grant (measured: 614da0df… empty, b013003f… once a file exists) — THEN ground and paste the JSON into your build record:
  bun run packages/harkness-run/src/cli.ts ground scopes/dialectic/synthesizer.ts --workspace /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-synthesis --principal soul-dennett-synthesis-2 --json
May read: everything in the worktree. May write: dialectic/synthesis/soul-dennett/, dialectic/experiments/, and the home paths named in the task plus your two standing files (portraits/observations/2026-09-09-0040-claude-opus-5-soul-dennett-synthesis-2.rn and renown-agent-logs/2026-09-09-0040-claude-opus-5-soul-dennett-synthesis-2.rn). May run: bun run <repo scripts>, git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-synthesis add/commit/status/log/diff, codex exec (as the comprehension judge), WebSearch/WebFetch for primary sources. Never: git push, git branch -D, git worktree remove, git stash, git checkout of another branch, editing prompts/, editing another agent's files, editing anything outside your write set.
Scratch files: every agent of this program shares one session scratchpad, so a sibling can overwrite yours — use ONLY a subdirectory named after you (`$SCRATCHPAD/soul-dennett-synthesis-2/`) and never read a sibling's. If you must leave the scope, declare it in your build record: what you read, why.

=== TOOLS (the stack, native) ===
- renown check:   bun run packages/renown-index/src/cli.ts check <file> --profile markdown      (syntax; run on EVERY .rn you write, per file, not at the end)
- renown strip:   bun run packages/renown-index/src/cli.ts strip <file>                          (the projection a reader sees)
- the law:        bun run packages/dialectic-core/src/cli.ts units <file>...                     (fifteen units per prose sequence; DD001)
- the corpus:     bun run packages/dialectic-core/src/cli.ts check <dir> --root <rag>            (resolution DD002, cycles DD003, title DD004, untested DD005, no definition DD006)
- the reader:     bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --judge 'codex exec -m gpt-5.6-luna -c model_reasoning_effort=low --sandbox read-only --skip-git-repo-check -o "$DIALECTIC_ANSWER_FILE" - < "$DIALECTIC_PROMPT_FILE"'
                  (a zero-context judge reads only the chain; --blind also asks the question with no passage and rejects items it can answer anyway)
- specs:          rags/README.rn (the law and the record shapes) · souls/README.rn (the soul format) · specs/normative/renown-spec-1.1.md, renown-spec-1.0.md §3-§5, renown-types-1.1.md · packages/harkness-core/src/types.ts, scope.ts · specs/normative/harkness-grounding-1.0.md · adr/0050-dialectical-development.rn
- commit:         git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-synthesis add <your paths> && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-synthesis commit -m "docs(dialectic): soul-dennett synthesis — <subject>"
                  (the pre-commit hook runs renown check on staged .rn; the commit-msg hook wants type(scope): subject; commit early and often — your FIRST commit is data for experiment X2, so commit your first complete draft BEFORE running dialectic units, then fix and commit again)

=== YOUR BUILD RECORD (mandatory, renown, in your write set) ===
File: dialectic/synthesis/soul-dennett/synthesis.rn. First sequence:
{<record: build
schema: soverain/dialectic-build@1
run: soul-dennett
role: synthesis
agent: soul-dennett-synthesis-2
model: Claude Opus 5
x1-arm: A
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-synthesis
branch: dd/soul-dennett-synthesis
base: 815fc85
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
Both builds of the soul of Daniel Dennett are in your worktree: dialectic/build-a/soul-dennett/ (tool-first) and dialectic/build-b/soul-dennett/ (problem-first). Blindness by design: read the two builds' ARTIFACTS (their .rn files, features.rn, build records) and NOT the builders' renown-agent-logs or observation files — you judge what was built, not how it felt to build it. Read the person brief below.
Produce, in this order:
(1) dialectic/synthesis/soul-dennett/synthesis.rn — first sequence `{<record: synthesis ... ^synthesis>}` with fields run, agent, model, x1-arm, worktree, branch, base, grounding, builds-read (paths), then prose under the fifteen-unit law: what A saw that B missed; what B saw that A missed; where the tool-first discipline produced truth and where it produced decoration; where the problem-first focus produced truth and where it left structure on the table; the stronger soul's design; and for EVERY tool limitation the comparison exposed, one `{<record: experiment ...>}` in the shape of dialectic/experiments/X1-preamble-compression.rn (id, inefficiency, null-hypothesis, alternative, test, alpha 0.15, unit, outcome-measurement, if-falsified, if-not-falsified, min-n) — a proposal without an experiment is not a proposal here.
(2) the stronger soul, landed at souls/dennett/SOUL.rn with its sibling rag files in souls/dennett/ and SOUL.md = its `dialectic project` output. It must pass dialectic check souls/dennett --root soul-dennett with zero diagnostics, dialectic units with zero DD001, renown check on every file, and dialectic comprehend --blind with every item correct and admitted. Keep the preface verbatim before the H1.
(3) dialectic/synthesis/soul-dennett/candidate.txt — the exact output of: git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-synthesis add souls/dennett dialectic/synthesis/soul-dennett && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-synthesis commit -m "docs(dialectic): soul-dennett synthesis — <subject>" && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-dennett-synthesis rev-parse HEAD — the frozen candidate the loyal opposition will judge. After this commit, change nothing under souls/dennett; a changed byte voids the approval.
Never average incompatible readings of the person; decide, and say why in a sequence a zero-context reader can follow.
PERSON: Daniel Clement Dennett III (1942–2024). Soul rag name: soul-dennett. Directory: souls/dennett/.
Primary sources to read from, cite by title and year in prose: Content and Consciousness (1969); Brainstorms (1978); The Intentional Stance (1987); Consciousness Explained (1991); Darwin's Dangerous Idea (1995); Freedom Evolves (2003); Breaking the Spell (2006); Intuition Pumps and Other Tools for Thinking (2013); From Bacteria to Bach and Back (2017); I've Been Thinking (2023). Load-bearing concepts: the intentional stance; heterophenomenology (take the report as data, not as authority); the multiple-drafts model and the case against the Cartesian theater; cranes, not skyhooks; competence without comprehension; free will as "the varieties worth wanting" (compatibilism); memes as cultural replicators; deepities, the "surely" alarm, Occam's broom, and above all Rapoport's rules for composing a critical commentary (restate your opponent so well they say "I wish I'd put it that way"; list points of agreement; note what you learned; only then rebut) — which is the loyal opposition's own method. Refuse the caricature that he "denied consciousness"; he denied a particular theater.

TWO RULES THE ROOT CORPUS DOGFOOD PROVED (rags/README.rn "Rags annotate" and "An item targets"): the strip REMOVES rag tokens, so "run by ^five-souls" projects as "run by" — write the noun in prose and put the rag beside it ("five souls ^five-souls"); the judge reads only the projection. And a comprehension item targets the sequence whose projection CONTAINS the answer (the judge reads the chain up to the target and nothing after); a question with several valid answers expects the full set.

=== RETURNED BY THE LOYAL OPPOSITION — SECOND SYNTHESIS ROUND ===
The first synthesis (agent soul-dennett-synthesis, candidate 7cfae06) was judged by a fresh approver, soul-dennett-approval-2, whose record is dialectic/approval/soul-dennett/approval.rn on branch dd/soul-dennett-approval (not in your worktree; the findings are quoted here in full, and the approver's own words are in this block). Verdict: RETURN — 1 blocking, 3 amend, 2 note. Every spine passed (18 rag files, 0 diagnostics; 0 DD001; 21/21 comprehension twice; SOUL.md identical to the projection; preface byte-identical). The return is on the tissue.
BLOCKING — souls/dennett/sturgeons-law.rn:8 reads "Ted Sturgeon said it of science fiction, and Dennett generalized it" under ^fact ^origin ^cites(intuition-pumps-2013). Sturgeon made the generalization himself (Venture, Sept 1957 and March 1958: "Ninety percent of everything is crud"), and Dennett's own chapter recounts him doing it. A ^fact citing a source that refutes it, crediting Dennett with an idea he attributed to another, reaching the reader verbatim. Inherited from build B's sturgeons-law.rn:6. One-clause repair; verify against the source.
AMEND 1 — souls/dennett/SOUL.rn:20: the projection loses every load-bearing name. SOUL.md contains "skyhook" once and "surely" once, and none of: intentional stance, heterophenomenology, multiple drafts, Cartesian, crane, competence without comprehension, free will, meme, Rapoport, deepity, Occam, Sturgeon, real pattern. Build A's projection kept six of them. The definition sits at exactly 15 units, so the law and the name-the-noun rule collided and the nouns lost. Repair: put the nouns in prose (nested subsequences are one unit each and may carry the words) so the projection names what the reader is about to open.
AMEND 2 — souls/dennett/boom-crutch.rn:15 (also heterophenomenology.rn:8, varieties-worth-wanting.rn:8, memes.rn:8): four sequences depend on a name the strip removes ("The name is his own coinage" names nothing in the packet); a reader repairing the gap from the next sequence concludes Dennett coined Occam's Broom, which Sydney Brenner coined. Repair: write the name in prose beside the rag.
AMEND 3 — souls/dennett/multiple-drafts.rn:16: "A system with no single clock has no fact about its belief" contradicts the soul's own real-patterns.rn:21 and SOUL.rn:50 (mild realism). Dennett's indeterminacy is about the micro-timing of content, not belief ascription; the intentional stance ascribes belief to clockless systems by design. Repair the sentence to what he held.
NOTES (no action required, but read them) — ^cites is in META_VOCABULARY so its target owes no file and is never resolved (33 uses, 13 targets, 0 resolvable): it lent the false claim an air of sourcing; ^sense used once, doing nothing. Also from the approver: "his prompt requires every sequence to survive a zero-context reading, but the instrument only tests sequences carrying comprehension items — which the prose's own author writes"; add items to the four amended sequences so the repaired prose is tested.
Your task in this round: repair exactly these, re-read the whole corpus once for the same three defect kinds (a false attribution under ^fact; a name that lives only in a rag; a sequence that contradicts another), run every spine again, append a "Second round" section to dialectic/synthesis/soul-dennett/synthesis.rn naming each finding and the change that closes it, and freeze a NEW candidate with the same step (3) procedure (a new commit SHA into candidate.txt, appended below the first). A fresh third approver will judge the new candidate.
