# Renown: A Typed Superset of Natural Language in Text Files

**Status:** Proposal draft for v0.8 — *not yet normative.* Companion to
`renown-spec-0.7.md`; bare section references (§) and rule numbers are to
that document; rules defined here carry an H prefix (H1–H11), and new
guarantees continue v0.7's G numbering (G10–G12). This document presents
the best case for a generalization, then the concerns that price it. It
recommends a staged path, not immediate adoption.

**Purpose:** Generalize renown from a typed superset of Markdown to a
typed superset of natural language in text files. Every text file is
partitioned by a **host profile** into prose, exempt, and opaque regions;
renown's entire existing machinery — sequences, tag trees, inheritance,
queries, the strict/permissive split, the single-pass compile — operates
on the prose stream unchanged. Markdown becomes one host profile among
many; comments and docstrings in TypeScript, Python, and other source
files become parseable renown prose, dispatched by filename extension,
using the same syntax everywhere.

**Changes proposed for v0.8.** One front-end abstraction — the host
profile (§2 below) — and nothing from the sequence stack down: the
grammar of §2 (v0.7), the semantics of §3, the queries of §4, and the
guarantees G1–G8 are untouched by construction, because they are
statements about the prose stream and the sequence forest, not about
where the prose came from. G9 is restated with the profile front end made
explicit. Two new guarantees (G10, G11) and one new stability property
(G12) are added; three profiles (Markdown, TS/JS, Python) are specified;
a broad survey of further profiles is sketched non-normatively.

---

## 1. Premise

Rule 9 of v0.7 contains this proposal in miniature, inverted. In a
Markdown document, prose is the default and code is the detected
exception: the whole file is renown's to parse, except where a lexical
scan finds fence lines and backtick runs and declares them exempt. A
TypeScript file is the same picture with the polarity flipped: code is
the default and prose is the detected exception — the comments and doc
blocks, found by a lexical scan for `//`, `/*`, and their closers.

Both scans answer the same question: *which spans of this file are
natural language addressed to a human reader?* Renown was always a
language over exactly those spans. v0.7 never says so, because in v0.7
the answer was trivial — the host was Markdown, so the prose stream was
the whole file minus code regions, and no machinery was needed to say
"the whole file." But every claim in v0.7 §§2–6 is a claim about
sequences, tags, and the text between delimiters; none of it consults
Markdown for anything except rule 9's exemption scan and the final
render. The Markdown-ness of renown is one thin layer at the front, and
this proposal names that layer, specifies its interface, and provides
more than one implementation of it.

The payoff is stated once here and argued throughout: **an annotated
source file is already a valid program.** Annotations live in comments,
which the language's own compiler ignores; so the same `.ts` file feeds
`tsc` and `renown` simultaneously, with no build step, no extraction, no
sidecar. A tag vocabulary built in `.rn` notes extends unchanged into
the codebase's doc comments, and one query — `renown query --written
'^confidence[0,0.5]' --field src/ notes/` — spans both.

## 2. Host profiles (normative)

### 2.1 The three region kinds

A host profile classifies every byte of a file into exactly one of three
region kinds. The trichotomy — not a prose/code dichotomy — is the core
design decision, and it resolves v0.7 §10 item 6 rather than
contradicting rule 9:

- **prose** — parsed by renown. Sequence delimiters and tag tokens are
  live here, and only here. Comments and docstrings in source hosts; the
  whole document in Markdown.
- **exempt** — *inside* the prose stream, but annotation-inert: the
  digraphs and `^` are literal, and the region's text belongs to the
  text of any sequence spanning it. This is exactly what Markdown
  backtick runs and fences already are under rule 9 — the name is new,
  the behavior is v0.7's.
- **opaque** — *outside* the stream entirely: never scanned for renown
  syntax, never contributing to any sequence's text, and byte-identical
  through every compile. Source code in a `.ts` file is opaque.

Exempt and opaque differ on both axes. An exempt region is in-stream
(a sequence may span it, and its text is captured) but inert (nothing in
it can open, close, or tag). An opaque region is out-of-stream: to the
sequence machinery it does not exist. Markdown's profile has **no opaque
regions** — which is precisely why source hosts get a guarantee Markdown
never had (G11): the program cannot change, because the program was
never in the stream to begin with.

### 2.2 Rules

**H1 — A host profile is a deterministic total partition plus a content
map.** A profile consists of: (a) a deterministic function from the
file's character stream to an ordered, non-overlapping, exhaustive list
of regions, each labeled prose, exempt, or opaque; (b) for prose
regions, a `content` function that strips host decoration (comment
leaders, doc-block `*` gutters, docstring indentation) to yield the
region's prose text, and a `render` function that restores the
decoration around compiled text, with `render ∘ content = identity` on
any region containing no renown syntax. Decoration handling is the
profile's problem; the renown core only ever sees `content` output.

**H2 — Partition precedes parsing.** The region partition depends only
on the host language's syntax — comment delimiters, string quoting,
fence lines — never on renown syntax. A `{<` in the file cannot move a
region boundary. This ordering is what makes G10's failure modes loud
and located: any misclassification is the profile lexer's, diagnosable
without reference to annotations.

**H3 — The prose stream.** The prose stream is the concatenation of the
prose regions' `content` texts, in file order. Line structure is
preserved within a **prose block** — a maximal run of prose regions
separated only by whitespace and host decoration, with no intervening
opaque content (consecutive `//` lines; one `/* */` block; one
docstring). Between consecutive prose blocks, the stream contains one
blank line. So a sequence's text never silently concatenates words
across a function body; the block boundary is visible as a break.

