# m1-interfaces — the pre-committed Wave-A (M1) public-interface contract

> **Status:** binding for all M1 TaskRequests · ADR-0005 · 2026-07-27 (system-architect).
> Normative sources: `specs/normative/renown-spec-1.0.md`, `renown-types-1.0.md`,
> `kernel-1.0.md`, `definition-protocol-1.0.md`, `CONFLICTS.md`. Where this file names a
> signature, code, or encoding rule, it is final: executors implement it verbatim.
> Changing anything here = contract change (new ADR + conformance-vector update).

## 0. Ground rules

- **Dependencies.** `@soverain/renown-core`: npm dep `arktype` ONLY. `@soverain/soverain-kernel`:
  `arktype` only. `@soverain/soverain-ir`: `arktype` + `@soverain/soverain-kernel`
  (`workspace:*`). Node/Bun builtins are permitted where listed; nothing else.
- **Purity.** kernel and ir modules perform no IO of any kind (no fs, env, clock, net;
  `node:crypto.createHash` is permitted in ir as pure computation). renown-core library
  modules are pure; only `src/cli.ts` touches fs/stdout/`process.exitCode`.
- **Error style.** Hostile-input boundaries return discriminated outcomes
  (`{ ok: true, … } | { ok: false, … }`). Programmer misuse throws the package's error
  class carrying a stable code (§4). No `neverthrow` in these three packages.
- **Brands** use the unique-symbol pattern of `renown-types-1.0.md` §2. Brand symbols are
  package-local and never shared across packages.
- All three packages re-export their entire public surface flat from `src/index.ts`
  (guarded; commits cite `[ADR-0005]`). No deep imports by any consumer, ever.

---

## 1. `@soverain/renown-core`

### 1.1 `src/types.ts` — identities, modifiers, graph records, diagnostics

```ts
export type SequenceId = string & { readonly [sequenceIdBrand]: true };
export type RagId = SequenceId & { readonly [ragIdBrand]: true };
export type RagName = string & { readonly [ragNameBrand]: true };
export type RagLexeme = string & { readonly [ragLexemeBrand]: true }; // lexer-constructed only
export type DocumentId = string & { readonly [documentIdBrand]: true };
export type CanonicalDecimal = string & { readonly [canonicalDecimalBrand]: true };

export type Sequence = readonly [parent: SequenceId | null, value: string, rags: readonly RagId[]];
export type Rag = Sequence & readonly [target: SequenceId, value: RagLexeme, metaRags: readonly RagId[]];

export interface ScalarModifier { readonly kind: "scalar"; readonly value: CanonicalDecimal; }
export interface IntervalModifier {
  readonly kind: "interval";
  readonly lower: CanonicalDecimal; readonly upper: CanonicalDecimal;
  readonly lowerClosed: boolean; readonly upperClosed: boolean;
}
export interface SetModifier { readonly kind: "set"; readonly values: readonly CanonicalDecimal[]; }
export type Modifier = ScalarModifier | IntervalModifier | SetModifier;
export interface ParsedRagLexeme { readonly name: RagName; readonly modifier: Modifier | null; }

export type RegionKind = "prose" | "exempt" | "opaque";
export interface SourceSpan {
  readonly documentId: DocumentId;
  readonly startByte: number; readonly endByte: number; // UTF-8 byte offsets, [start, end)
  readonly startLine: number; readonly endLine: number; // 1-based, inclusive
}
export interface SequenceRecord {
  readonly id: SequenceId;
  readonly sequence: Sequence;
  readonly span: SourceSpan | null;                 // null iff virtual
  readonly virtualKind: "corpus" | "document" | null;
}
export interface RenownGraph {
  readonly corpusRootId: SequenceId;
  readonly sequences: ReadonlyMap<SequenceId, SequenceRecord>;
  readonly ragIds: ReadonlySet<RagId>;
}

export type RnCode =
  | "RN001" | "RN002" | "RN003" | "RN004" | "RN005" | "RN006" | "RN007" | "RN008"
  | "RN101" | "RN102" | "RNL01";
export interface RenownDiagnostic {
  readonly code: RnCode;
  readonly severity: "error" | "lint";
  readonly message: string;                          // human text, NOT pinned by tests
  readonly span: SourceSpan | null;                  // pinned where §4 says so
}

export const ragNamePattern: RegExp; // /^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/  v0.9 grammar (CONFLICTS #1)
export function parseRagLexeme(value: string): ParsedRagLexeme | null;
export function canonicalDecimal(text: string): CanonicalDecimal | null; // grammar `real` → canonical, else null
export function compareDecimal(a: CanonicalDecimal, b: CanonicalDecimal): -1 | 0 | 1; // exact, no floats

// ArkType boundary validators (renown-types-1.0 §4); `.infer` assignable to the aliases above.
export const sequenceId: Type<SequenceId>;
export const ragId: Type<RagId>;
export const ragName: Type<RagName>;
export const ragLexeme: Type<RagLexeme>;   // narrows via parseRagLexeme(value) !== null
export const sequence: Type<Sequence>;
export const rag: Type<Rag>;
```

