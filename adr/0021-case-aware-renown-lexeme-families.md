# ADR-0021: Case-aware Renown 1.1 lexeme families

## Status

Accepted

## Context

Renown 1.0 admits lowercase ASCII names only and treats each exact name as an
opaque identity. Human writing needs case-distinct forms such as `Sarthak`,
`sarthak`, `SARTHAK`, and `SarThak` without collapsing those exact identities.
Consumers also need an explicit way to retrieve the related spellings as a
family, while retaining every occurrence, modifier, target, span, order, and
provenance field.

Old consumers cannot distinguish a future grammar from malformed 1.0 input.
Allowing tools to emit uppercase syntax before they can recognize the new
document version would create ambiguous partial parses and stale index state.

## Decision

Introduce Renown 1.1 with the exact byte-zero directive `#!renown/1.1`.
Headerless documents remain Renown 1.0.

Roll out in two stages:

1. A lowercase-compatible bridge recognizes the directive, advertises support
   for 1.0 only, and rejects 1.1 with stable `RN103` before host partitioning,
   AST construction, compilation output, index rows, receipts, or partial
   state.
2. The full implementation advertises 1.0 and 1.1, accepts ASCII `A`–`Z`
   wherever 1.0 accepts `a`–`z`, and implements the versioned contracts named
   by `specs/normative/renown-authority.json`.

Exact names remain case-sensitive opaque identity. `base_ascii_v1` is a
separate locale-independent projection that maps only ASCII uppercase letters
to lowercase. Family queries are additive and never replace existing exact or
overlap APIs.

Index schema 2 stores grammar version, family algorithm, and family postings.
Family cards materialize lazily and atomically only after a second exact form,
definition, or sense. Sense resolution is asynchronous and defaults to
unresolved; provisional best guesses retain alternatives and provenance.

## Consequences

- Frozen 1.0 normative documents remain unchanged as provenance.
- Tools that create Renown documents default to 1.1 and write the directive;
  existing headerless documents preserve 1.0 behavior.
- Clients can fail closed on unsupported grammar before producing partial
  semantic state.
- Exact and family identity are both observable and cannot be substituted for
  one another.
- The governing 1.1 specification and contracts must preserve or explicitly
  revise every 1.0 invariant I1–I15 and guarantee G1–G16.
