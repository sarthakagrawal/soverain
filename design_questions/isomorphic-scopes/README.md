# Proposal: isomorphic definitions and composable scopes

**Status:** design proposal, not a normative specification.

**Question:** Are scopes, spectacles, rags, and desks meaningfully isomorphic,
and would structuring them that way help developers?

## Decision

The proposed structure contains a computationally meaningful common core, but
the four types are not literally isomorphic in the mathematical sense.

They should share a **bimodal definition protocol**: every definition has a
stable name and identity, a machine-operable meaning, a natural-language
meaning, provenance, and composition metadata. They should remain distinct
types because their machine meanings have different domains, codomains, and
natural composition laws.

The strongest useful version of the idea is:

> Desks, action rags, and spectacles can be lifted into constraints over a
> common universe of process traces. A scope is the composition of those
> constraints. It limits what resources a process may operate on, what actions
> it may perform, and how it should perform them. The scope is assigned to a
> human or AI agent; it is not the definition of that agent.

This gives developers most of the intended uniformity without claiming that a
resource selector, a noun definition, and an executable method are the same
kind of computation.

## 1. The four proposed definitions

The proposal can be reconstructed as follows.

| Type | Machine-operable component | Natural-language component | Primary denotation |
|---|---|---|---|
| Desk | a function or script that materializes qualifying resources | a definition of which resources qualify | a state-dependent set of resources |
| Rag | rules associated with a compound noun | the noun and its intensional definition | a class of things or occurrences |
| Spectacle | a function or script | guidance suitable for a human or an AI prompt | a method, validator, or transformation |
| Scope | deterministic constraints, guidance, or both | an explanation of the operating boundary | the process traces admitted under that boundary |

There is a real family resemblance. Each definition joins two ways of saying
what something means:

1. a machine channel that can select, classify, execute, or reject; and
2. a language channel that can explain intention to a person or guide an AI
   agent.

This is more than a cosmetic similarity. It supports common tooling for
identity, versioning, provenance, composition, explanation, testing, and
serialization. It does not, by itself, establish isomorphism.

## 2. What an isomorphism claim would require

An isomorphism is not merely the ability to encode two values using the same
object shape. It requires a structure-preserving bijection with an inverse.
For types `A` and `B`, there must be maps

```text
f : A -> B
g : B -> A
```

such that `g(f(a)) = a`, `f(g(b)) = b`, and the operations that matter are
preserved.

That condition does not hold for the proposed types.

### 2.1 A Desk is not generally recoverable from a Rag

A Desk selector may query file metadata, test status, Git history, or an
external index. Turning the Desk into the rag `red-tests` can preserve its
name, its current extension, and a prose definition. It does not provide a
general way to recover the original selector, its performance characteristics,
its failure behavior, or the environment against which it ran.

The selector function is also not itself a compound noun. Its identifier may
be a compound noun, and its returned set may be the extension of that noun,
but the program, the name, and the denoted resource class are three different
objects. Keeping them linked is valuable; treating them as identical is not.

The reverse conversion also fails. A rag defined by natural-language rules
need not have decidable membership and need not range over resources. There is
no total compiler from an arbitrary noun such as `misleading-document` to a
terminating Desk materializer.

A Desk can therefore **induce a resource Rag**, but that map is normally a
lossy projection or a view, not an isomorphism.

### 2.2 A Spectacle is not generally a selector

A function `f : X -> Y` can be represented set-theoretically by its graph, a
subset of `X x Y`. That observation is mathematically correct but insufficient
for the proposed API. Function composition is sequential and usually
noncommutative:

```text
g after f != f after g.
```

Set intersection, by contrast, is commutative. Treating both as the same
`.and()` operation would erase whether two scripts should both validate one
trace, run in sequence, race, or choose between alternatives.

A Spectacle can be lifted into a trace constraint when it is used as a
validator, or into a trace generator when it is used as an executor. Those are
useful interpretations, but the role must be explicit.

### 2.3 Language is not automatically an executable predicate

A natural-language definition or prompt can be ambiguous, incomplete, or
internally inconsistent. Its interpretation also depends on the human or AI
agent reading it. Treating guidance as though it were a Boolean predicate
would make a nondeterministic interpretation look like a deterministic access
control decision.

Conversely, a script can have behavior not faithfully summarized by its prose
definition. Program equivalence is not generally decidable, so Soverain cannot
prove that the machine and language channels mean the same thing in all cases.

The two channels should be paired, versioned, and checked for disagreement
where possible, but neither should silently stand in for the other.

