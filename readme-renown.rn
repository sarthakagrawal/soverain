# Renown

*Drop-in replacement for the Renown section of README.md, rebuilt against spec v0.6 and the mathematical review.*

Renown extends Markdown with one construct: the tagged sequence. Wrap any span of text in `{<` and `>}`, and any `^word` inside the span is a tag on it. Everything else is ordinary Markdown. Files use the `.rn` extension by convention and compile to vanilla `.md`.

The guarantee has two halves, and both are load-bearing. Every Markdown document that contains no unescaped `{<` or `>}` — in practice, every Markdown document — is already a valid Renown document and compiles to itself. And no document is ever silently corrupted: Renown compiles faithfully or fails loudly with a location. There is no third outcome.

### Quickstart

```renown
I went {<to the store ^wink5 today>}
```

- sequence text: `to the store today`
- tags: `(wink, 5)`
- compiles to: `I went to the store today`

Tags carry values — bare integers, real scalars, intervals, and finite sets, in standard mathematical notation:

```renown
{<a fine wine ^oak3 ^vintage{1996,1998} ^sweetness[0,1) ^acidity[-1,1]>}
```

Tags are first-class: a tag instance can itself be tagged. Parentheses hold a tag's meta-tags — they describe the *tag*, not the text:

```renown
I went {<to the store ^wink5(kind,friendly(platonic9)) today>}
```

Sequences nest, and tags flow upward — a tag on an inner span also tags every containing span. Meta-tags never flow anywhere:

```renown
# weekly_report
## Monday
{<I sold a salmon ^poetic-rhythm>}.
## Thursday
{<They have won ^punchline {<I have retreated from fishing {<forever ^deadpan>}>}.
{<I shall retire to a writing life now ^posh,comedy>}.>}
```

A sequence can span the whole file — delimiters live above Markdown's block structure, so headings and paragraphs are fair game:

```renown
{<^author(builder) ^rw(editor)
# Parser redesign
Everything in this document is one sequence, tagged once, at the top.
>}
```

### Queries

Three query kinds, each answering a different question, each with exactly one result policy:

```bash
renown query --written '^deadpan' weekly_report.rn   # where was deadpan written?
# weekly_report.rn:6  "forever"                        ^deadpan
# → every span where the tag was typed; streamable

renown query --scope '^deadpan' weekly_report.rn     # what content is in scope of deadpan?
# weekly_report.rn:5-6  "They have won I have retreated from fishing forever. …"
# → the maximal disjoint spans that inherit the tag; no overlap, no double-counting

renown query --inspect '^wink' journal.rn            # what is the nature of this wink?
# journal.rn:12  wink5 ── kind
#                      └─ friendly ── platonic9
# → the meta-tree, read directly off the instance
```

Values match in two modes. Exact is the default — you get what you wrote. Field reads modifiers as sets of reals and matches on intersection — opt in when you mean it:

```bash
renown query --written '^wink5' notes/            # matches wink5 and nothing else
renown query --written '^wink5' --field notes/    # also matches wink[4,6] — 5 is inside
renown query --scope '^confidence[0.9,1]' --field notes/  # everything asserted at ≥0.9
```

### Renown alone

Renown depends on nothing else in Soverain — no Harkness, no Writ, no AI anywhere in the loop. It is a compiler and an index, and both run standalone:

```bash
npm install renown
renown track ~/notes          # watch a directory; every save re-checks and re-indexes
renown check draft.rn         # validate: exit code + located errors, nothing else
renown compile draft.rn       # emit clean Markdown, all annotation stripped
```

Tracked files are indexed into a single SQLite database (`~/.renown/index.db`). Exact-mode lookups are a hash probe on `(name, canonical value)` straight to a posting list — every sequence carrying a tag comes back in O(1) expected time, independent of corpus size. Field-mode interval queries ride SQLite's R\*-tree module. SQLite is the default because it is one zero-config file that already covers both index shapes; swap it when your corpus stops looking like one person's notes:

| store | when it wins |
|---|---|
| SQLite (default) | single file, zero config, R\*-tree covers field mode |
| LMDB | memory-mapped reads, embedding Renown inside another tool |
| DuckDB | columnar analytics across a very large corpus |
| Postgres | many concurrent writers, a team-shared registry |

### Typed tags

Vocabulary is open — a new tag costs nothing to coin, and the registry lints near-misses (`^rhthym` when `^rhythm` exists) instead of rejecting. But a tag can be *declared*, and declarations are ArkType types that gate at compile time:

