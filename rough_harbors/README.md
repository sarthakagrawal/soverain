# Rough Harbors

## Proposal

Rough Harbors is a fork of Matrix that uses Harkness, Writ, Renown, and Memore. Harkness provides security and access control. Writ tracks messages, letters, posts, and other writings in a single library for each harbor or space. Renown is the backend format for written content, which is compiled to Markdown before it is served to users. Memore is used only for explicit Ship's Log entries; it does not automatically extract or track the ideas expressed in ordinary communications.

## Cabin and correspondence

Each user's Cabin has one communications section called **Correspondence**. People can send either **letters** or **messages**. Correspondence can display letters or messages at a given time, but never both at once. It opens to whichever of those two views the user last saw.

Within Correspondence, users can select a person and see their communications and shared conversations across the rooms and spaces in which both people have participated. They can filter this material by harbor, space, room, or other collection. Contact notes and contact-specific navigation belong inside Correspondence rather than in a separate Cabin section.

A patron's Cabin is called a **Berth** in the UI and follows the same correspondence rules.

## Ship's Log and Memore

The Cabin also has a **Ship's Log** section. Each harbor exposes the subset of the user's Ship's Log that belongs to that harbor, including entries sourced from its Eight and its other ships.

Every Ship's Log entry is a Memore object that follows the Soverain type system. Rough Harbors exposes the two parts documented for a Memore Spectacle through these user-facing fields:

- **Position** represents the Spectacle's deterministic guarantee.
- **Remarks** are the Spectacle's free-form natural-language guidance about that position.

Rough Harbors does not introduce other kinds of memory or infer memories from user activity. Memore is strictly opt-in: a Memore object is created only when a user writes a Ship's Log entry or explicitly saves a message to the Ship's Log.

A user can save any message from anywhere in the Rough Harbors ecosystem to their Ship's Log. The saved entry retains the message and its source provenance; it is not automatically interpreted. It appears in the Cabin's Ship's Log and, when the source belongs to a harbor, automatically appears in the Ship's Log view for that harbor.

## Harbors, Eights, and ships

Harbors are subject-matter spaces with their own ships. A **ship** is a room. Ships may be invite-only, discoverable, or private one-person rooms for notes. A discoverable ship may admit all members and patrons, members only, or patrons only.

At the top of each harbor, a user has one room called **8+**, or their **Eight**, for that harbor. A user may belong to only one Eight within a harbor at a time. Eight membership is determined by the harbor: initially by the founder of Rough Harbors, and eventually by the head steward of that harbor. Users may opt to leave an Eight, but they do not assign themselves to one; any placement or change remains a harbor decision.

Members can create ships at will. Patrons can participate in ships that are accessible to patrons, and a harbor's members decide whether patrons may have their own ships. Every harbor includes a default room where patrons can request a new ship, which a member must create.

## Membership and payments

Harbors have members, patrons, and a stewardship team. Members and patrons pay for access to a harbor. Members who create ships accessible to patrons may charge for those ships. The distributable revenue from a paid ship is split as follows:

- **10% to Rough Harbors.** This platform share applies in every harbor.
- **20% to the harbor's stewardship team.** The team allocates this pool among its steward accounts.
- **70% to the paid ship's participating-member pool.** Every participating member receives a configured percentage, with a minimum of 1% of the total transaction for each such member.

Every account with stewardship privileges in a harbor must receive at least 1% of the stewardship team's 20% pool. An account cannot hold stewardship privileges with a zero allocation.

When the Rough Harbors founder also founds and solely stewards a harbor, they receive both the 10% Rough Harbors share and the entire 20% stewardship share, for 30% total. In a harbor they do not steward, they receive only the 10% Rough Harbors share. If they are one steward among several, they receive the platform share plus their valid allocation from the stewardship pool. Future harbors may have stewardship teams that include the founder or exclude them entirely.

## Matrix interoperability

People with existing Matrix accounts can access Rough Harbors through the Rough Harbors app. The downloadable Rough Harbors app is a Matrix client restricted to Rough Harbors usage; it is not a configurable general-purpose Matrix inbox.

Messages arriving from Matrix accounts outside the Rough Harbors ecosystem are handled as follows:

- They appear only in the **Letters** view of Correspondence.
- They begin as conversation requests and require explicit acceptance before the conversation proceeds.
- The UI clearly marks every communication and account that originates outside Rough Harbors.
- A Rough Harbors user may disable conversation requests from accounts outside the Rough Harbors ecosystem entirely.

A Rough Harbors account may also be used with the wider Matrix ecosystem, but a general Matrix client cannot be used to access Rough Harbors spaces or Rough Harbors-only functionality. Rough Harbors does not offer configurable access to ordinary Matrix messages inside its UI beyond the limited external-letter request flow above. In this sense, Rough Harbors is a strict superset of Matrix: it retains controlled Matrix interoperability while imposing additional product, membership, provenance, and access rules.

## Federation and the Ocean

Federation never makes a harbor-bound ship belong to more than one harbor. A ship assigned to a harbor has exactly one harbor, even when that harbor federates with others.

Group conversations among patrons or members of different harbors may exist in a separate space called the **Ocean**. The Ocean shows the user all ships they belong to that are not confined to a single harbor. These are Ocean conversations, not ships jointly assigned to multiple harbors, so the one-harbor invariant remains intact.

## Discovery

Members and patrons may send letters or messages to people in harbors they do not belong to when they know the recipient's handle. Rough Harbors has no default global user-discovery directory. Posting in a ship makes a user discoverable to everyone who can access that ship, and those people may then contact them subject to the correspondence and external-request rules above.

Outside extensions must be explicitly approved. Matrix interoperability is limited to the behavior defined in this proposal; it does not grant outside clients access to Rough Harbors itself.
