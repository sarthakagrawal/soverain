# Taro: A Typed Superset of Markdown

**Status:** Draft v0.1
**Purpose:** Define taro, a markup language that extends Markdown with inline, span-scoped, nestable semantic annotations ("sequences" and "tags").

---

## 1. Overview

Taro is Markdown plus one construct: the **tagged sequence**. A sequence is a
span of words wrapped between `<` and `&`. Inside a sequence, any word
beginning with `^` is a **tag** attached to that sequence rather than part of
its text. Everything that is not a sequence delimiter or a tag is ordinary
Markdown and renders as such.

Design goals:

- **Opt-in annotation.** Untagged text is just Markdown. A document with zero
  sequences is (almost — see §6) a valid taro document.
- **Span scope.** A tag applies to exactly the wrapped words, not "the
  preceding sentence" or "this line."
- **Human-typable.** Two delimiter characters and a sigil; no closing-tag
  names, no quoting, no escaping in the common case.
- **Compilable.** Stripping all taro syntax from a document yields a plain
  Markdown document.

## 2. Syntax

### 2.1 Tokens

| Token | Form | Meaning |
|---|---|---|
| Sequence open | `<` | Begins a sequence |
| Sequence close | `&` | Ends the innermost open sequence |
| Tag token | `^name`, `^name` + integer, tree tokens `^a,b`, `^a^b`, `^a^b;c` | Attaches a tree of tags: level 0 to the enclosing sequence, deeper levels to the tag one level up |
| Escape | `\<` `\&` `\^` | Literal `<`, `&`, `^` |

### 2.2 Grammar (EBNF)

```ebnf
document   ::= element* ;
element    ::= text | sequence | escape ;
sequence   ::= "<" seq-item* "&" ;
seq-item   ::= text | tag-token | sequence | escape ;
tag-token  ::= "^" tag ( tag-sep tag )* ;
tag-sep    ::= "^" | "," | ( ";" )+ ;
tag        ::= tag-name modifier? ;
tag-name   ::= letters ( "-" letters )* ;
letters    ::= ( "a" … "z" )+ ;
modifier   ::= "0" | nonzero digit* ;
nonzero    ::= "1" … "9" ;
digit      ::= "0" … "9" ;
escape     ::= "\<" | "\&" | "\^" ;
text       ::= any run of characters containing no unescaped "<", "&", or "^"-word ;
```

A tag token is a serialized **tree** of tags. Each tag sits at a level:
level-0 tags attach to the enclosing sequence; a tag at level n+1 is a
**meta-tag** on its level-n parent (§3.4). The separators walk the tree:
`^` *descends* (the next tag is a child of the previous tag), `,` *stays*
(sibling of the previous tag), and `;` *climbs* (each semicolon pops one
level; the next tag is a sibling at the popped-to level).

### 2.3 Rules

1. **Tag alphabet.** Tag names use only the 26 lowercase ASCII letters, with
   single hyphens permitted between letter runs (`^poetic-rhythm` is valid;
   `^Poetic`, `^-wry`, `^dead--pan`, `^naïve` are not).
2. **Modifier.** A tag may be immediately followed by a modifier: any
   non-negative decimal integer with no leading zeros (`^wink5`, `^wink55`,
   `^wink0`; not `^wink05`). The modifier parameterizes that tag *for that
   sequence*; its meaning is defined per tag, not by taro. By convention,
   modifiers should stay in `0`–`9` — single-digit scales read best — but the
   grammar accepts any magnitude.
3. **Word boundary.** A tag token must stand alone as a word: preceded and
   followed by whitespace or a sequence delimiter. `foo^bar` contains no tag.
4. **Separators.** Within a token, a `,` or a run of `;` continues the token
   only if immediately followed by a lowercase letter; otherwise the token
   has already ended and the punctuation is ordinary prose
   (`<hello ^wry, friends&` has one tag, `wry`, and the comma stays in the
   text). The letter-adjacency rule is what allows multi-level climbs like
   `;;curious` to lex as one token.
