# Rough Harbors — AI Product and System Design

> **AI-DESIGNED DOCUMENT**  
> **Status:** Opinionated product and architecture proposal  
> **Source analyzed:** [`README.md`](./README.md)  
> **Prepared:** 2026-07-22  
> **Purpose:** Turn the original concept memo into a coherent, buildable, privacy-honest product specification. This document does not replace or edit the source proposal.

## Executive decision

Rough Harbors should be a purpose-built social and knowledge product on top of Matrix, not a permanent fork of the Matrix protocol.

The best first version is:

- a downloadable Rough Harbors client that implements Matrix transport but exposes only Rough Harbors usage;
- a standards-compatible Matrix homeserver used for identity, rooms, membership, message transport, synchronization, relations, and optional end-to-end encryption;
- a Rough Harbors capability gateway and control plane for product-only access, Harbor and Ocean scope, roles, billing entitlements, Ship creation, Eight assignment, and policy;
- Harkness as the policy compiler and least-privilege boundary for Rough Harbors services;
- Renown as the canonical authoring format, compiled into Markdown and safe HTML;
- Writ as an asynchronous, encrypted provenance projection, never the live message database;
- Memore as the type system for user-created Ship's Log entries, never an ambient extraction or profiling system; and
- virtual Cabin and Ship's Log views that query canonical events without copying conversations into new rooms.

This choice preserves Matrix identity and transport compatibility while concentrating custom behavior in components Rough Harbors actually needs. Existing Matrix accounts can onboard through the Rough Harbors client, and a Rough Harbors account can also be used as an ordinary Matrix account. That identity portability does not make Rough Harbors itself accessible from a general Matrix client: Harbor resources require a Rough Harbors capability and are exposed only through the Rough Harbors client boundary. A homeserver module or non-bypassable gateway is therefore required for hard server-side policy enforcement, but that is materially different from inventing a new Matrix dialect.

The product's distinctive promise is:

> A paid, privacy-explicit community where conversation can become durable, attributable knowledge without turning people into targets for discovery, surveillance, or involuntary profiling.

## 1. What the source proposal is trying to create

The source combines seven product ideas:

1. **A private communications home.** Every user gets one Correspondence section that switches between messages and letters and carries contact-oriented navigation across all of their communities.
2. **Paid subject communities.** A Harbor is a member-and-patron community containing rooms, called Ships, with configurable access and paid participation.
3. **Small-group continuity.** Each person gets one rotating small cohort—their Eight—inside each Harbor.
4. **Opt-in personal memory.** Ship's Logs use Memore objects for positions and remarks that users explicitly write or create by saving messages.
5. **Deliberately constrained discovery and extensibility.** People are findable through shared context or an exact handle, and external extensions require approval.
6. **Asymmetric Matrix interoperability.** Matrix identities can enter through Rough Harbors, and outside Matrix accounts can request correspondence, but ordinary Matrix clients cannot enter Rough Harbors or turn its UI into a general Matrix inbox.
7. **Federated communities without multi-Harbor rooms.** Harbor Ships remain anchored to exactly one Harbor, while cross-Harbor group conversations live separately in the Ocean.

Those ideas fit together, but the source memo does not yet separate user-interface concepts from storage objects or define the authorization model. The design below makes those boundaries explicit while treating the source's opt-in Memore rule as an invariant.

## 2. Analysis of the original proposal

### 2.1 What is unusually strong

The original has several ideas worth preserving intact:

- **The Cabin is a better organizing principle than a room list.** People often want “everything from this person” or “all my letters” rather than “open room 47.” Correspondence can provide person-, medium-, and context-oriented navigation above Matrix without changing Matrix itself.
- **The Eight creates a human-scale center.** Large communities are useful for reach and terrible at guaranteeing belonging. One small, periodically reconsidered cohort gives every participant a stable conversational home, with membership assigned by the Harbor rather than an opaque recommender.
- **The Ship's Log joins reflection to conversation.** Personal notes and searches scoped to one community are more valuable together than as separate tools.
- **The member/patron distinction recognizes two forms of participation.** A Harbor can distinguish the people responsible for its subject matter from those who support and join it without treating patrons as anonymous spectators.
- **No global people browser is a principled default.** Contextual discoverability reduces unsolicited contact and prevents the platform from becoming a popularity search engine.
- **Paid Ships share revenue with participating members and Harbor stewards.** The source attempts to encode reciprocity and stewardship into the product rather than leaving either to creator discretion.
- **Soverain's primitives have plausible, separate jobs.** Harkness controls capability, Writ records provenance, Renown gives content explicit semantic structure, and Memore types the Ship's Log entries users choose to create.

### 2.2 Ambiguities and contradictions that must be resolved

| Source concept | Problem | Resolution in this design |
|---|---|---|
| “Space” means both a Matrix-like container and a product community. | Matrix already uses **Space** as a technical room type. The source also uses spaces for Cabin sections. | **Harbor** is the product community and maps to one Matrix Space. Cabin sections are views, not Spaces. |
| Cabin communication could be split into separate medium and contact sections. | Making these literal rooms duplicates events, creates sync conflicts, and contradicts the single-section interaction model. | Cabin has one **Correspondence** section. It displays either Messages or Letters, never both at once, remembers the last view, and contains contact-oriented navigation. |
| Message versus Letter needs an explicit contract. | Length alone is not a durable distinction, and separate protocols would fragment conversation. | A **Message** is conversational; a **Letter** is subject-bearing and thread-rooted. Both are Matrix message events, and **Letters** is the product label. |
| A contact page shows conversations across rooms. | It could accidentally expose other participants' messages or content the viewer can no longer access. | It shows only content the viewer is authorized to see, defaults to the two people's authored exchanges, and expands surrounding context on demand. |
| Every Harbor has one Writ library for “all messages.” | Direct communications can cross Harbors; global Cabin queries cross libraries; Git is not a high-frequency message store. | Every event has one canonical scope. Writ receives asynchronous encrypted projections. Cabin queries federate without copying records. |
| “reknown” is the backend format. | The repository's primitive is named **Renown**. Also, serving raw Markdown is not sufficient for safe display. | Use **Renown** consistently. Store Renown source, compile to Markdown, then sanitize rendered HTML; retain a plain-text fallback. |
| Memore tracks “all the ideas individuals are expressing.” | This contradicts the Memore type system and would turn ordinary communication into involuntary memory. | Memore is confined to the Ship's Log. It stores only objects a user explicitly creates: a `position` representing a Spectacle guarantee and free-form `remarks` about it, optionally sourced by a message the user saved. |
| `8+` and “Eight” are both used. | Capacity, eligibility, assignment authority, rotation, and history rules are unstated. | **Eight** is the concept; `8+` can remain the UI mark. It targets eight active people, allows 6–10 during transition, and creates a new private Ship for every cohort edition. The Rough Harbors founder assigns membership initially; the Harbor's head steward owns that authority later. |
| Users can be in only one Eight. | “One” is ambiguous globally versus per Harbor. | A person may have at most one active Eight **per Harbor**. |
| Any member can create Ships; patrons may or may not have rooms. | Creation, ownership, discoverability, and join permission are conflated. | Separate `may_create`, directory visibility, join policy, and price. Patrons submit structured requests unless Harbor policy grants creation. |
| Discoverable Ships can allow “all patrons and no other members.” | Matrix power levels do not express product roles by themselves. | Maintain hidden Member and Patron anchor rooms and use restricted join rules, plus the Harbor policy service for exceptions. |
| Everyone pays, and paid Ships share revenue. | “Participation,” stewardship allocation, the revenue base, fees, refunds, rounding, and payout periods are undefined. | Split Eligible Gross Receipts into 10% for Rough Harbors, 20% for the Harbor stewardship team, and 70% for participating members. Every steward account receives at least 1% of the stewardship pool, and every participating member receives at least 1% of the full revenue base. |
| Exact handles allow unsolicited letters or messages. | No directory does not prevent harassment once a handle leaks. | First contact is a rate-limited, blockable conversation request. Exact-handle knowledge permits a request, not unrestricted delivery. |
| Existing Matrix accounts should work, but Rough Harbors must remain a bounded product. | Treating protocol identity as product authorization would expose Harbor resources in ordinary Matrix clients and turn Rough Harbors into a configurable Matrix inbox. | Matrix identity is portable; Rough Harbors capability is not. Existing Matrix accounts onboard through the Rough Harbors client. External Matrix traffic appears only as labeled Letter requests, and standard Matrix clients receive no Rough Harbors capability. |
| Federation could make a Ship appear to belong to several Harbors. | Multi-parent ownership makes governance, billing, retention, and access policy ambiguous. | Every Ship has exactly one canonical scope: one Harbor or the Ocean. Federation may connect Harbors but never adds a second `harbor_id`. Cross-Harbor group conversations are Ocean Ships. |
| Approved extensions are the only extensions. | Approval authority, permissions, audit, and revocation are undefined. | Extensions declare Harkness capabilities, run isolated, receive filtered event streams, and require both catalog approval and Harbor/user consent. |
| Matrix, Harkness, Writ, Renown, and Memore are all named in one write path. | If all are synchronous, a semantic-index or Git failure can stop messaging. | Matrix accepts and syncs valid messages first. Projection workers process Writ asynchronously; Memore is invoked only by an explicit Ship's Log write or save action. |
| Server-side semantics and end-to-end privacy are both implied. | A server cannot inspect, compile, search, or summarize plaintext it cannot decrypt. | Every Ship has an immutable **Managed** or **Sealed** privacy profile with visibly different capabilities. |

