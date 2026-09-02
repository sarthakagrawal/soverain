# Soverain
## Introduction
Soverain is an open source stack of 6 composable primitives that attempt to generalize best-practices from traditional software engineering to computer based knowledge work. The system can be used with or without modern LLM systems, including frontier AI providers and local AI setups. All data stays local by default.

The 6 primitives are computer science constructions independent of language implementation. We offer 6 libraries distributed as open source software that may be run as individual systems to enforce invariants for computer based knowledge work, and may also be used compositionally as the Soverain stack proper to attain higher levels of sovereignty over your work. 

In Soverain, they are built in TypeScript with low-level utilities in Rust, to achieve a consistently performant, type safe, and easy to use environment for human and machine users. But the primitives are described with enough detail in this readme that they can be implemented into different environments, languages, and contexts of your choice with freely available frontier models (circa Summer 2026).

## Motivation
As of July 2, 2026, the rate of progress of frontier AI models has rapidly eclipsed the world's expectations of what machines can do. Soverain takes as given that the potential capability of machines is unbounded and trivially exceeds the capacity of the present day global economy. While many ask: "what can machines do?", we ask a better question: "what should machines do?" In the words of arguably the greatest writer of the 20th century — with great power comes great responsibility.

These primitives are a first-pass attempt to democratize the institutional knowledge of 80th percentile software product teams: isolation & containment ("scopes" from Auteur), context & annotation ("rags" from Renown), provenance & history ("versions" from Typeset), agent memory and standard operating procedures ("memoirs" from Hue), user interaction and developer experience design ("will" from Arc), and automation & refactoring ("sprints" from Klint).

## Overview
Soverain is a proposal to invert computer science from the study of information in computers to the study of computers for information. To this end, Soverain provides 6 open source software libraries that each construct one aspect of knowledge work.
1. Auteur makes identity management and access control in a computing environment a fundamental property of using the computer. Auteur is a background process that can be installed into a Linux environment that can require the creation of "scopes" for any set of processes, including all processes that run on a computer at all — whether originated by the superuser/admin or by a small utility script. Today, enforcement is kernel-level on Linux for the processes Auteur launches and advisory elsewhere.
2. Renown is a markup language that models natural language by humans in greater levels of detail than the written word and existing markup languages such as markdown and html, while defining human and machine-parseable formats for renown (.rn) files. If we consider traditional markdown files and comments within computer code as sequential sets of ASCII characters, Renown allows the division of any given set of ASCII characters into nested contiguous sequences and subsequences, and the modification of any given sequence by other sequences or "rags", recursively. Renown produces the eponymous "renown" markup language, the standard compiler for renown, and an extension that allows writing in renown in VS Code.
3. Typeset is a version control system for computer based knowledge work that defines a general system that maintains the priorities of individuals who work extensively in a single file (e.g. fiction writers) such as rapid 'rewind' and 'forward' functionality (local time travel), individuals who work extensively across many files (such as software engineers who affect hundreds of files in a work session), and massive collections of workers on a project (e.g. a large corporation with many workers, or an individual managing an AI swarm of thousands of AI agents). Typeset offers "writ", a version control app that extends "git".
4. Hue is an interface design system for communication between individuals — one to one, one to many, many to one, and many to many. Hue introduces the concept of a "lens" for communication, which is a particular kind of input/output style for user interaction. The central contribution of Hue is to design a system where no lens is inherently privileged over another lens in its theory. Hue allows systems to define the lens(es) they wish to interact with content from — this can allow developers to create build in lenses for languages like English, American Sign Language, or American Braille. This could also represent modes of communication, such as poetic, logical, or empirical, if a user prefers certain modes. Hue ships the open source library "Memore" which provides a consumer such as an AI agent or a human writer the ability to attach their own judgement (their moir) to one or more factual occurrences (the mem), and defines each such memoir object as a mem as well. Memoir is the way human beings actually conceive of their past, as opposed to autobiographical "memories", and the Memore OSS library restructures UI/UX design for users and AI agent memory management into the way human memory has successfully worked. Memore "memoir" objects are implemented as renown files; the underlying memory or memories are treated as a single sequence, the "mem" or list of "mems", and the first order modifying rags or sequences constitute the moir.
5. Arc is an economic model that represents the creation of meaning in an ecosystem. In an Arc economy, there are no fixed assets traded and no currency transacted with. Arc argues that although no man is an island, every individual is a lighthouse. Interactions with an individual's output — pageviews, likes, inspired work (such as forks on GitHub or reshares on X.com) — accumulate as "potential": the will that will be minted. Will itself is minted only at a confirmed outcome — a sale, a citation, a download, a merge — and the value minted is based on the potential the work has gathered, as potential energy becomes kinetic energy, or as readiness potential becomes volition. Minted Will flows backward from the outcome to every work that inspired it, recursively, so Will can be conserved or lost in every successive tier of distance from the outcome back to the originating lighthouse or 'lens house' (in Arc terms). Any individual in the ecosystem's value of any thing with Will depends on that individual's own interactions with all people who helped value the Will through their own interactions. This means that in Arc, every individual's weighted value of the interactions of every other individual's works in the economy is measured through Memore, and the individual's weighted value of any piece of content is lazily computed through storing intermediate values as in backpropagation in the chain rule in calculus. Arc ships the OSS package "Will Engine" which allows computing Will. Will Engine is an alternative to early machine learning systems still used by social media platforms that optimize for engagement. It is also a better system to organize cooperation in large economies, by correctly valuing work per the universally understood rule "what have you done for me lately?"
6. Klint is the management method provided by Soverain. Klint defines an outcome as the result of executing a process and judging the result of that process. Klint ships the primitive "sprint" where a sprint represents an atomically defined individual process that can be executed along with the judgement necessary to decide what should be done next. Sprints can be defined as chains of sprints. Klint is both a play on "key print" in printing as well as a play on "linting" in software engineering — the advent of modern machine learning means that many things that were once human judgement can be made machine judgement, and Klint used with the Soverain stack creates the observable system that allows taking judgement steps from AI and converting them into successively more deterministic processes. As a "Sprint" becomes more deterministic, it becomes cheaper in every sense of the word (less human time, less AI cost) thus allowing more complex sprints to be created, and composing to create extraordinary beauty.


