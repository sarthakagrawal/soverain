# Renown for code: design analysis and implementation recommendation

**Status:** exploratory design review, not a normative amendment to Renown.

**Reviewed against:** [`renonw-spec-0.9.md`](../../../renonw-spec-0.9.md),
[`README.md`](../../../README.md), and, where the two documents rely on their
data model or security posture, [`renown-types.md`](../../../renown-types.md)
and [`memore/harkness-unscoped-agents.md`](../../../memore/harkness-unscoped-agents.md).

**Evidence limitation:** this checkout contains specifications and type
sketches, but no executable Renown, Writ, or Harkness implementation that I
could inspect. Accordingly, claims below about the *current specification* are
high-confidence; estimates about implementation effort are architectural
estimates with materially lower confidence.

## Confidence and recommendation labels

This analysis deliberately distinguishes kinds of claims instead of giving
every sentence the same apparent authority:

- **[Spec fact — high confidence]** follows directly from the reviewed v0.9
  text or its companion types.
- **[Inference — medium confidence]** is the consequence I think follows, but
  could change if the unwritten implementation or intended semantics differ.
- **[Recommendation — medium confidence]** is the design I currently prefer,
  with the trade-off stated nearby.
- **[Security claim — high caution]** concerns an access-control boundary;
  these claims require adversarial tests and should not be accepted merely
  because the model is elegant.
- **[Open question — low confidence]** marks a choice for which the present
  documents do not supply enough evidence.

The labels are intentionally frequent. “Straightforward” is especially easy
to overstate when one design crosses a parser, an index, a versioned identity
system, and a security boundary.

## Executive judgment

**[Inference — high confidence]** The central idea is philosophically coherent
and unusually well aligned with Soverain: code, comments, prose, provenance,
work queues, and agent authority can all be viewed through one addressable
annotation graph. A comment can provide a human-readable interpretation of a
code subject; a rag can make part of that interpretation queryable; Writ can
retain its history; and Harkness can consume a selected view.

**[Recommendation — high confidence]** The idea should be pursued, but it
should *not* be specified as “opaque code blocks are already sequences, so let
the existing compiler point comments at them.” Under v0.9, opaque program bytes
are specifically **not sequences and not in the semantic stream**. The safe
implementation is a new host-subject layer:

1. a host parser exposes addressable **subjects** such as a document, function,
   class, statement, or revision-bound source range;
2. comment and prose sequences **annotate** those subjects through an explicit
   edge; and
3. a separate projection operation materializes a least-information view for
   an agent.

This preserves Renown's annotation calculus instead of making host code
pretend to be natural language, and it prevents selective agent views from
being confused with ordinary lossy compilation.

**[Inference — high confidence]** There are really three proposals here, with
very different difficulty:

- Making TypeScript AST nodes addressable and querying rags attached to them is
  a plausible, bounded extension.
- Generalizing Writ desks from files to versioned subjects is a substantial but
  natural data-model extension.
- Enforcing Harkness visibility and write authority at a single-line or
  single-function boundary is a security and information-flow system, not a
  parser convenience. It is the hardest part by a wide margin.

**Bottom line:** a read-only TypeScript prototype is tractable. A trustworthy,
editable, line-scoped Harkness environment is not straightforward even if the
Renown parser work proves small.

## 1. What v0.9 actually says

The intuition motivating this proposal is close to the desired destination,
but it is not a description of the present model.

### 1.1 Opaque code is not an opaque sequence

**[Spec fact — high confidence]** Section 2.1 of v0.9 assigns every host byte
one of three region kinds:

- prose enters the Renown parser;
- exempt text remains in the semantic prose stream but has inert Renown
  punctuation; and
- opaque text is outside the prose stream entirely.

TypeScript and JavaScript program tokens are opaque. Section 4.1 says that a
sequence's text excludes opaque content. H7 says a sequence may span across an
opaque region, but that opaque region contributes no sequence text. G11
guarantees only that its bytes survive compilation unchanged.

Therefore, **“opaque” is a region classification, not a kind of Sequence**.
This distinction is load-bearing: it is how Renown can promise that its core
parser never reinterprets code.

### 1.2 Comments are prose regions, not automatically sequences

**[Spec fact — high confidence]** The TypeScript/JavaScript profile makes line
and block comments *prose*. A sequence still requires `{<` and `>}`. H3 also
combines consecutive line comments into one prose block when only whitespace
and host decoration separate them.

Consequently, these proposed rules are new semantics:

- every block-comment token implicitly becomes one sequence;
- every individual `//` token implicitly becomes one sequence; and
- two consecutive `//` tokens remain distinct even though v0.9 currently
  joins them into one prose block.

The rules are reasonable, but they are not already implied by the source
profile.

### 1.3 A sequence parent is containment, not a general pointer

**[Spec fact — high confidence]** In `renown-types.md`, a text sequence's first
tuple member points to its nearest proper containing text sequence. Graph
invariant 7 requires the child's source span to be strictly contained in the
parent's span, unless the parent is virtual. A rag refines Sequence by using
that position as its modification target.

A leading comment adjacent to a function is not source-contained by the
function. A file-level comment that is “about the file” is not contained by a
filename. Reusing the current parent edge for either meaning would conflate:

- lexical containment;
- semantic aboutness;
- AST containment; and
- rag modification.

Those relations sometimes agree, but they are not identical.