5. **Tag trees.** A token encodes a tree via a level cursor: `^` descends,
   `,` adds a sibling, each `;` climbs one level. Level-0 tags attach to the
   sequence; deeper tags are meta-tags on their parent (§3.4). Worked
   contrasts, all tagging a sequence with `wink`:
   - `^wink^happy4^flirtatious3;curious5` — `wink` has meta-tags
     `(happy, 4)` *and* `(curious, 5)`; `happy` has meta-tag
     `(flirtatious, 3)`. The `;` climbs from flirtatious's level back to
     happy's level.
   - `^wink^happy4^flirtatious3,curious5` — `wink` has meta-tag `(happy, 4)`;
     `happy` has *both* `(flirtatious, 3)` and `(curious, 5)`. The `,` keeps
     curious on flirtatious's level.
   - `^wink^happy4^flirtatious3^curious5` — a chain: `wink` ← `happy` ←
     `flirtatious` ← `curious`, each the sole meta-tag of the one before.

   Semicolons never climb above level 0; surplus pops are ignored
   (permissive). A `^`-word that fails to parse as a tag token is literal
   text.
6. **Tag placement.** Tag tokens may appear anywhere inside their sequence:
   `<to the store ^wink5 today&` and `<to the store today ^wink5&` are
   equivalent. Tag tokens are removed from the rendered text.
7. **Nesting.** Sequences nest arbitrarily. `&` always closes the *innermost*
   open sequence (stack discipline). Sequences may not partially overlap.
8. **Tags outside sequences.** A `^`-word outside any sequence is literal
   text. (Permissive parsing is normative — see rule 10.)
9. **Code is exempt.** Inside Markdown code spans and fenced code blocks, `<`,
   `&`, and `^` are always literal. Taro syntax is not recognized there.
10. **Balance (permissive is normative).** A `&` with no open sequence is
    literal text. A `<` whose sequence is never closed is, at end of
    document, reinterpreted as literal text — along with any `^`-words that
    only counted as tags because of it. Malformed taro is therefore never a
    parse error: **every Markdown document is a valid taro document.** Strict
    diagnostics are the job of linters and the tag registry (§3.5), not the
    parser.

### 2.4 Worked example

```taro
I went <to the store ^wink5 today&
```

- Sequence text: `to the store today`
- Tags: `wink` with modifier `5`
- Rendered Markdown: `I went to the store today`

With tag trees:

```taro
I went <to the store ^wink5^kind,friendly^platonic9 today ^brisk,upbeat2&
```

- Sequence text: `to the store today`
- Sequence (level-0) tags: `(wink, 5)`, `brisk`, `(upbeat, 2)`
- Tag tree of the first token:

  ```
  wink5 ─┬─ kind
         └─ friendly ── platonic9
  ```

  `kind` and `friendly` are meta-tags on `wink`; `(platonic, 9)` is a
  meta-tag on `friendly` (the `^` after `friendly` descended from it).
- Rendered Markdown: `I went to the store today`

The sample weekly report, in valid taro:

```taro
# weekly_report
## Monday
<I sold a salmon ^poetic-rhythm&.
## Tuesday
I sold 2 salmon.
## Wednesday
Unfortunately, a raven stole all 3 salmon.
## Thursday
<They have won ^punchline <I have retreated from fishing ^deadpan&.
<I shall retire to a writing life now ^posh ^comedy&.&
```

## 3. Semantics

### 3.1 Sequences

A sequence denotes a contiguous span of document text that carries metadata.
Its **text** is the concatenation of its non-tag content (including the text
of nested sequences), with whitespace left behind by removed tags collapsed
to a single space.

### 3.2 Tags and modifiers

A sequence's **tag set** is a multiset of `(name, modifier?)` pairs. Multiple
tags on one sequence are allowed (`<... ^posh ^comedy&`). The same name may
appear more than once with different modifiers; taro assigns no meaning to
that beyond preserving both.

### 3.3 Tag inheritance (upward propagation)

**A tag attached to a nested sequence also tags every containing sequence.**

```taro
<They have won ^punchline <I have retreated ^deadpan& forever&
```

