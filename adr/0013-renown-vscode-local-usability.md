# ADR-0013: renown-vscode local usability — document reach, configuration, and self-sufficient commands

## Status

proposed

> Authored 2026-08-15 (system-architect), post-R4, with the renown program (R0–R4)
> closed and `products/renown-vscode` v0.1.0 packaging cleanly. New file only; no
> tracked-file edits, no commits. The orchestrator flips this Status to `accepted`
> before the first dispatch. Every commit touching `products/renown-vscode/**` under
> this increment cites `[ADR-0013]`.
>
> ADR-0012 is reserved for the Wave-C interfaces ADR (`specs/contracts/m5..m8-interfaces.md`
> already cite it); this increment takes 0013 and is independent of Wave C.

## Context

### The defect

The extension is inert in exactly the files renown annotations live in.

- `products/renown-vscode/package.json:16-18` declares `activationEvents: ["onLanguage:renown"]`.
- `contributes.languages` binds the `renown` id to **`.rn` files only** (`package.json:20-30`).
- `products/renown-vscode/src/extension.ts:116` sets
  `clientOptions = { documentSelector: [{ language: "renown" }] }`.

This repo contains **no `.rn` files outside `conformance/fixtures/**`**. The corpus is
overwhelmingly `.md`. So the extension activates on nothing, starts no client, and
offers no completion, hover, diagnostics, inlay hints, or receipts. Nothing is broken —
nothing runs.

### What the server can actually serve — a corrected premise

The prompting analysis held that the server "already serves markdown, text, ts-js and
python" and that only the client restricts reach. **The first half is false, and the
correction changes the decision.** Verified at `e960e1a`:

1. `packages/renown-lsp/src/features.ts:146,183,344,370` and
   `packages/renown-lsp/src/server.ts:263` all resolve the profile as
   `profileForPath(path) ?? markdownProfile`.
2. `profileForPath` is **M1's** dispatcher (`packages/renown-core/src/tokens.ts:379-396`).
   It returns non-null for exactly four cases: `.md` → markdown, `.markdown` → markdown,
   `.txt` → text, and plain `.rn` → markdown (a compound stem such as `.ts.rn` returns
   `null` by design, line 392). **Every other extension returns `null`.**
3. The code profiles (`tsJsProfile`, `pythonProfile`) live in
   `packages/renown-profiles-code` behind `profileForPathExtended`.
   `packages/renown-lsp/package.json:20-27` does **not** depend on that package, and
   nothing in renown-lsp imports it.

So a `.ts` document reaching the server would not get the ts-js profile. It would fall
through to `markdownProfile`, which partitions the **whole file as prose** with exempt
islands (`tokens.ts:315-363`, `proseOnlyProfile`). Renown's rag sigil is `^` followed by
`[a-z0-9_-]` (`features.ts:76-77`). In TypeScript, `^` is the XOR operator and the regex
start anchor — `hash ^ key`, `/^renown/`, `/^\s*import/`. Each such run would be lexed as
a rag occurrence and then flagged **RN006 undeclared** by `checkDeclarations`. Widening
the selector to code hosts would carpet the repo's own TypeScript in error squiggles.
ADR-0007 (consequences, ¶ at `adr/0007-renown-delta-interfaces.md:149-152`) already fences
this: a code profile enters dispatch only with the H11 divergence evidence and a new ADR.

### The second silent failure: an empty registry is indistinguishable from a working one

`loadRegistryEnvironment` reads `<corpusRoot>/renown-registry.json` through `readLayer`
(`packages/renown-index/src/registry.ts:771-788, 796-805`). A **missing** file is `ENOENT`
→ `EMPTY_LAYER` → **no error**. So `createServerState` succeeds against a registry-less
root and returns a valid-but-empty environment.