**H4 — The v0.7 core applies verbatim.** Sections §§2–6 of v0.7 — the
token grammar, rules 1–8 and 10–11, tag trees, modifiers, inheritance,
meta-tags, the registry, the three query kinds, exact and field
matching, and the compile semantics — operate on the prose stream
exactly as written, with "document" read as "prose stream." No rule of
the core is modified by this proposal.

**H5 — The rule-9 scan runs inside every prose region of every host.**
Fence lines and backtick runs are recognized within prose content, in
all profiles, and mark exempt sub-regions per rule 9: digraphs and `^`
literal, text in-stream. So a backtick span inside a JSDoc comment
protects its contents exactly as it would in a `.md` file — one rule,
every host, no per-host relearning. The scan is per prose block; a
fence opened and not closed within its block is closed at the block's
end (it cannot leak across opaque code into the next comment).

**H6 — Opaque invariance.** Opaque regions contribute nothing to the
prose stream and nothing to any sequence's text, and pass through every
compile byte-identical. There are no qualifications, escapes, or modes
that weaken this; it holds even for opaque content lexically inside a
sequence's span (see H7).

**H7 — Sequences span blocks; opaque text is not captured.** A sequence
opened in one prose block may close in a later one — this generalizes
rule 11, where sequences span Markdown block structure. Its text is the
concatenated prose content between its delimiters: exempt text is
included (resolving v0.7 §10 item 6 — the code's text belongs to the
sequence, its `^`-words stay literal), opaque text is excluded (it was
never in the stream). Block boundaries inside a sequence appear in its
text as the H3 blank line. **H7b:** an unclosed sequence at end of
stream is a compile error reporting the full open stack with file and
line, per §5 item 1; a sequence that spans a prose-block boundary
additionally triggers lint `RNL01` (see §8 and §9 concern 2), because
code motion can reorder comments without breaking the parse.

**H8 — Compile.** The compiled output is assembled per region: opaque
regions byte-identical (H6); exempt regions byte-identical; prose
regions `render(strip(content))`, where `strip` is the §5 pass —
delimiters and tag tokens removed, whitespace collapsed, escapes
rewritten. A line or region emptied by stripping is left in place as an
empty comment line (`//` alone, `#` alone, a blank doc-block gutter
line) rather than deleted. Consequently, in every non-Markdown profile
the compile **never adds, removes, or merges lines** (G12). The Markdown
profile keeps v0.7 §5 behavior, including collapsing a sequence that was
entirely tags — a stated divergence, retained because Markdown output is
judged as rendered prose while source output is judged by diff and
stack trace (§9 concern 4, §10 item 8).

