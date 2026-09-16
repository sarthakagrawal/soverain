# SVRN

**Status:** alpha — survey suite 213 pass / 0 fail / 0 skip; 3 gates; 0 consumers; README present in survey, measured 2026-09-16T16:07:20.814Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

SVRN is the development-process companion to the Renown extension. It keeps a decision queue, applies yes/no/alternative rulings in place, and compiles action-rag guidance into declared agent targets.

Purpose: expose decision queues and propagation guidance through one headless-first development companion.

Start reading at `src/core/records.ts`; run `bun test products/svrn-vscode` from repository root. Its 212 passes and zero failures prove the declared core and hosts.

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

## Documentation contract

SVRN exposes a headless core and CLI shared with its VS Code views. The staged extension manifest is not promised as live.

With installed dependencies, run `bun test products/svrn-vscode`; expect 212 pass and 0 fail. A nonzero exit marks a product regression.

Owner: unknown; no product authority names an accountable maintainer or contact. Changes use repository review records under `reviews/gates/`.

This project has no child projects.
