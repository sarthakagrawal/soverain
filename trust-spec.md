# Trust: a definition-aware superset of Rust for Soverain

**Status:** hypothetical language design and requirements specification, draft
0.1. Trust is not implemented. This document refactors the Sovera proposal in
[`ideal-language.md`](design_questions/rust-vs-typescript/ideal-language.md)
around a stricter compatibility premise: valid Rust remains valid Trust.

**Working name:** **Trust**. The name expresses the language's purpose: make the
reason a program is accepted, rejected, or authorized visible in the program
itself. It is unrelated to Rust's `unsafe` trust boundary except where this
specification says so explicitly.

**Product sources:** this draft incorporates the product philosophy and five
primitives described in [`README.md`](README.md), and treats
[`renown-spec-0.9.md`](renown-spec-0.9.md) as the controlling Renown design.
Where the README's aspirational examples conflict with Renown v0.9 or a
fail-closed security boundary, this document preserves the user-facing intent
through typed adapters rather than claiming that unlike things are literally
one type.

Normative words such as **MUST**, **MUST NOT**, **SHOULD**, and **MAY** describe
the hypothetical language contract. Code using Trust extensions is
illustrative syntax until a grammar is ratified. Unmodified Rust examples use
ordinary Rust syntax and semantics.

---

## 1. Refactoring judgment

The Sovera proposal identifies the right language-level needs: native memory
safety, reified schemas, exact values, explicit authority, structured
concurrency, definition algebra, lossless source coordinates, and one
explainable semantic kernel. Its principal adoption weakness is intentional:
it is a new language that does not preserve Rust source compatibility.

Trust changes that decision. It follows the relationship TypeScript has to
JavaScript, but begins from a much stronger base language:

> Every conforming Rust program is a Trust program. Trust adds definition,
> schema, refinement, effect, capability, explanation, and component forms
> without weakening Rust's type, ownership, memory, concurrency, layout, or
> performance rules.

This analogy has a limit. JavaScript accepted by TypeScript does not thereby
become fully statically typed. Likewise, a legacy Rust crate accepted by Trust
does not thereby acquire effect containment, hermetic builds, reified schemas,
or capability security. Trust reports the exact guarantee profile of every
artifact and never markets compatibility as verification.

The refactor keeps Sovera's intended guarantees and efficiencies in the
**contained Trust profile** while providing a gradual path from ordinary Rust:

```text
unchanged Rust crate
  -> Trust-compatible crate
  -> definition-aware Trust crate
  -> effect-checked Trust crate
  -> contained Trust crate or capability-limited component
```

No source rewrite is required for the first step. Later steps are explicit and
may expose ambient assumptions that ordinary Rust legitimately leaves to
library convention.

Trust also makes one Soverain principle more fundamental than the Sovera draft
did:

> A definition is not documentation attached after type checking. A
> definition is a typed, revisioned compiler object whose relevant clauses
> travel with every use, composition, conversion, denial, and diagnostic.

That rule is especially important for Renown tags. A tag occurrence resolves
to a tag definition; a tag definition refers to the rules and dimensions that
constrain it; and a Soverain process that uses the tag acquires those definition
dependencies. If the process is invalid, the compiler reports the minimal
definition path from the process use to the violated rule.

## 2. Executive specification

Trust is a general-purpose, native systems and application language that is a
source-compatible superset of Rust and the normative implementation language
for the proposed Soverain stack.

It combines:

- Rust's syntax, ownership, borrowing, algebraic data types, traits, generics,
  deterministic destruction, `Send`/`Sync`, native compilation, `unsafe`
  boundary, C interoperability, Cargo ecosystem, and zero-cost abstraction
  model;
- definition-authoring ergonomics associated with TypeScript and ArkType:
  inference, structural definition records, one declaration serving static and
  runtime validation, fast editor feedback, generated surfaces, and gradual
  tightening; and
- Soverain-specific facilities: first-class definitions and explanations,
  decidable refinements, exact decimals and intervals, effect rows, affine
  capabilities, typed source coordinates, portable quoted policy, structured
  concurrency, and capability-limited components.

Its two central laws are:

> A schema's static type, runtime validator, canonical codec, reflection data,
> generated editor surface, and migration identity are projections of one
> compiler-checked declaration.

> A decision's diagnostic is a projection of the definitions and rules that
> caused it, preserving the relevant dependency path all the way to the use
> that failed.

Trust produces four kinds of artifacts from one language:

1. native Rust-compatible libraries and executables;
2. contained native services and privileged brokers;
3. capability-limited WebAssembly components; and
4. generated TypeScript, C, protocol, and schema facades.

There is one canonical evaluator for Soverain definitions. Generated facades
may construct and transport definitions; they do not independently implement
Renown parsing, definition algebra, permission decisions, or process state
transitions.

## 3. Goals, non-goals, and priority

### 3.1 Goals

Trust MUST provide:

1. **Rust inclusion.** Stable, edition-selected Rust source can enter a Trust
   workspace without semantic rewrites.
2. **Rust-equivalent baseline safety.** Safe Rust compiled as Trust retains
   Rust's type, ownership, memory-safety, and data-race guarantees.
3. **Native efficiency.** No mandatory garbage collector, VM, hidden universal
   boxing, or schema reflection cost in code that does not use those features.
4. **Gradual strengthening.** Crates and modules can adopt definitions,
   schemas, effects, capabilities, and containment independently, with honest
   boundary types for code not yet migrated.
5. **Reified definitions.** Soverain types carry typed human meaning, machine
   rules, identities, revisions, dependencies, and explanation projections.
6. **Definition-aware diagnostics.** Relevant definition clauses and rule
   dependencies propagate from the failing leaf to the enclosing process,
   with stable machine-readable traces.
7. **One schema declaration.** Static type, validator, codec, reflection,
   editor data, migration surface, and bindings do not drift.
8. **Explicit authority.** Externally observable effects require declared
   effect rows and matching unforgeable capabilities in contained code.
9. **Deterministic resources.** Rust ownership and `Drop` remain the base;
   affine capabilities and compiler-checked terminal obligations cover
   security and async/fallible cleanup.
10. **Safe concurrency.** Rust `Send`/`Sync` remain valid; contained Trust adds
    structured task ownership, bounded channels, deadlines, and supervisors.
11. **Lossless source work.** Bytes, Unicode text, source revisions, coordinate
    spaces, slices, maps, and host partitions cannot be confused silently.
12. **Exact Renown values.** Finite decimals, rationals, intervals, finite
    sets, scale types, and exact/overlap query semantics preserve v0.9.
13. **Portable extension.** The same source can target native code or a
    schema-based component ABI, subject to an explicit portability check.
14. **Reproducible distribution.** Cargo compatibility is retained while
    Trust adds build-capability declarations, provenance, effect inventories,
    and hermetic contained builds.
15. **Local-first operation.** Personal definitions, indexes, and data remain
    local unless an explicit capability authorizes transfer.

### 3.2 Non-goals

Trust does not attempt to:

- make every accepted Rust crate contained or hermetic;
- retroactively infer accurate effects for arbitrary FFI, build scripts, or
  procedural macros without trusted summaries;
- guarantee bit-identical output to `rustc` rather than observable Rust
  compatibility;
- erase the role of `unsafe`, the compiler, runtime, OS, or hardware from the
  trusted computing base;
- prove termination, absence of deadlock, bounded allocation, or policy intent
  for arbitrary programs;
- infer the meaning or truth of natural language;
- authenticate a Renown authorship claim without an identity provider;
- turn inline annotations into ambient authority;
- make all five Soverain primitives one undifferentiated type;
- serialize arbitrary closures as policy;
- provide a stable native Rust ABI where Rust itself does not;
- make every semantic refinement relation decidable; or
- replace conformance tests, measurements, threat models, and audits with
  language branding.

### 3.3 Design priority

When goals conflict, Trust uses this order:

```text
Rust semantic compatibility for the Rust subset
  > semantic and security soundness of opted-in Trust guarantees
  > deterministic failure and definition provenance
  > preservation of user data
  > authoring and migration ergonomics
  > predictable resource use
  > throughput
  > syntax convenience
```

Compatibility does not permit a Trust extension to weaken Rust. Soundness does
not permit the compiler to claim a profile that an unchanged dependency graph
does not satisfy.

## 4. Rust superset contract

### 4.1 Source inclusion

For a supported Rust edition `E`, let `R_E` be the set of crates accepted by
the corresponding supported stable Rust language, excluding invocations that
depend on compiler bugs or deliberately unspecified internal diagnostics. Let
`T_E` be the set of crates accepted by Trust in edition `E`.

Trust MUST maintain:

```text
R_E subset-of T_E
```

For every crate in `R_E`, Trust MUST preserve:

- name resolution and privacy;
- type inference and trait selection;
- ownership, move, borrow, lifetime, and drop semantics;
- pattern-match and control-flow behavior;
- `unsafe` obligations and undefined-behavior boundary;
- integer overflow behavior for the selected build profile;
- panic and unwinding/abort configuration;
- `async`/`Future` semantics exposed by Rust;
- `Send` and `Sync` derivation;
- `repr(C)`, `repr(transparent)`, and other stable layout commitments;
- conditional compilation and Cargo feature selection; and
- observable behavior at supported foreign interfaces.

Trust MAY emit different diagnostics, metadata, symbol names, or optimized
machine code where Rust does not specify them. A conformance mode MUST be
available for differential testing against the paired Rust toolchain.

### 4.2 Editions and extension grammar

Trust is edition-parametric. A package selects both a Rust base edition and a
Trust extension edition. An omitted Trust edition means Rust-compatible mode.

Trust extensions use contextual syntax only in positions where the selected
Rust grammar would otherwise reject the construct. Existing Rust identifiers,
raw identifiers, macro token trees, attributes, and generated source remain
valid. Proposed contextual item introducers include:

```text
schema
definition
effect
capability
component
service
actor
```

A declarative or procedural macro receives the same token trees it would
receive in Rust unless it explicitly opts into a typed Trust macro phase.
Trust syntax nested inside an opaque Rust macro token tree is not interpreted
twice.

