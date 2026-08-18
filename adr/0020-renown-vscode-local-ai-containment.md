# ADR-0020: Renown VS Code local AI, certified containment, and insertion provenance

## Status

accepted

> Accepted 2026-08-18. Extends ADR-0015 without weakening or replacing any
> v0.4 authoring, navigation, package, semantic-write, or save-history contract.

## Context

Renown needs optional local-model assistance through LM Studio without granting
a model ambient access to a corpus or permitting it to rewrite human-authored
bytes. The requested security property is stronger than an application prompt:
model-visible input must be selected by explicit, revision-bound authority;
model output must remain a proposal until trusted code performs a byte-proven
insertion; every disclosure and action must be durably attributable; and an
agent identity must be restorable to a checkpoint whose dependencies remain
authorized after scope narrowing.

The current TypeScript Harkness runner is an advisory policy evaluator. It is
not an operating-system containment boundary. macOS also cannot provide the
Linux namespace, Landlock, seccomp, cgroup, and process-lifecycle evidence
needed for the strong claim. The extension must therefore expose certified
mode as unavailable until a separate Linux broker proves every prerequisite.

The complete implementation and verification plan is pinned at
`products/renown-vscode/dev-plan.md`.

## Decision

### 1. Preserve v0.4 and keep AI opt-in

The existing v0.4 commands, settings, activation events, selectors, save
pipeline, and semantic operations remain byte-behaviorally compatible. AI adds
five commands, three settings, and one passive status view. `renown.ai.mode`
defaults to `off`; activation in that mode creates no client, model request,
status item, output channel, or AI artifact. AI failures disable only AI.

`local-preview` is a macOS, read-only preview path. It receives only prompt
text and an optional selection explicitly approved for that request, and can
write only a read-only virtual preview document. It is not described as
contained or certified and cannot silently downgrade from `certified-linux`.

### 2. Pin the local-model contract outside the extension host

An external Node-24 `renown-agentd` owns the authenticated OpenAI-compatible
LM Studio client. It permits only `http://127.0.0.1:1234/v1`, requires
`LM_STUDIO_API_KEY`, and performs authenticated `GET /v1/models` before every
inference, requiring exact aliases `local-math` and `local-writer`. There is no
cloud, alternate-model, redirect, proxy, or non-loopback fallback. Tokens and
plaintext prompts are never logged.

Task routing is an explicit enum. Formal work uses `local-math` with temperature
0.2, top-p 0.95, 8192 output tokens, streaming, and a 600-second timeout.
Language work uses `local-writer` with temperature 0.2, top-p 0.9, 4096 output
tokens, streaming, and a 120-second timeout. Mixed work validates a math
conclusion envelope, replaces formal material with exactly-once immutable
placeholders, and gives the writer only labels and placeholders. Corpus-only
vocabulary is enforced and retried by code against authorized human fragments;
the model's compliance is never trusted.

The extension and broker communicate through a bounded, correlated,
versioned `renown-agent/1` JSON-line protocol over an owner-only Unix socket.
No Node-24, Harkness, Writ, model, or audit dependency enters the VS Code
extension host. A dedicated SSH Unix-socket forward may connect the Linux
broker to Mac loopback LM Studio; failure of that tunnel cannot affect the
primary VS Code Remote SSH connection.

### 3. Separate selection, authority, execution, apply, and audit

`writ-core` remains free of authority vocabulary. A separate `writ-renown`
adapter selects exact `.rn` paths and fixed rag-query fragments from immutable
committed HEAD blobs and emits content-addressed read receipts. Harkness alone
decides whether receipt-bound fragments may be released.

Certified execution uses separate UIDs and services: `renown-agentd` for
session orchestration, `renown-applyd` for minimal insertion and Git
publication authority, and `renown-auditd` for durable audit ownership. The
model worker has no repository mount, write capability, broker socket, network,
credential-bearing environment, persistent home, or authority to invoke the
apply service.

A native Linux launcher must attest a minimal environment and descriptor set,
separate user/mount/PID/network namespaces, `no_new_privs`, Landlock, seccomp,
rlimits, cgroups, non-dumpability, and ptrace/signal isolation. Revocation kills
and waits for the entire session cgroup. Any missing, stale, unsupported, or
unverified prerequisite leaves certified mode unavailable.