## Install
Soverain is built for Linux in Rust and TypeScript. All configuration is TypeScript — types are the interface — and each primitive also ships a small CLI for daily driving. Install Soverain through the package manager of your choice. Low level utilities are built in Rust.

On Linux only, to install Soverain and run the 6 primitives on your system as 24/7 background daemons:
```bash 
npm install -g soverain
sudo soverain                 # run all six primitives
sudo soverain auteur writ   # or name a subset
```

On Mac, Windows, and Linux, to install Soverain and set up a folder where you can customize your personal setup:
```bash 
npm install -g soverain
soverain init <target-directory>
```

Soverain init creates your personal settings folder — named "svrn" by default, with standard defaults inside — at the target directory you give it, or at your home folder ("~/svrn") when you give none. "soverain init" and "sudo soverain" both install the soverain system at ~/.soverain.

**Note:** For Linux users running the Auteur daemon: file visibility and access can only be controlled for a user (an AI model, automated service, or human user) whose access excludes both the `.soverain` install folder and the `svrn` folder. Otherwise, that user can modify the access controls established in svrn or the background system in .soverain.

## Quickstart
Soverain defines knowledge as a process. All soverain types inherit the canonical process type:
```typescript
import { type } from "arktype"

// each field names a canonical type, and each name is syntactic sugar:
// "will" resolves to your "svrn-will" if you have defined one, and
// to the soverain default "will" if you have not — likewise for all five
export const process = type({
	"p-purpose": "will",
	"p-substrate": "writing",
	"p-criteria": "memore",
	"p-method": "rag",
	"p-scope": "scope",
})
```

Five of the six primitives own the five coordinates of a process — will from Arc, writings from Typeset, memoirs from Hue, rags from Renown, scopes from Auteur — and the sixth, Klint, ships the process itself: a sprint is a process with its coordinates fixed and a judgment attached. Every soverain value already is a process. Read as a constraint — the default — a value fixes the coordinates it names and stays maximally permissive on the rest: a writ writing is a process that fixes only `p-substrate`, an auteur scope one that fixes only `p-scope`. Composition is intersection, coordinate by coordinate, which is why any two soverain values `.and()` together without an adapter:

```typescript
import { process } from "soverain"
import { RedTests } from "writ/desks"
import { Builder, evaluatedConfidence, redGreen } from "svrn"

// Each entry is a restriction of its corresponding canonical type:
// writing, memore, rag, and scope, respectively. p-purpose is left open —
// an unnamed coordinate stays maximally permissive.
export const svrnProcess = process.and({
	"p-substrate": RedTests,
	"p-criteria": redGreen,
	"p-method": evaluatedConfidence,
	"p-scope": Builder,
})
```

The runnable reading is a projection, and you ask for it by name. `enact()` fills every coordinate the value did not name with the value's own derived defaults — the narrowest sensible reading of it alone — rather than leaving them open:

```typescript
import { enact } from "soverain"
import { confidenceLevel } from "renown/tags"

// as a constraint, the ^confidence-level rag touches only p-method.
// enacted, it is a complete process — a sprint whose spine is the rag's
// pinned evaluator and whose tissue is the rag's defining sequence:
const rateConfidence = enact(confidenceLevel)
// p-method     the rag itself
// p-scope      may read the sequences it evaluates, and write exactly its own
//              tag and meta-tags on them — never the sequence text
// p-substrate  the writings carrying the rag
// p-criteria   the memoir of prior ratings — the lessons the rag has earned
// p-purpose    the will the rating serves: open as a constraint; enacted, the
//              house whose ledger a confirmed outcome mints into
```

Constraints compose and enactments run. `.and()` never surprises you, because unnamed coordinates stay open; `enact()` never surprises you, because derived defaults only ever narrow.

## Auteur
Auteur extends the TypeScript validator "ArkType" to transform resource and
process access control into type membership. Auteur does not define human or
AI agents. It defines scopes around them: what a given agent or process can see
and do on a computer or individual workspace, plus infrastructure to enforce
those boundaries. Soverain contains and manages agents by assigning and
composing scopes; the identity and implementation of the actor remain separate
from its scope.

An Auteur scope is an ArkType type over proposed actions. Each branch declares
an operation and the resources on which that operation is allowed. Auteur
accepts ArkType's declarative types, literals, regular expressions, unions,
intersections, and exclusions, then compiles them into canonical policy data.
Enforceable scopes cannot contain arbitrary functions such as `.narrow()`,
`.filter()`, or `.pipe()`; authorization must remain inspectable and
deterministic.

### Quickstart 
Create your first scope:
```typescript
import { ground, scope, workspace } from "auteur"

const ReadableBuilderFiles = scope({
	operation: "'fs.read'",
	resource: {
		kind: "'file'",
		relativePath:
			/^(src\/.*\.(ts|tsx)|test\/.*|package\.json|tsconfig\.json)$/,
	},
})

const WritableBuilderFiles = scope({
	operation: "'fs.write'",
	resource: {
		kind: "'file'",
		relativePath: /^src\/.*\.(ts|tsx)$/,
	},
})

const CreatableBuilderFiles = scope({
	operation: "'fs.create'",
	resource: {
		kind: "'prospective-file'",
		relativePath: /^test\/.*\.test\.ts$/,
	},
})

const RunTests = scope({
	operation: "'process.spawn'",
	resource: {
		kind: "'command'",
		executable: "'bun'",
		args: ["'test'"],
	},
})

const RunBuild = scope({
	operation: "'process.spawn'",
	resource: {
		kind: "'command'",
		executable: "'bun'",
		args: ["'run'", "'build'"],
	},
})

// Builder is the union of independently inspectable grants. Because union
// widens authority, every .or() remains visible in the policy definition.
const Builder = ReadableBuilderFiles
	.or(WritableBuilderFiles)
	.or(CreatableBuilderFiles)
	.or(RunTests)
	.or(RunBuild)
```

