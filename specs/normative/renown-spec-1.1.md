# Renown Specification 1.1 — case-aware lexeme families

**Status:** Governing normative specification  
**Accepted by:** ADR-0021  
**Base:** `renown-spec-1.0.md`, which remains a frozen normative provenance copy

## 1. Authority and compatibility

This document is a versioned overlay on Renown 1.0. Every 1.0 rule, invariant,
and guarantee remains normative unless this document names an explicit 1.1
delta. A conforming 1.1 implementation must continue to process a headerless
1.0 document with the 1.0 grammar and semantics.

The exact byte-zero first line `#!renown/1.1` declares a 1.1 document. LF,
CRLF, and EOF are permitted after the directive text. A BOM, leading byte,
leading whitespace, suffix, or later occurrence does not declare 1.1.

The directive is control syntax, not host prose. Compilation removes its
characters and retains its existing line boundary. All subsequent source byte
offsets and physical line numbers continue to refer to the original source.

An implementation that recognizes but does not support the declared grammar
must return RN103 before partitioning, AST construction, compilation output,
index mutation, receipt emission, or any partial semantic result.

## 2. Name grammar

The 1.1 name grammar changes one production only:

```ebnf
letter      ::= "a" … "z" | "A" … "Z" ;
letters     ::= letter+ ;
digit-run   ::= digit+ ;
rag-name    ::= letters ( ("-" | "_") (letters | digit-run) )* ;
rag-lexeme  ::= rag-name modifier? ;
```

All separator, digit-segment, modifier, sibling, meta-tree, delimiter,
commitment, and bounded-lookahead rules remain those of 1.0. Uppercase ASCII
is admitted exactly where lowercase ASCII is admitted. It does not create a
new word-piece boundary. `Sarthak`, `sarthak`, `SARTHAK`, and `SarThak` are four
distinct opaque atoms.

Parser, stripper, validators, registry, algebra, LSP, MCP, identity tooling,
and editor sugar must consume the canonical scanner exported by
`renown-core`. A private character class may not decide whether a source value
is a Renown name.

## 3. Exact identity and base projection

`RagName`, `RagLexeme`, graph tuples, source spans, occurrence IDs, exact keys,
declaration keys, and exact query behavior remain case-sensitive. No exact
operation lowercases, repairs, or substitutes a name.

Renown 1.1 separately defines:

```text
base_ascii_v1 : RagName -> BaseFamilyKey
```

For every ASCII uppercase code point `A` through `Z`, `base_ascii_v1` writes
the corresponding lowercase code point. Every other code unit is copied
unchanged. The algorithm is total over admitted atoms, deterministic,
locale-independent, and idempotent. Its identifier is exactly
`base_ascii_v1`.

The projection is not an equality relation and never replaces exact identity.
Its unique homomorphic extension to finite occurrence bags preserves every
input occurrence and its multiplicity; it changes only the key under which the
occurrence is grouped.

## 4. Index schema 2 and migration

Schema 2 adds:

- `documents.grammar_version`, defaulting migrated rows to `renown/1.0`;
- `corpora.family_algorithm`, equal to `base_ascii_v1`;
- `occurrences.base_family` and `occurrences.family_algorithm`; and
- nullable `occurrences.start_line` and `occurrences.end_line` for exact family
  result spans (legacy schema-1 rows retain their existing byte spans and use
  the frozen span fallback until reindex); and
- `idx_occ_family`, the dedicated posting index on corpus, family key,
  algorithm, and target kind.

Migration from schema 1 sets `base_family = name`. This is exact because every
schema-1 name is lowercase. Migration must not rewrite names, lexemes, exact
keys, IDs, spans, modifiers, targets, sequence order, document order, or
diagnostics. A family-algorithm mismatch fails closed as an incompatible index.

The exact-name posting index and all exact/overlap query APIs and envelopes are
unchanged. Family lookup is a separate API and the CLI exposes it only through
`query --family <name>`.

A family result uses `renown-family-query/1` and retains, for every occurrence:

- exact name and exact lexeme;
- canonical modifier or absence;
- occurrence identity;
- target identity and target sort;
- document, byte and line span;
- written order and duplicates;
- document grammar version;
- family algorithm and base key; and
- corpus/document/occurrence provenance.

Family lookup never performs inheritance, creates cross-document scope,
rewrites the corpus, or changes exact results.

## 5. Virtual and physical family cards

Every exact atom has a virtual family derived from the family index. Virtual
families are query results and require no file.

