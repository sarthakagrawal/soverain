# Master implementation plan: `hark-run-shell-session-semantics`

## 1. Preconditions and design gates

Before implementation:

- Confirm the v1 threat model: containment covers descendants of the Harkness launcher, not every same-UID process or a malicious host administrator.
- Confirm frozen-session semantics: each process tree retains its authenticated launch-time scope revision until exit.
- Confirm termination-based revocation: urgent revocation may terminate the supervised process tree.
- Define the authenticated scope-revision lookup and atomic security-revocation fence.
- Define supported Linux kernels, Landlock ABIs, handled rights, nesting-layer behavior, distributions, shells, and cgroup-v2 requirements.
- Fail closed when the required Landlock ABI, handled rights, supervision facility, or runtime profile is unavailable.
- Validate the sterile command profile with representative binaries.
- Gate `hark shell` on proving that a constrained shell profile is useful without silently dominating the user scope. If this fails, ship `hark run` only.
- Treat profile grants, pre-opened files, environment values, descriptors, devices, startup files, temporary storage, and executable lookup as authority requiring explicit review.

## 2. CLI contracts

### One-shot command

```text
hark run <scope> -- <command...>
```

Contract:

- `<scope>` identifies an authenticated named scope and resolved immutable revision.
- `--` is mandatory.
- `<command...>` must be non-empty and is passed directly as an argument vector; Hark performs no shell interpolation.
- The command uses the sterile command runtime profile unless an explicitly supported, visible profile selection mechanism is introduced.
- The command’s exit status and signal termination are propagated using documented CLI conventions.

### Interactive shell

```text
hark shell <scope>
```

Contract:

- Resolves the same scope, workspace, policy, profile, manifest, launcher, and supervisor abstractions as `hark run`.
- Uses a configured shell executable and constrained shell profile.
- Has no separate sandbox implementation.
- Requires an interactive TTY unless a deliberately specified noninteractive mode is added later.
- Displays scope name, manifest-digest prefix, workspace, and `frozen` status. The prompt is presentation only, not enforcement.

## 3. Explicit versioned runtime profiles

Create a versioned runtime-profile schema containing:

- Stable profile ID, schema version, content digest, compatible Landlock ABI range, and provenance.
- Required loaders, libraries, locale, terminfo, certificates, devices, executables, startup data, caches, and temporary paths.
- Per-path rights and rationale.
- Environment allowlist/defaults.
- Descriptor policy.
- Shell executable and startup flags where applicable.
- History, rc-loading, temporary-storage, and executable-search policies.

Composition rules:

1. Resolve scope authority and runtime profile independently.
2. Display their grants and provenance separately.
3. Visibly union them before grounding.
4. Canonicalize the composed plan and include it in the manifest digest.
5. Expose the result through `hark explain`.
6. Never perform a hidden widening `.or()` inside `ground()`.
7. Prevent the child from modifying or substituting the selected profile or frozen manifest.

Provide initially:

- A sterile command profile.
- One deliberately constrained shell profile with rc loading disabled by default, history disabled or placed in a private per-session directory, no ambient `/tmp`, a controlled executable set, and an explicit environment.

Profiles should begin with traced compatibility experiments, then be manually minimized and adversarially reviewed. Observed access is evidence of compatibility need, not proof that the access should be authorized.

## 4. Shared frozen launch transaction

Implement one minimal, native, single-threaded launch helper used by both commands.

### Planning phase

Resolve and freeze:

- Authenticated scope revision and policy digest.
- Workspace and allowed roots.
- Runtime profile and visible composed authority.
- Executable and argument vector.
- In-scope working directory.
- Environment policy.
- Standard streams and explicitly passed descriptors.
- Private temporary and history directories.
- Landlock ABI, complete handled-rights set, nesting depth, and layer-limit check.
- Supervision identity and revocation state.

Produce a canonical immutable launch manifest and digest. Normal policy publication may occur afterward without changing the plan; a concurrent security-revocation fence must prevent a revoked plan from entering or executing.

### Native launcher phase

In order:

1. Validate the frozen manifest and protected launch inputs.
2. Rebuild stdin, stdout, and stderr according to the plan.
3. Close every other descriptor except narrowly scoped protected launch/status inputs.
4. Clear the environment and construct only the allowlisted environment.
5. Create/select the private temporary area and in-scope working directory.
6. Set `no_new_privs`.
7. Construct Landlock rules from retained trusted descriptors.
8. Apply the complete handled-rights ruleset.
9. Enter the Landlock domain.
10. Report successful domain entry to the supervisor over a dedicated close-on-exec status channel.
11. Close remaining launcher-only descriptors.
12. `exec` the intended program or configured shell.

