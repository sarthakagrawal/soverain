# definition-protocol-1.0 — the many-sorted Definition IR (v1 contract)

> **FROZEN NORMATIVE DOCUMENT** (distilled; no single source file) · Frozen: 2026-07-27 ·
> ADR-0004. Distilled from: `design_questions/isomorphic-scopes/README.md` §4,
> `design_questions/codex-analysis/rust-port/README.md` §6,
> `design_questions/rust-vs-typescript/README.md` §12, and
> `genAI-tradeoffs/analyses/soverain-native-workflow-implementation-path.md`.
> Implemented by `@soverain/soverain-ir`. The canonical encoding defined here is the
> future TypeScript↔Rust handoff and is the **first thing frozen**: golden vectors live in
> `conformance/fixtures/ir/` and breaking them is a contract change (ADR required).

## 1. The Definition record

Every persistent Soverain definition — of any sort — is one record:

```ts
interface Definition<K extends DefinitionKind> {
  id: DefinitionId              // stable, namespace-scoped, content-independent identity
  namespace: string             // e.g. "user", "soverain.dev", app namespaces
  kind: K                       // the sort — see §2; never coerced across sorts
  intension: ClosedExpr         // closed expression in the kernel-1.0 Rule/FormExpr DSL
                                //   (or a ProcessBody for kind "process") — NO functions
  guidance: GuidanceClause[]    // structured clauses {clauseId, source, priority, text};
                                //   composition preserves clause identity, never concatenates
  revision: RevisionId          // monotone per id; every reference to a definition is
                                //   revision-bound
  provenance: Provenance        // author principal, tool, source document/span (a renown
                                //   ref when applicable), created-at
  schemaVersion: string         // "soverain/definition@1"
  sourceDigest: Sha256Hex       // digest of the authoring source that produced this record
  compilerVersion: string       // authoring-compiler version that emitted the IR
  importGraph: DefinitionRef[]  // every referenced definition, each {id, revision, digest}
  requiredEffects: EffectTag[]  // declared effect surface (fs-read, fs-write, spawn, net…)
}
```

The last five fields are the reproducibility key (rust-vs-typescript §12's 10 required IR
fields, merged with identity/namespace/kind/revision/provenance above).

## 2. The seven definition kinds (sorts)

`desk` · `scope` · `rag-declaration` · `spectacle` · `sprint` · `process` · `setup`

Sorts are **nominal**. There is no subtyping between sorts, no structural coercion, and no
shared "universal record" beyond this envelope. The `process` kind is three objects, not
one: `ProcessDefinition` / `ProcessRun` / `ProcessResult` (trust3-os correction) — the
5-field canonical process (`p-goal`, `p-substrate`, `p-criteria`, `p-method`, `p-scope`)
is a `ProcessDefinition` whose fields are **typed, revision-bound references** to
definitions of the appropriate sorts.

## 3. The eight named operations

Cross-sort behavior exists only as these named IR operations (never operator overloading):

| Op | Sorts | Meaning |
|---|---|---|
| `meet` | same-sort | intersection/narrowing (commutative, associative, idempotent) |
| `join` | same-sort | visible union (never the default) |
| `difference` | same-sort | exclusion |
| `restrict_resources` | scope × desk-snapshot | narrow a scope's resource universe to a snapshot |
| `annotates` | renown-occurrence × any | evidence/description edge — **carries no authority** |
| `govern` | spectacle × process-def | attach guidance+guarantee refs to a process |
| `then` | sprint × sprint | ordered sequencing — lives outside the commutative algebra |
| `worklist_of` | sprint → desk-snapshot | explicitly lossy projection (order and state dropped) |

Every operation's output records its inputs by `{id, revision, digest}` in `importGraph`.

## 4. Canonical encoding + digest

- Canonical form: UTF-8 JSON, object keys sorted lexicographically, arrays in
  significance order, **all numerics as canonical decimal strings** (CONFLICTS #2), no
  floats, no NaN/Infinity, LF only, no insignificant whitespace.
- `digest(d) = SHA-256(encodeCanonical(d))`, rendered lowercase hex.
- Decoding is validating: unknown fields reject; unknown `schemaVersion` rejects;
  `intension` is re-parsed against the closed DSL grammar — **anything resembling code or
  a callback rejects**. The broker (M12+) revalidates independently in Rust; the golden
  vectors in `conformance/fixtures/ir/` are the cross-language contract.

## 5. Prohibitions (binding)

1. No closures, thunks, class instances, or host-language type names in any serialized
   definition (rust-port §6 verbatim: "Do not serialize trait objects, closures, Rust
   type names, or TypeScript callbacks").
2. No sort-erasing generic container ("everything is a Form") above kernel-1.0's branded
   kernel — representation uniformity is not semantic isomorphism (CONFLICTS #9).
3. No implicit lifts: every cross-sort adapter is a named function in
   `@soverain/soverain-lifts` declaring direction, information loss, and revision binding.
4. No definition becomes authority by existing (authority-model-1.0 §2): the IR's `scope`
   kind is an InertTemplate until grounded.
