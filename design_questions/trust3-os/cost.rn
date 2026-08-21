# Cost

## Estimation method

There is no executable Soverain baseline, stable process IR, compatibility
suite, or benchmark corpus in the repository. Cost must therefore be estimated
from work packages and target scope, not from lines of code.

The estimates use:

- **engineer-year** as one experienced full-time technical contributor for one
  year;
- **fully loaded cost of $250k–$350k per engineer-year** in 2026 USD, covering
  salary, benefits, equipment, management, and ordinary company overhead;
- **15–35% nonlabor/program overhead** for hardware labs, CI capacity, audits,
  release infrastructure, legal/licensing work, travel, and specialist
  consulting;
- parallel work with imperfect scaling;
- a small senior systems team, not a team learning both Rust and OS design from
  zero; and
- no formal verification or safety certification unless stated separately.

These are decision ranges, not bids or forecasts. The upper bounds are more
credible than point estimates because semantic churn, device scope, and
compatibility requirements are not yet fixed.

## Total program cost by target

| Target | Core effort | Plausible team | Calendar | Build cost | Ongoing annual core |
|---|---:|---:|---:|---:|---:|
| Hosted Soverain control | 8–20 engineer-years | 5–10 | 1.5–3 years | $3M–$9M | 3–7 engineers |
| Research OS in VM | 15–35 engineer-years | 6–12 | 2–4 years | $5M–$15M | 4–8 engineers |
| Production appliance / microVM OS | 60–150 engineer-years | 12–25 | 4–7 years | $25M–$70M | 8–20 engineers |
| General-purpose desktop/server OS | 300–900+ engineer-years | 30–80 core plus community | 8–15+ years | $120M–$500M+ | 30–100+ engineers |

“Build cost” means reaching the stated target, not funding it forever. Security
response, toolchain updates, new hardware, format migrations, and compatibility
work create a permanent maintenance obligation. A general-purpose OS does not
become cheap after version 1.

The hosted control is included because it is the opportunity-cost baseline and
the semantic prerequisite. Starting with a kernel does not avoid that work; it
adds kernel and platform work before the process model is validated.

## Work-package model

The following table decomposes the engineer-year ranges. Work packages overlap
and are rounded; they are not intended to sum with accounting precision.

| Work package | Research OS | Appliance OS | General OS |
|---|---:|---:|---:|
| Normative process model, IR, diagnostics, conformance | 3–6 | 5–10 | 8–15 |
| Boot, memory, scheduling, IPC, capability substrate | 4–8 | 10–22 | 20–45 |
| Procedure runtime, event log, snapshots, compensation | 3–7 | 8–18 | 15–35 |
| Storage, filesystem, networking, time, randomness | 2–5 | 10–25 | 40–120 |
| Device drivers and platform enablement | 1–3 | 10–30 | 100–300+ |
| User services, CLI/API, update/recovery, observability | 2–5 | 8–20 | 35–100 |
| Application/ABI/toolchain compatibility | 0–2 | 4–15 | 60–200+ |
| Security engineering, fuzzing, failure injection, audits | 2–5 | 10–25 | 40–120 |
| Documentation, developer experience, release engineering | 1–4 | 8–20 | 30–90 |
| **Program range after overlap and contingency** | **15–35** | **60–150** | **300–900+** |

### Why the kernel is not most of the cost

Minimal kernels can be small. seL4 reports roughly 10,000–16,000 source lines
for several verified configurations. Asterinas describes an approximately
10,000-line OS framework underneath much larger safe-Rust services. Those
figures demonstrate that a privileged core can be bounded; they do not make a
complete OS small.

The expensive surface is everything that makes the kernel useful:

- device and bus support;
- filesystem correctness and repair;
- TCP/IP and secure remote management;
- process and service lifecycle;
- installation, update, rollback, and recovery;
- cryptographic identity and key rotation;
- debugging and crash analysis;
- host/application ABI compatibility;
- accessible user interfaces; and
- continuous qualification across hardware and releases.

Redox describes itself as a full OS and has been under active development for
years, yet its current hardware document still lists incomplete ACPI, no Wi-Fi
or Bluetooth, restricted GPU support, no I2C support, and device-dependent USB
support. This is the correct cost warning: hardware support is a continuing
program, not a phase that ends when the kernel boots.

## Scope-specific cost

### Hosted control: $3M–$9M

This is not a new OS. It implements the semantic work that every later target
still needs:

