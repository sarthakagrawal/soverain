# Probabilistic Renown: A Proposal for First-Class Probabilistic Modifiers

**Status:** Proposal draft v0.2 — *not part of the spec.* Companion to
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

That assumption is not a claim that present or future AI models will parse
every spelling equally well. Atomic, conjunctive, and nested forms create
different error surfaces for humans, conventional parsers, and language
models. Their relative parse and interpretation accuracy remains an
empirical question and must be benchmarked before any form becomes the
recommended interchange format (§5, concern 9).

---

## 1. Premise

Renown today is agnostic about what a scalar means. `^wink5` attaches the
number 5 to `wink`, and "the meaning stays per-tag; renown defines only
the value space" (§2.3 rule 2). This buys flexibility and costs
uniformity: a scalar might be an intensity (`^wink5`), a year
(`^vintage1996`), a percentage (`^confidence80`), or an arbitrary code —
and nothing in the language or the corpus distinguishes these, so no tool
can do anything with scalars *in general*.

This proposal explores a stronger commitment: **treat probabilistic and
graded reasoning as the primary use of scalars**, make every numeric use
declarable, and make lexical composition visibly different from semantic
composition. Three moves:

**Move 1 — numbers occupy declared, scale-typed dimensions; atomic
identities occupy names.** A scalar attached to a tag refers to a declared
feature of that tag — confidence, salience, intensity, degree, or a
nominal-numeric field such as model year. A continuous score and an ordered
identifier are not the same scale type, even though both use numbers.
Categorical values may instead be collapsed into a name when exact identity
and human convenience matter more than decomposition. Where today one
writes

```renown
{<a 1996 car ^car(vintage1996)>}
```

and `1996` occupies the same syntactic slot as an intensity without a
declaration saying what it is, the refactor permits two deliberately
different representations:

```renown
{<a 1996 car ^car(vintage-1996)>}
{<a 1996 car ^car(model_year1996,vintage[0.9])>}
```

In the first, `vintage-1996` is a single categorical *name atom*: short,
human-readable, and opaque. In the second, `model_year` declares a
nominal-numeric dimension containing `1996`, while `vintage` declares a
probability-valued `judgment_score` containing `0.9`. The longer form keeps
the observed fact and the graded judgment independent. After the refactor,
`^vintage85` means a grade only when the registry declares what the first
dimension of `vintage` measures; `^model_year1996` means a year because
`model_year` declares a nominal-numeric dimension. The invariant is
declaredness and scale type, not the visual fact that both values are
numbers.

**Move 2 — tags take multiple scalars, each a declared dimension.** A tag
that needs more than one declared feature carries a tuple. If `vintage`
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

**Move 3 — lexical atoms, conjunction, and qualification use different
spellings.** An underscore joins words that form one vocabulary item:
`buyers_regret` and `model_year` are atomic names. A comma joins sibling
tags. Parentheses express directed qualification: in
`^date(happy,exciting(nervous))`, `happy` and `exciting` both describe the
`date`, while `nervous` describes the `exciting` instance. Hyphenated names
remain opaque atoms for compatibility and for compact, human-oriented
categories such as `vintage-1996`; no hyphenated name is mechanically
expanded into a tree. Decomposition is a semantic assertion and therefore
requires an authorial or registry decision.

This move adds characters when a claim is decomposed, but it can make the
claim more concise in the semantic sense: fewer conventions remain
unstated, fewer follow-up explanations are required, and queries can target
the intended dimension or branch directly. The price is real — more
authoring time, a more formal grammar, more registry work, and more
opportunities to choose a valid but unintended tree.

The refactor's one-sentence thesis: **make the corpus a dataset without
forcing every author or consumer to use the same level of decomposition.**
If every scalar is a declared position on a declared scale, then every
renown corpus is, automatically and retroactively, a labeled dataset over
which calibration, thresholding, and aggregation are well-defined
operations — instead of a pile of numbers whose meanings live in the
author's head. Atomic tags remain the low-ceremony surface; compositional
tags provide the higher-resolution surface.

## 2. What the current grammar forbids (the honest delta)

Several refactored examples above do not parse under v0.6/v0.7. Being
precise about why tells us exactly what the refactor must change.