The reference file extension is `.trust`. `.rs` files are accepted directly,
including in mixed crates. Renaming a valid `.rs` file to `.trust` MUST NOT
change its Rust-subset meaning.

### 4.3 Compiler and Cargo compatibility

The reference compiler is `trustc`. It supports a documented `rustc`-compatible
invocation subset sufficient for Cargo orchestration. The reference package
entry point is `cargo trust`.

An ordinary `Cargo.toml` and `Cargo.lock` remain valid. Trust-specific metadata
is additive:

```toml
[package.metadata.trust]
edition = "2026"
profile = "checked"
definitions = ["src/definitions.trust"]

[package.metadata.trust.effects]
deny = ["legacy.ambient"]
```

A future `Trust.toml` MAY provide workspace-wide policy, but it cannot replace
Cargo metadata in a way that makes an unchanged Rust crate unbuildable.

Build scripts and procedural macros remain supported in Rust-compatible mode.
They are classified as compile-time code with `build.legacy` authority until
their inputs and effects are declared. A contained build MUST sandbox them,
replace them with hermetic equivalents, or reject the graph. Trust never calls
an arbitrary build script hermetic because Cargo successfully ran it.

### 4.4 Library and ABI compatibility

Trust can consume Rust source crates, Rust metadata produced by the paired
toolchain cohort, C ABIs, and schema/component protocols.

The compatibility promises are:

- Rust-subset public types follow their selected Rust layout rules.
- Rust's native ABI remains compiler-cohort-specific and unstable where Rust
  says it is unstable.
- Trust-only structural records, effect rows, schema values, and definition
  objects do not silently acquire a stable Rust ABI.
- Stable cross-version boundaries use C-compatible types or versioned schema
  plus protocol.
- A Trust crate exported as an ordinary Rust library generates a Rust facade
  whose boundary validates Trust-only invariants.

### 4.5 Semantic preservation, not textual lowering

Trust is not required to translate all extensions into readable Rust source.
It may lower to a shared compiler IR, LLVM, Cranelift, Wasm, or another backend.
The normative requirement is that the Rust subset behaves as Rust and Trust
extensions satisfy this specification.

Generated Rust is a debug and interoperability artifact, not a second
normative evaluator. A definition, effect check, or Renown rule cannot disappear
merely because its lowered Rust type-checks.

## 5. Guarantee profiles and gradual adoption

### 5.1 Profiles

Every module and final artifact has a machine-readable guarantee profile:

| Profile | What it guarantees |
|---|---|
| `rust` | Rust-subset type, ownership, memory, and concurrency guarantees; no Trust effect or definition completeness claim |
| `checked` | `rust` plus Trust schemas, definitions, refinements, exact values, structured diagnostics, and checked Trust boundaries |
| `effectful` | `checked` plus complete effect rows; legacy or unknown behavior is represented by explicit effects |
| `contained` | `effectful` plus no ambient/unknown authority, capability possession for every external effect, hermetic imports/builds, and contained dependency closure |
| `component` | `contained` semantics inside a declared component world with host-supplied limits and capabilities |

Profiles form an obligation order, not a source-language fork. A contained
module may call a Rust module only through a boundary that exposes its
effects, panic behavior, unsafe trust, resource behavior, and validation
contract.

### 5.2 Unknown and legacy effects

Unannotated Rust functions do not become pure by assumption. At a Trust
boundary they receive an inferred or declared summary. If no sound summary is
available, their effect includes:

```text
legacy.ambient
legacy.panic
legacy.blocking
```

and, where applicable, `foreign.unsafe` as an audit marker. This is conservative
and may be refined by reviewing the crate, importing a signed interface
summary, or wrapping it behind a broker/component.

`legacy.ambient` is not permission. It is evidence that the compiler cannot
establish containment. A `contained` artifact rejects it.

### 5.3 Migration is monotone

Adding a sound definition, schema, or effect summary may reveal invalid uses,
but it does not change the behavior of already-valid Rust-subset operations.
Removing a Trust annotation may lower the reported profile; it cannot let an
artifact retain a guarantee badge it no longer earns.

Migration tooling SHOULD suggest boundaries in this order:

1. inventory `unsafe`, FFI, build scripts, proc macros, panics, and ambient I/O;
2. reify persisted and IPC types as schemas;
3. add definitions and stable rule identities;
4. infer then review effect rows;
5. thread explicit capabilities through external operations;
6. replace detached concurrency with task groups or supervisors; and
7. close `legacy.*` effects to reach `contained`.

### 5.4 Whole-artifact claims

An executable's profile is no stronger than its reachable dependency closure
and entry-point configuration. The compiler emits a guarantee manifest naming:

- compiler and language editions;
- source and dependency digests;
- profile achieved and obligations not achieved;
- unsafe/FFI/build-script/proc-macro inventory;
- effect and capability inventory;
- schema and definition revisions;
- component worlds and brokers; and
- test, proof, audit, and conformance artifacts referenced by the build.

## 6. Static type system

### 6.1 Rust types remain foundational

Trust retains Rust's:

- scalar and compound values;
- structs, enums, unions, references, raw pointers, slices, arrays, and tuples;
- ownership, borrowing, lifetimes, moves, and `Drop`;
- generics, traits, associated types, `impl Trait`, and trait objects;
- closures, async blocks, futures, and pinning;
- module privacy and visibility;
- `Option<T>` and `Result<T, E>` conventions; and
- lexical `unsafe` boundary.

Trust does not replace the borrow checker with invisible reference counting.
Libraries may provide persistent immutable values and compiler escape analysis
may elide copies, but Rust move and alias rules remain observable exactly where
Rust makes them observable.

### 6.2 Added type forms

Trust adds:

- row-polymorphic immutable structural records;
- reified `Schema<T>` values;
- decidable refinement types;
- exact `Decimal`, `Rational`, `Interval<T>`, and `FiniteSet<T>` types;
- nominal quantities and source-coordinate spaces;
- function effect rows;
- affine capability types and terminal resource obligations;
- typed quoted expressions;
- definition and explanation references;
- component import/export worlds; and
- typed actors, supervisors, and bounded channels.

These forms lower to native representations selected by the compiler and
standard library. No universal dynamic object representation is required.

### 6.3 Structural authoring, nominal authority

Immutable authoring records may be structural:

```trust
type Named = { name: Text };

fn label<T: Named>(value: &T) -> Text {
    value.name.clone()
}
```

Identity, authority, units, revisions, and semantic sorts remain nominal:

```trust
opaque type SequenceId = Digest;
opaque type TagOccurrenceId = Digest;
opaque type RevisionId = Digest;
opaque type DefinitionId<Sort> = Digest;
```

Opaque constructors are private. Checked public constructors establish their
invariants. Two opaque types with identical representations remain
incompatible.

Structural record values that cross a Rust boundary are materialized as a
generated nominal struct or canonical schema value. There is no dynamic field
lookup penalty unless the program requests it.

### 6.4 Union, intersection, and exclusion

Trust distinguishes types, schemas, and same-sort domain algebra:

- Rust `enum` and Trust schema unions represent alternatives.
- `A | B` in schema position accepts either schema.
- `A & B` in structural schema position accepts both constraints.
- `Schema<A> - Schema<B>` accepts A and rejects B only inside the terminating
  schema language.
- same-sort Soverain values use lawful `Meet`, `Join`, and `Difference`
  instances.
- cross-sort operations use named adapters.

The compiler never interprets record-field collision as last-writer-wins. It
never interprets `Sprint & AgentPolicy` without a named adapter and law.

### 6.5 Refinements

A refinement is a pure, total, decidable predicate:

```trust
schema Probability = Decimal where 0 <= value && value <= 1;
schema NonEmptyText = Text where value.scalar_count() > 0;
schema PositiveDuration = Duration where value > Duration::ZERO;
```

The refinement language permits finite comparisons, boolean combinations,
bounded collection quantification, bounded regular languages, exact numeric
constraints, and structurally terminating schema functions. It forbids I/O,
time, randomness, mutation, unbounded recursion, arbitrary Rust callbacks, and
plugin calls.

For constants, validation may occur at compile time. For dynamic values, the
same generated validator returns `Result<Refined, SchemaError>`. The compiler
has a deliberately limited implication solver. Outside that fragment it
returns `Unknown` and requires a checked conversion or an imported proof.

### 6.6 No implicit semantic conversion

Trust preserves Rust casts on Rust primitive types exactly as Rust defines
them. Trust semantic types add no implicit numeric or coordinate conversion:

- `Integer` does not silently become `Float64`;
- `Decimal` does not silently round through binary float;
- percent probability does not become unit probability;
- a year does not become a scalar weight;
- a byte offset does not become a UTF-16 offset;
- distinct dimensions do not compare without a named conversion; and
- a serialized descriptor does not become a capability.

Checked, exact, saturating, wrapping, lossy, and reinterpreting conversions are
distinct APIs. Layout reinterpretation remains `unsafe`.

## 7. Reified schemas and definitions

### 7.1 One schema, several projections

A `schema` declaration creates:

1. a static type;
2. a runtime value `Schema<T>`;
3. a validator `Unknown -> Result<T, SchemaError>`;
4. a canonical descriptor and encoding;
5. reflection metadata;
6. editor and language-server data;
7. property/fuzz generators where derivable;
8. migration and database scaffolds where requested; and
9. optional Rust, TypeScript, C, JSON Schema, and component bindings.

```trust
schema Sequence @version(1) = {
    parent: Option<SequenceId>,
    value: Text,
    written: Vec<TagOccurrenceId>,
};
```

The compiler owns correspondence among projections. A library cannot replace
the generated validator with a different predicate while retaining the schema
identity.

Every persisted schema declares an encoding version. Its canonical descriptor
fixes field identity independent of source order, Unicode normalization policy,
exact decimal representation, map/set order, duplicate treatment, unknown
field and variant behavior, defaults, migration IDs, digest algorithm, and
domain separator. Unknown data is rejected, preserved opaquely, placed in a
named extensions field, or migrated explicitly; it is never silently dropped.

