# Trust3 OS: evaluation of a Rust, procedure-complete operating system

## Status and question

**Status:** exploratory decision analysis, not a normative Soverain or Renown
specification.

**Evidence date:** 2026-07-19.

**Question evaluated:** what are the value, cost, build difficulty, and impact
of creating a new operating system whose first-party normative implementation
is Rust, whose model of knowledge is Soverain's process model, and whose
authoritative state transitions are 100% procedural?

This folder evaluates only those four questions:

- [Value](value.md)
- [Cost](cost.md)
- [Difficulty](difficulty.md)
- [Impact](impact.md)

The repository contains design documents and type sketches, but no executable
Soverain implementation. Estimates here are therefore planning ranges, not
measurements from an existing codebase. The local basis is the [root Soverain
README](../../README.md), [Renown v0.9](../../renown-spec-0.9.md), and the
[Rust-first Soverain analysis](../codex-analysis/rust-port/README.md).

## Executive answer

The idea has **high research value and potentially high product value as a
narrow, capability-oriented appliance or microVM OS for governed human/AI
work**. It has **poor near-term economic value as a clean-sheet general-purpose
desktop or server OS**. Most of Soverain's product value can be proved first in
a Rust userspace runtime on Linux; only complete mediation, removal of ambient
authority, boot-to-audited-state, and kernel-level recovery require a new OS.

The central conclusion is therefore conditional:

> Build the procedural semantics first on a host OS. Pursue a new Rust OS only
> after measurements show that Linux's trust boundary prevents a valuable use
> case. If that threshold is reached, target a virtual-hardware appliance—not
> a general-purpose Linux replacement—as the first credible Trust3 OS.

Directional planning ranges are:

| Target | What it proves or ships | Core effort | Calendar | 2026 USD | Difficulty | Judgment |
|---|---|---:|---:|---:|---:|---|
| Hosted control: Soverain runtime on Linux | Process semantics and product demand; **not a new OS** | 8–20 engineer-years | 1.5–3 years | $3M–$9M | 6/10 | Required baseline |
| Research OS | Boots in a VM; runs the procedural kernel, store, capability broker, and a few native services | 15–35 engineer-years | 2–4 years | $5M–$15M | 8/10 | Worth doing only as a bounded research program |
| Production appliance / microVM OS | Single architecture, virtio-class devices, remote management, signed updates, constrained workloads | 60–150 engineer-years | 4–7 years | $25M–$70M | 9/10 | Best eventual product target |
| General-purpose OS | Broad hardware, interactive desktop/server use, compatibility and a sustainable ecosystem | 300–900+ engineer-years | 8–15+ years | $120M–$500M+ | 10/10 | Reject as the initial strategy |

The ranges assume fully loaded technical labor of roughly $250k–$350k per
engineer-year plus 15–35% for hardware labs, audits, CI, release engineering,
legal work, and operations. They are estimates, not quotes. “Entirely Rust” is
interpreted below in the only technically useful way; a literal interpretation
would make the target unattainable.

## The object being evaluated

### “New operating system”

For this analysis, a new OS owns at least:

- boot and platform initialization;
- virtual memory and resource accounting;
- scheduling and task lifecycle;
- isolation and inter-process communication;
- capability enforcement;
- storage and network services;
- process supervision, recovery, and update;
- the Soverain definition/process runtime; and
- the authoritative audit and state-transition record.

A shell, daemon, container manager, or Linux distribution that retains Linux
as the enforcement root is not a new OS. It is still the proper control case,
because the incremental value of a new kernel must be measured against it.

### “Entirely in Rust”

Literal 100% Rust is not a coherent hardware claim. Firmware executes before
the OS; CPUs expose instructions through intrinsics or assembly; context
switching, interrupt entry, MMIO, DMA, and some ABI boundaries require unsafe
operations; toolchains and devices contain non-Rust code. Official Rust
documentation explicitly positions `no_std` for kernels while noting that it
lacks normal OS integration, and the Rust Reference makes clear that unsafe
code carries proof obligations the compiler does not discharge.

The meaningful requirement is:

> All first-party normative kernel and system-service semantics are written in
> Rust. Safe Rust is mandatory above a small, named, audited hardware/unsafe
> substrate. Architecture assembly, firmware, and third-party payloads are
> explicitly outside the language-percentage claim.

That definition matches the useful lesson from Rust OS work. Asterinas, for
example, separates a small framework allowed to use unsafe Rust from OS
services required to use safe Rust. Tock combines Rust kernel components with
hardware isolation for untrusted applications. Neither treats the word
“Rust” as a substitute for a trust-boundary specification.

### “100% procedural”

“Procedural OS” is not a standard assurance term. Existing operating systems
already execute processes, so merely renaming tasks as processes creates no
new value. Trust3 is distinctive only if **every authoritative durable change**
is procedure-complete.

