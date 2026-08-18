# Consent-gated protected dirty-baseline reconciliation

> **Status:** approved reconciliation method and README decision. All other
> protected and user-facing work remains pending exact-byte consent.
>
> **Repository:** `/Users/atlantic-01/dev/soverain2`
>
> **Authority boundary:** consent permits merging only the exact reviewed
> candidate. Push, deployment, promotion, and activation require separate
> authorization. Hardware-backed signing remains an activation requirement.

## 1. Decision and intended result

Preserve the current checkout as recovery evidence. Do not make a blanket
snapshot commit and do not discard or rewrite existing worktrees.

Reconciliation will classify every current path, compose coherent candidates
in an isolated integration worktree, and present each protected or user-facing
candidate to the human before it is merged. The review packet will contain the
complete exact diffs, a simple Markdown overview of other work, a summary of
user-visible effects, and verification evidence.

Only the frozen bytes to which the human explicitly consents may be merged.
Rejected or unreviewed bytes remain blocked. A changed base, byte, path list,
overview, or evidence digest invalidates consent and requires a new review.

## 2. What reconciliation will do

1. Record the current commit, refs, worktrees, status, tracked patch digest,
   untracked-file digest, and binary hashes before changing an owned path.
2. Preserve all dirty work and existing worktrees as recoverable evidence.
3. Classify each path by provenance, work line, protected or unprotected
   status, accepted/rejected/superseded disposition, and intended commit.
4. Before merging protected or user-facing changes, show the human the
   complete exact diffs, a simple Markdown overview of work done elsewhere,
   affected functionality, and current verification results. Merge only the
   frozen bytes to which the human explicitly consents.
5. Record each consent against the candidate base, exact path set, old and new
   blob identities, patch digest, overview digest, and evidence digest.
   Unapproved, rejected, or subsequently changed bytes remain blocked.
6. Replay compatible implementation only after its required contract and
   public boundary have been consented to.
7. Preserve useful behavior when exact candidate bytes are superseded.
8. Record every rejection and supersession instead of silently deleting it.
9. Run protected-surface, stack, parity, source/distribution, and
   impacted-consumer gates against one clean canonical candidate.
10. Allow activation only from a clean, ratified tree with current receipts and
    the separately required hardware-backed authorization.

## 3. What reconciliation will not do

- It will not run `git add -A` or create a mixed snapshot commit.
- It will not treat a clean Git status, human consent, or a signature as proof
  that the implementation is correct.
- It will not merge any byte that was not included in the displayed candidate.
- It will not reuse consent after any reviewed input or output changes.
- It will not reset, clean, delete, overwrite, or rewrite the dirty checkout.
- It will not silently fold concurrent work into another work line.
- It will not activate Fleet, publish Shore, deploy Darksight, provision the
  Linux control plane, push a branch, or promote an epoch.
- It will not describe current Harkness enforcement as an operating-system
  sandbox.
- It will not treat historical verification claims as fresh evidence.
- It will not call the present repository test state green.
- It will not allow a product, consumer, deep import, vendored copy, or compiled
  artifact to become an independent Soverain authority.

## 4. Required informed-consent packet

Every protected or user-facing candidate must be frozen before review. Its
`protected-approval-v1` packet contains:

- canonical repository identity;
- base commit and tree;
- candidate commit or tree;
- exact changed-path list;
- old and new Git blob IDs for every changed path;
- canonical binary patch SHA-256;
- Markdown overview SHA-256;
- verification-evidence SHA-256;
- approval timestamp;
- current task reference when available;
- the exact affirmative human response; and
- an explicit statement that consent permits merge but not activation.

The merge gate rejects missing, ambiguous, partial, stale, expired, replayed,
wrong-repository, wrong-base, wrong-path, wrong-blob, wrong-patch, or
wrong-evidence consent. Any post-review byte change requires a new packet and a
new human response.

The human sees:

1. the complete unabridged diff for every protected path;
2. the complete unabridged diff for every other user-facing path;
3. a short plain-English explanation of all remaining changes;
4. a list of user-visible behavior added, removed, or deferred;
5. test, build, parity, and consumer-gate results; and
6. the exact candidate digest named in the approval prompt.

Independent review remains required. It checks scope, preserved guarantees,
tests, compatibility, security, reliability, privacy, rollback, source/dist
parity, and omitted effects. Its pass result is evidence, not human consent.