### 7.2 Definition items

A definition is a compiler-known, schema-encodable semantic object:

```trust
definition tag confidence {
    summary: "Confidence in the tagged judgment.";
    meaning: "A probability the author would use as a fair betting belief.";
    rule modifier: Probability;
    rule no_certainty: value < 1;
    remediation: "Use a finite value from 0 through 1, and reserve 1.";
}
```

Every definition has:

```trust
trait Definition<Sort> {
    type Canonical;

    fn id(&self) -> DefinitionId<Sort>;
    fn revision(&self) -> DefinitionRevision<Sort>;
    fn normalize(&self) -> Result<Self::Canonical, DefinitionError>;
    fn clauses(&self) -> &[DefinitionClause];
    fn dependencies(&self) -> Set<AnyDefinitionRef>;
    fn required_effects(&self) -> EffectSet;
    fn explain(&self, audience: ExplanationAudience) -> Explanation;
}
```

A `definition` item contains two inseparable projections:

- **denotation** — typed machine rules, schemas, algebra, dependencies, and
  adapters that determine acceptance and behavior; and
- **explanation** — summary, meaning, rationale, examples, counterexamples,
  remediation, provenance, and information classification tied to those rules.

Explanation prose cannot override denotation. A rule cannot be public without
a stable rule identity and at least a terse generated explanation. This keeps
compiler errors useful even when an author supplies no polished prose.

The standard clause schema is closed and typed:

```trust
schema DefinitionClause =
    | Summary(text: Text)
    | Meaning(text: Text)
    | Rule(id: DefinitionClauseId, predicate: RuleExpr, message: Text)
    | Rationale(for_rule: DefinitionClauseId, text: Text)
    | Example(for_rule: DefinitionClauseId, value: CanonicalValue)
    | Counterexample(for_rule: DefinitionClauseId, value: CanonicalValue)
    | Remediation(for_rule: DefinitionClauseId, action: RemediationAction)
    | Provenance(source: DefinitionSource);
```

These are the **definition sections** exposed by compiler and editor tooling.
The relevance algorithm selects clauses by their typed relation to the failed
rule; it does not keyword-search prose or append the whole definition to every
error.

### 7.3 Clause identity and revisions

Each rule, meaning statement, example, and remediation has a stable
`DefinitionClauseId`. A definition revision hashes:

- normalized denotation;
- clause identities and relevant explanation text;
- resolved dependency revisions;
- schema version;
- adapter/interpreter versions; and
- the normalization algorithm version.

Cosmetic source formatting does not change a revision. Changing a machine rule
or its user-facing meaning does. Diagnostics record both the stable definition
identity and exact revision.

### 7.4 Definitions are inert

Constructing or importing a definition performs no I/O and grants no
authority. A definition may describe effects, but action follows a separate
flow:

```text
definition
  -> validate
  -> normalize
  -> resolve and freeze revisions
  -> derive explanation
  -> plan effects
  -> authenticate and approve
  -> issue narrow capabilities
  -> apply through a broker or supervisor
  -> record result and definition trace
```

This flow is the language-level form of Soverain's question, “what should
machines do?” A runnable function says what a machine can compute. A frozen
definition, capability plan, and approval delimit what this machine should be
allowed to do in this run.

### 7.5 Definition schema evolution

Persisted definitions declare encoding versions and explicit migrations:

```trust
schema TagDefinitionV2 evolves TagDefinitionV1 {
    add optional remediation: Text;
    rename rule_text -> meaning using migrate_meaning_v1;
}
```

Unknown fields or variants are rejected, preserved opaquely, placed in a named
extensions field, or migrated according to the schema's declared policy.
They are never silently discarded.

## 8. Definition propagation and diagnostics

This section is central and normative.

### 8.1 The definition graph

The compiler maintains a typed directed acyclic **Definition Graph** for each
frozen build or process plan. Nodes include:

- definitions and their clauses;
- schemas and refinement rules;
- declared tags and dimensions;
- doctrines, desks, agent policies, sprints, and processes;
- named adapters and algebra instances;
- capability and effect requirements;
- source/profile declarations; and
- imported definition summaries.

An edge states why one node depends on another:

```trust
schema DefinitionEdge =
    | Uses(field: FieldPath)
    | Narrows
    | Implements
    | Adapts(adapter: AdapterId)
    | RequiresEffect(effect: Effect)
    | RequiresCapability(kind: CapabilityKind)
    | ValidatedBy(rule: DefinitionClauseId)
    | DerivedFrom
    | InterpretedBy(version: InterpreterVersion);
```

The graph is acyclic after revision freezing. Recursive runtime data is
permitted; recursive definition dependencies require an explicitly declared
well-founded group and are represented as one strongly connected definition
node for diagnostic purposes.

### 8.2 Use sites carry definition provenance

When a value is constructed from, narrowed by, or converted through a
definition, the compiler associates it with a `DefinitionEvidence` value:

```trust
schema DefinitionEvidence = {
    root_use: SourceSpan,
    root_definition: AnyDefinitionRef,
    path: NonEmptyVec<DefinitionStep>,
    discharged_rules: Vec<RuleSatisfaction>,
};
```

Evidence is compile-time metadata when statically known and a compact
revision/path token when validation occurs at runtime. It is not stored in
ordinary values unless a schema requests provenance. Optimized code may erase
success evidence after validation; it MUST preserve enough identity to
reconstruct failures, audit decisions, and boundary diagnostics.

Generic functions do not lose definition provenance. A type parameter may
carry a definition witness:

```trust
fn add_criterion<D>(process: &mut ProcessBuilder, criterion: D)
where
    D: Definition<TagDefinition>,
{
    process.criteria.push(criterion.ref_with_evidence());
}
```

Monomorphization can erase the witness from successful machine code while the
compiler retains it in diagnostic metadata.

Typed error conversion preserves it as well. `?` uses ordinary Rust
`FromResidual` behavior for Rust errors. When the residual implements Trust's
definition-aware error protocol, conversion MUST retain its diagnostic ID,
failed rules, and existing definition path. Crossing a definition boundary
prefixes one semantic frame; ordinary helper calls do not create noisy frames
merely because they appear on the runtime call stack.

```trust
trait ExplainFrom<E> {
    fn explain_from(error: E, use_context: DefinitionUseContext) -> Self;
}
```

Flattening or replacing a definition-aware error requires an explicit
operation that states whether it summarizes, redacts, or intentionally drops
provenance. A contained public boundary cannot use the dropping form.

### 8.3 Relevant-clause propagation

When a leaf rule fails, the compiler propagates the failure upward through
semantic dependency edges until it reaches the user-visible operation that
requested the invalid construction, call, plan, or action.

It MUST compute a deterministic **relevant definition slice**:

1. start with every rule that directly rejected the actual value or effect;
2. retain dependency edges on a shortest stable path to the root use;
3. retain additional paths only when they contribute a distinct failed rule,
   conflict, authority restriction, or required remediation;
4. remove successful sibling rules unless needed to explain a union choice,
   intersection conflict, or near miss;
5. preserve definition and revision identity at every retained step;
6. order paths by primary source position, then definition ID, then clause ID;
7. cap presentation depth, never machine-readable trace depth; and
8. summarize repeated frames without discarding their occurrence count or
   provenance.

This is “propagation upward” in the compiler: the process-level error contains
the tag-level rule, dimension-level refinement, and every semantically relevant
adapter between them. It is not stack-trace string concatenation.

### 8.4 Structured diagnostic schema

```trust
schema Diagnostic = {
    code: DiagnosticCode,
    severity: Severity,
    title: Text,
    message: Text,
    primary: Option<AnySourceSpan>,
    related: Vec<RelatedSpan>,
    expected: Option<CanonicalValue>,
    actual: Option<CanonicalValue>,
    root_definition: Option<AnyDefinitionRef>,
    definition_trace: Vec<DefinitionFrame>,
    failed_rules: Vec<FailedRule>,
    revision: Option<RevisionId>,
    remediation: Vec<Remediation>,
    causes: Vec<Diagnostic>,
    classification: InformationClass,
};

schema DefinitionFrame = {
    definition: AnyDefinitionRef,
    clause: Option<DefinitionClauseId>,
    edge: DefinitionEdge,
    use_site: Option<AnySourceSpan>,
    summary: Text,
};
```

Stable codes, rule IDs, canonical expected/actual values, and the definition
trace are API. Human wording may improve within a compatibility policy.

Diagnostics are DAGs in the compiler even if a transport projects them to
trees. Shared causes SHOULD be referenced once by diagnostic ID to avoid
exponential repetition.

### 8.5 A tag-to-process diagnostic

Given:

```trust
schema Probability = Decimal where 0 <= value && value <= 1;

definition tag confidence {
    summary: "Confidence in the tagged judgment.";
    rule modifier: Probability;
}

definition tag evaluated_confidence = tag_with_doctrine(
    confidence,
    doctrine {
        guide: "Check the claim against its sources before scoring.";
    },
);

definition process ReleaseReview {
    criteria: [evaluated_confidence];
}
```

and a frozen Renown input containing:

```renown
{<the release is ready ^confidence[1.4]>}
```

the compiler reports conceptually:

```text
error[TRD210]: `ReleaseReview` cannot use `evaluated_confidence`
  --> review.rn:1:24
   |
 1 | {<the release is ready ^confidence[1.4]>}
   |                        ^^^^^^^^^^^^^^^ value 1.4 is outside [0,1]

definition path:
  ReleaseReview.criteria
    uses evaluated_confidence
    narrows tag confidence — “Confidence in the tagged judgment.”
    validated by Probability::domain

expected: 0 <= value <= 1
actual:   1.4
help: choose a value in [0,1], or revise the authenticated tag definition
```

The root error speaks at the process level because that is what the developer
tried to build. The reason remains the tag's definition and the exact
refinement that rejected the occurrence.

### 8.6 Composition and conflicts