**H9 — Untotal partitions fail loudly.** If the profile lexer cannot
complete the partition — an unterminated block comment, string literal,
or template literal at end of file — the compile fails with an `RN1xx`
error and a location. There is no partial, repaired, or best-effort
partition: a file whose host syntax is broken is not a valid renown
document, mirroring rule 10's refusal to guess.

**H10 — Dispatch.** The profile is selected by filename extension from
a dispatch table (§6 lists the proposed defaults). An extensionless file
is sniffed by shebang line only (`#!/usr/bin/env python3` → Python
profile; the shebang line itself is opaque). `.txt` and files matching
no table entry but explicitly given to renown resolve to the
**plain-text profile**: the whole file is one prose region with
`content` = identity — the degenerate profile, useful for notes that are
neither Markdown nor code. An unknown extension encountered during
directory traversal is reported as `RN101 unknown-host` and skipped;
`--profile <name>` overrides dispatch for any file.

**H11 — Profile conformance.** A profile is admitted to the spec only
with: a deterministic and total partition function (H1, H9); a declared
machine class for its lexer (finite-state, or pushdown with the counters
named — see §7 on G9); a published **divergence set** — the known,
enumerated cases where its partition differs from the host language's
own reference lexer (e.g. TS regex-vs-division, §3.2); and golden
partition tests in the conformance corpus (§9.1 of v0.7): source files
paired with their expected region lists. The typed-superset guarantee is
only as strong as the partition (§9 concern 3), so the partition is
tested like the parser it is.

## 3. Three profiles, specified (normative)

### 3.1 Markdown (`.md`, `.markdown`, `.rn`)

The v0.7 language, restated as a profile — the identity case:

- **Partition:** the entire file is a single prose region. There are no
  opaque regions.
- **Content / render:** both identity — Markdown has no comment
  decoration to strip.
- **Exempt sub-regions:** the H5 scan, which for this profile *is* rule
  9's scan — fence lines and backtick runs. Nothing changes: rule 9 was
  always this profile's exempt lexer.
- **Prose blocks:** one file, one block; H3's joining rule is vacuous,
  and rule 11's block-spanning behavior is the H7 special case where
  every boundary crossed is Markdown block structure inside a single
  prose block.

**Checkable claim (isomorphism):** for every document, the v0.8 Markdown
profile produces the same parse, the same tag sets, the same query
answers, and the same compiled output as v0.7 — a zero-delta
restatement, verifiable by running the v0.7 conformance corpus through
the profile front end (§11, stage 1).

- **Divergence set:** the rule-9 gaps of §10 item 5, carried over
  verbatim — indented code blocks and container-prefixed fences are not
  recognized as exempt. Under H11 these stop being a footnote and become
  the profile's published divergence set, which is where they always
  conceptually belonged.

### 3.2 TypeScript / JavaScript (`.ts`, `.tsx`, `.js`, `.jsx`, `.mts`, `.cts`, `.mjs`, `.cjs`)

- **Prose regions:** line comments (`//` to end of line) and block
  comments (`/*` to `*/`), including doc comments (`/** … */`).
- **Content:** strips the comment delimiters; in block comments, also
  strips a leading `*` gutter (optional whitespace, `*`, one optional
  space) from each interior line when every interior line has one — the
  JSDoc convention. `render` restores the same decoration.
- **Opaque regions:** everything else — and the lexer must be
  string-aware to find comment boundaries correctly. It must skip
  single-quoted strings, double-quoted strings, and template literals,
  where `//` and `/*` are just characters. Template literals require a
  nesting counter: `${` … `}` interpolations can contain further
  template literals (and comments — which are prose regions *inside*
  the interpolation's code), so the template lexer is not finite-state
  (§7). The entire template literal, interpolations included, is opaque
  except for comments within interpolations.
- **Prose blocks:** a maximal run of `//` lines separated only by
  whitespace forms one block (a sequence may span consecutive `//`
  lines); each block comment is one block; a blank *code* line or any
  opaque token between comments ends the block.
- **Divergence set (H11):** the regex-vs-division ambiguity. Whether `/`
  begins a regex literal or is the division operator depends on parser
  context that a lexer cannot fully recover (`a / b / c` vs
  `if (x) /re/.test(y)`). The profile uses the standard
  prev-token heuristic; the published divergence set enumerates the
  known miscarriages, all of which fail toward H9 loudness or harmless
  misclassification of opaque-as-opaque — the profile must document
  each case and its failure direction.

### 3.3 Python (`.py`, `.pyi`)

- **Prose regions:** `#` comments (to end of line, found string-aware —
  a `#` inside a string literal is not a comment), and **docstrings**,
  defined lexically: a triple-quoted string (`"""` or `'''`, optionally
  `r`/`u`-prefixed, never `f`-prefixed) whose opening quote is the first
  non-whitespace token on its logical line, in a position immediately
  following a `def`/`class` header line or at module top. This is an
  approximation of CPython's semantic rule (a docstring is the first
  *statement* of its suite); the approximation and its known gaps are
  the profile's divergence set, and whether it is acceptable is §10
  item 5.
