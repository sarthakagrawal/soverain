# Rust-first Soverain and the Renowkned `.rnd` language

## Comprehensive architecture, language, security, and migration analysis

**Status:** exploratory design analysis and implementation recommendation. It
is not a normative amendment to Soverain or Renown.

**Date:** 2026-07-19.

**Primary question:** should the planned Soverain implementation use Rust for
all normative library and runtime behavior, retain TypeScript as a public
entry point, and add **Renowkned** files ending in `.rnd` as a natural-language
way to declare Soverain types, setups, and processes?

**Documents reviewed:**

- [`The Soverain isomorphism hypothesis`](../renown-for-code/ISOMORPHISM-HYPOTHESIS.md)
- [`Renown for code`](../renown-for-code/README.md)
- [the root Soverain README](../../../README.md)
- [`Renown specification v0.9`](../../../renown-spec-0.9.md)

**Evidence limitation:** the repository currently contains specifications,
design analyses, and type sketches, but no executable Soverain, Renown, Writ,
Harkness, Memore, or Sprint implementation. There is therefore no existing
TypeScript implementation to translate line by line, no benchmark to preserve,
and no compatibility test suite to run. In this document, “port” means a
**specification-first, greenfield Rust implementation behind a preserved
TypeScript API shape**. Any schedule or performance statement is an
architectural estimate until code and measurements exist.

**Reasoning disclosure:** this document makes its assumptions, evidence,
decision criteria, alternatives, and consequences explicit. It does not claim
to reproduce private internal chain-of-thought. The goal is a reviewable
decision record: a reader should be able to disagree with a premise or weight
and recompute the recommendation.

## Executive recommendation

Proceed with a Rust-first implementation, but define “entirely in Rust” with a
precise boundary:

> Rust owns every normative parser, type rule, definition operation, query,
> index mutation, process transition, permission decision, persistence rule,
> daemon, CLI command, and validation result. TypeScript remains a thin,
> generated or mechanically checked facade that constructs the same portable
> intermediate representation and calls Rust. `.rnd` is the primary human
> authoring form and compiles to that same representation.

This is a better architecture than making TypeScript/ArkType the semantic
center and using Rust only for low-level utilities. Soverain's difficult work
is long-lived parsing, indexing, identity, policy evaluation, provenance,
transactional write-back, and process supervision. Those responsibilities
benefit from Rust's algebraic data types, explicit error handling, ownership,
safe concurrency, predictable destruction, and lack of a tracing garbage
collector.

The recommendation is conditional. Rust's guarantees must not be overstated:

- safe Rust prevents broad classes of memory unsafety, but `unsafe`, foreign
  interfaces, native dependencies, and operating-system APIs remain audit
  boundaries;
- the type system cannot prove that a comment truly describes its target, a
  path policy grants the intended authority, or a natural-language doctrine is
  wise;
- Rust does not itself create an operating-system sandbox or prevent an agent
  from reading `.git`, caches, diagnostics, or network resources;
- performance is a property to measure, not a consequence of the file
  extension `.rs`; and
- a Rust core plus a Node process is still a two-runtime product whenever the
  TypeScript entry point is used.

The proposed product surface should be:

1. **`.rnd` for ordinary setup and process authoring.** It is a strict,
   deterministic subset of Markdown with Renown annotations and a small
   controlled-natural-language schema.
2. **TypeScript for programmatic composition and ecosystem compatibility.**
   It is a facade over portable definition IR, not an independent evaluator.
3. **Renown in Markdown and source comments for descriptive annotations.**
   Ordinary annotations may select, explain, or narrow; they do not silently
   become executable configuration or widen authority.
4. **Rust CLI and daemons for checking, building, applying, indexing, tracking,
   enforcing, and executing.** Privileged decisions stay out of the Node
   process.

The five best single-language counterfactuals after Rust are, in order for
this particular project: **Swift, Kotlin, C#, Go, and Zig**. None is a better
overall fit. Kotlin is the strongest alternative if authoring ergonomics and
multi-target code sharing dominate. Swift is the closest alternative if a
strong native type system, memory safety, and performance dominate. C# is the
most mature managed-runtime alternative. Go is the simplest operations choice.
Zig offers excellent control and distribution, but loses the memory-safety
premise that most strongly supports Rust.

## 1. What is actually being decided

### 1.1 This is architecture selection, not a conventional port

A normal port starts with observable behavior:

```text
existing implementation -> compatibility tests -> replacement implementation
```

Soverain currently has:

```text
aspirational API examples + Renown v0.9 + design analyses -> no executable baseline
```

That changes the work. The first implementation will inevitably decide
questions the prose leaves open. It must not smuggle those decisions into
Rust modules and later present them as already specified behavior.

The correct sequence is:

```text
normative semantics
  -> language-neutral IR and conformance fixtures
  -> Rust reference implementation
  -> TypeScript and .rnd front ends
  -> differential tests proving all front ends mean the same thing
```

The most important deliverable before a daemon is therefore a versioned
**Soverain Definition IR** and its conformance corpus.

### 1.2 “Keep the TypeScript entry point” and “port the entire library” are compatible

They are compatible only if implementation and interface are distinguished.
A TypeScript user should still be able to write conceptually:

```typescript
import { process, scope, desk } from "soverain"
```

The package may expose TypeScript types, builders, completions, and promises.
It must not contain a second implementation of membership, `.and()`, policy
precedence, Renown parsing, or process execution. Its job is to construct IR,
call the native library or local daemon, and translate structured errors.

The remaining TypeScript should be deliberately boring:

- generated declaration files;
- immutable builder objects for IR construction;
- argument normalization that is also checked by Rust;
- native-addon and daemon clients;
- error classes backed by stable Rust error codes; and
- no privileged policy evaluator.

If “entirely in Rust” were interpreted as literally zero TypeScript source,
the project could ship generated JavaScript plus `.d.ts` declarations, but
that would make the TypeScript developer experience harder to maintain while
changing no meaningful trust boundary. The more useful rule is **one semantic
implementation**, not **one source-file extension**.

### 1.3 The current README is a product sketch, not yet a stable API contract

The root README makes ArkType and its `.and()`, `.or()`, `.exclude()`,
`.merge()`, and `.narrow()` operations the apparent common substrate. The
isomorphism analysis correctly shows that the five primitives are not one
untyped set:

- a Desk selects versioned writings or subjects;
- a capability Scope selects permitted action tuples;
- a rag is an occurrence/tree and supports set-valued query views;
- a doctrine constrains traces and carries guidance; and
- a Sprint is ordered process structure or a transition system.

The Rust implementation should preserve a common protocol while retaining
these distinct sorts. Surface syntax may be uniform where the operation is
really uniform. Cross-sort operations must use named adapters.

For example, `Scope ∩ Scope` is intersection. Restricting a Scope to a Desk is
not literally the intersection of two sets over the same universe; it is a
resource restriction such as `scope_to(desk, scope)`. Sequencing two Sprints
is not set intersection at all.

## 2. Decision criteria

The recommendation uses the following criteria in descending order. This is
the explicit value judgment behind the language choice.

| Criterion | Why it matters to Soverain | Relative weight |
|---|---|---:|
| Semantic correctness and type modeling | Five distinct primitives, versioned IDs, typed relations, and policy decisions must not collapse into stringly data. | 20% |
| Security posture | Harkness and process execution cross trust boundaries; parsers consume untrusted files continuously. | 20% |
| Predictable resource use | Background indexers and daemons should remain cheap enough to run continuously on a personal machine. | 15% |
| Interoperability and distribution | The system needs Linux, macOS, and Windows binaries plus a stable TypeScript entry point. | 15% |
| Parser/index/runtime performance | Renown scans corpora, maintains indexes, resolves graphs, and may materialize subject views. | 10% |
| Authoring and DSL quality | `.rnd` and TypeScript must remain approachable, inspectable, and deterministic. | 10% |
| Ecosystem and maintainability | Parsers, SQLite, async I/O, testing, packaging, and contributor familiarity affect delivery risk. | 10% |

