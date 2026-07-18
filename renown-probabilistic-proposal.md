# Probabilistic Renown: A Proposal for First-Class Probabilistic Modifiers

**Status:** Proposal draft v0.1 — *not part of the spec.* Companion to
`renown-spec-0.7.md`; section references (§) are to that document unless
noted. This document presents the best case for a refactor, then the
concerns that price it. It recommends a staged path, not immediate
adoption.

**Standing assumption.** Everything below assumes the language ships with
editor support — an LSP behind VS Code or equivalent — providing
autocomplete from the registry, arity and range checking as you type, and
inlay hints that name what each number means. Several trade-offs in this
proposal are only acceptable under that assumption, and they are flagged
where it is load-bearing.

---

## 1. Premise

Renown today is agnostic about what a scalar means. `^wink5` attaches the
number 5 to `wink`, and "the meaning stays per-tag; renown defines only
the value space" (§2.3 rule 2). This buys flexibility and costs
uniformity: a scalar might be an intensity (`^wink5`), a year
(`^vintage1996`), a percentage (`^confidence80`), or an arbitrary code —
and nothing in the language or the corpus distinguishes these, so no tool
can do anything with scalars *in general*.

This proposal explores the opposite commitment: **treat probabilistic and
graded reasoning as the primary use of scalars**, and refactor the value
space around it. Two moves:

**Move 1 — scalars always denote continuous features.** A scalar attached
to a tag always refers to a position on a *continuous feature* of that
tag — confidence, salience, intensity, degree — never to a categorical
identity. Categorical values that happen to be numbers (years, issue
numbers, zip codes) leave scalar space entirely and become part of the
name: where today one writes

```renown
{<a fine wine ^car(vintage1996)>}
```

and `1996` occupies the same syntactic slot as an intensity, the refactor
writes

```renown
{<a fine wine ^car(vintage-1996)>}
```

with `vintage-1996` a single categorical *name atom*. The number is part
of what the tag *is*, not a measurement of it. After the refactor,
`^vintage85` can only mean "vintage-ness to degree 85" — the grammar
itself prevents a year from being mistaken for a grade.

**Move 2 — tags take multiple scalars, each a declared dimension.** A tag
that needs more than one continuous feature carries a tuple. If `vintage`
declares dimension 1 = *confidence* (how likely is the judgment right)
and dimension 2 = *salience* (how notable is the property in context),
then

```renown
{<the old receiver ^radio(vintage90,30)>}
```

reads: this is very likely vintage (90), and that fact is not very
notable (30) — because radios skew vintage in this corpus anyway.
Confidence and salience are *different questions*, and today's
single-modifier grammar forces authors to either pick one or spend a
meta-tag (`^vintage90(salience30)`) whose shape doesn't say which number
is which any better.

The refactor's one-sentence thesis: **make the corpus a dataset.** If
every scalar is a declared position on a declared scale, then every
renown corpus is, automatically and retroactively, a labeled dataset over
which calibration, thresholding, and aggregation are well-defined
operations — instead of a pile of numbers whose meanings live in the
author's head.

## 2. What the current grammar forbids (the honest delta)

Neither example above parses under v0.6/v0.7. Being precise about why
tells us exactly what the refactor must change.

1. **`vintage-1996` is not a valid tag name.** Tag names use only
   lowercase letters with single hyphens *between letter runs* (§2.3
   rule 1) — digits are excluded precisely so that the name/modifier
   boundary is unambiguous (`^wink5` splits deterministically). The
   refactor needs a **name-atom extension**:

   ```ebnf
   tag-name ::= letters ( "-" ( letters | digits+ ) )*
   ```

   Digits may appear only in a hyphen-separated segment, never opening a
   name and never glued to letters. This preserves the old
   disambiguation exactly: `^vintage1996` is still (name `vintage`,
   scalar 1996) by the trailing-digits rule, while `^vintage-1996` is
   the atom. The two spellings are one character apart and mean
   categorically different things — a new minimal pair for the §9.2
   contrast table, and a new entry in the valid-but-wrong worry list
   (§7.2), discussed in §5.

