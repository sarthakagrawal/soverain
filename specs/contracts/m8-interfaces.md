# m8-interfaces — the pre-committed Wave-C Written product contract

> **Status: DRAFT — becomes binding for all M8 TaskRequests when committed together with
> the accepted Wave-C interfaces ADR (`[ADR-0012]`).** No M8 dispatch before that ADR is
> `Accepted`; tasks #2–#4 additionally gate on **stack gap SG-M8-1** (§0.7). ·
> 2026-08-15 (system-architect).
> Home: **`products/written`** (package name `written`, root script `written`). Creates
> no packages.
> Normative sources: `specs/normative/products-1.0.md` (the **writ row** and the standing
> product rules), `authority-model-1.0.md` (**§3 honest enforcement labelling**, §5
> authorization-precedes-projection, §6 audit, §7 invariant 7 snapshot consistency),
> `kernel-1.0.md` §5.2 (Book), `CONFLICTS.md` #9 (five nominal sorts; desks are not
> scopes) and #11 (disjoint governed regions).
> Consumed **frozen**: `specs/contracts/m4-interfaces.md` in full — `@soverain/writ-core`
> is used as shipped, **plus the three verbs SG-M8-1 adds to it** — and
> `specs/contracts/m7-interfaces.md` §1 for the `hark-scope/1` envelope Written *emits*
> (a data format, not a dependency). House style: `r3-interfaces.md`.
> Where this file names a signature, envelope field, pinned string, exit code, or argv
> spelling, it is final: executors implement it verbatim. Changing anything here =
> contract change (new ADR + conformance update, architecture.md §5).

---

## 0. Ground rules

### 0.1 Home, dependencies, scaffold

| Home | Dependencies | Dev dependencies | tsconfig references |
|---|---|---|---|
| `products/written` (`written`, private, `"type": "module"`) | `arktype` `^2.2.0`, `@soverain/writ-core` `*`, `@soverain/soverain-sqlite` `*`, `@soverain/harkness-core` `*` | — | `../../packages/writ-core`, `../../packages/soverain-sqlite`, `../../packages/harkness-core` |

**Zero new npm dependencies.** The "cryptographic lock manifest" is `node:crypto`
(`sha256` for content identity, `sha1` for the git blob id formula, §1.4) — **not** a
hashing package, not a signing package. Other builtins: `node:fs`, `node:path`,
`node:util.parseArgs`. No `dependency-registry.json` fragment exists for this wave and
none is needed.