The weights are not universal. A browser-first hosted product would increase
web-target weight and likely favor Kotlin or C#. A formally verified defense
system might consider SPARK/Ada despite ecosystem cost. A tiny embedded
runtime might elevate Zig. The table is specific to the local-first,
cross-platform, security-sensitive Soverain described in the reviewed files.

## 3. Why Rust fits

### 3.1 Type strength maps well to the corrected Soverain model

Rust can encode the many-sorted model directly rather than relying on runtime
tags and casts:

```text
DefinitionId<Desk>
DefinitionId<CapabilityScope>
DefinitionId<Doctrine>
OccurrenceId<Rag>
RevisionId
SubjectId<HostKind>
```

The notation is conceptual, not implementation code. The relevant language
features are:

- enums for closed state machines and exhaustive handling;
- newtypes and generics for IDs that must not be interchanged;
- traits for shared protocols without erasing primitive-specific data;
- `Option` for absence and `Result` for located failure;
- ownership for making mutation and lifetime boundaries visible;
- `Send`/`Sync` constraints for concurrency boundaries; and
- pattern matching for policy and process evaluators whose cases must be
  reviewed when the IR grows.

Rust is more strongly checked at runtime boundaries than TypeScript because
its types are not erased before the program executes. This does not mean Rust
is “more typed” in every respect. TypeScript supports expressive structural
and conditional types that can create an excellent editor API. The useful
division is:

- TypeScript types optimize authoring and catch caller mistakes;
- Rust types protect the canonical in-memory and persisted model; and
- serialized IR plus conformance tests prove the two surfaces agree.

### 3.2 Ownership is relevant to long-lived parsers and indexes

Rust's ownership model supplies memory-safety guarantees without a garbage
collector, as the official Rust book explains in its ownership material. That
fits a daemon that repeatedly reads files, builds ASTs, updates posting lists,
holds SQLite transactions, and serves concurrent queries. The absence of a
tracing collector can reduce runtime footprint and tail-latency variability,
and explicit destruction is useful for files, locks, mappings, and temporary
workspaces.

The benefit is potential, not automatic. A careless Rust implementation can
clone every string, retain every AST, use an unbounded cache, or serialize the
same graph repeatedly. The design should make measurement part of the
contract:

- peak resident set while indexing a representative corpus;
- allocations and bytes per parsed MiB;
- cold and incremental parse latency;
- query p50/p95/p99;
- daemon idle RSS and wakeups;
- write amplification in SQLite;
- index bytes per source byte; and
- native-addon crossing cost for small and batched calls.

### 3.3 Rust improves memory and concurrency safety, not total system security

Official Rust documentation draws the right boundary: safe Rust cannot cause
undefined behavior, while `unsafe` introduces proof obligations the compiler
cannot check. The reference also explicitly excludes deadlocks and resource
leaks from the language's definition of unsafety. These qualifications are
directly relevant.

Rust can materially reduce:

- use-after-free and double-free defects in parsers;
- invalid aliasing and iterator invalidation;
- unchecked shared-memory data races in safe code;
- accidental lifetime errors in cached source slices; and
- memory-corruption exposure in the always-on daemon.

Rust does not establish:

- that an access-control rule is semantically correct;
- that a claimed author is authenticated;
- that a projected function does not leak hidden code through diagnostics;
- that path canonicalization handles every platform and race safely;
- that a process cannot exhaust CPU, disk, memory, or file descriptors;
- that a dependency's `unsafe` code is sound;
- that a user-approved command is harmless; or
- that a doctrine expressed in prose will be followed.

The project should therefore use the phrase **memory-safe implementation
foundation** rather than the broader claim **secure because Rust**.

### 3.4 The cost of Rust is real

Rust creates several project-specific risks:

- contributor learning cost around borrowing, lifetimes, async ownership, and
  trait design;
- slower debug builds and potentially heavy generic compile times;
- more effort for dynamic, extensible user predicates;
- a foreign-function boundary for the TypeScript API;
- platform build and native-package distribution work;
- no stable Rust ABI for loading arbitrary Rust plugins directly; and
- temptation to encode unresolved semantics in types so deeply that later
  specification changes become expensive.

These costs argue for a small kernel with plain data at boundaries. They do
not argue for preserving a second TypeScript evaluator.

## 4. The recommended system boundary

```text
                     Human and programmatic authoring

     .rnd files          .md/.rn + comments          TypeScript API
         |                       |                         |
         v                       v                         v
  Renowkned parser        Renown host profiles       generated facade
         |                       |                         |
         +-----------------------+-------------------------+
                                 |
                                 v
                    versioned Soverain Definition IR
                                 |
          +----------------------+----------------------+
          |                      |                      |
          v                      v                      v
   check/explain          read-only queries       signed build bundle
                                                        |
                                                        v
                                          privileged Rust daemon/brokers
                                     Harkness | Writ | Memore | Sprint
```

The diagram has two intentional choke points:

1. all authoring forms produce the same IR; and
2. only the privileged daemon applies an accepted bundle to external state.

A parser should never directly start a process, widen a permission, or mutate
a Writ library. Parsing, validation, planning, approval, and application are
separate phases with separate result types.

## 5. Proposed Rust workspace

The exact crate names are not normative, but the dependency direction should
be. A plausible workspace is:

| Crate | Responsibility | Must not depend on |
|---|---|---|
| `soverain-id` | Branded IDs, revisions, digests, source spans, namespaces. | Host parsers, storage, Node. |
| `soverain-ir` | Versioned definitions, typed relations, expressions, manifests, diagnostics. | SQLite, OS enforcement, Node. |
| `renown-core` | v0.9 sequence/tag lexer, parser, AST, canonical values, queries. | `.rnd`, Writ, Harkness. |
| `renown-host-*` | Markdown, text, TypeScript/JavaScript, Python, and Rust partitions. | Policy and process execution. |
| `renowkned` | `.rnd` CommonMark-subset validation, controlled statements, IR lowering. | Privileged application. |
| `soverain-resolve` | Namespaces, imports, aliases, typed reference resolution, cycle checks. | OS enforcement. |
| `soverain-algebra` | Same-sort meet/join/difference and named cross-sort adapters. | User-facing syntax. |
| `writ-core` | Writing/subject identity, revision events, Git integration contracts, desk evaluation. | Harkness grants. |
| `harkness-core` | Capability decisions over principal/operation/resource/context/revision. | UI and arbitrary prose interpretation. |
| `memore-core` | Doctrine guides, hard constraints, trace validation. | Prompt-provider-specific code. |
| `sprint-core` | Process state machine, spine/tissue/next semantics, retry and cancellation. | Direct unrestricted shell execution. |
| `soverain-store` | SQLite schema, transactions, migrations, cache metadata. | Node API objects. |
| `soverain-broker` | File views, write-back, process launch, platform capability adapters. | Natural-language inference. |
| `soverain-daemon` | Supervision, IPC, authentication, frozen-run manifests. | TypeScript runtime semantics. |
| `soverain-cli` | `check`, `build`, `explain`, `plan`, `apply`, query and daemon commands. | Duplicate validators. |
| `soverain-node` | Node-API conversion between JS values and IR/client calls. | Policy decisions. |
| `soverain-wasm` | Optional read-only parser/checker for editors and browsers. | Harkness enforcement and host OS authority. |

The dependency graph should point inward toward `id`, `ir`, and pure semantic
crates. Privileged crates may depend on the kernel; the kernel must not depend
on privileged crates. This makes pure conformance testing possible and keeps
the trusted computing base inspectable.

### 5.1 Unsafe-code policy

A defensible starting policy is:

- `#![forbid(unsafe_code)]` in semantic, parser, IR, and query crates;
- allow `unsafe` only in narrowly named FFI/platform crates where unavoidable;
- document a safety contract for every local unsafe block;
- keep a machine-generated inventory of transitive crates that contain unsafe
  code;
- pin and audit native dependencies;
- fuzz every parser and deserializer boundary; and
- run sanitizer/Miri-style checks where supported.

This cannot make the entire dependency graph formally safe, but it turns the
boundary into something reviewable.

## 6. The canonical Soverain IR

### 6.1 Preserve sorts rather than the literal isomorphism claim