For an intersection, diagnostics retain every definition that contributes to
an empty or violated conjunction. For a union, they retain the closest failed
branch plus a bounded summary of alternatives; `--explain=all` exposes every
branch. For exclusion, they state both the admitted definition and the rule
whose forbidden subset matched.

Named cross-sort adapters add an explicit frame showing:

- source sort;
- target sort;
- adapter name and revision;
- information lost or authority narrowed; and
- adapter-specific rule that failed.

No `.and()` or conversion may erase this frame.

### 8.7 Privacy and classification

Definitions, source excerpts, paths, and actual values may be secret. Each
diagnostic field carries an information classification. Serialization requires
a diagnostic-view capability and may redact values or excerpts while
preserving codes, definition IDs, rule IDs, and the shape of the cause path.

`Secret<T>` does not implement ordinary formatting, encoding, logging, or
diagnostic conversion. Explicit declassification is auditable.

Definition text from an untrusted package is data, not terminal markup. CLI,
HTML, LSP, and log renderers escape it, apply depth/length budgets, and label
its package provenance. A malicious explanation cannot forge a compiler code,
hide a parent cause, emit control sequences, or promote its information class.

### 8.8 Two meanings of upward propagation

Trust keeps two different mechanisms separate:

1. **Renown inheritance:** a level-0 `(name, modifier)` pair written on a
   nested text sequence contributes upward to containing text sequences.
   Meta-trees do not propagate.
2. **Definition-cause propagation:** a failed rule travels upward through the
   Definition Graph to the compiler operation or process that depended on it.

Renown inheritance changes query scope. Definition-cause propagation changes
explanation scope. Neither mechanism copies a Renown meta-tree or grants
authority.

## 9. Many-sorted definition algebra

### 9.1 Lawful same-sort operations

```trust
trait Meet<Rhs = Self> { type Output; fn meet(self, rhs: Rhs) -> Self::Output; }
trait Join<Rhs = Self> { type Output; fn join(self, rhs: Rhs) -> Self::Output; }
trait Difference<Rhs = Self> { type Output; fn difference(self, rhs: Rhs) -> Self::Output; }

enum RestrictionResult<W> {
    Proven,
    Refuted(W),
    Unknown(Explanation),
}
```

Operators exist only for coherent, unambiguous instances. The compiler can
generate property tests for declared laws, but a law annotation is not a proof
without a checked proof artifact.

Examples of same-sort operations include:

- intersecting two grounded capability scopes;
- conjoining two agent-policy templates;
- intersecting or uniting two Desk queries over the same snapshot sort; and
- conjoining doctrine safety monitors.

### 9.2 Named cross-sort adapters

The README's compositional spirit is preserved through visible adapters:

```trust
let scoped = scope_to(desk_snapshot, grounded_scope)?;
let tag = tag_from_agent_policy(builder)?;
let worklist = desk_from_sprint(scraper)?;
let constrained = apply_doctrine(builder, tdd)?;
```

A facade MAY offer method syntax such as `Builder.and(tdd)` when type
resolution selects exactly one named adapter. Canonical IR and diagnostics
still record the adapter. Ambiguous or lossy conversions require the explicit
name.

### 9.3 No false isomorphism

Sprints, doctrines, tags, desks, and agents share the `Definition` protocol;
they do not therefore share a denotation:

- a Desk is a query over writing snapshots;
- an AgentPolicy constrains authority decisions;
- a TagDefinition constrains and explains annotation occurrences;
- a Doctrine contains online safety, post-run assertions, and guidance;
- a Sprint is a supervised process definition; and
- a Process references the roles those definitions play.

The language makes composition convenient without allowing one digest or
operator to silently change semantic sort.

## 10. Memory, resources, and efficiency

### 10.1 Rust ownership is unchanged

Trust inherits Rust ownership and borrowing. Safe code prevents use-after-free,
double-free, invalid mutable aliasing, out-of-bounds access through safe APIs,
and data races under Rust's model.

Ordinary Trust definition values SHOULD use immutable persistent
representations where that improves authoring. This is a library/compiler
choice, not a change to Rust moves. A developer can choose ordinary Rust
structs and collections for exact cost control.

### 10.2 Affine resources and capabilities

Rust values are affine by default. Trust marks security authority and
must-terminate protocols explicitly so diagnostics can distinguish an ordinary
moved value from an unfulfilled authority/resource obligation.

```trust
capability FsWrite;

resource DbTransaction @must_close {
    fn commit(self) -> Result<Committed, DbError> ! { db.write };
    fn rollback(self) -> Result<RolledBack, DbError> ! { db.write };
}
```

`Drop` remains synchronous and cannot report failure to an abandoned path.
Async or fallible cleanup uses a terminal typestate obligation checked on every
ordinary path. Cancellation runs bounded cleanup within the owning task group's
deadline. Process abort and non-yielding foreign code remain explicit limits.

### 10.3 Unique hot paths, arenas, and handles

Parsers and indexes may use ordinary Rust `&mut`, owned buffers, arenas, and
typed handles:

```trust
arena ParseBatch {
    type SequenceRef = Handle<SequenceNode>;
    type TagRef = Handle<TagNode>;
}
```

Handles are type-, bounds-, and generation-checked and cannot outlive the
arena. Persisted IDs, not raw pointers or arena indices, cross transactions or
processes.

### 10.4 Cost transparency

Trust MUST NOT impose a runtime schema registry, definition trace, reference
count, heap allocation, async runtime, or capability lookup on code that does
not use the corresponding feature.

For Trust extensions:

- schema validation cost occurs at construction/boundaries, not every field
  read;
- successful definition evidence may erase after monomorphization;
- exact numbers pay their explicit representation cost;
- persistent structural values advertise allocation/sharing complexity;
- capability checks occur at provider/broker boundaries;
- native and component builds publish size and allocation reports; and
- performance claims state input, output, invalidation, and contention terms.

“Zero cost” means no asymptotic or dynamic overhead relative to the explicit
semantics, not that exact decimals cost the same as `f64` or that validation is
free.

### 10.5 No mandatory collector

Trust has no mandatory tracing garbage collector. Cyclic graphs use typed IDs,
arenas, weak references, actor ownership, or an explicit collector library.
Component hosts may manage component memory, but source semantics do not depend
on a global collector.

### 10.6 Unsafe boundary

Trust preserves Rust's lexical `unsafe` syntax and obligations. Unsafe code may
use raw pointers, mutable statics, unchecked layout operations, unsafe traits,
and FFI according to the selected Rust edition. Trust does not redefine those
operations as safe.

An unsafe function remains unsafe to callers unless a safe wrapper establishes
its preconditions for every admitted input. That wrapper may discharge the
internal memory/layout obligation, but its externally observable effects,
panic behavior, blocking behavior, and capability use remain in its Trust
summary.

Manifests inventory unsafe source locations, unsafe trait implementations, FFI
imports, transitive unsafe crates, audit digests, and requested platform
privileges. A project may deny unsafe code in the canonical semantic kernel
while allowing it in isolated platform/provider crates. `unsafe` is an
implementation trust marker, not an authority capability and not a serializable
definition.

## 11. Effects and capabilities

### 11.1 Effect rows

Trust functions MAY declare effects after the Rust return type:

```trust
fn load_source(
    fs: &FsRead,
    path: RelativePath,
) -> Result<Bytes, FsError> ! { fs.read } {
    fs.read(path)
}
```

No listed effects means pure only in an `effectful`, `contained`, or
`component` module. In a `rust` module, absence of a row retains Rust semantics
and is summarized conservatively when crossing into checked code.

Effects are upper bounds. Callback effects, dynamic dispatch, destructors,
panic behavior, and imported summaries participate. An unsafe wrapper may
discharge memory/layout proof obligations but cannot hide filesystem, network,
process, clock, database, logging, or nondeterminism effects.

### 11.2 Standard effects

The standard vocabulary includes:

```text
fs.read              fs.write             fs.create
fs.watch             process.spawn        process.signal
network.connect      clock.monotonic       clock.wall
random.secure        env.read              db.read
db.write             git.read              git.write
log.write            authority.issue       secret.declassify
memory.unbounded     nondeterministic       panic
blocking             legacy.ambient        build.legacy
```

Projects may define namespaced effects. Exact path, command, database, or host
scope lives in the runtime capability descriptor rather than value-dependent
effect subtyping.

### 11.3 Unforgeable capabilities

```trust
capability FsRead;
capability FsWrite;
capability Spawn;
capability DbMutate;
```

A capability can only be received from a provider, borrowed, transferred,
revoked, or narrowed through a checked provider operation. Strings, paths,
serialized descriptors, Renown tags, and policy objects cannot construct one.

