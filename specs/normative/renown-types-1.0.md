<!-- FROZEN NORMATIVE COPY — renown-types-1.0 -->

> **FROZEN NORMATIVE COPY — `renown-types-1.0` (v1 implementation contract)**
> Source: `renown-types.md` at tag `spec-baseline-1.0` · Frozen: 2026-07-27 · ADR-0004
> Conflict resolutions: `specs/normative/CONFLICTS.md` · Decision record: find-tradeoffs `renown-1.0-freeze`
> The source file remains historical; **this copy is the contract**. This path is
> ADR-guarded: changes require an accepted `[ADR-NNNN]` reference (and, from dogfood
> gate D3, a Written unlock commit).
>
> **Amendments applied to the source (normative deltas):**
> 1. §3 rag-lexeme EBNF and `ragNamePattern` (hyphen-only names) are **superseded** by
>    the renown-spec-1.0 grammar (`_` separators and digit segments admitted). The
>    lexer/parser, not a regex, remains the deciding authority (§4 rule unchanged).
> 2. Numeric modifier payloads (`ScalarModifier.value`, interval bounds) are stored as
>    **canonical decimal strings**, not host `number` (CONFLICTS.md #2). ArkType boundary
>    validators narrow strings; float64 mirrors are index-only.
> 3. Everything else — the 3-tuple, branded IDs, sidecar records, virtual roots, and the
>    **10 graph invariants of §7** — is normative as written and is enforced by
>    `conformance/` whole-graph validators.

---

# Renown Type Definitions

**Status:** Data-model companion to `renown-spec-0.8.md`. The grammar and
language semantics remain normative in the specification; this document
defines an in-memory and persisted representation for them.

## 1. Design

Every semantic sequence is represented by the same three-element tuple:

```typescript
type Sequence = readonly [
	parent: SequenceId | null,
	value: string,
	rags: readonly RagId[],
]
```

The elements mean:

1. `parent` points to the node immediately above this node in sequence space.
   For a text sequence that is its nearest non-identical proper containing
   sequence; for a rag it is the sequence or rag that the rag modifies. Only
   a virtual root may use `null`.
2. `value` is the value in the sequence's own space. For a text sequence it
   is the semantic text produced by the Renown parser. For a rag it is the
   rag lexeme: a name followed by an optional modifier.
3. `rags` contains the identities of the rags written directly on this
   sequence. For a rag these are its meta-rags. An empty array is the sole
   representation of no rags; `null` is not allowed here.

The tuple is deliberately normalized. It stores identities rather than
embedding other tuples, so a sequence has one authoritative value and can be
indexed, updated, and referenced without copying its descendants.

## 2. Identities and refinements

```typescript
declare const sequenceIdBrand: unique symbol
declare const ragIdBrand: unique symbol
declare const ragNameBrand: unique symbol
declare const ragLexemeBrand: unique symbol
declare const documentIdBrand: unique symbol

export type SequenceId = string & {
	readonly [sequenceIdBrand]: true
}

// RagId is a refinement of SequenceId.
export type RagId = SequenceId & {
	readonly [ragIdBrand]: true
}

export type RagName = string & {
	readonly [ragNameBrand]: true
}

// Only the Renown lexer may construct this brand.
export type RagLexeme = string & {
	readonly [ragLexemeBrand]: true
}

export type DocumentId = string & {
	readonly [documentIdBrand]: true
}

export type Sequence = readonly [
	parent: SequenceId | null,
	value: string,
	rags: readonly RagId[],
]

export type Rag = Sequence & readonly [
	target: SequenceId,
	value: RagLexeme,
	metaRags: readonly RagId[],
]
```

`Rag` is a subtype of `Sequence`: its first element excludes `null`, its
second element narrows `string` to `RagLexeme`, and its third element is
unchanged. `RagId`, `RagLexeme`, and the modification edge supply the
contextual fact that a value such as `hello` came from `^hello`; spelling
alone cannot distinguish it from the text sequence `{<hello>}`.

## 3. Rag names and modifiers

A rag lexeme contains one name and at most one modifier. Comma-separated
siblings and parenthesized meta-rags are represented by graph edges, not
inside the lexeme.

```ebnf
rag-lexeme ::= rag-name modifier? ;
rag-name   ::= letters ( "-" letters )* ;
letters    ::= ( "a" … "z" )+ ;
modifier   ::= integer | scalar | interval | set ;
integer    ::= "0" | nonzero digit* ;
scalar     ::= "[" real "]" ;
interval   ::= ( "[" | "(" ) real "," real ( "]" | ")" ) ;
set        ::= "{" real ( "," real )* "}" ;
real       ::= "-"? integer ( "." digit+ )? ;
```

The name portion therefore matches:

```typescript
export const ragNamePattern = /^[a-z]+(?:-[a-z]+)*$/
```

Names such as `confidence-level` and `poetic-rhythm` are valid;
`confidence_level`, `-rhythm`, `dead--pan`, and `Rhythm` are not.

The parser normalizes modifier syntax to a discriminated value:

```typescript
export type ScalarModifier = {
	readonly kind: "scalar"
	readonly value: number
}

export type IntervalModifier = {
	readonly kind: "interval"
	readonly lower: number
	readonly upper: number
	readonly lowerClosed: boolean
	readonly upperClosed: boolean
}

export type SetModifier = {
	readonly kind: "set"
	readonly values: readonly number[]
}

export type Modifier =
	| ScalarModifier
	| IntervalModifier
	| SetModifier

export type ParsedRagLexeme = {
	readonly name: RagName
	readonly modifier: Modifier | null
}
```

All numbers must be finite mathematical reals. Sets are sorted and
deduplicated. Bare integers, bracketed scalars, closed singleton intervals,
and singleton sets canonicalize to a `ScalarModifier` when exact identity is
computed. Empty or reversed intervals and empty sets are rejected as required
by the spec.

## 4. ArkType boundary validators

ArkType validates values at the storage boundary. The Renown lexer/parser,
not a regular expression, decides whether source text is a sequence or rag
and constructs the brands.

```typescript
import { type } from "arktype"

declare function parseRagLexeme(value: string): ParsedRagLexeme | null

export const sequenceId = type("string").brand("SequenceId")
export const ragId = sequenceId.brand("RagId")

export const ragName = type("string")
	.narrow((value, ctx) =>
		ragNamePattern.test(value) ||
		ctx.reject({ expected: "a lowercase hyphen-separated rag name", actual: value })
	)
	.brand("RagName")

export const ragLexeme = type("string")
	.narrow((value, ctx) =>
		parseRagLexeme(value) !== null ||
		ctx.reject({
			expected: "a Renown rag name with an optional valid modifier",
			actual: value,
		})
	)
	.brand("RagLexeme")

export const sequence = type([
	sequenceId.or(type("null")),
	"string",
	ragId.array(),
])

export const rag = type([
	sequenceId,
	ragLexeme,
	ragId.array(),
]).brand("Rag")

// In an implementation that uses these validators as its source of truth,
// infer these instead of redeclaring the static aliases from section 2.
export type ArkSequence = typeof sequence.infer
export type ArkRag = typeof rag.infer

// Compile-time witness that every Rag is assignable to Sequence.
const ragIsASequence = (value: ArkRag): ArkSequence => value
```

The branded tuple remains a three-element runtime value. Branding adds no
fourth field. `parseRagLexeme` must implement the grammar and semantic checks
above; the ArkType predicate is the enforcement boundary that prevents an
unvalidated string from acquiring `RagLexeme`.

## 5. Declared rag domains

A rag occurrence and a rag-domain declaration are different types. The tuple
records one written occurrence. A declaration is an ArkType validator applied
by the registry to that occurrence's parsed scalar values:

```typescript
export type RagValue<Name extends RagName, Value> = {
	readonly name: Name
	readonly value: Value
}

export const ragValue = type({
	name: ragName,
	value: "unknown",
})

export const confidenceLevel = ragValue.and({
	name: "'confidence-level'",
	value: "0 <= number <= 1",
})
```

For a scalar modifier, the declaration validates that scalar. For a finite
set, it validates every member. For an interval, the compiler proves that the
whole interval lies inside the declared domain by comparing bounds and their
openness; it does not merely sample values. This domain gate does not change
the three-element occurrence representation.

## 6. Graph and source records

Tuple identity, source location, and host-profile information live in sidecar
records rather than changing the three-element representation:

```typescript
export type RegionKind = "prose" | "exempt" | "opaque"

export type SourceSpan = {
	readonly documentId: DocumentId
	readonly startByte: number
	readonly endByte: number
	readonly startLine: number
	readonly endLine: number
}

export type SequenceRecord = {
	readonly id: SequenceId
	readonly sequence: Sequence
	readonly span: SourceSpan | null
	readonly virtualKind: "corpus" | "document" | null
}

export type RenownGraph = {
	readonly corpusRootId: SequenceId
	readonly sequences: ReadonlyMap<SequenceId, SequenceRecord>
	readonly ragIds: ReadonlySet<RagId>
}
```

Source-backed sequences have a span. Virtual corpus and document roots do
not. Virtual roots organize storage but are excluded from Renown query
results, tag inheritance, and compilation; treating them as semantic spans
would incorrectly allow a rag in one document to tag the whole corpus.

The text-sequence value follows v0.8 H3 and H7: nested text is included,
written rag tokens are excluded, exempt text is included literally, opaque
text is excluded, and prose-block boundaries contribute the prescribed blank
line. The raw source spelling remains recoverable through `SourceSpan` and
the source file rather than being duplicated in the tuple.

## 7. Graph invariants

ArkType enforces the local tuple shapes. The parser or a whole-graph
validator must additionally enforce these relational invariants:

1. `corpusRootId` exists and its parent is `null`; no other node has a null
   parent.
2. Every non-null parent and every rag reference resolves to an existing
   sequence.
3. Parent edges are acyclic.
4. Every `RagId` identifies a tuple that passes the `rag` validator.
5. If sequence `s` contains `r` in `s[2]`, then `r[0] === s.id`.
6. Every rag instance occurs in exactly one target's third element. This
   edge, rather than the lexeme alone, determines rag membership.
7. A text sequence's parent is its nearest proper containing text sequence;
   its source span is strictly contained by that parent's span unless the
   parent is virtual.
8. The third element contains only rags written directly on the node. Tags
   inherited from nested text sequences are computed or cached separately,
   never inserted into the tuple.
9. A rag's third element contains only its direct meta-rags. Meta-rags never
   enter text-sequence inheritance.
10. Sequence and rag occurrence order is preserved, including repeated rags
    with the same name and modifier.

These checks preserve the spec's distinction between written and inherited
rags and prevent dangling pointers, cycles, mismatched back-pointers, and
cross-document propagation.

## 8. Example

For:

```renown
{<to the store ^wink5(kind,friendly(platonic9)) today>}
```

the graph has one text sequence with `wink5` in its third element. `wink5`
has `kind` and `friendly` in its third element, and `friendly` has
`platonic9` in its third element:

```text
to the store today
└── wink5
    ├── kind
    └── friendly
        └── platonic9
```

Only `(wink, 5)` participates in text-sequence tag inheritance. The other
three nodes remain in rag space and are returned by inspection of that
specific `wink5` occurrence.
