# Soverain Rewrite, Draft 1

## Bottom line up front

Soverain should not become another all-in-one course platform. It should become the local, inspectable creator studio that turns an existing body of work into a rights-cleared, citation-bearing educational release. Learn Haven should remain the hosted delivery plane: identity, learning, publishing, community, commerce, moderation, reconciliation, and operator controls.

The initial business is a managed pilot for podcasters and text-first creators with valuable archives. The creator remains merchant of record. The hosted service takes a configurable application fee. The first promise is narrow and legible:

> Give us an RSS feed, an archive, or a set of manuscripts. Receive a creator-reviewed learning program whose every lesson can be traced to the work that authorized it, plus a paid community that requires no technical operation by the creator.

This is an additive Soverain product track. It does not replace or reorder the current M5-M17 roadmap, merge adjacent repositories, treat unfinished Fleet work as production authority, or put Bluesky federation on the critical path.

## 1. Product thesis

The differentiated wedge is transformation with accountable provenance: existing work becomes education only through explicit rights, exact source spans, model/process receipts, and creator approval. Generic AI course generation is easy to imitate. A credible chain from source to educational claim to creator-approved release is not.

The system serves three parties:

- Creators supply a trusted body of work and approve what may be taught in their name.
- Learners buy structured understanding, progress, access, and a community organized around that work.
- Operators keep the service safe and solvent through moderation, payment reconciliation, support, cost accounting, and exception handling.

All three are first-class product surfaces. None is a back-office afterthought.

## 2. Product boundary

### Soverain: local creator and evidence plane

Soverain owns the inspectable transformation process:

- import text, RSS feeds, podcast episodes, and uploaded audio;
- preserve immutable source blobs and origin metadata;
- transcribe locally when practical;
- identify exact UTF-8 source spans for every derived claim;
- assemble outlines, lessons, exercises, assessments, and community prompts;
- disclose model and process egress before it occurs;
- collect creator corrections, exclusions, and approvals;
- emit a signed or digest-addressed release bundle.

Renown supplies the grammatical discipline for exact references, claims, and receipts. Writ supplies source selection, versioning, and authored transformations. Harkness records and evaluates advisory process and model egress. Sprint is the intended home for frozen repeatable workflows once its canonical surface is activated. Memore and Reknown remain later enhancements, not launch dependencies.

### Learn Haven: hosted service plane

Learn Haven owns everything that must work continuously for nontechnical customers:

- tenant and creator identity;
- learner accounts and access;
- course and publication rendering;
- cohort and evergreen learning paths;
- discussion, events, messaging, and moderation;
- purchases, subscriptions, refunds, disputes, and entitlement changes;
- application-fee calculation and creator payout visibility;
- support tooling, audit views, cost accounting, and operational alerts.

The repositories stay separate. Learn Haven consumes a stable Soverain release contract; it does not deep-import internal packages or copy their implementations.

## 3. The release contract

The handoff is a product-local `haven/release@1` bundle. It should be documented and implemented outside protected canonical types until human review explicitly promotes any portion of it.

Every release contains:

- tenant and creator identifiers;
- immutable source records with content digests and origin metadata;
- a versioned rights manifest;
- transcript segments with stable timestamps and speaker labels when available;
- educational units and their exact citations;
- creator decisions: approved, corrected, excluded, or pending;
- model, tool, policy, and workflow receipts;
- publication, pricing, and entitlement intent;
- bundle digest, schema version, and signature or signing intent;
- unresolved warnings that prevent publication.

Import is idempotent. The hosted plane records the bundle digest, validates all referenced blobs and rights, rejects unauthorized or unresolved material, and produces an import receipt.

## 4. Rights and creator approval

Rights are granular grants, not a single checkbox. A source or source set can separately permit:

- storage;
- transcription;
- local analysis;
- model egress;
- quotation;
- derivative educational use;
- publication to specified audiences;
- commercial sale;
- community excerpting.

The default is deny. A transformation cannot acquire rights its sources did not grant. Revocation does not rewrite history, but it must block future publication and trigger an operator-visible remediation path for active products.

Creator review is evidence-bearing. The creator sees the proposed lesson beside its cited source, any uncertain transcription, what the model inferred, and what will be published. Approval applies to a specific digest. Any material change invalidates it.

## 5. Ingestion and transcription

The first release supports:

- Markdown, plain text, HTML, and document exports;
- public or authenticated RSS feeds;
- common podcast enclosures;
- uploaded audio;
- optional existing transcripts.

Audio is normalized with FFmpeg. The reference local pipeline should benchmark faster-whisper with Whisper large-v3 or turbo, WhisperX for alignment and word timestamps, and pyannote Community-1 for diarization. whisper.cpp is the low-friction local fallback, especially on Apple Silicon and constrained hardware. NVIDIA Parakeet TDT 0.6B v3 is a challenger where its language coverage and license fit.

No model wins by reputation. A small golden corpus determines the default using word error rate, timestamp error, diarization error, throughput, memory, hardware support, language coverage, and license constraints. Every transcript retains model version, parameters, source digest, segment timestamps, confidence, and correction history.

## 6. Learning product

The MVP produces one educational format well: a guided program assembled from the creator's existing work.

It includes:

- a short orientation and promised outcome;
- a sequenced set of lessons;
- cited excerpts or timestamped listening assignments;
- practice and reflection prompts;
- lightweight knowledge checks;
- progress state;
- one private discussion space per program;
- creator announcements and scheduled discussion prompts;
- a final creator-approved resource map.

