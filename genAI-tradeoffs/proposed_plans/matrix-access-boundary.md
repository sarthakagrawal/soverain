# Implementation plan: Matrix access boundary

## Authorized recommendation

Use Matrix as an internal communications substrate behind a Harkness-enforcing gateway. Map each Rough Harbors account to:

- one public Matrix principal; and
- one separate, non-login-capable private Rough Harbors transport principal.

Only the private principal may join private Rough Harbors rooms. Its bearer token must never reach a user device.

## Phase 0 — Define the boundary

### Deliverables

- A versioned authorization contract defining:
  - disjoint `PublicMatrixPrincipal` and `RoughHarborsTransportPrincipal` types;
  - private-room membership only for the private type;
  - `ShipScope = Harbor(id) | Ocean(id)`;
  - `ordinary_matrix_token` does not imply `rough_harbors_capability`;
  - external events become `LetterRequest(external=true, accepted=false)`.
- A trust-boundary document covering the gateway, application service, Matrix server, user devices, and federated operators.
- A denial-test inventory for sync, history, state, search, media, keys, push, account data, writes, and future endpoints.
- Explicit exclusions for malicious operators and content already delivered to authorized recipients.

### Dependencies and Gate G0

Existing Harkness rules must be expressible as executable server-side authorization. Proceed only when all invariants are testable. Stop if enforcement depends on UI, branding, navigation, or client cooperation.

## Phase 1 — Four-to-eight-week feasibility spike

### Deliverables

- A reproducible prototype demonstrating:
  - exclusive virtual-user provisioning;
  - a private principal that cannot perform ordinary login;
  - mediated-device E2EE without exposing the private token;
  - Matrix OpenID identity linking without remote-inbox access;
  - ordinary-client denial across all inventoried paths;
  - recovery, offline sends, media, queue reconciliation, and upgrade behavior;
  - isolated, rotatable gateway/application-service credentials;
  - closed federation and a prospective operator conformance boundary.
- A pass/fail evidence report for assumptions A3, A4, A6, and A7.
- A revised production effort range without false-precision estimates.

### Gate G1 — Architecture selection

- Continue with paired principals only if the spike supports A3, A4, A6, and A7.
- Use a purpose-built private transport if E2EE, OpenID linking, privileged-service isolation, or federation containment fails.
- Consider one principal only if paired identity is unusable and an exhaustive homeserver reference monitor can cover every current and future access path. Server hooks or UI filtering alone are insufficient.

## Phase 2 — Identity model and stable API

### Deliverables

- Mechanically validated public/private principal and Ship-scope representations.
- A linked mapping from one visible account to its technical principals.
- Signed, versioned, auditable, revocable identity mappings and delegated actions.
- Provisioning, suspension, recovery, relinking, and revocation state machines.
- A stable Rough Harbors API with Matrix-specific identities, tokens, and protocol changes isolated behind adapters.
- Provenance rendering that presents one coherent person without hiding action origins.

### Gate G2

Proceed only when contract tests prove principal non-substitutability, private-room non-membership for public principals, effective revocation, and independent Rough Harbors authorization for every private operation.

## Phase 3 — Gateway and private transport

### Deliverables

- The Harkness gateway as the sole product entry point for private operations.
- Application-service-backed private-principal provisioning.
- Private-room membership enforcement.
- Credential isolation, rotation, revocation, and auditing.
- Queued, idempotent processing and reconciliation for accepted traffic.
- Fail-closed behavior for unavailable identity, authorization, key, gateway, or Matrix dependencies.
- Translation of external traffic into unaccepted Letter requests.

### Gate G3

Proceed only if bypass testing cannot reach private operations, privileged credentials are isolated and rotatable, replay cannot evade current authorization, and failures never expose private data.

## Phase 4 — E2EE, recovery, offline operation, and media

### Deliverables

- Mediated E2EE covering provisioning, device changes, recovery, key rotation, and revocation.
- Recovery that preserves one visible account while accurately distinguishing public identity from private authority.
- Explicit accepted, pending, failed, and reconciled offline-send states.
- Gateway-enforced private-media access.
- Audit records for recovery, relinking, delegation, and key changes.

### Gate G4

Require successful encrypted messaging, device-loss recovery, offline delivery, media access, revocation, and token-containment tests. Any private-token exposure or irreducible E2EE lifecycle failure returns the decision to G1.

## Phase 5 — Federation and operational readiness

### Deliverables

- Private federation disabled by default.
- A versioned operator conformance profile covering principal separation, token handling, storage, credential isolation, incident response, upgrades, and denial tests.
- Allowlist admission, revalidation, and revocation procedures.
- User and developer documentation explaining linked identity, recovery, origin labels, external Letters, and public versus private authority.
- Operator training, incident procedures, security review, license review, and credential-rotation rehearsals.

### Gate G5

Do not replicate private rooms to another operator until it passes the same conformance and negative-access suite. Remove operators that fail, expire, or materially change.

## Phase 6 — Controlled rollout

### Deliverables

- Initial deployment with federation closed.
- Limited enrollment followed by staged expansion.
- Continuous auditing of mappings, revocations, delegated actions, credentials, and private-room membership.
- Release-blocking compatibility tests for Matrix server, SDK, adapter, gateway, and endpoint changes.
- A rollback path that retains audit history and fails private operations closed.

### Final gate

Release or upgrade only while these guarantees remain executable:

1. Public and private principals are disjoint.
2. Ordinary Matrix credentials grant no Rough Harbors capability.
3. No private-principal token reaches a user device.
4. Private-room federation is limited to conforming allowlisted operators.

## Required tests

- Principal disjointness, membership, Ship-scope, and authorization property tests.
- Ordinary-client denial tests for sync, history, state, search, media, keys, push, account data, writes, and new endpoints.
- External-event conversion to unaccepted Letter requests.
- Mapping/delegation signing, versioning, audit, revocation, replay, and provenance tests.
- Client traffic, storage, logs, crash paths, and recovery inspection for token leakage.
- E2EE provisioning, device change/loss, recovery, rotation, revocation, offline delivery, and media tests.
- Gateway, Matrix, queue, identity, and key failure injection proving closed failure and correct reconciliation.
- Full denial-suite reruns after upgrades.
- Federation denial, admission, revalidation, and revocation tests.

## Principal risks

- **Supertoken compromise:** isolate, rotate, audit, and rehearse revocation.
- **Gateway outage:** fail closed; queue and reconcile accepted work.
- **E2EE complexity:** resolve in the spike, including recovery and offline behavior.
- **Identity confusion:** preserve one visible account with honest public/private explanations.
- **Recovery bypass:** apply signed, audited, revocable mapping rules.
- **Upgrade bypass:** make negative-access tests release-blocking.
- **Federated exposure:** keep federation closed or allowlisted; treat admitted operators as trusted infrastructure.
- **Privacy overclaim:** exclude authorized recipients, screenshots, modified clients, malicious operators, and already-delivered content.
- **Maintenance growth:** contain Matrix churn behind adapters and a stable Rough Harbors API.

## Explicit non-goals

- Exhaustively modifying Matrix endpoints to support one public/private principal.
- Treating UI hiding or client behavior as authorization.
- Giving private-principal credentials to user devices.
- Forking Matrix under the recommended topology.
- Opening federation before conformance proof.
- Accessing a linked remote Matrix inbox.
- Preventing authorized recipients or operators from retaining delivered content.
- Optimizing for one technical principal over enforceable isolation.
- Executing an alternative unless its stop/go condition is triggered.
- Setting production dates before spike evidence exists.
