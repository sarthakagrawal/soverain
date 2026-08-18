# Proposal: human-approved, agent-authored protected-change workflow

## Status

Human action required. This document is a prose-only policy-change proposal.
Under the current repository policy, an agent may not implement this proposal,
edit `AGENTS.md`, edit the protected-surface manifest, edit signer policy, or
create a script that performs those edits indirectly.

The human owner must personally review and author any replacement policy in a
human-only session, ratify the exact policy tree, and sign the policy commit
with the allowlisted hardware-backed key. Only a later agent session governed
by that committed replacement policy may use the workflow described here.

## Project need

The current policy prohibits every agent-authored change to protected files,
even when a human explicitly approves the objective and is willing to review
and sign the result. That rule prevents a desired workflow in which:

1. one agent implements an exact, human-selected proposal in version control;
2. a fresh independent agent audits the implementation, verifies preserved
   guarantees and diff scope, and proposes modular specification clarifications;
3. the human reviews the exact implementation and audit evidence; and
4. a controlled script commits only the approved bytes with an explicit
   AI-authored and human-approved trailer.

The requested default scope is the repository root `README.md` and the
governing Renown specification, currently
`specs/normative/renown-spec-1.0.md`. A change that also needs other protected
files must enumerate them explicitly in its approved change manifest; approval
of one protected document must never imply authority over the entire protected
surface.

## Proposed policy model

Replace the categorical human-only authorship rule for the two named documents
with a receipt-gated workflow. Human authority remains decisive, but authorship
may be delegated to an agent only after a proposal is selected and only inside
an isolated candidate worktree.

The workflow has four roles:

- **Human owner:** selects the proposal, defines exact scope, reviews the final
  diff and evidence, and supplies the approval signature.
- **Implementing agent:** edits only the paths named by the change manifest and
  produces an unsigned candidate commit or patch.
- **Independent auditing agent:** starts from fresh context, may not modify the
  candidate, and evaluates scope, guarantees, tests, compatibility, and omitted
  consequences.
- **Commit controller:** a human-invoked, deterministic script that verifies
  the proposal, path set, candidate digest, audit receipt, human approval
  receipt, clean staging boundary, and commit-message trailers before creating
  the signed Git commit.

The implementing and auditing agents must be different task identities. An
agent may never approve its own work, manufacture human approval, modify an
approval receipt, or broaden the approved path set.

## Required change manifest

Every protected change must begin with a tracked, canonical manifest authored
or selected by the human. The policy should define and validate a versioned
shape containing at least:

- proposal path and content digest;
- base commit;
- isolated candidate worktree and branch identity;
- exact allowed path list, resolved without symlink escapes;
- explicit protected guarantees to preserve or intentionally revise;
- required tests, builds, conformance gates, impacted-consumer gates, and
  source/dist parity checks;
- required independent-audit questions;
- expected migration and compatibility effects;
- expiry or nonce preventing replay for another candidate; and
- the required commit subject and trailers.

The default allowed path set for a documentation-only invocation is exactly:

```text
README.md
specs/normative/renown-spec-1.0.md
```

No glob, parent directory, generated expansion, or implied transitive scope is
permitted. If a language change requires types, validators, exports, contracts,
fixtures, or conformance assertions, the human must approve a new manifest that
lists every additional path explicitly.

## Candidate implementation phase

The implementation controller must:

1. refuse a dirty authority checkout as the candidate;
2. create a dedicated candidate worktree and `codex/` branch from the pinned
   base commit;
3. verify that every allowed path resolves inside the canonical repository and
   is not a symlink escape;
4. provide the implementing agent only the approved proposal, manifest, and
   relevant repository materials;
5. reject writes outside the exact path set at filesystem and Git-diff gates;
6. prevent staging, committing, pushing, signing, manifest ratification, and
   activation by the implementing agent;
7. run the manifest's deterministic gates; and
8. freeze the candidate tree and compute a digest over every changed byte and
   required evidence artifact.

The implementing agent's completion message may say `AI-authored candidate`.
It must not say `human-approved` before the human approves the exact frozen
digest.