2. **`(vintage90,30)` does not parse as intended.** Rule 4 continues a
   token after `,` only when the next character is a lowercase letter,
   so in `^radio(vintage90,30)` the `,30` ends the token — `30)` falls
   out as prose and the stray `)` unbalances the meta-tree: a compile
   error today. The refactor needs a **tuple modifier**:

   ```ebnf
   modifier ::= integer | scalar | interval | set | tuple
   tuple    ::= "(" component "," component ( "," component )* ")"
   component ::= real | interval | set | "_"
   ```

   Each tuple slot is a full modifier expression in its own right —
   `^radio(vintage[80,95],30)` queries or asserts a range in the
   confidence slot — and `_` skips a dimension (`^radio(vintage_,90)`
   asserts salience only). Note the collision this creates with the
   existing lookahead rule: today `(` after a tag name followed by a
   digit opens an *interval*; under the refactor it opens a tuple whose
   first component may be an interval. The grammar remains one-character
   deterministic (intervals become the one-component case of tuples with
   the old `[a,b]`/`(a,b)` bracket semantics preserved), but this is a
   reinterpretation of existing syntax, not a pure addition.

3. **The registry grows a declaration layer for dimensions.** Today's
   declarations type a tag's domain (integer vs real, §3.5). The
   refactor requires, per tag: an **arity**, an ordered list of
   **dimensions**, each referencing a registry-level **dimension
   definition** (name, scale type, bounds). Dimensions are declared once
   and shared across tags:

   ```
   dimension confidence : probability in [0,100]
   dimension salience   : bounded-interval in [0,100]
   dimension evidence   : log-odds in R

   tag vintage : (confidence, salience)
   tag wink    : (intensity)              # arity 1, the common case
   ```

   Undeclared tags keep v0.6 behavior — one anonymous scalar, meaning
   private to the author — preserving the coin-freely-declare-later
   gradual path and guarantee G8 (§7.3): adding a dimension declaration
   fails exactly the documents that violate it, removing one never
   breaks a compiling corpus.

4. **What does *not* change.** Sequence delimiters, nesting, inheritance,
   meta-tag separation, the query kinds, the compile-to-Markdown pass.
   The entire refactor lives in the modifier grammar and the registry.
   This is the strongest structural fact in the proposal's favor, and §3
   leans on it.

## 3. Best case

### 3.1 The guarantees survive untouched

Every named guarantee of §7.3 except the matching-mode pair is a theorem
about *spans and inheritance*, not about modifier contents: laminarity
and canonical scope answers (G1), incremental-algorithm exactness (G2),
provenance recoverability (G3), erasure invariance (G6), the streaming
bounds (G7), and the language-class result (G9) hold verbatim, because
tuples ride inside tag tokens and change nothing about delimiters or
propagation. The typed-superset guarantee is likewise untouched — the
digraphs and escape rules don't move. G8 extends cleanly (dimension
declarations are just more declarations, ordered by inclusion). Only G4
and G5 need re-derivation, and both survive in weakened-but-stated form
(§5, concern 5). A refactor that can say "eight of nine guarantees are
preserved by construction" is a refactor confined to the right layer.

### 3.2 Threshold queries become the native idiom

Field mode (§4.5) already matches by set intersection; with declared
dimensions it becomes per-slot, and the queries probabilistic work
actually needs fall out directly:

- `^vintage([80,100],_)` — everything at least 80 confident of
  vintage-ness, any salience.
- `^vintage(_,[70,100])` — everything where vintage-ness is *notable*,
  however confident.
- scope search over `^_([0,20],_)` with a registry wildcard — every span
  in scope of *any* low-confidence annotation: "show me where I was
  guessing," across the whole corpus, one query.

That last form is new power: because `confidence` is a registry-level
dimension shared across tags, queries can range over a *dimension*
rather than a tag. Today "everything low-confidence" is unaskable — the
confidence convention lives per-tag in the author's head.

