# Soverain novelty analysis

## What is novel, state of the art, common, or an established anti-pattern

**Date reviewed:** 2026-07-22  
**Status:** independent design analysis, not a normative Soverain amendment and
not a patentability or prior-art opinion.

**Primary prompt document:** [`ISOMORPHISM-HYPOTHESIS.md`](ISOMORPHISM-HYPOTHESIS.md).

**Supporting corpus:** the root [`README.md`](../../../README.md), the
[`Renown for code`](README.md) analysis, Renown
[`v0.9`](../../../renown/renown-spec-0.9.md), the
[`isomorphic scopes`](../../isomorphic-scopes/README.md) proposal, the
[`five-form kernel`](../../five-form-kernel/README.md) proposal, and the draft
[`Trust`](../../../trust-spec.md) language specification. The primary document
itself only claims to analyze the root README and the prior Renown-for-code
analysis. Trust and the two later kernel proposals are included here because
the question asks about **Soverain**, not only the original hypothesis. They
are always identified as secondary proposals rather than silently treated as
implemented product behavior.

**Implementation finding:** this checkout contains no `package.json`,
`Cargo.toml`, `.rs`, `.ts`, `.tsx`, `.js`, or `.py` implementation file for the
five primitives. It is a design corpus. Consequently:

> Soverain can already be novel or state of the art **as a specification**,
> but no runtime, security, performance, usability, or adoption property is
> already state of the art in practice.

That distinction controls every conclusion below.

## 1. Executive verdict

Soverain is not novel because it uses sets, tags, Git, types, scopes, graphs,
provenance, prompts, or workflows. Every one of those has substantial prior
art. It is not novel because all five primitives are isomorphic; the primary
document correctly shows that they are not.

Soverain is plausibly novel in the **specific integration** it is attempting:

> A local-first system in which the same revisioned definition graph can say
> what work exists, why it was selected, what claims and evidence attach to
> it, which actor may operate on it, which hard and soft rules govern the
> operation, which process acts next, and how the resulting change is traced.

The most original parts of the current corpus are:

1. the five-part process grammar—goal, substrate, criteria, method, and scope;
2. Renown's exact combination of laminar inline spans, upward inheritance,
   recursively qualified annotation occurrences, caller-owned meaning, and
   faithful host compilation;
3. the pairing of machine-enforced clauses with human/agent guidance in one
   revisioned but explicitly bimodal definition;
4. the attempt to make a single causal explanation cross annotation, work
   selection, authorization, doctrine, execution, and history; and
5. the later correction from “everything is the same set” to a many-sorted
   definition protocol with explicit, information-losing adapters.

The most state-of-the-art parts are not unique. They are the corpus's adoption
of current best practice: local-first ownership, least privilege, fail-closed
authorization, immutable run manifests, stable identities, typed policy,
capability security, provenance, structured diagnostics, human approval,
explicit non-guarantees, and staged adversarial verification.

The most ordinary parts are Git history, SQLite indexes, TypeScript
configuration, tags, globs, role/capability policies, workflow chains, prompt
instructions, code generation, AST-based code selection, and event tracing.

The most serious anti-patterns are concentrated in the root README rather than
the corrective analyses: documentation that reads as an installable product
although no implementation is present; launching an npm-delivered binary with
`sudo`; executable
configuration feeding a privileged daemon; document-local annotations that
can widen their own authority; glob and command-string matching presented as
a security boundary; a Git monorepo for an entire computer, including secrets;
dynamic work views used directly as permissions; and continued claims of
literal isomorphism after the design corpus has disproved them.

The project therefore has a credible conceptual contribution but not yet a
defensible product claim. Its strongest route is to build the smallest novel
vertical slice—Renown occurrence → versioned subject → Desk → frozen Scope →
audited Sprint—using established security and provenance substrates.

## 2. Meaning of the four classifications

| Classification | Meaning in this document |
|---|---|
| **Novel** | An unusual synthesis or mechanism for which I found strong adjacent prior art but no equivalent end-to-end design in the comparison set. This is a cautious design-novelty judgment, not proof of historical priority. |
| **State of the art** | Aligned with the strongest current published practice or research direction. It may be widely known and is not necessarily unique. |
| **Common** | Established, frequently implemented, or directly analogous to familiar systems. Common is not a criticism. Familiar pieces can make a novel whole usable. |
| **Established anti-pattern** | A known design or security failure mode already present in, or strongly implied by, the current documents. This label is about the described design, not an implementation that does not yet exist. |
| **Potential** | A direction the design enables but has not yet specified, proved, implemented, or measured. |

Some features legitimately occupy two columns. Local-first storage is both
common enough to have a recognized literature and state of the art as a
privacy posture. Typed authorization is state of the art, while merely calling
an ArkType validator “authorization” would be an anti-pattern. The deciding
question is the exact claim and level of implementation.

## 3. Baseline: what Soverain actually consists of today

| Area | Documented object | Present maturity | Immediate classification |
|---|---|---|---|
| Process | A five-field definition of goal, substrate, criteria, method, and scope | README sketch | Plausibly novel synthesis |
| Harkness | Composable read/write/create/execute scopes over workspaces | README sketch plus security analyses | Common policy model; potentially state of the art only with real capability enforcement |
| Writ | A local Git-backed library of writings exposed through dynamic Desks | README sketch | Common ingredients, unusual personal-knowledge synthesis |
| Renown | A host-parametric inline annotation language with sequences and recursive rags | Detailed draft v0.9 | Most independently novel and specification-mature primitive |
| Memore | “Spectacles”/doctrines pairing hard guarantees with natural-language guidance | README sketch | Unusual packaging; common guardrail ingredients |
| Sprint | Deterministic spine, nondeterministic tissue, and `next` process link | README sketch | Unusual vocabulary; common workflow/agent-loop structure |
| Common kernel | Named, typed, versioned, set-valued definitions in a many-sorted graph | Several analyses/proposals | Strong architecture; known graph/type ingredients |
| Code subjects | AST-addressed code regions linked to annotations, Desks, and agent views | Exploratory analysis | Potentially novel integration; not current Renown semantics |
| Trust | Rust-compatible definition/effect/capability language | Hypothetical draft 0.1 | Ambitious research synthesis; no implementation |

## 4. Every material way Soverain is already novel

“Already” in this section means present in the written design with enough
specificity to evaluate. It does not mean shipped.

### N1. Knowledge is modeled as one accountable process with five independent coordinates

The canonical `process` joins a goal/doctrine, substrate/Desk, criteria/Rag,
method/Sprint, and operating Scope. Goal, input set, evaluation, procedure, and
authority are usually split among task trackers, repositories, prompts, policy
engines, and workflow systems. Making them five typed coordinates of one
revisioned process is a distinctive systems thesis.

The novelty is the **accountable join**, not the five nouns. A process record
could potentially answer in one place:

```text
why this work -> which work -> judged how -> changed how -> permitted how
```

### N2. The corrected “plural ontology with a common protocol”

