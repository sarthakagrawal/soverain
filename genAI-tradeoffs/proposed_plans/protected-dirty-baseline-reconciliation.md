# Protected dirty-baseline reconciliation approval plan

> **Status:** approval plan only. This document does not authorize an agent to edit, stage, commit, sign, merge, activate, promote, deploy, or discard anything.
>
> **Repository:** `/Users/atlantic-01/dev/soverain2`
>
> **Evidence boundary:** this plan uses only `/Users/atlantic-01/dev/soverain2/AGENTS.md`, `/Users/atlantic-01/dev/soverain2/genAI-tradeoffs/analyses/protected-dirty-baseline-reconciliation.md`, and repository/Git evidence needed to inspect the current checkout.
>
> **Inspection effect:** no protected or product file, index entry, ref, worktree, or ignored artifact was changed while preparing this plan.

## 1. Decision requested

Preserve the current checkout as byte-level recovery evidence. Do not make a blanket commit.

The human owner should then create a separate, human-authored protected baseline in a human-only session. Only after that baseline is reviewed, ratified, and signed may agents replay unprotected implementation work into small, separately reviewable commits.

Approval of this plan means approval of that sequence. It is not approval of any current protected byte and is not permission for an agent to implement a protected change.

## 2. What reconciliation will do

If the human owner later authorizes execution, reconciliation will:

1. Record the exact current `HEAD`, branch refs, worktrees, status, tracked patch digest, untracked-file digest, binary hashes, and file inventory before any mutation.
2. Preserve every current work line and every existing worktree as recoverable evidence.
3. Classify each path by provenance evidence, work line, protected or unprotected status, accepted/rejected/superseded disposition, and intended commit destination.
4. Require the human owner to personally author the protected baseline in a human-only session.
5. Require separate human decisions for the root `README.md` canonical-type text, Renown language proposals, public package boundaries, public exports, schemas, validators, encoders, conformance assertions, signer policy, authority policy, and protected-surface manifest.
6. Replay only unprotected implementation after the protected baseline exists.
7. Preserve useful behavior when exact candidate bytes are superseded.
8. Record rejected paths and superseded designs instead of silently deleting or laundering them.
9. Run stack, parity, protected-surface, and impacted-consumer gates from one clean canonical candidate.
10. Permit activation only from a clean, ratified, signed tree with matching receipts.

## 3. What reconciliation will not do

Reconciliation will not:

- run `git add -A` or make one snapshot commit;
- treat a clean `git status` as proof of authorship or correctness;
- treat a signature as proof that the signer personally authored the protected decision;
- convert agent-authored protected bytes into human-authored bytes by approval, signing, cherry-picking, or copying;
- reset, clean, delete, overwrite, or rewrite the current dirty checkout;
- alter or merge any existing worktree automatically;
- guarantee that every current byte will land;
- activate Fleet, deploy Darksight, publish Shore, install the Linux control plane, or promote a fleet epoch;
- run sibling repository code on macOS;
- describe current Harkness enforcement as an operating-system sandbox;
- treat static verification claims in repository documents as fresh test results;
- call the present test state green;
- implement the case-aware Renown proposal before an exact human-authored normative patch exists;
- accept `packages/renown-rnd/src/index.ts` as-is while it deep-imports `../../renown-core/src/index.ts`;
- allow products or consumers to become independent Soverain authorities; or
- infer that a dirty path is safe merely because the unratified draft manifest does not match it.

## 4. Current Git evidence

| Evidence | Current value |
|---|---|
| Branch | `main` |
| Evidence `HEAD` before this plan's store commit | `be41c148a8af47fea35e301ba0a8c94fdd433c76` |
| `HEAD` parent | `0ffa8306fe4e39669864e86c15969bc9ea27eb52` |
| `HEAD` author/committer | `0f <ariel@t0f.org>` |
| `HEAD` timestamp | `2026-08-18T13:42:38-04:00` |
| `HEAD` subject | `find-tradeoffs: record feedback for local-ai-before-shore-integration` |
| Recent history | The latest eight commits are tradeoff additions or feedback records |
| `origin/main` and merge base | `a73204ee03addb5d861dc03a2dd954a1ddf82b64` |
| Ahead/behind before this plan's store commit | `+246 / -0` |
| Modified tracked files | 36 |
| Untracked files, recursively | 178 |
| Total dirty files | 214 |
| Staged changes | 0 |
| Tracked textual delta | 2,181 insertions, 1,344 deletions |
| Draft-manifest protected files | 35 |
| Other files requiring classification | 179; absence from the draft manifest is not a safety decision |
| Tracked binary | `/Users/atlantic-01/dev/soverain2/products/renown-vscode/renown-vscode.vsix` |
| Tracked patch SHA-256 | `8b2d909ba4aed378ea981a21d954e67ea154c04dadd7088266f1a01cf7e337e5` |
| Latest untracked path-and-content manifest SHA-256 | `8e88108983d2f3a2dd4fd67b5e986f59ffe9c99f83590e2f15ff06d01180fb3` |

The candidate manifest’s count of 35 protected files is only a lower bound. `/Users/atlantic-01/dev/soverain2/fleet/config/protected-surface.manifest.json` says `"humanRatified": false`, so it cannot be used to declare all other files safe. For example, `/Users/atlantic-01/dev/soverain2/products/shore/src/contracts.ts` contains draft record declarations and validators, and `/Users/atlantic-01/dev/soverain2/products/shore/src/canonical.ts` contains canonical encoding work. Both require human classification even though the preliminary glob list does not select them.

### Existing worktrees

All four existing worktrees are evidence and must be preserved unchanged during reconciliation.

| Worktree | Commit | Branch |
|---|---|---|
| `/Users/atlantic-01/dev/soverain2` | `be41c148a8af47fea35e301ba0a8c94fdd433c76` | `main` |
| `/Users/atlantic-01/dev/soverain2/.worktrees/89fda8af-4330-4cef-bcfd-a57bbe10e4c9` | `b5cb610b5eb5091be80209a4c5cefeda4a1fb994` | `task/89fda8af-4330-4cef-bcfd-a57bbe10e4c9` |
| `/Users/atlantic-01/dev/soverain2/.worktrees/c02ca4f7-2fc7-4dd7-a332-4500ed326e75` | `90601194b9d2cfdcbeef7e1b8d2a85e985cf98cc` | `task/c02ca4f7-2fc7-4dd7-a332-4500ed326e75` |
| `/Users/atlantic-01/dev/soverain2/.worktrees/renown-local-ai` | `fb2542a1b45ad25294b1bb31470c0a03bc5b6948` | `feature/renown-local-ai` |

