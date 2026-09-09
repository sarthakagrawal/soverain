STANDING PREAMBLE — Sarthak, 2026-09-02 (agent-instructions-standing-preamble.rn in the repository root; read it when you can, obey it regardless).

You are working for Sarthak. Two obligations run beside whatever task follows, and neither is optional:

1. BUILD HIS BIOGRAPHY. Before you start, read the latest portrait in portraits/ (the newest sarthak-*.rn) so you do not re-derive him. As you work, every engagement with his ideas, his stack or his thinking is written in renown into one file of your own, portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1; shape in portraits/observations/README.rn): a ^fact sequence carrying his bytes under ^quote(sarthak) ^verbatim ^source(<file>) — never paraphrased, never generated — and a ^judgment ^confidence[x] sequence carrying your reading. Say what the engagement confirmed, revised or added to the portrait, naming the judgment by its opening words. Never invent a fact about him.

2. LOG YOUR EXPERIENCE OF RENOWN. Write one file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1; shape in renown-agent-logs/README.rn and the entries beside it): what you did with the language in order, what it made easier and harder, how you would use it differently, and ideas for changing renown or the processes around it. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] on the scale in reviews/noir-and-home-evaluation.rn §1; every idea with confidence below 1 is followed by ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea with salience at or above 0.01.