### 2.3 Product risks hidden by the memo

The design must account for the following before launch:

- **Revocation is prospective, not magical.** Removing someone from a room can stop new delivery, but it cannot erase copies or decryption keys they already received.
- **Saved context can be more sensitive than the prose in place.** Ship's Log objects must remain private, preserve their source provenance, and never widen access to the source event.
- **Git immutability conflicts with deletion.** Plaintext user content must not be committed permanently to an undeletable history by default.
- **Paid access and federation do not naturally share a trust model.** A remote homeserver does not inherently understand Rough Harbors subscriptions or participating-member and stewardship payouts. Keeping each Harbor Ship in one Harbor prevents federation from silently changing the responsible ledger and policy authority.
- **Small-group assignment creates safety obligations.** Blocking, reassignment, age eligibility, harassment response, and history separation are product fundamentals, not later moderation features.
- **Three revenue pools create operational obligations.** The platform must handle the 10% Rough Harbors share, 20% Harbor stewardship share, 70% participating-member share, receipts, refunds, chargebacks, payout identities, tax reporting, payout failures, and auditable rounding.
- **A contact-centric timeline is surveillance-adjacent.** It must remain private to the user, avoid sentiment scoring, and never expose content merely because the other person once had access to it.

## 3. Product vocabulary

The following terms are canonical throughout the product and codebase.

| Term | Meaning | Backing object |
|---|---|---|
| **Harbor** | A paid subject-matter community with policy, roles, billing, and Ships. | Matrix Space plus Harbor control-plane record. |
| **Ship** | A conversation room with exactly one canonical scope: one Harbor or the Ocean. | Matrix room with a custom room type and exactly one product scope relation. |
| **Harbor Ship** | A Ship confined to exactly one Harbor, including after federation. | Matrix room with one immutable `harbor_id` and one Harbor parent relation. |
| **Ocean** | The separate space where a user sees Ships they belong to that are not confined to one Harbor, including cross-Harbor group conversations. | Rough Harbors Ocean view plus Ocean-scoped Matrix rooms; not a union Harbor. |
| **Ocean Ship** | A Harbor-neutral group conversation whose participants may come from different Harbors. | Matrix room with one `ocean_id`, no `harbor_id`, and explicit membership. |
| **Eight** | A private, system-managed, rotating small-group Ship. | A new Matrix room for each cohort edition. |
| **Ship's Log** | A user's private, opt-in collection of Memore objects and saved messages, available globally in the Cabin and by originating Harbor. | Encrypted private Memore objects with saved content and source provenance; not a Harbor room. |
| **Cabin** | A user's global private communication workspace. | Application views and private account data; not a Matrix Space. |
| **Correspondence** | The Cabin's single communication section. It shows either Letters or Messages and reopens to the mode the user last viewed. | Mutually exclusive queries over authorized `kind=letter` or `kind=message` events, plus private view state. |
| **Letters** | The Correspondence mode for subject-bearing letters and their threads. | Query over authorized `kind=letter` roots and relations. |
| **Messages** | The Correspondence mode for conversational events. | Query over authorized `kind=message` events. |
| **Berth** | Optional UI name for a patron's landing page inside one Harbor. | Presentation only; not a distinct security or storage type. |
| **Member** | A Harbor participant eligible for governance, Ship creation, and participating-member revenue under Harbor policy. | Harbor role and membership in a hidden role-anchor room. |
| **Patron** | A paying supporter with access determined by Harbor and Ship policy. | Harbor role and membership in a hidden role-anchor room. |
| **Steward account** | An account entrusted with scoped Harbor administration or moderation and entitled to a nonzero allocation from that Harbor's stewardship pool. | Capability grant plus an allocation of at least 1% of the 20% stewardship pool. |
| **Head steward** | The steward with final authority over Eight assignment and other Harbor decisions delegated by policy. | Unique versioned Harbor capability grant. |
| **Message** | Short-form conversational content without a required subject. | Matrix `m.room.message` event with Rough Harbors metadata. |
| **Letter** | Subject-bearing durable correspondence that starts a thread. | Matrix `m.room.message` event plus a `letter` kind and standard relations. |
| **External Matrix account** | A Matrix identity without active Rough Harbors ecosystem membership. | Federated Matrix identity plus explicitly labeled ingress metadata; no Rough Harbors capability. |
| **Rough Harbors capability** | Product authorization required in addition to Matrix identity to access Harbors, Ships, and Rough Harbors-only behavior. | Short-lived audience-scoped grant accepted only by the Rough Harbors gateway. |
| **Managed Ship** | A Ship whose server-side services may process plaintext. | Unencrypted Matrix room with explicit policy and encryption at rest. |
| **Sealed Ship** | A Ship whose message bodies are end-to-end encrypted. | Matrix encrypted room; semantic work happens on authorized clients. |

Calling every user's global area a Cabin avoids changing the product's basic navigation when the same person is a member in one Harbor and a patron in another. “Berth” remains useful Harbor-specific flavor without becoming a second account model.

## 4. Experience design

### 4.1 Global navigation

The top-level application has five persistent destinations:

1. **Cabin** — private cross-Harbor work;
2. **Harbors** — communities the user can currently enter;
3. **Ocean** — cross-Harbor and Harbor-neutral Ships the user belongs to;
4. **Requests** — invitations, internal first-contact requests, payment actions, and moderation notices; external Matrix conversation requests remain in Correspondence's Letters mode;
5. **Search** — a permission-aware search across the user's currently accessible corpus.

The Cabin contains two sections:

- **Correspondence:** A single communication surface with mutually exclusive **Messages** and **Letters** modes. It opens to the mode the user last viewed. Both modes are filterable by Harbor, Ocean, Ship, person, unread state, date, and applicable Renown tags. Selecting a person provides direct exchanges, shared-context activity, private contact notes, blocks, and user-owned relationship labels within the current mode.
- **Ship's Log:** The user's global collection of explicitly created Memore objects and saved messages, with Harbor and Ocean filters and source provenance.

Correspondence modes are materialized views for speed but not independent copies. Opening a communication resolves to its canonical event and room. A Ship's Log save is a separate, user-authorized private Memore object that retains the saved content and an immutable reference to its source.

### 4.2 Harbor navigation

Every Harbor presents, in order:

1. **Eight** — the user's current Eight, a paused state, or a clear Harbor-assignment-pending state;
2. **Ship's Log** — private notes, saved items, and search scoped to this Harbor;
3. **Pinned Ships** — selected by the user or Harbor stewards;
4. **Joined Ships** — Ships the user has entered;
5. **Discover Ships** — listed Ships the user is eligible to request or join;
6. **Request a Ship** — the structured request board available to patrons by default.

The interface must always show three independent facts for a Ship:

- who can discover it;
- who can join it; and
- whether its content is Managed or Sealed.

“Private,” “invite-only,” and “discoverable” are not interchangeable labels.

### 4.3 Ocean navigation

The Ocean contains every Ocean Ship the user currently belongs to. An Ocean Ship may contain members or patrons from several Harbors, but it inherits membership from none of them and is never presented inside any participating Harbor. Access is explicit at the Ocean Ship level.

The UI displays each Ocean Ship's participants and origin context without implying that their Harbors co-own the conversation. Saving an Ocean message to the Ship's Log places the Memore object in the Cabin's global Ship's Log; there is no Harbor Ship's Log projection because the source has no `harbor_id`.

### 4.4 Messages and letters

A Message and a Letter share identity, delivery, attachments, reactions, replies, and access controls. They differ in interaction contract:

| Property | Message | Letter |
|---|---|---|
| Subject | Optional and normally hidden | Required |
| Default presentation | Continuous timeline | Inbox row and focused thread |
| Reply behavior | Inline reply or thread | Threaded reply |
| Draft expectations | Lightweight | Autosaved private draft |
| Read state | Room/read marker | Per-user opened state where supported |
| Correspondence mode | Messages | Letters |
| Harbor context | Optional | Optional but explicit when present |

The product is not an SMTP email service in the first release. **Letters** is the explicit user-facing name for durable correspondence delivered over Rough Harbors/Matrix. An SMTP bridge is a future approved extension and must be visibly marked because it changes the privacy boundary.

### 4.5 Contact navigation within Correspondence

A person becomes available to contact-oriented navigation in Correspondence when at least one of these is true:

- the user explicitly adds their exact handle;
- they share or previously shared an accessible Ship;
- either person sent the other a contact request; or
- the user imported them through an approved connector.

Selecting a person within Correspondence provides:

- **Direct:** DMs or letters between the two accounts, according to the active Correspondence mode;
- **Shared context:** communications authored by either person in Ships the viewer can currently access, filtered to the active Correspondence mode and with surrounding conversation collapsed by default;
- **Harbors:** contexts both accounts currently share, subject to visibility;
- **Notes:** end-to-end encrypted or local-only notes visible solely to the note owner;
- **Controls:** accept request, mute, block, report, remove, and forget locally.

This navigation does not grant new access. A shared event appears only if the viewer can retrieve that event from its canonical room at query time. Losing room access removes it from new server-side results, though already downloaded copies cannot be guaranteed erased.

### 4.6 Exact-handle contact

There is no browseable global people directory in the Rough Harbors client. A sender outside the recipient's shared contexts must know the recipient's complete handle.

Knowing a handle permits one **contact request**, not immediate unrestricted delivery. A request contains a short plain-text introduction, optional shared-Harbor context, and no attachment or active content. The recipient may accept, decline, block, or report. Controls include:

- per-account and per-network rate limits;
- duplicate suppression;
- separate controls for Rough Harbors requests and a hard **Allow external Matrix requests** on/off setting;
- no delivery/read signal until acceptance;
- block propagation to Eight assignment and Ship recommendations; and
- a trust-and-safety queue for repeated abuse.

Posting in a Ship makes a person's handle visible to people who can view that event. It does not make the handle globally searchable.

### 4.7 External Matrix correspondence

An existing Matrix account can be used to onboard to Rough Harbors, but it becomes a Rough Harbors ecosystem account only after the Rough Harbors client completes product registration and receives a Rough Harbors capability. Matrix identity alone grants no Harbor or Ship access.

Every communication arriving from a Matrix account outside the Rough Harbors ecosystem follows one fixed path:

1. Normalize it as a **Letter**, regardless of how the sending Matrix client presented it.
2. Place it in Correspondence's **Letters** mode, never Messages and never a configurable general Matrix inbox.
3. Mark the sender, conversation, and every event as **External Matrix** in persistent UI chrome.
4. Hold the conversation as a request until the Rough Harbors user explicitly accepts it. Before acceptance, deliver no attachment, active content, read receipt, typing signal, or presence signal.
5. Continue to mark the conversation as external after acceptance.

Users can turn off external Matrix conversation requests entirely. When disabled, the ingress boundary rejects new outside requests without exposing a delivery or read signal to the sender. Rough Harbors offers no room picker, sync toggle, or configurable import for the user's other Matrix conversations.

The Rough Harbors account's Matrix identity remains usable in a general Matrix client for ordinary Matrix activity. That client cannot access any Rough Harbors Harbor, Ship, Eight, Ship's Log, billing surface, or other Rough Harbors-only state because it has no Rough Harbors capability. Rough Harbors is therefore a strict product superset of Matrix, not a skin that makes the two interfaces interchangeable.

## 5. Harbor roles and permissions

### 5.1 Roles are not power levels

Matrix power levels are an enforcement mechanism, not the product's role model. Rough Harbors defines Harbor roles in its control plane and projects only the minimum needed state into Matrix.

The role model is:

- **Patron:** can enter patron-eligible Ships, submit Ship requests, and use ordinary participation features.
- **Member:** receives member-eligible access and may create Ships by default.
- **Steward account:** can moderate, approve requests, curate the directory, manage policy, or assign Eights according to separately granted capabilities. Every steward account must also have a valid allocation from the Harbor's stewardship pool.
- **Head steward capability:** uniquely owns Eight assignment and any other final Harbor decisions delegated by policy. The Rough Harbors founder holds this authority initially; a Harbor's designated head steward holds it later.
- **Billing administrator capability:** can view financial aggregates and administer plans, but does not automatically receive message access.
- **Platform operator:** operates infrastructure and is not represented as a Harbor participant.

A person has exactly one participation role—Member or Patron—inside a Harbor at a time, but may hold multiple administrative capabilities. A stewardship grant also carries an economic entitlement: the account must receive at least 1% of the Harbor's 20% stewardship pool. Promotion, demotion, or a stewardship change creates a signed role-change record and reconciles role anchors and the next applicable payout allocation.

### 5.2 Hidden role anchors

Each Harbor has hidden, non-conversational Matrix rooms:

- `harbor-members`;
- `harbor-patrons`; and
- capability-specific anchors such as `harbor-stewards`, `harbor-head-steward`, or `harbor-moderators`.

The entitlement service joins or removes accounts from these rooms. Ships use Matrix restricted join rules against the appropriate anchors:

- **Members:** allow the member anchor;
- **Patrons:** allow the patron anchor, plus explicitly named Ship operators;
- **Mixed:** allow either role anchor;
- **Invite-only:** explicit invitation regardless of role, subject to active Harbor billing;
- **Personal:** no Matrix room; use the private note service.

This makes role eligibility legible to compatible Matrix servers while the Harbor control plane handles pricing, directory visibility, and exceptions.

### 5.3 Capability table

| Action | Patron default | Member default | Steward grant |
|---|---:|---:|---:|
| View Harbor landing page | Yes | Yes | — |
| Join a patron-eligible Ship | Yes | If mixed or invited | — |
| Join a member-eligible Ship | No | Yes | — |
| Request a new Ship | Yes | Yes | — |
| Create a Ship | No | Yes | Optional for patrons |
| Set a price on a patron-accessible Ship | No | Creator/member policy | Approve if required |
| Invite eligible participants | By Ship policy | By Ship policy | Override within policy |
| Moderate content | No | Own content only | Scoped grant |
| Assign or change Eight membership | No | No | Head steward only |
| Change Harbor policy | No | No | Explicit governance grant |
| View payout details | Own receipts only | Own payout only | Billing grant only |

Every capability is scoped to a Harbor or Ship. “Steward” must never become ambient access to every private or Sealed Ship. The control plane must reject a stewardship grant unless its payout allocation is at least 1% of the stewardship pool, and must reject an allocation change that would leave any steward below that floor.

## 6. Ship model

### 6.1 Independent properties

Each Ship declares the following immutable or versioned fields:

```text
identity:        ship_id, canonical Matrix room_id
scope:           harbor(harbor_id) | ocean(ocean_id)  (immutable, exactly one)
purpose:         name, description, Renown vocabulary/schema
privacy_mode:    managed | sealed                 (immutable)
directory:       hidden | listed                  (versioned)
join_policy:     invite | request | role_members | role_patrons | role_mixed
creation_actor:  account_id
operators:       scoped capability grants
price:           included | add_on(amount, interval)
retention:       policy identifier
revenue_policy:  stewardship and participating-member roster allocations, if paid
status:          active | read_only | archived
```

`scope` is a discriminated union, not a list. A Harbor Ship has one and only one `harbor_id`; an Ocean Ship has one `ocean_id` and no `harbor_id`. Federation cannot mutate this field or add a parent Harbor.

Directory visibility does not imply join eligibility. A listed invite-only Harbor Ship may be visible but require approval. A hidden role-mixed Harbor Ship may accept a direct invite or exact link without appearing in discovery. Ocean Ships use explicit membership rather than inheriting role eligibility from any Harbor.

### 6.2 Ship types

