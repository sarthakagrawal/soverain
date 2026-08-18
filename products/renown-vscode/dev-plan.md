# Renown v0.5 Secure Local AI Development Plan

## Audit verdict

The committed v0.4 baseline at `28f151d6d472d35c2b41e265f0fc928c7794d390` is the correct foundation. No implementation has begun.

The audit found one concrete baseline defect: `packaging.test.ts` deletes the tracked 435,879-byte `renown-vscode.vsix` during cleanup. The audit triggered that defect, so the current worktree shows only:

```text
D products/renown-vscode/renown-vscode.vsix
```

The exact artifact remains recoverable from `28f151d`; source is untouched. It will be restored before the new worktree is created.

Verified baseline:

- Commit whitespace check passes.
- Full extension suite reported 70/70 before packaging cleanup.
- 60 non-packaging extension tests pass.
- `renown-lsp`: 38/38.
- `harkness-core`: 46/46.
- `harkness-run`: 58/58.
- `writ-core`: 62/62.
- Client and server bundles build.
- Documentation lint has zero hard violations; 42 informational allowlist gaps.
- Documentation conformance is presently 9/10 only because the packaging test removed the tracked VSIX.
- Remaining v0.4 validation gap: real-editor interaction testing for its webviews and keyboard flows.

The security review also confirmed that current Harkness is advisory, not containment. Certified mode therefore cannot honestly be enabled until native enforcement, revocation, Written enforcement, and fail-closed audit v2 exist.

## Guarantee boundary

A literal unconditional “100% secure despite any user, dependency, kernel, or hardware error” claim would be false. The implementation will instead expose a mechanically testable certified claim bounded by an explicit trusted computing base.

The certified invariants will be:

```text
after = before[0:p] || approvedInsertion || before[p:]
```

- `p` is an approved UTF-8 byte boundary.
- No replacement or deletion operation exists in the machine proposal API.
- Prefix and suffix bytes must compare exactly before publication.
- Every AST sequence inside `approvedInsertion` must carry a direct, broker-injected provenance pointer.
- A corpus fragment may be released only after current-scope authorization and durable audit intent.
- The model and worker have no corpus-write capability.
- Any failed precondition makes AI unavailable; it never weakens the policy or falls back.

This guarantees scoped disclosure and insertion-only machine writes within the certified TCB. It cannot:

- Remove knowledge already disclosed to a model.
- Restrict the pretrained model’s latent “ideas”; it restricts corpus bytes supplied to it.
- Prove erasure of LM Studio or macOS logs under the selected ordinary Mac account.
- Prove an action never happened if every audit witness and the trusted host were simultaneously compromised.

Identity rollback means restoring future agent context, working files, and optional `soul.md`-style state. It does not pretend to reverse an earlier disclosure.

## Final implementation plan

### 1. Establish the isolated baseline

1. Treat this untracked `products/renown-vscode/dev-plan.md` as the intentional goal handoff, not as a baseline implementation change.
2. Restore only `products/renown-vscode/renown-vscode.vsix` from `28f151d`.
3. Verify main is at the exact baseline SHA, has no tracked difference, and that the artifact matches its committed blob. At this point `dev-plan.md` is the only permitted untracked path.
4. Create:
   - Branch: `feature/renown-local-ai`
   - Worktree: `/Users/atlantic-01/dev/soverain2/.worktrees/renown-local-ai`
5. Copy this plan byte-for-byte to `products/renown-vscode/dev-plan.md` in the new worktree, verify the copy, then remove the original untracked handoff so main becomes completely clean. Track the copied plan on the feature branch.
6. Make all subsequent changes in the new worktree; leave main untouched.
7. First implementation commit fixes packaging:
   - One packaging helper with an explicit output path.
   - Tests use a temporary directory outside the repository.
   - Tests prove the committed VSIX hash and worktree status do not change.
   - Inspect the temporary package for both bundles, documentation, unresolved workspace imports, and native `.node` files.

### 2. Freeze the v0.4 compatibility contract

Preserve behaviorally:

- All existing 16 command IDs and handlers.
- All existing eight settings, types, and defaults.
- The four existing activation events.
- The exact Renown document selector.
- LSP startup, completion, hover, diagnostics, inlay hints, definition operations, authoring sugar, save commits, audit display, `.rnd` packages, and projections.
- `renown.showResolutionPanel` as an alias.
- Nearest-registry and explicit corpus-override behavior.

AI remains entirely outside the LSP protocol. Harkness, Writ, SQLite, and other Node-24 packages will never be imported by the VS Code extension host; doing so could break VS Code 1.91’s older Node runtime.

The extension will contain only a small, pure, lazily loaded broker client. Activation performs no AI socket connection, model discovery, broker spawn, SQLite access, or tunnel check.

### 3. Add one unambiguous operating mode

New settings:

| Setting | Default | Values |
|---|---:|---|
| `renown.ai.mode` | `off` | `off`, `local-preview`, `certified-linux` |
| `renown.ai.insertionPolicy` | `machine-zones` | `machine-zones`, `top-level`, `any-valid-point` |
| `renown.ai.vocabularyRetries` | `2` | `0`–`2`; initial request plus this many validation retries |

Modes:

- `off`: no AI broker or model activity. Every v0.4 feature remains available.
- `local-preview`: Mac-only, explicit prompt/pasted/selected text, no corpus enumeration, tools, persistent identity, apply operation, or corpus write. It is visibly uncertified.
- `certified-linux`: external Linux broker, native Harkness, Writ-scoped reads, audit v2, identity checkpoints, and approved insertion-only writes. Missing prerequisites make only AI unavailable. There is no downgrade to `local-preview`.

New commands will be additive:

- `renown.ai.openPanel`
- `renown.ai.preview`
- `renown.ai.proposeInsertion`
- `renown.ai.createMachineZone`
- `renown.ai.showSessionAudit`

Apply is available only inside the final modal diff, using a single-use approval token. There is no general “apply last answer” command.

AI gets its own status item, output channel, cancellation source, and disposables. Its failure cannot overwrite Renown’s existing status or interfere with LSP shutdown.

### 4. Implement the exact LM Studio contract

The trusted client uses raw Node HTTP, not a cloud SDK or provider abstraction.

Contract:

- Logical base: `http://127.0.0.1:1234/v1`
- Chat: `/v1/chat/completions`
- Authorization from `process.env.LM_STUDIO_API_KEY`
- No redirects, proxies, cloud fallback, alternate host, or alternate model.
- Authenticated `GET /v1/models` before every inference request, requiring both exact aliases.
- Response model identifier must match the requested alias.
- Strict SSE parser because `stream=true` is required.
- Reject malformed frames, extra choices, tool calls, oversized output, premature EOF, post-`[DONE]` content, or schema mismatch.
- Partial streams may appear only in local preview. Certified proposals are withheld until fully validated.
- Tokens and plaintext prompts are never logged.

Model routing is an explicit task enum, never heuristic:

- `local-math`: temperature `0.2`, `top_p=0.95`, `max_tokens=8192`, 600-second timeout.
- `local-writer`: temperature `0.2`, `top_p=0.9`, `max_tokens=4096`, 120-second timeout.
- Mixed tasks run math first. Only a validated conclusion envelope reaches writer. Formal material is replaced with immutable placeholders and restored byte-for-byte after exactly-once validation.

For corpus-only vocabulary:

- Available only in certified mode.
- Allowlist comes solely from the currently authorized Writ fragments.
- Machine-provenance sequences and Renown protocol syntax are excluded.
- A shared Unicode tokenizer uses NFC plus stable case normalization.
- Invalid output is not displayed or applied.
- At most three total calls occur with the default retry setting.
- Retries occur only for schema or vocabulary rejection, never authentication, timeout, or scope failure.

LM Studio stays authenticated, loopback-only, with CORS and MCP access disabled, matching its documented security controls:

- <https://lmstudio.ai/docs/developer/core/server/settings>
- <https://lmstudio.ai/docs/developer/core/authentication>

