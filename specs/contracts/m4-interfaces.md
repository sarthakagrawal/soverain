# m4-interfaces — the pre-committed Wave-B M4 public-interface contract

> **Status:** binding for all M4 TaskRequests · ADR-0006 · 2026-07-27 (system-architect).
> Package: `@soverain/writ-core`. Normative sources: `specs/normative/kernel-1.0.md`
> (§5.2 Book, glob-v1 amendment), `products-1.0.md` (writ row), `authority-model-1.0.md`
> §7 (snapshot consistency; desks grant nothing — the lift to authority lives in
> `@soverain/soverain-lifts`, M6), CONFLICTS #9 (five nominal sorts, explicit adapters
> only). Signatures here are final; executors implement verbatim. Changing anything =
> contract change (new ADR, architecture.md §5).

## 0. Ground rules

- **Dependencies.** `@soverain/writ-core`: `arktype`, `@soverain/soverain-kernel`
  (`*`). Node builtins permitted: `node:child_process` (inside `systemGitRunner`
  only), `node:crypto`, `node:path`, `node:fs` (library open/init checks and the
  desks store), `node:util` (cli). **No `@soverain/soverain-ir`** — the snapshot
  encoding is writ-local (§3.3); no git library dependency ever (system git through
  the runner seam).
- **Purity.** All git effects flow through the injected `GitRunner`. Library modules
  never call `child_process` directly except the exported `systemGitRunner`
  implementation. Tests inject fakes or drive `systemGitRunner` against `mkdtemp`
  scratch repos — never against the working repo.
- **Error style** (m1-interfaces §0): hostile-input and operational boundaries return
  discriminated outcomes; programmer misuse throws `WritError` with a stable `WrCode`
  (§4). No `neverthrow`.
- **No authority semantics anywhere.** writ-core exports no `allows`, `ground`,
  `grant`, `permit`, or scope-typed value, and never imports `@soverain/harkness-*`.
  A desk is a **typed view** (kernel Book); turning a desk snapshot into a resource
  rule is `soverain-lifts`’ named, revision-bound job (M6). Conformance enforces this
  boundary (§5.2).
- The package re-exports its public surface flat from `src/index.ts` (guarded;
  `[ADR-0006]`). No deep imports by any consumer.

---

## 1. `src/git.ts` — GitRunner seam and library state

```ts
export interface GitInvocation { readonly args: readonly string[]; readonly cwd: string; }
export interface GitResult { readonly exitCode: number; readonly stdout: string; readonly stderr: string; }
export interface GitRunner { run(invocation: GitInvocation): GitResult; }   // synchronous
export const systemGitRunner: GitRunner;   // spawnSync("git", args, { cwd, encoding: "utf8" })

export interface Library { readonly root: string; readonly runner: GitRunner; }
export type LibraryOutcome = { readonly ok: true; readonly library: Library } | { readonly ok: false; readonly errors: readonly WrIssue[] };
export function openLibrary(root: string, runner: GitRunner): LibraryOutcome;   // WR001 unless `git rev-parse --is-inside-work-tree` succeeds at root
export function initLibrary(root: string, runner: GitRunner): LibraryOutcome;   // `git init -b main` (idempotent over an existing repo → openLibrary)
export interface LibraryState { readonly head: string | null; readonly clean: boolean; readonly trackedCount: number; } // head null = unborn
export function libraryState(library: Library): LibraryState;   // rev-parse HEAD, status --porcelain, ls-files | count
```

Pins:

1. **Identity and determinism of commits:** every commit writ makes passes
   `-c user.name=writ -c user.email=writ@soverain.local -c commit.gpgsign=false` on
   the invocation; commit timestamps are wall-clock and **no writ digest ever
   incorporates a commit SHA or date** (§3.3 is content-addressed via tree/blob ids).
2. `systemGitRunner` passes a minimal env: `PATH`, `HOME` only (no `GIT_*`
   inheritance); everything else identity-relevant rides `-c` flags.
3. Non-zero git exit where success is required → outcome `ok:false` with WR002 and
   the captured stderr in the issue message. Runner failures never throw through the
   library surface.

## 2. `src/track.ts` — track rules and structured messages

