# ADR-0030: Renown is the language of all developer-facing prose

## Status

Accepted (user directive 2026-08-20, clarifying the `AGENTS.md` rule they authored)

## Context

The user added a governance rule to `AGENTS.md`: "Use the renown language (.rn)
to contain all content of semantic value meant for external consumption or
self-reflection." They then clarified its intent verbatim:

> "agents should always be writing intermediate documents as they work like
> ADRs, handoff documents, contracts for what should be done, comments in code,
> etc. my request is for all natural language written for developers (not shown
> to the user of an app) the natural language should be written in renown, so
> that the power of renown can be used to structure things and provide more
> information for future readers. I still want computer code to be produced."

{<The substance is annotation, not renaming. The repository's own corpus is already overwhelmingly `.md` and the indexer reads those documents as renown — a file extension is a flag, not the capability. What has been missing is the *use* of the language: sequences that bound a claim and rags that say what kind of claim it is. ^decision ^rationale>}

PLAN v2 §7 already ratified the file-level half ("any file that would be .md or
.json is authored .rn"). This ADR adds the half that carries the value.

## Decision

**1 — Scope.** {<Every natural-language artifact written for developers is authored as renown: ADRs, DECISIONS entries, plans, interface contracts, handoff documents, proposals, characterizations, capability demands, request briefs, and comments inside source code. Excluded: text rendered to an app's end user (product copy, UI strings, user-facing docs), which stays in its own form. ^decision ^constraint>}

**2 — Code stays code.** {<Source files remain `.ts`, `.rs`, `.sh` and compile unchanged; no `.ts.rn` host is required. Renown lives in their *comments*, which `@soverain/renown-profiles-code` already scans as prose. This is why the profile scanners exist. ^decision ^constraint>} {<Deliberate exclusion, carried from ADR-0013: the LSP must not be pointed at `.ts`/`.py`, whose `profileForPath` returns null there — it would carpet the repo's TypeScript in false RN006. Code annotations are scanned by the code profiles, never by the markdown profile. ^hazard ^carried>}

**3 — Starter vocabulary.** {<A coined tag costs nothing and the registry lints near-misses, so the vocabulary opens rather than gates. For prose: `^decision`, `^rationale`, `^constraint`, `^assumption`, `^risk`, `^evidence`, `^reversal`, `^owner`, `^blocked-by`, `^supersedes`. For code comments: `^invariant`, `^why`, `^hazard`, `^contract`. Declaring them as typed tags is a follow-on, not a precondition. ^decision ^vocabulary>}

**4 — What earns a sequence.** {<Annotate load-bearing claims — a decision, a constraint that binds later work, an assumption a future reader could otherwise mistake for fact, a hazard, or a measurement with its source. Do not wrap every paragraph: a document where everything is tagged carries no more signal than one where nothing is. ^decision ^rationale>}

**5 — Extensions, staged.** {<New prose files are authored `.rn` wherever no tool mandates otherwise. Existing `.md` documents are valid renown today and are annotated in place; they are renamed opportunistically, when the tooling that names them can move at the same time. ^decision ^sequencing>} {<Hard blocker on the ADR directory specifically: `subagent/hooks/check-adr.ts` pins `/^[0-9]{4}-.+\.md$/` and skips any `adr/` file not ending `.md`, so renaming ADRs before that harness change would break every guarded commit. This ADR is therefore `.md` by necessity and annotated by intent. ^blocked-by ^evidence>}

## Consequences

- {<Immediate and unconditional: every document this program authors from now on is written in renown, annotated per §4. No migration is required for that to start. ^owner>}
- Queued as Fable engineering (policy v3): widen `check-adr.ts` to accept
  `NNNN-*.{md,rn}`, then migrate the ADR corpus; sweep path pins in tests,
  demos, and hooks in the same change per the standing inverted-assertion rule.
- The repo corpus becomes queryable in the way the product promises —
  `renown query --scope '^decision'` over the program's own record is the
  dogfood case the stack exists to serve.
- {<Reversal: user directive. The annotations are additive and compile away, so backing this out costs a strip pass, not a rewrite. ^reversal>}
