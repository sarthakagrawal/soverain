# Renown VS Code ArkType-parity editor contract

## Intent

Make Renown authoring remain visually legible and contextually assisted while
text is incomplete, without weakening the canonical parser, replacing host
language services, or granting editor recovery any write or receipt authority.

The strict Renown parser remains the sole source of diagnostics, graph meaning,
definition selection, and editor/CLI agreement. A separate tolerant editor view
may recover only prose regions, sequence depth, cursor context, and completed
local rag names. Every recovered result is provisional until a strict parse
succeeds.

## Exact affected paths

Implementation and dependency paths:

- `bun.lock`
- `conformance/renown-e2e/vscode-doc-claims.ts`
- `packages/renown-lsp/package.json`
- `packages/renown-lsp/tsconfig.json`
- `packages/renown-lsp/src/analysis.ts`
- `packages/renown-lsp/src/features.ts`
- `packages/renown-lsp/src/server.ts`
- `packages/renown-lsp/test/editor-analysis.test.ts`
- `packages/renown-lsp/test/features-diagnostics.test.ts`
- `packages/renown-lsp/test/features.test.ts`
- `packages/renown-lsp/test/receipts.test.ts`
- `products/renown-vscode/package.json`
- `products/renown-vscode/README.md`
- `products/renown-vscode/CHANGELOG.md`
- `products/renown-vscode/docs/user-guide.md`
- `products/renown-vscode/language-configuration.json`
- `products/renown-vscode/src/extension.ts`
- `products/renown-vscode/src/inline-diagnostics.ts`
- `products/renown-vscode/src/inline-diagnostics-model.ts`
- `products/renown-vscode/src/sugar.ts`
- `products/renown-vscode/syntaxes/renown-embedded.tmLanguage.json`
- `products/renown-vscode/syntaxes/renown-injection.tmLanguage.json`
- `products/renown-vscode/syntaxes/renown.tmLanguage.json`
- `products/renown-vscode/themes/renown-obsidian-color-theme.json`
- `products/renown-vscode/themes/renown-paper-color-theme.json`
- `products/renown-vscode/test/extension.test.ts`
- `products/renown-vscode/test/inline-diagnostics.test.ts`
- `products/renown-vscode/test/packaging.test.ts`
- `products/renown-vscode/test/sugar.test.ts`
- `products/renown-vscode/test/syntax-highlighting.test.ts`

Contract path:

- `specs/contracts/renown-vscode-v06-interfaces.md`

There are no affected normative grammar, schema, public package export, or
generated-code paths. The executable VS Code documentation-claim checker is
updated to bind its reach, registry, settings, and version evidence to v0.6.
The VS Code product is the only consumer. The existing selected-span/Tab
authoring edits in the listed product paths are preserved as pre-existing
candidate content; they are not reimplemented or reverted by this proposal.

## Guarantees

1. TextMate highlighting works without the language server and covers only
   canonical Markdown/text prose, TypeScript/JavaScript comments, and Python
   comments/docstrings.
2. Host code, strings, Markdown code spans/fences, and opaque profile regions
   are not interpreted as Renown.
3. Valid documents derive all meaning from the canonical graph. Invalid
   documents may receive cursor-local provisional completion and hover only.
4. Recovery cannot publish successful diagnostics, create a graph, record a
   receipt, or authorize a mutation.
5. Editor diagnostics retain canonical Renown codes/messages/ranges and remain
   available through Problems and squiggles; dependency-free inline rendering
   is a presentation of those same diagnostics.
6. TypeScript, JavaScript, and Python language services and semantic token
   providers remain authoritative for their host documents.
7. Third-party themes receive standard TextMate fallbacks; the optional Renown
   Obsidian and Renown Paper themes use only black, white, gray, and purple.

## Compatibility and rollout

Release as extension version `0.6.0`. No Renown source migration, registry
migration, receipt migration, activation, promotion, deployment, or push is
part of this change. Protected package and contract bytes require the existing
exact-path receipt-gated controller, a frozen candidate, an auditor distinct
from the implementing agent, deterministic gate evidence, and human approval.
