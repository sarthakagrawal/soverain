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
bun run fleet:protected-change -- verify --change <change-id>
bun run fleet:protected-change -- freeze --change <change-id>
bun run fleet:artifact-digest -- --artifact /srv/soverain-fleet/staging/<commit>/<consumer>
bun run fleet:promote -- --candidate /srv/soverain-candidates/<id> \
  --candidate-ref <full-commit> --base <full-commit> --receipt <path>
bun run fleet -- goodwill adapters
bun run fleet -- goodwill inbox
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
- `protected-change verify` validates a closed exact-path manifest and its
  candidate, audit, evidence, detached hardware signature, approval, expiry,
  and replay boundary. `freeze` writes an ignored binary patch and fixed-ID
  executable under `fleet/.local/protected-changes/<change-id>/`. The generated
  script invokes `finalize`, reruns fixed allowlisted gates, stages only the
  approved paths, creates a hardware-signed commit with authorship/approval
  trailers, records the nonce, and stops before push or activation.
- `promote` is Linux/root-only and is intended to be entered through the
  locked systemd broker. It accepts only candidate worktrees, exact commit
  IDs, same-tree/same-consumer passing receipts, a ratified protected
  manifest, a clean authority, and a fast-forward activation.
- `artifact-digest` computes the deterministic digest used by a staged
  `fleet-entrypoint.json`; it excludes that manifest itself to avoid a
  circular hash and rejects symlinks and non-regular entries.

## Goodwill evidence and one-minute review

Goodwill is Fleet-private, derived analytics about design principles for one
evaluator principal. It is not an additional Process coordinate, a reputation
score, a capability, or an activation gate. Its SQLite evidence ledger lives in
ignored `fleet/.local/`; only redacted aggregates and content digests may be
committed.

```sh
bun run fleet -- goodwill adapters
bun run fleet -- goodwill interfaces
bun run fleet -- goodwill ingest --input events.json
bun run fleet -- goodwill backfill-tradeoffs --principal primary-superuser
bun run fleet -- goodwill evaluate --input evaluation.json
bun run fleet -- goodwill experiment --input experiment.json
bun run fleet -- goodwill sensitivity --input weight-grid.json
bun run fleet -- goodwill serve-definition --input access.json --principal agent-or-human
bun run fleet -- goodwill candidate-digest --input exact-paths.json
bun run fleet -- goodwill relocation-report --input relocation.json
bun run fleet -- goodwill packet --input decision-packet.json
bun run fleet -- goodwill inbox --port 4317
```

The inbox pushes a local system notification by default when a preflighted card
becomes active. Use `--no-notify` only for unattended or test runs.

The evaluator is clock-, network-, and model-free. It uses canonical ordering
and reduced rational arithmetic, rejects revision cycles and sequence gaps,
keeps observed, asserted, predicted, and causally identified evidence distinct,
and never pools users implicitly. Every policy must weight realized net revenue
above usage and carry hard prohibitions against evaluating people or agents,
granting project or runtime authority, or activating Fleet.

The inbox presents one preflighted question at a time. It withholds stale bytes,
expired packets, unavailable signature paths, and governance-only changes before
notification. The server starts the 60-second budget at first presentation; a
timeout records `insufficient` and changes no project state. Approval records an
exact receipt only. It cannot push, activate, promote, deploy, or bypass
`protected-change` verification. The interface defaults to the technical dark
mode and offers the fact-identical literary light mode required by
`b&w-thinking` (`b-and-w-thinking`).

The deterministic evaluator and closed records are supplied by the canonical
`@soverain/goodwill-core` workspace package. Fleet owns only the SQLite ledger
adapter, evidence sources, experiments, and decision inbox. Root constitutional
agent policy remains a separate direct-human governance change.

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
4. If the gap touches a protected path, select a prose proposal and use the
   receipt-gated workflow. Governance-control changes remain human-only.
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

## Receipt-gated protected boundary

The v2 manifest keeps the protected surface fail-closed while permitting one
narrow agent-authorship route. A tracked manifest names every payload byte and
mode, a different fresh-context agent audits the frozen candidate,
deterministic gate evidence is bound to that candidate, and the human signs
the exact approval receipt with the repository-allowlisted key. The
controller rejects stale, forged, expired, replayed, path-broadened, or
post-audit changes.

Root `README.md` and every governing document named by
`specs/normative/renown-authority.json` use this workflow by default when an
agent authors a byte. Governance controls themselves remain direct-human-only.

## Activation state

This checkout is not an active fleet authority. Do not provision a server or
enable the broker until the allowlisted signing key and Linux identities are
provisioned and all currently affected consumers have fresh passing receipts.
See `fleet/linux/README.md` for the later operator task.
