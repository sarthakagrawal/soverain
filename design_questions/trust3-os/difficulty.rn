# Difficulty to build

## Overall rating

| Target | Difficulty | Why |
|---|---:|---|
| Hosted Soverain runtime | 6/10 | New semantics and security-sensitive broker, but mature host primitives and tooling |
| Research Trust3 OS in a VM | 8/10 | Combines an unsettled ontology with bare-metal execution, persistence, and isolation |
| Production appliance / microVM OS | 9/10 | Adds recovery, updates, adversarial security, operations, and long-term format stability |
| General-purpose OS | 10/10 | Adds broad hardware, compatibility, UI, performance, and ecosystem obligations |

The ratings are comparative. A competent systems team can make a Rust kernel
boot; that is not the difficult endpoint. The hard endpoint is a trustworthy
machine where every supported authoritative mutation follows the Soverain
process model through crash, concurrency, adversarial input, upgrade, and
partial external failure.

## The conceptual difficulty comes first

### A procedure is not an OS task

An OS task is a schedulable execution context. A Soverain process is a typed
description of purposeful work. The mapping is many-to-many:

- one process run may use many tasks and services;
- one service task may participate in many process runs;
- a human step may pause a run without a runnable task;
- a run may survive reboot and have no active CPU context;
- a task crash may be retried inside the same run or produce a new run; and
- one external effect may outlive every task that requested it.

The kernel must not conflate task IDs with process-run IDs. The scheduler owns
tasks; the procedural runtime owns durable runs; capability checks bind the
two for each operation.

### “Knowledge as process” needs persistent objects

A definition is not a run, and a run is not its result. Artifacts remain
necessary. The system needs stable types for:

```text
Definition       authored, versioned intension
Run              frozen invocation and evolving state
Task             transient execution context
Artifact         revisioned substrate or result
Observation      nondeterministic external input
Decision         deterministic or named judgment output
Effect           attempted change outside the run
Attestation      evidence about an event or result
Snapshot         materialized authoritative state at a boundary
```

If these sorts are collapsed into one universal “process,” Rust may make the
wrong model difficult to change without making it correct.

### The current five fields are not yet executable semantics

The root README gives:

```text
p-goal      -> Doctrine
p-substrate -> Desk
p-criteria  -> Rag
p-method    -> Sprint
p-scope     -> Agent
```

This is a useful sketch, but an OS needs normative answers:

- A Doctrine is a constraint or guide, not necessarily a goal state.
- A Desk is an intensional selector whose membership can change during a run.
- A Rag occurrence is descriptive; Renown v0.9 deliberately does not evaluate
  it or guarantee the truth of a probability modifier.
- A Sprint mixes deterministic spine with nondeterministic tissue, so it is not
  automatically a replayable state machine.
- An Agent is an actor/type in some examples and a capability scope in others;
  authentication and authority must be separate.

Before kernel work, each field needs a type, lifecycle, evaluator, failure
mode, version key, and explanation contract.

### Literal primitive isomorphism is unsafe

The Rust-port analysis already corrects the root README's claim that “Sprints
are doctrines, which are tags, which are desks, which are agents.” These
objects inhabit different universes:

- Desks select subjects;
- capability scopes select allowed action tuples;
- rags are occurrences and query views;
- doctrines constrain traces and carry guidance; and
- Sprints define ordered work or transitions.

They can share a versioned definition protocol and use named projections, but
they do not share every set operation. A procedure-complete OS must preserve
these sorts because a mistaken projection can become an authorization bug.

## Hard technical problems

### 1. Capability model and authority evolution — 10/10

The OS needs unforgeable object capabilities or an equivalently strong model
covering files/artifacts, IPC endpoints, network destinations, secrets,
devices, clocks, randomness, logs, and process control.

It must specify:

- authenticated principal versus process-run identity;
- grant, delegation, attenuation, revocation, and expiration;
- deny precedence;
- authority across restart and upgrade;
- confused-deputy prevention;
- whether provenance can be read without permission to read content;
- who may approve a new definition revision; and
- how a procedure narrows but never self-widens its scope.

Rust can encode capability handles so they are hard to misuse accidentally.
Only OS isolation and correct policy make them unforgeable across hostile code.

### 2. Transaction and effect semantics — 10/10

