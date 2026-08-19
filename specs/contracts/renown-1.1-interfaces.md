# Renown 1.1 consolidated interface contract

> Governing under ADR-0021 and `specs/normative/renown-authority.json`.

## 1. Core

`@soverain/renown-core` exports:

```typescript
type RenownGrammarVersion = "renown/1.0" | "renown/1.1"
type BaseFamilyKey = string & BaseFamilyKeyBrand
const RENOWN_1_1_DIRECTIVE = "#!renown/1.1"
const RENOWN_SUPPORTED_GRAMMAR_VERSIONS: readonly RenownGrammarVersion[]
const BASE_FAMILY_ALGORITHM = "base_ascii_v1"
function baseAsciiV1(name: RagName): BaseFamilyKey
function inspectRenownGrammarVersion(source: string): RenownVersionInspection
function eraseRenownGrammarDirective(source: string): string
function scanRagNameText(source: string, start?: number, version?: RenownGrammarVersion): RagNameScan
function isRagNameForVersion(source: string, version: RenownGrammarVersion): source is RagName
```

The directive detector and projector are byte-defined and locale-independent.
`parseDocument`, `stripDocument`, and code-profile equivalents inspect or
receive one grammar version and use the same scanner.

## 2. Index and queries

`INDEX_SCHEMA_VERSION` is 2. `INDEX_MIGRATIONS[0]` remains the frozen schema-1
migration and `[1]` is the projection-only schema-2 migration.

`@soverain/renown-index` adds:

```typescript
type FamilyQueryOutcome =
  | { readonly ok: true; readonly family: FamilyQueryEnvelope }
  | { readonly ok: false; readonly errors: readonly RxIssue[] }

function queryFamily(
  handle: IndexHandle,
  corpusRoot: string,
  name: string,
  options?: QueryOptions,
): FamilyQueryOutcome
```

Legacy selector and query types do not acquire a `family` member. CLI
`query --family <name>` is a separate route and JSON output carries
`schema: "renown-family-query/1"`.

Corpus and occurrence rows carry `family_algorithm`. Documents carry
`grammar_version`; occurrences carry `base_family`, `start_line`, and
`end_line`. The line columns are exact for schema-2 writes and nullable only
for migrated schema-1 rows. An unsupported algorithm is RX002 and produces no
answer or reindex.

## 3. AST, compile, and export compatibility

For a 1.1 input, `renown-ast/1.document` adds
`grammarVersion: "renown/1.1"`. The property remains absent for 1.0 so frozen
1.0 envelopes remain byte-compatible.

`DocumentParser` may expose `strip(source, documentId)`. Code profiles do so,
allowing `compileWithMap` to use the same host-aware stripper. Directive
characters are absent from compile output and the original line boundary is
retained. Existing export rows continue to carry exact names and provenance;
family data is retrieved through the separately versioned family API.

## 4. Capabilities

CLI `capabilities [--json]`, LSP initialize `capabilities.experimental.renown`,
and MCP tool `capabilities` publish:

```json
{
  "schema": "renown-capabilities/1",
  "grammarVersions": ["renown/1.0", "renown/1.1"],
  "familyAlgorithm": "base_ascii_v1",
  "familyQuery": true
}
```

The core-only CLI reports `familyQuery: false`. MCP `query` adds mode `family`
without changing `written` or `scope` results.

## 5. Family cards

`@soverain/renown-identity` exports the closed family-card types and:

```typescript
function virtualFamily(family: FamilyQueryEnvelope, existing?: LexemeFamilyCard): LexemeFamilyCard
function familyNeedsMaterialization(card: LexemeFamilyCard): boolean
function materializeFamilyCard(family: FamilyQueryEnvelope, options: FamilyMaterializationOptions): FamilyMaterializationOutcome
function materializeIndexedFamilies(handle: IndexHandle, corpusRoot: string): IndexedFamilyMaterializationReport
function appendFamilySense(card: LexemeFamilyCard, options: ...): LexemeFamilyCard
function appendSenseDefinition(card: LexemeFamilyCard, senseId: FamilySenseId, text: string, provenance: string, recordedAt?: string): LexemeFamilyCard
function resolveFamilySenses(card: LexemeFamilyCard, resolver: FamilySenseResolver, options?: ResolveFamilyOptions): Promise<LexemeFamilyCard>
function recordResolvedBinding(card: LexemeFamilyCard, bindingId: FamilyBindingId, senseId: FamilySenseId, provenance: string, recordedAt?: string): LexemeFamilyCard
```

Materialization is a best-effort side effect returning a discriminated outcome.
No parser, save, compile, index, or query API imports or calls a resolver.

## 6. Editor behavior

LSP name-run detection and VS Code authoring validation consume the shared 1.1
scanner. An existing `lexemes/<base>.rn` location takes precedence for family
definition lookup; hover/card metadata continues to expose the selected exact
form. Created definition cards, family cards, and visible `.rnd` member heads
begin with `#!renown/1.1`; composite `.rnd` projections omit member directives
from the editor view while retaining their member-source byte offsets.