### 2.4 A shared TypeScript shape is representation uniformity

If all four values can be serialized as

```typescript
{
  name: string
  machine: unknown
  language: string
}
```

then their containers are structurally similar. This is useful representation
uniformity, not semantic isomorphism. The `unknown` values still mean different
things and support different operations.

The recommended public claim is therefore **common definition algebra** or
**uniformly composable definitions**, not literal isomorphism.

## 3. The mathematically meaningful common model

Let an action event be a tuple

```text
e = (principal, process, operation, resource, context, result)
```

and let a process trace be a finite sequence of events:

```text
Trace = Event*
```

The principal may be a human, an AI agent, or an automated service. Harkness
does not define the principal. It evaluates whether a trace or proposed event
is admitted by the scope assigned to that principal.

At a fixed context or revision:

- a Desk denotes a set of resources `D`;
- an action Rag may denote a set of operations `A`;
- a Spectacle may generate traces or define a relation `M` over traces; and
- a Scope denotes a set of admitted traces `S`.

One useful scope interpretation is

```text
S(D, A, M) = {
  trace in Trace
  | every resource touched by trace is in D
  | every operation in trace is in A
  | trace satisfies M
}
```

This is where the motivating intuition becomes computationally concrete. Once
each contribution has been lifted into a predicate over the same trace
universe, composing restrictions is intersection:

```text
Ext(S1 and S2) = Ext(S1) intersect Ext(S2)
```

The lift is essential. `D intersect A` is meaningless because resources and
operations inhabit different universes. What composes are their induced trace
constraints, not the raw Desk and Rag values.

The maps into trace constraints are generally not invertible, so this model is
multi-sorted rather than isomorphic. In category-theoretic language, the
interesting objects are the typed maps and the common target, not an assertion
that all source objects are identical.

## 4. Proposed type structure

The four types should share lifecycle metadata while preserving their semantic
sorts.

```typescript
type DefinitionKind = "desk" | "rag" | "spectacle" | "scope"

interface Definition<K extends DefinitionKind, MachineMeaning> {
  readonly id: string
  readonly kind: K
  readonly name: CompoundNoun
  readonly machine: MachineMeaning
  readonly language: readonly GuidanceClause[]
  readonly revision: string
  readonly provenance: Provenance
}

type Desk = Definition<"desk", ResourceSelector>

type Rag<Subject> = Definition<"rag", RuleSet<Subject>>

type Spectacle<Input, Output> = Definition<
  "spectacle",
  Procedure<Input, Output>
>

type Scope = Definition<"scope", readonly TraceConstraint[]>
```

`CompoundNoun` should be a validated identifier or syntax tree, not a claim
that the noun itself executes. The noun names the intension. The machine field
supplies whichever executable interpretation is available.

The machine components should also expose their actual role:

```typescript
type ProcedureRole = "execute" | "validate" | "observe"

interface Procedure<I, O> {
  readonly role: ProcedureRole
  run(input: I, context: Snapshot): Promise<O>
}
```

Without this distinction, composing two Spectacles is ambiguous. Two
validators may be conjoined; two executors usually need an ordered `.then()`;
an observer should not gain authority to change the result.

### 4.1 Use explicit, typed lifts

The first implementation should make conversion to Scope visible:

```typescript
const SourceFiles = desk({
  name: "source-files",
  select: "./select-source-files.ts",
  definition: "Tracked source files, excluding generated output.",
})

const Edit = rag<Action>({
  noun: "source-editing",
  rules: ["read", "write", "create"],
})

const TestDriven = spectacle({
  name: "test-driven-change",
  script: "./verify-red-green-refactor.ts",
  guidance: "Start from a failing test and make the smallest passing change.",
  role: "validate",
})

const Source = scope.resources(SourceFiles)
const Editing = scope.operations(Edit)
const TddMethod = scope.method(TestDriven)

export const TddSourceEditor = scope.all(Source, Editing, TddMethod)
```

This satisfies the desire to build base scopes and compose them. A scope does
not need one large object containing every file kind and permission. Each base
scope is a restriction over one concern, and `scope.all` computes their meet.

An ergonomic overload could eventually accept Desks, appropriate Rags, and
Spectacles directly. It should still expose the inferred lifts in
`scope.explain()` and reject a Rag over the wrong subject type. Hidden coercion
is especially dangerous at an authorization boundary.

### 4.2 Keep principals and scopes separate

Assignment should be a distinct relation among a principal, a process, and a
scope:

```typescript
assign({
  principal: humanOrAiAgent.id,
  process: changeProcess.id,
  scope: TddSourceEditor,
})
```

This separation has practical consequences:

- the same scope can contain a human, an AI agent, or a service;
- one agent can receive different scopes in different processes;
- changing an agent implementation does not silently change its authority;
- provenance can record both the actor identity and the operative scope; and
- scopes can be reviewed without pretending to describe an agent's memory,
  personality, model, competence, or goals.

Soverain manages agents by binding them to processes and enforceable scopes.
It does not define what an agent is.

## 5. Composition semantics

Uniform syntax helps developers only when the operation remains honest about
its meaning.

### 5.1 Narrowing should be the default

For compiled Scopes, `.and()` or `scope.all()` should mean conjunction of
trace constraints. It is associative, commutative, and idempotent at the level
of hard denotation:

```text
(A and B) and C = A and (B and C)
A and B = B and A
A and A = A
```

It is also monotone in the safety direction:

```text
Ext(A and B) is a subset of Ext(A).
```

Union widens authority. It should use a visibly different API such as
`scope.any()` and should be easier to audit than to invoke accidentally.

### 5.2 Partial base scopes need a neutral element

A resource-only scope says nothing about operation or method. During
composition, that omission must mean **no additional constraint on this
coordinate**, not “allow everything” and not “deny everything.” It is the top
element used while constructing a restriction.

At the enforcement boundary, however, an unresolved required coordinate must
fail closed. These two moments must not be conflated:

1. composition treats an absent constraint as neutral; and
2. finalization checks that the resulting scope supplies every authority the
   runtime requires, denying unknown or incomplete decisions.

This is the main implementation subtlety in replacing a large permission
object with composable base scopes.

### 5.3 Guidance is a structured conjunction, not string concatenation

The language half should be stored as an ordered collection of clauses with
identity, source, priority, and applicability. Composition should build a
guidance syntax tree. A later prompt compiler can render that tree for a
particular AI agent or display it to a human.

Blindly concatenating prompts is not commutative, is vulnerable to conflicting
instructions, and cannot guarantee that an AI agent follows the apparent
conjunction. The hard scope always bounds the soft guidance:

> A prompt may guide behavior inside an allowed scope. It may never grant an
> operation that the deterministic scope does not allow.

If two clauses conflict, Soverain should report the conflict or apply an
explicit priority rule. It should not claim that prose intersection resolved
the contradiction.

### 5.4 Spectacle composition needs two operators

For Spectacles:

- `.and()` may mean that multiple validators must accept the same trace; and
- `.then()` means ordered execution of procedures.

Those are different algebras. Preserving the difference helps developers
reason about side effects, retries, failure, and ordering. When a Spectacle is
lifted into a Scope, its role determines which interpretation is legal.

### 5.5 Dynamic Desks require snapshots

A Desk is usually state-dependent:

```text
D(context, revision, time) -> Set<Resource>
```

If a scope checks the Desk at one time and an agent acts after membership has
changed, the system has a time-of-check/time-of-use problem. A scope must bind
to a materialized Desk snapshot or define explicit live-membership semantics.
The scope's explanation and provenance should record the selector revision and
the materialized resource-set revision used for each decision.

## 6. Does this help developers?

Yes, if the shared protocol reduces lifecycle and composition complexity while
the type system preserves semantic distinctions.

### 6.1 Concrete benefits

- **One definition lifecycle.** Desks, rags, spectacles, and scopes can share
  naming, versioning, provenance, imports, registries, and documentation.
- **One explanation surface.** `explain()` can show the machine restriction,
  language guidance, source definitions, lifts, and effective assignment.
- **Small reusable boundaries.** Developers can define source resources,
  editing operations, and test-driven method separately, then reuse their
  intersection across human and AI agents.
- **Static rejection of category errors.** A `Rag<Action>` can constrain the
  operation coordinate; a `Rag<Emotion>` cannot silently become a permission.
- **Uniform testing.** Every definition can provide examples, counterexamples,
  fixtures, and provenance even though its domain-specific tests differ.
- **Safer agent portability.** The same process boundary can be applied to a
  local model, hosted model, human collaborator, or background service.
- **Auditable mixed semantics.** Developers can see which requirements are
  deterministic, which are advisory, and where an AI interpretation was used.

### 6.2 Likely costs and failure modes

- A single generic interface can hide whether a value selects, classifies,
  transforms, validates, or authorizes.
- Overloaded `.and()` can imply algebraic laws that prompts and procedures do
  not satisfy.
