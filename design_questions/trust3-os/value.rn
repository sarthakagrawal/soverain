# Value

## Value must be incremental

The relevant comparison is not Trust3 OS versus an ungoverned computer. It is
Trust3 OS versus the Rust-first Soverain runtime described in the
[Rust-port analysis](../codex-analysis/rust-port/README.md), running on a
hardened Linux host with namespaces, cgroups, seccomp, containers or microVMs,
an authenticated broker, and an append-only audit store.

That hosted system can already provide most product features:

- Renown parsing and indexing;
- revisioned Writ subjects and provenance;
- `.rnd`/API definitions compiled to a canonical IR;
- Harkness policy decisions;
- Memore guidance and hard constraints;
- Sprint/process supervision;
- approval before effects;
- snapshots, manifests, and audit records; and
- local-first operation.

A new OS is valuable only for the residual properties that cannot be obtained
reliably when Linux and its ambient interfaces remain below Soverain.

## Sources of unique value

### 1. Complete mediation

On a host OS, a Soverain broker is one authority among many. A process may see
data through `/proc`, inherited descriptors, Git object stores, compiler
diagnostics, caches, sockets, device APIs, another daemon, or a bug in the
container boundary. Root or a sufficiently privileged peer can bypass the
broker.

In Trust3 OS, every system service can require an unforgeable capability and a
frozen process-run identity. Filesystem, network, clock, randomness, device,
secret, and process-control access can all be mediated by the same tuple:

```text
(principal, process run, operation, resource, context, policy revision)
```

This is the strongest incremental value of owning the OS. Capability systems
are not speculative: seL4 demonstrates an OS model in which operations are
authorized by capabilities, while Tock and Hubris demonstrate small systems
that combine Rust with hardware protection and explicit task communication.
Trust3's novelty would be binding those capabilities to Soverain definitions,
provenance, and run manifests.

### 2. Procedure-native provenance

Conventional audit logs are side effects emitted by applications. Trust3 can
make an accepted process transition the only route to authoritative mutation.
The provenance record then becomes part of the commit protocol rather than a
best-effort log line.

This enables stronger answers to:

- Who or what requested the change?
- Which definition and policy revision governed it?
- Which exact inputs were visible?
- Which capabilities were granted and denied?
- Which deterministic rules and judgment steps ran?
- What external effects occurred before failure?
- Which result or compensation transition followed?

That is valuable for agentic work because the actor can be fast, autonomous,
and nonhuman while the transition remains reviewable.

### 3. One lifecycle for human and machine work

Soverain's most differentiated product idea is that human and AI work can use
the same typed process vocabulary. At OS level, both become authenticated
principals that instantiate the same process definitions, receive bounded
capabilities, and produce the same event and result shapes.

This can eliminate a common governance gap: humans use ordinary desktop tools
with ambient authority while agents use a separate sandbox and audit product.
Trust3 can make both traverse the same enforcement path without pretending
their judgment or interaction styles are identical.

### 4. Recovery as a semantic feature

If all authoritative state changes are procedure-complete, crash recovery can
reason about process boundaries rather than arbitrary file mutations. A run
can be:

- not admitted;
- admitted but not started;
- active with recorded effects;
- committed;
- failed before external effect;
- failed after a partially irreversible effect; or
- compensated by a named follow-up process.

Snapshots and event streams can support rollback for reversible resources and
precise disclosure when rollback is impossible. The value is not perfect
replay—networks, humans, and devices prevent that—but honest recovery semantics.

### 5. Reduced ambient authority

Unix process inheritance and pathname access are powerful compatibility
mechanisms, but they make least authority difficult. A clean design can avoid
global namespaces as the default and pass narrow object capabilities through
typed IPC. A process receives only the resources in its frozen scope rather
than an ambient filesystem plus a deny list.

This can improve confidentiality and integrity for:

- agent workspaces containing mixed-sensitivity data;
- local model and credential stores;
- reproducible build or research environments;
- high-value approval workflows;
- regulated records; and
- autonomous services that run continuously.

