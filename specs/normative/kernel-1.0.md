<!-- FROZEN NORMATIVE COPY — kernel-1.0 -->

> **FROZEN NORMATIVE COPY — `kernel-1.0` (v1 implementation contract)**
> Source: `design_questions/five-form-kernel/README.md` at tag `spec-baseline-1.0` · Frozen: 2026-07-27 · ADR-0004
> Conflict resolutions: `specs/normative/CONFLICTS.md` · Decision record: find-tradeoffs `renown-1.0-freeze`
> The source file remains historical; **this copy is the contract**. This path is
> ADR-guarded: changes require an accepted `[ADR-NNNN]` reference (and, from dogfood
> gate D3, a Written unlock commit).
>
> **Amendments applied to the source (normative deltas):**
> 1. The closed Rule DSL is extended with two operators required by Harkness resources
>    and Writ tracking rules: `glob` (pinned **glob-v1** semantics: `**`, `*`, `?`,
>    `{a,b}`; **no** character classes) and `prefix`. Both are total and pure; the
>    document's own fixed-version-glob provision authorizes this.
> 2. The five branded forms (Paper/Book/Rag/Note/Print) are the ONLY sanctioned shared
>    kernel. The refuted full-primitive isomorphism (design_questions/isomorphic-scopes/)
>    must not be reintroduced above this kernel: full primitives remain distinct nominal
>    sorts joined by explicit adapters in `@soverain/soverain-lifts`.

---

# Proposal: the five-form isomorphic kernel

**Status:** design proposal, not a normative specification.

**Forms:** Scope → **Paper**, Desk → **Book**, Rag → **Rag**, Spectacle →
**Note**, Sprint → **Print**.

**Related analysis:** [`Isomorphic definitions and composable scopes`](../isomorphic-scopes/README.md)
concludes that the full primitives are not isomorphic. This proposal does not
reverse that conclusion. It deliberately removes enough expressiveness to
construct a necessary kernel inside each primitive whose five branded forms
really are isomorphic.

## Decision

Adopt one restricted definition form over one shared universe of atomic work:

```text
Form = compound noun + decidable rule + natural-language clause
```

At a fixed snapshot, the rule denotes a finite set of atomic work records.
`Paper`, `Book`, `Rag`, `Note`, and `Print` are distinct brands of exactly this
form. They share the same carrier, rule language, evaluation function, and
Boolean operations. Erasing one brand and applying another is therefore a
structure-preserving bijection with an inverse: a genuine mathematical
isomorphism.

The brands should remain visible in developer APIs because their roles differ.
The isomorphism justifies shared implementation and composition machinery; it
does not imply that a Book and a Note communicate the same intent.

Every full primitive should be constructed with its corresponding form:

```text
Scope      requires a Paper
Desk       requires a Book
Renown Rag requires a Rag
Spectacle  requires a Note
Sprint     requires a Print
```

The full primitives add different capabilities around that common kernel and
remain non-isomorphic.

## 1. The shared universe

The five forms need the same carrier, not merely five carriers that happen to
be encodable as sets. Define a `WorkAtom` as the smallest frozen record on
which all five primitives may make a decision:

```typescript
interface WorkAtom {
  readonly id: WorkAtomId
  readonly process: ProcessId
  readonly resource: ResourceId
  readonly operation: OperationId
  readonly method: MethodId
  readonly before: ContentHash | null
  readonly after: ContentHash | null
  readonly labels: ReadonlySet<LabelId>
  readonly evidence: ReadonlySet<ArtifactId>
}

interface WorkSnapshot {
  readonly id: SnapshotId
  readonly atoms: readonly WorkAtom[]
}
```

A `WorkAtom` is a capability-qualified resource and one proposed or observed
state transition. It is deliberately broader than a file and narrower than an
entire process trace. Longer processes are finite sequences of atoms.

The principal is absent from the atom. A human, AI agent, or service is bound
to a process and Scope separately. This keeps the same Paper usable for
different actors and preserves the distinction between an agent and its
containment boundary.

For snapshot `σ`, let

```text
Ωσ = the finite set of WorkAtoms in σ.
```

Finiteness is the largest expressiveness compromise in the proposal. It gives
every form a computable extension, decidable equality after compilation, and
a common finite Boolean algebra `P(Ωσ)`.

## 2. The common rule language

Arbitrary TypeScript, shell, or natural language cannot be the mathematical
kernel. Arbitrary programs may not terminate, program equivalence is
undecidable, and natural language does not have deterministic truth semantics.

The kernel instead uses one total, pure, canonical query language:

```typescript
type ScalarField =
  | "id"
  | "process"
  | "resource"
  | "operation"
  | "method"
  | "before"
  | "after"

type SetField = "labels" | "evidence"

type Rule =
  | { readonly op: "always" }
  | { readonly op: "never" }
  | {
      readonly op: "eq"
      readonly field: ScalarField
      readonly value: string | null
    }
  | {
      readonly op: "in"
      readonly field: ScalarField
      readonly values: ReadonlySet<string | null>
    }
  | {
      readonly op: "has"
      readonly field: SetField
      readonly value: string
    }
  | { readonly op: "all"; readonly rules: readonly Rule[] }
  | { readonly op: "any"; readonly rules: readonly Rule[] }
  | { readonly op: "not"; readonly rule: Rule }
```

The grammar can grow only with operations that remain total and deterministic.
Globs, ranges, and regular expressions may be added if their versions and
semantics are fixed. Network access, clocks, mutable global state, arbitrary
callbacks, and model calls are outside the kernel.

Calling this a script remains fair: it is a small declarative script compiled
to a total function

```text
evaluate : Rule × WorkAtom -> Boolean.
```

Its extension at a snapshot is

```text
Extσ(rule) = { atom in Ωσ | evaluate(rule, atom) = true }.
```

A full primitive may retain arbitrary scripts outside the kernel. Those
scripts must ultimately materialize or validate a kernel Rule against a named
snapshot before Harkness treats the result as enforceable.

## 3. The common definition form

Each atomic form contains exactly the same data:

```typescript
interface FormAtom {
  readonly noun: CompoundNoun
  readonly rule: Rule
  readonly guidance: NonEmptyText
}

type FormExpr =
  | { readonly op: "atom"; readonly value: FormAtom }
  | { readonly op: "all"; readonly forms: readonly FormExpr[] }
  | { readonly op: "any"; readonly forms: readonly FormExpr[] }
  | { readonly op: "not"; readonly form: FormExpr }
```

The three atomic fields have deliberately modest meanings:

- `noun` gives the form a human-meaningful, addressable name;
- `rule` gives it a deterministic extension; and
- `guidance` explains the intended intension to a human or AI agent.

Guidance is not executable authority. It travels with the rule for
explanation, review, and prompt construction, but it cannot add a member to
the extension. If prose and the rule disagree, enforcement follows the rule
and the disagreement is reported.

Composition retains a structured expression tree. It never concatenates
prompts and pretends that string order is logical conjunction. A prompt
compiler may render the applicable clauses later while preserving their
identities and provenance.

The five public kernel types are nominal brands of `FormExpr`:

```typescript
type Paper = Brand<FormExpr, "paper">
type Book = Brand<FormExpr, "book">
type Rag = Brand<FormExpr, "rag">
type Note = Brand<FormExpr, "note">
type Print = Brand<FormExpr, "print">
```

The Rag keeps the name **Rag**. In this document, `Rag` denotes the restricted
kernel form; `ExpandedRag` denotes the larger Renown object that adds source
occurrences, modification edges, nesting, and meta-rags. The public Renown API
may continue to call the resulting object a rag.

## 4. Proof that the five forms are isomorphic

Let `F` be the set of normalized `FormExpr` values. Define five branded copies:

```text
P = F × {paper}
B = F × {book}
R = F × {rag}
N = F × {note}
T = F × {print}
```

For any two brands `X` and `Y`, define

```text
φX→Y(form, X) = (form, Y).
```

Its inverse is `φY→X`, so the map is bijective:

```text
φY→X(φX→Y(x)) = x
φX→Y(φY→X(y)) = y.
```

All five forms use the same normalized operations:

```text
x ∧ y = normalize(all(x, y))
x ∨ y = normalize(any(x, y))
¬x    = normalize(not(x)).
```

Therefore rebranding preserves the operations:

```text
φX→Y(x ∧X y) = φX→Y(x) ∧Y φX→Y(y)
φX→Y(x ∨X y) = φX→Y(x) ∨Y φX→Y(y)
φX→Y(¬X x)   = ¬Y φX→Y(x).
```

At snapshot `σ`, compilation maps every brand to the same Boolean algebra:

```text
compileσ : F -> P(Ωσ)
compileσ(x ∧ y) = compileσ(x) ∩ compileσ(y)
compileσ(x ∨ y) = compileσ(x) ∪ compileσ(y)
compileσ(¬x)    = Ωσ − compileσ(x).
```

The `id` field makes this compilation extensionally complete for a finite
snapshot: `eq("id", i)` denotes any singleton `{i}`, and finite disjunctions
of singleton rules denote every member of `P(Ωσ)`. The rule language may offer
more concise descriptions, but it can represent every possible kernel set.

Compilation is surjective but not injective: two different rules can denote
the same bitset. Define extensional equivalence at the snapshot by

```text
x ~σ y iff compileσ(x) = compileσ(y).
```