The repo root has no `renown-registry.json` and no `.renown/` directory; every registry in
the tree sits under `conformance/fixtures/**/<corpus>/`. Therefore, once reach is fixed, a
user who opens `/Users/atlantic-01/dev/soverain2` gets: empty completion, null hover, and
RN006 on every occurrence — with **no indication why**. Fixing reach without also fixing
corpus-root selection and making the empty-registry condition visible would trade one
silent failure for a louder, more confusing one.

### Scope discipline

The r3 §6 freeze list (`specs/contracts/r3-interfaces.md:715-726`) covers the MCP
envelopes, the `tools/list` surface, `MCP_PROTOCOL_VERSION`, the §1.4 custom LSP methods
and `RecordReceiptArgs`, the receipts file granularity, the `.renown/near-atoms.json`
layout row, and the §2.5 vsix listing floor. **It does not cover the extension manifest
pins or the client `documentSelector`** (r3 §2.1, §2.2.1) — those are ordinary contract
pins, amendable by a new ADR. This increment amends them and leaves §6 byte-untouched: no
new envelope, no new method, no new error code, no new npm dependency.

r3 §4 (`r3-interfaces.md:633-635`) is directly on point for failure reporting:
"`products/renown-vscode` has no error class: it is a product, not a library — failures
surface through the §2.2.3 status states and `window.show*Message`." This ADR's
visible-failure rule is that clause applied, not an extension of it.

## Decision

### D1. Document reach is the closure of `profileForPath`, not a guess

`documentSelector` and `activationEvents` cover exactly the VS Code language ids whose
file extensions `profileForPath` resolves to a non-null profile, plus the contributed
`renown` id.

| VS Code language id | extensions | `profileForPath` → | in selector |
|---|---|---|---|
| `markdown` | `.md`, `.markdown` | `markdownProfile` | yes |
| `plaintext` | `.txt` | `textProfile` | yes |
| `renown` | `.rn` (contributed by this extension) | `markdownProfile` | yes |
| `typescript`, `javascript`, `typescriptreact`, `javascriptreact` | `.ts`, `.js`, … | `null` → markdown fallback | **no** |
| `python` | `.py` | `null` → markdown fallback | **no** |

**Pinned selector array (verbatim, this order):**

```ts
const RENOWN_DOCUMENT_SELECTOR = [
  { scheme: "file", language: "markdown" },
  { scheme: "file", language: "plaintext" },
  { scheme: "file", language: "renown" },
] as const;
```

**Pinned `activationEvents` (verbatim, this order):**

```json
["onLanguage:markdown", "onLanguage:plaintext", "onLanguage:renown"]
```

`scheme: "file"` is part of the pin, not decoration. The server converts uri → path with
`fileURLToPath` and rejects anything outside the corpus root
(`server.ts:278-288`, `corpusRelativePath`), so a non-`file` document can never be served.
Without the scheme pin, VS Code would route `git:`-scheme diff panes, `untitled:` scratch
buffers, and `vscode-userdata:` settings documents to the server, producing diagnostics on
documents the user cannot act on.

**Behavior in an unsupported language: nothing.** No client traffic, no diagnostics, no
inlay hints, no error, no status change. A `.ts` file is, to this extension, an ordinary
file. The status bar (D4) is workspace-scoped and continues to render independently of
which document is focused.

**Code hosts are deferred, not forgotten.** Serving `.ts`/`.py` requires renown-lsp to take
a dependency on `@soverain/renown-profiles-code` and to switch `features.ts` to
`profileForPathExtended`. That is a server change, a new dependency-registry entry, and the
ADR-0007 §149-152 H11 evidence gate — a separate increment with its own ADR. This one does
not pre-empt it.

### D2. Configuration — three keys, read once at activation

Namespace `renown.*`, contributed under `contributes.configuration`. All three are read in
`activate` via `vscode.workspace.getConfiguration("renown")` and are **not** live-reloaded;
`renown.restartServer` (D3) applies changes. This is deliberate: the corpus root is baked
into the client's `initialize` params, so a live edit would leave the running server rooted
somewhere the settings no longer claim.