The IR should encode the corrected hypothesis from the isomorphism analysis:

```text
Definition = identity + namespace + kind + intension + revision + provenance
Evaluation = definition + frozen environment -> extension or transition
Relation   = typed source + typed verb + typed target + occurrence + authority
```

Required definition kinds are at least:

- `DeskDefinition`
- `CapabilityScopeDefinition`
- `RagDeclaration`
- `DoctrineDefinition`
- `SprintDefinition`
- `ProcessDefinition`
- `SetupDefinition`

Required record kinds include:

- writing and host-subject references;
- Renown sequence and rag occurrences;
- principals and authenticated identities;
- actions and resources;
- revisions and environment digests;
- evidence/attestation records;
- run manifests and process events; and
- projection/write-back manifests.

Do not serialize trait objects, closures, Rust type names, or TypeScript
callbacks. Persist a closed, versioned expression language whose operations
are understood identically by the Rust core, `.rnd` compiler, and TypeScript
facade.

### 6.2 Operations must retain their real meaning

The IR should distinguish:

| Surface idea | IR operation |
|---|---|
| Narrow two Desks | same-universe `meet` |
| Combine two Scopes | same-universe `meet` or `join`, with explicit deny semantics |
| Remove one Scope's actions | same-universe `difference` |
| Limit a Scope to a Desk | `restrict_resources(scope, desk)` |
| Attach a rag occurrence to a subject | `annotates(occurrence, subject)` |
| Govern work with a doctrine | `govern(doctrine, process-or-desk)` |
| Run one Sprint after another | `then(first, second)` |
| Turn a Sprint's worklist into a Desk | lossy `worklist_of(sprint)` projection |

TypeScript may provide overloads and `.and()` compatibility helpers, but it
must lower them to one of these explicit operations. An ambiguous cross-sort
`.and()` should fail with a diagnostic that names the available adapter.

### 6.3 Version everything that affects meaning

A reproducible evaluation key needs at least:

```text
IR schema version
definition ID and revision
corpus/Writ revision
Renown grammar and host-profile versions
registry revision
environment digest
evaluator version
principal/authentication context
```

Dynamic definitions such as “files not opened in 24 hours” or “tests currently
failing” should remain intensional and lazy. A run freezes their evaluated
extension in a manifest. Later changes produce a new manifest; they do not
silently change the authority of a process already running.

## 7. Renowkned: the `.rnd` file type

### 7.1 Name and purpose

This analysis uses the requested spelling **Renowkned** and extension `.rnd`.
The name should be registered normatively once to prevent later drift among
“Renowned,” “Renown document,” and “Renowkned.”

A `.rnd` file is:

> a valid document in a strict CommonMark-compatible subset, containing
> Renown sequences and rags plus a small controlled-natural-language schema
> that deterministically declares Soverain definitions and processes.

It is not:

- Markdown handed to an LLM and interpreted as configuration;
- executable Rust or TypeScript hidden in prose;
- a general-purpose programming language;
- a replacement for ordinary `.md`, `.rn`, `.md.rn`, or source-profile files;
- an authority grant merely because a sentence uses words such as “allow”;
- or a way for document content to bypass external Harkness policy.

The `.rnd` layer is motivated by a genuine product issue: if the system is
about governable knowledge work, users should not need to learn TypeScript and
ArkType before they can describe a Desk, Scope, doctrine, Sprint, or process.
Markdown gives the file a high human floor; Renown supplies addressable
annotations; controlled sentences supply deterministic operational meaning.

### 7.2 “Subset of Markdown” needs a testable definition

Every valid `.rnd` file should render as ordinary Markdown with no custom
renderer. The v1 subset should permit only:

- UTF-8 text;
- ATX headings (`#`, `##`, `###`) with a prescribed hierarchy;
- paragraphs;
- unordered list items using `-`;
- inline code spans for exact strings such as paths and commands;
- ordinary Markdown links, including typed `soverain:` references;
- fenced code blocks for non-executable examples only;
- block quotes for non-executable notes or rationale; and
- Renown v0.9 sequences, tag occurrences, escapes, and meta-trees in prose.

The initial operational subset should reject or ignore semantically:

- raw HTML;
- embedded scripts;
- images as definition values;
- tables as configuration syntax;
- footnote extensions;
- setext headings;
- deeply nested lists;
- executable fenced blocks;
- implicit reference-by-display-text; and
- renderer-specific Markdown extensions.

“Reject” and “ignore” must be field-specific. Unknown content inside a
definition should fail closed rather than disappear. Free guide sections may
retain ordinary paragraphs and approved formatting. The compiler must never
turn a typo in a normative sentence into inert prose without warning.

### 7.3 A conceptual `.rnd` example

The following is proposed syntax, not implemented behavior:

```markdown
# Soverain setup: Personal

This setup keeps ordinary development work local.

## {<Builder ^scope>}

- May read: `src/**`, `tests/**`, `Cargo.toml`
- May write: `src/**`
- May create: `tests/**/*.rs`
- May execute: `cargo test`
- Workspace: [Red tests](soverain:desk/red-tests)

## {<Red tests ^desk>}

- Contains writings: `**/*.{rs,ts,tsx}`
- Where tests are: `failing`
- Revision: `tracked`

## {<Evaluated confidence ^rag-declaration>}

- Atom: `confidence`
- Modifier is: probability in `[0,1]`
- Aggregation: `none`

## {<Test driven development ^doctrine>}

- Guide: Write a failing test before changing behavior.
- Must not execute: `git rebase*`

## {<Repair red tests ^sprint>}

- Spine: [Repair command](soverain:command/repair-red-tests)
- Tissue: Make the smallest change that turns the selected test green.
- Governed by: [Test driven development](soverain:doctrine/test-driven-development)
- Next: [Review repair](soverain:sprint/review-repair)

## {<Fix failing code ^process>}

- Goal: [Test driven development](soverain:doctrine/test-driven-development)
- Substrate: [Red tests](soverain:desk/red-tests)
- Criteria: [Evaluated confidence](soverain:rag/evaluated-confidence)
- Method: [Repair red tests](soverain:sprint/repair-red-tests)
- Scope: [Builder](soverain:scope/builder)
```

The example deliberately separates machine-significant material from free
prose:

- the heading's Renown rag declares the definition kind;
- a fixed list-key grammar declares fields;
- inline code preserves exact strings without making Renown punctuation live
  inside them;
- `soverain:` links are typed references, not guesses from display names;
- `Guide` and `Tissue` values can contain natural language but are data passed
  to a human or agent, not code evaluated by the compiler; and
- permission and execution fields use enumerated sentence forms.

### 7.4 What it means for `.rnd` to specify types

An `.rnd` “type” should be a named, revisioned Soverain definition whose
intension is expressed in the portable predicate/process IR. It is not a Rust
type declaration, a TypeScript conditional type, or an uncompiled English
category.

For example, the `Builder` section above defines a value in the
`CapabilityScope` universe. Its allowed-action extension can be evaluated for
a frozen workspace and policy revision. `Red tests` defines a value in the
`Desk` universe. A same-sort intersection between two Scope definitions is
well typed; an unqualified intersection between `Builder` and `Red tests` is
not. The latter requires the named operation `Restrict resources to`.

This distinction gives `.rnd` the useful parts of a type system:

- named definitions and explicit universes;
- reference-kind checking;
- closed field schemas;
- union, intersection, difference, and refinement where mathematically valid;
- named cross-sort adapters;
- recursive definitions only where a fixed-point rule exists;
- compile-time rejection with locations; and
- runtime revalidation against the frozen environment.

It deliberately excludes arbitrary computation, reflection, mutation during
checking, and implicit conversion based on similar display names. If users
need a new predicate, it enters the versioned IR and all front ends together;
it is not slipped into a prose convention understood by only one client.

### 7.5 Why not let arbitrary natural language define behavior?

The sentence “the builder can probably inspect relevant source” has no stable
denotation. An LLM might translate it differently across model versions,
prompts, or contexts. That is unacceptable for type checking, reproducible
processes, and especially authorization.

Renowkned should instead use three language classes:

| Class | Example | Compiler treatment |
|---|---|---|
| Normative controlled statement | `- May read: \`src/**\`` | Parsed deterministically into IR or rejected. |
| Typed Renown annotation | `## {<Builder ^scope>}` | Parsed by Renown, then consumed by the `.rnd` schema. |
| Free guidance prose | `Make the smallest coherent change.` | Preserved as authored text; never independently grants authority or starts work. |

An AI can help draft or explain `.rnd`, but `soverain check` is the authority on
validity. No model belongs in the compile path.

### 7.6 Parser pipeline

The pipeline should be explicit and source mapped:

1. Validate bytes and record original byte/line coordinates.
2. Parse the permitted Markdown block/inline subset.
3. Apply Renown's Markdown-like host partition and parse Renown only where it
   is live.
4. Validate `.rnd` heading shape and controlled statement grammar.
5. Create unresolved typed definitions with occurrence provenance.
6. Resolve `soverain:` references by namespace and kind.
7. Type-check same-sort operations and named adapters.
8. Validate cycles under relation-specific rules.
9. Lower into canonical versioned IR.
10. Produce diagnostics, a normalized explanation, and a digest; perform no
    external action.

The parser should recover enough to report several diagnostics, but the build
result is all-or-nothing. There is no silent repair.

### 7.7 `.rnd` and Renown v0.9 must remain different layers

Renown v0.9 has one prose construct: the tagged sequence. Tag names are opaque
atoms; modifiers are numeric; Renown does not interpret atoms as policies,
types, paths, or commands. `.rnd` must not retroactively change those rules.

The `.rnd` schema operates above Renown:

- Renown says that `Builder` is a sequence carrying an occurrence of the atom
  `scope`.
- The `.rnd` definition grammar says that a level-two heading in this position
  declares a Scope whose display name comes from that sequence.
- The schema says `May read` accepts path-pattern literals.
- Harkness later evaluates the resulting capability IR.

This preserves Renown's free-interpretation guarantee. In an ordinary note,
`^scope` remains a caller-interpreted annotation. Only the `.rnd` profile and
its explicit position give it declaration meaning.

### 7.8 Compilation, rendering, building, planning, and applying are distinct

Do not overload the existing word `compile` for every transformation.
Recommended commands and contracts are:

| Operation | Input | Output | May mutate external state? |
|---|---|---|---:|
| `renown check` | Renown host document | diagnostics | No |
| `renown compile` | `.rn`/compound `.rn` | stripped host-shaped text | Only explicit output file |
| `soverain check` | `.rnd`, TS-produced IR | typed diagnostics | No |
| `soverain render` | `.rnd` | ordinary Markdown view | Only explicit output file |
| `soverain build` | checked definition graph | signed/digested IR bundle and explanation | Only explicit artifact |
| `soverain plan` | bundle + frozen environment | proposed effects | No |
| `soverain apply` | approved plan | transactional external effects and audit event | Yes |

This distinction follows the earlier Renown-for-code conclusion that stripping
annotations and projecting an agent view are different operations.

### 7.9 Imports and composition

Imports should be typed links or explicit top-level controlled statements, not
arbitrary filesystem includes. A resolver must:

- bind imports to a canonical document identity and content digest;
- record the namespace and requested definition kind;
- detect cycles;
- distinguish local, repository, and user registry layers;
- reject incompatible declarations conjunctively;
- make network imports opt-in and lockfile-pinned; and
- never let a transitive document widen the importing document's authority.

Composition should read naturally while preserving typed operations. Prefer:

```text
Intersect with: [Reviewer](soverain:scope/reviewer)
Restrict resources to: [Red tests](soverain:desk/red-tests)
Governed by: [TDD](soverain:doctrine/tdd)
Then: [Review](soverain:sprint/review)
```

over a universal `And:` whose meaning varies by operand kind.

### 7.10 Generated files and lockfiles

A checked `.rnd` file should be sufficient source. A build may additionally
produce:

- a canonical IR bundle;
- a human-readable normalized explanation;
- a reference-resolution lockfile;
- a source map from every IR field to Markdown/Renown spans;
- a capability summary;
- an effect plan; and
- a digest/signature record.

Generated artifacts should not be edited by hand. The source map is
load-bearing: every policy decision and validation error should be explainable
back to the authored sentence or imported definition that caused it.

## 8. Renown in code and ordinary Markdown

### 8.1 Keep annotations descriptive by default

The proposed interface has three kinds of Renown-bearing input:

1. ordinary Markdown/plain prose;
2. prose regions in TypeScript, JavaScript, Python, and eventually Rust source;
3. `.rnd` configuration documents.

The first two create sequence/rag occurrence graphs and, where supported,
annotation edges to host subjects. They do not become active configuration
merely because they contain `^read`, `^write`, `^scope`, or `^process`.

The third has a declared operational schema. Even there, an ordinary inline
annotation cannot widen authority. Only a typed definition field, accepted
under an authenticated policy layer, can contribute to the requested plan.

This separates:

- **description plane:** authored Renown claims and classifications;
- **evidence plane:** Writ history, signatures, attestations, and generated
  provenance; and
- **authority plane:** Harkness facts and decision procedures.

### 8.2 How Renown annotations use Soverain from code and Markdown

The intended interaction is a typed join, not hidden execution:

```text
Renown occurrence in prose/comment
  -> sequence or attached host subject
  -> selector declared by a trusted .rnd/TypeScript definition
  -> Desk membership, process input, criterion, or run request
  -> frozen plan and normal approval/policy checks
```

For example, ordinary Markdown could contain:

```renown
{<The migration guide lacks a rollback procedure. ^needs-review>}
```

and a source comment could contain:

```typescript
// {<This branch may mishandle an empty token stream. ^needs-repair>}
```

A checked `.rnd` setup can declare that direct targets matching
`^needs-review` enter a review Desk, or that `^needs-repair` creates a run
request for a named repair Process. The occurrence supplies an authored claim
and a target. The trusted setup supplies its operational interpretation. The
Harkness manifest supplies authority. The Sprint engine supplies execution.

Writing the rag alone never starts a command and never grants the writer more
access. This preserves a useful Renown-native interface in code and Markdown
without treating any editable comment as a capability token. An interactive
tool may offer an explicitly approved “run now” action for a matched
occurrence, but that action goes through the same build, plan, and policy path
as every other run.

### 8.3 Code is a host subject, not a Renown sequence

The prior code analysis is correct: opaque program bytes are outside Renown's
semantic prose stream under v0.9. The Rust implementation should maintain two
connected graphs:

```text
host subject graph <-- explicit `annotates` edge -- Renown sequence/rag graph
```

Do not reuse `Sequence.parent` for AST containment or semantic aboutness. A
subject reference contains:

- document identity;
- content revision/digest;
- host profile and version;
- curated host kind;
- half-open byte span;
- source digest;
- syntactic parent where applicable; and
- attachment resolution (`explicit`, `syntactic`, or `unattached`).

Direct-target queries join occurrences to subjects. They do not copy a rag
into the subject and create a second source of truth.

### 8.4 Add a Rust host profile deliberately

Moving the implementation to Rust creates an obvious need for `.rs.rn` and
Renown-aware Rust comments. That profile is not present in v0.9 and must meet
the same H11 bar as every source profile.

It must specify at least:

- `//`, `///`, `//!`, `/* */`, `/** */`, and `/*! */` handling;
- Rust's nested block comments;
- raw strings with arbitrary hash delimiters;
- byte strings, character literals, lifetimes, raw identifiers, and attributes;
- comments inside macro token trees;
- line and byte source maps;
- whether documentation comments are prose despite their observable effect on
  generated documentation and doctests; and
- a conservative failure/divergence policy relative to the chosen Rust lexer.

Program tokens and attributes remain opaque. Ordinary and documentation
comments may be prose, but the profile must repeat v0.9's warning: changing
documentation comments can affect doctests, generated docs, macro consumers,
or other tools. Opaque-byte preservation is not behavioral equivalence.

For code-subject indexing, begin with pre-expansion syntax:

- module/document;
- items and named declarations;
- impl/trait members;
- blocks; and
- statements.

Macro-generated subjects require a separate expansion/provenance model and
should not be silently mixed with source subjects.

### 8.5 Explicit targets for policy-bearing annotations

Adjacency can attach a comment to a function for navigation, but policy,
provenance, and write authority need explicit revision-bound targets. A
formatter can change comment token boundaries or adjacency without changing
the words.

Rules should therefore be:

- syntactic inference is suitable for search and editor hints;
- explicit anchors are required for policy-bearing target selection;
- heuristic rebasing is suitable for history navigation, never automatic
  authority transfer;
- stale anchors fail closed; and
- a writer may narrow its existing authority but may not edit an annotation
  to grant itself more.

## 9. TypeScript compatibility architecture

### 9.1 Use Node-API, not V8-specific bindings

Node's official documentation describes Node-API as ABI-stable across Node
versions and independent of the underlying JavaScript engine. That makes it
the appropriate in-process boundary. A Rust binding layer such as napi-rs can
generate JavaScript/TypeScript-facing wrappers, but its generated output and
the native package matrix still need CI verification.

The TypeScript package should offer two transports:

- **native addon:** pure parsing, IR building, checking, local read-only
  queries, and batch conversion;
- **authenticated local IPC:** daemon-owned indexing, Git/Writ mutation,
  Harkness decisions, process execution, projection, and write-back.

Privileged operations should not be implemented inside the Node addon. An
arbitrary Node process has a large dependency graph and the user's ambient
permissions; it is the wrong place for the Harkness enforcement root.

### 9.2 One schema, generated surfaces

Define the IR schema in one neutral, versioned source and generate or verify:

- Rust serializable types;
- TypeScript declarations;
- `.rnd` field tables and diagnostics;
- JSON Schema only where JSON faithfully represents the type;
- test vectors; and
- protocol documentation.

Never make JSON Schema the whole semantic model: recursive typed relations,
canonical decimals, graph invariants, and authorization rules require more
than structural JSON validation.

Every call should include a protocol/schema version. Rust must revalidate all
input even if TypeScript already checked it.

### 9.3 The ArkType compatibility problem

ArkType is central to the root README's examples, but arbitrary ArkType types
and JavaScript callbacks are not a portable Rust IR. In particular:

```typescript
desk(...).narrow((commit) => /* arbitrary JavaScript */)
```

cannot be transferred safely and deterministically to a Rust daemon without
one of three compromises:

1. execute JavaScript inside the trusted runtime;
2. analyze/compile an unrestricted callback; or
3. reject or isolate it.

The recommendation is:

- preserve declarative ArkType-like object syntax where it maps to the
  portable predicate IR;
- preserve `.and()`, `.or()`, and `.exclude()` when operands share a universe;
- add named adapters for cross-sort composition;
- replace common `.narrow()` callbacks with a closed predicate builder;
- offer a clearly marked `localJsPredicate` compatibility escape hatch only
  for non-portable, non-daemon, non-policy use; and
- never allow an opaque JavaScript predicate to widen Harkness authority or
  satisfy an auditable process invariant.

This is the largest source-level compatibility break in the proposal. Hiding
it would preserve attractive examples while leaving TypeScript as a semantic
implementation language.

### 9.4 Packaging

The npm package needs prebuilt native artifacts for supported OS/architecture
targets, checksum/signature verification, and an explicit unsupported-target
error. Building native code during `npm install` should be a fallback, not the
default experience.

An optional WASM build can support editors, browsers, and read-only checks.
It must not be presented as equivalent to the native daemon: WASM does not by
itself grant filesystem mediation, process isolation, Git ownership, or OS
capability enforcement.

## 10. Security architecture

### 10.1 Threat-model separate components

At minimum, document threats for:

- malformed Renown, Markdown, `.rnd`, source, registry, and IR inputs;
- symlinks, hard links, alternate paths, case folding, and path races;
- untrusted Git repositories, hooks, attributes, filters, and object stores;
- malicious TypeScript callers and native-addon inputs;
- agents attempting scope expansion or hidden-source recovery;
- process output that embeds denied data;
- stale definitions and concurrent edits;
- compromised plugins or external commands;
- resource exhaustion; and
- rollback or replay of signed configuration bundles.

### 10.2 Capability decisions need a complete tuple

Harkness should decide over at least:

```text
(authenticated principal, operation, canonical resource, context,
 policy revision, frozen definition manifest)
