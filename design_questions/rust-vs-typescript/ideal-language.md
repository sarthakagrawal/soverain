# Sovera: a hypothetical single language for Soverain and Renown

**Status:** hypothetical language design and requirements specification, draft
0.1. It is a design target, not an implemented language and not a normative
change to Soverain or Renown. A surface grammar and formal core semantics are
required by the acceptance plan; this draft does not pretend they already
exist.

**Working name:** **Sovera**. The name is disposable; the semantics are the
proposal.

**Scope:** “best language” means best for implementing the product described by
the root [`README.md`](../../README.md) and the consolidated Renown draft
[`renown-spec-0.9.md`](../../renown-spec-0.9.md). It does not mean best general-
purpose language for every domain.

**Related analysis:** [`Rust versus TypeScript`](README.md) explains why the
language has these requirements.

Normative words such as **MUST**, **MUST NOT**, **SHOULD**, and **MAY** describe
the hypothetical language contract. Code is illustrative syntax unless a rule
explicitly says otherwise.

**Terminology:** the product README uses **rag** for Renown's user-facing
concept. Draft v0.9 specifies **tag occurrences** and tag names. This document
uses `TagName`, `TagOccurrence`, and `TagOccurrenceId` in the formal model;
“rag” is the product/UI synonym. `CapabilityScope` means a grounded Harkness
authority set and is unrelated to a Renown **scope query**. Intermediate
representation (IR), inter-process communication (IPC), language server
protocol (LSP), application binary interface (ABI), WebAssembly (Wasm), and
resident set size (RSS) are expanded here because the terms recur below.

## 1. Executive specification

Sovera combines:

- TypeScript's approachable expression syntax, structural records, inference,
  editor feedback, open module ecosystem, and ability to manipulate types as
  authoring tools;
- Rust's sound algebraic types, native execution, deterministic resource
  release, safe parallelism, explicit failure, and narrow unsafe boundary; and
- project-specific facilities neither language provides intrinsically:
  reified schemas, decidable refinements, affine capabilities, effect rows,
  exact decimals and intervals, byte/text coordinate types, total source
  partitions, typed policy literals, structured concurrency, and portable
  sandboxed components.

Its central rule is:

> A program's static type, runtime validator, serialized schema, declared
> effects, and generated editor surface are projections of one definition,
> not five artifacts maintained by convention.

The language has one sound static semantics and two deployment profiles:

1. **native profile** — ahead-of-time machine code for libraries, CLIs,
   indexers, brokers, and daemons; and
2. **component profile** — capability-limited Wasm components for plugins,
   personal configuration, interpreters, and portable tooling.

Both profiles use the same source language, value semantics, exact numeric
types, schema encoding, and effect rules. Components are not a looser dialect.
They simply receive fewer capabilities and use a stable component ABI.

Sovera deliberately does **not** copy all of Rust or all of TypeScript:

- no `any`, unchecked assertion, implicit `null`, exception, or ambient I/O;
- no general shared mutable object graph;
- no implicit clone of affine resources;
- no arbitrary function serialized as policy;
- no macro with undeclared filesystem or network access;
- no TypeScript-style type erasure at a trust boundary;
- no Rust-style lifetime annotation in ordinary immutable application data;
- no claim that all five Soverain primitives inhabit one set; and
- no permission widening from an unauthenticated inline annotation.

The result is not “TypeScript syntax with a borrow checker.” It is a language
whose type, memory, effect, source, and package systems agree on the boundary
between human-authored definitions and privileged machine action.

## 2. Goals and non-goals

### 2.1 Goals

Sovera MUST support all of the following without a second normative language:

1. **Native, memory-safe services.** Long-lived parsers, indexes, file/Git
   watchers, SQLite transactions, process supervisors, and privileged brokers.
2. **Low-friction authoring.** Small personal definition modules with strong
   inference, immediate diagnostics, completion, safe reload, and no manual
   memory management.
3. **Reified definitions.** A schema is simultaneously a static type, runtime
   validator, reflection value, canonical codec description, and codegen input.
4. **Many-sorted algebra.** Same-sort meet/join/difference where lawful and
   named cross-sort views where meanings differ.
5. **Explicit authority.** Filesystem, process, network, clock, randomness,
   environment, and database mutation appear in effect types and require
   capability values. FFI and `unsafe` are separately inventoried implementation
   trust markers whose externally observable effects still appear normally.
6. **Deterministic resources.** Files, locks, transactions, child processes,
   secrets, and authority tokens have affine lifetime and deterministic drop.
7. **Safe concurrency.** Structured tasks, cancellation, bounded channels,
   single-owner mutation, and compile-time send/share checks.
8. **Lossless source work.** First-class bytes, Unicode text, ropes, source
   spans, coordinate spaces, incremental lexers, and total host partitions.
9. **Exact Renown values.** Canonical arbitrary-precision decimals, rationals,
   interval bounds, and finite sets.
10. **Portable extension.** The same language compiles capability-limited
    components with a stable schema-based ABI.
11. **Reproducible distribution.** One package manager, lockfile, capability
    manifest, unsafe/FFI inventory, and cross-compilation workflow.
12. **Explainable failure.** Typed results and stable structured diagnostics
    across native, component, CLI, IPC, editor, and generated npm surfaces.

### 2.2 Non-goals

Sovera does not attempt to:

- infer the meaning or truth of natural language;
- authenticate a Renown authorship claim without an external identity system;
- turn comments into ambient authority;
- prove that a user policy matches the user's intent;
- provide an OS sandbox solely through static typing;
- prevent information leakage after a principal legitimately receives data;
- make every program real-time or free of deadlock/resource exhaustion;
- permit arbitrary runtime monkey-patching;
- preserve source compatibility with JavaScript, TypeScript, or Rust;
- expose a stable in-memory native ABI as the persistence contract;
- encode every proposition in the type checker; or
- eliminate the need to resolve conflicts among repository specifications.

### 2.3 Design priority

When goals conflict, the ordering is:

```text
semantic and security soundness
  > deterministic failure and auditability
  > preservation of user data
  > authoring ergonomics
  > predictable resource use
  > throughput
  > syntax convenience
```

This ordering is specific to a local-first system that mediates authority and
preserves personal knowledge.

## 3. Program and deployment model

### 3.1 Compilation units

A package contains modules. A module may declare:

- schemas and ordinary types;
- opaque types;
- pure constants;
- functions and traits;
- effects and capabilities;
- algebra instances;
- actors and supervised services;
- components and their import/export worlds; and
- tests, examples, properties, and fuzz targets.

Importing a module MUST NOT execute I/O or mutable initialization. Top-level
initializers must be compile-time constants or pure total functions over
constants. Application effects begin only at an explicit entry point.

### 3.2 Native profile

The native profile produces ahead-of-time binaries and libraries. It supports:

- OS and C interoperability through declared bindings;
- threads and async I/O;
- affine resources and deterministic destruction;
- platform-specific capability providers;
- static or dynamically linked dependencies by manifest policy; and
- optional generation of Node-API, C, or component shims.

Native compilation MUST preserve the same observable language semantics in
debug and optimized builds. Integer overflow, failed bounds checks, and failed
refinements MUST NOT silently change from diagnosed failure to wrapping merely
because optimization is enabled. Explicit wrapping/saturating operations are
separate functions.

### 3.3 Component profile

The component profile produces a Wasm component with:

- no ambient filesystem, network, clock, environment, randomness, or process
  access;
- only schema-declared imports and exports;
- deterministic canonical serialization at the boundary;
- memory, fuel, time, output, and recursion budgets supplied by the host; and
- the same sound type and effect checking as native code.

A component cannot import a native library directly. An external operation is
available only through an explicit host capability in its world declaration.

### 3.4 Script experience

Sovera SHOULD provide a single-file command for personal definitions:

```bash
sovera check sva.sv
sovera run --profile=config sva.sv
```

The `config` profile compiles to a component and grants only pure computation
plus explicitly listed read-only schema imports. Compilation is cached by
source, compiler, dependency, schema, and capability-manifest digest. The fast
path MUST feel like a script without changing the safety semantics.

### 3.5 One semantic implementation

Generated `.d.ts`, JavaScript loaders, C headers, or protocol clients are
facades. They MUST NOT independently implement:

- schema validation;
- Renown parsing or inheritance;
- policy precedence;
- query matching;
- algebraic definition operations; or
- process state transitions.

They construct canonical values and call a Sovera native library, component,
or authenticated service.

### 3.6 Authoring compatibility and `.rnd`

There are two honest product modes:

- **Sovera-native successor:** users author `.sv`; this satisfies the
  single-source-language goal but intentionally revises the README's promise
  that all work is TypeScript.
- **README-compatible distribution:** the generated TypeScript facade and an
  unprivileged TypeScript-to-IR compiler preserve the declarative README API.
  Sovera remains the only normative evaluator, but TypeScript is an accepted
  source language and arbitrary callbacks outside the portable expression
  subset are rejected or sandboxed.

The prior rust-port analysis proposes Renowkned `.rnd` as a controlled-natural-
language definition surface. Sovera does not make `.rnd` part of the core
language. If separately specified, it is a third pure front end producing the
same Definition IR and differential conformance fixtures. Choosing `.rnd` as
the primary UX is a product decision, not evidence that Rust or TypeScript has
won the implementation comparison.

## 4. Static type system

### 4.1 Soundness boundary

Sovera has no `any`. Data from an external source has type `Unknown`. It may be
used only after:

- matching a schema;
- parsing through a typed parser;
- receiving it through a declared component/IPC interface; or
- entering an explicitly audited `unsafe` block.

An assertion cannot change a value's type without a check. The syntax
`value as T` is reserved for a checked conversion returning `Result<T,
ConversionError>`. Layout reinterpretation exists only in an `unsafe` block.

### 4.2 Core type forms

The core language includes:

- booleans, bounded integers, arbitrary integers, exact decimals, rationals,
  explicit IEEE floats, exact durations, and distinct wall/monotonic instants;
- bytes, Unicode text, characters, and coordinate/span types;
- tuples and named records;
- vectors, immutable maps, sets, multisets, and ordered maps;
- tagged unions;
- `Option<T>` and `Result<T, E>`;
- functions with effect rows;
- generics, traits, and associated types;
- row-polymorphic structural records;
- opaque nominal types;
- decidable refinement types;
- affine resource and capability types;
- actor references and bounded channels; and
- schemas as reified values.

Diagnostics and heterogeneous dependency graphs use explicit erased carrier
types:

```sovera
type AnyBoundSourceSpan = exists Snapshot, Space. SourceSpan<Snapshot, Space>
type AnySourceSpan = PersistedSpan
type AnyByteSpan = PersistedSourceSpan<ByteSpace>
type AnyDefinitionRef = PersistedDefinitionRef
```

The erased value retains its coordinate-space or sort witness for inspection,
but it cannot be passed to an API requiring a concrete snapshot/sort without
checked matching and, for persisted spans, rebinding to loaded source.