```trust
let src_write = workspace_write.restrict(glob`src/**`)?;
write_file(&src_write, path`src/lib.trust`, bytes)?;
```

Restriction is monotone. No untrusted operation widens scope.

### 11.4 Entry points and manifests

```trust
service RenownIndexer
requires effects {
    fs.read, fs.watch, db.read, db.write, clock.monotonic, log.write
}
requests authority {
    read: TrackedCorpus,
    watch: TrackedCorpus,
    database: RenownIndex,
    log_classification: PrivateMetadata,
}
```

The compiler checks effect categories against the manifest. An authenticated
provider validates and grounds resource descriptions dynamically. The compiler
does not pretend arbitrary glob inclusion or filesystem identity is a
compile-time theorem.

### 11.5 Rust standard-library compatibility

Ambient Rust APIs remain callable in `rust` and appropriately summarized
`checked` modules. Contained code uses capability-taking Trust APIs or audited
wrappers. This is a migration boundary, not a fork of Rust semantics.

For example, `std::fs::read(path)` remains valid Rust/Trust. Its imported Trust
summary includes `fs.read + legacy.ambient` because the path is resolved
through ambient process authority. `trust::fs::read(&cap, path)` can satisfy
contained mode because the provider grounds the operation through `cap`.

## 12. Concurrency and failure

### 12.1 Rust concurrency remains available

Rust threads, futures, channels, mutexes, atomics, and third-party runtimes
remain valid. Their profile is determined by their summaries and use.

Contained services SHOULD use Trust's structured concurrency surface:

```trust
taskgroup group with deadline = clock.now()? + 2.seconds {
    let parsed = group.spawn(|| parse_batch(batch));
    let registry = group.spawn(|| load_registry(snapshot));
    build(parsed.await??, registry.await??)
}
```

Leaving a group joins every child or cancels and joins it within the cleanup
deadline. Work that outlives a lexical group belongs to a named supervisor.
Contained code cannot detach an unowned task.

### 12.2 Bounded communication

Channels are bounded by default. An unbounded channel requires
`memory.unbounded`. Send and receive rights follow Rust ownership and
`Send`/`Sync`; a uniquely owned receive endpoint and explicitly cloneable send
rights make shutdown and backpressure visible.

### 12.3 Actors and supervisors

Actors have reified message schemas, bounded mailboxes, and one state owner.
Supervisor definitions name restart limits, backoff, fatal error classes,
resource budgets, and shutdown deadlines. Every policy is part of the
Definition Graph, so a restart denial can cite the supervisor clause that
caused it.

### 12.4 Results, panics, and diagnostics

Rust `Result<T, E>`, `?`, panics, and configured unwinding remain valid.
Contained parsers, validators, query engines, brokers, and IPC decoders MUST
return typed failure for untrusted input and MUST NOT rely on panic for an
expected rejection.

At a checked boundary, a Rust panic is represented by the `panic` effect unless
the compiler or reviewed summary proves the call panic-free for all admitted
inputs. Supervisors decide whether a panic terminates a task, component, or
process.

### 12.5 Liveness limits

Trust prevents safe shared-memory data races under Rust's model. It does not
prove freedom from deadlock, starvation, actor protocol cycles, logical races
over external state, non-cooperative foreign calls, or exhaustion within an
insufficient budget.

## 13. Text, bytes, and source coordinates

Trust adds standard nominal types for source work:

```trust
opaque type ByteOffset<Snapshot> = u64;
opaque type Utf16Offset<Snapshot> = u64;
opaque type ScalarOffset<Snapshot> = u64;

schema PersistedSourceSpan<Space> = {
    file: FileId,
    start: u64,
    end: u64,
    revision: RevisionId,
};

opaque type SourceSpan<Snapshot, Space> = PersistedSourceSpan<Space>;
```

`Bytes`, validated `Utf8`, `Text`, grapheme views, immutable source revisions,
ropes, slices, and source maps are distinct. A loaded source creates an
existential snapshot witness. Spans from different revisions or coordinate
spaces cannot mix without a checked map.

Rust `String`, `str`, byte slices, and indexes retain their Rust semantics.
Conversion into Trust semantic text or coordinates is explicit and may fail.

Typed source literals include:

```trust
glob`src/**/*.{rs,trust,ts,tsx}`
path`src/lib.trust`
command`cargo test`
renown`{<the parser is linear ^confidence[0.95]>}`
regex`^[a-z][a-z0-9_-]*$`
```

Static literals compile to canonical values or located diagnostics. Dynamic
parsers return `Result` and use the same implementation.

## 14. Renown v0.9 in Trust

### 14.1 Normative boundary

Trust implements Renown v0.9 without changing its core semantics. In
particular it preserves:

- host-first total partition into prose, exempt, and opaque regions;
- one deterministic pushdown parser over the semantic prose stream;
- strict committed syntax and located failure;
- laminar text sequences;
- distinct text-sequence and tag-occurrence sorts;
- one atomic tag name and at most one modifier per occurrence;
- upward inheritance of only the level-0 `(name, modifier)` pair and
  provenance;
- no inheritance of meta-trees;
- exact, overlap, and dimension selectors as different operations;
- exact finite-decimal canonicalization;
- open tag vocabulary plus monotone declarations;
- no implicit atom decomposition, vector interpretation, or pooling;
- opaque-byte invariance and the narrower host-behavior claim; and
- malformed documents having diagnostics but no query semantics.

### 14.2 Core representation

```trust
opaque type DocumentId = Digest;
opaque type SequenceId = Digest;
opaque type TagOccurrenceId = Digest;

schema TagTarget =
    | Text(sequence: SequenceId)
    | Tag(occurrence: TagOccurrenceId);

schema TagOccurrence = {
    id: TagOccurrenceId,
    target: TagTarget,
    name: TagName,
    modifier: Option<Modifier>,
    meta: Vec<TagOccurrenceId>,
    source: AnyByteSpan,
    effective_definition: DefinitionRef<EffectiveTagDefinition>,
};
```

Private constructors validate unique targets, acyclicity, direct-edge storage,
sort separation, source revisions, document roots, and occurrence order before
yielding a `RenownGraph`.

The authoritative graph stores direct source facts. Inherited multisets,
maximal-disjoint scope answers, reverse edges, aggregates, and definition
diagnostic slices are derived, revision-keyed views.

### 14.3 Exact modifiers and dimensions

```trust
schema Modifier =
    | Scalar(Decimal)
    | Interval(NonEmptyInterval<Decimal>)
    | FiniteSet(SortedUniqueSet<Decimal>);

schema Scale =
    | NominalNumeric
    | OrderedIdentifier
    | Ordinal
    | IntervalScale
    | RatioScale
    | Probability
    | LogOdds;
```

Negative zero canonicalizes to zero. Bare `5`, `[5]`, `[5,5]`, and `{5}` have
one exact scalar key. `{4,5}` and `[4,5]` remain distinct exact forms. Exponent
notation, NaN, infinity, complex values, vectors, empty sets, and empty or
reversed intervals are rejected.

Scale definitions license operations; numeric representation does not. A
probability declaration constrains values and operations but does not establish
truth, calibration, independence, or a pooling model.

### 14.4 Every occurrence has an effective definition

Renown v0.9 requires open vocabulary: an unknown well-formed name is a new
symbol, not an error. Trust preserves that rule while making definition
provenance total.

Every occurrence resolves to exactly one `EffectiveTagDefinition`:

```trust
schema EffectiveTagDefinition =
    | Declared(definition: DefinitionRef<TagDefinition>)
    | OpenSymbol(definition: OpenTagDefinition);

schema OpenTagDefinition = {
    name: TagName,
    summary: Text,
    modifier_domain: UndeclaredRenownModifierDomain,
    first_occurrence: AnyByteSpan,
    registry_revision: RegistryRevision,
};
```

The compiler-generated summary is equivalent to:

```text
`name` is an open Renown symbol. It has no authored scale, domain, operational
meaning, aggregation, or authority. Its optional modifier is only the v0.9
undeclared finite-real form.
```

This does not pretend the author supplied meaning. It makes the absence of an
authored definition explicit, revisioned, navigable, and available to
diagnostics.

### 14.5 Tags used by Trust processes

A raw Renown corpus may contain open symbols. A typed Soverain process criterion
requires a declared tag definition by default:

```trust
schema Process = {
    goal: Vec<DefinitionRef<Doctrine>>,
    substrate: Vec<DefinitionRef<Desk>>,
    criteria: Vec<DefinitionRef<DeclaredTagDefinition>>,
    method: Vec<DefinitionRef<Sprint>>,
    scope: Vec<DefinitionRef<AgentPolicy>>,
};
```

Therefore:

- parsing `{<draft ^tentative>}` succeeds when `tentative` is well formed;
- exact queries for `tentative` work;
- placing `tentative` in `Process.criteria` fails until it has an authored
  declaration, unless the process field explicitly opts into `OpenTagRef`;
- the error cites the process field, the open-symbol definition, its first use,
  and the missing declaration requirement; and
- defining `tentative` later may narrow accepted modifiers monotonically.

This is the key distinction between free annotation and operational use. A
word is cheap to coin; using that word as a criterion for machine action
requires saying what it means and which rules it imposes.

### 14.6 Declared tag syntax

```trust
definition dimension confidence_value {
    summary: "Unit probability assigned to a judgment.";
    scale: Probability;
    carrier: FiniteDecimals;
    domain: interval`[0,1]`;
    encoding: Unit;
    pool: None;
}

definition tag confidence {
    summary: "Confidence in the judgment on this exact occurrence.";
    meaning: "Stored evidence, not a truth oracle or automatic coefficient.";
    rule modifier: confidence_value;
    rule aggregation: None;
    remediation: "Use [0,1]; keep separate assessments as occurrences.";
}
```

User and repository declarations merge conjunctively. Incompatible scale,
carrier, encoding, or domain constraints invalidate the environment rather
than selecting a precedence winner. Adding constraints can only reject uses;
removing them cannot break a previously compiling corpus.

### 14.7 Definition propagation through Renown queries

Query results retain contributing occurrence IDs and effective definition
references. If a query is embedded in a Desk, Doctrine, Sprint criterion, or
Process, those dependencies join the enclosing Definition Graph.

The three structural query kinds remain distinct:

- **written** returns every directly written matching occurrence;
- **scope** matches the full inherited multiset and returns the unique maximal
  disjoint sequences with every contribution and source sequence; and
- **inspection** reads one occurrence's ordered meta-tree, with reverse
  inspection available as a separate operation and no inheritance closure.

Exact, overlap, and dimension selectors are orthogonal to those structural
kinds. A definition trace explains declaration validation or an enclosing
process use; it never changes which structural query matches.

For scope search, the compiler may report a definition once at the maximal
matching sequence while retaining every contributing occurrence in structured
data. It MUST NOT invent the fiction that the definition itself inherited as
a meta-tag. The definition reference accompanies the propagated pair because
it explains the pair's validation; the source occurrence remains authoritative.

### 14.8 Interpretation remains caller-owned

Trust may provide vector, rule, statistical, and tree-fold libraries. Renown
still stores a free two-sorted structure. A caller must explicitly name:

- model and version;
- atom mapping;
- absent/scalar/interval/set treatment;
- duplicate and provenance treatment;
- meta-tree fold;
- scale-respecting weight interpretation;
- aggregation assumptions; and
- cache dependency revisions.