The file rules are ordinary ArkType constraints embedded in the scope, not
scripts that enumerate or inspect the filesystem. Auteur's privileged broker
creates the candidate resource value, resolves paths and filesystem identity,
and asks whether the proposed action inhabits the scope.

Like any ArkType type, Auteur scopes follow normal set operations — scopes can
be the unions, intersections, or exclusions of other scopes. Scope definitions
are inert policy templates until `ground()` binds them to an authenticated
workspace:
```typescript
const Reviewer = scope({
	operation: "'fs.read'",
	resource: {
		kind: "'file'",
		relativePath: /^(src|docs)\//,
	},
})

const Maintainer = Builder.or(Reviewer)      // union: everything either scope permits
const Auditor = Builder.and(Reviewer)        // intersection: only what both allow

const SecretAccess = scope({
	operation: "'fs.read' | 'fs.write'",
	resource: {
		kind: "'file'",
		relativePath: /(^|\/)(\.env[^/]*|secrets\/)/,
	},
})

const SandboxedBuilder = Builder.exclude(SecretAccess)

// Grounding supplies the resource universe; it does not grant new operations.
const EngineBuilder = ground(SandboxedBuilder, workspace("~/dev/new_search_engine"))
```

Every dimension a definition does not name is maximally permissive — in
Auteur, and in every Soverain type that composes with it. An operation-only
scope covers all resources; a resource-only type, like a writ desk, covers all
operations. That is what makes the set operations idiomatic: a scope that may
write files, intersected with a desk of your creative writing, is a process
that may write files in the creative-writing directory — and nothing else.
Constrain what you mean to constrain; `.and()` supplies the other half.
Permissiveness is a property of templates, never of authority: nothing is
enforceable until `ground()` binds a definition to a workspace, and a grounded
scope decides nothing beyond it.

Auteur is built to be safe-by-default. `matches()` inspects the denotation of
an inert policy template; only a grounded scope exposes the authoritative
`allows()` decision. Failed or unknown grounding and policy decisions are
denied. And the policy root is never groundable: `ground()` refuses any
workspace that overlaps `~/.soverain` or your sva folder, so no grounded scope
can reach the rules that define it:
```typescript
const readIndex = {
	operation: "fs.read",
	resource: { kind: "file", relativePath: "src/index.ts" },
} as const

Builder.matches(readIndex)      // true — the policy branch matches, but grants nothing
EngineBuilder.allows(readIndex)  // true — authoritative inside the grounded workspace
```

## Renown 
Renown is a soft superset of natural language. It extends natural language text files, such as Markdown and comments in high level computer code, with two constructs: sequences and rags. A sequence is any span of text wrapped in `{<` and `>}`, and any `^word` inside the span is a rag on it. Rags are also sequences.

Rags are a portmanteau of 'row' and 'tag'. In data science, 'rows' are slices of datasets that refer to an aspect of the overall data. 'tags' are metadata that refer to an aspect of the data they modify. rows and tags are related tools to understand data, but are not identical — rows are mutually exclusive with one another, while tags are non-exclusive. Philosophically, rags are *neither* rows *nor* tags. Computationally, the renown compiler will collapse a rag to function as either a row or a tag depending on what you require.
> *Ask, and you shall receive:* A rag can be evaluated as a row — you can search an entire set of renown files by a rag named "confidence-level", and find all information in the set that relates to "confidence-level". A rag can also be evaluated as a tag — you can consider an entire set of data points and pull the "confidence-level" for each such point.

> *Seek, and you shall find:* rags are *not* Retrieval-Augmented Generation (RAG), which are common systems used alongside Large Language Models (LLMs) to improve consistency and accuracy of queries to established questions. Renown does not require LLMs or machine learning (ML) at all in order to function. But, the similarity between rags and RAG does not represent a conceptual collision in the Soverain worldview. They compose very well — rags are a natural entrypoint to base RAG systems on.
>> Philosophically, RAG can be thought of as an extension of rags to a subset of LLM systems. The common issue using RAG is building the retrieval dataset — how should a dataset be categorized and analyzed such that RAG systems can deterministically guarantee the highest levels of accuracy and helpfulness? rags can function as an underlying primitive that obviates that question. Because rags don't require RAG to be useful, it is in the interest of users to maintain them and use them. Initial experimentation by the dev team suggests rags are far more scalable and useful when used by LLM agents, since rags can encode context that is handled intuitively by the human brain but is difficult to communicate through linear text.

> *Knock, and the door will be opened.* The non-rigorous but beautiful intuition is that rags enable countable degrees of contextualization of sequences, which are in turn arbitrary sets of natural language. The semantic content of a sequence can be expressed as a summation over every subsequence of a sequence and every contained power series of rags, recursively. The base case is natural language documents with a single footnote — for computational ease we have confined the size of a footnote to be a single concept expressed by a finite set of hyphenated words, optionally modified by a value in standard mathematical notation — a scalar, an interval, or a finite set.

> Personal update: to every physicist I have ever mocked, forgive me. I knew not what you were doing. The next time someone at the narrows insults you for "cancelling the infinitesimals" I will find someone to hold my beer. The world owes you that much.

Every sequence has the same three-element representation: a pointer to its
nearest proper parent, its literal value, and pointers to the rags written on
it. The root has no parent, and an empty list means that no rags were written:

```typescript
export type Sequence = readonly [
	parent: SequenceId | null,
	value: string,
	rags: readonly RagId[],
]

// A RagId is also a SequenceId and a RagLexeme is also a string, so Rag is
// a restriction of Sequence: every rag is a sequence, but not conversely.
export type Rag = Sequence & readonly [
	target: SequenceId,
	value: RagLexeme,
	metaRags: readonly RagId[],
]
```

Rag membership comes from the modification edge, not from the spelling alone:
the text sequence `{<hello>}` and the rag `^hello` have the same literal value,
but only the latter is referenced from another sequence's third element. The
branded identifiers, ArkType validators, modifier representation, graph
invariants, and virtual corpus/document roots are defined in
[`renown-types.rn`](renown-types.rn).

Prose files are renown files with the `.rn` extension and compile to vanilla markdown. Source files keep their own extensions — `.ts`, `.py`, `.rs`, `.sh` — and carry renown in their comments, which the code profiles scan. Compilation is one-way — you lose sequence definitions and all rags.

The guarantee has two halves, and both are load-bearing. All files readable as .txt files that contain no unescaped `{<` or `>}` outside code blocks — in practice, nearly all of them — are already valid Renown documents and compile down to what consumers are used to. And no document is ever silently corrupted: Renown compiles faithfully or fails loudly with a location. There is no third outcome.

### Quickstart

```renown
I went {<to the store ^wink5 today>}
```

- sequence text: `to the store today`
- tags: `(wink, 5)`
- compiles to: `I went to the store today`

Tags carry values — bare integers, real scalars, intervals, and finite sets, in standard mathematical notation:

```renown
{<a fine wine ^oak3 ^vintage{1996,1998} ^sweetness[0,1) ^acidity[-1,1]>}
```

Tags are first-class: a tag instance can itself be tagged. Parentheses hold a tag's meta-tags — they describe the *tag*, not the text:

```renown
I went {<to the store ^wink5(kind,friendly(platonic9)) today>}
```

Sequences nest, and tags flow upward — a tag on an inner span also tags every containing span. Meta-tags never flow anywhere:

```renown
# weekly_report
## Monday
{<I sold a salmon ^poetic-rhythm>}.
## Thursday
{<They have won ^punchline {<I have retreated from fishing {<forever ^deadpan>}>}.
{<I shall retire to a writing life now ^posh ^comedy>}.>}
```

A sequence can span the whole file — delimiters live above Markdown's block structure, so headings and paragraphs are fair game:

```renown
{<^author(builder) ^rw(editor)
# Parser redesign
Everything in this document is one sequence, tagged once, at the top.
>}
```

### Queries

Three query kinds, each answering a different question, each with exactly one result policy:

```bash
renown query --written '^deadpan' weekly_report.rn   # where was deadpan written?
# weekly_report.rn:6  "forever"                        ^deadpan
# → every span where the tag was typed; streamable

renown query --scope '^deadpan' weekly_report.rn     # what content is in scope of deadpan?
# weekly_report.rn:5-6  "They have won I have retreated from fishing forever. …"
# → the maximal disjoint spans that inherit the tag; no overlap, no double-counting

renown query --inspect '^wink' journal.rn            # what is the nature of this wink?
# journal.rn:12  wink5 ── kind
#                      └─ friendly ── platonic9
# → the meta-tree, read directly off the instance
```

Values match in two modes. Exact is the default — you get what you wrote. Field reads modifiers as sets of reals and matches on intersection — opt in when you mean it:

```bash
renown query --written '^wink5' notes/            # matches wink5 and nothing else
renown query --written '^wink5' --field notes/    # also matches wink[4,6] — 5 is inside
renown query --scope '^confidence[0.9,1]' --field notes/  # everything asserted at ≥0.9
```

### Renown alone

Renown depends on nothing else in Soverain — no Auteur, no Writ, no AI anywhere in the loop. It is a compiler and an index, and both run standalone:

```bash
npm install renown
renown track ~/notes          # watch a directory; every save re-checks and re-indexes
renown check draft.rn         # validate: exit code + located errors, nothing else
renown compile draft.rn       # emit clean Markdown, all annotation stripped
```

Tracked files are indexed into a single SQLite database (`~/.renown/index.db`). Exact-mode lookups are a hash probe on `(name, canonical value)` straight to a posting list — every sequence carrying a tag comes back in O(1) expected time, independent of corpus size. Field-mode interval queries ride SQLite's R\*-tree module. SQLite is the default because it is one zero-config file that already covers both index shapes; swap it when your corpus stops looking like one person's notes:

| store | when it wins |
|---|---|
| SQLite (default) | single file, zero config, R\*-tree covers field mode |
| LMDB | memory-mapped reads, embedding Renown inside another tool |
| DuckDB | columnar analytics across a very large corpus |
| Postgres | many concurrent writers, a team-shared registry |

### Typed tags

Vocabulary is open — a new tag costs nothing to coin, and the registry lints near-misses (`^rhthym` when `^rhythm` exists) instead of rejecting. But a tag can be *declared*, and declarations are ArkType types that gate at compile time:

```typescript
import { tag } from "renown"

const wink = tag({ value: "number.integer" })
const confidence = tag({ value: "0 <= number <= 1" })
```

```renown
{<the lexer is single-pass ^confidence[0.95]>}   compiles
{<the lexer is single-pass ^confidence[1.5]>}    RN006 domain-violation
```

Declarations are monotone: adding one fails exactly the documents that violate it, and deleting one never breaks a compiling corpus. Migrate a vocabulary the way you migrate a codebase — loosely first, strictly where it earns it.

### Renown + Auteur

`tag()` accepts any ArkType type — and an Auteur scope *is* an ArkType type. The composition is 1:1 and one-directional: Renown never imports Auteur, but anything Auteur defines is already a valid tag declaration.