### 5. Keep the AI tunnel independent

The primary VS Code Remote SSH connection remains unchanged.

A separate Mac-launched SSH service creates a remote Unix-domain socket on Linux and forwards it to Mac `127.0.0.1:1234`. The socket lives under a restrictive `/run/renown/` directory and is accessible only to the trusted broker UID.

This preserves the decision that the Linux broker holds `LM_STUDIO_API_KEY`, while never exposing raw LM Studio TCP on Linux. OpenSSH supports Unix-domain socket forwarding directly:

- <https://man.openbsd.org/ssh_config.5>

The dedicated tunnel may use `ExitOnForwardFailure`; the main VS Code session may not. Tunnel failure disables only AI.

A later portable-Linux/Tailscale option must terminate at an authenticated broker, never expose LM Studio port 1234 directly.

### 6. Build certified containment outside VS Code

Create a versioned `renown-agent/1` Unix-socket protocol and separate services:

- `renown-agentd`: session authority and orchestration.
- `writ-renown`: new adapter over committed Writ HEAD snapshots and the Renown parser.
- `renown-applyd`: minimal insertion and Git publication authority, with no model socket.
- `renown-auditd`: owns audit-chain keys and durable append.
- Harkness-launched worker: no repository mount, write authority, broker socket, network, inherited credentials, or persistent home.

The native launcher uses separate UID, synthetic `HOME`/`TMP`, minimal environment and file descriptors, user/mount/PID/network namespaces, `no_new_privs`, Landlock, seccomp, rlimits, cgroups, non-dumpable processes, and ptrace/signal isolation.

Landlock is deliberately one layer, not the whole containment claim; kernel documentation describes it as a stackable restriction mechanism:

- <https://cdn.kernel.org/doc/html/latest/userspace-api/landlock.html>

`writ-core` remains free of authorization language and behavior. `writ-renown` selects exact committed `.rn` files and live rag-query fragments; Harkness authorizes their release.

Every receipt binds:

- Repository and commit.
- Corpus context and registry digest.
- Path and byte range.
- Fragment commitment.
- Live scope and policy revisions.

Dirty and unsaved files are ineligible for certified reads. The existing v0.4 save pipeline can commit them first.

Certified mode remains present-but-unavailable until native Harkness milestones, session revocation, Written enforcement, and audit v2 pass their release gates.

### 7. Implement insertion-only provenance

The worker and model return content, never patches or file operations. Trusted code parses and wraps it.

Use fixed reserved protocol atoms with canonical scalar syntax, for example:

```rn
^machine-provenance1
^machine-zone1
```

The integer points to `.renown/provenance/1.json`. The model may not emit either reserved atom; the trusted proposal gate injects provenance directly into every inserted sequence.

These names remain undeclared protocol atoms, consistent with existing identity protocol atoms. The current declaration checker intentionally ignores undeclared names. Authoring will exclude them from automatic registration and pinning, but LSP completion will not globally hide a legitimately declared name. If the active registry already declares either reserved name, certified apply fails visibly until the collision is migrated.

Insertion policies are exact:

- `machine-zones`: parser-derived insertion anchors inside an existing user-created zone. Models cannot create, expand, or nest zones.
- `top-level`: only between top-level sequences.
- `any-valid-point`: insertion-only at a parser-approved sequence boundary.

Eligible targets must be regular, non-symlink, strict UTF-8 `file:` Renown documents whose resolved path stays beneath the chosen corpus and repository. Excluded:

- Registry, card, lock, and migration files.
- Markdown and plaintext.
- `.rnd` packages, `.generations`, and generated members.
- BOM/non-UTF-8 files in the first certified release.
- Any open dirty document.

The approval token binds path, base hash, byte position, final transformed-byte hash, model/endpoint identifiers, registry and identity-lock digests, Written manifest, scope and policy revisions, checkpoint, and provenance receipt. It is single-use and all fields are rechecked immediately before apply.

### 8. Generalize the semantic transaction safely