- **Content:** for `#` comments, strip `#` and one optional space. For
  docstrings, strip the quotes and apply PEP-257-style dedent: remove
  the common leading whitespace of lines 2+ (first line taken as-is).
  `render` re-indents and restores quotes.
- **Opaque regions:** all code, including every string literal that is
  not a docstring — an f-string, a triple-quoted string used as data, a
  string containing `{<` — all byte-identical, always.
- **Prose blocks:** consecutive `#`-comment lines (separated only by
  whitespace and at the same or any indentation) form one block; each
  docstring is one block.
- **Divergence set (H11):** the docstring approximation — a triple-quoted
  expression statement in a non-docstring position (e.g. used as a
  block comment mid-function, a common idiom) is *not* prose under this
  profile; a string assigned to `__doc__` is not recognized; conversely
  a triple-quoted string that lexically follows a `def` line but is
  syntactically dead code would be misread as prose. Each case is
  enumerated with its direction of error.

## 4. Worked examples

Each example is shown four ways: source, region partition, prose stream
with sequences resolved, compiled output.

### 4.1 TypeScript

Source (`parse.ts`, 11 lines):

```ts
/**
 * Parses the head chunk. {<Retry logic is deliberately naive ^deadpan
 * ^confidence[0.6]>} Callers must not rely on chunk order.
 *
 * In backticks, digraphs are literal: `{<` and `>}` and `\^`.
 */
export function parseHead(src: string): Chunk {
  const banner = `head: {< not renown >} ${src.length}`
  // {<Twenty-three retries observed in prod ^evidence[2.3]>}
  return scan(src, banner)
}
```

Region partition:

| Lines | Kind | Note |
|---|---|---|
| 1–6 | prose | doc comment; content strips the `*` gutter |
| 7 | opaque | code |
| 8 | opaque | code — the template literal's `{<`/`>}` never enter the stream |
| 9 | prose | line comment |
| 10–11 | opaque | code |

Prose stream (two blocks; H3 blank line between them; the backtick span
on stream line 5 is exempt under H5, so its digraphs and `\^` are
literal text, not syntax or escape):

```
Parses the head chunk. {<Retry logic is deliberately naive ^deadpan
^confidence[0.6]>} Callers must not rely on chunk order.

In backticks, digraphs are literal: `{<` and `>}` and `\^`.

{<Twenty-three retries observed in prod ^evidence[2.3]>}
```

Sequences: S1 with text `Retry logic is deliberately naive`, tags
`deadpan`, `(confidence, 0.6)` — one sequence across two physical
comment lines, inside one prose block, no lint. S2 with text
`Twenty-three retries observed in prod`, tag `(evidence, 2.3)`.

Compiled output (11 lines — count unchanged, code byte-identical, still
valid TypeScript):

```ts
/**
 * Parses the head chunk. Retry logic is deliberately naive
 * Callers must not rely on chunk order.
 *
 * In backticks, digraphs are literal: `{<` and `>}` and `\^`.
 */
export function parseHead(src: string): Chunk {
  const banner = `head: {< not renown >} ${src.length}`
  // Twenty-three retries observed in prod
  return scan(src, banner)
}
```

### 4.2 Python

Source (`fetch.py`, 12 lines):

````python
"""Fetch layer. {<Superseded by the async client ^posh,firm2>}

Fenced code inside a docstring stays literal:

```
resp = fetch("{<not a sequence>}")
```
"""
MARKER = "{< left byte-identical: this string is opaque >}"
# {<The retry cap is a guess ^confidence[0.4]
# ^evidence{1,2}>}
def fetch(url): return _get(url)
````