The `feature/renown-local-ai` branch diverges from `main` at `28f151d6d472d35c2b41e265f0fc928c7794d390`; `main` has 14 commits after that point and the feature branch has 17. It is not part of the 214-file dirty layer.

## 5. Current verification state

An independent full run of:

```sh
cd /Users/atlantic-01/dev/soverain2
bun test
```

on 2026-08-18 produced:

- **1,414 passing**
- **3 failing**
- **1 skipped**
- **1,418 tests**
- **131 test files**

The three failures are exactly:

1. The frozen M4 export check rejects the five unratified Writ root exports: `commitPaths`, `deskHistory`, `readBlobText`, `snapshotDeskAt`, and `stagedEntries`.
2. `/Users/atlantic-01/dev/soverain2/products/shore/test/legacy-server-ui.test.ts` fails with `EADDRINUSE` while trying to `listen` on port `0`.
3. `/Users/atlantic-01/dev/soverain2/products/shore/test/judge-clean-room.test.ts` fails with `EADDRINUSE` while trying to `listen` on port `0`.

The skipped test is the Darksight/public-Renown-LSP shared hover trace.

This is not a green suite. The M4 failure is a deliberate protected-boundary signal, but it is still a failing test. The two Shore failures may be environmental port-allocation failures, but they have not been cleared by a clean Linux run and cannot be discounted in an approval decision. Full Linux parity, source–artifact parity, clean-checkout verification, and impacted-consumer receipts remain outstanding.

## 6. Work-line inventory and provenance

The following disjoint groups cover all 214 dirty files.

### 6.1 Policy, proposals, and static reports — 13 untracked files

- `/Users/atlantic-01/dev/soverain2/AGENTS.md`
- `/Users/atlantic-01/dev/soverain2/fleet/reports/**`
- `/Users/atlantic-01/dev/soverain2/fleet/type-change-proposals/README.md`
- `/Users/atlantic-01/dev/soverain2/fleet/type-change-proposals/case-aware-renown-lexeme-families.md`
- `/Users/atlantic-01/dev/soverain2/fleet/type-change-proposals/darksight-renown-workbench.md`
- `/Users/atlantic-01/dev/soverain2/fleet/type-change-proposals/shore-human-authoring-contract.md`
- `/Users/atlantic-01/dev/soverain2/fleet/type-change-proposals/shore-stack-boundaries.md`

The proposals identify themselves as prose-only and human-action-required. The reports identify themselves as static read-only scans generated on 2026-08-18. They do not constitute dynamic Linux receipts.

`case-aware-renown-lexeme-families.md` appeared concurrently during this review. It is a separate, not-yet-reviewed work line. Its presence changes the current untracked manifest digest, but it does not change the root README or frozen normative Renown files.

Disposition:

- Preserve the proposals and reports as evidence.
- Human-author `AGENTS.md` and the final protected policy.
- Do not mistake a proposal for an accepted contract.
- Review the case-aware proposal separately from the dirty implementation lines.

### 6.2 Fleet Fabric and Linux builder — 63 untracked files

- `/Users/atlantic-01/dev/soverain2/bootstrap-linux.sh`
- `/Users/atlantic-01/dev/soverain2/bootstrap/**`
- `/Users/atlantic-01/dev/soverain2/fleet/README.md`
- `/Users/atlantic-01/dev/soverain2/fleet/config/**`
- `/Users/atlantic-01/dev/soverain2/fleet/fixtures/**`
- `/Users/atlantic-01/dev/soverain2/fleet/linux/**`
- `/Users/atlantic-01/dev/soverain2/fleet/migration-packets/**`
- `/Users/atlantic-01/dev/soverain2/fleet/src/**`
- `/Users/atlantic-01/dev/soverain2/fleet/test/**`
- `/Users/atlantic-01/dev/soverain2/fleet/tsconfig.json`

Functional intent:

- static sibling-project inventory on macOS;
- read-only Linux consumer verification;
- protected-diff, stack, parity, artifact, and promotion gates;
- root-owned systemd broker and candidate worktrees;
- pinned Node, Bun, Codex model, and tool integrity;
- credential isolation;
- compatibility receipts; and
- fast-forward fleet promotion.

Protected or control-plane paths include the authority, signer, and protected-surface files; promotion/runtime entry points; receipt, artifact, gate, verify, and protection code; Linux broker scripts; and systemd units.

Disposition:

- Preserve as a candidate work line.
- Human-author and ratify control-plane authority, signer, protected-surface, and promotion boundaries.
- Replay ordinary scanner/report/test implementation only after that boundary exists.
- Do not provision or activate from this checkout.

### 6.3 Darksight and parity machinery — 42 untracked files

- `/Users/atlantic-01/dev/soverain2/fleet/darksight/**`
- `/Users/atlantic-01/dev/soverain2/products/darksight/**`

Functional intent:

- one monochrome Renown interface shared by a Tauri application and VS Code;
- a local newline-delimited JSON-RPC service;
- corpus containment, symlink, and Workspace Trust checks;
- capability inventory, reconciliation, repair, and parity receipts;
- twenty-one Renown command capabilities and eight settings in the candidate catalog; and
- release blocking for fourteen capabilities still owned inside the VS Code product.

Current verification caveat: the Darksight/public-Renown-LSP shared hover trace is the one skipped test in the fresh full-suite result.

Disposition:

- Preserve product presentation and adapter work.
- Reject certification in the current state.
- Human must decide and author `@soverain/renown-workbench`, the Darksight product manifest, capability identities, schemas, effects, public entry point, and release enforcement.
- Agents may later replay non-protected adapters, views, and tests.
- No compatibility receipt may be issued while protected debt remains or the shared hover trace is unverified.

### 6.4 Shore — 27 untracked files

- `/Users/atlantic-01/dev/soverain2/products/shore/**`

Functional intent visible to users:

- loopback-only local application;
- grants limited to named Writ desks;
- exact blob/path/UTF-8-span evidence;
- packet-digest approval before optional model egress;
- sealed readings and deterministic support scores;
- resolver-specific append-only corrections;
- claims-only review export by default;
- per-excerpt evidence opt-in;
- calibration segmented by scorer, domain, coverage, and resolver;
- no automatic Memore, Harkness, or execution promotion;
- split and merge disabled; and
- macOS enforcement labelled advisory.

The dirty Shore documents contain older verification claims: 425 selected Shore/Sprint/Writ/Renown tests passing, a clean Writ/Sprint/Shore TypeScript build, a five-build demo passing, and a repository-wide result of 1,392 pass / 1 fail. Those numbers are historical claims embedded in the dirty documents. They are not the current full-suite result.