Local database changes can be transactional. The world cannot. A process may
write storage, send network data, trigger a device, invoke a model, and then
crash. Trust3 needs effect classes:

| Effect class | Required treatment |
|---|---|
| Pure/read-only | Record inputs and result digest |
| Local reversible | Transaction or copy-on-write snapshot |
| Local irreversible | Explicit commit barrier and attestation |
| Remote idempotent | Stable idempotency key and retry policy |
| Remote compensatable | Named compensation process |
| Remote irreversible | Approval and explicit non-rollback disclosure |
| Human/judgment | Versioned prompt/context, actor identity, output schema, no replay claim |

Exactly-once execution across arbitrary external systems is not realistic.
The attainable guarantee is explicit at-most-once/at-least-once policy,
idempotency where supported, and honest effect history.

### 3. Event sourcing, snapshots, and authoritative state — 9/10

If all durable change is a process transition, the system still must choose
what wins after corruption or conflict:

- the append-only event stream;
- the latest signed snapshot;
- a filesystem or device's observed state;
- a remote service's state; or
- a reconstructed materialized view.

Event logs grow forever, may contain secrets, and can record an intended effect
that the device never performed. Snapshots can hide history or preserve a
corrupted state. Repair must itself be a privileged process whose provenance is
understandable even when the ordinary store is damaged.

### 4. External nondeterminism — 9/10

Time, interrupts, device input, scheduler order, networks, randomness, humans,
and model inference are nondeterministic. The system needs a deterministic
envelope rather than a deterministic fantasy:

```text
deterministic admission and validation
  + named, captured observations
  + bounded judgment regions
  + explicit effect semantics
  = explainable run, sometimes replayable
```

Replay levels should be normative:

- **exact:** same deterministic outputs from captured inputs;
- **simulated:** external observations replayed from records;
- **re-evaluated:** live external systems queried again, producing a new run;
- **explanation-only:** history shows what happened but cannot reproduce it.

### 5. Isolation and information flow — 10/10

Sub-file or knowledge-span access is much harder than process memory
isolation. A process can infer denied material through:

- compilation and error behavior;
- timing and resource consumption;
- Git objects and history;
- indexes, caches, temporary files, and search results;
- logs and crash dumps;
- derived artifacts and embeddings;
- other processes with broader authority; and
- network services.

The first defensible scope is whole objects and explicitly projected copies.
Fine-grained write-back requires revision-bound anchors, conflict detection,
and a broker. Confidentiality claims for arbitrary sub-file views should remain
out of scope until adversarial evidence exists.

### 6. Memory-safe hardware abstraction — 9/10

Bare-metal Rust uses `no_std`; the standard library's host services are absent.
Page tables, interrupt frames, context switches, MMIO, DMA, atomics, and device
buffers require unsafe or architecture-specific boundaries. A sound safe API
must ensure that arbitrary safe clients cannot violate its invariants.

Asterinas's framekernel approach is directly relevant: isolate unsafe code in
a small OS framework and require safe Rust for higher services. Its own
documentation notes that formal proof is the gold standard and that soundness
is harder to establish than code size or performance. “Mostly safe Rust” is a
strong engineering posture, not a proof.

### 7. Drivers and hardware — 10/10 for general purpose

Physical hardware creates the largest breadth problem:

- UEFI/boot differences;
- ACPI and power management;
- IOMMUs and DMA isolation;
- NVMe/SATA/USB storage;
- Ethernet, Wi-Fi, and Bluetooth;
- GPUs, displays, audio, cameras, and input;
- suspend, resume, thermals, batteries, and hotplug; and
- vendor quirks and firmware bugs.

Virtual hardware collapses much of this to virtio and a small boot contract.
That is why the appliance/microVM target is a full difficulty level below a
general-purpose OS.

### 8. Filesystem and knowledge-store durability — 9/10

Writ's conceptual Git library is not a block-layer or filesystem design. The OS
needs crash-consistent storage beneath Writ plus semantic identity above it.
Questions include:

- object and path identity across rename, copy, hard link, and snapshot;
- content versus metadata revision;
- large binaries and model weights;
- garbage collection and retention;
- encryption and key recovery;
- event/store atomicity;
- filesystem repair; and
- import/export to conventional systems.

Git cannot safely serve as the live database for every system object without a
separate transaction and recovery design.

