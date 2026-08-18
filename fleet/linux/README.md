# Linux authority deployment kit

This kit is intentionally not deployed by the repository task. It prepares one Linux host to become the sole Soverain dependency authority after the human owner supplies the host, reconciles the intended Git baseline, ratifies the protected-surface manifest, and verifies the repository-allowlisted signing key.

For a clean, one-command build-host installation from the canonical clone, use `bootstrap/linux/bootstrap.sh`; its full operating contract is in `bootstrap/linux/README.md`. The bootstrap installs this Fleet kit but does not cross the human-only ratification, signing, or activation boundaries described below.

## Security boundary

- `/srv/soverain2` is the sole active checkout and is owned by the human account.
- Agent candidate worktrees live under `/srv/soverain-candidates`; consumers cannot resolve them.
- Compiled artifacts are staged under `<candidate-commit>/<consumer-id>`, include a digest-bound `fleet-entrypoint.json`, and are copied into a root-owned epoch directory by the broker.
- External sources under `/srv/soverain-consumers` are read-only to verification containers.
- Harkness remains explicitly advisory. Rootless Podman, systemd restrictions, Unix ownership, and mount permissions provide the current OS boundary.
- The agent account has no sudo, authority `.git` access, human signing agent, Docker/Podman socket, or promotion credential.
- Builder and runtime identities receive read-only traversal through `soverain-read`; the agent identity does not. Promotion-request access remains a separate `soverain-promote` group.

## Installation sequence

1. On a fresh Linux host with systemd, rootless Podman, Git, Bun, and sufficient storage, copy this repository as inert kit source.
2. Run `sudo fleet/linux/bin/provision.sh /path/to/kit-source`.
3. As the human account, reconcile the dirty Mac worktree into the intended canonical baseline and install exactly that clean checkout at `/srv/soverain2`.
4. Review and personally ratify `fleet/config/protected-surface.manifest.json` and `fleet/config/signer-policy.json`.
5. Review `fleet/config/allowed_signers`, confirm the `soverain-human` public key belongs to the human owner, and do not expose its private key to agent or builder sessions.
6. Build `fleet/linux/podman/Containerfile`, inspect it, and record the immutable image digest. Set `SOVERAIN_VERIFY_IMAGE` to that digest, never to a floating tag.
7. Run the hostile fixture through `verify-project.sh` and confirm all prohibited operations are denied.
8. Run `/usr/local/libexec/soverain-fleet/doctor`; every check must pass.
9. Populate read-only consumer sources, generate current compatibility receipts, and submit a dry-run promotion request.
10. Enable promotion only after `fleet:gate` passes with zero authority/registered-consumer copy, pin, or deep-import violations and all affected consumer receipts pass.

## Promotion and recovery

Promotion accepts only a clean candidate worktree under `/srv/soverain-candidates`, matching full commit ID, human-ratified protected manifest, valid affected-consumer receipts for the same tree digest, clean active authority, and a fast-forward update. An agent candidate touching a protected path must carry the exact receipt chain verified by the protected-change controller; governance paths remain direct-human-only. The final protected commit and approval receipt must be signed by the sole repository-allowlisted human key.

The promotion lock quiesces new launches. Compiled consumer artifacts are staged before the epoch advances; projects may not choose a stack revision. A failed pre-promotion gate changes nothing. A post-activation defect is recovered through a new globally gated revert commit and coordinated fleet epoch—never by pinning one application to an older stack.

For each affected consumer, stage `/srv/soverain-fleet/staging/<full-candidate-commit>/<consumer-id>/fleet-entrypoint.json`. Its consumer, stack-tree, and artifact digests must match the compatibility receipt and staged bytes; its executable must be relative, regular, executable, and contained in that artifact. The broker copies all deployments and receipts before atomically replacing `active-epoch.json`. Start a deployed consumer only with `systemctl start soverain-fleet-consumer@<consumer-id>`; the runtime account has a nologin shell and the launcher refuses calls without a systemd invocation identity.

Backups and Git remotes are recovery material, not consumer-selectable authorities. Runtime consumers must declare an outage contract for loss of the authority or activation coordinator.