### 1.4 Compilation is not projection

**[Spec fact — high confidence]** `renown compile index.ts.rn` removes Renown
syntax and produces `index.ts` while preserving opaque code bytes. It does not
select a function, compute a dependency closure, redact hidden code, or create
an agent-specific module.

Creating `index.function-fixer.ts` is therefore a second operation. Calling it
“compile” would make the existing compile guarantee ambiguous. This analysis
calls the second operation **projection** or **view materialization**.

### 1.5 Harkness and Writ currently address files

**[Spec fact — high confidence]** The README expresses Harkness `read`,
`write`, and `create` permissions as path globs inside a workspace. Writ desks
are sets/views of writings, and writings are currently text-based documents
represented as files in a Git-backed library.

Neither interface currently supplies a sub-file capability. Adding one means
generalizing the thing being authorized or collected—not merely teaching a
glob parser about `:12`.

## 2. The strongest philosophical reading

### 2.1 The proposal completes a latent Soverain pattern

**[Inference — medium-high confidence]** Soverain's five primitives already
share a common intuition: knowledge is not only content but a process with
scope, provenance, criteria, and method. Code is an unusually important kind
of knowledge-bearing text. Treating code regions as addressable subjects lets
the existing primitives compose more precisely:

```text
host subject          comment/prose           rag                 consumer
-------------         -------------           ---                 --------
function parse()  <-- "assumes UTF-8"  <-- ^assumption(...) -->  query/desk
statement line 42 <-- "Alice wrote it" <-- ^author(alice)    -->  Writ
class Cache       <-- "review needed"  <-- ^review-needed    -->  Harkness
```

The arrows do not all mean the same thing. That is the main lesson of this
review: composition becomes stronger when containment, annotation, evidence,
and authorization remain named relations.

### 2.2 Comments can be interpretations without being truth

**[Recommendation — high confidence]** A code comment should be described as
an **authored interpretation or claim about a code subject**, not simply as
the meaning of the code.

This qualification matters because comments can be:

- explanatory descriptions;
- stale or false descriptions;
- warnings and TODOs;
- examples rather than claims about execution;
- formatter, linter, bundler, type-checker, or coverage directives;
- licenses and provenance notices;
- disabled code; or
- jokes with no operational denotation.

The host profile can deterministically say *which comment token exists* and
may often say *which syntax node it is adjacent to*. It cannot generally infer
what proposition the author intended or whether that proposition is true.
Renown's “caller-supplied interpretation” principle already provides the right
philosophical discipline here.

### 2.3 Code addressability strengthens, rather than weakens, Renown's free interpretation story

**[Inference — medium confidence]** Today a Renown atom is a free symbol and a
caller decides what it means. The same can hold for a host subject. Renown need
not evaluate a TypeScript function to know that a particular annotation was
written about that function. It only needs:

- a stable-enough subject identity;
- a source span at a particular revision;
- a deterministic annotation edge; and
- a record of the rag occurrence and its source.

The compiler remains neutral about program meaning. Static analyzers, agents,
review tools, and humans can supply different interpretations of the same
subject graph.

### 2.4 The boundary of “sequence” should not become “anything on a computer”

**[Recommendation — medium-high confidence]** Renown should resist making
every resource a Sequence merely to obtain uniformity. A process, database
row, network response, binary region, rendered UI element, and AST node all
have different identity and lifetime laws.

A more coherent generalization is:

> A **subject** is an addressable, versioned thing. A **sequence** is an
> authored textual annotation with Renown structure. A **rag occurrence** is
> structured metadata written in an annotation. An explicit edge says which
> subject the annotation is about.

This still gives Soverain a shared graph while keeping its node sorts honest.

## 3. Where the “straightforward” intuition fails

| Intuition | v0.9 reality | Consequence |
|---|---|---|
| Opaque code is already a Sequence. | Opaque bytes are outside the sequence stream. | A new subject/node model is required. |
| A code block is obvious. | “Block” may mean a lexical brace block, AST node, statement, declaration, function body, source line, or arbitrary range. | Each host profile needs a normative target vocabulary. |
| A comment obviously modifies nearby code. | Attachment is often conventional and sometimes ambiguous. | Resolution needs explicit rules and provenance. |
| A comment about the file can be recognized. | “Aboutness” is semantic, not lexical. | Security-relevant file targets must be explicit. |
| One line is a stable unit. | Lines move; one line may contain several AST nodes and one AST node may span many lines. | Line targets must be revision-bound ranges or resolved syntax nodes. |
| Existing upward inheritance can be reused unchanged. | An automatically created module root would inherit every rag and make maximal scope queries return nearly the whole file. | Host-target queries need distinct direct/inherited semantics and scope boundaries. |
| Stripping produces an agent view. | Compilation preserves all opaque code. | Projection needs its own contract and command. |
| A projected file enforces visibility. | The original, Git objects, tests, compiler diagnostics, dependency files, maps, logs, and caches can disclose hidden content. | Harkness needs a mediated workspace and information-flow threat model. |
| An inline `^author` rag proves authorship. | Any permitted writer can type that spelling. | It is a claim unless independently attested. |
| A desk of lines is just a filtered desk. | Git and current Writ identity are file/revision oriented. | Writ needs versioned subject references and materialization rules. |

**[Inference — high confidence]** None of these objections defeats the idea.
They show that the parser is only a small part of it.