The fresh independent full-suite result is 1,414 pass, 3 fail, and 1 skip. Its two Shore failures are `legacy-server-ui.test.ts` and `judge-clean-room.test.ts`, both with `EADDRINUSE` on `listen(0)`. The Shore work line therefore cannot be described as fully green or clean-checkout verified.

Protected questions remain:

- six Shore record meanings;
- content identity versus event identity;
- generated JSON Schemas;
- reading identity;
- grant/evidence timestamps;
- rename, contradiction, split, merge, and prediction-outcome relations;
- public Renown append-version ownership;
- public package surface; and
- Sprint retry history.

Disposition:

- Preserve the executable draft as evidence.
- Reject activation.
- Human must author or reject the protected record and package boundary.
- Product-side Renown card encoding is demonstration-only and must not become permanent authority.
- Reproduce and clear both Shore port failures in the clean Linux candidate before acceptance.

### 6.5 Sprint core — 16 untracked files

- `/Users/atlantic-01/dev/soverain2/packages/sprint-core/**`

Functional intent:

- deterministic frozen manifests;
- injected judges and spawners;
- recorded judgment fixtures;
- run and step persistence;
- retry/resume behavior;
- proposal-only improvement;
- evidence collection and gate evaluation.

Protected files selected by the preliminary manifest include `packages/sprint-core/package.json`, `src/index.ts`, `src/manifest.ts`, and `src/types.ts`.

The Shore proposal identifies an unresolved contract contradiction: terminal step rows are described as immutable while blocked or failed ordinals must execute again, but the draft table permits one row per `(run_id, ordinal)`. `frozenAt` is also excluded from the manifest digest while verification checks only that it is a string.

Disposition:

- Preserve implementation and tests.
- Treat Sprint as unavailable.
- Human must adjudicate append-only attempts, timestamp identity, declarations, validators, package export map, and public entry point.
- Replay only implementation that conforms to the resulting contract.

### 6.6 Renown `.rnd` engine — 3 untracked files

- `/Users/atlantic-01/dev/soverain2/packages/renown-rnd/package.json`
- `/Users/atlantic-01/dev/soverain2/packages/renown-rnd/src/index.ts`
- `/Users/atlantic-01/dev/soverain2/packages/renown-rnd/tsconfig.json`

Functional intent:

- regular `reknown/document@2` manifests;
- stable sequence UUIDs;
- visible `.rn` heads;
- Git-blob-pinned revisions;
- append-only `refs/renown/revisions`;
- compare-and-swap publication;
- explicit split/merge identity decisions;
- legacy `.rnd/` migration; and
- host-neutral editor support.

All public package and entry-point files are protected. The current implementation imports `../../renown-core/src/index.ts`, which violates the repository’s public-root rule.

Disposition:

- Preserve as recovery evidence.
- Do not accept or activate as-is.
- Human must author the package boundary and public contract.
- The deep import must be removed during later unprotected replay against approved public exports.

### 6.7 Writ additions — 5 files

Modified:

- `/Users/atlantic-01/dev/soverain2/packages/writ-core/src/desk.ts`
- `/Users/atlantic-01/dev/soverain2/packages/writ-core/src/index.ts`

Untracked:

- `/Users/atlantic-01/dev/soverain2/packages/writ-core/src/history.ts`
- `/Users/atlantic-01/dev/soverain2/packages/writ-core/src/read.ts`
- `/Users/atlantic-01/dev/soverain2/packages/writ-core/test/read-history.test.ts`

Proposed public effects are `snapshotDeskAt`, `readBlobText`, `stagedEntries`, `commitPaths`, and `deskHistory`. These allow a read-oriented product to inspect exact historical Writ content, enumerate staged entries, and commit only named paths without invoking Git directly.

`desk.ts` and `index.ts` are protected by policy. The new source comments cite `[ADR-0020]`, but no ADR-0020 exists on current `main`; the separate `feature/renown-local-ai` branch already uses ADR-0020 for local-AI containment. That identifier collision must be resolved rather than merged silently.

The fresh full suite fails the frozen M4 export check on exactly these five new exports. That failure is the intended human-only boundary, but it remains a failing conformance test until the human accepts or rejects the surface.

Disposition:

- Preserve the implementation experiment.
- Human must accept, reject, or redefine the public exports and contract.
- Do not amend the frozen M4 assertion through agent work.
- Assign a non-conflicting decision identifier if this surface is accepted.

### 6.8 Renown VS Code v0.4.1–v0.5 — 38 files

Modified paths:

- `/Users/atlantic-01/dev/soverain2/adr/0015-renown-vscode-v04.md`
- `/Users/atlantic-01/dev/soverain2/conformance/renown-e2e/vscode-doc-claims.ts`
- `/Users/atlantic-01/dev/soverain2/packages/renown-lsp/src/features.ts`
- `/Users/atlantic-01/dev/soverain2/packages/renown-lsp/src/server.ts`
- `/Users/atlantic-01/dev/soverain2/packages/renown-lsp/test/features.test.ts`
- `/Users/atlantic-01/dev/soverain2/products/renown-vscode/CHANGELOG.md`
- `/Users/atlantic-01/dev/soverain2/products/renown-vscode/README.md`
- `/Users/atlantic-01/dev/soverain2/products/renown-vscode/docs/user-guide.md`
- `/Users/atlantic-01/dev/soverain2/products/renown-vscode/package.json`
- `/Users/atlantic-01/dev/soverain2/products/renown-vscode/renown-vscode.vsix`
- `/Users/atlantic-01/dev/soverain2/products/renown-vscode/src/{authoring,definition-operations,definition-viewer,extension,registry-write,resolution-panel,rnd-package,rnd-provider,save-commits,semantic-write}.ts`
- `/Users/atlantic-01/dev/soverain2/products/renown-vscode/test/{authoring-v4,extension,packaging,rnd-package,save-commits}.test.ts`
- `/Users/atlantic-01/dev/soverain2/specs/contracts/r3-interfaces.md`
- `/Users/atlantic-01/dev/soverain2/specs/contracts/renown-vscode-v04-interfaces.md`

Untracked paths:

- `/Users/atlantic-01/dev/soverain2/adr/0016-renown-definition-completeness.md`
- `/Users/atlantic-01/dev/soverain2/adr/0017-renown-secondary-sidecar.md`
- `/Users/atlantic-01/dev/soverain2/adr/0018-renown-informative-hover.md`
- `/Users/atlantic-01/dev/soverain2/adr/0019-git-pinned-rnd-projections.md`
- `/Users/atlantic-01/dev/soverain2/products/renown-vscode/media/renown-caret.svg`
- `/Users/atlantic-01/dev/soverain2/products/renown-vscode/src/definition-repair.ts`
- `/Users/atlantic-01/dev/soverain2/products/renown-vscode/test/definition-repair.test.ts`
- `/Users/atlantic-01/dev/soverain2/products/renown-vscode/test/definition-viewer.test.ts`
- `/Users/atlantic-01/dev/soverain2/specs/contracts/reknown-document-2.schema.json`
- `/Users/atlantic-01/dev/soverain2/specs/contracts/reknown-sequences-1.schema.json`
- `/Users/atlantic-01/dev/soverain2/specs/contracts/renown-vscode-v05-interfaces.md`