A physical family card is permitted at `lexemes/<base-family>.rn` only when at
least one of these is true:

1. a second distinct exact form exists;
2. a sense exists; or
3. a definition exists.

Indexing a singleton with no semantic content performs no write. Physical
cards use the directive, the closed schema `renown-lexeme-family/1`, and stable
append-only identifiers `form<N>`, `sense<N>`, and `binding<N>`. A card keeps
exact forms, optional language/script metadata, simultaneous senses, optional
entity/proposition links, occurrence bindings, and definition histories.

Senses coexist. A later definition of one sense appends a revision to that
sense; it does not masquerade as another sense or overwrite a different one.
Entity and proposition cards remain independent authorities and may be linked
only from a sense.

The path is always the lowercase base-family key. Materialization requires an
exclusive sibling lock, expected-digest compare-and-swap, a same-directory
temporary file, fsync, and atomic rename. Symlink escapes are rejected. A
failure returns a visible retry record and never removes virtual family, exact
query, or family-query availability.

## 6. Sense resolution

A binding state is `unresolved`, `provisional`, or `resolved`. New bindings are
unresolved. Parsing, saving, compilation, indexing, exact retrieval, and family
retrieval never invoke or await a resolver.

Resolution is an explicit or background operation. Under the default
`unresolved` policy it does not run. Under `best-guess`, candidates are ordered
by descending score and then ascending stable sense ID. A selected answer is
provisional, not resolved, and retains all alternatives, scores, evidence,
resolver identity/version, time, and occurrence provenance.

Absence, timeout, failure, an empty valid candidate set, or a candidate for an
unknown sense yields unresolved. A later human resolution or correction
changes only the binding record, appends binding history, and never rewrites
the authored atom.

## 7. Protocol and authoring surfaces

CLI capabilities, LSP initialization metadata, and the MCP `capabilities` tool
advertise both `renown/1.0` and `renown/1.1` plus `base_ascii_v1`. MCP query
mode `family` returns the family envelope. LSP hover and definition lookup show
the selected exact form and open an existing base-family card automatically.
VS Code follows that lookup and displays the exact selection while opening the
family.

CLI- and editor-created Renown documents default to 1.1 and begin with the
directive. Existing documents are never rewritten merely to add it.

## 8. Invariant disposition

I1–I15 from 1.0 remain normative:

- **I1–I3:** version inspection precedes the unchanged total partition and
  strict commitment; the scanner adds uppercase letters only.
- **I4–I8:** sequence laminarity, unique targets, direct edges, pair-only
  inheritance, and sort separation are unchanged.
- **I9:** exact atoms remain opaque; family membership is an external typed
  projection, not decomposition or implicit equivalence.
- **I10–I12:** numeric confinement, declaration narrowing, multiplicity,
  ordering, and provenance are unchanged.
- **I13–I14:** family results retain source identity and remain
  cross-document query aggregation, never inheritance.
- **I15:** unresolved/provisional senses are explicit optional records; the
  language invents no interpretation.

## 9. Guarantee disposition

G1–G16 from 1.0 remain normative:

- **G1–G9:** exact scope, folds, provenance inversion, matching, modifier
  decisions, meta-tree erasure, streaming, declaration monotonicity, and the
  single core pushdown are unchanged.
- **G10–G12:** every formerly valid lowercase host file retains its parse,
  exact output, opaque bytes, and line behavior. The directive erases only its
  own characters while retaining the line boundary.
- **G13:** exact atoms remain non-decomposed and case-sensitive.
- **G14–G15:** scalar and probability behavior is unchanged; a resolver does
  not run in those core paths.
- **G16:** the exact atom bag remains the free commutative monoid. Family
  aggregation is the homomorphic extension of an explicitly named atom map,
  not a new exact semantics.

Renown 1.1 adds:

- **G17 — Exact-preserving family projection.** `base_ascii_v1` is total,
  deterministic, idempotent, and locale-independent. Its bag extension
  preserves occurrence multiplicity, order within every source posting, exact
  lexemes, identity, target, span, grammar, and provenance. Exact lookup before
  and after projection is observationally unchanged.

## 10. Unicode boundary

Renown 1.1 admits ASCII case only. Host-locale case conversion and unrestricted
Unicode lowercasing are forbidden in canonical projection. A future Unicode
profile requires a distinct versioned algorithm, normalization and confusable
rules, migration, digest treatment, and cross-language conformance evidence.