## 4. Recommended semantic model

### 4.1 Keep two graphs and connect them

**[Recommendation — high confidence]** Preserve the current Renown sequence
forest and introduce a host-subject forest. Connect them with an annotation
edge. Do not overload `Sequence.parent`.

```text
Host-subject forest                         Renown sequence forest
-------------------                         ----------------------
DocumentSubject(index.ts@revision)
├── FunctionSubject(parse)
│   ├── StatementSubject(if (...))  <-----  CommentSequence("uncertain...")
│   └── StatementSubject(return...)          └── ^confidence[0.6]
└── ClassSubject(Cache)             <-----  BlockCommentSequence("owner...")
                                               └── ^author(alice)

                 <----- means `annotates`, not `contains`
```

This separation preserves three useful invariants:

1. sequence nesting remains laminar and keeps G1 for prose queries;
2. AST containment remains the host parser's tree; and
3. one annotation has one resolved subject target, so direct target queries
   remain canonical even when source spans are merely adjacent.

### 4.2 A deliberately explicit data sketch

The following is a design sketch, not proposed final TypeScript. Comments are
included to make every identity and trust boundary visible.

```typescript
// A subject is not automatically a Renown Sequence. It is something that can
// be addressed by an annotation, desk, or capability at one source revision.
type SubjectRecord = {
  readonly id: SubjectId

  // A path is a display/location property, not durable identity. Files move.
  readonly documentId: DocumentId

  // The revision makes byte ranges meaningful and prevents stale write-back.
  readonly revision: ContentDigest

  // `document`, `function`, and `statement` are semantic host kinds.
  // `range` is a revision-bound escape hatch; it has weaker guarantees.
  readonly kind: "document" | "declaration" | "block" | "statement" | "range"

  // Only syntax subjects participate in host-containment inheritance.
  // A raw range may have no parent because ranges and AST nodes can overlap.
  readonly hostParent: SubjectId | null

  // The original source interval; endByte should use one consistent
  // half-open convention throughout the implementation.
  readonly span: SourceSpan

  // Host-specific kind, such as `FunctionDeclaration` or `IfStatement`.
  // Consumers must not assume different language profiles share these names.
  readonly hostKind: string | null

  // A digest detects stale anchors without storing a second authoritative copy.
  readonly sourceDigest: ContentDigest
}

type AnnotationRecord = {
  readonly sequenceId: SequenceId

  // This edge is separate from lexical Sequence.parent containment.
  readonly subjectId: SubjectId

  // Explicit targets are suitable inputs to policy after authorization.
  // Syntactic targets are useful for navigation but remain inferred facts.
  readonly resolution: "explicit" | "syntactic" | "unattached"

  // The exact host rule and version make re-indexing reproducible.
  readonly resolver: string

  // The token span records where the claim was actually written.
  readonly commentSpan: SourceSpan | null
}
```

**[Recommendation — medium confidence]** The persisted model may still share a
common base interface among subjects, sequences, and rags. It should not erase
the distinctions above merely to keep the existing three-element tuple.
Changing a tuple is cheaper than encoding two meanings in one edge forever.

### 4.3 Define host-target queries separately

**[Recommendation — high confidence]** Preserve existing `--written`,
`--scope`, and `--inspect` behavior for prose sequences. Add a direct subject
query rather than changing their meaning under source profiles.

Conceptually:

```text
query --written  : return the annotation sequence where a rag was typed
query --target   : return the host subject directly annotated by that sequence
query --scope    : retain the existing prose-containment answer
query --containing-code=<boundary> : optionally walk host AST ancestors
```

The name `--containing-code` is illustrative, not a syntax recommendation.
The important point is that direct attachment and inherited code scope answer
different questions.

**[Recommendation — high confidence]** A direct target query should be a join,
not a copied rag occurrence. If comment annotation `a` points to subject `h`,
then a selector matching the full rag multiset of `a` returns `h` together
with the original contributing occurrences and their source spans. The rag
remains written on the annotation sequence; it is not duplicated into the code
subject's direct-rag list. This preserves occurrence identity and answers both
“where was the claim typed?” and “what code was the claim about?” without two
sources of truth.

**[Inference — high confidence]** Automatically applying current maximal
scope semantics to a complete AST would be surprising. A line annotation
would propagate to its statement, block, function, class, and document; the
maximal result would often be the entire document. Harkness should therefore
consume **direct targets or an explicitly declared closure**, never an
unqualified maximal ancestor.

### 4.4 A document target is an identity, not a document name

**[Recommendation — high confidence]** A top-level natural-language sequence
may default to the enclosing `DocumentSubject`. That subject should be
identified by a Writ/Renown `DocumentId` plus revision, with the filename only
as display metadata.

The `DocumentSubject` is distinct from v0.9's virtual document root. The
virtual root can remain excluded from sequence inheritance and ordinary query
answers; the addressable subject is reached only through the explicit
annotation relation. This avoids making every rag in a document automatically
describe the whole document.

Two files can have the same name, a file can be renamed, and a path can be
reused for unrelated content. “Point to the document name” is convenient prose
but not a sufficient persisted identity.

**[Recommendation — high confidence]** A source comment that is about the
whole file needs an explicit file-target marker. No parser can reliably infer
the author's aboutness from natural language. A header position can provide an
editor suggestion, but not an authoritative attachment.

