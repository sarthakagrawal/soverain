# Renown for VS Code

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
- **Audit status bar** — the corpus informed-use rate (`Renown: N% informed`), with
  honest degraded states (`no receipts`, `audit unavailable`).

## Build and package

```sh
bun run build      # bundles dist/extension.js (client) + dist/server.js (server)
bun run package    # produces renown-vscode.vsix (self-contained; vsce --no-dependencies)
```

The packaged vsix bundles the server, so it is installable standalone. Development
host: F5 with `RENOWN_LSP_SERVER_PATH` pointing at
`packages/renown-lsp/src/server.ts` to run the server from source under bun.

## Checkpoint C3

The merge gate verifies headless suites and the packaged artifact only. A human
drives the real editor at checkpoint C3 (hover/completion/receipt UX approval) — see
the R4 handoff doc. Known limitation recorded for C3: when no `bun` executable is on
PATH the server runs under the extension host's node, where index/audit paths
require `node:sqlite` (Node ≥ 22.5); the status bar then shows
`Renown: audit unavailable`.