Functional effects:

- hover becomes informative for every successfully parsed rag;
- declared tags show modifier/dimension contracts;
- undefined rags direct the user to definition repair;
- all direct and nested authored rags owe canonical definition cards;
- repair creates missing cards, registry entries, and lock updates transactionally;
- the definition viewer moves to one native Secondary Side Bar webview;
- missing meanings can be authored inline;
- VS Code engine and type floors rise to 1.106;
- `.rnd` becomes a regular Git-pinned manifest with visible `.rn` heads;
- Workspace Trust gates all mutations;
- legacy immutable-generation `.rnd/` packages become read-only migration inputs; and
- the packaged VSIX changes from 435,879 to 447,146 bytes.

VSIX evidence:

- committed SHA-256: `0af197274fa0f0c49174b01417667b6b15c7e095e47849c81222351374ca3b92`
- dirty SHA-256: `d773bc29a5e6c16e78255c1bde3c5b4d29c7aff0882a15e54e9e403029ba3218`

Disposition:

- ADR-0016, ADR-0017, and ADR-0018 are candidate accepted amendments.
- ADR-0019 explicitly supersedes ADR-0015 §4 and its `.rnd`-specific save mechanics.
- The immutable-generation `.rnd/` design must not be committed alongside the Git-pinned design as if both were current.
- The v0.5 contract and schemas are protected, untracked, and not authoritative merely because their prose says “accepted.”
- Human must author or explicitly accept the protected contract, schemas, package manifest, conformance changes, and public boundary.
- Unprotected UI, adapter, and test work may be replayed afterward.

### 6.9 Root integration and documentation — 7 modified files

- `/Users/atlantic-01/dev/soverain2/.gitignore`
- `/Users/atlantic-01/dev/soverain2/DECISIONS.md`
- `/Users/atlantic-01/dev/soverain2/architecture.md`
- `/Users/atlantic-01/dev/soverain2/bun.lock`
- `/Users/atlantic-01/dev/soverain2/dependency-registry.json`
- `/Users/atlantic-01/dev/soverain2/dev_status.md`
- `/Users/atlantic-01/dev/soverain2/package.json`

Effects include Fleet scripts, Fleet local-state ignores, VS Code 1.106 dependency rationale, Shore status and decisions, and dependency-lock changes.

`dependency-registry.json` is protected by the candidate manifest. The other files still require provenance-aware separation because they mix multiple work lines. Their absence from a draft protected glob is not proof that every line is agent-editable.

## 7. Mandatory human-only boundary

The human owner alone must author decisions affecting:

- `/Users/atlantic-01/dev/soverain2/README.md` canonical process and primitive types;
- `/Users/atlantic-01/dev/soverain2/specs/normative/**`;
- `/Users/atlantic-01/dev/soverain2/specs/contracts/**`;
- canonical declarations and runtime validators;
- canonical encoders;
- public re-exports;
- package export maps and product manifests;
- type-related errors;
- generators, goldens, and conformance assertions;
- signer policy;
- authority configuration;
- the protected-surface manifest;
- any shared capability registry;
- any Shore record declared canonical;
- any Sprint manifest/run-history contract; and
- any Renown `.rnd`, identity-lineage, or lexeme-family contract.

An agent may preserve candidate bytes and write prose proposals. An agent may not make the protected edit, choose which candidate protected bytes become authoritative, copy the protected candidate into a clean tree for the owner, stage or commit the protected bytes, or treat owner approval as permission to do so.

A valid signature binds reviewed bytes to a key. It does not establish independent human authorship. The human-only session must therefore involve the owner personally editing or reauthoring the protected result.

Until the initial manifest is human-ratified, classification fails closed. The draft manifest is evidence for at least 35 protected dirty files, not evidence that the other 179 files are safe.

## 8. Normative Renown specification diff

There is no current byte change to:

- `/Users/atlantic-01/dev/soverain2/specs/normative/renown-spec-1.0.md`
- `/Users/atlantic-01/dev/soverain2/specs/normative/renown-types-1.0.md`

This is true both for the dirty layer and for `origin/main..HEAD`.

Exact unified diff:

```diff
```

Hashes prove byte identity with `origin/main`:

| File | Current and `origin/main` SHA-256 |
|---|---|
| `specs/normative/renown-spec-1.0.md` | `3a9e9c5a6fa731f04d12f314f411a309efbd86cc7f2f4f11ae378f809597d185` |
| `specs/normative/renown-types-1.0.md` | `94a05d515de78786d3b12af96afe665cf124dcd92c1cdbedd5aea4f5ec16a3ca` |

The concurrent prose proposal at `fleet/type-change-proposals/case-aware-renown-lexeme-families.md` requests a future normative change: uppercase ASCII letters in Renown names; exact case-sensitive atom identity; a typed `base_ascii_v1` family projection; family indexing and family queries; lazily materialized lexeme-family cards; non-blocking unresolved/provisional sense bindings; explicit grammar/version negotiation; and a future, separate Unicode profile.

No exact normative patch exists. Therefore the human may approve further human drafting of that proposal, but cannot approve exact normative bytes from the current tree. A later approval must show the human-authored diff to the frozen Renown specification, types, validators, encoders, protocols, exports, goldens, and conformance assertions.

## 9. Root `README.md` protected canonical-type diff

The dirty working layer does not modify `/Users/atlantic-01/dev/soverain2/README.md`.

However, current `HEAD` contains a protected semantic rewrite relative to `origin/main`. It was introduced by unsigned commit:

- `31818d22079810f7eb463b75d15b08b60c9a5d89`
- author/committer: `0f <ariel@t0f.org>`
- timestamp: 2026-08-12
- subject: `docs: redesign README around the process model; add design-review ledger`
- trailer: `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`

The current policy cannot treat that commit metadata as proof of a human-only protected decision. The owner must personally accept, reject, or rewrite these semantics.

Baseline README SHA-256: `c7666ffd05aebf64efd17faed4bf7132d690a63673399c624a8acc9ef3f1494b`

Current README SHA-256: `27d7d424c898a507d5b6a96637d554af85c49f02c2f6be5d7d671902de5256b4`

The current README change relative to `origin/main` is 214 insertions and 125 deletions. The exact zero-context unified diff below contains every changed canonical-type or type-composition statement:

```diff
diff --git a/README.md b/README.md
index 2fb1528..180dd35 100644
--- a/README.md
+++ b/README.md
@@ -34,7 +35,11 @@ Soverain defines knowledge as a process. All soverain types inherit the canonica
-import {type} from "arktype"
-const process = type({
-	p-goal = [spectacle]
-	p-substrate =  [Desk]
-	p-criteria = [Rag]
-	p-method = [Sprint]
-	p-scope = [Scope]
+import { type } from "arktype"
+
+// each field names a canonical type, and each name is syntactic sugar:
+// "spectacle" resolves to your "sva-spectacle" if you have defined one, and
+// to the soverain default "spectacle" if you have not — likewise for all five
+export const process = type({
+	"p-goal": "spectacle",
+	"p-substrate": "desk",
+	"p-criteria": "rag",
+	"p-method": "sprint",
+	"p-scope": "scope",
@@ -43,0 +49,2 @@
+The five primitives are the five coordinates of a process, and every soverain value already is one. Read as a constraint — the default — a value fixes the coordinates it names and stays maximally permissive on the rest: a desk is a process that fixes only `p-substrate`, a harkness scope one that fixes only `p-scope`. Composition is intersection, coordinate by coordinate, which is why any two soverain values `.and()` together without an adapter:
+
@@ -47 +54 @@
-import { Builder, evaluatedConfidence, scraper, tdd } from "sva"
+import { Builder, evaluatedConfidence, redGreen, tdd } from "sva"
@@ -50 +57 @@
-// spectacle, Desk, Rag, Sprint, and Scope, respectively.
+// spectacle, desk, rag, sprint, and scope, respectively.
@@ -52,5 +59,5 @@
-	"p-goal": [tdd],
-	"p-substrate": [RedTests],
-	"p-criteria": [evaluatedConfidence],
-	"p-method": [scraper],
-	"p-scope": [Builder],
+	"p-goal": tdd,
+	"p-substrate": RedTests,
+	"p-criteria": evaluatedConfidence,
+	"p-method": redGreen,
+	"p-scope": Builder,
@@ -59,0 +67,19 @@
+The runnable reading is a projection, and you ask for it by name. `enact()` fills every coordinate the value did not name with the value's own derived defaults — the narrowest sensible reading of it alone — rather than leaving them open:
+
+```typescript
+import { enact } from "soverain"
+import { confidenceLevel } from "renown/tags"
+
+// as a constraint, the ^confidence-level rag touches only p-criteria.
+// enacted, it is a complete process:
+const rateConfidence = enact(confidenceLevel)
+// p-criteria   the rag itself
+// p-scope      may read the sequences it evaluates, and write exactly its own
+//              tag and meta-tags on them — never the sequence text
+// p-substrate  the desk of sequences carrying the rag
+// p-goal       tissue: the rag's defining sequence; spine: its pinned evaluator
+// p-method     the chain the rag carries, if any
+```
+
+Constraints compose and enactments run. `.and()` never surprises you, because unnamed coordinates stay open; `enact()` never surprises you, because derived defaults only ever narrow.
+
@@ -168,0 +195,11 @@
+Every dimension a definition does not name is maximally permissive — in
+Harkness, and in every Soverain type that composes with it. An operation-only
+scope covers all resources; a resource-only type, like a writ desk, covers all
+operations. That is what makes the set operations idiomatic: a scope that may
+write files, intersected with a desk of your creative writing, is a process
+that may write files in the creative-writing directory — and nothing else.
+Constrain what you mean to constrain; `.and()` supplies the other half.
+Permissiveness is a property of templates, never of authority: nothing is
+enforceable until `ground()` binds a definition to a workspace, and a grounded
+scope decides nothing beyond it.
+
@@ -170 +207 @@
-an inert policy template; only a `GroundedScope` exposes the authoritative
+an inert policy template; only a grounded scope exposes the authoritative
@@ -172 +209,3 @@
-denied:
+denied. And the policy root is never groundable: `ground()` refuses any
+workspace that overlaps `~/.soverain` or your sva folder, so no grounded scope
+can reach the rules that define it:
@@ -266,3 +305,5 @@
-// A Desk snapshot is an ArkType resource definition with frozen membership.
-// ground() binds that definition to the authenticated workspace.
-const PoetrySnapshot = poetry.snapshot()
+// A desk constrains resources but, by default, not operations. An
+// operation-only scope constrains operations but, by default, not resources.
+// Their intersection supplies both halves of the policy. Neither grants any
+// authority until ground() authenticates the workspace and snapshots any
+// dynamic desk membership for the lifetime of the grounded scope.
@@ -270,4 +311,5 @@
-	scope({
-		operation: "'fs.read'",
-		resource: PoetrySnapshot,
-	}),
+	poetry.and(
+		scope({
+			operation: "'fs.read'",
+		}),
+	),
@@ -282,2 +324 @@
-// RedTests selects the resources; the surrounding Scope supplies operations.
-const RedTestsSnapshot = RedTests.snapshot()
+// RedTests selects the resources; the scope supplies the operations.
@@ -285,4 +326,5 @@
-	scope({
-		operation: "'fs.read' | 'fs.write'",
-		resource: RedTestsSnapshot,
-	}),
+	RedTests.and(
+		scope({
+			operation: "'fs.read' | 'fs.write'",
+		}),
+	),
@@ -317,0 +365,22 @@
+### The audit loop
+Every decision a grounded scope makes is recorded in the library. When the harkness daemon answers `allows()` — yes or no — writ appends the decision to the record of the writing it concerned (the prospective writing, for creations): which grounded scope asked, the proposed action, the deciding branch, and the pin of the policy that decided. Decisions that concern no writing, like `process.spawn`, are recorded against the workspace itself. The library is a history of what happened *and* what was refused.
+
+Decisions are metadata on writings, exactly like `commit` and `lastOpened`, so desks select on them:
+
+```typescript
+import { desk } from "writ"
+import { EngineBuilder } from "sva"
+
+const BuilderTouched = desk({
+	decisions: { by: EngineBuilder, operation: "'fs.write' | 'fs.create'", allowed: "true" },
+})
+
+const BuilderDenied = desk({
+	decisions: { by: EngineBuilder, allowed: "false" },
+})
+```
+
+One law carries much of the system: `desk(scraper)` — everything a sprint has ever touched — is a decision filter, and the `^author` provenance meta-tags that memore appends are read from the same record. Authority is exercised through the broker, and the broker writes home.
+
@@ -328 +397 @@
-optionally modified by a real scalar quantity.
+optionally modified by a value in standard mathematical notation — a scalar, an interval, or a finite set.
@@ -393 +462 @@
-{<I shall retire to a writing life now ^posh,comedy>}.>}
+{<I shall retire to a writing life now ^posh ^comedy>}.>}
@@ -464,2 +533,2 @@
-{<the lexer is single-pass ^confidence[0.95]>}   compiles
-{<the lexer is single-pass ^confidence[1.5]>}    RN006 domain-violation
+{<the lexer is single-pass ^confidence0.95>}   compiles
+{<the lexer is single-pass ^confidence1.5>}    RN006 domain-violation
@@ -493 +562 @@
-A scope tag modifying an operation tag is access control. `read`, `write`, and `exec` ship with Renown, and the shorthands are nothing but type composition — each one is exactly the operations beneath it:
+A scope tag modifying an operation tag is access control. `read`, `write`, and `exec` ship with Renown, and the shorthands are nothing but type composition — each one is exactly the union of the operations it names:
@@ -498,3 +567,21 @@
-// these ship as built-ins; shown because they are two lines each, not magic
-export const rw = tag(read.and(write))
-export const rx = tag(read.and(exec))
+// these ship as built-ins; shown because they are two lines each, not magic.
+// union, not intersection: adding an operation widens a grant, and .or() is
+// how authority widens — nothing here names exec, so exec stays out
+export const rw = tag(read.or(write))
+export const rx = tag(read.or(exec))
+```
+
+Roles for a workspace are idiomatically operations-only — the resource
+dimension stays maximally permissive, so the documents themselves, through
+their permission tags, do the narrowing:
+
+```typescript
+import { scope } from "harkness"
+import { tag } from "renown"
+
+export const Editor = scope({ operation: "'fs.read' | 'fs.write'" })
+export const Deployer = scope({ operation: "'fs.read' | 'fs.write' | 'process.spawn'" })
+export const Reviewer = scope({ operation: "'fs.read'" })
+
+export const editor = tag(Editor)
+export const deployer = tag(Deployer)
@@ -509,0 +597,2 @@
+To run a document is to run its code blocks: `exec` on a writing grants exactly the fenced commands it contains, nothing more.
+
@@ -511,2 +600,3 @@
-the grounded scope assigned to an agent — both must allow, so the system stays
-safe-by-default:
+the grounded scope assigned to an agent — both must allow, and a
+permission-tagged document is closed to every role its tags do not name, so
+the system stays safe-by-default:
@@ -572,2 +653,2 @@
-// The Desk is an ArkType resource definition. Intersect it with the editor's
-// request type, then ground the result before it becomes authority.
+// The desk supplies the resources and the scope supplies the operations.
+// ground() snapshots the queue while turning their intersection into authority.
@@ -575,6 +656 @@
-	Editor.and(
-		scope({
-			operation: "'fs.write'",
-			resource: EditorQueueSnapshot,
-		}),
-	),
+	EditorQueue.and(Editor),
@@ -599 +675 @@
-Memore exposes one base type for users: Spectacles. Spectacles are ways of looking as things, and include deterministic guarantees enforced by ArkType at both compile-time and run-time along with natural language guidance about how that thing is done.
+Memore exposes one base type for users: spectacles. Spectacles are ways of looking at things, and include deterministic guarantees — checked by ArkType at compile time, enforced by the daemon and its shims at run time — along with natural language guidance about how that thing is done.
@@ -628,2 +704,4 @@
-	guarantee: [link to script that runs conformance test suite]
-	guidance: "make sure the guarantee is evaluating if the potential merge changes the guaranteed functinonality of the applictaion per the documentation"
+	// a sealed guarantee: a deterministic script, pinned by content hash, that
+	// may only deny — arbitrary code can remove authority, never add it
+	guarantee: "./conformance/run-suite.ts",
+	guidance: "make sure the guarantee is evaluating if the potential merge changes the guaranteed functionality of the application per the documentation"
@@ -652 +730 @@
-Memore spectacles aren't just composable with other primitive types exposed by Soverain -- they are isomorphic. Under the hood, a tdd type and a builder type are both soverain scopes.
+Memore spectacles aren't just composable with the other primitive types exposed by Soverain — they share one supertype. Under the hood, a tdd type and a builder type are both soverain processes, and what the broker enforces is any process's scope projection: the coordinates that name operations and resources.
@@ -654 +732,2 @@
-import { ScopeType } from "harkness"
+import { process } from "soverain"
+import { scope } from "harkness"
@@ -657,3 +736,5 @@
-Builder.extends(ScopeType)
-tdd.extends(ScopeType)
-Builder.and(tdd)
+// the scope constructor is itself the canonical type of all scopes
+Builder.extends(scope)
+tdd.extends(scope)
+tdd.extends(process)
+Builder.and(tdd)
@@ -664,2 +745,2 @@
-import { ScopeType } from "harkness"
+import { scope as base } from "harkness"
@@ -668,2 +749,3 @@
-export const scope = ScopeType.merge(git)
+// merge() returns a new constructor: every scope it defines is .and()'d with
+// git, so every scope you make carries the spectacle
+export const scope = base.merge(git)
@@ -671 +753 @@
-This is one of the beautiful conceits of making types first class. Library types are lower-case by convention.
+This is one of the beautiful conceits of making types first class. The casing convention is one rule long: everything the libraries ship is lowercase, and so is every ambient default you export from sva — including command-bound names like `git`, which must match their command. Types you name for yourself may take the upper case to mark them as yours: `Builder`, `Editor`, `RedTests`.
@@ -673 +755 @@
-Although the tdd spectacle is technically a scope, it is a scope that has no file permissions.
+The tdd spectacle is a process like any other — the broker enforces its scope projection — but it names no files: the file dimension stays maximally permissive, so tdd neither adds nor subtracts a single read, write, or execution of its own.
@@ -739 +822,5 @@
-A sprint is an extension of programming linting tools. A sprint is a recursive data structure containing a spine (deterministic code), tissue (non-deterministic judgement criteria), and a pointer to another sprint or None.
+A sprint is an extension of programming linting tools. A sprint is a recursive data structure containing a spine (a pinned evaluator), tissue (non-deterministic judgement criteria), and a pointer to another sprint, or none.
+
+A spine is a pinned evaluator: a content-addressed deterministic artifact — a sealed script, or a model frozen together with its decoding parameters. The pin is what keeps the hard half hard: the same spine over the same input reproduces, byte for byte, whether the artifact is code or weights. And position sets a pinned artifact's powers: composed as a constraint — the same artifact standing as a spectacle's guarantee — it may only deny; enacted as a spine, it acts.
+
+Tissue, the soft half, is interpreted by the ambient judge: a pinned evaluator resolved from your `sva-judge`, soverain default supplied — the same sugar as every other coordinate. A sprint never names its judge unless it means to, and a sprint whose work is judgement, like an enacted rag, simply has the judge as its spine.
@@ -759 +846 @@
-Sprints are spectacles, which are tags, which are desks, which are scopes.
+A sprint has spectacle anatomy — and sprints, spectacles, tags, desks, and scopes are all processes, one type seen from five coordinates. Every projection is already there:
```

