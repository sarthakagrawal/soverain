# Renown: A Typed Superset of Markdown

**Status:** Draft v0.7
**Purpose:** Define renown, a markup language that extends Markdown with
inline, span-scoped, nestable semantic annotations — sequences carrying
trees of tags — with a typed-superset guarantee: any Markdown document free
of renown's delimiter digraphs and escape sequences compiles through
unchanged, and no document is ever silently corrupted.

**Changes in v0.7.** This is a claim-accuracy revision: no syntax or
semantics changed from v0.6. False claims are removed, misleading claims
are narrowed to what is actually provable (the compatibility guarantee's
qualifications in rule 10, the provenance-storage requirement in §3.3, the
matching-mode comparison in §4.5, the cost bounds in §6), and guarantees
the design already provides are stated explicitly as named, checkable
claims (§7.3), together with the position they stake out relative to open
problems in adjacent fields (§7.4). Gaps the corrections expose are logged
in §10 rather than patched — v0.7 changes what the spec *says*, never what
it *does*.

---

## 1. Overview

Renown is Markdown plus one construct: the **tagged sequence**. A sequence is
a span of text wrapped between `{<` and `>}`. Inside a sequence, any word
beginning with `^` is a **tag token** — a tree of tags attached to that
sequence and, at deeper levels, to the tags themselves. Everything that is
not a sequence delimiter or a tag token is ordinary Markdown and renders as
such.

```renown
I went {<to the store ^wink5 today>}
```

Design commitments:

- **Typed superset.** Delimiters are strict everywhere; prose is permissive;
  annotations are strict (§2.3 rule 10). Every Markdown document that
  contains no unescaped `{<` or `>}` outside renown-recognized code
  regions, and none of renown's escape sequences (`\{<`, `\>}`, `\^`,
  which the compiler rewrites), is a valid renown document and compiles to
  itself. Code regions are recognized *lexically* — fence lines and
  backtick runs (rule 9) — which covers most but not all of CommonMark's
  code contexts (§10 item 5), so the exception set, while believed small,
  is not empty. And the guarantee's other half, which holds without
  qualification: renown never silently corrupts. A document either
  compiles faithfully or fails loudly with a location; there is no third
  outcome.
- **Layered above Markdown.** The sequence stack lives *above* the Markdown
  parser: renown is resolved first, on the raw text stream, and Markdown
  parses the stripped result. Sequences may therefore span any block
  structure (§2.3 rule 11).
- **Opt-in annotation.** Untagged text is just Markdown. Only annotated
  spans pay a syntax cost.
- **Span scope.** A tag applies to exactly the wrapped words, not "the
  preceding sentence" or "this line."
- **Tags are first-class.** A tag instance is itself a sequence in tag
  space and can carry tags of its own, recursively (§3.4).
- **Syntax gates, vocabulary advises.** The compiler enforces syntax inside
  sequences (strict), but never vocabulary: tag-name discipline comes from a
  generated per-user tag registry and linting (§3.5), not from rejection of
  unknown names.
- **Compilable.** Stripping all renown syntax from a document yields a
  plain Markdown document.

## 2. Syntax

### 2.1 Tokens

| Token | Form | Meaning |
|---|---|---|
| Sequence open | `{<` | Begins a sequence |
| Sequence close | `>}` | Ends the innermost open sequence |
| Tag token | `^name`, `^name5`, `^name[-1,1]`, `^name{4,5}`, tree tokens `^a,b`, `^a(b,c(d))` | Attaches a tree of tags: level 0 to the enclosing sequence, parenthesized levels to the tag they follow |
| Escape | `\{<` `\>}` `\^` | Literal `{<`, `>}`, `^` (rarely needed — see rule 10) |

### 2.2 Grammar (EBNF)

```ebnf
document   ::= element* ;
element    ::= text | sequence | escape ;
sequence   ::= "{<" seq-item* ">}" ;
seq-item   ::= text | tag-token | sequence | escape ;
tag-token  ::= "^" tag-list ;
tag-list   ::= tag-node ( "," tag-node )* ;
tag-node   ::= tag-name modifier? meta-tree? ;
meta-tree  ::= "(" tag-list ")" ;
tag-name   ::= letters ( "-" letters )* ;
letters    ::= ( "a" … "z" )+ ;
modifier   ::= integer | scalar | interval | set ;
integer    ::= "0" | nonzero digit* ;
scalar     ::= "[" real "]" ;
interval   ::= ( "[" | "(" ) real "," real ( "]" | ")" ) ;
set        ::= "{" real ( "," real )* "}" ;
real       ::= "-"? integer ( "." digit+ )? ;
nonzero    ::= "1" … "9" ;
digit      ::= "0" … "9" ;
escape     ::= "\{<" | "\>}" | "\^" ;
text       ::= any run of characters containing no unescaped "{<", ">}", or "^"-word ;
```

A tag token is a **tree** of tags written as function application: a
parenthesized group after a tag holds that tag's **meta-tags** (§3.4),
commas separate siblings at the current depth, and a closing parenthesis
returns to the level above. Level-0 (top-level) tags attach to the
enclosing sequence. Parentheses are disambiguated by one character of
lookahead: after a tag name, `(` followed by a digit, `-`, or `.` opens an
interval modifier, while `(` followed by a lowercase letter opens a
meta-tree — the two can never be confused, because tag names must start
with a letter and numbers cannot. A `{` after a tag name opens a set
modifier only when followed by a digit, `-`, or `.`; a `{` followed by `<`
is a sequence open, not a modifier.

### 2.3 Rules

1. **Tag alphabet.** Tag names use only the 26 lowercase ASCII letters, with
   single hyphens permitted between letter runs (`^poetic-rhythm` is valid;
   `^Poetic`, `^-wry`, `^dead--pan`, `^naïve` are not).
2. **Modifier.** A tag may be immediately followed by a modifier denoting a
   scalar or a set of real numbers. The meaning stays per-tag; renown
   defines only the value space. Four forms:
   - **Bare integer** — `^wink5`, `^wink0`, `^wink55` (no leading zeros):
     an unsigned integer scalar, the ease-of-use form; `^wink5` ≡
     `^wink[5]`. Bare form only: no sign and no decimal point — hyphens
     belong to tag names (`^dead-pan`) and periods to prose, so `^wink-1`
     and `^wink0.5` are invalid; write `^wink[-1]`, `^wink[0.5]`.
   - **Bracketed scalar** — `^wink[0]`, `^wink[-1.5]`: any real number.
   - **Real interval** — `^wink[-1,1]`: all real numbers between the
     bounds. Brackets are inclusive, parentheses exclusive, and the sides
     mix: `[0,1)`, `(0,1]`, `(0,1)`. An interval always has two
     comma-separated bounds, so `(0)` fails the grammar itself (a syntax
     error, not a set-level one); degenerate intervals that pass the
     grammar but denote the empty set are compile errors: `(1,1)`,
     `[1,0]`. A closed singleton is fine: `[1,1]` ≡ `[1]`.
   - **Set** — `^wink{4,5}`, `^acidity{-1,0,1}`, `^ratio{0.5}`: an
     explicitly enumerated, finite collection of reals, in standard
     mathematical set notation. Braces are visually and semantically
     distinct from the interval brackets: `{-1,1}` is two numbers,
     `[-1,1]` is every real between them. Duplicated members and any
     ordering are accepted and canonicalized away (`{2,1,1}` ≡ `{1,2}`);
     an empty set `{}` is a compile error.

   There is deliberately **no integer-range syntax**: a collection is
   always written out (`{1996,1997,1998}`), never abbreviated. Whether a
   tag admits only integers or all reals is a property of the *tag*,
   declared in the registry and enforced at compile time (§3.5) — it is
   never expressed by writing the document differently. An interval
   modifier on an integer-typed tag simply denotes the integers within it.

   Style note: when a meta-tree follows a modifier, prefer bracket forms —
   `^wink[0,1](happy)` reads better than `^wink(0,1)(happy)`, though both
   parse (see the lookahead rule in §2.2).
