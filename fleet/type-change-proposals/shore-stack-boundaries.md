# Shore stack-boundary proposal

> The complete human-readable and normative build contract is
> [`shore-human-authoring-contract.md`](./shore-human-authoring-contract.md). This file
> remains the short protected-surface request; the detailed contract owns the exact
> records, retry model, identity transitions, security behavior, verification matrix,
> implementation sequence, and definition of done.

## Project need

Shore needs to turn an explicitly granted Writ corpus into exact-span evidence,
sealed probabilistic readings, append-only resolutions, and longitudinal
calibration. The application must never read arbitrary repository state or
silently substitute product-local versions of Writ, Sprint, Renown, Harkness,
or kernel concepts.

Four protected surfaces are required before Shore can be accepted as a stack
consumer:

1. the already pre-committed M6 `@soverain/sprint-core` interface in
   `specs/contracts/m6-interfaces.md` must be implemented and exported;
2. Writ needs public, content-addressed reads at a pinned revision, exact desk
   history, and exact-path commits so a read-oriented product never invokes Git
   directly; and
3. Renown needs a public append-version operation that owns registry updates,
   card encoding, drift annotation, and structural split/merge judgments, so
   Shore does not become a second encoder for `.rn` identity cards; and
4. the private `products/shore` package boundary and its six ArkType-derived
   records need human authorship or explicit classification outside the
   protected surface.

The current draft demonstrates a concrete authoring issue the human pass must
resolve: its ISO/digest/integer refinements are ArkType predicates, which
validate at runtime but are intentionally not convertible by ArkType's
`toJsonSchema()`. The accepted declarations must use JSON-Schema-expressible
ArkType constraints (or an explicitly reviewed schema projection) so the six
generated schemas are genuinely derived rather than handwritten mirrors.

The pre-committed M6 contract also needs a human adjudication before its demo
can be honest: it requires terminal `run_steps` rows to be immutable, requires
blocked/failed ordinals to re-execute in the same run, and pins a v1 table with
only one row per `(run_id, ordinal)`. That schema cannot retain the prior
terminal outcome while persisting a different resumed outcome. The draft
supports interruption resume and passed-step reuse without rewriting history;
blocked-to-passed durable resume needs an append-only attempt relation (or a
different explicitly ratified rule), not a hidden row replacement.

Finally, the private Shore draft is intentionally runnable through its CLI
source but does not yet have a human-authored public `src/index.ts`; its draft
package export map must not be treated as valid until the owner decides whether
Shore exposes a library root at all or is executable-only.

The Hearing record also needs one human-owned structural decision before the
Tide Table can honestly support split and merge. The current one-successor
`correction` shape can express clarification, narrowing, and widening, but a
Renown split requires a frozen source plus a `split-into` judgment naming two or
more declared successor handles, while a merge requires its explicit source
set and `merged-into` target. Encoding either as a renamed one-successor
version would create a structurally invalid identity card. The product draft
therefore fails closed on those two edit kinds and disables them in the UI;
the accepted protected schema must add explicit source/target handles and
their validation before those controls can be enabled.

The same lineage pass must cover the rest of the identity vocabulary promised
by the product contract. Renown has distinct semantics for renaming and for a
later contradiction; neither is representable by Shore's preliminary closed
`editKind` union. Those transitions must not be smuggled into `clarify` or a
resolution note. Likewise, resolving a sealed discriminating prediction from
future authorized evidence needs an explicit append-only relation rather than
overloading the original claim resolution. Until the protected shapes exist,
Shore displays competing predictions and queues later evidence but cannot call
their outcomes structurally resolved.

The executable draft currently demonstrates clarify/narrow/widen by composing
the public Renown scaffold with an append-only card update in the derived
corpus. That is useful acceptance evidence but is not an acceptable permanent
ownership boundary: the byte encoding, registry mutation, active-version
transition, and drift vocabulary belong to `@soverain/renown-identity`. Before
activation, replace the product-side writer with a public Renown operation that
returns the updated card/registry bytes or commits them through an injected Writ
surface, and add a compatibility fixture proving Shore emits no independent
Renown syntax.

