# Renown 1.1 compatibility bridge

> Accepted by ADR-0021. This bridge precedes full Renown 1.1 support and is
> intentionally lowercase-compatible.

## Declaration

Only a first line whose first byte is `#` and whose complete text is exactly
`#!renown/1.1` declares Renown 1.1. The line may end in LF, CRLF, or EOF.
Whitespace, a byte-order mark, prefix/suffix text, or a later occurrence does
not declare a version. Headerless input remains `renown/1.0`.

## Bridge behavior

The bridge advertises `renown/1.0` as its sole supported grammar while
recognizing `renown/1.1`. A 1.1 declaration returns exactly one stable error:

```text
RN103: recognized Renown grammar is unsupported by this implementation
```

The diagnostic spans the directive text on source line 1. Rejection happens
before host partitioning or any semantic projection. There is no graph/AST,
strip/compile output, index row, receipt, export, or partial result.

Corpus indexing preflights every eligible document before its first database
write. If any document declares 1.1, the entire index operation returns RN103
and leaves every index table unchanged.

## Compatibility

All headerless 1.0 documents use the unchanged parser, stripper, identity,
index, query, CLI, LSP, MCP, and editor paths. The bridge does not accept
uppercase names and does not implement family projection or querying.
