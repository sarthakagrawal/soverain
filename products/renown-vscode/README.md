# Renown

Renown helps you use the same words for the same things across every file in a project folder.

You keep a list of approved tags for the project. As you write, Renown completes those tags, shows you what each one means, and marks a tag that is not on the list.

## Quick start

1. Install the extension (see **Install** below).
2. Create `renown-registry.json` in your project folder, with the starting content from chapter 3 of `docs/user-guide.md`. An empty file does not work.
3. Reload the window.
4. Open a text file. Type a caret and the first letters of a tag name.

Renown shows a warning and stops if `renown-registry.json` is missing.

> **New here?** Run **Help: Welcome** and open **Get Started with Renown**. It walks you through the four steps above inside the editor.

## What you see while you write

| Where | What Renown shows |
| --- | --- |
| The completion list | The approved tags, as you type |
| The hover box | What a tag means, its version, and any warning |
| Inside the line | A mark on a tag that is not on the list |
| Beside the line | Short labels that Renown adds to a tag |
| The definition viewer | Pending, defined, frozen, backlog, and searchable rag definitions |
| The bottom bar | The audit status item |

## Commands

Open the Command Palette and type the name.

| Command | What it does |
| --- | --- |
| `Renown: Show Entity Card` | Opens the full record for the tag at the cursor |
| `Renown: Show Audit Report` | Writes the audit numbers to the Renown output panel |
| `Renown: Refresh Audit Status` | Counts again and updates the bottom bar |
| `Renown: Restart Language Server` | Restarts the background helper |
| `Renown: Show Definition Viewer` | Opens the live definition viewer beside the editor |
| `Renown: Select Definition Lens` | Chooses As Composed, Latest, or per-rag Custom definitions |
| `Renown: Migrate Legacy Definition Pins` | Previews and commits resolvable legacy source pins |
| `Renown: Retry Save Commits` | Retries parser/validator/Git-blocked save-history items |
| `Renown: Split Definition` / `Merge Definition` | Freezes and records an identity transition |
| `Renown: Create/Open/Adopt/Preview Reknown Note` | Works with immutable-generation `.rnd/` directory packages |
| `Renown AI: Open Panel` | Shows the selected AI mode and its honest availability state |
| `Renown AI: Local Preview` | Sends only the prompt and optional selection you approve to local LM Studio and opens a read-only preview |
| `Renown AI: Propose Insertion` | Creates a certified, reviewable insertion proposal; it does not apply it |
| `Renown AI: Create Machine Zone` | Inserts a user-authored empty zone that certified proposals may target |
| `Renown AI: Show Session Audit` | Shows certification evidence and the content-addressed access-receipt inventory |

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
| `renown.ai.mode` | Selects `off`, uncertified `local-preview`, or fail-closed `certified-linux`; default is `off` |
| `renown.ai.insertionPolicy` | Limits certified insertions to machine zones, top-level boundaries, or any parser-valid boundary |
| `renown.ai.vocabularyRetries` | Sets zero to two code-validated retries for corpus-vocabulary-only requests |

Each setting explains itself in the Settings editor. Search for `renown` there.

## The audit status item

The bottom bar shows one of three messages.

- `Renown: N% informed` — N percent of your tags trace to a checked, current record.
- `Renown: no receipts` — Renown has recorded nothing yet.
- `Renown: audit unavailable` — Renown could not do the count.

## Optional local AI

The existing Renown feature set does not require AI. With the default
`renown.ai.mode = off`, activation creates no AI client, model request, AI
output channel, or AI artifact. AI failures do not disable completion,
authoring, definitions, `.rnd` packages, save history, or the existing audit
status.

For an uncertified, read-only Mac preview:

1. In LM Studio, enable its authenticated local server on
   `127.0.0.1:1234`, assign the exact aliases `local-math` and `local-writer`,
   and disable CORS and MCP.
2. From the repository root, set `LM_STUDIO_API_KEY` in the broker process's
   environment and run `bun run renown-agent`. Do not put the token in source,
   settings, shell history, or logs.
3. Set `renown.ai.mode` to `local-preview`, then run **Renown AI: Local
   Preview**. Renown discloses the prompt you enter and a current selection
   only if you explicitly include it. The result opens under the read-only
   `renown-ai-preview:` scheme and has no apply path.

The broker uses only the authenticated OpenAI-compatible LM Studio endpoints
`http://127.0.0.1:1234/v1/models` and
`http://127.0.0.1:1234/v1/chat/completions`. It requires both aliases before
each inference and has no cloud, redirect, alternate-model, or non-loopback
fallback. Formal work routes to `local-math`; language work routes to
`local-writer`; mixed work sends validated conclusions from math to writer.
Corpus-vocabulary-only generation is enforced and rechecked in code.

`certified-linux` is a separate deployment. It never downgrades to preview and
remains unavailable unless all seven prerequisites report true. The conditional
guarantee covers broker-mediated disclosure of exact, committed `.rn` ranges
and publication as a new insertion whose original prefix and suffix are
byte-identical. Trusted code adds `^machine-provenance1` to every inserted
sequence. Workspace Trust is also required before the extension can create a
machine zone or begin a certified publication. The native Linux worker is a
byte-release relay, not the model; LM Studio still runs on the Mac. See
`deploy/renown-local-ai/README.md` and
`specs/contracts/renown-agent-1.md` before enabling this mode.

Each certified disclosure has a durable content-addressed receipt containing
path, byte range, and content digests but no plaintext. Identity checkpoints
cover the configured agent-state inventory, including a `soul.md` only if you
choose to list one. Scope narrowing revokes the session and restores only a
compatible earlier identity checkpoint. This does not erase facts already
shown to a model, roll back accepted Git history, or repair a compromised
kernel, administrator account, firmware, LM Studio process, or witness.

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

The write-time surface of the renown toolchain (`specs/contracts/r3-interfaces.md`
§2, ADR-0010). A thin client over `@soverain/renown-lsp` — all language intelligence
lives in the server; this extension contributes:

- **LSP client wiring** for `.rn` documents (language id `renown`): registry/entity
  completion with definition service, hover (active definition + version + drift
  flags), diagnostics, dimension inlay hints, go-to-card, near-atom quick-fixes.
- **Receipts on completion-accept** — the mechanism that makes the versioned-identity
  claim measurable (`renown-implementation-plan.md` §1.2.2). Accepted completions are
  recorded to `.renown/receipts/lsp.jsonl` and feed `renown entities audit`.
- **`Renown: Show Entity Card`** — a card preview panel for the handle at the cursor.
- **Definition authoring and navigation** — explicit source pins, exact-version hover/F12 navigation, append-only revisions, and the live viewer.
- **Reknown Notes** — writable virtual documents backed by immutable `.rnd/` generations of stable `.rn` members.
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
