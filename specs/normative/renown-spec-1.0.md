<!-- FROZEN NORMATIVE COPY — renown-spec-1.0 -->

> **FROZEN NORMATIVE COPY — `renown-spec-1.0` (v1 implementation contract)**
> Source: `renown/renown-spec-0.9.md` at tag `spec-baseline-1.0` · Frozen: 2026-07-27 · ADR-0004
> Conflict resolutions: `specs/normative/CONFLICTS.md` · Decision record: find-tradeoffs `renown-1.0-freeze`
> The source file remains historical; **this copy is the contract**. This path is
> ADR-guarded: changes require an accepted `[ADR-NNNN]` reference (and, from dogfood
> gate D3, a Written unlock commit).
>
> **Amendments applied to the source (normative deltas):**
> 1. Status: this draft is promoted from "working draft v0.9" to the v1 contract; its
>    grammar (identifier names admit `_` separators and digit segments) WINS over
>    `renown-types.md` §3 where they conflict (CONFLICTS.md #1).
> 2. Numeric modifier storage is **canonical decimal strings** (sign + integer + fraction
>    digits, normalized: `-0` → `0`, trailing-zero trim); host floats are candidate-index
>    mirrors only, always exact-rechecked (CONFLICTS.md #2; resolves open question 6).
> 3. Mathematical-review defect adjudications (renown-mathematical-review.md §5):
>    D1 lexical code-fence detection retained; the CommonMark divergence (indented code
>    blocks, container-prefixed fences) is **published and fixtured**, not silently fixed.
>    D2 a sequence spanning a code-region boundary is **rejected with a diagnostic**.
>    D3 exact-mode canonicalization stays **registry-blind** (documented intensionality);
>    overlap/dimension modes are registry-aware.
>    D4 the `(0)` case is split into distinct syntax vs semantic error codes (RN-class).
>    D5 `-0` canonicalizes to `0` before identity.
>    D6 the lexer is **modal**; the modes are documented in the implementation.
>    D7 the O(n·d) bound is an implementation strategy, not a normative bound.

---

# Renown: A Typed Superset of Natural Language in Text Files

**Status:** Draft v0.9

**Purpose:** Define renown, a declarative annotation language over the prose
regions of text files. Renown adds inline, span-scoped, nestable semantic
annotations — sequences carrying trees of tags — while preserving the host
file outside those regions. Its numeric modifiers may be narrowed by declared
domains and scale types, including probability and log-odds. Its tag names are
opaque concept atoms that a caller may interpret as symbols, rules, database
keys, or embedding basis elements. Renown itself performs none of those
interpretations.

**Changes in v0.9.** This revision consolidates the v0.7 core and the v0.8
host-profile proposal, adopts the scale-declaration core of the probabilistic
proposal, and gives the vector–scalar reframing its correct denotational home.
Markdown, plain text, TypeScript/JavaScript comments, and Python comments and
docstrings are host profiles over one unchanged sequence calculus. Name atoms
gain `_` and separator-delimited numeric segments; declarations gain scale
types and explicit aggregation policies; the old “field mode” is renamed
**overlap mode** because no mathematical field is present. Positional modifier
tuples are deliberately not adopted: one occurrence still has at most one
modifier, and multiple qualities remain visibly named tags or meta-tags.

This is also an invariant-accuracy revision. The specification now separates
four claims that earlier drafts occasionally blurred:

1. bytes classified as opaque are unchanged;
2. a source program is behaviorally unchanged only when changing its prose is
   behaviorally irrelevant to that host and toolchain;
3. a tag name is a basis *symbol*, not already a vector; and
4. a probability-valued annotation is stored evidence, not a guarantee of
   truth, calibration, or independence.

---

## 1. Overview

Renown adds one construct to the prose of a text file: the **tagged sequence**.
A sequence is a span wrapped between `{<` and `>}`. Inside a sequence, a word
beginning with `^` is a **tag token** — a tree of tags attached to the sequence
and, at deeper levels, to the tags themselves. Everything that the selected
host profile does not classify as renown prose is exempt or opaque (§2).

```renown
I went {<to the store ^wink5 today>}
```

Design commitments:

- **Typed superset.** A host profile identifies where renown is live. Clean
  prose passes through identically; committed renown syntax compiles or fails
  with a location. There is no silent repair (§2.3, G10).
- **Host-parametric, one core.** Markdown prose, plain text, source comments,
  and docstrings feed the same sequence parser. Host profiles find prose;
  renown gives that prose structure (§2).
- **Opt-in annotation.** Untagged prose is just prose. Only annotated spans pay
  a syntax cost.
- **Span scope.** A tag applies to exactly the wrapped text, not “the preceding
  sentence” or “this line.”
- **Laminar structure.** Sequences may nest or be disjoint but never partially
  overlap. This is the hypothesis that makes scope-query answers canonical
  (§10.2, G1).
- **Tags are first-class.** A tag occurrence is itself a sequence in tag space
  and can carry tags of its own, recursively (§4.4).
- **Names are atoms.** `buyers_regret`, `vintage-1996`, and
  `buyer(regret)` denote different structures. No parser, linter, embedding
  adapter, or migration tool may mechanically decompose an atomic name (§4.5).
- **Scalars narrow, never widen.** Numeric syntax admits finite real values.
  Registry declarations may narrow that domain and license scale-appropriate
  operations; they never insert vectors, strings, complex numbers, implicit
  units, or undeclared conversions into the modifier position (§5).
- **No implicit pooling.** Duplicate values remain a provenance-bearing
  multiset. An optional declared reduction may accompany it but never replace
  it (§5.5).
- **Free construction, caller-supplied interpretation.** Renown stores symbols
  and structure. A word-vector map is one interpretation homomorphism among
  many; a rule engine or a human reading is another. Renown chooses and
  evaluates none (§8).
- **Compilable.** Removing renown syntax from every prose region produces a
  valid host-shaped text file, subject to the selected profile's stated
  render contract (§7).

## 2. Host profiles

### 2.1 The three region kinds

A host profile classifies every byte into exactly one of three kinds:

- **prose** — parsed by renown. Sequence delimiters, tag tokens, and renown
  escapes are live here and only here.
- **exempt** — in the prose stream but annotation-inert. Its text belongs to a
  sequence spanning it, but `{<`, `>}`, `^`, and renown escapes are literal.
  Markdown code spans and fenced code blocks are the standard example.
- **opaque** — outside the prose stream. Opaque bytes never open, close, or tag
  a sequence, never contribute to sequence text, and are byte-identical in
  compiled output.

Exempt and opaque are deliberately different. Exempt content is semantic text
whose spelling is protected. Opaque content is not renown content at all.

### 2.2 Profile interface and rules

**H1 — Total deterministic partition.** A profile defines a deterministic
function from a file to an ordered, exhaustive, non-overlapping list of prose,
exempt, and opaque regions. Each prose region has `content`, which removes host
decoration, and `render`, which restores it. For clean prose,
`render(content(region))` must reproduce the region byte-for-byte.

**H2 — Host first, renown second.** Partitioning depends only on host syntax.
A `{<` cannot create or move a host-region boundary. The profile runs before
the renown parser.

**H3 — Prose blocks.** A **prose block** is a maximal run of prose separated
only by whitespace and host decoration, with no intervening opaque token.
Line structure is preserved inside a block. Consecutive blocks are joined in
the semantic prose stream by one blank line, so words on opposite sides of a
function body never concatenate silently.

**H4 — One core.** The grammar (§3), semantics (§4), declarations (§5), query
model (§6), and interpretation layer (§8) operate on the prose stream. They do
not branch on the host language.

**H5 — Exempt scan inside prose.** Markdown code spans and fences are detected
inside prose content in every profile. Their contents are exempt, not opaque.
The scan resets at the end of a prose block; an unclosed fence cannot leak
through opaque source into a later comment.

**H6 — Opaque invariance.** Opaque bytes are not rewritten under any compile
mode. This is a byte guarantee, not by itself a behavioral-equivalence theorem:
docstrings, pragmas, comments consumed by preprocessors, source-map comments,
and documentation tests may be observable to other tools (§11.2).

**H7 — Spanning.** A sequence may cross Markdown blocks, exempt regions, and
prose-block boundaries. Its text contains prose and exempt text; opaque text is
excluded. A block boundary contributes H3's blank line. A sequence crossing a
prose-block boundary is legal but emits lint `RNL01`, because code motion can
separate its delimiters.

**H8 — Host-shaped compile.** Compiled output is assembled region by region:
opaque and exempt bytes are unchanged; prose becomes
`render(strip(content))`. In non-Markdown source profiles, stripping never
adds, removes, or merges physical lines. A line emptied by stripping remains
as an empty decorated line.

**H9 — Failure, never guessing.** If a profile cannot partition the host file
— for example, because a string, template, or block comment is unterminated —
the compile fails with an `RN1xx` error and source location. A profile must
classify an uncertain span as opaque or fail; it may not guess that possible
program text is prose.

**H10 — Dispatch.** The filename extension selects a profile. `.rn` alone uses
the Markdown profile. Compound names such as `.ts.rn` and `.py.rn` select the
source profile named by the penultimate extension and compile by removing the
final `.rn`. `.txt` uses plain text. A shebang may select a profile for an
extensionless file; otherwise `--profile <name>` is required during directory
traversal.

**H11 — Conformance artifacts.** A profile enters the normative dispatch table
only with: a total partition specification; a declared lexer/parser machine;
golden region tests; a published divergence set from the host's reference
lexer; and a proof or test argument describing the direction of every
divergence. A source profile that claims program-text opacity must be
conservative: uncertainty may hide prose as opaque or fail loudly, but may not
expose possible program text as prose. Markdown's known exempt-to-prose gaps
are permitted only because they are published and excluded from G10's clean
input hypothesis; they do not receive a source-program safety claim.

### 2.3 Normative profiles

#### Markdown (`.md`, `.markdown`, `.rn`)

- The whole file is one prose region; `content` and `render` are identity.
- Markdown code spans and plain fences are exempt under H5.
- Indented code blocks and container-prefixed fences remain outside the
  minimal lexical exemption scan. A digraph there fails loudly unless escaped.
  This is the profile's published divergence set, not an exception hidden in
  the headline guarantee.
- There are no opaque regions.

#### Plain text (`.txt`)

- The whole file is one prose region; `content` and `render` are identity.
- H5 still exempts backtick spans and fences, allowing examples to be quoted
  without activating them.
- There are no opaque regions.

#### TypeScript / JavaScript

Extensions: `.ts`, `.tsx`, `.js`, `.jsx`, `.mts`, `.cts`, `.mjs`, `.cjs`, and
their compound `.rn` forms.

- Line comments and block comments are prose. JSDoc gutter decoration is
  removed by `content` and restored exactly by `render`.
- Strings, template-literal text, regular expressions, and program tokens are
  opaque. Comments inside `${...}` interpolation code are prose.
- The profile must use a host-conforming tokenizer or a conservative scanner;
  the regex-versus-division ambiguity may cause an opaque classification or an
  error, never a guess that turns a regex or string into prose.
- Consecutive line comments separated only by whitespace form one block. Each
  block comment forms one block.

#### Python (`.py`, `.pyi`, and compound `.rn` forms)

- `#` comments found by a string-aware tokenizer are prose.
- Module, class, and function docstrings recognized as first statements of
  their suites are prose. A conforming implementation should use the Python
  AST or an equivalent statement-aware classification; a lexical approximation
  must publish its false-negative-only divergence set.
- All other string literals and all code are opaque. The shebang and encoding
  declaration lines are opaque.
- `content` strips `#` plus one optional following space from comments. It
  strips docstring quotes and the declared indentation; `render` restores both.
- Changing a docstring can change `__doc__`, doctests, reflection, or build
  output. H6 still holds for Python code bytes, but v0.9 makes no blanket
  “same program” claim for this profile.

## 3. Syntax

### 3.1 Tokens

| Token | Form | Meaning |
|---|---|---|
| Sequence open | `{<` | Begins a sequence |
| Sequence close | `>}` | Ends the innermost open sequence |
| Tag token | `^name`, `^name5`, `^name[-1,1]`, `^name{4,5}`, `^a,b`, `^a(b,c(d))` | Attaches one or more tag trees |
| Escape | `\{<` `\>}` `\^` | Literal `{<`, `>}`, `^` in prose |

### 3.2 Grammar (EBNF)

```ebnf
document     ::= element* ;
element      ::= text | sequence | escape ;
sequence     ::= "{<" seq-item* ">}" ;
seq-item     ::= text | tag-token | sequence | escape ;
tag-token    ::= "^" tag-list ;
tag-list     ::= tag-node ( "," tag-node )* ;
tag-node     ::= tag-name modifier? meta-tree? ;
meta-tree    ::= "(" tag-list ")" ;

tag-name     ::= letters name-part* ;
name-part    ::= name-separator ( letters | digits ) ;
name-separator ::= "-" | "_" ;
letters      ::= ( "a" … "z" )+ ;

modifier     ::= integer | scalar | interval | set ;
integer      ::= "0" | nonzero digit* ;
scalar       ::= "[" real "]" ;
interval     ::= ( "[" | "(" ) real "," real ( "]" | ")" ) ;
set          ::= "{" real ( "," real )* "}" ;
real         ::= "-"? integer ( "." digit+ )? ;
nonzero      ::= "1" … "9" ;
digits       ::= digit+ ;
digit        ::= "0" … "9" ;

escape       ::= "\{<" | "\>}" | "\^" ;
text         ::= any run containing no active sequence delimiter,
                 escape, or word-initial tag token ;
```

A parenthesized group after a name holds that occurrence's meta-tags. One
character of lookahead distinguishes a meta-tree from an exclusive interval:
`(` followed by a lowercase letter opens a tree; `(` followed by a digit or
`-` opens an interval. Modifier brackets and braces are scanned in
modifier mode, so their commas never become sibling separators.

Name lexing is maximal. A separator-delimited digit run belongs to the name:
`^vintage-1996` is one atom. Digits glued directly to a final letter run are a
bare modifier: `^model_year1996` is atom `model_year` with scalar `1996`.
A digit-ending atom therefore uses brackets for a modifier:
`^vintage-1996[0.9]`.

### 3.3 Rules

1. **Name atoms.** Names begin with lowercase ASCII letters. Later segments
   begin with `-` or `_` and contain either lowercase letters or digits.
   `poetic-rhythm`, `buyers_regret`, and `vintage-1996` are valid;
   `Poetic`, `_regret`, `dead--pan`, `name_`, and `naïve` are not. Hyphens and
   underscores are both internal atom syntax, never implicit operators.
2. **One modifier per occurrence.** A tag occurrence has zero or one numeric
   modifier. v0.9 has no positional tuple. Multiple qualities are written as
   named siblings or meta-tags (§5.4), never as unlabeled positions.
3. **Modifier forms.** Every numeric literal is a finite decimal. A modifier
   denotes a nonempty subset of the mathematical reals: a singleton, one real
   interval whose endpoints are finite decimals, or an explicitly finite set:

   - a bare unsigned integer, `^wink5`, sugar for `^wink[5]`;
   - a bracketed scalar, `^wink[-1.5]`;
   - a real interval with independently open or closed ends,
     `^confidence[0,1]`, `^score(0,1]`;
   - a finite explicit set, `^vintage{1996,1998}`.

   Reversed and empty intervals fail: `[1,0]`, `(1,1)`. `[1,1]` is the scalar
   `[1]`. Sets are sorted and deduplicated; `{2,1,1}` canonicalizes to `{1,2}`;
   `{}` fails. There is no integer-range shorthand. Every parsed number must
   be finite; `NaN`, infinities, complex values, exponent spellings, and
   vectors are outside the grammar. Negative zero canonicalizes to zero.
4. **Token boundary.** A tag token begins only at the start of a prose block,
   after whitespace, or after a sequence open. It ends before whitespace, a
   sequence close, or punctuation that cannot continue the tag grammar.
   `foo^bar` is prose; `{<hello ^wry, friends>}` contains tag `wry` and keeps
   the comma as prose because the following space cannot continue a sibling.
5. **Modal tokenization.** The lexer has explicit tree and modifier modes.
   Inside modifier delimiters, commas and brackets belong to the modifier.
   At tree level, a comma continues only when immediately followed by a valid
   name start. There is no context-free “comma means one thing everywhere”
   rule.
6. **Tag trees.** Parentheses hold the meta-tags of the occurrence they follow;
   commas separate siblings at the current depth; a closing parenthesis
   returns one level. For example:

   - `^wink(happy4(flirtatious3),curious5)` gives `wink` two children,
     `happy4` and `curious5`; `happy4` has child `flirtatious3`.
   - `^wink(happy4(flirtatious3,curious5))` gives `happy4` both children.
   - `^wink(happy4),grateful` puts `grateful` at level 0 beside `wink`.
7. **Placement.** A tag token may appear anywhere inside its sequence and is
   removed from rendered prose. Placement does not change semantics.
8. **Nesting.** Sequences nest arbitrarily; `>}` closes the innermost open
   sequence. Partial overlap is impossible and forbidden.
9. **Outside sequences.** A `^`-word outside a sequence is literal prose.
   Delimiter strictness still applies.
10. **Exempt and opaque regions.** Active renown tokens do not exist in exempt
    or opaque regions. Exempt text may belong to a spanning sequence; opaque
    text never does.
11. **Strict delimiters, permissive prose, strict annotations.** An active
    `{<` must eventually close; an active `>}` must close an open sequence.
    Inside a sequence, every word-initial `^` must parse as a complete tag
    token or be escaped. Everything else is prose data. Renown never repairs a
    malformed annotation into a different valid one.
12. **Above host layout.** The sequence stack operates over the semantic prose
    stream, above Markdown blocks and source-comment lines. Host mapping is
    already fixed by §2 and cannot be changed by a sequence delimiter.

### 3.4 Worked examples

```renown
I went {<to the store ^wink5(kind,friendly(platonic9)) today>}
```

- sequence text: `to the store today`
- level-0 tag: `(wink, 5)`
- tag tree:

  ```text
  wink5 ─┬─ kind
         └─ friendly ── platonic9
  ```

- compiled prose: `I went to the store today`

With atomic and structured concepts:

```renown
{<I bought a car ^purchase(buyers_regret[0.4](wry[0.9]))>}
{<I bought a car ^purchase(buyer(regret[0.4](wry[0.9])))>}
```

The first contains the atom `buyers_regret`. The second contains the path
`buyer → regret → wry`. No renown operation equates or converts them.

With a compact category and an analytical description:

```renown
{<a 1996 car ^car(vintage-1996)>}
{<a 1996 car ^car(model_year1996,vintage[0.9])>}
```

The first supports exact retrieval of one atomic category. The second keeps an
ordered model-year value and a probability-like vintage judgment independent.
An authored registry mapping may relate them; the grammar never does.

## 4. Semantics

### 4.1 Sequences and occurrences

A text sequence denotes a contiguous interval of the semantic prose stream.
Its **text** is the concatenation of non-tag prose and nested-sequence text,
including exempt content and excluding opaque content. Whitespace created by
removing tag tokens is repaired without changing author-significant line
structure; H3 supplies one blank line across prose blocks.

Every tag spelling creates a distinct **tag occurrence**, even when two
occurrences have the same name and modifier. An occurrence has:

1. one target — a text sequence or another tag occurrence;
2. one atomic name;
3. zero or one modifier; and
4. an ordered list of direct meta-tag occurrences.

Occurrence identity, target identity, order, and source span are semantic.
Repeated identical tags are not deduplicated.

### 4.2 Written and full tag multisets

Let `w(v)` be the multiset of level-0 `(name, modifier?)` pairs written
directly on text sequence `v`. Let `u ⪯ v` mean that `u` is contained in `v`.
The full tag multiset is

```text
full(v) = ⨄ { w(u) | u ⪯ v }
```

where `⨄` is multiset sum. “Tag set” in informal prose always means this
multiset unless explicitly stated otherwise. Counts and contributing
occurrences are preserved.

### 4.3 Upward inheritance

**A level-0 tag written on a nested text sequence also tags every containing
text sequence.** Only its `(name, modifier)` pair propagates.

```renown
{<They have won ^punchline {<I have retreated ^deadpan>} forever>}
```

- inner full multiset: `{deadpan}`
- outer full multiset: `{punchline, deadpan}`

The occurrences remain distinct and their provenance remains recoverable. If
a parent writes `^wink2` and a child writes `^wink5`, the parent has both.
There is no overwrite, maximum, average, or “nearest wins” rule.

### 4.4 Meta-tags: a separate sort

A tag occurrence is a one-word sequence in **tag space** and may carry tags
recursively:

```renown
{<They have won ^punchline2(dry,earned)>}
```

Here `punchline2` modifies the text. `dry` and `earned` modify that particular
`punchline2` occurrence.

Normative rules:

1. Meta-tags may nest to any finite depth.
2. They are per occurrence, never per name.
3. They never enter a text sequence's written or full multiset.
4. They never inherit with their parent occurrence.
5. They are reached through inspection, not ordinary text-scope search.

This is sort separation, not a query convention. Erasing every meta-tree from
a document cannot change written- or scope-search answers (§10.2, G6).

### 4.5 Atomic names

A name is an opaque vocabulary atom. Internal punctuation improves human
legibility but creates no semantic substructure:

```text
buyers_regret       one atom
vintage-1996        one atom
buyer(regret)       two occurrences joined by a directed edge
buyer,regret        two sibling occurrences
```

This rule serves both symbolic and vector interpretations. Multiword meaning
need not be compositionally recoverable from word pieces, and a directed tree
contains a claim an atom does not. Therefore decomposition requires an
authored decision or an explicit registry relation. It is never a tokenizer
optimization.

### 4.6 The registry

The registry is a generated per-corpus symbol table with an authored
declaration layer:

- The generated half records every name, occurrence, modifier, meta-tag use,
  source site, and host profile.
- Editors query it for completion, near-miss linting, hover, rename, and
  go-to-occurrences.
- Unknown well-formed names are new symbols, not compile errors.
- Authored declarations may constrain a tag's modifier kind, numeric domain,
  scale type, requiredness, and permitted aggregation (§5).
- Declarations gate. A violating occurrence fails to compile.
- Registry aliases or conceptual mappings are metadata for caller tools. They
  do not change the AST, exact identity, inheritance, or compile result.

A corpus may have user and repository registry layers, but their merge must be
conjunctive: the effective declaration is at least as restrictive as each
applicable layer. A declaration may narrow acceptance; it may not silently
rewrite a name or numeric value. Incompatible scale types or encodings make the
declaration environment invalid; an implementation may not choose one by
precedence and continue.

## 5. Declared dimensions and probabilistic qualities

### 5.1 One visible modifier, one declared dimension

An occurrence's modifier occupies one numeric position. A tag declaration may
name that position by referencing a **dimension declaration**:

```text
dimension vintage-judgment {
  scale: probability
  domain: [0,1]
  encoding: unit
  pool: none
}

dimension model-year {
  scale: ordered-identifier
  domain: integers
  pool: none
}

tag vintage    { modifier: vintage-judgment }
tag model_year { modifier: model-year, required: true }
```

A representative probabilistic registry keeps the commonly conflated
qualities separate:

```text
dimension judgment-score { scale: probability, domain: [0,1], encoding: unit, pool: none }
dimension confidence     { scale: probability, domain: [0,100], encoding: percent, pool: none }
dimension salience       { scale: ordinal, domain: integers [0,100], pool: none }
dimension evidence       { scale: log-odds, domain: reals, pool: none }
dimension intensity      { scale: ratio, domain: reals >= 0, pool: none }
```

These names are not built-ins; the separation is. A corpus may choose other
names, bounds, and scales, but it must not claim that one dimension means two
incompatible things.

The concrete registry file format is tooling-defined in v0.9; the fields and
their semantics are normative. An undeclared tag retains v0.7 behavior: one
optional anonymous real-valued modifier and no licensed arithmetic.

Adding a declaration does not rescale old values. If `^confidence90` is later
declared as unit probability in `[0,1]`, it fails; it is never silently read as
`0.90`. A percent encoding must be declared explicitly with domain `[0,100]`.

### 5.2 Scale types

Scale type says which operations preserve meaning. Domain says which values
are admitted. Bounds alone do not determine scale type. v0.9 adds no arithmetic
expression syntax; the licenses below constrain queries, declared reductions,
and operations exposed by conforming tools.

| Scale | Operations licensed without another model | Operations not licensed by the scale alone |
|---|---|---|
| `nominal-numeric` | equality, finite-set membership | ordering, subtraction, ratios |
| `ordered-identifier` | equality, ordering, thresholds, ranges | subtraction, ratios |
| `ordinal` | equality, ordering, thresholds | differences, ratios, averaging |
| `interval` | ordering and differences | meaningful ratios; default pooling |
| `ratio` | ordering, differences, ratios | default pooling |
| `probability` | ordering, thresholds, calibration tests; explicit odds/log-odds conversion | naive addition; treating subtraction as evidence; default pooling |
| `log-odds` | ordering and differences; addition under a separately declared evidence model | assuming independence or a common hypothesis; default pooling |

`bounded-interval` is an interval scale plus declared bounds, not a separate
algebra. A salience score may instead be ordinal; the author must choose what
their numbers support. A model year should use `ordered-identifier` if range
queries are intended, and `nominal-numeric` if it is only an exact code.

A probability dimension uses either unit encoding with a domain contained in
`[0,1]` or percent encoding with a domain contained in `[0,100]`. Any other
bounded score is not a probability merely because its endpoints look similar.

Declarations also state whether values must be integers or may be real. An
interval on an integer dimension denotes the admitted integers it contains.
A nominal dimension rejects interval syntax once declared, because an
unordered code has no interval semantics.

### 5.3 Probability is a quality, not a truth oracle

A probability declaration supplies a bounded scale and a question. The
registry documentation must identify what event or judgment the value is
about. Renown guarantees only that the stored value is in the declared domain
and that unsupported core operations are rejected.

It does **not** guarantee:

- that a claim is true;
- that repeated `0.8` annotations are calibrated;
- that two assessments concern the same proposition;
- that evidence sources are independent;
- that confidence, salience, likelihood, frequency, and importance are
  interchangeable; or
- that an interval such as `[0.7,0.9]` is a probability distribution.

On a probability dimension, `[0.7,0.9]` is an imprecise set of admitted
probability values. It assigns no density or mass inside that interval.

Raw probability differences are not additive evidence. If an application
needs evidence that adds, it declares a log-odds dimension and an evidence
model. Even then, addition is licensed only for occurrences the application
has established concern the same hypothesis under the declared independence
assumptions. Renown can validate the declaration; it cannot prove the world
satisfies it.

Posterior log-odds values are not blindly summed. Under the usual evidence
model, conditionally independent **log-likelihood-ratio contributions** add to
one prior log-odds value. Probability-to-log-odds conversion is finite only on
the open interval `(0,1)`; values 0 and 1 map to extended infinities, which are
outside renown's modifier grammar and must remain an external display or limit.

### 5.4 Multiple qualities remain named

v0.9 rejects positional tuples because position hides meaning and admits
valid-but-wrong transpositions. Distinct qualities use distinct names, with
structure making their target visible:

```renown
{<an old receiver ^vintage[0.9],salience30>}
```

Both are properties of the text sequence. If confidence and salience describe
the *vintage judgment*, not the receiver directly:

```renown
{<an old receiver ^vintage(confidence90,salience30)>}
```

If `vintage` itself carries the probability judgment and salience qualifies
that occurrence:

```renown
{<an old receiver ^vintage[0.9](salience30)>}
```

These forms differ on purpose. Sibling level-0 qualities participate in text
inheritance and scope search. Meta-tag qualities remain attached to one tag
occurrence and require inspection. A registry may lint against one chosen
corpus doctrine — for example, “confidence is always a meta-tag on judgments”
— but it may not flatten the alternatives.

### 5.5 Aggregation and pooling

The full inherited multiset with provenance is always the primary result.
There is no built-in `max`, `mean`, “innermost,” Bayesian pool, or sum.

A dimension declaration may request a **derived reduction** only where the
scale and application semantics license it:

- `max` may be declared for an ordinal review priority;
- `sum` may be declared for log-odds contributions under an explicit common-
  hypothesis and independence policy;
- a domain-specific probability pool may be supplied by a caller, with its
  model named and versioned;
- `none` is always valid and is the default.

The derived value accompanies the original multiset and provenance; it never
replaces them. Removing an aggregation declaration restores the unpooled view
without changing the corpus.

## 6. Queries

Renown defines three structural query kinds and three orthogonal selectors.
The structural kind answers *where to look*; the selector answers *which tag
occurrences match*.

### 6.1 Written search — “where was this written?”

- Matches text sequences whose locally written level-0 tags satisfy the
  selector.
- Ignores inheritance.
- Returns all written occurrences, including deliberate repeated and nested
  writings.
- Emits a match when its sequence closes; buffering is bounded by the open
  stack plus whatever result text the caller requests.

### 6.2 Scope search — “what content is in scope?”

- Matches on the full inherited multiset.
- Returns only maximal matching sequences: the unique, mutually disjoint spans
  covering all matching content.
- Reports every contributing occurrence and its source sequence.
- Cannot decide an open sequence before its close (§10.2, G7).

### 6.3 Inspection — “what is the nature of this occurrence?”

- Takes a tag occurrence and returns its ordered meta-tree.
- In reverse mode, finds occurrences whose meta-tree contains a selector
  match.
- Performs no inheritance closure; the tree is read where written.

### 6.4 Exact selector

Exact is the default. Names must be identical atoms. A supplied modifier must
equal the written modifier under syntax-level canonicalization:

```text
5 ≡ [5] ≡ [5,5] ≡ {5}
{2,1,1} ≡ {1,2}
{4,5} ≠ [4,5]
[0,1) ≠ [0,1]
```

A selector with no modifier matches every occurrence of that name. Exact
canonicalization is intentionally independent of registry denotation: on an
integer dimension, `[0,1)` and `[0]` may denote the same admitted integers but
remain different exact representations. Use overlap mode when extensional
denotation is the question.

Canonical scalar and interval comparison is O(1). A finite set of `s` values
costs O(s) to compare after O(s log s) one-time canonicalization. A hash index
on `(name, canonical modifier)` gives O(1) expected lookup plus O(m) to return
`m` matches.

### 6.5 Overlap selector

Overlap mode — called “field mode” before v0.9 — reads modifiers as declared
sets of admitted values and matches when their intersection is nonempty.
A scalar denotes a singleton; an absent modifier denotes the empty set.
Implementations may retain `--field` as a deprecated CLI alias, but diagnostics,
APIs, and documentation use `overlap`.

```text
query wink5       overlaps wink[4,6]
query wink{4,5}   overlaps wink[3,4]
query wink(0,1)   does not overlap wink1
```

No overlap query matches an unmodified occurrence. On integer dimensions,
intervals first intersect the integers. On bounded dimensions, compiling
documents already lie inside the bounds. A nominal-numeric declaration rejects
interval use rather than pretending codes have order.

Per-candidate comparison is O(1) for scalars and intervals, O(s) for a set
against a scalar or interval, and O(s+t) for two canonical sets of sizes `s`
and `t`. A one-dimensional interval index answers
a name probe in O(log k + m) for `k` occurrences of the name and `m` results;
finite-set postings are joined explicitly. Overlap is not equality and cannot
use the exact hash key as if it were.

### 6.6 Dimension selector

A dimension selector ranges over registry declarations rather than spelling:

```text
dimension confidence overlaps [0,0.2]
```

It matches any occurrence whose tag declaration points to `confidence` and
whose modifier overlaps the query denotation. In written or scope search it
sees level-0 occurrences; in inspection it may see meta-tags. This is how a
corpus asks “where was I guessing?” across several tag names without pretending
those names are aliases.

Undeclared modifiers never match a dimension selector. The query is only as
complete as the declaration coverage, and tooling must report that coverage.

### 6.7 Worked example

```renown
{<They have won ^punchline
  {<I have retreated from fishing {<forever ^deadpan(confidence[0.7])>}>}.
  I shall retire {<to a writing life ^deadpan,posh>} now.>}
```

Let S1 be the outer sequence, S2 “I have retreated … forever,” S3 “forever,”
and S4 “to a writing life.”

```text
S1 written: punchline       full: punchline, deadpan, deadpan, posh
S2 written: —               full: deadpan
S3 written: deadpan         full: deadpan
S4 written: deadpan, posh   full: deadpan, posh
```

- written `deadpan` → S3 and S4;
- scope `deadpan` → S1 only, with contributions from S3 and S4;
- inspection of S3's `deadpan` → meta-tag `confidence[0.7]`;
- scope `confidence` → no result, because it is a meta-tag;
- reverse inspection by dimension `confidence` overlapping `[0,0.8]` → S3's
  `deadpan` occurrence.

## 7. Compilation

### 7.1 Core strip

Over the prose stream, compilation is one deterministic pass with a stack:

1. drop active `{<` and `>}` delimiters;
2. drop complete tag tokens;
3. repair only the whitespace scars created by those removals;
4. rewrite `\{<`, `\>}`, and `\^` to their literal forms; and
5. copy exempt content unchanged.

The compiler never normalizes unrelated prose. Newlines are author data except
where the Markdown profile's historical empty-sequence collapse removes a
whole empty line. Non-Markdown profiles retain every physical line under H8.

Strictness is what makes the pass deterministic. A stray close is rejected at
the close; an unclosed sequence is rejected at end of prose stream with the
full open stack. A malformed tag token is rejected at the token. No later byte
can reinterpret an earlier error as prose.

### 7.2 Host reassembly

After stripping, the profile maps semantic prose positions back to source
regions and applies `render`. Opaque and exempt regions are copied from their
original byte slices rather than regenerated. A compiler must retain a source
map from content positions to file byte, line, and column positions so errors
and query answers name the host file, not a synthetic concatenated stream.

For source hosts, an empty annotation-only line remains an empty comment line:

```python
# {<A guess ^confidence[0.4]
# ^evidence{1,2}>}
```

compiles to:

```python
# A guess
#
```

### 7.3 What compilation guarantees — and what it does not

Compilation is intentionally lossy: the plain-host output cannot reconstruct
sequence boundaries, tags, declarations, or provenance.

For any profile, bytes classified opaque are identical before and after. That
does not prove the surrounding file has identical behavior. Comments and
docstrings can be inputs to preprocessors, documentation tests, reflection,
bundlers, optimizers, or policy tools. A profile may offer a stronger
toolchain-specific behavioral theorem, but core renown does not claim one.

## 8. Interpretation layer

### 8.1 The stored object is syntax plus structure

Renown's core meaning is the prose stream, containment forest, tag-occurrence
trees, numeric modifier syntax, and declarations defined in §§2–5. It has no
reduction semantics and is not a programming language in which tag expressions
evaluate themselves. Parentheses are tree notation, not function execution.

Let `A` be the set of atomic tag names in a corpus. Ignoring modifiers for one
moment, the level-0 names in `full(v)` form a finite multiset in the free
commutative monoid `M(A)`. Counting each atom gives the canonical bag-of-tags
map

```text
bag(v) ∈ ℕ^(A) ⊆ ℝ^(A).
```

The empty bag is the origin after embedding in the real coordinate space; each
name atom supplies one formal basis coordinate. This construction is honest
because it adds no semantic relation among names.

### 8.2 Caller-supplied vector interpretation

A vector-capable consumer may choose an embedding

```text
E : A → ℝ^d
```

and extend it linearly to finite-support vectors:

```text
E# : ℝ^(A) → ℝ^d
E#(bag(v)) = Σ_a bag(v)_a E(a).
```

This is one interpretation homomorphism. A different embedding, a symbolic
rule engine, a database-key interpretation, or a human reader supplies another.
Renown stores `a`; it never stores or computes `E(a)` unless an external index
explicitly chooses to cache that caller's result.

The atomic-name rule is essential here. `buyers_regret` is one basis symbol.
`buyer(regret)` is a two-node directed tree. An embedding adapter may learn or
author a relation between them, but it cannot claim that the first vector is a
mechanical sum or function of the word-piece vectors and still call the result
renown's semantics.

### 8.3 Scalars are typed inputs, not automatically coefficients

A modifier does not automatically become a vector coefficient. A scalar may
be an intensity, a probability, a calendar code, or a log-odds value; an
interval or set is not even one scalar. A caller that wants a weighted vector
must supply a declaration-respecting weight interpretation

```text
ω : occurrence → ℝ
```

or another scalar carrier appropriate to its target algebra. Then, and only
then, it may compute

```text
x(v) = Σ_r ω(r) e_name(r)
E#(x(v)) = Σ_r ω(r) E(name(r)).
```

The caller must state how absent modifiers, intervals, sets, duplicate
occurrences, meta-trees, and scale types become weights. Renown supplies no
midpoint, maximum, average, probability pool, or salience/confidence blend.
Using a nominal year as an attention weight is not licensed merely because the
year is numeric.

### 8.4 Tree interpretations

`bag(v)` intentionally forgets meta-tree shape. A consumer that needs tag-space
structure interprets the free tree algebra instead:

```text
T ≅ A × (1 + Mod) × List(T).
```

That is: an atom, an optional modifier, and an ordered list of child trees.
Any constructors chosen in a target algebra determine a unique recursive fold
over that syntax. A tree kernel, rule engine, graph neural network, or human
reading can therefore preserve direction without changing the stored corpus.

This is deeper than lazy evaluation. Laziness postpones *when* one fixed
semantics computes a value. Renown postpones *which interpretation* applies.
The corpus stores a free term; the caller supplies the algebra.

### 8.5 Retrieval boundary

Exact retrieval of an atom rides the registry's name hash and costs O(1)
expected per probe plus output size. That guarantee concerns symbolic lookup,
not semantic similarity. Approximate nearest-neighbor search, embedding model
choice, distance metric, vector normalization, and embedding refresh are
caller responsibilities and carry caller-specific accuracy guarantees.

The correct one-sentence account is:

> Renown terms form a free two-sorted structure — opaque concept atoms and
> scale-typed numeric modifiers; a word-vector reading is one caller-supplied
> interpretation homomorphism among many, and renown itself never evaluates it.

## 9. Parsing, extraction, and indexes

1. **Host partition first.** Run the profile and produce source-mapped prose,
   exempt, and opaque regions. Profile complexity is declared under H11.
2. **One deterministic pushdown in the core.** Sequence and meta-tree nesting
   require a stack; the delimiter skeleton contains balanced brackets and is
   not regular. One typed stack and bounded lookahead suffice. The core parse
   is O(n) in prose-stream length.
3. **Written assignment on close.** A sequence's locally written tags are known
   at its `>}`. Written matches may emit then.
4. **Full inheritance by fold.** An eager implementation computes
   `full(v) = w(v) ⨄ Σ full(child)` as children close. Copying every multiset
   into every ancestor can cost O(p·d) for `p` written pairs at depth `d`.
   This is an eager-strategy bound, not a lower bound. A lazy DAG of local
   assignments and child references makes close O(1) and pays when a full view
   is materialized.
5. **Provenance is derivable.** Stored occurrence IDs and targets make it
   immediate; even from full multisets on a fixed forest, local assignment is
   recoverable by multiset subtraction (§10.2, G3).
6. **Exact indexes.** Hash `(name, canonical modifier)` to occurrence postings.
   Build O(n) expected; lookup O(1 + m) expected including `m` results.
7. **Overlap indexes.** Use interval indexes per `(name, dimension)` plus
   explicit finite-set postings. Build O(k log k); query O(log k + m) for the
   interval fragment. Dimension queries union postings across declared names.
8. **Malformed input has no query semantics.** Queries run only on a successful
   partition and parse. Partial ASTs are diagnostics, never corpus truth.

## 10. Invariants and named guarantees

### 10.1 Normative invariants

The following invariants are obligations on every implementation and persisted
representation. They restate, in one place, constraints otherwise distributed
through §§2–9.

- **I1 — Total host partition.** Every source byte belongs to exactly one
  ordered region; regions do not overlap or leave gaps.
- **I2 — Region separation.** Only prose creates renown tokens; exempt content
  is in-stream and inert; opaque content is out-of-stream and byte-invariant.
- **I3 — Strict commitment.** Every active delimiter, and every word-initial
  caret inside an open sequence, is parsed as committed syntax or rejected
  with a source location.
- **I4 — Laminar sequence spans.** Two text sequences are disjoint or one
  contains the other. Partial overlap is unrepresentable.
- **I5 — Unique occurrence target.** Every tag occurrence modifies exactly one
  text sequence or tag occurrence; every non-virtual sequence has exactly one
  parent; parent edges are acyclic.
- **I6 — Direct edges only.** A node's stored tag list contains only tags
  written directly on that node. Inherited tags are computed or cached
  separately.
- **I7 — Pair-only upward inheritance.** Text containment propagates the
  `(name, modifier)` pair and its provenance count, never its meta-tree.
- **I8 — Sort separation.** Meta-tags remain in tag space and never enter text
  inheritance.
- **I9 — Atom opacity.** A name has exact identity as a whole string. Internal
  `_`, `-`, or digits create no implicit edge or equivalence.
- **I10 — Numeric confinement.** Numeric literals and interval endpoints are
  finite decimals. Scalars and explicit sets contain those values; intervals
  denote the mathematical reals between their endpoints. No other runtime
  value can occupy modifier syntax.
- **I11 — Declaration narrowing.** The effective declared domain is a subset
  of the undeclared domain. Adding constraints cannot make an invalid numeric
  occurrence valid by conversion or reinterpretation.
- **I12 — No implicit reduction.** Counts, duplicates, occurrence order, and
  provenance survive inheritance. A derived pool never replaces them.
- **I13 — Source identity.** Source spans map semantic nodes back to their host
  file; virtual corpus/document roots have no source span, never receive
  inherited tags, and never appear as query answers.
- **I14 — Cross-document isolation.** Inheritance follows text containment
  within one document only. A registry may span a corpus; semantic scope does
  not.
- **I15 — Interpretation neutrality.** No vector, probability pool, atom
  decomposition, similarity relation, or arithmetic result is part of the
  stored term unless explicitly represented as ordinary renown syntax or
  authored registry metadata.

### 10.2 Named guarantees

Each guarantee follows from the normative rules above. These are properties a
user or implementer may test and rely on; the mathematical names identify the
reason, not an analogy.

- **G1 — Canonical scope answers (laminarity).** For any selector, matching
  sequences under full inheritance form an upward-closed set in the containment
  forest. Every matching sequence has one maximal matching ancestor, and
  distinct maximal ancestors have disjoint spans. Scope search therefore has a
  unique maximal-disjoint answer. This fails in annotation systems that permit
  partial overlap; I4 is the necessary design trade.
- **G2 — Incremental fold exactness.** The on-close recurrence
  `full(v) = w(v) ⨄ Σ full(child)` equals the definition as the multiset sum of
  all descendant writings. Children's subtrees partition the proper
  descendants of `v`, so the algorithm is the semantics, not an approximation.
- **G3 — Provenance recoverability (Möbius inversion).** On the containment
  forest,

  ```text
  w(v) = full(v) ∖ ⨄ { full(c) | c is a child of v }.
  ```

  Thus local and full assignments are informationally interdefinable.
  Implementations must answer provenance, but need not materialize an
  inherited/written flag on every cached pair.
- **G4 — Matching/indexing correspondence.** On supplied modifiers, exact
  canonical equality is a decidable equivalence relation and supports hash
  keys; the modifier-free name query is a separate wildcard rule. Overlap is
  symmetric but non-transitive and, with absent modifiers denoting the empty
  set, not reflexive everywhere; it requires geometric or postings indexes.
  Neither complete query mode refines the other, because modifier-free exact
  search sees unmodified occurrences while overlap does not.
- **G5 — Modifier matching is decidable.** Every modifier denotes a scalar,
  one interval, or a finite set within its declared domain; interval syntax is
  admitted only where the domain is ordered. Intersection reduces to endpoint
  comparisons and finite membership checks. The grammar is a decidable
  fragment of the ordered reals; it does not claim to express every definable
  subset or arbitrary probability distribution.
- **G6 — Meta-tree erasure invariance.** Replacing every tag tree by its bare
  root leaves written and scope answers unchanged. Inspection of an occurrence
  depends only on the tree written on that occurrence.
- **G7 — Streaming bounds in both directions.** Over an already partitioned
  prose stream — or a profile that emits regions online — written search can
  emit at a matching sequence's close. A profile requiring a whole-file AST
  may delay the stream but does not change the core bound. Scope search cannot
  decide a candidate before its close: two valid completions of the same
  prefix can differ only by writing a matching tag before that close and
  require different answers. This is a lower bound on emission latency, not
  necessarily on memory when returning offsets.
- **G8 — Declaration monotonicity (gradual guarantee).** If declaration
  environment `Γ′` contains all constraints of `Γ` and possibly more, every
  corpus compiling under `Γ′` compiles under `Γ`. Removing declarations never
  breaks a compiling corpus; adding them rejects exactly violations. Authored
  aliases and display conversions are excluded from this acceptance theorem
  and may not rewrite the corpus.
- **G9 — Exactly one core pushdown.** The annotation language is deterministic
  context-free: one typed stack, bounded lookahead, no backtracking. The host
  front end has its separately declared machine under H11; renown adds exactly
  the core pushdown above it.
- **G10 — Host-generalized typed superset.** Relative to a conforming profile,
  a file whose prose contains no active delimiter digraphs and no renown escape
  spellings outside exempt regions is valid and compiles byte-for-byte to
  itself. For any file, compile succeeds faithfully or fails with a location;
  it never silently repairs committed syntax. The profile's published
  divergence set is part of the hypothesis, not fine print.
- **G11 — Opaque byte invariance.** Every byte classified opaque is identical
  in compiled output. This guarantee is unconditional relative to the actual
  partition. It does not imply behavior preservation for prose bytes or excuse
  an unsound profile; H11 forbids opaque-to-prose divergence.
- **G12 — Source line stability.** In every non-Markdown source profile,
  compilation preserves the number and ordering of physical lines. Stack
  traces and line references stay aligned. Markdown retains its historical
  rendered-prose collapse and is explicitly outside this guarantee.
- **G13 — Atomic non-decomposition.** Exact name identity is stable under all
  core operations. Parse, compile, inheritance, registry generation, and exact
  query never transform an atom into siblings or a tree. Any mapping that does
  so is authored, external, and visibly outside the core.
- **G14 — Scalar confinement and narrowing.** A compiling modifier uses only
  finite-decimal numeric literals and has a denotation admitted by its
  declaration. More precise declarations shrink accepted values; no
  declaration silently turns 90 into 0.90, a year into a weight, or a scalar
  into a vector.
- **G15 — Probabilistic non-invention.** Core query and inheritance preserve
  probability-valued occurrences and provenance without pooling. No output is
  presented as a combined probability unless a named external or declared
  reduction produced it, and the original inputs remain present.
- **G16 — Free interpretation.** The atom multiset is the free commutative
  monoid on names: any assignment from atoms into a commutative target monoid
  extends uniquely to bags. After embedding finite bags in `ℝ^(A)`, any atom
  map into a vector space extends uniquely and linearly. Renown therefore
  supplies a canonical interface for caller interpretations without selecting
  any one of them.

## 11. Pros, costs, and boundaries

### 11.1 Pros

- **One annotation calculus across prose hosts.** The same syntax and query
  semantics work in notes, documentation, comments, and docstrings.
- **No silent syntax corruption.** Delimiters and annotations are committed;
  errors are located rather than guessed through.
- **Canonical span queries.** Laminarity purchases maximal disjoint scope
  answers and prevents double-counting by theorem.
- **Inline provenance.** Annotations move with edited prose instead of relying
  on external character offsets.
- **Two annotation sorts.** Text qualities and qualities of an annotation can
  both be expressed without leaking into each other's queries.
- **Open vocabulary with gradual discipline.** Names are cheap to coin;
  declarations add bounds and scale meaning where they earn their cost.
- **Honest probabilistic surface.** Confidence, salience, probability, and
  evidence can be kept distinct; unsupported arithmetic is rejected; no
  default pool invents certainty.
- **Symbolic first, vector-ready.** Exact names stay deterministic and cheap,
  while any embedding system can consume the free bag or tree interface
  without changing corpus semantics.
- **Compact common case.** `^wink5` remains cheap. Extra formality is paid only
  for atoms, ranges, sets, trees, and declarations that use it.

### 11.2 Costs and boundaries

- **Non-local inheritance.** A deeply nested writing changes every containing
  sequence's full multiset. Human readers and scope extractors must wait.
- **Dense trees.** Deep parenthesized tokens are self-checking but still hard to
  scan. Editor tree previews are useful beyond two or three levels.
- **Valid-but-wrong input remains.** `^date(happy,exciting(nervous))` and
  `^date(exciting(happy,nervous))` are both valid and different. Strict grammar
  cannot know which claim the author intended.
- **Atom proliferation.** Opacity prevents unsafe decomposition but can fragment
  vocabularies across `buyers_regret`, `buyers-remorse`, and structured forms.
  Registry lint and authored mappings remain load-bearing.
- **Numeric declarations do not create epistemic truth.** Bounds and scale
  checks prevent category mistakes, not bad judgment or uncalibrated scores.
- **Source prose can be operational.** Comments, pragmas, docstrings, doctests,
  and preprocessing inputs can affect behavior. Opaque invariance is narrower
  and more defensible than “same program.”
- **Cross-block spans are refactor-fragile.** They are legal for expressive
  parity with Markdown but linted because moving code can separate or
  reassociate delimiters.
- **Host profiles are load-bearing parsers.** A false prose classification is a
  safety bug. Conservative divergence and conformance tests are mandatory.
- **No partial overlap.** Verse/syntax crossings or competing editorial
  hierarchies cannot be represented directly. That expressiveness is traded
  for G1.
- **No built-in semantic similarity.** Renown offers an interface to vector
  consumers, not embeddings, a metric, retrieval quality, or model updates.
- **No positional tuples.** Multiple numeric qualities cost names and tree
  structure. v0.9 accepts the verbosity to keep meaning visible.

## 12. Design rationale

This section records the decisions in the order their pressure became clear.
As in v0.7, each decision is stated with the alternative it displaced.

### 12.1 Why the sequence remains the only prose construct

The original comparison was between plain Markdown, pseudo-JSON trailing
metadata, and inline spans. Plain Markdown preserved reading but hid meaning;
pseudo-JSON exposed meaning but destroyed prose and left span boundaries and
vocabulary drift unresolved. Inline spans were the only representation with a
high human floor and a machine-readable ceiling. The resulting commitments —
span scope, opt-in annotation, inline provenance, formal grammar — remain the
center of v0.9.

### 12.2 Why host profiles precede the parser

v0.7 treated Markdown as the world and code as one lexical exception. Source
files invert the polarity: program text is the world and comments are the
prose exception. A total three-way partition names the shared abstraction and
distinguishes two cases the word “code” hid: exempt code examples are part of
sequence text, while opaque program bytes are not.

The profile runs first because renown syntax must not influence what is safe to
edit. Conservative false negatives are annoying; false positives can rewrite
program text. H11 therefore fixes the direction of acceptable divergence.

### 12.3 Why `{<` … `>}` stay strict

The digraphs have no CommonMark meaning, are directional and typable, and are
believed uncommon in natural prose. That frequency is still an empirical
claim, now widened to source comments and still requiring measurement (§14).
Strictness prices every collision as a loud, mechanically escaped error. The
alternative — guessing whether an occurrence was prose — makes silent
reinterpretation possible and destroys the one-pass error model.

### 12.4 Why inheritance travels upward, carrying only the pair

If a nested span contains deadpan content, every containing span contains that
content. Upward closure makes scope search's question well-posed. Carrying only
the pair keeps the transform within text space; copying meta-trees would make
an annotation's private explanation suddenly act as a property of all
containing prose. Provenance remains recoverable, so pair-only propagation
loses no information needed by written or scope queries.

### 12.5 Why names are opaque atoms

An underscore says “these characters name one concept,” not “multiply” or
“traverse.” A hyphen may be legacy typography or a compact category. A digit
segment may be part of exact identity. Mechanical decomposition would have to
invent a relation — conjunction, qualification, possession, temporal order —
that the atom does not state.

The vector interpretation sharpens the reason. The embedding of a multiword
concept need not be recoverable from embeddings of its word pieces under any
fixed mechanical rule. Treating names as basis symbols is both the safest
symbolic semantics and the correct free input to a learned interpretation.

### 12.6 Why scalars are declared by scale type

The old sentence “the meaning stays per-tag” made every number locally useful
and globally opaque. Declared dimensions retain local choice while making
cross-corpus operations honest. The crucial distinction is not continuous
versus categorical; it is **declared scale and licensed operation**. A model
year, a confidence probability, salience, and log-odds evidence may all be
numbers while supporting different questions.

Measurement type belongs in the registry because it is a property of the
vocabulary, not a spelling variation in every document. Gradual declarations
let a corpus coin first and tighten later under G8.

### 12.7 Why v0.9 refuses positional tuples

The proposal's `(confidence, salience)` tuple saves characters but moves names
off the page. `(90,30)` and `(30,90)` both compile under equal bounds, so a
transposition is valid-but-wrong and invisible without registry-aware editor
inlays. Renown's strongest notation decisions have moved in the opposite
direction — from cursor punctuation to visible parentheses, from implicit
ranges to explicit sets.

Named siblings and meta-tags cost more characters but state both the quality
and what it modifies. Tuple demand can be measured later. It should not be
assumed from the fact that a grammar can express it.

### 12.8 Why exact and overlap are separate modes

Canonical equality and set intersection answer different questions and require
different indexes. Exact says “retrieve the representation I wrote” and hashes.
Overlap says “retrieve an admitted value in common” and uses ordered-domain
indexes. Calling the latter a mathematical field was incorrect: bounded
domains are not closed under field operations, scale types do not share one
scalar carrier, and renown defines no scalar action. “Overlap” names the actual
predicate and nothing more.

### 12.9 Why probability never pools by default

Two values may be independent assessments of one proposition, dependent
measurements, or judgments about different subclaims. Syntax alone cannot
choose. Raw probability addition is generally wrong; probability subtraction
is not additive evidence. Preserving the multiset and provenance is the only
universally sound core behavior. Declared reductions are views whose
assumptions remain named and removable.

### 12.10 Why the vector story is an interpretation, not evaluation

Calling tags vectors directly invents addition, scalar multiplication, and an
origin the core does not possess. Calling the mechanism lazy evaluation still
assumes one fixed semantics waiting to run. The free construction says exactly
what exists: symbols and trees, with a universal route into any caller-chosen
algebra. The bag-of-tags embedding is canonical; the NLP embedding and all
weights are not.

This separation gives both sides stronger claims. Renown guarantees stable
symbols, declared numeric domains, provenance, and exact lookup. The vector
consumer owns a model, metric, index, and evaluation. Neither borrows the
other's guarantees by metaphor.

## 13. Teaching renown to an AI agent

The enforcement boundary remains deterministic. An AI agent may choose spans,
names, scale declarations, and interpretations; it never decides whether a
document parses.

### 13.1 Tool-enforced loop

A reference implementation exposes:

1. `check` — partition and validate, returning stable `RN` codes and source
   locations;
2. `compile` — emit stripped host output plus an optional source map;
3. `query` — written, scope, and inspection queries with exact, overlap, and
   dimension selectors;
4. `ast` — emit the canonical occurrence graph and declarations used; and
5. `adopt` — report preexisting digraph and escape collisions without changing
   files unless explicitly asked.

Stable diagnostics include at least: `RN001 unclosed-sequence`, `RN002
stray-close`, `RN003 malformed-tag-token`, `RN004 malformed-modifier`, `RN005
empty-denotation`, `RN006 declaration-violation`, `RN007
unbalanced-meta-tree`, and an `RN1xx` host-partition block. Error codes and
source coordinates are API, not prose suggestions.

The agent runs `check`, reads structured errors, makes a bounded repair, and
re-runs. Validity is an exit code, never an LLM opinion.

### 13.2 Contrastive teaching set

The conformance corpus must include minimal pairs for every high-risk boundary:

```text
buyers_regret              vs buyer(regret)
vintage-1996               vs model_year1996,vintage[0.9]
date(happy,exciting(nervous)) vs date(exciting(happy,nervous))
{4,5}                      vs [4,5]
[0.4]                      vs (0.4)          # valid scalar vs syntax error
confidence[0.8]            vs evidence[1.39]
level-0 confidence         vs confidence as a meta-tag
exact                      vs overlap
```

Each fixture pairs source, region partition, AST, compiled output, query
answers, and expected diagnostics. A held-out evaluation should measure syntax
accuracy, semantic paraphrase, query generation, valid-but-wrong rate, and
whether the model preserves atom opacity and scale distinctions. Model size is
not evidence; benchmark results are.

### 13.3 Misconceptions to state explicitly

- A meta-tag does not make the text sequence searchable by that name.
- Inheritance does not copy a meta-tree.
- `buyers_regret` is not shorthand for `buyer(regret)`.
- `vintage-1996` is not automatically equivalent to model year 1996 plus a
  vintage probability.
- A probability interval is not a probability distribution.
- Two confidence values are not automatically averaged or added.
- A scalar is not automatically a vector coefficient.
- Renown never computes an embedding.
- Opaque byte invariance is not a universal same-program theorem.

## 14. Open questions and staged work

1. **Registry format and merge.** The declaration fields are normative; a
   portable file format, repository/user precedence, lockfile behavior, and LSP
   protocol remain to be fixed. Any merge must preserve I11 and G8.
2. **Delimiter-frequency study.** Measure active `{<`, `>}`, and renown escape
   spellings outside exempt regions across prose, Markdown, comments, and
   docstrings. Report affected-document rates, not only characters per million.
3. **Markdown exemption completeness.** Specify indented code and
   container-prefixed fence recognition precisely or retain the current
   published divergence permanently.
4. **Strict block-bounded source mode.** Upgrading `RNL01` to an error would
   eliminate cross-block reassociation under code motion at the cost of spans
   crossing distinct comments.
5. **Behavioral host profiles.** Toolchain-specific profiles could protect
   pragmas, doctests, docstrings, and comment directives as opaque and then
   prove a stronger behavioral result. Such a claim belongs to that profile,
   never to the generic region model.
6. **Canonical decimal representation.** The grammar defines finite decimal
   values mathematically. A reference storage encoding must avoid accidental
   IEEE-754 identity changes while retaining efficient range indexes.
7. **Declared unit conversions.** Percent probability, unit probability, and
   log-odds displays need explicit, versioned conversions. They must never alter
   exact source identity or silently rescue an out-of-domain occurrence.
8. **Aggregation language.** A safe declaration format must name the reduction,
   its version, target proposition, independence assumptions, and failure
   behavior while always retaining original occurrences.
9. **Query algebra.** Conjunction, disjunction, negation, and joins across
   written/scope/inspection and dimension predicates need compositional
   denotational semantics before becoming grammar.
10. **Tuple evidence.** Positional multi-dimension modifiers remain deferred.
    Adoption requires observed demand, error-rate benchmarks with and without
    editor inlays, a named-component spelling, and a re-proof of deterministic
    parsing and indexing guarantees.
11. **Atom mappings.** Registry relations among compact atoms, analytical tags,
    and external ontologies need explicit direction and information-loss labels.
    Automatic decomposition remains forbidden.
12. **Embedding adapters.** A standard adapter may define name/model versioning,
    weight interpretation, interval/set treatment, meta-tree preservation, and
    cache invalidation. Its retrieval metrics are adapter guarantees, not core
    renown guarantees.
13. **Formatter round trips.** Prettier, Black, and documentation formatters can
    reflow comment tokens. Profiles need formatter-safe layout guidance or
    plugins, plus conformance tests for annotated round trips.
14. **Empirical AI profile.** Atomic, sibling, and nested forms should be
    benchmarked across deterministic parsers, humans, and model versions before
    any one is recommended as a universal interchange style.

The staged recommendation is therefore narrow:

1. ship host profiles with conservative partitions and conformance artifacts;
2. ship single-modifier scale declarations, probability doctrine, dimension
   selectors, and no default pooling;
3. ship opaque `_` and separator-digit name atoms with exact identity and
   migration lint;
4. expose the free bag/tree interpretation interface without embedding
   dependencies; and
5. defer tuple modifiers, implicit decomposition, and standard vector weights
   until measurements justify each independently.

At every stage, the invariants do not move: laminar spans, pair-only upward
inheritance, meta-tag sort separation, atom opacity, declaration narrowing,
provenance preservation, opaque byte invariance, and caller-owned
interpretation.
