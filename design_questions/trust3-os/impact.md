# Impact

## Impact summary

The proposal's impact is asymmetric:

- a successful appliance could materially change how autonomous human/AI work
  is governed, making authority and provenance OS properties;
- a successful research kernel could influence process, capability, and
  event-sourced OS design even without becoming a mass-market product;
- an unsuccessful bounded prototype would still create reusable Soverain IR,
  conformance, failure-model, and security assets; but
- an unsuccessful general-purpose OS effort could consume the project before
  its core knowledge-work model reaches users.

The expected positive impact is therefore greatest under a staged appliance
strategy and lowest under an immediate desktop/server replacement strategy.

## Impact on Soverain itself

### Conceptual impact: strongly positive

An OS forces the five primitives to acquire operational meaning:

- Harkness becomes capabilities and admission decisions rather than path-glob
  policy alone.
- Writ becomes durable artifact identity, revision, and provenance rather than
  only a Git-backed library view.
- Renown remains typed descriptive structure and can point into process inputs
  without becoming executable authority.
- Memore separates deterministic constraints from human/model guidance.
- Sprint becomes a durable state machine with explicit judgment and effect
  boundaries.

That pressure is healthy. It exposes vague claims such as literal primitive
isomorphism and requires typed adapters instead. Even a decision not to build
the OS would improve the hosted design if these distinctions are retained.

### Roadmap impact: strongly negative at first

The root project is pre-implementation. Starting a kernel now would add boot,
memory, IPC, drivers, storage, networking, update, and recovery before the
Soverain semantics have user evidence. Near-term consequences would include:

- later delivery of Renown, Writ, Harkness, Memore, and Sprint;
- fewer product experiments and less user feedback;
- a contributor funnel biased toward systems programmers;
- longer build/test loops;
- greater security and release obligations; and
- harder changes to the process model once serialized into kernel protocols.

The OS should therefore be downstream of the Rust semantic kernel, not a new
upstream dependency of every primitive.

### Brand impact: high upside, high credibility risk

“An operating system for governable knowledge and AI work” is a clear,
differentiated story. It can attract researchers, systems engineers, funders,
and high-assurance users.

The same story creates risk if the project uses absolute language:

- “100% Rust” ignores unsafe/hardware/firmware boundaries;
- “100% procedural” can sound as though all reality is deterministic;
- “secure” can imply properties not proved across drivers, applications, and
  policy; and
- “operating system” can create expectations of commodity compatibility.

Credible wording should name the exact invariant: all first-party normative
semantics are Rust above an inventoried unsafe substrate, and all authoritative
durable transitions are procedure-complete.

## Security and privacy impact

### Positive impact

1. **Least authority by construction.** Process runs receive explicit
   capabilities instead of inheriting an ambient machine namespace.
2. **Uniform mediation.** Files, IPC, network, secrets, clocks, randomness, and
   devices can share one policy and audit path.
3. **Smaller memory-safety TCB.** Safe Rust can contain most services above a
   narrow unsafe/platform layer, following lessons from current Rust OS work.
4. **Revision-frozen decisions.** Authority can be tied to exact definitions,
   registry versions, inputs, and evaluators.
5. **Transactional local effects.** Copy-on-write state and process boundaries
   can improve rollback and crash recovery.
6. **Explicit judgment.** Human or model decisions can be named as
   nondeterministic inputs rather than disguised as deterministic rules.
7. **Local-first enforcement.** Sensitive knowledge need not leave the machine
   merely to obtain governance or provenance.

### Negative or ambiguous impact

1. **New attack surface.** A new kernel, IPC stack, filesystem, network stack,
   package/update system, and policy engine create new vulnerabilities.
2. **False assurance.** Memory safety may be mistaken for policy correctness or
   confidentiality.
3. **Audit concentration.** A universal event history becomes a high-value map
   of user behavior, relationships, secrets, and failures.
4. **Metadata leakage.** Provenance can reveal identities and sensitive process
   structure even when content is encrypted.
5. **Irreversible effects.** No OS can retract information already sent to a
   person, model provider, device, or remote service.
6. **Unsafe and hardware assumptions.** DMA, firmware, side channels, and
   unsound abstractions remain below safe Rust.
7. **Recovery authority.** Emergency repair and account/key recovery can become
   universal bypasses if not modeled carefully.
8. **Centralized policy mistakes.** One incorrect rule can consistently deny or
   expose information across every process.

seL4 provides an instructive ceiling: even a formally verified capability
kernel explicitly states that a system is not automatically secure and lists
hardware, DMA, boot, assembly, and configuration assumptions. Trust3 would
start with substantially less assurance and should make narrower claims.

## Impact on AI-agent governance

### Potentially transformative impact

Most agent products enforce policy at the application or container layer.
Trust3 could bind an agent invocation to:

- an authenticated identity;
- one process definition and revision;
- a frozen, explicit substrate;
- declared criteria and evaluators;
- an attenuated capability set;
- CPU/memory/time/output budgets;
- a versioned model and tool surface;
- approval requirements;
- a complete effect manifest; and
- a durable result and provenance graph.

