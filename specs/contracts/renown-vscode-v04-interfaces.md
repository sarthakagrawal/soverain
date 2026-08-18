# Renown VS Code v0.4 interfaces

> Status: **accepted** · ADR-0015 · 2026-08-18.
> This contract extends ADR-0013/0014 and does not amend Renown grammar.

## 1. Document and LSP protocol

- File selectors: `file:markdown`, `file:plaintext`, `file:renown`.
- Writable virtual selector: `reknown-rnd:renown`.
- Workspace initialization accepts protocol v2 `{workspaceRoots,
  configuredRoot, projections}` while all v1 calls remain valid.
- Notifications: `renown/reload`, `renown/registerProjection`, and
  `renown/setLens`.
- A projection supplies its URI, corpus root, complete text, and member span
  map. Spans map projection UTF-8 byte ranges to member UUID/path byte ranges.
- `renown/audit` accepts `{}` for legacy corpus selection or `{uri}` for
  document-context selection.
- Lens modes are `{mode:"as-composed"}`, `{mode:"latest"}`, and
  `{mode:"custom",versions:{[handle]:number}}`.

The source-pin resolution order is explicit direct `def-vN`, then labelled
receipt/Git legacy evidence, else unresolved. Latest and Custom never rewrite
source.

## 2. Package schemas and projection

The normative JSON Schemas are `reknown-package-1.schema.json` and
`reknown-generation-1.schema.json` in this directory.

```
<name>.rnd/
  reknown-package.json
  .generations/<generation-uuid>/
    generation.json
    members/<member-uuid>.rn
```

`reknown-package.json` is mutable only at `title` and
`currentGeneration`. Generation directories are immutable after publication.
A member digest is lowercase SHA-256 of exact member bytes. Relative member
paths have the sole form `members/<member-id>.rn`; absolute paths, symlinks,
duplicate IDs, unknown fields, and traversal are invalid.

The projection is exactly `# <title>`, one blank line, and the ordered canonical
member sequences separated by one blank line. Each member parses as exactly one
top-level non-virtual sequence. A save publishes no pointer until the entire
generation has been durably written and validated.

## 3. Semantic transaction protocol

The Git-private journal schema is implementation-private but obeys these public
states: prepared, published, committed, recovered. Target path hashes are
preflight conditions. Registry, card, and lock bytes are one commit. Only target
paths enter the temporary index. A failed transaction restores captured target
bytes and target index entries; unrelated state is invariant.

Commit metadata names operation and subject, the registry digest, target hashes,
and configured Renown judgment identity. Author is `Renown Bot
<renown-bot@localhost>`; committer/co-author is repository human identity.

## 4. Save history protocol

`renown-save/1` is canonical JSON after the `Renown-Meta:` label. Reserved keys:
`schema`, `generator`, `batchId`, `batchIndex`, `batchSize`, `saveReason`,
`path`, `beforeSha256`, `afterSha256`, `registryDigest`, `validators`, and
`summaryAlgorithm`. Custom metadata keys match
`[A-Za-z][A-Za-z0-9_.-]{0,63}` and values may expand `{path}`, `{title}`,
`{batch}`, and `{registry}`.

Batch ID input is the newline join of canonical, sorted records
`{repositoryBaseline,path,beforeSha256,savedSha256}`, hashed with SHA-256.
Save reasons are `manual`, `auto`, `rnd-member`, and `rnd-activation`.
Validation always includes real Renown parse/declaration checks; configured
validators are non-shell argv arrays.

## 5. Manifest surface

Commands added in v0.4:

- `renown.showDefinitionViewer`
- `renown.selectDefinitionLens`
- `renown.migratePins`
- `renown.retrySaveCommits`
- `renown.splitDefinition`
- `renown.mergeDefinition`
- `renown.createReknownNote`
- `renown.openReknownNote`
- `renown.adoptReknownNote`
- `renown.previewReknownNote`

`renown.showResolutionPanel` remains an alias. The Explorer view is
`renown.reknownNotes` (`Reknown Notes`).

Settings added in v0.4:

- `renown.saveCommits.enabled: boolean = true`
- `renown.saveCommits.includeAutoSaves: boolean = false`
- `renown.saveCommits.metadata: object = {}`
- `renown.saveCommits.validators: array = []`

## 6. Conformance

- `products/renown-vscode/test/authoring-v4.test.ts`
- `products/renown-vscode/test/semantic-write.test.ts`
- `products/renown-vscode/test/rnd-package.test.ts`
- `products/renown-vscode/test/save-commits.test.ts`
- `packages/renown-lsp/test/v4.test.ts`
- `conformance/renown-e2e/vscode-doc-claims.test.ts`

The last suite keeps a closed bijection between every `(claim VSC-…)` marker in
the user guide, its appendix row, and a hermetic checker.