## 5. Comment identity and attachment

### 5.1 The proposed token rule is implementable, with one major collision

**[Inference — high confidence]** A host lexer can expose these identities:

- one `/* ... */` or `/** ... */` token becomes one implicit comment sequence,
  regardless of its physical line count;
- each `// ...` token becomes one implicit comment sequence; and
- consecutive line-comment tokens remain separate.

This precisely realizes the desired distinction between one multi-line
comment and several individual comments.

The collision is v0.9 H7: an explicit `{< ... >}` sequence may currently open
in one comment block and close in another. Implicitly wrapping each comment
token can partially overlap such a span, violating laminarity.

**[Recommendation — medium-high confidence]** For code-subject profiles, make
each comment token an annotation boundary and prohibit an explicit Renown
sequence from crossing it. This sacrifices cross-comment spans but yields the
simple rule the proposal wants and removes refactor-fragile attachment. It is
effectively the “strict block-bounded source mode” already listed as an open
question in v0.9 §14.

**Alternative — medium confidence:** keep H7 unchanged and represent implicit
comment identity outside the Sequence forest as an `AnnotationRecord`. This is
more backward compatible but weakens the literal statement that every comment
is itself a Sequence.

### 5.2 Physical comment spelling becomes semantic

**[Inference — high confidence]** Under the proposed rule, changing:

```typescript
// First observation.
// Second observation.
```

to:

```typescript
/* First observation.
 * Second observation. */
```

changes two annotation sequences into one. A formatter or documentation tool
could therefore alter query results, desk membership, or an agent's projected
context without changing the words.

**[Recommendation — high confidence]** Treat this as an intentional semantic
choice, publish formatter conformance tests, and never let inferred comment
grouping directly grant authority. If format invariance is more important than
token-level identity, explicit sequence delimiters or stable annotation IDs
should override physical comment form.

### 5.3 Attachment needs deterministic precedence

**[Recommendation — medium confidence]** A TypeScript-only experimental
profile could apply rules in this order:

1. An explicit subject anchor wins and records `resolution: explicit`.
2. A trailing comment on a statement's line attaches to that statement.
3. An adjacent leading JSDoc comment attaches to the following declaration.
4. An adjacent leading non-JSDoc comment may attach to the following statement,
   but records `resolution: syntactic`.
5. A comment inside a block with no unambiguous neighbor remains unattached.
6. A file target is never inferred for policy or provenance purposes.

The exact blank-line, decorator, overload, semicolon, JSX, and nested-expression
rules need golden tests. TypeScript's own parser should supply syntax ranges;
a regular-expression attachment pass would not satisfy v0.9's host-profile
safety posture.

**[Open question — low confidence]** The concrete spelling for an explicit
target is not determined by v0.9. A reserved host directive is more honest
than pretending an ordinary rag name is already a source selector. For
example, the following is illustrative only:

```typescript
// @renown-target next:statement
// {<Alice authored the following return. ^author(alice)>}
return scan(input)
```

The comments explain why two syntactic layers appear: `@renown-target` is a
deterministic host-addressing instruction; `{<...^author...>}` remains the
portable Renown annotation language. A final syntax should avoid making those
two physical line comments accidentally become unrelated annotations.

### 5.4 “Natural interpretation” is a user experience, not a parser theorem

**[Recommendation — high confidence]** Editors can make the model feel
natural by showing a comment's resolved target, warning when it is unattached,
and offering “attach to function/file/statement” actions. The persisted graph
must nevertheless record the rule that made the attachment. Naturalness
should be an interface property built on explicit semantics.

## 6. What counts as a code block?

### 6.1 Start with a curated AST spine

**[Recommendation — medium-high confidence]** Do not index every compiler AST
node in the first version. Many nodes share spans, synthetic nodes have no
useful source interval, and expression-level nodes produce a graph too fine
for humans or desks.

A TypeScript MVP should expose a curated, properly nested target vocabulary:

- document/module;
- import and export declarations;
- named declarations (function, class, interface, type, enum, variable);
- class members;
- lexical blocks; and
- executable statements.

This vocabulary is broad enough for function-level agents and statement-level
authorship. Expression nodes can be added only when a demonstrated use case
requires them.

### 6.2 A source line and an AST node are different coordinate systems

**[Inference — high confidence]** Lines partition a file. AST nodes nest by
syntax. The two families can partially overlap: one statement spans several
lines, while one line may contain several statements. Combining both into one
containment forest would violate the laminar hypothesis behind canonical scope
answers.

**[Recommendation — high confidence]** Use AST subjects for semantic scope.
Offer an exact line or byte-range subject only as a revision-bound direct
target with no automatic containment inheritance. Its identity should include:

- document ID;
- source revision/content digest;
- half-open byte range;
- selected text digest; and
- host profile version.

“Line 42” may be displayed to a user, but it is not durable identity.

### 6.3 Stable identity is necessarily qualified

**[Inference — high confidence]** No local AST key remains stable across all
renames, moves, duplicate functions, formatting changes, and refactors. A
practical node anchor can combine syntax path, declaration name/signature, and
content digest, then report whether it was exactly or heuristically rebased.

**[Recommendation — medium confidence]** Permissions and write-back must use
exact revision-bound identities. Heuristic rebasing is suitable for search and
history navigation, not for silently transferring authority to new code.

## 7. Authorship and confidence

