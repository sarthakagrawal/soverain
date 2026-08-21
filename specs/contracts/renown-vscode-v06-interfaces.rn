# Renown VS Code 0.6 editor contract

This amendment governs the visual and read-only language-service behavior of
`products/renown-vscode` and `@soverain/renown-lsp`. It does not amend Renown
grammar, graph, registry, receipt, card, Reknown, or mutation semantics.

## 1. Strict and recovery authority

For each open document the server may cache one analysis by URI, document
version, logical path, and exact text. The analysis contains exactly one
canonical parse outcome and a host-profile prose partition.

The canonical parse is the only authority for diagnostics, graph meaning,
definition pins, inlay hints, receipts, and writes. When that parse fails, an
editor-only recovery pass may establish prose membership, unmatched sequence
depth, a rag-name replacement range, and a completed local occurrence. Such an
occurrence is labelled provisional. Recovery never returns a graph or turns a
failed parse into success.

## 2. Host coverage

The client document selector contains file-backed Markdown, plaintext, Renown,
TypeScript, TypeScript React, JavaScript, JavaScript React, and Python documents,
plus `reknown-rnd` Renown projections. The server selects parsing through the
public `@soverain/renown-profiles-code` `hostParserFor` seam.

Code host support is restricted to the public profile set: `.ts`, `.tsx`,
`.js`, `.jsx`, `.mts`, `.cts`, `.mjs`, `.cjs`, `.py`, `.pyi`, and their
compound `.rn` forms. Renown is active only in prose regions returned by that
profile. No Markdown fallback may be applied to a registered code host.

## 3. Completion, hover, and diagnostics

The completion capability advertises `^`, `(`, `[`, `{`, and `,` as trigger
characters. A valid native Markdown/text document retains the legacy registry
completion surface. A code document or invalid document must establish an
active Renown prose sequence at the cursor before returning items.

Completion provides declared handles and tags, definition documentation and
receipt commands where already authorized, tag dimension/modifier/domain
documentation, and scalar/interval/set modifier snippets allowed by the
declaration. Unrelated parse errors do not suppress an otherwise safe local
completion.

Canonical hover remains graph-derived. A completed locally recovered rag may
reuse registry/card metadata only when its hover begins with `Provisional editor
recovery`. Hover does not record a receipt. Definition navigation may resolve a
provisional completed name to an existing card but does not create one.

Diagnostics are always the strict parser, graph, declaration, frozen-handle,
and near-atom results already defined by prior contracts. Inline diagnostics
are a client-side rendering of diagnostics whose source is exactly `renown`;
Problems entries and squiggles remain unchanged.

## 4. Visual grammar and themes

The VSIX carries a Renown TextMate grammar and an injection grammar for the
host prose regions named in §2. The grammar assigns distinct stable scopes to
direct rags, meta-rags, directives, modifiers, escapes, and structural
punctuation. It remains usable when the language server is stopped or the
document is incomplete.

The extension contributes optional `Renown Obsidian` and `Renown Paper` color
themes. Neither theme is selected automatically. Both use only black, white,
gray, and purple, preserve severity through non-color affordances, and meet a
4.5:1 contrast target for primary editor and Renown syntax foregrounds.

## 5. Configuration

- `renown.inlineDiagnostics.enabled`: boolean, default `true`.
- `renown.inlineDiagnostics.maxLength`: integer, default `120`, minimum `40`,
  maximum `240`.

Renown-owned documents receive `{<`/`>}`, parentheses, bracket, and brace
autoclosing/surrounding pairs. The extension does not globally enable comment
quick suggestions and does not depend on ErrorLens.