### 4. Permit insertions only, with trusted provenance injection

Models and workers return content, never patches, filesystem operations, or
reserved protocol atoms. Trusted code injects `^machine-provenance1` into every
inserted sequence and uses `^machine-zone1` only to recognize a user-created
zone. Both remain undeclared protocol atoms and are excluded from automatic
registration and pinning. A registry collision blocks certified apply.

Eligible targets are clean, regular, non-symlink, strict UTF-8 `file:` Renown
documents resolved beneath the selected corpus and repository. Registry, card,
lock, migration, Markdown, plaintext, `.rnd`, `.generations`, generated, BOM,
non-UTF-8, dirty, and unsaved targets are excluded. Parser-derived policies
permit only an existing user-created machine zone, a top-level boundary, or
another valid sequence boundary, as configured.

An approval is single-use and binds the target path, original byte hash, byte
offset, transformed byte hash, model and endpoint, registry and lock digests,
Written manifest, scope and policy revisions, checkpoint, and provenance
receipt. Apply computes `after = before[0:p] || insertion || before[p:]`, proves
the prefix and suffix byte-identical, parses and validates the result, rechecks
every binding, and atomically publishes only the source and provenance sidecar.
It preserves `.renown/lock.json` byte-for-byte and never lets Git hooks or
repository configuration execute as part of the privileged transaction.

The v0.4 semantic-write lock, journal, recovery, temporary-index, and
compare-and-swap machinery is generalized into a coordinator. Existing callers
retain their current output. AI insertion shares the repository mutex, crosses
a save-queue barrier, and requires no pending or persisted target save.

### 5. Make audit and identity restoration explicit

Audit v2 is append-only and write-ahead. Before fragment release or apply, the
audit service appends and fsyncs a signed intent; after the action it appends
and fsyncs a result; a separately owned Mac witness acknowledges the latest
chain record. Canonical records carry monotonic sequence, previous hash, keyed
input commitments, receipt references, and status, but never raw text, model
output, or credentials. Witnessing detects truncation only through the latest
acknowledged record and is not called tamper-proof.

Before each new disclosure, the broker creates an encrypted,
content-addressed identity checkpoint with the complete dependency-receipt set.
Scope narrowing revokes the session and restores only the newest compatible
checkpoint; incompatible checkpoints are destroyed while accepted Git,
provenance, and audit history remains. This is identity-state restoration, not
erasure of facts from a model's weights or guarantees about a compromised host.
Suspected unlogged bypass requires quarantine, new session genesis, key
rotation, and reimaging whenever the trusted base is uncertain.

## Consequences

Local preview can improve the editor immediately without changing human text
or the established v0.4 workflow. Certified mode has a narrow, testable trust
boundary and a deterministic insertion invariant, but it requires a separately
administered Linux system and will remain visibly unavailable on macOS and on
any Linux host that lacks complete native attestation, revocation, Written,
audit, witness, and checkpoint evidence.

The design deliberately distinguishes prevention, detection, restoration, and
host-recovery claims. No software can truthfully guarantee recovery from a
compromised kernel or erase information already disclosed to an arbitrary
model. The shipped UI and documentation must report those limits rather than
represent a best-effort control as a deterministic guarantee.

## 2026-08-18 implementation clarification

Cancellation destroys the editor-to-broker connection and propagates through
the broker to the active LM Studio HTTP stream.

The native worker is an exact byte relay at the disclosure boundary, not the
language model. LM Studio remains a trusted Mac process. The relay can prove
which bytes crossed its isolated invocation; it cannot prove what a separate
model process retained or infer facts absent from a request.

The certified coordinator independently reloads every Writ-selected Git blob
and checks object ID, byte bounds, bytes, content digest, and receipt digest.
The audit service stores the verified content-addressed receipt before a
one-way disclosure challenge is issued.

The agent service sees the repository read-only; only the apply UID has a
writable repository path. Identity state uses a disjoint root outside both
repository and corpus.

Audit sockets authorize by service role. The agent role may create checkpoint,
fragment-release, proposal, and revocation records; the apply role may create
apply records and prove the referenced proposal intent. Neither role may close
another role's intent. Receipt files are owner-only, content-addressed,
schema-checked, and fsynced with their directory. Audit status fails if a
referenced receipt is missing and reports the verified access inventory.