### 7.1 An authorship rag is a claim, not provenance by itself

**[Security claim — high caution]** This annotation:

```typescript
// {<Authorship assertion for the next statement. ^author(alice)>}
return scan(input)
```

proves only that the bytes `^author(alice)` were present in an indexed source
revision. If Bob or an agent could edit the comment, they could make the same
claim. Renown validates syntax and records occurrence provenance; it does not
authenticate Alice.

**[Recommendation — high confidence]** Distinguish at least:

- `authorship-claim`: authored inline, possibly disputed;
- `last-modified-by`: derived from a Writ/Git event;
- `attested-author`: backed by an authenticated actor and signed event; and
- `generated-by`: points to an agent/tool execution and input manifest.

The display can still say “author,” but policy must know the evidence class.
Verified provenance is best stored in an append-only or signed sidecar and
projected into Renown queries, rather than trusting mutable inline text as its
own proof.

### 7.2 A line can have several legitimate authorship relations

**[Inference — high confidence]** Git-style last-touch blame, original
authorship, conceptual authorship, generated authorship, reviewer approval,
and copied-source attribution answer different questions. Merges and code
generation make a single owner especially misleading.

Renown's refusal to collapse duplicate rag occurrences is helpful here. A
line or statement can retain several evidence-bearing occurrences without an
implicit winner. Any reduction to “the author” belongs to a named Writ policy.

### 7.3 Confidence must name the proposition

**[Recommendation — high confidence]** `^confidence[0.7]` attached directly to
a function is under-specified. It could mean confidence in correctness,
security, performance, documentation accuracy, test coverage, or the comment's
own claim.

Prefer a judgment occurrence whose meta-rags state assessor and time, for
example conceptually:

```renown
{<The function is correct for UTF-8 input.
  ^correctness(confidence[0.7],assessor(alice),as-of(revision-abc))>}
```

The spelling of revisions would need to respect Renown's atomic-name grammar;
the example is conceptual. The important design point is that confidence
qualifies a proposition, not undifferentiated code bytes. v0.9 §5.3 already
requires a probability dimension to document what event or judgment it is
about.

## 8. Harkness: from file permissions to subject capabilities

### 8.1 The valuable idea is least knowledge, not merely smaller files

**[Inference — high confidence]** Letting an agent see only one function can
reduce accidental edits, prompt distraction, and disclosure. Letting it see
the function plus intentionally selected imports, types, and callees creates a
declarative context boundary. This is a strong extension of Harkness's
fail-closed philosophy.

It also enables a useful experimental distinction:

- **context-complete agent:** receives a declared dependency closure and is
  expected to produce executable changes;
- **logic-blindfolded agent:** sees only local logic and is asked to find
  internal inconsistencies without relying on broader context.

The second agent's inability to decide whether the code works in the module is
not a defect if that epistemic limitation is the explicit purpose of the
agent. Its output should be a review or candidate patch, not an unqualified
correctness claim.

### 8.2 Do not generate a sibling source file as the security boundary

**[Security claim — high caution]** A file named
`index.function-fixer.ts` beside `index.ts` is liable to be picked up by
`tsconfig` globs, tests, formatters, bundlers, editors, or Git. It also does not
prevent the agent from reading `index.ts` by another path if the original
workspace remains mounted.

**[Recommendation — high confidence]** Preserve the existing command meaning:

```text
renown compile index.ts.rn  -> index.ts       # full code, annotations stripped
renown project ...          -> mediated view  # selected subjects and manifest
```

The projected view should live in an ephemeral Harkness-controlled workspace
or virtual filesystem, not in the source tree. Keeping the original relative
path inside that view is often better for module resolution than inventing a
sibling filename.

### 8.3 Projection has at least three modes

**[Recommendation — medium confidence]** Name the requested guarantee because
no one output can maximize isolation, fidelity, and executability:

1. **Excerpt view:** selected bytes plus locations. Highest fidelity and
   simplest isolation; usually not parseable as a module.
2. **Structural view:** selected AST nodes; hidden bodies become explicit
   holes, while selected signatures/imports can remain. Useful for agents but
   not necessarily executable.
3. **Compilable facade:** selected code plus generated declarations/stubs and
   a controlled dependency closure. Most useful for testing and by far the
   easiest to mistake for the real program.

Every view needs a machine-readable manifest explaining each included subject,
its original revision/range, and why it entered the closure. Generated stubs
must be visibly marked so an agent cannot confuse them with implementation
evidence.

### 8.4 Dependency inclusion is a policy lattice

**[Inference — medium-high confidence]** “Relevant imports/classes/other
dependent code” is not one closure. Plausible closures include:

- lexical parents;
- imported type signatures;
- imported implementations;
- called functions;
- referenced values and constants;
- tests mentioning a symbol;
- control-flow predecessors/successors;
- data-flow dependencies; and
- comments attached to any included subject.

**[Recommendation — medium confidence]** Define named closure policies such as
`local-only`, `types`, `static-dependencies`, and `test-context`. A Harkness
agent type can intersect these with explicit Renown targets. The projection
manifest should identify which policy included each extra subject.

### 8.5 Read and write require different enforcement

**[Security claim — high caution]** Read-only projection is not sufficient for
safe editable projection. A write-back broker should:

1. bind the view to the original document digest;
2. parse the proposed output with the same host parser version;
3. compute an AST-aware change set;
4. reject changes outside authorized subject identities;
5. reject policy/target annotations the agent is not allowed to alter;
6. apply the patch transactionally only if the original revision still
   matches; and
7. re-run Renown and host validation before accepting it.

Raw line-offset patching is too weak because an edit can move delimiters,
change attachment, or cause a formerly local annotation to target a broader
node.

### 8.6 The information-flow boundary is larger than source files

**[Security claim — high caution]** A genuinely function-scoped agent must be
prevented from recovering hidden source through:

- `.git` objects and history;
- source maps and build caches;
- compiler and test diagnostics that quote hidden code;
- declaration files or generated output;
- language-server navigation;
- unrestricted commands such as `git show`, `find`, or compiler tracing;
- sibling processes, logs, and temporary files; and
- network services that can access the original workspace.

This does not mean the feature is impossible. It means its strongest claim is
an information-flow claim requiring a threat model. A convenient context view
may ship earlier, but it should not be described as a security boundary.

### 8.7 Inline annotations must not self-authorize

**[Security claim — high caution]** The README's document-local permission
tags already demand care. With code-granular targets, an agent that can edit
the annotation defining its own scope might move its target from a function to
the file or add `^rw(agent)`.

**[Recommendation — high confidence]** Inline policy should be monotone in the
safe direction:

- untrusted document annotations may **narrow** an externally established
  capability;
- widening requires a trusted, authenticated policy layer or approval; and
- the active policy is frozen to a source revision for the duration of a run.

This mirrors Harkness's existing “unscoped grants nothing” decision. A
document should not become ambient authority merely because it describes a
larger scope.

## 9. Writ desks over subjects

### 9.1 The generalization is conceptually clean

**[Inference — high confidence]** A desk is already described as a typed view
over writings. The natural extension is for a desk to contain versioned
`SubjectRef` values in addition to whole-document `WritingRef` values.

Conceptually, not as a final API:

```typescript
const LowConfidenceCode = desk({
  // `subjects` announces sub-document granularity explicitly.
  subjects: "code:statement | code:declaration",

  // Direct targeting avoids accidentally returning every containing module.
  renown: {
    query: "dimension confidence overlaps [0,0.5]",
    relation: "target",
  },

  // Membership is evaluated at a specific Writ revision.
  revision: "tracked",
})
```

This could support review queues such as “all correctness claims below 0.7,”
“all generated functions not yet human-attested,” or “all statements whose
assumption annotations changed since the last release.”

### 9.2 A subject desk is not just a list of paths

**[Recommendation — high confidence]** A desk member should carry:

- document ID and path-at-revision;
- revision;
- subject ID, kind, and source span;
- the query occurrences that caused membership;
- attachment resolution status;
- materialization mode; and
- a stale/rebase status when the document changes.

Git continues to version files; the Writ index supplies the subject view over
each revision. This avoids pretending Git independently commits a line as a
file-like object.

### 9.3 Dynamic desks create time-of-check/time-of-use questions

**[Security claim — high caution]** If editing a confidence rag removes a
function from a desk, does a running agent lose the function immediately? If
an edit moves a statement, does its permission follow the heuristic anchor?

**[Recommendation — high confidence]** Freeze every agent's desk membership to
an input revision and manifest. Recompute after the run; do not mutate the
agent's live authority in response to its own edits. This creates an auditable
before/after transition instead of a moving security boundary.

## 10. Implementation difficulty

The scale below is relative:

- **Small:** localized implementation with few new invariants;
- **Medium:** several components and substantial conformance testing;
- **Hard:** cross-component semantics, migrations, or host-specific behavior;
- **Very hard:** adversarial security or bidirectional source transformation.

| Component | Difficulty | Confidence in estimate | Why |
|---|---:|---:|---|
| Preserve ordinary `.ts.rn` stripping | Small | High | It remains the existing opaque-byte contract. |
| Lex one implicit sequence per comment token | Small–Medium | Medium | Token boundaries are available, but H7/cross-comment behavior must change or be sidecarred. |
| Parse TypeScript and index a curated AST spine | Medium | Medium | One host, read-only, with official parser ranges is bounded. |
| Define stable-enough subject IDs across revisions | Hard | Medium | Exact IDs are easy; safe rebasing across refactors is not. |
| Deterministic comment-to-node attachment | Hard | Medium-high | Common cases are easy; complete, formatter-stable rules are not. |
| Add direct host-target queries and indexes | Medium | Medium | The data join is conventional once semantics are fixed. |
| Add equivalent Python/JSX/TSX profiles | Hard | Medium | Each language has different comment, docstring, and AST boundaries. |
| Generalize Writ desks to versioned subjects | Medium–Hard | Medium-low | The conceptual model is clear; storage, history, codegen, and UI are unknown. |
| Build a read-only excerpt/structural projection | Medium–Hard | Medium | Feasible without claiming executability or security completeness. |
| Build a compilable dependency-closed projection | Hard | Medium-low | Closure and faithful stubbing are host- and build-system-dependent. |
| Validate and map edits back to original subjects | Very hard | Medium | Requires AST-aware transforms, stale checks, and conflict handling. |
| Enforce line/function secrecy against a hostile agent | Very hard | High | OS permissions are file-grained and indirect disclosure channels are numerous. |
| Make inline authorship cryptographically trustworthy | Hard | Medium | Requires authenticated Writ events or signatures, not only Renown syntax. |

