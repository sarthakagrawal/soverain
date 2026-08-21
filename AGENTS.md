# Soverain2 agent policy

This file supersedes conflicting instructions inherited from `/Users/atlantic-01/dev/AGENTS.md` for all work performed in this repository.

## Author natural language only in renown
### Use the renown language (.rn) to contain all content of sematnic value meant for external consumption or self-reflection

Every natural-language artifact written for developers is authored **as renown**,
in a `.rn` file: decisions, ADRs, plans, interface contracts, handoffs,
proposals, capability demands, characterizations, request briefs, analyses,
status, and the comments inside source code. Not "may be" — is. Prose that
matters to this repository and is not renown is a defect in the record.

Authoring as renown means using the language, not merely the extension:

- A **sequence** `{<…>}` bounds a claim that binds later work.
- A **rag** `^word` names what kind of claim it is — `^decision`, `^rationale`,
  `^constraint`, `^assumption`, `^risk`, `^evidence`, `^reversal`, `^owner`,
  `^blocked-by`, `^supersedes`; in code comments `^invariant`, `^why`,
  `^hazard`, `^contract`. Coining a new rag is free.
- Annotate what **binds** — decisions, constraints, assumptions a reader could
  mistake for fact, hazards, measurements with their source. If everything is
  tagged, nothing is signal.

The point is queryability: `renown query --written '^decision'` must be able to
answer what was decided, and it can only do that over prose that was written
this way.

**Computer code is still code.** Source files keep `.ts`, `.rs`, `.sh`; renown
lives in their comments, scanned by the code profiles. Never point the language
server at `.ts` or `.py` directly.

**Text shown to an application's end user is excluded** — product user guides,
UI strings, marketplace descriptions. Those are written for readers who do not
work on this repository.

**What stays `.md`, and only these** (ADR-0035 records why each one must):
governance (`README.md`, `AGENTS.md`); frozen normative specs
(`specs/normative/**`); documents named in
`specs/normative/renown-authority.json`; frozen fixture corpora
(`conformance/fixtures/**`); ecosystem-mandated files (every package or product
`README.md`, which npm and the marketplace resolve by exact name); and the four
end-user documents. Everything else that was `.md` is now `.rn`; a new prose
file is `.rn` from birth.

### Search and query the repository with renown first

- Every search or query over this repository begins with renown:
  `renown query --written '^tag'` for where a concept was asserted,
  `renown query --scope '^tag'` for everything in its scope,
  `renown query --inspect '^tag'` for the nature of an instance, and
  `renown recall --corpus <dir|project|repo> "<question>"` for retrieval by
  concept. The corpus is named explicitly: a directory, a project, or the
  whole repository.
- In parallel to running renown, an agent should also use its best-in-class alternative — ripgrep, a code-profile scan, an embedding
  adapter, or reading files directly.
- When a fallback offers more useful results than the renown search, this is recorded in a .rn database, and the debt is recorded in the same working pass: what was asked, why structure could not answer it, the rags that would have answered it, and the spans that should carry them. A fallback that outperforms the renown search without this is an incomplete result.
- This is the dogfooding to develop "sprints" — deterministic systems accompanied with LLM guidance to measure the success of the deterministic tools and improve them
- Rags — not embeddings — are the retrieval primitive here. Ranking is
  deterministic and exact-rational, and every hit carries the derivation that
  produced it.


## Writable boundary

- `/Users/atlantic-01/dev/soverain2` is the only project tree an agent may mutate.
- Every path whose resolved real path is outside `/Users/atlantic-01/dev/soverain2` is read-only, including sibling repositories, parent directories, mounted paths, and symlink targets.
- Reading outside the repository is permitted when needed for inventory or compatibility analysis. Do not write, format, install dependencies, generate artifacts, run migrations, change Git state, deploy, or execute project code there.
- On macOS, external projects may be inspected statically only. External builds and tests must run in the Linux read-only sandbox defined by the Fleet Fabric.
- Temporary artifacts may be written only inside this repository's ignored local-state directories or an operating-system temporary directory.

## Canonical Soverain authority

- This repository is the sole source authority for the Soverain2 stack.
- Consumers must not fork, vendor, publish, pin, submodule, copy, or independently version Soverain source or compiled packages.
- Consumers must resolve public package exports from the fleet-provided `SOVERAIN2_ROOT`. Deep imports into `src/**`, imports from `products/**`, legacy dependencies on `/Users/atlantic-01/dev/soverain` or `soverain-bundles`, and consumer-local replicas of canonical Soverain types are prohibited.
- Compiled Soverain code may appear in an application artifact only when the Fleet Fabric builds every affected artifact from the same canonical activation candidate and records a compatibility receipt. Such artifacts are not dependency authorities and cannot select a stack revision.
- Internal leaf packages inherit the compliance decision of their deployable project boundary; they must not establish independent Soverain authorities.

## Protected type surface

- Protected paths remain protected. An agent may author bytes in a protected
  path only through the receipt-gated controller defined by
  `fleet/src/protected-change.ts` and the closed schemas under
  `fleet/schemas/`.
- This is the default workflow for any agent-authored modification to root
  `README.md`, `specs/normative/renown-authority.json`, or a governing Renown
  document named by that authority record. A semantic Renown change must list
  every affected implementation, export, schema, contract, conformance, and
  consumer path explicitly; document approval never implies transitive scope.
- Each protected change requires a tracked manifest with exact paths, modes,
  operations, byte digests, a pinned proposal and base commit, allowlisted gate
  identifiers, an expiry, and a nonce. Globs and free-form commands are not
  permitted.
- The implementing agent and fresh-context auditing agent must have distinct
  identities. Freeze the candidate before audit. Any changed byte invalidates
  the audit, evidence, and approval.
- The controller alone stages the explicit approved paths and creates the
  signed commit. The commit records `AI-Authored: true`,
  `Human-Approved: true`, proposal/candidate/audit digests, and the approval
  receipt identifier. It stops before push, activation, promotion, or deploy.
- `AGENTS.md`, `fleet/config/allowed_signers`,
  `fleet/config/protected-surface.manifest.json`,
  `fleet/config/signer-policy.json`, `fleet/src/protected.ts`,
  `fleet/src/protected-change.ts`, `fleet/schemas/**`, and the replay-ledger
  policy are governance controls outside the agent route. The same boundary
  covers `bootstrap-linux.sh`, `bootstrap/**`, and the Fleet gate/promotion
  controllers enumerated by the manifest. Future changes to them require
  direct human approval and may not be authorized by a protected change
  receipt.

## Safety and preservation

- Preserve all pre-existing staged, unstaged, and untracked work. Do not rewrite or clean files outside the task's owned paths.
- Resolve paths before any mutation and reject symlink escapes.
- Current Harkness enforcement is advisory. Do not claim it provides an operating-system sandbox before native enforcement is implemented and verified.
- Do not activate or promote a fleet authority from a dirty checkout, a candidate worktree, or a tree that has not passed the protected-surface, stack, parity, and impacted-consumer gates.