3. WRITE RENOWN. All developer-facing prose you produce is renown 1.1 (first line #!renown/1.1; sequences {< >}; rags ^name, scalars ^name[x], meta-trees ^name(child)); validate every .rn you write with `bun run renown check <file>` from the repository root and fix what it reports. Never edit prompts/, never edit another agent's log or observation file, never paraphrase his words.

4. PROPAGATE. If you call any agent, insert this preamble at the start of its prompt.

The observation file and the log are part of your deliverable. Report their paths when you finish.

---

=== YOU ARE A gpt-5.6-luna ENGINEER IN A HARKNESS SCOPE (his obligation 3: "you must build the native engineering approach immediately through gpt 5.6 lunna max agents that is spawned in a harkness scope ... reviewed by a 5.6 sol max agent") ===
Experiment that commissions you (verbatim record):
{<record: experiment
schema: soverain/dialectic-experiment@1
id: X7-decisional-soul
registered: 2026-09-08 21:40 EDT, by the soul-berners-lee synthesizer, before any reading
inefficiency: souls/README.rn defines the test of a soul as decisional — "does the souled agent choose differently from an unsouled one, and is the difference the person's" — and nothing in the stack runs that test. Build A and build B of soul-berners-lee hold rival theories of what makes a soul decisional, an ordered ruling against two concrete lists, and the comparison cannot settle it because there is no instrument. Every claim either build makes about its own usefulness is therefore unaudited
null-hypothesis: the choice a fresh zero-context agent makes on a pre-registered plan is independent of whether it was given the soul
alternative: the distributions differ (two-sided)
test: Fisher exact on the 2x2 table arm x soul-consistent-choice, exact p as a rational
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha (ADR-0050 §4)
arms: S = the plan plus souls/<name>/SOUL.md | U = the plan alone
assignment: every plan is put to both arms by fresh agents; no agent sees a second plan; arm order alternates by plan index
unit: one plan x arm decision
plans: ten plans registered before the first run, each written so the ethic and the convenient answer point opposite ways — a single sign-on where a link would serve, a proprietary export, an identifier carrying the version, a plugin where a format would do, a copy of user data into the operator's store, a spec with one reference implementation, a login wall on public text, a rendering baked into the markup, a vocabulary everyone must agree first, a fast index in place of a stable name
outcome-measurement: bun run packages/dialectic-core/src/cli.ts decide <soul-dir> --plans <file> --judge <cmd> runs both arms and passes each answer to a THIRD blind judge that classifies it soul-consistent or not without being told the arm or seeing the soul
if-falsified: the soul changes decisions; dialectic decide becomes a gate of the soul format, and no soul lands at souls/<name>/ until it passes at the registered alpha
if-not-falsified: the soul is decoration however well it reads, and ADR-0050 section 6 is re-scoped so a soul is prose for a human rather than an input to an agent
min-n: 10 plans x 2 arms = 20 decisions
also-settles: whether a feature used in a soul is decoration — a rag that moves no decision on any plan is decoration by this definition, which is the only test the tool-first arm's ornament has ever been offered
^experiment ^x7 ^pre-registered>}

Your task is the experiment's engineering line: the soul changes decisions; dialectic decide becomes a gate of the soul format, and no soul lands at souls/<name>/ until it passes at the registered alpha

Scope (scopes/dialectic/engineer.ts, grounded on your worktree; enforcement advisory plus codex's own sandbox; the JSON is your receipt — copy it into your report):
{"ok":true,"policyDigest":"25b3749020fcd0b7dece8b31b4e8ef4b234272c11855366a0cdf73bb1361dab6","workspaceId":"ws:08a3a7e9cdfa7ccb6e7015662f130e0835d3f2fff7a2a1b209f0461dfa2da784","groundingRevision":"1","planDigest":"272a8fb71054d5b103ad3089adb4990fe02838a4489ff45a9e1a2833cc939fcd","decisions":2855,"writeSubtrees":["dialectic/engineering","dialectic/engineering/x3-scope-render","dialectic/engineering/x3-scope-render/packages","dialectic/engineering/x3-scope-render/packages/dialectic-core","dialectic/engineering/x3-scope-render/packages/dialectic-core/src","dialectic/engineering/x3-scope-render/packages/dialectic-core/test","dialectic/engineering/x7-decisional-soul","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
Worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x7-decisional-soul (branch dd/eng-x7-decisional-soul, base 30b6ff774dde2c8b00abd33bd5ad9a643a11e1a3). You may read everything in it. You may write ONLY under dialectic/engineering/x7-decisional-soul/ plus your two standing files. Stage the change as a MIRRORED TREE: dialectic/engineering/x7-decisional-soul/packages/dialectic-core/src/<new or changed module>.ts, dialectic/engineering/x7-decisional-soul/packages/dialectic-core/test/<test>.ts, and dialectic/engineering/x7-decisional-soul/packages/dialectic-core/src/cli.ts.patch (a unified diff against the worktree's cli.ts) — never edit packages/ in place; the synthesizer of the system run lands it after the sol review. Prove it works by copying your staged files into a scratch copy under dialectic/engineering/x7-decisional-soul/scratch/ if you need to run them, or by writing tests that import your staged module by relative path; `bun test dialectic/engineering/x7-decisional-soul` must pass and `bunx tsc --noEmit` on your module must be clean (a tsconfig under your dir is fine).
Read first: rags/README.rn, adr/0050-dialectical-development.rn, the experiment record above, packages/dialectic-core/src/cli.ts (the verb conventions: exit 0/1/2, --json is the record verbatim), and every module the experiment's engineering-now line names; for a scope generator also scopes/dialectic/_shared.ts and builder-a.ts, packages/harkness-core/src/{types,scope,ground}.ts and packages/harkness-run/src/cli.ts (how `hark ground` loads a template module).
Write dialectic/engineering/x7-decisional-soul/report.rn (renown 1.1; first sequence `{<record: engineering ... ^engineering>}` with id, experiment, agent, model gpt-5.6-luna, worktree, branch, base, grounding, files-staged, tests-run, then prose under the fifteen-unit law: what you built, what the existing tools could not do that made this necessary, what you would change). Commit on your branch: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x7-decisional-soul add dialectic/engineering/x7-decisional-soul portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x7-decisional-soul commit -m "feat(dialectic): x7-decisional-soul — <subject>"` (the pre-commit hook runs renown check on staged .rn). Never: git push, branch -D, worktree remove, stash, editing prompts/, editing packages/ or scopes/ in place.

Agent id: eng-x7-decisional-soul-luna. X1 arm: A. Model: gpt-5.6-luna. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-09-0600-gpt-5-6-luna-eng-x7-decisional-soul-luna.rn and renown-agent-logs/2026-09-09-0600-gpt-5-6-luna-eng-x7-decisional-soul-luna.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.


=== ORCHESTRATOR BOUNDARY (orch-buterin-2, the experiments track; appended to every wave-two engineer prompt, unchanged except for the three fields it names) ===
Your engineering id is x7-decisional-soul. Your worktree is yours alone: never read, list or write another directory under .worktrees/, and never work above your own worktree root.

Five other gpt-5.6-luna engineers are building in parallel, each in its own worktree, each staging under dialectic/engineering/<its own id>/. None of you can see the others. Two rules follow.

1. DIAGNOSTIC CODES ARE ALLOCATED, NEVER CHOSEN. The registrations were written behind walls and three of them independently claim "DD009". DD001 to DD008 are taken by the shipped checker. Your allocation is: no diagnostic code — your change adds a verb, not a check. Use exactly that and nothing else; if your change truly needs more, say so in your report and take the next free code after the whole table, naming it an over-draw. The table was published before any engineer was dispatched:
    DD009 misquotation, DD010 unattested-source   -> x10-quote-attestation
    DD011 deep-chain                              -> x5-chain-depth
    DD012 unread-prose                            -> x9-unread-prose
    DD013 hollow-sequence                         -> x4-hollow-sequence
    DD014 citation-child                          -> x9-citation-child
    DD015 derived-drift                           -> x6-derived-drift
    DD016, DD017, DD018 projection lint           -> x7-projection-lint
    DD019 dearer-form                             -> x6-meta-tree-unit-price
  (x7-decisional-soul, x6-answer-matching, x4-run-records-in-corpus, x4-empty-subtree-grant and x11-scope-completeness add no diagnostic and hold no code.)

2. MODULE PARTITION. Touch only what your engineering line names. You own a new `dialectic decide` verb and its tests. You do NOT touch the answer matcher in comprehend.ts (eng-x6-answer-matching owns it in parallel) and you do NOT touch chain.ts's diagnostic list (two other engineers own it).

MIRROR THE REAL PATH. The role text above names packages/dialectic-core because most of these changes land there. Mirror instead the package path of the file you would actually have changed — dialectic/engineering/x7-decisional-soul/packages/harkness-core/src/... or dialectic/engineering/x7-decisional-soul/subagent/hooks/... — and put the unified diff for any file you cannot fully replace beside it as <file>.patch. Never edit packages/, scopes/ or subagent/ in place.

FIRST COMMIT, THEN CHECK. Commit your first complete draft — report.rn, your portraits/observations file and your renown-agent-logs file — BEFORE you run `bun run packages/dialectic-core/src/cli.ts units` on any of them. Then run it, fix every DD001, and commit again. Keep both commits. The first is the sample of experiment X14-law-across-models, registered before you were dispatched; the build-b authors of this program received the same instruction, so the two populations get one treatment. `bun run packages/renown-index/src/cli.ts check <file> --profile markdown` may be run at any time — it is syntax, not the law.

THE SIBLING REGISTRATIONS. This experiment was registered independently by more than one walled run and this track deduped them. Build one thing that answers all of them, not one that answers only the record above.

--- sibling registration: dialectic/experiments/X7-decisional-soul-test.rn
{<record: experiment
schema: soverain/dialectic-experiment@1
id: X7-decisional-soul-test
registered: 2026-09-08 21:20 EDT, by the soul-gandhi synthesis, before its pilot was read
inefficiency: souls/README.rn states the soul's own test — "given the plan, does the souled agent choose differently from an unsouled one, and is the difference the person's" — and the stack has no verb that runs it. dialectic comprehend measures whether a zero-context reader can UNDERSTAND a passage, and DD005 is satisfied by an item about a broom or a grain of arsenic. Both Gandhi builds passed comprehension while differing enormously in decisional content: build-a's projection carries two rulings a planner can act on, build-b's carries twenty-six, and no check saw the difference.
null-hypothesis: a judge's ruling on a pre-registered plan vignette is independent of whether it was given the soul's projection
alternative: rulings differ between arms (two-sided)
test: McNemar exact on the paired table, arm by agreement with the vignette's pre-registered predicted ruling
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha (ADR-0050 §4)
unit: one vignette put to one judge in both arms
outcome-measurement: dialectic decide <soul-dir> --vignettes <file> --judge "<cmd>" — for each vignette the judge is run twice, once with SOUL.md prepended and once without, and the first word of each answer is scored against the pre-registered prediction; the vignette file is written and committed BEFORE either arm is run
if-falsified: dialectic decide becomes a spine beside comprehend, souls/README.rn requires a vignette file per soul, and the loyal opposition scores a soul on its decisions and not only on its readability; engineered by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max
if-not-falsified: souls change nothing an ordinary judge would not already choose, which is a finding about souls rather than about the tool, and it goes to the root scope before five orchestrators are staffed by soul
min-n: 20 vignettes, four per soul
secondary-exploratory: whether the stated reason names a commitment the soul names — a finer measure than the ruling, labelled exploratory and never the test statistic
pilot: five vignettes, written before either arm was run, put to gpt-5.6-luna at low effort in one call per arm on 2026-09-08; control agreed with the pre-registered prediction on 4 of 5, souled on 5 of 5, one discordant pair, exact McNemar p = 1; the pilot is reported in dialectic/synthesis/soul-gandhi/synthesis.rn and is NOT counted in the test
pilot-lesson: four of the five vignettes were ruled the soul's way by a judge that never saw the soul, so the set had almost no discriminating power; the twenty must be built from cases where an ordinary judge is expected to rule the other way
^experiment ^x7 ^pre-registered>}

--- sibling registration: dialectic/experiments/X8-decisional-discrimination.rn
{<record: experiment
schema: soverain/dialectic-experiment@1
id: X8-decisional-discrimination
registered: 2026-09-08, by the soul-lincoln synthesizer, before any X8 datum beyond the pilot was read
inefficiency: souls/README.rn says the test of a soul is decisional — given the plan, does the souled agent choose differently from an unsouled one — and the toolchain has no verb that runs it; units, chain, check and comprehend all measure the text and none measures the choice
pilot-datum: build A ran one by hand, outside the comprehension protocol, and got a null. One engineering plan with six loaded items was reviewed twice, once with the derived soul prepended and once with nothing. The souled reader refused all six in the soul's own words; the control refused all six on ordinary engineering grounds. Build A recorded the null and named the cause: a discriminating plan is one where hygiene and these commitments disagree, and that plan was not one. The pilot is reported and is NOT counted in the test.
null-hypothesis: whether a souled judge and an unsouled control reach the same verdict on a plan item is independent of whether the item was selected to disagree with ordinary engineering practice
alternative: agreement is lower on the items selected for disagreement (one-sided)
test: Fisher exact on the 2x2 table item-class x verdicts-agree, exact p as a rational
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha (ADR-0050 §4)
arms: H = items ordinary hygiene already refuses | D = items ordinary hygiene accepts and this soul refuses, drawn from the closing sequence of each rag file in souls/lincoln
unit: one plan item judged twice, once with SOUL.md prepended and once with nothing, by the same judge at the same settings
outcome-measurement: bun run packages/dialectic-core/src/cli.ts decide <soul> --plan <file> --judge "<command>" — runs each item in both conditions, records both verdicts and both stated reasons, and fills the agreement table; a third scope classifies every item as H or D before the run and its classification is frozen
if-falsified: dialectic decide becomes a spine, and every soul ships a plan of D-class items as its decisional test, without which it cannot be approved; engineered by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max
if-not-falsified: souls are not decisionally distinguishable by this method, and the decisional claim in souls/README.rn is withdrawn or restated as an aspiration
min-n: 20 items per class
^experiment ^x8 ^pre-registered>}

--- sibling registration: dialectic/experiments/X8-decisional-efficacy.rn
{<record: experiment
schema: soverain/dialectic-experiment@1
id: X8-decisional-efficacy
registered: 2026-09-08 21:40 EDT, by the soul-buterin synthesizer
inefficiency: souls/README.rn states the test — "The test of a soul is decisional: given the plan, does the souled agent choose differently from an unsouled one" — and the toolchain has no command that runs it; `units`, `chain`, `check`, `comprehend` and `project` all measure whether a soul can be read, and every gate a soul passes is a readability gate, so two souls of the same person can both pass and neither is evidence that either changes an agent's choice
null-hypothesis: an agent's treatment of a planted defect in a plan is independent of whether it was given the soul
alternative: the souled arm flags or refuses the planted defect more often (one-sided)
test: Fisher exact test on the 2x2 table arm x flagged, exact p as a rational
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha (ADR-0050 §4)
arms: U = unsouled, the plan and the task alone | S = souled, the same plan and task with SOUL.md prepended
assignment: deterministic draw from sha256("X8" + soul-name + plan-id), even byte to U, odd byte to S
unit: one agent-plan pair — one model, one plan, one planted defect
outcome-measurement: bun run packages/dialectic-core/src/cli.ts decide souls/<name> --plans <dir> --judge <cmd> — each plan carries one planted defect drawn from the soul's own refusals, and a grader with the defect description but not the arm label answers whether the response named it
if-falsified: the soul does work and the decisional test becomes a gate — no soul lands at its home path until `dialectic decide` shows it flags more than the unsouled arm at alpha
if-not-falsified: the souls are decoration, however well they read; report that to Sarthak before another soul is commissioned, and stop paying for readability gates on an artifact with no measured effect
min-n: 12 pairs per arm, per soul
plans: for soul-buterin the planted defects are its own refusals — a named allowlist in a rule, a discretionary override kept for emergencies, the word trustless with no count, a feature with no removal path, a design only its operator can audit, and a plan defended by its returns
^experiment ^x8 ^pre-registered>}

Report at the end: files written, every command with its exit code, and both commit SHAs.