### 4.3 Null and absence

There is no implicit `null` or `undefined`. Absence is `None` in `Option<T>`.
A boundary schema may deliberately model JSON `null`, missing fields, and an
explicit sentinel as three different variants.

Every match over a closed union MUST be exhaustive. A package may declare an
externally extensible union, but consumers must then include an `unknown`
branch that preserves the opaque payload for forward compatibility.

### 4.4 Structural and nominal typing

Ordinary immutable records are structural:

```sovera
type Named = { name: Text }

fn label<T: Named>(value: T) -> Text = value.name
```

Security identities and semantic sorts are nominal:

```sovera
opaque type SequenceId = Digest
opaque type TagOccurrenceId = Digest
opaque type RevisionId = Digest
opaque type SubjectId<Host> = Digest
```

Opaque constructors are visible only in the defining module. A public checked
constructor may validate or derive a value. Two opaque types with identical
representation are incompatible.

An opaque type may include a schema-language refinement with `where`. If its
representation is schema-encodable, the compiler emits a schema whose decoder
uses that checked constructor; decoding never bypasses nominal invariants.

This hybrid rule is deliberate:

- structural records optimize authoring and composition;
- nominal types protect identity, authority, units, coordinate systems, and
  semantic sorts.

### 4.5 Tagged unions

A union declaration creates a closed algebraic data type by default:

```sovera
schema Selector =
  | Exact(name: TagName, modifier: Option<Modifier>)
  | Overlap(name: TagName, value: SetOfReals)
  | Dimension(name: DimensionName, value: SetOfReals)
```

Pattern matching is exhaustive. Adding a variant causes downstream matches to
fail until reviewed, unless the union was declared `extensible` and the match
has an unknown branch.

### 4.6 Union, intersection, and exclusion

Sovera distinguishes value unions from schema predicate operations.

- `A | B` as a type means values accepted by either type.
- `A & B` on structural records combines compatible requirements.
- `Schema<A> & Schema<B>` creates a validator requiring both schemas.
- `Schema<A> - Schema<B>` creates a validator accepting A and rejecting B.
- same-sort domain values use named algebra instances, not type punctuation.

An intersection whose structural fields have provably incompatible nominal or
base types is a compile error. The compiler never resolves it by property
precedence. For refinements, however, terminating membership does not make
emptiness or implication decidable; an intersection may remain valid even when
the solver cannot prove whether it is inhabited.

General complement of arbitrary program predicates is undecidable and is not a
type operation. Schema exclusion is permitted only when both validators belong
to the terminating, effect-free schema language.

### 4.7 Refinements

A refinement narrows an existing type with a pure, total, decidable predicate:

```sovera
schema Probability = Decimal where 0 <= value && value <= 1
schema NonEmptyText = Text where value.scalar_count > 0
schema MaxDepth<N: Nat> = UInt where value <= N
```

The schema language permits:

- comparisons and boolean combinations;
- length and membership checks over finite values;
- regular languages with complexity limits;
- exact numeric interval checks;
- calls to schema functions whose termination is structurally checked or
  accompanied by a machine-checked termination proof; and
- quantification over statically bounded finite collections.

It forbids:

- I/O, time, randomness, environment access, and mutation;
- unbounded recursion;
- process or network calls;
- arbitrary plugin calls; and
- dependence on mutable global state.

Refinement checking may occur statically for constants and at runtime for
dynamic values. Successful construction yields the refined type; failure
returns a located `SchemaError`.

Membership in one schema is decidable. Relations **between** arbitrary schemas
are not assumed decidable. The compiler has a deliberately small solver for
nominal identity, structural fields, finite sets, linear exact-numeric
constraints, and supported regular languages. Outside that fragment it returns
`Unknown` and requires a checked runtime conversion or an imported proof; it
never guesses that one refinement implies another or that an intersection is
empty.

### 4.8 No implicit numeric conversions

Numeric widening and unit conversion are explicit. In particular:

- `Integer` does not silently become `Float64`;
- `Decimal` does not silently become binary floating point;
- percent probability does not silently become unit probability;
- a year does not become a scalar weight;
- byte offsets do not become UTF-16 offsets; and
- distinct declared dimensions do not compare without an authored conversion.

Checked, saturating, wrapping, lossy, and exact conversions are separate named
operations with distinct return types/effects.

## 5. Reified schemas

### 5.1 One declaration, several projections

A `schema` declaration creates:

1. a static type;
2. a runtime value of type `Schema<T>`;
3. a total validator `Unknown -> Result<T, SchemaError>`;
4. a canonical schema descriptor;
5. reflection metadata visible only through the schema API;
6. canonical encoding/decoding rules where all fields are encodable;
7. generated editor/LSP information; and
8. optional bindings for TypeScript, JSON Schema, component interfaces, and
   database migrations.

These projections are compiler-generated from one typed representation. A
library cannot claim that its runtime validator corresponds to `T` while
implementing different acceptance rules.

### 5.2 Schema example

```sovera
opaque type SequenceId = Digest
opaque type TagOccurrenceId = Digest

schema Sequence = {
  parent: Option<SequenceId>,
  value: Text,
  written: Vector<TagOccurrenceId>,
}
```

The name `Sequence` denotes the static type in type position and its schema
value in schema position. Ambiguous expression contexts use `schema(Sequence)`.

```sovera
fn decode_sequence(input: Unknown) -> Result<Sequence, SchemaError> =
  Sequence.validate(input)
```

### 5.3 Canonical encoding

Every persisted schema MUST declare an encoding version. Canonical encoding
defines:

- field identity independent of source order;
- Unicode normalization policy, if any;
- exact decimal representation;
- map/set ordering;
- duplicate preservation or rejection;
- unknown field and unknown variant behavior;
- default values, if defaults exist;
- schema version and migration identifiers; and
- a stable digest algorithm/domain separator.

Unknown data MUST NOT be discarded silently. A schema chooses one of:

- reject;
- preserve opaquely and round-trip;
- accept into a named extensions field; or
- migrate with an explicit versioned function.

### 5.4 Schema evolution

The compiler checks declared compatibility:

```sovera
schema DefinitionV2 evolves DefinitionV1 {
  add optional explanation: Text
  rename old_name -> canonical_name using migrate_name_v1
}
```

It can verify structural rules, but semantic compatibility remains an authored
claim backed by migration tests. Persisted data always records schema version;
in-memory layout is never the storage contract.

### 5.5 Generated TypeScript surface

For ecosystem compatibility, the compiler MAY generate:

- `.d.ts` types;
- immutable JavaScript builders;
- a Node/component/IPC loader;
- source maps and structured diagnostic classes; and
- canonical encode/decode calls delegated to Sovera.

Generated TypeScript types are convenience, not authority. Every value crossing
back into Sovera is decoded against the reified schema.

## 6. Many-sorted algebra

### 6.1 Lawful operations are declared

Sovera has standard interfaces for algebraic structures:

```sovera
trait Meet<T> { fn meet(self, other: T) -> T }
trait Join<T> { fn join(self, other: T) -> T }
trait Difference<T> { fn difference(self, other: T) -> T }
type RestrictionResult<Witness> =
  | Proven
  | Refuted(witness: Witness)
  | Unknown(reason: Explanation)
trait Restricts<T> {
  type Witness
  fn restricts(self, other: T) -> RestrictionResult<Witness>
}
```

Operators are available only through an unambiguous lawful instance. A package
may declare laws. `Restricts` exists only when an implementation provides a
sound decision or conservative `Unknown`; an arbitrary validator does not gain
it automatically.

```sovera
algebra CapabilityScope<Universe>: Lattice + Difference {
  meet = scope_intersection
  join = scope_union
  difference = scope_exclusion

  law commutative(meet)
  law associative(meet)
  law idempotent(meet)
}
```

`Universe` is a generative witness issued with an authenticated capability
provider. Lattice operations are total only for scopes carrying the same
witness. Scopes grounded by different providers or resource universes do not
share a type and require an explicit checked federation/import operation; no
default cross-universe meet or join exists.

The compiler generates property-test skeletons and finite-model checks where
possible. A law annotation is not a proof unless a proof artifact is attached;
failed generated tests reject release builds under the project's policy.

### 6.2 Cross-sort operations are named

These are intentionally different:

```sovera
let both: Desk = desk_a & desk_b
let allowed: CapabilityScope<U> = scope_a & scope_b

let scoped: CapabilityScope<U> = scope_to(desk_snapshot_a, scope_a)?
let tag_decl: TagDeclaration = tag_from_policy(builder)
let worklist: Desk = desk_from_sprint(scraper)
```

The following is a compile error:

```sovera
let wrong = scraper & builder
```

unless the program names an adapter whose input, output, information loss, and
laws are part of its type.

### 6.3 Definition protocol

All Soverain definitions may implement a common protocol without becoming one
type:

```sovera
trait Definition<Sort> {
  type Canonical

  fn id(self) -> DefinitionId<Sort>
  fn revision(self) -> DefinitionRevision<Sort>
  fn normalize(self) -> Result<Canonical, DefinitionError>
  fn explain(self) -> Explanation
  fn dependencies(self) -> Set<AnyDefinitionRef>
  fn required_effects(self) -> EffectSet
}
```

This is the precise replacement for a literal isomorphism claim.

## 7. Memory and resource model

### 7.1 Immutable values by default

Bindings are immutable unless declared `var`. Ordinary records, unions, text,
vectors, maps, sets, and schemas have value semantics. The implementation may
share immutable storage transparently, but observable behavior cannot depend
on pointer identity.

Passing an immutable ordinary value does not make the original unusable. The
compiler chooses copy, move, reference counting, copy-on-write, stack placement,
or arena placement according to semantics and escape analysis. No user-visible
destructor or authority may be hidden inside an ordinary shareable value.

This provides TypeScript-like authoring ergonomics for definition data without
allowing arbitrary mutable aliases.

### 7.2 Affine resources

Values declared `resource` are affine: they may be consumed at most once and
are dropped deterministically on every normal or error path.

Standard resource types include:

- files and directory handles;
- database transactions and prepared mutation batches;
- locks and leases;
- child processes and pipes;
- temporary workspaces;
- secret material;
- native allocations/FFI handles; and
- capability tokens.

```sovera
resource DbTransaction drop ! { db.write } {
  fn commit(self) -> Result<Committed, DbError> ! { db.write }
  fn rollback(self) -> Result<RolledBack, DbError> ! { db.write }
  drop(self) { rollback_if_open(self) }
}
```

An affine value cannot be copied, stored in an unrestricted schema, captured by
an escaping closure, or placed in shared immutable data. Borrowing it does not
transfer ownership. Consuming it invalidates the old binding.