Path resolution and retained descriptors must be designed to avoid plan-to-launch substitution. Every pre-opened file or directory must appear in the authority model.

## 5. Environment, descriptor, and cwd sanitation

Environment handling must:

- Start empty and add values from an explicit allowlist/default set.
- Reject or scrub authority-bearing variables such as loader injection, shell startup, language/module search paths, user config roots, credential-agent sockets, and uncontrolled `PATH`.
- Set controlled `HOME`, `TMPDIR`, history, locale, terminal, and XDG locations where needed.
- Never write environment values or secrets into ordinary audit records.

Descriptor handling must:

- Enumerate and close inherited descriptors robustly.
- Recreate stdio deliberately.
- Mark launcher/status descriptors close-on-exec.
- Reject undeclared pass-through descriptors.
- Test directory FDs, `O_PATH`, memfd, sockets, pipes, agent sockets, deleted-open files, and descriptors above typical soft limits.

Cwd handling must:

- Require the selected cwd to be inside composed authority.
- Avoid fallback to the caller’s ambient cwd.
- Fail with an actionable diagnostic when the requested cwd is unavailable.

## 6. PTY/TTY shell lifecycle

The supervisor owns PTY setup; the shell still enters through the shared launcher.

Implement:

- PTY allocation and validated terminal dimensions.
- Session and process-group creation.
- Controlling-terminal assignment.
- Foreground process-group management and job-control compatibility.
- Forwarding of interrupt, quit, terminate, stop/continue, hangup, and window-size signals as appropriate.
- Raw/canonical mode transitions without leaking altered terminal state to the caller.
- EOF, shell exit, client disconnect, supervisor crash, and terminal hangup handling.
- Deterministic private-history and temporary-directory cleanup.
- Shell exit-status propagation.
- No user rc loading by default; any supported startup file must be packaged and authorized by the shell profile.

Dedicated tests must cover pipelines, foreground/background jobs, suspend/resume, nested programs, terminal resize, signal storms, abnormal exit, and cleanup.

## 7. Supervision, lifecycle, and revocation

Create a per-session supervisor record containing session ID, PID/process handle, process group or cgroup, scope revision, manifest digest, profile digest, launch state, and revocation state.

Prefer a protected cgroup-v2 subtree plus pidfds/subreaper behavior so daemonization does not escape cleanup. The child must not have authority to move itself out of supervision.

Lifecycle rules:

- Policy publication affects only future sessions.
- Existing sessions retain their recorded revision.
- Security revocation first atomically fences new launches for the affected revision.
- The supervisor then sends graceful termination, waits a bounded interval, escalates to forced termination, and verifies the supervised process tree/cgroup is empty.
- Supervisor restart or service recovery reconciles and terminates orphaned sessions according to policy.
- Nested Harkness launches add another Landlock layer, must check the kernel layer limit, and can only narrow inherited authority.

## 8. Landlock limits

The product and operator documentation must state these limits exactly:

- **Landlock cannot replace or relax a running domain.**
- **Policy publication affects future sessions.**
- **Hot mutation is not claimed.**
- **Files opened before restriction are authority and cannot be waved away as implementation detail.**
- **Nested Harkness launches add another Landlock layer and therefore narrow; never imply that a child can regain parent authority.**
- **The first release may promise containment only for descendants of the Harkness launcher, not every same-UID process or a malicious host administrator.**
- **The security claim is process-tree-only and file-operation-only.**
- Prompt state is not enforcement; successful kernel domain entry and manifest binding are authoritative.

## 9. Audit model and limits

Record structured lifecycle events for:

- Planning attempt and authenticated scope revision.
- Manifest and profile digests.
- Scope, workspace identity, executable identity, cwd, session ID, and interactive/noninteractive mode.
- Launch rejection and reason category.
- Successful Landlock domain entry.
- Exec success/failure where observable.
- Session exit, signal, cleanup result, and duration.
- Revocation fence, graceful termination, escalation, and verified tree removal.

Limits:

- Do not claim syscall-level, per-file-access, or complete denial auditing.
- Do not log shell input, terminal output, history, secret environment values, or sensitive arguments by default.
- A prompt, planned manifest, or launch-attempt record does not prove enforcement; only the successful domain-entry handshake binds the session to the enforcement event.
- Document retention, access control, redaction, clock/identity assumptions, and behavior when the audit sink is unavailable.