| key | type | default | semantics |
|---|---|---|---|
| `renown.corpusRoot` | `string` | `""` | Empty → the first workspace folder's fsPath. Non-empty and absolute → used as-is. Non-empty and relative → resolved against the first workspace folder. If the resolved path is not an existing directory → `window.showWarningMessage` naming the offending value, and fall back to the first workspace folder. No workspace folder at all → the client is not started and one warning is shown. |
| `renown.receipts.enabled` | `boolean` | `true` | `true` → completion items carry the server's `renown.recordReceipt` command unchanged, so accepting a completion writes a receipt. `false` → the client strips **only** the `command` field from completion items before they reach the editor; every other field is passed through byte-identically. |
| `renown.serverPath` | `string` | `""` | Absolute path to a server module, for F5 development against `src`. Empty → fall through to the existing `RENOWN_LSP_SERVER_PATH` env override → `context.asAbsolutePath("dist/server.js")`. |

**`renown.corpusRoot` mechanism (client-side only, no server change).** The resolved root is
passed as `clientOptions.workspaceFolder = { uri: vscode.Uri.file(resolvedRoot), name: "renown", index: 0 }`.
vscode-languageclient's single-folder mode sends that folder as both `workspaceFolders[0]`
and `rootUri` in `initialize`, which is precisely the pair
`resolveCorpusRoot` (`server.ts:321-338`) consults, in that order. Both of the server's
non-cwd branches therefore land on the same path; the mechanism is redundant by construction.

**Residual risk, stated rather than hidden:** the headless suite pins what the extension
*passes* (`clientOptions.workspaceFolder.uri.fsPath`), not what the server *receives*. The
end-to-end leg — server actually rooted at the configured directory — is a C3-class
human-driven check, not a unit-test claim. Do not let a green suite be read as evidence for
the end-to-end leg.

**`renown.serverPath` precedence is setting > env > bundled**, and that order is chosen to
keep the existing env-override pin (`test/extension.test.ts:185-193`) green unchanged: the
setting defaults to `""`, so the env branch still wins whenever the test sets it.

**`renown.receipts.enabled` mechanism.** `clientOptions.middleware.provideCompletionItem`
delegates to `next`, and when receipts are disabled returns each item with `command`
removed and all other fields preserved. Receipts are written server-side by the
`workspace/executeCommand` handler for `renown.recordReceipt`
(r3 §1.3.4); removing the item's `command` is the only client-side seam that suppresses the
write without touching the server or the frozen method set. The default is `true` because
receipts are what make `informedUseRate` non-null — a renown install with receipts off has a
null audit by construction, and that is the honest reading, not a bug.

### D3. Commands — two unchanged, two added, none silent

`renown.showCard` and `renown.refreshAudit` keep their exact ids, exact titles, and exact
request/envelope behavior. Their *silence* changes (see the visible-failure rule).

| command id | title | envelope / surface |
|---|---|---|
| `renown.showCard` | `Renown: Show Entity Card` | **unchanged.** `renown/card` → `{ handle, path, activeVersion, definitionText, frozen, driftKinds }` (r3 §1.1.7) → escaped webview `renownCard`, `ViewColumn.Beside`. `null` → `showInformationMessage("No entity card at cursor")`. |
| `renown.refreshAudit` | `Renown: Refresh Audit Status` | **unchanged.** `renown/audit` → `renown-entities-audit/1` → the D4 status bar. |
| `renown.showAudit` | `Renown: Show Audit Report` | **new.** Sends the same frozen `renown/audit` request; writes the full envelope to a `renown` OutputChannel and reveals it. On an `ok: false` envelope, writes each `errors[].code` and `errors[].message` verbatim (e.g. `RL002`). No new method, no new envelope. |
| `renown.restartServer` | `Renown: Restart Language Server` | **new.** `await client.stop()` then `await client.start()`, re-reading D2 configuration. Purely client-side. |