### 3.3 Scale types make the arithmetic honest

Declaring a dimension's *scale type* — ordinal, interval, ratio,
probability, log-odds — licenses exactly the operations its semantics
supports and lets the compiler refuse the rest:

- An **ordinal** dimension (`rating`) admits comparisons, never
  differences: tooling may sort by it but a query asking for
  `rating4 - rating3` is rejected as meaningless.
- An **interval-scale** dimension admits differences — the property the
  README reaches for with "distributive" scalars, now a declaration with
  teeth.
- A **probability** dimension in [0,1] (or [0,100]) admits thresholding
  and calibration but *not naive subtraction as evidence*: the step
  0.80 → 0.90 and the step 0.98 → 0.99 are very different evidential
  moves, invisible to subtraction because probability is bounded.
- A **log-odds** (evidence) dimension is where differences *are*
  meaningful and independent evidence *adds*. An author who wants "10%
  more confident" to be a real operation declares the evidence scale,
  and the registry converts displays both ways.

This is the single highest-value piece of the proposal, and — note for
§6 — it requires **no grammar change at all**. Scale types are pure
registry declarations over the existing one-scalar syntax.

### 3.4 Aggregation becomes declarable instead of forbidden-by-silence

Renown rightly refuses to merge duplicate pairs: a parent inheriting
`(confidence, 80)` and `(confidence, 90)` from two descendants preserves
both, because no default pooling is universally correct (§3.2, §10
item 2 of the spec). The refactor keeps *no default* but makes pooling
**opt-in and well-defined**: a log-odds-declared dimension may declare
`pool: sum` (independent evidence adds), a probability dimension may
declare `pool: none` (the safe default, always available), an ordinal
one might declare `pool: max`. Scope search's aggregate report (§4.2)
then carries, alongside the full multiset with provenance, the declared
pooled value when one is declared. The spec's open question about
"default scalar reduction" gets its principled answer: no default ever;
declared reductions where the scale type licenses them.

### 3.5 Confidence and salience stop fighting for one slot

The `radio(vintage90,30)` example is the everyday payoff. Annotation
practice constantly needs both "how sure am I" and "how much does it
matter here," and systems with one numeric slot force a lossy choice.
Two declared dimensions make the distinction cheap enough to use
casually — and corpus-wide queries like "high-confidence, low-salience"
(things I'm sure of but wouldn't surface) or "low-confidence,
high-salience" (the dangerous quadrant: prominent claims I'm unsure of)
become one-liners. For an agent-facing corpus (the Soverain use case),
that second quadrant is precisely the review queue.

### 3.6 Categorical atoms end a real ambiguity

Move 1 is the smaller move but it closes a genuine hole: today
`^vintage1996` and `^wink5` are grammatically identical while
semantically disjoint (identity vs degree), and no tool can tell them
apart. After the split, scalar space is *semantically homogeneous* —
every number in modifier position is a measurement — which is what makes
§§3.2–3.4 sound corpus-wide rather than per-tag-by-convention. The year
becomes part of the name, where identity belongs, and autocompletes like
any other name.

## 4. A worked contrast

```renown
Today (v0.7):
{<found an old Marconi ^radio(vintage1996)>}        # is 1996 a year or a degree? convention says
{<found an old Marconi ^vintage96(salience30)>}     # which number is which? memory says

Refactored:
{<found an old Marconi ^radio(vintage-1996)>}       # identity: it is a 1996 unit
{<found an old Marconi ^radio(vintage90,30)>}       # measurement: 90 confident, 30 salient
{<found an old Marconi ^radio(vintage[80,95],_)>}   # ranged confidence, salience unstated
```

With the editor assumption active, the author typing `^radio(vintage`
sees the declared signature `(confidence: probability, salience:
bounded)` inline, autocomplete offers `-1996` from the corpus's known
atoms, and a transposed `(30,90)` that violates no declared bound is at
least *visible* as `confidence: 30, salience: 90` in the inlay — the
error is survivable because it is displayed, though not because it is
caught (see concern 1).

