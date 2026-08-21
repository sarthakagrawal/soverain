# Implementation plan: Landlock-representable Harkness file subset

## Objective

Ship a versioned filesystem-only Harkness subset whose successful compilation is an exact, semantics-preserving translation to Landlock. Any unsupported operation, topology, kernel ABI, regex, exclusion hole, or prospective-path rule must produce a typed error before command execution.

Full regex, exclusion-hole, prospective-path, network, IPC, information-flow, unsupported metadata, and complete command authorization remain out of scope.

## Non-negotiable invariants

- Never widen an exact file rule to a parent directory.
- Never silently drop an operation or right.
- Reject the entire policy if any required component is unrepresentable.
- Distinguish existing-object authority from live directory-subtree authority.
- Treat pre-opened file descriptors as separate launch authority.
- State guarantees only for handled post-launch filesystem operations.
- Do not describe either exact-object or live-subtree rules as a frozen pathname set.

## Decision gates

### Gate 1: Workflow usefulness

Create a small corpus of representative terminal workflows and identify which requested policies fit the proposed subset.

Pass when product and security owners agree the subset supports at least one meaningful end-to-end builder workflow without approximation and that fail-closed rejection is acceptable.

If it fails because regex, exclusions, prospective paths, or broader mediation are essential, choose **Brokered mediated filesystem first**.

### Gate 2: Normative semantics

Approve a versioned Harkness filesystem v0 contract defining:

- File-content read
- Directory enumeration
- Execute
- Open-for-write
- Truncate
- Creation by supported object kind
- File and directory removal
- Rename, link, and reparent
- Every metadata operation the product claims to control
- `ExistingObject` and `DirectorySubtree` resource forms
- Pre-opened descriptor behavior
- Explicit unsupported constructs and operations

Pass only when each admitted operation has a complete Landlock-right mapping and minimum ABI, and every other operation is normatively unsupported.

### Gate 3: Resource-model viability

Prototype exact existing-object and live directory-subtree rules, including replacement, links, symlinks, and descendant creation.

Pass when the UI and policy model can clearly expose their different semantics.

If exact-file and subtree authority cannot be kept distinct, choose **Read-only exact-object snapshot**.

### Gate 4: Platform and topology support

Select the initial Linux kernel/ABI and filesystem matrix. Probe Landlock support at runtime and exercise ordinary mounts, bind mounts, and OverlayFS.

Pass only for combinations whose behavior is understood and covered by integration tests. Unverified kernels, ABIs, and topologies must fail closed or be explicitly excluded from support.

### Gate 5: Launch boundary

Choose and document how inherited and pre-opened descriptors are handled. The recommended default is to close nonessential descriptors and require an explicit allowlist for intentional inheritance.

Pass when no child command can start before rule creation, rule installation, descriptor handling, and domain entry all succeed.

### Gate 6: Release claims

Security, product, and documentation reviewers must approve a narrowly worded claim covering selected handled post-launch operations only.

Network, IPC, pathname noninterference, metadata invisibility, command semantics, and unhandled syscalls must remain explicit non-guarantees.

## Prerequisites

- One implementation owner and one independent security reviewer
- A representative workload corpus, including TypeScript-builder workflows
- Linux CI runners covering the chosen minimum ABI and at least one newer ABI
- Test environments for ordinary filesystems, bind mounts, and OverlayFS
- A syscall-level integration harness that can run commands inside fresh temporary filesystem layouts
- A versioned place for the operation/right table and compatibility matrix
- A stable diagnostic-code namespace
- An agreed process-launch interface that can control inherited descriptors
- Architecture-spike results and a revised effort estimate before full implementation

## Work packages

### WP0: Architecture and compatibility spike

Deliverables:

- Minimal runtime ABI probe
- Minimal ruleset creation, rule addition, `no_new_privs`, and domain-entry prototype
- Exact-object and directory-subtree demonstrations
- Experiments for replacement, hard links, symlinks, bind mounts, OverlayFS, and pre-opened descriptors
- Representative workload compatibility report
- Updated estimate and supported-platform proposal

Exit criteria:

- Gates 1, 3, and 4 have recorded decisions.
- Unknown or inconsistent behavior is either resolved or marked unsupported.
- No production implementation begins if the subset is not useful enough.

Estimated effort: **4–7 engineer-days**

### WP1: Publish the filesystem v0 contract

Deliverables:

- Normative operation vocabulary
- Normative resource forms
- Explicit semantics for existing objects, live subtrees, links, replacement, and descendants
- Unsupported-operation and unsupported-policy taxonomy
- Exactness definition for successful compilation
- Claim-boundary and non-guarantee section
- Versioning and future-extension rules