```

An incoming graph edge or an inline `^rw(builder)` occurrence is not itself an
authorization decision. It may request, describe, or narrow a grant. Widening
requires an authenticated authority source and explicit conflict/deny rules.

### 10.3 Apply bundles, not live prose

The daemon should never watch arbitrary prose and immediately execute changed
meaning. A safer flow is:

```text
source -> check -> build/digest -> explain -> plan -> approval -> apply
```

The applied bundle records source digests, resolved imports, registry state,
principal, evaluator versions, requested effects, approval, and result. This
turns configuration into an auditable state transition.

### 10.4 Sub-file agent views remain a hard problem

Rust makes the broker safer to implement, but the prior analysis's threat
model still applies. A function-only agent may recover hidden source through
Git objects, compiler errors, source maps, caches, declaration files, tests,
language servers, logs, temporary files, or the network.

Ship the layers in this order:

1. read-only subject indexing;
2. revision-pinned excerpt views;
3. structural views with explicit holes and inclusion manifests;
4. candidate-patch submission;
5. AST-aware, digest-bound write-back through a broker; and
6. only then, a narrowly stated confidentiality or integrity claim supported
   by adversarial tests.

### 10.5 Resource limits are security controls

All parser and evaluator entry points need limits for:

- input bytes;
- nesting depth;
- tag and meta-tag count;
- Markdown block depth;
- definition/import count;
- graph edges and traversal steps;
- diagnostic count;
- regex/glob complexity;
- subprocess CPU, memory, output, file, and time budgets; and
- query result size.

Rust prevents many memory corruptions; it does not prevent a valid program
from allocating until the machine becomes unusable.

## 11. Persistence, indexing, and concurrency

### 11.1 SQLite remains a sensible default

The root README proposes a single local SQLite index. Rust does not change the
underlying product logic: one transactional, inspectable, zero-administration
file is appropriate for one person's local corpus.

Use explicit tables or equivalent records for:

- documents and revisions;
- source regions and profiles;
- sequences and rag occurrences;
- meta-tree edges;
- host subjects and annotation edges;
- definitions and definition revisions;
- typed relations and reverse indexes;
- evaluated extension caches and their dependency digests;
- run manifests, plans, approvals, and events; and
- schema migrations.

Canonical forward relations are authoritative. Reverse navigation is an index,
not a second mutable truth.

### 11.2 Incremental updates need transactional snapshots

For one file change:

1. read and digest the file;
2. partition and parse outside the write transaction where safe;
3. start a transaction and confirm the tracked revision is still current;
4. replace that document revision's derived rows atomically;
5. invalidate caches by dependency digest;
6. commit; and
7. publish a change event after commit.

Queries should see either the old coherent revision or the new coherent
revision, never a mixture. Agent runs use a frozen snapshot even as the live
index advances.

### 11.3 Prefer bounded task ownership to shared mutable global state

A good Rust concurrency model would assign ownership by subsystem:

- file watcher emits debounced paths;
- parse workers produce immutable results;
- one database writer serializes mutations;
- query tasks read snapshots;
- process supervisors own child lifecycles; and
- brokers own temporary workspaces and write-back transactions.

Channels can make those boundaries explicit. This reduces lock complexity,
but the design must still handle backpressure, cancellation, shutdown, and
queue limits.

## 12. Error and explanation design

Diagnostics are part of the API. Each needs:

- stable code;
- severity;
- primary source range;
- related ranges/imports;
- definition and revision IDs where available;
- concise message;
- structured expected/actual data;
- safe suggested action, if deterministic; and
- transport-neutral serialization.

Reserve families, for example:

```text
RN0xx  Renown core
RN1xx  host partition
RND0xx Markdown-subset and definition shape
RND1xx controlled statements and reference resolution
SVA0xx typed IR and composition
HRK0xx capability/policy
WRT0xx revision/provenance
SPR0xx process state
IPC0xx protocol/version/authentication
```

Do not expose Rust panics, backtraces, SQLite strings, or Node-addon failures as
the stable public contract. Untrusted input should result in a diagnostic, not
a panic.

`soverain explain` should answer:

- what definition was built;
- which source statement supplied each field;
- which imports and adapters participated;
- what the frozen extension contains;
- why each resource/action is allowed or denied;
- what information was lost in a projection;
- which guide prose will be shown to an agent; and
- what external effects `apply` would attempt.

## 13. Performance expectations and benchmark plan

### 13.1 Where Rust is likely to help

Likely wins over a Node/TypeScript-only implementation include:

- lower idle runtime overhead for several always-on services;
- tighter ownership of parse buffers and source maps;
- compact enums and IDs in large occurrence graphs;
- predictable cleanup of mappings, files, and subprocess resources;
- parallel parsing without serializing through one JavaScript event loop; and
- sharing one native kernel among the CLI, daemon, Node addon, and optional
  WASM build.

### 13.2 Where language choice may not dominate

SQLite I/O, Git commands, filesystem latency, host parsing, process startup,
hashing, and dependency-closure size may dominate end-to-end time. Crossing
Node-API once per tag would be worse than doing a whole check in JavaScript;
crossing once per document or batch can preserve the Rust advantage.

No README should claim “O(1) independent of corpus size” for returning all
matches. A hash lookup may be expected O(1) to find a posting list; decoding
and returning `k` matches is at least O(k), and cache/storage effects remain.

### 13.3 Required benchmark corpus

Before promising efficiency, build reproducible datasets for:

- clean Markdown with no Renown syntax;
- dense nested sequences and meta-trees;
- TypeScript/TSX, Python, and Rust source comments;
- many small files and a few very large files;
- repeated identical atoms with long posting lists;
- interval/overlap queries;
- large dynamic Desks;
- deep but valid process graphs;
- incremental one-line changes; and
- adversarial inputs near every resource limit.

Compare the Rust core not only with hypothetical TypeScript, but with the
actual TypeScript facade end to end. Users experience install size, startup,
IPC, and serialization too.

## 14. Development and migration plan

Because no implementation exists, “migration” is primarily API and
specification migration.

### Phase 0 — Freeze vocabulary and contradictions

Decide or explicitly defer:

- `Agent` versus `Scope` versus `CapabilityScope`;
- literal primitive isomorphism versus typed common protocol;
- the exact process field mapping (`p-goal`, `p-substrate`, `p-criteria`,
  `p-method`, `p-scope`);
- deny precedence and composition semantics;
- Sprint state, failure, retry, and `next` behavior;
- Writ identity and Git safety boundaries;
- Renown subject attachment;
- registry format; and
- whether the user-facing spelling is permanently “Renowkned.”

Deliverable: architecture decision records and a vocabulary glossary.

### Phase 1 — Specify IR and conformance fixtures

Define the versioned IR, canonical encoding, IDs, diagnostics, expression
language, typed adapters, and source maps. Hand-author fixtures showing
equivalent `.rnd` and TypeScript inputs plus expected IR.

Deliverable: data specification and golden corpus, still no daemon.

### Phase 2 — Implement Renown v0.9 in pure Rust

Implement core parsing, canonical numeric values, inheritance, three query
kinds, declarations, Markdown/plain profiles, and stable diagnostics. Add
property tests, fuzzing, and compile/strip round trips.

Deliverable: trustworthy standalone `renown` CLI/library.

### Phase 3 — Add `.rnd` checking and building

Implement the Markdown subset, definition schemas, controlled sentences,
typed references, IR lowering, normalized explanations, and bundle digests.
Do not apply effects.

Deliverable: `.rnd -> IR` compiler and editor-friendly diagnostics.

### Phase 4 — Add TypeScript compatibility

Generate TypeScript types/builders, add Node-API batch calls, add differential
tests against `.rnd`, and decide the ArkType compatibility subset.

Deliverable: ergonomic npm package with one Rust semantic engine.

### Phase 5 — Build read-only Writ and code-subject indexing

Implement revisioned document identity, SQLite transactions, Git-safe read
operations, host profiles, TypeScript and Rust subject indexes, direct target
queries, and read-only Desks.

Deliverable: useful local knowledge index without enforcement claims.

### Phase 6 — Build Harkness decision and planning layers

Implement principals, operations, canonical resources, deny semantics,
revision-frozen manifests, explanation traces, and effect plans. Keep apply
disabled or manually brokered.

Deliverable: policy simulation and auditable decisions.

### Phase 7 — Add Memore and Sprint execution

Specify process transitions, deterministic spine execution, nondeterministic
tissue as guidance/evaluation input, retry/cancellation, provenance events,
and resource budgets.

Deliverable: resumable process engine whose hard behavior is deterministic.

### Phase 8 — Harden brokers and daemons

Add platform adapters, authenticated IPC, ephemeral workspaces, candidate-patch
write-back, adversarial tests, crash recovery, signed bundles, and upgrade/
rollback behavior.

Deliverable: narrowly scoped enforcement claims supported by evidence.

### Phase 9 — Consider stronger sub-file enforcement

Only after the previous stages work should the project attempt function-level
confidentiality/integrity. This is a separate security program, not a routine
parser feature.

## 15. Test strategy

### 15.1 Front-end equivalence

For every portable definition fixture:

```text
.rnd source -> IR A
TypeScript source/builder -> IR B
expected canonical fixture -> IR C