That would make the question “what should the machine do?” enforceable at the
machine boundary for supported workloads. Agents could be restarted or entire
microVM runs discarded without losing the authoritative process record.

### Limits on the impact

- Model outputs remain fallible and potentially adversarial.
- Prompt injection can influence judgment inside granted authority.
- Criteria written as rags or prose do not validate themselves.
- Network services and users outside Trust3 do not participate in its
  transaction model.
- Side channels and derived-data leakage remain.
- Too much ceremony can cause users to overgrant broad capabilities just to
  complete work.
- Compatibility sandboxes may reintroduce ambient authority.

The OS can make authority explicit and effects observable. It cannot make an
agent wise, truthful, or aligned.

## Impact on users

### Benefits

- A comprehensible history of how important artifacts changed.
- Stronger separation between projects, identities, and agents.
- Recoverable workspaces and explicit effect approvals.
- Local operation with less dependence on a hosted governance service.
- Reusable procedures that work for humans and agents.
- Better answers to “why was this allowed or denied?”
- Portable process definitions and results if formats remain open.

### Burdens

- New concepts: definitions, runs, scopes, snapshots, approvals, and
  attestations.
- More friction for spontaneous or exploratory actions.
- Potential incompatibility with existing tools and hardware.
- Event retention, key management, and recovery decisions.
- A temptation to treat all creative work as a measurable procedure.
- Risk that employers or institutions use provenance for surveillance rather
  than user control.

The last two burdens matter. “Knowledge as process” can empower users by making
automation governable, but it can also overformalize work or make every action
legible to an authority. User-owned keys, local-first storage, selective
disclosure, redaction, and explicit retention must be part of any positive
impact claim.

## Impact on developers and ecosystem

### Positive

- A typed Rust kernel/service environment for experimenting with capabilities,
  event-sourced state, and durable workflows.
- One semantic IR usable from `.rnd`, TypeScript, Rust, CLI, and system image
  tooling.
- Clear service boundaries and failure injection can improve reliability.
- Open formats could create an ecosystem of process definitions, evaluators,
  and auditable components.
- Research outputs may be reusable even if Trust3 never becomes a daily driver.

### Negative

- Higher barrier to contribution than the current TypeScript-facing vision.
- No stable Rust ABI for arbitrary native plugins.
- Kernel and security review slow extension.
- Existing Unix applications need containment and translation.
- Versioning the ontology and process formats creates long-term migration work.
- A small project cannot match the hardware and application diversity of
  incumbent platforms.

The extension model should favor data-defined procedures and isolated component
ABIs over in-kernel plugins. This protects the semantic center and allows
non-Rust payloads to run without entering the trusted base.

## Economic and organizational impact

### Positive

- A high-assurance appliance can support enterprise, regulated, defense,
  research, or sovereign-computing markets with higher willingness to pay.
- Owning the system boundary creates a stronger technical moat than an
  application-layer workflow tool.
- A narrow VM image can be distributed reproducibly and managed remotely.
- Open-source research may attract grants and aligned institutional partners.

### Negative

- Long pre-revenue period and high capital needs.
- Permanent incident-response and update obligations.
- Need for scarce senior systems and security talent.
- Hardware/vendor relationships if physical devices are supported.
- Support burden across lost keys, corrupt stores, failed updates, and
  compatibility expectations.
- Risk that platform ambition overwhelms the smaller product with actual users.

The organization required for a general-purpose OS is qualitatively different
from the organization required for five Rust libraries and daemons. It needs
release trains, security response, hardware labs, compatibility governance,
documentation, developer relations, and long-lived support policy.

## Research impact

The research impact could be high even if product adoption stays narrow.
Trust3 can test several falsifiable questions:

1. Can a durable knowledge process serve as an OS authority principal without
   conflating it with a task?
2. Can a whole-machine event model remain useful without becoming too large,
   invasive, or slow?
3. Can deterministic rules and human/model judgment coexist in one process
   state machine without overstating replay?
4. Can process-level explanations trace from authored definitions to kernel
   effects without leaking denied data?
5. Does procedure-native recovery improve reliability over service-specific
   logs and transactions?
6. Does a capability-aware component ABI provide enough compatibility for
   useful agent workloads?
7. Can Renown's descriptive structure feed processes without becoming a policy
   injection channel?

These questions are distinct from the existing contribution of a Rust kernel.
Redox targets a complete general-purpose microkernel OS; Theseus studies OS
structure and state spill; Tock and Hubris target embedded isolation and
robustness; Asterinas targets a safe Linux-compatible kernel. Trust3's research
claim would be procedure-complete knowledge work and authority.

## Failure impact

### Bounded prototype failure

If staged correctly, failure can still leave:

- a clarified process ontology;
- versioned IR and conformance fixtures;
- a hardened hosted runtime;
- capability and failure state models;
- event/snapshot formats;
- adversarial security tests; and
- measured evidence that a new kernel adds insufficient value.