The quotient algebra `F / ~σ` is isomorphic to `P(Ωσ)`. Thus the five syntax
algebras are isomorphic by rebranding, their five extensional quotient
algebras are each isomorphic to the same finite Boolean algebra, and the
rebranding maps commute with compilation. This is a literal
structure-preserving isomorphism, not an analogy based on all software
eventually being representable as sets.

Normalization is important. It must sort and deduplicate commutative terms,
eliminate double negation, and compile against a frozen snapshot to a
canonical bitset. Equality of compiled kernels is then equality of bitsets,
not an attempted proof that two arbitrary programs mean the same thing.

## 5. Interpretation of each form

The common mathematics receives five domain interpretations.

| Form | Necessary interpretation of `rule` | Meaning of `guidance` | What the full primitive adds |
|---|---|---|---|
| Paper | which WorkAtoms are inside the hard operating boundary | why this boundary exists and how to behave inside it | principal/process binding, enforcement, live policy, denial reporting |
| Book | which WorkAtoms project to resources qualifying for the Desk | natural-language definition of the qualifying resources | materialized resource view, history, indexing, metrics, dynamic refresh |
| Rag | which WorkAtoms the compound noun applies to | intensional definition of the noun | source occurrence, target edge, nesting, modifiers, meta-rags |
| Note | which WorkAtoms conform to the Spectacle's method | prompt or human guidance for following the method | arbitrary executor, tools, prompt compilation, conformance evidence |
| Print | which WorkAtoms are valid single Sprint transitions | tissue: judgment about what makes the transition acceptable | ordered execution, state mutation, retry, failure, and `next` |

The interpretations do not change the carrier or evaluator. They determine how
the surrounding primitive obtains candidate atoms, projects accepted atoms,
and acts on the result.

### 5.1 Paper: the necessary core of Scope

A Paper is the smallest extensional Harkness boundary. It accepts or rejects
atomic work without containing agent identity.

```typescript
const SourceEditingPaper = paper({
  noun: "source-editing",
  rule: all(
    eq("operation", "write"),
    inSet("resource", sourceResourceIds),
  ),
  guidance: "Edit tracked source files and nothing outside that set.",
})

const BuilderScope = scope(SourceEditingPaper, {
  principals: [humanDeveloper, codingAgent],
})
```

The full Scope may use dynamic or richer policies, but it must materialize a
Paper before enforcement. `never` yields a valid deny-all Paper; the structure
is necessary even when its extension is empty.

### 5.2 Book: the necessary core of Desk

A Book is the finite, snapshot-bound work list from which Writ projects the
qualifying resources.

```typescript
const RedTestsBook = book({
  noun: "red-tests",
  rule: all(
    has("labels", "test"),
    has("evidence", "failing-test-result"),
  ),
  guidance: "Tests whose latest recorded execution is failing.",
})

const RedTestsDesk = desk(RedTestsBook)
```

The full Desk can rerun a selector and produce a new Book at a new snapshot.
The Book is the reproducible materialization used for a particular decision.

### 5.3 Rag: the necessary core of a Renown rag

The Rag is unchanged in name and reduced to one compound noun, one decidable
membership rule, and one definition.

```typescript
const FailingTestRag = rag({
  noun: "failing-test",
  rule: has("evidence", "failing-test-result"),
  guidance: "A test whose latest recorded execution did not pass.",
})

const FailingTest = expandRag(FailingTestRag, {
  occurrences,
  metaRags,
})
```

Renown remains free to attach the ExpandedRag to sequences and other subjects.
The kernel only guarantees deterministic membership for WorkAtoms in the
current snapshot.

### 5.4 Note: the necessary core of Spectacle

A Note is a validator, not an arbitrary transformer. Its Rule is the restricted
function or script; its guidance is the prompt-facing half.

```typescript
const TestDrivenNote = note({
  noun: "test-driven-change",
  rule: has("evidence", "red-green-refactor-trace"),
  guidance: "Begin with a failing test and make the smallest passing change.",
})

const TestDriven = spectacle(TestDrivenNote, {
  run: "./red-green-refactor.ts",
})
```

The arbitrary `run` procedure belongs to the full Spectacle and is not part of
the isomorphism. It must produce evidence or atoms that the Note can validate.

### 5.5 Print: the necessary core of Sprint

A Print is one admissible state transition with no recursive pointer. It is
the terminal unit from which a Sprint is built.

```typescript
const VerifyPrint = print({
  noun: "verified-change",
  rule: all(
    has("evidence", "tests-pass"),
    has("evidence", "requested-shape-present"),
  ),
  guidance: "Do not advance until tests pass and the requested shape exists.",
})

const Verify = sprint(VerifyPrint, {
  execute: "./verify.ts",
  next: null,
})
```