```ts
export interface TrackRule { readonly pattern: string; readonly effect: "track" | "ignore"; }  // pattern: kernel glob-v1
export function parseTrackRules(value: unknown): TrackRulesOutcome;   // arktype boundary; invalid glob → WR003 (wraps kernel KR003)
export type TrackRulesOutcome = { readonly ok: true; readonly rules: readonly TrackRule[] } | { readonly ok: false; readonly errors: readonly WrIssue[] };
export interface TrackPlan { readonly toAdd: readonly string[]; readonly ignored: readonly string[]; }  // both sorted
export function planTracking(library: Library, rules: readonly TrackRule[]): TrackPlanOutcome; // over `git ls-files --others --exclude-standard`
export function applyTracking(library: Library, plan: TrackPlan, subject: string): CommitOutcome; // git add exactly plan.toAdd; commit with renderMessage
export type CommitOutcome = { readonly ok: true; readonly commitId: string } | { readonly ok: false; readonly errors: readonly WrIssue[] };

export interface WritMessage { readonly verb: "track" | "desk-commit"; readonly subject: string; readonly meta: Readonly<Record<string, string>>; }
export function renderMessage(message: WritMessage): string;
export function parseMessage(text: string): WritMessage | null;    // null = not a writ message (never throws)
```

Pins:

1. **Rule semantics:** rules evaluate in order against the repo-relative path via
   kernel `matchGlobV1` (never re-implemented); **last match wins**; no match =
   untracked. `toAdd` = candidate files whose final effect is `track`.
2. **Message format (pinned bytes):**
   `writ(<verb>): <subject>` + `\n\n` + `Writ-Meta: <canonical-json>` + `\n`, where
   canonical-json is the `meta` object with keys sorted, `JSON.stringify` escaping,
   no insignificant whitespace. `parseMessage∘renderMessage = identity`;
   `parseMessage` of anything else is `null`. Subject: non-empty, single line,
   ≤ 72 chars (WR-issue otherwise).
3. `applyTracking` with an empty `toAdd` is a no-op returning the current head
   (`ok:true`, `commitId` = HEAD; unborn HEAD with empty plan → WR002).

## 3. `src/desk.ts` — desks as kernel Books; deterministic snapshots

```ts
export interface DeskDefinition { readonly name: string; readonly book: Book; }   // kernel-1.0 §5.2: Desk requires a Book
export interface DeskInput { readonly name: string; readonly pattern?: string | readonly string[]; readonly rule?: Rule; readonly guidance: string; }
export function desk(input: DeskInput): DeskDefinition;   // WR004 on violations; exactly one of pattern|rule
export function deskDefinitionDigest(definition: DeskDefinition): string;   // sha256 of kernel encodeFormExprCanonical(book)

export interface DeskMember { readonly path: string; readonly blobSha: string; }
export interface DeskSnapshot {
  readonly schemaVersion: "writ/snapshot@1";
  readonly desk: string;                    // definition name
  readonly definitionDigest: string;
  readonly treeRef: string;                 // git tree id of HEAD, or "unborn"
  readonly members: readonly DeskMember[];  // sorted by path
  readonly digest: string;                  // §3.3
}
export type SnapshotOutcome = { readonly ok: true; readonly snapshot: DeskSnapshot } | { readonly ok: false; readonly errors: readonly WrIssue[] };
export function snapshotDesk(library: Library, definition: DeskDefinition): SnapshotOutcome;
export function fileAtom(path: string, blobSha: string): WorkAtom;   // the pinned embedding, §3.2
```

Pins:

1. **Desk construction.** `name` must match the kernel compound-noun grammar; it is
   also the Book atom’s noun. `pattern` sugar compiles to
   `glob("resource", p)` (single) or `any(glob(...), …)` (list, order preserved);
   `rule` is taken as-is. Every rule may reference **only** the scalar field
   `"resource"` in M4 (WR004 otherwise — label/evidence Books arrive with later
   milestones). `guidance` non-empty (kernel KR005 surfaces as WR004).
2. **Membership = HEAD, not the working tree** (snapshot consistency, authority-model
   §7): members are `git ls-tree -r HEAD` blobs whose `fileAtom` satisfies
   `evaluateForm(book, atom)`. The pinned embedding:
   `{ id: "file:" + path, process: "writ", resource: path, operation: "exists",
   method: "git", before: null, after: blobSha, labels: ∅, evidence: ∅ }`.
   Unborn HEAD → `treeRef: "unborn"`, `members: []` (legal, empty desk).
3. **Snapshot digest (pinned):** sha256 (lowercase hex) of the canonical JSON
   (keys sorted recursively, `JSON.stringify` escaping, no insignificant whitespace,
   single line) of `{ schemaVersion, desk, definitionDigest, treeRef, members }` —
   the `digest` field itself excluded. Same tree + same definition ⇒ same digest,
   independent of clock, commit SHAs, or platform (the M4 acceptance criterion).
4. Desks **never grant**: `DeskDefinition`/`DeskSnapshot` carry no authority
   vocabulary; `snapshotDesk` is read-only over the repo.

## 4. `src/codegen.ts` — the `writ/desks` module and the desk store