1. **Neither `vintage-1996` nor `model_year` is currently a valid name in
   the required sense.** Tag names permit hyphens only between letter runs
   and do not permit underscores (§2.3 rule 1). Digits are excluded from
   names so that the name/modifier boundary is unambiguous (`^wink5`
   splits deterministically). The refactor needs a **name-atom extension**:

   ```ebnf
   tag-name       ::= letters ( name-separator ( letters | digits+ ) )*
   name-separator ::= "-" | "_"
   ```

   Digits may appear only in a separator-delimited segment, never opening
   a name and never glued to letters. This preserves the old
   disambiguation exactly: `^vintage1996` is still (name `vintage`, scalar
   1996) by the trailing-digits rule; `^vintage-1996` is one opaque atom;
   and `^model_year1996` is (name `model_year`, scalar 1996). An underscore
   conventionally marks a multiword lexical atom such as `buyers_regret`.
   A hyphen remains legal inside legacy names and is the compact spelling
   for categorical shortcuts such as `vintage-1996`. Both remain opaque
   to the grammar; spelling alone does not authorize a parser to infer a
   tree.

   The three year spellings form a contrast set, not aliases. They must be
   added to the §9.2 minimal-pair table and the valid-but-wrong worry list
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

3. **The semantic-composition doctrine is new even where the tree syntax
   already exists.** v0.7 already has the two structural operators the
   doctrine needs: commas separate siblings and parentheses attach
   meta-tags. The proposed exponent-like shorthand is therefore not new
   syntax; it translates as follows:

   ```renown
   date^happy,exciting^nervous       => ^date(happy,exciting(nervous))
   date^(happy,exciting)^nervous     => ^date(nervous(happy,exciting))
   ```

   The right sides are the actual Renown spellings. The first says that
   the date is happy and that its excitement is nervous. The second says
   that the date's nervous aspect is happy and exciting. Because tree
   direction changes meaning, the shorthand is useful for explanation
   but should not be added to the grammar as a second notation.

4. **The registry grows a declaration layer for dimensions.** Today's
   declarations type a tag's domain (integer vs real, §3.5). The
   refactor requires, per tag: an **arity**, an ordered list of
   **dimensions**, each referencing a registry-level **dimension
   definition** (name, scale type, bounds). Dimensions are declared once
   and shared across tags:

   ```
   dimension judgment_score : probability in [0,1]
   dimension confidence : probability in [0,100]
   dimension salience   : bounded-interval in [0,100]
   dimension evidence   : log-odds in R
   dimension calendar_year : nominal-numeric

   tag model_year : (calendar_year)
   tag vintage : (judgment_score)
   # Alternative corpus profile: tag vintage : (confidence, salience)
   tag wink    : (intensity)              # arity 1, the common case
   ```

   Undeclared tags keep v0.7 behavior — one anonymous scalar, meaning
   private to the author — preserving the coin-freely-declare-later
   gradual path and guarantee G8 (§7.3): adding a dimension declaration
   fails exactly the documents that violate it, removing one never
   breaks a compiling corpus.

5. **What does *not* change.** Sequence delimiters, nesting, inheritance,
   meta-tag separation, the query kinds, the compile-to-Markdown pass.
   The semantic-composition forms already use the meta-tree. The syntactic
   delta is confined to tag names and modifiers; the semantic delta is a
   registry and authoring doctrine. This is the strongest structural fact
   in the proposal's favor, and §3 leans on it.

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

Move 1 closes a genuine hole: today
`^vintage1996` and `^wink5` are grammatically identical while
semantically disjoint (identity vs degree), and no tool can tell them
apart. After the split, numeric space is *semantically declared*: every
number in modifier position names a dimension and scale type. A year may
become part of an opaque name (`vintage-1996`) or remain numeric under a
declared nominal-numeric tag (`model_year1996`). A probability or judgment
score remains numeric under its own declared tag (`vintage[0.9]`). This is
what makes §§3.2–3.4 sound corpus-wide rather than
per-tag-by-convention.

The two representations serve different users. `vintage-1996` is concise
on the page and cheap to index by exact identity. It is a sensible choice
for human notes, small corpora, simple rule engines, and systems that do
not need to separate observation from judgment. The joint
`model_year1996,vintage[0.9]` representation costs more characters and
schema work, but supports independent range and threshold queries,
calibration, aggregation, and revision. That makes it a better fit for
computationally intensive systems and more capable AI systems — provided
benchmarks show that those systems actually preserve the distinction.