A resource type declares its possible drop effect. Any control-flow path that
may implicitly drop an owned resource contributes that effect to the enclosing
function. A resource can encapsulate the narrow capability needed for cleanup,
but it cannot hide the cleanup effect from the type. Explicitly consuming the
resource with `commit`, `rollback`, or another terminal operation discharges
the latent drop obligation according to that operation's signature.

`drop` is synchronous, non-suspending, bounded, and cannot return a failure to
the abandoned control-flow path. External cleanup that must be awaited or whose
failure must be observed uses an affine resource with a compiler-enforced
linear terminal obligation (`must_close` typestate): `await close()` or
`rollback()` is required on every ordinary path. Cancellation runs its
bounded async cleanup handler within the enclosing task group's cleanup
deadline; hard process abort or a non-yielding foreign call can still prevent
external cleanup. A fallback `drop` revokes local authority and performs only
documented best effort. “Deterministic drop” therefore guarantees language-
level ownership cleanup, not successful remote rollback.

### 7.3 Unique mutable values

Hot paths may use `unique` mutable buffers, vectors, maps, arenas, and index
builders. A unique value has exactly one mutable owner. Temporary shared reads
are permitted when no mutable borrow is active.

The compiler infers local borrow lifetimes. Explicit lifetime parameters are
reserved for library APIs that return borrowed views. Ordinary schema and
configuration authors should rarely see them.

```sovera
fn scan(source: borrow Bytes, out: unique Vector<Token>) -> Result<(), LexError>
```

### 7.4 Shared immutable values

`shared T` is a thread-safe immutable reference. Sharing is explicit at the
construction boundary but cloning the reference is cheap. `T` must contain no
non-shareable affine resource or actor-local mutation.

Reference cycles among ordinary shared values are not constructible through
safe code. Graphs use typed IDs, arenas, weak references, or actor ownership.
This permits deterministic reference-count reclamation without a mandatory
tracing collector in the native runtime.

### 7.5 Arenas and typed handles

Source processing uses scoped arenas:

```sovera
arena ParseBatch {
  type SequenceRef = Handle<SequenceNode>
  type TagRef = Handle<TagNode>
}
```

Handles are typed, stable within the arena, and bounds/generation checked.
They cannot outlive the arena unless converted to a persisted opaque identity.
Arena teardown is deterministic and bulk.

Renown's semantic graph SHOULD use persisted IDs for cross-batch identity and
arena handles only for temporary construction. Self-referential raw pointers
are unnecessary.

### 7.6 Unsafe boundary

`unsafe` is a lexical implementation-trust marker and package audit property,
not a caller-visible runtime effect. Unsafe code may perform:

- raw-pointer access;
- unchecked layout conversion;
- FFI whose contract the compiler cannot verify;
- construction of values bypassing ordinary invariants; or
- target-specific operations outside the safe model.

An unsafe function must document its preconditions and remain unsafe to callers
unless an audited module wrapper discharges them for every safe input. That
wrapper establishes a normal safe abstraction boundary: callers see its actual
runtime effects (`fs.read`, `db.write`, and so on), not a transitive `unsafe`
effect that would make every application unsafe. Foreign calls follow the same
rule. Effect masking never hides externally observable authority or
nondeterminism; it discharges only the internal memory/layout proof obligation.

Package manifests record:

- unsafe source locations;
- FFI imports;
- transitive packages containing unsafe code;
- requested platform privileges; and
- audit metadata/digests.

Projects may set `unsafe = deny` for the canonical semantic kernel and allow it
only in isolated platform/FFI packages.

### 7.7 Guarantees and limits

Safe Sovera MUST prevent:

- use after free;
- double drop;
- invalid mutable aliasing;
- out-of-bounds memory access;
- data races over safe values; and
- copying of affine authority/resources.

It does not prevent leaks created by deliberate retention, deadlock among
locks, logical races across external state, starvation, unbounded allocation,
or OS path races. Those require structured APIs, budgets, and testing.
Sections 20–21 are the canonical complete guarantee/non-guarantee lists; this
section states only the memory-model subset.

## 8. Effects and capabilities

### 8.1 Pure by default

Function types include an effect row. No listed effects means pure:

```sovera
fn canonical_name(input: Text) -> Result<TagName, NameError>

fn load_source(
  fs: borrow FsRead,
  path: RelativePath,
) -> Result<Bytes, FsError> ! { fs.read }
```

An implementation may perform an effect only if:

1. the effect occurs in the function's inferred/declared effect row; and
2. the function possesses or borrows a matching capability value.

Effects are upper bounds: a function declared pure cannot call an effectful
function, including through a callback, trait object, macro expansion, or
resource destructor. Owning a resource with an effectful implicit drop makes
the enclosing control-flow path effectful even if the function never calls the
destructor by name.

### 8.2 Standard effects

The standard effect vocabulary uses coarse, decidable effect categories:

```text
fs.read
fs.write
fs.create
fs.watch
process.spawn
process.signal
network.connect
clock.monotonic
clock.wall
random.secure
env.read
db.read
db.write
git.read
git.write
log.write
authority.authorize
authority.issue
authority.revoke
secret.declassify
memory.unbounded
nondeterministic
```

Applications may define additional effect categories. Exact resource scope is
not a value-dependent effect type: it lives in the unforgeable capability's
runtime descriptor and is checked by its provider. This keeps effect-row
inclusion decidable without pretending that arbitrary glob inclusion is a
compile-time subtype proof.

### 8.3 Capabilities are unforgeable values

A capability is an affine or borrowable resource issued by a trusted provider:

```sovera
capability FsWrite
capability Spawn
capability DbMutate
```

Code cannot construct a capability from a path or command string. It can only:

- receive one at an entry point;
- derive a narrower capability through a checked restriction;
- borrow it for an operation;
- transfer it to one owner; or
- consume/revoke it where the provider supports revocation.