It does not begin as a general LMS, social network, website builder, live-streaming suite, certification authority, or federated protocol host.

## 7. Entitlements

One hosted authorization boundary answers whether a subject may perform an action on a resource in a tenant. Learning, publishing, community, and commerce all call it.

Inputs include subject, tenant, resource, action, purchase or subscription state, cohort membership, role, moderation state, release status, and time. Outputs are allow or deny plus a durable reason code and policy version.

This prevents four incompatible access systems from drifting apart. Harkness may inspect or explain process evidence, but it is not the SaaS tenancy or authorization engine.

## 8. Commerce and accounting

For the managed pilot, the creator is merchant of record. Stripe Connect direct charges place the charge on the connected account while allowing the platform to collect a configurable application fee. The internal contract remains provider-neutral.

The ledger records, at minimum:

- order and line items;
- gross amount, tax, processor fee, platform fee, creator net, refunds, and disputes;
- payment-provider and connected-account identifiers;
- entitlement grant, suspension, restoration, and revocation events;
- currency and settlement status;
- attributable compute, transcription, storage, and support cost.

The operator can reconcile money to access. No purchase is considered complete until both financial and entitlement receipts exist or an explicit exception is open.

## 9. Operations are product

The pilot requires an operator console before broad self-service. It needs:

- import failures and blocked releases;
- rights and approval exceptions;
- transcript correction queues;
- moderation reports and sanctions;
- refunds, disputes, payout, and entitlement mismatches;
- per-creator and per-release cost and margin;
- data export and deletion workflows;
- support timeline and audit receipts.

This is intentionally unglamorous. It is also the difference between a demo and a business.

## 10. Security and trust

Local-first processing is a meaningful deployment option, not a universal guarantee. Harkness scopes are advisory unless backed by a real operating-system sandbox. The product must state which guarantees are grammatical, which are policy checks, which are cryptographic, and which are enforced by the host environment.

The hosted import boundary verifies digests, schemas, rights, approvals, and allowed media types. Secrets never enter release bundles. Personally identifying learner data never returns to creator-side transformation tooling unless a separate, explicit export grants it.

## 11. Delivery plan

### H0 — contracts and golden path

- define `haven/release@1`, rights, provenance, import receipt, entitlement, ledger, and moderation contracts;
- create a tiny golden corpus and benchmark harness;
- prove one text archive and one podcast feed end to end;
- keep all additions outside protected canonical types.

Exit: a creator-approved bundle can be validated and rendered locally with every claim traceable.

### H1 — local creator studio

- feed/file import;
- transcription and correction;
- cited outline and lesson generation;
- model/process disclosure;
- creator review and release sealing.

Exit: a non-developer can complete the flow with assisted onboarding and no manual JSON editing.

### H2 — managed hosted pilot

- tenant provisioning;
- release import;
- learner identity and unified entitlements;
- program rendering, payments, application fees, and basic community;
- operator console and reconciliation.

Exit: five to ten paid creators can operate with manual support and visible unit economics.

### H3 — operational hardening

- moderation workflows;
- refunds, disputes, and tax integrations;
- cost budgets and alerts;
- exports, deletion, backup, and incident procedures;
- Fleet hardening only if its protected manifest is ratified and its current acceptance debt is retired.

Exit: repeated operation does not depend on founder memory.

### H4 — quality and growth

- learner outcome instrumentation;
- creator conversion and archive-quality diagnostics;
- template library for validated educational formats;
- referral, gifting, cohort, and bundle experiments.

Exit: evidence supports a repeatable acquisition and retention loop.

### H5 — interoperability

- portable release exports;
- selectively standardized identities and social graph connections;
- AT Protocol or Bluesky exploration only when it advances a proven distribution or portability need.

## 12. Measures and kill criteria

Track:

- creator time from connection to approved first lesson;
- percentage of generated claims with valid citations;
- creator correction and rejection rates;
- learner activation, lesson completion, and paid retention;
- community participation and moderation burden;
- revenue, application fee, variable compute cost, support cost, refund rate, and contribution margin by creator;
- operator exceptions per release and per 100 learners.

Stop or radically narrow the product if a managed pilot cannot show all of the following within a deliberately bounded trial:

- creators approve useful material without effectively rewriting it;
- learners pay for the structured transformation rather than only the original archive;
- support and AI costs leave credible contribution margin;
- provenance and rights materially improve creator trust or buyer conversion;
- one repeatable creator segment emerges.

## 13. Explicit non-goals

- no repository mega-merge;
- no generic horizontal LMS at launch;
- no claim that AI output is creator-authored before approval;
- no hidden model egress;
- no four-way entitlement logic;
- no cryptocurrency or speculative token layer;
- no Bluesky federation in the initial critical path;
- no promotion of Fleet, Shore, Sprint, or other draft surfaces merely to meet a product deadline;
- no promise of local isolation beyond actual enforcement.

## 14. Decision summary

The product is a hybrid: sovereign creation and approval locally, dependable delivery and operations as a hosted service. It enters through archive transformation, charges through a managed creator-merchant marketplace, and earns defensibility through trusted provenance, workflow evidence, creator corrections, and operating data. Its discipline is subtraction: sell the smallest credible passage from existing work to paid learning, then earn every adjacent feature.