## 10. Verification strategy

### Unit and property tests

- CLI parsing, mandatory delimiter, direct argv preservation, and exit propagation.
- Canonical manifest generation and digest stability.
- Profile versioning, explicit union provenance, and widening visibility.
- Environment, FD, cwd, and temporary-area sanitation.
- Frozen revision behavior and revocation-fence races.
- Nested authority never exceeding any inherited Landlock layer.

### Kernel and integration matrix

Test supported distributions, filesystems, shells, Landlock ABI versions, handled-right combinations, cgroup-v2 configurations, and kernel layer limits. Verify fail-closed behavior for unsupported or partially supported kernels.

### Adversarial tests

Attempt escape or authority recovery through:

- Inherited/pre-opened descriptors, directory FDs, `/proc/self/fd`, memfd, sockets, pipes, and deleted-open files.
- Symlink swaps, rename races, interpreter/shebang substitution, loader variables, startup files, plugins, language search paths, and uncontrolled executable lookup.
- Ambient `/tmp`, user configuration, history, credential agents, devices, and caches.
- Forking, double-fork daemonization, process-group changes, nested Harkness launches, supervisor crashes, and revocation races.
- PTY injection, signal storms, resize races, suspended jobs, disconnects, and terminal-state corruption.
- Attempts to exceed the Landlock layer limit or regain parent authority.

Tests outside the declared threat model should be documented as limitations rather than misrepresented as guaranteed containment.

## 11. Acceptance criteria

Release is acceptable when:

- Both CLI contracts work exactly as specified and use the same planner and native launcher.
- `hark explain` shows scope grants, profile grants, their visible union, frozen revision, and manifest digest.
- No undeclared descriptor or environment authority reaches the child.
- Cwd, temporary storage, history, startup files, and executable lookup are explicitly controlled.
- Successful sessions have an authenticated revision, matching manifest/profile digests, and a recorded successful domain-entry handshake.
- Policy publication never mutates a running session.
- Security revocation fences new launches and reliably empties the old supervised process tree.
- Nested sessions demonstrably narrow and fail safely at the kernel layer limit.
- The constrained shell passes the PTY/job-control/signal/cleanup suite on the supported matrix.
- Adversarial tests cannot recover authority within the declared process-tree-only, file-operation-only threat model.
- Unsupported kernels/configurations fail closed with actionable errors.
- Audit records respect the stated privacy and evidentiary limits.
- Documentation states all Landlock limits and frozen-session semantics without implying hot revocation or ambient-host containment.

## 12. Delivery sequence and dependencies

1. **Threat model and compatibility spike** — finalize gates, supported matrix, kernel/cgroup requirements, and traced profile evidence.
2. **Profile and manifest model** — schema, canonical digest, visible composition, and `hark explain`.
3. **`hark run` vertical slice** — shared planner, native launcher, sanitation, Landlock entry, exec, exit propagation, and initial audit handshake.
4. **Supervision and revocation** — session registry, cgroup/pidfd lifecycle, atomic fencing, termination escalation, and recovery.
5. **Adversarial/kernel hardening** — descriptor, environment, race, nesting, ABI, and layer-limit suites.
6. **`hark shell` PTY layer** — constrained shell profile, PTY/TTY lifecycle, prompt presentation, job control, signals, and cleanup.
7. **Packaging and operational work** — versioned profiles, service units, completions, retention settings, support and incident documentation.
8. **Dogfood and release gate** — real developer and AI-CLI workflows, manual profile minimization, adversarial review, and estimate/profile revision.

Phases 2–3 depend on phase 1. Supervision can begin after the session-manifest contract stabilizes. `hark shell` depends on the shared launcher, reliable supervision, and acceptance of its least-authority profile.

## 13. Effort estimate

For two experienced Linux systems/security engineers with security review and release support:

- Threat-model and compatibility spike: **1–2 engineer-weeks**
- Profile/manifest/explain work: **2–3 engineer-weeks**
- Native launcher and `hark run`: **3–5 engineer-weeks**
- Supervision, revocation, and recovery: **3–4 engineer-weeks**
- PTY/TTY shell lifecycle: **3–5 engineer-weeks**
- Adversarial and kernel-matrix testing: **3–5 engineer-weeks**
- Packaging, documentation, audit, and release work: **2–3 engineer-weeks**

Total: **17–27 engineer-weeks**, approximately **10–15 calendar weeks** with parallel work, followed by ongoing distribution, kernel, shell, and profile maintenance.
