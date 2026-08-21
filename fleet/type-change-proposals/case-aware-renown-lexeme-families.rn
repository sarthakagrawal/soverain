# Proposal: case-aware Renown lexeme families

## Status

Human action required. This document is a prose-only type-change proposal. It
does not authorize an agent to edit Renown's protected grammar, canonical
types, validators, encoders, public exports, package manifests, contracts,
goldens, conformance assertions, or protected-surface manifest.

The current protected-surface manifest is not human-ratified. The proposed
language change must remain unimplemented until the human owner reviews the
complete protected surface, authors the protected changes in a human-only
session, ratifies the exact tree, and signs the touching commits with the
allowlisted hardware-backed key.

## Project need

Renown currently rejects uppercase tag names. This prevents an author from
using case as an exact, visible distinction among forms such as `^Sarthak`,
`^sarthak`, and `^SARTHAK`. Lowercasing all three would destroy the distinction;
encoding them as generated names such as `rn-meta-uppercase-sarthak` would leak
an implementation convention into the semantic vocabulary and would turn one
authored atom into hidden tag structure.

The desired user outcome is:

1. every authored case-sensitive form remains recoverable and exactly
   queryable;
2. every form receives a deterministic projection to a lowercase base family;
3. normal definition and search tooling opens the family automatically;
4. one lazily materialized family card, such as `lexemes/sarthak.rn`, can hold
   all forms and multiple simultaneous senses or referents;
5. capitalization never has to prove which sense or referent an occurrence
   means; and
6. authoring, parsing, compilation, indexing, and retrieval never block on a
   model, network service, or user disambiguation prompt.

Only authored Renown atoms participate. Untagged prose remains inert.

## Proposed semantic model

Introduce three distinct layers rather than overloading a tag name:

- **Exact form:** the case-sensitive atom as written, such as `Sarthak`.
- **Base family:** a deterministic ASCII-lowercase projection, such as
  `sarthak`.
- **Sense binding:** an optional resolved, unresolved, or provisional relation
  from an occurrence to one of the definitions or referents recorded by the
  family card.

Let `A` be the set of exact Renown atoms and `B` the set of base-family keys.
The first projection is a versioned total function:

```text
base_ascii_v1 : A -> B
base_ascii_v1(Sarthak) = sarthak
base_ascii_v1(sarthak) = sarthak
base_ascii_v1(SARTHAK) = sarthak
```

`base_ascii_v1` changes only ASCII `A` through `Z` to `a` through `z`. It does
not normalize punctuation, separators, digits, accents, scripts, or word
pieces. The exact atom remains the stored basis symbol. By Renown's existing
free-construction guarantee, this atom map extends uniquely to occurrence bags;
family aggregation therefore need not replace or reinterpret exact storage.

Case identifies an orthographic form, not a semantic truth. `Sarthak` may be a
person's name, a sentence-initial word, or one of several people with the same
name. A resolver may propose a sense, but the deterministic language layer must
retain ambiguity and provenance rather than invent certainty.

## Requested human-owned changes

### Ratify a versioned grammar revision

Extend name-letter segments from lowercase ASCII letters to ASCII letters of
either case. Preserve maximal name lexing, separator rules, digit segments,
modifiers, meta-trees, sequence rules, and token boundaries. `Sarthak`,
`sarthak`, `SARTHAK`, and `SarThak` become four exact atoms.

The grammar must remain one deterministic pushdown with bounded lookahead. A
letter of either case continues a sibling or opens a meta-tree; a digit or `-`
after `(` continues to select numeric interval syntax. Formerly valid lowercase
documents retain byte-identical parses, exact keys, and compiled output.
Uppercase tokens are newly accepted input, not silently repaired lowercase
tokens.

The revision must be advertised through the Renown CLI, LSP, and MCP protocol
surfaces. An older implementation encountering a document that declares the
new grammar must issue an explicit unsupported-version result rather than
misparse, lowercase, or partially index it.

### Preserve exact identity and add a typed base projection

Keep `RagName`, `RagLexeme`, graph tuples, source spans, occurrence provenance,
and exact keys case-sensitive. Do not lower names during parse, compile,
inheritance, registry generation, receipt writing, export, or exact query.

Create a separately typed base-family key and one canonical exported function
for `base_ascii_v1`. The algorithm identifier must participate in every cache,
index, receipt, environment, or compatibility boundary whose meaning depends
on family projection. Parser, stripper, type validator, LSP name-run detection,
registry validation, receipt validation, identity tooling, and editor sugar
must consume one shared name grammar rather than maintaining private character
classes.