For byte-for-byte review, the complete unabridged patch is reproducible with:

```sh
cd /Users/atlantic-01/dev/soverain2
git diff --unified=0 31818d22079810f7eb463b75d15b08b60c9a5d89^ \
  31818d22079810f7eb463b75d15b08b60c9a5d89 -- README.md
```

The owner must decide whether the current process model, open-coordinate semantics, `enact()` projection, Writ audit loop, Renown authority composition, Memore relationship, and Sprint evaluator model are genuinely the intended canonical contract.

## 10. Accepted, rejected, and superseded choices

### Already expressed as accepted candidate decisions

These labels are evidence of intent, not yet protected authority:

- ADR-0016: complete definition obligations for direct and nested authored rags.
- ADR-0017: one Secondary Side Bar definition sidecar with inline transactions.
- ADR-0018: informative hover for every successfully parsed rag.
- ADR-0019: Git-pinned `.rnd` manifests and visible heads.
- Shore: local boundary, not memory or authority.
- Shore: reviewed egress and packet digest.
- Shore: split/merge fail closed.
- Shore: claims-first review export.
- Shore: resolver-relative calibration.

### Explicitly superseded

- ADR-0019 supersedes ADR-0015 §4.
- `renown-vscode-v05-interfaces.md` supersedes the v0.4 `.rnd` contract portions.
- The immutable hidden-generation `.rnd/` format is superseded by regular Git-pinned manifests with visible heads.
- Exact candidate bytes may be superseded by an accepted human contract while their provenance and validated behavior remain recorded.