**The `@soverain/harkness-core` dependency is an adjudication, recorded here.** Written
emits `hark-scope/1` books (§3.5) and must know they are well-formed. The alternative —
a mirrored arktype schema inside Written — reproduces the exact divergence class R1 spent
five adversarial iterations on (a local re-implementation drifting from the real
validator). So Written validates its emitted atoms with the **shipped**
`parseScopeTemplate`. It imports **only** `parseScopeTemplate` and types from
harkness-core; it never imports `ground`, `allows`, `spawnScoped`, or *anything at all*
from `@soverain/harkness-run`. §7.2 sweeps for this. **Written grants nothing and decides
nothing** (m4 §0's "desks never grant", applied one level up).

Scaffold (pre-committed by the architect before the first dispatch, ADR-0005 §3 dual
export conditions): `products/written/{package.json,tsconfig.json,README.md}`. No `bin`
field (the repo invocation is the root `written` script; recorded v1 fence).

### 0.2 Inherited ground rules

m1 §0 error style (operational failures return discriminated outcomes; programmer misuse
throws `WrittenError` with a stable `WnCode`, §6), m4 §0 purity, and the r2 §0.2
hermeticity law apply verbatim, with three M8-specific sharpenings:

1. **All git effects flow through writ-core's injected `GitRunner`.** `products/written`
   imports `node:child_process` **nowhere** (§7.2 greps the whole `src/` tree); it takes
   `systemGitRunner` from writ-core or a fake from a test. Shelling out to raw git where
   writ has the verb is on the merge-gate smell list (m4 §9 note 3) — and where writ does
   *not* have the verb, the answer is SG-M8-1, not a private `spawnSync`.
2. **Tests build scratch git repos programmatically under `mkdtemp`** and never touch the
   development repo. Never assert a clean `git status`.
3. **No test, fixture, or demo step may install a hook into the host repository.** The
   host repo runs the subagent harness through `core.hooksPath`; an installer that
   escaped into it would break every subsequent dispatch. `installHook` refuses any root
   that is not a freshly created scratch repo unless `--root` was given explicitly, and
   §7.2 asserts the refusal.

### 0.3 Stability laws

1. **No M8 task edits any existing source file, suite, fixture, demo, or package
   manifest.** Everything M8 lands is new under §0.4, plus one root-`package.json`
   line (the `written` script) staged by exactly one task. The three writ-core verbs of
   SG-M8-1 land **outside** this wave, under m4's contract and their own ADR (§0.7).
2. **Inverted-assertion sweep, run at authoring time** over `packages/*/test`,
   `conformance/`, every `*.mjs`, and every `checkpoints/*.sh`: M8 introduces no new
   spelling of an existing surface, adds no root script that shadows one, and repoints
   nothing. The only shared artifact it writes into a repository is
   `written/locks.json` (§3.1), a **new** path colliding with nothing — in particular
   not with `writ/desks.json` or `writ/desks.ts`, whose bytes M8 never touches.
   Frozen-golden changes this wave: none.
3. **The M4 demo and suite stay green untouched.** `checkpoints/m4-demo.sh` runs
   unchanged as an M8 acceptance leg (it is the regression witness for the SG-M8-1
   additions as much as for M8 itself).

### 0.4 Single-writer table

| Path | Writer | Notes |
|---|---|---|
| `products/written/src/library.ts` | task #1 only | manifest owner (expected: no edits post-scaffold) |
| `products/written/src/search.ts` | task #2 only | **blocked on SG-M8-1(a)** |
| `products/written/src/lock.ts` | task #3 only | **blocked on SG-M8-1(c)** |
| `products/written/src/hook.ts` | task #4 only | **blocked on SG-M8-1(b)** |
| `products/written/src/cli.ts` | task #5 only | |
| `products/written/src/index.ts` | task #5 only, commit cites `[ADR-0012]` | guarded surface |
| root `package.json` (`written` script line) | task #5 only | the wave's only root-manifest edit |
| `conformance/fixtures/written/**` | pre-committed by the architect `[ADR-0012]`; extended by no task | §7.1 |
| `conformance/written/lock-is-real.test.ts` | task #6 only | the fan-in |
| `checkpoints/m8-demo.sh`, `conformance/node-smoke-m8.mjs` | task #6 only | |
| root `tsconfig.json` (one reference) | **no task** — lands in the Wave-C gate commit | |

**No `conformance/fixtures-m8.ts`**: suites use suite-local `new URL(...)` constants.

### 0.5 The honesty law — what a Written lock actually is

products-1.0 says agents are *"verifiably locked out"*. The honest reading of
**verifiably** is *detectably*, not *impossibly*, and this contract holds the product to
the honest reading (authority-model-1.0 §3; ADR-0009's conditioned-claim discipline).

1. **Every** lock entry, verify finding, and `--json` envelope carries
   `enforcement: "advisory"` as a **required** arktype field. §7.2 asserts it is present
   and equal to `"advisory"` on every envelope any M8 suite or the demo produced, and
   that a schema with the field removed rejects a valid envelope (the mutation check).
2. **The two chokepoints, named.**
   - **The pre-commit hook (§4).** It refuses a commit whose *staged* set changes a
     locked target. This genuinely stops a **dispatched** edit: the subagent harness's
     completion signal is a successful commit (`record-attempt` writes
     `.task-report.json` only when the subtask's commit lands), so a refused commit is a
     failed task, not a silent success. That is the mechanism behind the M8 demo line.
   - **The harkness decision surface (§3.5).** `written scope` emits a `hark-scope/1`
     book whose `exclude` clause subtracts write-class operations on locked targets, so
     `hark explain` reports `rule-deny` on an attempted write and the audit records it.
     **Today that records; it does not stop anything** (m7 §0.5.3). It becomes an
     OS-enforced denial only in M12 native mode.
3. **What it is not, stated in `written --help`, in the README, and in the demo output.**
   A lock does not prevent an edit on disk. `git commit --no-verify` bypasses the hook.
   A process with write access can delete or rewrite the hook, or repoint
   `core.hooksPath`. Server-side and other-client commits do not run local hooks.
   `manifestDigest` is computed *over the manifest*, so a tamperer can recompute it: it
   detects corruption and anchors the commit message; it is not tamper-proof. **The
   tamper-evidence is the commit trail** — every `lock`/`unlock` commits
   `written/locks.json` with a writ structured message carrying the new digest and the
   ADR (§3.4), so a manifest whose digest matches no commit in history is a forgery that
   `git log` shows.
4. **Vocabulary pin.** Written's own strings say **"refused"**. The words `block`,
   `blocked`, `prevent`, `cannot be modified`, `locked out`, `sandbox`, `immutable`,
   `tamper-proof`, and `containment` may not appear in any help text, envelope field,
   hook message, error message, or README line. §7.2 greps `products/written/src/**`,
   the generated hook body, and `checkpoints/m8-demo.sh`. The DEVELOPMENT_PLAN's demo
   wording *"edit attempt blocked"* is honored by **demonstrating a refused commit** —
   the product describes what happened, not what one might wish had happened.

### 0.6 Snapshot consistency and projection order

1. **Everything indexed, searched, browsed, or hashed for a lock is read from HEAD or
   from an explicit working-tree read, never mixed silently.** Desk membership and
   search content come from HEAD (m4 §3 pin 2, invariant 7 — no TOCTOU). `written verify`
   compares the **working tree** against the manifest, and says so in its output
   (`source: "worktree"` per finding); `written verify --staged` compares the **git
   index** (`source: "staged"`). A finding never leaves its source ambiguous.
2. **Authorization precedes every projection (authority-model §5).** Written v1 has no
   per-region grants — disjoint governed regions are M9 Reknown's job (CONFLICTS #11) —
   so the rule is satisfied *vacuously* here, and this contract says so explicitly rather
   than letting a later reader assume it was considered. **Recorded fence:** when M9
   lands region grants, `written search` and `written desk` must be re-derived from the
   authorized view before candidates, counts, previews, or paths are computed. A v1
   search result set is not a template for a v2 one.

### 0.7 Stack gap SG-M8-1 — writ-core has no content, index, or path-commit verbs

Per the stack-first standing rule, this is stated as a gap and **not** worked around
product-side. Three verbs are missing from `@soverain/writ-core`'s public surface;
Written genuinely needs each, and each is a natural writ verb:

```ts
// PROPOSED additions to @soverain/writ-core (m4 contract amendment; new ADR).
// (a) needed by m8 §2 — search indexes HEAD content, and there is no way to read it.
export type BlobTextOutcome =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };
/** `git cat-file blob <sha>` through the runner; utf8 as the runner decodes it. */
export function readBlobText(library: Library, blobSha: string): BlobTextOutcome;

// (b) needed by m8 §4 — the hook must compare the STAGED content of a locked path.
export interface StagedEntry { readonly path: string; readonly blobSha: string | null; } // null = staged deletion
export type StagedOutcome =
  | { readonly ok: true; readonly entries: readonly StagedEntry[] }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };
/** `git diff --cached --name-only -z` + `git rev-parse :<path>`; sorted by path; unborn HEAD → every staged path. */
export function stagedEntries(library: Library): StagedOutcome;

// (c) needed by m8 §3 — a lock that is not committed is not a lock, and
//     `applyTracking` only ever adds files that are currently UNTRACKED
//     (`git ls-files --others`), so it no-ops on a manifest update.
export function commitPaths(
  library: Library, paths: readonly string[], message: WritMessage,
): CommitOutcome;   // `git add -- <paths>`; commit with renderMessage(message); empty diff → ok:true with HEAD
```

**(c) is an extraction, not an invention:** `applyDeskCommit` (m4 §5) already performs
exactly this — write files, `git add` exactly those paths, commit with `renderMessage` —
behind a cross-repo-only entry point. Making it a verb is the smallest honest fix.

**Procedure (DEVELOPMENT_PLAN standing rule, unchanged):** `stack-gaps/NNN-writ-content-
and-path-commit.md` → generic conformance tests in `conformance/writ/` (round-trip
`readBlobText` against a known blob; `stagedEntries` over add/modify/delete/rename;
`commitPaths` idempotence and empty-diff no-op) → the writ-core fix under its own ADR →
M8 tasks #2–#4 dispatch with **unchanged `test_content`**.

**Blocking map:** task #1 dispatches immediately; #2 needs (a); #3 needs (c); #4 needs
(b) and (c); #5/#6 need all three.

### 0.8 Raised, not silently decided

1. **ADR number** — as m7 §0.7 item 1: `[ADR-0012]` is assumed to be the single Wave-C
   interfaces ADR (the ADR-0006 precedent). Confirm before the pre-commit.
2. **"See what is new" is a v1 fence.** `soverain-build-spec.md` describes Written as
   letting a reader "look through different desks to see what is new"; products-1.0 —
   which is the frozen contract — lists only *"desk browsing, fast search, and a
   cryptographic lock manifest."* writ-core exposes **no history verb** (no log, no diff,
   no since-ref), so "what is new" would need a fourth stack addition. Resolved: it is
   **out of v1 scope**, recorded here rather than silently dropped, and its honest home
   is a future `writ log --desk` verb, not a Written-side `git log`.
3. **Product error class.** r3 §4 set a precedent that products get no error class
   ("it is a product, not a library"). Deviated from, with reason: Harken and Written are
   CLI-first products emitting machine-readable envelopes whose `errors` arrays need
   stable codes across versions, whereas a VS Code extension surfaces failures as UI
   messages. `WnCode` (§6.1) is therefore contractual.
4. **Search ranking is deliberately not relevance ranking.** §2.4 pins a total,
   deterministic order and no TF-IDF/BM25. Raised because "fast search" invites a scoring
   model; a non-deterministic ordering would be untestable and is declined.
5. **No FTS5.** The index is a hand-rolled posting-list table (§2.3), matching
   `renown-index`'s proven approach, because FTS5 availability differs between
   `bun:sqlite` and `node:sqlite` builds and the m2 seam pins only the common subset
   (prepare/exec/close, positional `?`). Raised because "use FTS" is the obvious first
   instinct.

---

## 1. `products/written/src/library.ts` — opening a library and browsing desks

### 1.1 Surface

```ts
import type { DeskDefinition, DeskSnapshot, GitRunner, Library, WrIssue } from "@soverain/writ-core";

export const DESKS_SCHEMA: "written-desks/1";
export const DESK_SCHEMA: "written-desk/1";

export interface OpenOptions { readonly root: string; readonly runner?: GitRunner; }
export type OpenOutcome =
  | { readonly ok: true; readonly library: Library; readonly id: string }   // id = §1.2 pin 2
  | { readonly ok: false; readonly errors: readonly WrIssue[] };
export function openWritten(options: OpenOptions): OpenOutcome;

export const ALL_FILES_DESK: "written-library";
export function allFilesDesk(): DeskDefinition;                 // §1.2 pin 3

export interface DesksReport {
  readonly schema: "written-desks/1";
  readonly enforcement: "advisory";
  readonly root: string;                    // canonical
  readonly head: string | null;
  readonly clean: boolean;
  readonly trackedCount: number;
  readonly desks: readonly { readonly name: string; readonly guidance: string; readonly members: number; readonly snapshotDigest: string }[];
}
export function browseDesks(library: Library): DesksReportOutcome;

export interface DeskReport {
  readonly schema: "written-desk/1";
  readonly enforcement: "advisory";
  readonly desk: string;
  readonly definitionDigest: string;
  readonly treeRef: string;
  readonly snapshotDigest: string;
  readonly members: readonly { readonly path: string; readonly blobSha: string }[];   // sorted by path
}
export function browseDesk(library: Library, name: string): DeskReportOutcome;

export function gitBlobId(text: string): string;                // §1.4
export function sha256Hex(text: string): string;
```

(`DesksReportOutcome`/`DeskReportOutcome` are the usual `{ok:true, report} | {ok:false,
errors}` discriminated pairs.)

### 1.2 Pins

1. `openWritten` = writ-core's `openLibrary(root, runner ?? systemGitRunner)`. A root
   that is not a git work tree is `WR001` lifted to `WN001`. Written never calls
   `initLibrary` — creating a repository is not a browser's job.
2. **Library id (pinned):** `"lib:" + sha256Hex(<the canonical, `realpath`-resolved
   root>)` — the m3 `ws:` discipline, so the same library under two spellings indexes
   once. The id is a **machine-local** identifier and **never** appears in
   `written/locks.json` (a committed file must be identical in every clone, §3.1).
3. **The all-files desk** is `desk({ name: "written-library", pattern: "**", guidance:
   "Every tracked text file in this library." })`. §7.2 asserts its snapshot membership
   equals `git ls-tree -r HEAD` path-for-path in a scratch repo containing nested
   directories and a dotfile. **If it does not, that is a kernel glob-v1 finding to raise
   under the m1 contract — not something Written routes around with its own matcher.**
4. `browseDesks` reads the store with `readDeskStore` (missing file = empty store, m4 §4
   pin 1) and snapshots each desk with `snapshotDesk`. The all-files desk is **not** in
   the store and is not listed by `browseDesks`; it is an internal projection.
5. Everything is read-only over the repository. `library.ts` writes no file and makes no
   commit.

### 1.3 Determinism

`browseDesk` output is a pure function of `(HEAD tree, desk definition)` — m4 §3 pin 3
gives that for `snapshotDigest`, and §7.2 pins it end-to-end: build the same tree twice
in two scratch repos with different wall-clock and different commit order, and the two
`written-desk/1` envelopes are **deep-equal after replacing `root`** (which is a temp
path). `treeRef` is git's HEAD tree id and is content-addressed, so it too is equal.

### 1.4 The git blob id (pinned formula, with a real oracle)

`gitBlobId(text)` = `sha1Hex("blob " + utf8ByteLength(text) + "\u0000" + text)` — the git
object-id formula, four lines, computed locally so that the `sha256` and the `blobSha`
recorded for a lock (§3.2) describe **the same bytes** by construction rather than by
hope. §7.2 cross-checks it against the real thing: in a scratch repo, for three fixture
texts (ascii, multibyte, one containing a lone `\n`), `gitBlobId(text)` equals
`git hash-object --stdin` through the runner. **That cross-check is the pin; the formula
is the implementation.** If writ-core later exposes a blob-id verb, Written switches to
it and the cross-check becomes its regression test.

---

## 2. `products/written/src/search.ts` — the index and the query (**blocked on SG-M8-1(a)**)

### 2.1 Surface

```ts
export const INDEX_SCHEMA: "written-index/1";
export const SEARCH_SCHEMA: "written-search/1";
export const SEARCH_MIGRATIONS: readonly Migration[];      // version 1 (§2.3)
export const MAX_INDEXED_BYTES: 1_048_576;
export const MIN_TOKEN_LENGTH: 2;
export const MAX_TOKEN_LENGTH: 64;

export function tokenize(text: string): readonly { readonly token: string; readonly count: number; readonly firstOffset: number }[];

export interface SearchStoreOptions { readonly db?: string; readonly env: Readonly<Record<string, string | undefined>>; }
export class SearchStore {
  constructor(options: SearchStoreOptions);                // resolveDatabasePath("written", "index.db", env) unless options.db
  reindex(library: Library, libraryId: string): IndexReport;
  search(libraryId: string, query: string, options?: { readonly limit?: number; readonly paths?: readonly string[] }): SearchReport;
  close(): void;
}

export interface IndexReport {
  readonly schema: "written-index/1";
  readonly enforcement: "advisory";
  readonly library: string;                 // lib:…
  readonly head: string | null;
  readonly documents: number;
  readonly added: number; readonly updated: number; readonly removed: number; readonly unchanged: number;
  readonly skipped: readonly { readonly path: string; readonly reason: "too-large" | "binary" | "unreadable" }[];  // sorted by path
  readonly tokens: number;                  // distinct tokens in the library after the run
}

export interface SearchReport {
  readonly schema: "written-search/1";
  readonly enforcement: "advisory";
  readonly library: string;
  readonly query: string;
  readonly tokens: readonly string[];       // the tokenized query, in order, deduped
  readonly total: number;                   // matching documents before `limit`
  readonly results: readonly {
    readonly path: string;
    readonly blobSha: string;
    readonly matched: number;               // distinct query tokens present
    readonly occurrences: number;           // summed counts
    readonly firstOffset: number;           // min firstOffset across matched tokens
  }[];
}
```

### 2.2 Pins — the tokenizer (fully pinned; nothing here may be "improved" by an executor)

1. `text.normalize("NFC")`, then `.toLowerCase()` (default locale-independent lowercase).
2. Split on `/[^\p{L}\p{N}_]+/u`.
3. Drop tokens shorter than `MIN_TOKEN_LENGTH` or longer than `MAX_TOKEN_LENGTH`.
4. Result is sorted by token (code point), each carrying `count` and `firstOffset` — the
   **UTF-8 byte offset** of the token's first occurrence in the *original* text (m2's
   byte-offset discipline; not a UTF-16 index).
5. `tokenize` is pure and total: empty text → `[]`. No stemming, no stopwords, no
   synonyms — all three are recorded fences (they would make results locale- and
   version-dependent and are not testable as pins).

### 2.3 Pins — the store

1. **Schema v1 (pinned, one migration, no down-migrations):**
   ```sql
   CREATE TABLE libraries (id TEXT PRIMARY KEY, root TEXT NOT NULL, head TEXT, indexed_at TEXT NOT NULL);
   CREATE TABLE documents (id INTEGER PRIMARY KEY, library_id TEXT NOT NULL, path TEXT NOT NULL,
     blob_sha TEXT NOT NULL, bytes INTEGER NOT NULL, tokens INTEGER NOT NULL, UNIQUE(library_id, path));
   CREATE TABLE postings (token TEXT NOT NULL, document_id INTEGER NOT NULL, count INTEGER NOT NULL,
     first_offset INTEGER NOT NULL, PRIMARY KEY (token, document_id));
   CREATE INDEX postings_document ON postings (document_id);
   ```
   Reached only through `@soverain/soverain-sqlite`'s seam (prepare/exec/close,
   positional `?`). No FTS5 (§0.8 item 5). The store lives at
   `$SOVERAIN_HOME/written/index.db` — derived data, never inside the library, never
   committed.
