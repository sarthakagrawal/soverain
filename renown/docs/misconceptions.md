# Renown — misconceptions to state explicitly

Renown's annotation grammar looks simple enough to invite guesses about what it
does automatically. It does none of the things below automatically. Each entry
quotes the misconception (`renown-spec-1.0.md` §13.3), says why it is wrong,
and ends its demonstration with the `(claim M-n)` marker that
`conformance/renown-e2e/doc-claims.ts` executes against the shipped CLI.

## M-1. A meta-tag does not make the text sequence searchable by that name.

It is tempting to think that any tag written anywhere near a sequence — level
zero or nested three deep in a meta-tree — makes that sequence a hit when you
search for the tag's name. It does not. Level-0 tags and meta-tags are a
**sort separation**, not a query convenience: a meta-tag is reached only
through inspection, never through ordinary written or scope search. Take the
sequence `^deadpan(confidence[0.7])`: `deadpan` is a level-0 tag and
`confidence` is a meta-tag on that one `deadpan` occurrence. Searching written
for `deadpan` finds the sequence, exactly as expected. Searching written for
`confidence` — even though `confidence` is textually right there, one
character away — finds nothing at all, because a meta-tag never enters a text
sequence's written or full multiset (claim M-1).

## M-2. Inheritance does not copy a meta-tree.

A second, related guess: since a level-0 tag written on a deeply nested
sequence propagates its `(name, modifier)` pair up to every containing
sequence, maybe a meta-tag nested underneath that level-0 tag propagates too,
riding along as part of the "tag." It does not. Upward inheritance carries
exactly one pair — the level-0 occurrence's name and modifier — and nothing
beneath it. Over the same `^deadpan(confidence[0.7])` occurrence, buried two
sequences deep inside an outermost sequence: scope search for `deadpan` at the
outermost sequence matches, because `deadpan` inherits upward through
containment. Scope search for `confidence` at that same outermost sequence
matches nothing, even though reverse inspection still finds the meta-tag
exactly where it was written — the data was never lost, it was simply never
copied upward (claim M-2).

## M-3. `buyers_regret` is not shorthand for `buyer(regret)`.

Underscore-joined names read like a squashed phrase, so it is easy to assume
the parser silently decomposes `buyers_regret` into something equivalent to
the two-node tree `buyer(regret)` — a `buyer` occurrence carrying a `regret`
meta-tag. It does not, and cannot: a name is an opaque vocabulary atom, and
internal punctuation improves human legibility without creating semantic
substructure. `buyers_regret` is one basis symbol; `buyer(regret)` is a
directed edge between two distinct occurrences. Indexing one document with
`^purchase(buyers_regret[0.4])` and a second with
`^purchase(buyer(regret[0.4]))` and then searching each of the three names —
`buyers_regret`, `buyer`, `regret` — resolves each to exactly one occurrence,
always in its own document and never in the other's: no query, index, or
graph traversal treats the atom and the tree as the same claim, and no
operation converts one into the other (claim M-3).

## M-4. `vintage-1996` is not automatically equivalent to model year 1996 plus a vintage probability.

Hyphenated compact categories like `vintage-1996` look like they should
unpack into their analytical parts — a model-year value plus some vintage
probability judgment — the same way a database view might expand a
denormalized key. Renown never performs that expansion. `vintage-1996` is one
atomic category, useful for exact retrieval as a single unit; a *different*
pair of tags, `model_year1996` and `vintage[0.9]`, keeps an ordered model-year
value and a probability-like judgment independently addressable. An authored
registry mapping may relate them; the grammar itself never does. Indexing
`^car(vintage-1996)` in one document and `^car(model_year1996,vintage[0.9])`
in a second, then searching `vintage-1996`, `vintage`, and `model_year1996`
separately, resolves each to exactly one occurrence in its own document —
category and analytical pair are never merged, equated, or silently converted
into one another (claim M-4).

## M-5. A probability interval is not a probability distribution.

An interval like `confidence[0.2,0.4]` reads, informally, like "somewhere
between 0.2 and 0.4," which invites treating it as a distribution with an
implied expectation — average the endpoints, fold 0.3 into a score, move on.
Renown's grammar is a decidable fragment of the ordered reals; it does not
claim to express, and does not treat an interval as, an arbitrary probability
distribution. Calibration makes this concrete: a proposition scored against
`--dimension confidence` that carries a hedged `confidence[0.2,0.4]`
prediction alongside its scalar predictions has that interval occurrence
excluded from scoring entirely — itemized under `excluded.nonScalarPredictions`
— never given a computed mean and folded into `logLoss` or `brier` as if it
denoted one particular probability (claim M-5).

## M-6. Two confidence values are not automatically averaged or added.

When the same proposition collects two separately-written confidence
judgments — say `confidence[0.8]` from one desk and `confidence[0.6]` from a
second, reassessing — the natural guess is that renown reconciles them into
one number, an average or a running sum, before anything downstream ever sees
them. There is no such reconciliation: renown supplies no overwrite, maximum,
average, or "nearest wins" rule, and no built-in pooling happens unless a
registry explicitly declares one. Calibrating `prop_alpha-ships`, which
carries exactly those two confidence occurrences, produces two independent
scoring samples — 0.8 and 0.6, each landing in its own reliability bin — not
one sample at 0.7. The full multiset with provenance is always the primary
result; a derived reduction is opt-in and never silent (claim M-6).

## M-7. A scalar is not automatically a vector coefficient.

A numeric modifier looks like a natural weight: surely a similarity adapter
uses `^emphasis[90]` to push its sequence's vector further than
`^emphasis[10]` would. It does not, unless a caller explicitly declares a
weight interpretation and computes that itself — renown supplies no midpoint,
maximum, average, or salience/confidence blend, and a modifier does not
automatically become a vector coefficient. Two sequences with identical
prose, differing only in `^emphasis[10]` versus `^emphasis[90]`, produce the
exact same bag-channel cosine when queried through `renown similar`: the
adapter's declared "presence" weighting reads whether the tag was written at
all, never the scalar's magnitude (claim M-7).

## M-8. Renown never computes an embedding.

Because `renown similar` clearly *does* return similarity scores, it is easy
to assume the core program computes embeddings somewhere along the way —
during indexing, perhaps, or as a hidden step of the query algebra. It does
not: renown stores atoms and scale-typed modifiers, never a caller's chosen
`E(a)`. `index --json`'s envelope carries no embedding or vector field at
all; the query algebra's schema has no `embed` node any more than it has a
`similar` node, and an AST document naming one is rejected before evaluation
(exit 2, no such construct). The one place an embedding is ever computed —
`renown similar --json` — requires and stamps an explicit, named, versioned
external adapter identity on every result; that stamp is exactly what proves
the computation is delegated, never something the core program does by itself
(claim M-8).

## M-9. Opaque byte invariance is not a universal same-program theorem.

"Opaque byte invariance" sounds like it should mean the whole compiled
program is the same as the source — that nothing renown touches ever changes
a byte anywhere. The guarantee is narrower and stated precisely: every byte
*classified opaque* by the host profile's partition is identical in compiled
output, unconditionally relative to that partition, and nothing more.
Stripping a TypeScript file containing one comment carrying a real renown
tag and one string literal carrying look-alike, non-opaque-looking bytes
shows the split: the comment's prose changes (its tag is removed, because a
comment is prose, not opaque), while the string literal — genuine program
text — survives byte-for-byte, because opaque program text is exactly what
the guarantee covers (claim M-9).