| Type | Typical use | Default privacy | Default joining |
|---|---|---|---|
| **Open deck** | Broad Harbor discussion | Managed | Eligible role anchors |
| **Crew Ship** | Working group | Sealed or Managed | Invite/request |
| **Patron salon** | Member-led patron discussion | Managed | Patron anchor plus operators |
| **Eight** | Rotating small cohort | Sealed | System assignment only |
| **Request board** | Propose new Ships | Managed | Patrons post; members review |
| **Archive** | Read-only published knowledge | Managed | Harbor policy |
| **Ocean conversation** | Group conversation across Harbor boundaries | Sealed | Explicit invitation/request; no inherited Harbor role |

A one-person private Ship from the source proposal becomes a private Ship's Log notebook. It should not be a Matrix room because federation, room membership, and public room state add no value to a note visible to one person.

### 6.3 Ship creation

Creation is a transaction coordinated by the Harbor control plane:

1. Validate the creator's role, billing state, creation quota, blocks, and exactly one requested scope.
2. Validate directory, join, privacy, retention, price, and revenue-share policy as one Harkness policy object.
3. Create the Matrix room and standard state.
4. Create any required restricted join rules against role anchors.
5. Add the Ship to its one Harbor Space or to the Ocean registry, never both.
6. Persist the control-plane record and an outbox entry atomically.
7. Publish the directory projection only after reconciliation succeeds.

Managed Harbor and Ocean rooms should be created by a dedicated service actor, particularly under Matrix room version 12 where room creators have special authority. Human stewards receive bounded power levels within their Harbor only. Direct user-owned conversations do not need the same administrative model.

### 6.4 Patron requests

Every Harbor has one Request Board. A patron request is structured:

- proposed name and purpose;
- desired audience;
- Managed or Sealed preference;
- included or paid access;
- proposed member operator; and
- expiration date if the need is temporary.

Members can sponsor, revise, decline, or approve it. Approval invokes the same Ship-creation transaction as a member-created Ship. A Harbor may grant patrons `may_create` directly, but the default remains request-first.

## 7. The Eight

### 7.1 Definition

An Eight is a private Ship with a target of eight active people. Six is the minimum healthy cohort and ten is the temporary maximum during handoff or reassignment. The UI may retain the `8+` mark, but the data model calls the object an `EightEdition`.

Every eligible user may belong to at most one active Eight per Harbor. Eligibility defaults to all paid Harbor participants. Users may leave or pause participation, but they cannot place themselves into a particular Eight. A Harbor may run separate patron and member pools; role mixing requires an explicit Harbor policy and a clear user preference.

### 7.2 Harbor assignment

Eight membership is a Harbor decision. The Rough Harbors founder makes the assignments initially. When Harbor governance is delegated, the Harbor's head steward becomes the sole assignment authority and may use disclosed constraints such as:

- active billing and role eligibility;
- language and usable time overlap;
- blocks and safety exclusions;
- accessibility preferences;
- desired meeting/text cadence; and
- optionally user-selected topics represented by Renown tags.

These inputs inform a human Harbor decision; they do not authorize automatic placement or give users a right to self-select an Eight. Memore objects, private contact notes, sensitive traits, or undisclosed behavioral scores must not be used for assignment. Rough Harbors does not create Memore inferences at all.

### 7.3 Rotation and history

Rotation never reuses the prior Matrix room. It creates a new Eight Edition so that new participants cannot inherit prior history or old encryption keys.

Lifecycle:

1. Users may opt out at any time without giving a public reason.
2. Before a rotation window, each user is privately asked for a nonbinding preference to stay, rotate, pause, or leave.
3. The founder or head steward determines placement after honoring every pause or leave request and considering the remaining preferences.
4. If the assignment authority renews a healthy cohort, its current edition may continue.
5. A rotation creates a new room, migrates no message history, and optionally carries forward a group-approved summary.
6. The old edition becomes read-only for its former members under the retention policy.
7. Blocking one participant triggers a private safety reassignment without notifying the blocked person of who initiated it.

Only an explicit, unanimous export may move a summary into the next edition. The default is a fresh room.

## 8. Privacy contract: Managed versus Sealed

Rough Harbors cannot honestly promise both server blindness and server-side semantic intelligence over the same content. Every Ship therefore chooses one immutable profile.

| Capability | Managed Ship | Sealed Ship |
|---|---|---|
| Matrix E2EE | No | Yes |
| Encryption in transit/at rest | Yes | Yes |
| Server validates Renown source | Yes | No; clients validate |
| Server-side full-text search | Yes | Metadata only |
| Ship's Log Memore | Explicit user writes/saves only | Explicit user writes/saves only |
| Writ plaintext access | Transient under policy | None |
| Writ encrypted envelope | Yes | Yes |
| Server moderation | Full configured tooling | Metadata, membership, and user-submitted reports only |
| Content discovery/archive | Possible | Not without participant export |
| Extensions reading bodies | Explicit scoped consent | Must run on a decrypting client or receive explicit export |

Recommended defaults:

- direct messages, letters, Eights, and private working groups: **Sealed**;
- listed community discussion, request boards, and published archives: **Managed**;
- a paid Ship: creator chooses, but the purchase screen states the privacy mode before payment.

Matrix encryption cannot safely be “turned off” in an existing room. Changing privacy mode creates a new Ship and requires an explicit migration. A Managed-to-Sealed migration copies no history by default. A Sealed-to-Managed export requires consent from the exporting participant and can include only content they are authorized to republish.

## 9. How the Soverain primitives compose

### 9.1 Harkness: authority and isolation

Harkness has two jobs:

1. Compile product policy—role, entitlement, privacy mode, action, and resource—into a deterministic allow/deny decision.
2. Constrain each backend service and extension to the files, commands, events, and secrets it requires.

An authorization decision has this conceptual shape:

```typescript
type HarborDecision = {
  actor: AccountId
  action: "discover" | "join" | "send" | "accept-external" | "moderate" | "export" | "payout-admin"
  resource: HarborId | OceanId | ShipId | EventId
  scope: { harborId: HarborId } | { oceanId: OceanId }
  role: "member" | "patron" | "external-matrix"
  clientAudience: "rough-harbors" | "matrix"
  entitlement: "active" | "grace" | "expired" | "revoked"
  privacyMode: "managed" | "sealed"
  contextVersion: string
}
```

The decision is evaluated at the boundary where the action occurs and recorded with the policy version. A Harkness rule inside a client is a user-experience check, not a security boundary; an untrusted client can bypass it.

Matrix-native membership, join rules, and power levels should enforce everything they can, but Matrix identity or room membership alone is not Rough Harbors authorization. Every Harbor or Ocean read, sync, join, and send must also present a short-lived `rough-harbors` audience capability. The trusted gateway or homeserver module must exclude Rough Harbors resources from tokens issued to general Matrix clients. A Matrix application service is not sufficient for this boundary: application services observe and inject relevant events but cannot prevent or modify a client event already accepted by the homeserver.

Example service scopes:

- the Renown compiler can read Managed event bodies but cannot read payment data;
- the payout service can read billing ledgers but cannot read message bodies;
- the Ship's Log service can write only the requesting user's private Memore objects and can read a source event only when that user is currently authorized to retrieve it;
- the external Matrix ingress can create only labeled Letter requests and cannot join, enumerate, or expose Harbor or Ocean resources;
- an extension receives only explicitly subscribed event classes and never the full homeserver database; and
- no worker can change its own Harkness scope or read the scope configuration that would let it do so.

### 9.2 Renown: canonical source and safe rendering

Renown is the canonical editable source for user-authored text. The delivery representation contains:

1. Renown source;
2. compiler version and source hash;
3. compiled Markdown;
4. plain-text fallback; and
5. sanitized HTML where the Matrix event format supports it.

The write pipeline is:

```text
Renown source -> syntax/type validation -> Markdown -> safe renderer -> sanitized HTML
```

Never render Markdown directly as trusted HTML. Links, media, raw HTML, mentions, and extensions must pass an allowlist sanitizer.

For compatibility, ordinary posts remain `m.room.message` events. Rough Harbors data lives in a namespaced content object:

```json
{
  "type": "m.room.message",
  "content": {
    "msgtype": "m.text",
    "body": "The compiled plain-text fallback.",
    "format": "org.matrix.custom.html",
    "formatted_body": "<p>The compiled safe HTML.</p>",
    "org.soverain.roughharbors": {
      "schema": 1,
      "kind": "message",
      "renown_source": "{<The source. ^proposal>}",
      "markdown": "The compiled Markdown.",
      "renown_version": "0.6",
      "source_sha256": "..."
    }
  }
}
```

For a Sealed Ship, this entire content object is inside the Matrix encrypted payload. The server can neither verify the source hash nor build a plaintext semantic index. Authorized clients do that locally.

