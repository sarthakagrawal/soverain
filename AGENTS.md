# Soverain2 agent policy

This file supersedes conflicting instructions inherited from `/Users/atlantic-01/dev/AGENTS.md` for all work performed in this repository.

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
- Human approval must be an allowlisted hardware-backed signature over an
  approval receipt bound to the exact candidate, manifest, audit, evidence,
  proposal, base, and path set. Approval of a prompt, plan, branch, or mutable
  file is not exact-byte approval.
- The controller alone stages the explicit approved paths and creates the
  signed commit. The commit records `AI-Authored: true`,
  `Human-Approved: true`, proposal/candidate/audit digests, and the approval
  receipt identifier. It stops before push, activation, promotion, or deploy.
- `AGENTS.md`, `fleet/config/protected-surface.manifest.json`,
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