```ts
export const DESK_STORE_PATH: "writ/desks.json";        // repo-relative, writ-tracked
export const DESKS_MODULE_PATH: "writ/desks.ts";        // repo-relative, generated, writ-tracked
export interface DeskStore { readonly schemaVersion: "writ/desks@1"; readonly desks: readonly DeskStoreEntry[]; } // sorted by name
export interface DeskStoreEntry { readonly name: string; readonly rule: Rule; readonly guidance: string; }
export function readDeskStore(library: Library): DeskStoreOutcome;    // missing file = empty store; malformed → WR007
export function writeDeskStore(library: Library, store: DeskStore): void;   // canonical bytes (§ pin 2)
export function upsertDesk(store: DeskStore, definition: DeskDefinition): DeskStore;  // replaces by name, re-sorts
export function generateDesksModule(store: DeskStore): string;
export type DeskStoreOutcome = { readonly ok: true; readonly store: DeskStore } | { readonly ok: false; readonly errors: readonly WrIssue[] };
```

Pins:

1. **The store is the source of truth; the module is the typed view.** Round-trip law:
   `readDeskStore` after `writeDeskStore` yields a deep-equal store; rules re-validate
   through kernel `parseRule` on read (functions/unknown ops reject → WR007).
2. **Canonical store bytes:** pretty-printed JSON, 2-space indent, keys in schema
   order (`schemaVersion`, `desks`; entries `name`, `rule`, `guidance`), desks sorted
   by name, `in.values` sets rendered as sorted arrays (kernel canonical order), LF,
   trailing newline. Byte-identical for equal stores.
3. **Generated module (pinned template, byte-deterministic):**

   ```ts
   // Generated by @soverain/writ-core (writ/desks@1). Do not edit.
   import { desk, type DeskDefinition } from "@soverain/writ-core";

   export const desks: Readonly<Record<string, DeskDefinition>> = {
     "<name>": desk({ name: "<name>", rule: <rule-literal>, guidance: <guidance-string> }),
   };
   ```

   Entries sorted by name; `<rule-literal>` is the canonical JSON of the rule
   (sorted keys, sets as sorted arrays) reformatted with 2-space indent; strings
   double-quoted with `JSON.stringify` escaping; LF; trailing newline. **Regeneration
   is idempotent:** `generateDesksModule` of equal stores is byte-identical; the
   emitted module typechecks under the workspace tsconfig (m4 demo proves it).

## 5. `src/cross-repo.ts` — one logical desk commit across N repos

```ts
export interface RepoTarget { readonly root: string; }
export interface CrossRepoPlan {
  readonly writId: string;                          // §pin 2
  readonly store: DeskStore;                        // the store to land (post-upsert)
  readonly repos: readonly PlannedRepo[];           // sorted by root
}
export interface PlannedRepo { readonly root: string; readonly baseline: DeskSnapshot; }  // snapshot of the desk at plan time
export type PlanOutcome = { readonly ok: true; readonly plan: CrossRepoPlan } | { readonly ok: false; readonly errors: readonly WrIssue[] };
export function planDeskCommit(repos: readonly RepoTarget[], definition: DeskDefinition, runner: GitRunner): PlanOutcome;

export interface RepoResult { readonly root: string; readonly status: "committed" | "skipped" | "failed"; readonly commitId: string | null; readonly detail: string; }
export interface ApplyReport { readonly writId: string; readonly results: readonly RepoResult[]; readonly complete: boolean; }
export type ApplyOutcome = { readonly ok: true; readonly report: ApplyReport } | { readonly ok: false; readonly errors: readonly WrIssue[]; readonly report: ApplyReport | null };
export function applyDeskCommit(plan: CrossRepoPlan, subject: string, runner: GitRunner): ApplyOutcome;
```

Pins:

1. **Preflight-all, then commit (fail closed before the first commit):**
   `planDeskCommit` opens every repo (WR001), requires a clean worktree in every repo
   (`status --porcelain` empty, else WR005 naming each dirty repo), snapshots the desk
   per repo. Any preflight failure → no repo is touched.
2. **`writId` (pinned):** sha256 (lowercase hex) of the canonical JSON of
   `{ definitionDigest, baselines: [{root-relative index, snapshotDigest}…] }` — i.e.
   a pure function of the definition and the per-repo baselines. It links the N
   commits as one logical commit.
3. **Apply order and partial failure:** repos in sorted-root order; per repo:
   re-snapshot and compare to `baseline.digest` — mismatch → that repo `failed`
   (WR006 stale-snapshot, the TOCTOU fence), stop immediately; otherwise write
   `writ/desks.json` + regenerated `writ/desks.ts`, `git add` **exactly those two
   paths** (never user files), commit with
   `renderMessage({ verb: "desk-commit", subject, meta: { writId, desk,
   definitionDigest, snapshotDigest } })`. First failure stops the sequence: earlier
   repos stay committed, later repos are `skipped`, `complete: false`, outcome
   `ok:false` with WR008 and the report. **No automatic rollback** — the report + the
   writId make manual repair mechanical.