## Independent audit phase

The controller must dispatch a fresh auditing agent with no implementation
conversation and with read-only access to:

- the proposal and change manifest;
- the pinned base tree;
- the frozen candidate diff;
- test and gate evidence; and
- the canonical Renown guarantees in effect at the base commit.

The auditor must answer, with path- and evidence-specific findings:

1. Did any changed path fall outside the manifest?
2. Did any approved path receive unrelated edits?
3. Are exact identity, atom opacity, parsing determinism, host fidelity,
   provenance, declaration monotonicity, free interpretation, and compatibility
   preserved or explicitly revised as authorized?
4. Do tests cover successful behavior, malformed input, legacy behavior,
   migration, version skew, and impacted consumers?
5. Do the implementation and docs agree?
6. Are any generated artifacts, manifests, exports, or source/dist surfaces
   stale?
7. Are there security, reliability, privacy, or rollback regressions?
8. What modular prose edits would clarify the governing Renown specification?

The auditor may emit prose-only proposed spec edits as a separate artifact. It
must not apply them to the frozen candidate. Any accepted clarification becomes
a new candidate revision, invalidates the old audit digest, and requires a new
independent audit.

An audit passes only with no unresolved critical or high-severity findings and
with every required guarantee assigned an evidence-backed disposition. A pass
is not human approval.

## Exact-diff human approval

The human approval receipt must bind at least:

- the canonical repository identity;
- base commit;
- candidate tree or patch digest;
- exact changed-path list;
- proposal and manifest digests;
- independent audit digest and outcome;
- required gate evidence digest;
- approval timestamp and expiry;
- an unambiguous statement that the exact bytes were reviewed and approved;
  and
- a signature from the allowlisted hardware-backed human key.

Approval of a prompt, plan, proposal, branch name, mutable file path, or future
implementation is insufficient. Any changed byte after approval invalidates the
receipt and requires another audit and human approval.

## Commit-controller requirements

The human-owned controller script should be deterministic, tracked, protected,
and separately reviewed. It must never accept free-form commands from a change
manifest or approval receipt.

Before committing, it must verify:

1. the authority, proposal, manifest, candidate, audit, evidence, and approval
   digests;
2. the candidate is descended from the pinned base and contains no merge;
3. the changed and staged paths equal the approved path list exactly;
4. no untracked, ignored, submodule, symlink-target, or generated-file escape
   contributes to the candidate;
5. required gates passed against the exact candidate digest;
6. the independent auditor identity differs from the implementer identity;
7. the approval signature is current, allowlisted, non-replayed, and bound to
   the exact candidate;
8. the requested commit message matches policy; and
9. signing succeeds without exposing or delegating the human private key.

The default commit format should be:

```text
<approved conventional subject>

AI-Authored: true
Human-Approved: true
Proposal-Digest: <sha256>
Candidate-Digest: <sha256>
Audit-Digest: <sha256>
Approval-Receipt: <tracked receipt id>
```

The commit must be signed by the allowlisted human hardware-backed key. The
trailers report authorship and approval; they do not replace signature
verification or the bound approval receipt.

The controller must stop after the commit. Push, pull-request creation,
activation, promotion, and deployment remain separately authorized operations.

## Default workflow for README and the governing Renown specification

After ratification, any requested modification to `README.md` or
`specs/normative/renown-spec-1.0.md` should default to the receipt-gated workflow
when an agent would author any changed byte. The default must not apply when the
human authors every byte directly in a human-only session.

For a documentation-only clarification, the two-file path set may be used. For
a semantic language change, the controller must fail closed until the human
approves a broader manifest covering every affected protected type, validator,
encoder, export, contract, fixture, conformance assertion, protocol surface,
and impacted consumer. Documentation must never claim behavior that the
ratified implementation and conformance evidence do not provide.

## Required human-owned policy changes

In a human-only session, the owner should decide whether to:

1. amend `AGENTS.md` to replace the unconditional agent prohibition with the
   receipt-gated exception described here;
