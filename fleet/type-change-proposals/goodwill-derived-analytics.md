# Goodwill derived analytics public contract

Status: implementation exists only as a Fleet-private, non-authoritative fallback.
Public export and constitutional agent policy remain unratified.

The tracked motivating principle now exists at
`principles/b-and-w-thinking.rn` as Renown 1.1 revision `def-v4`, with
progressive definition history, edit direction, provenance, and justification.
Fleet-private code can serve brief, operational, and full projections under a
superuser-configured access map and append a served-definition receipt.

## Implemented non-authoritative slice

The fallback implementation provides closed influence, value, policy,
experiment, snapshot, decision-packet, and decision-receipt records; canonical
JSON and reduced rational evaluation; an append-only SQLite ledger and outbox;
per-source shadow lifecycles; chronological holdouts, hard privacy rejection,
Holm support, and policy-weight sensitivity; a stack-wide interface census; and
a server-timed Fleet decision inbox. It has no promotion, activation, deploy,
or capability-granting API.

Known pre-activation evidence remains insufficient: historical
`find-tradeoffs` feedback yields only seven explicit-usefulness observations,
product revenue is synthetic, and Shore is recorded as existing design debt
rather than silently changed. The interface census returns nonzero while that
debt exists. No adapter is globally active.

## Proposal

Promote the pure records, rational arithmetic, canonical encoding, and evaluator
currently implemented under `fleet/src/goodwill/` into
`@soverain/goodwill-core`. Goodwill remains a derived analytics layer, not a
sixth Process coordinate or a capability source.

The public change must enumerate and receipt-gate at least:

- `packages/goodwill-core/package.json`;
- the public package `src/index.ts`, closed record schemas, evaluator, canonical
  encoder, rational implementation, package tests, and generated declarations;
- root workspace/typecheck references and dependency registry entries;
- generic conformance fixtures covering deterministic replay, duplicate and
  correction behavior, revision-order rejection, attribution budgets, source
  seed, reversals, no pooling, and prohibited uses; and
- every affected consumer and its same-tree compatibility receipt.

No public method may grant a Harkness capability, call `ground()`, change a Fleet
adapter disposition, invoke protected finalization, push, activate, promote, or
deploy. Fleet remains the only decision consumer during the first public release.

## Direct-human governance requirement

The repository root `AGENTS.md` and the Fleet protected-surface controls are
governance paths. An agent cannot use the protected-change receipt route to
authorize modifications to them. A human-only governance change is required to:

1. make material influence disclosure constitutional for every agent and
   subagent that interacts with a design principle;
2. require a versioned `AGENTS.md` policy packet at task initialization;
3. preserve the rule that missing influence evidence means incomplete work and
   never permits fabricated attribution; and
4. decide whether any Goodwill gate identifier is ever allowed to block Fleet
   review. The current recommendation is no: Goodwill ranks and explains, while
   deterministic Fleet gates decide eligibility.

Approval of this proposal is not approval of future bytes. The public candidate
must be frozen, independently audited, supported by exact gate evidence, and
approved by digest through the existing controller. Governance bytes remain on
the direct-human route.

## Fallback alternatives

1. If public consumers cannot safely consume the protected package candidate,
   retain Fleet-private evaluation and accept normalized evidence only through
   the versioned CLI and JSON adapters.
2. If exact signed review cannot consistently fit within 60 seconds, retain
   evidence, replay, and shadow experiments only; do not weaken exact approval
   or replace it with asynchronous approval.
