> **AI-GENERATED — BLUF (2026-07-22): Yes, Rough Harbors can use Matrix as its communications back end, but only if Matrix is kept behind a Rough Harbors authorization gateway and each account has a public Matrix principal plus a separate, non-login-capable Rough Harbors transport principal. Building the whole production web/desktop system end to end—including integration contingency and independent security, privacy, accessibility, financial, and legal readiness—is approximately 220–400 person-months, or about 30,800–56,000 hours of your accountable human work if you are the sole builder, plus 35,000–80,000 aggregate AI-agent execution hours. That is roughly 15–28 full-time years solo or 30–54 calendar months with a coordinated 10–16-person team. If “my time” means your founder/product-owner time while a team performs the engineering, budget about 3,000–5,000 of your hours; the total human labor does not disappear. Treat every estimate as planning-class, approximately ±50%, until the mandatory access-boundary prototype passes.**

# Rough Harbors on Matrix: Open-Source Reuse and End-to-End Build Plan

**Status:** AI-generated architecture and planning analysis; not a normative product specification, legal opinion, security audit, or delivery commitment.

**Evidence date:** 2026-07-22.

This document answers four questions:

1. Can the current Rough Harbors rules be implemented with Matrix underneath?
2. Which existing open-source components can do useful work?
3. Which Rough Harbors and Soverain components still have to be built?
4. What is the estimated human and AI effort for every build component?

The repository currently contains design documents only. It has no product source tree, package manifest, executable implementation, test suite, deployment, or production-ready Harkness, Writ, Renown, Memore, or Sprint package. The estimates therefore begin at architecture stabilization, not at feature completion.

“All open-source tooling” is interpreted as all materially applicable, credible tooling found for every workstream in this architecture—not every package ever published. The inventory is date-stamped because maintenance status, licenses, and protocol support change.

## 1. Feasibility decision

### 1.1 Yes, but Matrix is only the communications substrate

Matrix is a good fit for:

- accounts, devices, rooms, membership, and event history;
- synchronization, replies, edits, reactions, threads, and media references;
- optional Olm/Megolm end-to-end encryption;
- ordinary external Matrix correspondence;
- standard social federation where Rough Harbors entitlements are not involved;
- a durable canonical communication event graph.

Matrix is not the authority for:

- whether a token represents a Rough Harbors client;
- Harbor, Ocean, Ship, Eight, or steward product roles;
- paid entitlements or the 10/20/70 allocation;
- the one-Harbor-per-Ship invariant;
- Harkness capability decisions;
- Writ provenance and crypto-erasure;
- Renown validation and rendering;
- private Ship’s Log/Memore data;
- the Letters request state machine;
- extension consent;
- federated Rough Harbors policy negotiation.

The resulting system is not “just a Matrix client.” It is a product platform whose live communications layer happens to be Matrix.

### 1.2 Why one Matrix identity is not enough

The current Matrix specification allocates `urn:matrix:client:api:*`, which grants full Client–Server API access. The specification describes finer-grained scopes only as possible future work. A normal access token is attached to a user/device, not to the Rough Harbors product audience or to a protected subset of the user’s rooms.

Consequently:

```text
same MXID is a member of a Rough Harbors Ship
        +
ordinary Matrix client can obtain a normal token for that MXID
        =
ordinary client can retrieve that Ship unless every relevant server path is modified
```

Hiding rooms in the official client is not security. A modified client can call sync, messages, relations, media, keys, exports, notifications, and future endpoints directly.

### 1.3 Recommended identity topology

Every Rough Harbors account should present one coherent person/profile while using two linked Matrix principals internally:

| Principal | Example | Can use ordinary Matrix clients? | May join Rough Harbors resources? | Purpose |
|---|---|---:|---:|---|
| Public Matrix principal | `@alice:roughharbors.example` or a verified linked remote MXID | Yes | No | Ordinary Matrix identity and external correspondence |
| Private Rough Harbors transport principal | `@_rh_alice:roughharbors.example` | No | Yes | Harbor Ships, Ocean Ships, Eights, and Rough Harbors direct messages |

The private principal should be in an application-service-exclusive namespace and should have no password, OAuth grant, recovery flow, or normal login route. No private-principal Matrix access token is ever delivered to a user device. The Rough Harbors client authenticates to the Rough Harbors gateway. The gateway acts through the private principal only after a current Harkness decision.

This makes the downloadable app dual-stack rather than a conventional general Matrix client:

- for public/external Matrix correspondence it can use a normal, on-device Matrix session for the public principal;
- for Rough Harbors-only communication it uses the product API, which mediates private-principal sync, offline sends, media, receipts, and encryption-device operations.

If a private-principal Matrix bearer token reaches the downloadable client, the central access guarantee has failed.

```text
                         ordinary Matrix federation
External Matrix user ───────────────────────────────────┐
                                                       v
                                      public Matrix principal
                                                |
                              immutable external-origin projection
                                                |
                                                v
                                  Letters request quarantine
                                                |
Rough Harbors client ── product auth ──> capability gateway
                                                |
                                      Harkness authorization
                                                |
                                                v
                               private RH transport principal
                                                |
                           Harbor Ship | Ocean Ship | Eight
```

The Matrix Application Service API already supplies useful mechanics: exclusive virtual-user namespaces and, as of Matrix v1.17, application-service device creation/deletion and cross-signing accommodations. Those mechanics do not supply Rough Harbors authorization; the gateway and Harkness layer remain mandatory.

### 1.4 Existing Matrix accounts

Matrix OpenID can prove control of an existing remote Matrix ID without granting a third-party service full account access. Rough Harbors can use that proof to link the remote identity to a Rough Harbors account and create its private transport principal.

There are two meanings of “use an existing Matrix account,” and they should not be conflated:

1. **Recommended:** use the existing MXID as a verified public identity/login proof while Rough Harbors creates a private transport principal. This preserves the access boundary.
2. **Not recommended by default:** make Rough Harbors another full device on the remote account and sync its existing rooms. Current standard tokens grant broad account access, which conflicts with the requirement that Rough Harbors expose only the limited Letters path.

If the product requires inbound messages addressed to an arbitrary pre-existing remote MXID to appear inside Rough Harbors, it must either hold a normal device token for that account or rely on a new remote service. That is a separate, privacy-sensitive opt-in bridge and should not be silently included in account linking.