**Two commands from the brief are deliberately not added:**

- **"check the active file" — rejected as redundant.** Diagnostics are push-model on
  `didOpen` and every `didChange`, with no debounce (r3 §1.2.4;
  `server.ts:423`). Any document inside the D1 selector is already continuously checked; any
  document outside it is unknown to the server, so a command could not check it either. A
  `renown.checkFile` command would either duplicate existing behavior or be a no-op — both
  worse than its absence.
- **"index the workspace corpus" — blocked; needs a new frozen-surface entry, so it is
  escalated rather than invented.** Building the index requires running the router
  (`renown index …`). The only client→server request/command channels are the four frozen
  §1.4 entries, and the server declares exactly one executeCommand id
  (`executeCommandProvider: { commands: ["renown.recordReceipt"] }`, `server.ts:409`).
  Adding `renown.indexCorpus` means adding either a fifth §1.4 method or a second
  executeCommand id — a §6 freeze-list addition. The alternatives are worse: the extension
  spawning the router itself would put a second router seam in a second process (the seam is
  one designated site per package, r3 §0.6), and the packaged vsix does not ship the router
  at all. **Recommendation: defer to a follow-on ADR** that adds one method
  (`renown/reindex`, request → the existing `renown-entities-report/1` or a new envelope) and
  reopens §6 deliberately. Until then, users index from a terminal:
  `bun renown index build --root <corpusRoot>`.

**The visible-failure rule.** Today `showCard` returns silently in three places
(`extension.ts:67` no client, `extension.ts:69` no active editor) and `refreshAudit` in one
(`extension.ts:82`). Under this ADR, **no command may end in a silent `return`.** Each
early exit becomes a `window.showErrorMessage` or `showInformationMessage` naming the
condition. Consistent with r3 §4, this introduces **no error class and no error code** — the
product surfaces strings, not codes.

### D4. The status bar is unchanged, and its no-router default is an invariant

The `StatusBarItem` (right-aligned), the three render states, the tooltip counts, and the
three refresh triggers (activation, the `renown/receipt` notification, `renown.refreshAudit`)
are carried over verbatim from r3 §2.2.3.

**Invariant (do not regress).** A resolved `ok: false` audit envelope carries **no
`informedUseRate` field at all**, so `undefined !== null` must not select the informed
branch and render `NaN%`. It renders `Renown: audit unavailable`. This is the R3-gate R1
AMEND; a packaged install with no router on disk lands on this envelope **by default**, so
this is the common path, not an edge case. The guarding test
(`test/extension.test.ts:296-317`) is carried forward byte-unchanged; any refactor of
`refreshAudit` that makes it pass for a new reason is a regression even if it stays green.

**New for local usability: the registry sentinel.** After resolving the corpus root, the
extension checks `existsSync(join(resolvedRoot, "renown-registry.json"))` — a plain
filesystem read of a frozen layout name, not a package import. Absent → one
`window.showWarningMessage` naming the resolved root and pointing at `renown.corpusRoot`.
This is the only visible signal distinguishing "working, empty corpus" from "pointed at the
wrong directory", and without it the reach fix converts a silent extension into a silently
wrong one.

### D5. Contract and manifest bookkeeping

- ADR-0013 **supersedes** these r3 pins: §2.1's `activationEvents: ["onLanguage:renown"]`
  and its two-command `contributes.commands` list; §2.2.1's
  `documentSelector: [{ language: "renown" }]`; §2.3's asserted-list sentence.
  `specs/contracts/r3-interfaces.md` gains an amendment note citing `[ADR-0013]` in the same
  commit. **§6 is untouched.**
- **ADR-0010 is not edited** (append-only law). Its line 41 statement
  (`renown`/`.rn`, `onLanguage:renown`) stands as the record of what was decided then;
  this ADR is the record of what supersedes it.
