=== TASK — RESEARCH (stage 1 of 2; a separate builder will build from your record and nothing else) ===
Question: read THE BRIEF at the end of this prompt. It carries three wants a Fable 5.1 portrait read from what it built, the sources, and the orchestrator's hypotheses about where each want lives in the bytes. Your job is to turn the brief into a research record a fresh Opus 5 builder can execute WITHOUT you: verified facts, the options, one recommendation per want with a falsifier, and a build spec precise to the file, the test and the acceptance command.

Order of work:
(1) Ground your scope (see above). (2) Read program.rn §1, §3, §4, §5, §6 and §7; harness/cycle.ts in full; harness/ratchet.ts; harness/judge-command.sh; packages/sprint-core/src/judge.ts, run.ts, spawner.ts, series.ts, store.ts and cli.ts; packages/sprint-core/prompts/tissue-judgment.rn; one request file under requests/ and its judgment under judgments/; ratchet.rn; findings.rn; the other sources the brief names. (3) VERIFY every hypothesis in the brief against the bytes — quote the line and its path — and mark each confirmed, refuted or unmeasurable; where a command settles it and the command only reads, run it (bun test; a spine with --no-ledger; git log, show, diff). Do not run cycle.ts, chains.ts or ratchet.ts — they write. (4) For each of the three wants, lay out at least two options, with what each can and cannot verify from inside an agent session, its cost in files and in judge calls, and what it leaves as the owner's act. (5) Recommend one design per want. (6) Write the build spec. (7) Triage every open question against the L5/L6 bar and decide the sub-L6 ones yourself, in the record. (8) renown check the record; write your standing files; final message.

The record: {{RECORD_PATH}}, schema soverain/stack-sprints-research@1. Header, exactly these fields:
{<record: research
schema: soverain/stack-sprints-research@1
id: {{SLUG}}
brief: research/stack-sprints/pipeline/briefs/{{SLUG}}.md
question: <one sentence>
status: complete | blocked | partial
agent: {{AGENT_ID}}
model: {{MODEL}}
worktree: {{WORKTREE}}
branch: {{BRANCH}}
base: {{BASE}}
grounding: <the hark ground JSON, on one line>
read-set: <the paths you read>
run-set: <the commands you ran, in order>
excursions: none | <declared>
started: <ISO time>
finished: <ISO time>
^research ^header>}
Sections, in this order, each a markdown H2: 1 Facts verified (one ^fact sequence per hypothesis or new fact, each carrying ^source(<atom>) and the path and line or the command in prose; a refuted hypothesis says so and what the bytes say instead) · 2 Options, per want · 3 Recommendation, per want, each followed by a ^falsifier sequence (the reading that would show the design wrong) · 4 Build spec · 5 Open questions (only those above the bar, as design-question drafts) · 6 What this research could not settle.
The build spec (section 4) is the contract, and it must contain, for each want, in this order: the exact files to create or change, by path; the tests to write FIRST — file, test name, what it asserts, and the specific mutant each must kill (a constant-returning stub, a flipped comparison, a skipped branch, a dropped guard); the acceptance commands with their expected output, runnable from the worktree root; the predicted delta in the program's own numbers (ratchet.rn's blocked, judged, carried and gate-only; a findings.rn line; a new sprint's first evidence tags and value); which edits touch product code (packages/sprint-core) and therefore go to a merge gate; the exact write set the builder needs, so the orchestrator can check it against scopes/stack-sprints/builder.ts; and, wherever an act is the owner's alone, the literal payload text of the approval-desk card (approvals/FORMAT.rn) the builder files. Prefer the smallest build whose result the program's own instruments can see. A design the fleet cannot verify from inside a session must say exactly which step is unverifiable and give the one command by which the owner verifies it.
Boundary: write only your record (and sibling files under research/stack-sprints/research/ if it must be split) and your two standing files. No edits anywhere else; no git add or commit — the orchestrator commits your record, and that commit is the freeze the builder builds from.