Rust supports the implementation by eliminating broad memory-safety defect
classes in safe code. It does not replace hardware isolation, capability
correctness, or whole-system testing.

### 6. Inspectable system composition

The system image itself can be a process result: versioned service definitions,
capability edges, dependency digests, policy, and update transitions. This
makes “what is running and why?” answerable from one graph.

This has parallels with static component systems such as seL4 Microkit, whose
system description names protection domains, memory regions, and channels.
Trust3's additional value would be dynamic, provenance-bearing knowledge work
on top of an equally explicit base.

### 7. Research and strategic differentiation

A credible procedure-complete OS would be a distinct research contribution:

- operating-system authority tied to versioned knowledge-process definitions;
- event-sourced state with explicit deterministic and judgment regions;
- uniform process manifests for humans and agents;
- Renown annotations as descriptive inputs without becoming authority; and
- explanations that connect a system effect back to authored process fields.

Theseus shows that a clean-sheet Rust OS can produce novel state-management and
runtime-composability research. Trust3 could similarly use a new OS to test an
idea that is hard to isolate inside a conventional host.

The differentiation is meaningful only if the process model creates measured
assurance or usability gains. “An OS in Rust” alone is no longer unique: Redox,
Theseus, Tock, Hubris, and Asterinas already occupy different parts of that
space.

## Value by target user

| User or workload | Gross value | Why | Main limiter |
|---|---:|---|---|
| AI-agent appliance | Very high | Complete mediation, resettable runs, narrow device surface, native audit | Model/network nondeterminism and secret leakage channels |
| Confidential research workstation in a VM | High | Revision-pinned data views, reproducible runs, provenance | Interactive tool and GPU compatibility |
| Regulated workflow appliance | High | Explicit approvals, attestations, immutable history | Certification and integration cost |
| Developer/research platform | High | Novel OS/process experiments and strong introspection | Small contributor and user base |
| Edge/embedded controller | Medium–high | Static services and bounded capabilities fit well | Soverain text/index features may be too heavy |
| General cloud guest | Medium | Virtual devices bound the driver problem | Linux ABI and orchestration compatibility dominate |
| General-purpose laptop | Low–medium | Local privacy and governance are attractive | Hardware, apps, accessibility, graphics, and usability gaps |
| Mass-market desktop replacement | Low initially | Potential long-run differentiation | Ecosystem value overwhelms procedural novelty |

## Value captured at each scope

| Capability | Hosted Soverain | Research OS | Appliance OS | General-purpose OS |
|---|---:|---:|---:|---:|
| Typed process definitions | Full | Full | Full | Full |
| Provenance and event history | High, but bypassable | Native for supported services | Native and enforceable | Native if all compatibility paths are mediated |
| File/process/network mediation | Partial to high | Narrow but complete in VM | High | Very difficult across broad drivers and compatibility |
| Absence of ambient authority | Limited by host | Achievable in prototype | Achievable | Eroded by compatibility pressure |
| Hardware/application compatibility | Very high | Very low | Deliberately narrow | Must become very high |
| Time to user feedback | Best | Poor | Worse | Worst |
| Research differentiation | Medium | Very high | Very high | High but diluted by platform work |

The appliance target is the best value frontier: it captures most of the new
kernel's enforcement benefit while intentionally declining the ecosystem
obligation of a general-purpose OS.

## A directional value score

The following score makes the underlying judgment explicit. It is not a market
forecast. Each criterion is scored from 1 (low) to 5 (high), before cost is
considered.

| Criterion | Weight | Hosted runtime | Research OS | Appliance OS | General OS |
|---|---:|---:|---:|---:|---:|
| Incremental enforcement | 25% | 3 | 4 | 5 | 5 |
| Soverain differentiation | 20% | 3 | 5 | 5 | 5 |
| Direct user utility | 20% | 5 | 1 | 4 | 5 at maturity, 1 for many years |
| Research/learning | 10% | 3 | 5 | 5 | 4 |
| Ecosystem leverage | 15% | 5 | 1 | 3 | 1 |
| Reversibility of the investment | 10% | 5 | 4 | 3 | 1 |
| **Weighted gross score** | **100%** | **3.9** | **3.5** | **4.4** | **3.7 at maturity; much lower during build-out** |