These are reusable assets. The experiment is reversible.

### Appliance failure

Risks include:

- stranded users with long-lived knowledge stores;
- unpatched devices or VM images;
- difficult export from process-native formats;
- reputation damage from security overclaims;
- a team optimized for platform work rather than product learning; and
- several years of foregone hosted-product iteration.

Open formats, export tools, signed migration paths, and an explicit end-of-life
policy reduce this harm.

### General-purpose failure

The largest risk is existential to the project. The OS can remain perpetually
“almost usable” while consuming the resources needed to prove Soverain's core
model. Users receive neither a mature platform nor the smaller cross-platform
tool they could have used earlier.

## Scenario impact matrix

| Scenario | Technical impact | User impact | Strategic impact | Downside | Expected judgment |
|---|---|---|---|---|---|
| Hosted model succeeds; OS not needed | High for Soverain | High and immediate | Healthy cross-platform product | Enforcement ceiling remains | Good outcome |
| Research OS disproves marginal value | High learning | Little direct | Prevents larger waste | $5M–$15M and delay | Acceptable if bounded |
| Research OS validates appliance | Very high | Early specialist value | Opens defensible platform path | Requires next funding stage | Best pathway |
| Appliance succeeds | Very high | High for constrained users | Strong differentiation and assurance | Narrow market/compatibility | Highest expected OS impact |
| General OS eventually succeeds | Transformative | Potentially very high | New computing platform | Enormous time/capital | Very high upside, low planning attractiveness |
| General OS stalls | Medium research | Low | Damages focus and credibility | Potentially existential | Worst pathway |

## Impact over time

### 0–2 years

If the staged recommendation is followed, impact should come from semantics:
the canonical IR, hosted runtime, process manifests, capability model, event
history, and Linux-hosted product. A small VM kernel can begin after the
semantic gate. User-visible OS value is minimal.

If kernel work begins immediately, visible Soverain progress likely slows and
the main impact is recruiting and research positioning.

### 3–5 years

A research image may become credible; a funded team could move toward a
virtual-hardware appliance. The decisive evidence is comparative: containment,
recovery, overhead, usability, and explanation quality versus hardened Linux
or microVM baselines.

### 5–10 years

A successful appliance can become a durable platform for governed local agents,
research workflows, or high-assurance services. Physical hardware support or a
broader compatibility layer becomes possible but should be justified per
market. A general-purpose OS would still be in ecosystem-building mode.

### Beyond 10 years

The highest upside is a new computing model in which durable work is organized
around explicit, inspectable procedures instead of applications with ambient
authority. The highest downside is long-term format and platform stewardship:
knowledge may outlive the organization that created the OS.

## Measures that would demonstrate impact

Impact should be evaluated with evidence rather than narrative.

### Security and control

- number and severity of host-bypass paths eliminated;
- successful/failed adversarial information-flow tests;
- percentage of first-party code in safe Rust and size of unsafe TCB;
- capability overgrant rate per representative process;
- unauthorized-effect rate under fuzzing and fault injection; and
- mean time to revoke, recover, and patch.

### Reliability

- successful recovery after injected crash/power loss;
- percentage of effects classified by retry/compensation semantics;
- exact and simulated replay rates;
- snapshot restore time and corruption detection rate;
- update/rollback success rate; and
- service fault-containment rate.

### User value

- repeated weekly use of defined processes;
- time to understand an allow/deny or failed run;
- percentage of users who can author a safe process without expert help;
- approval fatigue and overgrant behavior;
- successful export to ordinary open formats; and
- retention for appliance workflows versus hosted Soverain.

### Economics

- engineering cost per supported device/workload;
- maintenance cost per release;
- support incidents per deployed image;
- willingness to pay for assurance unavailable on the hosted baseline; and
- measured opportunity cost to core Soverain delivery.

## Impact conclusion

Trust3 OS could have substantial positive impact if it becomes a narrow,
capability-native environment for governed agentic and knowledge work. Its
most important contribution would be making authority, provenance, recovery,
and explanation indivisible from system state transitions. The same ambition
has substantial negative impact if pursued before the process model and user
need are proven. The staged appliance path concentrates the upside, preserves
reusable work when assumptions fail, and prevents general-purpose platform
scope from consuming Soverain.

## Evidence

- [Root Soverain motivation and five primitives](../../README.md)
- [Renown v0.9 limits on interpretation, probability, and authority](../../renown-spec-0.9.md)
- [Rust-port security and migration analysis](../codex-analysis/rust-port/README.md)
- [Redox general-purpose Rust OS scope](https://github.com/redox-os/redox)
- [Theseus research goals](https://www.theseus-os.com/Theseus/book/index.html)
- [Tock architecture and protection](https://book.tockos.org/doc/overview)
- [Hubris task/IPC model](https://hubris.oxide.computer/reference/)
- [Asterinas architecture and current maturity](https://asterinas.github.io/book/kernel/)
- [seL4 capability/security boundaries](https://sel4.systems/About/FAQ.html)