The current `semantic-write.ts` always recomputes the identity lock and therefore cannot be reused unchanged.

Refactor its lock, journal, temporary-index, recovery, and compare-and-swap machinery into a coordinator while keeping existing callers byte-behaviorally identical.

Add a distinct source-insertion transaction that:

- Acquires the same repository mutex used by save flush and retry.
- Establishes a save-queue barrier and requires zero pending or persisted target work.
- Rechecks editor cleanliness and base bytes.
- Performs raw `Buffer` insertion.
- Asserts prefix and suffix equality.
- Parses and validates the final document and provenance coverage.
- Checks Written before proposal and again before publication.
- Commits source plus provenance sidecar atomically.
- Preserves `.renown/lock.json` byte-for-byte.
- Uses per-process Git author/committer environment, never `git config`.
- Uses Git plumbing that does not run mutating hooks.
- Reloads the clean VS Code document and LSP after success.
- Recovers or rolls back through the journal after every injected crash point.

Existing save commits and semantic operations retain their present behavior.

### 9. Make audit and identity rollback honest

Audit v2 is write-ahead:

1. Append and `fsync` a signed intent before fragment release or apply.
2. Perform the action.
3. Append and `fsync` the result.
4. Obtain a witness acknowledgement from a separately owned Mac witness log.

Records have monotonic sequence numbers, previous hashes, keyed prompt/input commitments, Writ receipt references, and no raw text or tokens. Witnessing makes truncation detectable through the latest acknowledged record; it is not described as tamper-proof.

Before every new disclosure:

- Create an encrypted, content-addressed identity checkpoint.
- Record its complete input-dependency receipt set.
- Present the disclosure set for explicit one-way consent.
- On narrowing, revoke the session, kill and wait for its entire cgroup, and restore the newest checkpoint whose dependencies remain authorized.
- Destroy incompatible checkpoints.
- Preserve accepted Git, provenance, and audit history.

Suspected unlogged bypass triggers quarantine, session genesis, key rotation, and reimaging when the trusted base is uncertain—not a fictional rollback.

### 10. Verification and release gates

The branch cannot claim certified mode until all of these pass:

- Frozen tests for the original 16 commands, eight settings, four activation events, selector, LSP, authoring, save, definition, audit, and `.rnd` behavior.
- Off-mode activation with AI network and broker constructors trapped.
- Packaging tests proving the tracked VSIX is unchanged.
- Fake-loopback LM tests covering the exact contract and every fail-closed response.
- Live LM smoke tests only when the key and both aliases are present.
- SSE, timeout, cancellation, model-mismatch, mixed-placeholder, and Unicode-vocabulary fuzzing.
- Property tests over UTF-8, CRLF, nesting, stale hashes, dirty buffers, collisions, concurrent saves, crash recovery, and provenance coverage.
- Symlink, traversal, namespace, inherited-FD, `/proc`, ptrace, socket-spoofing, audit-failure, tunnel-loss, and scope-revocation attacks.
- A finite TLA+ model for authorization, disclosure, approval, insertion, audit, revocation, and recovery transitions.
- Real VS Code checks for webviews, keyboard access, F5 development, local Mac operation without Linux, Remote SSH operation, and clean VSIX installation.
- Mode-specific README, guide, ADR, interface contract, changelog, and packaged-document conformance. Chapters 1–8 remain usable without AI; chapter 9 becomes mode-specific.
- Re-certification after Node, VS Code, kernel, Harkness, Writ, LM Studio, parser, or Git runtime changes.

## Execution instruction

Implement this plan end-to-end from the pinned v0.4 baseline. Work only in the specified new worktree after restoring and verifying the baseline artifact. Treat every guarantee, compatibility rule, fail-closed condition, and release gate above as binding. Keep `certified-linux` unavailable until its prerequisites and adversarial tests genuinely pass. Do not weaken a requirement or silently substitute an advisory mechanism to finish. Preserve unrelated user changes, make coherent checkpoint commits on the feature branch, and continue until all in-scope acceptance gates pass or a blocker genuinely requires user authority or external state.