## 5. Concerns and considerations

Priced in descending order of severity.

1. **Positional tuples are a valid-but-wrong machine.** `(90,30)` and
   `(30,90)` both compile whenever both values are in range. This is
   exactly the "residual silent failure" class §7.2 already worries
   about — and tuples *widen* it, where most of renown's design history
   (parenthesized trees over cursor models, §8.7) went the other way.
   Mitigations, in increasing strength: declared per-dimension bounds
   (catches transpositions across differently-bounded dimensions);
   editor inlays (makes the error visible, not impossible); an optional
   named-component spelling — `^radio(vintage conf90 sal30)` or similar
   — as the self-documenting escape hatch, at the cost of a second way
   to write everything. The honest statement: this concern is *never*
   fully closed by a positional design, only managed. If the editor
   assumption fails (plain-text authorship, agents writing raw renown
   without LSP feedback), it is the proposal's weakest point.

2. **Losing numeric years costs real queries.** `vintage-1996` is a name
   atom, and names are opaque to field mode: the natural query "vintages
   from the 1990s" — today expressible as `^vintage[1990,1999]` against
   scalar years — has *no equivalent* over atoms short of name-pattern
   matching, which is a different and weaker facility. Yet years are
   ordered, differenceable (an interval scale with a conventional zero),
   and range-queried constantly. The purist reading ("years are
   identities, not measurements") destroys value the current design
   delivers. Alternatives: (a) a declared **nominal-numeric** scale type
   — years stay in scalar space, range matching allowed, arithmetic
   beyond subtraction forbidden — keeping the queries and the semantic
   hygiene at the price of complicating "scalars are always continuous
   features" into "scalars are always *scale-typed* features"; or (b)
   accept the loss and tell year-heavy corpora to keep a declared
   `year` dimension. Option (a) is recommended: it concedes that the
   refactor's true invariant is *declaredness*, not continuity.

3. **This is a breaking change, and the spec's own history warns about
   it.** §8.8 records the founding lesson: the value grammar was widened
   early precisely because it "could not be widened later without
   changing the meaning of already-written tokens." The refactor changes
   the meaning of every bare scalar in every existing corpus —
   `^vintage1996` silently shifts from "year" (author's convention) to
   "degree 1996 on an undeclared dimension" (new reading), the worst
   kind of change because nothing fails. Mitigation: a registry-driven
   migration pass (tags whose observed values look like years — 4-digit,
   tight range — get flagged for atom-or-dimension triage), plus a
   corpus version stamp so v0.6 documents are never reinterpreted
   without an explicit migration. This must be a major-version event
   with tooling, not a spec edit.

4. **Bare-scalar sugar needs a home.** `^wink5` must keep working — it
   is the ease-of-use form the whole modifier design grew from. Under
   arity: a declared tag's bare scalar fills its *first* dimension
   (declaration order is therefore semantics, another quiet coupling);
   an undeclared tag's bare scalar remains an anonymous
   one-dimensional value. Workable, but the rule "position 1 is what a
   bare scalar means" is one more thing the reader must know that the
   page doesn't show.

5. **Matching and indexing costs rise honestly.** Exact mode
   canonicalizes per-slot and stays hashable (G4's equivalence-relation
   argument survives componentwise). Field mode's per-candidate test
   stays cheap (a constant number of endpoint comparisons per slot —
   G5's decidability argument is per-dimension). But the *index*
   changes class: one interval tree per tag name becomes a
   multidimensional structure (k-d tree, R-tree, or one interval tree
   per (tag, dimension) with intersection of posting lists), and the
   v0.6 sales pitch "power gap large, complexity gap modest" degrades
   to "modest per query, real in the index layer." Partial-match
   queries with `_` slots are exactly the case multidimensional indexes
   handle worst; the posting-list design degrades most gracefully and
   should be the reference choice.

6. **Tuples overlap with meta-tags, and the boundary needs a doctrine.**
   `^vintage90(salience30)` already expresses two numbers today, and
   meta-tags are the right tool when the second value is *about the
   annotation* (my confidence in having tagged correctly) rather than
   *about the text's property*. The doctrine this proposal implies:
   dimensions are for features of the tagged content, declared and
   queryable at sequence level; meta-tags remain for features of the
   tag instance, invisible to sequence queries by G6. The line is
   genuinely subtle for confidence (is "90 confident it's vintage" about
   the radio or about my judgment? — defensibly both), and wherever an
   author could choose either, corpus queries fracture. The registry
   should let a dimension declaration *close* the question per tag
   ("confidence is dimension 1 of `vintage`; a `confidence` meta-tag on
   `vintage` is a lint warning").

7. **Editor dependence is a philosophical shift.** v0.6 is
   plain-text-first: the page shows everything (tree shape as
   parentheses, values in brackets). Positional tuples move meaning off
   the page and into the registry-plus-editor — `(90,30)` is legible
   only with the declaration in hand. The proposal's standing assumption
   makes this survivable, but it should be adopted knowingly: renown
   would no longer be fully readable over `cat`, and any agent or human
   authoring without LSP feedback works at elevated valid-but-wrong
   risk (concern 1). The named-component escape hatch is the pressure
   valve; if it exists, `cat`-legibility is recoverable at the cost of
   verbosity.

8. **Grammar deltas must respect the one-character-lookahead property.**
   The name-atom extension (digits only in hyphen-separated segments)
   and the tuple grammar (intervals as the one-component degenerate
   case) both preserve determinism, but each new form multiplies the
   §9.2 minimal-pair table: `vintage1996` / `vintage-1996` (scalar year
   vs name atom, one hyphen apart), and `(90,30)` / `[90,30]` — a valid
   tuple vs a degenerate-interval compile error, one bracket shape
   apart, where today *both* are reversed-bound errors. Every such pair
   is teaching surface and agent-misconception surface. The conformance
   corpus (§9.1) grows accordingly, and G9 (deterministic context-free,
   one pushdown) must be re-verified against the final grammar rather
   than assumed.

## 6. Recommendation: adopt in stages, prove the invariant early

The proposal's value concentrates in declarations; its risk concentrates
in grammar. Stage accordingly:

1. **Scale types now (no grammar change).** Add dimension/scale-type
   declarations for the *existing* single-scalar syntax: `confidence :
   probability`, `evidence : log-odds`, `year : nominal-numeric`
   (concern 2's resolution), with declared pooling per §3.4. This
   delivers §3.3 and §3.4 — the honest-arithmetic core — entirely inside
   G8's existing gradual-typing architecture, breaks nothing, and lets
   real corpora test whether declared scales earn their keep.
2. **Registry-level shared dimensions.** Name dimensions once, share
   across tags, enable cross-tag dimension queries (§3.2's "show me
   where I was guessing"). Still no grammar change — each tag still
   carries one scalar; the dimension it fills is declared per tag.
3. **Tuple modifiers.** Only after stages 1–2 demonstrate multi-feature
   demand in practice (authors maintaining parallel tags like
   `vintage-conf` / `vintage-sal` would be the tell). Ship with
   registry-enforced arity, `_` slots, the posting-list index design,
   and the named-component spelling from day one.
4. **Categorical name atoms last, if at all.** Move 1 is the most
   disruptive change (breaking reinterpretation, migration tooling,
   §8.8's warning) with the smallest unique benefit once
   `nominal-numeric` exists — at that point atoms buy semantic purity
   but no query power. Adopt only if stage-1 experience shows
   identity-vs-degree confusion causing real errors that scale
   declarations fail to catch.

Kept at every stage: no default pooling (declared or nothing), the
laminarity/inheritance/erasure core untouched, and the gradual guarantee
— any corpus must be able to adopt each stage one declaration at a time,
and abandon it by deleting declarations, without ever failing to
compile retroactively.