3. **Word boundary.** A tag token must stand alone as a word: preceded and
   followed by whitespace or a sequence delimiter. `foo^bar` contains no
   tag.
4. **Separators and adjacency.** Tag tokens contain no whitespace. Within a
   token, a `,` continues the token only if immediately followed by a
   lowercase letter; a `(` only if immediately followed by a lowercase
   letter (meta-tree) or a digit, `-`, or `.` (interval); and a `{` or `[`
   only if immediately followed by a digit, `-`, or `.` (set or interval —
   so `{<` always reads as a sequence open); anything else ends the token,
   and trailing punctuation is ordinary prose (`{<hello ^wry, friends>}`
   has one tag, `wry`, and the comma stays in the text;
   `{<nice ^wry (an aside)>}` keeps the parenthetical as prose because of
   the space). Commas *inside* a modifier's brackets, braces, or parens
   belong to the modifier, not to the tree.
5. **Tag trees.** A token is a tree written as function application:
   parentheses hold the meta-tags of the tag they follow, commas separate
   siblings at the current depth, and a closing parenthesis returns to the
   level above. Level-0 tags attach to the sequence; parenthesized tags are
   meta-tags on their parent (§3.4). Worked contrasts, all tagging a
   sequence with `wink`:
   - `^wink(happy4(flirtatious3),curious5)` — `wink` has meta-tags
     `(happy, 4)` *and* `(curious, 5)`; `happy` has meta-tag
     `(flirtatious, 3)`.
   - `^wink(happy4(flirtatious3,curious5))` — `wink` has meta-tag
     `(happy, 4)`; `happy` has *both* `(flirtatious, 3)` and
     `(curious, 5)`.
   - `^wink(happy4(flirtatious3(curious5)))` — a chain: `wink` ← `happy` ←
     `flirtatious` ← `curious`, each the sole meta-tag of the one before.
   - `^wink(happy4),grateful` — the comma after the closing parenthesis is
     at top level: `grateful` is a **sequence** tag, a sibling of `wink`
     itself.

   The tree shape is visible on the page and self-checking: strictness
   inside sequences (rule 10) makes unbalanced parentheses, malformed
   modifiers (`^wink05`, `^wink(0)`), a letter immediately after a closing
   parenthesis, and any other `^`-word that fails the grammar (`^Poetic`,
   `^-wry`) compile errors — write `\^` for a literal caret. Outside
   sequences, `^`-words are literal text (rule 8).
6. **Tag placement.** Tag tokens may appear anywhere inside their sequence:
   `{<to the store ^wink5 today>}` and `{<to the store today ^wink5>}` are
   equivalent. Tag tokens are removed from the rendered text.
7. **Nesting.** Sequences nest arbitrarily. `>}` always closes the
   *innermost* open sequence (stack discipline). Sequences may not partially
   overlap.
8. **Tags outside sequences.** A `^`-word outside any sequence is literal
   text. (Prose is permissive; delimiters are not — rule 10.)
9. **Code is exempt.** Inside Markdown code spans and fenced code blocks,
   `{<`, `>}`, and `^` are always literal. Because renown runs above the
   Markdown parser (rule 11), it must recognize code *lexically* — fence
   lines and backtick runs — rather than relying on a Markdown parse tree.
10. **Delimiters are strict everywhere; prose is permissive; annotations
    are strict.** The two digraphs are *always* structural outside code:
    an unescaped `{<` opens a sequence that **must** be closed before end
    of document, and an unescaped `>}` **must** close an open sequence — a
    stray `>}` with no open sequence is a compile error, not literal text.
    Between those delimiters, annotation grammar is strict: every `^`-word
    inside a sequence must parse as a valid tag token with balanced
    parentheses and a well-formed modifier (rules 2 and 5) — annotations
    are code, and code is compiled or rejected. Everything else is prose,
    and prose is permissive: `^`-words outside sequences (rule 8), bare
    `{`, `<`, `>`, `}`, `&`, and every other character of ordinary
    Markdown are data, accepted as-is. Literal digraphs in prose must be
    escaped: `\{<`, `\>}`.

    **The typed-superset guarantee.** Every Markdown document containing
    no unescaped `{<` or `>}` outside *renown-recognized* code, and no
    renown escape sequences, is a valid renown document and compiles to
    itself. Both qualifications are real. First, "code" here means what
    rule 9's lexical scan recognizes — fence lines and backtick runs — not
    everything CommonMark treats as code: a digraph inside an indented
    code block, or inside a fence nested in a blockquote or list (whose
    fence lines carry container prefixes), is *not* exempt, and such a
    document fails to compile until the digraph is escaped or the block
    converted to a plain fence (§10 item 5). Second, the compile rewrites
    `\{<`, `\>}`, and `\^` to their literals, so a document containing
    those three-character sequences compiles to something other than
    itself — faithfully, but not identically. The digraphs are believed to
    have near-zero natural frequency in prose; that is an estimate from
    inspection, not yet a measurement (§10 item 10). What can be said
    without estimate: the exception set is decidable, the compiler reports
    the exact location, and the fix is mechanical (escape it). In exchange
    for those qualifications, strictness buys the stronger half of the
    guarantee, which holds unconditionally: renown never *silently*
    reinterprets, drops, or mangles anything — a delimiter is always
    either structure or an error, never a guess.
11. **Above the block parser.** The sequence stack lives above Markdown's
    block structure. A sequence may span paragraph breaks, headings, list
    items — any block boundary; `>}` closes the innermost open sequence
    regardless of intervening structure, and the sequence's text is the
    concatenated content across those blocks. Renown resolves first on the
    raw stream (code regions excepted, rule 9); Markdown parses the
    stripped output.

### 2.4 Worked examples

```renown
I went {<to the store ^wink5 today>}
```

- Sequence text: `to the store today`
- Tags: `(wink, 5)`
- Rendered Markdown: `I went to the store today`

With a tag tree:

```renown
I went {<to the store ^wink5(kind,friendly(platonic9)) today ^brisk,upbeat2>}
```

