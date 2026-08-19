# Proposal: ratify the Darksight–Renown shared-workbench boundary

## Status

Human action required. This document is a proposal only. It does not authorize an agent to edit protected files.

The deterministic inventory currently proves an exact Renown v0.5 surface of twenty-one manifest commands, twenty-one command registrations, eight settings, nineteen classified extension source files, one custom editor, and two contributed views. Fourteen capabilities remain release-blocking because their semantics are still owned by the VS Code product. Darksight reports itself as uncertified while this is true.

## Why ratification is needed

Soverain policy requires canonical process types, public exports, package manifests, product manifests, and the protected-surface manifest to be changed only by the human owner. Darksight cannot become a canonical consumer of a shared Renown workbench until the owner creates and signs that boundary.

No agent should work around this checkpoint with relative imports, deep imports, product-to-product imports, symlinks in dependency directories, copied extension logic, or a consumer-local replica of the capability contract.

## Requested human-owned changes

### Stabilize the authority baseline

Review and commit the existing Renown v0.5 working tree without discarding its current staged, unstaged, or untracked work. The commit must include the intended `renown-rnd`, Fleet Fabric, and v0.5 contract state. This becomes the initial Darksight parity baseline.

Review the complete protected-surface manifest, correct it if necessary, change its ratification field only after that review, and sign the protected commit with the allowlisted hardware-backed SSH key. Do not ratify merely to unblock a build.

### Create the Renown workbench package boundary

Create the protected manifest and public entry point for a private workspace package named `@soverain/renown-workbench`. The package should depend on the public exports of `renown-lsp`, `renown-rnd`, `renown-core`, `renown-index`, and `renown-identity`; it must not import from any product.

Its public types should express a versioned Renown capability, schema references for requests and results, a closed presentation vocabulary with a generic fallback, declared effects and settings, execution context including corpus and trust, a structured capability result, sanctioned Renown errors, and one runtime execution operation. The runtime should accept a capability identifier plus validated input and return a typed result without VS Code values crossing the boundary.

The initial protected registry must cover every capability in `products/darksight/src/capabilities.json`. Human ownership applies to capability identity, behavioral version, effect declarations, schemas, and the presentation vocabulary. Adapter quality and product-local rendering remain agent-writable.

### Create the Darksight product manifest

Create the protected `products/darksight/package.json` as a private workspace product. It should declare the public workspace dependencies `@soverain/renown-workbench`, `@soverain/renown-lsp`, and `@soverain/renown-rnd`; VS Code types and packaging tools as development dependencies; and Tauri v2 tooling as a development dependency.

The product scripts should type-check Darksight, run its tests, build the Bun standalone service for the requested macOS target, bundle the VS Code host with `vscode` external, and invoke the Tauri build. The VS Code manifest should contribute the `darksight.open` command and the `darksight.overlay` webview view in a Darksight view container. It should activate only on that view or command and declare limited untrusted-workspace support.

The webview files, adapters, service implementation, tests, and visual presentation must remain outside the protected surface so the scoped repair worker can maintain them. The package manifest and extension contribution declarations remain human-owned.

### Attach release enforcement

Add the deterministic `fleet darksight inventory` command to the human-owned Renown release workflow. A release must fail when the command reports a manifest/registration/catalog mismatch, an unclassified extension source file, or an operation still owned by the VS Code product. Presentation-only debt may proceed to the repair scheduler.

Do not change a catalog backend from `protected-boundary` to `shared` until the corresponding operation is exported by the workbench and exercised through Darksight tests.

## Post-ratification agent work

After the protected commit exists, an agent may move the fourteen extension-owned implementations into unprotected workbench implementation files, rewire the non-protected Renown host adapters, connect Darksight to the public runtime, add product-local adapters and tests, and update the unprotected catalog backend status. It may not change the ratified types, registry identity, manifests, public entry points, canonical semantics, or conformance assertions.

The completion signal is a clean `fleet darksight inventory` result with no release-blocking issues, zero parity debt after reconciliation, passing Renown and Darksight suites, successful arm64 and x64 sidecar builds, a checked Tauri shell, a packaged application artifact, and a Fleet parity receipt whose digests match that artifact and Renown baseline.