```typescript
import { ground, workspace } from "auteur"
import { tag } from "renown"
import { Builder } from "svrn"

// the scope becomes the renown tag ^builder
export const builder = tag(Builder)
```

A scope tag nested under an authorship tag records the role under which the work was authorized. The human or AI agent remains the author; its identity is provenance separate from the Auteur scope:

```renown
{<Rewrote the tokenizer as a two-state lexer. ^author(builder)>}
```

```bash
renown query --inspect '^author(builder)' ~/notes   # every span builder wrote
```

A scope tag modifying an operation tag is access control. `read`, `write`, and `exec` ship with Renown, and the shorthands are nothing but type composition — each one is exactly the union of the operations it names:

```typescript
import { tag, read, write, exec } from "renown"

// these ship as built-ins; shown because they are two lines each, not magic.
// union, not intersection: adding an operation widens a grant, and .or() is
// how authority widens — nothing here names exec, so exec stays out
export const rw = tag(read.or(write))    // read + write, no exec
export const rx = tag(read.or(exec))     // read + exec, no write
```

Roles for a workspace are idiomatically operations-only — the resource
dimension stays maximally permissive, so the documents themselves, through
their permission tags, do the narrowing:

```typescript
import { scope } from "auteur"
import { tag } from "renown"

export const Editor = scope({ operation: "'fs.read' | 'fs.write'" })
export const Deployer = scope({ operation: "'fs.read' | 'fs.write' | 'process.spawn'" })
export const Reviewer = scope({ operation: "'fs.read'" })

export const editor = tag(Editor)
export const deployer = tag(Deployer)
```

```renown
{<^rw(editor) ^rx(deployer)
# Deploy checklist
The editor may revise this checklist; the deployer may only read and run it.
>}
```

To run a document is to run its code blocks: `exec` on a writing grants exactly the fenced commands it contains, nothing more.

With the Auteur daemon running, permission tags compose by intersection with
the grounded scope assigned to an agent — both must allow, and a
permission-tagged document is closed to every role its tags do not name, so
the system stays safe-by-default:

```typescript
const Notes = workspace("~/notes")
const EditorInNotes = ground(Editor, Notes)
const DeployerInNotes = ground(Deployer, Notes)
const ReviewerInNotes = ground(Reviewer, Notes)

const writeDeploy = {
	operation: "fs.write",
	resource: { kind: "file", relativePath: "deploy.rn" },
} as const

EditorInNotes.allows(writeDeploy)    // true — Editor may write in Notes, and ^rw(editor) agrees
DeployerInNotes.allows(writeDeploy)  // false — Deployer could write, but ^rx(deployer) grants read + run only
ReviewerInNotes.allows(writeDeploy)  // false — the tags name no reviewer; both halves must allow
```

The access-control list is a sentence in the document it protects.

### Renown + Writ

Writ codegens `renown/tags` from your registry the same way it codegens `writ/desks` from your library — every tag, declared or coined, becomes an importable, typechecked identifier. Desks filter on them:

```typescript
import { desk } from "writ"
import { builder } from "renown/tags"

// every writing containing a sequence written by an agent under the builder scope
const BuilderWrote = desk({
	writings: "**/*.rn",
	renown: "^author(builder)",
})
```

And because a desk is also an ArkType type, it works as a tag too — `tag(poetry)` lets `^poetry` claim a span for the poetry desk from inside the prose.

And the hat trick? A permission tag written in a document defines a desk, and the desk narrows the scope of the human or AI agent allowed to work on it.

```typescript
import { ground, workspace } from "auteur"
import { desk } from "writ"
// the read+write Editor and its tag, from the deploy checklist above
import { Editor, editor } from "svrn"

// the queue of documents whose own text grants editor read+write
const EditorQueue = desk({
	writings: "**/*.rn",
	renown: "^rw(editor)",
})

// The desk supplies the resources and the scope supplies the operations.
// ground() snapshots the queue while turning their intersection into authority.
const ScopedEditor = ground(
	EditorQueue.and(Editor),
	workspace("~/notes"),
)
```

Drop `^rw(editor)` into a draft and it joins the live queue. The next call to
`ground()` snapshots that queue before the draft enters the editor's operative
scope; existing grounded scopes remain unchanged. Delete the tag and the next
grounding removes it. No config file changed hands, and no authorization
decision depends on live mutable query state.

### The mathematics, briefly

Renown's semantics is order-theoretic, not geometric. Sequences nest but never partially overlap, so a document's spans form a forest under containment; tags propagate upward, so the spans in scope of a tag always form an up-set of that forest — which is why every scope query has a unique answer, a canonical set of maximal disjoint spans. Written tags and full inherited tag sets are two coordinates of one structure, interconvertible by Möbius inversion on the containment order. Exact matching is canonical equality (hashable — the O(1) probe above); field matching is set intersection (interval-indexable). None of this requires vector spaces or machine learning; when a statistical layer is wanted, the multiset of tags in scope of a sequence embeds canonically into a real vector space, and that embedding — not the core semantics — is the interface for it.

## Typeset
Typeset ships one app, Writ.

### Writ
Writ extends the version control system "Git" to apply to computer based knowledge work that can be expressed as text-based documents called "writings". The goal of Writ is to create a database of all such writings on your computer, track the change in those writings over time, and enable performing analytics on them.

Writings are broadly construed, to include computer code, billing statements, creative fiction, and personal journals.