4. Byte-identical `writ/desks.{json,ts}` land in every repo (same store ⇒ same bytes,
   §4 pins).

## 6. `src/cli.ts` — dev CLI (`writ`, bun-invoked; root script pre-committed)

`node:util.parseArgs` + `node:fs`; exit codes `0` ok · `1` reported failure
(dirty/stale/partial) · `2` usage/IO. Verbs:

- `writ init <path> [--json]` — init/open a library.
- `writ desk create <name> (--pattern <glob> [--pattern <glob>…] | --rule <json>)
  [--guidance <text>] [--root <path>] [--json]` — upsert into the store, regenerate
  the module, commit both files (`verb: "track"` message). Default guidance:
  `"Files of desk <name>."`.
- `writ desk snapshot <name> [--root <path>] [--json]` — print the `DeskSnapshot`
  (json = the record verbatim).
- `writ commit --desk <name> --repos <a,b,…> -m <subject> [--json]` — plan + apply a
  cross-repo desk commit; json output = `ApplyReport`; exit 1 when `complete: false`.
- Not exported from `index.ts`.

## 7. Error-code table (WR-class; `WrIssue = { code, path, message }`)

| Code | Meaning |
|---|---|
| WR001 | not a writ library (root missing or not a git work tree) |
| WR002 | git invocation failed (non-zero exit where success was required) |
| WR003 | invalid track rule (bad glob-v1 pattern, bad shape) |
| WR004 | invalid desk (bad noun, empty guidance, rule field outside `resource`, both/neither of pattern|rule) |
| WR005 | dirty worktree at cross-repo preflight |
| WR006 | stale snapshot at apply (desk membership changed since plan — TOCTOU fence) |
| WR007 | invalid desk store (malformed JSON/shape, duplicate names, rule rejected by kernel parseRule) |
| WR008 | cross-repo apply incomplete (carries the per-repo report) |

## 8. Fixtures and conformance

### 8.1 Fixtures

None pre-committed: writ tests build scratch repos in temp dirs (hermetic; injected
or system git). No `conformance/fixtures-m4.ts` exists. The generated-module golden is
deliberately **not** frozen — idempotence + typecheck replace it (a byte-golden would
couple the contract to formatting churn without adding safety).

### 8.2 Conformance suite (M4 additions) — `conformance/writ/desk-invariants.ts`

- **Snapshot determinism:** property (fast-check over generated small repos): build
  the same tree twice (different wall-clock, different commit order where content
  allows) ⇒ equal `DeskSnapshot.digest`; changing one governed byte ⇒ different
  digest; membership matches `matchGlobV1` ground truth.
- **Desks never grant:** export-surface sweep — `@soverain/writ-core`’s root exports
  match this contract exactly and contain no authority vocabulary (`allows`, `ground`,
  `grant`, `scope`); package.json declares no `@soverain/harkness-*` dependency; grep
  proves no such import in `src/`.
- **Message round-trip:** `parseMessage∘renderMessage` identity; non-writ messages →
  null; meta key ordering canonical.
- **Cross-repo atomicity-by-preflight:** dirty second repo ⇒ zero commits anywhere;
  stale snapshot injected between plan and apply ⇒ `failed` + `skipped`, earlier repo
  committed, `complete:false`.
- Owns `checkpoints/m4-demo.sh` (two scratch repos; `writ desk create readmes
  --pattern '**/README.md'`; one `writ commit` lands in both with the same `writId`;
  `bunx tsc` typechecks a generated module; snapshot digests printed equal across
  repos) and `conformance/node-smoke-m4.mjs` (tsc -b the package; import `dist/`
  root under stock Node; snapshot a scratch repo through `systemGitRunner`).

## 9. Notes binding the executors

1. Tests never run git against the development repo — scratch repos only; never
   assert a clean `git status` of the worktree (hook runs with staged files).
2. `matchGlobV1` and `evaluateForm` come from `@soverain/soverain-kernel`’s root;
   re-implementing glob or rule evaluation is a merge-gate smell.
3. Where writ needs a git operation, it goes through `GitRunner` — products/apps that
   later shell out to raw git where writ has the verb hit the standing smell list
   (dev_plan §2.3.5); keep writ’s verb surface honest instead.
4. The demo two-repo script must work with stock system git ≥ 2.39 and no network.

## 10. Accepted additive delta

ADR-0020 accepts `specs/contracts/m4-read-history-delta.md`. The delta adds
`snapshotDeskAt`, `readBlobText`, `stagedEntries`, `commitPaths`, and
`deskHistory` plus their associated public types. All original M4 guarantees,
including the `GitRunner` seam and "desks never grant", remain binding.