- Inner sequence `I have retreated`: tags `{deadpan}`
- Outer sequence `They have won I have retreated forever`:
  tags `{punchline, deadpan}` — `deadpan` is inherited.

Inheritance carries the full `(name, modifier)` pair. If a parent has `^wink2`
and inherits `^wink5` from a child, the parent's tag set contains both
`(wink, 2)` and `(wink, 5)`.

Consequence: the set of sequences carrying a given tag is **upward-closed** —
if any descendant has the tag, every ancestor has it too.

### 3.4 Tags as sequences (meta-tags)

A tag instance is itself a sequence — a one-word span in **tag space** — and
can therefore carry tags of its own, recursively. Meta-tags are written as a
tree inside one token, using the separators of §2.3 rule 5 (`^` descends,
`,` sibling, `;` climbs):

```taro
<They have won ^punchline2^dry,earned&
```

Here `(punchline, 2)` tags the text sequence, and this *instance* of
`punchline` carries the meta-tags `dry` and `earned` (both at level 1).

Normative decisions:

1. **Recursion.** Meta-tags are tags, so they can be meta-tagged, to any
   depth: `^wink^happy4^flirtatious3^curious5` is a four-level chain in
   which `curious` describes `flirtatious`, which describes `happy`, which
   describes `wink`. The tree shape is controlled entirely by the
   `^` / `,` / `;` separators — see §2.3 rule 5 for the contrasting worked
   examples.
2. **Per-instance, not per-name.** Meta-tags attach to that occurrence of the
   base tag, not to every `wink` in the document. Document-global tag
   metadata belongs in the tag registry (§3.5), not in this syntax.
3. **Two separate annotation spaces, no inheritance participation.**
   Meta-tags live in tag space and never join any *text* sequence's tag set:
   `^wink5^kind` does not make the text sequence `kind`, and no scope search
   for `^kind` will find it. Furthermore, when a tag propagates to containing
   sequences under §3.3, only the `(name, modifier)` pair propagates — the
   meta-tree stays with the written instance. The intuition: a curious
   flirtation is the *nature of the happiness*, and should be discoverable
   by anyone who inspects the `wink` instance — but it is not a first-class
   citizen for someone looking at the sequence that `wink` modifies.

Search consequence: the two searches in §7.1 operate purely on level-0 tags.
Meta-trees are reached by **inspection** — a third query kind that takes a
tag instance (typically found via written search) and returns its tree, or
finds instances whose tree contains a given tag. Because meta-tags never
inherit, inspection needs no closure machinery at all: the tree is read off
the token where it was written.

### 3.5 Tag registry

Vocabulary drift is managed by tooling, not by the grammar. Each **user**
(not each document) holds a tag registry — a generated symbol table of every
tag in their corpus. Its lifecycle mirrors a compiler's symbol index:

- **Generated, never hand-maintained.** The registry is re-generated at
  compile time by walking the corpus and collecting every tag name, observed
  modifier values, meta-tag usage, and occurrence sites.
- **Programmatically inspectable while writing.** Tools query it live: a
  linter flags tags not in the registry and near-misses against ones that
  are (`^rhthym` when `^rhythm` exists — the drift case from the original
  samples).
- **Editor integration.** Editors treat tags the way they treat variables:
  autocomplete from the registry, hover to show a tag's modifier convention
  and usage count, go-to-occurrences, rename-tag-everywhere.
- **Advisory, not gating.** Because permissive parsing is normative (§2.3
  rule 10), an unregistered tag is never a parse error — it is a new symbol
  that joins the registry at the next compile. Discipline comes from the
  feedback loop, not from rejection.

## 4. Pros

- **Graceful degradation.** Strip the syntax and a clean Markdown document
  remains; readers who don't care about tags barely notice them.
- **Sparse by default.** Only annotated spans pay a syntax cost — unlike
  tag-everything formats (XML, exhaustive JSON annotation) where every element
  is wrapped.
- **True span scope + nesting.** Can express "this clause inside this
  punchline is deadpan," which flat per-sentence tagging cannot.