An interpretation definition becomes another Definition Graph node. Its
errors can propagate to a process, but its output never retroactively becomes
Renown core semantics.

### 14.9 Renown pipeline and complexity

```text
source bytes + host/profile version + limits
  -> total partition
  -> source-mapped semantic prose stream
  -> deterministic pushdown parser
  -> direct occurrence graph
  -> effective definition resolution
  -> declaration validation
  -> canonical host output
  -> transactional index batch
  -> snapshot queries and definition-aware diagnostics
```

Required performance contracts remain output-sensitive:

- typical host partition and core parse: `O(n)` under profile-declared bounds;
- exact index build: `O(n)` expected;
- exact query: `O(1 + m)` expected after key construction;
- interval candidates: `O(log k + c + m)` with exact recheck;
- finite-set comparisons: explicit in set sizes; and
- scope materialization: stated against graph, provenance, and result size.

Definition resolution SHOULD be digest-memoized. Diagnostic path computation
is proportional to the relevant definition slice, not the entire workspace,
after incremental dependency indexing.

The reference surface retains Renown's `check`, `compile`, `query`, `ast`, and
`adopt` operations. Existing `RN0xx` core/declaration codes and `RN1xx` host
profile codes remain stable namespaces. Trust definition-composition codes use
a separate `TRD` namespace and may wrap an `RN006 declaration-violation` as a
cause without replacing it.

## 15. Soverain's five primitives

### 15.1 Common identity

```trust
opaque type DefinitionId<Sort> = Digest;
opaque type DefinitionRevision<Sort> = Digest;
opaque type PrincipalId = Digest;
opaque type RunId = Uuid;

schema DefinitionRef<Sort> = {
    id: DefinitionId<Sort>,
    revision: DefinitionRevision<Sort>,
};
```

Sort parameters are nominal. Stable definition identity survives edits;
revision hashes normalized content and resolved dependencies. Document and
writing identity are distinct from byte revisions. Sequence and occurrence IDs
are deterministic and revision-scoped. Run IDs identify events, not canonical
definitions.

### 15.2 Harkness

Harkness distinguishes:

- inert `AgentPolicy` templates;
- authenticated, grounded `CapabilityScope`s;
- serializable grant descriptions;
- one-shot approved tickets; and
- issued affine capabilities.

```trust
schema CapabilityRequest = {
    principal: PrincipalId,
    operation: Operation,
    resource: CanonicalResourceId,
    context: DecisionContext,
    policy_revision: DefinitionRevision<AgentPolicy>,
    manifest: FrozenManifestId,
};

type AuthorizationOutcome =
    | Approved(GrantDescriptor, ApprovedGrant, Explanation)
    | Denied(Denial, Explanation);
```

Policies combine as pure constraints and create no authority. Grounding binds
them to an authenticated resource universe. Authorization re-evaluates current
scope, manifest, epoch, approval, and resource identity. Issuance consumes a
one-shot provider ticket. A copied descriptor cannot authorize anything.

Every denial contains the relevant policy definitions and rule path. Every
approval contains an explanation of what allowed it, but the explanation is
not itself authority.

Inline Renown tags may describe, request, select, narrow, or record provenance.
They cannot widen Harkness authority unless an authenticated external policy
designates the exact document/revision as a bounded grant source.

### 15.3 Writ

A Desk is a revision-aware query over writings:

```trust
opaque type WritingId = Digest;
type Desk = Query<WritingSnapshot>;

schema DeskSnapshot = {
    query_digest: Digest,
    ledger_revision: RevisionId,
    resources: SortedUniqueSet<CanonicalResourceId>,
};
```

Desk operations are pure query algebra. Materializing a Desk against Git and
filesystem state requires read effects and freezes a `DeskSnapshot`.
`scope_to(snapshot, grounded_scope)` is a named restriction adapter; it does
not turn a dynamic query into authority. Providers revalidate resource
identity and revision before issuing capabilities.

Writ maintains a local Git-backed ledger while exposing ordinary Git-compatible
worktree behavior. Hooks, filters, remotes, and executable repository config
require explicit capability. Natural-language dates compile against an
explicit wall-clock and timezone snapshot.

### 15.4 Renown

Renown supplies typed, provenance-preserving annotations and queries as
specified in section 14. A tag is not a capability, truth value, or vector. A
declared tag is a definition whose rules and explanations participate in any
Trust process that uses it.

### 15.5 Memore

```trust
schema Doctrine = {
    safety: Vec<SafetyMonitor>,
    assertions: Vec<TraceAssertion>,
    guide: Option<GuideText>,
};
```

`SafetyMonitor` is a portable prefix-decidable state machine capable of
rejecting the next forbidden event. `TraceAssertion` checks a completed or
bounded trace and cannot enforce arbitrary liveness in advance. `guide` is
human or model guidance, not deterministic enforcement.

Composition conjoins safety and assertions and combines guidance under a
declared conflict/order rule. Applying a doctrine to an AgentPolicy is a named
adapter. Exporting a command doctrine creates an inert shim plan; installation
and enforcement are separate effects. PATH convenience alone is not a hard
boundary.

Because every doctrine clause is a definition clause, a rejected command can
cite the exact doctrine, monitor state, event, and enclosing process that made
the rule applicable.

### 15.6 Sprint

```trust
schema Sprint = {
    spine: ExecutableStep,
    tissue: EvaluationCriterion,
    next: Option<DefinitionRef<Sprint>>,
    retry: RetryPolicy,
    budget: ResourceBudget,
};
```

A Sprint is a supervised state machine, not set intersection. Execution
freezes every referenced definition revision, plans effects, obtains
capabilities, and enters a supervisor. A spine may call Trust/Rust code, a
component, or a brokered external command. External TypeScript, Python, shell,
or other payloads do not become a second evaluator for Soverain semantics.

### 15.7 Process

Soverain's canonical process is:

```trust
schema Process = {
    goal: Vec<DefinitionRef<Doctrine>>,
    substrate: Vec<DefinitionRef<Desk>>,
    criteria: Vec<DefinitionRef<DeclaredTagDefinition>>,
    method: Vec<DefinitionRef<Sprint>>,
    scope: Vec<DefinitionRef<AgentPolicy>>,
};

definition process SvaProcess {
    goal: [tdd];
    substrate: [RedTests];
    criteria: [evaluated_confidence];
    method: [scraper];
    scope: [Builder];
}
```

`process` validates references, builds the Definition Graph, derives required
effects, and produces an explanation. It does not execute. `plan`, `approve`,
and `apply` are separate typed operations.

The compiled process carries a transitive definition closure. If
`evaluated_confidence` is invalid, its tag and dimension definition clauses
appear in the process diagnostic. If `Builder` lacks authority needed by
`scraper`, the diagnostic connects the sprint effect to the scope restriction
that denied it. If a Desk revision is stale, the path identifies the substrate
snapshot rather than blaming an unrelated field.

### 15.8 Install and deployment

The reference product ships native Trust/Rust libraries and CLIs, generated
npm/TypeScript authoring packages, Linux-first privileged services for
continuous Harkness/Writ/Renown enforcement, and unprivileged components and
applications on Linux, macOS, and Windows.

Installation resolves symbolic home-relative paths against an authenticated
deployment context and records canonical resource identities. The Trust
toolchain, provider state, Soverain install state, and personal definition
sources must be outside the write authority of principals they govern;
otherwise fail-closed enforcement is not claimed.

All personal data, definition graphs, event logs, and indexes remain local by
default. Remote Git, telemetry, cloud inference, synchronization, and networked
registries each require an explicit network/remote capability and definition
visible in the frozen plan.

## 16. Policy, components, and extension safety

### 16.1 Quoted portable expressions