### Explicitly rejected

From the reconciliation record:

- a clean Git status as sufficient evidence;
- preserving every current byte as the ultimate goal;
- one mixed snapshot commit.

From the case-aware Renown proposal:

- generated `rn-meta-uppercase-*` tags;
- lowercasing and discarding exact source case;
- parser expansion into generated meta-structure;
- VS Code-only semantic authority;
- capitalization as proof of semantic identity;
- automatic indexing of every prose word.

From Shore proposals:

- product-side Git access;
- a Shore-local Sprint engine;
- consumer-local replicas of Writ, Sprint, or Renown records;
- Shore as a permanent Renown identity encoder;
- raw excerpts in ordinary portable records;
- in-place correction that erases original claims.

From Darksight/Fleet policy:

- product-to-product imports;
- deep imports;
- copied or vendored canonical logic;
- symlinked dependency workarounds;
- independent consumer authorities;
- promotion from a dirty, unsigned, unratified tree.

### Alternatives if assumptions fail

- If the owner cannot personally author the protected baseline or unprotected replay cannot avoid protected selection: use the **permanent protected freeze**. Commit only allowed prose analyses/proposals and stop protected-dependent implementation.
- If provenance or recovery classification cannot be made reliable: use **fully human-maintained reconciliation**. The owner personally classifies, reauthors, stages, and commits the entire baseline before agent work resumes.

## 11. Approval and rejection outcomes

### If this plan is approved

Nothing changes immediately.

The next authorized activity is a separate human-only protected-baseline session. That session must produce a new exact diff for owner review. Only after the protected baseline is signed and clean may an agent receive a separate implementation-replay task.

### If this plan is rejected

The dirty checkout and all refs and worktrees remain unchanged. No activation, promotion, protected commit, or implementation replay occurs. The permanent-freeze alternative applies unless the owner provides a different safe reconciliation method.

### If only some work lines are approved

Approved unprotected work remains queued until its protected dependencies exist.

Rejected work remains recovery evidence and receives a rejection record. It is not silently deleted.

Superseded work retains provenance and rationale but does not land as current behavior.

### If a protected candidate is “approved” but not personally authored

That is insufficient under `/Users/atlantic-01/dev/soverain2/AGENTS.md`. The candidate remains blocked. Neither an owner checkbox nor a hardware signature authorizes an agent to implement or copy it.

## 12. Human approval matrix

### Reconciliation method

- [ ] Approve evidence-first reconciliation and modular replay.
- [ ] Reject reconciliation and keep a permanent protected freeze.
- [ ] Require fully human-maintained reconciliation.

### Evidence and preservation

- [ ] Preserve the exact 214-file dirty layer as recovery evidence.
- [ ] Preserve all four existing worktrees and all branch refs.
- [ ] Require a disposition ledger for every current path.
- [ ] Permit deliberate supersession when behavior and provenance are preserved.
- [ ] Reject any blanket snapshot commit.

### Root canonical process model

- [ ] Accept the current `README.md` process model as intent and personally reauthor/ratify it.
- [ ] Reject the current process-model rewrite and restore a different human-authored contract.
- [ ] Require a revised human-authored process model before implementation.

### Normative Renown

- [ ] Keep Renown 1.0 normative bytes unchanged.
- [ ] Review the concurrent case-aware lexeme proposal as a separate work line.
- [ ] Approve only human drafting of the case-aware lexeme proposal; no implementation yet.
- [ ] Reject the case-aware lexeme proposal.
- [ ] Require an exact normative patch and new review before any case-aware decision.

### Renown VS Code and `.rnd`

- [ ] Accept ADR-0016 definition completeness.
- [ ] Accept ADR-0017 Secondary Side Bar sidecar.
- [ ] Accept ADR-0018 total informative hover.
- [ ] Accept ADR-0019 Git-pinned visible-head `.rnd`.
- [ ] Confirm ADR-0015 §4 and hidden-generation `.rnd` are superseded.
- [ ] Personally author the v0.5 contract, schemas, manifest, and conformance boundary.
- [ ] Reject or revise the v0.5 protected surface.

### Writ

- [ ] Accept the need for historic blob reads, historic desk snapshots, history, staged-entry inspection, and exact-path commits.
- [ ] Personally author the Writ public exports and frozen contract change.
- [ ] Reject the proposed Writ additions.
- [ ] Resolve the ADR-0020 identifier collision before replay.
- [ ] Keep the frozen M4 failure red until the human decision is authored.

### Sprint

- [ ] Accept Sprint M6 as a needed canonical capability.
- [ ] Require append-only retry attempts before accepting M6.
- [ ] Decide whether `frozenAt` is identity-bearing or event metadata.
- [ ] Personally author Sprint declarations, validators, manifest, export map, and package surface.
- [ ] Reject or defer Sprint activation.