## 5. Current repository evidence

At the time this revision was prepared:

| Evidence | Value |
|---|---|
| Branch | `main` |
| Current commit before plan revision | `35a551c8de3c9aff82637c9e00df0e70cf3c87cb` |
| `origin/main` and historical README base | `a73204ee03addb5d861dc03a2dd954a1ddf82b64` |
| Ahead/behind before plan revision | `+250 / -0` |
| Modified tracked files | 36 |
| Nonignored untracked files | 180 |
| Total dirty files | 216 |
| Staged changes | 0 |
| Tracked textual delta | 2,181 insertions, 1,344 deletions |
| Prior full-suite result | 1,414 passing, 3 failing, 1 skipped |

The three failures remain:

1. M4 rejects the five unratified Writ root exports `commitPaths`,
   `deskHistory`, `readBlobText`, `snapshotDeskAt`, and `stagedEntries`.
2. Shore `legacy-server-ui.test.ts` fails with `EADDRINUSE` on `listen(0)`.
3. Shore `judge-clean-room.test.ts` fails with `EADDRINUSE` on `listen(0)`.

The skipped test is the Darksight/public-Renown-LSP shared hover trace. A clean
Linux run, clean-checkout replay, source/artifact parity, and current
impacted-consumer receipts remain outstanding.

Existing worktrees and branch refs remain recovery evidence and must not be
rewritten during reconciliation. `feature/renown-local-ai` remains a separate
17-commit line and must land before Shore after its own consent packets pass.

## 6. Approved README decision

The human approved the complete `README.md` delta from parent
`a73204ee03addb5d861dc03a2dd954a1ddf82b64` to commit
`31818d22079810f7eb463b75d15b08b60c9a5d89`.

| Identifier | Approved value |
|---|---|
| Path | `README.md` |
| Baseline Git blob | `2fb15280f413ce35d12457c164eb0eb2f91e3f2e` |
| Resulting Git blob | `180dd353a87a640c78e626c0afc986f864d44284` |
| Binary patch SHA-256 | `3d590e18b38d28dc9d47cf8b60dd96733b8e1a610db32e25a2e31aa01f70a779` |
| Resulting file SHA-256 | `27d7d424c898a507d5b6a96637d554af85c49f02c2f6be5d7d671902de5256b4` |

That commit is already an ancestor of current `main`, and `README.md` still has
the approved resulting blob. Reconciliation therefore retains it. It does not
create a redundant merge or cherry-pick.

The approval covers the complete path-level README patch, including the
five-coordinate process model, open-coordinate constraints, `enact()` defaults,
Writ audit loop, Renown authority composition, Memore relationship, casing
rules, and Sprint evaluator model. It does not approve the co-committed
`soverain-design-review.md` or any other work line.

The exact patch is reproducible with:

```sh
git diff --binary \
  a73204ee03addb5d861dc03a2dd954a1ddf82b64 \
  31818d22079810f7eb463b75d15b08b60c9a5d89 -- README.md
```

## 7. Normative Renown status

There is no current byte change to:

- `specs/normative/renown-spec-1.0.md`
- `specs/normative/renown-types-1.0.md`

The exact unified diff is empty. Their current SHA-256 values are:

| File | SHA-256 |
|---|---|
| `renown-spec-1.0.md` | `3a9e9c5a6fa731f04d12f314f411a309efbd86cc7f2f4f11ae378f809597d185` |
| `renown-types-1.0.md` | `94a05d515de78786d3b12af96afe665cf124dcd92c1cdbedd5aea4f5ec16a3ca` |

The case-aware lexeme-family document is a proposal for future review, not an
approved normative change. It requires a separate frozen candidate showing all
affected grammar, declarations, validators, encoders, exports, goldens,
conformance assertions, and consumer effects.

## 8. User-facing and operational work overview

### Renown VS Code and `.rnd`

The draft makes hover informative for all parsed rags, adds missing-definition
repair, moves definitions into a Secondary Side Bar, permits inline meaning
authoring, raises the VS Code floor, and replaces hidden immutable `.rnd/`
generations with Git-pinned manifests and visible `.rn` heads. The packaged
VSIX also changes. None of these dirty bytes is approved yet.

ADR-0019 is intended to supersede ADR-0015 §4. If consented, only the Git-pinned
design lands; incompatible hidden-generation mechanics are recorded as
superseded rather than committed as current behavior.