2. **Content comes from HEAD via `readBlobText`** (SG-M8-1(a)), for the members of the
   §1.2.3 all-files desk. The working tree is never indexed: a dirty file would be
   indexed under a `blob_sha` that does not describe it (§0.6 item 1).
3. **Reindex is incremental and deterministic.** Diff the desk snapshot against the
   `documents` rows for this library by `(path, blob_sha)`: equal → `unchanged`
   (untouched); path present with a different sha → `updated` (postings deleted and
   re-inserted); new path → `added`; absent path → `removed`. The counts in
   `written-index/1` are exactly these four partitions and they sum to
   `documents + removed`.
4. **Skips (pinned, before tokenization):** `bytes > MAX_INDEXED_BYTES` →
   `"too-large"`; a `\u0000` **or** `�` in the first 8000 code units of the decoded
   text → `"binary"` (the runner decodes utf8, so a replacement character is the signal a
   blob was not text); `readBlobText` failure → `"unreadable"`. A skipped document is
   still counted in `documents` **only** if it was already indexed and is now removed —
   otherwise it holds no postings and is absent from `documents`. Skips are reported, not
   silent.

### 2.4 Pins — the query (total order, no relevance model)

1. The query is tokenized by the same `tokenize` (its `count`/`firstOffset` are ignored),
   deduped, order preserved → `SearchReport.tokens`. Zero tokens → `total: 0`,
   `results: []`, exit 0 (a query of punctuation is not an error).