Do not change the existing atomic-non-decomposition guarantee. Parsing an exact
atom must not produce siblings or a meta-tree. Add a distinct guarantee that
base projection is total, deterministic, idempotent, provenance-preserving,
and never substitutes for exact identity.

### Add family indexing and additive query semantics

Retain the existing case-sensitive exact-name posting index and exact-query
behavior. Add a base-family posting index keyed by `base_ascii_v1(name)`.

Required behavior:

```text
exact Sarthak -> only Sarthak
exact sarthak -> only sarthak
exact SARTHAK -> only SARTHAK
family sarthak -> Sarthak, sarthak, SARTHAK, and every other exact form
```

Family answers must retain the exact lexeme, occurrence identity, document,
span, modifier, target, ordering, and provenance for every result. Family
aggregation must preserve multiplicity. It must not create cross-document
inheritance or rewrite the corpus.

The CLI should retain exact behavior by default for compatibility and add an
explicit family selector. Human-facing completion documentation, hover,
definition lookup, corpus search, and the definition viewer should open the
base family automatically while continuing to show the exact selected form.

### Introduce lexeme-family cards

Treat every exact atom as a member of a virtual base family derived from the
index. Materialize a physical card under `lexemes/<base>.rn` only when a second
exact form, a definition, or a sense appears. Singleton atoms with no semantic
content must not create source-controlled files or commits merely because they
were indexed.

A family card must distinguish:

- exact written forms;
- form metadata such as language and script;
- simultaneous senses or referents;
- definitions for those senses;
- optional links to entity or proposition cards;
- occurrence bindings and their resolution state; and
- definition revision history.

Do not represent simultaneous dictionary senses as successive versions of one
entity definition. Definition versions describe change over time; senses are
coexisting members of a lexical entry and need stable identities of their own.

Use one lowercase base path so case-insensitive and case-sensitive filesystems
produce the same family-card layout. Card materialization must be atomic and
safe under concurrent index/editor activity. If materialization fails, exact
parse and query remain available and the virtual family remains readable; the
failure must be visible and retryable.

### Make sense resolution non-blocking and honest

The default ambiguity policy is `unresolved`. A stored unresolved binding may
retain candidate senses, scores, resolver identity and version, evidence,
timestamp, and provenance, but it must not masquerade as exact identity.

Expose an optional user setting for `best-guess`. In that mode the highest
ranked candidate may be selected automatically, but the binding remains
explicitly provisional and retains its alternatives and provenance. Resolver
unavailability must degrade to unresolved without blocking save, compile,
index, exact query, or family query.

Corrections may be recorded later without rewriting the authored exact atom.
No ordinary authoring flow may require a prompt or manual family-card edit.

### Keep ASCII v1 open to a later Unicode profile

The first version admits ASCII case only. Do not use host-locale casing or
JavaScript's unconstrained Unicode lowercase operation as canonical identity.
A future Unicode profile requires its own versioned normalization and case-fold
contract, confusable analysis, migration rule, digest treatment, and
cross-language conformance evidence. Adding that profile must not silently
change `base_ascii_v1` families.

## Affected canonical guarantees

- **Exact identity and atom opacity:** preserved by retaining the exact
  case-sensitive source atom as the stored name.
- **Atomic non-decomposition:** preserved only if base-family membership is a
  typed projection, never parser expansion into generated siblings or
  meta-tags.
- **Free interpretation:** strengthened by exposing an explicit atom-to-family
  map whose bag extension is deterministic.
- **Declaration monotonicity:** preserved only if family declarations and
  display metadata do not rewrite exact names or make invalid occurrences
  valid by conversion.
- **Host-generalized typed-superset behavior:** preserved for every formerly
  valid file; the revision adds formerly invalid uppercase annotations.
- **Meta-tree erasure invariance:** unchanged because orthographic form is not
  encoded as a generated meta-tree.
- **Cross-document isolation:** unchanged; a family view is a query result, not
  inherited semantic scope.
- **Interpretation neutrality and probabilistic non-invention:** preserved by
  keeping unresolved and provisional senses explicit and ignorable.
- **Source identity and provenance:** strengthened by requiring the index and
  every family answer to retain the original case-sensitive lexeme and source
  span.

## Rejected non-type alternatives

### Generated `rn-meta-uppercase-*` tags

