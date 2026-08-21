# Proposal: ratify the Darksight–Renown shared-workbench boundary

## Status

Human action required: stabilize the intended Renown v0.6/Darksight baseline, then approve the exact protected payload through Fleet's ratified v2 protected-change controller. This document is a proposal only. It is neither an approval receipt nor permission to edit protected files directly.

The deterministic inventory currently proves the Renown v0.6 working surface of twenty-two commands, ten settings, twenty-two classified extension source files, one custom editor, and two contributed views. It includes keybinding-only commands and `registerTextEditorCommand` registrations. Fifteen capabilities remain release-blocking because their semantics are still owned by the VS Code product. Darksight reports itself as uncertified while this is true.

## Why exact-byte approval is needed

Soverain's protected-surface manifest and signer policy are now human-ratified at schema version 2. They permit agent-authored protected bytes only through an isolated candidate, independent audit, gate evidence, and a current detached SSH approval that binds the human owner to the exact payload digest. Canonical process types, public exports, package manifests, and product manifests cannot be changed directly in the dirty development checkout. Darksight cannot become a canonical consumer of a shared Renown workbench until that receipt-gated boundary is finalized.

No agent should work around this checkpoint with relative imports, deep imports, product-to-product imports, symlinks in dependency directories, copied extension logic, or a consumer-local replica of the capability contract.

## Required owner checkpoint and protected payload

### Stabilize the authority baseline

Review and commit the intended Renown v0.6 and Darksight working tree without discarding or accidentally absorbing unrelated staged, unstaged, or untracked work. The commit must include the intended `renown-rnd`, Fleet Fabric, v0.6 contract state, and unprotected Darksight implementation. This becomes the initial Darksight parity baseline and the immutable base commit named by the protected-change manifest.

After the baseline is clean, the agent may prepare the package manifests, public exports, capability contracts, audit, and gate evidence in an isolated exact-byte candidate. The owner must review that candidate and sign Fleet's approval body with the allowlisted hardware-backed SSH key. The controller—not a direct edit or ordinary commit—must verify and finalize the payload. Do not approve merely to unblock a build.

### Create the Renown workbench package boundary

Create the protected manifest and public entry point for a private workspace package named `@soverain/renown-workbench`. The package should depend on the public exports of `renown-lsp`, `renown-rnd`, `renown-core`, `renown-index`, and `renown-identity`; it must not import from any product.

Its public types should express a versioned Renown capability, schema references for requests and results, a closed presentation vocabulary with a generic fallback, declared effects and settings, execution context including corpus and trust, a structured capability result, sanctioned Renown errors, and one runtime execution operation. The runtime should accept a capability identifier plus validated input and return a typed result without VS Code values crossing the boundary.

The initial protected registry must cover every capability in `products/darksight/src/capabilities.json`. Human ownership applies to capability identity, behavioral version, effect declarations, schemas, and the presentation vocabulary. Adapter quality and product-local rendering remain agent-writable.

The `.rn` document surface must include the save operation as well as open. Its request needs corpus-relative path, edited text, compare-and-swap version token, and an optional classified definition revision; its result needs canonical saved text, a new token, diagnostics, save/semantic commit evidence, and non-fatal warnings. Stable failures must distinguish stale external edits, invalid Renown, frozen uses, required definition classification, validator/commit queuing, trust denial, and path-policy rejection.

### Create the Darksight product manifest

Create the protected `products/darksight/package.json` as a private workspace product. It should declare the public workspace dependencies `@soverain/renown-workbench`, `@soverain/renown-lsp`, and `@soverain/renown-rnd`; the required CodeMirror 6 packages for the native authoring surface; VS Code types, Playwright, and packaging tools as development dependencies; and Tauri v2 tooling as a development dependency.

The product scripts should type-check Darksight, run its tests, build the Bun standalone service for the requested macOS target, bundle the VS Code host with `vscode` external, and invoke the Tauri build. The VS Code manifest should contribute the `darksight.open` command and the `darksight.overlay` webview view in a Darksight view container. It should activate only on that view or command and declare limited untrusted-workspace support.

The webview files, adapters, service implementation, tests, and visual presentation must remain outside the protected surface so the scoped repair worker can maintain them. The package manifest and extension contribution declarations remain human-owned.

### Attach release enforcement

Add the deterministic `fleet darksight inventory` command to the human-owned Renown release workflow. A release must fail when the command reports a manifest/registration/catalog mismatch, an unclassified extension source file, or an operation still owned by the VS Code product. Presentation-only debt may proceed to the repair scheduler.

Do not change a catalog backend from `protected-boundary` to `shared` until the corresponding operation is exported by the workbench and exercised through Darksight tests.

## Post-ratification agent work

After the protected commit exists, an agent may move the fifteen extension-owned implementations into unprotected workbench implementation files, rewire the non-protected Renown host adapters, connect Darksight to the public runtime, add product-local adapters and tests, and update the unprotected catalog backend status. It may not change the ratified types, registry identity, manifests, public entry points, canonical semantics, or conformance assertions.

The completion signal is a clean `fleet darksight inventory` result with no release-blocking issues, zero parity debt after reconciliation, passing Renown and Darksight suites, successful arm64 and x64 sidecar builds, a checked Tauri shell, a packaged application artifact, and a Fleet parity receipt whose digests match that artifact and Renown baseline.

## Prepared unprotected implementation evidence

The protected checkpoint is no longer hiding an unspecified implementation task. The current unprotected candidate already contains a host-neutral `.rn` save transaction in `products/renown-vscode/src/workbench-document.ts` and preservation tests in `products/renown-vscode/test/workbench-document.test.ts`. The transaction validates and resolves corpus-relative regular files without symlinks, performs SHA-256 compare-and-swap, parses before replacement, provisions canonical missing definition cards through the semantic transaction, mints append-only classified definition revisions, atomically replaces ordinary research files, preserves unrelated Git staging, runs save validators, commits through the isolated Renown save queue, and returns queued evidence instead of erasing a successful physical save when a commit fails.

The Darksight product-local side is also prepared without crossing the authority boundary: protocol-v2 corpus snapshots, transactional corpus opens, live diagnostics, dirty-state and keyboard-save handling, structured CAS conflicts, the definition-revision classifier, `.rnd` projection publication, persistent dark/light monochrome themes, and browser stories for open, document, ordinary save, append-only definition save, and theme persistence. The real service continues to return `workbench-required` and refuses `.rn` writes until this package boundary is ratified; the browser authoring bridge is test evidence for presentation only and is not treated as semantic parity evidence.

At the time of this proposal update, the complete Darksight suite passes seventy tests across fifteen files, including fifteen browser stories with DOM and screenshot evidence; the six Fleet Darksight tests, six Renown packaging tests, both Tauri protocol tests, Darksight and Fleet type-checks, and both macOS standalone-service builds also pass. The packaged arm64 service opens `~/svrn-sarthak` as its canonical fifty-document corpus. These results prove candidate behavior and presentation coverage, not protected-package authorization or a parity receipt.