2. A document matches if it holds a posting for **at least one** query token (OR
   semantics; AND is `--all`, a recorded v1 fence — declined to keep one pinned order).
3. **Ordering (total, deterministic):** `matched` desc, then `occurrences` desc, then
   `path` asc by Unicode code point. Ties are impossible past `path` because
   `UNIQUE(library_id, path)` holds. `--limit` (default 20, `0` = unlimited) truncates
   after ordering; `total` is the count **before** truncation.
4. `options.paths` (the `--desk <name>` filter) restricts candidates to that desk's
   snapshot member paths, computed at query time from HEAD — the desk is a *view*, and
   filtering by it is a projection over the same snapshot, not a second index.

---

## 3. `products/written/src/lock.ts` — the lock manifest (**blocked on SG-M8-1(c)**)

### 3.1 The manifest — `written/locks.json`

Repo-relative, **committed**, and deliberately **not** hidden: harkness's
`enumerateUniverse` skips every dot-segment (m3 §2.2.3), so a manifest under `.written/`
could not be named by a scope at all. `written/` is a new product-owned directory that
collides with nothing (`writ/` belongs to writ-core).

```jsonc
{
  "schema": "written-lock/1",
  "enforcement": "advisory",
  "entries": [
    { "kind": "file", "target": "specs/normative/products-1.0.md",
      "blobSha": "<40 lowercase hex>", "sha256": "<64 lowercase hex>", "bytes": 2431,
      "lockedAt": "2026-08-15T00:00:00Z", "adr": "ADR-0004", "reason": "frozen normative document" },
    { "kind": "desk", "target": "normative-specs",
      "definitionDigest": "<64 hex>", "snapshotDigest": "<64 hex>",
      "members": [ { "path": "…", "blobSha": "<40 hex>", "sha256": "<64 hex>", "bytes": 0 } ],
      "lockedAt": "…", "adr": "ADR-0004", "reason": "…" }
  ],
  "manifestDigest": "<64 lowercase hex>"
}
```

Pins:

1. **Canonical bytes** (the m4 §4 pin 2 discipline): pretty-printed JSON, 2-space indent,
   keys in **schema order** as written above, `entries` sorted by `(kind, target)` with
   `kind` ordered `"desk"` before `"file"` (code point), desk `members` sorted by `path`,
   LF line endings, one trailing newline. Byte-identical for equal manifests.
2. **`manifestDigest`** = `sha256Hex` of the canonical JSON (sorted keys recursively,
   `JSON.stringify` escaping, no whitespace, single line) of
   `{ schema, enforcement, entries }` — the digest field itself excluded (the m4 §3 pin 3
   discipline). Its limits are §0.5.3.
3. **`adr` is mandatory** on every entry and must match `/^ADR-[0-9]{4}$/`. A lock
   without an ADR reference is refused (`WN005`). This is the D3 ratchet expressed in the
   data: *"spec edits need unlock + ADR"* is checkable because the ADR is recorded at
   lock time and required again at unlock time.
4. **`lockedAt`** is ISO-8601 UTC seconds from the injected clock. It is excluded from
   every determinism assertion (the r2 §7.3 precedent) and from `manifestDigest`'s
   stability claims across *runs* — two manifests locking the same content at different
   times legitimately differ.
5. A missing manifest file is an **empty manifest** (`entries: []`), not an error — the
   m4 §4 pin-1 "missing file = empty store" discipline.

### 3.2 Surface

```ts
export const LOCK_SCHEMA: "written-lock/1";
export const VERIFY_SCHEMA: "written-verify/1";
export const LOCK_MANIFEST_PATH: "written/locks.json";

export function readManifest(library: Library): ManifestOutcome;        // missing → empty
export function renderManifest(manifest: LockManifest): string;         // §3.1 pin 1 bytes
export function manifestDigest(manifest: LockManifest): string;         // §3.1 pin 2

export interface LockRequest {
  readonly library: Library;
  readonly kind: "file" | "desk";
  readonly target: string;
  readonly adr: string;
  readonly reason: string;
  readonly clock: Clock;
  readonly commit: boolean;                 // default true; --no-commit sets false
}
export function lockTarget(request: LockRequest): LockOutcome;
export function unlockTarget(request: Omit<LockRequest, "kind" | "reason"> & { readonly reason?: string }): LockOutcome;
export type LockOutcome =
  | { readonly ok: true; readonly manifest: LockManifest; readonly commitId: string | null }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

export type VerifySource = "worktree" | "staged";
export interface VerifyFinding {
  readonly kind: "content-drift" | "missing" | "untracked" | "manifest-drift" | "desk-membership-drift" | "unreadable";
  readonly target: string;
  readonly path: string | null;             // the member path for desk findings, else = target
  readonly source: VerifySource;
  readonly expected: string;                // the locked digest, or the locked snapshotDigest
  readonly actual: string | null;
  readonly detail: string;
}
export interface VerifyReport {
  readonly schema: "written-verify/1";
  readonly enforcement: "advisory";
  readonly ok: boolean;                     // findings.length === 0
  readonly root: string;
  readonly source: VerifySource;
  readonly manifestDigest: string;
  readonly manifestCommitted: boolean;
  readonly locked: number;                  // entries
  readonly checked: number;                 // files + desk members actually compared
  readonly hookInstalled: boolean;
  readonly hookPath: string | null;
  readonly findings: readonly VerifyFinding[];   // sorted by (target, path, kind)
}
export function verify(library: Library, options: { readonly source: VerifySource; readonly hooks?: string }): VerifyOutcome;

export function emitScopeBook(library: Library, name?: string): ScopeBookOutcome;   // §3.5
```