Reject. This creates a vocabulary proportional to the number of forms, leaks a
storage convention through completion and query, turns one authored atom into
hidden structure, and either contaminates ordinary tag multisets or makes the
form inspection-only. It also makes source reconstruction depend on a backend
convention.

### Lowercase canonical storage with discarded source case

Reject. It collapses distinctions the feature exists to preserve and makes
exact queries for `Sarthak`, `sarthak`, and `SARTHAK` impossible.

### Parser expansion to `sarthak(form-title)`

Reject. It transforms one atom into a tree, moves exact form into a sort that
ordinary written/scope query intentionally ignores, and weakens atomic
non-decomposition and meta-tree-erasure reasoning.

### VS Code-only projection

Reject as the semantic authority. It would make correctness depend on one
editor and allow CLI, MCP, LSP, alternate editors, and code-host profiles to
disagree. Editor sugar may assist authoring only after the shared language and
protocol surfaces support the exact same semantics.

### Automatic semantic identity from capitalization

Reject. Capitalization can classify an exact form but cannot reliably identify
a dictionary sense or real-world referent. Treating it as conclusive would
silently misclassify sentence-initial words, homographs, and people sharing a
name.

### Automatic indexing of every prose word

Reject. It would abandon Renown's opt-in annotation model, enlarge indexes and
privacy exposure, and make clean prose acquire implicit semantic structure.

## Migration consequences

1. Every existing lowercase Renown document remains valid with unchanged exact
   semantics and compiled host output.
2. Uppercase annotations require the new grammar version. Mixed-version fleets
   must reject unsupported input explicitly.
3. Existing indexes require a versioned migration that adds base-family
   postings without rewriting occurrence names or lexemes.
4. Existing entity and proposition cards remain entity/proposition authority;
   lexeme-family cards are a new orthographic-and-sense layer and may link to
   them without replacing them.
5. Existing singleton atoms initially have virtual families only. Migration
   must not flood the repository with generated card files.
6. Existing aliases remain authored metadata. They must not be silently
   reclassified as case-family relations.
7. All cache and compatibility receipts that depend on name grammar or family
   projection require an algorithm/version discriminator.
8. A later Unicode profile is a separate migration and must not reinterpret
   ASCII-family history.

## Acceptance experiment

The human-owned contract and conformance change is acceptable only when one
clean candidate demonstrates all of the following:

1. A corpus containing `^Sarthak`, `^sarthak`, `^SARTHAK`, and `^SarThak`
   parses, strips, compiles, indexes, exports, and source-maps each spelling
   without normalization.
2. Exact queries return only the requested spelling; a family query for
   `sarthak` returns all four occurrences with their original lexemes, spans,
   order, modifiers, targets, and provenance.
3. Property checks establish base-projection totality and idempotence and show
   that projecting an occurrence bag equals the multiset of individually
   projected occurrences.
4. Uppercase siblings and meta-tags preserve bounded-lookahead parsing;
   malformed separators, modifiers, delimiters, and tree balance remain loud
   failures.
5. The same document behavior is demonstrated through Markdown, text, every
   supported code-comment/docstring profile, CLI, LSP, MCP, and VS Code.
6. The entire frozen lowercase corpus retains byte-identical compiled output,
   exact keys, query answers, and protocol behavior where the new family
   surface is not requested.
7. A second spelling causes automatic, atomic creation of one lowercase family
   card; singleton atoms create no files; concurrent creation converges on one
   valid card on both case-sensitive Linux and case-insensitive macOS storage.
8. One form with multiple senses remains unresolved by default, becomes a
   provenance-carrying provisional selection under `best-guess`, and degrades
   back to unresolved when the resolver is unavailable without blocking any
   deterministic operation.
9. An old client receives an explicit unsupported-grammar result for a
   case-aware document and never records a partial index or receipt.
10. Protected-surface, stack, source/dist parity, impacted-consumer, and clean
    Linux Fleet gates pass from the same canonical activation candidate.

## Post-ratification agent work

After the human-owned grammar, protected types, schema revisions, public
exports, contract changes, conformance assertions, and manifest ratification
are signed and present, agents may implement only the unprotected work assigned
by that ratified contract. Likely work includes family-index storage and query
execution behind the protected interfaces, virtual/lazy card services,
non-blocking resolver adapters, VS Code presentation, documentation, and
impacted-consumer integration.

Agents must not invent a parallel grammar, deep-import protected internals,
vendor canonical Renown types, make the editor authoritative, or ship a partial
case-aware surface before CLI/LSP/MCP compatibility is ratified.
