# Implementation plan: Hark Linux grounding and launch boundary

## Outcome

Implement the preserved authority transition as three isolated stages:

1. An unprivileged TypeScript compiler emits closed, versioned canonical IR.
2. An isolated Rust service, `harkd`, authenticates and grounds that hostile IR into retained resource descriptors and a protected frozen manifest.
3. A minimal unprivileged launcher verifies the bindings, applies Landlock, and execs as the authenticated caller.

No component may reopen serialized path strings after grounding.

## Scope and non-goals

In scope:

- Canonical IR, authentication, Unix IPC, descriptor transfer, protected manifests, Landlock launch, diagnostics, launch audit, packaging, upgrades, and recovery.
- Linux-first execution.
- Fail-closed behavior for unknown or inconsistent state.

Not in scope for v1:

- Per-operation filesystem auditing after exec.
- Loading project TypeScript, plugins, modules, or author callbacks inside `harkd`.
- Claiming that `harkd` is a reference monitor after Landlock is installed.
- Optimizing process count or latency at the expense of authenticated grounding.

## Gate 0: specification and design preconditions

Do not begin production implementation until these artifacts are approved:

1. **Authority and source-precedence ADR**
   - Confirm that templates remain inert until authenticated broker grounding.
   - Define precedence among source, published policy, canonical IR, runtime profile, and grounded manifest.
   - Define whether a name identifies a revision or a moving channel.
   - Specify publication and rollback protection.

2. **Threat model**
   - Identify trusted installers, service owner, policy publishers, callers, workspaces, compiler, launcher, and governed child.
   - State whether `harkd` is a per-user or system service; authority must not imply root operation.
   - Treat author TypeScript, compiler output, the caller-supplied workspace, and the governed child as hostile.
   - Require the child to lack write authority over scope source, IR, grounding records, runtime profiles, policy/configuration storage, compiler installation, service/socket, launch manifest, and `sva`.

3. **Identity specification**
   - Define principal/session authentication.
   - Define policy-name ownership and publication authorization.
   - Define workspace and mount-identity authentication.
   - Specify expected service identity for every installation mode.
   - Define caller UID/GID preservation through exec.

4. **Canonical IR specification**
   - Publish a normative schema, canonical normalization rules, digest algorithm identifier, and version-negotiation rules.
   - Define the closed supported subset.
   - Reject unknown fields, duplicate fields, ambiguous encodings, unsupported versions, and noncanonical data.
   - Model transitions explicitly:
     `InertTemplate → ValidatedIR → AuthenticatedGroundedPlan → ProtectedManifest → EnteredLandlockDomain`.

5. **IPC specification**
   - Define Unix-socket ownership and permissions, peer-credential checks, framing, size limits, timeouts, descriptor transfer, restart behavior, replay protection, and denial codes.
   - Specify descriptor ordering independently of incidental file-descriptor numbers.
   - Specify how the launcher authenticates the manifest and service provenance.

6. **Manifest specification**
   - Bind:
     - principal and session identity;
     - policy name, revision, and digest;
     - workspace and mount identity;
     - source, compiler, IR, grounding, and protocol versions;
     - runtime-profile digests;
     - exact handled Landlock rights and ABI;
     - executable identity and arguments;
     - resource descriptor slots and object identities;
     - issuance nonce;
     - audit correlation ID.
   - Specify an immutable transport, such as a protected read-only descriptor, and how the launcher proves protection before use.

7. **Landlock and launcher contract**
   - Define the supported ABI/right matrix and fail-closed behavior.
   - Specify environment, working directory, inherited descriptors, signals, limits, credentials, and other state sanitation.
   - Define descriptor-based executable/resource binding or an equivalent protected-object mechanism.
   - Require a tiny single-threaded pre-exec path.

8. **Audit contract**
   - Separate manifest issuance, Landlock domain entry, exec success/failure, and denial.
   - State explicitly that v1 does not prove every allowed filesystem effect.
   - Define event integrity, correlation, retention, and redaction.

## Trust boundaries and invariants

| Boundary | Required behavior |
|---|---|
| Author source → compiler | Arbitrary TypeScript runs only in the unprivileged compiler environment. |
| Compiler → `harkd` | IR is hostile input and receives complete schema, canonicalization, limit, and semantic validation. |
| Caller → service | Authenticate Unix peer credentials, principal/session, workspace, policy authorization, and service endpoint. |
| Protected control plane → child | Policy/configuration, profiles, service socket, compiler installation, records, manifest, and `sva` remain outside child write authority. |
| `harkd` → launcher | Transfer only a protected manifest and the required retained resource descriptors. Serialized paths are diagnostic only. |
| Launcher → kernel | Verify every binding, sanitize state, install the exact Landlock ruleset, report domain entry, then exec as caller. |
| Governed process | Receives no broker authority and cannot weaken or rewrite its launch inputs. |

Global invariants:

- `harkd` never loads arbitrary TypeScript or project code.
- A path string or editable file is never treated as a capability.
- Any unknown policy, identity, workspace, version, ABI, right, descriptor, object identity, profile, or manifest state denies before exec.
- The launcher never execs under the service identity.
- Grounded descriptors remain open through verification and rule installation.
- Manifest and descriptor identities must agree; descriptor position alone is insufficient.
- Service unavailability and interrupted grounding fail closed with actionable diagnostics.

## Components

1. **Unprivileged compiler**
   - Executes author TypeScript.
   - Emits canonical closed IR, source digest, compiler/schema versions, and diagnostics.
   - Performs no authoritative resource grounding.

2. **Shared schema package**
   - Normative IR and manifest types.
   - Canonical encoder/decoder and digest routines.
   - Version and denial-code registry.
   - Cross-language conformance vectors for TypeScript and Rust.

3. **Rust grounding service (`harkd`)**
   - IPC server and peer authentication.
   - IR validation and normalization verification.
   - Policy revision, name, principal, and workspace authentication.
   - Runtime-profile resolution.
   - `O_PATH` resource opening and object-identity collection.
   - Manifest construction and immutable protection.
   - Descriptor transfer, audit issuance, and restart/recovery logic.

4. **Protected control-plane storage**
   - Published policies and revision metadata.
   - Name ownership, rollback state, profiles, and grounding records.
   - Permissions exclude the governed child.

5. **Minimal launcher**
   - Parses only the closed manifest format.
   - Verifies manifest protection, versions, nonce, caller identity, and all descriptor/object bindings.
   - Sanitizes inherited state.
   - Builds and applies the exact Landlock ruleset.
   - Reports domain entry and exec outcome.
   - Execs the target as the caller.

6. **CLI and diagnostics**
   - Orchestrates compiler, broker request, and launcher.
   - `hark explain` reports resolved revision, requested rights, supported ABI, resource bindings, and denial reasons without granting authority.
   - Uses stable denial codes with concise remediation.

7. **Packaging and operations**
   - Service/socket installation and ownership.
   - Upgrade, rollback, restart, log, health, and incident-response procedures.
   - Compatibility policy for compiler, service, launcher, and kernel ABI.

## Protocol

1. The CLI runs author source in the unprivileged compiler and receives canonical IR, source digest, versions, and diagnostics.
2. The caller connects to the protected Unix socket.
3. Client and service negotiate explicit protocol, IR, manifest, grounding, and Landlock capabilities. No implicit downgrade is allowed.
4. The client sends a bounded grounding request containing the closed IR, source digest, requested policy name/revision, workspace reference, runtime-profile references, target executable/arguments, request nonce, and correlation ID.
5. `harkd` verifies peer credentials, principal/session, policy authorization, policy revision and digest, rollback state, workspace/mount identity, IR canonicality, supported subset, and all versions.
6. `harkd` opens each required resource once with `O_PATH` or an approved equivalent, records stable object identity, and retains the descriptor. A later path lookup is prohibited.
7. `harkd` computes the exact Landlock ABI/right set and rejects any unsupported or ambiguous request.
8. `harkd` builds the manifest, freezes it using the selected protected transport, records issuance, and sends the manifest descriptor plus a typed descriptor table and retained resource descriptors.
9. The launcher verifies:
   - expected service/caller/session;
   - manifest immutability and digest;
   - nonce and correlation;
   - all schema and component versions;
   - descriptor count, type, rights, and object identity;
   - workspace, mount, runtime profile, executable, and arguments;
   - exact Landlock ABI/right compatibility.
10. The launcher sanitizes process state, closes all unapproved descriptors, installs Landlock, and emits a domain-entry acknowledgement bound to the manifest digest and nonce.
11. The launcher execs as the caller. A close-on-exec status channel distinguishes successful exec from a reported exec failure.
12. `harkd` records issuance, domain entry, denial, and exec outcome as distinct events. Interrupted or replayed requests never silently launch twice.

## Test plan

### Schema and compiler

- Golden cross-language canonicalization and digest vectors.
- Determinism tests across repeated compilation.
- Unknown, duplicate, reordered, oversized, truncated, and malformed-field rejection.
- Unsupported version and downgrade rejection.
- Tests proving author callbacks cannot execute in `harkd`.

### Authentication and authorization

- Correct and incorrect Unix peer credentials.
- Principal/session mismatch and expiry.
- Unauthorized policy name, revision, publication, and rollback.
- Workspace and mount substitution.
- Service-socket ownership and service-identity mismatch.

### Descriptor and TOCTOU security

- Replace, rename, unlink, symlink-swap, and mount-swap a resource after grounding; launch must remain bound to the retained object or deny.
- Swap descriptor order or type; launcher must deny.
- Close and reuse descriptor numbers; launcher must detect identity mismatch.
- Modify or replace the manifest; launcher must deny.
- Static and integration checks that no grounded path is reopened.
- Executable replacement between grounding and exec.

### Launcher and Landlock

- Exact allowed/denied filesystem operations for every supported ABI/right profile.
- Unsupported kernel ABI or right fails closed.
- Child attempts to modify every protected control-plane artifact fail.
- Launcher state-sanitation tests for environment, working directory, signals, credentials, and unintended descriptors.
- Launcher remains single-threaded through domain entry.
- Exec identity equals authenticated caller and never service identity.