### 3.3 Pins — locking

1. **`lockTarget` with `kind: "file"`** requires the target to be **tracked at HEAD**
   (a member of the §1.2.3 all-files desk) — an untracked file cannot be locked
   (`WN006`), because a lock on something git does not know about is unverifiable in a
   fresh clone. The recorded `sha256` and `bytes` come from the **working-tree** bytes
   read with `node:fs`, and `blobSha` is `gitBlobId` of **those same bytes** (§1.4), so
   the pair always describes one byte string. If that `blobSha` differs from the target's
   HEAD blob sha, the lock still succeeds and `verify` immediately reports
   `content-drift` — the honest outcome for locking a dirty file, rather than a silent
   inconsistency.
2. **`kind: "desk"`** locks the desk's `definitionDigest` + `snapshotDigest` and every
   member with `blobSha` (from the snapshot) and `sha256` (from the working-tree bytes of
   that path). A desk with zero members is refused (`WN007`) — **a lock over nothing is
   the vacuous lock, and `verify` would report it clean forever.**
3. **Re-locking an existing target replaces its entry** (upsert by `(kind, target)`) and
   requires an `adr` again. Locking a target already locked with identical content is a
   no-op returning `ok:true` with the unchanged manifest and `commitId: null`.
4. **`unlockTarget` requires `--adr`** (`WN005` otherwise) and removes the entry. It
   never touches the target's content.
5. **The commit (when `commit` is true)** is
   `commitPaths(library, [LOCK_MANIFEST_PATH], renderMessage({ verb: "track", subject,
   meta: { action: "lock" | "unlock", target, adr, manifestDigest } }))`.
   `verb: "track"` is writ's vocabulary (`WritMessage.verb` is the closed pair
   `"track" | "desk-commit"`), and it is accurate — Written is asking writ to track a
   file it wrote; the action rides `meta`. **Recorded fence:** if writ's verb union later
   gains `"lock"`, Written switches and `parseMessage` round-trips unchanged.
   `subject` is `` `lock ${target}` `` / `` `unlock ${target}` ``, single line, ≤ 72
   chars (m4 §2 pin 2).

### 3.4 Pins — verification

1. **`source: "worktree"`** (the default) reads each locked path with `node:fs` and
   compares `sha256`. Absent file → `missing`. Unreadable → `unreadable`. No longer
   tracked at HEAD → `untracked`. Different hash → `content-drift`.
2. **`source: "staged"`** compares `stagedEntries(library)` (SG-M8-1(b)): a locked path
   present in the staged set whose `blobSha` differs from the manifest's is
   `content-drift`; a staged deletion (`blobSha === null`) is `missing`. **A locked path
   that is not staged at all produces no finding** — this is what keeps the hook from
   refusing unrelated commits (§4.3 arm D).
3. **`manifest-drift`** when `manifestDigest(readManifest(...))` differs from the
   manifest's own recorded `manifestDigest`.
4. **`desk-membership-drift`** when a locked desk's current `snapshotDigest` differs from
   the locked one — a member added or removed is a change to what the lock covers, and
   it is reported even when every individual member still hashes clean.
5. `hookInstalled`/`hookPath` come from §4's `hookStatus`; `verify` never installs
   anything.
6. **`ok` is `findings.length === 0`, and `locked` is reported alongside it precisely
   because `ok` alone is vacuous:** a repository with no locks verifies clean. Every
   consumer of `ok` in this contract also reads `locked` (§5).

### 3.5 `emitScopeBook` — the `hark-scope/1` seam (data, never a dependency)

Returns a `hark-scope/1` book (m7 §1.1) — Written **does not** import Harken, and
Harken does not import Written; the envelope is frozen by m7 §8 and both sides implement
against the text (the r3 §0.6 envelope-decoupling doctrine, applied to a file):

```jsonc
{ "schema": "hark-scope/1", "name": "written-lockout", "compose": "any",
  "guidance": "Emitted by Written from written/locks.json. Advisory: this records decisions; it enforces nothing on macOS.",
  "atoms": [
    { "noun": "written-read",  "guidance": "Read and list every tracked file.",        "operations": ["fs.read", "fs.list"],            "resources": { "op": "always" } },
    { "noun": "written-write", "guidance": "Write anywhere the lock does not forbid.", "operations": ["fs.write", "fs.create", "fs.delete"], "resources": { "op": "always" } }
  ],
  "exclude": [
    { "noun": "written-locked", "guidance": "Locked by Written; changing this requires an unlock recorded against an ADR.",
      "operations": ["fs.write", "fs.create", "fs.delete"],
      "resources": { "op": "in", "field": "resource", "values": ["…locked paths, sorted by code point, unique…"] } }
  ]
}
```

Pins:

1. `values` covers every locked **file** target plus every **member path** of every
   locked desk, deduped and sorted by Unicode code point. Zero locked paths → the
   `exclude` array is **omitted entirely** (an empty exclusion clause would be a rule
   that admits nothing and reads as if something were protected).
2. **Every emitted atom is validated with harkness-core's `parseScopeTemplate` before the
   book is returned** (§0.1). A rejected atom is `WN008` and **nothing is emitted** — the
   pre-write validation discipline.
3. `name` defaults to `"written-lockout"` and must match the kernel compound-noun
   grammar.
4. **The honesty note above is part of the emitted bytes**, not decoration: a scope book
   that travels to another machine carries its own label (§0.5.2).

---

## 4. `products/written/src/hook.ts` — the verify hook (**blocked on SG-M8-1(b)**)

### 4.1 Surface

```ts
export const HOOK_MARKER_BEGIN: "# >>> written verify hook (managed) >>>";
export const HOOK_MARKER_END:   "# <<< written verify hook (managed) <<<";
export const HOOK_REFUSAL_PREFIX: "written: commit refused — ";

export interface HookStatus {
  readonly installed: boolean;
  readonly path: string | null;              // absolute
  readonly hooksDir: string;                 // resolved per §4.2 pin 1
  readonly managed: boolean;                 // our marker block is present
  readonly foreign: boolean;                 // a pre-commit hook exists that is not ours
}
export function hookStatus(library: Library, override?: string): HookStatus;
export function renderHook(): string;                                   // the generated body, byte-pinned modulo §4.2 pin 3
export function installHook(library: Library, options: { readonly force: boolean; readonly hooks?: string }): HookOutcome;
export function removeHook(library: Library, options?: { readonly hooks?: string }): HookOutcome;

export interface HookCheck {
  readonly refused: boolean;
  readonly findings: readonly VerifyFinding[];
  readonly message: string;                  // exactly what the hook writes to stderr
}
export function checkStaged(library: Library): HookCheck;               // the hook's whole logic, as a pure-ish function
```

