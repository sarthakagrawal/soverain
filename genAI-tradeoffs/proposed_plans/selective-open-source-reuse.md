# Implementation plan: selective open-source reuse

## Objective and boundary

Reuse mature open-source infrastructure through versioned typed adapters while custom-building Rough Harbors’ product semantics and the shared Soverain IR, Harkness, Renown, Writ, and Memore contracts.

Reuse Matrix/Synapse/MAS/SDK cryptography, PostgreSQL, a transactional outbox, Valkey, OpenSearch or Tantivy, parsing/sanitization, a double-entry engine, OpenTelemetry, deployment/testing/supply-chain tooling, and regulated providers behind adapters. Add NATS only after demonstrated need.

Keep authoritative and custom: the gateway and client, paired identity broker, external-Letter quarantine, Harbor/Ocean/Ship/Eight control plane, ledger-entitlement coupling, trust/safety, Soverain IR, and Harkness/Renown/Writ/Memore semantics.

## Phase 0 — Validate feasibility and licensing

**Deliverables**

- Versioned component and license inventory, including deployment modes
- Legal review of copyleft and commercial obligations
- Supported-Matrix-API proof of concept using a separate Rough Harbors gateway without a permanent Synapse fork
- Review for an existing maintained product that already supplies the required semantics
- Reuse-versus-ownership operating-cost and risk assessment
- Source-publication or commercial-terms strategy where required

**Dependencies:** legal review, representative Synapse/MAS environments, supported Matrix APIs.

**Tests:** run normal-operation flows through the gateway; verify no Synapse core changes are required; confirm obligations for every candidate dependency.

**Gate:** proceed only if A1, A2, A3, A7, and A8 remain credible. If supported APIs are insufficient or an existing distribution supplies most semantics, evaluate deep Matrix customization. If licensing, operating cost, or dependency risk is untenable, evaluate vertical ownership of affected services.

## Phase 1 — Establish domain authority and contracts

**Deliverables**

- Versioned Soverain IR and typed Harkness, Renown, Writ, Memore, identity, quarantine, control-plane, ledger, entitlement, and provider contracts
- Authority map separating product truth from infrastructure projections
- Compatibility, migration, and error-handling rules that expose Rough Harbors concepts rather than upstream models

**Required invariants**

- Harkness decides capabilities; Matrix roles are projections.
- Writ is asynchronous; Matrix remains live truth.
- Renown compilation never grants access.
- Memore construction requires explicit action.
- Provider settlement never replaces the authoritative allocation journal.
- ShipScope exclusivity, exactly two authored Memore fields, and steward/participant allocation floors remain independent of infrastructure.

**Tests:** type and contract tests for valid and invalid transitions; property tests for exclusivity, field cardinality, and allocation floors; negative tests proving roles, projections, provider records, queues, caches, and search records cannot grant access or alter authoritative allocations.

**Gate:** every invariant must have one unambiguous authority, versioned representation, and executable positive and negative tests. Stop if infrastructure can bypass one.

## Phase 2 — Build adapters and conformance testing

**Deliverables**

- Typed ports for Matrix, identity, database, outbox/queue, cache, search, parsing, ledger, observability, payments, tax, KYC, push, signing, and hosting
- Version negotiation and compatibility policy
- Shared conformance harness with retry, duplication, reordering, stale projection, partial-failure, version-skew, migration, and rollback fixtures

**Dependencies:** approved inventory and stable Phase 1 contracts.

**Tests:** run identical conformance suites against every implementation; prove upstream records become domain types before entering authoritative logic; replace implementations or use test doubles without modifying domain code.

**Gate:** proceed only if every selected mechanism passes conformance and remains replaceable. Stop if upstream concepts leak into public APIs or domain authority, invalidating A5.

## Phase 3 — Integrate reusable foundations

**Deliverables**

- Gateway integration with Matrix/Synapse/MAS
- PostgreSQL authoritative persistence
- Transactional outbox and idempotent consumers
- Valkey cache, rebuildable OpenSearch/Tantivy projection, parser/sanitizer, OpenTelemetry, and deployment definitions

**Dependencies:** adapter framework, pinned approved versions, authority map.

**Tests:** authentication/federation integration; outbox atomicity, duplication, reordering, retry, and crash recovery; cache-loss/staleness; search rebuild; adversarial parser input; dependency outage/restart; version skew; sensitive-data-safe telemetry.