Edits use Matrix replacement relations, replies use standard replies, and Letter conversations use standard threads. The original event ID remains the provenance root.

### 9.3 Writ: durable provenance without blocking chat

Matrix remains the canonical live event and membership store. Writ is an asynchronous preservation layer.

The Writ projector consumes accepted events idempotently and writes one encrypted envelope per canonical event. A deterministic manifest records:

- Matrix event ID and room ID;
- Harbor and Ship IDs;
- sender identity and device provenance available under policy;
- event type and relation pointers;
- server timestamp plus observed ordering metadata;
- current redaction/tombstone status;
- ciphertext/content hash;
- compiler/schema versions; and
- the access-policy label in effect when captured.

Plaintext message bodies are not committed permanently to Git by default. Each Managed event is encrypted with a per-event content key before entering Writ; Sealed content is already ciphertext. The Writ library may retain immutable ciphertext and provenance while an approved deletion destroys the per-event key and removes plaintext projections. This preserves evidence that an event existed without preserving readable content forever.

The operational event flow is:

```text
client -> Matrix acceptance -> sync to recipients
                            -> durable event queue
                               -> Renown validation audit
                               -> Writ encrypted projection
                               -> search projection
```

Writ or search outages must not stop valid Matrix messaging. Workers retry by event ID, and projections expose lag so the UI can say “indexing” instead of silently omitting data. Ship's Log availability is independent of message delivery because Memore is not part of the ordinary message write path.

Each Harbor has one Writ library namespace. An Ocean Ship belongs to an Ocean conversation namespace, never to the libraries of its participants' Harbors. Direct communication that is not owned by a Harbor or Ocean Ship belongs to a separate account/conversation namespace. Adding a Harbor context to a letter creates a provenance link; it does not duplicate the letter into the Harbor library.

### 9.4 Memore: the opt-in Ship's Log type

Memore is used only when a user explicitly writes a Ship's Log entry or saves a message to the Ship's Log. It does not inspect normal communications, extract candidate claims, build Harbor memory, or infer what a person believes.

Each Ship's Log entry follows the Soverain Memore Spectacle shape while using Rough Harbors vocabulary:

```text
log_entry_id
owner_account_id
position       # the Spectacle's deterministic guarantee
remarks        # free-form natural-language guidance about the position
source_event   # optional canonical Matrix event ID and provenance
source_harbor  # present when the source belongs to a Harbor
source_ocean   # present instead when the source belongs to an Ocean Ship
created_at, updated_at
```

The two user-authored parts are exactly `position` and `remarks`. Rough Harbors does not add assertion, question, proposal, decision, disagreement, summary, confidence, belief, personality, or other inferred memory kinds.

Saving a message creates a private Memore object only after an explicit user action. The object retains the saved message content and canonical source provenance without changing the source event or its audience. It appears automatically in both:

1. the global Ship's Log section of the user's Cabin; and
2. the originating Harbor's Ship's Log view when the message came from a Harbor.

No automatic worker may create or publish a Memore object from a message. The owner can edit the `position` and `remarks`, remove the saved object, or follow its provenance back to the source when they still have access.

## 10. Canonical data ownership

Every record has exactly one canonical owner and any number of views.

| Record | Canonical owner | Views/references |
|---|---|---|
| Harbor post | Ship/Matrix room | Correspondence when applicable, Harbor search, explicit Ship's Log saves |
| Ocean post | Ocean Ship/Matrix room | Ocean, Correspondence when applicable, Ocean search, explicit Cabin Ship's Log saves |
| Direct Message | Direct conversation room | Correspondence in Messages mode, contact-oriented navigation |
| Letter | Conversation room | Correspondence in Letters mode, contact-oriented navigation, optional Harbor context link |
| External Matrix Letter request | Quarantined external ingress record | Correspondence in Letters mode only, with persistent external-origin labeling |
| Ship's Log Memore object | User-private Ship's Log store | Cabin Ship's Log and, when present, originating Harbor Ship's Log |
| Contact note | User-private contact store | Contact-oriented navigation inside Correspondence only |
| Billing entry | Financial ledger | User receipt, participating-member payout, stewardship payout, billing admin |

No view owns a second copy of the conversational event. A Ship's canonical owner is either one Harbor or the Ocean and cannot change through federation. Search indexes contain the minimum fields required and carry an access label. Cache invalidation follows membership, redaction, block, retention, and entitlement events.

## 11. System architecture

```text
Rough Harbors client -- Rough Harbors capability --> product gateway
       |                                                |-- Harbor control
       |                                                |-- Ocean registry
       |-- restricted Matrix transport ----------------|-- Entitlements
       |-- private encrypted sync ----------------------|-- Eight registry
                                                        |-- Payment ledger
                                                        `-- Matrix homeserver
                                                               |-- event DAG / sync
External Matrix servers --> labeled ingress normalizer --------|-- E2EE transport
       `--> pending external Letter request                     |-- Spaces / rooms
                                                               `-- durable event queue
General Matrix clients --> ordinary Matrix API
       `--> Rough Harbors resources excluded by token audience

durable event queue --> projection workers --> Writ libraries
                                          |--> search indexes
                                          `--> Renown audit

product gateway and control plane --> PostgreSQL

All services: Harkness-scoped credentials, event access, files, and commands
```

### 11.1 Components

**Rough Harbors client**

- custom navigation and vocabulary;
- no general Matrix room browser, inbox import, or configurable Matrix sync surface;
- local Renown compiler;
- restricted Matrix sync, E2EE, relations, and media for Rough Harbors resources and the external-Letter request flow;
- encrypted local search for Sealed Ships;
- private Ship's Log Memore objects and contact notes;
- explicit privacy labels and projection-lag states.

**Rough Harbors capability gateway**

- onboards existing Matrix identities into the Rough Harbors ecosystem;
- issues short-lived, audience-restricted capabilities after checking product registration and entitlements;
- rejects general Matrix tokens for every Harbor, Ocean, and Ship operation;
- filters sync so Rough Harbors resources never appear through ordinary Matrix-client access; and
- normalizes outside Matrix traffic into persistently labeled Letter requests subject to the recipient's external-request setting.

**Matrix homeserver**

- accounts, devices, rooms, Spaces, events, state, membership, sync, media references, and E2EE transport;
- standard room authorization and restricted joins;
- token-audience enforcement that excludes Rough Harbors resources from general Matrix clients; and
- a minimal policy module where Rough Harbors needs hard pre-acceptance checks Matrix cannot express.

**Harbor control plane**

- Harbor and Ship metadata;
- immutable one-Harbor scope for every Harbor Ship;
- Member/Patron role lifecycle;
- steward, head-steward, and other capability grants;
- Eight assignments authorized by the founder or current head steward;
- role-anchor reconciliation;
- Ship creation transactions;
- privacy and retention policy versions;
- outbox for reliable Matrix state updates.

**Ocean registry**

- Ocean Ship metadata and explicit membership;
- cross-Harbor group conversations without inherited Harbor roles or entitlements;
- rejection of every attempt to attach an Ocean Ship to a Harbor or a Harbor Ship to a second Harbor; and
- outbox for reliable Ocean navigation updates.

**Entitlement service**

- base Harbor subscription and per-Ship add-ons;
- grace, expiry, refund, and revocation states;
- reliable removal from role anchors and paid Ships;
- no access to message bodies.

**Payment and payout ledger**

- immutable double-entry records;
- stewardship-team and participating-member roster snapshots;
- fee, refund, chargeback, and rounding allocation;
- payout identity and tax state isolated from social profiles.

**Projection workers**

- idempotent consumption keyed by Matrix transaction and event ID;
- Writ encryption and manifests;
- Managed search indexes;
- erasure and retention propagation.

**Private sync service**

- encrypted blobs for Ship's Log Memore objects, contact notes, user labels, and Sealed local indexes if multi-device sync is enabled;
- ciphertext and minimal routing metadata only;
- keys controlled by user devices and recoverable through an explicit recovery design.

### 11.2 Why not a Matrix application service for authorization

An application service is suitable for asynchronous indexing, bridges, and bot users. The Matrix specification explicitly treats application services as passive observers that may inject events but cannot prevent or alter accepted events. Therefore:

- use an application service or durable event feed for projections;
- do not claim it enforces Ship access, billing, client audience, or Renown validity;
- enforce standard permissions through Matrix state;
- enforce custom non-bypassable rules—including the requirement that general Matrix clients cannot access Rough Harbors resources—in the homeserver request path or a gateway that untrusted clients cannot bypass.

### 11.3 Room and event mapping

Use a reverse-DNS namespace until a permanent product domain exists. Proposed identifiers:

| Product object | Matrix representation |
|---|---|
| Harbor | `m.space` room plus `org.soverain.roughharbors.harbor` state |
| Harbor Ship | room type `org.soverain.roughharbors.ship` plus exactly one Harbor parent |
| Ocean | product-level view plus an `org.soverain.roughharbors.ocean` registry Space |
| Ocean Ship | room type `org.soverain.roughharbors.ocean_ship` with an Ocean parent and no Harbor parent |
| Eight edition | room type `org.soverain.roughharbors.eight` |
| Role anchor | hidden room type `org.soverain.roughharbors.role` |
| Ship access policy | `org.soverain.roughharbors.ship.access` state |
| Harbor policy hash/version | `org.soverain.roughharbors.harbor.policy` state |
| Human-authored content | standard `m.room.message` with namespaced content |
| External Matrix Letter request | quarantined ingress record referencing the external event; projected into Letters only after policy checks |
| Replies, edits, reactions, threads | standard Matrix relations |
| Revenue details | control-plane ledger only; never room state |

Custom state is a projection, not the only source of billing truth. It contains policy IDs and non-sensitive summaries, not prices paid by identifiable patrons, payout identities, or financial account data. Rough Harbors capability state is never emitted as reusable Matrix room state or accepted from a general Matrix access token.

## 12. Revenue design

### 12.1 Products

Rough Harbors supports two charges:

1. **Harbor subscription:** recurring access to the Harbor at a Member or Patron tier.
2. **Ship add-on:** optional charge to enter a specific patron-accessible Ship.

A free trial or scholarship is an entitlement source, not a new role. It should grant the same scoped access while recording no misleading paid receipt.

### 12.2 The 10/20/70 rule made precise

For each paid Ship and accounting period:

```text
Eligible Gross Receipts (EGR)
  = captured Ship payments
  - sales/VAT taxes collected
  - refunds
  - chargebacks

