---
name: find-tradeoffs
description: Identify, research, record, and track every material tradeoff entailed by a prompt. Use when the user invokes find-tradeoffs or requests a structured decision analysis with recommendations, assumptions, alternatives, credentialed human sources, feedback tracking, isolated follow-up analysis, implementation planning, and auditable Git history.
---

# Find Tradeoffs

Maintain `<git-root>/genAI-tradeoffs` as the durable source of truth. Read
[`references/store-contract.md`](references/store-contract.md) completely before mutating it.

## Enforce these invariants

- Resolve the project with `git rev-parse --show-toplevel`. Stop and ask before initializing Git when none exists.
- Run `scripts/tradeoffs.py` for every store mutation. Never directly edit the store's JSON, CSV, Markdown, or generated README.
- Let each mutating command lint before committing, stage only its exact owned paths, commit one logical transaction, and verify those paths are clean. Stop on any failure.
- Preserve unrelated changes. Stop if a command's owned path was already modified or staged.
- Use fresh subagents for every independent compartment below. Omit model and reasoning overrides so they inherit the caller's settings. Make subagents return structured findings only; keep all writes and commits in the coordinating agent.
- Fail closed if subagents, required web research, credential evidence, source coverage, linting, or Git commits are unavailable. Never fabricate compliance.
- Treat exhaustive identification as a coverage obligation, not as a provable guarantee. Preserve material uncertainty as an explicit assumption.

Set a task-specific variable to this skill's directory, then invoke the CLI as:

```bash
python3 "$TRADEOFFS_SKILL_DIR/scripts/tradeoffs.py" --project <git-root> <command>
```

## Start or resume an invocation

1. Run `init`, then `lint`. Initialization creates or verifies `README.md`,
   `kinds_of_tradeoffs.json`, `tradeoffs.csv`, `analyses/`, and `proposed_plans/` and commits
   created files.
2. Read the prompt and relevant project materials without changing them.
3. Ask exactly once for this invocation, and pause:

   > Are there other kinds of tradeoffs not represented in the current `kinds_of_tradeoffs.json` registry that are relevant to this prompt? Reply “No” or give each kind a short name and description.

4. Resume the same invocation without asking again. Add each requested kind only with
   `kind add`; use `kind edit` or `kind remove` for later changes. Run `lint` after each
   command. Refuse to remove a referenced kind unless the CLI can migrate it to a valid
   replacement.

The initial registry must cover user experience, customer-developer experience, the user's
personal developer experience while building, build cost, maintenance cost, non-source-code
implementation/distribution cost, security, reliability, mathematical and formal guarantees,
ultimate-goal alignment, and proxy-goal alignment.

## Compartmentalize discovery and analysis

Launch independent, non-writing subagents with inherited model and reasoning, in parallel up to
the available limit and in waves thereafter:

1. Extract every explicit or implicit competing choice, constraint, affected goal, proxy goal,
   and hidden tradeoff from the prompt.
2. Map every candidate across every registered kind, including explicit “no identified effect”
   findings.
3. Inspect project materials for current goals, proxy goals, architecture, invariants,
   mathematical claims, formal guarantees, and implementation constraints.
4. Research sources and separately verify authorship, credentials, disciplinary coverage, and
   relevance.
5. Propose one recommendation, all relied-upon assumptions, and exactly two best alternatives
   if assumptions fail.
6. Adversarially review omissions, unsupported assumptions, goal drift, proxy substitution,
   security/reliability failures, and weakened formal guarantees.

Merge and deduplicate the structured findings. Split distinct decisions into distinct
tradeoffs; do not hide multiple independent choices in one row.

## Meet the source standard

Browse the internet during initial analysis. For every tradeoff, cite human-authored documents
that directly inform it and collectively cover all of these expertise areas:

- software engineering
- statistics
- logic
- probability
- type theory
- theory of programming languages
- design theory
- practical design

Require a named human author or named human editorial body and independent evidence that the
author's relevant expertise is recognized through a university, professional or standards body,
peer-reviewed venue, formal credential, or documented senior appointment. Record the author,
credential, issuer, credential-evidence URL, expertise labels, document URL, and relevance.
Prefer primary papers, standards, books or chapters available online, university materials, and
professional guidance. Reject anonymous pages, unattributed AI output, scraped mirrors,
popularity alone, and sources whose authority is unrelated to their assigned discipline. One
source may cover several areas only when the recorded credential evidence supports each area.

