# Rust versus TypeScript for Soverain and Renown

**Status:** design analysis, not a normative amendment to Soverain or Renown.

**Date:** 2026-07-19.

**Question:** if one implementation language must carry the system described by
the root [`README.md`](../../README.md) and the Renown design, should it be Rust
or TypeScript? What properties would a language need to do materially better
than either?

**Companion:** [`ideal-language.md`](ideal-language.md) specifies a hypothetical
language designed around the answer.

## Executive answer

If one **existing** language must own a revised product's normative semantic
kernel and privileged runtime, choose **Rust**.

If “implement the README” instead means literal source compatibility with its
promise that all user work is TypeScript, no existing one-language answer is
fully conforming. Rust-only breaks that promise. TypeScript-only preserves the
surface but replaces the README's Rust utilities and may need native helpers
for the strongest enforcement path. The compatible current architecture is
therefore intentionally two-surface: Rust implementation plus TypeScript
authoring facade.

The decisive workloads are not the API examples. They are the byte-faithful
Renown compiler, persistent indexes, file and Git watchers, long-lived local
services, process supervision, and the privileged Harkness enforcement path.
Rust gives those components a sound native type system, deterministic resource
release, safe shared-memory concurrency, and a smaller semantic gap between
the program being reviewed and the executable enforcing policy.

TypeScript is nevertheless the better **authoring language** for the product
surface currently promised by the README. Structural types, excellent
inference, object literals, mapped and conditional types, editor tooling, npm,
and ArkType-style reified validators make configuration and composition much
more approachable. Replacing that surface with ordinary Rust would make the
system harder to extend and would turn small personal configuration changes
into Cargo builds.

The strongest implementable architecture with today's languages is therefore:

```text
TypeScript authoring and editor API
              |
              | compiles declarative definitions
              v
versioned, language-neutral intermediate representation (Definition IR)
              |
              | is parsed and validated again
              v
Rust semantic kernel, CLI, indexes, brokers, and daemons
```

That is not a 50/50 implementation. Rust owns every normative operation;
TypeScript is a front end. It must not carry a second implementation of Renown
parsing, inherited scope, policy precedence, definition algebra, or process
transitions. Arbitrary TypeScript callbacks cannot be serialized as policy and
must never be imported into a privileged daemon.

If “one implementation language” is an absolute constraint and the TypeScript
source promise may be revised, Rust wins 4.28 to 3.98 under the explicit
weighting in this document. Those numbers are a decision model, not
measurements. If the task is only a Renown MVP or an unprivileged authoring
library, TypeScript can be the rational first choice. Rust's lead becomes
decisive only when the README's daemon, enforcement, and continuous-indexing
promises are in scope.

No current language provides both halves without a material compromise. The
hypothetical **Sovera** language in the companion specification combines a
sound native core with TypeScript-like reified schemas and authoring ergonomics,
then adds capabilities, effects, exact numeric domains, and source-coordinate
types because Soverain and Renown specifically need them.

## 1. Scope, assumptions, and evidence

### 1.1 What `@renown` means here

There is no file, directory, package, or symbol literally named `@renown` in
this checkout. This analysis interprets it as the **Renown subsystem and its
available specification corpus**.

The target used here is:

1. the product intent in the root [`README.md`](../../README.md);
2. the consolidated semantics in [`renown-spec-0.9.md`](../../renown-spec-0.9.md);
3. the representation sketch in [`renown-types.rn`](../../renown-types.rn),
   only where it does not conflict with v0.9; and
4. the threat and architecture findings in the existing exploratory analyses,
   especially [`Rust-first Soverain`](../codex-analysis/rust-port/README.md) and
   [`Renown for code`](../codex-analysis/renown-for-code/README.md).

This is an assumption, not a claim about repository authority. It should be
changed if `@renown` refers to material outside this checkout.

In this document, a Harkness `CapabilityScope` is an authority set; a Renown
**scope query** is an inherited-content query. They are unrelated despite the
word collision. Inter-process communication (IPC), language server protocol
(LSP), application binary interface (ABI), WebAssembly (Wasm), resident set
size (RSS), and resource acquisition is initialization (RAII) use their usual
systems meanings.

### 1.2 The repository does not yet contain an implementation

The checkout contains product prose, specifications, proposals, and data-type
sketches. It has no `package.json`, `Cargo.toml`, `src` tree, executable test
suite, corpus benchmark, or deployed daemon. Consequently:

- this is a greenfield architecture decision, not a port analysis;
- no performance claim below is an observed property of Soverain;
- no delivery estimate can be inferred from a current codebase;
- API examples are evidence of desired ergonomics, not necessarily valid or
  frozen syntax; and
- every score is an explicit engineering judgment that must later be replaced
  or corrected by conformance tests and measurements.

### 1.3 The target specification is internally versioned

The repository does not yet identify one frozen Renown contract:

- `renown-spec-0.7.md` is the latest tracked core specification;
- `renown-spec-0.8.md` identifies itself as a non-normative proposal;
- `renown-spec-0.9.md` is a non-normative working draft, as observed on the
  analysis date, that consolidates later work;
- `renown-types.rn` calls itself a companion to v0.8; and
- the root README combines vocabulary from several stages of the design.

The drift is not merely editorial. For example, v0.9 admits underscores and
separator-delimited digit segments in names, while the older type sketch
accepts only lowercase hyphen-separated names. v0.9 also leaves canonical
decimal storage open, while the type sketch uses the host `number` type.