```sovera
let src_write = workspace_write.restrict(glob`src/**`)?
write_file(&src_write, path`src/index.sv`, bytes)?
```

Restriction is monotone. No operation on an untrusted capability value can
widen its scope.

### 8.4 Entry-point manifests

Every executable or component declares requested effects:

```sovera
service RenownIndexer
  requires effects {
    fs.read,
    fs.watch,
    db.read,
    db.write,
    clock.monotonic,
    log.write,
  }
  requests authority {
    read: TrackedCorpus,
    watch: TrackedCorpus,
    database: RenownIndex,
    log_classification: PrivateMetadata,
  }
```

The compiler verifies that the inferred **effect categories** are a subset of
the manifest. The deployment planner schema-validates authority descriptors;
an authenticated provider dynamically proves/rejects each requested narrowing
and binds it to concrete OS grants. The type checker does not decide arbitrary
path/glob subset relations.

### 8.5 Effect polymorphism

Higher-order functions carry callback effects:

```sovera
fn map<T, U, E>(items: Vector<T>, f: fn(T) -> U ! E) -> Vector<U> ! E
```

A schema refinement callback is constrained to the empty effect row and the
terminating schema sublanguage. An arbitrary callback cannot masquerade as a
portable refinement.

### 8.6 Effect-aware logging and secrets

The standard library provides an opaque `Secret<T>` wrapper that deliberately
does not implement ordinary `Format`, `Encode`, `Log`, or diagnostic-conversion
traits. Secret-aware functions may inspect it while preserving the wrapper;
exposing the contained value requires an explicit declassification capability
and produces an auditable effect.

This is not automatic taint tracking. A value derived from a secret is not
magically classified unless its API returns `Secret<U>`, and branches, timing,
sizes, external tools, and deliberately authorized release remain outside the
guarantee. The feature prevents common accidental formatting/serialization; it
does not claim noninterference.

## 9. Concurrency model

### 9.1 Structured concurrency only

Tasks exist inside a lexical `taskgroup` or a long-lived named supervisor:

```sovera
fn build_snapshot(clock: borrow MonotonicClock) -> Result<Build, BuildError>
  ! { clock.monotonic } {
  taskgroup group with deadline = clock.now() + 2.seconds {
    let parsed = group.spawn { parse_batch(batch) }
    let registry = group.spawn { load_registry(snapshot) }
    return build(await parsed?, await registry?)
  }
}
```

Leaving a task group joins every child or cancels and joins it within the
cleanup deadline. A child cannot escape or be returned. Work that must outlive
the group is explicitly submitted to an enclosing declared supervisor, which
becomes its owner and applies restart/shutdown policy. A function cannot create
a detached task.

### 9.2 Cancellation and deadlines

Cancellation is cooperative but propagated automatically through:

- task groups;
- async I/O;
- channel operations;
- subprocess waits;
- database operations where the driver supports interruption; and
- component calls.

Cleanup of affine resources runs during cancellation. A library documents
non-cancellable critical sections and bounds their duration.

### 9.3 Bounded channels

Channels are bounded by default:

```sovera
let (send, receive) = Channel<ParseJob>.bounded(64)
```

An unbounded channel requires an explicit `memory.unbounded` effect and is
denied in default daemon policy. The receive endpoint is uniquely affine. A
send right is a bounded, revocable capability that may be explicitly cloned or
split for multi-producer fan-in; closing/revoking all send rights ends the
stream. Ordinary affine resources do not become cloneable by analogy.

### 9.4 Send and share rules

A value may cross tasks/threads only if it implements `Send`. A reference may
be shared concurrently only if its target implements `Share`. The compiler
derives these properties structurally and rejects affine/actor-local values
unless their types define a safe transfer protocol.

Mutable state has one owner:

- a unique local task;
- an actor processing one message at a time; or
- an explicit synchronization resource whose guard is affine.

There is no unsynchronized shared mutable global state.

### 9.5 Actors and supervisors

Actors are appropriate for the database writer, file watcher coordinator, and
process supervisors:

```sovera
actor IndexWriter(state: IndexState) receives {
  Apply(batch: ParsedBatch, expected: RevisionId)
    -> Result<IndexRevision, StaleOrDbError>
    ! { db.write }

  Shutdown -> ()
}
```

Mailboxes are bounded. Message schemas are reified. Supervisor policy names
restart limits, backoff, fatal error classes, and shutdown deadlines.

### 9.6 Data-race guarantee and liveness limits

Safe Sovera prevents shared-memory data races. It does not prove absence of:

- actor protocol deadlock;
- circular lock acquisition;
- starvation;
- logical time-of-check/time-of-use races;
- distributed races with Git, filesystems, or databases; or
- resource exhaustion within declared budgets.

The standard library SHOULD prefer channels, actors, snapshots, and affine
transactions over general locks.
Sections 20–21 remain the canonical full contract; this subsection only states
the concurrency subset.

## 10. Failure and diagnostics

### 10.1 Results, not exceptions

Recoverable failure uses `Result<T, E>`. There are no unchecked exceptions.
The `?` operator propagates a typed error through a declared conversion.

```sovera
fn check(path: SourcePath) -> Result<CheckedDocument, DiagnosticSet>
  ! { fs.read } {
  let bytes = read(path)?
  let regions = profile.partition(bytes)?
  let ast = renown.parse(regions)?
  return validate(ast)?
}
```

Programmer-invariant failures use `panic`, which terminates the current
component/task according to supervisor policy. Untrusted input MUST NOT reach a
panic in a conforming parser, validator, query engine, or IPC decoder.

### 10.2 Structured diagnostic type

The standard library defines:

```sovera
schema Diagnostic = {
  code: DiagnosticCode,
  severity: Severity,
  message: Text,
  primary: Option<AnySourceSpan>,
  related: Vector<RelatedSpan>,
  expected: Option<CanonicalValue>,
  actual: Option<CanonicalValue>,
  definition: Option<AnyDefinitionRef>,
  revision: Option<RevisionId>,
  remediation: Option<Remediation>,
  causes: Vector<Diagnostic>,
  classification: InformationClass,
}
```

Stable error codes and structured fields are API. Human wording may improve
within a compatibility policy. A diagnostic serializer respects information
classification and cannot expose a hidden source excerpt without capability.

### 10.3 Explanation values

Policy and definition evaluation produce an `Explanation`, not only a boolean:

```sovera
type Decision<T> =
  | Allowed(value: T, proof: Explanation)
  | Denied(reason: Denial, proof: Explanation)
```

`Decision<T>` is an ordinary generic algebraic type and may carry an affine
value. A boundary that must serialize a decision defines a schema whose payload
is itself schema-encodable; capability resources never become serializable by
being placed in a generic result.

An explanation records source definitions, revisions, operations, adapters,
deny rules, and information loss. It is a derivation trace suitable for users
and audits, not a formal proof unless checked by a declared proof system.

## 11. Text, bytes, and source coordinates

### 11.1 Distinct primitives

The language standard library distinguishes:

- `Bytes` — arbitrary octets;
- `Utf8` — bytes validated as UTF-8;
- `Text` — a Unicode scalar sequence with a declared normalization state;
- `Graphemes` — an explicit presentation view;
- `SourceFile<Host, Snapshot>` — immutable source bytes plus an exact
  identity/version witness;
- `Rope<Coordinate>` — an immutable/incremental source rope; and
- `SourceMap<Snapshot, From, To>` — a checked mapping between coordinate
  spaces for that snapshot.

Indexing `Text` by integer is not permitted because “character” is ambiguous.
APIs request bytes, scalars, graphemes, or code units explicitly.

### 11.2 Coordinate types

```sovera
opaque type ByteOffset<Snapshot> = UInt64
opaque type Utf16Offset<Snapshot> = UInt64
opaque type ScalarOffset<Snapshot> = UInt64
opaque type Line<Snapshot> = UInt32
opaque type Column<Snapshot, Unit> = UInt32

schema CoordinateSpaceId =
  | Byte
  | Utf16CodeUnit
  | UnicodeScalar
  | GraphemeCluster
  | Registered(namespace: Text, name: Text, revision: Digest)

schema PersistedSpan = {
  space: CoordinateSpaceId,
  file: FileId,
  start: UInt64,
  end: UInt64,
  revision: RevisionId,
}

opaque type PersistedSourceSpan<Space> = PersistedSpan
opaque type SourceSpan<Snapshot, Space> = PersistedSourceSpan<Space>
```

Loading an immutable source creates a fresh existential `Snapshot` witness for
that exact file/revision pair. Bound offsets and spans carrying different
witnesses or coordinate spaces are statically incompatible. Every nominal
space has a registered `CoordinateSpaceId`; a typed persisted-span constructor
requires the matching discriminator. Storage and IPC use `PersistedSpan` for
heterogeneous data or `PersistedSourceSpan<Space>` when the space is known.

The heterogeneous decoder reads the on-wire discriminator and dispatches to
the corresponding space-specific validator. An unknown `Registered` space is
preserved for forward-compatible display but cannot be rebound or used for
coordinate arithmetic until its registry entry is installed. Raw `start` and
`end` fields are untrusted transport values and expose no coordinate-arithmetic
operations. Binding to a `SourceFile` validates the space discriminator,
runtime file/revision IDs, offset order, and source bounds before yielding
`SourceSpan<Snapshot, Space>`. Conversion requires a source map and returns a
result because a boundary may not map exactly.

This eliminates the silent mixing of byte offsets, JavaScript UTF-16 offsets,
Unicode scalar indexes, grapheme columns, and LSP positions.

### 11.3 Lossless slices

Parsers can hold a `SourceSlice` referencing immutable source bytes. A slice
records source identity and span; it does not allocate or normalize. Opaque and
exempt Renown regions are reassembled from slices rather than regenerated
strings.

Persisted ASTs store source identity/span plus semantic values. They do not
assume the source buffer remains at the same memory address.

### 11.4 Host partitions

The standard library defines:

```sovera
private type Region<Snapshot> =
  | Prose(
      source: SourceSpan<Snapshot, ByteSpace>,
      content: SourceMap<Snapshot, HostBytes, ProseBytes>,
      render: RenderContract,
    )
  | Exempt(
      source: SourceSpan<Snapshot, ByteSpace>,
      semantic: SourceMap<Snapshot, HostBytes, ProseBytes>,
      render: ExactRenderContract,
    )
  | Opaque(source: SourceSpan<Snapshot, ByteSpace>)

trait HostProfile<Host> {
  fn partition<Snapshot>(
    source: borrow SourceFile<Host, Snapshot>,
    limits: PartitionLimits,
  ) -> Result<TotalPartition<Host, Snapshot>, DiagnosticSet>
}
```

`TotalPartition` has a private constructor. It can be created only after
checking that regions are ordered, exhaustive, non-overlapping, and within the
same source revision. The profile also supplies a render contract, machine
description/version, and divergence declaration.

### 11.5 Typed source literals

Compile-time parsed literals include:

```sovera
glob`src/**/*.{sv,ts,tsx}`
path`src/index.sv`
command`git status --short`
renown`{<the parser is linear ^confidence[0.95]>}`
regex`^[a-z][a-z0-9_-]*$`
```

Each literal expands to a canonical typed value or a located compile error.
It is not stored as an unchecked string. Dynamic values use the same parser and
return `Result`.

## 12. Exact numbers and measurement types

### 12.1 Numeric primitives

Sovera includes:

- `Int<N>`/`UInt<N>` bounded machine integers;
- arbitrary `Integer` and `Natural`;
- arbitrary-precision `Decimal` preserving an exact finite decimal value;
- canonical `Rational`;
- explicit `Float32`/`Float64` approximations;
- `Bound<T>` with inclusive, exclusive, and unbounded variants;
- `Interval<T>`;
- canonical `FiniteSet<T>`; and
- nominal `Quantity<Unit, Rep>`.

`Decimal` equality and hashing use canonical mathematical value. If source
spelling must be preserved, it is stored separately as source provenance.
Canonical encoding MUST distinguish negative zero policy explicitly and reject
NaN/infinity because those are not decimals.

### 12.2 Renown modifier

```sovera
opaque type TagName = Text where
  regex`^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$`.matches(value)

schema Modifier =
  | Scalar(value: Decimal)
  | Interval(value: NonEmptyInterval<Decimal>)
  | FiniteSet(value: SortedUniqueSet<Decimal>)
```

Parsing rejects exponent syntax, NaN, infinity, complex values, empty
intervals, and values outside declared domains according to the Renown grammar.
Syntax-level canonicalization also follows v0.9 exactly: a bare `5`, `[5]`,
the closed degenerate interval `[5,5]`, and the singleton set `{5}` all produce
the same scalar modifier; negative zero becomes zero; and finite sets are
sorted and deduplicated. Source spelling remains available through the source
span/slice but is not a distinct exact-query key. Canonicalization does not use
registry denotation: an interval over an integer dimension does not collapse to
the finite integers it happens to admit.

### 12.3 Scale types

Measurement semantics are nominal:

```sovera
schema Scale =
  | NominalNumeric
  | OrderedIdentifier
  | Ordinal
  | IntervalScale
  | RatioScale
  | Probability
  | LogOdds
```

A `Measured<Dimension, Scale, Rep>` exposes only operations licensed by its
scale. For example, ordering is unavailable to nominal identifiers and ratio
is unavailable to an interval scale without a meaningful zero.

This prevents a declaration from silently licensing arithmetic merely because
its representation is numeric.

### 12.4 Renown declarations and registry

The language provides schemas for v0.9's authored declaration layer rather
than treating it as an ArkType-specific afterthought:

```sovera
opaque type DimensionName = Text

schema NumericCarrier = Integers | FiniteDecimals
schema NumericDomain =
  | Unbounded
  | Interval(value: NonEmptyInterval<Decimal>)
  | Finite(values: SortedUniqueSet<Decimal>)

schema Encoding = Unit | Percent | Named(name: Text, version: SemVer)

schema PoolPolicy =
  | None
  | External(
      reducer: ComponentRef,
      version: SemVer,
      proposition: Text,
      assumptions: Vector<Text>,
      failure: ReductionFailurePolicy,
    )

schema DimensionDeclaration = {
  name: DimensionName,
  scale: Scale,
  carrier: NumericCarrier,
  domain: NumericDomain,
  encoding: Encoding,
  pool: PoolPolicy,
}

schema TagDeclaration = {
  name: TagName,
  modifier: Option<DefinitionRef<DimensionDeclaration>>,
  required: Bool,
}
```

Unknown well-formed names remain valid open symbols. Authored declarations may
only narrow the undeclared modifier domain and license scale-appropriate
operations; they never rewrite a spelling/value or make a previously invalid
number valid by conversion. User and repository layers merge conjunctively.
Incompatible carrier, scale, encoding, or domain constraints invalidate the
declaration environment instead of selecting a precedence winner.

The generated registry snapshot records every name, occurrence, modifier,
meta-tag use, source, host profile, declaration, and layer revision. It powers
completion, near-miss linting, hover, rename, go-to-occurrences, and coverage
reports showing declared/undeclared and conforming/violating uses. Adding a
valid tighter declaration can only reject occurrences outside it; removing one
cannot break a corpus that compiled before.

Pooling is never implicit. An external pool policy is a versioned derived
interpretation with named assumptions and failure behavior; original ordered
occurrences, duplicates, and provenance always remain authoritative.

### 12.5 Index projection

If SQLite R*Tree indexing requires binary floats, projection is explicit:

```sovera
schema IntervalCandidateKey = {
  conservative_lower: Float64,
  conservative_upper: Float64,
  exact_digest: Digest,
}
```

The float index produces candidates. The exact interval predicate validates
every candidate before emission. False negatives are forbidden; false positive
candidates are permitted and measured.

## 13. Metaprogramming and code generation

### 13.1 Hygienic typed macros

Macros transform typed or syntactic compiler trees through a versioned API.
They are hygienic by default and cannot capture names accidentally.

Macro phases are:

1. token/literal parsing;
2. syntax transformation;
3. schema/type derivation; and
4. post-typecheck generation over reflection metadata.

A macro must declare its phase and input/output kinds. Compiler internals are
not an unstable ambient object graph.

### 13.2 Hermetic compile-time execution

Compile-time functions are pure by default. Reading a file, environment value,
clock, network, or external command requires an explicit build capability in
the package manifest. Every such input becomes part of the build digest and is
recorded in provenance.

Network access is denied in reproducible builds. Generated code is formatted,
source-mapped, and reviewable.

### 13.3 Derivation

The compiler provides audited derives for:

- canonical equality, ordering, hashing, and encoding;
- schema validation and reflection;
- component/IPC interfaces;
- database row mapping and migration scaffolds;
- property-test generators and shrinkers;
- fuzz input decoding;
- TypeScript declarations/builders;
- stable diagnostic catalog checks; and
- algebra-law test scaffolds.

Derives cannot access private invariant-breaking constructors unless the
defining module grants a derive capability.

### 13.4 Quoted portable expressions

Portable policy/refinement expressions use typed quotation:

```sovera
let red_tests = desk {
  writings: glob`**/*.{ts,tsx}`,
  where: quote |writing| writing.tests == Failing,
}
```

`quote` produces `Expr<Writing, Bool, Pure>` after type checking. The AST has a
versioned closed instruction set and canonical encoding. Captures must be
canonical immutable values. An expression with an effect or unsupported
operation cannot be quoted.

An ordinary closure remains executable code and cannot be serialized as a
definition by accident.

## 14. Modules, packages, and supply chain

### 14.1 Package manifest

Each package declares:

- name, version, edition, and source digest;
- modules and public schema surface;
- dependencies with exact lock resolution;
- native and component targets;
- compile-time and runtime effects;
- unsafe/FFI policy;
- generated artifacts;
- supported platforms;
- build resource budgets; and
- license/provenance metadata.

### 14.2 Lockfile and reproducibility

One lockfile records source hashes, registry identities, features, compiler
edition, build inputs, generated schema versions, and target-specific
resolution. It is canonical and signable.

A reproducible build rejects undeclared inputs. The package manager can emit a
software bill of materials and an effect/unsafe inventory.

### 14.3 Feature discipline

Features are additive capabilities, not arbitrary conditional semantic forks.
A public schema's meaning cannot change based on a private build flag without
changing its schema identity/version.

Mutually incompatible features must be modeled as different packages or
explicit profiles, avoiding dependency-unification surprises.

### 14.4 Editions and compatibility

Source-breaking language changes occur only through explicit editions. Package
APIs follow semantic versioning plus machine-checked schema compatibility.
Protocol and persisted schema versions are independent from package versions.

### 14.5 Trust tiers

The package manager distinguishes:

1. pure/schema-only packages;
2. safe native packages;
3. component packages with requested host imports;
4. native packages with FFI; and
5. packages containing unsafe code.

Policy can deny or require audit metadata by tier. A pure user configuration
does not acquire effects merely because a transitive package requests them.

## 15. Interoperability

### 15.1 Stable boundary is schema plus protocol

The stable interoperability unit is:

```text
versioned schema
  + canonical encoding
  + effect/capability contract
  + transport protocol
```

It is not the compiler's native object layout.

### 15.2 C and operating systems

C bindings live in isolated foreign modules with explicit audit metadata and
usually contain `unsafe` implementation blocks.
Bindings declare ownership, nullability, thread rules, error conventions, and
callback lifetimes. Safe wrappers translate external data into validated Sovera
types and affine resources.

Platform capability providers implement the abstract filesystem/process
interfaces with descriptor-relative and race-resistant operations where the OS
supports them. Their threat claims remain platform-specific.

### 15.3 TypeScript and Node

The compiler can generate:

- `.d.ts` types;
- immutable builder APIs;
- canonical codec clients;
- Node-API bindings for in-process unprivileged calls; and
- authenticated IPC clients for daemons.

IPC is preferred for a privileged service. The handshake negotiates protocol,
schema, capability request, peer identity, and maximum message sizes before
decoding application payloads.

### 15.4 Git and databases

Git and database adapters expose typed, transactional APIs. External hooks,
filters, attributes, config, and executable extensions are effects requiring
separate capability. Reading repository data does not imply permission to run
repository code.

Database queries may use typed query builders or checked static SQL. Dynamic
SQL remains possible through a parser returning a parameterized statement; raw
string concatenation is not a privileged API.

### 15.5 Host parsers

Renown host profiles may wrap maintained parsers written outside Sovera, but
the adapter must:

- declare parser/version and supported syntax;
- convert offsets through checked source maps;
- validate total partition invariants in Sovera;
- publish a conservative divergence set;
- run untrusted native parsers outside the privileged broker where practical;
  and
- preserve fixture provenance.

The canonical Renown core never depends on one host parser's internal AST ABI.
The strict single-language reference distribution implements its canonical
profiles in Sovera. If a foreign parser's classification is authoritative, the
distribution is honest that this parser is a normative unprivileged trusted-
computing-base component; validating only coverage/non-overlap cannot prove
that its comment/string classification matches the host language.

## 16. Mapping Soverain's five primitives

### 16.1 Common identities

```sovera
opaque type DefinitionId<Sort> = Digest
opaque type DefinitionRevision<Sort> = Digest
opaque type PrincipalId = Digest
opaque type RunId = Uuid

schema DefinitionSortId = {
  namespace: NonEmptyText,
  name: NonEmptyText,
  schema_revision: Digest,
}

schema PersistedDefinitionRef = {
  sort: DefinitionSortId,
  id: Digest,
  revision: Digest,
}

opaque type DefinitionRef<Sort> = PersistedDefinitionRef
```

Sort parameters are nominal. A `DefinitionId<Desk>` cannot be used as a
`DefinitionId<Doctrine>` even if their encoded digests are identical.

Every nominal definition sort registers a canonical `DefinitionSortId`. The
checked `DefinitionRef<Sort>` constructor requires that on-wire discriminator
to match `Sort` and then exposes typed ID/revision accessors. Heterogeneous
`AnyDefinitionRef` values retain the discriminator; an unknown registered sort
can be preserved and displayed but cannot be converted to a typed reference
until its schema/registry entry is installed. Namespace ownership and
nonempty canonical spelling are registry invariants.

Identity and revision are different domains:

- `DefinitionId<Sort>` is derived from an installation/repository namespace,
  declared stable key, and sort. It survives content edits.
- `DefinitionRevision<Sort>` hashes the canonical normalized definition,
  resolved dependencies, schema version, and relevant interpreter versions.
- `WritingId`/`DocumentId` are stable ledger identities assigned when content
  is adopted and preserved across rename/move; their current bytes and Git
  state live in `RevisionId`.
- `SequenceId` and `TagOccurrenceId` are deterministic **revision-scoped**
  digests over document ID, revision, node sort, source span, and preorder
  ordinal. Identical inputs produce identical canonical graphs. Editing a
  document may change them; cross-revision lineage is a separate explicitly
  heuristic relation, never identity.
- `RunId` may be a random UUID because a run is an event, not canonical IR.

Domain separators prevent the same byte digest from becoming two identities by
accident. Ephemeral arena handles and database row IDs never enter canonical
encoding.

### 16.2 Harkness

Harkness separates inert policy templates, grounded decision scopes,
serializable grant descriptions, one-shot approved tickets, and issued affine
capabilities:

```sovera
schema Operation = Read | Write | Create | Execute

schema AgentPolicy = {
  workspace: Option<WorkspaceConstraint>,
  rules: OperationRules,
  constraints: Vector<SafetyMonitor>,
}

opaque type CapabilityScope<Universe>
opaque type GroundedScopeRevision = Digest
opaque type AuthorityEpoch = UInt64
opaque type CapabilityProviderId = Digest
opaque type DecisionId = Uuid
opaque type ApprovalId = Digest
capability CapabilityProvider<Universe>
opaque resource NarrowCapability<Universe>
opaque resource ApprovedGrant<Universe>

schema CapabilityRequest = {
  principal: PrincipalId,
  operation: Operation,
  resource: CanonicalResourceId,
  context: DecisionContext,
  policy_revision: DefinitionRevision<AgentPolicy>,
  manifest: FrozenManifestId,
}

schema PositiveDuration = Duration where value > Duration.zero
schema PositiveInt = UInt64 where value > 0

schema LeasePolicy =
  | UntilRevoked
  | For(duration: PositiveDuration)
  | Uses(limit: PositiveInt)
  | ForOrUses(duration: PositiveDuration, limit: PositiveInt)

schema GrantDescriptor = {
  principal: PrincipalId,
  operation: Operation,
  resource: CanonicalResourceId,
  context_digest: Digest,
  policy_revision: DefinitionRevision<AgentPolicy>,
  grounded_scope_revision: GroundedScopeRevision,
  manifest: FrozenManifestId,
  authority_epoch: AuthorityEpoch,
  audience: CapabilityProviderId,
  decision_id: DecisionId,
  approval_id: ApprovalId,
  ticket_ttl: PositiveDuration,
  lease: LeasePolicy,
}

type AuthorizationOutcome<Universe> =
  | Approved(
      description: GrantDescriptor,
      ticket: ApprovedGrant<Universe>,
      explanation: Explanation,
    )
  | Deny(reason: Denial, explanation: Explanation)

fn ground<Universe>(
  provider: borrow CapabilityProvider<Universe>,
  template: AgentPolicy,
  workspace: borrow AuthenticatedWorkspace,
) -> Result<CapabilityScope<Universe>, GroundError>

fn authorize<Universe>(
  provider: borrow CapabilityProvider<Universe>,
  scope: borrow CapabilityScope<Universe>,
  request: CapabilityRequest,
  approval: borrow AuthenticatedApproval,
) -> Result<AuthorizationOutcome<Universe>, AuthorizationError>
  ! { authority.authorize, clock.monotonic }

fn issue<Universe>(
  provider: borrow CapabilityProvider<Universe>,
  ticket: ApprovedGrant<Universe>,
) -> Result<NarrowCapability<Universe>, IssueError>
  ! { authority.issue, clock.monotonic }

fn revoke<Universe>(
  provider: borrow CapabilityProvider<Universe>,
  capability: NarrowCapability<Universe>,
) -> Result<Revoked, RevokeError> ! { authority.revoke }
```

`CapabilityProvider` is an unforgeable, non-serializable native capability
scoped to one authenticated provider identity, one canonical resource universe,
and one non-wrapping authority epoch. Even when one provider service manages
several workspaces, it yields a distinct `Universe` handle for each; `ground`
rejects a workspace outside the handle's exact universe. The provider owns the
protected approval, replay, revocation, lease, monotonic-clock, and audit state.
`ApprovedGrant` and `NarrowCapability` are opaque provider handles; ordinary
code cannot construct either representation or exercise a lease without the
matching provider operation.

`GroundedScopeRevision` commits to the provider/resource-universe identity,
authenticated workspace revision, normalized policy graph, and grounding
algorithm version; it is not merely the ungrounded policy revision.

An authenticated deployment entry point receives an existential
`CapabilityProvider<Universe>` whose `Universe` witness is fresh for that
provider/resource universe. `ground` requires that provider and returns only
`CapabilityScope<Universe>`. Consequently composition, authorization, ticket
issuance, and revocation all require the same witness at compile time.

`AgentPolicy` is a pure partial constraint/template. Combining two policies
conjoins their constraints but creates no authority. Asking an ungrounded
policy to decide returns fail-closed denial. `ground` binds it to an
authenticated canonical resource universe and yields a
`CapabilityScope<Universe>`. Only grounded scopes support lawful meet, join,
and difference. `authorize`
re-evaluates the request against the current grounded scope, manifest,
authority epoch, and authenticated approval. It emits a serializable
`GrantDescriptor` for explanation/audit plus an opaque, non-serializable,
affine `ApprovedGrant`. The descriptor is never authority and cannot be passed
to `issue`.

The approved ticket is bound to the descriptor digest, provider audience,
grounded-scope revision, frozen manifest, authority epoch, decision nonce, and
approval record. `issue` consumes it exactly once and atomically rejects an
expired, replayed, revoked, wrong-audience, or stale-epoch ticket before
returning a narrow capability. Provider state therefore remains authoritative
even if a serialized descriptor is copied.

The descriptor alone is not proof that authorization occurred. An authentic
audit record pairs it with the provider's signed event or protected append-only
log entry. The provider chooses and caps `ticket_ttl` under its own policy; it
never trusts a caller-supplied TTL.

Ticket and lease durations are portable decision data, not absolute clock
readings. The provider converts `ticket_ttl` to a local monotonic deadline when
it seals the ticket and converts a lease duration when it issues the
capability. `Duration` has a canonical bounded seconds/nanoseconds encoding;
`PositiveDuration` rejects zero and `PositiveInt` is a nonzero `UInt64`.
Provider maxima are checked before authorization: an excessive duration/use
count is rejected or returned as an explicitly revised plan, never silently
clamped, rounded, or wrapped.

Lease enforcement is precise:

- `UntilRevoked` is an explicit variant requiring provider policy and approval;
  indefinite authority is never inferred from an absent field.
- `For` blocks admission of a new operation at the monotonic deadline. The
  supervisor requests cancellation of admitted work at that deadline, but an
  irreversible or non-cancellable external operation may still finish.
- `Uses` reserves one use as part of admission. Pre-admission
  validation/denial consumes nothing; an admitted operation consumes its
  reservation even if it later fails or is cancelled. Uses are never refunded.
- `ForOrUses` expires at the first threshold reached.
- every operation admission is one linearizable provider transaction that
  atomically checks the deadline, revocation state, and bound authority epoch,
  scope revision, manifest, principal, operation, and canonical resource, then
  reserves a use where applicable. Its successful state transition is the
  admission linearization point.

Revocation, epoch advancement, and scope/manifest invalidation serialize in the
same provider state machine. If such an update linearizes before an admission,
that admission must reject; if admission linearizes first, work is already
admitted and receives the applicable cancellation/revocation signal. Completion
of `revoke` means its linearization point has passed, so no later admission can
use that lease.

The reference provider advances its epoch and invalidates all outstanding
tickets and leases on restart; it never reconstructs a fresh use counter from
a copied descriptor. An implementation may resume state only from an
authenticated crash-consistent journal with a trustworthy monotonic-time
continuity argument. Epochs never wrap; exhaustion rotates the provider
identity. Dropping `ApprovedGrant` or `NarrowCapability` destroys only the
local affine handle and performs no hidden I/O. Explicit `revoke` changes
provider state; expiry and epoch checks remain the fail-closed backstop.

The author-facing `agent { ... }` constructor returns `AgentPolicy`; “agent” is
the README/UI name, not a synonym for an already grounded capability set.

```sovera
let Builder = agent {
  read: glob`src/**/*.{ts,tsx}` | glob`test/**` | path`package.json`,
  write: glob`src/**/*.{ts,tsx}`,
  create: glob`test/**/*.test.ts`,
  exec: command`bun test` | command`bun run build`,
}

let SvaConstraint = workspace_constraint { root: home_relative`sva` }
let SvaBuilderPolicy = with_workspace_constraint(Builder, SvaConstraint)
```