### IPC, reliability, and lifecycle

- Framing fragmentation, coalescing, invalid lengths, timeouts, and connection aborts.
- Missing, extra, duplicated, and reordered descriptors.
- Service restart during validation, grounding, transfer, and launch.
- Replay of nonce, manifest, or response.
- Service unavailable, overloaded, or upgraded incompatibly.
- Crash recovery leaves no launchable partial manifest.
- Duplicate client retry does not duplicate launch.
- Fuzz IR, manifest, IPC framing, and descriptor-table parsers.

### Audit and UX

- Issuance, domain-entry, denial, and exec events correlate correctly.
- No event claims per-operation mediation.
- Sensitive paths or arguments follow the redaction specification.
- Every stable denial code has an `explain` rendering and remediation.
- Installation, outage, restart, and upgrade scenarios have tested user-facing guidance.

### End-to-end adversarial scenarios

- Valid published policy and workspace launch successfully.
- Invalid identity, revision, digest, workspace, ABI, profile, manifest, or descriptor state denies before exec.
- Governed child cannot modify any listed authority input.
- Malicious TypeScript can produce only hostile IR for validation; it cannot enter the service or launcher trust boundary.
- Resource path mutation between request and launch cannot redirect authority.

## Acceptance criteria

The Linux-first trustworthy release is acceptable only when:

- All Gate 0 specifications and threat-model decisions are approved.
- Every authority-bearing resource is passed by retained protected object binding; no post-grounding path reopen remains.
- Unknown or inconsistent state always denies before exec.
- `harkd` demonstrably loads no author/project TypeScript, plugin, or callback.
- Manifest mutation and descriptor substitution tests fail closed.
- The governed child cannot write scope source, IR, grounding records, profiles, service/socket, policy/configuration, compiler installation, manifest, or `sva`.
- Launcher integration tests prove Landlock entry precedes exec and the executed process retains caller identity.
- Audit evidence accurately distinguishes issuance, domain entry, exec, and failure without overstating per-operation coverage.
- Restart, outage, retry, upgrade, and incompatible-version behavior is deterministic and documented.
- Parser fuzzing and the supported kernel matrix complete without unresolved critical findings.
- `hark explain` renders each denial code and the resolved policy/workspace/ABI decision clearly.
- Packaging, ownership, upgrade, rollback, logging, recovery, and incident-response procedures are exercised on every supported distribution.
- Security review finds no unresolved critical or high-severity issue in IPC, manifest protection, descriptor handling, identity transition, or launcher code.

## Sequencing

1. **Approve specifications and threat model.**
2. **Build a vertical slice** with one fixed policy, one workspace resource, one supported Landlock ABI, protected manifest transfer, one launcher, and one allowed/denied test.
3. **Re-estimate after the vertical slice**, especially assumptions A3–A5, operational cost, and kernel compatibility.
4. **Implement canonical schemas and cross-language conformance.**
5. **Implement authentication, protected storage, policy revisioning, and rollback controls.**
6. **Harden `harkd` validation, grounding, descriptor transfer, and audit.**
7. **Harden the launcher and expand the Landlock compatibility matrix.**
8. **Add CLI diagnostics and `hark explain`.**
9. **Complete adversarial, fuzz, restart, and end-to-end testing.**
10. **Package for supported distributions and exercise install/upgrade/rollback/recovery.**
11. **Run independent security and operational readiness reviews.**
12. **Release experimentally, collect latency/failure data, then widen support only after acceptance gates pass.**

Stop and revisit the architecture if:

- A1 or A4 fails: consider the daemonless self-grounding alternative, but only after explicitly amending the normative authority rule.
- A2, A3, or A5 fails: consider a content-addressed runtime-image and mount-namespace supervisor.

## Estimated effort

Assuming two engineers familiar with Rust, TypeScript, Unix IPC, and Linux security:

| Workstream | Estimated effort |
|---|---:|
| Specifications, ADRs, threat model | 3–5 engineer-weeks |
| Vertical slice and re-estimation | 4–6 engineer-weeks |
| Canonical IR/compiler/schema conformance | 3–5 engineer-weeks |
| Authentication, storage, policy revisioning | 4–7 engineer-weeks |
| `harkd`, IPC, manifests, descriptor grounding | 6–10 engineer-weeks |
| Launcher and Landlock matrix | 4–7 engineer-weeks |
| Diagnostics and audit | 2–4 engineer-weeks |
| Adversarial tests, fuzzing, and hardening | 5–8 engineer-weeks |
| Packaging, upgrades, recovery, playbooks | 4–7 engineer-weeks |
| Independent reviews and release readiness | 2–4 engineer-weeks |

Total: approximately **37–63 engineer-weeks**, or roughly **5–8 calendar months for two engineers**, depending on identity/storage choices, supported distributions, and kernel breadth. Recalibrate this estimate immediately after the vertical slice; the stored analysis explicitly treats broker, IPC, packaging, and operational effort as uncertain contextual estimates.