Region partition: lines 1–8 prose (module docstring, one block); line 9
opaque (a string literal in a non-docstring position — H6 applies
regardless of its contents); lines 10–11 prose (two `#` lines, one
block); line 12 opaque.

Prose stream: the docstring's content (dedented, quotes stripped),
within which the H5 scan marks the fenced lines exempt —
`{<not a sequence>}` is literal text; then the H3 blank line;
then the two comment lines' content with their line break preserved.
S1: text `Superseded by the async client`, tags `posh`, `(firm, 2)`.
S2 spans the two `#` lines: text `The retry cap is a guess`, tags
`(confidence, 0.4)`, `evidence` over `{1, 2}`.

Compiled output (12 lines; the second `#` line, emptied by stripping,
remains as a bare `#` per H8):

````python
"""Fetch layer. Superseded by the async client

Fenced code inside a docstring stays literal:

```
resp = fetch("{<not a sequence>}")
```
"""
MARKER = "{< left byte-identical: this string is opaque >}"
# The retry cap is a guess
#
def fetch(url): return _get(url)
````

Both compiled files are syntactically valid in their languages, with
annotation gone, code untouched, and every line number stable — a
stack trace pointing at `fetch.py:12` points at the same statement
before and after compiling.

## 5. The guarantee, restated per host

v0.7's central promise was one sentence with two halves: compile to
yourself if you're clean, and never be silently corrupted either way.
Generalized:

- **G10 — Host-generalized typed superset.** For any conforming profile:
  a file whose prose regions contain no unescaped `{<` or `>}` outside
  exempt sub-regions, and none of renown's escape sequences, is a valid
  renown document and compiles to itself byte-for-byte. And
  unconditionally — clean or not — the compile either succeeds
  faithfully or fails loudly with a file, line, and `RN`-coded reason;
  no input is ever silently reinterpreted or mangled. The qualification
  structure is exactly rule 10's, now parameterized: "outside
  renown-recognized code" becomes "outside this profile's exempt
  regions," and each profile's divergence set (H11) is the published
  boundary of the claim, as §10 item 5 already was for Markdown.
- **G11 — Opaque invariance.** Opaque regions are byte-identical through
  every compile, with no exceptions — not for malformed annotations
  nearby, not for sequences spanning them, not for escapes. Corollary,
  and the reason source hosts are *safer* ground than Markdown ever
  was: for a source-file profile, the compiled output is the same
  program — identical to the input at every byte the language's
  compiler reads. Renown can garble a comment at worst; it structurally
  cannot alter behavior. Markdown, whose profile has no opaque regions,
  never had this property: there, every byte was in play.
- **G12 — Line stability (non-Markdown profiles).** The compile never
  adds, removes, or merges lines (H8): line N of the output is line N
  of the input, stripped. Stack traces, `file:line` references,
  breakpoints, and blame annotations survive compilation. The Markdown
  profile is exempt by declaration — it keeps v0.7 §5's collapsing
  behavior — and harmonizing it is §10 item 8.

One honest asymmetry must be stated with the guarantees, because it cuts
against them: G10's clean-prose condition is *more* likely to fail in
source comments than in Markdown prose. Commented-out code is a
comment-corpus staple, and code is digraph-rich where prose is
digraph-poor — a commented-out regex `/\^foo/`, a snippet ending `>}`,
LaTeX in a doc comment. v0.7's "near-zero natural frequency" estimate
(§8.2, §10 item 10) was an estimate about *prose*; it does not transfer
to comments unexamined, and the corpus study must be extended before
stage 2 ships (§9 concern 1, §10 item 3). The failure mode is the right
one — loud, located, mechanically fixable, and `renown adopt` (§8)
automates the sweep — but the collision *rate* is unmeasured.

## 6. Survey of host profiles (non-normative)

Proposed dispatch table and the lexing burden each profile carries. Only
the three profiles of §3 are specified in this proposal; each row below
is admitted later only by clearing H11.