### Quickstart
Track your first few writings:
```bash
writ "my_personal_essay.txt" # track a single personal essay
writ "~/poetry" # track an old folder named "poetry" at the home directory as a 'desk'
writ "~/dev/new_search_engine" # track the entire folder named "new_search_engine" under your software projects as a 'desk', and track the folder "dev" as a desk containing "new_search_engine".
# no other sibling folders adjacent to "new_search_engine" contained in dev will be tracked
```
Under the hood, writ maintains a single "library", which is in practice a single git monorepo for your entire computer. The library keeps its own `.git` inside `~/.soverain`, entirely separate from any repository you already manage. By default, this monorepo can never be pushed to a remote server, such as GitHub. Instead, every writing tracked through writ can be seen through different "desks". A "desk" is a tag on all files in writ, filtered based on user-defined conditions. 

You can use these tags to create views. By default, your library (monorepo) comes with the following desks (tags) that could be useful:
```bash
writ desk -today # show all writings modified today
# ~/creative_writing/essays/my_personal_essay.txt
# ~/dev/new_search_engine/README.md
# ~/dev/new_search_engine/dist/index.html
# ~/dev/new_search_engine/src/index.ts
# ~/dev/new_search_engine/package.json
# ~/dev/new_search_engine/tsconfig.json
writ desk -01022003 # show all writings from January 02, 2003
#
writ desk poetry # show all writings in the desk poetry
# ~/poetry/how_much_wood_really.scriv
# ~/poetry/is_the_bird_still_singing.docx
writ desk dev # show all writings in dev
# ~/dev/new_search_engine/README.md
# ~/dev/new_search_engine/dist/index.html
# ~/dev/new_search_engine/src/index.ts
# ~/dev/new_search_engine/package.json
# ~/dev/new_search_engine/tsconfig.json
# NOTE: dev may have other directories beyond new_search_engine, but they are not tracked.
```
Flags are compiled before they run: a specific date compiles into a unix timestamp, and a natural-language date is calculated against your local timezone. You can also pass in the name of any desk as a variable. Folder names automatically become desks.

You can also define your own desks as TypeScript types through the writ package:
```TypeScript 
import { desk } from "writ"

// define a desk that contains only files that have not been looked at in 24 hours
const Cold = desk({
	writings: "**/*",
	// natural language dates compile against your local timezone, same as flags
	lastOpened: "before '24 hours ago'",
})

// define a desk that contains only TypeScript files failing tests also tracked by writ  
const RedTests = desk({
	writings: "**/*.{ts,tsx}",
	tests: "'failing'",
})
```

Desks are more than just views. Desks define how a set of files should be measured and tracked.
```TypeScript
// require git commits in a desk to define the nature of change (feature addition, bug fix, documentation change).
const Accountable = desk({
	writings: "~/dev/**",
	commit: {
		change: "'feature' | 'fix' | 'docs'",
	},
})

// require git commits in a desk that make a feature addition or bug fix as described above to always include a documentation change
const Documented = Accountable.narrow((commit) =>
	commit.change === "docs" || commit.touches("docs/** | **/*.md")
)
```

If desks are ArkType types defining collections of arbitrary text-based files managed through Writ, and scopes are ArkType types managed through Auteur and assigned to arbitrary human and AI agents, do they compose?

This isn't amateur hour:
```TypeScript
import { ground, scope, workspace } from "auteur"
// writ codegens the "writ/desks" module from your library — every desk,
// whether auto-created from a folder name or defined in TypeScript,
// becomes an importable, typechecked identifier, regenerated as desks change
import { poetry, RedTests } from "writ/desks"

// A desk constrains resources but, by default, not operations. An
// operation-only scope constrains operations but, by default, not resources.
// Their intersection supplies both halves of the policy. Neither grants any
// authority until ground() authenticates the workspace and snapshots any
// dynamic desk membership for the lifetime of the grounded scope.
const Poet = ground(
	poetry.and(
		scope({
			operation: "'fs.read'",
		}),
	),
	workspace("~/poetry"),
)

Poet.allows({
	operation: "fs.read",
	resource: { kind: "file", relativePath: "is_the_bird_still_singing.docx" },
}) // true

// RedTests selects the resources; the scope supplies the operations.
const Fixer = ground(
	RedTests.and(
		scope({
			operation: "'fs.read' | 'fs.write'",
		}),
	),
	workspace("~/dev/new_search_engine"),
)
```

Writ runs git under the hood, but never *your* git. The library is writ's own repository with its own history — no `.git` appears in your folders, and no branch, hook, index, or config of a repository you already manage is ever touched. If a tracked folder is already a git repository, git keeps behaving exactly as if writ did not exist; writ simply observes the same files into the library:
```bash
cd ~/dev/new_search_engine
git status   # your repo, your branches, your remotes — writ leaves them alone
git push     # fine — this pushes your repo; the library itself still never pushes
```

When a desk deserves a repository of its own, promote it. `writ init` asks first, then creates a fresh git repo at the desk's root and seeds it with the desk's history replayed from the library — provenance from the day tracking began, not the day the repo was born:
```bash
writ init poetry
# Turn desk "poetry" (2 writings, tracked since May) into a git repository at ~/poetry? [y/N] y
# Initialized ~/poetry/.git — history replayed from the library

cd ~/poetry
git remote add origin git@github.com:you/poetry.git
git push -u origin main
``` 

Writ defaults to several best practices to make accountability painless. But no pain no gain, and defaults are just rules. Rules are made in anticipation of non-compliance, and we provide the following:
```bash
# modify writ to never track .txt files
writ config track --never "**/*.txt"
# modify writ to always ask before tracking .md files
writ config track --ask "**/*.md"
# modify writ to never track files in the directory about your secret crush
writ config track --never "~/journal/do_not_open/**"
# modify writ to track all environment and secret files in a desk called "!danger_secrets", regardless of other requirements
writ config track --always --desk '!danger_secrets' "**/.env* | **/secrets/** | **/*.pem"
```