The score explains the recommendation. A production appliance has the highest
gross value because it preserves enforcement and differentiation without
accepting every commodity-platform obligation. The hosted runtime remains the
highest near-term value because it reaches users quickly and tests the model.

## Value claims that must be rejected

### “Rust makes the OS secure”

Rust protects safe code from important forms of undefined behavior. It does
not prove authorization policy, prevent deadlock or exhaustion, validate
hardware, stop covert channels, or make unsafe abstractions sound. Asterinas
explicitly treats the soundness of its unsafe framework as the memory-safety
TCB; seL4's documentation likewise lists hardware, assembly, boot, DMA, and
configuration assumptions even for a formally verified kernel.

### “An event log makes all work reproducible”

A log can make inputs and effects observable. It cannot reproduce an expired
network response, a human judgment, hardware timing, nondeterministic model
output, or a destructive external API call unless the environment is captured
or emulated. Trust3 should distinguish exact replay, simulated replay, and
explanation-only history.

### “Knowledge as process means artifacts are obsolete”

Processes require substrates and produce results. A file, database page, model,
or document remains knowledge-bearing. The stronger claim is that an
authoritative artifact's identity includes the process and provenance by which
it was admitted or changed.

### “Renown can serve as the kernel policy language”

Renown v0.9 deliberately stores syntax and structure while leaving
interpretation to callers. Its probabilities are evidence, not truth, and its
tags do not execute. Trust3 may use Renown occurrences as typed inputs to a
trusted definition, but an editable annotation cannot grant capabilities or
decide a process outcome.

### “A procedure-complete OS is automatically deterministic”

The system can make nondeterminism explicit and bounded; it cannot eliminate
the external world. Deterministic admission and audit are realistic. Universal
deterministic execution is not.

## Conditions under which the value is real

The new OS creates positive incremental value only if all of the following are
true:

1. Users value governed, local, inspectable agent or knowledge workflows enough
   to accept a constrained environment.
2. The hosted implementation demonstrates bypasses or assurance gaps that
   materially harm those workflows.
3. A capability-native OS closes those gaps in adversarial tests.
4. Process manifests and explanations remain usable rather than becoming
   overwhelming compliance exhaust.
5. The workload can run with virtual or tightly bounded hardware support.
6. The organization can maintain security updates and data-format migrations
   for the lifetime of user knowledge.
7. Compatibility paths do not quietly reintroduce ambient authority.

If these conditions are not met, the value resides in Soverain's userspace
model, not in a new kernel.

## Value conclusion

Trust3 OS has a credible and distinctive value proposition as an **agentic
knowledge-work appliance with native capability enforcement, provenance, and
recovery**. It does not yet have a credible value proposition as a general
desktop or server replacement. The correct measure is the assurance and
usability gained beyond a hosted Rust runtime, not the amount of Rust code or
the novelty of booting a kernel.

## Evidence

- [Renown v0.9 interpretation boundary](../../renown-spec-0.9.md)
- [Rust-first Soverain security boundary](../codex-analysis/rust-port/README.md)
- [Asterinas framekernel architecture](https://asterinas.github.io/book/kernel/the-framekernel-architecture.html)
- [Theseus's OS structure and state-management objective](https://www.theseus-os.com/Theseus/book/index.html)
- [Tock's Rust and hardware isolation model](https://book.tockos.org/doc/overview)
- [Hubris's task and IPC model](https://hubris.oxide.computer/reference/)
- [seL4 capability and assurance boundaries](https://sel4.systems/About/FAQ.html)
- [seL4 Microkit system descriptions](https://docs.sel4.systems/projects/microkit/manual/latest/)