| Language | Extensions | Line comment | Block comment | Nests? | Doc-prose form | Opaque-lexer hazards |
|---|---|---|---|---|---|---|
| TypeScript/JavaScript | `.ts` `.tsx` `.js` `.jsx` `.mts` `.mjs` | `//` | `/* */` | no | JSDoc `/** */` | strings, template literals (`${}` counter), regex-vs-division |
| Python | `.py` `.pyi` | `#` | — | — | docstrings (lexical approx.) | string prefixes, triple quotes, f-strings |
| C / C++ | `.c` `.h` `.cpp` `.hpp` | `//` | `/* */` | no | Doxygen `/** */`, `///` | strings, char literals, raw strings (C++11), line continuations |
| Java / C# | `.java` `.cs` | `//` | `/* */` | no | Javadoc; C# `///` XML doc | strings; C# verbatim `@""` and raw `"""` strings |
| Rust | `.rs` | `//` | `/* */` | **yes** | `///`, `//!` doc comments | nested block comments (counter), raw strings `r#"…"#` (hash counting), lifetimes' `'` vs char literals |
| Go | `.go` | `//` | `/* */` | no | doc comments before decls | raw strings `` ` ` `` |
| Shell | `.sh` `.bash` | `#` | — | — | header comment blocks | here-docs (delimiter matching), `$(( ))`, quoting layers |
| SQL | `.sql` | `--` | `/* */` | dialect | leading comment blocks | dollar-quoting `$$…$$` (Postgres), dialect divergence |
| HTML/XML | `.html` `.xml` | — | `<!-- -->` | no | comment blocks | embedded `<script>`/`<style>` are *other languages* — deferred (§10 item 6) |
| CSS | `.css` | — | `/* */` | no | comment blocks | strings in `url()` |
| YAML | `.yml` `.yaml` | `#` | — | — | comment blocks | block scalars capture `#`; flow strings |
| Ruby | `.rb` | `#` | `=begin =end` | no | `#` doc blocks | `%`-literals, here-docs, `?c` char syntax |

Two rows preview §7's point about machine class: Rust's nested block
comments and TS's template interpolations each need one counter, so
those profile lexers are not finite-state — a fact H11 forces each
profile to declare rather than discover in production.

## 7. Impact on G1–G9

The v0.7 guarantees (§7.3) are theorems about the sequence forest and
the prose stream. The profile front end changes what feeds the stream,
not what the stream is, so:

- **G1 (laminarity), G2 (incremental exactness), G3 (Möbius
  provenance), G4 (indexing dichotomy), G5 (decidable matching), G6
  (erasure invariance), G8 (declaration monotonicity)** — hold
  **verbatim**. Each is stated over sequences, tag sets, modifiers, or
  registry declarations; none mentions Markdown, and H4 feeds them the
  same object v0.7 did. No re-derivation is needed, only the
  observation that their hypotheses are properties of the stream.
- **G7 (streaming bounds)** — holds with one refinement. Written search
  remains one-pass and emit-at-close *over the prose stream*; but a
  profile whose lexer needs unbounded lookahead to classify a region
  would delay the stream itself. The three §3 profiles all classify
  regions with bounded lookahead (Markdown trivially; TS and Python at
  worst to end of the current token), so emit-at-close survives in
  practice; the property becomes part of what H11 asks a profile to
  declare. Scope search's non-streamability is intrinsic to the
  question (v0.7 G7) and is unchanged.
- **G9 (exactly one pushdown)** — **restated.** The claim was: one
  stack, one character of lookahead, for the whole language. It
  remains true of the renown core — the sequence/tag layer above the
  partition is the same deterministic pushdown. But the *front end* now
  varies by profile, and honesty requires the composite claim: renown
  under profile P is one pushdown above P's declared front-end machine.
  Markdown's front end is finite-state (fence/backtick scan); Python's
  is finite-state with a modal prefix table; TS needs a counter for
  template interpolations; Rust would need one for nested comments.
  H11 makes the declaration mandatory, so G9's successor reads: *the
  annotation layer adds exactly one pushdown and nothing else; every
  front-end cost is the host's, declared per profile, never hidden in
  the core.*
- **G10, G11, G12** — new; stated in §5.

## 8. Tooling, registry, CLI

