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

- Agents may prepare protected changes only as a frozen candidate in an isolated worktree and only for the exact paths placed in scope by the user.
- Before any protected or user-facing candidate is committed or merged, show the human the complete exact diffs for those surfaces, a simple Markdown overview of all other changes, the user-visible effects, and current verification evidence.
- Human consent must name or unambiguously refer to the displayed candidate digest. It authorizes only the exact base, path set, blobs, patch, overview, and evidence recorded in the matching `protected-approval-v1` record.
- Any change after review invalidates consent. Missing, ambiguous, partial, stale, replayed, or digest-mismatched consent fails closed.
- After matching consent, an agent may commit and merge only the approved bytes. The commit must disclose AI authorship and the approval-record digest. Consent does not authorize push, deployment, promotion, or activation.
- Hardware-backed signing remains a separate activation requirement. Until the human ratifies the protected-surface manifest and the exact candidate passes stack, parity, source/distribution, impacted-consumer, and activation-authorization gates, activation fails closed.
- Agents may write prose-only proposals under the designated type-change proposal directory without creating a protected candidate.

## Safety and preservation

- Preserve all pre-existing staged, unstaged, and untracked work. Do not rewrite or clean files outside the task's owned paths.
- Resolve paths before any mutation and reject symlink escapes.
- Current Harkness enforcement is advisory. Do not claim it provides an operating-system sandbox before native enforcement is implemented and verified.
- Do not activate or promote a fleet authority from a dirty checkout, a candidate worktree, or a tree that has not passed the protected-surface, stack, parity, and impacted-consumer gates.