- `contributes.languages` keeps `{ id: "renown", extensions: [".rn"], aliases: ["Renown"] }`
  unchanged.
- `products/renown-vscode/package.json` `version` → `0.2.0`.
- **Zero new npm dependencies.** Every mechanism above uses `vscode` (already a devDep for
  types), `vscode-languageclient` (already a dep), and `node:fs`/`node:path`.
  `dependency-registry.json` is unchanged, so the check-deps gate has nothing to review.

## Interface specification (inline — no separate contract file)

```ts
// products/renown-vscode/src/extension.ts

/** D1. Frozen by this ADR. Order and scheme are part of the pin. */
export const RENOWN_DOCUMENT_SELECTOR: readonly { scheme: "file"; language: string }[] = [
  { scheme: "file", language: "markdown" },
  { scheme: "file", language: "plaintext" },
  { scheme: "file", language: "renown" },
];

/** D2. Shape returned by reading `renown.*` at activation. */
export interface RenownSettings {
  /** "" → first workspace folder; relative → resolved against it; absolute → as-is. */
  readonly corpusRoot: string;
  /** false → completion items are delivered with `command` stripped. */
  readonly receiptsEnabled: boolean;
  /** "" → RENOWN_LSP_SERVER_PATH → context.asAbsolutePath("dist/server.js"). */
  readonly serverPath: string;
}

/** D2. Pure and exported for test: no vscode calls, no filesystem calls. */
export function resolveServerModule(
  settings: Pick<RenownSettings, "serverPath">,
  env: Readonly<Record<string, string | undefined>>,
  bundled: string,
): string;

/**
 * D2. Pure and exported for test. `exists` is injected so the resolver stays
 * filesystem-free; the caller passes `existsSync`.
 */
export function resolveCorpusRoot(
  settings: Pick<RenownSettings, "corpusRoot">,
  workspaceFolderFsPath: string | undefined,
  exists: (path: string) => boolean,
): { readonly root: string | null; readonly warning: string | null };
```

Manifest additions (`products/renown-vscode/package.json`):

```json
{
  "activationEvents": ["onLanguage:markdown", "onLanguage:plaintext", "onLanguage:renown"],
  "contributes": {
    "commands": [
      { "command": "renown.showCard",       "title": "Renown: Show Entity Card" },
      { "command": "renown.refreshAudit",   "title": "Renown: Refresh Audit Status" },
      { "command": "renown.showAudit",      "title": "Renown: Show Audit Report" },
      { "command": "renown.restartServer",  "title": "Renown: Restart Language Server" }
    ],
    "configuration": {
      "title": "Renown",
      "properties": {
        "renown.corpusRoot":       { "type": "string",  "default": "",     "description": "Corpus root. Empty uses the first workspace folder; a relative path resolves against it." },
        "renown.receipts.enabled": { "type": "boolean", "default": true,   "description": "Record a receipt when a renown completion is accepted." },
        "renown.serverPath":       { "type": "string",  "default": "",     "description": "Override the language-server module path (development)." }
      }
    }
  }
}
```

Frozen and consumed **unchanged**: `renown/audit`, `renown/card`, `renown/receipt`,
`renown.recordReceipt`, `RecordReceiptArgs`, `renown-entities-audit/1`, the r3 §1.1.7 card
summary shape, the §2.5 vsix listing floor, the exit/emit law (0 ok · 1 findings · 2
usage/environment — untouched; the extension is not a CLI and does not participate).

## Test obligations

`products/renown-vscode/test/` holds `extension.test.ts` (10 tests, the §2.3 mock seam over
exactly `"vscode"` and `"vscode-languageclient/node"`) and `packaging.test.ts` (4 tests,
subprocess builds + vsix listing). New tests match that style: `mock.module` is extended,
never replaced; the two mocked specifiers stay exactly two.

**One dispatch, two subtasks, one commit each. 15 new tests; 29 for the task.**