A state transition is procedure-complete when it:

1. is requested as an instance of a versioned `ProcessDefinition`;
2. binds typed goal, substrate, criteria, method, and capability scope;
3. freezes the relevant definitions, inputs, identities, and environment;
4. is admitted by deterministic capability and invariant checks;
5. executes under explicit resource and information-flow limits;
6. records decisions, effects, outputs, failures, and provenance as events;
7. commits effects transactionally or records a compensating transition; and
8. produces state that can be explained from a signed snapshot plus the event
   history after it.

This is a **procedure-completeness invariant**, not a claim that all hardware
behavior is deterministic or that artifacts disappear. Interrupts, time,
randomness, network input, DMA, device failure, and human judgment remain
external observations. Files, databases, model weights, and documents remain
substrates and results. The OS records how they entered or changed authoritative
state; it cannot turn the physical world into pure procedure.

### Knowledge as process

The root README's five-field process sketch is the starting intuition:

```text
Process = goal + substrate + criteria + method + scope
```

At OS scale it needs three distinct objects:

```text
ProcessDefinition
  = versioned intent, substrate selector, success criteria,
    method/state machine, and requested capability scope

ProcessRun
  = definition revision + frozen inputs + authenticated principal
    + granted capabilities + resource budget + event stream

ProcessResult
  = outputs + attestations + final state + effect manifest
    + failure/compensation record
```

This distinction is load-bearing. A definition is knowledge about how work is
done. A run is an execution under one frozen world. A result is evidence of
what actually occurred. Conflating them would make replay, authorization, and
provenance unreliable.

Renown remains an annotation calculus, not an evaluator. Its v0.9 specification
states that atoms and numeric modifiers receive caller-supplied interpretation
and that probability is not a truth oracle. Consequently, a rag can identify
or qualify criteria, but it cannot by itself decide success, grant authority,
or launch a process. The trusted process runtime must supply a versioned
evaluator. Natural-language doctrine and Sprint “tissue” remain guidance or
judgment inputs; deterministic rules and explicit approvals control effects.

## The proposed boundary, only as needed for evaluation

This is not a full OS architecture specification. It identifies the minimum
boundary necessary to estimate the four questions:

```text
 authored definitions (.rnd / API)       Renown claims and artifacts
                 |                                  |
                 v                                  v
       versioned many-sorted IR  <---->  revisioned subject graph
                 |
                 v
       check -> build -> plan -> approve
                 |
                 v
  capability kernel / broker / process supervisor
                 |
        +--------+---------+
        |        |         |
      store     IPC     device/network services
        |        |         |
        +--------+---------+
                 |
                 v
      event log + snapshots + attestations
```

The key design invariant from the Rust-port analysis remains intact: parsing,
validation, planning, approval, and application are different transitions.
Editable prose never becomes ambient authority. A procedure can request
effects; only authenticated policy can grant them.

## Consolidated evaluation

### Value

The strongest value is not memory safety by itself. It is the combination of:

- complete mediation of files, processes, network, secrets, devices, and
  agent-visible information;
- one revisioned identity and provenance model across human and machine work;
- replayable or at least explainable process traces;
- fail-closed capabilities without legacy ambient authority;
- transactional application, rollback, and recovery as first-class process
  transitions; and
- a differentiated research platform for governable agentic computing.

The value is highest when the machine runs a narrow, security-sensitive class
of workloads and Trust3 controls the full image. It is much lower for an
ordinary laptop whose value comes from drivers, browsers, creative software,
games, accessibility tools, and compatibility.

### Cost

Kernel code is not the dominant total cost. Drivers, filesystems, networking,
install/update/recovery, debuggability, compatibility, security response, and
continuous hardware qualification are. Redox's current hardware matrix still
documents incomplete ACPI, Wi-Fi, Bluetooth, GPU, I2C, and device support after
years of active work; this is direct evidence that “boots” and “usable general
purpose OS” are separated by a large and persistent cost.

The phrase “only Rust” can multiply cost if it also bans non-Rust applications,
firmware interfaces, or reusable components. The recommended boundary bans
non-Rust first-party authority semantics, not third-party payloads.

### Difficulty

The hardest problem is making the process ontology sound under concurrency,
failure, and external nondeterminism—not writing a scheduler in Rust. The most
difficult questions are:

- What exactly is an atomic process transition?
- Which state is authoritative: event log, snapshot, or external device?
- How are partial external effects compensated?
- How do capabilities evolve without self-grant or confused-deputy bugs?
- How are dynamic Desks and criteria frozen for a run?
- Which judgments may be nondeterministic, and how are their outputs validated?
- How are secrets prevented from leaking through logs, diagnostics, caches, or
  derived artifacts?
- How does the system update its own procedure definitions without circularly
  trusting the new version?

