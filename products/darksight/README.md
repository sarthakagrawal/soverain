# darksight

Darksight is the standalone and VS Code-hosted view of Renown research. It presents every inventoried Renown capability through one monochrome web interface while keeping filesystem, Git, language intelligence, and `.rnd` revision work in a local JSON-RPC service.

The product currently targets the Renown extension's v0.5 surface: twenty-one commands, eight settings, six language features, `.rn` and `.rnd` documents, the definition sidecar, and the Reknown Notes tree. Capabilities already available through public Renown packages are executable. Capabilities whose semantics remain inside the VS Code product are displayed as protected debt and cannot receive a compatibility receipt.

## Components

- `web/` is the shared frontend used by the desktop application and VS Code webview.
- `src/service/` is the newline-delimited JSON-RPC service. It resolves only public `@soverain` package names and applies corpus containment, symlink, and workspace-trust checks.
- `src/vscode/` is the VS Code host bridge. The protected product manifest must contribute its command and view.
- `src-tauri/` is the macOS shell. Rust owns the long-lived sidecar; the webview has no process or filesystem permission.
- `src/capabilities.json` is the product-local v0.5 presentation catalog inspected by Fleet.

## Corpus paths

The corpus picker accepts absolute paths plus `~` and `~/…` for the current user's home. Bare relative paths, environment-variable syntax, and named-user forms such as `~someone` are rejected because the desktop sidecar and VS Code extension do not share a meaningful process working directory. Paths used by capabilities after a corpus is open remain corpus-relative and do not receive shell-style expansion.

In an untrusted VS Code workspace, the host supplies its workspace folders to the service and the service compares canonical paths before opening the corpus. This keeps containment and symlink decisions in the same process that performs filesystem access.

## Development verification

Run the product tests with `bun test products/darksight/test` and type-check with `bunx tsc -p products/darksight/tsconfig.json`. Build a standalone service with `bun products/darksight/scripts/build-service.ts`. The service artifact is deliberately uncertified until the protected workbench boundary is ratified and Fleet reports zero debt.

Fleet commands are available through `bun run fleet/src/cli.ts darksight <action>`:

- `inventory` compares Renown's manifest, runtime registrations, source ownership, and the Darksight catalog.
- `reconcile` records persistent parity debt and its twenty-four-hour deadline.
- `repair` creates or executes path-scoped presentation jobs; protected debt never reaches the AI worker.
- `status` reports the last recorded state.
- `verify --full --artifact <path>` runs release gates and writes a parity receipt only from a clean, ratified, zero-debt authority checkout.

The launchd template under `fleet/darksight/launchd` runs reconciliation and eligible repairs every fifteen minutes from a dedicated clean checkout.