require A == B == C
```

This is the central protection against semantic drift.

### 15.2 Renown and host-profile conformance

Retain every v0.9 invariant and add fixtures for:

- clean-input identity;
- opaque-byte identity;
- line stability;
- nested/disjoint but never partially overlapping spans;
- occurrence identity and duplicate preservation;
- meta-tree sort separation;
- exact versus overlap selectors;
- declaration monotonicity;
- malformed input with stable locations;
- comments, strings, templates, regexes, docstrings, raw strings, and nested
  Rust comments; and
- formatter round trips.

### 15.3 Type and algebra laws

Property-test same-sort operations where the laws apply:

- meet commutativity, associativity, and idempotence;
- join commutativity, associativity, and idempotence;
- difference behavior relative to an explicit universe;
- serialization round trips;
- canonical decimal equality; and
- no accidental cross-sort operation.

Do not impose those laws on Sprint sequencing or information-losing adapters.

### 15.4 Security and failure tests

Test:

- malformed/cyclic definition bombs;
- parser depth and size limits;
- unauthorized self-grants;
- stale bundle replay;
- scope changes during a run;
- symlink/path races;
- Git hooks and filters;
- alternate access to original sources;
- diagnostics that leak denied code;
- subprocess output and timeout floods;
- daemon restart mid-transaction;
- Node client schema mismatch; and
- native dependency compromise response/rollback.

### 15.5 Cross-platform matrix

At minimum:

- Linux x86-64 and ARM64;
- macOS ARM64 and, while supported, x86-64;
- Windows x86-64;
- supported Node LTS versions;
- case-sensitive and case-insensitive filesystems;
- paths with non-ASCII, spaces, and long components; and
- files edited concurrently by watcher and caller.

## 16. Five languages that could replace both Rust and TypeScript

### 16.1 Interpretation of “replace both”

The retained TypeScript entry point is a compatibility requirement, so no
language can literally remove every TypeScript-facing artifact while
preserving it. This section evaluates a counterfactual: **one language owns
the normative implementation and most first-party tooling, while compatibility
facades may remain generated**. `.rnd` reduces the need for that language to be
the ordinary user's authoring language.

Scores below are directional, not benchmark results. `5` means unusually good
for this project; `1` means a serious weakness. The ordering follows the
criteria in §2, not language popularity.

| Rank | Language | Type model | Memory/security foundation | Native daemon efficiency | DSL/front-end fit | Cross-platform and JS story | Overall judgment |
|---:|---|---:|---:|---:|---:|---:|---|
| — | **Rust** | 5 | 5 | 5 | 3 | 4 | Preferred baseline: strongest total fit if the TS facade stays thin. |
| 1 | **Swift** | 5 | 4 | 4 | 5 | 3 | Closest native, high-level alternative; distribution and non-Apple ecosystem raise risk. |
| 2 | **Kotlin** | 4 | 4 | 3 | 5 | 5 | Best one-language authoring/multitarget story; managed/native runtime trade-offs weaken the daemon case. |
| 3 | **C#** | 4 | 4 | 3 | 5 | 4 | Mature, productive, and deployable with Native AOT; heavier runtime/toolchain and weaker Unix-policy fit than Rust. |
| 4 | **Go** | 3 | 4 | 4 | 2 | 3 | Excellent operations language; weaker modeling and embedded DSL ergonomics make the semantic kernel more stringly or verbose. |
| 5 | **Zig** | 3 | 2 | 5 | 2 | 3 | Superb control and C interop, but manual memory management undercuts the project's security rationale. |

### 16.2 Swift

**Why it is first:** Swift offers algebraic enums, generics, protocols, value
types, structured concurrency, expressive builders/macros, native binaries,
and a concise surface that could plausibly serve both the core and a rich
programmatic DSL. Official Swift documentation states that the language
prevents uninitialized use, use-after-deallocation, and out-of-bounds access
by default, while Swift 6's concurrency model adds compile-time data-race
checking for code within that model.

**Where it could beat Rust:**

- more approachable high-level API and result-builder DSLs;
- automatic reference counting lowers the ownership learning curve;
- strong native performance without a tracing GC; and
- excellent macOS integration.

**Why it does not win here:**

- Linux and Windows server/tooling ecosystems are less central than Apple's;
- ARC can create retain-cycle and reference-count traffic concerns;
- strict concurrency and cross-language interoperability still have escape
  hatches;
- Node/TypeScript packaging is less established than Rust Node-API tooling;
- parser/database/system-service crate breadth is less compelling; and
- Soverain is explicitly Linux-oriented at the enforcement layer.

**Best counterfactual:** choose Swift if the product becomes macOS-first and a
beautiful native authoring/API experience outweighs Linux daemon and npm
distribution risk.

Sources: [Swift memory safety](https://docs.swift.org/swift-book/documentation/the-swift-programming-language/memorysafety/),
[Swift concurrency](https://docs.swift.org/swift-book/LanguageGuide/Concurrency.html),
and [Swift 6 migration/data-race safety](https://www.swift.org/migration/).

### 16.3 Kotlin

**Why it is second:** Kotlin is the strongest credible answer to “one language
for native, JVM, JavaScript, and WebAssembly.” Official Kotlin documentation
supports native binaries through Kotlin/Native, JavaScript/Node through
Kotlin/JS, and browser/standalone directions through Kotlin/Wasm. Its sealed
classes, null safety, coroutines, extension functions, and DSL conventions fit
Soverain's typed-definition authoring unusually well.

**Where it could beat Rust:**

- far easier embedded DSL construction;
- direct JS/Node compilation rather than native-addon wrapping;
- mature JVM libraries and developer tooling;
- a shared language across desktop, server, browser, and mobile; and
- lower contributor learning cost for application developers.

**Why it does not win here:**

- JVM deployments bring a managed runtime and generally higher baseline
  footprint;
- Kotlin/Native has a smaller server/systems ecosystem than JVM Kotlin;
- JavaScript, JVM, Native, and Wasm targets are not one perfectly uniform
  runtime, so target-specific behavior and libraries remain;
- Kotlin/Wasm is still described as beta in current official documentation;
- operating-system mediation and low-level broker work is less natural; and
- a multi-backend design risks recreating semantic drift in platform-specific
  implementations.

**Best counterfactual:** choose Kotlin if Soverain becomes a cross-device
application platform whose rich user interface and shared client code matter
more than minimal always-on daemon footprint.

Sources: [Kotlin/Native overview](https://kotlinlang.org/docs/native-overview.html),
[Kotlin/JS overview](https://kotlinlang.org/docs/web-overview.html), and
[Kotlin/Wasm overview](https://kotlinlang.org/docs/wasm-overview.html).

### 16.4 C#

**Why it is third:** C# has a strong nominal type system, discriminated-model
patterns through records and enums, excellent async support, source generators,
very mature tooling, broad database libraries, and a productive DSL surface.
.NET's Native AOT can produce native applications with no runtime code
generation and a restricted reflection surface, which is attractive for a
hardened daemon.

**Where it could beat Rust:**

- team productivity and debugging experience;
- source generation for IR, TypeScript, schemas, and diagnostics;
- mature cross-platform application and service libraries;
- easier dynamic extension than Rust; and
- strong Windows support.

**Why it does not win here:**

- managed memory and runtime behavior make the smallest predictable daemon
  less straightforward;
- Native AOT imposes trimming, reflection, and dynamic-loading constraints;
- the most ergonomic C# patterns do not always survive AOT unchanged;
- Node/browser interoperability still needs a bridge or WebAssembly-oriented
  application model; and
- low-level Unix mediation has a less natural fit than Rust.

The current C# memory-safety evolution is also a reminder not to equate
managed code with a perfect audit boundary: official proposals discuss gaps
in tracking operations that use unmanaged memory.

**Best counterfactual:** choose C# if enterprise integrations, Windows,
developer throughput, and rich management interfaces become dominant.

Sources: [.NET Native AOT deployment](https://learn.microsoft.com/dotnet/core/deploying/native-aot/),
[Native AOT security features](https://learn.microsoft.com/dotnet/core/deploying/native-aot/security),
and [C# unsafe-evolution proposal](https://learn.microsoft.com/dotnet/csharp/language-reference/proposals/unsafe-evolution).

### 16.5 Go

**Why it is fourth:** Go is extremely strong for small operational teams:
simple native builds, fast compilation, goroutines/channels, good networking,
straightforward cross-compilation, and conventional service code. The official
documentation describes a type-safe CSP-influenced concurrency model and a
managed runtime with a tunable memory limit.

**Where it could beat Rust:**

- simpler contributor model and code review;
- fast builds and excellent single-binary service deployment;
- natural daemon, IPC, watcher, and subprocess supervision;
- easier operational debugging; and
- fewer opportunities for over-abstracted trait/type machinery.

**Why it does not win here:**

- the type system is less expressive for preserving many-sorted graph and
  state-machine distinctions;
- sum types and exhaustive algebraic modeling are less direct;
- embedded declarative DSLs are typically verbose;
- a tracing garbage collector weakens the predictable-footprint argument; and
- WebAssembly/JavaScript integration does not replace TypeScript ergonomics as
  naturally as Kotlin/JS.

Go can absolutely implement Soverain correctly. The concern is not
feasibility; it is how much semantic structure would migrate from types into
conventions, validation code, and generated boilerplate.

**Best counterfactual:** choose Go if delivery speed, operational simplicity,
and daemon reliability outweigh the desire to encode the model deeply in the
type system.

Sources: [Effective Go's concurrency section](https://go.dev/doc/effective_go#concurrency)
and [the official Go garbage-collector guide](https://go.dev/doc/gc-guide).

### 16.6 Zig

**Why it is fifth:** Zig offers exceptional control over allocation, explicit
errors, straightforward C ABI interoperability, native and WebAssembly
targets, and small distributable programs. Its official overview emphasizes
no hidden control flow or allocations and requires callers to handle
allocation failure.

**Where it could beat Rust:**

- simpler C interop and cross-compilation story;
- extremely explicit allocation and control flow;
- small runtime and binaries;
- excellent suitability for a narrow broker or sandbox helper; and
- fewer high-level abstractions between source and machine behavior.

**Why it does not win here:**

- manual memory management directly weakens the strongest security reason for
  leaving TypeScript;
- release modes can disable runtime safety checks;
- the ecosystem for rich parsers, async services, SQLite abstractions, and npm
  native packages is smaller;
- high-level persistent graph and DSL code would require more bespoke work;
- it is a poor replacement for TypeScript's authoring ergonomics; and
- correctness would rely more heavily on project discipline and testing.

**Best counterfactual:** choose Zig for a small, carefully audited enforcement
broker while keeping the higher-level semantic engine elsewhere. That makes
it a useful component alternative, not the preferred whole-stack language.

Sources: [Zig language overview](https://ziglang.org/learn/overview/) and
[Zig language reference](https://ziglang.org/documentation/master/).

### 16.7 Near misses

- **OCaml:** excellent algebraic modeling and parser/compiler construction;
  native and JavaScript routes exist, but cross-platform system integration,
  packaging, and mainstream contributor familiarity are weaker.
- **Nim:** unusually attractive because it targets native C/C++ and JavaScript
  and offers ARC/ORC, but its smaller ecosystem and more permissive unsafe
  surface make it a higher governance risk. Official documentation describes
  ARC/ORC as destructor/move-based while also documenting unchecked low-level
  features.
- **Ada/SPARK:** strongest formal-verification story among plausible native
  candidates, but a major ecosystem, UI, package, and hiring trade-off.
- **C++:** performance and ecosystem are unquestioned, but choosing it would
  abandon Rust's default memory-safety advantage at the most exposed parser
  and daemon boundaries.
- **Gleam:** appealing type safety and BEAM/JavaScript targeting, but not a
  natural low-level filesystem enforcement and native broker language.
- **Scala:** expressive types and JVM/JS/native options, but language/build
  complexity and runtime costs work against a small local daemon.

## 17. Comparative conclusion

Rust wins because `.rnd` removes the requirement that the implementation
language also be the everyday configuration language, while the thin
TypeScript facade preserves ecosystem access. That lets the project optimize
the kernel for correctness, resource use, concurrency, and native enforcement
without asking ordinary users to write Rust.

If `.rnd` did not exist and the entire public API had to be authored directly
in the implementation language, Kotlin would become much more competitive. If
Soverain were macOS-first, Swift could plausibly win. If fast organizational
delivery mattered more than fine-grained semantic types, Go or C# could win.
If the runtime were a tiny broker rather than the whole knowledge graph, Zig
would be compelling.

For the system described in the current repository, the recommended ordering
remains:

```text
Rust core + .rnd + thin TypeScript facade
    > Swift
    > Kotlin
    > C#
    > Go
    > Zig
