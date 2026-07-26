# Generative-AI tradeoffs

This directory is maintained by the `find-tradeoffs` skill. Use its deterministic CLI for every mutation.

## Directory shape

```text
genAI-tradeoffs/
├── README.md
├── kinds_of_tradeoffs.json
├── tradeoffs.csv
├── analyses/
└── proposed_plans/
```

`kinds_of_tradeoffs.json` defines the allowed vocabulary. `tradeoffs.csv` contains one row per tradeoff and links to a self-contained analysis. Feedback booleans are empty only while pending and then exactly `True` or `False`.

## Tradeoff kinds

| ID | Name | Description |
| --- | --- | --- |
| `build-cost` | Cost to build | Money, time, labor, opportunity cost, and resources required to build the change. |
| `builder-developer-experience` | Builder developer experience | Effects on the user's personal developer experience while building this project. |
| `customer-developer-experience` | Customer developer experience | Effects on customer developers who adopt, integrate, debug, operate, or extend the project. |
| `maintenance-cost` | Cost to maintain | Ongoing money, time, labor, operational burden, migration work, and support cost. |
| `mathematical-formal-guarantees` | Mathematical and formal guarantees | Changes to provable properties, invariants, soundness, completeness, and formal or type-level guarantees. |
| `non-source-code-implementation-cost` | Non-source-code implementation cost | Cost of distributing, operating, governing, training for, or supporting additions other than shared source code. |
| `proxy-goals` | Proxy goals | Changes to identified proxy goals, their measurement, and their alignment with the ultimate goal. |
| `reliability` | Reliability | Changes to availability, fault tolerance, recovery, consistency, failure correctness, and operational predictability. |
| `security` | Security | Changes to threats, attack surface, confidentiality, integrity, authorization, privacy, and abuse resistance. |
| `ultimate-goal` | Ultimate goal | Changes to the project's ultimate goal, including scope shifts and optimization of a different objective. |
| `user-experience` | User experience | Changes to usability, accessibility, comprehension, trust, effort, satisfaction, and user outcomes. |

## Tradeoff catalog

| Identified | Tradeoff | Synopsis | Kinds | Plan |
| --- | --- | --- | --- | --- |
| 2026-07-23T04:24:00Z | [Matrix access boundary and identity topology](analyses/matrix-access-boundary.md) | Standard Matrix tokens authorize a user/device across the Client-Server API rather than a Rough Harbors product audience, so a principal that joins private Ships cannot also be safely exposed to ordinary Matrix clients without exhaustive server modification. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | [plan](proposed_plans/matrix-access-boundary.md) |
| 2026-07-23T04:24:01Z | [Invariant-preserving delivery sequence](analyses/invariant-preserving-delivery-sequence.md) | A thin first release is a sequencing decision, not permission to weaken access, Memore, Ship-scope, privacy, or accounting invariants; unavailable functionality is safer than functionality whose defining rule exists only in the UI. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | [plan](proposed_plans/invariant-preserving-delivery-sequence.md) |
| 2026-07-23T04:24:02Z | [Selective open-source reuse boundary](analyses/selective-open-source-reuse.md) | Mature open-source protocol, cryptography, database, queue, search, parsing, ledger, deployment, and observability components can remove undifferentiated work, but none supplies the product's access, memory, provenance, governance, privacy, or economic invariants. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | [plan](proposed_plans/selective-open-source-reuse.md) |
| 2026-07-26T22:39:30Z | [Memore procedural-memory boundary](analyses/memore-procedural-memory-boundary.md) | Memore's current doctrine model is closest to procedural memory, policy-as-code, and guardrails: it binds advisory guidance and enforceable action constraints to humans, agents, commands, and artifacts. It lacks the capture, retrieval, consolidation, conflict, and forgetting mechanisms expected of general episodic or semantic memory. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | — |
| 2026-07-26T22:41:31Z | [Shared governed-definition protocol versus one universal type](analyses/shared-governed-definition-protocol.md) | A shared subject-law-guide anatomy can reduce learning and lifecycle duplication, but making the five full types interchangeable would erase distinct authorization, selection, annotation, validation, and workflow semantics. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | — |
| 2026-07-26T22:41:32Z | [Typed machine-rule roles](analyses/typed-machine-rule-roles.md) | Calling every machine component a deterministic rule hides whether it authorizes, selects, triggers, validates, observes, or transforms, which can make eligibility look like authority and post-hoc checking look like prevention. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | — |
| 2026-07-26T22:41:33Z | [Deterministic rule contracts and evaluator tiers](analyses/deterministic-rule-contracts.md) | A script can be repeatable in tests yet depend on clocks, networks, locale, races, mutable state, or nontermination, so calling every executable deterministic creates false mathematical and operational confidence. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | — |
| 2026-07-26T22:41:34Z | [Natural-language guidance versus deterministic denotation](analyses/guidance-versus-deterministic-denotation.md) | Natural-language purpose is valuable context, but allowing it to alter authorization, membership, parser, or transition semantics at runtime creates an implicit nondeterministic policy channel. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | — |
| 2026-07-26T22:41:35Z | [Guidance composition, precedence, and trust](analyses/guidance-composition-and-trust.md) | Prompt concatenation is order-sensitive, conflict-prone, provider-dependent, and vulnerable to treating subject content as privileged instruction, so guidance needs its own structured composition and trust model. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | — |
| 2026-07-26T22:41:36Z | [Revision-bound subjects and frozen run manifests](analyses/revision-bound-subjects-and-manifests.md) | Live paths, mutable queries, rewritten policy files, compiler upgrades, and independently changing prompts can make one apparent definition mean different things between authorization and execution. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | — |
| 2026-07-26T22:41:37Z | [Harkness scope guidance and authority boundary](analyses/harkness-scope-guidance-boundary.md) | A security-hardening prompt belongs near a Scope, but permissions depend on principal, operation, canonical resource identity, context, and transitive effects rather than a set of files or executable paths alone. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | — |
| 2026-07-26T22:41:38Z | [Desk guidance versus authoritative membership](analyses/desk-guidance-versus-membership.md) | Model-based semantic filtering can be useful, but allowing it to define a Desk directly makes membership provider-dependent and unsafe when Desks feed indexing, scheduling, or authorization. | `build-cost`, `builder-developer-experience`, `customer-developer-experience`, `maintenance-cost`, `mathematical-formal-guarantees`, `non-source-code-implementation-cost`, `proxy-goals`, `reliability`, `security`, `ultimate-goal`, `user-experience` | — |

Generated deterministically by `find-tradeoffs`.