The phrase “strict superset of Matrix” is workable as a product statement: Rough Harbors preserves bounded Matrix interoperability and adds Harbor, Ocean, provenance, membership, memory, and economic semantics. It should not be read as a set-theoretic UI or protocol claim. The Rough Harbors UI deliberately omits a general Matrix inbox, and private Rough Harbors operations use an additional API/principal that ordinary Matrix clients do not possess.

### 1.5 External Matrix communication becomes Letters

Within the Rough Harbors UI:

- every event from a principal not registered in Rough Harbors is projected into **Letters**;
- a new external conversation starts as `requested`, not `accepted`;
- the external origin marker is immutable and visible on every event;
- no attachment, active content, typing indicator, presence, or read receipt is exposed before acceptance;
- the recipient may accept, decline, block, or report;
- the account setting “allow external Matrix requests” is enforced at ingress and defaults according to the normative product decision;
- disabling requests rejects future external invitations/messages at a Rough-Harbors-controlled homeserver boundary where possible, rather than merely hiding them;
- Messages and Letters remain mutually exclusive Correspondence modes, and the client restores the last selected mode;
- ordinary Matrix clients may still show the public principal’s Matrix traffic, but they never receive the private transport principal’s Rough Harbors rooms.

For a linked public account hosted on somebody else’s homeserver, Rough Harbors can suppress external requests in its own UI but cannot prevent that remote homeserver or another ordinary Matrix client from receiving an invitation. The stronger server-side rejection promise applies only to accounts/endpoints Rough Harbors controls.

### 1.6 Harbor federation and the Ocean remain possible

Public principals can participate in ordinary Matrix federation immediately. Private Rough Harbors federation must be a later, negotiated profile:

- participating homeservers recognize the private-principal namespace and Rough Harbors capability proofs;
- remote ordinary tokens still cannot authenticate as private principals;
- every federated Ship creation carries a signed immutable discriminated scope:

```text
ShipScope = Harbor(harbor_id) | Ocean(ocean_id)
```

- there is no `Harbor(a) + Harbor(b)` and no `Harbor(a) + Ocean`;
- cross-Harbor group conversations use `Ocean(ocean_id)`;
- Ocean membership, policy, moderation, and economics are explicit and inherit nothing from a Harbor;
- a server rejects any state transition that adds a second parent or mutates the original scope.

This is compatible with Matrix transport, but it is not ordinary unrestricted Matrix room federation. It requires a Rough Harbors federation capability profile. Every remote homeserver operator that stores private-principal room events becomes part of the trusted computing base and must prove conformance. A malicious remote operator or authorized participant can retain or leak delivered plaintext, so federation begins closed or allowlisted and cannot be described as cryptographic prevention against operators, modified Rough Harbors clients, exports, or screenshots.

## 2. Recommended deployed architecture

| Component | Authority | Important rule |
|---|---|---|
| Rough Harbors client | Presentation, public-principal Matrix session, local encryption, local Sealed search, Renown authoring | Never treated as a trusted authorization boundary; never receives a private-principal Matrix token |
| Product API/gateway | Only public API used for private RH resources | Mints short-lived capabilities and fail-closes on incomplete decisions |
| Identity broker/application service | Public/private principal mapping, virtual users/devices, delegated actions | Mapping is signed, versioned, auditable, and revocable; appservice supertoken is isolated and rotated |
| Synapse | Canonical Matrix rooms/events, sync, E2EE envelopes, media references | Private principals cannot obtain ordinary login tokens |
| Matrix Authentication Service | Local Matrix account/OAuth lifecycle | Product authentication does not itself confer RH capability |
| External ingress service | External room/invite intake and Letter projection | External origin and request state cannot be erased by the client |
| Harbor control plane | Harbor, Ship, Ocean, Eight, roles, policy versions | Matrix state is an enforcement projection, not product truth |
| Entitlement service | Subscription and paid-Ship access state | Has no message-body credential |
| Financial ledger | Receipts, refunds, chargebacks, 10/20/70 allocations, payouts | Append-only double entry with frozen allocation rosters |
| Projection workers | Writ and search projections | Idempotent and asynchronous; outage cannot stop valid messaging |
| Private sync service | Ship’s Log, contact notes, user labels | Server stores ciphertext plus minimal routing metadata |
| Search services | Managed candidate IDs and local Sealed indexes | Every result is reauthorized before content is returned |
| Harkness | Typed authorization decisions and service isolation | The gateway/homeserver adapter, not the UI, enforces decisions |
| Renown | Typed source, compiler, safe render contract | Compiling content never grants access |
| Writ | Encrypted durable provenance | Not the live chat database; plaintext is not committed permanently |
| Memore | Explicit Ship’s Log object | Created only by an explicit create/save action |

### 2.1 Canonical data ownership

| Data | Canonical owner |
|---|---|
| Message, Letter, edit, reply, reaction, thread, receipt | Matrix room/event |
| Harbor/Ocean/Ship/Eight metadata and roles | Rough Harbors control plane |
| Paid entitlement | Entitlement service backed by ledger/provider facts |
| Payment, allocation, payout, refund | Financial ledger |
| Managed search record | Rebuildable search projection |
| Writ record | Rebuildable encrypted provenance projection |
| `position`, `remarks`, saved-message provenance | Private Memore/Ship’s Log store |
| Renown source and compiler identity | Matrix event content plus versioned compiler metadata |

Correspondence, Cabin, contact timelines, Harbor Ship’s Log views, and Ocean views are queries over canonical records. They are not duplicate Matrix rooms.

### 2.2 The gateway changes the normal Matrix E2EE integration

The gateway holds the private-principal Matrix authority while end-user devices must hold the encryption keys. The stock SDK’s usual “client owns its own Matrix token and talks directly to the homeserver” path therefore cannot be reused unchanged. Rough Harbors must build and test:

- gateway-mediated creation and deletion of private-principal Matrix devices;
- a stable mapping from each Rough Harbors device to its cryptographic device;
- cross-signing, verification, backup, recovery, revocation, and lost-device behavior;
- offline encrypted sends and encrypted attachments through the product API;
- key sharing after Harbor/Ship entitlement changes;
- separate public-principal and private-principal encryption contexts;
- fresh Eight rooms/sessions with no historical key carry-over;
- local Sealed search and encrypted private-index/Ship’s Log synchronization;
- telemetry rules that exclude plaintext, recovery secrets, search terms, and capability tokens.

This is substantial custom work even though the cryptographic algorithms and state machines come from `matrix-rust-sdk`/`vodozemac`. A Managed-only invited pilot is defensible if its limitations are explicit. Sealed Ships should not take real users until the mediated-device design receives independent review.

## 3. Open-source tooling that can be reused

### 3.1 Matrix stack

| Tool | License noted by project | Use in Rough Harbors | Decision/caveat |
|---|---|---|---|
| [Matrix Specification](https://spec.matrix.org/latest/) | Open standard | Rooms, events, sync, relations, Spaces, E2EE, federation, application services, OpenID | Reuse protocol; custom namespaced events remain subordinate to RH authorization |
| [Synapse](https://github.com/element-hq/synapse) | AGPL-3.0 or commercial | Production homeserver, workers, media, federation, module callbacks | Recommended server; obtain legal review and avoid a permanent core fork |
| [Matrix Authentication Service](https://github.com/element-hq/matrix-authentication-service) | AGPL-3.0 or commercial | OAuth/account management for local public Matrix principals | Does not provide per-product room scopes |
| [matrix-rust-sdk](https://github.com/matrix-org/matrix-rust-sdk) | Apache-2.0 | Native client core, E2EE, Swift/Kotlin/JS/Node bindings | Project describes it as production-ready; preferred long-term shared native core |
| [matrix-js-sdk](https://github.com/matrix-org/matrix-js-sdk) | Apache-2.0 | Web/desktop Matrix sync and Rust/WASM crypto | Fastest web/Tauri start; guard its single-client crypto-store constraint |
| [vodozemac](https://github.com/matrix-org/vodozemac) | Apache-2.0 | Olm/Megolm implementation used by the Rust stack | Reuse; never write custom Matrix cryptography |
| [Application Service API](https://spec.matrix.org/latest/application-service-api/) | Matrix standard | Exclusive virtual-user namespace, device handling, event delivery | High privilege; useful mechanism, never the sole authorization boundary |
| [matrix-appservice-node](https://github.com/matrix-org/matrix-appservice-node) | Apache-2.0 | Basic Node application-service framework | Suitable if the identity broker is TypeScript |
| [matrix-appservice-bridge](https://github.com/matrix-org/matrix-appservice-bridge) | Apache-2.0 | Queueing and bridge patterns for external ingress | Reuse selected patterns; do not treat bridge state as product truth |
| [Sygnal](https://github.com/element-hq/sygnal) | AGPL-3.0 or commercial | Matrix push gateway | Requires APNs/FCM credentials; mobile networks are not open source |
| [Draupnir](https://github.com/the-draupnir-project/Draupnir) | See project SPDX/REUSE files | Community moderation and policy-list integration | Useful defense layer, not sufficient for RH steward workflow or authorization |
| [Complement](https://github.com/matrix-org/complement) | Apache-2.0 | Black-box Matrix compliance/integration tests | Extend with RH negative-access and federation tests |
| [Element Web](https://github.com/element-hq/element-web), [Element X Android](https://github.com/element-hq/element-x-android), [Element X iOS](https://github.com/element-hq/element-x-ios) | AGPL-3.0 | Reference implementations and UX/SDK examples | Study and contribute upstream; a deep fork creates a large AGPL/merge burden |
| [ESS Helm](https://github.com/element-hq/ess-helm) | AGPL-3.0 | Reference official Matrix-stack deployment | Community edition is described for small/mid-scale non-commercial use; verify fit and license for RH |
| [matrix-docker-ansible-deploy](https://github.com/spantaleev/matrix-docker-ansible-deploy) | AGPL-3.0 | Development/staging deployment reference | Useful breadth; production architecture still needs a deliberately owned bill of materials |

Synapse is the practical default. Alternative homeservers such as Dendrite/Conduwuit can be tested behind the same adapters, but should not be selected until current Matrix conformance, module hooks, E2EE, federation behavior, maintenance, and migration paths pass the Rough Harbors test suite.

Current homeserver alternatives were also evaluated:

| Alternative | Potential use | Why it is not the production default |
|---|---|---|
| [Tuwunel](https://github.com/matrix-construct/tuwunel) | Apache-licensed Rust server for controlled experiments/benchmarks | Less production history; current clustering and Synapse migration limitations; still needs the same RH gateway |
| [Continuwuity](https://github.com/continuwuity/continuwuity) | Lightweight development deployment | Younger continuation ecosystem and lower operational confidence |
| [Dendrite](https://github.com/element-hq/dendrite) | Historical alternative/compatibility testing | Maintenance-mode/beta status and gaps make it unsuitable as this product’s default |
| [conduwuit](https://github.com/girlbossceo/conduwuit) | Historical reference | Archived; do not start a new production dependency |

The gateway boundary should make a later homeserver replacement possible, but “replaceable” is a conformance-test obligation, not an assumption.

### 3.2 Client, data, policy, provenance, and operations

| Capability | Reusable open source | Recommended use | What it does not provide |
|---|---|---|---|
| Web UI | [React](https://github.com/facebook/react), [Vite](https://github.com/vitejs/vite) | Purpose-built RH interface | Product information architecture, accessibility decisions, or security |
| Downloadable desktop app | [Tauri](https://github.com/tauri-apps/tauri) | Package web UI with a narrow Rust/native shell | Mobile apps, code-signing identities, store review, or safe IPC by default |
| Local store | [SQLite](https://sqlite.org/), [SQLCipher](https://github.com/sqlcipher/sqlcipher) | Cached events, local Sealed index, encrypted user state | Cross-device private sync and recovery |
| Primary relational database | [PostgreSQL](https://www.postgresql.org/) | Synapse production database and RH control-plane/ledger stores | Domain invariants unless schemas and transactions encode them |
| Cache/rate limit | [Valkey](https://github.com/valkey-io/valkey) | Synapse workers, short-lived cache, rate limits | Durable product truth |
| Durable event transport | [NATS Server/JetStream](https://github.com/nats-io/nats-server) | Projection queue, outbox delivery, retries | Exactly-once domain effects; consumers must be idempotent |
| Queue alternatives | [RabbitMQ](https://github.com/rabbitmq/rabbitmq-server), [Apache Kafka](https://github.com/apache/kafka) | AMQP routing or very-high-volume replay when measurements justify it | Additional operations and harder privacy/retention; do not deploy multiple queue families casually |
| Durable workflows | [Temporal](https://github.com/temporalio/temporal) | Payout, deletion, recovery, reconciliation, long-running operations | Correct business state machines |
| Object/media storage | [Garage](https://github.com/deuxfleurs-org/garage) or [Ceph](https://github.com/ceph/ceph) through S3-compatible adapters | Media, encrypted Writ objects, backups | Key lifecycle, erasure guarantees, or CDN policy |
| Managed search | [OpenSearch](https://github.com/opensearch-project/OpenSearch) | Server-side Managed candidate index | Query-time authorization and Sealed plaintext |
| Embedded/local search | [Tantivy](https://github.com/quickwit-oss/tantivy) | Client-side Sealed and Ship’s Log index | Key recovery and multi-device result consistency |
| Relationship authorization mechanism | [OpenFGA](https://github.com/openfga/openfga) | Optional actor/Harbor/Ocean/Ship/role tuple store under Harkness | Matrix enforcement, contextual rules, block semantics, product truth, or Harkness explanations |
| Policy engine mechanism | [Open Policy Agent](https://github.com/open-policy-agent/opa) or [Cedar](https://github.com/cedar-policy/cedar) | Optional low-level evaluator under Harkness | Harkness types, grants, provenance, product vocabulary, or isolation |
| Sandboxed computation | [Wasmtime](https://github.com/bytecodealliance/wasmtime) | Possible Renown/extension workers with fuel, memory, time, and explicit host capabilities | Safe host ABI, deterministic inputs, output validation, authority derivation, audit, or revocation |
| Parsing | [tree-sitter](https://github.com/tree-sitter/tree-sitter) | Incremental Renown/host parsing where grammar fit is proven | Renown semantics and conformance |
| Markdown syntax pipeline | [unified](https://github.com/unifiedjs/unified), [remark](https://github.com/remarkjs/remark), [micromark](https://github.com/micromark/micromark) | Markdown AST/compiler building blocks | Renown type checking or safe output by themselves |
| HTML sanitization | [DOMPurify](https://github.com/cure53/DOMPurify) | Final defense for rendered HTML in supported runtimes | Compiler correctness, URL/media policy, or native-view safety |
| Git implementation | [gitoxide](https://github.com/GitoxideLabs/gitoxide) | Rust-native Writ object/provenance operations | Writ envelope schema, key destruction, retention, or privacy |
| File/content encryption | [age](https://github.com/FiloSottile/age), audited RustCrypto crates | Envelope-encryption building blocks | Complete key management, device recovery, or crypto-erasure policy |
| Ledger engine | [Formance Ledger](https://github.com/formancehq/ledger) or [TigerBeetle](https://github.com/tigerbeetle/tigerbeetle) | Formance for programmable double-entry postings; TigerBeetle for lower-level high-integrity accounting | RH chart of accounts, snapshots, rounding, reports, provider reconciliation, tax, KYC, or payouts |
| Metering/billing | [OpenMeter](https://github.com/openmeterio/openmeter), [Lago](https://github.com/getlago/lago) | Optional invoices/usage workflows | The authoritative 10/20/70 double-entry allocation model |
| Payment orchestration | [Hyperswitch](https://github.com/juspay/hyperswitch) | Optional provider abstraction | Acquiring licenses, settlement, tax, or marketplace compliance |
| Telemetry | [OpenTelemetry](https://github.com/open-telemetry), [Prometheus](https://github.com/prometheus/prometheus), [Grafana](https://github.com/grafana/grafana) | Traces, metrics, dashboards, reconciliation/lag alerts | Product audit records or privacy-safe instrumentation decisions |
| Trace backend | [Jaeger](https://github.com/jaegertracing/jaeger) | OpenTelemetry-native trace storage/UI | Content redaction and safe identifiers must occur before export |
| Secrets/service KMS | [OpenBao](https://github.com/openbao/openbao) | Service credentials and Managed-data envelope operations | User E2EE keys, end-user recovery, or least privilege for an appservice supertoken by itself |
| Managed attachment inspection | [ClamAV](https://github.com/Cisco-Talos/clamav), [Magika](https://github.com/google/magika), [Apache Tika](https://github.com/apache/tika) | Malware signatures, file-type identification, and isolated text/metadata extraction | Sealed plaintext, complete malware defense, or safe parsing without sandbox/resource limits |
| Infrastructure | [OpenTofu](https://github.com/opentofu/opentofu), [Kubernetes](https://github.com/kubernetes/kubernetes), [Helm](https://github.com/helm/helm), [Argo CD](https://github.com/argoproj/argo-cd) | Reproducible environments and deployment | A sensible topology; Kubernetes can be deferred for a small pilot |
| Browser/end-to-end tests | [Playwright](https://github.com/microsoft/playwright) | Correspondence, recovery, payments, and client access tests | Matrix federation compliance or formal state-machine coverage |
| Property/fuzz testing | [proptest](https://github.com/proptest-rs/proptest), [cargo-fuzz](https://github.com/rust-fuzz/cargo-fuzz) | Renown algebra/parser, ledger, scope, Harkness, and projection tests | Proof of all system properties |
| Model checking | [TLA+](https://github.com/tlaplus/tlaplus) | Ship creation, entitlement, payout, Eight rotation, and erasure workflows | Executable production code |
| Supply-chain records | [CycloneDX](https://github.com/CycloneDX), [Syft](https://github.com/anchore/syft), [Trivy](https://github.com/aquasecurity/trivy), [Sigstore](https://github.com/sigstore) | SBOM, vulnerability/image scanning, signed releases | Dependency judgment or incident response |

### 3.3 Necessary non-open-source edges

Open source can reduce but not eliminate external infrastructure:

- payment acquiring and card/network settlement;
- marketplace payouts, identity verification, sanctions screening, and tax reporting;
- Apple Push Notification service and Firebase Cloud Messaging;
- Apple/Microsoft code-signing, notarization, and app-store processes;
- domain registration and production hosting;
- independent legal, privacy, accounting, and security review.

Use these through replaceable adapters. Never let a payment processor become the authoritative economic ledger.

Additional evaluated tools that are useful in narrower circumstances:

- [policyserv](https://github.com/matrix-org/policyserv), Draupnir, Mjolnir, or Meowlnir can contribute Matrix policy-list and Managed-room moderation, but none implements the Rough Harbors request, steward, Eight, appeal, or Sealed-evidence workflow.
- [mautrix-go and its bridges](https://github.com/mautrix) and [Hookshot](https://github.com/matrix-org/matrix-hookshot) are later bridge/extension candidates. Every bridge adds an external retention, terms-of-service, moderation, and decryption boundary.
- [PostgreSQL FTS](https://www.postgresql.org/docs/current/textsearch.html) and [SQLite FTS5](https://sqlite.org/fts5.html) are simpler first-stage Managed/local indexes before OpenSearch/Tantivy scale is justified.
- [Keycloak](https://github.com/keycloak/keycloak) can be an upstream enterprise identity provider for MAS, but it does not replace MAS or Harkness.
- [Kill Bill](https://github.com/killbill/killbill) can supply conventional subscription/invoice workflows; it does not supply contribution allocation.

## 4. What must be built

### 4.1 Rough Harbors-specific components

| Component | Required original work |
|---|---|
| Product contracts | Freeze vocabulary, role/state machines, privacy modes, deletion claims, economic fee base, Eight rules, Ocean governance, and federation promises |
| Access-boundary prototype | Prove ordinary-client denial, private virtual-user devices/E2EE, OpenID linking, external request ingress, upgrade behavior, and failure closure |
| Restricted client | Cabin, mutually exclusive Correspondence modes, Harbors, Ocean, Ships, Eights, Requests, Search, Ship’s Log, settings, accessibility, packaging |
| Product gateway | Product authentication, Harkness evaluation, short-lived capability issuance, endpoint-level enforcement, audit, rate limits |
| Identity broker | Public/private principal lifecycle, Matrix OpenID linking, virtual users/devices, recovery, blocking, delegation, signed provenance |
| External Matrix ingress | External-origin classifier, quarantine, request/accept/decline/block/report state machine, attachment suppression, duplicate/rate controls |
| Harbor control plane | Harbor and Ship records, immutable scope, roles, steward/head-steward grants, policy versions, request board, Matrix projection reconciliation |
| Ocean registry | Explicit Ocean membership and Ships with no inherited Harbor roles, billing, policy, Ship’s Log view, or governance |
| Eight workflow | Founder/head-steward assignment, eligibility/block checks, one active Eight per user per Harbor, new room/key edition, unanimous summary export |
| Entitlement service | Subscription/add-on lifecycle, grace/refund/revocation, access reconciliation, privacy-label pre-purchase display |
| Financial ledger | EGR definition, receipts, double-entry journal, 10/20/70 allocation, deterministic rounding, 1% floors, frozen rosters, refunds/chargebacks |
| Payout operations | Provider adapters, KYC/tax state, statements, payout failures, reversals, signed allocation snapshots |
| Projection pipeline | Transactional outbox, idempotent workers, Writ/search projection, lag/rebuild, retention/redaction/erasure propagation |
| Managed search | Candidate indexing and room/Harbor/Ocean/Cabin/ecosystem tiers with authorization on every result |
| Private sync | Ciphertext sync for Memore, saved messages, contact notes, user labels, local indexes, device/recovery keys |
| E2EE lifecycle | Device verification, cross-signing, backup/recovery, private-principal device orchestration, key-withholding and lost-key UX |
| Trust and safety | Blocking, reporting, anti-enumeration, invite abuse, moderation queues, evidence boundaries for Sealed content, reassignment |
| Administration/operations | Role/economic separation, reconciliation dashboards, incident tooling, audit export, restore drills, capacity and upgrade procedures |
| Extension system | Catalog review, typed permissions, Harbor approval, user consent, sandbox/broker, versioning, audit, revocation |
| RH federation profile | Capability discovery, signed entitlements, policy/version negotiation, remote abuse/legal contacts, one-scope enforcement, partition recovery |

### 4.2 Soverain components required by Rough Harbors

The following are not currently implemented in this repository.

| Soverain work | What must exist for Rough Harbors | Formal/security boundary |
|---|---|---|
| Shared identity, revision, source-span, and Definition IR | Versioned, language-neutral domain types; canonical serialization; diagnostics; generated Rust/TypeScript surfaces; conformance corpus; typed adapters between distinct forms | Do not revive the claim that full Harkness, Writ, Renown, Memore, and Sprint objects are literally isomorphic |
| Five-form decidable kernel | The deliberately restricted common `WorkAtom`/rule representation needed for safe interoperability | Arbitrary callbacks, network/model calls, prose authority, principal identity, and sequencing remain outside the kernel |
| Renown | Freeze one normative contract; parser/type checker; source mapping; host profiles; canonical values; compiler to plain text/Markdown/safe HTML; compiler/hash metadata; editor diagnostics; fuzz/property/golden tests | Managed content may be server-validated; Sealed content only on authorized clients; compiling never grants capability |
| Harkness policy core | Authenticated principals, typed resource/action/condition model, deterministic evaluator, versioned decisions/explanations, grants, narrowing, revocation, simulation, audit schema | An ungrounded policy template has no live authority; incomplete decisions fail closed |
| Harkness enforcement/broker | Gateway integration, service credentials, capability minting, extension scopes, resource limits, isolated workers, platform adapters, upgrade tests | Rust/ArkType is not an OS sandbox; privileged tokens and application-service credentials require real isolation |
| Writ core and RH adapter | Stable identities/revisions, Git-safe object operations, encrypted per-event envelopes, manifests, idempotent Matrix projector, per-event keys, verification/rebuild, tombstone/key-destruction workflow | Matrix remains live/canonical; no permanent plaintext history; Writ outage cannot stop messaging |
| Memore core and RH Ship’s Log | Exactly the two authored types from the Soverain proposal: deterministic `position` and free-form `remarks`; explicit create/save APIs; optional immutable source provenance; encrypted local/private sync; Harbor and Cabin views | `MemoreCreated ⇔ explicit_user_action`; no ambient extraction, summaries, inferred beliefs, profiling, or background objects |

General Sprint execution is not required to launch Rough Harbors. It remains part of the broader Soverain roadmap, but Rough Harbors does not currently assign it an authoritative runtime role. A tiny workflow description adapter may be useful for tooling; it must not put the unfinished Sprint state machine on the product’s critical path.

### 4.3 Memore save semantics that still require one normative choice

The current text says that saving a message retains it without interpretation, while every Ship’s Log entry is a Memore object with `position` and `remarks`. One schema must be selected before implementation. The least surprising option is:

```text
SavedMessageMemore {
  position: "This message is guaranteed to have been saved from the cited event."
  remarks: ""
  source: { room_id, event_id, sender, origin_server, saved_at }
}
```

The user can later edit `position` and `remarks`, but the source envelope remains provenance rather than inferred meaning. This proposal is AI-generated and requires product-owner confirmation.

### 4.4 Distributed-state work that no library removes

- Creating a Matrix room and committing its control-plane record is a saga, not one atomic transaction. Use idempotency keys, lock down orphan rooms, retry safely, and reconcile both directions.
- Custom Matrix room state is mutable. The control plane is authoritative for the immutable Harbor-or-Ocean scope and rejects contradictory projections.
- Removing a role anchor does not automatically remove every paid-Ship entitlement. Expiry/revocation needs an active, race-safe reconciliation worker.
- Search results, queued work, media, history, notifications, and Writ projections can all be stale. Reauthorize at use time and propagate redaction/retention.
- Ocean requires an explicit governing authority, moderation owner, retention controller, abuse path, and financial policy before it can host paid or federated Ships.
- The application-service credential is effectively a supertoken. Isolate it with mature operating-system/container controls now; unfinished Harkness cannot retroactively make it least-privileged.

## 5. Component-by-component effort estimate

### 5.1 Estimation basis

- One person-month means roughly 140 focused engineering/product hours.
- “Your time” means accountable human effort. If you personally perform all roles, the person-month total is your time.
- “AI hours” are aggregate agent execution for research, code, tests, review, migrations, and documentation. They are not calendar hours and can overlap.
- The base includes responsive web plus a downloadable Tauri desktop client.
- Native iOS/Android clients are an optional additive row.
- It assumes senior implementation, substantial AI assistance, reuse of mature infrastructure, licensed providers for regulated money movement, and no voice/video.
- It includes production hardening, accessibility, documentation, security work, and operations—not merely code generation.
- It assumes the written scope does not expand materially.

| # | Component | Reuse baseline | Your/human effort | AI execution | Delivery |
|---:|---|---|---:|---:|---|
| 1 | Product contracts, threat model, state machines, launch policy | Existing specs, TLA+ | 3–5 pm | 500–1,000 h | First |
| 2 | Matrix identity/access feasibility spike | Synapse, MAS, AppService API, Matrix SDKs, Complement | 3–5 pm | 600–1,400 h | First; stop/go gate |
| 3 | Shared Soverain IR, identities, adapters, conformance corpus | Serde/schema/property-test tooling | 4–7 pm | 700–1,600 h | Foundation |
| 4 | Renown parser, checker, compiler, renderer, tooling | tree-sitter/unified/DOMPurify where suitable | 6–11 pm | 1,000–2,400 h | Foundation/pilot |
| 5 | Harkness policy core | Optional Cedar/OPA mechanism | 6–10 pm | 900–2,200 h | Foundation |
| 6 | Harkness enforcement broker and RH integration | OS isolation, gateway adapters | 7–12 pm | 1,000–2,500 h | Before protected pilot |
| 7 | Writ core, encrypted envelopes, RH projector, erasure | gitoxide, age/RustCrypto, object storage | 6–10 pm | 900–2,200 h | Before provenance claims |
| 8 | Memore core and Ship’s Log/private schema | Shared IR, SQLite/SQLCipher | 5–9 pm | 700–1,800 h | Before Ship’s Log |
| 9 | Synapse/MAS/PostgreSQL deployment and upgrade path | Synapse, MAS, PostgreSQL, Valkey | 2–4 pm | 300–700 h | Pilot |
| 10 | Paired-principal identity broker and account linking | AppService API, OpenID | 6–10 pm | 800–2,000 h | Pilot |
| 11 | Product gateway and capability enforcement | Harkness, Synapse module hooks | 7–12 pm | 1,000–2,400 h | Pilot |
| 12 | Client shell, Cabin, navigation, design system, accessibility, desktop packaging | React, Tauri, Matrix SDK | 9–16 pm | 1,400–3,400 h | Pilot through production |
| 13 | Correspondence, Messages/Letters, contacts, request flow, external ingress | Matrix events/relations, appservice libraries | 6–10 pm | 900–2,200 h | Pilot |
| 14 | Matrix E2EE, device verification, backup/recovery, Sealed UX | matrix-rust-sdk/matrix-js-sdk/vodozemac | 7–12 pm | 1,000–2,600 h | Pilot/production |
| 15 | Harbor/Ship control plane, roles, steward authority, reconciliation | PostgreSQL, outbox | 7–12 pm | 1,000–2,400 h | Pilot |
| 16 | Ocean registry, membership, views, invariant enforcement | Same control-plane foundation | 3–5 pm | 400–1,000 h | After Harbor pilot |
| 17 | Eight assignment, rotation, new-room/key editions, export consent | Matrix rooms/E2EE | 3–5 pm | 400–1,000 h | After Harbor pilot |
| 18 | Entitlements, subscriptions, grace/refund/revocation | Provider webhooks, PostgreSQL | 4–7 pm | 500–1,300 h | Before paid access |
| 19 | Double-entry ledger and exact 10/20/70 allocation | PostgreSQL, Formance Ledger, or TigerBeetle | 7–12 pm | 1,000–2,500 h | Before paid access |
| 20 | Payout/KYC/tax/provider reconciliation and statements | Licensed provider APIs, optional Hyperswitch | 5–9 pm | 700–1,700 h | Before automated payouts |
| 21 | Projection pipeline, Managed search, reauthorization, rebuild | NATS/Temporal, OpenSearch | 6–10 pm | 900–2,200 h | Production |
| 22 | Encrypted private sync and local Sealed/Ship’s Log search | SQLCipher, Tantivy, envelope crypto | 5–9 pm | 700–1,800 h | Production |
| 23 | Media and push delivery | Synapse media, object store, Sygnal | 2–4 pm | 300–700 h | Production |
| 24 | Trust/safety, blocking, reporting, external abuse, Sealed limitations | Draupnir/policy lists where useful | 5–9 pm | 700–1,700 h | Pilot through production |
| 25 | Admin, audit, observability, restore/incident/reconciliation operations | OpenTelemetry, Prometheus, Grafana | 5–9 pm | 700–1,700 h | Production |
| 26 | Security, privacy, formal/property/fuzz/integration testing | Complement, Playwright, proptest, cargo-fuzz, TLA+ | 11–19 pm | 1,600–3,800 h | Continuous |
| 27 | Release engineering, documentation, accessibility, support readiness | Tauri signing, SBOM/scanning tools | 4–7 pm | 500–1,200 h | Production |
| 28 | Extension catalog, consent, isolation, audit, revocation | Harkness broker, WASM/process isolation if selected | 6–10 pm | 900–2,200 h | Later |
| 29 | Paid-Harbor federation profile, proofs, policy negotiation, partition/abuse handling | Matrix federation transport | 7–13 pm | 1,100–2,700 h | Last |
|  | **Engineering work-package subtotal: web + desktop** |  | **157–273 pm = 21,980–38,220 h** | **23,100–56,300 h** |  |
| 30 | Independent security, privacy, and cryptographic review plus remediation | External reviewers; threat models and evidence from the work above | 10–20 pm | 2,000–5,000 h | Required before broad release |
| 31 | Legal, financial, policy, and operational launch readiness | Licensed payment/KYC/tax providers and independent counsel/accounting | 8–18 pm | 1,000–2,500 h | Required before paid release |
| 32 | Scale, disaster recovery, accessibility, localization, and production qualification | Existing observability/deployment/test stack | 15–28 pm | 3,000–6,000 h | Required before broad release |
| 33 | Cross-program integration, migrations, upstream compatibility, and planning contingency | All selected components | 30–61 pm | 6,000–10,500 h | Continuous |
|  | **Whole end-to-end production total: web + desktop** |  | **220–400 pm = 30,800–56,000 h** | **35,100–80,300 h** | **30–54 months with 10–16 people** |
| 34 | Optional native iOS and Android clients | matrix-rust-sdk bindings, native UI stacks | +10–18 pm | +1,400–3,400 h | Additive |
|  | **Whole production total with native mobile** |  | **230–418 pm = 32,200–58,520 h** | **36,500–83,700 h** | **Add roughly 6–12 calendar months unless staffed in parallel** |

### 5.2 Useful intermediate targets

| Target | Included outcome | Human effort | AI execution | Calendar |
|---|---|---:|---:|---:|
| Feasibility proof | Paired principals, ordinary-client denial, private device/E2EE proof, one external Letter request, upgrade test | 3–5 pm | 600–1,400 h | 4–8 weeks with 3–5 people |
| Product demonstrator | One Managed Harbor, restricted client, gateway, Correspondence, external Letters, manual roles/Eights, local Renown | 12–22 pm | 1,500–4,000 h | 4–7 months with 4–6 people |
| Production first release | Web/desktop, one or more Harbors, Managed/Sealed, subscriptions, Ocean, Eights, Ship’s Log, Writ, search, safety/operations; no extensions or paid-Harbor federation | 85–145 pm | 10,000–25,000 h | 12–20 months with 7–10 people |
| Complete engineering work packages | Exact payouts, extensions, paid-Harbor federation, internal hardening | 157–273 pm | 23,100–56,300 h | 24–40 months with 9–14 people |
| Whole production program | Engineering plus independent review/remediation, legal/financial readiness, accessibility/DR/scale qualification, integration and contingency | 220–400 pm | 35,100–80,300 h | 30–54 months with 10–16 people |

## 6. Mandatory sequence and stop/go gates

### Gate 0 — four-to-eight-week Matrix boundary proof

Do not build the broader product until the prototype demonstrates:

1. a public principal can log in through an ordinary Matrix client;
2. that client cannot discover, sync, join, read, send to, export, fetch media from, or receive keys/notifications for private-principal rooms;
3. the Rough Harbors client can operate the private principal through the gateway;
4. private-principal E2EE devices, cross-signing, recovery, and rotation work;
5. a linked external MXID can be proven through Matrix OpenID;
6. an external invite/message becomes a labeled, unaccepted Letter request;
7. appservice/gateway failure is closed and auditable;
8. a Synapse/MAS upgrade does not silently widen access.

If this fails, the two serious alternatives are:

- maintain an invasive, exhaustively tested Synapse authorization fork; or
- replace Matrix as the private Rough Harbors transport while retaining Matrix only at the external correspondence boundary.

Weakening the ordinary-client exclusion rule should not be the accidental fallback.

### Gate 1 — freeze executable contracts

- choose one normative Renown version;
- define the shared Soverain IR and named adapters;
- define Harkness principal/resource/action/condition tuples;
- define the exact two Memore authored fields and saved-message constructor;
- formalize `ShipScope = Harbor(id) | Ocean(id)`;
- define Managed/Sealed behavior;
- define payment fee base, rounding, floors, roster timing, refunds, and chargebacks;
- make all state machines executable tests before the UI depends on them.

### Gate 2 — invariant-preserving Harbor pilot

Launch only an invited, non-federated, tightly operated pilot with:

- restricted client and gateway;
- one Harbor and immutable-scope Ships;
- Correspondence with Messages or Letters, never both at once;
- external Letter quarantine;
- human steward and Eight assignment;
- explicit privacy labels;
- no claim of a feature that has only UI enforcement.

### Gate 3 — durable knowledge and paid access

Add Writ, private Memore, search, subscriptions, ledger, reconciliation, refund, and deletion workflows. Real money is not enabled until balanced transaction, replay, payout-failure, and chargeback tests pass.

### Gate 4 — Ocean, extensions, and Rough Harbors federation

Ocean ships precede cross-server Harbor economics. Extensions require the complete catalog/Harbor/user consent chain. Paid-Harbor federation is last because it combines access, economics, abuse, retention, legal jurisdiction, and distributed failure.

## 7. Principal risks and estimate multipliers

| Risk | Consequence | Estimate effect |
|---|---|---|
| Appservice private-principal E2EE is operationally unworkable | New identity/transport architecture | Add 20–40 pm or abandon Matrix for private RH transport |
| Same-MXID requirement is interpreted literally | Requires a Synapse security fork across the Client–Server surface | Add 20–40 pm plus permanent upgrade/audit burden |
| Soverain concepts remain unfrozen | Repeated parser, schema, policy, storage, and client rewrites | Add 30–70 pm |
| Saved-message Memore semantics remain ambiguous | Incompatible data and migration | Add rework; blocks stable Ship’s Log |
| Native mobile is launch-critical | Two additional release/security/accessibility programs | Add 10–18 pm |
| Full automated payouts launch in many jurisdictions | Legal, tax, KYC, consumer, marketplace, and operations expansion | Add 8–20 pm plus external professional cost |
| Sealed server-side moderation is promised | Technically contradictory without client reporting/key disclosure | Requires product change, not just more time |
| General public federation launches early | Access and abuse boundary expands before proof | High schedule and security risk |
| Deep Element/Synapse fork | Continuous upstream merge and AGPL/commercial-license work | Add 15–35% maintenance |
| Founder decisions are delayed | AI and engineering queues stop or build the wrong contract | Calendar grows even if coding hours do not |

## 8. Formal invariants worth making executable

```text
ordinary_matrix_token ⟹̸ rough_harbors_capability

RoughHarborsRoomMember(principal)
  ⇒ principal ∈ PrivateRoughHarborsNamespace

ShipScope
  = Harbor(harbor_id)
  ⊕ Ocean(ocean_id)

MemoreCreated
  ⇔ ExplicitShipLogCreate
   ∨ ExplicitSaveMessage

CorrespondenceMode
  = Letters
  ⊕ Messages

ExternalMatrixEvent
  ⇒ Letter(external = true, accepted = false initially)

StewardPrivilege(account, harbor, period)
  ⇒ StewardAllocation(account, period)
     ≥ 0.01 × StewardshipPool(period)

Σ allocations(transaction)
  = eligible_gross_receipts(transaction)

WritUnavailable
  ⟹̸ ValidMatrixSendUnavailable

View(event, user)
  ⇒ AuthorizeNow(event, user)
```

Property tests and model checking can strengthen confidence in these statements. They do not prove the entire distributed system correct; operating-system, database, provider, upgrade, recovery, and human-process assumptions remain.

## 9. What the estimates do and do not mean

The estimates are probabilistic ranges, not a promise. They are especially uncertain because:

- no implementation exists to measure;
- several Soverain contracts conflict or remain draft;
- identity and E2EE feasibility is not yet demonstrated;
- product-owner decisions are open;
- payment and federation obligations vary by jurisdiction;
- AI effectiveness varies sharply between scaffolding and security-critical integration.

AI can materially accelerate bounded implementation, test generation, migrations, documentation, and review. It does not replace accountable decisions, threat modeling, key ceremonies, incident response, accessibility testing, moderation, tax/legal work, or production ownership.

## 10. Recommendation

Proceed with Matrix, but adopt the following boundary now:

> Matrix owns live communications. Rough Harbors owns identity linking, authorization, product state, private knowledge, provenance, and economics. Ordinary Matrix clients authenticate only as public principals; all Harbor, Ocean, and Eight communication uses non-login-capable private transport principals behind a Harkness-enforcing gateway.

Then spend the first 4–8 weeks attempting to disprove that architecture. If it survives the negative-access, E2EE, recovery, external-ingress, and upgrade tests, Matrix remains the best available open-source foundation. If it fails, replace the private transport or accept the cost of a homeserver fork before investing in the rest of the product.

## 11. Primary sources

### Matrix and implementation sources

- [Matrix Client–Server API, current specification](https://spec.matrix.org/latest/client-server-api/)
- [Matrix Application Service API](https://spec.matrix.org/latest/application-service-api/)
- [Matrix Server–Server OpenID API](https://spec.matrix.org/latest/server-server-api/#openid)
- [Synapse repository and licensing](https://github.com/element-hq/synapse)
- [Synapse module documentation](https://element-hq.github.io/synapse/latest/modules/index.html)
- [Synapse worker architecture](https://element-hq.github.io/synapse/latest/workers.html)
- [Matrix Authentication Service](https://github.com/element-hq/matrix-authentication-service)
- [matrix-rust-sdk](https://github.com/matrix-org/matrix-rust-sdk)
- [matrix-js-sdk](https://github.com/matrix-org/matrix-js-sdk)
- [Matrix Complement compliance suite](https://github.com/matrix-org/complement)

### Human-expert sources informing the architecture and estimates

- David L. Parnas, [“On the Criteria To Be Used in Decomposing Systems into Modules”](https://doi.org/10.1145/361598.361623); credential evidence: [McMaster University](https://www.eng.mcmaster.ca/cas/faculty/prof-david-parnas/).
- Magne Jørgensen, [“The Use of Precision of Software Development Effort Estimates to Communicate Uncertainty”](https://web-backend.simula.no/sites/default/files/publications/files/qualityweek-overprecision-aug5.pdf); credential evidence: [Simula Metropolitan](https://www.simulamet.no/people/magnej).
- Benjamin C. Pierce et al., [“Programming Language Foundations,” Software Foundations, Volume 2](https://softwarefoundations.cis.upenn.edu/plf-current/index.html); credential evidence: [University of Pennsylvania](https://www.cis.upenn.edu/~bcpierce/).
- Donald A. Norman and Pieter Jan Stappers, [“DesignX: Complex Sociotechnical Systems”](https://www.sciencedirect.com/science/article/pii/S240587261530037X); credential evidence: [UC San Diego Jacobs School of Engineering](https://jacobsschool.ucsd.edu/people/profile/donald-norman).