The reading identity derivation also needs to be frozen by the human schema
pass. The draft seal correctly includes time, lineage, judge manifest, prompt
and output digests, scorer, coverage, and statements, but its preliminary
`readingId` is derived from only subject, grant, evidence digest, and statement
bytes. Two readings with identical claims and evidence but a different pinned
judge or generation event therefore produce different seals under the same
storage identity, which the immutable store correctly rejects as a collision.
The accepted record needs a non-circular content-addressed reading identity
that distinguishes every permitted sealed event (or must explicitly define
the narrower identity and a separate event key). This cannot be silently
changed in product code because it is part of the canonical record contract.

The grant and evidence records expose the same event-versus-content question
on a smaller scale. Their preliminary identities exclude `createdAt`, while
their immutable record bytes include it. The product now treats repeated
evidence extraction as an idempotent replay that preserves the first recorded
timestamp and treats an identical unrevoked grant request as an idempotent
replay. A revoked grant cannot be recreated under the same identity. The human
contract should decide whether these are content identities with a separate
observation/authorization event, or event identities that include time; the
current fail-closed behavior must not become an accidental permanent rule.

The M6 manifest has one more explicit verification question. Its content
digest intentionally excludes `frozenAt`, but `verifyManifest` currently checks
only that `frozenAt` is a string, not that it is the contract's UTC timestamp.
The draft mutation suite proves every field in the digest-bearing projection is
load-bearing; it cannot prove that changing the non-digested timestamp changes
the manifest identity because the frozen contract says the opposite. The human
M6 pass must either define `frozenAt` as non-identity event metadata and add its
runtime-format validation, or place it in a separately digested event envelope.

## Canonical guarantees affected

- Writ remains the sole owner of repository content, desk projection, history,
  staging, and commit mechanics.
- Sprint remains the sole owner of frozen execution manifests, deterministic
  gates, injected judgment, resumability, and proposal-only improvement.
- Shore imports only public `@soverain/*` entry points and does not mint a
  second authority for canonical stack types.
- Shore's product records remain distinct from the five canonical process
  sorts. They record consent, evidence, a reading, a resolution, a review pack,
  and calibration; none confers authority.

## Rejected non-type alternatives

- Product-side `git show`, `git log`, or `git commit` would bypass Writ's
  ownership and make the audit boundary fictional.
- A Shore-only run engine would fork Sprint and make frozen manifests
  incomparable with the stack.
- Local replicas of Writ or Sprint records would violate the single-authority
  rule and make future Fleet compatibility receipts meaningless.
- Keeping Shore's current demonstration-only Renown card writer would make the
  product a second identity encoder and is rejected for activation.
- Storing raw excerpts inside portable reading or review records would solve
  portability by weakening the privacy boundary.
- Treating corrections as in-place edits would destroy the original sealed
  assertion and its calibration history.

## Migration consequences

- Existing Writ callers are unaffected; the read/history/path-commit additions
  are additive and preserve current desk snapshots.
- M6 introduces a new package described by its existing binding contract. No
  current package changes its runtime behavior.
- Shore is private and local-only. It may be built only from the same Fleet
  activation candidate as its `@soverain/*` dependencies.
- The legacy single-file Mita artifact imports one-way as a `legacy` Shore
  reading. Quotations move into a local Writ ledger and are not re-exported by
  default.
- No resolution may automatically update Memore, Harkness, or any automation.

## Human action requested

In a human-only session, classify and author the exact protected changes,
review the initial protected-surface manifest, and ratify the resulting tree.
In particular, decide whether Shore's six application records belong on the
protected surface and confirm the additive Writ exports and M6 package export
map. Author the resolution-lineage shape needed for explicit split/merge source
and target handles. Agent approval or a hardware signature alone is not treated
as authorship.

## Acceptance experiment

Create two committed Writ desks containing distinct canaries and grant only
one. From a clean Fleet candidate, run Shore's end-to-end suite and assert that:

1. packet bytes, evidence, search results, judge fixtures, reading records, and
   review packs never contain the unselected canary;
2. every published claim joins to a pinned blob and exact byte span;
3. mutating any evidence, scorer, prompt, judge output, statement, manifest, or
   seal input rejects publication or changes the seal;
4. a failed or blocked Sprint resumes without re-running passed steps and
   without rewriting a terminal history row;
5. resolver-specific answers survive restart, duplicate imports are
   idempotent, and review-pack tampering is rejected; and
6. no resolution changes a Memore spectacle, Harkness scope, or executable
   action without a separate explicit user act.