### 9. Self-update and circular trust — 9/10

The OS's own kernel, process runtime, policy evaluator, and migration code are
also procedures and artifacts. An update changes the interpreter that decides
what a process means. Trust3 needs:

- immutable boot roots or measured boot;
- signed, reproducible images;
- A/B or equivalent rollback;
- migration preconditions;
- old/new evaluator compatibility;
- policy for who authorizes semantic changes;
- recovery when both new runtime and migrated store fail; and
- an explanation that remains valid under the old trust root.

Without this, procedure completeness stops exactly where the highest authority
begins.

### 10. Resource control and liveness — 8/10

Rust prevents neither deadlock nor exhaustion. A valid process can allocate all
memory, fill the event store, spawn work faster than it is drained, hold a
capability indefinitely, or flood output. Every service and run needs budgets
for CPU, memory, storage, IPC queues, file descriptors, diagnostic size, output,
wall time, and retry count.

The scheduler also faces two different priorities: system liveness and process
goal importance. A high-value knowledge process cannot be allowed to starve the
storage or revocation service that keeps the machine safe.

### 11. Compatibility without semantic escape hatches — 10/10

POSIX and Linux applications assume ambient namespaces, file descriptors,
signals, `fork`, `/proc`, ioctls, and behavior accumulated over decades.
Compatibility layers can reintroduce exactly the authority and side channels
Trust3 removes.

Asterinas demonstrates both feasibility and magnitude: its current
documentation lists more than 240 supported Linux syscalls, while many entries
still have partial flag coverage. A compatibility promise is a long-running
behavioral program, not a one-time syscall table.

The safer first workload boundary is a capability-aware Rust service or WASM
component ABI. Compatibility should run inside a quarantined process with a
translated namespace and an explicit downgrade in assurance.

### 12. Explanation and observability — 8/10

Every denial and effect should map from low-level operation to process run,
policy revision, definition, and source statement. The explanation must avoid
leaking denied content. It must remain useful during partial failure, including
when the main database or UI is unavailable.

This requires stable diagnostic codes, source maps, provenance indexes, safe
redaction, a crash channel, and support tools that do not bypass the capability
model.

## Architecture choice and relative difficulty

This table evaluates architecture only insofar as it changes cost and
difficulty. It is not a final design selection.

| Architecture | Fit for procedure completeness | Main advantage | Main difficulty | Judgment |
|---|---|---|---|---|
| Monolithic Rust kernel | Medium | Fast in-process services; conventional model | Large fault/unsafe blast radius and hard service recovery | Poor first fit |
| Rust framekernel | High | Small unsafe substrate with safe in-address-space services | Sound safe abstractions; logical isolation is not hardware isolation | Strong candidate for VM appliance |
| Rust microkernel | Very high | Capabilities, service isolation, restart, explicit IPC map naturally to runs | IPC design, cross-service transactions, performance, more moving parts | Strongest conceptual fit |
| Library OS / unikernel per run | High for narrow workloads | Whole-instance reset, small device surface, simple deployment | Weak multi-user sharing; duplicated services; persistent coordination | Excellent experimental target |
| Rust services on seL4 | Very high assurance fit | Proven capability kernel and isolation | Kernel is not Rust and project is not wholly clean-sheet | Best control/alternative, not literal request |
| Trust3 personality on Asterinas/Redox | High | Reuses Rust OS substrate | Inherits architecture and maturity constraints; less “new” | Economically attractive compromise |

The process model favors a microkernel or library-OS shape because service
boundaries, capability transfer, and restart become explicit. A framekernel may
offer a better early performance/development tradeoff if safe APIs remain
sound. The correct choice should follow benchmarks and fault-injection results,
not ideology.

## What Rust makes easier

Rust materially helps with:

- typed IDs for definitions, runs, tasks, artifacts, and capabilities;
- enums for closed transition and failure states;
- ownership of IPC messages and device buffers;
- safe concurrency above sound primitives;
- explicit error propagation;
- deterministic cleanup of locks, mappings, and temporary resources;
- parser and deserializer memory safety;
- shared language across kernel and services; and
- compile-time restriction of APIs by capability type.

Existing systems validate parts of this claim. Theseus uses Rust to move OS
resource invariants into the compiler; Hubris designs IPC to fit Rust ownership;
Tock uses Rust types between kernel components and hardware protection between
untrusted processes; Asterinas uses safe APIs above a small framework.