### The inversion, and the mirrors it hits

**`test/extension.test.ts:174` is the single inverted assertion:**

```ts
expect(client.clientOptions.documentSelector).toEqual([{ language: "renown" }]);
```

This is exact-equality, not containment, so D1 turns it red. It must be **rewritten, not
deleted** — deleting it removes the only positive selector pin. Note this is in
`extension.test.ts`; the brief anticipated the inversion in `packaging.test.ts`. It is not
there. `packaging.test.ts`'s vsix assertions are `toContain` against the §2.5 **listing
floor**, and no manifest field appears in the listing, so **no `packaging.test.ts`
assertion is inverted** by adding commands or configuration.

**Three mirrors must move with it, or the pin set goes stale:**

1. `test/extension.test.ts:1-27` header — the count line
   `"Task 4, subtask 1 of 2: 9 tests + the R1 amendment leg = 10 (14 for the task)"`.
2. `test/packaging.test.ts:20` header —
   `"Task 4, subtask 2 of 2: 4 tests (13 for the task)"`. **This is already wrong at
   `e960e1a`:** `extension.test.ts` says 14 for the task, `packaging.test.ts` says 13, and
   10 + 4 = 14. The R3-gate R1 amendment added one test to `extension.test.ts` and updated
   only that file's header. This is a live instance of the missed-sibling-mirror defect, in
   the very files this increment touches. Both headers are corrected to **29 for the task**
   as part of this work.
3. `specs/contracts/r3-interfaces.md` §2.1 / §2.2.1 / §2.3 — amended per D5, same commit.

`conformance/build-health.test.ts:18` (`bunx tsc -p products/renown-vscode`) is **not**
inverted but is a hard gate: all new code must typecheck under `@types/vscode ~1.91.0`.
`workspace.getConfiguration`, `Uri.file`, `window.createOutputChannel`,
`showWarningMessage`, and `showErrorMessage` are all in 1.91;
`LanguageClientOptions.workspaceFolder` and `.middleware` are in vscode-languageclient 10.

### Subtask 1 — reach and configuration (9 new tests, `extension.test.ts` → 19)

Selector matching is asserted with a **test-local pure predicate**, because VS Code's
`languages.match` is not available under the mock:

```ts
const matches = (sel: readonly { scheme?: string; language?: string }[], doc: { scheme: string; language: string }) =>
  sel.some((f) => (f.language === undefined || f.language === doc.language)
               && (f.scheme   === undefined || f.scheme   === doc.scheme));
```

| # | test | assertion |
|---|---|---|
| 1 | selector is exactly the three pinned filters, in order | `toEqual(RENOWN_DOCUMENT_SELECTOR)` against the literal array — replaces line 174 |
| 2 | **positive reach**: each supported id matches | table `["markdown","plaintext","renown"]`, every row `matches(sel, {scheme:"file", language:id}) === true`; the test asserts the table length is 3 first, so an emptied table cannot pass vacuously |
| 3 | **negative reach**: unsupported ids do not match | table `["typescript","javascript","python"]`, every row `false`; plus `matches(sel, {scheme:"git", language:"markdown"}) === false` |
| 4 | manifest ↔ code agreement | `package.json` `activationEvents` is exactly `onLanguage:` + each selector language, same order — the anti-drift pin |
| 5 | corpusRoot default | setting `""`, workspace folder `/corpus` → `clientOptions.workspaceFolder.uri.fsPath === "/corpus"`, no warning |
| 6 | corpusRoot absolute and relative | `"/elsewhere"` → `/elsewhere`; `"conformance/fixtures/renown-r3/corpus"` → joined under the workspace folder |
| 7 | corpusRoot invalid → visible, not silent | `exists` false for the configured path → exactly one `showWarningMessage` whose text contains the offending value, **and** the client still starts rooted at the workspace folder |
| 8 | serverPath precedence, three arms | setting set + env set → setting wins; setting `""` + env set → env wins (the existing line 185-193 behavior, preserved); both unset → `asAbsolutePath("dist/server.js")` |
| 9 | registry sentinel, three arms | (a) `renown-registry.json` present at resolved root → **zero** warnings; (b) absent → exactly one warning naming the resolved root; (c) absent at the workspace folder but present at the configured `renown.corpusRoot` → **zero** warnings (proves the check runs against the *resolved* root, not the workspace folder) |