- **Inline, not standoff.** Annotations travel with the text; there is no
  external index of character offsets to keep synchronized under edits.
- **Cheap parameterization.** `^wink5` attaches a scalar to a tag without any
  attribute syntax.
- **Low ceremony.** No closing-tag names to mismatch, no quoting rules, and
  the tag alphabet (26 letters, hyphens, commas, `^`, and optional integers)
  is trivially lexable as a single whitespace-delimited token.

## 5. Cons

- **Delimiter collision with Markdown/HTML.** `<` introduces inline HTML and
  autolinks in Markdown; `&` introduces entities (`&amp;`) and appears in
  ordinary prose (`AT&T`, `a & b`). Permissive parsing (§2.3 rule 10) makes
  every Markdown document *valid* taro — but valid is not the same as
  *faithful*: prose whose `<` and `&` happen to pair up (`a < b & c`) is
  silently reinterpreted as a sequence, mangling the text with no error.
  The cost of collision has moved from mandatory escaping to silent-misparse
  risk; it remains the biggest cost of the design (see §6) and the main
  argument for the §8 delimiters.
- **Asymmetric delimiters.** `<` opened, `&` closed — nothing about `&`
  visually suggests "close." Unbalanced-delimiter mistakes are easy to make
  and, because `&` closes the *innermost* sequence, a missing `&` silently
  re-parents everything after it until the document ends.
- **Non-local semantics.** Because of upward inheritance, you cannot know a
  sequence's full tag set by reading its opening — a tag ten nested levels
  deep changes the outermost sequence's meaning. Human readers and streaming
  parsers both suffer.
- **Open vocabulary.** Tag names are free-form, so nothing prevents drift
  (`^rhythm` vs `^rhthym` vs `^poetic-rhythm` all coexisting). Modifier
  meaning is "tag specific," i.e. defined nowhere.
- **Numeric-only modifiers.** Any non-negative integer, but still no negative
  values, no ranges, no non-numeric parameters — richer parameters must be
  encoded as meta-tags or additional tags.
- **Dense tag tokens.** `^wink^happy4^flirtatious3;curious5` packs a
  three-level tree into one unbroken token, where a single character
  (`,` vs `;` vs `^`) completely changes the tree shape. Expressive, but
  hard to scan visually, and the separator rules (letter-adjacency, level
  climbing) are subtleties humans will trip over — editor tree-preview
  tooling (§3.5) is close to a necessity at depth ≥ 2.
- **Silent degradation.** Permissive parsing means typos never error: a
  malformed token quietly becomes prose, a stray delimiter quietly becomes
  literal text, a mis-placed separator quietly builds the wrong tree. The
  registry and linting (§3.5) are load-bearing, not nice-to-haves.
- **Whitespace scars.** Removing tags leaves gaps that must be repaired by a
  collapsing rule; interaction with punctuation (`<... ^tag&.`) needs care.
- **Regex-hostile.** Nested sequences form a non-regular language; grep-style
  tooling cannot correctly answer taro queries (see §7).

## 6. Difficulty: compiling taro → plain Markdown

The goal: remove every sequence delimiter and tag, leaving semantically clean
Markdown with no trace of annotation.

**The easy part.** For a well-formed, unambiguous taro document this is a
single linear pass with a depth counter: drop `<` and `&`, drop `^`-words,
collapse the whitespace they leave, unescape `\<` `\&` `\^`. Nesting adds no
difficulty at all — the stripper doesn't even need the stack, only the lexer.
This is O(n) and simple.

**The hard parts:**

1. **Deciding what a `<` or `&` *is*.** This is the core difficulty. In
   Markdown, `<` may open inline HTML (`<div>`), an autolink
   (`<https://example.com>`), or be a literal less-than; `&` may start an
   entity (`&amp;`) or be literal prose. A taro compiler must distinguish
   *taro* delimiters from *Markdown's own* uses of the same characters. That
   requires embedding real Markdown-aware lexing (code spans, fences, HTML
   blocks, autolinks, entities) into the taro pass — or accepting corruption
   of legitimate Markdown. A naive stripper turns `AT&T` into a spurious
   sequence-close and `a < b` into an unterminated sequence swallowing the
   rest of the document.