Modifier semantics (renown-spec-1.0 §3.3 rule 3; renown-types-1.0 §3 amended by CONFLICTS #2):

- All numeric payloads are **canonical decimal strings** (§1.9.1). `parseRagLexeme`
  canonicalizes numerals (`-0`→`0`, trailing-zero trim) and normalizes sets (sorted
  ascending by `compareDecimal`, deduplicated) but **preserves the written kind**, with
  one exception: a bare integer (`^wink5`) and a closed singleton interval (`[5,5]`)
  parse directly to `ScalarModifier` (spec: sugar). `{5}` parses to `SetModifier`.
- Rejections (return `null`): reversed interval `[1,0]`; empty interval `(1,1)`,
  `[1,1)`, `(1,1]`; empty set `{}` (unparseable by grammar); any non-`real` numeral.
- Registry declarations (`renown-types-1.0` §5) are **not** in M1; no declared-domain
  validator ships in this package in Wave A.

### 1.2 `src/tokens.ts` — host profiles and partition (renown-spec-1.0 §2)

```ts
export type HostProfileName = "markdown" | "text";   // extended by later ADRs (H11 gate)
export interface HostRegion { readonly kind: RegionKind; readonly startByte: number; readonly endByte: number; }
export type PartitionOutcome =
  | { readonly ok: true; readonly regions: readonly HostRegion[] }   // ordered, exhaustive, non-overlapping (H1)
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] }; // RN102
export interface HostProfile {
  readonly name: HostProfileName;
  partition(source: string, documentId: DocumentId): PartitionOutcome;
}
export const markdownProfile: HostProfile; // .md .markdown .rn — prose + exempt (H5), no opaque
export const textProfile: HostProfile;     // .txt — same exemption scan, no opaque
export function profileForPath(path: string): HostProfile | null; // H10; null → caller emits RN101
```

`profileForPath` in M1: `.md|.markdown|.rn` → markdown; `.txt` → text; compound forms
(`.ts.rn`, `.py.rn`) and everything else → `null` (their profiles arrive with later
milestones under H11 + a new ADR). The modal lexer (tree mode / modifier mode, D6) is
internal to this module — not exported.

### 1.3 `src/parse.ts` — parser → 3-tuple forest (renown-types-1.0 §1, §6)

```ts
export interface ParseOptions { readonly documentId: DocumentId; readonly profile: HostProfile; }
export type ParseOutcome =
  | { readonly ok: true; readonly graph: RenownGraph; readonly documentRootId: SequenceId;
      readonly lints: readonly RenownDiagnostic[] }                 // lints: RNL01 only
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };
export function parseDocument(source: string, options: ParseOptions): ParseOutcome;
```

Malformed input has no graph (renown-spec-1.0 §9.8): `ok: false` carries every
diagnostic found up to the failure plus the failure itself; `ok: true` graphs always
pass `validateGraph` (that conjunction is a conformance property).

### 1.4 `src/graph.ts` — multisets, meta-trees, invariants (renown-spec-1.0 §4; types §7)

```ts
export interface WrittenPair { readonly name: RagName; readonly modifier: Modifier | null; readonly occurrence: RagId; }
export interface InheritedPair extends WrittenPair { readonly source: SequenceId; } // sequence it was written on
export interface RagTree {
  readonly occurrence: RagId; readonly name: RagName; readonly modifier: Modifier | null;
  readonly children: readonly RagTree[];             // direct meta-tags, written order
}
export type GraphInvariant = "GI1"|"GI2"|"GI3"|"GI4"|"GI5"|"GI6"|"GI7"|"GI8"|"GI9"|"GI10"; // types-1.0 §7 items 1–10
export interface GraphViolation { readonly invariant: GraphInvariant; readonly message: string; readonly nodes: readonly SequenceId[]; }

export function writtenTags(graph: RenownGraph, id: SequenceId): readonly WrittenPair[];  // level-0, written only
export function fullTags(graph: RenownGraph, id: SequenceId): readonly InheritedPair[];   // multiset sum over ⪯ (§4.2)
export function metaTree(graph: RenownGraph, id: RagId): RagTree;                         // inspection, no closure (§6.3)
export function occurrenceLexeme(graph: RenownGraph, id: RagId): ParsedRagLexeme;
export function validateGraph(graph: RenownGraph): readonly GraphViolation[];             // [] = valid
```

Pins: `writtenTags`/`fullTags` accept text-sequence ids; a `RagId` or unknown id throws
`RangeError`. Virtual roots return `[]` from both (I13). Result order: ascending by the
contributing occurrence's `span.startByte` (document order). Duplicates preserved
(I12); meta-tags never appear (I8).

### 1.5 `src/canonical.ts` — exact-mode canonicalization (renown-spec-1.0 §6.4; CONFLICTS #3; D3/D5)

```ts
export function canonicalizeModifier(m: Modifier): Modifier; // idempotent, registry-blind
export function exactEquals(a: Modifier | null, b: Modifier | null): boolean; // κ-equality; null≡null; null≢m
export function exactKey(name: RagName, modifier: Modifier | null): string;   // hash key, canonical spelling
```

Collapse rules (syntax-level, registry-blind): closed `[x,x]` → scalar `x`; singleton
set `{x}` → scalar `x`; sets already sorted/deduplicated at parse; everything else
unchanged. `exactKey` renders the canonicalized modifier: `name` · `name[v]` ·
`name[l,u]` / `name[l,u)` / `name(l,u]` / `name(l,u)` · `name{v1,v2,…}` — no spaces;
unambiguous because canonical forms are unique. `5 ≡ [5] ≡ [5,5] ≡ {5}`;
`{4,5} ≢ [4,5]`; `[0,1) ≢ [0,1]`; on an integer-declared tag `[0,1)` still ≢ `[0]`
(documented intensionality — exact mode never consults a registry).

### 1.6 `src/strip.ts` — compilation (renown-spec-1.0 §7)

```ts
export type StripOutcome =
  | { readonly ok: true; readonly output: string; readonly lints: readonly RenownDiagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };
export function stripDocument(source: string, options: ParseOptions): StripOutcome;
```

Guarantees pinned by tests: fixture #1 `strip(RAG_AS_RULE_RN) === bytes(RAG_AS_RULE_MD)`;
clean-prose files compile byte-identically to themselves (G10); exempt/opaque bytes
copied from original slices (G11); Markdown empty-annotation-line collapse retained (§7.1).

### 1.7 `src/cli.ts` — dev CLI (bin `renown`; M1 verbs only)

`renown check <file> [--profile <name>] [--json]` · `renown strip <file> [--profile <name>] [--json]`.
Uses `node:util.parseArgs` + `node:fs` only. Exit codes: `0` ok · `1` diagnostics
reported · `2` usage/IO error. `--json` shapes (single line to stdout):
check → `{"ok":boolean,"diagnostics":RenownDiagnostic[]}`;
strip ok → `{"ok":true,"output":string}`, else `{"ok":false,"diagnostics":[…]}`.
Without `--json`, strip writes raw output to stdout (demo: `renown strip f.rn | diff - f.md`).
`check` = partition + parse + `validateGraph`. Not exported from `index.ts`.

### 1.8 `src/index.ts` export manifest

Everything declared in §1.1–§1.6 above, flat, nothing else. Guarded, `[ADR-0005]`.

### 1.9 Determinism pins (tests and golden fixtures rely on these exactly)

1. **Canonical decimal grammar.** Input grammar `real ::= "-"? integer ("." digit+)?`,
   `integer ::= "0" | nonzero digit*`. Canonical form: optional `-` (never on zero),
   integer part `0` or nonzero-led digits, optional fraction with **no trailing zeros**;
   `-0`/`-0.0…` → `0`; `2.0` → `2`; `0.50` → `0.5`. Exact identity = canonical string
   equality. Not grammar-`real` (exponents, `+`, leading zeros, `.5`, `1.`, `NaN`, `∞`)
   → `canonicalDecimal` returns `null`. Vector table in §5.3.
2. **Node identities** (content-independent, deterministic): source-backed node id =
   `` `${documentId}#b${startByte}-${endByte}` `` over the node's span; document root =
   `` `${documentId}#doc` `` (virtualKind `"document"`); corpus root = `"#corpus"`
   (virtualKind `"corpus"`, parent `null`, the only null parent — GI1).
3. **Span extents.** A text sequence's span covers `{<` through `>}` inclusive. A rag
   occurrence's span covers its name+modifier lexeme only (excluding `^`, commas, and
   its meta-tree parentheses). Line numbers 1-based; byte offsets 0-based half-open.