### 3.7 More verbose syntax can produce more concise claims

Character count is not semantic concision. Compare the opaque atom
`happy-exciting-nervous` with the structured tree
`date(happy,exciting(nervous))`. The latter is longer, but it settles which
qualities describe the date and which quality describes the excitement.
Likewise, `model_year1996,vintage[0.9]` is longer than `vintage-1996`, but
it separates a recorded year from a fallible vintage judgment. A consumer
can act on either component without first recovering an unwritten
convention.

This is greater concision at the level of claims and queries, purchased
with increased verbosity at the character level. The costs are increased
authoring time, grammatical formalization, registry maintenance, parser
surface, and valid-but-wrong choices among several plausible trees. The
language should therefore retain both compact and analytical profiles
rather than treating maximum decomposition as an unconditional virtue.

## 4. Worked contrasts and authoring doctrine

### 4.1 The operators carry different commitments

| Form | Role | Example | Commitment |
| --- | --- | --- | --- |
| `_` inside a name | Explicit lexical atom | `buyers_regret`, `model_year` | The joined terms name one vocabulary item; the grammar does not infer relations among them. |
| `-` inside a name | Opaque compact or legacy atom | `vintage-1996`, `poetic-rhythm` | The entire spelling is one exact category. It is not automatically a conjunction or tree. |
| `,` | Sibling conjunction | `^date(happy,exciting,nervous)` | The three qualities independently meta-tag this `date` instance. |
| `(...)` | Directed qualification | `^date(exciting(nervous))` | `exciting` describes `date`; `nervous` specifically describes `exciting`. |
| numeric modifier | Declared scalar or field | `^vintage[0.9]`, `^model_year1996` | The registry determines whether the number is a probability, intensity, nominal-numeric year, or another declared scale. |

Underscores do not decompose a concept: `buyers_regret` is as atomic to
the grammar as `vintage-1996`. Parentheses do decompose it. Consequently,
`buyer(regret)` must never be generated mechanically from `buyers_regret`,
and `happy(exciting(nervous))` must never be generated mechanically from
`happy-exciting-nervous`. The structured spelling asserts a direction that
the atom does not contain.

### 4.2 `vintage-1996` versus model year plus vintage judgment

The current grammar leaves the number's role to convention:

```renown
{<found an old Marconi ^radio(vintage1996)>}         # year or degree?
{<found an old Marconi ^vintage96(salience30)>}      # which number means what?
```

The refactor offers a compact profile and an analytical profile rather
than pretending they are identical spellings:

```renown
{<found a 1996 car ^car(vintage-1996)>}              # compact atomic category
{<found a 1996 car ^car(vintage(y-1996))>}           # year atom qualifies vintage
{<found a 1996 car ^car(model_year1996,vintage[0.9])>} # fact plus judgment
```

The original exponent-like year spelling translates this way when `1996`
is intended as a categorical atom:

```renown
car^vintage^y1996 => ^car(vintage(y-1996))
```

The left side is explanatory shorthand. Written literally as a Renown tag,
`y1996` parses as name `y` with scalar `1996`, not as one categorical name.
That numeric form can be useful if `y` declares a nominal-numeric year
dimension; the categorical spelling under the proposed name grammar is
`y-1996`.

`vintage-1996` says one thing: the content belongs to the exact opaque
category named `vintage-1996`. It does not expose a generic `vintage` node,
a `model_year` field, a range-queryable year, or a separate judgment. That
economy is useful for people writing notes, lightweight parsers, simple
computational systems, and exact-label retrieval.

`vintage(y-1996)` exposes a `vintage` node and an exact `y-1996` atom, but
its tree says that the year atom qualifies this vintage annotation. It is
structurally richer than `vintage-1996`, yet the year remains opaque and
cannot answer a numeric 1990s range query without name-pattern logic.