The literals are parsed policy values. `with_workspace_constraint` is a named
cross-sort adapter; `WorkspaceConstraint` is not implicitly intersected with
`AgentPolicy`. The authoring module remains pure. The symbolic home-relative
path is resolved only by deployment grounding; it is not silently expanded by
the compiler. The broker grounds the combined template against an authenticated
workspace, evaluates requests, and issues real OS capabilities only after
validation, explanation, and authorization.

### 16.3 Writ

A Desk is a revision-aware predicate/query over writings, not a capability:

```sovera
opaque type WritingId = Digest

schema WritingSnapshot = {
  id: WritingId,
  revision: RevisionId,
  canonical_path: CanonicalPath,
  git_object: Option<GitObjectId>,
  metadata: WritingMetadata,
}

type Desk = Query<WritingSnapshot>

schema DeskSnapshot = {
  query_digest: Digest,
  ledger_revision: RevisionId,
  resources: SortedUniqueSet<CanonicalResourceId>,
}

fn scope_to<Universe>(
  selection: DeskSnapshot,
  grounded_scope: borrow CapabilityScope<Universe>,
) -> Result<CapabilityScope<Universe>, ScopeError>
```

Desk operations are pure query algebra. Applying a Desk to a Git or filesystem
snapshot requires read effects and returns a `DeskSnapshot` whose exact ledger
revision and canonical resource identities are frozen. `scope_to(selection,
grounded_scope)` is an explicit adapter over that materialized snapshot, not a
dynamic Desk definition. The provider revalidates each selected resource
identity and revision when it authorizes a ticket; stale selection fails
closed and must be rematerialized. This prevents a Desk query from changing
between policy evaluation and capability issuance.

The Writ service maintains one local Git-backed library ledger while exposing
ordinary Git-compatible worktree behavior. Remote configuration and push are
denied by default policy and require an explicit capability/opt-in; merely
reading an untrusted repository never runs its hooks, filters, or commands.
Folder desks and date desks are generated views over canonical writing and
revision facts. Natural-language dates compile in an unprivileged component
against an explicit wall-clock/time-zone snapshot, so the resulting query is
frozen and reproducible.

Tracking policy is an ordered decision with explicit `never`, `ask`, ordinary,
and `always` cases; dangerous overrides such as secret tracking remain named
and auditable. The exact precedence is versioned IR, not CLI branch order.
Normal Git commands operate through the same library only after hooks,
attributes, filters, remotes, and repository identity have been evaluated
under the current capabilities.

### 16.4 Renown

Renown has separate sorts for text sequences and tag occurrences:

```sovera
opaque type DocumentId = Digest
opaque type SequenceId = Digest
opaque type TagOccurrenceId = Digest

schema VirtualRootKind =
  | Corpus
  | Document(document: DocumentId)

schema Sequence =
  | Source(
      id: SequenceId,
      document: DocumentId,
      parent: SequenceId,
      source: AnyByteSpan,
      semantic_text: Text,
      written: Vector<TagOccurrenceId>,
    )
  | VirtualRoot(
      id: SequenceId,
      kind: VirtualRootKind,
      parent: Option<SequenceId>,
    )

schema TagOccurrence = {
  id: TagOccurrenceId,
  target: TagTarget,
  name: TagName,
  modifier: Option<Modifier>,
  meta: Vector<TagOccurrenceId>,
  source: AnyByteSpan,
}

schema TagTarget =
  | Text(sequence: SequenceId)
  | Tag(occurrence: TagOccurrenceId)
```

Private graph constructors establish unique target, acyclicity, direct-edge,
sort-separation, document, and source-revision invariants before yielding a
`RenownGraph`. Every source sequence has one virtual document-root ancestor;
document roots have the one corpus root as parent. Virtual roots have no source
span, cannot be tag targets, never receive inheritance, and never appear in
compile or query results.

### 16.5 Memore

A Doctrine is a pair of distinct things:

```sovera
schema Doctrine = {
  safety: Vector<SafetyMonitor>,
  assertions: Vector<TraceAssertion>,
  guide: Option<GuideText>,
}
```

`SafetyMonitor` is a portable prefix-decidable state machine: it can reject the
next event before a forbidden prefix occurs and is the only doctrine form
marketed as hard online enforcement. `TraceAssertion` is a pure predicate over
a completed/bounded trace; it supports post-hoc checks and cannot enforce a
liveness claim such as “eventually X” before the run ends. `guide` is content
delivered to a human or model and has no deterministic enforcement meaning by
itself. Composition takes the product/conjunction of safety monitors, conjoins
assertions, and combines guide content under a declared ordering/conflict
policy.

A doctrine can constrain an `AgentPolicy` through a named adapter because both
constrain a run; it is not literally a file capability.

Exporting a doctrine under a command name creates a **shim plan**, not an
ambient module side effect. Installation binds that plan to a shell/service
context, applies safety monitors before command execution, and supplies guide
text through the command's native integration where possible (for example, a
Git commit template). The agent runner injects the same guide into the
authenticated run context. PATH shims alone are convenience, not a complete
enforcement boundary; a hard ban relies on Harkness's process broker or an OS
control that the governed principal cannot bypass.

### 16.6 Sprint

A Sprint is a versioned process definition/state machine:

```sovera
schema Sprint = {
  spine: ExecutableStep,
  tissue: EvaluationCriterion,
  next: Option<DefinitionRef<Sprint>>,
  retry: RetryPolicy,
  budget: ResourceBudget,
}
```

Sequencing is an ordered process operation. It is not set intersection.
Execution freezes all referenced revisions and required effects into a run
manifest, obtains capabilities, then enters a supervised task group.
`ExecutableStep` may name a Sovera component/native function or a brokered
external TypeScript, Python, shell, or other command for README compatibility;
polyglot task payloads do not create a second Soverain semantic evaluator.

### 16.7 Process

The README's canonical process becomes a typed record of references:

```sovera
schema Process = {
  goal: Vector<DefinitionRef<Doctrine>>,
  substrate: Vector<DefinitionRef<Desk>>,
  criteria: Vector<DefinitionRef<TagDeclaration>>,
  method: Vector<DefinitionRef<Sprint>>,
  scope: Vector<DefinitionRef<AgentPolicy>>,
}
```

A builder can infer identifiers from local definitions:

```sovera
export let SvaProcess = process {
  goal: [tdd],
  substrate: [RedTests],
  criteria: [evaluated_confidence],
  method: [scraper],
  scope: [Builder],
}
```