The primary document's strongest contribution is not the rejected isomorphism
claim. It is the replacement:

```text
identity + intension + revisioned extension + typed relations + provenance
```

for five semantically different objects. Data platforms commonly normalize
records, and knowledge graphs commonly type edges. What is unusual here is
using this protocol specifically to interoperate among work views,
authorization, annotations, normative guidance, and executable processes
while retaining their separate evaluators.

### N3. Bimodal definitions as a universal design rule

The `isomorphic scopes` and five-form proposals pair:

- a machine-operable rule or guarantee; and
- a natural-language clause explaining intention to a human or guiding an
  agent.

Many products combine code and documentation. Soverain's unusual move is to
make the pair a revisioned definition primitive shared across the whole stack,
while explicitly declaring that prose cannot widen machine authority. That is
a more disciplined idea than merely storing a prompt beside a validator.

### N4. Renown's particular annotation calculus

Inline span annotation, structured text markup, stand-off targets, confidence,
and annotations-on-annotations all have prior art. For example, the W3C Web
Annotation model already has bodies, targets, motivations, agents, rights,
lifecycle information, and selectors for resource segments ([W3C Web
Annotation](https://www.w3.org/TR/annotation-model/)); TEI has long represented
certainty and responsibility ([TEI certainty and responsibility](https://tei-c.org/Vault/P5/4.9.0/doc/tei-p5-doc/en/Guidelines.pdf)); and RDF 1.2 is standardizing terms and syntax for statements about statements ([RDF 1.2
concepts](https://www.w3.org/TR/rdf12-concepts/)).

Renown is nevertheless plausibly novel in its exact conjunction of:

- one opt-in inline span construct across plain text, Markdown, comments, and
  docstrings;
- strictly laminar spans rather than arbitrary overlap;
- tags that flow only upward through text containment;
- meta-tags that qualify one tag occurrence and never inherit into text;
- open opaque atom names with optional monotone declarations;
- exact and overlap queries kept semantically separate;
- numeric qualities preserved without implicit pooling;
- caller-owned interpretation rather than a built-in ontology or embedding;
- faithful stripping back to a host-shaped file; and
- formal named guarantees derived from those restrictions.

Any one bullet is familiar. The calculus formed by all ten is not.

### N5. Canonical scope answers purchased by laminarity

Renown deliberately rejects partial overlap so inherited matches form an
up-set in a containment forest with a unique maximal-disjoint answer. This is
not merely a parser convention; the loss of expressiveness buys a precise
query theorem. Designing the authoring grammar around the uniqueness of the
retrieval result is a strong and unusual move.

### N6. Written occurrence and inherited meaning are informationally connected

The spec distinguishes where a rag was literally written from every enclosing
sequence that inherits it and states the recovery relationship using Möbius
inversion on the containment forest. The algebra is established mathematics,
but applying it to recover direct annotation provenance from inherited span
multisets is an unusually precise contribution for a human-facing annotation
language.

### N7. Recursive qualification without semantic leakage

A rag occurrence can carry its own ordered meta-tree, yet erasing that tree
cannot change written or scope query answers. This gives “claims about this
claim” first-class identity without allowing qualifiers to become accidental
properties of the underlying prose. RDF reification and annotation systems
provide strong precedent, so the novelty is Renown's small, locally readable,
two-sort calculus and its erasure invariant—not recursive metadata itself.

### N8. Epistemic humility is built into the numeric syntax

Renown treats probability/confidence as a typed quality, preserves duplicate
assessments and provenance, and refuses to pool by default. A declaration can
narrow a domain but cannot turn an annotation into truth. This is a rare and
valuable semantic refusal: numeric-looking metadata does not acquire
unearned epistemic force.

### N9. Host-parametric soft-superset semantics

Renown specifies a deterministic host partition into prose, exempt, and opaque
regions before running one annotation parser. It separates byte preservation,
line preservation, and behavioral preservation rather than promising all
three from one slogan. That host/profile architecture is an unusually careful
way to make the same language live in prose and source comments.

### N10. Dynamic work views composed into agent containment

A Writ Desk is both a selection of current writings and a measurable/history-
bearing work view. Harkness can restrict an actor to that Desk. The distinctive
experience is not “query results become ACL resources,” which policy systems
can do, but that a knowledge-work queue such as “TypeScript files with red
tests” becomes the visible and operable world of a human or agent.

This remains novel only if the implementation freezes the result for a run.
Using a live dynamic view directly at authorization time becomes the TOCTOU
anti-pattern A10 below.

### N11. One cross-primitive causal explanation

The code-subject and isomorphism analyses imply an explanation such as:

```text
annotation occurrence R selected subject F into Desk D;
Scope S admitted operation O on F at revision V;
Doctrine Q constrained the run;
Sprint P produced change E;
Writ committed E under the same manifest.
```

Tracing systems, provenance standards, and authorization proof paths all
exist independently. A single revision-pinned explanation that crosses all
five roles is one of Soverain's best potential differentiators.

### N12. Code comments as versioned claims about addressable code subjects

The Renown-for-code analysis does not treat comments as truth or pretend AST
nodes are prose sequences. It proposes a host-subject graph connected to an
annotation-occurrence graph. That enables multiple claims, authors, evidence
items, and confidence histories around one function while preserving parser
neutrality. The integration with Desk queues and least-knowledge agent views
is more distinctive than AST indexing itself.

### N13. Hard and soft doctrine share identity but not force

Memore's “guarantee plus guide” concept is a useful synthesis. The hard half
can reject an operation; the soft half can guide a human or be injected into
an agent context. The strongest documents refuse to call both enforcement.
This makes one practice—such as TDD—capable of carrying its enforceable and
judgment-dependent parts without confusing them.

### N14. Sprint's spine/tissue duality

The distinction between a deterministic program (“spine”) and
nondeterministic judgment criteria (“tissue”) is a concise model for modern
agentic work. Workflow systems commonly mix deterministic steps with model or
human decisions, so the structure is not new. The explicit anatomy, its link
to doctrine, and its placement in the five-coordinate process model are the
novel part.

### N15. The finite five-form kernel is a real, deliberately limited isomorphism

The later five-form proposal makes Paper, Book, Rag, Note, and Print branded
copies of one normalized expression over a frozen finite `WorkAtom` universe.
Unlike the root README's claim, this actually constructs a structure-
preserving bijection. Its intellectual value is the explicit price: the full
primitives remain non-isomorphic, and the kernel gains its theorem by giving
up clocks, arbitrary programs, model calls, and primitive-specific structure.

This is a novel resolution of the project's own design conflict, though its
utility still needs an implementation test.

### N16. Definition-cause propagation in Trust

Trust proposes that a definition clause remains a compiler object and that
every rejection exposes the relevant path from root use to failed clause.
Compilers already preserve source spans and type-error causes; policy engines
return diagnostics; provenance graphs record derivations. The unusual
synthesis is to make definition provenance travel through types, adapters,
capabilities, and runtime validation as a language-wide guarantee.

### N17. One control vocabulary for humans, models, and deterministic services

The primitives are deliberately not AI-dependent. The same Desk, Scope,
doctrine, and Sprint can be exercised by a human, model, or ordinary service,
with principal identity remaining separate. This avoids making “agent” a
special ontological class and creates a potentially durable control plane
across changing model providers.

## 5. Every material way Soverain is state of the art

These are strong current practices, not claims of uniqueness. In most cases
Soverain describes them but has not yet demonstrated them.

### S1. Local-first ownership and offline authority

Keeping the user's machine as the primary copy, making the network optional,
and preserving access independent of a cloud vendor align directly with the
local-first ideal ([Ink & Switch, “Local-First Software”](https://www.inkandswitch.com/essay/local-first/)).
Soverain is especially aligned on local data ownership and long-lived plain
files. It is incomplete on seamless multi-device collaboration, conflict
handling, and end-to-end encrypted replication, so “local by default” is
state-of-the-art direction rather than a complete local-first architecture.

### S2. Principal, operation, resource, context, and policy revision

The corrected analysis models authorization with the same core coordinates
used by modern policy systems. Cedar calls the first four PARC and combines
permit, forbid, errors, and diagnostics under an explicit decision procedure
([Cedar authorization](https://docs.cedarpolicy.com/auth/authorization.html)).
Adding a pinned policy revision is exactly the right move for reproducibility.

### S3. Fail closed and monotone narrowing

An unscoped capability definition grants nothing; additional containment
layers can narrow but cannot silently widen authority. This agrees with modern
capability systems and Linux Landlock, whose stacked restrictions only add
constraints ([Linux Landlock](https://www.kernel.org/doc/html/latest/userspace-api/landlock.html)).

### S4. Capabilities as values instead of ambient access

Trust's affine, unforgeable capability values and narrow broker architecture
match leading capability practice. Rust's `cap-std`, for example, replaces
ambient absolute-path APIs with operations relative to an already held `Dir`
capability ([cap-std filesystem API](https://docs.rs/cap-std/latest/cap_std/fs/index.html)).

### S5. Separate policy decision, authority issuance, and ordinary description

The primary analysis's description/evidence/authority planes are excellent
security architecture. Ordinary annotations may describe or request access;
authenticated policy facts decide it; a narrow enforcement substrate applies
it. This is stronger than the README's inline-ACL story and should become the
normative model.

### S6. Immutable, revision-pinned manifests for agent runs

Freezing Desk membership, Scope policy, definitions, code subjects, doctrine,
and Sprint inputs for one run addresses reproducibility and TOCTOU. Current
agent tooling likewise uses sandbox workspaces, manifests, per-call approval,
durable run state, and traces; these are now production expectations rather
than differentiators ([OpenAI Agents SDK](https://openai.github.io/openai-agents-python/),
[human-in-the-loop](https://openai.github.io/openai-agents-python/human_in_the_loop/)).

### S7. Least knowledge, not merely least file permission

The code-subject proposal asks which semantic unit and dependency closure an
actor needs, rather than exposing an entire repository. That is an advanced
context-engineering and security goal. It is state of the art as an objective;
safe editable sub-file projection remains a research-grade implementation
problem.

### S8. Per-action approval and risk-aware tools

The later architecture's plan/apply separation, authenticated approvals,
provider-issued tickets, expiry, replay prevention, and human intervention for
high-risk actions match the strongest contemporary agent designs. MCP client
guidance explicitly says approving a generated script must not grant blanket
approval to every tool call, and recommends a broker, network isolation, no
credential exposure, and resource limits ([MCP client best practices](https://modelcontextprotocol.io/docs/develop/clients/client-best-practices)).

### S9. Explicit defense against excessive agency

Soverain's core motivation—contain what a machine can see and do—is well
aligned with the current threat model. OWASP identifies excessive
functionality, excessive permissions, and excessive autonomy as root causes
of agent harm and recommends narrowly scoped tools and permissions ([OWASP
Excessive Agency](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/)).

### S10. Prompt guidance is not an authorization boundary

The strongest Soverain documents separate doctrine guidance from deterministic
guarantees. That separation is essential because external text can carry
prompt injection, and filtering alone cannot contain all socially engineered
instructions ([OpenAI, “Designing AI agents to resist prompt injection”](https://openai.com/index/designing-agents-to-resist-prompt-injection/)).

### S11. Provenance as typed, attributed relations

Recording entity/activity/agent lineage, revision, assessor, and relation kind
aligns with W3C PROV, which already supplies a machine-processable provenance
data model and constraints ([W3C PROV overview](https://www.w3.org/TR/prov-overview/)).
Soverain's state-of-the-art opportunity is to use an interoperable provenance
model rather than invent an incompatible generic edge.

### S12. Signed process evidence

The Trust and corrected architecture's attested outcomes, immutable content
hashes, and narrow trusted issuers align with in-toto and SLSA. In-toto signs
the planned steps and records commands and materials per authorized
functionary ([in-toto](https://in-toto.io/docs/getting-started/)); SLSA defines
verifiable source and build provenance ([SLSA provenance](https://slsa.dev/spec/v1.2/provenance)).

### S13. Typed policy with predeployment validation

Schema-checking policies, separating validation from evaluation, and
differential/formal testing are current best practice. Cedar has a Lean model,
a soundness proof for validation, and differential tests against its Rust
validator ([Cedar policy validation](https://docs.cedarpolicy.com/policies/validation.html)).
Trust aspires to this level; it has not reached it.

### S14. Effect rows and explicit unknown behavior

Trust's effect profiles, refusal to call unknown legacy behavior pure, and
effect summaries across callbacks/destructors/foreign code are aligned with
advanced programming-language work. Koka is a current example of a language
that infers and tracks effects in function types ([Koka language](https://koka-lang.github.io/koka/doc/book.html)).
This is state-of-the-art PL design, not a Soverain invention.

### S15. Capability-limited components and brokers

Trust's native broker plus WebAssembly component target matches the direction
of the WebAssembly Component Model and WASI, including typed interfaces and
capability-oriented host imports ([Component Model](https://component-model.bytecodealliance.org/reference/faq.html)).

### S16. Exact values, explicit uncertainty, and no implicit aggregation

Using exact decimals and declared intervals for stored judgments, preserving
individual assessments, and naming the reduction operation is strong data and
epistemic hygiene. It avoids false precision and hidden aggregation even
though the general ideas are established.

### S17. Structured, causal diagnostics

Diagnostics that identify the exact rule, definition revision, adapter, and
use-site path are better than generic “denied” messages. Zanzibar demonstrates
that consistent authorization under changing ACLs is a serious distributed-
systems problem ([Google Zanzibar](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/));
Soverain's revision and proof-path focus is correctly aimed at that class of
problem, albeit at personal-machine scale.

### S18. Trace every agentic step, but treat traces as sensitive

Sprints and process manifests naturally map to end-to-end traces. This is now
standard advanced agent infrastructure: the OpenAI Agents SDK traces model
generations, tool calls, handoffs, and guardrails, while warning that payloads
may contain sensitive data ([Agents SDK tracing](https://openai.github.io/openai-agents-python/tracing/)).
Soverain is current here, not ahead.

### S19. Durable workflow state and explicit failure semantics

The later Sprint/Trust material calls for state machines, supervision,
retries, cancellation, bounded communication, and recorded outcomes rather
than a fragile prompt loop. Durable execution and resumable human approval are
now available in established agent orchestration stacks, so this is necessary
state-of-the-art plumbing rather than novelty.

### S20. Explicit non-guarantees and staged acceptance gates

Trust's list of what even a contained profile cannot guarantee is unusually
responsible. Its requirement for compatibility corpora, proofs, fuzzing,
fault injection, adversarial filesystem tests, benchmarks, and stage gates is
the correct way to turn an attractive spec into evidence.

## 6. Every material way Soverain is common or established

These are ingredients with obvious precedents. They may still be well chosen.

| ID | Soverain feature | Established analogue or reason it is common | Novelty consequence |
|---|---|---|---|
| C1 | Files and prose remain the primary artifacts | Ordinary files, Unix tools, personal knowledge bases | Good interoperability, not novel |
| C2 | Git-backed history | Version control, content hashes, commits, branches | Writ's use of Git is conventional |
| C3 | Filtered collections called Desks | Saved searches, smart folders, database views, labels | Dynamic work views are common |
| C4 | Folder names become collections | Filesystem hierarchy and automatic tagging | Convenience, not invention |
| C5 | Date/status/test filters | Query builders, IDE test explorers, CI dashboards | Common operational metadata |
| C6 | SQLite local index | Desktop search and local-first applications | Sensible default, standard engineering |
| C7 | Alternate LMDB/DuckDB/Postgres stores | Routine storage-backend selection | Not a differentiator |
| C8 | Path globs for resource selection | `.gitignore`, build tools, ACL configuration | Common and insufficient alone for security |
| C9 | Read/write/create/execute permissions | Filesystem ACLs, RBAC/ABAC, sandbox manifests | Harkness's axes are familiar |
| C10 | Roles such as Builder and Reviewer | RBAC and agent profiles | Names do not establish novelty |
| C11 | Union, intersection, and exclusion | Boolean policy/set algebra | Foundational mathematics |
| C12 | Default deny | Standard security practice | Necessary, not unique |
| C13 | Policy as TypeScript | Infrastructure/policy as code and executable config | Familiar and carries known risks |
| C14 | Generated typed registries | ORM/schema/code generators | Common developer tooling |
| C15 | Tags attached to spans | Markup, annotations, highlights, semantic tags | Large prior-art field |
| C16 | Nested structured annotations | XML/TEI, RDF reification, annotation graphs | Meta-rags are not unprecedented |
| C17 | Confidence and authorship metadata | Scholarly markup, data lineage, review systems | Common concepts |
| C18 | Open vocabulary plus optional schema | RDF/open-world tagging, gradual schemas | Established pattern |
| C19 | Exact and range query indexes | Inverted indexes and interval trees/R-trees | Standard information retrieval |
| C20 | Strip annotations for downstream consumers | Preprocessors, literate programming, source maps | Common compiler pattern |
| C21 | AST-addressable code units | IDEs, language servers, static analyzers, CodeQL-like databases | Host subjects themselves are common |
| C22 | Minimal context projection | Code search, dependency slicing, agent context packing | Current agent practice |
| C23 | Prompt instructions/SOP memory | System prompts, skills, runbooks, agent memory | Memore's guide half is common |
| C24 | Deterministic guardrails beside an LLM | Output validators, policy filters, tool checks | Modern agent baseline |
| C25 | Sequential workflow links | Pipelines, linked tasks, workflow DAGs | Sprint `next` is conventional |
| C26 | Deterministic step plus model judgment | Evaluator/optimizer and agent-loop patterns | Spine/tissue ingredients are common |
| C27 | Trace and audit events | Event sourcing, OpenTelemetry, agent tracing | Common observability |
| C28 | Stable IDs, aliases, namespaces, revisions | Database and distributed-system fundamentals | Necessary shared infrastructure |
| C29 | Attributed directed multigraph | Knowledge graphs and graph databases | The data structure is not novel |
| C30 | Reverse edge indexes | Database secondary indexes | “Doubly linked” navigation is standard |
| C31 | Cached query extensions | Materialized views and incremental computation | Standard optimization |
| C32 | Workflows as transition systems | Formal methods and orchestration engines | Correct model, established theory |
| C33 | Human approval for dangerous actions | Change management and agent HITL | Current best practice |
| C34 | Rust for privileged systems code | Security-sensitive native services | Common and appropriate |
| C35 | TypeScript facade over a native core | Node native modules and generated SDKs | Common architecture |
| C36 | WebAssembly components | Plugin/component sandboxing | Current ecosystem direction |
| C37 | Reproducible and signed builds | SLSA, in-toto, reproducible-build systems | Established supply-chain practice |
| C38 | Effect and refinement types | Decades of PL research and implementations | Trust recombines rather than invents them |
| C39 | Capability security | Object-capability systems, Capsicum, Landlock, WASI | Harkness should reuse this work |
| C40 | Natural-language definitions beside code | Documentation, contracts, policy explanations | Common; enforcement linkage is the harder part |

The comparison matters because several README passages rhetorically present a
known ingredient as if it followed uniquely from the five-form philosophy.
Soverain will be more credible if it claims novelty at the level of the
cross-primitive causal contract, not at the level of Git, tags, graphs, or set
operations.

## 7. Every established anti-pattern currently present or materially implied

Severity reflects the described architecture if implemented literally.
“Corrected?” identifies whether another document already supplies a better
answer. A correction elsewhere does not remove the root README's public design
problem until the documents are reconciled.

| ID | Anti-pattern | Where it appears | Why established as harmful | Severity | Corrected elsewhere? |
|---|---|---|---|---|---|
| A1 | **Product claims without a product** | Install, daemon, performance, and API language in the root README | Users cannot distinguish vision, mock API, and shipped guarantee; security and complexity claims are unearned | Critical credibility | Yes: analyses repeatedly say no implementation exists |
| A2 | **npm-delivered binary launched with `sudo`** | `npm install soverain` followed by `sudo soverain` | Gives code obtained through the npm dependency/install path a privileged persistent-service boundary. npm packages can have executable lifecycle scripts, and npm's own author guidance says package scripts should not invoke `sudo` ([npm scripts](https://docs.npmjs.com/cli/using-npm/scripts/)); the safer architecture is a separately built, verified, minimally privileged service | Critical security | Trust's broker architecture is better |
| A3 | **Privileged daemon consumes executable user configuration** | TypeScript `sva` configuration controls background enforcement | Configuration-as-code can execute ambient effects; a policy definition and the code that builds it are not the same trust class | Critical security | Yes: Trust says privileged brokers must not load arbitrary TS or author crates |
| A4 | **Policy administrator and constrained subject are not separated** | README warns containment fails if the actor can reach `.soverain` or `sva` | A subject that can rewrite its policy or enforcer is not sandboxed; documenting the bypass does not make it a boundary | Critical security | Partially |
| A5 | **Inline content can self-authorize** | `^rw(editor)` in the document controls the document's own operative Scope | Any actor able to edit descriptive content can grant or preserve authority; classic self-grant/confused-deputy path | Critical security | Yes: primary analysis says inline annotations may narrow/request, never widen |
| A6 | **Path glob treated as object capability** | Harkness examples | Paths are names, not unforgeable object handles; symlinks, renames, mounts, case/Unicode, hard links, pre-opened descriptors, and races complicate enforcement | Critical security | Yes: Trust asks for a real Linux provider; `cap-std`/Landlock show the needed substrate |
| A7 | **Shell command strings treated as execution security** | `exec: "'bun test' | 'bun run build'"` and wildcard bans | Alternate binaries, arguments, shells, interpreters, absolute paths, environment, child processes, and direct syscalls bypass string matching | Critical security | Partially: Trust capabilities/effects |
| A8 | **Command shims presented as invariant enforcement** | Memore redefines exported command names and shims `git` | PATH shims are bypassable through absolute paths, aliases, APIs, subprocesses, or different environments; they are UX hooks, not a security boundary | High | Trust brokers can correct this |
| A9 | **One mutable graph is tempted to become the authority store** | Isomorphism rhetoric and inline policies | A parser, index, cache, or annotation bug can become privilege escalation; descriptive consistency and authorization consistency have different tolerances | Critical security | Yes: separate planes/evaluator recommended |
| A10 | **Live dynamic query as authorization** | `RedTests` and tag-driven Desks directly narrow Scope | Membership can change between check and use because of time, tests, edits, parser state, or cache invalidation | Critical security | Yes: frozen snapshot manifests |
| A11 | **Names used where immutable IDs are required** | Global tag/Desk code generation and role names | Aliasing, shadowing, confusables, namespace precedence, and renames can silently redirect policy | High | Yes: analyses distinguish name, identity, definition, extension |
| A12 | **Literal false isomorphism and inheritance chain** | “Sprints are doctrines, which are tags, which are desks, which are scopes” | Conflates predicates, claims, selectors, constraints, and ordered state transitions; erases information and invalidates operator laws | High design | Yes, decisively, but README remains unreconciled |
| A13 | **One `.and()` hides different operations** | Scope intersection, doctrine conjunction, Sprint sequencing, and primitive conversion | Reviewers must recover hidden sort semantics; some operations commute, some are ordered, some widen/narrow authority, some forget information | High design/security | Yes: named typed adapters recommended |
| A14 | **Representation uniformity mistaken for semantic identity** | ArkType as common substrate | Sharing a TypeScript object shape or validator API does not make meanings, evaluators, or algebras interchangeable | High design | Yes |
| A15 | **A single Git monorepo for the entire computer** | Writ library | Creates one enormous failure, privacy, corruption, indexing, checkout, and accidental-push domain; unrelated histories and retention policies are coupled | Critical data/privacy | Not adequately |
| A16 | **Secrets deliberately entered into version control** | `!danger_secrets` example tracks `.env`, PEM, and secret directories | Git history is durable and hard to purge; a local-only intention can later be defeated by remote configuration, backup, bundle, or repository copy | Critical security | No |
| A17 | **Git used for arbitrary/binary personal documents without a storage plan** | Writ includes DOCX, Scrivener, billing statements, “all writings” | Git delta/history and merge workflows are poor for many large binary formats; Git LFS exists specifically to move large content out of Git objects ([Git LFS](https://git-lfs.com/)) | High operability | No |
| A18 | **One local metadata corpus becomes a surveillance honeypot** | Global Writ library, Renown index, trace/provenance graph | Centralizing journals, code, billing, permissions, model traces, and history makes local compromise exceptionally valuable; “local” does not mean low risk | Critical privacy | Trust has classification/redaction ideas, not a complete retention model |
| A19 | **Default-sensitive tracing** | Cross-primitive provenance ambition | Inputs, outputs, tool arguments, identities, source spans, and prompts can reproduce secrets; even current agent tracing documentation warns of this | High privacy | Partially |
| A20 | **Prompt and data share one channel** | Doctrine guides injected into agents; Renown documents can contain guidance | Untrusted document text can instruct the model; prose provenance does not make it safe; prompt injection is an architectural, not merely lexical, problem | Critical agent security | Corrected only if guarantees are enforced outside the model |
| A21 | **Soft guidance marketed next to hard guarantees** | Spectacle/doctrine vocabulary | Users may infer that guidance was enforced or that a successful Sprint followed it; this is automation-bias/security-theater risk | High human factors | Stronger docs distinguish them |
| A22 | **Authorship annotation mistaken for authenticated provenance** | `^author(builder)` and daemon-appended meta-tags | Editable claims and role names are forgeable unless bound to an authenticated principal and signed/attested event | High integrity | Yes: analyses say authorship is a claim |
| A23 | **Evidence edge mistaken for evidence quality** | Early “what the set points to” intuition | A `supports` edge records an assertion; it does not establish independence, relevance, calibration, or sufficiency | High epistemic | Yes: primary analysis corrects it |
| A24 | **One-way stripping creates dual-source risk** | `.rn` compiles to annotation-free host files and “you lose” definitions/rags | Generated files may be edited, committed, or executed separately from authoritative annotated sources; round-trip and source-of-truth rules become essential | Medium/high | Partially specified, workflow not solved |
| A25 | **Comments assumed behaviorally irrelevant** | Renown source-host ambition | Pragmas, docstrings, doctests, licenses, preprocessors, source maps, and tooling can depend on comments; changing “prose” can change behavior | High correctness | Yes: v0.9 narrows guarantee to opaque-byte invariance |
| A26 | **Syntax commitment makes punctuation a file-wide failure trigger** | Active `{<`, `>}`, and word-initial `^` compile-or-error | Determinism is valuable, but common prose, math, templates, or copied text can accidentally commit to syntax; migration and escaping costs may be high | Medium adoption | A conscious trade-off, not eliminated |
| A27 | **Recursive inline trees exceed human scanability** | Deep meta-rags | Dense parentheses and attachment ambiguity increase authoring errors; spec itself notes editor previews are needed after two or three levels | Medium UX | Acknowledged |
| A28 | **No partial overlap forces semantic distortion** | Laminar spans only | Competing editorial, poetic, syntactic, and discourse structures genuinely cross; forcing one hierarchy can misrepresent them | Medium expressiveness | Explicit trade-off; stand-off escape hatch needed |
| A29 | **Open atom proliferation and ontology drift** | Free names plus linted near-misses | Synonyms, spelling variants, team vocabularies, aliases, and political ownership fragment queries or centralize naming power | High governance | Registry helps but does not solve governance |
| A30 | **Automatic code generation from uncontrolled names** | Every folder/tag/Desk becomes an importable identifier | Invalid identifiers, collisions, reserved words, confusables, churn, and untrusted code surface arise from data-to-code promotion | High build/security | Namespaces and stable IDs proposed, not operationalized |
| A31 | **Natural-language time inside deterministic type/policy definitions** | `before '24 hours ago'` | Results depend on clock, timezone, locale, evaluation instant, and parser version; snapshots cannot be reproduced without recording all of them | High correctness | Cache-key analysis recognizes environment digest |
| A32 | **Complexity claim omits index and output costs** | README says SQLite exact query is O(1) independent of corpus size | SQLite uses B-tree indexes; its documentation gives indexed-query cost proportional to `(K+1) log N`, where K is output size ([SQLite query planner](https://www.sqlite.org/queryplanner.html)). A hash lookup also cannot return K results in O(1) | High credibility/performance | v0.9 is more careful, README is wrong |
| A33 | **“All data stays local” is broader than the architecture warrants** | Overview permits frontier providers and npm installation | Model calls, telemetry, package fetches, remotes, backups, and updates can transmit data or metadata; local-by-default needs an egress threat model | High privacy/credibility | Trust effects could enforce this later |
| A34 | **Scope terminology collision** | Harkness capability Scope vs Renown scope query | The same word names authority and inherited-content retrieval, creating dangerous ambiguity in UI, CLI, speech, and logs | Medium/high | Explicitly identified, unresolved |
| A35 | **“Rag” collides with the dominant AI term RAG** | Renown naming | Searchability, onboarding, pronunciation, and conceptual explanation pay a permanent tax; disclaimers do not remove ecosystem ambiguity | Medium adoption | No |
| A36 | **Ambient global override of a base security type** | `ScopeType.merge({ workspace: "~" })` and global doctrine merge | One local default silently widens every future scope or changes every command; security-sensitive defaults should be explicit at use and review boundaries | High security | Not sufficiently |
| A37 | **No operation-specific conflict semantics in the README algebra** | Union/intersection/exclusion examples | Permit/deny precedence, missing fields, partial scopes, resource projection, and errors need explicit laws; generic object merging is not authorization semantics | Critical security | Cedar-like model proposed later |
| A38 | **No complete information-flow boundary** | File visibility is the principal Harkness story | Network, environment, process memory, clipboard, terminals, IPC, timing, existing descriptors, logs, and model-provider requests can reveal hidden information | Critical security | Acknowledged in code analysis/Trust non-guarantees |
| A39 | **Sub-file projection presented near sub-file security** | Renown-for-code motivation | Redacting source text does not hide types, errors, build outputs, dependencies, runtime behavior, or write effects; a sibling source file is not a sandbox | Critical security | Explicitly corrected in analysis |
| A40 | **Second-system effect** | Simultaneously designing annotation language, VCS, policy engine, memory/doctrine system, workflow runtime, Rust superset, component model, and OS | Scope multiplies semantic seams before any vertical slice validates demand; language and OS work can consume the project | Critical execution | Staged plans acknowledge, but corpus keeps expanding |
| A41 | **Rust-superset maintenance trap** | Trust promises every valid Rust program remains valid Trust | Rust editions, macros, proc macros, rust-analyzer, Cargo, compiler internals, and ecosystem behavior move continuously; a downstream superset risks permanent lag and semantic divergence | Critical execution | Trust lists this as an open question |
| A42 | **Formal vocabulary ahead of operational evidence** | Many theorems, type sketches, and expert personas | Mathematical precision can create confidence about properties that do not address parser bugs, sandbox escape, usability, recovery, or adoption | High program risk | Acceptance gates are the right antidote |
| A43 | **Central ontology can naturalize institutional judgments** | Named sets for confidence, safety, authorship, roles, doctrine | Classification boundaries reflect power and purpose; a typed registry can make contested local judgments appear neutral or universal | High governance | Primary document recognizes this philosophically |
| A44 | **UI equivalence can cause semantic interference** | Common syntax across all primitives | Users may transfer the wrong consequence from a benign Desk union to permission widening or Sprint sequencing | High human factors | Distinct constructors/verbs recommended |

## 8. Potential for additional novelty

These are the places where Soverain could establish a real moat rather than
reimplement familiar components.

### PN1. A proof-carrying work manifest

Define one portable, signed artifact containing:

```text
goal clauses
+ frozen subject/work set
+ criteria and evidence declarations
+ executable method/state machine
+ principal/action/resource/context authority
+ expected and observed outputs
+ definition and source revisions
```

No current comparison source standardizes this entire knowledge-work object.
W3C PROV can describe lineage, in-toto/SLSA can attest process and artifacts,
Cedar can decide authorization, and OpenTelemetry can trace execution. A
Soverain manifest that composes rather than replaces those standards could be
genuinely new.

### PN2. Definition-aware causal slicing

Given a denied or failed action, compute the minimal causally sufficient slice
of definitions, annotations, Desk predicates, Scope policy, doctrine clauses,
and Sprint transitions. Trust describes this aspiration; a working algorithm
with stable explanations and redaction would be a strong research and product
contribution.

### PN3. Capability-safe code-subject editing

Give an actor a semantic code subject plus a dependency/read closure, accept a
candidate patch, rebase it against the exact revision, validate that changed
subjects and effects remain in capability, and merge through a broker. This is
much harder—and more valuable—than creating a redacted sibling file.

### PN4. An epistemic calibration ledger for code and prose

Preserve individual confidence claims, their propositions, assessors,
evidence, revisions, and later outcomes. Use Writ history to measure each
assessor's calibration without replacing original occurrences with an average.
Renown already has most of the syntax needed; the novelty would be the
longitudinal causal and calibration model.

### PN5. A constitutional definition graph

Allow the system to describe its own policies while making trust-root changes
follow a stronger, signed, separately authorized revision procedure. The
distinction between ordinary and constitutional graph edits could make
recursive self-description useful without permitting self-grant.

### PN6. A standard adapter algebra with explicit information loss

Make every cross-primitive conversion report:

- source and target sort;
- frozen universe and revision;
- preserved fields and forgotten structure;
- whether authority can narrow, widen, or never flow;
- proof class (`declared`, `syntactic`, `observed`, `unknown`); and
- failure/timeout behavior.

This could turn the corrected isomorphism analysis into a reusable theory and
tooling contract for agent systems.

### PN7. Measured external cognition

Test whether visible provenance, confidence occurrences, permission reasons,
and next-process state improve source recall, calibration, resumption after
interruption, review accuracy, and unauthorized-action prediction. A system
that demonstrates cognitive benefit rather than appealing to brain metaphors
would have a much stronger contribution.

### PN8. Portable human/AI operating procedures

If doctrines have stable hard clauses, scoped guidance, conformance tests,
versioned identities, and adapters to multiple agent/human environments, they
could become portable executable SOPs rather than vendor-specific prompts.

### PN9. Renown as an interoperable surface syntax

Map Renown occurrence/target/meta-tree records losslessly into W3C Web
Annotation and PROV, and map signed authority references into a separate
policy format. Renown could then be a compact authoring syntax over established
interchange standards rather than an isolated ecosystem.

### PN10. The finite five-form kernel as a compiler target

Test whether the restricted `WorkAtom` rule language can compile every useful
narrowing decision from all five primitives while keeping evaluation total,
deterministic, cacheable, and explainable. If it can, the genuine isomorphism
would justify common implementation. If adapters constantly escape it, the
kernel should remain an analytical result rather than product center.

## 9. Potential to become state of the art

| Potential | What would be required |
|---|---|
| **Real Harkness containment** | Compile frozen Scope manifests to Landlock/OS controls, descriptor-relative `cap-std` APIs, network/process restrictions, a narrow broker, authenticated tickets, revocation, audit, and adversarial escape tests. |
| **Policy correctness** | Use a small total policy language, explicit PARC requests, permit/forbid precedence, schema validation, differential tests, and ideally a mechanized model comparable to Cedar's. |
| **Agent action safety** | Per-tool capabilities, no credentials in model code, network-isolated execution, per-call approval, resource budgets, intent/action checks, and durable partial-side-effect reporting. |
| **Reproducible work** | Content-address every definition and input; freeze clocks/timezones/evaluator versions; emit signed manifests and SLSA/in-toto-compatible attestations. |
| **Private observability** | Local encrypted traces by default, field classification, redaction at source, bounded retention, access-separated audit, and explicit export consent. |
| **Interoperable annotations** | Stable selector rebasing, W3C Annotation/PROV export, corpus migration, round-trip/source-of-truth rules, and conformance suites for every host profile. |
| **Durable Sprints** | State machines rather than `next` pointers alone; idempotency, retries, compensation, cancellation, supervision, budgets, human pauses, and crash recovery. |
| **Definition-aware compiler** | A formal core, Rust compatibility corpus, relevant-clause algorithm, macro/effect boundary, structured LSP diagnostics, and performance evidence. |
| **Local-first collaboration** | Multi-device identity, encrypted synchronization, conflict semantics, selective sharing, revocation, and long-term readable export—not just local storage. |
| **Knowledge-work evaluation** | Public task suites comparing Soverain with Git + search + agent sandbox on correctness, permission failures, provenance recovery, workload, and time. |

## 10. Potential to become common—and why that is useful

Soverain could deliberately turn some of its ideas into boring infrastructure:

1. **A common manifest format** could become the ordinary way an agent receives
   files, tools, constraints, and approval policy.
2. **Renown annotations** could become a plain-text convention much like
   Markdown extensions if parsing and editor support are excellent.
3. **Desks** could become saved, versioned work queries shared by IDEs, shells,
   and agent runners.
4. **Doctrines** could become reusable SOP packages with a machine-policy half
   and a prose half.
5. **Sprint traces** could map to OpenTelemetry spans and in-toto links rather
   than creating a closed observability silo.
6. **Typed adapters** could be code-generated SDK plumbing rather than a public
   metaphysical claim.

Becoming common is not failure. The project should want its safety interfaces
to feel conventional and reserve novelty for the cross-system explanation and
composition semantics.

## 11. Potential to deepen into anti-patterns

| Risk trajectory | Failure state if not arrested |
|---|---|
| **Universal abstraction** | Every new concern is forced through “named set + `.and()`,” hiding order, effects, trust, and information loss. |
| **Universal graph** | One mutable store becomes description database, evidence ledger, policy source, execution state, and audit log—a compromise has total blast radius. |
| **Security theater** | Globs, shims, prompt guides, and redacted files are advertised as containment while ambient OS and network authority remain. |
| **Ontology bureaucracy** | Teams spend more time governing names, dimensions, aliases, and definitions than doing the underlying work. |
| **Configuration Turing tarpit** | Arbitrary TypeScript callbacks make policy evaluation nonterminating, stateful, uncacheable, and impossible to reason about. |
| **Stale-authority cache** | A materialized Desk or tag index silently outlives the revision on which permission was based. |
| **Provenance surveillance** | Comprehensive local history and traces expose more sensitive information than the work artifacts themselves. |
| **Prompt laundering** | Untrusted instructions become “doctrine” merely because they were tagged or entered through a registry. |
| **Generated-source split brain** | `.rn` and compiled host files both circulate; edits and review occur against different semantic sources. |
| **Language-project capture** | Trust consumes the project before any primitive proves user value, while remaining behind Rust and its tooling. |
| **False proof confidence** | A theorem about an idealized finite kernel is cited as evidence that the full dynamic, adversarial system is safe. |
| **Personal root database** | The Writ monorepo becomes difficult to back up, migrate, selectively delete, share, or recover without exposing everything. |

## 12. Primitive-by-primitive scorecard

| Primitive/area | Strongest novelty | Strongest state-of-art alignment | Most common aspect | Worst anti-pattern risk | Best next proof |
|---|---|---|---|---|---|
| **Process** | Five accountable coordinates in one definition | Revision-pinned plan/apply manifest | Typed workflow config | Universal abstraction erases sort differences | Execute one end-to-end manifest and reconstruct every cause |
| **Harkness** | Desk/subject-derived least-knowledge view | Capabilities, default deny, per-action approval | RBAC/ABAC and globs | Fake sandbox via paths/strings/shims | Landlock + descriptor-capability adversarial prototype |
| **Writ** | Personal knowledge history composed into live work/authority views | Local-first ownership and signed provenance | Git plus saved queries | Whole-computer monorepo, secret retention | Small text-only corpus with export, deletion, recovery, and snapshots |
| **Renown** | Laminar inherited annotation calculus with separate meta-sort | Formal invariants, exact uncertainty, host profiles | Inline semantic tags | Syntax/ontology burden and dual-source files | Parser/index/editor vertical slice plus W3C export and corpus study |
| **Memore** | One revisioned practice with machine and language channels | Layered guardrails, explicit force separation | Prompts plus validators | Prompt injection and false sense of enforcement | Demonstrate hard clause survives hostile guide/document text |
| **Sprint** | Spine/tissue anatomy inside the five-form process | Durable state, supervision, HITL, traceability | Workflow/agent chain | Linked list underspecifies real execution | Crash-safe idempotent two-step workflow with compensation |
| **Common graph** | Cross-primitive causal path | Typed edges, stable IDs, frozen revisions | Knowledge graph | One-store blast radius | Separate stores/evaluators joined by signed event envelopes |
| **Code subjects** | Annotation-to-capability-to-patch composition at semantic granularity | Least-knowledge context manifests | AST indexing | Projection mistaken for security | Read-only TS prototype, then brokered candidate-patch flow |
| **Five-form kernel** | Genuine restricted isomorphism | Total finite policy evaluation | Boolean query language | Kernel theorem overextended to full primitives | Coverage study: useful rules expressible vs required escapes |
| **Trust** | Definition-cause provenance across compile and authorization | Rust safety + effects + capabilities + components | Language-superset strategy | Permanent fork/second-system effect | Implement definition diagnostics as a Rust tool before a language fork |

## 13. What should be claimed publicly

### Claims the corpus can responsibly make now

- Soverain is an exploratory open design for five composable knowledge-work
  primitives.
- The primitives share a proposed typed definition protocol but are not fully
  isomorphic.
- Renown v0.9 has a detailed draft semantics and named invariants.
- The design prioritizes local ownership, least privilege, provenance,
  explainability, and deterministic enforcement around human/AI judgment.
- The repository contains no implementation establishing runtime guarantees.

### Claims that require a prototype

- Renown parses and compiles real corpora faithfully.
- Exact/overlap queries meet stated complexity and correctness bounds.
- Desks can be snapshotted reproducibly.
- A Harkness manifest can be enforced against a real process.
- A Sprint can resume, retry, and audit partial effects.
- Cross-primitive causal explanations remain complete after edits.

### Claims that require adversarial evidence

- “Contained,” “sandboxed,” “cannot access,” or “safe by default.”
- Sub-file read or write isolation.
- Inline annotations can safely affect authority.
- Secrets remain local or inaccessible.
- A policy cannot be widened, bypassed, raced, replayed, or confused.

### Claims that should be retired

- “All five primitives are isomorphic” without the restricted five-form
  qualification.
- “Sprints are doctrines, which are tags, which are desks, which are scopes.”
- “Doubly-linked lists of sets” as the system topology.
- O(1) result retrieval independent of corpus and result size using SQLite.
- Install commands and daemon behavior until those artifacts exist.
- Any implication that a tag, evidence edge, authorship rag, guide, or command
  shim by itself establishes truth, provenance, authority, or containment.

## 14. Recommended sequence of work

### P0 — reconcile truth and trust before adding features

1. Mark the root README as a vision/specification and remove or quarantine
   nonfunctional installation instructions.
2. Replace literal isomorphism language with the many-sorted protocol and
   explicit adapters already developed in the analyses.
3. Resolve the `Scope` naming collision and decide whether “rag” is worth the
   permanent RAG collision.
4. Delete the secret-tracking example and reject a whole-home Git monorepo as
   the default architecture.
5. State that globs, command strings, command shims, and prompts are policy UX,
   not enforcement substrates.

### P1 — build the smallest independently valuable primitive

Implement Renown v0.9 for plain text and Markdown first:

- deterministic parser and compiler;
- exact occurrence and canonical scope queries;
- source maps and malformed-input behavior;
- registry declarations and duplicate-preserving qualities;
- property, differential, fuzz, and golden tests;
- an editor view for nested spans/meta-trees; and
- W3C Annotation/PROV export.

This tests the corpus's most mature and plausibly novel component without
requiring privileged code.

### P2 — prove one safe composition

Add a read-only TypeScript host-subject index. Create a frozen Desk of
annotated subjects and hand an agent a read-only manifest inside an actual OS
sandbox. Emit one signed trace joining occurrence, subject, Desk, Scope,
doctrine, Sprint step, and result. Do not permit inline content to widen the
Scope.

### P3 — make Harkness a compiler, not an enforcer-by-itself

Compile a small, total Scope language into:

- descriptor-relative resource capabilities;
- Landlock or an equivalent OS sandbox;
- separate network/process/environment constraints;
- a narrow host broker for approved external operations; and
- immutable per-run decisions with proof paths.

Use Cedar's validation discipline as a benchmark and MCP's broker/approval
guidance as a minimum agent-security baseline.

### P4 — replace Writ's monorepo premise

Use per-domain repositories or a content-addressed object store with separate
metadata, encryption domains, retention, selective backup, deletion, and
export. Desks should query across repositories without merging their security
and history boundaries.

### P5 — earn the language project

Prototype Trust's highest-value mechanism—definition-aware diagnostic cause
paths—as a Rust tool, library, or compiler plugin. Pursue a Rust superset only
if measured cross-primitive seams cannot be solved through generated schemas,
capability libraries, a policy compiler, and existing component standards.

## 15. Falsifiable novelty and quality tests

Soverain should turn each important claim into a comparison that can fail.

| Claim | Test | Baseline | Success criterion |
|---|---|---|---|
| Renown authoring is usable | Annotate and revise mixed prose/code corpora | Markdown comments, YAML front matter, W3C stand-off annotation | Lower or comparable correction time with exact provenance recovery |
| Canonical scope is valuable | Retrieve nested claims under editing tasks | Ordinary tag search | Fewer duplicates/missed enclosing contexts with predictable answers |
| Meta-rags improve judgment | Record confidence/evidence on reviews | Flat labels/comments | Better calibration and source attribution without higher serious error rate |
| Unified manifest improves audit | Reconstruct why an agent changed a subject | Git diff + agent trace + policy logs | One complete revision-consistent cause path, fewer unresolved joins |
| Least-knowledge views improve agents | Give full repo vs dependency-closed subject manifests | Full-context coding agent | Equal or better task accuracy with fewer unauthorized/irrelevant accesses |
| Scope enforcement is real | Adversarial symlink, rename, descriptor, subprocess, network, and race suite | Container/sandbox baseline | No out-of-manifest effect under the stated threat model |
| Doctrine bimodality helps | Compare guide-only, validator-only, and paired conditions | Standard prompt + tests | Paired form improves adherence while users correctly identify what was enforced |
| Five-form kernel pays for itself | Implement cross-primitive rules with and without kernel | Typed adapters only | Less code/semantic drift without frequent unsafe escape hatches |
| Definition traces aid debugging | Diagnose injected cross-definition failures | Ordinary compiler/policy diagnostics | Faster correct root-cause identification with stable minimal explanations |
| Local-first improves sovereignty | Backup, restore, migrate, selectively delete, and work offline | Cloud-first knowledge tool | Complete user-controlled lifecycle without central service dependency |

## 16. Final assessment

Soverain already contains original thinking, but its novelty is easiest to see
after discarding its grandest slogan.

The five primitives are not literally one type. Their common encoding is not
an isomorphism. A graph edge is neither evidence nor authority by shape. A
prompt is not a guarantee. A path glob is not a capability. A Git repository
is not a universal knowledge database. A detailed spec is not a working
system.

What remains is stronger:

> Soverain proposes that every consequential act of computer-based knowledge
> work should have a revisioned answer to five questions: what goal governed
> it, which material was in scope, which claims or criteria mattered, which
> process transformed it, and under whose precise authority it occurred.

Renown supplies a distinctive syntax and algebra for making claims locally
addressable. Writ can supply history and frozen work sets. Harkness can supply
authority if it compiles to real capabilities. Memore can carry hard and soft
practice without confusing them. Sprint can supply durable execution. The
many-sorted definition graph can join their explanations without pretending
their meanings are identical.

That integrated causal contract is Soverain's credible novelty. Everything
else should be selected from, and interoperable with, the best established
work in annotations, provenance, authorization, sandboxing, workflow,
observability, and programming languages.
