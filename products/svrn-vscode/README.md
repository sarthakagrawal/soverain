# SVRN

SVRN is the development-process companion to the Renown extension. It keeps a decision queue, applies yes/no/alternative rulings in place, and compiles action-rag guidance into declared agent targets.

The product is headless-first: the same core powers the VS Code views and the `svrn` CLI. The extension manifest is staged for protected-change approval and is not present on the live product path yet.

## What you see

| Surface | Purpose |
| --- | --- |
| Decisions | Open `soverain/design-question@1` records and their ruling actions |
| Propagation | Planned target changes, settled/debatable/refused counts, and brief paths |
| Status | Open-decision and propagation synchronization state |

## Development

Open this folder in VS Code and run **SVRN + Renown: Extension Development Host**. The launch configuration builds and loads both extensions. Until the protected manifest is activated, copy the staged manifest into this product only in an isolated activation candidate.

From the repository root:

```sh
bun run svrn:typecheck
bun test products/svrn-vscode
bun run svrn -- decisions --workspace /path/to/SVRN-user --json
```