### The audit loop
Every decision a grounded scope makes is recorded in the library. When the Auteur daemon answers `allows()` — yes or no — writ appends the decision to the record of the writing it concerned (the prospective writing, for creations): which grounded scope asked, the proposed action, the deciding branch, and the pin of the policy that decided. Decisions that concern no writing, like `process.spawn`, are recorded against the workspace itself. The library is a history of what happened *and* what was refused.

Decisions are metadata on writings, exactly like `commit` and `lastOpened`, so desks select on them:

```typescript
import { desk } from "writ"
import { EngineBuilder } from "svrn"

// everything EngineBuilder has ever touched — provenance read off the record
const BuilderTouched = desk({
	decisions: { by: EngineBuilder, operation: "'fs.write' | 'fs.create'", allowed: "true" },
})

// everything it was refused — the shape of the cage, kept in plain sight
const BuilderDenied = desk({
	decisions: { by: EngineBuilder, allowed: "false" },
})
```

One law carries much of the system: `desk(scraper)` — everything a sprint has ever touched — is a decision filter, and the `^author` provenance meta-tags that memore appends are read from the same record. Authority is exercised through the broker, and the broker writes home.


## Hue
Beauty is in the eye of the beholder because meaning is personal.

### Memore

Memore extends the concept of memory, across both AI and human agents. It is pronounced like "memoir" for good reason — in addition to being one of the highest forms of art, memoirs are stylized memories — they mix fact and fiction in an effort to create truth beyond what can be discovered in reality.

Memore exposes one base type for users: narratives. A narrative is a single lesson about a memory. A memory is anything the agent did at all — memory is the full record of every thought an agent has ever had, every decision it has ever made, and every result it ever got back. The agent does not write this record; it is written for the agent. Thoughts are the agent's own output, decisions are the audit loop's entries (which grounded scope asked, what it proposed, what the broker answered), and results are whatever came back. Memore keeps them in order as one renown document per agent, and every entry is a sequence — memore appends the `^author` provenance meta-tags as it records:

```renown
{<^memory(decision) ^at1755734400 ^author(EngineBuilder)
EngineBuilder asked fs.write on src/lexer.ts ^allowed>}
{<^memory(result) ^at1755734402 ^author(EngineBuilder)
bun test — 41 passed, 2 failed: parser/unicode.test.ts ^exit1>}
{<^memory(thought) ^at1755734410 ^author(EngineBuilder)
the unicode failures began when I normalized input in the lexer, not the parser>}
```

Nothing here is a narrative yet. A memory is a fact about the past. A narrative is what was learned from it, and it is written *into* the memory, in renown, as a nested sequence carrying `^narrative`. One memory, two lessons:

```renown
{<^memory(result) ^at1755734402 ^author(EngineBuilder)
bun test — 41 passed, 2 failed: parser/unicode.test.ts ^exit1
	{<^narrative normalize at the boundary where bytes become text, never downstream of it>}
	{<^narrative a test that fails on unicode and passes on ascii is a lexer bug until proven otherwise>}
>}
```

A narrative contains exactly one lesson. Two lessons are two narratives — a memory can carry as many as it taught. The TypeScript is the same shape as the renown, and the representation is Renown's own three elements with the parent pinned to a memory:

```typescript
import { narrative, recall } from "memore"

const unicodeRun = recall.one({ kind: "'result'", exit: 1, about: "unicode" })

export const boundary_normalization = narrative({
	of: unicodeRun,
	lesson: `normalize at the boundary where bytes become text, never
	downstream of it`,
})
```
```typescript
// a MemoryId is a SequenceId: any sequence in the record is a memory
export type MemoryId = SequenceId

// a narrative is a sequence whose parent is a memory and whose value is one
// lesson — a restriction of Sequence, exactly as Rag is
export type Narrative = Sequence & readonly [
	of: MemoryId,
	lesson: string,
	rags: readonly RagId[],
]
```

Using a narrative is itself a memory. When an agent recalls `boundary_normalization` and acts on it, the decision is recorded with an influence rag, and the act's result is recorded after it, as always. If using the narrative in that particular instance triggers reflection on the narrative — it held, it failed, it held only under a condition — the narrative is treated as a memory and the reflection is written under it:

```renown
{<^narrative normalize at the boundary where bytes become text, never downstream of it
	{<^narrative this held for the parser and the CSV importer and failed for the
	PDF path, where the boundary sits inside a library I do not own — the lesson
	is about boundaries I control>}
>}
```

This is why memory in Soverain is a graph of sequences. Each narrative on a memory is an embedded sequence; each narrative that is then treated as a memory embeds a further narrative as a subsequence. Depth is unbounded, and the structure is Renown's: sequences nest but never partially overlap, so a record is a forest under containment, rags flow upward from a reflection to the lesson to the memory that taught it, and every recall query has one canonical answer.

### Memoir

`memore memoir` compiles a record the way renown compiles a document: narratives ranked by relevance, roots first, reflections beneath their lessons, fact from the record and the stylization that surviving relevance provides. It is what an agent reads at the start of a session, and it is what a human reads to learn what an agent has learned.

```bash
memore memoir EngineBuilder              # the whole memoir, ranked
memore memoir EngineBuilder --about unicode --limit 5
memore memoir EngineBuilder --tide 2026-08-14   # replayed at a past tide, byte-identical
```

### Narratives are processes

A narrative is a soverain process like every primitive, so every projection is already there — but notice what a narrative does not have. A sprint acts; a narrative remembers. A sprint is a linked list with a pinned spine; a narrative is a forest with no spine at all — nothing in memore is enacted, pinned, or enforced. A sprint's tissue is judged; a narrative's lesson is weighed, by will. Where a scope names files and a narrative names none, the intersection removes nothing and the lesson rides on top as guidance:

```typescript
import { tag } from "renown"
import { desk } from "writ"
import { Builder, boundary_normalization } from "svrn"

// a builder that carries the lesson: permissions pass through untouched, and
// the narrative is injected into its prompt in relevance order
export const LexerBuilder = Builder.and(boundary_normalization)

// the narrative as a rag: {<the decoder ^boundary_normalization>} claims the
// span for the lesson, and declares influence when that span is acted on
export const boundary = tag(boundary_normalization)

// the narrative as a desk: every writing the lesson has ever influenced — a
// decision filter over the audit loop's record, read off the ^influence edges
const Influenced = desk(boundary_normalization)
```

The casing convention is one rule long: everything the libraries ship is lowercase, and so is every ambient default you export from `sva`. Types you name for yourself may take the upper case to mark them as yours: `Builder`, `LexerBuilder`. One glance tells you whose rule you are reading.

Scopes, versions, rags, narratives: s-v-r-n. Every sequence has an antecedent and can be modified by a rag, and a narrative is that rule applied to a life — which is why the stack ships as svrn3.



## Arc
### Relevance is will

Memore does not ask a model which memories matter. Neither does Arc; but Arc computes it, with a will engine that models economic transactions between networks of creators (human, agent, or otherwise) as a gift economy.

Every originating memory — a root of the record, a memory with no narrative above it — is a lens house of its own, and the agent is the evaluator principal of its own house. The agent's revealed preferences are its acts: which narratives it recalled and then acted on, and whether the act was accepted. Value is minted only at confirmed outcomes, never at declarations:

- When an agent acts, it declares influence: `^influence(boundary_normalization, primary)` on the decision, naming every narrative known to have shaped the act, with materiality. Every declaration dilutes the others; an undeclared influence is a missing edge, never a repaired one.
- When the outcome is revealed — the broker allowed the act, the tests passed, the writing was merged, accepted, or deployed on the superuser's ledger — will mints at the result and flows backward along the influence edges: result to decision, decision to the narratives it declared, narrative to the memory that taught it, and on down to the reflections beneath.
- Will decays by half-life every tide. The decay rate is pinned as evaluator input, so a historical tide replays byte for byte.
- Influence edges point backward in time only, so the graph is acyclic. Relevance is one pass over a DAG in reduced rational arithmetic — clock-free, model-free, network-free.

```typescript
import { recall, relevance } from "memore"

// the relevance of a narrative is the decayed will that has flowed to it —
// a reduced rational, never a float, identical on every replay
relevance(boundary_normalization)   // 13/32

// recall ranks by relevance; the top of the list is what a prompt receives
recall.narratives({ about: "unicode", limit: 5 })
```

The constitution of will carries over unchanged. Relevance evaluates memories, never agents. It ranks and explains; deterministic gates decide — no recall result is ever an input to `allows()`. And the ledger is the gradient: an agent that can read its own relevance ledger can climb it, so the model is more useful once Auteur provable separation lands and the ledger can be walled from the agent it values. The types land now, because this is how memory, memoir, and effectiveness are modeled across the ecosystem, and the wall is what will make the model honest.

## Klint

### Sprints
A sprint is an extension of programming linting tools. A sprint is a recursive data structure containing a spine (a pinned evaluator), tissue (non-deterministic judgement criteria), and a pointer to another sprint, or none.

A spine is a pinned evaluator: a content-addressed deterministic artifact — a sealed script, or a model frozen together with its decoding parameters. The pin is what keeps the hard half hard: the same spine over the same input reproduces, byte for byte, whether the artifact is code or weights. And position sets a pinned artifact's powers: composed as a constraint — the same artifact standing as a spectacle's guarantee — it may only deny; enacted as a spine, it acts.

Tissue, the soft half, is interpreted by the ambient judge: a pinned evaluator resolved from your `sva-judge`, soverain default supplied — the same sugar as every other coordinate. A sprint never names its judge unless it means to, and a sprint whose work is judgement, like an enacted rag, simply has the judge as its spine.
```typescript
import { sprint } from "sprint"

const deduper = sprint({
	spine: "./scrape/dedupe.ts",
	tissue: `/goal collapse near-duplicate rows without dropping
	legitimate repeats`,
})

// the pointer: a sprint is a linked list of passes — scrape, then dedupe.
// `next` defaults to none, so deduper above is the end of its chain
export const scraper = sprint({
	spine: "./scrape/spine.ts",
	tissue: `/goal modify and re-run the spine until it returns data in the
	shape that the consumer of the scraper expects`,
	next: deduper,
})
```

A sprint has spectacle anatomy — and sprints, spectacles, tags, desks, and scopes are all processes, one type seen from five coordinates. Every projection is already there:
```typescript
import { spectacle } from "klint"
import { scraper, modular_change } from "svrn"

// spine and tissue are spectacle anatomy — guarantee and guidance, the
// hard half and the soft half. spectacle() composes a sprint like any other
// spectacle: intersection
export const careful_scraper = spectacle(scraper, modular_change)
```
```typescript
import { tag } from "renown"
import { scraper } from "svrn"

// same move as tag(poetry): the sprint becomes a renown tag, and writing
// {<paste the raw table here ^scrape>} claims that span for the sprint
export const scrape = tag(scraper)
```
```typescript
import { desk } from "writ"
import { scraper } from "svrn"

// a sprint viewed as a desk is everything the sprint has ever touched —
// a decision filter over the audit loop's record
const ScrapeQueue = desk(scraper)
```
```typescript
import { ground, workspace } from "auteur"
import { scraper } from "svrn"

// a sprint viewed as a scope may let its assigned agent read the worklist,
// edit the sprint's spine,
// and execute it — nothing else.
const Scraper = ground(scraper, workspace("~/svrn/scrape"))

const readSpine = {
	operation: "fs.read",
	resource: { kind: "file", relativePath: "spine.ts" },
} as const

scraper.matches(readSpine)  // true — symbolic membership, no authority
Scraper.allows(readSpine)   // true — live, fail-closed elsewhere
``` 