### Shore

The draft is a loopback-only advisory application with desk-scoped grants,
exact evidence spans, reviewed model egress, sealed readings, append-only
corrections, claims-first export, and scorer/domain calibration. It does not
provide hosted tenancy, automatic memory, native Harkness containment,
synchronization, telemetry, schedules, or automatic execution promotion.

Shore is not approved or launchable yet. Its record meanings, identities,
schemas, validators, package boundary, Renown transitions, Sprint retry model,
privacy behavior, and two failing server tests must be resolved in later
consent packets.

### Writ

The draft adds exact UTF-8 blob reads, historical desk snapshots and history,
staged-entry inspection, and exact-path commits. Those five proposed exports
are the cause of the current M4 failure. They remain blocked pending a complete
contract and implementation diff with hostile staging and invalid-UTF-8 tests.

### Sprint

The draft adds deterministic frozen manifests, injected spawners and judges,
run/step persistence, retries, evidence collection, and gate evaluation. Its
terminal-history model is internally inconsistent because retries can replace
a row keyed by run and ordinal. A consentable candidate must use immutable
invocations and append-only attempts and must decide whether `frozenAt` is
identity-bearing or event metadata.

### Renown `.rnd` package

The draft supplies Git-pinned document manifests, stable sequence identities,
visible heads, append-only revision refs, compare-and-swap publication,
split/merge lineage, and legacy migration. Its current deep import of
`renown-core/src/index.ts` violates the canonical public-root rule and cannot
land unchanged.

### Darksight

The draft provides a shared monochrome Renown interface for Tauri and VS Code,
a local JSON-RPC service, capability inventory, repair, and parity receipts.
Fourteen capabilities are still product-owned, and the shared hover trace is
skipped. Darksight cannot be certified until its shared workbench boundary,
manifest, registry, parity evidence, and protected debt receive consent and
pass clean verification.

### Fleet and Linux candidate builder

The draft inventories consumers, verifies them read-only on Linux, applies
protected/stack/parity/artifact gates, isolates credentials, and prepares
candidate promotion. It is not trusted for activation yet. Candidate-aware
snapshots, compatibility receipt v2, offline dependency use, digest-pinned
verification, recoverable promotion, lock/journal fault injection, replacement
ref defenses, and Shore registration remain required.

### Root integration and concurrent proposals

Root lockfiles, dependency registry, status, architecture, decisions, scripts,
and ignores mix several work lines and must be split by owner. Concurrent
prose proposals remain separate review inputs. Their presence must change the
evidence digest and must never be folded silently into an older consent packet.

## 9. Current dispositions

### Accepted and retained

- The exact README path-level change identified in section 6.
- Evidence-first reconciliation with modular replay.
- Exact-diff task consent, bound to the frozen candidate digest, for every
  protected surface.
- Independent review and all clean-candidate activation gates.
- Local-AI before Shore; local-AI retains ADR-0020 and Shore uses ADR-0021.

### Pending exact-byte consent

- Protected governance and consent-gate implementation.
- Renown v0.5 ADRs, contracts, schemas, package boundaries, conformance, UI,
  and VSIX.
- Local-AI protected and implementation lines.
- Writ additions, Sprint M6a, Renown transitions, Shore, Darksight, Fleet, and
  Linux bootstrap candidates.
- The case-aware Renown lexeme-family proposal.

### Rejected

- A blanket dirty-tree snapshot commit.
- Treating every current byte as required to land.
- Product-local or consumer-local canonical Soverain authorities.
- Deep imports, vendoring, copied canonical types, or symlink workarounds.
- Consent to a plan or future implementation as consent to unknown bytes.
- Reusing consent after the candidate or evidence changes.
- Treating merge consent as push, deployment, promotion, or activation
  authorization.

### Superseded when the matching candidate is consented

- ADR-0015 §4 and hidden-generation `.rnd/` mechanics by ADR-0019's Git-pinned
  visible-head design.
- Candidate bytes that are replaced by a consented contract while their useful
  behavior, provenance, and rejection rationale remain recorded.

## 10. Modular reconciliation sequence

1. Finish the consent-gated policy and Fleet receipt candidate.
2. Show its exact protected/user-facing diffs and evidence; merge only after
   matching human consent.