### Subtask 2 — commands, failure visibility, manifest (6 new tests; `extension.test.ts` → 23, `packaging.test.ts` → 6)

| # | file | test | assertion |
|---|---|---|---|
| 10 | extension | `renown.showAudit` renders the ok envelope | sends `renown/audit`; output channel text contains the informed rate, the receipt count, and the findings count |
| 11 | extension | `renown.showAudit` on `ok:false` is loud | responder returns `{ ok:false, schema:"renown-entities-audit/1", errors:[{code:"RL002",…}] }`; channel text contains `RL002` **and** the message verbatim; channel was revealed; nothing thrown |
| 12 | extension | `renown.restartServer` | `client.stopped === 1` and `client.started === 2`, in that order |
| 13 | extension | receipts toggle, three arms | (a) enabled → item returned by `next` passes through with `command` deep-equal; (b) disabled → same item minus `command`, **every other field deep-equal** (proves a targeted strip, not a wholesale drop); (c) disabled + item that never had `command` → returned deep-equal |
| 14 | packaging | `contributes.commands` is an exact set, bidirectionally | manifest ids sorted `=== ["renown.refreshAudit","renown.restartServer","renown.showAudit","renown.showCard"]`; each has its pinned title; and every id the extension registers is contributed and vice versa |
| 15 | packaging | `contributes.configuration` is an exact set | property keys sorted `=== ["renown.corpusRoot","renown.receipts.enabled","renown.serverPath"]`; each `type` and `default` matches D2 exactly |

Test 4 (no-active-editor visible failure) folds into subtask 2's existing card tests: the
`renown.showCard` no-editor path must produce exactly one message and zero panels. Add it as
an arm of the existing null-card test rather than a 16th test.