- Sequence text: `to the store today`
- Sequence (level-0) tags: `(wink, 5)`, `brisk`, `(upbeat, 2)`
- Tag tree of the first token:

  ```
  wink5 ─┬─ kind
         └─ friendly ── platonic9
  ```

  `kind` and `friendly` are meta-tags on `wink`; `(platonic, 9)` is a
  meta-tag on `friendly` (nested inside friendly's parentheses).
- Rendered Markdown: `I went to the store today`

With modifier forms:

```renown
{<a fine wine ^oak3 ^vintage{1996,1998} ^sweetness[0,1) ^acidity[-1,1]>}
```

- `(oak, 3)` — bare integer scalar
- `vintage` over the enumerated set {1996, 1998} — exactly those two
  numbers, written out; a span of years would be the interval
  `[1996,1998]`, which on a registry-declared integer tag (§3.5) denotes
  the integers 1996–1998
- `sweetness` over the reals from 0 (inclusive) to 1 (exclusive)
- `acidity` over the reals from −1 to 1, inclusive

The sample weekly report, in renown:

```renown
# weekly_report
## Monday
{<I sold a salmon ^poetic-rhythm>}.
## Tuesday
I sold 2 salmon.
## Wednesday
Unfortunately, a raven stole all 3 salmon.
## Thursday
{<They have won ^punchline {<I have retreated from fishing ^deadpan>}.
{<I shall retire to a writing life now ^posh,comedy>}.>}
```

## 3. Semantics

### 3.1 Sequences

A sequence denotes a contiguous span of document text that carries metadata.
Its **text** is the concatenation of its non-tag content (including the text
of nested sequences), with whitespace left behind by removed tag tokens
collapsed to a single space.

### 3.2 Tags and modifiers

A sequence's **tag set** is a multiset of `(name, modifier?)` pairs, where
a modifier is a real scalar or a numeric set (§2.3 rule 2) — its level-0
tags plus everything inherited under §3.3. Multiple tags on one
sequence are allowed, whether as separate tokens (`^posh ^comedy`) or one
comma list (`^posh,comedy`). The same name may appear more than once with
different modifiers; renown assigns no meaning to that beyond preserving
both.

### 3.3 Tag inheritance (upward propagation)

**A tag attached to a nested sequence also tags every containing sequence.**

```renown
{<They have won ^punchline {<I have retreated ^deadpan>} forever>}
```

- Inner sequence `I have retreated`: tags `{deadpan}`
- Outer sequence `They have won I have retreated forever`:
  tags `{punchline, deadpan}` — `deadpan` is inherited.

Inheritance carries the `(name, modifier)` pair — and only that pair; a
tag's meta-tree does not propagate (§3.4). If a parent has `^wink2` and
inherits `^wink5` from a child, the parent's tag set contains both
`(wink, 2)` and `(wink, 5)`.

Consequence: the set of sequences carrying a given tag is **upward-closed** —
if any descendant has the tag, every ancestor has it too.

Implementations must be able to *answer*, per pair in a tag set, whether
it was written locally or inherited, and from which sequence — the query
model (§4) depends on this distinction. Materializing written/inherited
flags is one strategy, not a requirement: the written assignment is
recoverable from the full tag sets alone (§7.3, G3), so provenance is
derivable data — an index kept for speed, never extra semantic state.

### 3.4 Tags as sequences (meta-tags)

A tag instance is itself a sequence — a one-word span in **tag space** — and
can therefore carry tags of its own, recursively. Meta-tags are written as
function application inside one token (§2.3 rule 5): parentheses hold a
tag's meta-tags, commas separate siblings:

```renown
{<They have won ^punchline2(dry,earned)>}
```

Here `(punchline, 2)` tags the text sequence, and this *instance* of
`punchline` carries the meta-tags `dry` and `earned` (both at level 1).

Normative rules:

1. **Recursion.** Meta-tags are tags, so they can be meta-tagged, to any
   depth: `^wink(happy4(flirtatious3(curious5)))` is a four-level chain in
   which `curious` describes `flirtatious`, which describes `happy`, which
   describes `wink`. The tree shape is exactly the parenthesization.
2. **Per-instance, not per-name.** Meta-tags attach to that occurrence of
   the base tag, not to every `wink` in the document. Document-global tag
   metadata belongs in the tag registry (§3.5), not in this syntax.
3. **Two separate annotation spaces, no inheritance participation.**
   Meta-tags live in tag space and never join any *text* sequence's tag
   set: `^wink5^kind` does not make the text sequence `kind`, and no scope
   search for `^kind` will find it. When a tag propagates to containing
   sequences under §3.3, only the `(name, modifier)` pair propagates — the
   meta-tree stays with the written instance. The intuition: a curious
   flirtation is the *nature of the happiness*, and should be discoverable
   by anyone who inspects the `wink` instance — but it is not a first-class
   citizen for someone looking at the sequence that `wink` modifies.

### 3.5 Tag registry

Vocabulary drift is managed by tooling, not by the grammar. Each **user**
(not each document) holds a tag registry — a generated symbol table of every
tag in their corpus. Its lifecycle mirrors a compiler's symbol index:

- **Generated index, authored declarations.** The index half is
  re-generated at compile time by walking the corpus and collecting every
  tag name, observed modifier values, meta-tag usage, and occurrence
  sites — never hand-maintained. The declaration half (see the gating
  bullet below) is the one place a user *writes* registry content: type
  constraints for tags that want them.
- **Programmatically inspectable while writing.** Tools query it live: a
  linter flags tags not in the registry and near-misses against ones that
  are (`^rhthym` when `^rhythm` exists).
- **Editor integration.** Editors treat tags the way they treat variables:
  autocomplete from the registry, hover to show a tag's modifier convention
  and usage count, go-to-occurrences, rename-tag-everywhere.
- **Advisory for vocabulary, gating for declared types.** The compiler
  gates *syntax* (§2.3 rule 10), never *vocabulary*: a well-formed but
  unregistered tag is not an error — it is a new symbol that joins the
  registry at the next compile. But the registry carries an optional
  **authored** layer of tag declarations, and declarations *are* enforced:
  a tag may be declared integer-valued or real-valued (and, in future,
  bounded), and a document that writes `^wink[0.5]` against an
  integer-declared `wink` fails to compile. Domain typing lives at compile
  time in the declaration — never in document syntax, which always writes
  plain scalars, intervals, and sets (§2.3 rule 2). On an integer-declared
  tag, an interval like `[1996,1998]` denotes the integers it contains.

## 4. Queries

Renown defines three query kinds, each with a *fixed* result policy suited
to its question. (For why other policy pairings lose, see §8.5.)

### 4.1 Written search — "where was tag `t` written?"

- Matches sequences whose **locally written** level-0 tags contain `t`.
  Inheritance is ignored entirely.
- Returns **all** written occurrences. No filtering is needed: inheritance —
  the thing that manufactures overlapping matches — is out of the picture.
  Matches overlap only when an author deliberately wrote the same tag at
  two nesting levels, which is signal, not noise.
- Modifier results are unambiguous: each match carries exactly the
  `(name, modifier)` pair as written.
- **Streamable.** A sequence's written tags are fully known at its own `>}`
  — no waiting on ancestors. An extractor can emit each match as soon as
  that sequence closes, with buffering bounded by the match itself.

### 4.2 Scope search — "what content is in scope of tag `t`?"

- Matches sequences whose **full inherited** tag set contains `t`
  (upward-closed, per §3.3).
- Returns **outermost only**: the set of maximal, mutually disjoint spans
  covering every character in scope of `t` — no overlap, no
  double-counting, by construction.
- Modifier aggregation: a span may collect `(wink, 2)` and `(wink, 5)` from
  different descendants. The result reports the full multiset, each pair
  with the descendant sequence that contributed it.
- Inherently **not streamable** — an outermost span cannot be emitted or
  excluded until it closes. This cost is intrinsic to the question, not the
  design.

### 4.3 Inspection — "what is the nature of this tag?"

- Takes a tag instance (typically found via written search) and returns its
  meta-tree; or, in reverse, finds instances whose meta-tree contains a
  given tag.
- Because meta-tags never inherit (§3.4 rule 3), inspection needs no
  closure machinery: the tree is read directly off the token where it was
  written.

### 4.4 Worked example

```renown
{<They have won ^punchline {<I have retreated from fishing {<forever ^deadpan>}>}. I shall retire {<to a writing life ^deadpan,posh>} now.>}
```

Containment tree, with written tags and full inherited tag sets:

```
S1  "They have won I have retreated from fishing forever.
     I shall retire to a writing life now."
 │      written: ^punchline         full set: {punchline, deadpan, deadpan, posh}
 ├── S2  "I have retreated from fishing forever"
 │    │      written: (none)        full set: {deadpan}
 │    └── S3  "forever"
 │               written: ^deadpan  full set: {deadpan}
 └── S4  "to a writing life"
             written: ^deadpan,posh full set: {deadpan, posh}
```

Query `^deadpan`:

- **Written search** → S3, S4 (the spans where the tag was written; two
  results from two annotations; streamable).
- **Scope search** → S1 only (the single maximal span in scope of
  `deadpan`; S2, S3, S4 are contained in it). Its aggregate reports
  `deadpan` twice, with provenance S3 and S4.

Query `^punchline`: both searches return S1 — the policies only diverge
when inheritance is in play.

Had S3 been written `{<forever ^deadpan(bone-dry2)>}`, **inspection** of
that instance would return the tree `deadpan ── (bone-dry, 2)` — while both
searches above would be entirely unchanged, since meta-tags are invisible
to sequence-level queries.

### 4.5 Modifier matching: exact and field modes

A query may carry a modifier on the queried tag (`^wink5`, `^wink[0,1]`),
matched in one of two modes. The modes are orthogonal to the query kinds —
written, scope, and inspection each work in either.

**Exact mode (default — fast).** The query modifier must equal the written
modifier under **canonicalization**, which collapses every singleton to a
scalar — `wink5` ≡ `wink[5]` ≡ `wink[5,5]` ≡ `wink{5}` — sorts and
dedupes sets (`{2,1,1}` ≡ `{1,2}`), and otherwise preserves type:
`{4,5}` (an enumeration) never equals `[4,5]` (a continuous interval),
and `[0,1)` never equals `[0,1]`. A query with no modifier matches every
instance of the name, whatever its modifier. Canonicalization is
deliberately *syntactic*: it never consults registry declarations, so on
an integer-declared tag (§3.5) `[0,1)` and `[0]` denote the same admitted
values yet do not exact-match — declared denotations are compared only in
field mode. Whether canonicalization should become declaration-aware is
unresolved (§10 item 7).

- Per-candidate test: O(1) comparison for canonicalized scalars and
  intervals; O(s) for enumerated sets of s members (canonicalization
  itself is O(s log s), paid once per token).
- Corpus-indexed: hash on `(name, canonical modifier)` — O(1) expected per
  probe, O(n) build, maintained for free by the registry compile pass
  (§3.5).
- Streamable wherever the underlying query kind is.

**Field mode (opt-in — powerful).** Both modifiers are read as sets of
reals — a scalar is its singleton, an absent modifier is the empty set —
and the instance matches iff the sets **intersect**. `^wink5` matches
`wink[4,6]`; `^wink[0,1]` matches every wink whose value or range touches
the unit interval; `^wink{4,5}` matches `wink[3,4]` (they share 4);
`^wink(0,1)` does not match `wink1` (exclusive bound) and no field query
matches an unmodified `wink` (empty set intersects nothing). On an
integer-declared tag (§3.5), intervals denote their integers before
intersecting.

- Per-candidate test: O(1) for scalars and intervals — scalar-in-interval
  is two comparisons, interval-overlap is endpoint arithmetic — and O(s)
  for an enumerated set of s members (each member tested against the other
  side), with s small in practice.
- Corpus-indexed: intersection is not an equality, so it cannot be
  hash-indexed. An interval tree over the k instances of the tag name
  answers a probe in O(log k + m) for m matches, after an O(k log k)
  build; without an index, a linear O(k) scan of the name's instances.
- Streamable wherever the underlying query kind is (the per-token
  predicate is O(1)).

The honest summary: neither mode refines the other. Field mode is more
powerful on *modified* instances (it sees through the value space) but
strictly blind on unmodified ones — an absent modifier is the empty set,
and the empty set intersects nothing — while a modifier-free exact query
matches every instance of the name. As relations on instances the two
modes are incomparable, so "field mode is the powerful mode" is true only
on the modified fragment of a corpus. The *complexity* gap between them
is modest — constant-versus-logarithmic probes, a hashable-versus-tree
index. Exact is the default not because field mode is expensive but
because equality is the right default meaning: you get exactly what you
wrote, and you opt into set semantics when you mean them.

## 5. Compiling renown → plain Markdown

The goal: remove every sequence delimiter and tag token, leaving
semantically clean Markdown with no trace of annotation.

Because the delimiters are self-identifying digraphs and renown resolves
above the Markdown parser (§2.3 rule 11), the compiler is a **plain,
single-pass token scan** over the raw stream — no entity detection, no
autolink or inline-HTML awareness. The pass: drop `{<` and `>}`, drop tag
tokens, collapse the whitespace they leave, unescape `\{<` `\>}` `\^`, and
skip all of this inside lexically-detected code regions (§2.3 rule 9).
Nesting adds no difficulty — the stripper needs only the lexer. O(n).

Strict delimiters and annotations (§2.3 rule 10) are what make the single
pass possible: the compiler never has to reinterpret a region
retroactively. An unclosed `{<`, a stray `>}`, or a malformed tag token is
a compile error with a location, not a repair problem — the earlier
fully-permissive design required an EOF-unwind pass to flip unclosed
regions back to literal text; that machinery is gone.

What remains genuinely careful:

1. **Error reporting quality.** The failure mode of a forgotten `>}` is an
   error pointing at a `{<` possibly far from the actual mistake (stack
   discipline blames the innermost unclosed open). Good compilers should
   report the full open-sequence stack, the way bracket matchers do.
2. **Text repair.** Removing `^wink5` from `store ^wink5 today` must yield
   `store today`, not `store  today`; a tag adjacent to punctuation
   (`{<salmon ^humor>}.`) must not detach the period; a sequence whose
   entire content is tags must collapse to nothing without leaving a blank
   line. Trivial individually; collectively they decide whether output
   looks hand-written.
3. **Irreversibility.** The compile is lossy by design — there is no
   round-trip.
## 6. Extracting sequences by tag

Implementation notes for the queries of §4:

1. **A full parse is mandatory.** Nested delimiters make renown
   non-regular: no regex or grep can pair each `>}` with its `{<`.
   The digraph delimiters keep the parse simple (§5), but it is still a
   stack-based parse, not a pattern match.
2. **Inheritance inverts the data flow.** A sequence's full tag set is not
   known until its closing `>}`, because any descendant opened after it can
   still contribute a tag. On each sequence close, the parser unions the
   child's `(name, modifier)` pairs into its parent — O(n·d) worst case
   for depth d *under this eager strategy*; the bound is a property of the
   strategy, not of the problem. A lazy representation (each sequence
   holds its own written pairs plus references to its children's sets)
   makes every close O(1) and defers the union cost to the moment a full
   set is materialized. Written search escapes the cost entirely; scope
   search cannot escape the *waiting* (§4.2), whichever strategy pays for
   the union.
3. **Malformed input never reaches extraction.** Strict parsing (§2.3
   rule 10) means a document with an unbalanced delimiter or malformed
   token does not compile; queries operate only on documents that parse.
   Extractors need no partial-tag-set or mid-repair semantics at all.
4. **Modifier indexes.** Exact-mode matching (§4.5) rides a hash index on
   `(name, canonical modifier)`; field mode needs an interval tree per tag
   name. Both are byproducts of the same compile pass that regenerates the
   registry (§3.5) — build costs O(n) and O(n log n) respectively, probe
   costs O(1) expected and O(log k + m).

## 7. Pros, cons, and guarantees

### 7.1 Pros

- **Typed superset with a no-corruption guarantee.** Every Markdown
  document free of the unescaped delimiter digraphs (outside
  renown-recognized code) and of the escape sequences is valid renown and
  compiles to itself (`AT&T`, `a < b`, `&amp;` are all just text). The
  qualifications are stated exactly in §2.3 rule 10; the half that holds
  without qualification is that no document is ever silently mangled:
  compile faithfully or fail loudly are the only outcomes.
- **Trivially compilable.** The token scan of §5 needs no Markdown-aware
  lexing and no repair passes; graceful degradation to plain Markdown is a
  single-pass strip, not a parse.
- **Fail-fast annotations.** Inside sequences, parsing is strict: a
  malformed tag token, an unbalanced parenthesis, or a forgotten `>}` is a
  compile error at a location — annotation typos surface immediately
  instead of shipping as silently-degraded prose. Parenthesized trees
  amplify this: most slips break balance, so they error rather than
  building a different valid tree.
- **Sparse by default.** Only annotated spans pay a syntax cost — unlike
  tag-everything formats where every element is wrapped.
- **True span scope + nesting.** Can express "this clause inside this
  punchline is deadpan," which flat per-sentence tagging cannot.
- **Tags are first-class.** The meta-tree gives annotations their own
  annotation space — "the nature of the happiness" is expressible — without
  contaminating sequence-level queries.
- **Inline, not standoff.** Annotations travel with the text; there is no
  external index of character offsets to keep synchronized under edits.
- **Cheap parameterization, real fields.** `^wink5` attaches a scalar with
  two extra characters, while the bracket and brace forms extend to true
  reals, intervals, and enumerated sets — `^wink[-1,1]`,
  `^sweetness[0,1)`, `^vintage{1996,1998}` — so a tag can carry a field,
  not just a level, with no attribute syntax. Domain typing (integer vs
  real) is a registry declaration, never a spelling difference (§3.5).
- **Purpose-built queries.** Written, scope, and inspection queries each
  have one fixed, non-overlapping result policy — no double-counting
  hazard, and written search is streamable. Modifier matching is
  two-tier: exact (canonical equality, hash-fast, default) and field
  (set-intersection, interval-tree-indexed, opt-in), so query power is
  priced explicitly (§4.5).

### 7.2 Cons

- **Non-local semantics.** Because of upward inheritance, you cannot know a
  sequence's full tag set by reading its opening — a tag ten nested levels
  deep changes the outermost sequence's meaning. Human readers and
  streaming scope-extractors both pay for this.
- **Dense tag tokens.** `^wink(happy4(flirtatious3),curious5)` packs a
  three-level tree into one unbroken token. The parentheses make the shape
  visible and self-checking, but deep trees are still a lot to scan;
  editor tree-preview tooling (§3.5) still earns its keep at depth ≥ 3.
- **Residual silent failure modes.** Strictness catches malformed syntax
  and misplaced delimiters, but *valid-but-wrong* input still degrades
  silently: a comma placed inside instead of outside a parenthesis
  (`^wink(a,b)` vs `^wink(a),b`) builds a well-formed tree of the wrong
  shape, `{4,5}` (two numbers) and `[4,5]` (every real between them) are
  one bracket-shape apart, and a misspelled tag name is, to the *grammar*,
  a well-formed new symbol — the compiler cannot reject it, though the
  registry lint (§3.5) flags it as a near-miss the moment it is written.
  The registry and linting remain load-bearing for everything the grammar
  cannot see.
- **Numeric-only modifiers.** Real scalars, intervals, and finite sets,
  but no strings, enums, or units — non-numeric parameters must be encoded
  as meta-tags. The bare (bracketless) form is unsigned integers only
  (§2.3 rule 2).
- **Whitespace scars.** Removing tag tokens leaves gaps that must be
  repaired by the collapsing rule; punctuation adjacency needs care (§5
  item 2).
- **Regex-hostile.** Nested sequences form a non-regular language;
  grep-style tooling cannot correctly answer renown queries.
- **Residual digraph collisions.** `{<` and `>}` are not literally
  impossible in the wild — Hugo shortcode documentation (`{{<` … `>}}`)
  contains both as substrings — and under strict delimiters such a
  document *fails to compile* until the digraphs are escaped. This is the
  price of the no-corruption guarantee: the exception is loud, located,
  and mechanically fixable, but it exists. Such content mostly lives in
  code fences, which are exempt — but the exemption is lexical (rule 9)
  and does not extend to CommonMark's indented code blocks or to fences
  nested inside blockquotes and lists, so a digraph in those mundane
  contexts also fails the compile (§2.3 rule 10, §10 item 5). The
  collision class is therefore not limited to templating exotica.

### 7.3 Named guarantees

Everything in this section is already true of the language as specified
in §§2–6 — nothing here adds a feature. These are the properties a user
or implementer can *rely on*, stated as named, checkable claims with the
reason each holds. Several carry standard names from mathematics; the
names are given because they connect the design to known results, not as
decoration.

- **G1 — Canonical scope answers (laminarity).** Because sequences nest
  but never partially overlap (rule 7), the spans of a document form a
  *laminar family*, which is exactly the condition for containment to be
  a forest — and in a forest, the ancestors of any sequence form a single
  chain. That chain property is why scope search (§4.2) has a *unique*
  answer: the set of sequences in scope of a tag is upward-closed, so
  each has exactly one maximal ancestor in the set, and distinct maximal
  elements have disjoint spans. This is a theorem whose hypothesis is
  rule 7, not an ergonomic preference: in annotation models that permit
  partial overlap, an in-scope element can have several incomparable
  maximal ancestors and "the content in scope of t" has no canonical
  answer (§7.4).
- **G2 — The incremental algorithm is exact.** The on-close
  child-into-parent union of §6 computes precisely the full tag set of
  §3.3 — the subtree sum equals the down-set sum because, in a laminar
  family, a sequence's children partition its proper descendants. The §6
  algorithm is not an approximation of the semantics; it *is* the
  semantics, computed incrementally.
- **G3 — Provenance is recoverable (Möbius inversion).** A sequence's
  written tags equal its full tag set minus the multiset sum of its
  children's full sets, so the written assignment and the full-set
  assignment are mutually definable — neither carries more information
  than the other. (This is Möbius inversion on the containment forest,
  where every interval is a chain.) Consequences: written search and
  scope search are two coordinates of one structure, not two data models;
  and the provenance requirement of §3.3 is an indexing obligation, never
  extra semantic state.
- **G4 — The indexing dichotomy is principled.** Exact-mode matching is a
  decidable *equivalence relation* — that is what entitles it to
  canonical forms, and canonical forms are what hash keys are. Field-mode
  matching is symmetric but neither transitive (`[0,1]` meets `[1,2]`
  meets `[2,3]`, yet `[0,1]` misses `[2,3]`) nor reflexive on absent
  modifiers — a *tolerance relation*, which is why it cannot be
  hash-indexed and a geometric index (the interval tree of §4.5) is
  required, not merely convenient. The two-tier design of §4.5 is the
  algorithmic shadow of this distinction.
- **G5 — Matching is decidable, and stays decidable inside a known
  boundary.** Modifier denotations — points, intervals, finite unions —
  are exactly the subsets of ℝ definable in the ordered structure
  (ℝ, <), and quantifier elimination for that structure is the real
  reason every field-mode test reduces to a constant number of endpoint
  comparisons. This also states the safe evolution boundary: modifier
  extensions that stay within an o-minimal expansion of the reals (e.g.
  semialgebraic values) keep matching decidable; extensions that leave it
  forfeit that for free.
- **G6 — The two annotation spaces cannot leak (erasure invariance).**
  Replace every meta-tree in a document by its bare `(name, modifier)`
  root: no written-search or scope-search answer changes, and inspection
  answers depend only on the single token inspected. Meta-tags are
  therefore *provably* invisible to sequence-level queries — the
  separation argued for in §8.4 is a checkable property of the semantics,
  not a convention implementations are asked to respect.
- **G7 — Streaming bounds, in both directions.** Written search admits a
  one-pass extractor that emits each match at its sequence's own `>}`,
  with buffering bounded by the match and the open stack. Scope search
  provably does not: for any prefix ending inside an open sequence not
  yet carrying `t`, two valid completions exist — one writing `^t` just
  before the close, one not — that agree on the prefix and disagree on
  whether that sequence is an answer, so *no* correct algorithm can emit
  or exclude an outermost span before its closing delimiter. The §4.2
  "intrinsic" claim is thus a lower bound on emission latency, and only
  that: it says nothing about memory when answers are reported as
  offsets rather than text.
- **G8 — Declaration monotonicity (the gradual guarantee).** Order
  registry declaration sets by inclusion: removing declarations never
  breaks a compiling corpus, and adding one fails exactly the documents
  that violate it. This is the formal content of "typed" on the
  declaration axis — the property a user relies on when tightening a
  vocabulary incrementally — and it is a real constraint on future
  registry features: any extension that lets declarations *reinterpret*
  documents (say, renaming tags) would break it, and should be rejected
  on those grounds.
- **G9 — Exactly one pushdown.** The delimiter skeleton embeds balanced
  brackets, so renown is not regular and no regex answers its queries
  (§6) — but it is *deterministic context-free*: one stack, one character
  of lookahead (§2.2), no backtracking. That upper bound is the floor
  under the single-pass O(n) compile of §5 and its located errors, and it
  explains the error model's shape: a stray `>}` is caught online, an
  unclosed `{<` only at end of input — the two ways a deterministic
  pushdown run can die.

### 7.4 Position and open ground

The guarantees above are not free-floating: each stakes out a position in
a problem space other systems already inhabit, and several open ground
that renown is well placed to explore. Named plainly:

- **The overlap problem (document theory).** Two decades of markup
  research — TEI Guidelines ch. 20, GODDAG, TexMECS, LAF/GrAF — wrestle
  with annotations that partially overlap, and pay for that generality
  with the loss of canonical query answers. Renown takes the opposite
  position *knowingly*: rule 7 forbids partial overlap, and G1 is the
  payment received — every scope query has one answer, by theorem. This
  is a trade, not a win: renown cannot express genuinely overlapping
  structure (verse-versus-syntax layers, conflicting editorial
  hierarchies). What it offers that literature is the precise statement
  of what laminarity buys, for systems free to choose it.
- **Standoff desynchronization (corpus annotation).** NLP annotation
  pipelines that store character offsets beside the text (standoff
  markup) famously desynchronize the moment the text is edited. Renown's
  annotations are inline — they travel with the words through every edit
  — and G7 says the streaming cost of that choice is confined to scope
  search, where it is intrinsic to the question. Inline, laminar,
  query-canonical annotation is a viable answer to offset drift wherever
  laminarity is acceptable.
- **Vocabulary drift (tagging systems at large).** Folksonomies and
  note-tool tag systems fight the same `rhythm`/`rhthym` decay that
  motivated §3.5, usually by either rejecting unknown tags (rigid) or
  accepting everything forever (drift). The registry's
  coin-freely-declare-later architecture is gradual typing for
  vocabularies, and G8 is its migration guarantee: discipline can be
  added one declaration at a time without ever breaking the corpus
  retroactively. The pattern transfers to any open-vocabulary system.
- **A query algebra, waiting.** Scope search for a single tag is the
  attribute-extent operation of formal concept analysis, and the same
  Galois connection that defines it yields conjunctive queries ("in
  scope of `t₁` *and* `t₂`") with no new machinery. A compositional
  query language over written/scope/inspection atoms is therefore open
  ground with its foundations already poured. A genuinely open question
  sits behind it: renown corpora only ever produce contexts whose
  extents are up-sets of a forest — which concept lattices are
  realizable under that constraint is, to our knowledge, unsolved.
- **Scale-typed measurement.** The registry's declaration layer (§3.5)
  currently types domains (integer vs real). Measurement theory says the
  natural next declaration is *scale type* — ordinal, interval, ratio —
  which would license exactly the arithmetic a tag's values support and
  forbid the rest at compile time. This is a pointer, not a feature of
  v0.7; it is developed as a proposal in the companion document on
  probabilistic modifiers.
- **The honest statistical interface.** Renown's core semantics involves
  no vector spaces. But the multiset of tags in scope of a sequence
  embeds canonically into a real coordinate space (count each
  `(name, modifier)` pair), and that bag-of-tags embedding — a monoid
  homomorphism, nothing more — is the correct, minimal interface for any
  downstream statistical or embedding layer. Systems wanting ML on top
  of renown should consume that interface rather than reinterpret the
  semantics.

## 8. Design rationale

This section records the reasoning that produced renown, in roughly the
order the design evolved. Each decision is stated with the alternative it
displaced and why.

### 8.1 Origins: three ways to write the same report

Renown began as a comparison of three representations of one annotated
document (a fisherman's weekly report):

1. **Plain Markdown** — maximally human-readable and structurally
   parseable (headings give hierarchy and order), but semantically opaque:
   tone, rhetorical function, and rhythm existed only in the reader's
   head. Machines could recover the *structure* but none of the *meaning*.
2. **Pseudo-JSON with trailing tags** — every sentence annotated; the
   richest explicit metadata of the three, but unreadable as prose,
   unparseable by standard parsers (unquoted keys and values), ambiguous
   about span boundaries (punctuation drifted in and out of tagged spans),
   and its free-text vocabulary drifted within a single document
   (`rhythm` vs `rhthym`). Exhaustive annotation also proved the wrong
   default: most text needs no tags.
3. **A proto inline-span notation** — Markdown ergonomics with bracketed,
   optionally-tagged spans. The best ceiling of the three, but its
   delimiters were unbalanced and inconsistent, and its conventions
   existed nowhere but in the examples.

The conclusions became renown's design goals: annotation must be
**span-scoped** (a tag applies to exactly the wrapped words, not "the
preceding sentence" by convention), **opt-in** (absence of a tag means
nothing notable, not "not yet annotated"), **inline** (no standoff offsets
to desynchronize under edits), and **formally specified** (a grammar with
fixed vocabulary discipline, not a habit). The language was first drafted
as "taro" and renamed renown when its defaults were rebuilt.

### 8.2 Why `{<` … `>}`

The first draft used `<` … `&`, which forced the compiler to disambiguate
its delimiters from Markdown's own uses of those characters (inline HTML,
autolinks, entities) and made any parsing leniency dangerous — prose like
`a < b & c` would silently parse as a sequence. Replacement criteria: no
CommonMark meaning, near-zero prose frequency, multi-character
(self-identifying), visually directional, typable.

| Delimiters | Verdict |
|---|---|
| `<` … `&` | Fails on Markdown meaning and prose frequency |
| `{<` … `>}` | **Adopted** — meets all five criteria |
| `{{` … `}}` | Collides with Jinja/Hugo/Handlebars whenever templating is discussed outside code |
| `⟨` … `⟩` | Collision-free but not typable without editor substitution |
| Pandoc `[text]{.tag}` | Free tooling, but `[` reintroduces link ambiguity — the exact problem being solved |

The digraphs are what make strict delimiters affordable (§8.6): because
`{<` and `>}` are believed to have near-zero natural frequency — an
estimate from inspection and one adversarial example, not yet a corpus
measurement (§10 item 10) — treating every unescaped occurrence as
committed structure, with compile failure when unbalanced, should almost
never collide with real prose, and each collision is trivially escaped.

### 8.3 Why tags inherit upward, carrying only the pair

A tag describes the span it wraps, and any span containing that span
contains the described content — so a tag on a nested sequence tags every
containing sequence, and the set of sequences carrying a tag is
upward-closed. That closure is what makes scope search's question ("all
content in scope of `t`") well-posed, with a unique set of maximal
disjoint spans as its answer.

Inheritance carries only the `(name, modifier)` pair, and implementations
must be able to answer, per pair, whether it was written or inherited (and
where) — recoverable from the full sets themselves (§7.3, G3), so a
stored flag is an optimization, not an obligation. Both choices exist to
serve the query model: provenance is what lets written and scope search
coexist over one parse, and pair-only propagation is what keeps meta-tags
out of content queries (§8.4).

### 8.4 Why meta-tags are a second annotation space

Treating a tag instance as a one-word sequence in **tag space** lets
annotations be annotated — "the nature of the happiness" is expressible —
without inventing new machinery. Two boundaries keep this sane. Meta-tags
never join a text sequence's tag set, because they describe the *tag*,
not the *text*: a curious flirtation is the nature of the happiness, and
should be discoverable by anyone inspecting the `wink` instance — but it
is not a first-class citizen for someone looking at the sequence `wink`
modifies. And meta-tags do not inherit, which keeps inspection queries
closure-free: a meta-tree is always read directly off the token where it
was written.

### 8.5 Why fixed query policies

A single search with a configurable closure policy (all / outermost /
innermost) forces every consumer to understand inheritance. The fixed
pairing is better because the alternatives are degenerate: *inherited +
innermost* is nearly identical to written search (it differs only by
dropping matches that have a writing descendant — a distinction nobody
asks for), and *inherited + all* returns overlapping nested spans that
double-count text (useful only as a debug view of the raw upward closure).
Written = provenance, scope = coverage, inspection = nature; each question
gets exactly one answer shape.

### 8.6 Why strict delimiters, strict annotations, permissive prose

The strictness model went through three stances:

1. **Fully permissive** (everything degrades to literal text, unclosed
   `{<` repaired retroactively at EOF): universal validity, but it paid
   twice — the compiler needed an EOF-unwind repair pass, and a document
   containing accidental delimiter pairs would be silently reinterpreted
   rather than rejected. Silent corruption is worse than an error.
2. **Permissive outside, strict inside**: killed the repair pass and made
   annotations fail-fast, but left an asymmetry — a stray `>}` outside a
   sequence still passed silently as prose, even though an author who
   typed a close delimiter almost certainly meant one.
3. **Final: delimiters strict everywhere, prose permissive, annotations
   strict.** A digraph is always either structure or an error, never a
   guess. Prose — everything that is not a delimiter or an annotation —
   passes through untouched, which is what keeps the superset guarantee.
   Annotations are code, and code is compiled or rejected.

The resulting guarantee has two halves: every Markdown document free of
the unescaped digraphs (outside renown-recognized code) and of the escape
sequences compiles to itself — a decidable exception set, believed small
though not yet measured, and mechanically fixable — and, unconditionally,
no document is ever silently mangled. Strictness is also what makes the
compiler a single pass (§5).

### 8.7 Why parenthesized trees

Meta-tag trees were first encoded linearly with a level cursor: `^`
descended, `,` stayed, `;` climbed. It worked, but the tree shape was
invisible — `,` and `;` differ by one dot while producing entirely
different trees, `;` carries the wrong connotation (statement-end, not
climb), and a surplus semicolon silently promoted a meta-tag to a
sequence tag. Alternative climb characters were surveyed (`..` was the
best, borrowing the "up one level" of file paths) before concluding the
character was not the problem — the *cursor model* was, because any
linear encoding keeps the tree invisible. Parentheses are the one tree
syntax every reader already knows, they read as function application
(meta-tags as the parameters of a tag — which is the semantics), and
under strict parsing they are self-checking: most slips break balance and
error instead of building a different valid tree. The climb operator, its
counting, and its promotion hazard all disappeared with the change.

### 8.8 Why modifiers are scalars, intervals, and explicit sets

The modifier grammar evolved in four steps:

1. **A single digit 0–9** — resolved early to any unsigned integer,
   because the grammar could not be widened later without changing the
   meaning of already-written tokens like `wink55`.
2. **Reals and ranges**, in standard mathematical interval notation —
   brackets inclusive, parentheses exclusive — rather than an invented
   one. Degenerate empties (`(0)`, `(1,1)`, `[1,0]`) are errors. The
   reuse of `(` between exclusive bounds and meta-trees is resolved by
   one character of lookahead (§2.2): a tag name must start with a
   letter, a number cannot.
3. **An integer-range shorthand `[4-5]` was tried and removed.** It
   collided with hyphen-bearing tag names and negative bounds (a hyphen
   cannot double as a minus sign), and it made a categorical distinction
   — discrete versus continuous — hang on one near-invisible character
   (`[4-5]` vs `[4,5]`).
4. **Explicit sets in brace notation** replaced it: `{4,5}` enumerates
   exactly its members, is standard mathematics, and is visually distinct
   from the interval brackets. Collections are always written out, never
   abbreviated. Whether a tag is integer-valued or real-valued is a
   *declaration* in the registry, enforced at compile time — a property
   of the tag, never a per-document spelling difference.

Throughout, the bare form (`^wink5`) survives as sugar for the common
case, restricted to unsigned integers so it can never collide with
hyphenated names or prose periods: annotations should cost little when
the author wants little.

### 8.9 Why the sequence stack lives above the block parser

Sequences annotate *meaning*, and meaning does not stop at layout
boundaries — a punchline can span a heading; a theme can span three
paragraphs. Putting the sequence stack above Markdown's block parser lets
spans cross any block structure, and it keeps the compiler a raw-stream
token scan (renown resolves first; Markdown parses the stripped output).
The costs are accepted: the renown layer must detect code regions
lexically (fences and backtick runs) since no Markdown parse tree exists
yet, and the rendering of block-spanning span *text* is an open question
(§10).

### 8.10 Why a per-user registry, and why declarations gate

Vocabulary is deliberately open — the dynamic-language trade: a new tag
costs nothing to coin, and discipline comes from a feedback loop (a
generated index powering lint, autocomplete, hover, rename) rather than
rejection. This is what the original pseudo-JSON experiment lacked: its
`rhythm`/`rhthym` drift was unfixable because no tool knew the
vocabulary. The registry is per-user, not per-document, because a
vocabulary is a personal (or team) asset spanning a corpus.

Declarations are the one authored, *gating* layer: a tag may be declared
integer- or real-valued, and violations fail the compile. This completes
the "typed" in typed superset — structure is gated by grammar, domains by
declarations, vocabulary by nothing.

### 8.11 Why two-tier modifier matching

Set-valued modifiers invite set-valued queries, but the two natural
matching semantics have different costs: equality is hashable (O(1)
probes after canonicalization), intersection is not (interval trees,
O(log k + m), or linear scans). Rather than pick one meaning, renown
fixes two modes and prices them explicitly: exact (canonical equality,
the default — you get what you wrote) and field (set intersection,
opt-in — power when you mean it). Per-candidate tests are constant-time
in both; only the index structure differs, so offering both is cheap.

## 9. Teaching renown to an AI agent

Two distinct problems, deliberately kept separate: making an agent
*enforce* the spec deterministically, and making an agent *understand* it.
The failure mode to design against is conflating them — asking a
probabilistic model to do a parser's job, or handing a model a parser and
assuming it therefore understands the language.

### 9.1 Deterministic enforcement: the agent drives tools, never judges

An LLM must never be the arbiter of validity. Enforcement is delegated to
executable artifacts the agent invokes:

1. **A reference implementation** with three entry points — `check`
   (validate, exit code + structured errors), `compile` (emit stripped
   Markdown), `query` (written/scope/inspection with exact/field
   matching, emitting JSON). Validity is an exit code, not a judgment.
2. **A machine-readable error taxonomy** with stable codes and locations
   — e.g. `RN001 unclosed-sequence` (with the full open-stack, §5),
   `RN002 stray-close`, `RN003 malformed-tag-token`, `RN004
   malformed-modifier`, `RN005 empty-set`, `RN006 domain-violation`,
   `RN007 unbalanced-meta-tree`. Stable codes let an agent map error →
   repair deterministically, and let repairs be tested.
3. **A conformance corpus**: golden files pairing valid documents with
   their canonical parse (as JSON: the sequence tree, per-sequence
   written/inherited tag sets, meta-trees) and invalid documents with
   their expected error codes. The corpus is simultaneously the
   enforcement oracle, the regression suite for implementations, and —
   see below — teaching material.
4. **A canonical AST schema** (JSON) so downstream agents consume
   structure, never re-derive it from raw text.

The agent's enforcement loop is then mechanical: run `check`, read
structured errors, apply the mapped repair, re-run until exit 0 — the
same loop it would use with any compiler, requiring no linguistic
judgment about renown at all.

### 9.2 Representation for understanding

For an agent to *author* renown, choose tags well, or design queries, it
needs the concepts, not the grammar dump. The spec should be repackaged
for model consumption in layers:

1. **A one-paragraph mental model**, first: "Renown is Markdown plus
   spans. `{<`…`>}` wraps a span; `^`-words inside it are tags; tags form
   parenthesized trees; tags flow upward to enclosing spans, meta-tags
   don't. Prose is data, annotations are code: prose is never rejected,
   annotations always compile or error." Most working decisions need only
   this.
2. **Contrastive example pairs** for each concept — minimal pairs that
   differ by one character with different meanings (`^wink(a,b)` vs
   `^wink(a),b`; `{4,5}` vs `[4,5]` vs `(4,5)`; `^wink5` matching
   `wink[4,6]` in field mode but not exact mode), and valid/invalid pairs
   keyed to error codes. Contrast teaches boundaries better than prose
   rules, and the pairs come free from the conformance corpus.
3. **Worked input→output quadruples**: renown source → parse tree →
   compiled Markdown → query results for the same document (the §4.4
   example is the template). Seeing all four views of one document is
   what conveys that written/scope/inspection are views over one
   structure.
4. **An explicit misconception list**, enumerated as
   misconception → correction: "meta-tags make the sequence searchable
   by that tag" → they never do (§3.4); "inheritance copies the
   meta-tree" → pair only (§3.3); "a stray `>}` is literal" → compile
   error (§2.3 rule 10); "an interval on an integer tag is an error" →
   it denotes its integers (§3.5). These are the errors a capable model
   makes after a naive read — enumerate them rather than hoping the spec
   implies them.
5. **Packaging**: a compact cheat sheet (the mental model + decision
   rules + the pair table) small enough to sit in context; the full spec
   held for retrieval; the reference CLI exposed as tools. Understanding
   is then *measured*, not assumed, with a held-out quiz derived from
   the conformance corpus — predict the parse, predict the error code,
   predict the query result — before the agent is trusted to author or
   review renown unsupervised.

The division of labor, stated once: the parser does everything decidable
(validity, canonicalization, matching); the agent does everything the
parser cannot (choosing spans worth annotating, naming tags, deciding
what a modifier should mean, repairing from structured errors, designing
queries). Teach the model the concepts; give it the tools for the rest.

## 10. Open questions

1. The registry (§3.5) needs a concrete tooling spec: file format, storage
   location, what "the user's corpus" means across projects, the
   declaration syntax for typed tags, and the LSP surface for autocomplete
   and linting.
2. Modifier conflict presentation: scope search reports the full aggregate
   multiset with provenance (§4.2); whether tooling should also offer a
   default scalar reduction (max? innermost?) per tag is left to
   implementations for now.
3. Rendering semantics of block-spanning sequences: a sequence may cross
   block boundaries (§2.3 rule 11), so its *text* can include heading and
   list markup. Whether queries should return that text raw, stripped, or
   as rendered Markdown fragments is left to implementations for now.
4. ~~Query semantics over range modifiers?~~ **Resolved by §4.5**: two
   orthogonal matching modes — exact (canonical equality, hash-indexed,
   the default) and field (set-intersection, interval-tree-indexed,
   opt-in). `^wink5` matches `^wink[4,6]` in field mode only.
5. Rule 9's code detection is lexical (fence lines, backtick runs) and
   does not cover two CommonMark code contexts: indented code blocks and
   fences nested inside container blocks (blockquotes, lists), whose
   fence lines carry container prefixes. A digraph in those regions
   fails the compile loudly rather than being exempt, which narrows the
   compiles-to-itself claim (§2.3 rule 10). Should the lexical scan be
   extended to cover them — and if so, the spec must state the scan's
   exact line grammar, since the guarantee is only as strong as the
   alignment between renown's "code" and CommonMark's.
6. A sequence may span a code region (rule 11 plus rule 9). The intended
   reading is recoverable — the code's text belongs to the sequence's
   text, and `^`-words inside it stay literal per rule 9 — but §3.1
   never says so, and no worked example exercises it. The interaction
   should be specified with an example.
7. Exact-mode canonicalization is syntactic and never consults registry
   declarations (§4.5), so on an integer-declared tag `[0,1)` and `[0]`
   denote the same values without exact-matching, while field mode
   compares their declared denotations. Should canonicalization become
   declaration-aware on declared tags, or is the intensional reading
   correct as a matter of design? The two subsystems currently answer
   "what is a modifier on a declared tag?" differently.
8. Rule 4's token-continuation conditions are stated as if tokenization
   were context-free, but commas behave differently inside a modifier's
   brackets than in a tag tree — the lexer is modal (in-tree vs
   in-modifier), and the spec should own that state machine explicitly
   before a reference implementation freezes it by accident.
9. The grammar admits `-0` and `-0.0`; canonicalization presumably
   identifies them with `0`, but no rule says so. One line, to be
   written.
10. The claim that the delimiter digraphs have near-zero natural
    frequency (§8.2) is an estimate, not a measurement. It should be
    substantiated with a corpus study — occurrence rates of unescaped
    digraphs outside code per corpus (encyclopedic prose, GitHub
    Markdown, personal notes), the fraction of documents affected, and
    the incidence of the rule-9 gaps of item 5 — since the strictness
    design of §8.6 prices its trade on exactly this number.