This comparison resolves semantic conflicts in favor of draft v0.9 because it
is the most consolidated available design. An implementation project must make
that source hierarchy explicit before either language is selected. A language
cannot repair an ambiguous contract.

### 1.4 Evidence classes

The analysis distinguishes three kinds of evidence:

- **Repository fact:** a requirement or constraint stated in the reviewed
  files.
- **Language fact:** behavior documented by the Rust, TypeScript, Node.js, or
  ArkType projects.
- **Engineering inference:** a likely consequence for this product. These are
  hypotheses until measured.

The weighted score combines all three. It is transparent so that a reader can
replace a weight or score and recompute the result.

### 1.5 Candidate profiles

The scores compare **stable Rust in safe-code-first style** against
**strict TypeScript on a supported Node.js release** as of the analysis date.
The Rust profile assumes the 2024 edition, a production async-runtime library,
and audited libraries for exact decimals, host parsing, Git, and SQLite. The
TypeScript profile assumes ESM, `strict`, `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`, [ArkType 2.2](https://arktype.io/docs/blog/2.2)
runtime schemas, Node worker
threads, and explicit resource management where APIs support it.

The root README's `bun test` examples are treated as allowed subprocess
commands, not as a commitment to Bun as Soverain's runtime. Bun and Deno can
change startup, permissions, FFI, SQLite, and worker tradeoffs; they are not
scored here. A prototype must pin exact compiler, runtime, ArkType, async,
database, and parser versions before its measurements are reproducible.

### 1.6 Intentional departures and relationship to prior work

This analysis cannot honestly implement every sentence in the current README
at once because several product sketches imply incompatible semantics. It
makes three departures explicit:

1. **Many sorts, compatible surface.** The README says Sprints are doctrines,
   tags, desks, and agents and emphasizes adapter-free `.and()` composition.
   This document preserves concise surface composition only when it lowers to
   a lawful operation. It rejects literal cross-sort identity unless one common
   carrier and its laws are specified. A compatibility facade may keep
   `Builder.and(tdd)`, but the canonical IR records whether that means policy
   conjunction, scope restriction, query composition, or process sequencing.
2. **Authenticated permission sources.** The README presents `^rw(builder)` in
   a document as a grant. This design accepts that behavior only when an
   authenticated external policy designates that document/revision as an
   authorized grant source and bounds what it may grant. In ordinary content,
   the same annotation is descriptive, a request, or a narrowing constraint.
   This is deliberate security hardening, not Renown v0.9 core semantics.
3. **Authoring compatibility has modes.** A strict one-language successor
   cannot also preserve the statement that all work is TypeScript. The
   practical Rust architecture retains a TypeScript facade. The hypothetical
   Sovera design can either replace TypeScript authoring with `.sv` or ship a
   generated/unprivileged TypeScript-to-IR compatibility front end; the latter
   has one normative evaluator but not one accepted source syntax.

The existing [`Rust-first Soverain`](../codex-analysis/rust-port/README.md)
analysis proposes **Renowkned** `.rnd` as the primary controlled-natural-
language authoring form. This comparison neither adopts nor rejects that
separate DSL. `.rnd` can be another pure front end to the same Definition IR,
but it is not an existing implementation language and therefore is not scored
as Rust or TypeScript. The present weights give more attention to the README's
current TypeScript authoring promise; the rust-port analysis gives more weight
to a future `.rnd` surface. That difference explains the different emphasis.

## 2. What the implementation language must carry

This is not merely a parser-language choice. The README describes one stack in
three deployment forms: libraries, independent background services, and one
composed application. It is local-first, Linux-privileged where enforcement is
enabled, and cross-platform for ordinary use.

### 2.1 Shared semantic kernel

The five primitives expose related composition syntax but different semantic
objects:

| Primitive | Core object | Hard implementation work |
|---|---|---|
| Harkness | capability policy over principals, actions, resources, and context | path identity, fail-closed decisions, process and filesystem mediation, explanation |
| Writ | versioned set of writings and derived desks | Git integration, change tracking, indexing, revision identity, transactions |
| Renown | host-parametric annotated prose and occurrence graphs | lossless partitioning, deterministic parsing, canonical values, queries, source maps |
| Memore | doctrine constraints plus human/agent guidance | command interception, trace constraints, policy composition, safe prompt boundary |
| Sprint | ordered, supervised process structure | subprocesses, state transitions, cancellation, retry, resource budgets |

The README often describes these as isomorphic and demonstrates `.and()`,
`.or()`, `.exclude()`, `.merge()`, and `.narrow()`. The useful requirement is
not that all five become one undifferentiated type. They inhabit different
universes:

- intersection of two capability scopes is a same-sort meet;
- intersection of two desks is a same-sort set operation;
- restricting a scope to a frozen, materialized desk snapshot is a named
  cross-sort operation;
- sequencing two sprints is process composition, not set intersection; and
- a Renown occurrence is not a capability merely because it names one.

The implementation language should make lawful shared protocols easy while
making accidental cross-sort equivalence difficult.

Harkness needs one further distinction. An unscoped `Builder` is a **policy
template**, not an extensionally empty capability set: ordinary set
intersection cannot turn empty authority into live authority. Combining the
template with workspace constraints remains inert; a named authenticated
`ground` operation binds it to a canonical resource universe. Only grounded
scopes participate in capability-set meet/join/difference and real decisions.

### 2.2 Static types that are also runtime validators

User definitions are intended to be normal importable modules. The README
depends heavily on ArkType because a definition can participate in editor-time
inference and validate untrusted runtime data.

The required feature set includes:

- records, immutable tuples, tagged unions, and recursive trees;
- unions, intersections, exclusions, and subtyping checks;
- opaque/branded identities that cannot be interchanged accidentally;
- user-defined refinements and safe narrowing;
- reusable definitions that remain first-class values;
- code-generated, typechecked modules such as `writ/desks` and `renown/tags`;
- canonical serialization and schema evolution; and
- validation again at every trust boundary.

This static/runtime correspondence is TypeScript's strongest project-specific
advantage, but it comes from pairing TypeScript with ArkType. TypeScript alone
erases its types. Rust can derive validators and serializers, but its ordinary
types are not first-class schema objects either. The ideal language should make
the correspondence intrinsic.

### 2.3 Renown front end

Draft v0.9 raises the parser requirement above “scan Markdown for delimiters.”
A host profile must:

1. classify every input byte exactly once as prose, exempt, or opaque;
2. make the partition deterministic and non-overlapping;
3. preserve source identity and byte-level reassembly promises;
4. run before the Renown core parser;
5. conservatively reject or exempt uncertain host constructs; and
6. publish its divergence from the actual host language.

Normative profiles cover Markdown, plain text, TypeScript/JavaScript, and
Python. TS/JS classification includes difficult lexical distinctions such as
templates, regular expressions versus division, JSX/TSX, comments, and host
directives. Python docstrings require syntax-aware classification.

After partitioning, the Renown core is a deterministic pushdown parser with a
typed stack, bounded lookahead, arbitrary finite nesting, strict commitment,
and no recovery that changes meaning. It must produce:

- ordered sequence and tag-occurrence identity;
- direct edges distinct from inherited views;
- byte spans and line/column diagnostics;
- exact compiled output under the selected host contract;
- stable structured error codes; and
- streamable results where the semantics permits them.

Rust's byte slices and exhaustive enums fit this work naturally. TypeScript can
do it correctly with `Buffer`, but its normal strings and compiler APIs use
UTF-16 code-unit offsets. A TypeScript implementation therefore needs distinct
branded byte, UTF-16, Unicode-scalar, and LSP coordinate types plus explicit
conversion tables. Mixing these coordinate systems is a correctness bug, not
an inconvenience.

### 2.4 Exact values and indexes

Renown modifiers are finite decimal scalars, intervals with open or closed
bounds, and finite sets. Exact identity, hashing, sorting, deduplication, and
domain validation are semantic. Neither JavaScript's `number` nor Rust's `f64`
is an adequate canonical representation by itself.

Both implementations therefore need an exact decimal or rational type. A
floating interval structure may act as a candidate index only if every result
is checked against the exact representation before it becomes a query answer.

The query engine must support:

- written occurrence search;
- maximal-disjoint inherited scope search;
- occurrence/meta-tree inspection;
- exact canonical matching;
- interval/set overlap matching; and
- dimension queries across declared names.

The README's “O(1)” exact lookup means `O(1 + m)` expected time after a
canonical key has been parsed and hashed, when `m` results must be returned.
With unbounded decimal/name lengths, key construction and collision checking
also depend on key size. The overlap target is `O(log k + m)` for the indexed
interval fragment, again after parsing and excluding finite-set work. Language
choice does not alter those asymptotics; it changes constant factors, memory
representation, and how easily invariants survive maintenance.

Renown's stored object remains syntax and structure. Exact numbers and vector
libraries must not turn embeddings, similarity, atom decomposition, arithmetic
weights, or probability pooling into core semantics. Either language needs a
clean, versioned interpreter/plugin boundary whose derived views can be deleted
without changing canonical parse, inheritance, compilation, or query answers.

### 2.5 Native services and enforcement

The system needs file traversal, watching, path normalization, Git, SQLite,
subprocesses, command shims, service management, IPC, signals, transactions,
and platform-specific enforcement. The privileged Harkness path additionally
needs a narrow dependency surface and direct access to OS primitives such as
descriptor-relative operations and peer credentials.

No programming language creates an operating-system sandbox. A correct design
still needs authenticated principals, canonical resource identity, deny rules,
race-resistant filesystem operations, resource limits, and platform-specific
brokers. Rust only improves the implementation foundation.

### 2.6 Authoring and extension

The README promises that ordinary users work in TypeScript. The desired loop
is edit, receive immediate diagnostics and completion, reload, and compose
definitions with familiar imports and object literals.

The extension model must distinguish two things that a TypeScript API can make
look deceptively similar:

```typescript
desk.and(otherDesk)                  // portable declarative operation
desk.narrow((value) => arbitrary())  // arbitrary executable behavior
```

The first can lower to portable IR. The second generally cannot. Captured
variables, I/O, time, package imports, nondeterminism, and JavaScript semantics
cannot be reconstructed as a safe policy expression in another process.

Portable refinements must therefore use a closed, typed expression AST.
Arbitrary extensions must run unprivileged, out of process, or in a
capability-limited component/Wasm sandbox. A root daemon must never `import`
personal TypeScript and trust its result.

## 3. Comparison method

### 3.1 Scoring scale

Each criterion receives a score from 1 to 5:

| Score | Meaning |
|---:|---|
| 1 | serious mismatch; large bespoke subsystem or unacceptable loss |
| 2 | feasible but structurally costly or risky |
| 3 | adequate with important qualifications |
| 4 | strong fit with manageable costs |
| 5 | unusually direct fit for this workload |

Half points represent a genuinely mixed position. Multiplying scores by
weights and dividing by 100 gives a weighted score out of 5.

### 3.2 Weighted result

| Criterion | Weight | Rust | TypeScript | Project-specific reason |
|---|---:|---:|---:|---|
| Semantic modeling and invariant preservation | 15 | 4.5 | 4.0 | Rust's nominal ADTs and exhaustive matching protect the many-sorted core, though reified/refinement schemas need libraries or generation; TypeScript's type algebra is richer at the API but intentionally unsound. |
| Reified schemas and boundary validation | 9 | 4.0 | 4.5 | ArkType makes the current TS design excellent; Rust derive-based validators work well but are less fluid. Neither language unifies types and schemas intrinsically. |
| Memory and deterministic resources | 11 | 5.0 | 3.0 | Rust ownership/RAII directly governs buffers, locks, transactions, files, and processes; JS is memory-managed and now has explicit disposal syntax, but disposal is not affine and GC remains a runtime concern. |
| Concurrency and long-lived daemon behavior | 9 | 4.5 | 3.5 | Rust supports native parallelism with checked sharing but leaves async runtime/structured-task policy to libraries; Node excels at async I/O but CPU parsing/indexing needs workers, copies/transfers, or native code. |
| Privileged security foundation | 12 | 4.5 | 3.0 | Rust narrows memory-corruption and dependency/runtime exposure; neither proves policy correctness or provides containment by itself. |
| Parser, exact-value, and index kernel | 11 | 4.5 | 3.5 | Byte slices, arenas, exact newtypes, and native data structures favor Rust, but exact decimals and authoritative host parsers are external libraries; TypeScript remains feasible and has superior access to its own host parser. |
| Authoring, composition, and configuration UX | 12 | 3.5 | 5.0 | TypeScript's object/type syntax, inference, LSP ecosystem, npm, and existing README surface win clearly. |
| Ecosystem and interoperability | 7 | 4.0 | 5.0 | Rust is strong for OS/SQLite/Git/C; TypeScript is strongest for JS/TS tooling, editors, and user packages. |
| Cross-platform distribution | 5 | 4.0 | 4.5 | Rust ships native artifacts but needs a platform matrix; TypeScript ships easily through npm but carries a runtime and often native dependencies. |
| Iteration speed and contributor accessibility | 5 | 3.5 | 5.0 | TypeScript usually offers a faster edit/run loop and lower ownership learning cost. |
| Verification and controlled evolution | 4 | 4.5 | 4.0 | Rust's closed enums and typed failures support auditability; both have strong testing and fuzzing ecosystems. |
| **Weighted total** | **100** | **4.28** | **3.98** | Rust leads for the revised single-kernel scope; literal TypeScript compatibility remains a separate gate. |

The precision is arithmetic, not epistemic. `4.28` does not imply that the
inputs are known to two decimal places. The criteria are also correlated:
memory, concurrency, security, and parser-kernel scores repeat consequences of
some shared language properties, while schema, authoring, ecosystem, and
iteration scores do the same for TypeScript. The weighting intentionally
reflects repeated product impact, but the 0.30 margin is not statistical
confidence or an independent-evidence margin.

### 3.3 Sensitivity

The result changes when the product changes:

- **Renown library/MVP only:** increase authoring, TS-host fidelity, and
  iteration weights; decrease privileged security and daemon weights.
  TypeScript becomes competitive and may win.
- **Linux enforcement appliance:** increase security, resources, OS control,
  and process supervision. Rust's lead widens.
- **Browser-first collaborative editor:** TypeScript wins unless the native
  kernel remains a separate service or Wasm component.
- **Frozen declarative configuration instead of programmatic modules:** the
  authoring-language advantage matters less, favoring Rust.
- **Literal source compatibility with all README TypeScript:** TypeScript wins
  that criterion by definition, but the privileged process still needs an
  isolation boundary.

The model's most contestable scores are parser fit and distribution. They
should be replaced first by a prototype and a release exercise.

## 4. Type system and semantic model

### 4.1 Where TypeScript is stronger

TypeScript is structurally typed. Two values with compatible members compose
without explicit declarations, which matches JavaScript libraries and makes
small definition objects pleasant. Its unions, intersections, conditional
types, mapped types, template-literal types, `keyof`, `typeof`, indexed access,
and control-flow narrowing can express an unusually rich editor-facing API.

For example, a generated tag registry can expose literal names and infer legal
modifiers without requiring a class hierarchy. The same API can preserve a
user's exact object shape through composition. This is difficult to match with
ordinary Rust traits without code generation or a dedicated DSL.

TypeScript also makes gradual adoption possible. A loose symbol can be coined
before a declaration is added, which aligns with Renown's open vocabulary and
monotone declaration story.

### 4.2 Where TypeScript is weaker

The official TypeScript documentation is explicit about two facts:

1. types are erased when JavaScript is emitted; and
2. the compatibility system intentionally permits some unsound behavior to
   support common JavaScript patterns.

Consequences for this project include:

- `readonly` does not freeze a runtime object;
- `as`, `any`, unchecked libraries, and boundary data can invalidate a proof;
- an intersection type does not implement set intersection at runtime;
- a branded identity is a convention unless every constructor is controlled;
- type-level exclusion does not establish a fail-closed policy decision; and
- static types cannot validate persisted IR without a runtime schema.

ArkType repairs much of the boundary problem, but then correctness depends on
alignment among TypeScript types, ArkType definitions, serializers, generated
modules, and the evaluator. The daemon must validate independently instead of
trusting an upstream `as Definition`.

### 4.3 Where Rust is stronger

Rust can represent closed semantic alternatives as enums, separate identities
with newtypes, hide constructors behind modules, require explicit absence with
`Option`, and represent failure explicitly with `Result`. Compiler warnings,
lint policy, and review can require handling, but code can still discard a
result, unwrap, or panic. Pattern matches over closed enums can be exhaustive.

A conceptual Renown core maps naturally:

```rust
struct SequenceId(u64);
struct TagOccurrenceId(u64);

enum Modifier {
    Scalar(ExactDecimal),
    Interval {
        lower: Bound<ExactDecimal>,
        upper: Bound<ExactDecimal>,
    },
    FiniteSet(Vec<ExactDecimal>),
}

struct Sequence {
    parent: Option<SequenceId>,
    text: String,
    written: Vec<TagOccurrenceId>,
}
```

`SequenceId` and `TagOccurrenceId` are not assignment compatible despite
identical representation. A new query selector or process state can make old
matches fail to compile until reviewed. Module privacy can prevent construction
of unvalidated intervals or source spans.

Rust's `Send` and `Sync` constraints also allow libraries to state whether a
semantic object may cross or be shared across threads. That is useful for
snapshot readers, one database writer, process supervisors, and parser workers.

### 4.4 Where Rust is weaker

Rust has no general built-in intersection type or runtime `Type` value
equivalent to the desired ArkType experience. Refinement types require
constructors, libraries, macros, or generated code. Structural records are not
open row-polymorphic values. An ergonomic API for arbitrary user-supplied
definitions can acquire layers of generics, trait bounds, lifetimes, and
typestate that obscure the product concepts.

Rust also makes dynamic, evolving vocabularies less direct. A closed enum is
wrong for user-coined Renown atoms, while raw strings lose guarantees. The
right model is an opaque validated atom plus a registry, not one enum variant
per user word.

The ownership model can make self-referential parser graphs difficult. Renown
should avoid that problem through arenas and typed IDs rather than pervasive
references. This is a sound data-design choice in either language, not merely a
borrow-checker workaround, because identities must survive persistence and
indexing anyway.

### 4.5 Judgment

Use TypeScript-style structural types at the authoring boundary and Rust-style
nominal algebraic types in the canonical kernel. Persist a versioned IR between
them. Generate both surfaces from one schema and run differential tests.

Do not preserve the slogan “all primitives are the same type” as an
implementation invariant. Preserve shared laws and explicit views instead.

## 5. Runtime, memory, and resources

### 5.1 Rust

Rust's ownership and borrowing rules provide memory safety in safe code
without a tracing garbage collector. RAII makes destruction of files,
transactions, locks, mappings, temporary directories, and child-process
handles deterministic when their owners leave scope.

This is unusually relevant to an always-on local tool. A Renown/Writ daemon
will repeatedly allocate parse batches, update a database, respond to watcher
storms, cancel stale work, and hold revision snapshots. Deterministic lifetime
boundaries make resource review more local.

Rust does not guarantee bounded memory or liveness. Safe Rust permits leaks,
deadlocks, starvation, unbounded queues, logic bugs, and process exhaustion.
`unsafe`, C libraries, SQLite, Git implementations, and OS calls remain audit
boundaries. The project still needs depth, input, result, time, memory, output,
and file-descriptor limits.

### 5.2 TypeScript on Node.js

JavaScript memory is managed and ordinary TypeScript does not expose raw
pointers. That removes many application-level memory-corruption opportunities.
It should not be described as “memory unsafe.” Its tradeoff is control:

- TypeScript types do not constrain runtime representation;
- garbage collection controls ordinary heap reclamation;
- file and process handles need explicit lifecycle discipline;
- CPU-bound parsing can delay an event loop;
- parallel CPU work normally uses worker threads, separate isolates, data
  transfer, shared buffers, or native addons; and
- runtime/native dependencies remain below the language boundary.

Modern TypeScript also supports explicit resource management through `using`
and `await using`, and current Node APIs expose disposable resources in some
places. That materially improves lexical cleanup. It remains a protocol rather
than affine ownership: the type system does not prevent handle duplication or
require every third-party resource to participate.

Node's own documentation recommends workers for CPU-intensive JavaScript and
its built-in asynchronous I/O for I/O-intensive work. That is a good match for
watchers and IPC, but Renown full scans and index construction need a deliberate
worker-pool architecture.

The practical question is not “does Node have a GC?” It is whether a measured
TypeScript daemon meets idle-memory, p99 latency, watcher-storm, and sustained
indexing budgets on the target personal machines. There is no benchmark here
yet.

### 5.3 Judgment

Rust is the stronger default for the daemon and broker. TypeScript is entirely
credible for an unprivileged client, CLI front end, language server extension,
or early parser prototype.

## 6. Concurrency and process supervision

### 6.1 Rust

Rust makes parallel parsing and shared state possible without unchecked data
races in safe code. Ownership can assign clear subsystem boundaries:

- watcher task emits debounced revision candidates;
- bounded parser workers own input snapshots;
- one database writer owns mutations;
- query tasks read immutable snapshots;
- each supervisor owns its child lifecycle; and
- brokers own temporary views and write-back transactions.

Channels and task groups do not automatically make this correct. The design
still needs cancellation, backpressure, shutdown ordering, retry policy,
deadlines, stale-revision checks, and observability.

### 6.2 TypeScript

Node's event loop is excellent for many simultaneous I/O operations. The
mental model is approachable, and watchers, subprocess streams, and IPC are
easy to prototype. CPU parallelism is less transparent: worker pools introduce
isolate startup, message serialization, transferable ownership, multiple heaps,
and explicit shared-memory synchronization.

This does not preclude a correct implementation. It makes the architecture
more sensitive to accidental main-thread work and hidden copies. Those are
measurable risks.

### 6.3 Judgment

Rust wins for the complete daemon. TypeScript wins for orchestration code whose
heavy work is already external and whose trust level is low.

## 7. Security and Harkness

### 7.1 What Rust improves

Rust is well suited to a small privileged component because it offers:

- memory-safe parsing and policy evaluation in its safe subset;
- direct C and OS interfaces;
- explicit ownership of capabilities and handles;
- no need to load a JavaScript runtime into the broker;
- native process setup and descriptor management; and
- a dependency graph that can be kept separate from the user-facing npm graph.

An affine value is also a useful implementation analogy for authority: a
transaction lease or capability token can be passed, borrowed, consumed, or
revoked without becoming a copyable ambient string.

### 7.2 What Rust does not improve

Rust cannot determine that:

- a glob grants the intended files;
- `^author(builder)` authenticates a builder;
- a Renown permission annotation came from an authorized policy source;
- two path spellings cannot race to different resources;
- a projected source view leaks nothing through `.git`, source maps, compiler
  diagnostics, caches, tests, timing, or network access;
- a natural-language doctrine is wise; or
- a permitted process is harmless.

Safe Rust also does not prevent resource exhaustion or deadlock. Security
claims must name the exact property and threat model.

### 7.3 TypeScript risks in this architecture

TypeScript itself is not the central risk; ambient execution is. A personal
configuration module can execute arbitrary top-level JavaScript, import
packages, read environment variables, open sockets, or spawn processes. A
privileged daemon that imports it has already lost the Harkness boundary.

The safe flow is:

```text
user source
  -> unprivileged config compiler
  -> declarative IR + source digest + diagnostics
  -> privileged parser/validator
  -> explanation and effect plan
  -> explicit approval or authenticated policy
  -> brokered application
```

Inline Renown annotations may describe or narrow authority. They must not
self-authorize a widening operation merely because a parser found them.

### 7.4 Judgment

Rust wins the privileged foundation, but architecture carries more security
weight than language choice. Keep the broker small, revalidate every message,
freeze revisions, and never run arbitrary authoring code in it.

## 8. Parsing and host-language fidelity

### 8.1 Rust advantages

- `&[u8]` and UTF-8 `&str` are distinct, making byte versus text operations
  visible.
- Slices can refer to source without allocating a substring.
- Enums and exhaustive matching fit region kinds, tokens, states, modifiers,
  and diagnostics.
- Arenas plus typed IDs fit ordered recursive occurrence graphs.
- Iterative stacks make adversarial depth controls explicit.
- Native maps, sorted vectors, and interval structures offer predictable data
  layouts.

### 8.2 TypeScript advantages

- The official TypeScript scanner/compiler API is the best available semantic
  reference for TypeScript/JavaScript/JSX/TSX source.
- Editor and language-server integrations are immediate.
- Parser iteration and fixture inspection are fast.
- Buffers can preserve arbitrary bytes correctly.

### 8.3 The host-conformance trap

Rust's stronger core representation does not imply a correct TypeScript host
profile. A third-party Rust parser can differ from the TypeScript toolchain on
new syntax, error recovery, trivia, directives, or token boundaries. Under
Renown v0.9, every profile needs a declared machine, golden corpus, conservative
divergence set, and version policy.

Likewise, using the TypeScript compiler does not solve Markdown or Python, and
compiler offsets do not solve byte mapping.

The robust architecture treats each host profile as an independently versioned
front end over one core Renown parser. It stores the host parser/version in the
partition manifest and fails closed when a file uses unsupported syntax.

### 8.4 Judgment

Rust wins the core parser and storage representation. TypeScript has an
important host-profile advantage for TS/JS. Under the recommended one-kernel
architecture, production Rust must nevertheless own canonical host
classification, using a maintained Rust parser or a separately specified
profile with conservative divergence. The official TypeScript scanner is a
differential oracle and fixture source, not an authoritative map whose semantic
classification Rust can prove merely by checking coverage. If a TypeScript
host service becomes authoritative, it must be named as a normative,
unprivileged trusted-computing-base component and the claim “Rust owns every
normative parse” must be withdrawn.

## 9. Errors, testing, and verification

Rust's `Result` and error enums make failure part of function signatures.
TypeScript normally uses untyped exceptions, though libraries can return
discriminated result unions. TypeScript's source-map and editor ecosystem gives
it excellent presentation tooling.

The public contract should be transport-neutral in either language. Every
diagnostic needs:

- stable code;
- severity;
- primary byte span and derived line/column;
- related source sites;
- structured expected/actual data;
- definition, profile, and revision identifiers;
- a deterministic remediation when one exists; and
- safe serialization across CLI, IPC, Node, LSP, and stored runs.

The language decision must be gated by a common verification suite:

1. source/partition/AST/compiled-output golden fixtures;
2. exact and overlap query answers with provenance;
3. algebra and declaration-monotonicity property tests;
4. fuzzing of every host partitioner and the Renown core;
5. differential tests between authoring front ends;
6. database/index answers checked against a slow reference evaluator;
7. crash-recovery and concurrent-edit tests;
8. path, symlink, hard-link, case, and stale-revision adversarial tests;
9. process cancellation and resource-limit tests; and
10. release-artifact tests on Linux, macOS, and Windows.

Neither language earns correctness without this corpus.

## 10. Distribution and interoperability

### 10.1 TypeScript

TypeScript aligns with the existing install story and author expectations:

- npm distribution and imports;
- immediate JavaScript/TypeScript ecosystem access;
- direct editor integration;
- portable scripting on supported Node runtimes; and
- no native compile step for pure packages.

Costs include runtime version management, ESM/package complexity, a potentially
large ambient dependency graph, and native dependencies for the strongest
SQLite, Git, or OS functionality.

### 10.2 Rust

Rust supports cohesive native CLIs and daemons, direct OS/C libraries, and
cross-platform compilation. Costs include:

- per-target binaries and signing;
- libc and native-library linkage choices;
- platform-specific service/enforcement code;
- native addon prebuilds if called in process from Node; and
- slower source builds for users who miss a prebuilt artifact.

Cargo build scripts, procedural macros, and transitive `unsafe`/FFI are also a
supply-chain and compile-time trust surface. Rust changes the shape of this
risk; it does not remove it.

Node-API is an ABI-stable C API intended to isolate native addons from changes
to the underlying JavaScript engine. It is suitable for unprivileged, batched
library calls. A local authenticated IPC protocol is the better boundary for a
privileged daemon because it separates address spaces, identities, versions,
and crash domains.

### 10.3 Judgment

Ship native Rust artifacts inside an npm-facing package where convenient, but
do not make npm package loading part of the privileged trust boundary. Publish
the protocol and IR versions separately from either package version.

## 11. Architecture choices

### Option A — TypeScript only

**Shape:** Node packages contain all parsers, indexes, policies, CLI commands,
and services.

**Wins:** fastest path to the README API, one ecosystem, direct TS host parser,
excellent contributor accessibility, simplest early release.

**Costs:** runtime types require disciplined schemas; CPU work needs workers;
byte/UTF-16 coordinates need explicit protection; resource behavior needs
measurement; strong Linux mediation may require native helpers; privileged
runtime loads a broader attack surface.

**Choose when:** the immediate goal is an unprivileged Renown/Writ prototype
and enforcement is explicitly out of scope.

### Option B — Rust only

**Shape:** all implementation and user-authored modules use Rust.

**Wins:** one sound native kernel, direct OS integration, deterministic
resources, strong representation of invariants, straightforward native daemon.

**Costs:** breaks the promised TypeScript authoring model; slower config loop;
more boilerplate for open structural definitions and refinements; browser/editor
integration requires bindings or Wasm; arbitrary user plugins raise compile
and trust questions.

**Choose when:** “one existing implementation language” is inviolable and the
system/kernel requirements outweigh source compatibility.

### Option C — Rust kernel plus TypeScript facade

**Shape:** TypeScript lowers definitions to versioned IR; Rust reparses,
validates, evaluates, stores, and enforces it.

**Wins:** best current balance; preserves authoring quality; one normative
semantics; narrow privileged core; measurable boundary; front ends can evolve
independently.

**Costs:** two toolchains and package surfaces; schema/code generation; native
or IPC integration; differential testing; cannot serialize arbitrary callbacks.

**Choose when:** implementing the complete README. This is the recommendation.

### Option D — TypeScript implementation first, Rust replacement later

**Shape:** prototype everything in TypeScript and later port selected hot or
privileged paths.

**Wins:** rapid discovery while specifications are fluid.

**Costs:** two semantic implementations during migration; early persistence
and APIs may freeze JavaScript-specific assumptions; port pressure arrives at
the most security-sensitive stage; differential corpus may be added too late.

**Choose when:** only if the prototype is explicitly disposable or starts by
freezing the language-neutral IR and conformance corpus. “We will cleanly port
it later” is not itself a plan.

## 12. Recommended boundary in detail

### TypeScript may own

- author-facing builders and inferred types;
- editor completion, hover, navigation, and safe refactors;
- compilation of a closed declarative expression subset;
- unprivileged development commands and presentation;
- generated `renown/tags` and `writ/desks` facades;
- conversion of Rust diagnostics into idiomatic JS error/result objects; and
- optional in-process calls for read-only, batched work.

### TypeScript must not own

- canonical parsing or compilation semantics;
- final permission decisions;
- policy merge/precedence rules;
- inherited Renown scope computation;
- persistent index mutations without Rust validation;
- privileged process launch or filesystem mediation; or
- arbitrary callbacks represented as if they were portable definitions.

### Rust should own

- versioned canonical IR and all constructors that establish invariants;
- Renown core and host-profile contracts;
- exact modifier representation;
- definition resolution and same-sort algebra;
- queries and indexes;
- Git/storage transactions;
- run manifests, plans, approvals, and event logs;
- capability decisions and explanations;
- brokers, daemons, and subprocess supervision; and
- stable diagnostic codes and serialization.

### The IR must contain

- schema and semantic version;
- source/profile/compiler version and source digest;
- opaque typed identities and revisions;
- canonical exact values;
- explicit same-sort operations and named cross-sort adapters;
- a closed expression language for refinements;
- declared required effects;
- import graph and lock data;
- deterministic normalization rules; and
- forward-compatible unknown-field/unknown-variant policy.

The daemon treats IR as untrusted input even when generated by the official
TypeScript package.

## 13. Falsifiable evaluation plan

Before committing the full stack, implement the same thin vertical slice in
both languages:

```text
host partition
  -> Renown parse
  -> canonical graph
  -> SQLite transaction
  -> exact and overlap query
  -> structured diagnostic over IPC
```

Use the same fixtures, exact-value library semantics, schema, and slow reference
evaluator. Pre-register the machine classes and budgets before running the
comparison.

### Correctness gates

Both candidates must pass all of these before performance counts:

- byte-identical clean-file and opaque-region round trips;
- equivalent AST, source spans, diagnostics, and query answers;
- exact decimal equality independent of source spelling policy;
- no recursion overflow within the declared maximum nesting depth;
- atomic database visibility under concurrent file changes;
- deterministic results across repeated runs;
- malformed inputs never entering the live index; and
- no authority widening from untrusted inline annotation or IR.

### Workload corpus

Include:

- tiny interactive files, a median personal corpus, and a large synthetic
  corpus;
- ASCII, multibyte UTF-8, combining marks, astral characters, CRLF, and invalid
  UTF-8 where the host contract permits bytes;
- Markdown containers and fences;
- current and intentionally unsupported TS/JS/JSX/TSX syntax;
- Python comments, decorators, strings, and docstrings;
- shallow-wide and deep-narrow Renown trees;
- duplicate tag occurrences and large inherited multisets;
- scalar, open/closed interval, and finite-set modifiers;
- symlink/path/case adversarial fixtures; and
- watcher storms, stale revisions, cancellation, and crash recovery.

### Metrics

Measure at least:

- cold and incremental parse latency, p50/p95/p99;
- bytes processed per second;
- allocations and peak RSS per parsed MiB;
- idle daemon RSS and wakeups;
- index bytes per source byte and write amplification;
- exact and overlap query latency including result materialization;
- database lock time and snapshot staleness;
- worker/task startup and cross-boundary serialization cost;
- time from config edit to editor diagnostic and applied definition;
- clean and incremental build time;
- binary/package size and install success by platform; and
- fuzz executions per second and unique failure classes.

### Decision rule

Choose TypeScript for an unprivileged MVP if it passes every correctness gate,
meets predeclared daemon budgets with headroom, and substantially shortens the
authoring loop. Choose Rust for the normative kernel if TypeScript misses the
resource/security budgets, native helpers become necessary, or privileged
enforcement remains a core promise.

For the complete README scope, the architectural evidence already favors Rust;
the prototype determines magnitude and implementation technique, not whether
TypeScript types become runtime authority.

## 14. Risks independent of language

Neither candidate resolves:

- which repository document is normative;
- whether the five primitives' proposed algebra is lawful;
- whether a natural-language doctrine is correct or followed;
- whether authorship/evidence annotations are authenticated;
- path races and platform-specific containment correctness;
- confidentiality after information has legitimately been revealed;
- leakage through Git, diagnostics, caches, source maps, network, or timing;
- formatter and host-parser divergence;
- resource exhaustion and denial of service;
- safe evolution of persisted schemas and indexes; or
- whether claimed performance bounds include output and invalidation costs.

These require specification work, threat models, conformance artifacts,
measurements, and operational design.

## 15. Final judgment

The choice is asymmetric:

- **Rust is the best existing single normative kernel language** if the product
  may revise its TypeScript-only authoring promise.
- **No existing one-language design literally preserves both** the README's
  TypeScript source surface and its Rust/native privileged scope.
- **TypeScript is the best existing first-party authoring surface** and the
  right compatibility layer for the README's users.
- **Rust plus a thin generated TypeScript facade** is better than forcing
  either language to do the other's job.
- **One versioned Definition IR and one canonical evaluator** matter more than
  whether every distributed file shares an extension.

The hypothetical language should not merely add Rust ownership to TypeScript
syntax. It should eliminate the project's actual seams: static versus runtime
types, structural ergonomics versus nominal authority, bytes versus text
coordinates, exact values versus machine floats, arbitrary callbacks versus
portable policy, async convenience versus bounded structured concurrency, and
user code versus ambient effects. That design is specified in
[`ideal-language.md`](ideal-language.md).

## Primary technical references

Language and runtime facts in this document are grounded in official sources:

- [The Rust Programming Language: Understanding Ownership](https://doc.rust-lang.org/book/ch04-00-understanding-ownership.html)
- [The Rust Programming Language: Fearless Concurrency](https://doc.rust-lang.org/book/ch16-00-concurrency.html)
- [The Rust Reference: Unsafety](https://doc.rust-lang.org/reference/unsafety.html)
- [The Rust Reference: behavior not considered unsafe](https://doc.rust-lang.org/reference/behavior-not-considered-unsafe.html)
- [The Rust Reference: behavior considered undefined](https://doc.rust-lang.org/reference/behavior-considered-undefined.html)
- [ArkType documentation: runtime and editor-time validators](https://arktype.io/docs/intro/your-first-type)
- [TypeScript Handbook: Type Compatibility](https://www.typescriptlang.org/docs/handbook/type-compatibility)
- [TypeScript Handbook: Creating Types from Types](https://www.typescriptlang.org/docs/handbook/2/types-from-types.html)
- [TypeScript Handbook: Narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)
- [TypeScript for the New Programmer: erased types and runtime behavior](https://www.typescriptlang.org/docs/handbook/typescript-from-scratch)
- [TypeScript Handbook: `using` declarations](https://www.typescriptlang.org/docs/handbook/variable-declarations.html#using-declarations)
- [Node.js: Worker threads](https://nodejs.org/api/worker_threads.html)
- [Node.js: File system resources and disposal](https://nodejs.org/api/fs.html)
- [Node.js: Node-API](https://nodejs.org/api/n-api.html)