Rough Harbors share          = 10% of EGR
Harbor stewardship pool      = 20% of EGR
Participating-member pool    = 70% of EGR

Minimum steward allocation   = 1% of the stewardship pool
                             = 0.2% of EGR
Minimum member allocation    = 1% of EGR
```

Payment-processing fees come from the Rough Harbors share if the promise is literally “10% Rough Harbors, 20% stewardship, 70% participating members.” Otherwise the product must state a different base plainly before purchase.

An **eligible participating member** is not anyone who ever enters or posts in the Ship. Eligibility is determined by a published policy—such as creator, active host, scheduled expert, or period moderator—and frozen in a signed roster snapshot for the accounting period. Every listed participant accepts the allocation before the period opens. This prevents drive-by posts from creating accidental financial claims.

The paid Ship's participating-member pool is allocated subject to:

- every listed participating member receives at least 1% of EGR;
- allocations total exactly 70% after deterministic rounding;
- allocations cannot be changed retroactively after purchases begin;
- unallocated remainder goes to a declared creator share or Harbor treasury; and
- refunds and chargebacks reverse shares pro rata.

The 1% floor means no more than 70 participating members can share the 70% pool. The UI should impose a much lower recommended operating limit, such as 25, while the mathematical hard limit remains 70.

The Harbor's stewardship pool is allocated independently subject to:

- every account with any stewardship privilege receives at least 1% of the stewardship pool;
- stewardship allocations total exactly 100% of that pool after deterministic rounding;
- the control plane atomically changes stewardship privileges and the next applicable allocation, so a zero-allocation steward can never exist; and
- the signed stewardship roster and allocation are visible to the Harbor's stewardship team and financial auditors.

Because each steward must receive at least 1% of the stewardship pool, a Harbor can have at most 100 steward accounts. This is a mathematical ceiling, not a recommended team size.

The Rough Harbors founder receives the 10% Rough Harbors share in every Harbor. When the founder also founds and solely stewards a Harbor, they receive the entire 20% stewardship pool as well, for 30% of EGR in total. When they do not steward a Harbor, they receive only the 10% Rough Harbors share. When they are one member of a larger stewardship team, they receive the 10% Rough Harbors share plus their declared share of the 20% stewardship pool. A federated Harbor's team may include the founder or exclude them entirely.

### 12.3 Required financial controls

- immutable ledger entries rather than mutable balances;
- idempotency keys for charge and payout events;
- separate pending, available, paid, reversed, and withheld balances;
- explicit accounting period and timezone;
- deterministic largest-remainder or equivalent rounding rule;
- downloadable statements for patrons, participating members, and stewards;
- payout/KYC/tax collection isolated from ordinary Harbor staff;
- region-specific review of marketplace, tax, consumer, and money-transmission obligations before launch; and
- a clear policy for a participating member or steward who cannot receive payout.

Financial access buys future service and room membership. It cannot revoke content a user already downloaded, and purchase copy must not imply otherwise.

## 13. Search and indexing

### 13.1 Search tiers

- **Room search:** events in one Ship.
- **Harbor search:** events across accessible Ships in one Harbor, plus that user's private Ship's Log entries for the Harbor.
- **Ocean search:** events across the Ocean Ships the user explicitly belongs to.
- **Cabin search:** Correspondence, contact notes, and the user's private Ship's Log across authorized scopes.
- **Ecosystem search:** only deliberately published communication records; private Ship's Log Memore objects are excluded.

Every query carries the user's current authorization context. Results are the intersection of:

```text
text/tag match
AND current room/event visibility
AND current entitlement
AND privacy-mode capability
AND block and moderation policy
AND retention/redaction state
```

The index must never be the authority for visibility. It returns candidate IDs; the retrieval layer reauthorizes them before returning content.

### 13.2 Sealed search

Sealed content is indexed on the user's authorized devices after decryption. A multi-device encrypted index may be synchronized as an opaque user-owned blob, but the server cannot offer Harbor-wide semantic search over it. The interface should merge local Sealed results with server Managed results and label incomplete sync states.

### 13.3 Ship's Log

The Ship's Log contains:

- private Memore objects with a `position` and free-form `remarks`;
- explicitly saved messages, including their content and canonical source provenance;
- a global Cabin view of every object the user has created or saved; and
- Harbor views that automatically include objects sourced from that Harbor, including its current and archived Eights.

Saving a message is an explicit opt-in action. It creates a private Memore object and retains both the saved content and its source reference. It does not create Harbor-wide or ecosystem memory, and no model or background worker creates additional entries from it. If the source later becomes inaccessible, the UI can retain the user's private saved object but must clearly mark that the canonical source can no longer be retrieved.

## 14. Security, privacy, and abuse model

### 14.1 Core invariants

1. An event has one canonical room and one authoritative access history.
2. A view, cache, or Writ record cannot widen the event's audience; a private Ship's Log save is visible only to the user who explicitly created it.
3. No application-service worker is treated as a pre-acceptance authorization boundary.
4. Managed and Sealed privacy modes are immutable and always visible.
5. New Eight editions never inherit old room history or encryption keys.
6. Private contact notes and Ship's Log notes are never visible to the contact, Harbor, or platform in plaintext.
7. Billing administrators have no implied message access; moderators have no implied payout access.
8. Extension permissions are explicit, narrow, reviewable, and revocable.
9. Search results are reauthorized at read time.
10. Deletion propagates to plaintext service projections, while the product states honestly what recipients may already have retained—including in their private Ship's Logs.
11. Matrix identity never substitutes for a Rough Harbors capability, and every outside Matrix communication enters only through the labeled Letter-request boundary.
12. Every Ship is scoped to exactly one Harbor or to the Ocean. Federation can never give a Ship two Harbor parents or convert an Ocean Ship into a multi-Harbor Ship.

### 14.2 Threats in scope

- malicious or modified clients;
- abusive members, patrons, or stewards;
- exact-handle spam and enumeration;
- a compromised extension or projection worker;
- stale entitlement and role races;
- index-based cross-room data leakage;
- malicious content embedded in a message saved to a Ship's Log;
- payment replay, refund abuse, and allocation tampering; and
- server operators attempting access beyond their service role.

### 14.3 Important limitations

- The homeserver sees room membership, timing, sender/recipient metadata, and Managed content.
- In Sealed rooms, participants still receive decryptable copies and may export or screenshot them.
- E2EE does not conceal all metadata or make abusive content moderatable without participant reports.
- A platform operator with control of client distribution or key-recovery infrastructure remains a supply-chain risk.
- Federation adds remote-server retention and policy behavior outside the local operator's control.

These limitations belong in product copy, not only in engineering documentation.

### 14.4 Redaction and erasure

Deletion has layered semantics:

1. Emit a Matrix redaction/tombstone where applicable.
2. Remove plaintext from server search, caches, previews, notifications, and Managed rendering stores.
3. Destroy the per-event Writ content key while retaining the minimum authorized provenance tombstone.
4. Mark private Ship's Log source links unavailable without silently deleting user-authored `position` or `remarks`.
5. Enqueue media deletion when no other authorized reference requires retention.
6. Notify the user that other participants or federated servers may retain prior copies.

Harbor retention policy cannot override mandatory platform safety or financial retention, but those retained records must be minimized and isolated from ordinary product access.

## 15. Extensions and interoperability

Rough Harbors is closed to ambient plugins, not closed to interoperability.

An extension manifest declares:

- publisher identity and signature;
- requested Harbor, Ship, event-type, and user scopes;
- read, write, command, network, and secret capabilities;
- whether it can process Managed plaintext;
- whether it runs on a decrypting client for Sealed data;
- data retention and deletion behavior;
- outbound domains;
- webhook/event subscriptions; and
- versioned audit and revocation hooks.

Approval has three layers:

1. **Catalog review:** publisher and declared behavior are reviewed.
2. **Harbor approval:** a steward enables the extension only for specific Harbor resources.
3. **User consent:** a user approves access to private or identity-level data.

Harkness compiles the granted subset into a runtime scope. Approval never grants more than the intersection of catalog maximum, Harbor grant, user consent, and current event authorization.

Bridges to SMTP, Slack, Discord, or non-native networks must mark bridged participants and disclose that messages cross into a different retention and encryption domain. Native inbound Matrix correspondence is governed by the fixed external-Letter request flow rather than the extension system. A third-party bridge is not allowed in a Sealed Ship unless every participant consents and the bridge endpoint is explicitly a decrypting participant.

## 16. Federation and the Ocean

### 16.1 One canonical Ship scope

Every Ship has exactly one immutable scope:

```text
ShipScope = HarborScope(harbor_id) | OceanScope(ocean_id)
```

A Harbor Ship always belongs to one Harbor. Federating that Harbor may connect identity, discovery, or policy systems, but it never copies, reparents, or jointly assigns the Ship to another Harbor. A server must reject state that supplies multiple Harbor parents, both a Harbor and Ocean parent, or a scope mutation after creation.

### 16.2 Ocean conversations

The Ocean is the user's view of every Ship they belong to that is not confined to a Harbor. A group conversation among members or patrons of different Harbors is an Ocean Ship with explicit participants. It does not inherit the role anchors, billing entitlement, stewardship team, Ship's Log projection, or governance of any participant's Harbor.

Ocean membership grants access only to that Ocean Ship. It does not grant membership in another participant's Harbor, and a Harbor's federation status does not automatically add its members to an Ocean Ship.

### 16.3 Federation phases

#### Phase 1: compatible but closed

Run one Rough Harbors deployment or an allowlisted server set. Use the Matrix client/server contract and standard room/event constructs, but do not federate Harbor resources with arbitrary homeservers. Existing Matrix identities may onboard through the Rough Harbors client, and inbound outside traffic may enter the labeled external-Letter request boundary, without granting a remote server or ordinary Matrix client Harbor access. This keeps billing entitlements, role anchors, deletion propagation, custom authorization, and abuse response within one operational trust domain.

#### Phase 2: social federation

After a Rough Harbors user accepts an external Matrix Letter request, permit the conversation to continue under a visibly reduced guarantee. Every event remains labeled **External Matrix** and stays in Letters. External conversations do not receive Rough Harbors billing, Writ, or extension assurances merely because they cross the boundary. A user may still explicitly save an external Letter to the Cabin's private Ship's Log; because the source has no Harbor, it receives no Harbor Ship's Log projection.

#### Phase 3: Harbor federation profile

Federate a paid Harbor only after defining and testing:

- signed entitlement proofs;
- compatible role-anchor semantics;
- custom state-event support;
- privacy-mode and retention negotiation;
- abuse and legal contact endpoints;
- revenue/payout jurisdiction ownership;
- proof that every federated Harbor Ship retains exactly one authoritative `harbor_id`;
- server capability discovery; and
- capability rejection and Rough Harbors-resource invisibility on ordinary Matrix clients.

Protocol compatibility is preserved throughout, but interface or authorization equivalence is explicitly rejected. Matrix identity is reusable; Rough Harbors capability is not.

## 17. Failure handling and operational guarantees

| Failure | User-visible behavior | System response |
|---|---|---|
| Writ unavailable | Messaging continues; provenance shows delayed | Retry idempotently from durable queue |
| Ship's Log service unavailable | Messaging/search continue; new explicit saves remain pending on the client | Retry the user-authorized write without creating duplicates |
| Search unavailable | Room timelines work; search reports unavailable | Rebuild from canonical events/manifests |
| Payment webhook delayed | Existing access follows explicit grace policy | Reconcile provider event by idempotency key |
| Role-anchor update fails | Do not advertise access as active | Retry and show pending entitlement |
| Renown client compile fails | Block local send with located error | No event emitted |
| Managed server validation fails | Reject before Matrix acceptance | Return stable typed error |
| Sealed client missing keys | Show undecryptable event, never fake empty content | Standard key recovery/request flow |
| External Matrix ingress unavailable | Rough Harbors continues; new outside requests are delayed | Retry only through the labeled Letter-request pipeline and preserve request idempotency |

Key observability metrics include Matrix send/sync latency, projection lag by worker, authorization denials, stale role anchors, payment reconciliation lag, index reauthorization failures, key-destruction completion, Eight reassignment time, and extension access logs.

## 18. Recommended first release

The first production release should include:

- one Matrix homeserver deployment with Harbor federation disabled or allowlisted and a separate external-Letter ingress boundary;
- downloadable Rough Harbors web/desktop client with no general Matrix inbox or room browser;
- existing-Matrix-identity onboarding and Rough Harbors capability issuance;
- Cabin Correspondence with mutually exclusive Messages and Letters modes, last-view persistence, and contact-oriented navigation;
- Harbors, Member/Patron role anchors, and base subscriptions;
- Ocean navigation and explicitly joined cross-Harbor group conversations;
- Managed and Sealed Ships with explicit immutable privacy mode;
- invite, request, members, patrons, and mixed Ship policies;
- member Ship creation and the patron Request Board;
- direct contact requests, exact-handle entry, blocking, and rate limits;
- external Matrix Letter requests, persistent origin labels, explicit acceptance, and an account-level off switch;
- client-side Renown compilation for all authored text;
- server validation and search for Managed Ships;
- encrypted, opt-in Ship's Log Memore objects and contact notes;
- founder/head-steward Eight assignment with safe room rotation;
- asynchronous encrypted Writ manifests; and
- global and per-Harbor Ship's Log views for user-authored entries and explicitly saved messages.

Deliberately defer:

- arbitrary public federation;
- SMTP or third-party chat bridges;
- every form of automatic, Harbor-wide, or ecosystem-wide Memore;
- model-generated memories, beliefs, or person profiles;
- patron self-service Ship creation;
- fully automated Eight assignment;
- complex per-Ship recurring pricing and automated participating-member and stewardship payouts; and
- third-party extensions beyond one tightly scoped pilot.

The safest sequencing is to prove access, privacy labeling, deletion, and payment reconciliation while keeping Memore permanently confined to explicit Ship's Log actions.

## 19. Implementation sequence

### Milestone 0 — contracts

- Freeze vocabulary and namespaced Matrix identifiers.
- Define Managed/Sealed privacy copy and non-negotiable invariants.
- Specify event schemas, policy objects, role lifecycle, and entitlement states.
- Build an exhaustive access matrix for Member, Patron, Steward, expired, blocked, and invited states.

**Exit:** every source proposal behavior maps to one explicit product object, policy, or deferred item.

### Milestone 1 — communications core

- Deploy Matrix and implement the custom client shell.
- Add Matrix-identity onboarding, Rough Harbors capability issuance, and token-audience enforcement.
- Build Cabin Correspondence with mutually exclusive Message/Letter modes, last-view persistence, threads, and contact-oriented navigation.
- Add exact-handle requests, blocks, reports, and rate limiting.
- Add the external Matrix ingress that creates labeled Letter requests only and honors the user's external-request setting.
- Add local Renown compile/render and safe HTML.

**Exit:** two Rough Harbors users can communicate across contexts without duplicated canonical records; an outside Matrix account can create only a labeled Letter request; and a general Matrix client cannot read Rough Harbors resources.

### Milestone 2 — Harbors and Ships

- Build the control plane, role anchors, Ship transaction, and Space hierarchy.
- Make Ship scope an immutable `harbor(harbor_id) | ocean(ocean_id)` union and build the Ocean registry and navigation.
- Add all join/directory combinations and privacy-mode creation.
- Implement Request Board and scoped steward capabilities.

**Exit:** authorization tests demonstrate no cross-role, cross-Ship, or expired-entitlement access; every Ship has exactly one Harbor or Ocean scope; and cross-Harbor conversations appear only in the Ocean.

### Milestone 3 — payment and provenance

- Add Harbor subscriptions, receipts, grace, expiry, and reconciliation.
- Add append-only financial ledger.
- Add Writ encrypted projection and key-destruction erasure.
- Add Managed server search with query-time reauthorization.

**Exit:** payment replay, refund, expiry, deletion, and worker-outage tests pass.

### Milestone 4 — Eight and private knowledge

- Add founder/head-steward assignment, disclosed constraints, rotation, and reassignment safety.
- Add encrypted Ship's Log Memore objects, saved-message provenance, global Cabin access, per-Harbor projections, global-only handling for Ocean and external sources, and contact notes.
- Merge local Sealed and server Managed search results.

**Exit:** a rotation cannot leak old Eight history, only the founder or current head steward can assign membership, and a block reliably prevents reassignment with the blocked account.

### Milestone 5 — Ship's Log and revenue share

- Enforce the Memore Spectacle mapping from `position` and `remarks`.
- Verify that only explicit Ship's Log writes and message-save actions create Memore objects.
- Implement stewardship and participating-member roster snapshots, allocations, statements, and payout reconciliation.

**Exit:** every Ship's Log entry is user-initiated, private, and source-linked when saved from a message; every accounting period balances exactly.

### Milestone 6 — extensions and federation

- Ship the extension manifest, Harkness runtime isolation, audit, and revocation.
- Pilot one bridge with explicit privacy disclosure.
- Define capability negotiation before any paid Harbor federation.
- Reject every federated attempt to add a second Harbor parent or mutate a Ship into a multi-Harbor scope.

**Exit:** revoking an extension ends new access immediately and completes deletion according to its contract.

## 20. Acceptance criteria

The product is not ready merely because messages send. At minimum:

### Correctness

- Every event resolves to exactly one canonical room and scope.
- Every Ship has exactly one immutable Harbor or Ocean scope; no Ship has two Harbor parents.
- Reprocessing the same Matrix/app-service transaction produces no duplicate Writ or search record, and retrying an explicit Ship's Log write produces no duplicate Memore object.
- Rough Harbors, stewardship, and participating-member allocations, refunds, and rounding sum exactly to the ledger base.
- Privacy mode cannot be changed in place.

### Authorization

- A patron cannot enter a member-only Ship by calling Matrix directly.
- A member cannot enter a patrons-only Ship unless explicitly operating/invited.
- Harbor membership alone cannot enter an Ocean Ship; Ocean membership is explicit.
- An ordinary Matrix token cannot discover, sync, join, read, or send to a Rough Harbors Harbor or Ship.
- Expiration removes future access within the documented grace bound.
- Search, Correspondence, and Writ cannot reveal an event the viewer cannot retrieve; Ship's Log objects are visible only to their owner.
- Billing staff cannot retrieve message bodies through their administrative credentials.

### Privacy

- Sealed event bodies are absent from server logs, queues, search, and Writ plaintext; a user's explicit private Ship's Log save is encrypted separately.
- Private notes synchronize only as ciphertext outside authorized devices.
- A new Eight Edition has a new room and fresh encryption sessions.
- Erasure removes plaintext projections and destroys the corresponding Writ content key.

### Resilience

- Messaging remains available during Writ, Ship's Log, or search failure.
- Projection lag is measured and visible.
- Payment and role reconciliation are replay-safe.
- A partial Ship-creation transaction converges or rolls forward without a discoverable unauthorized room.

### Usability

- Users can always tell Managed from Sealed before sending or paying.
- Users can distinguish directory visibility from join permission.
- Users can distinguish Harbor Ships from Ocean Ships, and every cross-Harbor group conversation appears in the Ocean rather than inside multiple Harbors.
- A person can leave or pause an Eight without a public explanation.
- Contact requests never disclose a read receipt before acceptance.
- Correspondence never displays Letters and Messages together and reopens to the user's last mode.
- Every communication from outside the Rough Harbors ecosystem is persistently marked **External Matrix** and appears only in Letters, both as a pending request and after acceptance.
- Disabling external Matrix requests prevents new outside conversations, and the Rough Harbors client exposes no configurable general Matrix inbox.

## 21. Decisions still requiring product-owner confirmation

This design makes defaults so implementation can proceed, but the following are genuine owner-level choices:

1. Does the `8+` brand mean exactly eight, approximately eight, or eight plus a defined ninth role? This design chooses a target of eight with transition tolerance.
2. Are patrons and members mixed in Eights by default? This design chooses separate pools unless both Harbor policy and user preference allow mixing.
3. Are all Members and Patrons required to pay, or can scholarships and invited complimentary entitlements exist? This design allows them as entitlement sources.
4. Are processing fees absorbed by the 10% Rough Harbors share, or deducted before Eligible Gross Receipts? The 10%/20%/70% allocation itself is immutable; purchase copy must state the fee base plainly.
5. May a Harbor disable user redaction or set indefinite retention? This design says it may set policy only within platform privacy and legal limits and may not promise deletion from recipients.
6. Who governs the approved extension catalog in the open-source distribution? This design separates catalog review from local Harbor and user approval.

None of these questions requires a Matrix protocol fork. The client-audience boundary does require a non-bypassable Rough Harbors gateway or homeserver module; it cannot be implemented as client-side navigation alone.

## 22. Matrix compatibility notes and sources

This architecture relies on current Matrix capabilities rather than assumptions:

- Matrix permits custom namespaced room types, while `m.space` is the standardized Space type: [Matrix Client-Server API — Rooms and room types](https://spec.matrix.org/latest/client-server-api/).
- Matrix room versions 8 and later support restricted join rules, and current stable room-version guidance includes these features: [Matrix room versions](https://spec.matrix.org/latest/rooms/).
- Matrix power levels govern who can send message/state events and perform membership actions, but they are not a substitute for the Rough Harbors role and billing model: [Matrix Client-Server API — `m.room.power_levels`](https://spec.matrix.org/latest/client-server-api/#mroompower_levels).
- Standard event relationships cover edits, annotations, threads, and references: [Matrix Client-Server API — event relationships](https://spec.matrix.org/latest/client-server-api/#forming-relationships-between-events).
- History visibility controls access according to room state when an event is added; it does not erase copies already received: [Matrix Client-Server API — room history visibility](https://spec.matrix.org/latest/client-server-api/#room-history-visibility).
- Application services are passive and cannot prevent or modify events, which is why they are projection infrastructure rather than the authorization boundary: [Matrix Application Service API](https://spec.matrix.org/latest/application-service-api/).
- Matrix's user directory has minimum visibility behavior for users sharing rooms or in public/world-readable rooms. Rough Harbors therefore avoids public/world-readable Harbors in its closed first phase and implements contextual/exact-handle discovery in its own client: [Matrix Client-Server API — user directory](https://spec.matrix.org/latest/client-server-api/#user-directory).

Standard Matrix event and identity compatibility does not by itself enforce the Rough Harbors product boundary. The requirement that ordinary Matrix clients cannot access Rough Harbors resources is a deliberate additional authorization rule implemented by the capability gateway or homeserver module described above.

## Final product statement

Rough Harbors should not be “Matrix with nautical names.” It should be a coherent layer of human-scale community, durable correspondence, explicit privacy, attributable knowledge, and fair payment built on Matrix's communication substrate.

The architecture succeeds when:

- the Cabin feels personal without duplicating data;
- the Eight creates belonging without leaking old cohorts;
- Ships make audience, privacy, and price obvious;
- the Ocean supports cross-Harbor groups without weakening single-Harbor Ship ownership;
- participating members and stewards can verify how money is divided;
- Renown preserves Matrix-compatible transport representations inside the Rough Harbors boundary;
- Writ provides provenance without making deletion dishonest;
- Memore gives each user an opt-in, typed Ship's Log without analyzing ordinary communication; and
- Harkness ensures that every service, extension, and administrator can do only what its role requires.

That is the version worth building.