3. Create the clean `codex/shore-first-fleet-synthesis` integration worktree
   from the then-current `main`; leave dirty and existing worktrees untouched.
4. Record a disposition and destination for every dirty path.
5. Recompose Renown v0.5 into separate contract, engine, LSP, editor, docs, and
   artifact candidates; present protected and user-facing packets before merge.
6. Replay the 17 local-AI commits onto the reconciled baseline, preserving
   provenance while separating ADR-0020 and protected consent.
7. Reserve Shore ADR-0021 and present the Writ, Renown, Sprint M6a, and Shore
   contracts before implementation merges.
8. Build Shore in launch order: Writ history/exact commits; Renown transitions;
   Shore protocol/store; Shoreline/Soundings; Sprint M6a; Sealed Reading;
   Hearing; Tide Table and HTTP/security/accessibility hardening.
9. Harden Fleet with candidate snapshots, receipt v2, offline verification,
   recoverable promotion, scanner fixes, Git baseline defenses, and Shore as a
   first-class deployable.
10. Reconcile the roadmap and run five clean-checkout Shore demonstrations.

Every commit stages only owned paths and leaves them clean. No push,
deployment, promotion, or activation is part of this sequence.

## 11. Verification and acceptance

For every candidate:

- focused unit and property tests;
- hostile mutation and scope tests;
- package typecheck and export-map checks;
- Node source-to-`dist` smoke tests;
- exact diff and staging hygiene;
- generated-schema check mode where applicable;
- independent audit; and
- a content-addressed consent packet before merge.

At phase boundaries run full `bun test`, `tsc -b --force`, build health, the
relevant checkpoint demonstration, and a fresh clean-checkout replay.

Consent-gate hostile tests cover stale bases, changed bytes, omitted
user-facing paths, path expansion, partial approval, ambiguous replies, replay,
wrong-repository receipts, digest mismatch, dirty staging, symlink/ignored-file
escapes, and attempts to use merge consent for activation.

Final Shore acceptance still requires zero test failures, the Linux parity
case executed rather than skipped, all five demonstrations, generated-schema
parity, full source/distribution parity, current impacted-consumer receipts, a
ratified protected manifest, and a clean authority checkout.

## 12. Human review states

The workflow distinguishes four decisions:

1. **Intent review:** permission to prepare a candidate; not merge consent.
2. **Exact-byte consent:** approval of the displayed frozen digest and paths.
3. **Merge authorization:** permission to place only those bytes into the
   canonical integration history.
4. **Activation authorization:** a separate hardware-backed action after all
   gates and receipts pass.

The README change in section 6 has exact-byte consent and merge authorization.
Because it is already in `main`, its required action is retention. Every other
protected or user-facing work line remains at intent review or earlier.

If consent is rejected or absent, the candidate remains unchanged and
unmerged. If only part is approved, only a coherent candidate whose path set
exactly equals the approved set may merge; otherwise it must be split and
reviewed again.

## 13. Reproduction commands

```sh
cd /Users/atlantic-01/dev/soverain2

git status --short
git status --branch --porcelain=v2
git worktree list --porcelain
git rev-parse HEAD
git rev-parse origin/main
git rev-list --count origin/main..HEAD

git diff -- README.md \
  specs/normative/renown-spec-1.0.md \
  specs/normative/renown-types-1.0.md

git diff --binary \
  a73204ee03addb5d861dc03a2dd954a1ddf82b64 \
  31818d22079810f7eb463b75d15b08b60c9a5d89 -- README.md

git rev-parse \
  a73204ee03addb5d861dc03a2dd954a1ddf82b64:README.md
git rev-parse \
  31818d22079810f7eb463b75d15b08b60c9a5d89:README.md

git diff --binary | shasum -a 256
git ls-files --others --exclude-standard -z |
while IFS= read -r -d '' repo_path; do
  printf '%s\0' "$repo_path"
  shasum -a 256 -- "$repo_path"
done |
shasum -a 256
```

## 14. Final boundary

The safe result is not merely a clean tree. The safe result is a recoverable
history in which every protected and user-facing candidate was completely
disclosed, independently reviewed, explicitly consented to, content-bound,
and verified; every rejection and supersession is recorded; and only one
clean, receipt-compatible candidate can reach the separately controlled
activation path.

The approved README blob is retained. The remaining dirty checkout is evidence
and development material, not an activated fleet authority.