- canonical many-sorted Definition IR;
- process definition/run/result state machines;
- Renown and `.rnd` front ends;
- Writ identity and provenance;
- Harkness capability decisions;
- Memore/Sprint execution boundaries;
- event records and snapshots;
- a Linux broker using available isolation primitives;
- TypeScript/CLI APIs; and
- end-to-end conformance and adversarial tests.

If this program cannot create recurring user value, adding a kernel will not
repair the product thesis.

### Research OS: $5M–$15M

The lower range requires severe constraints:

- x86-64 or AArch64, not both initially;
- QEMU only;
- virtio block, network, console, entropy, and clock;
- no graphics stack;
- no general POSIX or Linux ABI promise;
- static or tightly controlled service set;
- one simple persistent store;
- remote or serial management;
- no formal verification; and
- explicit research-quality security claims.

The deliverable is a convincing experiment: process definitions become
capability-bound runs, services fail and restart, authoritative state recovers,
and every supported mutation has an explanation. It is not a daily-driver OS.

### Production appliance: $25M–$70M

Production adds costs a prototype can defer:

- stable on-disk and IPC formats plus migrations;
- measured boot and signed images;
- dual-image update and rollback;
- remote provisioning and fleet management;
- key lifecycle and recovery;
- hardened virtio/device services;
- production networking and storage behavior;
- resource isolation and denial-of-service controls;
- crash dumps and support tooling;
- reproducible builds and supply-chain controls;
- threat-model-driven penetration testing;
- upgrade compatibility and incident response; and
- a supported workload format, likely Rust services, WASM components, or a
  deliberately small Linux-ABI subset.

The lower bound assumes virtualized deployment. Supporting multiple physical
laptops or workstations can push the program rapidly toward the general-purpose
range.

### General-purpose OS: $120M–$500M+

The range includes broad x86-64/ARM64 platform support, graphics, audio, USB,
power management, Wi-Fi, Bluetooth, printers, accessibility, installers,
recovery, interactive desktop services, developer tools, and a compatibility
strategy. It does not assume native reimplementation of every major
application.

If “entirely Rust” also means that every user application, libc-equivalent,
browser engine, driver, toolchain component, and third-party library must be
Rust, the range is no longer useful: the project becomes an ecosystem rewrite
whose cost is plausibly several times higher and whose endpoint may never match
commodity platforms. The defensible language boundary is the first-party
trusted and normative system, not all code that ever executes.

## Cost multipliers

These factors can move a scope to the next cost band.

| Decision | Typical cost effect | Reason |
|---|---:|---|
| Physical laptop support before VM maturity | 1.5–3× platform effort | ACPI, power, GPU, USB, audio, Wi-Fi, suspend/resume |
| Linux ABI compatibility | +20–100+ engineer-years by breadth | Hundreds of syscalls, flags, `/proc`, signals, ioctls, edge behavior |
| Broad POSIX semantics | +15–60 engineer-years | Fork/exec, signals, permissions, terminals, process edge cases |
| Native desktop | +30–150 engineer-years | compositor, input, fonts, accessibility, clipboard, portals, applications |
| Multi-architecture production | +25–60% core/platform effort | boot, MMU, atomics, interrupts, toolchains, CI hardware |
| Formal verification | potentially 2–5× critical-core effort | proof-friendly design, specifications, theorem engineering, proof maintenance |
| Safety/security certification | +20–100% program cost | evidence, requirements traceability, independent assessment, process controls |
| Strict no-unsafe policy below hardware | Infeasible | bare-metal boundaries require operations safe Rust cannot directly express |
| Ban all non-Rust payloads | 2–4× or unbounded ecosystem effort | forfeits existing apps, libraries, firmware, and tools |
| Dynamic third-party kernel plugins | +major assurance and ABI cost | Rust has no stable native ABI and plugins expand the trusted base |

These are planning sensitivities, not universal multipliers. Exact effects
depend on the chosen architecture and reuse strategy.

## Costs specific to procedure completeness

Trust3 has costs that an ordinary Rust OS does not.

### Canonical identity and versioning

Every process definition, subject, policy, evaluator, registry, input, and
environment needs a durable identity and migration policy. Changing the
meaning of an identifier can corrupt explanations years later. This requires:

- canonical serialization;
- content and semantic digests;
- schema versioning;
- source maps;
- migration tools;
- tombstones and retention policy; and
- compatibility fixtures across every released version.

### Event and snapshot storage

Universal transition records increase write amplification, disk usage, backup
cost, and privacy exposure. The project must implement:

- event compaction without falsifying provenance;
- signed snapshots;
- retention and deletion semantics;
- secret redaction that preserves audit structure;
- corruption detection and repair; and
- export/import that preserves identities.

### Compensation, not just rollback

Many effects are irreversible: an email sent, a network response delivered, a
secret disclosed, a physical device moved, or a human decision influenced.
The runtime needs a vocabulary for effect barriers, idempotence, retries, and
compensating procedures. This is business-process and distributed-systems work
inside the OS program.

### Explainability

An audit trail that nobody can use has low value. Stable explanations need
source attribution from kernel decisions through process fields to authored
definitions. They require storage, UI, redaction, query, and testing work, not
just structured logging.

### Judgment boundaries

Soverain allows natural-language doctrine and Sprint tissue. Production use
requires explicit adapters, model/version records, output schemas, confidence
limits, approval rules, and failure behavior. Model inference may also dominate
runtime infrastructure costs, although model training and inference spend are
outside the OS build estimates.

## Hidden organizational costs

### Scarce expertise

The team needs overlapping expertise in Rust unsafe review, kernels, virtual
memory, filesystems, networking, distributed transactions, capability
security, language design, cryptography, release engineering, and the Soverain
ontology. Hiring general Rust application engineers does not automatically
cover these areas.

### Slower feedback

Kernel debugging, VM/hardware reproduction, image builds, and cross-platform
CI slow the loop relative to a userspace service. This creates a cost even
when the same feature takes the same number of source changes.

### Specification churn becomes platform churn

The current local material still contains open normative questions about the
primitive sorts, process field meanings, Sprint transitions, deny precedence,
Writ identity, and authority. Encoding an unstable ontology into syscall, IPC,
and persistence formats creates expensive migrations and compatibility debt.

### Security maintenance never pauses

Owning the OS means owning the vulnerability response. Compiler changes,
unsafe dependency findings, protocol flaws, cryptography migrations, and
hardware errata require triage and releases even when product features pause.

### Opportunity cost

During a four-year appliance effort, the same team could build and iterate the
hosted Soverain stack, editors, integrations, and user workflows. The economic
case for Trust3 must include the value lost by delaying those feedback loops.

## Cost-reduction strategies

These strategies preserve the question's core while controlling expense:

1. Prove the process model on Linux first; treat the IR and event formats as
   portable assets.
2. Target QEMU and virtio before physical hardware.
3. Use a static or image-declared service graph initially.
4. Keep the privileged kernel minimal and run drivers/services in isolated
   tasks where practical.
5. Use a closed, versioned IPC and predicate IR rather than dynamic native
   plugins.
6. Support WASM or a narrow component ABI for untrusted workloads before a
   broad POSIX/Linux ABI.
7. Make remote management the first UI; defer graphics and desktop services.
8. Reuse audited Rust crates only behind stable internal abstractions and an
   unsafe/dependency inventory.
9. Limit the first production target to one cloud/microVM platform.
10. Fund formal methods selectively for capability and transition models before
    promising whole-kernel verification.

Adopting an existing Rust OS substrate such as Asterinas, Redox, Theseus, Tock,
or Hubris may reduce some work, but each has a different design center and would
make Trust3 a new OS personality/system rather than a wholly clean-sheet OS.
That may be the economically correct compromise, but it changes the strict
“new OS” interpretation and should be named honestly.

## Cost conclusion

The cost is reasonable only for a staged research kernel and potentially for a
virtual-hardware appliance with a valuable, proven workload. A general-purpose
OS is an organization-scale commitment measured in hundreds of engineer-years,
not a larger Rust port. The most avoidable cost would be discovering the
meaning of Soverain's process model while simultaneously freezing kernel and
storage interfaces; that semantic work should be paid once in userspace before
the OS program begins.

## Evidence

- [Asterinas: roughly 10K-line framework and safe-Rust OS services](https://asterinas.github.io/book/ostd/)
- [Asterinas: more than 240 Linux system calls, with partial flag coverage](https://asterinas.github.io/book/kernel/linux-compatibility/index.html)
- [Asterinas: over 100K lines after three years](https://asterinas.github.io/2025/06/04/kernel-memory-safety-mission-accomplished.html)
- [Redox hardware compatibility and current limitations](https://github.com/redox-os/redox/blob/master/HARDWARE.md)
- [Redox full-OS component overview](https://github.com/redox-os/redox)
- [seL4 kernel sizes and proof boundaries](https://sel4.systems/About/FAQ.html)
- [Rust `no_std` kernel constraints](https://doc.rust-lang.org/stable/embedded-book/intro/no-std.html)