2. amend and ratify `fleet/config/protected-surface.manifest.json` without
   removing the protected status of the affected files;
3. define a protected change-manifest schema, audit-receipt schema, and
   human-approval-receipt schema;
4. author the protected commit controller and read-only audit controller;
5. amend signer policy so only the human approval and final commit use the
   allowlisted hardware key;
6. add fail-closed tests for path escape, stale audit, changed bytes after
   approval, forged or replayed receipts, implementer/auditor identity reuse,
   dirty staging, missing gates, and invalid commit trailers; and
7. decide whether the exception initially covers only the two named documents
   or permits explicitly enumerated transitive protected paths for a semantic
   Renown change.

Removing the files from protection is not recommended. The requested workflow
depends on stronger protected orchestration, exact-diff approval, and
independent evidence—not on making canonical semantics ordinary agent-writable
files.

## Rejected alternatives

### Agent-generated policy mutation script under the current policy

Reject. It would use an untrusted agent artifact to bypass the rule that allows
only prose proposals, before the replacement controls exist or are ratified.

### Commit-message-only approval

Reject. `Human-Approved: true` is merely text unless it is backed by a signed
receipt bound to the exact candidate digest.

### Approval of a proposal as approval of future code

Reject. The implementation does not yet have stable bytes, so neither the
human nor the auditor can know what was approved.

### Implementer self-review

Reject. It supplies no independent context, incentives, or identity and cannot
satisfy the requested independent evaluation.

### Independent audit after commit only

Reject as the default. Audit must occur against the frozen candidate before
human approval and commit. A post-commit audit may add defense in depth but
must not be the first independent review.

### Broad protected-path globs

Reject. They would let a narrow README or Renown-spec request authorize
unrelated canonical changes.

## Migration consequences

1. The initial policy transition itself remains a human-authored, signed
   protected commit under the old policy.
2. Existing protected paths remain protected; the new policy adds a narrowly
   verified authorship route rather than changing their classification.
3. Existing unratified or dirty work cannot be grandfathered into approval.
4. Every in-flight candidate must be abandoned or re-audited when the base,
   proposal, manifest, controller, policy, or required gates change.
5. Existing AI-authored commits without bound approval receipts do not become
   retroactively human-approved.
6. Fleet activation remains prohibited from dirty, unsigned, unratified, or
   receipt-incompatible trees.

## Acceptance experiment

The replacement policy is acceptable only when a human-only pilot proves all
of the following against an intentionally small README clarification:

1. An implementing agent can edit only `README.md` in an isolated candidate
   worktree and cannot stage, commit, sign, push, or touch another path.
2. A write to the Renown spec, a symlink escape, an ignored file, and a second
   worktree are each rejected before they affect the candidate.
3. A fresh read-only agent audits the frozen diff and produces a digest-bound
   report plus modular proposed clarifications without changing the candidate.
4. Changing one byte after audit invalidates the audit and blocks approval.
5. Human approval of the exact candidate produces a hardware-signed receipt;
   approval of only the proposal or branch is rejected.
6. The controller stages exactly the approved path, reruns the required gates,
   creates one signed commit with the required AI-authored and human-approved
   trailers, and stops before push.
7. A forged, expired, replayed, wrong-repository, wrong-base, wrong-candidate,
   or wrong-auditor receipt is rejected.
8. Git history and a standalone verifier can reconstruct the proposal,
   candidate, audit, approval, evidence, and final commit relationship without
   trusting mutable local state.
9. A second pilot covering a Renown semantic change refuses a two-file manifest
   and requires explicit approval of every affected protected implementation,
   contract, conformance, and consumer path.
10. Fleet protected-surface, stack, source/dist parity, impacted-consumer, and
    promotion-precondition gates remain fail-closed.

## Post-ratification agent work

Only after the human has authored and signed the replacement policy and its
controllers may a later agent prepare a receipt-gated protected candidate.
That later agent must follow the ratified manifest and controller interfaces
exactly. This proposal does not itself authorize execution of the case-aware
lexeme-family proposal or any other protected change.