Rust materially reduces memory-corruption and data-race exposure in safe code.
It does not answer these semantic questions.

### Impact

If successful as an appliance, Trust3 OS could make governed agent execution a
property of the machine rather than a convention of an application. That would
be a meaningful security and product advance. It could also make Soverain a
systems research platform rather than only a local knowledge-work stack.

The negative impact is equally structural: a clean-sheet OS can consume the
team for years before validating the five primitives, narrow the contributor
base to systems specialists, delay user feedback, and make broad compatibility
someone else's unsolved problem. A failed general-purpose effort could prevent
the smaller product from ever shipping.

## Decision by target

### Research kernel: conditional yes

Fund a bounded prototype only after the canonical Soverain IR and process
state machine work on Linux. Its purpose is to measure the marginal benefit of
owning scheduling, capabilities, IPC, and storage—not to claim production
security. A good prototype target is one architecture, QEMU/virtio, serial or
minimal remote UI, no POSIX promise, and fewer than ten system services.

### Appliance or microVM OS: strongest eventual yes

This is the most credible product. Virtual hardware bounds driver work;
immutable signed images simplify updates; remote APIs reduce desktop scope;
workloads can be restricted to Rust services, WASM components, or explicitly
brokered binaries. The OS can make each workload a procedure-complete run and
can terminate or roll back the whole instance.

### General-purpose OS: no, unless the organization changes scale

Do not make a desktop/server replacement the initial objective. It requires a
large, long-lived organization, a compatibility strategy, and funding on the
order of a serious independent platform effort. “100% Rust” also conflicts
with the existing application and driver ecosystem unless it means only the
first-party trusted base.

## Required stage gates

These gates are part of the evaluation because they cap downside and test the
assumptions behind the value estimate.

1. **Semantic gate:** the many-sorted IR, process definition/run/result model,
   capability tuple, failure semantics, and stable diagnostics are normative.
2. **Hosted-product gate:** the Linux runtime demonstrates a valuable workflow
   with repeat users and quantified trust-boundary failures that a new kernel
   would prevent.
3. **Replay gate:** deterministic portions replay exactly; nondeterministic
   inputs and external effects are captured or explicitly marked unreplayable.
4. **Containment gate:** adversarial tests show that a denied process cannot
   recover hidden inputs through ordinary filesystem, Git, logs, diagnostics,
   process output, caches, or network paths within the claimed threat model.
5. **Prototype gate:** a QEMU image runs representative end-to-end processes,
   survives injected service failures, updates atomically, and recovers its
   authoritative state.
6. **Marginal-value gate:** measured benefits over hardened Linux containers or
   microVMs justify maintaining a kernel and system services.
7. **Product gate:** a funded team and a five-year maintenance commitment exist
   before production claims or physical-hardware expansion.

Failure at a gate is not evidence that Soverain is unworkable. It is evidence
that its value should remain in the hosted runtime rather than a new OS.

## Final judgment

The proposal is technically coherent only after replacing two absolutes with
auditable invariants:

- “entirely Rust” means one Rust semantic implementation above a minimal,
  inventoried unsafe/hardware substrate; and
- “100% procedural” means every authoritative durable transition is admitted,
  bounded, recorded, and explained as a versioned process run.

Under those definitions, Trust3 OS is a compelling **narrow operating-system
research and appliance direction**. Its value comes from complete mediation
and native provenance, not from rewriting already-solved commodity interfaces.
Its cost and difficulty become defensible only when hardware and application
scope are deliberately small. A general-purpose clean-sheet OS has enormous
possible impact but negative expected value for the Soverain project at its
current pre-implementation stage.

## External evidence used

- [Rust `no_std` environments](https://doc.rust-lang.org/stable/embedded-book/intro/no-std.html)
- [Rust's unsafe proof obligations](https://doc.rust-lang.org/stable/reference/unsafe-keyword.html)
- [Asterinas framekernel architecture](https://asterinas.github.io/book/kernel/the-framekernel-architecture.html)
- [Asterinas kernel status and platform tiers](https://asterinas.github.io/book/kernel/)
- [Asterinas Linux compatibility](https://asterinas.github.io/book/kernel/linux-compatibility/index.html)
- [Redox OS repository overview](https://github.com/redox-os/redox)
- [Redox hardware compatibility](https://github.com/redox-os/redox/blob/master/HARDWARE.md)
- [Theseus OS introduction](https://www.theseus-os.com/Theseus/book/index.html)
- [Tock architecture overview](https://book.tockos.org/doc/overview)
- [Hubris IPC reference](https://hubris.oxide.computer/reference/)
- [seL4 capabilities, scope, and proof boundaries](https://sel4.systems/About/FAQ.html)
- [seL4 Microkit system model](https://docs.sel4.systems/projects/microkit/manual/latest/)