The linter verifies structure and coverage, but the agent remains responsible for factual
authorship, credential, and relevance checks. Stop if these checks cannot be completed.

## Record tradeoffs

For each tradeoff, create a temporary JSON spec matching the store contract outside the managed
directory. Then run `tradeoff add <spec>`. The command must atomically render the analysis,
append the CSV row, regenerate the README catalog, lint, and commit only those files.

Require each record to contain:

- an RFC 3339 UTC identification timestamp and unique hyphenated slug;
- a name, description, and prose synopsis of at most 75 words;
- registered kind IDs only;
- a one-sentence top-line recommendation;
- every relied-upon assumption with stable IDs;
- exactly two best alternatives tied to failed assumptions;
- free-form analysis, explicit effects on goals/proxies/formal guarantees, and all source and
  credential evidence; and
- an append-only question/revision log at the bottom.

Feedback fields may remain empty only while awaiting the user's answer. Once answered, store
exactly `True` or `False`. Store human comments as timestamped JSON objects inside the CSV cell.

## Ask for feedback

After committing all new analyses, show each recommendation and its assumptions. Ask for each
tradeoff:

1. Do you agree with all the following assumptions: `<complete list>`? Yes/No.
2. Do you agree with and want to execute the top-line recommendation, “`<sentence>`”? Yes/No.
3. Do you want a new subagent using `<actual model and reasoning level>` to make an implementation
   plan and save it in `genAI-tradeoffs/proposed_plans`? Yes/No.

Accept `Yes, No, Yes` as one comma-separated triple for one tradeoff. For multiple tradeoffs,
also accept deterministic labeled triples such as
`first-slug=Yes,No,Yes; second-slug=No,Yes,No`. Reject ambiguous counts or labels.

Do not invent runtime metadata. If the exact model or reasoning label is not exposed, say
“the current calling model and reasoning level, inherited.” Record answers with `feedback`:

- answer 1 -> `user_agreed_all_assumptions`;
- answer 2 -> `user_agreed_recommendation`;
- answer 3 `Yes` -> `user_found_analysis_useful=True` and plan authorization;
- a later follow-up after answers 1 and 2 were both `Yes` ->
  `user_found_analysis_useful=True`.

Save the exact reply and other human remarks as comments. A `Yes` never authorizes executing the
recommendation; execution requires a separate explicit request.

## Create an authorized plan

When answer 3 is `Yes`, launch a fresh subagent with `fork_turns="none"` and inherited model and
reasoning. Provide only the tradeoff slug, the durable directory path, and instructions to read
only relevant files there. Have it return plan text without writing files. Save that text through
`plan add`, which must lint and commit it. Do not execute the plan without separate authorization.

Revise an existing authorized plan only through `plan revise`. Supply the SHA-256 of the exact
current plan with `--expected-sha256`; the command must reject stale input, dirty managed paths,
invalid Markdown, and no-op revisions before committing the replacement as one transaction.

This fresh-subagent procedure is the enforceable equivalent of clearing chat context. Never claim
that the parent conversation was literally erased.

## Answer follow-up questions from the store only

For a follow-up about a recorded analysis:

1. Immediately launch a fresh subagent with `fork_turns="none"`, inherited model and reasoning,
   the exact question, the target slug, and the store path. Require it to read only the store.
2. Search for a passage that fully answers the question. Prefer exact, attributed quotations,
   then faithful local paraphrase. Do not browse or use outside knowledge.
3. If no stored passage fully answers it, say before answering:

   > No passage in `genAI-tradeoffs` fully answers this question; the following is new synthesis based only on the stored material.

4. For every direct-human, indirect-human, or agent-generated question that provokes new text,
   run `followup` with a temporary JSON spec. Integrate the new prose into the main analysis and
   append a timestamped audit bullet at the bottom with the question, origin, answer mode, and
   substantive content commit.
5. Use the CLI's two-commit protocol: commit the substantive analysis first, then make a second
   bookkeeping commit that inserts the first commit's hash. A commit cannot contain its own hash.
6. Record the exact human question/comment. If the stored first two feedback answers are `True`,
   ensure usefulness becomes `True`.

## Finish

Run `lint`, confirm every CLI-owned path is clean, and report changed paths and commit hashes.
Return the feedback questions whenever new analyses still await answers; otherwise return the
requested plan or store-grounded follow-up answer.