**Carried forward byte-unchanged:** `extension.test.ts:296-317` (the `ok:false` → "audit
unavailable", never-NaN pin) and `extension.test.ts:270-294` (the three honest states).

### Mutation table — the single edit that turns each pin red

| pin | falsifying edit |
|---|---|
| 1 | reorder the selector, or drop `scheme: "file"` from any filter |
| 2 | remove `{ scheme:"file", language:"markdown" }` from the selector |
| 3 | add `{ scheme:"file", language:"typescript" }` to the selector |
| 4 | change one `activationEvents` entry without changing the selector (or the reverse) |
| 5 | pass `clientOptions.workspaceFolder: undefined` |
| 6 | `join(root, configured)` → `configured` (breaks the relative arm) |
| 7 | replace the `showWarningMessage` with a silent `return` |
| 8 | swap the precedence to `env ?? setting` |
| 9 | check `existsSync` against `workspaceFolderFsPath` instead of the resolved root (kills arm c only) |
| 10 | send `renown/card` instead of `renown/audit` |
| 11 | early-`return` on `ok === false` before writing to the channel |
| 12 | call `start()` without `stop()` |
| 13 | `return []` when disabled instead of stripping `command` (kills arm b) |
| 14 | add a fifth command to the manifest without registering it |
| 15 | change `renown.receipts.enabled`'s default to `false` |

Every pin above fails for the reason it names. None is satisfiable by an empty or
unreachable input: tests 2 and 3 assert their table lengths before iterating, and tests 7,
9, and 13 are differential — the "off" arm is meaningful only because the "on" arm is
asserted in the same test.

## Consequences

**Positive.**

1. The extension becomes usable on `.md` — the files renown annotations actually live in.
   This is the whole point, and it is one manifest edit plus one constant.
2. `renown.corpusRoot` makes the shipped fixture corpora (`conformance/fixtures/renown-r3/corpus`,
   `conformance/fixtures/renown-e2e/corpus/stage-1`) reachable without reopening VS Code at a
   different root — which, given the repo root has no registry, is the difference between the
   extension working and appearing broken.
3. Two silent failure modes (registry absent; command early-return) become visible messages,
   with no new error code and no new envelope.
4. `renown.showAudit` makes the `audit unavailable` state diagnosable: it prints the `RL002`
   code and the router's stderr instead of a five-word status bar.

**Negative and residual risks, ranked.**

1. **Diagnostics on all workspace markdown.** With `markdown` in the selector and an empty
   registry, every rag occurrence in every open `.md` gets RN006. Mitigations here are the
   sentinel warning and `renown.corpusRoot`. **If this proves noisy in practice the correct
   fix is server-side — an empty registry should suppress RN006 rather than assert every
   name is undeclared — and that is a `checkDeclarations`/features change needing its own
   ADR.** Do not paper over it in the client by filtering diagnostics; that would hide real
   findings in real corpora.
2. **The corpus-root mechanism is asserted client-side only.** The suite pins what the
   extension passes, not what the server receives (see D2). Treat the end-to-end leg as
   unverified until a human drives it.
3. **`plaintext` is a broad id.** Many unrelated `.txt` files and some extensionless
   documents map to it. It is included because `textProfile` is a first-class M1 profile and
   excluding it would make the selector no longer derivable from `profileForPath` — a rule
   that is worth more than the narrow saving. If `plaintext` proves noisy it is the cheapest
   single element to drop.
4. **Settings are activation-time only.** Changing `renown.corpusRoot` and not restarting
   leaves a server rooted at the old path. `renown.restartServer` exists for exactly this;
   an `onDidChangeConfiguration` prompt is a reasonable follow-on but is not in scope.
5. **Corpus indexing still requires a terminal.** Escalated in D3 rather than invented. Until
   the follow-on ADR, a packaged install with no router on disk shows
   `Renown: audit unavailable` by default — correct, honest, and now explainable via
   `renown.showAudit`.

**Neutral.** No new dependency, so the one-library-per-capability rule and the
check-deps gate are untouched. `dependency-registry.json` is unchanged. The vsix listing
floor is unchanged, so the §2.5 packaging pin holds without edit.

## References

- ADR-0010 — Wave R3 write-time surface (`adr/0010-renown-write-time-surface.md`);
  §2.1/§2.2.1 selector and manifest pins **superseded by this ADR**, file itself unedited.
- ADR-0011 — renown program close (R0–R4) (`adr/0011-renown-program-close.md`).
- ADR-0007 — renown delta interfaces; consequences ¶ at lines 149-152, the code-profile
  dispatch fence that keeps `typescript`/`python` out of D1.
- ADR-0009 — conditioned safety claims; the discipline behind D2's stated residual risk.
- ADR-0012 — reserved for the Wave-C interfaces ADR; independent of this increment.
- `specs/contracts/r3-interfaces.md` — §1.1.7 card shape, §1.2 feature semantics,
  §1.4 frozen custom methods, §2.1-2.5 the extension contract, §4 (line 633) the
  no-error-class rule, §6 (lines 715-726) the freeze list this ADR does not touch.
- Verified source at `e960e1a`: `packages/renown-core/src/tokens.ts:315-396`
  (`proseOnlyProfile`, `profileForPath`), `packages/renown-lsp/src/features.ts:76-77,146`,
  `packages/renown-lsp/src/server.ts:263,278-288,321-338,409,423`,
  `packages/renown-index/src/registry.ts:771-788,796-805`,
  `products/renown-vscode/src/extension.ts:67,69,82,116,124-125`,
  `products/renown-vscode/package.json:16-40`.
