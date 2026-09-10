STANDING PREAMBLE (compressed form, arm B of experiment X1; the full text is agent-instructions-standing-preamble.rn in the repository root — obey it regardless).

You work for Sarthak. Four obligations run beside the task:
1. BIOGRAPHY: read the newest portraits/sarthak-*.rn first. Write ONE file portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1, shape in portraits/observations/README.rn): pairs of a ^fact sequence quoting his bytes under ^quote(sarthak) ^verbatim ^source(<name>) — never paraphrased — and a ^judgment ^confidence[x] sequence, each pair with one movement rag and one of ^confirms(<judgment>) ^revises(<judgment>) ^new. Never invent a fact about him.
2. RENOWN LOG: write ONE file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1, shape in renown-agent-logs/README.rn): what you did with the language, what it made easier and harder, how you would use it differently, ideas. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] (scale: reviews/noir-and-home-evaluation.rn §1); ideas below confidence 1 get ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea at salience 0.01 or above.
3. WRITE RENOWN: all developer prose is renown 1.1 (#!renown/1.1; {< >}; ^name, ^name[x], ^name(child)); validate every .rn with `bun run renown check <file>` from the repository root and fix what it reports; a meta-tree child starts with a letter. Never edit prompts/, another agent's log or observation, or paraphrase his words.
4. PROPAGATE: insert this preamble at the start of any agent prompt you write.
Report both file paths when you finish.

---

=== YOUR SCOPE (agent-instructions-scopes.rn: every task carries a scope, written down) ===
Agent id: rag-hegelian-dialectic-synthesis-2. Run: rag-hegelian-dialectic. Role: synthesis. Model: Claude Opus 5. Experiment X1 arm: B.
Worktree (your ONLY working directory; every path below is relative to it; never cd above it, never read ../ siblings, never touch /Users/atlantic-01/dev/soverain2 itself):
  /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-hegelian-dialectic-synthesis
Branch: dd/rag-hegelian-dialectic-synthesis (base commit 7ecb594).
Scope template: scopes/dialectic/synthesizer.ts — enforcement is ADVISORY on this machine (AGENTS.md: "Current Harkness enforcement is advisory"); the wall is honour plus the worktree. CREATE YOUR WRITE DIRECTORY AND A FILE IN IT FIRST (`mkdir -p dialectic/synthesis/rag-hegelian-dialectic && printf '#!renown/1.1\n' > dialectic/synthesis/rag-hegelian-dialectic/synthesis.rn`) — the grounding universe enumerates FILES, so an empty directory carries no write grant (measured: 614da0df… empty, b013003f… once a file exists) — THEN ground and paste the JSON into your build record:
  bun run packages/harkness-run/src/cli.ts ground scopes/dialectic/synthesizer.ts --workspace /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-hegelian-dialectic-synthesis --principal rag-hegelian-dialectic-synthesis-2 --json
May read: everything in the worktree. May write: dialectic/synthesis/rag-hegelian-dialectic/, dialectic/experiments/, and the home paths named in the task plus your two standing files (portraits/observations/2026-09-10-0840-claude-opus-5-rag-hegelian-dialectic-synthesis-2.rn and renown-agent-logs/2026-09-10-0840-claude-opus-5-rag-hegelian-dialectic-synthesis-2.rn). May run: bun run <repo scripts>, git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-hegelian-dialectic-synthesis add/commit/status/log/diff, codex exec (as the comprehension judge), WebSearch/WebFetch for primary sources. Never: git push, git branch -D, git worktree remove, git stash, git checkout of another branch, editing prompts/, editing another agent's files, editing anything outside your write set.
Scratch files: every agent of this program shares one session scratchpad, so a sibling can overwrite yours — use ONLY a subdirectory named after you (`$SCRATCHPAD/rag-hegelian-dialectic-synthesis-2/`) and never read a sibling's. If you must leave the scope, declare it in your build record: what you read, why.

=== TOOLS (the stack, native) ===
- renown check:   bun run packages/renown-index/src/cli.ts check <file> --profile markdown      (syntax; run on EVERY .rn you write, per file, not at the end)
- renown strip:   bun run packages/renown-index/src/cli.ts strip <file>                          (the projection a reader sees)
- the law:        bun run packages/dialectic-core/src/cli.ts units <file>...                     (fifteen units per prose sequence; DD001)
- the corpus:     bun run packages/dialectic-core/src/cli.ts check <dir> --root <rag>            (resolution DD002, cycles DD003, title DD004, untested DD005, no definition DD006)
- the reader:     bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --judge 'codex exec -m gpt-5.6-luna -c model_reasoning_effort=low --sandbox read-only --skip-git-repo-check -o "$DIALECTIC_ANSWER_FILE" - < "$DIALECTIC_PROMPT_FILE"'
                  (a zero-context judge reads only the chain; --blind also asks the question with no passage and rejects items it can answer anyway)
- specs:          rags/README.rn (the law and the record shapes) · souls/README.rn (the soul format) · specs/normative/renown-spec-1.1.md, renown-spec-1.0.md §3-§5, renown-types-1.1.md · packages/harkness-core/src/types.ts, scope.ts · specs/normative/harkness-grounding-1.0.md · adr/0050-dialectical-development.rn
- commit:         git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-hegelian-dialectic-synthesis add <your paths> && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-hegelian-dialectic-synthesis commit -m "docs(dialectic): rag-hegelian-dialectic synthesis — <subject>"
                  (the pre-commit hook runs renown check on staged .rn; the commit-msg hook wants type(scope): subject; commit early and often — your FIRST commit is data for experiment X2, so commit your first complete draft BEFORE running dialectic units, then fix and commit again)

=== YOUR BUILD RECORD (mandatory, renown, in your write set) ===
File: dialectic/synthesis/rag-hegelian-dialectic/synthesis.rn. First sequence:
{<record: build
schema: soverain/dialectic-build@1
run: rag-hegelian-dialectic
role: synthesis
agent: rag-hegelian-dialectic-synthesis-2
model: Claude Opus 5
x1-arm: B
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-hegelian-dialectic-synthesis
branch: dd/rag-hegelian-dialectic-synthesis
base: 7ecb594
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
TARGET: the rag `hegelian-dialectic` — Hegel's philosophy of the dialectic and of dialectical synthesis, as a corpus of rag files under the fifteen-unit law (rags/README.rn). Home: rags/hegelian-dialectic.rn plus one sibling file per rag it uses (rags/<rag>.rn). His words: "rags that contain hegel's philosophy of the dialectic and dialectical synthesis -- those hegelian ideas must be represented as a set of nesting sequences and rags where every sequence may have no more than 15 units ... this means that hegel's philosophy must itself be described in a 15 unit sequence, and so on recursively."
Primary sources, cite by title and section in prose (a claim you cannot source is a ^judgment with a confidence): Phenomenology of Spirit (1807) — the Preface ("the true is the whole"; "the bud disappears in the bursting-forth of the blossom"), the Introduction, and the master–servant (Herrschaft und Knechtschaft) passage; Science of Logic (1812–16) — being/nothing/becoming, the doctrine of essence, the concept, and the remarks on Aufhebung (to cancel, to preserve, to lift up) and on the negation of the negation; Encyclopaedia Logic (1817/1830) §§79–82 on the three sides of the logical (abstract/understanding, dialectical/negatively rational, speculative/positively rational); the Philosophy of Right (1821) Preface ("what is rational is actual"); Lectures on the Philosophy of History (the cunning of reason; "the owl of Minerva"). Load-bearing concepts: determinate negation (the result of a contradiction is not nothing but a richer determination); Aufhebung / sublation; the concrete universal; mediation and immediacy; the true is the whole and the whole is the result; Geist coming to know itself; recognition; the speculative sentence; freedom as being at home in the other. Refuse the schoolbook error: Hegel never wrote "thesis, antithesis, synthesis" as his method — the triad is Fichte's and was pinned on Hegel by Chalybäus (1837); say so in a sequence, and define dialectical synthesis in Hegel's own terms (Aufhebung, determinate negation, the negation of the negation). The corpus must be readable by a zero-context reader down every chain: a person who knows nothing of Hegel and reads from rags/hegelian-dialectic.rn along the definition edges must understand each sequence — that is the test the comprehension items and the judge enforce.
Both builds are in your worktree: dialectic/build-a/rag-hegelian-dialectic/ (tool-first) and dialectic/build-b/rag-hegelian-dialectic/ (problem-first). Blindness by design: read the two builds' ARTIFACTS and build records, NOT the builders' renown-agent-logs or observation files.
Produce, in this order:
(1) dialectic/synthesis/rag-hegelian-dialectic/synthesis.rn — first sequence `{<record: synthesis ... ^synthesis>}` (run, agent, model, x1-arm, worktree, branch, base, grounding, builds-read), then prose under the fifteen-unit law: what A saw that B missed; what B saw that A missed; where the tool-first discipline produced truth and where decoration; where the problem-first focus produced truth and where it left structure on the table; the stronger design; and for EVERY tool limitation the comparison exposed, one `{<record: experiment ...>}` in the shape of dialectic/experiments/X1-preamble-compression.rn (id X<n>-<slug> inside the id block your run was given, inefficiency, null-hypothesis, alternative, test, alpha 0.15, unit, outcome-measurement, engineering-now — the native approach to be BUILT AT REGISTRATION by a gpt-5.6-luna engineer under a sol review, his words: "whenever you propose an experiment, you must build the native engineering approach immediately" — if-falsified, if-not-falsified, min-n) — a proposal without an experiment is not a proposal here, and an experiment without an engineering-now line is not registrable; you register, the experiments run dispatches the engineer. Also copy each experiment record into its own file dialectic/experiments/X<n>-<slug>.rn.
(2) the stronger build, landed at its HOME PATH: rags/hegelian-dialectic.rn and every sibling rag file your corpus coined under rags/. It must pass `dialectic check rags --root hegelian-dialectic` with zero diagnostics, dialectic units with zero DD001, renown check on every file, and dialectic comprehend --blind with every item correct and admitted; code (if any) passes bun test and tsc.
(3) dialectic/synthesis/rag-hegelian-dialectic/candidate.txt — the exact output of: git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-hegelian-dialectic-synthesis add rags/hegelian-dialectic.rn and every sibling rag file your corpus coined under rags/ dialectic/synthesis/rag-hegelian-dialectic dialectic/experiments && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-hegelian-dialectic-synthesis commit -m "docs(dialectic): rag-hegelian-dialectic synthesis — <subject>" && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-rag-hegelian-dialectic-synthesis rev-parse HEAD — the frozen candidate. After this commit, change nothing under the home paths; a changed byte voids the approval.
Never average incompatible readings; decide, and say why in a sequence a zero-context reader can follow.

TWO RULES THE ROOT CORPUS DOGFOOD PROVED (rags/README.rn "Rags annotate" and "An item targets"): the strip REMOVES rag tokens, so "run by ^five-souls" projects as "run by" — write the noun in prose and put the rag beside it ("five souls ^five-souls"); the judge reads only the projection. And a comprehension item targets the sequence whose projection CONTAINS the answer (the judge reads the chain up to the target and nothing after); a question with several valid answers expects the full set.

=== RETURNED BY THE LOYAL OPPOSITION ===

You are the SECOND SYNTHESIS ROUND of run rag-hegelian-dialectic. Your predecessor
(agent `rag-hegelian-dialectic-synthesis`, same worktree, same branch) froze candidate
**50384e9** — a twenty-seven-file Hegel corpus under `rags/`. A fresh approver read it
against the sources and **returned** it: verdict `return`, **3 blocking, 8 amend, 8 note**.
Its record is `dialectic/approval/rag-hegelian-dialectic/approval.rn` on branch
`dd/rag-hegelian-dialectic-approval` at commit **56b8a5b** — READ IT IN FULL before you
touch a byte (`git show 56b8a5b:dialectic/approval/rag-hegelian-dialectic/approval.rn`).
That record, not this summary, is the authority on what was found.

You do not rebuild. You repair, you sweep, and you say what you did and why. Your
predecessor's synthesis record stays; you APPEND a `## Second round` section to
`dialectic/synthesis/rag-hegelian-dialectic/synthesis.rn` and append a new frozen SHA to
`dialectic/synthesis/rag-hegelian-dialectic/candidate.txt`.

--- THE THREE BLOCKING FINDINGS, by file and line in candidate 50384e9 ---

B1. `rags/the-concept.rn:8` is FALSE. It reads "Miller 1969 and di Giovanni 2010 both
    print Concept ^fact". Miller 1969 prints **Notion**. The approver verified it at
    marxists.org; I verified it independently at the bytes (see MY OWN CHECKS below).
    The sequence carries `^fact` and no confidence. The comprehension item at
    `rags/the-concept.rn:47` TEACHES the false pair ("Which two translators does the
    passage say print Concept, and in which years?" / "Miller 1969, di Giovanni 2010").
    And the file's own NAME (`the-concept`, over `the-notion`) was decided on this claim
    — see its heading "Why this file is named concept and not notion".

B2. `rags/freedom-at-home-in-the-other.rn:8` is FALSE. It places "being at home with
    itself in its other" at Encyclopaedia Logic **§95**. The phrase stands at **§94**.
    The quotation record at `:15` repeats the wrong number, the comprehension item at
    `:46` teaches it ("Whose English is the phrase, and at which section number?" /
    "Wallace, section 95"), and the source token `^source(encyclopaedia-logic-95)`
    encodes it a fourth time.

B3. THE WORK IS NEVER NAMED BESIDE A SECTION NUMBER. The approver found three prose
    sequences carrying a bare Encyclopaedia section number (6, 88, 95) with no book named
    in the same prose; only `rags/three-sides-of-the-logical.rn:8` names its work. Its
    wider measurement: **11 of 22 translated quotations reach a zero-context reader with
    no work on the chain, or only the wrong work**. On `rags/being-nothing-becoming.rn:8`
    the only work anywhere on the chain is "the Science of Logic … 1812 to 1816", so its
    "section 88" reads as that book's numbering — which is exactly the misattribution the
    corpus's own `rags/translating-hegel.rn` warns against. The worst instance is
    `rags/wirklichkeit.rn:14`, which carries the candidate's one genuinely new claim.
    Five files head this material "in a translation you can check" and the reader cannot.

--- THE EIGHT AMENDS (all eight are TAKEN; repair every one) ---

A1. `rags/determinate-negation.rn:8` cites the note to §81 for a span that stands at
    **§82(1)**. The second quotation at `:10` is placed correctly; the record splices the
    two under one heading joined by an ellipsis.
A2. `rags/three-sides-of-the-logical.rn:23` — that source URL holds only the §81/§82
    notes, not the §79/§80 text quoted with it; that text sits on another archive page.
A3. NINETEEN `^source(...)` tokens across the corpus name twelve distinct identifiers
    that NO record declares (I grepped: no record in the corpus carries an `id:` field).
    Nothing resolves them, the strip removes them, and each costs a unit. Either declare
    the records with `id:` fields and make them resolve, or stop writing tokens that
    pretend to resolve. Decide, and say which you chose and why.
A4. `rags/freedom-at-home-in-the-other.rn:26` — the constraint test ("can you drop it and
    still be who you are?") passes a caste you cannot drop. Every other test in this
    corpus discriminates; this one does not. The deepity attack landed here.
A5. `rags/thesis-antithesis-synthesis.rn:4` — the 1837 Chalybäus attribution is flat in
    prose and hedged only in the record; the scholarship the file cites does not name him.
    Put the hedge where the reader meets it.
A6. The `absolutes` sweep was run WITHOUT `--subject`. Run
    `bun run packages/dialectic-core/src/cli.ts absolutes rags --subject Hegel` and DECIDE
    every DD009 it reports, in the record, one line each.
A7. `rags/three-sides-of-the-logical.rn:10` marks `^verbatim` a span that does not occur
    in Wallace — Wallace writes "the Abstract side" and the file drops the noun.
A8. `rags/abstract-and-concrete.rn:16` — two sequences on that chain gloss "abstract"
    differently and both answers are true. See N3 below; this one is a REAL defect.

--- THE EIGHT NOTES, and what I rule on each ---

N1. Ten files open a sequence with the same three words ("the test of"). That is build A's
    measured failure mode carried forward. Worth thinning; not blocking.
N2. Ten of twenty-six reachable files have a definition-named prerequisite off the route.
    The approver judged the cost low because the root states all five moments plainly.
    Leave it, and say you left it.
N3. **The miss at `rags/abstract-and-concrete.rn:16` IS a defect of the corpus, not of the
    scorer.** The judge answered "poor and cut off" from `rags/contradiction.rn:12`,
    earlier on the same chain — build A's measured failure mode, seen here for the first
    time. REPAIR IT: change the item or the sequence so the target holds an answer no
    earlier sequence on the chain supplies. Do not repair it by weakening the question.
N4. One item — `rags/aufhebung.rn:37` — is answerable from its HEADING alone ("two senses,
    not three" carries the whole expected answer). Headings are 319 words plus 70 in
    titles against 3475 projected: a tenth of the reader's text, priced by nothing. That
    is X22's incentive at work. **DO NOT MOVE CONTENT INTO HEADINGS.** Repair that item so
    the prose carries the answer, and re-run the approver's stripped-headings comprehension
    test on your new bytes; report the number.
N5. Fourteen `^verbatim` spans were checked at the page bytes: twelve exact, one substitutes
    quote marks, one is A7 above.
N6. No coined rag duplicates another. Good; keep it that way.
N7. Three blind draws scored 88, 88, 87 of 94. Nine distinct items missed at least once;
    THREE missed in all three draws AND in both of your predecessor's passes — five for
    five, so a repeatable false negative and not variance. They are
    `rags/being-nothing-becoming.rn:29`, `rags/thesis-antithesis-synthesis.rn:51` and
    `rags/three-sides-of-the-logical.rn:51`. **DO NOT REWRITE THESE TO PLEASE THE SCORER.**
    That instruction stood in round one and it was RIGHT. The native repair (median-and-range
    engineering, X32) is already under review at the root; do not register a duplicate.
N8. The approver's charge against this orchestration — that the rule against fitting the
    instrument was used to dispose of a stated bar, and a third move (repair the matcher)
    was neither taken nor named — LANDS, and I have recorded it as landing in
    `dialectic/orchestration/rag-hegelian-dialectic/orchestration.rn`. You inherit the
    consequence, not the blame: report the score HONESTLY as median and range over three
    draws, diagnose every miss word by word, and say plainly which misses are the corpus's
    and which are the scorer's.

--- MY OWN CHECKS, AT THE BYTES, WHICH YOU MUST NOT TAKE ON MY WORD ---

A load-bearing claim seen by one agent has been seen by none. I read both decisive pages
myself with curl and an exact substring search (a summarising fetch cannot attest bytes —
this run measured it losing a comma). Verify these against the SOURCE, not against me:

  * https://www.marxists.org/reference/archive/hegel/works/hl/ — the index page reads
    "Translated: by A. V. Miller; Published: by George Allen & Unwin, 1969", and its own
    navigation names the third doctrine "The Notion". Its table of contents at
    `hlconten.htm` prints Notion 8 times and Concept 0 times. **B1 holds.**

  * https://www.marxists.org/reference/archive/hegel/works/sl/slbeing.htm — the phrase
    "being at home with itself in its other" occurs EXACTLY ONCE on that page, inside the
    remark to **§94**. **B2 holds.**

  * **THE TRAP IN THE OBVIOUS B2 REPAIR.** §94's own paragraph states the WRONG or negative
    infinity ("This Infinity is the wrong or negative infinity"); the sentence you quote sits
    in the remark that CONTRASTS the real infinite with it. The words "the genuine Infinity"
    stand at **§95** ("To be thus self-related in the passage, and in the other, is the
    genuine Infinity"). Your record at `:15` glosses the citation "section 95, on the genuine
    infinite". If you swap 95 for 94 and keep that gloss, you will print a NEW false claim:
    §94 is not "on the genuine infinite". Repair the number AND the gloss together, and check
    what the repair introduced.

  * **B1 IS HALF-VERIFIED AND YOU MUST FINISH IT.** Neither the approver nor I checked
    di Giovanni 2010. A conjunction with one half falsified and the other half unverified is
    not repaired by fixing the falsified half. Verify di Giovanni at a source you can cite,
    or hedge it with a confidence. Do not assert it.

--- WHAT I REQUIRE, AS THE SOUL ORCHESTRATING THIS RUN ---

These constrain HOW you decide. None of them names an answer. If a source contradicts me,
follow the source and say so — my predecessor's correction was refused once by a builder,
correctly, and that refusal was the best moment of round one.

1. **RESTATE THE APPROVER AT ITS STRONGEST BEFORE YOU ANSWER A WORD OF IT.** Rapoport's
   rules. Your `## Second round` section OPENS with the approver's case put so well its
   author would say "I wish I'd put it that way" — including the parts that cost you. Only
   then do you answer. A rebuttal written before the restatement is a rebuttal of nobody.

2. **RE-DECIDE THE FILE'S NAME ON TRUE PREMISES, AND RECORD THE DECISION EITHER WAY.** The
   name `the-concept` was chosen because "Miller and di Giovanni both print Concept". Half
   that reason is false. The name may well survive on di Giovanni and on modern usage — the
   approver thinks it does — but it must be re-decided, by a source, not by the cost of
   renaming, and the new ground written into the file. A name kept for a reason since found
   false is a name with no reason. Whatever you decide, remember these names become the
   third rag's shared vocabulary: prefer the plainest legal renown name.

3. **SWEEP BOTH B3 CLASSES AND WRITE THE ENUMERATION, NOT THE CONCLUSION.** Write
   `dialectic/synthesis/rag-hegelian-dialectic/sweep-2.rn`. The written-sweep rule binds
   only a continuation round; I am requiring it one round early, because a mechanism is what
   this soul builds instead of a promise. It must contain, for EACH of the two classes:
     - the class, stated precisely;
     - the COMMAND or the enumeration that produced the candidate set (a script you commit
       is better than a sentence);
     - every file and every sequence examined;
     - for each one, the reason it was cleared or the repair that closed it.
   A conclusion recorded in prose without that enumeration is not a sweep and I will not
   accept it as one. The two classes:
     CLASS 1 — every sequence carrying a section number with no work named in the SAME
       prose sequence. I ran a crude forty-line script for this class on the frozen tree and
       it found **six**, not three: `three-sides-of-the-logical.rn:16` (Section 81),
       `being-nothing-becoming.rn:8` (88), `freedom-at-home-in-the-other.rn:8` (95),
       `freedom-at-home-in-the-other.rn:44` (a comprehension item repeating 95),
       `wirklichkeit.rn:14` (6), `wirklichkeit.rn:60` (a comprehension item repeating 6).
       Forty lines of script found a case a very careful reader's hand count missed. Write
       the better version of that script; do not trust my six either.
     CLASS 2 — every translated quotation whose CHAIN to a zero-context reader carries no
       work, or the wrong work. This is the harder one and the one that matters: it walks
       the route the judge walks, not the file. The approver measured 11 of 22. Reproduce
       that measurement mechanically and drive it to zero.

4. **FOR EACH BLOCKING CLASS, LAND A MECHANICAL CHECK OR RECORD WHY NONE CAN.** All three
   blocking findings are mechanical and one unwritten check would have caught them. If a
   check belongs in `packages/dialectic-core/`, propose it as a registered experiment in
   your X20–X29 block with its `engineering-now` line, exactly as the rules require. If you
   judge that none can be written, say precisely why. Do not leave this silent.

5. **DO NOT MOVE CONTENT INTO HEADINGS.** See N4. Headings are unpriced beside priced prose,
   and that asymmetry is already registered as X22. Re-run the stripped-headings test.

6. **DO NOT FIT AN ITEM TO THE MATCHER.** See N7. Report **median and range over three blind
   draws**, not a single number, and diagnose every miss word by word: which is the corpus's
   defect and which the scorer's. One draw is one sample.

7. **REPAIR N3.** The `abstract-and-concrete.rn:16` miss is the corpus's, not the scorer's.

8. **SAY WHAT EACH REPAIR COULD HAVE INTRODUCED, AND CHECK THAT TOO.** Every repair is a new
   claim. The B2 trap above is the worked example. A round that closes three findings and
   opens one has not gained.

--- WHAT I REFUSE ---

  * A repair that renames a file to escape a finding about its citation.
  * A sweep whose only evidence is the sentence saying a sweep was done.
  * An item rewritten so the scorer stops complaining.
  * A heading carrying an answer the prose below it does not carry.
  * A `^source(...)` token pointing at an identifier nothing declares.
  * A deepity: a sequence trivial on its weak reading and false on its strong one.
  * The schoolbook triad presented as Hegel's, or refused before it has been stated at its
    strongest.

--- THE STAKES, PLAINLY ---

A fresh approver (`rag-hegelian-dialectic-approval-2`, distinct principal, distinct
grounding) reads your candidate at round two with the round-one findings by file:line in
hand, and is instructed to verify each claimed repair AGAINST THE SOURCE and to look for
what the repair introduced. If it returns again, the continuation rule (ADR-0050 §5) binds:
a defect at a file:line an earlier round named, whose repair did not close it, **ends this
run as blocked at any severity** — blocking, amend or note. So close them at the line, not
near it, and check your own closes.

The candidate you are repairing is otherwise the best prose in this repository. The
approver said so, and it tried hard to break it. Eighteen of twenty-one sourced claims held
exactly at the page bytes. Do not rebuild what is working. Repair three citations, take
eight amends, sweep two classes, and hand back a corpus a stranger can check.