`model_year1996,vintage[0.9]` makes two independent claims: the declared
nominal-numeric `model_year` is 1996, and the declared `judgment_score` for
`vintage` is 0.9. This is the valid Renown realization of the schematic
idea “`model_year1996` plus `vintage({judgement_score})`” (`judgment_score`
in the sample registry spelling); braces around the English metavariable
are explanatory, not literal Renown scalar syntax.
The actual scalar uses `[0.9]` (or the bare integer form when its declared
scale permits it). The split supports year ranges, independent judgment
thresholds, calibration, correction of one claim without rewriting the
other, and more reliable downstream reasoning.

The compact form therefore makes sense for humans and simpler
computational systems. The joint form makes more sense for
computationally intensive systems and more powerful AI systems that can
use the extra fields. This is a capability-sensitive recommendation, not
an assumption that model size guarantees comprehension; §5 concern 9
requires direct evaluation.

For an alternative corpus whose registry declares `vintage` as the
two-dimensional `(confidence, salience)` tag rather than the
one-dimensional `(judgment_score)` tag, the original tuple examples apply:

```renown
{<found an old Marconi ^radio(vintage90,30)>}        # confidence 90, salience 30
{<found an old Marconi ^radio(vintage[80,95],_)>}    # confidence range, any salience
```

With the editor assumption active, the author typing `^radio(vintage`
sees the declared signature `(confidence: probability, salience:
bounded)` inline. A transposed `(30,90)` that violates no declared bound is
at least visible as `confidence: 30, salience: 90` in the inlay — the error
is survivable because it is displayed, though not because it is caught
(see concern 1).

### 4.3 Flat, conjunctive, and nested date descriptions

The following spellings are intentionally not equivalent:

| Renown | Reading |
| --- | --- |
| `^date,happy,exciting,nervous` | All four are level-0 sequence tags and participate independently in scope search and inheritance. |
| `^date(happy-exciting-nervous)` | `date` has one opaque hyphenated meta-tag; the three words have no grammatical independence. |
| `^date(happy_exciting_nervous)` | Same atomic behavior, with `_` explicitly marking a multiword vocabulary item. |
| `^date(happy,exciting,nervous)` | `date` has three independent sibling meta-tags. |
| `^date(happy,exciting(nervous))` | The date is happy; its exciting aspect is nervous. |
| `^date(exciting(happy,nervous))` | The date's exciting aspect is both happy and nervous. |
| `^date(nervous(happy,exciting))` | The date's nervous aspect is both happy and exciting. |
| `^date(happy(exciting,nervous))` | The date's happy aspect is both exciting and nervous. |

Thus the proposed explanatory forms map to the existing prefix tree as
follows:

```renown
date^happy-exciting-nervous       => ^date(happy-exciting-nervous)
date^happy_exciting_nervous       => ^date(happy_exciting_nervous)
date^happy,exciting^nervous       => ^date(happy,exciting(nervous))
date^(happy,exciting)^nervous     => ^date(nervous(happy,exciting))
```

Repeated carets in those left-hand forms are not literal v0.7 syntax. A
caret introduces a complete tag tree, and parentheses make its direction
visible. If `nervous` should instead be another level-0 sequence tag, write
`^date(happy,exciting),nervous` or use a separate `^nervous` token.

This choice also changes retrieval. Under §3.4, meta-tags do not join the
text sequence's tag set and do not inherit with their parent. A scope
search for level-0 `nervous` finds `^date,nervous`; inspection of the
`date` instance is required to find `nervous` inside
`^date(exciting(nervous))`. Structured authoring is therefore not merely a
shorter spelling for several ordinary tags.

### 4.4 Atomic buyer's regret versus a regret-qualified buyer

With the underscore extension and current bracketed-scalar syntax, the
atomic reading is:

```renown
{<I bought a car ^car(buyers_regret[0.4](wry[0.9]))>}
```

Here `buyers_regret` is one concept with value `0.4`, and `wry[0.9]`
qualifies that buyer's-regret instance. The registry decides whether
`0.4` is salience, confidence, intensity, or another declared dimension,
and likewise what `0.9` means for `wry`.

The decomposed reading is different:

```renown
{<I bought a car ^car(buyer(regret[0.4](wry[0.9])))>}
```

These are also the literal translations of the exponent-like examples:

```renown
car^buyers_regret(0.4)^wry(0.9) => ^car(buyers_regret[0.4](wry[0.9]))
car^buyer^regret(0.4)^wry(0.9)  => ^car(buyer(regret[0.4](wry[0.9])))
```

Again, the left sides are explanatory shorthand, not valid Renown.

This tree says that the `car` annotation has a `buyer` meta-tag; that
`buyer` instance has `regret[0.4]`; and the regret is `wry[0.9]`. It may
be conventionally interpreted as a car with a regretful buyer, but it does
not by itself bind the prose author to the `buyer` role. To tag the first-
person span explicitly, write:

```renown
{<I ^buyer(regret[0.4](wry[0.9]))>} bought a car.
```

Or, when the regret describes the purchase event as an atomic affect:

```renown
{<I bought a car ^purchase(buyers_regret[0.4](wry[0.9]))>}
```

The shorthand `buyers_regret(0.4)` is not a scalar spelling in v0.7:
parentheses introduce a meta-tree or an interval, and a one-number
`(0.4)` is invalid. The scalar is `[0.4]`. This syntactic distinction keeps
numeric value and semantic qualification separate.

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

2. **Atomic years deliberately lose numeric queries.** `vintage-1996` is
   a name atom, and names are opaque to field mode: the natural query
   "cars from the 1990s" has no equivalent over atoms short of
   name-pattern matching, which is a different and weaker facility. Yet
   years are ordered, differenceable (an interval scale with a
   conventional zero), and commonly range-queried. This does not make the
   compact atom wrong; it defines the limit of the compact profile. The
   analytical representation keeps the year in a declared
   **nominal-numeric** `model_year` dimension:

   ```renown
   ^car(model_year[1990,1999])
   ```

   Here range matching is allowed while unsupported arithmetic remains
   forbidden. The cost is that "scalars are always continuous features"
   becomes "numbers are always *declared, scale-typed features*." That is
   the recommended invariant. An implementation may support only exact
   atoms, only declared fields, or both, but it must not silently claim
   that `vintage-1996` and `model_year1996,vintage[0.9]` are equivalent.