- **Registry.** The registry (§3.5) is per-user and corpus-wide, and the
  corpus now includes source files: tags coined in `.rn` notes and tags
  written in `.ts` doc comments land in one symbol table, one
  autocomplete, one lint pass. This is the operational payoff of the
  whole proposal — one vocabulary across the notes *and* the codebase
  they describe — and it requires nothing new: the registry was always
  defined over "the user's corpus," and the corpus just widened.
- **Dispatch.** `renown check|compile|query|track` accept source files
  and directories; H10's extension table drives profile selection, with
  `--profile <name>` as the per-invocation override and `RN101` for
  unknown extensions. `renown track ~/notes ~/src` indexes both sides
  into the same SQLite index.
- **Error codes.** New `RN1xx` block for region lexing: `RN101
  unknown-host`, `RN102 unterminated-block-comment`, `RN103
  unterminated-string`, `RN104 unterminated-template`, `RN105
  undedentable-docstring`. Existing `RN0xx` codes are unchanged and now
  carry host-aware locations (file, line, column in the *source* file,
  mapped back through `content`).
- **Lints.** `RNL01 sequence-spans-prose-blocks` — a sequence crossing a
  prose-block boundary is legal (H7) but fragile under code motion
  (§9 concern 2); the lint makes the choice visible. `RNL02
  digraph-in-comment-code` — a fence-less run of comment text that
  lexes like code (heuristic) containing a digraph, suggesting a
  missing exempt fence.
- **Adoption.** `renown adopt <path>` — a one-shot sweep that runs the
  partition over an existing codebase, reports every G10 collision
  (unescaped digraph or escape sequence in prose regions), and applies
  the mechanical fixes (`\{<`, `\>}`, `\^`) with a diff for review.
  This is the migration story for pointing renown at a repository that
  has never heard of it.

## 9. Concerns and costs

In descending order of severity.

1. **The digraph-frequency estimate does not transfer to comments.**
   v0.7 priced strict delimiters on "near-zero natural frequency in
   prose" — itself still unmeasured (§10 item 10 there). Comment
   corpora are worse ground: commented-out code, regexes containing
   `\^`, snippets ending in `>}`, LaTeX math in doc comments. If the
   collision rate in real comment corpora is high, `renown adopt`
   produces large escape-noise diffs and the guarantee, while intact,
   becomes annoying to live under. The §11 staging makes the corpus
   study (item 3 in §10) a *gate*, not a footnote: stage 3 does not
   proceed on an unmeasured rate.