2. **Retroactive repair.** Permissive parsing is normative (§2.3 rule 10):
   a stray `&` is literal, and an unclosed `<` is reinterpreted as literal
   at end of document. The behavior is now fixed, but *retroactive* is the
   operative word — the compiler cannot know whether a `<` opened a sequence
   or was prose until it finds the matching `&` or hits EOF, and every
   `^`-word in between is a tag or literal text depending on that answer.
   In practice: parse optimistically, then on EOF unwind unclosed frames
   back into literal text. Deterministic and spec-fixed, but it costs the
   compiler a repair pass (or full buffering) on unbalanced input.
3. **Text repair.** Removing `^wink5` from `store ^wink5 today` must yield
   `store today`, not `store  today`; a tag adjacent to punctuation
   (`<salmon ^humor&.`) must not detach the period; a sequence whose entire
   content is tags must collapse to nothing without leaving a blank line.
   Each is trivial alone; together they are a pile of fiddly cases that
   determine whether output looks hand-written.
4. **Irreversibility.** The compile is lossy by design — there is no
   round-trip. If tags must survive alongside readable output, the compiler
   needs a side-channel (source map from output offsets back to taro spans),
   which is substantially more work than the strip itself.

**Verdict:** easy in the well-formed core, and the nesting/inheritance
machinery costs nothing here; nearly all real difficulty is disambiguating
taro's two delimiter characters from Markdown's existing uses of them.

## 7. Difficulty: extracting all sequences with a given tag

The goal: given tag `t` (optionally with a modifier), return every sequence
whose tag set contains `t`.

1. **A full parse is mandatory.** Nested delimiters make taro non-regular:
   no regex or grep can pair each `&` with its `<`. Extraction requires the
   stack-based parser, plus everything from §6 item 1 (Markdown-aware
   disambiguation of `<`/`&`), just to find the sequences at all.
2. **Inheritance inverts the data flow.** A sequence's tag set is not known
   until its *closing* `&`, because any descendant opened after it can still
   contribute a tag. The parser must, on each sequence close, union the
   child's tags into its parent (O(n·d) worst case for depth d, fine in
   practice). But it also means **streaming emission is impossible**: whether
   the outermost sequence matches `t` is undecidable until it fully closes.
   For a document that is one large sequence, an extractor must buffer
   essentially the entire document before emitting anything.
3. **Matches are nested and overlapping.** Upward closure means if an inner
   sequence carries `^deadpan`, every ancestor matches "deadpan" too — one
   annotation can produce k nested results. The extractor needs a declared
   result policy: **all** matches (redundant, nested spans), **outermost
   only** (maximal spans, deduplicated content), or **innermost only**
   (the spans where the tag was literally written). All three are useful;
   returning "all" without saying so makes downstream consumers double-count
   text.
4. **Modifier queries are ambiguous.** Does "extract `^wink`" match `^wink5`?
   (Presumably yes — name match.) Does "extract `^wink5`" match a sequence
   that inherited `(wink,5)` from a child but locally wrote `(wink,2)`? Under
   §3.3, yes — its multiset contains both — but a consumer asking "how winky
   is this span" now receives two contradictory intensities for one span with
   no precedence rule (innermost wins? maximum? all?). Taro defers modifier
   meaning to the tag, so it must also defer conflict resolution, and every
   extractor must surface the full multiset rather than a single value.
5. **Malformed input.** Resolved by normative permissive parsing (§2.3 rule
   10): an unclosed sequence is reinterpreted as literal text at EOF, so it
   matches nothing — extraction never aborts and never returns
   partial-tag-set matches. The cost is the same retroactive repair
   described in §6 item 2.

**Verdict:** moderately hard — not because matching is clever, but because
correctness requires a full Markdown-aware parse, inheritance defeats
streaming, and nested/overlapping results force policy decisions that the
core language leaves open.

