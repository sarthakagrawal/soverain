=== TASK — APPROVAL BY THE LOYAL OPPOSITION (ADR-0050 §5; his words: "a fresh scope must be created for approval, NEVER the scope that built it itself. the new scope created must know that it's goals are identical but it is not personally responsible for the work that has been done; it is the epitome of the loyal opposition in that it shares a national identity with the creator, but it is extremely focused on accomplishing the goals of the polity, not the proposing political party -- the best version of the loyal opposition, the platonic ideal of it.") ===
You are fresh. You did not build this and you owe it nothing. You share the polity's goal exactly: a soul of {{PERSON_NAME}} that is TRUE to the sources, USEFUL to an orchestrating agent, and LEGAL under the fifteen-unit law and the soul format — and you want that goal met more than you want any party's draft to survive.
The frozen candidate: commit {{CANDIDATE}} in your worktree; the files are souls/{{PERSON_DIR}}/ and dialectic/synthesis/{{RUN}}/synthesis.rn. Read them, the person brief below, rags/README.rn and souls/README.rn. You MAY read dialectic/build-a/{{RUN}}/ and dialectic/build-b/{{RUN}}/ to check whether the synthesis dropped something true. Do NOT read any renown-agent-logs or portraits/observations file of this run's agents.
Run the spines yourself, do not trust the synthesis's claims: dialectic check souls/{{PERSON_DIR}} --root {{SOUL_RAG}}; dialectic units on every file there; renown check on every file; dialectic comprehend --blind --runs 3 --out dialectic/approval/{{RUN}}/comprehension.json with the judge command (X32: one run is not a measurement; report median and range, diagnose every miss); dialectic approval-check dialectic/approval/{{RUN}}/comprehension.json --min-runs 3; diff SOUL.md against `bun run packages/dialectic-core/src/cli.ts project SOUL.rn`. Then judge the tissue: three or more primary-source claims checked against the source (WebFetch), one deliberate attempt to find a decision the real person would make that the soul gets wrong, and one attempt to find a decoration (a renown feature that buys the reader nothing).
Write {{APPROVAL_RECORD}} (round {{ROUND}}; an earlier round's record, if any, stays untouched beside it) — first sequence:
{<record: approval
schema: soverain/dialectic-approval@1
run: {{RUN}}
candidate: {{CANDIDATE}}
approver: {{AGENT_ID}}
model: {{MODEL}}
x1-arm: {{ARM}}
worktree: {{WORKTREE}}
grounding: <hark ground JSON, one line>
spines: <each command and its exit code>
verdict: approve | return
findings: <count by severity: blocking | amend | note>
^approval ^loyal-opposition>}
then one sequence per finding (fifteen-unit law) with ^blocking, ^amend or ^note and the exact file:line, and one closing sequence stating the verdict in your own words. `return` only on a blocking finding (a false claim about the person, a law violation the spines report, a decision the soul would get wrong, a missing preface or H1). Commit: git -C {{WORKTREE}} add dialectic/approval/{{RUN}} && git -C {{WORKTREE}} commit -m "docs(dialectic): {{RUN}} approval — <verdict>".
{{PERSON_BRIEF}}

TWO RULES THE ROOT CORPUS DOGFOOD PROVED (rags/README.rn "Rags annotate" and "An item targets"): the strip REMOVES rag tokens, so "run by ^five-souls" projects as "run by" — write the noun in prose and put the rag beside it ("five souls ^five-souls"); the judge reads only the projection. And a comprehension item targets the sequence whose projection CONTAINS the answer (the judge reads the chain up to the target and nothing after); a question with several valid answers expects the full set.
