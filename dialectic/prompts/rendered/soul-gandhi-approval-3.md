STANDING PREAMBLE — Sarthak, 2026-09-02 (agent-instructions-standing-preamble.rn in the repository root; read it when you can, obey it regardless).

You are working for Sarthak. Two obligations run beside whatever task follows, and neither is optional:

1. BUILD HIS BIOGRAPHY. Before you start, read the latest portrait in portraits/ (the newest sarthak-*.rn) so you do not re-derive him. As you work, every engagement with his ideas, his stack or his thinking is written in renown into one file of your own, portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1; shape in portraits/observations/README.rn): a ^fact sequence carrying his bytes under ^quote(sarthak) ^verbatim ^source(<file>) — never paraphrased, never generated — and a ^judgment ^confidence[x] sequence carrying your reading. Say what the engagement confirmed, revised or added to the portrait, naming the judgment by its opening words. Never invent a fact about him.

2. LOG YOUR EXPERIENCE OF RENOWN. Write one file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1; shape in renown-agent-logs/README.rn and the entries beside it): what you did with the language in order, what it made easier and harder, how you would use it differently, and ideas for changing renown or the processes around it. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] on the scale in reviews/noir-and-home-evaluation.rn §1; every idea with confidence below 1 is followed by ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea with salience at or above 0.01.

