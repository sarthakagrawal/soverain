# ADR-0018: Informative hover for every Renown rag

## Status

accepted

> Accepted 2026-08-18. Amends ADR-0010 and the R3 LSP interface hover rule.

## Context

The language server returned no hover for a syntactically valid rag unless its
name already resolved to an entity or proposition card. In an authoring corpus,
that made the rags most in need of attention appear inert. Declared tags also
hid the dimension and modifier contract already present in the registry.

## Decision

Hover is total over successfully parsed rag occurrences. A defined identity
keeps its versioned definition, status, pin basis, drift, and card link. A
declared tag shows its dimension and modifier contract. Any other rag says that
it needs a definition and directs the author to the definition viewer. Hover
outside a rag and hover in a document that fails parsing remain null.

Definition navigation remains narrower: without a card there is no valid file
location to return. The change adds no registry entry, card, receipt, or other
write as a side effect of reading hover.

## Consequences

An existing `.rn` document is inspectable before its definition backlog has
been repaired, while versioned identity hover and fail-closed parsing retain
their prior behavior.