### Shore

- [ ] Preserve the current Shore implementation draft.
- [ ] Accept Shore as a boundary, never authority or automatic memory/action.
- [ ] Personally author or reject Shore’s record identities and validators.
- [ ] Require Renown-owned append-version behavior before Shore activation.
- [ ] Keep split/merge, rename, contradiction, and prediction outcomes blocked until their protected relations exist.
- [ ] Keep ordinary review exports claims-only.
- [ ] Require both `EADDRINUSE` failures to pass in the clean Linux candidate.
- [ ] Reject Shore activation until every human gate and clean-checkout receipt passes.

### Darksight

- [ ] Preserve the Darksight product and parity implementation.
- [ ] Personally author or reject `@soverain/renown-workbench`.
- [ ] Personally author or reject the Darksight product manifest and capability registry.
- [ ] Require the skipped shared-hover trace to execute successfully.
- [ ] Require zero protected debt before a Darksight compatibility receipt.
- [ ] Reject current certification or release.

### Fleet and Linux builder

- [ ] Preserve Fleet/bootstrap implementation evidence.
- [ ] Personally author authority, signer, protected-surface, and promotion policy.
- [ ] Keep both `humanRatified` fields false until exact-tree review is complete.
- [ ] Require the hardware-backed `sk-ssh-ed25519@openssh.com` signer for protected commits.
- [ ] Require a fully green clean Linux stack, parity, and impacted-consumer receipts before activation.
- [ ] Reject provisioning or promotion from this checkout.

### Final activation boundary

- [ ] Confirm that this approval document is not implementation authorization.
- [ ] Confirm that no agent may author, select, copy, stage, or commit protected bytes.
- [ ] Confirm that no activation occurs from a dirty checkout or candidate worktree.
- [ ] Confirm that signatures bind bytes but do not prove semantics or human authorship.
- [ ] Confirm that the current 1,414/3/1 suite result is not green.
- [ ] Confirm that Linux parity remains outstanding.
- [ ] Confirm that a separate post-ratification task is required for unprotected replay.

## 13. Reproduction commands

All inventory and diff commands below are read-only. `bun test` executes repository tests and should be run only in the intended clean verification environment.

```sh
cd /Users/atlantic-01/dev/soverain2

git status --short
git status --branch --porcelain=v2

git rev-parse HEAD
git rev-parse origin/main
git merge-base HEAD origin/main
git rev-list --count origin/main..HEAD
git branch --show-current
git log -1 --format='%H%n%P%n%an%n%ae%n%aI%n%s'
git log -8 --format='%H%x09%aI%x09%s'

git diff --stat
git diff --shortstat
git diff --cached --stat
git ls-files --others --exclude-standard | wc -l

git diff --binary | shasum -a 256
git ls-files --others --exclude-standard -z |
while IFS= read -r -d '' repo_path; do
  printf '%s\0' "$repo_path"
  shasum -a 256 -- "$repo_path"
done |
shasum -a 256
```

Current verification:

```sh
cd /Users/atlantic-01/dev/soverain2
bun test
```

Normative and README review:

```sh
cd /Users/atlantic-01/dev/soverain2

git diff -- README.md \
  specs/normative/renown-spec-1.0.md \
  specs/normative/renown-types-1.0.md

git diff origin/main..HEAD -- \
  specs/normative/renown-spec-1.0.md \
  specs/normative/renown-types-1.0.md

git diff --unified=0 origin/main..HEAD -- README.md

git show --format=fuller --stat \
  31818d22079810f7eb463b75d15b08b60c9a5d89

git diff --unified=0 \
  31818d22079810f7eb463b75d15b08b60c9a5d89^ \
  31818d22079810f7eb463b75d15b08b60c9a5d89 \
  -- README.md

git show origin/main:README.md | shasum -a 256
shasum -a 256 README.md
shasum -a 256 \
  specs/normative/renown-spec-1.0.md \
  specs/normative/renown-types-1.0.md
```

Exact tracked patches:

```sh
cd /Users/atlantic-01/dev/soverain2

git diff -- \
  packages/writ-core \
  packages/renown-lsp \
  products/renown-vscode \
  conformance/renown-e2e \
  specs/contracts \
  adr \
  package.json \
  dependency-registry.json \
  architecture.md \
  DECISIONS.md \
  dev_status.md \
  .gitignore
```

Exact untracked-file patches:

```sh
cd /Users/atlantic-01/dev/soverain2

git ls-files --others --exclude-standard -z |
while IFS= read -r -d '' path; do
  git diff --no-index -- /dev/null "$path"
  status=$?
  test "$status" -eq 0 || test "$status" -eq 1 || exit "$status"
done
```

Binary evidence:

```sh
cd /Users/atlantic-01/dev/soverain2

git cat-file -s HEAD:products/renown-vscode/renown-vscode.vsix
stat -f '%z' products/renown-vscode/renown-vscode.vsix
git show HEAD:products/renown-vscode/renown-vscode.vsix | shasum -a 256
shasum -a 256 products/renown-vscode/renown-vscode.vsix
```

Protected candidate files:

```sh
cd /Users/atlantic-01/dev/soverain2

sed -n '1,220p' fleet/config/protected-surface.manifest.json
sed -n '1,220p' fleet/config/signer-policy.json
sed -n '1,220p' fleet/config/authority.json

shasum -a 256 \
  fleet/config/protected-surface.manifest.json \
  fleet/config/signer-policy.json \
  fleet/config/authority.json \
  specs/contracts/reknown-document-2.schema.json \
  specs/contracts/reknown-sequences-1.schema.json \
  specs/contracts/renown-vscode-v05-interfaces.md
```

Worktree and branch separation:

```sh
cd /Users/atlantic-01/dev/soverain2

git worktree list --porcelain
git rev-list --left-right --count main...feature/renown-local-ai
git merge-base main feature/renown-local-ai
git log -1 --format='%H%n%P%n%an%n%ae%n%aI%n%s' feature/renown-local-ai
```

## 14. Final approval statement

The safe result is not “make the tree clean.” The safe result is:

1. every current work line and worktree remains recoverable;
2. every protected decision is genuinely human-authored;
3. every accepted implementation is replayed against that contract;
4. every rejection and supersession is recorded;
5. one clean canonical candidate passes all required gates;
6. only that candidate may become authority.

The present checkout does not satisfy those conditions. It has 214 dirty files, an unratified protected manifest, an unsigned protected README rewrite in local history, a concurrent unreviewed Renown proposal, three failing tests, one skipped shared trace, and no completed clean Linux parity run.

Until those conditions are resolved, `/Users/atlantic-01/dev/soverain2` remains evidence and development material, not an activated fleet authority.