```typescript
import { tag } from "renown"

const wink = tag({ value: "number.integer" })
const confidence = tag({ value: "0 <= number <= 1" })
```

```renown
{<the lexer is single-pass ^confidence[0.95]>}   compiles
{<the lexer is single-pass ^confidence[1.5]>}    RN006 domain-violation
```

Declarations are monotone: adding one fails exactly the documents that violate it, and deleting one never breaks a compiling corpus. Migrate a vocabulary the way you migrate a codebase — loosely first, strictly where it earns it.

### Renown + Harkness

`tag()` accepts any ArkType type — and a Harkness agent *is* an ArkType type. The composition is 1:1 and one-directional: Renown never imports Harkness, but anything Harkness defines is already a valid tag declaration.

```typescript
import { agent } from "harkness"
import { tag } from "renown"

const Builder = agent({
	read: "src/**/*.{ts,tsx} | test/**",
	write: "src/**/*.{ts,tsx}",
	exec: "'bun test'",
})

// the agent becomes the renown tag ^builder
export const builder = tag(Builder)
```

An agent tag modifying an authorship tag is provenance:

```renown
{<Rewrote the tokenizer as a two-state lexer. ^author(builder)>}
```

```bash
renown query --inspect '^author(builder)' ~/notes   # every span builder wrote
```

An agent tag modifying an operation tag is access control. `read`, `write`, and `exec` ship with Renown, and the shorthands are nothing but type composition — each one is exactly the operations beneath it:

```typescript
import { tag, read, write, exec } from "renown"

// these ship as built-ins; shown because they are two lines each, not magic
export const rw = tag(read.and(write))   // read + write, no exec
export const rx = tag(read.and(exec))    // read + exec, no write
```

```renown
{<^rw(builder) ^rx(deployer)
# Deploy checklist
Builder may revise this checklist; deployer may only read and run it.
>}
```

With the Harkness daemon running, permission tags compose with an agent's own definition by intersection — both must allow, so the system stays safe-by-default:

```typescript
Builder.allows("~/notes/deploy.rn")    // true  — ^rw(builder) grants read+write
Deployer.allows("~/notes/deploy.rn")   // read/exec true, write false — ^rx only
Reviewer.allows("~/notes/deploy.rn")   // false — no grant names reviewer
```

The access-control list is a sentence in the document it protects.

### Renown + Writ

Writ codegens `renown/tags` from your registry the same way it codegens `writ/desks` from your library — every tag, declared or coined, becomes an importable, typechecked identifier. Desks filter on them:

```typescript
import { desk } from "writ"
import { builder } from "renown/tags"

// every writing containing a sequence the builder agent wrote
const BuilderWrote = desk({
	writings: "**/*.rn",
	renown: "^author(builder)",
})
```

And because a desk is also an ArkType type, it works as a tag too — `tag(poetry)` lets `^poetry` claim a span for the poetry desk from inside the prose.

All three at once, and this still isn't amateur hour: a permission tag written in a document defines a desk, and the desk defines the agent allowed to work it.

```typescript
import { agent } from "harkness"
import { desk } from "writ"
import { tag, rw } from "renown"

const Editor = agent({ write: "**/*.rn" })
export const editor = tag(Editor)

// the queue of documents whose own text grants editor read+write
const EditorQueue = desk({
	writings: "**/*.rn",
	renown: "^rw(editor)",
})

// scope the agent to exactly that desk: a grant written in prose
// becomes a permission enforced on disk
const ScopedEditor = Editor.and(agent(EditorQueue))
```

Drop `^rw(editor)` into a draft and it enters the editor's queue; delete the tag and the file leaves the agent's world. No config file changed hands.

### The mathematics, briefly

Renown's semantics is order-theoretic, not geometric. Sequences nest but never partially overlap, so a document's spans form a forest under containment; tags propagate upward, so the spans in scope of a tag always form an up-set of that forest — which is why every scope query has a unique answer, a canonical set of maximal disjoint spans. Written tags and full inherited tag sets are two coordinates of one structure, interconvertible by Möbius inversion on the containment order. Exact matching is canonical equality (hashable — the O(1) probe above); field matching is set intersection (interval-indexable). None of this requires vector spaces or machine learning; when a statistical layer is wanted, the multiset of tags in scope of a sequence embeds canonically into a real vector space, and that embedding — not the core semantics — is the interface for it.