### 4.2 Pins

1. **Hooks directory resolution:** `git rev-parse --git-path hooks` through the runner
   (which honors `core.hooksPath` and worktrees). `options.hooks` overrides it. **The
   host-repo guard of §0.2.3 applies here and is asserted.**
2. **`installHook` refuses (`WN009`) when a `pre-commit` file exists that does not carry
   `HOOK_MARKER_BEGIN`**, unless `force` is set; with `force` it replaces the file. When
   our marker block is already present, the block is replaced in place and the rest of
   the file is preserved byte-for-byte. Mode `0o755`.
3. **The hook body is a two-line shell script** delegating to the CLI, so the logic lives
   in TypeScript and stays testable:
   ```sh
   #!/usr/bin/env sh
   # >>> written verify hook (managed) >>>
   exec "$WRITTEN_BIN" verify --staged --hook --root "$(git rev-parse --show-toplevel)"
   # <<< written verify hook (managed) <<<
   ```
   `$WRITTEN_BIN` is materialized at install time as an absolute invocation (recorded in
   the generated bytes); the marker lines and the `--staged --hook` flags are pinned,
   the interpolated path is not.
4. **`checkStaged` is `verify(library, { source: "staged" })`** plus the refusal
   rendering. It refuses iff `findings.length > 0`. The refusal message is pinned:
   ```
   written: commit refused — 2 locked target(s) modified
     specs/normative/products-1.0.md   locked 2026-08-15T00:00:00Z   ADR-0004
     specs/normative/kernel-1.0.md     locked 2026-08-15T00:00:00Z   ADR-0004
   unlock with: written unlock <target> --adr ADR-NNNN
   ```
   The **first line is byte-pinned** (prefix + count + the literal
   ` locked target(s) modified`); the demo greps it. Target lines are sorted by target.
5. **Exit codes from the hook path:** `0` allow, `1` refuse, `2` the hook could not do
   its job (unopenable library, unreadable manifest). A hook that cannot decide **must
   refuse**: `2` is non-zero and git aborts the commit. Fail-closed, stated.
6. `written verify --hook` differs from plain `verify` in exactly two ways: it prints the
   §4.2.4 message to **stderr** instead of a report to stdout, and it never prints the
   banner (git hook output is already prefixed by git). All other behavior is identical.

### 4.3 The lock-is-real law (binding on every M8 suite, demo step, and future change)

> A refusal is a *decision that stopped a commit*. A demonstration that does not
> distinguish it from a broken repository demonstrates nothing.

Four arms over one scratch repository, one hook installation, one manifest:

| Arm | Setup | Pinned observations |
|---|---|---|
| **A — positive control** | edit an **unlocked** tracked file, `git add`, `git commit` | commit **succeeds**; `HEAD` advances; hook exit `0` |
| **B — the refusal** | edit a **locked** file (same edit shape, same repo, same hook), `git add`, `git commit` | commit **fails**; hook exit `1`; stderr's first line equals the §4.2.4 pinned line with count `1`; **`HEAD` is unchanged**; the edit is **still staged** (a hook refuses, it does not revert) |
| **C — the bypass / mutation arm** | the same staged edit, `git commit --no-verify` | commit **succeeds**; then `written verify` exits `1` with `findings[0].kind === "content-drift"` and `findings[0].target` = the locked path |
| **D — the over-block guard** | locked file left **dirty but unstaged**; stage and commit only an unrelated unlocked file | commit **succeeds**; hook exit `0`; `findings` from `--staged` is empty while `--worktree` reports the drift |

Cross-arm pins:

- **P-identity:** arms A and B apply the *same* edit function to two files that differ
  only in being locked, and the two files' pre-edit content is byte-equal (a fixture
  pair). Read the target names out of the `written-lock/1` manifest, not out of the
  test's variables.
- **P-freshness:** `HEAD` is captured before each arm and compared after, so B's
  "unchanged" cannot be inherited from a repo that was already stuck.

**Mutation register — what single edit must turn something red:**

| Pin | The single edit that must turn something red |
|---|---|
| A succeeds | install a hook that refuses unconditionally → **A red** |
| B refuses | make `checkStaged` compare the worktree instead of the index → B still refuses but **D goes red** (it would refuse the unrelated commit) |
| B's HEAD unchanged | make the hook exit 0 while printing the message → B red |
| C succeeds | break the repo (bad git identity, read-only dir) → **C red, and C going red retroactively invalidates B** |
| C's finding | make `verify` compare nothing (empty manifest, or `locked === 0`) → C red |
| D succeeds | make the hook judge the worktree → D red |

**Arm C is the permanently wired mutation test for arm B, and arm D for the
over-blocking direction.** A wave that keeps B and drops either has re-created the R4
vacuous-pass class and the merge gate must reject it.

---

## 5. D3 gate mechanics — what Written must expose for the ratchet to be checkable

DEVELOPMENT_PLAN D3: *"after M8: frozen specs hash-locked (Written); spec edits need
unlock + ADR."* Mechanically:

```ts
export interface D3Verdict { readonly pass: boolean; readonly reasons: readonly string[]; }
export function d3Predicate(report: VerifyReport, options: { readonly minimumLocked: number }): D3Verdict;
```

**The predicate (pinned, and pinned this way on purpose):**

```
pass  ⇔  report.ok
      ∧  report.locked >= options.minimumLocked   (and minimumLocked > 0)
      ∧  report.hookInstalled
      ∧  report.manifestCommitted
```

`report.ok` alone is **satisfied by its own failure mode**: a repository with an empty
manifest verifies clean and would sail through a naive gate. That is the R4 defect class
(a pin satisfiable by the emptiness it exists to exclude), and it is closed by requiring
a non-empty, *sufficient* lock set — for D3 entry, `minimumLocked` is the count of files
under `specs/normative/` — plus an installed hook (a manifest nobody consults is not a
ratchet) and a committed manifest (a lock that exists only in one working tree does not
survive a clone). `d3Predicate` returns every failing clause in `reasons` so the gate
file records *why*.

**Conformance obligations (§7.2):** (a) an empty manifest gives `ok: true`,
`locked: 0`, and `d3Predicate(..., { minimumLocked: 1 }).pass === false` with a reason
naming the emptiness — the anti-vacuity test; (b) one drifted target flips `ok` and
`pass` to false; (c) locks present but the hook removed → `pass` false; (d) locks present
and committed with the hook installed → `pass` true.

The D3 gate file is `written verify --json` plus this verdict; producing it is one
command, which is the whole point.

---

## 6. Error and exit-code law

### 6.1 `WrittenError` / `WnCode` (reserved prefix **WN**; unused elsewhere in the repo)

| Code | Meaning |
|---|---|
| WN001 | not a writ library (lifts WR001) |
| WN002 | git invocation failed where success was required (lifts WR002) |
| WN003 | malformed lock manifest (schema, shape, unknown field, bad digest) |
| WN004 | search index unavailable or corrupt (wraps the SQ condition) |
| WN005 | missing or malformed `--adr` on a lock or unlock |
| WN006 | lock target is not tracked at HEAD |
| WN007 | lock target is a desk with zero members (a vacuous lock) |
| WN008 | emitted scope book rejected by `parseScopeTemplate` (carries the lifted `HkIssue`s) |
| WN009 | a foreign `pre-commit` hook exists and `--force` was not given |
| WN010 | hook could not decide (unreadable manifest or library) — fail-closed, refuses |
| WN011 | internal invariant violation |