## What Rust does not make easier

Rust does not solve:

- policy meaning and deny precedence;
- identity authentication;
- event-log truthfulness about external effects;
- distributed transactions;
- covert channels;
- liveness, deadlock, and resource exhaustion;
- device specifications and firmware bugs;
- filesystem semantics;
- compatibility;
- model or human judgment quality;
- formal verification; or
- product-market fit.

It can also increase difficulty through borrow/lifetime design, compile times,
limited dynamic plugin ABI, a smaller pool of experienced kernel engineers,
and the risk of encoding unstable semantics too deeply in types.

## Difficulty-reduction sequence

The only credible sequence is to retire conceptual risk before platform risk:

1. Freeze vocabulary and primitive sorts.
2. Specify Definition, Run, Result, Artifact, Observation, Effect, and
   Attestation.
3. Implement the process state machine and event model as a pure Rust library.
4. Run it on Linux with a hostile test harness and real users.
5. Model-check the admission, capability-transfer, failure, and compensation
   state machines where feasible.
6. Build a single-architecture QEMU kernel with serial output and memory/IPC.
7. Port the same conformance fixtures and process runtime unchanged.
8. Add virtio storage/network and crash-consistent snapshots.
9. Add service isolation, restart, updates, and failure injection.
10. Compare end-to-end enforcement and operations against hardened Linux and
    microVM controls.
11. Productize only if the new kernel wins a measured use case.
12. Add physical hardware or broad compatibility one bounded target at a time.

Skipping steps 1–5 means debugging ontology, persistence, and hardware at once.
Skipping step 10 risks maintaining an OS that adds no user-visible assurance.

## Exit criteria for “built”

### Research OS

- boots repeatably in the target VM;
- admits only versioned, valid process bundles;
- enforces per-run capabilities across every implemented service;
- records and explains every supported authoritative mutation;
- recovers a coherent snapshot after power-loss injection;
- distinguishes exact, simulated, and explanation-only replay;
- survives malformed input and service crashes without kernel corruption; and
- makes no unsupported confidentiality or general-purpose claims.

### Production appliance

In addition to the research criteria:

- signed/reproducible image and A/B update;
- authenticated provisioning, approvals, and recovery;
- stable on-disk/IPC formats with tested migrations;
- bounded resource use and denial-of-service behavior;
- tested incident-response and vulnerability-update path;
- adversarial information-flow and confused-deputy tests;
- documented device/workload compatibility matrix;
- remote observability that does not bypass policy; and
- a funded maintenance owner.

### General-purpose OS

In addition to the appliance criteria:

- broad hardware and power-management qualification;
- stable application/ABI compatibility target;
- accessible interactive environment;
- installer, recovery, backup, and migration tooling;
- application distribution and security review ecosystem;
- third-party developer documentation and support; and
- several years of field reliability evidence.

## Difficulty conclusion

The project is feasible as a research VM OS and plausible as a well-funded
appliance. It is exceptionally difficult as a general-purpose platform. The
critical path is not Rust syntax or boot code; it is defining procedure
completeness so that authority, failure, nondeterminism, and persistent state
remain coherent. That work must be completed before kernel interfaces make its
mistakes permanent.

## Evidence

- [Soverain's current process sketch](../../README.md)
- [Renown's interpretation neutrality and invariants](../../renown-spec-0.9.md)
- [Rust-port analysis of the many-sorted model](../codex-analysis/rust-port/README.md)
- [Rust `no_std` environments](https://doc.rust-lang.org/stable/embedded-book/intro/no-std.html)
- [Rust unsafe proof obligations](https://doc.rust-lang.org/stable/reference/unsafe-keyword.html)
- [Asterinas framekernel architecture](https://asterinas.github.io/book/kernel/the-framekernel-architecture.html)
- [Asterinas Linux compatibility surface](https://asterinas.github.io/book/kernel/linux-compatibility/index.html)
- [Theseus state and structure goals](https://www.theseus-os.com/Theseus/book/index.html)
- [Tock protection model](https://book.tockos.org/doc/overview)
- [Hubris IPC and task model](https://hubris.oxide.computer/reference/)
- [seL4 capability model and assurance assumptions](https://sel4.systems/About/FAQ.html)