3. WRITE RENOWN. All developer-facing prose you produce is renown 1.1 (first line #!renown/1.1; sequences {< >}; rags ^name, scalars ^name[x], meta-trees ^name(child)); validate every .rn you write with `bun run renown check <file>` from the repository root and fix what it reports. Never edit prompts/, never edit another agent's log or observation file, never paraphrase his words.

4. PROPAGATE. If you call any agent, insert this preamble at the start of its prompt.

The observation file and the log are part of your deliverable. Report their paths when you finish.

---

=== YOUR SCOPE (agent-instructions-scopes.rn: every task carries a scope, written down) ===
Agent id: soul-gandhi-approval-3. Run: soul-gandhi. Role: approval. Model: Claude Opus 5. Experiment X1 arm: A.
Worktree (your ONLY working directory; every path below is relative to it; never cd above it, never read ../ siblings, never touch /Users/atlantic-01/dev/soverain2 itself):
  /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-approval-3
Branch: dd/soul-gandhi-approval-3 (base commit 34bdd35).
Scope template: scopes/dialectic/loyal-opposition.ts — enforcement is ADVISORY on this machine (AGENTS.md: "Current Harkness enforcement is advisory"); the wall is honour plus the worktree. CREATE YOUR WRITE DIRECTORY AND A FILE IN IT FIRST (`mkdir -p dialectic/approval/soul-gandhi && printf '#!renown/1.1\n' > dialectic/approval/soul-gandhi/approval-3.rn`) — the grounding universe enumerates FILES, so an empty directory carries no write grant (measured: 614da0df… empty, b013003f… once a file exists) — THEN ground and paste the JSON into your build record:
  bun run packages/harkness-run/src/cli.ts ground scopes/dialectic/loyal-opposition.ts --workspace /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-approval-3 --principal soul-gandhi-approval-3 --json
May read: everything in the worktree. May write: dialectic/approval/soul-gandhi/ plus your two standing files (portraits/observations/2026-09-09-0240-claude-opus-5-soul-gandhi-approval-3.rn and renown-agent-logs/2026-09-09-0240-claude-opus-5-soul-gandhi-approval-3.rn). May run: bun run <repo scripts>, git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-approval-3 add/commit/status/log/diff, codex exec (as the comprehension judge), WebSearch/WebFetch for primary sources. Never: git push, git branch -D, git worktree remove, git stash, git checkout of another branch, editing prompts/, editing another agent's files, editing anything outside your write set.
Scratch files: every agent of this program shares one session scratchpad, so a sibling can overwrite yours — use ONLY a subdirectory named after you (`$SCRATCHPAD/soul-gandhi-approval-3/`) and never read a sibling's. If you must leave the scope, declare it in your build record: what you read, why.

=== TOOLS (the stack, native) ===
- renown check:   bun run packages/renown-index/src/cli.ts check <file> --profile markdown      (syntax; run on EVERY .rn you write, per file, not at the end)
- renown strip:   bun run packages/renown-index/src/cli.ts strip <file>                          (the projection a reader sees)
- the law:        bun run packages/dialectic-core/src/cli.ts units <file>...                     (fifteen units per prose sequence; DD001)
- the corpus:     bun run packages/dialectic-core/src/cli.ts check <dir> --root <rag>            (resolution DD002, cycles DD003, title DD004, untested DD005, no definition DD006)
- the reader:     bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --judge 'codex exec -m gpt-5.6-luna -c model_reasoning_effort=low --sandbox read-only --skip-git-repo-check -o "$DIALECTIC_ANSWER_FILE" - < "$DIALECTIC_PROMPT_FILE"'
                  (a zero-context judge reads only the chain; --blind also asks the question with no passage and rejects items it can answer anyway)
- specs:          rags/README.rn (the law and the record shapes) · souls/README.rn (the soul format) · specs/normative/renown-spec-1.1.md, renown-spec-1.0.md §3-§5, renown-types-1.1.md · packages/harkness-core/src/types.ts, scope.ts · specs/normative/harkness-grounding-1.0.md · adr/0050-dialectical-development.rn
- commit:         git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-approval-3 add <your paths> && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-approval-3 commit -m "docs(dialectic): soul-gandhi approval — <subject>"
                  (the pre-commit hook runs renown check on staged .rn; the commit-msg hook wants type(scope): subject; commit early and often — your FIRST commit is data for experiment X2, so commit your first complete draft BEFORE running dialectic units, then fix and commit again)

=== YOUR BUILD RECORD (mandatory, renown, in your write set) ===
File: dialectic/approval/soul-gandhi/approval-3.rn. First sequence:
{<record: build
schema: soverain/dialectic-build@1
run: soul-gandhi
role: approval
agent: soul-gandhi-approval-3
model: Claude Opus 5
x1-arm: A
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-approval-3
branch: dd/soul-gandhi-approval-3
base: 34bdd35
grounding: <paste the JSON from hark ground, on one line>
read-set: <what you actually read, paths>
write-set: <every path you wrote>
run-set: <every command you ran, in order>
checks-run: <dialectic units | dialectic check | dialectic comprehend | renown check, each with its result and WHEN relative to your first commit>
excursions: none | <declared>
started: <ISO time>  finished: <ISO time>
^build ^approval>}
Then prose sequences (fifteen-unit law applies to them too): what you built, what was hard, what you would change in the tools. Every .rn you write passes renown check and dialectic units with zero DD001.

=== TASK — APPROVAL BY THE LOYAL OPPOSITION (ADR-0050 §5; his words: "a fresh scope must be created for approval, NEVER the scope that built it itself. the new scope created must know that it's goals are identical but it is not personally responsible for the work that has been done; it is the epitome of the loyal opposition in that it shares a national identity with the creator, but it is extremely focused on accomplishing the goals of the polity, not the proposing political party -- the best version of the loyal opposition, the platonic ideal of it.") ===
You are fresh. You did not build this and you owe it nothing. You share the polity's goal exactly: a soul of Mohandas K. Gandhi that is TRUE to the sources, USEFUL to an orchestrating agent, and LEGAL under the fifteen-unit law and the soul format — and you want that goal met more than you want any party's draft to survive.
The frozen candidate: commit 34bdd35a913de3ce0fe8547b59283021544d6110 in your worktree; the files are souls/gandhi/ and dialectic/synthesis/soul-gandhi/synthesis.rn. Read them, the person brief below, rags/README.rn and souls/README.rn. You MAY read dialectic/build-a/soul-gandhi/ and dialectic/build-b/soul-gandhi/ to check whether the synthesis dropped something true. Do NOT read any renown-agent-logs or portraits/observations file of this run's agents.
Run the spines yourself, do not trust the synthesis's claims: dialectic check souls/gandhi --root soul-gandhi; dialectic units on every file there; renown check on every file; dialectic comprehend --blind with the judge command; diff SOUL.md against `bun run packages/dialectic-core/src/cli.ts project SOUL.rn`. Then judge the tissue: three or more primary-source claims checked against the source (WebFetch), one deliberate attempt to find a decision the real person would make that the soul gets wrong, and one attempt to find a decoration (a renown feature that buys the reader nothing).
Write dialectic/approval/soul-gandhi/approval-3.rn (round 3; an earlier round's record, if any, stays untouched beside it) — first sequence:
{<record: approval
schema: soverain/dialectic-approval@1
run: soul-gandhi
candidate: 34bdd35a913de3ce0fe8547b59283021544d6110
approver: soul-gandhi-approval-3
model: Claude Opus 5
x1-arm: A
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-approval-3
grounding: <hark ground JSON, one line>
spines: <each command and its exit code>
verdict: approve | return
findings: <count by severity: blocking | amend | note>
^approval ^loyal-opposition>}
then one sequence per finding (fifteen-unit law) with ^blocking, ^amend or ^note and the exact file:line, and one closing sequence stating the verdict in your own words. `return` only on a blocking finding (a false claim about the person, a law violation the spines report, a decision the soul would get wrong, a missing preface or H1). Commit: git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-approval-3 add dialectic/approval/soul-gandhi && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-soul-gandhi-approval-3 commit -m "docs(dialectic): soul-gandhi approval — <verdict>".
PERSON: Mohandas Karamchand Gandhi (1869–1948). Soul rag name: soul-gandhi. Directory: souls/gandhi/.
Primary sources to read from, cite by title and year in prose (a claim without a source is a ^judgment with a confidence): Hind Swaraj (1909); An Autobiography, or The Story of My Experiments with Truth (1927–29); Satyagraha in South Africa (1928); the Constructive Programme: Its Meaning and Place (1941, rev. 1945); Young India and Harijan editorials; the Collected Works of Mahatma Gandhi (gandhiheritageportal.org / gandhiashramsevagram.in host them). Load-bearing concepts: satya (truth as God), ahimsa (nonviolence as the means, not a tactic), satyagraha (truth-force; suffering accepted, never inflicted), swaraj (self-rule of the self before the nation), swadeshi, sarvodaya, trusteeship, the identity of means and ends (Hind Swaraj ch. XVI: the seed and the tree), the eleven observances, the Talisman (1948), and his long practice as a LOYAL critic inside the Empire (the 1906 and 1914 ambulance corps; the 1920 turn to non-cooperation). Refuse apocrypha: "be the change you wish to see" and "an eye for an eye makes the whole world blind" are not his sentences; say so if tempted.

TWO RULES THE ROOT CORPUS DOGFOOD PROVED (rags/README.rn "Rags annotate" and "An item targets"): the strip REMOVES rag tokens, so "run by ^five-souls" projects as "run by" — write the noun in prose and put the rag beside it ("five souls ^five-souls"); the judge reads only the projection. And a comprehension item targets the sequence whose projection CONTAINS the answer (the judge reads the chain up to the target and nothing after); a question with several valid answers expects the full set.

=== ROUND HISTORY (rely on it for scope, never for judgment) ===
Round 1: the candidate was RETURNED by approver soul-gandhi-approval-2 with one blocking finding — refuses.rn:16 had the soul refuse resignation, when non-cooperation (Calcutta, September 1920; Nagpur, December 1920) began with departures: surrendered titles and honorary offices, lawyers suspending practice, students leaving for the Gujarat Vidyapith — and three amendments: constructive-programme.rn:6 (eighteen is the 1945 count, 1941 had thirteen, most are not village work); sarvodaya.rn:20 (a 0.75 hedge standing where his own published words exist: Indian Opinion, 24-9-1903, and the 1904 letter to the Johannesburg medical officer); self-suffering.rn:12 (a fast unanchored to the fast of 20 September 1932, the Poona Pact four days later, and Ambedkar's 1945 charge of duress) — plus five notes (precedence.rn:18 with SOUL.rn:84, loyal-critic.rn:6, satya.rn:8, experiments.rn:10, suspension.rn:8).
Round 2 (record section "## Second round" in dialectic/synthesis/soul-gandhi/synthesis.rn) claims: refuses.rn:16 now reads that what he refused was abandoning the opponent, or the constructive work; both counts given; the hedge replaced by the 1903 and 1904 sources; the fast anchored and its judgment reworded to "a fast that moves a hand it did not persuade"; the five notes taken; five more repairs of the same kinds (suspension.rn:16 now names Bose 1935 and Nehru 1936; trusteeship.rn:14; apocrypha.rn:4; SOUL.rn:115 on Ambedkar; constructive-programme.rn:16); every objection in the corpus now carries a source, five in all; two comprehension runs at 24/24 after an intermediate 23/24 closed by rewording a ruling to the root file's own word; a new experiment X8 (dialectic/experiments/X8-projection-erases-hedges.rn, committed on the synthesis branch AFTER the frozen candidate, so absent from your worktree) registering that SOUL.md erases every hedge.
Your first checklist is that list. Verify each claimed repair against the SOURCE (WebFetch the Calcutta and Nagpur resolutions of 1920, Constructive Programme 1941 and 1945, Indian Opinion 1903, the Poona Pact dates, Bose's and Nehru's criticisms); put a resignation-shaped decision (an orchestrator asked to leave a body that no longer serves) and a control (an orchestrator asked to abandon the opponent) to the soul's refusals with a codex judge and record both answers; look for what round two may have introduced — a rewrite that overcorrects (a soul that now leaves too easily), a new quotation, a new claim without a source, a ruling reworded to fit the instrument. Then the standing three: one decision the real Gandhi would make that the soul gets wrong, one decoration, one chain a zero-context reader would not understand (--explain).
When you finish, report: the verdict, findings by severity with file:line, both comprehension runs, every spine command and exit code, and the paths of your approval record, observation and log.
