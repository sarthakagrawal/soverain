# darksight

**Status:** alpha — survey suite 71 pass / 0 fail / 15 skip; 2 gates; 5 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Darksight is the standalone and VS Code-hosted view of Renown research. It presents every inventoried Renown capability through one monochrome web interface while keeping filesystem, Git, language intelligence, and `.rnd` revision work in a local JSON-RPC service.

Purpose: make Renown capability coverage and debt visible without duplicating canonical semantics.

Start reading at `src/catalog.ts`; run `bun test products/darksight/test/catalog.test.ts` from repository root. Its two passes and zero failures prove catalog inventory behavior.

The product currently inventories the Renown extension's v0.6 working surface: twenty-two commands, ten settings, six language features, `.rn` and `.rnd` documents, the definition sidecar, and the Reknown Notes tree. Opening a corpus produces a protocol-v2 snapshot and a visible document workspace. Capabilities already available through public Renown packages are executable. Capabilities whose semantics remain inside the VS Code product are displayed as protected debt and cannot receive a compatibility receipt.

The shared web application is corpus-first rather than command-first. Its left rail groups research, entity cards, proposition cards, and Reknown documents; the center pane provides native editing; and the right pane carries diagnostics, revisions, contextual actions, and parity evidence. Dark and light themes use the same monochrome hierarchy and persist locally.

## Authoring status

Darksight has native presentation and executable browser stories for `.rn` editing, diagnostics, completion, hover, definition navigation, inlay hints, append-only definition revision classification, `.rnd` projection editing and reconciliation, revision preview/compare/apply, legacy migration, audit, corpus composition, settings, and both monochrome themes.

The public Renown packages already support the `.rnd`, registry, profile, language-analysis, and audit operations used by those surfaces. The remaining `.rn` save transaction is deliberately fail-closed in the real service until `@soverain/renown-workbench` is ratified as the shared semantic owner. The tested candidate transaction is in `products/renown-vscode/src/workbench-document.ts`; Darksight does not deep-import it or copy it. Until Fleet reports zero protected debt, `.rn` documents open read-only in real hosts and the product advertises itself as uncertified. The browser authoring story proves the Darksight adapter, not semantic parity.

This distinction is intentional: a native-looking editor is not permission to fork Renown semantics. Once the protected workbench package and capability registry are receipt-gated and approved, both Renown VS Code and Darksight will call the same operation and the existing Darksight editor becomes writable without changing its UI contract.

## Components

- `web/` is the shared frontend used by the desktop application and VS Code webview.
- `src/service/` is the newline-delimited JSON-RPC service. It resolves only public `@soverain` package names and applies corpus containment, symlink, and workspace-trust checks.
- `src/vscode/` is the VS Code host bridge. The protected product manifest must contribute its command and view.
- `src-tauri/` is the macOS shell. Rust owns the long-lived sidecar; the webview has no process or filesystem permission.
- `src/capabilities.json` is the product-local presentation catalog inspected by Fleet. Fleet derives the Renown baseline from the extension and fails on a missing command, setting, registration, source classification, native adapter, or browser story.

## Corpus paths

The corpus picker accepts absolute paths plus `~` and `~/…` for the current user's home. Bare relative paths, environment-variable syntax, and named-user forms such as `~someone` are rejected because the desktop sidecar and VS Code extension do not share a meaningful process working directory. Paths used by capabilities after a corpus is open remain corpus-relative and do not receive shell-style expansion.

In an untrusted VS Code workspace, the host supplies its workspace folders to the service and the service compares canonical paths before opening the corpus. This keeps containment and symlink decisions in the same process that performs filesystem access.

## Development verification

Run the product tests with `bun test products/darksight/test` and type-check with `bunx tsc -p products/darksight/tsconfig.json`. Build a standalone service with `bun products/darksight/scripts/build-service.ts`. The service artifact is deliberately uncertified until the protected workbench boundary is ratified and Fleet reports zero debt.

The Tauri debug host runs `src/service/server.ts` with Bun instead of selecting a compiled sidecar from `src-tauri/binaries`; this makes the edited source authoritative during development. Set `DARKSIGHT_BUN_PATH` if Bun is not on the GUI process path. Release hosts use only their exact bundled sidecar, and both Tauri and VS Code complete a protocol handshake before forwarding any user request. `DARKSIGHT_SERVICE_PATH` remains an explicit absolute-path override, but it is subject to the same handshake.

Fleet commands are available through `bun run fleet/src/cli.ts darksight <action>`:

- `inventory` compares Renown's manifest, runtime registrations, source ownership, and the Darksight catalog.
- `reconcile` records persistent parity debt and its twenty-four-hour deadline.
- `repair` creates or executes path-scoped presentation jobs; protected debt never reaches the AI worker.
- `status` reports the last recorded state.
- `verify --full --artifact <path>` runs release gates and writes a parity receipt only from a clean, ratified, zero-debt authority checkout.

The launchd template under `fleet/darksight/launchd` runs reconciliation and eligible repairs every fifteen minutes from a dedicated clean checkout.

## Documentation contract

Darksight exposes web, Tauri, and VS Code views through a local JSON-RPC service. It does not promise writable `.rn` semantics before protected ratification.

With installed dependencies, run the entry command; expect 2 pass and 0 fail. A nonzero exit marks a capability-catalog regression.

Owner: unknown; no product authority names an accountable maintainer or contact. Changes use repository review records under `reviews/gates/`.

Child project: `src/oversight/README.rn`.

