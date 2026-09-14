# Renown

**Status:** beta — survey suite 166 pass / 0 fail / 0 skip; 3 gates; 4 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Renown helps you use the same words for the same things across every file in a project folder.

Purpose: make shared Renown vocabulary and language feedback native to VS Code authoring.

Start reading at `src/extension.ts`; run `bun test products/renown-vscode/test/extension.test.ts` from repository root. Its twenty-six passes and zero failures prove extension-host behavior.

You keep a list of approved tags for the project. As you write, Renown completes those tags, shows you what each one means, and marks a tag that is not on the list.

## Quick start

1. Install the extension (see **Install** below).
2. Create `renown-registry.json` in your project folder, with the starting content from chapter 3 of `docs/user-guide.md`. An empty file does not work.
3. Reload the window.
4. Open a text file. Type a caret and the first letters of a tag name.

Syntax highlighting does not require `renown-registry.json`. Full completion,
hover, diagnostics, and navigation do; a native `.rn` document shows a warning
when no registry can be found.

> **New here?** Run **Help: Welcome** and open **Get Started with Renown**. It walks you through the four steps above inside the editor.

## What you see while you write

| Where | What Renown shows |
| --- | --- |
| The completion list | The approved tags, as you type |
| The hover box | A rag's meaning and version, its declared tag constraints, or that it still needs a definition |
| Inside the line | A mark on a tag that is not on the list |
| Beside the line | Short labels that Renown adds to a tag |
| Purple action rags | Tags whose registered adapter effect can trigger SVRN work |
| The `renown` sidecar | Document status and ordered sequence revisions, current rag meanings, and a searchable corpus archive |
| The bottom bar | The audit status item |

Renown syntax stays highlighted while a sequence is incomplete and while the
language server is stopped. Direct rags, meta-rags, modifiers, escapes,
directives, and structural punctuation have distinct roles in every theme.
In TypeScript, JavaScript, and Python files Renown is active only in comments
and Python docstrings; strings and program text keep the host language's own
highlighting and tools.

Diagnostics remain in Problems and as editor squiggles. By default, the most
important Renown diagnostic on a line is also printed at the end of that line.
The optional **Renown Obsidian** and **Renown Paper** themes provide a restrained
black, white, gray, and purple palette; Renown highlighting also works with
ordinary VS Code themes.

To mark any span in a trusted `.rn` file, select it and press `Tab`. Enter a
comma-separated set of rags in the input box and press `Enter`; Renown validates
the complete edit and writes one canonical `{<...>}` sequence. Commas inside a
modifier or meta-rag tree stay part of that rag.

## Commands

Open the Command Palette and type the name.

| Command | What it does |
| --- | --- |
| `Renown: Show Entity Card` | Opens the full record for the tag at the cursor |
| `Renown: Show Audit Report` | Writes the audit numbers to the Renown output panel |
| `Renown: Refresh Audit Status` | Counts again and updates the bottom bar |
| `Renown: Restart Language Server` | Restarts the background helper |
| `Renown: Show Definition Viewer` | Reveals the permanent `renown` view in the Secondary Side Bar and follows the active `.rn`/editable `.rnd` source |
| `Renown: Select Definition Lens` | Chooses As Composed, Latest, or per-rag Custom definitions |
| `Renown: Migrate Legacy Definition Pins` | Previews and commits resolvable legacy source pins |
| `Renown: Retry Save Commits` | Retries parser/validator/Git-blocked save-history items |
| `Renown: Split Definition` / `Merge Definition` | Freezes and records an identity transition |
| `Renown: Create/Open/Adopt/Preview Reknown Note` | Works with regular Git-pinned `.rnd` manifests and visible `.rn` heads |
| `Renown: Record/Compare/Apply Sequence Revision` | Records a loose `.rn` head or reviews/applies it to one pinned document |
| `Renown: Convert .rn to .rnd` | Previews composition, creates a manifest/visible heads, and leaves the source unchanged |
| `Renown: Migrate Legacy Document` | Imports a read-only `.rnd/` package and retains its recovery copy |

## Settings

| Setting | What it does |
| --- | --- |
| `renown.corpusRoot` | Points Renown at your project folder |
| `renown.receipts.enabled` | Records which tags you accept from the list |
| `renown.serverPath` | For development only |
| `renown.authoring.enabled` | Enables canonical authoring, registration, and source pins |
| `renown.saveCommits.enabled` | Creates one deterministic commit per manually saved Renown source |
| `renown.saveCommits.includeAutoSaves` | Includes Auto Save events when enabled |
| `renown.saveCommits.metadata` | Adds validated deterministic metadata strings |
| `renown.saveCommits.validators` | Runs trusted validators as argv arrays without a shell |
| `renown.inlineDiagnostics.enabled` | Shows or hides the highest-severity Renown message at the end of a line |
| `renown.inlineDiagnostics.maxLength` | Limits an inline diagnostic to 40–240 characters |

Each setting explains itself in the Settings editor. Search for `renown` there.

## Reknown documents and trust

A current `.rnd` is a regular JSON manifest. It pins stable sequence UUIDs to
Git blobs while the editable heads remain visible under `<name>.rnd.parts/`.
Saving a loose head records an available revision; each document stays pinned
until Compare/Apply or a projection edit advances it. Legacy `.rnd/`
directories are read-only until explicit migration.