writ `WR*` and harkness `HK*` codes appear **unwrapped** inside envelope `errors`
arrays where they originated; Written never renames a stack error.

### 6.2 Exit codes

`0` ok · `1` reported finding (verify findings, a refused hook check, a failed D3
predicate, an empty search result set is **not** a finding and is `0`) · `2` usage or
environment (bad flags, WN001, WN003, WN005–WN009, unopenable index). The hook path uses
the same three codes with the §4.2.5 meaning.

---

## 7. Fixtures, conformance, and per-task test counts

### 7.1 Pre-committed fixtures (`[ADR-0012]`, architect-authored, json/md only)

| File | Content |
|---|---|
| `conformance/fixtures/written/repo-skeleton.json` | `written/repo-skeleton@1`: the scratch library the suites and the demo materialize — `specs/frozen-a.md` and `specs/frozen-b.md` (**byte-equal content**, the §4.3 P-identity pair: one gets locked, one does not), `docs/guide.md` and `docs/notes.md` (search corpus with one shared token and one unique token each, plus one multibyte token), `src/app.ts`, a nested `src/lib/util.ts`, `bin/blob.dat` (contains a `\u0000` — the binary-skip vector), and a `large.txt` marker whose size the materializer inflates past `MAX_INDEXED_BYTES` (the too-large vector) |
| `conformance/fixtures/written/desks.json` | the desk-store bytes to seed: `specs` (`**/*.md` under `specs/`), `sources` (`src/**`) — one desk that will be locked and one that will not |
| `conformance/fixtures/written/search-cases.json` | `{ "cases": [ { "query", "expect": { "tokens", "total", "paths" } } ] }` — single token, two tokens (OR), a token present in both documents (ordering vector: `matched` then `occurrences` then `path`), punctuation-only (empty tokens, `total: 0`), a multibyte token, a token below `MIN_TOKEN_LENGTH` |
| `conformance/fixtures/written/manifest-cases.json` | `{ "cases": [ { "name", "manifest", "expect": { "code", "path" } } ] }` — unknown field, wrong `schema`, missing `adr`, malformed `adr`, wrong `manifestDigest`, unsorted `entries`, a desk entry with `members: []` |
| `conformance/fixtures/written/blob-id-vectors.json` | three `{ "text", "note" }` records (ascii, multibyte, trailing-newline) for the §1.4 `git hash-object` cross-check — **expected hashes are computed by the oracle at test time, never frozen here** |

### 7.2 Conformance suites

**Package suites** (`products/written/test/`, riding their own task):
`library.test.ts` (§1 — open/refuse, library id under two spellings, all-files desk vs
`git ls-tree -r HEAD`, `browseDesks`/`browseDesk` determinism across two scratch repos,
the §1.4 blob-id oracle cross-check), `search.test.ts` (§2 — the tokenizer pins, the four
reindex partitions, the three skip reasons, `search-cases.json`, the `--desk` projection,
`written-index/1` count arithmetic), `lock.test.ts` (§3 — canonical bytes and
`manifestDigest`, `manifest-cases.json`, lock/unlock/re-lock/no-op, the ADR requirement,
the zero-member refusal, all six finding kinds, `emitScopeBook` including the
omit-`exclude`-when-empty rule and the `parseScopeTemplate` gate), `hook.test.ts` (§4 —
hooks-dir resolution incl. `core.hooksPath`, foreign-hook refusal and `--force`,
marker-block replacement preserving the rest, `checkStaged`, the pinned refusal line, the
§0.2.3 host-repo guard, the fail-closed `2`), `cli.test.ts` (§8 verb/argv table, exit
codes, `--json` envelope shapes).