`process` validates cross-references and computes required effects, but does
not execute anything. `plan` and `apply` are separate effectful operations.

### 16.8 Install and deployment

The reference product ships:

- a native library/CLI and generated npm/TypeScript compatibility package;
- Linux-first privileged daemons and service definitions for the README's
  24/7 enforcement mode; and
- unprivileged `init`, libraries, components, and local applications on Linux,
  macOS, and Windows.

Install resolves symbolic home-relative paths at deployment time and records
their canonical resource identities. The install state (for example,
`~/.soverain`) and personal definition source (`sva`) must be outside the
read/write authority of any principal they govern; otherwise fail-closed
enforcement is not claimed. All personal data and indexes remain local unless
an explicit network/remote capability and policy authorizes transfer.

## 17. Implementing Renown v0.9

### 17.1 Pipeline

The normative pipeline is:

```text
source bytes + host/profile version + limits
  -> total host partition
  -> source-mapped semantic prose stream
  -> deterministic Renown pushdown parser
  -> direct occurrence graph
  -> declaration validation
  -> canonical compiled host output
  -> transactional index batch
  -> snapshot queries
```

Every arrow returns a typed result. No parser stage starts a process, mutates a
live index, or widens a capability.

### 17.2 Host profile contract

Each profile package MUST ship:

- accepted extensions/shebangs;
- parser or lexer machine/version;
- region classification rules;
- render contract;
- complexity bound;
- unsupported/divergent syntax set;
- golden partition/reassembly fixtures;
- fuzz target; and
- conservative-failure argument.

The standard profile interface returns only validated `TotalPartition` values.
The initial conformance set includes Markdown/`.rn`, plain text, TypeScript/
JavaScript including JSX/TSX, and Python comments/docstrings, with the extension
and compound-`.rn` dispatch specified by v0.9. Source-language compilation
preserves physical line count/order; Markdown uses its separately stated
rendered-prose contract. Profile fixtures cover strip/escape behavior,
word-initial tag recognition, exempt content, opaque byte identity, whitespace
repair, and conservative treatment of directives, pragmas, doctests, malformed
host syntax, and unsupported new syntax.

### 17.3 Core parser

The core parser uses one explicit stack:

```sovera
private type Frame<Snapshot> =
  | TextSequence(
      open: SourceSpan<Snapshot, ByteSpace>,
      content: TextBuilder,
      tags: Vector<TagRef>,
    )
  | MetaTree(target: TagRef, children: Vector<TagRef>)
```

`Frame` is a private ordinary ADT tied to the current source-snapshot and parse
arena; `TextBuilder` and `TagRef` are never schema-decoded or canonically
serialized. The parser is iterative and budgeted by input bytes, nesting depth,
occurrences, diagnostics, and output size. It uses bounded lookahead and no
semantic backtracking. Strictly committed malformed syntax returns a located
diagnostic; it does not repair the input into a different meaning.

### 17.4 Direct graph, derived views

The stored graph contains only direct source facts:

- text containment parent;
- tag occurrence target;
- ordered direct meta children;
- exact name/modifier;
- source identity/span; and
- profile/document/revision identity.

Inherited tag multisets, maximal-disjoint scope answers, reverse edges, and
aggregations are derived views or revision-keyed caches. A cache records all
dependency digests and never becomes a second mutable truth.

The graph enforces v0.9's semantic separation:

- only level-0 `(name, modifier)` pairs inherit upward through text
  containment;
- meta-tag trees remain attached to their exact occurrence and are reached by
  inspection only;
- duplicate occurrences, source order, contributing source sequence, and
  provenance are preserved;
- inheritance never crosses a virtual document root;
- atomic tag names are never decomposed by parsing, indexing, or exact query;
  and
- no reduction or pooling replaces direct occurrence facts.

### 17.5 Inheritance fold

```sovera
schema TagContribution = {
  pair: TagPair,
  occurrence: TagOccurrenceId,
  written_on: SequenceId,
}

fn full_tags(
  graph: borrow RenownGraph,
  sequence: SequenceId,
) -> Multiset<TagContribution> {
  graph.written(sequence).map(|occurrence| TagContribution {
      pair: graph.pair(occurrence),
      occurrence,
      written_on: sequence,
    })
    + graph.children(sequence).flat_map(|child| full_tags(graph, child))
}
```

The production implementation uses an iterative post-order fold or lazy DAG to
avoid stack overflow and repeated `O(p*d)` copying. Provenance remains linked
to occurrence IDs.

### 17.6 Query types

```sovera
schema Query =
  | Written(
      selector: Selector,
      corpus: CorpusSnapshotId,
      limit: ResultLimit,
    )
  | Scope(
      selector: Selector,
      corpus: CorpusSnapshotId,
      limit: ResultLimit,
    )
  | InspectOccurrence(
      occurrence: TagOccurrenceId,
      corpus: CorpusSnapshotId,
    )
  | ReverseInspect(
      selector: Selector,
      corpus: CorpusSnapshotId,
      limit: ResultLimit,
    )

schema QueryResult =
  | WrittenHit(
      document: DocumentId,
      sequence: SequenceId,
      occurrence: TagOccurrenceId,
      source: AnyByteSpan,
    )
  | ScopeHit(
      document: DocumentId,
      sequence: SequenceId,
      source: AnyByteSpan,
      contributions: Vector<TagContribution>,
    )
  | Inspection(
      occurrence: TagOccurrenceId,
      meta_tree: Vector<TagOccurrence>,
    )
```

Malformed documents have no query rows. Query APIs are streaming where sound,
carry explicit limits/cancellation, and report whether results were truncated.
Written returns every direct matching occurrence; Scope returns only canonical
maximal-disjoint sequences plus every `TagContribution`; InspectOccurrence
returns that occurrence's ordered meta-tree; ReverseInspect returns occurrences
whose written meta-tree contains the selector, without inheritance closure.

### 17.7 Index architecture

The default SQLite store contains authoritative forward facts and rebuildable
indexes:

- document/profile/revision records;
- source regions and maps;
- sequences and containment edges;
- tag occurrences and direct targets;
- canonical modifier values;
- exact postings;
- conservative interval candidate keys;
- registry declarations/revisions;
- dependency/cache digests; and
- migration/event metadata.

One actor owns writes. A file update parses outside the transaction, then
atomically confirms the expected revision and replaces derived rows. Readers
observe an old or new coherent snapshot, never a mixture.

SQLite is the default, not a semantic dependency. A `RenownStore` trait exposes
atomic revision replacement, coherent read snapshots, exact postings, interval
candidate search, migration, backup, and integrity verification. LMDB, DuckDB,
and PostgreSQL adapters are conforming only if they preserve canonical values,
snapshot/query answers, malformed-document exclusion, and revision conflict
behavior. Backend-specific indexes may change performance, never Renown
semantics; the slow reference evaluator differentially checks every adapter.

### 17.8 Complexity contracts

APIs state output-sensitive bounds:

- partition: profile-declared, usually `O(n)`;
- Renown core parse: `O(n)` time with bounded stack proportional to declared
  nesting;
- exact index build: `O(n)` expected;
- exact query: `O(1 + m)` expected after canonical key construction and hash,
  plus exact collision checking; unbounded key length is stated separately;
- interval candidate build: `O(k log k)`;
- interval query: `O(log k + c + m)` where `c` is false-positive candidates
  and `m` exact results; and
- scope materialization: bound stated against graph and result size.

The compiler cannot prove all library complexity claims. Benchmark and
property-test artifacts are part of the release gate.

### 17.9 Interpretation boundary

Renown core stores free opaque name atoms, exact modifier syntax/value,
containment, occurrence targets, order, and provenance. It does not store or
select embeddings, vector weights, semantic similarity, rules, truth values,
probability pooling, atom decomposition, or a universal arithmetic meaning.

Caller-supplied interpreters are pure folds or capability-scoped components
over a frozen graph/registry snapshot. Their model, version, weights,
assumptions, and cache dependencies are explicit. Derived vectors, pools, or
rule results live in separate versioned views and can always be discarded
without changing canonical parse, compile, inheritance, or query answers. The
language's vector and measurement libraries are available tools, not Renown
semantics.

### 17.10 CLI and conformance artifacts

The reference distribution implements `check`, `compile`, `query`, `ast`, and
`adopt`. Each command returns stable exit status plus the structured diagnostic
schema; Renown core, host-profile, registry/declaration, storage, and protocol
codes occupy versioned non-overlapping namespaces such as `RN0xx` and `RN1xx`.

Every conformance fixture couples source bytes, profile/version, total
partition, semantic prose stream, canonical graph, compiled output, queries,
and diagnostics. `ast` emits the canonical graph with explicit source maps;
`adopt` escapes accidental committed syntax only through an explicit reviewed
rewrite and never as implicit parser recovery.

## 18. Policy and extension safety

### 18.1 Definitions are inert

Constructing an `AgentPolicy`, Desk, `TagDeclaration`, Doctrine, Sprint, or
Process is pure. A definition may describe requested effects, but it cannot
exercise them.

The action flow is:

```text
definition
  -> check
  -> normalize
  -> resolve and freeze revisions
  -> explain
  -> plan effects
  -> authenticate/approve
  -> issue narrow capabilities
  -> apply through broker
  -> record result
```

### 18.2 Inline Renown authority

A Renown tag may:

- describe a principal, operation, or intended policy;
- select work into a Desk;
- attach provenance/evidence;
- request a grant for review; or
- narrow an externally issued capability when an authenticated policy says so.

It MUST NOT widen authority merely because it exists in content governed by
that authority. Widening requires an authenticated definition source,
revision, conflict rule, and approval/issuer.

### 18.3 Plugins

Default plugins are components. A plugin manifest declares:

- input/output schemas;
- requested capabilities/effects;
- determinism expectations;
- resource budgets;
- state/migration schema;
- compiler/runtime compatibility; and
- signature/provenance.

Native plugins are a higher trust tier, loaded out of the privileged broker by
default. There is no stable “load arbitrary Sovera dynamic library” ABI whose
internal layout bypasses schemas.

### 18.4 User configuration

Personal `sva` modules compile as pure components. They may import definition
schemas and construct canonical IR. If a user wants a dynamic predicate, it is
either:

- a quoted portable pure expression;
- a component callback with declared effects and a budget; or
- a native extension reviewed under higher trust.

The system never silently serializes a closure or executes personal module
initializers as root.

## 19. Toolchain

### 19.1 Compiler

The reference compiler SHOULD provide:

- fast incremental parsing and semantic checking;
- native AOT and Wasm component backends;
- a stable compiler-as-library source API;
- deterministic builds;
- machine-readable diagnostics;
- schema/IR inspection;
- unsafe/effect reports;
- generated bindings and source maps;
- test, property, fuzz, benchmark, and documentation modes; and
- edition migration tools.

The compiler implementation may initially be bootstrapped in Rust, but the
Soverain/Renown product implementation targeted by this document is written in
Sovera. Self-hosting is a maturity milestone, not a semantic requirement.