4. **Rag tuple value** = the as-written name+modifier lexeme (no normalization; raw
   spelling recoverable). Normalized identity lives in `occurrenceLexeme`/`canonical.ts`.
5. **Sequence value** (types-1.0 §6): nested text included, tag tokens excluded, exempt
   text included literally, opaque excluded, prose-block boundary contributes one blank
   line (H3), escapes appear in literal form. Virtual roots: value `""`, rags `[]`.
6. **Scar repair** (value and strip share it): remove the tag token; if it is preceded
   by whitespace and followed by whitespace, also remove the *preceding* whitespace run;
   if preceded by sequence-open/line-start/block-start, remove the *following* run; if
   followed by sequence-close/line-end/block-end, remove the *preceding* run. H8: a line
   emptied in a source profile stays as an empty decorated line (Markdown collapse
   exception per §7.1).
7. **Divergence scan (D1/D2, CONFLICTS #4).** The markdown/text profiles do NOT exempt:
   (a) indented code blocks — a maximal run of lines each indented ≥4 spaces or a tab,
   immediately preceded by a blank line; (b) container-prefixed fence lines — lines
   matching `^ {0,3}(?:(?:>|[-*+]|\d{1,9}[.)]) +)+ *(?:\`\`\`|~~~)`. While **no**
   sequence is open, these lines are ordinary prose: an active digraph there fails
   through normal strictness (typically RN001 at end of stream — the published, fixtured
   divergence). While a sequence **is** open, the parser runs the lexical scan above and
   rejects the document with **RN008** at the first divergence-region line the open
   span reaches. H5-exempt inline code spans and plain fences may be wholly contained
   in sequences (fixture #1 proves this; their text joins the sequence value).

---

## 2. `@soverain/soverain-kernel`

### 2.1 `src/types.ts` — WorkAtom universe + five brands (kernel-1.0 §1, §3, §5)

```ts
export type WorkAtomId = string & { readonly [workAtomIdBrand]: true };
export type ProcessId = string & { readonly [processIdBrand]: true };
export type ResourceId = string & { readonly [resourceIdBrand]: true };
export type OperationId = string & { readonly [operationIdBrand]: true };
export type MethodId = string & { readonly [methodIdBrand]: true };
export type ContentHash = string & { readonly [contentHashBrand]: true };
export type LabelId = string & { readonly [labelIdBrand]: true };
export type ArtifactId = string & { readonly [artifactIdBrand]: true };
export type SnapshotId = string & { readonly [snapshotIdBrand]: true };

export interface WorkAtom {
  readonly id: WorkAtomId; readonly process: ProcessId; readonly resource: ResourceId;
  readonly operation: OperationId; readonly method: MethodId;
  readonly before: ContentHash | null; readonly after: ContentHash | null;
  readonly labels: ReadonlySet<LabelId>; readonly evidence: ReadonlySet<ArtifactId>;
}
export interface WorkSnapshot { readonly id: SnapshotId; readonly atoms: readonly WorkAtom[]; }

export type ScalarField = "id" | "process" | "resource" | "operation" | "method" | "before" | "after";
export type SetField = "labels" | "evidence";

export type Rule =                                        // closed DSL: kernel-1.0 §2 + amendment 1
  | { readonly op: "always" } | { readonly op: "never" }
  | { readonly op: "eq"; readonly field: ScalarField; readonly value: string | null }
  | { readonly op: "in"; readonly field: ScalarField; readonly values: ReadonlySet<string | null> }
  | { readonly op: "has"; readonly field: SetField; readonly value: string }
  | { readonly op: "all"; readonly rules: readonly Rule[] }
  | { readonly op: "any"; readonly rules: readonly Rule[] }
  | { readonly op: "not"; readonly rule: Rule }
  | { readonly op: "glob"; readonly field: ScalarField; readonly pattern: string }   // glob-v1
  | { readonly op: "prefix"; readonly field: ScalarField; readonly value: string };

export type CompoundNoun = string & { readonly [compoundNounBrand]: true };
export const compoundNounPattern: RegExp;  // same grammar as renown ragNamePattern
export interface FormAtom { readonly noun: CompoundNoun; readonly rule: Rule; readonly guidance: string; } // guidance non-empty
export type FormExpr =
  | { readonly op: "atom"; readonly value: FormAtom }
  | { readonly op: "all"; readonly forms: readonly FormExpr[] }    // ≥1 operand
  | { readonly op: "any"; readonly forms: readonly FormExpr[] }    // ≥1 operand
  | { readonly op: "not"; readonly form: FormExpr };

export type KernelBrand = "paper" | "book" | "rag" | "note" | "print";
export type Form<B extends KernelBrand> = FormExpr & { readonly [formBrand]: B };
export type Paper = Form<"paper">; export type Book = Form<"book">; export type Rag = Form<"rag">;
export type Note = Form<"note">;  export type Print = Form<"print">;

export function paper(atom: FormAtom): Paper;  export function book(atom: FormAtom): Book;
export function rag(atom: FormAtom): Rag;      export function note(atom: FormAtom): Note;
export function print(atom: FormAtom): Print;  // constructors throw KernelError KR004/KR005 on bad noun/guidance

export class KernelError extends Error { readonly code: KrCode; }
export type KrCode = "KR001" | "KR002" | "KR003" | "KR004" | "KR005" | "KR006" | "KR010";
```

There is **no** rebranding function and no unbranded public FormExpr builder: forms are
built by the five constructors and the brand-preserving combinators (§2.3). Kernel `Rag`
is the reduced form; renown-core's `Rag` is the graph tuple — consumers alias imports
(`import { Rag as KernelRag }`). The brands are TS-nominal only; they erase in IR (§3).

### 2.2 `src/rule.ts` — constructors, boundary validation, canonical DSL serialization

```ts
export const always: Rule; export const never: Rule;
export function eq(field: ScalarField, value: string | null): Rule;
export function inSet(field: ScalarField, values: Iterable<string | null>): Rule;
export function has(field: SetField, value: string): Rule;
export function all(...rules: readonly Rule[]): Rule;   // rule-level all([]) evaluates true
export function any(...rules: readonly Rule[]): Rule;   // rule-level any([]) evaluates false
export function not(rule: Rule): Rule;
export function glob(field: ScalarField, pattern: string): Rule;    // throws KR003 on invalid pattern
export function prefix(field: ScalarField, value: string): Rule;

export interface KernelIssue { readonly code: KrCode; readonly path: readonly (string | number)[]; readonly message: string; }
export type RuleOutcome = { readonly ok: true; readonly rule: Rule } | { readonly ok: false; readonly errors: readonly KernelIssue[] };
export type FormExprOutcome = { readonly ok: true; readonly form: FormExpr } | { readonly ok: false; readonly errors: readonly KernelIssue[] };
export function parseRule(value: unknown): RuleOutcome;          // arktype-backed; rejects functions/classes (KR001),
export function parseFormExpr(value: unknown): FormExprOutcome;  // unknown ops/fields (KR002), bad globs (KR003)

export function matchGlobV1(pattern: string, value: string): boolean; // throws KR003 on invalid pattern
export function encodeRuleCanonical(rule: Rule): string;         // canonical JSON, §3.3 conventions
export function encodeFormExprCanonical(expr: FormExpr): string; // serializes as-is (no normalization)
```

**glob-v1 semantics** (pinned; M3 Landlock planner and M4 track rules reuse
`matchGlobV1` — never re-implement): anchored whole-string match over the field value;
`?` = exactly one char ≠ `/`; `*` = zero+ chars ≠ `/`; `**` = zero+ chars including `/`;
`{a,b}` = alternation (alternatives may contain `*` `?` literals; no nested braces;
empty alternatives allowed); **no character classes, no escapes**; `{` without matching
`}` is invalid (KR003); `}` and `,` outside braces are literals; comparison by Unicode
code point. `prefix` = `value.startsWith(prefix)`. `eq`/`in` compare with `===`
(null admitted); `glob`/`prefix`/`has` against a `null` field value are `false`.

### 2.3 `src/evaluate.ts` — evaluate / normalize / compile / explain (kernel-1.0 §2, §4, §8)

```ts
export function evaluate(rule: Rule, atom: WorkAtom): boolean;        // total, pure
export function evaluateForm(expr: FormExpr, atom: WorkAtom): boolean;
export function normalize(expr: FormExpr): FormExpr;   // idempotent; see pins below
export interface CompiledForm { readonly snapshot: SnapshotId; readonly members: ReadonlySet<WorkAtomId>; }
export function compileForm(expr: FormExpr, snapshot: WorkSnapshot): CompiledForm;
export function sameExtension(a: CompiledForm, b: CompiledForm): boolean; // throws KR010 on snapshot mismatch
export function subsetOf(a: CompiledForm, b: CompiledForm): boolean;      // throws KR010 on snapshot mismatch
export interface ExplainNode { readonly path: readonly number[]; readonly op: string; readonly verdict: boolean; }
export interface Explanation { readonly verdict: boolean; readonly nodes: readonly ExplainNode[]; }
export function explain(expr: FormExpr, atom: WorkAtom): Explanation; // no short-circuit; nodes in pre-order

export function and<B extends KernelBrand>(x: Form<B>, y: Form<B>): Form<B>;     // normalize(all(x,y))
export function or<B extends KernelBrand>(x: Form<B>, y: Form<B>): Form<B>;      // normalize(any(x,y))
export function exclude<B extends KernelBrand>(x: Form<B>, y: Form<B>): Form<B>; // normalize(all(x, not(y)))
export function notForm<B extends KernelBrand>(x: Form<B>): Form<B>;             // normalize(not(x))
```

Normalization pins: flatten nested same-op `all`/`any`; drop duplicate operands and sort
operands lexicographically by their `encodeFormExprCanonical` string; eliminate double
negation; collapse single-operand `all`/`any` to the operand. FormExpr-level `all`/`any`
require ≥1 operand (constructing empty throws KR006). Conformance properties:
commutativity/associativity/idempotence of `and`·`or`, `normalize∘normalize = normalize`,
compile homomorphism (`compile(x∧y) = compile(x) ∩ compile(y)`, etc. — kernel-1.0 §4),
`explain` deterministic (identical inputs ⇒ deep-equal output).

### 2.4 `src/index.ts` export manifest

Everything in §2.1–§2.3, flat. Guarded, `[ADR-0005]`.

---

## 3. `@soverain/soverain-ir`

### 3.1 `src/types.ts` — Definition record, 7 kinds, 8 ops (definition-protocol-1.0 §1–§3)

Imports `Rule`, `FormExpr` (types) from `@soverain/soverain-kernel`.

```ts
export type DefinitionKind = "desk" | "scope" | "rag-declaration" | "spectacle" | "sprint" | "process" | "setup";
export const KIND_VALUES: readonly DefinitionKind[];
export type DefinitionId = string & { readonly [definitionIdBrand]: true }; // 1–256 chars, no whitespace/control
export type NamespaceId = string & { readonly [namespaceIdBrand]: true };  // same constraint
export type RevisionId = string & { readonly [revisionIdBrand]: true };    // /^(0|[1-9][0-9]*)$/, monotone per id
export type IntString = string & { readonly [intStringBrand]: true };      // /^(0|[1-9][0-9]*)$/
export type Sha256Hex = string & { readonly [sha256HexBrand]: true };      // /^[0-9a-f]{64}$/
export type IsoUtcTimestamp = string & { readonly [isoUtcBrand]: true };   // YYYY-MM-DDTHH:MM:SSZ exactly
export type EffectTag = "fs-read" | "fs-write" | "spawn" | "net" | "clock" | "env"; // closed; extending = ADR

export interface GuidanceClause {  // composition preserves clause identity, never concatenates
  readonly clauseId: string; readonly source: string; readonly priority: IntString; readonly text: string;
}
export interface DefinitionRef { readonly id: DefinitionId; readonly revision: RevisionId; readonly digest: Sha256Hex; }
export interface RenownSourceRef { readonly documentId: string; readonly startByte: IntString; readonly endByte: IntString; }
export interface Provenance {
  readonly author: string; readonly tool: string;
  readonly source: RenownSourceRef | null; readonly createdAt: IsoUtcTimestamp;
}
export interface ProcessBody {     // the 5 canonical p-* fields, typed revision-bound refs (§2)
  readonly goal: DefinitionRef; readonly substrate: DefinitionRef; readonly criteria: DefinitionRef;
  readonly method: DefinitionRef; readonly scope: DefinitionRef;
}
export type ClosedExpr =
  | { readonly expr: "rule"; readonly rule: Rule }
  | { readonly expr: "form"; readonly form: FormExpr }
  | { readonly expr: "process"; readonly process: ProcessBody };

export interface Definition<K extends DefinitionKind = DefinitionKind> {
  readonly id: DefinitionId; readonly namespace: NamespaceId; readonly kind: K;
  readonly intension: ClosedExpr; readonly guidance: readonly GuidanceClause[];
  readonly revision: RevisionId; readonly provenance: Provenance;
  readonly schemaVersion: "soverain/definition@1"; readonly sourceDigest: Sha256Hex;
  readonly compilerVersion: string; readonly importGraph: readonly DefinitionRef[];
  readonly requiredEffects: readonly EffectTag[];
}

export type IrOpName = "meet" | "join" | "difference" | "restrict_resources"
  | "annotates" | "govern" | "then" | "worklist_of";
export const IR_OP_NAMES: readonly IrOpName[];  // semantics land with consuming packages (M3+)
```

Kind/intension admissibility (validated at decode, IR007): `desk`, `scope`,
`rag-declaration`, `spectacle`, `sprint` → `expr: "form"`; `process` → `expr: "process"`;
`setup` → `expr: "rule" | "form"`. Kernel brands are not represented in IR — `kind` is
the sort marker (prohibition 2 of definition-protocol-1.0 §5 is satisfied by the
envelope, not by a brand field).

### 3.2 `src/encode.ts` — canonical encoding + digest (definition-protocol-1.0 §4–§5)

```ts
export const SCHEMA_VERSION: "soverain/definition@1";
export function encodeCanonical(d: Definition): string;      // throws IrError (invalid record = programmer error)
export function digestDefinition(d: Definition): Sha256Hex;  // SHA-256(encodeCanonical(d)), lowercase hex, node:crypto
export function refOf(d: Definition): DefinitionRef;         // { id, revision, digest: digestDefinition(d) }
export interface IrIssue { readonly code: IrCode; readonly path: readonly (string | number)[]; readonly message: string; }
export type DecodeOutcome = { readonly ok: true; readonly definition: Definition } | { readonly ok: false; readonly errors: readonly IrIssue[] };
export function decodeDefinition(text: string): DecodeOutcome; // hostile-input boundary
export class IrError extends Error { readonly issues: readonly IrIssue[]; }
export type IrCode = "IR001" | "IR002" | "IR003" | "IR004" | "IR005" | "IR006" | "IR007";
```

Decode is validating (§4): unknown fields reject; unknown `schemaVersion` rejects;
`intension` is re-validated through kernel `parseRule`/`parseFormExpr` (anything
resembling code or a callback rejects, IR004); and decode **re-encodes and compares**:
if `text !== encodeCanonical(result)` the input is rejected as non-canonical (IR006).
The Rust broker (M12) implements the same discipline independently.

### 3.3 Canonical-encoding rules (the golden vectors pin exactly these)

1. UTF-8, LF only, no insignificant whitespace; one JSON object, no trailing newline.
2. Object keys sorted lexicographically by Unicode code point, recursively, at every level.
3. String escaping = ECMAScript `JSON.stringify`: shortest escapes `\" \\ \b \f \n \r \t`,
   other control chars as `\u00xx` lowercase hex; all other characters (incl. non-ASCII)
   literal UTF-8. Input must be well-formed Unicode (lone surrogates reject, IR003).
4. No JSON numbers anywhere: every numeric is a canonical decimal string (§1.9.1
   grammar; M1 records use only its integer subset via `IntString`/`RevisionId`).
   No floats, no NaN/Infinity ever.
5. Arrays are significance-ordered and the encoder **rejects** (never re-sorts) violations
   of the per-field order (IR005): `importGraph` sorted by (`id` asc, then `revision`
   numeric asc), no duplicate (id, revision); `requiredEffects` sorted lexicographically,
   unique; `guidance` as-authored (order significant, not sorted).
6. Kernel DSL payloads (`intension.rule` / `intension.form`) are embedded as the JSON
   values produced by kernel `encodeRuleCanonical`/`encodeFormExprCanonical`: same key
   sorting and escaping; `in.values` sets encode as arrays sorted null-first then by
   code point, unique; decode rebuilds `ReadonlySet`.
7. `digest = sha256(utf8(encodeCanonical(d)))` rendered as 64 lowercase hex chars.

### 3.4 `src/index.ts` export manifest

Everything in §3.1–§3.2, flat. Guarded, `[ADR-0005]`.

---

## 4. Error-code tables

### 4.1 RN-class (renown-spec-1.0 §13.1 + frozen-header adjudications D1–D7)

| Code | Name | Fires when (M1) | Severity | Span pinned? |
|---|---|---|---|---|
| RN001 | unclosed-sequence | active `{<` never closed; reported at end of prose stream with the open stack; incl. digraphs activated inside divergence regions with no open sequence (D1) | error | open delimiter |
| RN002 | stray-close | active `>}` with no open sequence, at the close | error | yes |
| RN003 | malformed-tag-token | word-initial `^` inside an open sequence that cannot parse as a complete tag token (incl. bad name grammar: `^Foo`, `^_x`, `^a--b`) | error | token start |
| RN004 | malformed-modifier | modifier violates syntax: `(0)` (D4: lookahead committed interval, comma required), `{}`, `(0.4)` bare-paren scalar, exponent/`+`/leading-zero numerals, unterminated bracket | error | modifier |
| RN005 | empty-denotation | semantically empty denotation: reversed `[1,0]`; empty `(1,1)`, `[1,1)`, `(1,1]` (D4 split: syntax→RN004, semantics→RN005) | error | modifier |
| RN006 | declaration-violation | **reserved** — cannot fire before the M2 registry (renown-spec-1.0 §4.6, §5) | error | — |
| RN007 | unbalanced-meta-tree | `(`/`)` imbalance inside a tag token's meta-tree | error | token |
| RN008 | code-region-divergence | an **open** sequence's span reaches a published-divergence code region (indented code block / container-prefixed fence, §1.9.7) — adjudication D2 | error | first divergence line |
| RN101 | unknown-profile | no profile for the path/extension and none supplied (H10) | error | null |
| RN102 | partition-failure | profile cannot produce a total partition (H9) | error | best-effort |
| RNL01 | sequence-crosses-block | sequence crosses a prose-block boundary (H7) | lint | open delimiter |

`-0` never diagnoses: it canonicalizes to `0` before identity (D5). The modal lexer is
the documented D6 resolution; the O(n·d) bound is strategy-only (D7).

### 4.2 KR-class (kernel) · 4.3 IR-class (ir)

| Code | Meaning | | Code | Meaning |
|---|---|---|---|---|
| KR001 | not a closed rule (function/class/thunk present) | | IR001 | unknown field |
| KR002 | unknown op or field name | | IR002 | unsupported schemaVersion |
| KR003 | invalid glob-v1 pattern | | IR003 | invalid format (id/ns/revision/digest/timestamp/decimal/Unicode) |
| KR004 | invalid compound noun | | IR004 | closed-expr violation (via kernel KR001/KR002/KR003) |
| KR005 | empty guidance | | IR005 | canonical array order violated (importGraph/requiredEffects/in.values) |
| KR006 | empty FormExpr composition | | IR006 | input is not the canonical encoding (re-encode mismatch) |
| KR010 | snapshot mismatch in extension comparison | | IR007 | kind/intension admissibility mismatch |

## 5. Golden vectors and shared fixtures

### 5.1 `conformance/fixtures/ir/golden-definitions.json` — schema

```json
{ "schemaVersion": "soverain/ir-golden@1",
  "vectors": [ { "name": "…", "definition": { }, "canonical": "…", "sha256": "…" } ] }
```

`definition` is the record as a JSON value; `canonical` the exact `encodeCanonical`
output; `sha256` its digest. The five vector **inputs** are pinned as: (1) `scope-min` —
kind `scope`, one `paper`-shaped atom, `glob("resource","src/**")` rule, empty guidance/
importGraph/requiredEffects, revision `0`; (2) `desk-rule` — kind `desk`, form atom with
`all(inSet("operation",[null,"read"]), prefix("resource","docs/"))`; (3) `spectacle-guided` —
kind `spectacle`, two guidance clauses in non-alphabetical authored order (pins clause-order
significance); (4) `process-min` — kind `process`, `ProcessBody` with five refs to
`scope-min`'s `{id, revision, digest}`; (5) `effects-imports` — kind `setup`, `expr:"rule"`
(`always`), `requiredEffects ["fs-read","spawn"]`, two-entry sorted `importGraph`. All use
`namespace "soverain.dev"`, `compilerVersion "m1"`, `provenance {author:"conformance",
tool:"golden-vectors", source:null, createdAt:"2026-07-27T00:00:00Z"}`. The W2
golden-vectors task computes `canonical`/`sha256` once, self-checks encode∘decode
round-trips, and the file freezes (guarded path; M12 Rust must reproduce it byte-for-byte).

### 5.2 `conformance/fixtures/ir/decimals.json` — cross-implementation decimal vectors

`[{ "input": string, "canonical": string | null }]` with at least:
`"5"→"5"`, `"0"→"0"`, `"-0"→"0"`, `"-0.0"→"0"`, `"0.50"→"0.5"`, `"2.0"→"2"`,
`"-1.5"→"-1.5"`, `"1996"→"1996"`, `"0.5"→"0.5"`, `"1.230"→"1.23"`, `"-0.000"→"0"`,
`"00"→null`, `"05"→null`, `"1."→null`, `".5"→null`, `"1e3"→null`, `"+1"→null`,
`"Infinity"→null`. A conformance test runs renown-core `canonicalDecimal` and ir's
format validation over the same vectors (the sanctioned dual implementation, ADR-0005).

### 5.3 Fixtures importable from `@soverain/conformance` during M1

| Named export | File | Available | Content |
|---|---|---|---|
| `RAG_AS_RULE_RN` / `RAG_AS_RULE_MD` | `fixtures/renown/rag-as-rule.{rn,md}` | now (M0) | fixture #1 strip round-trip pair |
| `RENOWN_CONTRASTIVE` | `fixtures/renown/contrastive.json` | export added by W4 propositions task | §13.2 minimal pairs with expected classification |
| `RENOWN_INDENTED_DIGRAPH` | `fixtures/renown/indented-code-digraph.md` | W4 propositions task | digraph in indented code, no open sequence → RN001 |
| `RENOWN_SEQ_OVER_INDENTED` | `fixtures/renown/sequence-over-indented-code.md` | W4 propositions task | open sequence spanning indented code → RN008 |
| `IR_GOLDEN_DEFINITIONS` | `fixtures/ir/golden-definitions.json` | export added by W2 golden-vectors task | §5.1 |
| `IR_DECIMALS` | `fixtures/ir/decimals.json` | W2 golden-vectors task | §5.2 |

Fixture *files* are pre-committed to `main` before Wave-A dispatch (`[ADR-0005]`);
`conformance/fixtures.ts` export lines are added only by the two tasks named above.
Tasks earlier in the DAG use inline vectors plus the two existing exports; `test_content`
never guesses fixture paths. Prop 6 (declaration monotonicity) ships at M1 only as its
degenerate empty-environment instance; its real suite arrives with the M2 registry.

## ADR-0021 compatibility bridge addendum

The additive bridge surface is defined by
`specs/contracts/renown-1.1-bridge.md` and exported flat from
`@soverain/renown-core`:

```ts
export type RenownGrammarVersion = "renown/1.0" | "renown/1.1";
export interface RenownVersionInspection {
  readonly grammarVersion: RenownGrammarVersion;
  readonly declared: boolean;
  readonly directiveEnd: number;
}
export const RENOWN_1_1_DIRECTIVE: "#!renown/1.1";
export const RENOWN_SUPPORTED_GRAMMAR_VERSIONS: readonly RenownGrammarVersion[];
export function inspectRenownGrammarVersion(source: string): RenownVersionInspection;
export function unsupportedRenownGrammarDiagnostic(
  source: string,
  documentId: DocumentId,
  supported?: readonly RenownGrammarVersion[],
): RenownDiagnostic | null;
```

`RN103` is the stable unsupported-recognized-grammar diagnostic. The bridge
reports it before partition, parse, graph construction, or strip output.