3. **This can be a breaking change, and the spec's own history warns about
   it.** §8.8 records the founding lesson: the value grammar was widened
   early precisely because it "could not be widened later without
   changing the meaning of already-written tokens." If declaredness is
   imposed retroactively, `^vintage1996` may silently shift from "year"
   (the author's convention) to "degree 1996" or fail a new declaration,
   the worst class of migration because the old page does not reveal the
   intended reading. The underscore extension is additive; changing the
   interpretation of old scalars is not. Mitigation: a registry-driven
   migration pass (tags whose observed values look like years — four
   digits in a tight range — get flagged for `vintage-1996` versus
   `model_year1996` triage), plus a corpus version stamp so v0.7 documents
   are never reinterpreted without an explicit migration. Mandatory
   declarations must be a major-version event with tooling, not a spec
   edit. The gradual profile may continue to accept undeclared one-
   dimensional scalars with their v0.7 semantics.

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
   verbosity. Decomposed trees add a second cost: even when every
   character is visible, the author must spend time deciding whether
   qualities are atoms, siblings, or directed qualifiers. That additional
   grammatical formalization buys precision only when authors and tools
   apply it consistently.

8. **Grammar deltas must respect the one-character-lookahead property.**
   The name-atom extension (digits only in separator-delimited segments;
   underscores only inside names) and the tuple grammar (intervals as the
   one-component degenerate case) preserve a deterministic boundary, but
   each new form multiplies the §9.2 contrast table:
   `vintage1996` / `vintage-1996` / `model_year1996`,
   `buyers_regret` / `buyer(regret)`, and `(90,30)` / `[90,30]`. Every
   such set is teaching surface and agent-misconception surface. The
   conformance corpus (§9.1) grows accordingly, and G9 (deterministic
   context-free, one pushdown) must be re-verified against the final
   grammar rather than assumed. The `_` placeholder inside a tuple and an
   underscore inside a tag name occur in distinct grammatical positions,
   but the lexer and error messages must demonstrate that distinction.

9. **AI parsing ability is unproven and must be benchmarked.** It is
   plausible that more capable models benefit from explicit fields and
   trees, but it is also plausible that shorter atoms reduce syntax errors
   or that models confidently flatten distinctions the grammar preserves.
   Model capability, parameter count, or editor access is not evidence.
   Before selecting a default interchange profile, benchmark at least:

   - exact parsing and round-trip generation of each valid form;
   - semantic paraphrase of atoms, sibling lists, and directed trees;
   - discrimination of non-equivalent contrast sets, especially
     `vintage-1996` versus `model_year1996,vintage[0.9]`,
     `buyers_regret` versus `buyer(regret)`, and every date tree in §4.3;
   - query generation and answer accuracy for exact names, year ranges,
     judgment thresholds, scope search, and meta-tree inspection;
   - rejection or repair of `[0.4]` / `(0.4)`, tuple / interval, missing
     parenthesis, and wrong-depth errors; and
   - accuracy, valid-but-wrong rate, latency, and token cost with no grammar
     context, with the grammar supplied, and with registry/LSP tooling.

   Results should be versioned by model and parser, include conventional
   deterministic parsers and human authors as baselines, and use held-out
   examples rather than only the examples printed in this proposal. A
   benchmark may justify different defaults for human interchange,
   lightweight automation, and AI-mediated analytical corpora; it should
   not erase their semantic differences.

## 6. Recommendation: adopt in stages, prove the invariant early

The proposal's computational value concentrates in declarations; its
human value concentrates in allowing the least formal representation that
still answers the intended questions. Its risk concentrates in grammar,
migration, and inconsistent structural choices. Stage accordingly:

1. **Scale types now (no grammar change).** Add dimension/scale-type
   declarations for the *existing* single-scalar syntax: `confidence :
   probability`, `judgment_score : probability`, `evidence : log-odds`,
   and `model-year : nominal-numeric`
   (concern 2's resolution), with declared pooling per §3.4. This
   delivers §3.3 and §3.4 — the honest-arithmetic core — entirely inside
   G8's existing gradual-typing architecture, breaks nothing, and lets
   real corpora test whether declared scales earn their keep.
2. **Publish the composition doctrine and benchmark corpus.** Treat `_`
   for lexical atoms, `,` for siblings, and `(...)` for directed
   qualification as the candidate doctrine. Add every contrast in §4 to
   the conformance corpus, including invalid scalar-parenthesis variants.
   Run the human, deterministic-parser, and AI evaluations in concern 9
   before selecting a default interchange profile. Most tree cases already
   parse under v0.7, so semantic consistency can be tested before the name
   grammar changes.
3. **Add underscore lexical atoms.** Extend names so `buyers_regret` and
   `model_year` are explicit indivisible vocabulary items. This is an
   additive syntax change. Supply a linter and migration assistant that
   can suggest `old-name` → `old_name`, but never auto-convert an atom to
   `old(name)`; only the latter changes semantic structure.
4. **Registry-level shared dimensions.** Name dimensions once, share
   across tags, enable cross-tag dimension queries (§3.2's "show me
   where I was guessing"). Still no grammar change — each tag still
   carries one scalar; the dimension it fills is declared per tag.
5. **Tuple modifiers.** Only after the earlier stages demonstrate
   multi-feature demand in practice (authors maintaining parallel tags like
   `vintage-conf` / `vintage-sal` would be the tell). Ship with
   registry-enforced arity, `_` slots, the posting-list index design,
   and the named-component spelling from day one.
6. **Digit-bearing categorical atoms last, as the compact profile.** Add
   `vintage-1996` only with versioned migration tooling and exact-name
   query behavior. Once `model_year` exists, the atom buys lower ceremony,
   human readability, and support for simpler consumers, but not the
   analytical query power of the decomposed form. Adopt it when those
   usability benefits outweigh the new minimal-pair risk. Never infer or
   declare automatic equivalence between the compact and analytical forms;
   a registry may record an authored mapping with explicit information-loss
   direction.

Kept at every stage: no default pooling (declared or nothing), the
laminarity/inheritance/erasure core untouched, and the gradual guarantee
— any corpus must be able to adopt each stage one declaration at a time,
and abandon it by deleting declarations, without ever failing to
compile retroactively. Also kept: a compact profile for humans and simpler
systems, an analytical profile for computationally intensive and
AI-mediated systems, and benchmark evidence rather than assumed AI
competence as the criterion for choosing between them.