Exit criteria:

- Gate 2 passes.
- Every public example is classified as exact or unsupported.
- No wording implies arbitrary regex, exclusions, prospective filenames, or complete filesystem mediation.

Estimated effort: **4–6 engineer-days**

### WP2: Introduce typed policy stages

Define separate representations for:

1. General Harkness policy
2. Filesystem-v0 representable policy
3. Grounded Landlock plan
4. Entered enforcement domain

Core result type:

```text
RepresentabilityResult = Exact(plan) | Unsupported(diagnostics)
```

Deliverables:

- Versioned types or schemas
- Stable diagnostic codes with source locations and remediation text
- Explicit minimum-ABI requirement in every exact plan
- Serialization suitable for `hark explain`
- No API that can return a partial or best-effort plan

Exit criteria:

- Invalid stage transitions are unrepresentable or rejected.
- Mixed exact/unsupported input returns only `Unsupported`.
- Diagnostics identify the exact construct and why it cannot be lowered.

Estimated effort: **4–7 engineer-days**

### WP3: Build the canonical operation-to-right mapping

Deliverables:

- One auditable table mapping each v0 operation to its complete Landlock rights and minimum ABI
- Mapping-table validation at build or startup
- ABI capability negotiation
- Explicit entries for unsupported operations
- Tests ensuring documentation, compiler, and runtime use the same table

Exit criteria:

- Every contract operation has exactly one reviewed mapping or explicit unsupported status.
- Missing, unknown, or unavailable rights cause typed failure.
- No mapping branch substitutes a broader operation or resource.

Estimated effort: **3–5 engineer-days**

### WP4: Implement exact representability analysis

Deliverables:

- Literal existing-object lowering
- Explicit directory-subtree lowering
- Rejection of arbitrary regexes
- Rejection of exclusion holes
- Rejection of prospective-filename predicates
- Rejection of unsupported metadata and non-filesystem operations
- Denotation-preserving normalization and deduplication only
- `hark explain` output showing source construct, resource form, rights, ABI, and limitations

Exit criteria:

- Accepted policies produce deterministic plans.
- Unsupported policies never produce rules or launchable output.
- A structural audit can prove no code path widens a resource to a convenient parent directory.

Estimated effort: **5–8 engineer-days**

### WP5: Implement grounding and topology validation

Deliverables:

- Safe grounding of existing objects and subtree roots
- Recorded object-bound versus live-subtree semantics
- Symlink and hard-link handling
- Mount and filesystem-topology inspection
- Fail-closed behavior for vanished objects, races, unsupported topologies, or changed assumptions
- Grounded manifest suitable for diagnostics and audit

Exit criteria:

- Grounding never converts a missing literal into prospective authority.
- Atomic replacement limitations are observable and documented.
- Unverified bind-mount or OverlayFS behavior cannot silently proceed.
- Grounding failures occur before enforcement or command execution.

Estimated effort: **5–9 engineer-days**

### WP6: Implement the launch and enforcement boundary

Deliverables:

- Runtime ABI probe
- Ruleset creation with the complete handled-right set
- Rule installation from the grounded plan
- `no_new_privs` and Landlock domain entry
- Explicit pre-opened descriptor closure or allowlisting
- Failure-atomic launch sequence
- Descendant inheritance verification
- Structured runtime errors and audit events

Required sequence:

1. Parse and validate.
2. Check representability.
3. Ground resources and topology.
4. Probe runtime ABI.
5. Prepare the ruleset.
6. Add every rule.
7. Handle inherited descriptors.
8. Enter the Landlock domain.
9. Execute the command.

Exit criteria:

- Failure at any step prevents command execution.
- A lower-than-required ABI fails closed.
- Launched descendants remain in the domain.
- No production path bypasses the launch sequence.

Estimated effort: **5–9 engineer-days**

### WP7: Build the conformance and adversarial test suite

#### Unit tests

- Every operation maps to a complete right set or explicit unsupported status.
- Minimum ABI calculation is correct and monotonic.
- Regex, exclusion, prospective-path, and unsupported-operation cases return stable diagnostics.
- Mixed policies cannot yield partial plans.
- Plan normalization is deterministic and non-widening.
- Contract, documentation, and mapping-table versions remain synchronized.

#### Model and property tests

- For every generated `Exact` policy in a bounded fixture namespace, modeled admitted operations equal the compiled plan’s admitted operations.
- An `Unsupported` result contains no enforceable plan.
- Normalization and deduplication never add a resource or operation.
- Downgrading available ABI rights never changes failure into silent partial enforcement.