**`conformance/written/lock-is-real.test.ts`** (the fan-in, task #6) owns:
1. **the §4.3 four-arm law**, driven through the **real `git commit`** in a scratch repo
   with the hook installed, including P-identity and P-freshness;
2. **the §0.5 honesty sweep**: `enforcement` present and `"advisory"` on every envelope
   the whole suite produced; the mutation check (schema with the field removed rejects a
   valid envelope); the §0.5.4 word grep over `products/written/src/**`, `renderHook()`'s
   output, and `checkpoints/m8-demo.sh`;
3. **the §0.2.1 sweep**: no `node:child_process` import anywhere under
   `products/written/src/`; no import of `@soverain/harkness-run`; the harkness-core
   import set is exactly `{ parseScopeTemplate }` plus types;
4. **the §5 D3 legs**, all four, the empty-manifest anti-vacuity case first;
5. **the `hark-scope/1` round trip**: `emitScopeBook` output validates against the m7 §1.1
   schema, and every atom survives `parseScopeTemplate`;
6. **the m4-demo leg**: `bash checkpoints/m4-demo.sh` exits 0 unchanged;
7. `checkpoints/m8-demo.sh` and `conformance/node-smoke-m8.mjs`.

### 7.3 `checkpoints/m8-demo.sh` (the dev_plan M8 demo line, end to end)

Temp `SOVERAIN_HOME`, `mktemp -d` scratch repo built with `git init -b main`,
`trap cleanup EXIT`, read-only over the development repo except `dist/`. Never installs a
hook outside the scratch repo. Steps: (0) wiring + `bunx tsc -b`; (1) materialize the
skeleton, seed the desks, commit; (2) `written desks` and `written desk specs`;
(3) `written index` then `written search "<token>"` — asserts the pinned ordering and a
non-zero `total` (**a search demo that matched nothing would be the vacuous pass here**);
(4) `written lock specs/frozen-a.md --adr ADR-0004 --reason "frozen spec"` — commits the
manifest; (5) `written hook install`; (6) **arm A** — edit `specs/frozen-b.md`
(the byte-equal unlocked twin), commit **succeeds**; (7) **arm B** — the same edit on
`specs/frozen-a.md`, commit **fails**, greps the pinned refusal first line, asserts HEAD
unchanged; (8) **arm C** — `git commit --no-verify` succeeds, then `written verify --json`
exits 1 with `content-drift` (the demo prints the honest limit out loud); (9) **arm D** —
an unrelated staged commit succeeds while the locked file is dirty; (10) `written scope
--json` → validate the `hark-scope/1` envelope, and **if a `hark` bin resolves**, run
`hark ground <that file> --workspace <scratch> --json` and assert exit 0 with
`enforcement: "advisory"` — **skipped with a printed reason when Harken is absent**
(products-1.0 uninstall-independence: Written's core workflow must pass with every other
product uninstalled); (11) `written verify --json` + the D3 predicate; (12)
`bash checkpoints/m4-demo.sh`; (13) `node conformance/node-smoke-m8.mjs`. Prints
`M8 CHECK-IN: PASS`.

`conformance/node-smoke-m8.mjs`: `bunx tsc -b products/written`, import the `dist/` root
under stock Node, and run two pure ops — `manifestDigest(<pinned manifest>)` equals a
value recomputed in the smoke itself from `renderManifest`, and
`d3Predicate({ …locked: 0… }, { minimumLocked: 1 }).pass === false`.

### 7.4 Per-task test counts (tdd-developer finalizes; `number_of_tests` must equal the mechanically verified suite total — standing rule)

| Task | Suite | Tests |
|---|---|---|
| #1 | `products/written/test/library.test.ts` | 12 |
| #2 | `products/written/test/search.test.ts` | 14 |
| #3 | `products/written/test/lock.test.ts` | 15 |
| #4 | `products/written/test/hook.test.ts` | 12 |
| #5 | `products/written/test/cli.test.ts` | 14 |
| #6 | `conformance/written/lock-is-real.test.ts` | 14 |
| | **total** | **81** |

## 8. `products/written/src/cli.ts` (+ `src/index.ts`) — the `written` bin

`node:util.parseArgs`, strict, `allowPositionals: true`. Exit codes per §6.2. Every
human-readable stdout and stderr document opens with the pinned banner
`written: advisory — locks are verified and refused at commit time, not enforced by the OS`
— **except** the `--hook` path (§4.2.6).

### 8.1 Verb table (argv is exact)

| Verb | argv |
|---|---|
| desks | `written desks [--root <path>] [--json]` |
| desk | `written desk <name> [--root <path>] [--json]` |
| index | `written index [--root <path>] [--json]` |
| search | `written search <query> [--desk <name>] [--limit <n>] [--root <path>] [--json]` |
| lock | `written lock <target> --adr <ADR-NNNN> [--desk] [--reason <text>] [--no-commit] [--root <path>] [--json]` |
| unlock | `written unlock <target> --adr <ADR-NNNN> [--desk] [--no-commit] [--root <path>] [--json]` |
| verify | `written verify [--staged] [--hook] [--root <path>] [--json]` |
| hook | `written hook (install [--force] \| remove \| status) [--hooks <path>] [--root <path>] [--json]` |
| scope | `written scope [--name <noun>] [--root <path>] [--json]` |

**NORMATIVE** — asserted byte-for-byte by §7.2 and by `checkpoints/m8-demo.sh`:

```sh
written index --root "$REPO" --json
written search "harkness" --root "$REPO" --json
written lock specs/frozen-a.md --adr ADR-0004 --reason "frozen spec" --root "$REPO" --json
written hook install --root "$REPO" --json
written verify --root "$REPO" --json
written verify --staged --hook --root "$REPO"
written scope --root "$REPO" --json
```

**ILLUSTRATIVE** — shape only, asserted nowhere:

```sh
written desk specs --json | jq '.members[].path'
written lock normative-specs --desk --adr ADR-0004 --reason "spec freeze"
```

### 8.2 `src/index.ts` (task #5, `[ADR-0012]`)

Exports, flat and named: `runCli`, `openWritten`, `allFilesDesk`, `browseDesks`,
`browseDesk`, `gitBlobId`, `tokenize`, `SearchStore`, `readManifest`, `renderManifest`,
`manifestDigest`, `lockTarget`, `unlockTarget`, `verify`, `emitScopeBook`, `hookStatus`,
`renderHook`, `installHook`, `removeHook`, `checkStaged`, `d3Predicate`,
`WrittenError`, the schema constants, `LOCK_MANIFEST_PATH`, and the public types — **and
nothing else**. No `allows`, no `ground`, no `grant`, no `scope`-typed *value* other than
the plain `hark-scope/1` JSON `emitScopeBook` returns; no re-export of any writ or
harkness surface. `runCli(argv, env): Promise<number>` is the testable entry;
`src/cli.ts` is the bin and is **not** exported.

## 9. Freeze list (freezes at M8 close)

New and frozen by this contract `[ADR-0012]`: `written-lock/1` (the manifest **and** its
canonical byte rendering), `written-verify/1`, `written-desks/1`, `written-desk/1`,
`written-index/1`, `written-search/1`, `written/repo-skeleton@1`; the search schema v1
tables of §2.3; the tokenizer of §2.2; the manifest path `written/locks.json`; the hook
markers and the §4.2.4 refusal first line; the §8.1 verb/argv table; the §6.1 WN table
and the §6.2 exit law; the D3 predicate of §5. Consumed frozen and unchanged: the entire
m4 surface **plus the three SG-M8-1 verbs once accepted**, and `hark-scope/1` (m7 §1.1,
m7 §8).

## 10. Task → contract-section map (6 tasks, one module boundary each)

| # | task.file | Contract § | Sub­tasks | Tests | Depends on | Gap |
|---|---|---|---|---|---|---|
| 1 | `products/written/src/library.ts` | §1, §0.1 | 2 (open + ids + all-files desk; browse reports + blob-id oracle) | 12 | — (manifest owner) | — |
| 2 | `products/written/src/search.ts` | §2, §0.6 | 3 (tokenizer; store schema + incremental reindex + skips; query order + desk projection) | 14 | #1 | **SG-M8-1(a)** |
| 3 | `products/written/src/lock.ts` | §3, §0.5 | 3 (manifest bytes + digest + read; lock/unlock/commit; verify findings + `emitScopeBook`) | 15 | #1 | **SG-M8-1(c)** |
| 4 | `products/written/src/hook.ts` | §4 | 2 (status/install/remove + host-repo guard; `checkStaged` + the refusal rendering) | 12 | #3 | **SG-M8-1(b)** |
| 5 | `products/written/src/cli.ts` (+ `src/index.ts` `[ADR-0012]`, root `written` script) | §8, §5, §6 | 3 (desks/desk/index/search; lock/unlock/verify/hook; scope + renderers + exit law) | 14 | #2, #4 | all |
| 6 | `conformance/written/lock-is-real.test.ts` | §4.3, §7.2, §7.3 | 2 (the four-arm law + sweeps; D3 legs + demo + node-smoke) | 14 | #5 | all |

Within-stream order: `1 → {2, 3} → 4 → 5 → 6`, with #2 and #3 parallelizable once
SG-M8-1 lands (they touch disjoint files and share only §1's surface).
**On subtask sizing:** as m7 §9 — DEVELOPMENT_PLAN's "3–7 subtasks" line is superseded in
force by the later standing rule *"one commit per subtask, and prefer single-subtask
tasks"* and by shipped R3/R4 practice; this map follows the later rule at 2–3, and the
section boundaries above already cut cleanly if the orchestrator wants the wider band.

Each task's `subagent_context` = its contract sections plus **only** the normative
sections named there (products-1.0 writ row + standing product rules;
authority-model-1.0 §3/§5/§7 invariant 7; CONFLICTS #9/#11) plus the m4 sections it
consumes — never the whole repository, never the whole of m4.

**Merge dependencies.** M8 merges independently of M5, M6, and M7, **after** the
SG-M8-1 writ-core amendment. The one cross-product obligation creates no build
dependency in either direction, because `hark-scope/1` is frozen by contract text: at the
Wave-C gate the orchestrator runs `written scope --root <scratch> --json > s.scope.json
&& hark ground s.scope.json --workspace <scratch> --json`, which must exit 0 with
`enforcement: "advisory"`. That leg is listed identically in m7 §9 and is owned by
neither stream's tasks. Within M8's own demo the same round trip runs **conditionally**
and skips with a printed reason when `hark` is absent — uninstall-independence is a
normative product law, and a demo that required a sibling product would violate it.