```trust
definition desk RedTests {
    writings: glob`**/*.{rs,trust,ts,tsx}`;
    where: quote |writing| writing.tests == Failing;
}
```

`quote` produces a typed, versioned, closed expression AST. Captures are
canonical immutable values. Effects and unsupported operations prevent
quotation. Ordinary Rust closures remain executable code and are not
serializable as definitions by accident.

### 16.2 Component profile

A component has:

- no ambient filesystem, network, clock, environment, randomness, process, or
  database authority;
- schema-declared imports and exports;
- canonical boundary encoding;
- memory, fuel, time, output, and recursion budgets;
- explicit cancellation behavior; and
- the same pure semantics and definition rules as native Trust.

A native-only Rust dependency makes a component non-portable unless replaced
by an imported host capability or component-compatible implementation.

### 16.3 Plugins

Default plugins are components. A plugin manifest declares schemas, effects,
capabilities, determinism expectations, budgets, state/migrations, compiler
compatibility, signatures, provenance, and definition exports.

Native plugins are a higher trust tier and are isolated from privileged
brokers by default. There is no stable “load arbitrary Trust/Rust dylib into
the broker” contract that bypasses schema validation.

### 16.4 Personal configuration

Personal `sva` modules compile as pure or component-profile definitions. They
may construct definitions and quoted expressions. They do not run module
initializers as root. A dynamic predicate is either:

- a quoted pure expression;
- a budgeted component callback with declared effects; or
- a reviewed native extension at a higher trust tier.

### 16.5 Generated TypeScript surface

To preserve the README's approachable authoring and npm ecosystem, Trust MAY
generate:

- `.d.ts` definitions and immutable builders;
- editor completions for tags, desks, doctrines, agents, and sprints;
- canonical codec clients;
- source maps and structured diagnostic objects;
- Node-API bindings for unprivileged batched calls; and
- authenticated IPC clients for services.

TypeScript is a supported facade, not the normative semantic kernel. Every
value crossing into Trust is schema-decoded. Arbitrary callbacks are rejected
unless compiled into the portable expression subset or separately sandboxed.

## 17. Packages, builds, and supply chain

### 17.1 Cargo is retained

Trust builds on Cargo's crate, feature, registry, workspace, and lockfile model.
It adds, without weakening Cargo compatibility:

- Trust edition and guarantee profile;
- runtime and compile-time effect manifests;
- definition/schema export manifests;
- unsafe, FFI, proc-macro, and build-script inventory;
- component worlds and budgets;
- generated artifact provenance;
- supported target claims; and
- audit/proof/conformance digests.

### 17.2 Reproducible builds

Contained builds reject undeclared inputs. File, environment, clock, network,
and command inputs require build capabilities and enter the build digest.
Network is denied in reproducible mode. Generated files are source-mapped,
formatted, and reviewable.

An unchanged Rust build using ambient build scripts remains valid under the
`rust` profile; the guarantee manifest says it is not hermetic.

### 17.3 Features and semantic identity

Cargo features remain accepted for Rust compatibility. A contained Trust
package may not let a private feature silently change a public schema or
definition's meaning without changing its identity/revision. The compiler
reports feature-dependent semantic forks and requires explicit profiles or
versioned exports.

### 17.4 Trust tiers

Packages are classified as:

1. schema/definition-only;
2. safe Rust/Trust native;
3. contained component;
4. native with declared effects;
5. native with FFI or `unsafe`;
6. legacy ambient; and
7. privileged broker/provider.

Policy can deny tiers or require audit metadata. A pure definition package
does not acquire transitive authority merely because a dependency requests it.

## 18. Interoperability

### 18.1 Stable boundary

The stable Trust boundary is:

```text
versioned schema
  + canonical encoding
  + definition and rule revisions
  + effect/capability contract
  + transport protocol
```

It is not an unversioned Rust or Trust in-memory layout.

### 18.2 C, operating systems, and FFI

Foreign modules declare ownership, nullability, thread rules, errors, callback
lifetimes, effects, and unsafe preconditions. Safe wrappers validate external
data into schemas and represent owned resources affinely. Platform capability
providers use descriptor-relative and race-resistant APIs where supported and
state their threat model per OS.

### 18.3 Git and databases

Git and database adapters expose typed transactional APIs. Static SQL may be
checked; dynamic SQL parses to a parameterized statement. Reading a repository
does not imply permission to execute hooks, filters, attributes, or commands.

### 18.4 Host parsers

Renown host-profile adapters declare parser/version, supported syntax,
coordinate conversion, total-partition validation, divergence set, complexity,
and fixture provenance. Untrusted native parsers run outside privileged
brokers where practical.

The canonical profiles cover Markdown/`.rn`, plain text, TypeScript/JavaScript
including JSX/TSX, and Python comments/docstrings according to v0.9. A Trust or
Rust source profile may be added only with the same conservative conformance
requirements.

## 19. Toolchain and developer experience

### 19.1 Compiler commands

The reference toolchain provides:

```bash
trustc lib.rs                         # Rust-compatible compilation
cargo trust check                    # profiles, schemas, definitions, effects
cargo trust build --profile contained
cargo trust explain TRD210
cargo trust graph SvaProcess
cargo trust migrate --to contained
```

The compiler supports incremental parsing/type checking, native and component
backends, compiler-as-library APIs, deterministic builds, schema/IR inspection,
effect/unsafe reports, bindings, source maps, and edition migration.

### 19.2 Definition-aware language server

The language server provides:

- Rust completion, hover, navigation, rename, diagnostics, and macro views;
- schema static shape and runtime acceptance on hover;
- tag meaning, dimension, declaration coverage, and occurrences;
- definition IDs, revisions, dependencies, and clause navigation;
- effect and capability requirements at calls;
- “why allowed?”, “why denied?”, and “why required?” explanation views;
- process-level traces to leaf rules;
- generated facade navigation; and
- redaction-aware rendering.

An error is collapsible from process summary to definition path to exact rule
and value. Developers should not need to reverse-engineer a trait stack merely
to discover which Soverain rule they violated.

### 19.3 Diagnostic quality requirements

The compiler MUST:

- lead with the user operation that failed;
- show the primary source span;
- name the nearest meaningful definition;
- show the minimal path to every distinct failed rule;
- separate type mismatch, definition violation, missing capability, and stale
  revision;
- avoid dumping irrelevant generic or dependency internals by default;
- retain the complete structured trace for tools;
- offer deterministic remediation when one exists; and
- never invent a natural-language reason not present in definition clauses or
  compiler rules.

### 19.4 Formatter and documentation

Formatting is deterministic and edition-aware. It preserves Rust macro token
semantics and source literals whose spelling is significant. Renown-bearing
host text is formatted only through its host profile with round-trip fixtures.

Definition documentation is generated from the same clause objects used by
diagnostics. A docs site cannot describe a different accepted domain without a
revision mismatch.

### 19.5 Testing and verification

First-class modes include unit, golden, property, state-machine, fuzz,
benchmark, deterministic concurrency, crash-injection, component/native
differential, Rust-subset differential, and definition-diagnostic snapshot
tests.

Proof artifacts may be exported to or imported from a proof assistant and are
tied to compiler/schema/definition digests. Tests, laws, audits, and proofs are
labeled distinctly.

## 20. Required guarantees

### 20.1 All Trust profiles

For valid Rust-subset code, a conforming Trust implementation MUST preserve:

1. Rust type soundness subject to Rust's own unsafe and compiler boundary;
2. safe-memory guarantees;
3. ownership, borrowing, drop, and alias rules;
4. data-race freedom for safe Rust values;
5. `Send`/`Sync` and thread-transfer behavior;
6. selected-edition semantics;
7. stable layout/foreign promises Rust actually makes; and
8. Rust-observable program behavior, modulo unspecified implementation details.

### 20.2 Checked profile and above

A conforming checked implementation MUST also establish:

1. **Schema correspondence:** static accepted type, validator, and codec agree.
2. **Definition identity:** every referenced definition and clause has a stable
   sort, ID, and revision.
3. **Definition traceability:** every definition-caused rejection exposes a
   complete structured path from root use to failed rule.
4. **Refinement integrity:** construction cannot bypass a refinement outside
   `unsafe` or a checked decoder.
5. **Exact-value integrity:** exact numeric operations do not silently round
   through floats.
6. **Coordinate separation:** source revisions and coordinate spaces cannot
   mix without checked conversion.
7. **Explicit absence:** ordinary Trust schema and structural values contain
   no implicit null or undefined inhabitant; boundary schemas distinguish
   missing fields, explicit null, and sentinels when needed.
8. **Closed-union exhaustiveness:** Trust schema unions and Rust enums obey
   their exhaustiveness rules.
9. **Canonical encoding:** persisted schema values have versioned deterministic
   encodings.
10. **Hermetic import:** importing a module executes no runtime effect; Rust
   compile-time code remains separately inventoried.
11. **Definition/action separation:** a definition alone cannot exercise
    authority.

### 20.3 Effectful profile and above

The compiler MUST account for every reachable externally observable effect,
including callback, destructor, dynamic, panic, legacy, and foreign summaries.
Unknown behavior remains explicit; it is never silently treated as pure.

### 20.4 Contained profile and above

A contained artifact MUST additionally establish:

1. no reachable `legacy.ambient` or unknown effect;
2. externally observable effects are within inferred/declared rows;
3. each privileged operation possesses a matching issued capability;
4. capability values cannot be forged, serialized into authority, or widened
   by untrusted code;
5. imports and compile-time inputs are hermetic and declared;
6. detached tasks are absent and unbounded channels are explicit effects;
7. affine terminal obligations are discharged on every ordinary path;
8. native and component pure semantics/canonical encodings agree; and
9. optimization does not remove checks in a way that converts diagnosed
   erroneous behavior into a silent value.

For Rust integer operations whose overflow behavior is selected by Cargo/rustc
profile settings, a contained manifest pins those settings and requires the
same erroneous-input policy in development and release artifacts. Explicit
wrapping, saturating, checked, and overflowing operations retain their Rust
meanings. Rust-compatible artifacts that do not request containment keep the
selected Rust/Cargo behavior and make no stronger release-consistency claim.

### 20.5 Renown guarantees

Trust's Renown implementation MUST satisfy v0.9's I1–I15 and G1–G16,
including laminar canonical scope answers, pair-only upward inheritance,
meta-tree erasure invariance for written/scope queries, atom opacity,
declaration monotonicity, exact/overlap distinction, no implicit reduction,
opaque byte invariance, and caller-owned interpretation.

Adding effective definition references MUST NOT change Renown parse, compile,
inheritance, or query answers. They explain and constrain declared uses; they
do not reinterpret the occurrence graph.

## 21. Explicit non-guarantees

Even a conforming contained implementation does not guarantee:

- correctness of `unsafe`, FFI, compiler, runtime, broker, OS, or hardware;
- termination of arbitrary functions;
- absence of deadlock, starvation, livelock, or memory retention;
- bounded resource use without a runtime budget;
- that a policy or definition matches human intent;
- that explanation prose is wise, only that it is revisioned and attached to
  the actual machine rule;
- truth, calibration, or independence of Renown evidence;
- authentication without an identity provider;
- confidentiality or full information-flow noninterference;
- successful remote cleanup after process abort or non-cooperative foreign
  code;
- path-race freedom on platforms lacking suitable primitives;
- behavioral preservation of comments, docstrings, pragmas, or doctests beyond
  a host profile's stated contract;
- semantic correctness of an authored migration or interpretation;
- stable ABI for ordinary Rust or Trust layouts where none is declared;
- that native code is fast merely because it is native; or
- safety of an external command deliberately granted authority.

Documentation and diagnostics MUST preserve these boundaries. “Compiled by
Trust” is not synonymous with “contained,” and “defined” is not synonymous
with “true.”

## 22. Reference architecture

```text
                 Rust and Trust authoring

     unchanged .rs       .trust definitions      generated TS facade
          |                     |                       |
          v                     v                       v
   Rust compatibility     schema/definition        unprivileged
       front end             front end              IR builder
          |                     |                       |
          +---------------------+-----------------------+
                                |
                                v
              canonical typed IR + Definition Graph
                                |
                 check -> normalize -> explain
                                |
                                v
                  frozen manifest and effect plan
                                |
                    authenticate and approve
                                |
                                v
          narrow native capabilities issued to supervisors
                                |
          +---------------------+----------------------+
          |                     |                      |
          v                     v                      v
    Harkness broker        Writ/Renown store      Sprint supervisors
          |                     |                      |
          +---------------------+----------------------+
                                |
                                v
             revisioned events, results, and definition traces
```

Privileged brokers do not load arbitrary author crates, Cargo build scripts,
or TypeScript packages. They accept bounded schema-checked messages, frozen
manifests, definition revisions, authenticated approvals, and provider-issued
tickets.

The Trust compiler may initially reuse or fork Rust compiler components. The
normative artifact is the language behavior and conformance suite, not a
particular compiler codebase. Self-hosting is a maturity goal, not a prerequisite.

## 23. Porting Rust into Trust

### 23.1 Zero-change entry

An existing Rust workspace can run:

```bash
cargo trust check --profile rust
```

The first report inventories compatibility, unsafe, FFI, build scripts,
procedural macros, ambient operations, panics, detached concurrency, persisted
types, and potential schema boundaries. It does not rewrite source.

### 23.2 Reify boundaries first

The highest-value early ports are persisted data, IPC, config, diagnostics, and
public Soverain definitions:

```rust
#[derive(Serialize, Deserialize)]
struct Sequence { /* ... */ }
```

may become:

```trust
schema Sequence @version(1) = { /* ... */ };
```

Generated Rust traits can preserve call sites while consolidating validation,
encoding, and editor metadata.

### 23.3 Add definitions to types that govern action

Tag declarations, policies, desks, doctrines, sprints, and processes should
become `definition` items. The compiler then discovers missing meanings,
conflicting rules, stale revisions, and untracked cross-sort adapters.

### 23.4 Close effects at the edge

Ambient `std`, OS, and library operations can remain behind reviewed wrappers
while callers migrate to capability-taking APIs. The `legacy.ambient` effect
shrinks as the boundary becomes explicit. A team can stop at `checked` if
containment is not a product requirement; the artifact simply says so.

### 23.5 Preserve hot code

Numerical kernels, parsers, allocators, and data structures that already use
efficient Rust can remain ordinary Rust. Trust extensions should concentrate
on semantic boundaries, definitions, effects, diagnostics, components, and
source types. Porting does not require replacing `Vec<T>`, iterators, generics,
or carefully tuned ownership with structural authoring values.

### 23.6 Compatibility tests

Every migrated crate keeps:

- its original Rust test suite;
- Rust/Trust differential fixtures for the Rust subset;
- schema and canonical-encoding golden tests;
- definition diagnostic snapshots;
- effect/capability denial tests; and
- benchmarks that include allocation, startup, throughput, tail latency, and
  binary size where relevant.

## 24. Acceptance plan

Trust should not be selected merely because the specification is attractive.
It earns adoption through staged gates.

### Stage 0 — Rust inclusion and formal core

- define the exact Rust edition/toolchain compatibility window;
- publish the extension grammar and ambiguity proof/test corpus;
- differentially compile a broad Rust corpus;
- specify the core type/effect/capability/definition calculus;
- prove or mechanize progress and preservation for Trust extensions; and
- specify how profile claims compose across dependencies.

### Stage 1 — Definitions and diagnostics

- implement schema items, definition clauses, IDs, and revisions;
- implement the Definition Graph and relevant-slice algorithm;
- preserve provenance through generics, adapters, and runtime validation;
- expose structured diagnostics to CLI and LSP;
- test conflicts, unions, redaction, and stable ordering; and
- benchmark edit-to-diagnostic latency on realistic process graphs.

### Stage 2 — Rust migration experiment

- accept representative unmodified Rust crates;
- generate guarantee and unsafe/effect inventories;
- migrate persisted models to schemas;
- migrate ambient I/O incrementally to capabilities;
- measure runtime, compile-time, binary-size, and authoring changes; and
- demonstrate that hot Rust code needs no semantic rewrite.

### Stage 3 — Renown vertical slice

- implement v0.9 host profiles and deterministic core parser;
- implement exact modifiers, declaration resolution, and open definitions;
- implement Definition-aware process use of tags;
- implement canonical graph, compile output, and diagnostics;
- implement SQLite exact/overlap queries with exact candidate recheck; and
- ship golden, property, differential, fuzz, and malformed-input suites.

### Stage 4 — Resources, concurrency, and components

- implement effect rows and imported Rust summaries;
- implement capability-taking standard APIs;
- implement structured task groups, supervisors, cancellation, and budgets;
- implement native/component parity and canonical ABI;
- inject crashes and cancellation around resources; and
- benchmark against direct Rust implementations.

### Stage 5 — Harkness boundary

- implement a Linux capability provider and precise threat model;
- implement authenticated IPC, ticket issuance, expiry, replay protection,
  revocation, and audit;
- implement fail-closed path and revision identity;
- connect authorization explanations to definition traces;
- run adversarial filesystem/process tests; and
- state weaker macOS/Windows guarantees honestly.

### Stage 6 — Full Soverain composition

- implement Writ/Git snapshot semantics;
- implement Memore safety/assertion/guide separation;
- implement Sprint state machines and supervision;
- implement explicit cross-sort adapters;
- implement Process definition closure and plan/apply separation;
- generate TypeScript/npm facades; and
- ship migration, conformance, release, and rollback tooling.

Failure at a gate should revise Trust or retain Rust plus generated facades.
Building a superset is justified only if the added language machinery reduces
the product's real semantic seams.

## 25. Open design questions

1. **Compiler relationship.** Fork, front end, driver, or upstream extension:
   which path can track Rust editions without creating a permanently lagging
   dialect?
2. **Compatibility window.** Does Trust support one paired stable Rust release,
   a moving range, or long-lived Trust editions pinned to Rust editions?
3. **Macro boundary.** How do typed Trust macros, Rust proc macros, incremental
   compilation, and hermetic containment coexist without double expansion?
4. **Effect summaries.** What signed/versioned format describes Rust library
   effects, panic, blocking, unsafe, and cleanup behavior?
5. **Definition cycles.** Which mutually recursive definition groups are
   meaningful, and how are their revisions and diagnostic slices stabilized?
6. **Relevance algorithm.** What formal criterion balances shortest cause path,
   all distinct causes, user locality, and stable presentation?
7. **Evidence erasure.** What minimum metadata preserves rich runtime boundary
   errors without imposing cost on successful native hot paths?
8. **Structural records.** How do row inference, trait coherence, and layout
   lowering avoid TypeScript-style compile-time pathologies?
9. **Refinement solver.** What exact terminating language and implication
   fragment remain predictable enough for editor-time use?
10. **Destructor effects.** How do Rust `Drop`, Trust effect rows, cancellation,
    and `must_close` interact under unwinding and abort?
11. **Capability API interop.** Which Rust standard and ecosystem APIs receive
    contained wrappers first, and how is confused-deputy risk tested?
12. **Async runtimes.** Can multiple Rust runtimes implement one structured
    cancellation contract without semantic drift?
13. **Canonical decimals.** What encoding balances mathematical identity,
    ordering, source spelling, and database indexing?
14. **Open-tag identity.** How should an open definition remain stable before
    adoption into an authored declaration without pretending the meaning was
    previously fixed?
15. **Tag declaration authority.** Which repository/user layers may define or
    tighten a tag used in a process, and how are conflicts approved?
16. **Definition wording changes.** Which explanation edits require a semantic
    revision versus a presentation-only revision?
17. **Information classes.** How far should diagnostic redaction and
    `Secret<T>` grow toward information-flow typing without overclaiming
    noninterference?
18. **Component ABI.** How are streaming, cancellation, borrowed data, large
    values, and definition traces versioned efficiently?
19. **TypeScript facade.** Which README call patterns can be preserved exactly,
    and which must become explicit adapters to avoid false isomorphism?
20. **Self-hosting and bootstrap.** What reproducible trust path connects the
    Rust bootstrap compiler, Trust compiler, standard definitions, and signed
    release artifacts?

## 26. Final specification judgment

Trust is a stronger adoption target than a wholly separate Sovera language
because it begins with the systems language already best suited to Soverain's
kernel and daemons, preserves existing Rust source and performance work, and
adds the missing authoring and semantic layers where they are needed.

Its value is not “Rust with more keywords.” It is the alignment of four things
that are conventionally separated:

```text
Rust operation
  + Soverain definition
  + capability/effect boundary
  + compositional explanation
