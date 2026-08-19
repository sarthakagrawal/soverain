# Renown Type Definitions 1.1

**Status:** Governing type companion to `renown-spec-1.1.md`  
**Base:** the frozen `renown-types-1.0.md`

All 1.0 graph, modifier, ID, span, sequence, rag, declaration, and validation
types remain normative. The following declarations are the 1.1 additions and
deltas.

```typescript
export type RenownGrammarVersion = "renown/1.0" | "renown/1.1"

export interface RenownVersionInspection {
  readonly grammarVersion: RenownGrammarVersion
  readonly declared: boolean
  readonly directiveEnd: number
}

export const RENOWN_1_1_DIRECTIVE: "#!renown/1.1"
export const RENOWN_SUPPORTED_GRAMMAR_VERSIONS:
  readonly RenownGrammarVersion[]
```

`RenownGraph.grammarVersion` records the grammar used to construct that graph.
Legacy manually assembled 1.0 fixtures may omit the property; consumers must
interpret absence as `renown/1.0`.

## Canonical scanner

```typescript
export interface RagNameScan {
  readonly ok: boolean
  readonly start: number
  readonly end: number
}

export function scanRagNameText(
  value: string,
  start?: number,
  version?: RenownGrammarVersion,
): RagNameScan

export function isRagNameForVersion(
  value: string,
  version: RenownGrammarVersion,
): value is RagName

export function parseRagLexeme(
  value: string,
  version?: RenownGrammarVersion,
): ParsedRagLexeme | null
```

The default remains 1.0 for compatibility. Parsers pass their inspected
document version explicitly. Scanner success requires the complete name to
follow the versioned letters/separators/digit-segment grammar.

## Base-family projection

```typescript
declare const BaseFamilyKeyBrand: unique symbol

export type BaseFamilyKey = string & {
  readonly [BaseFamilyKeyBrand]: true
}

export const BASE_FAMILY_ALGORITHM: "base_ascii_v1"
export function baseAsciiV1(name: RagName): BaseFamilyKey
```

`BaseFamilyKey` is not assignable to `RagName` without explicit validation and
is never accepted where exact identity is required.

## Family queries

```typescript
export interface FamilyOccurrenceHit {
  readonly ragId: string
  readonly exactName: RagName
  readonly exactLexeme: string
  readonly modifier: Modifier | null
  readonly baseFamily: BaseFamilyKey
  readonly familyAlgorithm: "base_ascii_v1"
  readonly targetId: string
  readonly targetKind: "sequence" | "rag"
  readonly order: number
  readonly span: SpanOut
  readonly grammarVersion: RenownGrammarVersion
  readonly provenance: {
    readonly corpusRoot: string
    readonly documentPath: string
    readonly occurrenceId: string
  }
}

export interface FamilyQueryEnvelope {
  readonly schema: "renown-family-query/1"
  readonly baseFamily: BaseFamilyKey
  readonly familyAlgorithm: "base_ascii_v1"
  readonly occurrences: readonly FamilyOccurrenceHit[]
}
```

This surface is additive. `SelectorMode`, `Selector`, `QueryOutcome`, exact
keys, written/scope matches, and inspection envelopes retain their 1.0 types.

## Family cards and resolution

```typescript
export type FamilyFormId = `form${number}`
export type FamilySenseId = `sense${number}`
export type FamilyBindingId = `binding${number}`

export interface LexemeFamilyCard {
  readonly schema: "renown-lexeme-family/1"
  readonly baseFamily: BaseFamilyKey
  readonly familyAlgorithm: "base_ascii_v1"
  readonly forms: readonly FamilyForm[]
  readonly senses: readonly FamilySense[]
  readonly bindings: readonly SenseBinding[]
}

export interface SenseBinding {
  readonly id: FamilyBindingId
  readonly occurrenceId: string
  readonly state: "unresolved" | "provisional" | "resolved"
  readonly senseId: FamilySenseId | null
  readonly alternatives: readonly SenseCandidate[]
  readonly resolver: { readonly id: string; readonly version: string } | null
  readonly evidence: readonly string[]
  readonly recordedAt: string | null
  readonly provenance: FamilyOccurrenceHit["provenance"]
  readonly history: readonly BindingRevision[]
}
```

Forms, senses, bindings, and definition revisions use stable append-only IDs.
Definitions are histories nested under a sense. Entity/proposition references
are links and never make a family card their authority.