### 7.1 Proposed resolution: two search modes

Instead of one search with a configurable closure policy, define two distinct
searches, each with a *fixed* closure policy suited to its question:

**Written search** — *"where was tag `t` written?"*

- Matches sequences whose **locally written** tag list contains `t`.
  Inheritance is ignored entirely.
- Closure policy: **all** written occurrences. No filtering is needed,
  because inheritance — the thing that manufactured overlapping matches —
  is out of the picture. Matches overlap only when an author deliberately
  wrote the same tag at two nesting levels, which is signal, not noise.
- Modifier queries are unambiguous: each match carries exactly the
  `(name, modifier)` pair as written; no conflict resolution arises.
- **Streamable.** A sequence's written tags are fully known at its own
  closing delimiter — no waiting on ancestors. An extractor can emit each
  match as soon as that sequence closes, with buffering bounded by the match
  itself rather than the document. This recovers the streaming that item 2
  above ruled out.

**Scope search** — *"what content is in scope of tag `t`?"*

- Matches sequences whose **full inherited** tag set contains `t`
  (upward-closed, per §3.3).
- Closure policy: **outermost only**. The result is the set of maximal,
  mutually disjoint spans covering every character in scope of `t` — no
  overlap, no double-counting, by construction.
- Modifier conflicts still occur (a span may aggregate `(wink,2)` and
  `(wink,5)` from different descendants), but they are now coherent: the
  result is explicitly an *aggregate over the span*, and each pair should be
  reported with the descendant sequence that contributed it.
- Inherently **not streamable** — an outermost span cannot be emitted or
  excluded until it closes. This cost is intrinsic to the question being
  asked, not to the search design.

**Why the other pairings lose.** Inherited + innermost is nearly redundant:
its results are the written-search results minus any match that also has a
writing descendant — a subtle difference nobody asks for. Inherited + all is
the double-counting hazard from item 3; it remains useful as a debug view of
the raw upward closure, but should not be a default.

**Consequence for the data model.** Both searches coexist only if a
sequence's tag set records, per `(name, modifier)` pair, whether it was
written locally or inherited — and, ideally, from which sequence. This
settles open question 1 (§9) affirmatively: inherited and local tags must be
distinguishable in any conforming implementation.

## 8. Alternative delimiters (proposal)

§6 established that nearly all compile-to-Markdown difficulty comes from one
source: `<` and `&` already mean things in Markdown and in prose, so the
compiler cannot classify a delimiter without Markdown-aware context. Delimiter
choice can eliminate that difficulty almost entirely. Criteria for a
replacement:

- **(A) No Markdown meaning.** Must not be valid CommonMark or
  common-extension syntax. Rules out `<` `>` (HTML, autolinks), `&`
  (entities), `*` `_` (emphasis), `[` `]` `(` `)` (links, footnotes,
  wiki-links `[[`), `#` (headings), `` ` `` (code), `~` (strikethrough,
  fences), `$` (math), `|` (tables), `{` `}` alone (Pandoc attributes),
  `{{` (templating), `%%` (Obsidian comments).
- **(B) Rare in prose.** `AT&T` and `a < b` were the failure cases; the
  replacement should have near-zero natural frequency.
- **(C) Self-identifying.** Multi-character digraphs are recognizable by the
  lexer alone, with no surrounding-context analysis.
- **(D) Directional.** Visually distinct open vs close tokens, so a stray or
  missing delimiter is locally detectable and the error message can point at
  it.
- **(E) Typable** on a standard keyboard.

### 8.1 Candidates

| Delimiters | A | B | C | D | E | Notes |
|---|---|---|---|---|---|---|
| `<` … `&` (current) | ✗ | ✗ | ✗ | ~ | ✓ | Baseline; fails A and B outright |
| `{<` … `>}` | ✓ | ✓ | ✓ | ✓ | ✓ | **Recommended.** Near-zero prose/Markdown frequency; only known substring collision is Hugo shortcode docs (`{{<`), which live in code fences anyway |
| `{{` … `}}` | ~ | ~ | ✓ | ✓ | ✓ | Familiar and symmetric, but collides with Jinja/Hugo/Handlebars whenever templating is *discussed* outside code spans |
| `⟨` … `⟩` (U+27E8/9) | ✓ | ✓ | ✓ | ✓ | ✗ | Collision-free by construction; needs editor auto-substitution to be typable |
| `[text]{.tag}` (Pandoc spans) | ✗ | ~ | ✗ | ✓ | ✓ | Adopts existing syntax — Pandoc tooling compiles it for free — but `[` reintroduces link ambiguity, i.e. the exact problem being solved |

### 8.2 Recommendation

Replace `<`…`&` with **`{<`…`>}`**, keep `^` for tags:

```taro
I went {<to the store ^wink5 today>}
```

- The two-character tokens satisfy (C): the compiler becomes a plain token
  scan plus the code-span exemption — no entity detection, no autolink or
  HTML-block awareness. §6 item 1, the dominant cost, disappears.
- A bare `<`, `&`, `{`, or `}` in prose is now always literal. Existing
  Markdown documents are valid taro with no escaping in essentially all
  real cases, making the "superset of Markdown" claim true in practice, not
  just after an escaping pass (§5 item 1 is largely resolved).
- (D) improves diagnostics: because `{<` and `>}` virtually never occur
  naturally, a stray `>}` with an empty stack is almost certainly a mistake.
  Normative parsing stays permissive (§2.3 rule 10) — it degrades to literal
  text — but a linter can flag it with near-zero false positives, and the
  silent-mangling risk that permissiveness carries under `<`/`&` (§5, first
  con) essentially vanishes.
- The `^` sigil can stay: tags are only recognized *inside* sequences, and
  its one Markdown collision (Pandoc superscript / footnote `[^n]`) is
  syntactically distinguishable at the word boundary.

What delimiter choice does **not** fix: text repair after tag removal
(§6 item 3), lossiness (§6 item 4), and everything in §7 — inheritance,
non-streamability, and nested-match policy are semantic properties of the
language, not of its spelling.

## 9. Open questions

1. ~~Should inherited tags be distinguishable from locally-written tags in a
   sequence's tag set?~~ **Resolved by §7.1**: yes — the two-search design
   requires implementations to record, per tag, whether it was written
   locally or inherited (and ideally from which sequence).
2. ~~Is there a registry or per-document declaration of valid tag names?~~
   **Resolved by §3.5**: a per-user generated registry — rebuilt at compile
   time, queried programmatically while writing, surfaced by editors as
   variable-style autocomplete. Advisory, never gating.
3. ~~Permissive vs strict handling of stray `&`, unclosed `<`, and `^`-words
   outside sequences?~~ **Resolved**: permissive is normative (§2.3 rules 8
   and 10), so that every Markdown document is a valid taro document.
   Strictness lives in linters, not the parser.
4. ~~Should the modifier grammar grow beyond a single digit before the
   language sees real use?~~ **Resolved**: modifiers are any non-negative
   integer (§2.3 rule 2), with single digits `0`–`9` kept as a stylistic
   convention. `^wink55` now parses as `(wink, 55)`.
5. ~~Should meta-tagging become recursive?~~ **Resolved**: yes — tag tokens
   encode arbitrary-depth trees via `^` (descend), `,` (sibling), and `;`
   (climb). See §2.3 rule 5 and §3.4 rule 1.
6. ~~Should meta-tags participate in inheritance?~~ **Resolved**: no — under
   §3.3 propagation only the `(name, modifier)` pair travels; the meta-tree
   stays with the written instance, discoverable by inspecting that tag but
   invisible to sequence-level searches (§3.4 rule 3).
7. The registry (§3.5) needs a concrete tooling spec: file format, storage
   location, what "the user's corpus" means across projects, and the LSP
   surface for autocomplete/lint.
8. Should the §8 delimiters (`{<` … `>}`) become normative? Permissive
   parsing raises the stakes: with `<`/`&`, misparses of ordinary prose are
   silent (§5, first con); with the digraphs they essentially cannot occur.