Trust the workspace before recording, publishing, applying, converting, or
migrating revisions. Untrusted workspaces retain read-only projection, hover,
diagnostics, and navigation. This transparent storage is not encrypted and is
not a permission boundary.

## The audit status item

The bottom bar shows one of three messages.

- `Renown: N% informed` — N percent of your tags trace to a checked, current record.
- `Renown: no receipts` — Renown has recorded nothing yet.
- `Renown: audit unavailable` — Renown could not do the count.

## Install

Renown ships as a `.vsix` file.

1. Open the Extensions view.
2. Open the `...` menu at the top of the view.
3. Select **Install from VSIX...**.
4. Select `renown-vscode.vsix`.
5. Reload the window.

## Full documentation

- `docs/user-guide.md` — every chapter, with diagrams
- `docs/ste-controlled-vocabulary.md` — the approved words these documents use
- `CHANGELOG.md` — what changed in each version

Open these from the extension folder, or from `products/renown-vscode/docs/` in the project.

---

## For maintainers

The write-time surface of the renown toolchain (`specs/contracts/r3-interfaces.rn`
§2, ADR-0010). A thin client over `@soverain/renown-lsp` — all language intelligence
lives in the server; this extension contributes:

- **LSP client wiring** for Renown, Markdown, text, TypeScript, JavaScript, and
  Python prose regions: registry/entity
  completion with definition service, hover (active definition + version + drift
  flags), diagnostics, dimension inlay hints, go-to-card, near-atom quick-fixes.
- **Parser-independent TextMate highlighting** — stable scopes for direct and
  meta-rags, modifiers, directives, escapes, and punctuation, plus host-safe
  comment/docstring injection and two optional accessible themes.
- **Tolerant editor recovery** — cursor-local completion, hover, and navigation
  survive unrelated incomplete syntax, while strict parsing remains the sole
  authority for graphs, diagnostics, receipts, and writes.
- **Receipts on completion-accept** — the mechanism that makes the versioned-identity
  claim measurable (`renown-implementation-plan.md` §1.2.2). Accepted completions are
  recorded to `.renown/receipts/lsp.jsonl` and feed `renown entities audit`.
- **`Renown: Show Entity Card`** — a card preview panel for the handle at the cursor.
- **Definition authoring and navigation** — explicit source pins, exact-version hover/F12 navigation, append-only revisions, and a persistent Secondary Side Bar sidecar with local inline editing.
- **Complete definition identity** — every used direct or meta-rag owns a canonical card; `tags` declarations constrain syntax but do not define meaning.
- **Reknown Notes** — writable native projections backed by regular `reknown/document@2` manifests, visible `.rn` heads, and immutable Git blobs.
- **Deterministic save history** — asynchronous file-grain commits that preserve unrelated worktree and index state.
- **Audit status bar** — the corpus informed-use rate (`Renown: N% informed`), with
  honest degraded states (`no receipts`, `audit unavailable`).

### Develop without reinstalling

Open either the repository root or `products/renown-vscode` in VS Code, then
press `F5`. Choose **Renown: Run Extension** from the repository root, or
**Renown: Run Private Extension** from the extension folder. VS Code opens an
Extension Development Host that loads Renown directly from this checkout; it
does not publish the extension or use an installed VSIX. The manifest can stay
`private: true`.

Keep that window open while you work. Bun rebuilds the client bundle whenever
you save. Press `Shift+Command+F5` on macOS or `Ctrl+Shift+F5` on Windows and
Linux to restart the development host with the new bundle. This single restart
replaces packaging, reinstalling, and reloading your normal VS Code window.
The development host also runs `packages/renown-lsp/src/server.ts` directly, so
language-server changes are picked up on the same restart.

You can also run the watcher by itself from this directory:

```sh
bun run dev
```

### Build and package

```sh
bun run build      # bundles dist/extension.js (client) + dist/server.js (server)
bun run package    # produces renown-vscode.vsix (self-contained; vsce --no-dependencies)
```

The packaged vsix bundles the server, so it is installable standalone. Development
host: F5 with `RENOWN_LSP_SERVER_PATH` pointing at
`packages/renown-lsp/src/server.ts` to run the server from source under bun.

### Checkpoint C3

The merge gate verifies headless suites and the packaged artifact only. A human
drives the real editor at checkpoint C3 (hover/completion/receipt UX approval) — see
the R4 handoff doc. Known limitation recorded for C3: when no `bun` executable is on
PATH the server runs under the extension host's node, where index/audit paths
require `node:sqlite` (Node ≥ 22.5); the status bar then shows
`Renown: audit unavailable`.

### Documentation conformance

`products/renown-vscode/docs/` is claim-marked prose. Every sentence that asserts
behavior carries a `(claim VSC-…)` marker, and each marker has a checker in
`conformance/renown-e2e/vscode-doc-claims.ts` (a sibling of `doc-claims.ts`, with
its own closed bijection so the pinned `doc-claims.test.ts` coverage assertion is
untouched). `docs/_tools/ste-lint.mjs` enforces the controlled vocabulary and the
sentence/procedure limits.

## Documentation contract

Renown VS Code exports a packaged editor extension with grammar, client, and language server. It promises completion, hover, diagnostics, navigation, audit visibility, and guarded adapter actions.

With installed dependencies, run the entry command; expect 26 passes and 0 failures. A nonzero exit marks an extension-host regression.

Owner: unknown; no product authority names an accountable maintainer or contact. Changes use repository review records under `reviews/gates/`.

This project has no child projects.