2. **Code motion breaks cross-block spans — loudly, but it breaks
   them.** A sequence spanning two comment blocks (H7) is anchored to
   comment *order*. Refactoring tools move functions, and their
   comments, freely; a moved close-delimiter either leaves an unclosed
   sequence (loud, H7b) or — the bad case — pairs with a *different*
   open delimiter and silently reassociates. The failure is valid-but-
   wrong (§7.2's class), not corruption, and `RNL01` exists precisely
   to keep cross-block spans a deliberate choice; a strict mode
   forbidding them entirely is §10 item 4.
3. **The guarantee is only as strong as the partition.** If a profile
   lexer misclassifies a string as a comment, G11 is void for that
   file — renown would edit program text believing it prose. This is
   why H11 demands string-aware lexing, declared machine classes,
   published divergence sets, and golden partition tests: the profile
   lexer is a load-bearing parser and must be engineered and tested as
   one. The regex-vs-division and docstring approximations are the two
   honest cracks in the §3 profiles, both published, both with stated
   failure directions.
4. **Formatters re-wrap comments.** `prettier` and `black` re-flow
   comment text; a re-wrapped line can split a tag token or move a
   close delimiter, turning a compiling file into an erroring one on
   the next format pass. The error is loud (G10's second half), but a
   loud error caused by an unrelated tool is developer friction.
   Whether renown should specify formatter-safe layout conventions, or
   ship formatter plugins, is §10 item 7.
5. **Two toolchains, one file — mostly a feature, partly a hazard.**
   The annotated file is valid source (§1), so nothing forces a team to
   compile annotations out; annotated and compiled copies of a comment
   differ, and a teammate without renown sees raw `{<…^tag>}` noise in
   code review. This is the same social cost Markdown renown pays,
   inherited by a larger audience; the mitigation is the same
   (annotations are sparse and opt-in) plus G12 (diffs stay
   line-aligned).

## 10. Open questions

1. **String literals as prose.** User-facing strings are natural
   language, and annotating them (`t("{<Save ^imperative>}")`) has
   obvious uses — but any compile that touches string bytes forfeits
   G11, the proposal's strongest property. Deferred indefinitely;
   revisit only with a design that preserves program behavior by
   construction.
2. **`\^` escape collisions in commented-out code.** A commented-out
   regex containing `\^` is silently rewritten to `^` by the compile
   (escape rewriting, rule 10) — faithful to the spec, wrong for the
   user. Should escape rewriting be suppressed, or lint-gated, in
   source-host prose?
3. **The corpus study, extended.** §10 item 10 of v0.7, now over
   comment corpora too: digraph and escape-sequence rates in comments
   across large TS/Python/C corpora, split by comment kind, with
   commented-out code measured separately. Gates stage 3 (§11).
4. **A strict block-bounded mode.** Should a profile (or a per-repo
   setting) forbid cross-prose-block sequences outright, upgrading
   `RNL01` to an error and eliminating concern 2's silent-reassociation
   case at the cost of expressiveness?
5. **Docstring approximation acceptability.** Is §3.3's lexical
   docstring rule good enough, or must the Python profile grow a real
   statement-level parse (a much heavier lexer) to close its divergence
   set?
6. **Embedded and multi-language hosts.** HTML `<script>`, Vue SFCs,
   Markdown fences containing TS that itself contains comments —
   profiles within profiles. The region model composes in principle
   (a region can carry a sub-profile); the lexing burden is real.
   Deferred.
7. **Formatter round-trips.** Define layout rules (or plugins) such
   that `prettier`/`black` never break a compiling annotation — or
   declare formatter interaction out of scope and document the failure.
8. **Markdown line stability.** Should the Markdown profile adopt G12
   (never collapse lines), harmonizing all profiles at the cost of
   occasionally uglier compiled Markdown? A breaking change to v0.7 §5
   behavior if adopted.
9. **Registry scope across a repository.** Source-host annotation makes
   the corpus a shared codebase, but the registry (§3.5) is per-user.
   Team vocabularies likely want a repo-level registry file with
   per-user overlays; the storage and merge semantics are unspecified.
10. **Dispatch extras.** Modelines, per-repo profile enable-lists
    (`.renownrc` restricting which extensions are scanned), and whether
    `renown track` should default to opt-in or opt-out for source
    trees.

## 11. Recommendation: adopt in stages, measure before widening

- **Stage 1 — Markdown as a profile (zero behavior change).** Implement
  the H1–H11 front end and re-express the existing language as the §3.1
  profile. Acceptance: the full v0.7 conformance corpus parses,
  queries, and compiles identically through the profile front end (the
  §3.1 isomorphism claim, made a regression test). Nothing user-visible
  changes; the abstraction is proven load-bearing before it carries new
  load.
- **Stage 2 — TS/JS and Python profiles.** Ship §3.2 and §3.3 behind
  their H11 artifacts: divergence sets published, golden partition
  tests in the corpus, `RN1xx` codes, `RNL01`/`RNL02` lints, `renown
  adopt`. Run the comment-corpus digraph study (§10 item 3) on real
  codebases *during* this stage — its numbers are stage 3's admission
  ticket, and they also validate or refute concern 1 for the two
  shipped profiles.
- **Stage 3 — broad profiles on demand.** Admit §6 rows as demand
  appears, each individually clearing H11 — no profile lands without a
  divergence set and partition tests, however simple its comment
  syntax looks. Rust and Shell are the expected hard cases (nested
  comments; here-docs) and should not be first.
- **Deferred indefinitely:** string-literal prose (§10 item 1) and
  embedded hosts (§10 item 6) — both reopen G11 or the lexing budget,
  and neither is needed for the core payoff.
- **Never weakened, at any stage:** opaque invariance (G11) admits no
  exceptions, and no profile ships without a published divergence
  set — the generalization is only worth having if "compiles to itself
  or fails loudly" survives it everywhere.
