# Renown 1.1 clarification modules proposed by the auditor

Status: independent audit draft; unapplied and non-governing. Each numbered
module is a separate proposal that can be accepted, edited, or rejected without
accepting any other module. Applying one would require the normal protected
change workflow and an explicit accounting of every affected normative,
contract, implementation, conformance, and consumer path. This file itself
changes none of those surfaces.

## Module 1 — Version negotiation and directive projection

Proposed clarification: grammar selection occurs on the original byte stream
before host partitioning or parsing. A document selects Renown 1.1 only when
byte zero begins the exact bytes `#!renown/1.1` and the next bytes are LF, CRLF,
or EOF. No BOM, indentation, suffix, later line, or inferred uppercase usage
selects 1.1; every headerless document therefore selects 1.0.

The directive characters are control bytes and are erased by projection. An
existing LF or CRLF remains in output and maps to source line 1. If EOF follows
the directive, projection yields zero bytes and `renown-linemap/1` contains zero
pairs, because that frozen format has exactly one pair per output line. An
implementation that recognizes but cannot execute the selected version emits
RN103 before partitioning and before exposing an AST, output bytes, index
mutation, receipt, or other partial semantic result.

## Module 2 — Exact identity and family projection

Proposed clarification: exact identity is the case-sensitive `RagName` together
with its exact `RagLexeme`; an ASCII case variant is a different exact atom.
`base_ascii_v1` is a typed family key, not an identity canonicalizer. It changes
only ASCII code units `A`–`Z` to `a`–`z`, copies every other admitted code unit,
and is deterministic, locale-independent, total over admitted names, and
idempotent. It does not validate or repair names, erase modifiers, decompose
meta trees, create aliases, or authorize substitution of the projected value
for an exact name. Equality after projection establishes family membership and
nothing more.

## Module 3 — Family query and schema migration

Proposed clarification: migrating a schema-1 index to schema 2 adds family
metadata without reinterpreting historical exact data. Existing documents are
recorded as `renown/1.0`; the family column is derived from the unchanged
lowercase exact name; and exact keys, lexemes, modifiers, occurrence IDs,
targets, posting order, duplicate occurrences, spans, and provenance remain
byte- and value-stable. A stored family-algorithm identifier other than
`base_ascii_v1` causes migration, indexing, and family lookup to fail before a
partial write.

Family lookup is an explicit query mode. It returns the occurrence bag for the
projected family while retaining each posting's exact name and lexeme. It does
not inherit across documents or scopes, and adding it does not broaden, reorder,
or change the envelope of exact, written, overlap, or scope queries.

## Module 4 — Virtual families and physical card materialization

Proposed clarification: indexed postings are sufficient to construct a virtual
family, so family reads do not depend on a card existing. A physical family card
is eligible only after a second exact form, a sense, or a definition exists and
is a best-effort side effect after the index transaction has succeeded.

Publication validates every path component as a contained ordinary directory,
never follows a symlink, acquires an exclusive sibling lock, compares the
expected prior digest, writes a same-directory temporary file, fsyncs the file,
and publishes by atomic rename. Concurrent creators either publish the same
canonical bytes or return a retryable conflict; neither may overwrite divergent
bytes. Any failure is returned as data, leaves exact and virtual-family reads
available, and writes a retry record only when a contained non-symlink retry
directory can be established safely.

## Module 5 — Sense resolution and human authority

Proposed clarification: parsing, saving, compilation, indexing, and retrieval
never wait for sense resolution. The default policy makes no resolver call and
keeps the binding unresolved. Under `best-guess`, the complete candidate list
must be structurally valid, finite-scored, and refer only to senses already in
the family; one unknown or malformed candidate rejects the entire result. A
valid list ranks by descending score and then ascending stable sense ID, and
the chosen binding remains explicitly provisional.

Timeout, transport failure, and an empty candidate list all produce an
unresolved value rather than an exception. A binding already resolved by a
human is not resubmitted or overwritten. Later human correction appends a
history event, remains the authoritative decision, and never rewrites the
authored exact atom.

## Module 6 — Compatibility and guarantee boundaries

Proposed clarification: I1–I15 and G1–G16 keep their Renown 1.0 meanings for
headerless documents and for every exact semantic operation. Renown 1.1 changes
only the named grammar and family surfaces: uppercase ASCII is admitted wherever
the existing scanner admits lowercase ASCII, without adding a pushdown,
decomposing an atom or meta tree, changing numeric/modifier meaning, pooling
probabilities, or introducing cross-document inheritance.

G17 is limited to `base_ascii_v1` and its bag extension. Projection preserves
multiplicity, source posting order, exact name and lexeme, occurrence and target
identity, modifier, span, grammar version, and provenance. Entity and
proposition authorities remain separate from a family's sense inventory. Any
Unicode-aware or otherwise broader grouping rule needs a new algorithm name and
versioned contract; it cannot silently revise `base_ascii_v1`.