```

Swift is ranked above Kotlin in the final ordering because the highest-weight
criteria are native safety and long-lived daemon behavior. Kotlin is the
stronger alternative when front-end reach is weighted more heavily. Their
order is therefore sensitive to product direction; Rust's lead is less
sensitive because it is paired with `.rnd` and the preserved TS surface.

## 18. Decisions that should be accepted now

1. Treat the effort as a greenfield reference implementation, not a line port.
2. Make Rust the sole normative semantic and privileged runtime implementation.
3. Keep TypeScript as a thin, generated/verified facade over portable IR.
4. Define `.rnd` as a deterministic CommonMark-compatible subset, not
   LLM-interpreted prose.
5. Make `.rnd` the only Renown-bearing document profile that directly declares
   executable Soverain definitions.
6. Keep ordinary Renown annotations descriptive and unable to self-authorize.
7. Preserve Renown's sequence/rag graph and connect it to a distinct host
   subject graph with typed annotation edges.
8. Replace literal primitive isomorphism with a many-sorted common definition
   protocol and named cross-sort adapters.
9. Freeze all dynamic definitions and policy inputs in a revisioned run
   manifest.
10. Separate checking, building, planning, approval, and application.
11. Isolate privileged operations in an authenticated Rust daemon/broker, not
    a Node addon.
12. Defer strong sub-file security claims until adversarial evidence exists.

## 19. Open questions requiring normative answers

### Renowkned language

1. Is “Renowkned” the permanent spelling, and what does `.rnd` expand to in
   user documentation?
2. Which CommonMark version and exact subset are normative?
3. Are unknown Markdown constructs rejected everywhere or preserved only in
   explicitly free-prose sections?
4. What are the complete controlled statement tables for each definition
   kind?
5. How are multiline field values written without introducing YAML or another
   language?
6. How are imports, namespaces, aliases, lockfiles, and signatures spelled?
7. Does `soverain render` strip Renown syntax, show it, or offer both views?
8. Can one `.rnd` file contain several setups, and how is one selected?

### Type system and compatibility

9. Which ArkType constructs are portable to the canonical predicate IR?
10. Is arbitrary `.narrow()` source compatibility explicitly abandoned?
11. Are cross-sort `.and()` overloads retained as deprecated sugar or rejected
    immediately?
12. What canonical decimal representation preserves Renown exact identity?
13. Which IR changes are backward compatible, and who owns migrations?

### Security and execution

14. What exact conflict and deny-precedence rules govern Scopes?
15. Which principal authenticates a local human edit?
16. What signature or OS credential makes an authority-plane definition
    trusted?
17. May repository `.rnd` files request execution on first checkout, or must
    every new effect be approved?
18. What can a Sprint spine be: a registered command, a signed executable, a
    path, WASM, or something else?
19. How are prompt/tissue outputs validated before they influence a process?
20. What are the precise Linux, macOS, and Windows enforcement claims?

### Renown and code subjects

21. Which Rust lexer/parser defines the `.rs.rn` profile and subject AST?
22. Are doc comments prose by default, given doctest and documentation effects?
23. Is every comment token an implicit annotation, or only explicit Renown
    sequences?
24. What explicit anchor syntax targets a document, declaration, statement, or
    revision-bound range?
25. Which subject IDs may be heuristically rebased for history, and which must
    fail stale?

### Product and operations

26. Is SQLite one database for every primitive or several databases joined by
    immutable IDs?
27. How are daemon upgrades, schema rollback, and corrupt-index rebuilds
    handled?
28. Which Node versions and native targets receive prebuilt packages?
29. What is the no-native-binary fallback experience?
30. Which performance and security thresholds must be met before the README
    may make production claims?

## Final judgment

The Rust proposal is sound and better aligned with Soverain's stated goals
than a TypeScript-centered implementation, provided the project is honest
about what Rust does and does not prove. Rust is a particularly good fit for
the **mechanism**: parsing, indexed graphs, revisioned state, policy decisions,
process supervision, and constrained native brokers. It is not the right
ordinary human configuration language, which is why `.rnd` is an important
part of the architecture rather than a cosmetic format.

Renowkned should be natural-language based in readability, not probabilistic
in execution. Its headings, controlled sentences, inline literals, typed
links, and Renown annotations should compile deterministically to the same IR
as the TypeScript facade. Free prose remains guidance. Typed fields determine
behavior. Authenticated policy determines authority.

The resulting system would have a coherent center:

> One Rust semantic kernel, one versioned many-sorted IR, several faithful
> authoring surfaces, and explicit trust transitions from description to
> evidence to authority.

That design preserves the best intuition in the existing documents—the five
primitives can compose through a common typed protocol—without flattening
their meanings, treating comments as code, treating prose as permission, or
treating memory safety as total security.

## External technical references

- [The Rust Programming Language](https://doc.rust-lang.org/book/)
- [Rust `unsafe` reference](https://doc.rust-lang.org/stable/reference/unsafety.html)
- [Rust behavior not considered unsafe](https://doc.rust-lang.org/reference/behavior-not-considered-unsafe.html)
- [Node-API documentation](https://nodejs.org/api/n-api.html)
- [napi-rs](https://napi.rs/)
- [Swift memory safety](https://docs.swift.org/swift-book/documentation/the-swift-programming-language/memorysafety/)
- [Swift concurrency](https://docs.swift.org/swift-book/LanguageGuide/Concurrency.html)
- [Kotlin/Native](https://kotlinlang.org/docs/native-overview.html)
- [Kotlin/JS](https://kotlinlang.org/docs/web-overview.html)
- [Kotlin/Wasm](https://kotlinlang.org/docs/wasm-overview.html)
- [.NET Native AOT](https://learn.microsoft.com/dotnet/core/deploying/native-aot/)
- [Go garbage-collector guide](https://go.dev/doc/gc-guide)
- [Effective Go: concurrency](https://go.dev/doc/effective_go#concurrency)
- [Zig overview](https://ziglang.org/learn/overview/)
