# Wholenest responsibility-aware Fleet promotion request

Status: requires direct human governance approval

## Purpose

Allow a Wholenest agent to submit an ordinary Fleet promotion intent for a candidate that is inside its assigned Harkness responsibility and has an independent review receipt. Harkness remains advisory. The root-owned Fleet broker remains the only activation authority and recomputes every material claim.

## Proposed protected change

Introduce a version-2 Linux promotion request alongside the current version-1 request. It adds:

- Stable principal identity and kind.
- Exact candidate digest.
- Responsibility grant digest.
- Independent review receipt digest.
- Compatibility receipt paths.

The broker must resolve the grant and review receipts from root-owned state, recompute the candidate Git diff, map create/modify/rename/delete to Harkness operations, and reject any uncovered resource. Caller-provided path lists are never authoritative.

Agent requests do not receive the authority Git directory, signing key, sudo access, deployment credentials, or a general-purpose privileged command. Protected bytes continue to require exact-byte human approval. Governance paths continue to require direct human approval and cannot use this route.

## Candidate public request

Wholenest emits `wholenest-fleet-promotion-request/1` with the following binding:

- `principal` → authenticated broker principal.
- `repository.baseRevision` → Fleet request base.
- `candidateRevision` → Fleet candidate ref.
- `candidateDigest` → frozen Wholenest candidate digest.
- `responsibilityGrantDigest` → root-owned grant lookup.
- `reviewReceiptDigest` → root-owned review lookup.
- `compatibilityReceiptPaths` → Fleet compatibility receipts.

## Protected paths requiring human authorization

- `fleet/src/linux-promotion-entry.ts`
- `fleet/src/promotion.ts`
- `fleet/src/model.ts`
- `fleet/schemas/**` for the closed request schema
- Relevant Fleet tests and Linux broker documentation

## Acceptance

- A human version-1 request retains existing behavior.
- An ordinary agent candidate with an in-scope exact diff, valid independent review, and passing consumer receipts can pass a dry run.
- Missing, expired, widened, replayed, stale, or tampered responsibility/review evidence fails closed.
- A changed byte after review invalidates the request.
- Protected bytes still require the existing exact-byte human route.
- Governance paths reject the agent route unconditionally.
- The agent account retains no promotion credentials or direct authority access.

No controller or schema change should be authored or activated until this proposal receives direct human approval under the repository governance policy.