A full Sprint composes Prints sequentially and adds mutation, retries, failure
behavior, and `next`. Sequential composition is not Boolean intersection and
therefore remains outside the shared kernel.

## 6. Necessity by construction

The requirement should be encoded in constructors rather than left as a
philosophical claim:

```typescript
interface Scope {
  readonly paper: Paper
  // enforcement and assignment structure
}

interface Desk {
  readonly book: Book
  // materialization, history, and metrics
}

interface ExpandedRag {
  readonly rag: Rag
  // occurrences, targets, and meta-rags
}

interface Spectacle<I, O> {
  readonly note: Note
  readonly run?: Procedure<I, O>
}

interface Sprint {
  readonly print: Print
  readonly execute?: TransitionProcedure
  readonly next: Sprint | null
}
```

This makes each form necessary in two senses:

1. the type cannot be constructed without it; and
2. it supplies the minimum extensional decision the primitive must make.

The forms are not claimed to be logically necessary for every imaginable
design of a scope, desk, annotation language, method system, or workflow. They
are necessary invariants of this proposed Soverain architecture.

## 7. What was sacrificed to obtain a true isomorphism

The construction works because it is intentionally smaller than every full
primitive.

- **A fixed finite snapshot.** Kernel membership cannot change while a
  decision is being evaluated. Dynamic definitions produce new versioned
  forms rather than mutating old ones.
- **One shared subject.** Every form classifies `WorkAtom`; it cannot choose an
  unrelated carrier without leaving the isomorphic kernel.
- **A total rule DSL.** Arbitrary Turing-complete scripts, model calls, clocks,
  network results, and hidden state are excluded.
- **Validation rather than generation.** Notes and Prints say which results or
  transitions qualify. Executors live in Spectacles and Sprints outside the
  kernel.
- **No ordering in the algebra.** Boolean conjunction does not mean “then.”
  Sprint ordering and sequential Spectacle execution remain distinct.
- **No prose authority.** Guidance can explain and influence an agent but
  cannot grant access or establish deterministic membership.
- **No principal identity in Paper.** Assignment belongs to the full Scope,
  allowing one boundary to contain different human and AI agents.
- **No Renown graph in the Rag kernel.** Occurrences, target edges, modifiers,
  nesting, and meta-rags belong to `ExpandedRag`.
- **No automatic cross-brand coercion.** The mathematical rebranding maps
  exist, but ordinary application code should use explicit constructors and
  domain names.

These are not incidental limitations. Removing them is exactly what prevents
the full primitives from being isomorphic.

## 8. Computational consequences

For a snapshot with `n` atoms, compile every normalized rule to an `n`-bit
bitset. Then:

- membership is one indexed bit lookup;
- conjunction, union, and complement are word-wise bit operations;
- equality is bitset equality at the same snapshot;
- subset and monotone narrowing are directly decidable;
- hashes can content-address the snapshot, normalized form, and bitset; and
- `explain(atom)` can retain the expression nodes responsible for inclusion or
  exclusion.

The design is computationally meaningful because it buys more than a shared
JSON shape. It supplies one evaluator, normalizer, cache, property-test suite,
set-operation engine, provenance format, and explanation mechanism for all
five forms.

It also makes the boundary of the theorem obvious. Two forms compiled against
different snapshots are not compared until one is rematerialized against the
other snapshot or both are lifted to a common revision.

## 9. Developer-facing recommendation

Expose the five domain names, one common inspection surface, and no implicit
rebranding:

```typescript
form.kind            // paper | book | rag | note | print
form.noun
form.guidance
form.snapshot
form.members()
form.allows(atom)
form.explain(atom)
form.and(otherSameKind)
form.or(otherSameKind)
form.exclude(otherSameKind)
```

Cross-form composition should occur through the full primitives or through an
explicit lift to a Scope. The compiler may share all implementation code while
the type checker prevents accidentally using a Note as a Book.

The helpful developer story is not “everything is secretly everything else.”
It is:

> Learn one small definition language and one composition algebra. Use five
> names that explain which role the same reliable kernel plays.

## Conclusion

The five full Soverain primitives cannot be made isomorphic without erasing
the differences that make them useful. Their necessary reduced forms can be.

`Paper`, `Book`, `Rag`, `Note`, and `Print` should each be a branded
`FormExpr` over the same finite `WorkAtom` snapshot. Their rules compile to the
same Boolean algebra of finite work sets, and rebranding is a bijection that
preserves all kernel operations. Each full primitive must contain its form and
may then add its distinct semantics around it.

This construction earns the word **isomorphic** by paying for it with explicit
limits: finite snapshots, a decidable rule DSL, validator-only kernels,
structured but non-authoritative guidance, and sequencing outside the common
algebra.
