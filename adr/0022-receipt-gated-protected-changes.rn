# ADR-0022: Receipt-gated agent authorship of protected changes

## Status

Accepted

## Context

The original Fleet policy rejected every agent-authored protected byte. That
preserved a strict boundary but prevented a human from delegating a precisely
scoped implementation, obtaining an independent audit, and approving the exact
result. Commit trailers alone cannot prove what was reviewed, and approval of a
plan cannot bind code that does not yet exist.

## Decision

Adopt the v2 protected manifest and signer policy. An agent may author a
protected payload only when a closed manifest enumerates each path, operation,
mode, and byte digest and binds the proposal, base, identities, gates, nonce,
expiry, and commit subject.

A distinct fresh-context auditor reviews the frozen candidate and records
evidence-backed dispositions. A hardware-signed human approval receipt binds
the candidate, manifest, audit, gate evidence, proposal, base, and exact path
set. The deterministic controller verifies the entire chain, reruns its fixed
allowlisted gates, stages explicit paths, creates the signed commit, records
the nonce, and stops before publication or activation.

The workflow is the default for agent-authored changes to root `README.md` and
the governing Renown documents selected by
`specs/normative/renown-authority.json`.

Governance controls—including this repository policy, protected/signer
configuration, controller and receipt schemas, Linux bootstrap controls, gate
and promotion controllers, and replay policy—remain outside the receipt route
and require direct human approval.

## Consequences

- Protected status is retained; it is not replaced by ordinary write access.
- Any changed byte after audit or approval invalidates the receipt chain.
- Semantic changes must enumerate transitive implementation and conformance
  paths instead of relying on a two-document default.
- The human retains physical control of the allowlisted signing key.
- Push, activation, promotion, and deployment remain separate operations.
