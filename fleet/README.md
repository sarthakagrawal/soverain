# Soverain Fleet Fabric

Fleet Fabric is the repository-private control plane for using one current
`soverain2` tree across the projects under `/Users/atlantic-01/dev`. It does
not define or export canonical Soverain types. The rules in the repository
root `AGENTS.md` apply: sibling paths are static, read-only evidence on macOS,
and external code is verified only in the Linux sandbox.

## Commands

```sh
bun run fleet:scan
bun run fleet:report
bun run fleet:verify -- --project mita
bun run fleet:gate -- --candidate . --base HEAD^
bun run fleet:artifact-digest -- --artifact /srv/soverain-fleet/staging/<commit>/<consumer>
bun run fleet:promote -- --candidate /srv/soverain-candidates/<id> \
  --candidate-ref <full-commit> --base <full-commit> --receipt <path>
```

- `scan` performs an `lstat`-first bounded inventory. It never executes a
  sibling project and follows only recognized six-file build-brief links.
- `report` keeps raw evidence in ignored `fleet/.local/` and regenerates the
  committed, path-redacted portfolio reports and migration packets.
- `verify` is deliberately blocked on macOS. On Linux it invokes rootless
  Podman with both the consumer and canonical stack mounted read-only,
  disposable scratch, no capabilities, no credentials, and no network.
- `gate` rejects dirty authority trees, protected-surface violations,
  untracked type-bearing paths, deep imports, active-consumer singleton
  violations, and—when `--full` is supplied—the stack suite and build parity.
- `promote` is Linux/root-only and is intended to be entered through the
  locked systemd broker. It accepts only candidate worktrees, exact commit
  IDs, same-tree/same-consumer passing receipts, a ratified protected
  manifest, a clean authority, and a fast-forward activation.
- `artifact-digest` computes the deterministic digest used by a staged
  `fleet-entrypoint.json`; it excludes that manifest itself to avoid a
  circular hash and rejects symlinks and non-regular entries.

The generated registry is descriptive, not a package API. Nothing under
`fleet/src` may be re-exported from an `@soverain/*` package.

## Capability use

Consumer proposals may depend only on ledger entries marked
`implemented-and-verified`. `implemented-with-acceptance-debt` must be named
as a limitation; `unavailable` becomes a stack-gap hypothesis, never a local
shim. The current ledger intentionally leaves Memore, Sprint, Harken,
Written, native Landlock, and a remote stack broker unavailable.

An integration is meaningful only when its migration packet names an
observable project outcome and an executable acceptance command that fails
if the Soverain integration is removed. `No identified benefit` and `no stack
change` are valid outcomes.

## Portfolio-driven development loop

1. Select one deployable story by user outcome, risk reduction, operator
   time, and recurring demand.
2. Compose it only from verified public interfaces in this authority.
3. If blocked, record one primitive-level gap plus a consumer acceptance case;
   never add a consumer-local shim, fork, pin, vendor copy, or deep import.
4. If the gap touches the protected manifest, stop at a prose proposal under
   `fleet/type-change-proposals/` for the human owner.
5. Otherwise add generic conformance coverage and implement the reusable
   improvement only in `soverain2`.
6. Gate the candidate with the stack suite, typecheck/build, source–`dist`
   parity, public-boundary checks, and every impacted consumer in Linux
   read-only sandboxes.
7. Stage all affected compiled artifacts and their receipts before advancing
   the single fleet epoch through the broker.
8. Collect Renown, Writ, Harkness, build, and operational evidence, then
   re-rank the gaps.

The initial pressure order is Mita, AI Skill Creation, Proctor, Athena,
Analog Futures, then Capture One. Legacy repositories remain readable
migration evidence but can never resolve as dependency providers.

## Human-only protected boundary

`fleet/config/protected-surface.manifest.json` is intentionally fail-closed
until the human owner personally reviews and ratifies it. After ratification,
agent submissions touching a protected path are rejected before signature
verification. A protected human change must be authored through the separate
human account and every touching commit must carry a valid SSH signature from
the sole allowlisted hardware-backed FIDO key. Agents may write only prose
proposals in `fleet/type-change-proposals/`; they may not implement canonical
type changes.

## Activation state

This checkout is not an active fleet authority. Do not provision a server or
enable the broker until the intended baseline is reconciled, the protected
manifest is human-ratified, the FIDO signing key and Linux identities are
provisioned, and all currently affected consumers have fresh passing receipts.
See `fleet/linux/README.md` for the later operator task.