**[Inference — high confidence]** The narrow parser operation that inspired the
proposal may indeed be relatively straightforward. The complete user story is
not. The dominant work lies in semantic identity, projection, write-back, and
enforcement.

## 11. A staged implementation that preserves the good intuition

### Stage 0 — Specify subjects without changing compilation

**[Recommendation — high confidence]** Add a design amendment defining:

- `SubjectId`, `SubjectRecord`, and revision identity;
- the curated TypeScript target vocabulary;
- a separate `annotates` edge;
- direct target-query semantics;
- comment token boundaries and attachment status; and
- the rule that ordinary compile output remains unchanged.

Golden fixtures should contain source, host partition, AST subjects, comment
sequences, attachment edges, rag graph, compiled bytes, and query results.

### Stage 1 — Ship a read-only TypeScript indexer

**[Recommendation — high confidence]** Index subjects and annotations without
giving them any authorization meaning. Expose editor navigation and a command
that answers “which subject does this comment annotate?”

This stage tests whether the comment model feels natural before it becomes a
security dependency.

### Stage 2 — Add direct subject desks

**[Recommendation — medium-high confidence]** Let Writ materialize query
results as a manifest of subject references. Keep the output read-only and
revision-pinned. Measure stability under formatting, renames, and ordinary
refactors.

### Stage 3 — Add Harkness read-only structural views

**[Recommendation — high confidence]** Create ephemeral mediated workspaces
with explicit holes and inclusion manifests. Call them *views*, not secure
line-level sandboxes, until leakage tests support the stronger name.

### Stage 4 — Add candidate-patch write-back

**[Recommendation — high confidence]** Accept a proposed change, validate it
against authorized AST subjects, and require a broker or human to apply it.
This delivers useful function-fixer agents without initially granting direct
writes to the source workspace.

### Stage 5 — Make a narrowly stated enforcement claim

**[Security claim — high caution]** Only after adversarial tests should
Harkness claim sub-file confidentiality or integrity. State exactly which
commands, artifacts, diagnostics, history, and network channels the claim
covers.

## 12. Minimum conformance and adversarial tests

**[Recommendation — high confidence]** The feature should not enter the
normative profile without fixtures for at least these cases.

### Comment segmentation

- adjacent `//` comments become distinct annotations;
- one multi-line `/* */` remains one annotation;
- JSDoc gutter stripping preserves exact source mapping;
- a formatter conversion between the two forms produces a visible semantic
  diff; and
- an explicit sequence crossing comment-token boundaries either fails with a
  stable diagnostic or has a precisely documented sidecar representation.

### Attachment

- leading, trailing, detached, and inline comments;
- blank lines and decorators;
- overload signatures and their implementation;
- comments between `if`/`else`, `try`/`catch`, and chained expressions;
- imports, exports, JSX/TSX, template interpolations, and regex literals;
- file directives, source-map comments, coverage directives, and licenses;
- an explicit target overriding an inferred target; and
- ambiguous comments remaining unattached rather than guessed.

### Subject identity

- formatting-only edits;
- inserted lines before a subject;
- rename, move, duplicate, split, and merge refactors;
- identical sibling statements;
- a stale projected view attempting write-back; and
- a line range that no longer has the same digest.

### Compilation

- opaque source bytes remain byte-identical;
- line count remains stable;
- annotations and subject indexes do not affect host tokenization;
- malformed host syntax fails conservatively; and
- the old profile's clean-input guarantees remain valid.

### Harkness enforcement

- attempts to read the original path, `.git`, maps, caches, declarations, and
  generated output;
- compiler/test diagnostics that quote denied source;
- attempts to change a target annotation to a wider subject;
- attempts to add a self-granting permission rag;
- symlink, alternate path, hard-link, and path traversal attempts;
- stale-policy and concurrent-edit races; and
- a patch that changes only permitted bytes but changes the AST so that its
  semantic effect escapes the permitted subject.

## 13. Further ideas enabled by the proposal

### 13.1 Context manifests as explanations of agent knowledge

**[Inference — medium-high confidence]** A projected agent view can carry a
proof-like manifest:

```text
subject: parseHeader()
included-because: direct ^fix-function target
revision: abc...
dependencies:
  Token: referenced type under closure policy `types`
  scan(): direct callee under closure policy `static-dependencies`
excluded:
  network client body: outside policy
```

This turns prompt context from an opaque bundle into inspectable provenance.
The same manifest can later explain why an agent did not know something.

### 13.2 Epistemic test agents

**[Inference — medium confidence]** Deliberately restricted agents can become
evaluation instruments. Give several agents different context closures, ask
the same question, and compare their conclusions. Renown subject manifests
make the experiment reproducible. This is stronger than merely shortening a
prompt because the denied context is explicit and auditable.

### 13.3 Semantic review queues

**[Inference — high confidence]** Subject desks can express queues that files
cannot:

- public functions with no attached contract;
- statements carrying a low-confidence correctness judgment;
- generated code not yet human-reviewed;
- security-sensitive branches whose assumptions changed;
- code attributed only by an unauthenticated claim; and
- comments whose inferred target changed after formatting or refactoring.

### 13.4 Relationship vocabularies beyond “modifies”

**[Recommendation — medium-high confidence]** Once comments point to subjects,
one relation will be too weak. Useful authored relations include:

- `documents`;
- `claims-about`;
- `assumes`;
- `justifies`;
- `tests`;
- `contradicts`;
- `generated-from`;
- `reviewed-by`; and
- `supersedes`.

Renown should store relation atoms without pretending to evaluate them. A
registry can constrain which relations admit capability or provenance
interpretations.

### 13.5 Confidence as a time series over code history

**[Inference — medium-high confidence]** Because Writ retains revisions, a
confidence judgment need not overwrite its predecessor. A desk could ask:

- which subjects lost confidence after a failing test;
- which assessments are stale relative to the current source digest;
- which agents are calibrated on later outcomes; or
- which statements repeatedly oscillate between low and high confidence.

This is a better fit for v0.9's “preserve occurrences, never implicitly pool”
rule than a single mutable confidence field.

### 13.6 Capability-safe refactoring as a first-class operation

**[Inference — medium confidence]** AST-aware subject permissions suggest a
new Writ event: a refactor can declare an old-to-new subject mapping. Harkness
could then ask for approval when authority would transfer across a split,
merge, or move. This makes permission rebasing explicit rather than heuristic.

### 13.7 Policy-bearing annotations should have an authority type

**[Recommendation — high confidence]** Renown declarations currently constrain
numeric/rag form. The same registry idea could state whether an occurrence is:

- descriptive only;
- eligible to narrow a desk;
- eligible to request a grant;
- authoritative only when signed by a named principal; or
- generated only by a daemon.

This does not make Renown an authorization engine. It lets Harkness reject a
descriptive occurrence where an authenticated policy fact is required.

## 14. Specific recommendations to amend the proposal

1. **Keep the thesis:** code regions should be addressable Renown subjects.
   **[Recommendation — high confidence]**
2. **Change the mechanism:** do not call opaque regions existing Sequences;
   add `Subject` and `annotates` explicitly. **[Recommendation — high
   confidence]**
3. **Make comment token identity normative:** one block-comment token is one
   implicit annotation; each line-comment token is one. **[Recommendation —
   medium-high confidence]**
4. **Resolve the H7 collision:** prefer token-bounded sequences in source
   profiles, or keep implicit comment annotations outside the core forest.
   **[Recommendation — medium confidence]**
5. **Require explicit file targets and explicit targets for policy-bearing
   annotations.** Adjacency can remain a navigational convenience.
   **[Recommendation — high confidence]**
6. **Define “code block” by a per-host curated AST vocabulary.** Raw lines are
   revision-bound ranges, not universal syntax nodes. **[Recommendation — high
   confidence]**
7. **Add a direct target query.** Do not reuse maximal prose scope as the
   default Harkness selection. **[Recommendation — high confidence]**
8. **Keep `compile` and `project` distinct.** A full stripped host file and an
   agent-specific view have different contracts. **[Recommendation — high
   confidence]**
9. **Materialize views outside the source tree with a revision-pinned
   manifest.** **[Security claim — high caution]**
10. **Treat inline authorship as a claim unless Writ supplies authenticated
    evidence.** **[Recommendation — high confidence]**
11. **Let inline policies narrow but not self-grant authority.**
    **[Security claim — high caution]**
12. **Ship read-only indexing before editable sub-file capabilities.** This
    validates the conceptual model without prematurely depending on it for
    isolation. **[Recommendation — high confidence]**

## 15. Remaining design questions

These questions should be answered normatively before implementation beyond a
prototype:

1. Is every comment token an implicit Sequence, or is it an annotation record
   containing zero or more explicit Sequences?
2. May an explicit sequence cross comment-token boundaries in a source file?
3. Which exact TypeScript AST kinds are addressable subjects?
4. What explicit syntax selects a file, next declaration, named symbol, exact
   statement, or source range?
5. Do rags on an attached comment remain properties of the comment, become
   direct properties of the subject, or participate in a query-time join?
6. Which host ancestors, if any, inherit a subject's attached rags, and where
   does propagation stop?
7. What is the exact query used by a desk or Harkness agent: written site,
   direct target, or a named dependency/containment closure?
8. Which subject identities may be rebased heuristically, and which require an
   exact revision match?
9. What evidence upgrades `^author(alice)` from a claim to authenticated
   provenance?
10. Can an agent see/edit the annotations that determine its own view?
11. What projection modes promise parseability, type-checkability,
    executability, confidentiality, or only convenience?
12. Which indirect artifacts and commands are inside the Harkness sub-file
    threat model?

## Conclusion

**[Inference — high confidence]** The proposal identifies a powerful missing
abstraction in Soverain: files are too coarse for many questions about
knowledge, provenance, review, and agent authority. Renown can provide the
human-authored semantic layer that makes sub-file subjects usable rather than
merely numeric byte ranges.

**[Recommendation — high confidence]** The coherent implementation is to turn
Renown into an annotation system *over addressable host subjects*, not to turn
opaque program text into ordinary prose sequences. That distinction preserves
v0.9's strongest guarantees and gives Writ and Harkness a precise object to
consume.

**[Inference — high confidence]** The initial intuition is right about the
direction and optimistic about the cost. Indexing code subjects is the easy
part. Trustworthy attachment, durable identity, agent projection, secure
write-back, and authenticated provenance are the real design. Treating those
as first-class makes the idea substantially stronger than the seemingly
straightforward version.