#### Kernel integration tests

Cover allowed and denied variants of:

- Existing-file content read
- Directory enumeration as distinct from content read
- Execute
- Open-for-write and truncate
- Supported creation types
- Unlink and directory removal
- Rename, link, and reparent
- Live subtree membership after descendant creation
- Sibling and parent access denial
- Hard links and path aliases
- Symlinks and escape attempts
- Atomic rename and replacement
- Bind mounts
- OverlayFS
- Pre-opened descriptors
- Child and descendant processes
- Unsupported runtime ABI
- Rule-addition and domain-entry failure
- Unsupported metadata operations, verifying they are not falsely claimed as mediated

#### Golden corpus tests

For each policy fixture, record:

- Expected `Exact` or `Unsupported`
- Expected rights and minimum ABI
- Expected grounded resource form
- Expected explanation or diagnostic
- Expected kernel-level allow/deny outcomes

Exit criteria:

- The entire selected kernel/filesystem matrix passes.
- Every admitted operation has positive and negative coverage.
- Every unsupported construct prevents launch.
- Known Landlock gaps are represented as explicit exclusions, not skipped tests.

Estimated effort: **10–16 engineer-days**

### WP8: Documentation, UX, and release preparation

Deliverables:

- `hark explain` user experience
- Supported-operation table
- Kernel ABI and distribution compatibility table
- Exact-object versus live-subtree examples
- Atomic-replacement, link, mount, and pre-opened-descriptor guidance
- Clear unsupported-policy remediation
- Troubleshooting guide
- Migration note for a future mediated filesystem
- Release claim and security limitations

Exit criteria:

- A user can determine why a policy was rejected and what exact subset is available.
- Documentation never calls the feature complete filesystem isolation.
- README examples that are not representable fail visibly rather than being rewritten or widened.

Estimated effort: **3–5 engineer-days**

### WP9: Security review and release hardening

Review:

- Every enforcement bypass and launch path
- Handled-right completeness
- Descriptor inheritance
- Race behavior during grounding
- Symlink, hard-link, rename, and mount behavior
- Diagnostics for accidental information disclosure
- Claimed versus actually mediated operations
- Platform exclusions and fail-closed paths

Exit criteria:

- Gates 5 and 6 pass.
- No unresolved high-severity finding remains.
- The workload corpus demonstrates a meaningful terminal workflow.
- Release artifacts and compatibility claims match the tested matrix.

Estimated effort: **4–7 engineer-days**

## Sequencing

```text
WP0 spike
  → Gates 1, 3, 4
  → WP1 contract
  → Gate 2
  → WP2 typed stages
  → WP3 mapping table
  → WP4 representability compiler
  → WP5 grounding
  → Gate 5 launch-boundary decision
  → WP6 enforcement
  → WP7 conformance suite
  → WP8 documentation
  → WP9 security review
  → Gate 6 release approval
```

After WP1, mapping-table research, diagnostics design, CI preparation, and documentation scaffolding may proceed in parallel. Grounding and enforcement should not stabilize before the contract and right table are approved.

## Release acceptance criteria

The release is acceptable only when all of the following are true:

- The filesystem v0 contract is versioned and approved.
- Every accepted operation has a complete reviewed right mapping and minimum ABI.
- Every unrepresentable policy returns a typed error before launch.
- No compiler or runtime branch widens to a parent directory.
- Exact-object and live-subtree semantics are independently visible and tested.
- Runtime ABI and topology checks fail closed.
- Pre-opened descriptor behavior is explicit and enforced at launch.
- All allowed and denied operations pass on the declared support matrix.
- Hard-link, symlink, mount, OverlayFS, replacement, and descendant-process cases are covered.
- `hark explain` displays the exact plan or precise rejection.
- Documentation states residual risks and non-guarantees.
- At least one representative terminal workflow succeeds without approximation.
- Independent security review approves the implementation and release claims.

## Effort estimate

| Area | Engineer-days |
|---|---:|
| Architecture spike | 4–7 |
| Contract and types | 8–13 |
| Mapping and compiler | 8–13 |
| Grounding and enforcement | 10–18 |
| Conformance suite | 10–16 |
| UX and documentation | 3–5 |
| Security review and hardening | 4–7 |
| **Total** | **47–79** |

This is approximately **10–16 weeks for one experienced engineer** or **6–10 weeks for two engineers**, allowing for sequencing and review. Confidence is low before WP0 because the stored analysis identifies no executable scope compiler or workload corpus; re-estimate after the architecture spike and again after the first kernel integration slice.