```

| Project seam | Trust mechanism |
|---|---|
| existing systems code versus a new language | Rust is a source-compatible subset |
| baseline safety versus stronger claims | explicit, machine-readable guarantee profiles |
| static type versus runtime validator | one reified schema declaration |
| tag spelling versus operational meaning | open symbol definition versus declared tag definition |
| leaf rule versus process error | transitive relevant Definition Graph slice |
| concise composition versus false identity | lawful same-sort algebra and named cross-sort adapters |
| ambient Rust API versus contained service | explicit legacy effects and capability-taking wrappers |
| bytes versus editor offsets | revision- and coordinate-typed source spans |
| numeric syntax versus meaning | exact values plus declared dimensions and scale types |
| arbitrary closure versus portable policy | ordinary Rust closure versus typed quotation |
| async freedom versus daemon ownership | Rust compatibility plus structured contained tasks |
| definition versus authority | pure definition, frozen plan, approval, ticket, capability, apply |
| native speed versus authoring convenience | unchanged Rust hot paths plus erasable definition/schema machinery |
| Rust ecosystem versus stable service boundary | Cargo compatibility plus schema/protocol ABI |

The defining developer-experience promise is this:

> When Trust rejects a Soverain process, it does not merely say that two types
> differ. It shows which definition the process relied on, which tag or policy
> introduced that definition, which exact rule failed, which value or effect
> violated it, and how the cause traveled to the operation the developer was
> trying to perform.

That is how Soverain's philosophy becomes part of the programming language
rather than a library convention: definitions remain inert until approved,
authority remains explicit, provenance remains attached, composition preserves
meaning, and the compiler answers not only “can this machine do it?” but “under
which definition should it be allowed to do it?”