### 19.2 Language server

The LSP understands:

- structural and nominal types;
- schema values and refinements;
- inferred effects and missing capabilities;
- source coordinate conversions;
- generated Renown registry names;
- definition revisions and cross-sort adapters;
- quoted portable expressions;
- macro expansion with provenance; and
- safe rename across generated/imported surfaces.

Hover on an effectful call shows its authority requirement. Hover on a schema
shows both static shape and runtime acceptance rules.

### 19.3 Formatter

Formatting is deterministic and edition-aware. It MUST preserve literal/source
regions whose spelling is semantic. Formatting Renown-bearing host text is a
profile operation with round-trip fixtures, not a generic string rewriter.

### 19.4 Testing

Tests are ordinary typed functions with declared effects. The toolchain has
first-class:

- table/golden tests;
- property generators and shrinkers derived from schemas;
- state-machine tests;
- coverage over match variants/effect paths;
- fuzz targets with resource budgets;
- deterministic schedulers for concurrency tests;
- snapshot/transaction crash injection; and
- differential component/native execution tests.

### 19.5 Proof integration

Sovera does not require dependent proof for normal programs. It MAY export a
pure core or algebra laws to Lean or another proof assistant and import checked
proof certificates tied to schema/compiler digests.

Proof-backed claims are labeled separately from tested claims and from
unverified law annotations.

## 20. Required language guarantees

A conforming safe implementation MUST establish:

1. **Type soundness:** a well-typed safe program does not apply an operation to
   an incompatible runtime value.
2. **Memory safety:** safe code cannot access freed, uninitialized, aliased-
   mutable, or out-of-bounds memory.
3. **Data-race freedom:** safe shared-memory concurrency has no data races.
4. **Affine integrity:** resource/capability values are not duplicated and are
   dropped or transferred according to their type.
5. **Effect containment:** safe evaluation performs no externally observable
   effect outside its inferred row and possessed capabilities. Audited unsafe/
   foreign implementations are part of the trusted base, but their safe
   wrappers still declare every observable effect.
6. **Schema correspondence:** the generated validator and canonical codec
   correspond to the schema's static accepted type.
7. **Exhaustiveness:** closed-union matches cover every variant.
8. **Explicit absence:** no implicit null/undefined inhabits an ordinary type.
9. **Coordinate separation:** offsets/spans from different file revisions or
   coordinate systems do not mix without checked conversion.
10. **Exact-value integrity:** exact decimal/rational operations do not silently
    round through binary floats.
11. **Deterministic resource cleanup:** affine language-level destructors run
    on ordinary return, typed error propagation, and cooperative cancellation
    within stated foreign/abort limitations. Fallible or async external cleanup
    succeeds only through the explicit `must_close` protocol and remains
    subject to its cleanup deadline.
12. **Hermetic import:** importing a module performs no runtime effect.
13. **Component parity:** native and component profiles agree on pure language
    semantics and canonical encoding.
14. **Release-mode consistency:** optimization does not remove safety checks in
    a way that changes erroneous arithmetic/memory behavior into silent values.

These guarantees require a formal core semantics and validation suite before
the language can claim production readiness.

## 21. Explicit non-guarantees

Even a conforming implementation does not guarantee:

- termination of arbitrary ordinary functions;
- absence of deadlock, starvation, livelock, or retained-memory growth;
- bounded CPU, memory, disk, or output without a runtime budget;
- correctness of `unsafe`, FFI, the compiler, runtime, OS, or hardware;
- correctness of a policy's human intent;
- truth, calibration, or independence of Renown evidence;
- authentication unless an identity provider participates;
- complete confidentiality or noninterference;
- freedom from path TOCTOU on platforms lacking suitable primitives;
- behavioral preservation of host comments/docstrings/tool directives unless a
  host profile proves and tests that stronger contract;
- semantic compatibility of an authored schema migration;
- performance solely from compiling native code; or
- safety of an external command granted authority by policy.

The documentation and diagnostic language MUST preserve these boundaries. It
must not market “written in Sovera” as “secure by construction.”

## 22. Reference architecture for the product

```text
                         authoring

       .sv modules       .rn/.md/source         generated TS API
           |                   |                      |
           v                   v                      v
   pure config component   host profiles       schema-checked client
           |                   |                      |
           +-------------------+----------------------+
                               |
                               v
             canonical versioned Soverain Definition IR
                               |
                 check -> normalize -> explain
                               |
                               v
                  frozen manifest and effect plan
                               |
                     authenticate / approve
                               |
                               v
          narrow native capabilities issued to supervisors
                               |
          +--------------------+---------------------+
          |                    |                     |
          v                    v                     v
    Harkness broker       Writ/Renown store      Sprint supervisors
          |                    |                     |
          +--------------------+---------------------+
                               |
                               v
                revisioned events and explanations
```

The privileged brokers do not load author packages. They accept only bounded,
schema-checked protocol messages and frozen manifests.

## 23. Acceptance plan

Sovera should not be selected for implementation based on this document alone.
It earns the claim by passing staged acceptance gates.

### Stage 0 — Formal coherence

- define the core type/effect/resource calculus;
- prove or mechanize progress/preservation for the safe core;
- specify canonical schema encoding;
- specify native/component semantic equivalence for pure code; and
- resolve effect polymorphism, destructor effects, and cancellation semantics.

### Stage 1 — Compiler and authoring experiment

- incremental compiler and LSP for schemas, unions, records, refinements, and
  effects;
- config-profile component compilation;
- generated TypeScript bindings;
- measured edit-to-diagnostic latency; and
- usability comparison against the README's TypeScript/ArkType examples.

### Stage 2 — Renown vertical slice

- bytes/text/coordinate standard library;
- Markdown/`.rn`, plain-text, TypeScript/JavaScript/JSX/TSX, and Python
  comment/docstring host profiles;
- deterministic core parser;
- exact modifiers;
- canonical graph and diagnostics;
- SQLite exact/overlap queries; and
- golden, property, differential, and fuzz suites.

### Stage 3 — Empirical resource and concurrency validation

- watchers, bounded worker groups, one database writer, snapshots;
- cancellation and crash recovery;
- affine file/transaction/process resources;
- native/component differential tests; and
- memory/latency benchmarks against Rust and TypeScript prototypes.

### Stage 4 — Harkness boundary

- a Linux capability provider for the README's privileged daemon promise;
- explicitly weaker or future platform adapters on macOS and Windows, without
  claiming Linux-equivalent enforcement unless separately demonstrated;
- authenticated IPC;
- fail-closed path and revision identity;
- effect-plan explanation;
- adversarial symlink/path/process tests; and
- a narrowly stated platform threat model.

### Stage 5 — Full Soverain composition

- Writ/Git snapshot model;
- Memore trace constraints and guide separation;
- Sprint state machines and supervision;
- explicit cross-sort adapters;
- Definition IR evolution/migrations; and
- npm/component/native release pipeline.

Failure at a stage should revise the language or choose the practical Rust-core
plus TypeScript-facade architecture. Building a language is not justified if it
merely relocates complexity into a young compiler.

## 24. Open design questions

The draft intentionally leaves these unresolved:

1. **Immutable storage implementation.** Reference counting, persistent values,
   move elision, and region inference need a concrete cost model without making
   pointer identity observable.
2. **Destructor effects.** The effect system must specify what cleanup may do
   during error propagation/cancellation and how cleanup failure is reported.
3. **Refinement decidability.** The exact terminating schema sublanguage and
   regular-expression complexity model need formal limits.
4. **Row polymorphism.** Open structural record inference must remain
   predictable and avoid TypeScript-style pathological compile times.
5. **Effect inference UX.** Capability errors must be understandable without
   hiding authority behind inference.
6. **Trait coherence.** Algebra instances and extension methods need rules that
   prevent ambiguous or dependency-dependent meaning.
7. **Canonical decimal encoding.** Mathematical equality, source spelling,
   negative zero, scale, and database ordering need one portable format.
8. **Component ABI.** Versioning, streaming, cancellation, borrowed data, and
   large zero-copy values need a stable design.
9. **Async runtime.** The scheduling contract should allow multiple runtimes
   without changing cancellation, ordering, or resource semantics.
10. **Real-time profile.** Native predictability may eventually need a no-RC,
    no-unbounded-allocation subset; it is not required for the current product.
11. **Proof boundary.** Decide which Renown algebra and capability properties
    merit machine-checked proof versus property tests.
12. **Host parser governance.** Determine when to embed, wrap, or independently
    implement TypeScript, Markdown, Python, and future host parsers.
13. **Schema migration authority.** Define who may install migrations for
    personal and shared stores and how rollback/replay is audited.
14. **Information classifications.** Decide whether the opaque `Secret<T>`
    wrapper is sufficient or should grow into a tractable information-flow
    model, without making unsupported noninterference claims.
15. **Package effect unification.** Ensure transitive dependencies cannot widen
    an executable's authority through feature or manifest resolution.
16. **Build bootstrap.** Select the initial implementation language/backend and
    define the reproducible trust path to self-hosting.

## 25. Final specification judgment

Sovera is a candidate for the best hypothetical single language for this
project because it places the project's boundaries in the language. It earns
“best” only if it passes the acceptance gates rather than merely accumulating
desirable features:

| Project seam | Sovera mechanism |
|---|---|
| static type versus runtime validator | one reified `schema` declaration |
| flexible records versus protected identity | structural records plus opaque nominal sorts |
| friendly config versus privileged execution | pure component authoring plus affine native capabilities |
| arbitrary callback versus portable definition | ordinary closure versus typed quoted expression |
| parser bytes versus editor offsets | nominal coordinate spaces and checked source maps |
| decimal meaning versus machine float | exact Decimal/Rational and explicit approximate projection |
| related primitives versus false isomorphism | lawful same-sort algebra plus named cross-sort adapters |
| async convenience versus daemon control | structured tasks, supervisors, deadlines, bounded channels |
| memory ease versus resource lifetime | ergonomic immutable values plus affine resources/unique hot paths |
| plugin flexibility versus ambient authority | capability-scoped components with schema ABI |
| human guidance versus deterministic policy | guides, online `SafetyMonitor`s, and post-run `TraceAssertion`s |
| definition versus action | pure build, frozen plan, approval, issued capability, brokered apply |

The language is intentionally less permissive than TypeScript and less
ownership-visible than Rust for ordinary immutable authoring. It gives up
ambient dynamism, unchecked casts, arbitrary shared mutation, and transparent
serialization of code. In return, the same source language can plausibly serve
as a pleasant definition language, a lossless compiler language, a concurrent
indexer language, and a narrow privileged systems language.

Until such a language exists and passes the acceptance plan, the implementable
answer remains the one from the comparison: one canonical Rust kernel, one
versioned Definition IR, and a thin TypeScript authoring facade.