- Automatic conversion from natural language to enforcement policy can create
  false confidence at the most dangerous boundary.
- Dynamic selectors make equality, caching, and reproducibility contextual.
- A universal abstraction may produce error messages in terms of framework
  machinery rather than the developer's domain.
- Treating names as executable meanings confuses an identifier with the class
  it denotes.
- If every type is advertised as a Scope, developers may grant authority when
  they intended only to describe or annotate.

The design helps developers when it provides a common protocol plus explicit
adapters. It hurts when uniformity erases kinds.

## 7. Recommended invariants

Before presenting the model as a stable developer abstraction, an
implementation should establish these properties:

1. **Actor separation:** no Scope value is treated as a principal identity.
2. **Monotone narrowing:** `A.and(B)` never admits a trace rejected by `A`.
3. **No soft escalation:** guidance cannot widen deterministic permissions.
4. **Fail-closed finalization:** unknown, failed, or missing required decisions
   deny execution at the enforcement boundary.
5. **Typed lifting:** only definitions over compatible subjects can constrain
   a given trace coordinate.
6. **Stable explanation:** every effective decision identifies the base
   scopes, revisions, snapshots, and rules responsible for it.
7. **Snapshot consistency:** Desk membership used for authorization is
   revision-bound or explicitly live.
8. **Ordered procedures:** sequential Spectacle composition is never confused
   with commutative scope intersection.
9. **Guidance provenance:** composed prompts retain clause boundaries and
   sources.
10. **Principal neutrality:** the same proposed action receives the same scope
    decision whether its principal is human or AI, unless an explicit
    principal constraint says otherwise.

Property-based tests should verify associativity, idempotence, and monotone
narrowing for hard Scope composition. Golden tests should verify explanation
output and prompt compilation. Adversarial tests should target stale Desk
snapshots, selector failure, prompt injection, ambiguous Rag lifting, and
attempted permission widening.

## 8. Recommended implementation sequence

1. Define the shared metadata protocol and distinct semantic kinds.
2. Define `Event`, `Trace`, `TraceConstraint`, three-valued evaluation
   (`pass`, `fail`, `unknown`), and fail-closed finalization.
3. Implement Desk-to-resource-constraint lifting with revisioned snapshots.
4. Implement a small, deterministic `Rag<Action>` vocabulary and its typed
   operation lift. Do not begin with arbitrary natural-language compilation.
5. Implement validator Spectacles and structured guidance clauses.
6. Implement `scope.all`, assignment to principals, and `scope.explain()`.
7. Add ordered executor composition with `.then()` only after validator
   semantics are stable.
8. Consider coercion sugar only after developers can inspect every inferred
   lift and error messages remain domain-specific.

This sequence tests the valuable composition claim without first committing
the system to the stronger and probably false isomorphism claim.

## 9. A mathematician who loves the idea

The idea is lovely because it recognizes that a process boundary is not a bag
of permissions but a meet of independently meaningful constraints. Desks,
action rags, and spectacles live in different fibers, yet each can be mapped
into the lattice of admissible traces. Scope composition is then an honest
intersection, narrowing is an order relation, and assignment connects the
result to a principal without confusing power with identity. The language and
machine channels resemble two interpretations of one named theory: one for
execution, one for explanation. Done carefully, Soverain becomes a small
algebra of institutional knowledge rather than five neighboring utilities.

## 10. A mathematician who hates the idea

Calling these things isomorphic is a category mistake decorated with set
notation. A noun is not a predicate, a prompt is not a proof obligation, a
selector is not a transformer, and a human interpretation is not an inverse
to a program. Everything can be encoded as a set or object record; that fact
explains almost nothing. The proposed uniform `.and()` conceals incompatible
operations—intersection, conjunction, prompt accumulation, and sequential
composition—and invites an authorization system to mistake suggestive prose
for a decidable policy. Keep the four types separate, define explicit maps
between them, and reserve “isomorphic” for the rare occasion when an inverse
actually exists.

## Conclusion

The motivating intuition should be retained and its mathematical claim
narrowed.

Soverain should offer one common definition protocol and one common target for
composition: constraints over process traces. Desks determine candidate
resources, suitable rags classify operations or subjects, spectacles describe
or validate methods, and scopes conjoin their lifted restrictions. Human and
AI agents operate under those scopes but are not defined by them.

That structure is computationally meaningful, useful to developers, and close
to the original intuition. It is better described as a **multi-sorted common
definition algebra** than as a literal isomorphism among all four types.