**Gate:** authoritative state must survive outages, and derived systems must rebuild without changing permissions, memory, provenance, or economics. Do not add NATS until outbox operation demonstrates a concrete reliability or workload need.

## Phase 4 — Implement custom semantics

**Deliverables**

- Gateway and client
- Paired identity broker and external-Letter quarantine
- Harbor/Ocean/Ship/Eight control plane
- Harkness evaluation, Renown compilation, Writ projection, explicit Memore construction
- Trust/safety controls and exact ledger-entitlement coupling

**Dependencies:** Phases 1–3.

**Tests:** conflicting Matrix-role versus Harkness decisions; proof Renown cannot grant access; Writ lag/replay/recovery; prevention of implicit Memore construction; quarantine release; scope boundaries; ledger-entitlement atomicity and reconciliation; all invariant tests under stale data, retries, and outages.

**Gate:** all formal and mathematical invariants must pass end to end.

## Phase 5 — Integrate provider edges

**Deliverables**

- Replaceable adapters for payments, tax, KYC, push, signing, and hosting
- Reconciliation between provider settlement and the authoritative journal
- Provider migration, outage, and incident procedures

**Dependencies:** stable provider contracts, authoritative ledger, approved vendor terms.

**Tests:** provider sandbox conformance; duplicate and reordered webhook handling; settlement mismatch; outage and replacement; negative tests preventing provider state from changing Harkness, Memore, or journal authority.

**Gate:** proceed only while A6 holds and provider behavior remains isolated. Stop if provider-specific semantics enter public contracts or authoritative records.

## Phase 6 — Product API and experience

**Deliverables**

- Stable Rough Harbors APIs hiding Matrix, IAM, billing, queue, and search models
- Coherent client vocabulary for consent, correspondence, governance, recovery, memory, provenance, and economics
- Customer-developer contract documentation

**Dependencies:** stable semantics and adapter versions.

**Tests:** public API contract tests, core user flows, coherent failure/recovery states, and client compatibility across supported upstream upgrades.

**Gate:** users and developers must experience one Rough Harbors model, not an exposed infrastructure patchwork.

## Phase 7 — Operational readiness and rollout

**Deliverables**

- SBOM, license inventory, pinned versions, update cadence, vulnerability process, and compatibility matrix
- Privileged-token isolation, security review, incident procedures
- Upgrade, migration, rollback, backup, recovery, and projection-rebuild runbooks
- Operational ownership and training
- Staged rollout with adapter conformance and upgrade-latency reporting
- Periodic license, status, operating-cost, and replaceability reassessment

**Dependencies:** final dependency set and deployment topology.

**Tests:** SBOM/license checks; vulnerability-response and compromised-credential exercises; dependency canaries; version-skew, migration, and rollback rehearsals; backup restoration; projection rebuild; production-like outage recovery.

**Gate:** production requires ongoing ability to satisfy A4, not one-time artifacts. Expand rollout only while conformance remains complete, upgrades do not widen authority, and reuse remains cheaper and safer than ownership.

## Principal risks

- Copyleft incompatibility: legal review and commercial/vertical alternatives.
- Permanent-fork pressure: early API validation and explicit review of core patches.
- Upstream semantic leakage: typed ports, authority mapping, negative tests.
- Supply-chain or privileged-token compromise: isolation, pinning, SBOM, rapid updates.
- Distributed version skew: compatibility matrices, staged upgrades, rollback.
- Projection becoming authority: rebuildability and continuous authority tests.
- Provider lock-in: replaceable adapters and replacement exercises.
- Operational overload: incremental adoption; reassess A4 and A7.
- Proxy-goal drift: measure upgrade latency and conformance, not reuse percentage or source-line count.

## Explicit non-goals

- Maximizing open-source reuse percentage or minimizing custom lines
- Treating low source volume as proof of security or correctness
- Permanently forking Synapse or copying Element by default
- Rebuilding mature crypto, federation, storage, queue, parser, search, ledger, or observability without a failed-assumption trigger
- Delegating product authority to Matrix roles, Renown, Writ, caches, queues, search, or provider settlement
- Introducing NATS before demonstrated need
- Hiding licensing, vendor, training, security, or incident-response costs
- Executing either fallback architecture unless its associated assumptions fail
