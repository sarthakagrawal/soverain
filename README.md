# Soverain
## Overview
Soverain is an open source stack of 5 composable primitives that attempt to generalize best-practices from traditional software engineering to computer based knowledge work. The system can be used with or without modern LLM systems, including frontier AI providers and local AI setups. All data stays local by default. 

The 5 primitives can be called as libraries into individual pieces of software, run as individual background services to enforce invariants for computer based knowledge work, or used as a single composed application to create higher levels of control and oversight over your work. 

## Motivation
As of July 2, 2026, the rate of progress of frontier AI models has rapidly eclipsed the world's expectations of what machines can do. Soverain takes as given that the potential capability of machines is unbounded and trivially exceeds the capacity of the present day global economy. While many ask: "what can machines do?", we ask a better question: "what should machines do?" In the words of arguably the greatest writer of the 20th century — with great power comes great responsibility.

These primitives are a first-pass attempt to democratize the institutionalize knowledge of 80th percentile software product teams: isolation & containment (harkness), provenance & history (writ), communication & collaboration (renown), agent memory and standard operating procedures (memore), automation & refactoring (sprint).

## Install
Soverain is built for Linux in Rust and TypeScript. All user interaction is through TypeScript files. Install Soverain through the package manager of your choice. All work with Soverain is done in TypeScript. Low level utilities are built in Rust.

On Linux only, to install Soverain and run the 5 primitives on your system as 24/7 background daemons:
```bash 
npm install soverain
sudo soverain
```

On Mac, Windows, and Linux, to install Soverain and set up a folder where you can customize your personal setup:
```bash 
npm install soverain
soverain init <target-directory>
```

By default, Soverain init will name your personal settings folder "sva" and create it with standard defaults at your root folder "~/sva". "soverain init" and "sudo soverain" both install the soverain system at ~/.soverain.

**Note:** Linux users seeking to run the harkness daemon, you can only control file visibility and access to users (AI models, automated services, or human users) when their access excludes both the .soverain install folder and the "sva" folder. Otherwise, the user can modify the access controls established in sva or the background system in .soverain.

## Quickstart
Soverain defines knowledge as a process. All soverain types inherit the canonical process type:
```typescript
import {type} from "arktype"
const process = type({
	p-goal = [spectacle] // spectacle is syntactic sugar for "sva-spectacle" and defaults to soverain defined default "spectacle" in absence of a user defined "sva-spectacle"
	p-substrate =  [Desk] // analogous syntatic sugar
	p-criteria = [Rag] // analogous syntatic sugar
	p-method = [Sprint]  // analogous syntatic sugar
	p-scope = [Scope] // analogous syntatic sugar
})
```

```typescript
import { process } from "soverain"
import { RedTests } from "writ/desks"
import { Builder, evaluatedConfidence, scraper, tdd } from "sva"

// Each entry is a restriction of its corresponding canonical type:
// spectacle, Desk, Rag, Sprint, and Scope, respectively.
export const svaProcess = process.and({
	"p-goal": [tdd],
	"p-substrate": [RedTests],
	"p-criteria": [evaluatedConfidence],
	"p-method": [scraper],
	"p-scope": [Builder],
})
```

## Harkness
Harkness extends the TypeScript validator "ArkType" to transform resource and
process access control into type membership. Harkness does not define human or
AI agents. It defines scopes around them: what a given agent or process can see
and do on a computer or individual workspace, plus infrastructure to enforce
those boundaries. Soverain contains and manages agents by assigning and
composing scopes; the identity and implementation of the actor remain separate
from its scope.

A Harkness scope is an ArkType type over proposed actions. Each branch declares
an operation and the resources on which that operation is allowed. Harkness
accepts ArkType's declarative types, literals, regular expressions, unions,
intersections, and exclusions, then compiles them into canonical policy data.
Enforceable scopes cannot contain arbitrary functions such as `.narrow()`,
`.filter()`, or `.pipe()`; authorization must remain inspectable and
deterministic.

### Quickstart 
Create your first scope:
```typescript
import { ground, scope, workspace } from "harkness"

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
scripts that enumerate or inspect the filesystem. Harkness's privileged broker
creates the candidate resource value, resolves paths and filesystem identity,
and asks whether the proposed action inhabits the scope.

Like any ArkType type, Harkness scopes follow normal set operations — scopes can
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
const SvaBuilder = ground(SandboxedBuilder, workspace("~/sva"))
```

Harkness is built to be safe-by-default. `matches()` inspects the denotation of
an inert policy template; only a `GroundedScope` exposes the authoritative
`allows()` decision. Failed or unknown grounding and policy decisions are
denied:
```typescript
const readIndex = {
	operation: "fs.read",
	resource: { kind: "file", relativePath: "src/index.ts" },
} as const

Builder.matches(readIndex)    // true — the policy branch matches, but grants nothing
SvaBuilder.allows(readIndex)  // true — authoritative inside the grounded ~/sva
```

## Writ
Writ extends the version control system "Git" to apply to computer based knowledge work that can be expressed as text-based documents called "writings". The goal of Writ is to create a database of all such writings on your computer, track the change in those writings over time, and enable performing analytics on them.

Writings are broadly construed, to include computer code, billing statements, creative fiction, and personal journals.

### Quickstart
Track your first few writings:
```bash
writ "my_personal_essay.txt" # track a single personal essay
writ "~/poetry" # track an old folder named "poetry" at the home directory as a 'desk'
writ "~/dev/new_search_engine" # track the entire folder named "new-search-engine" under your software projects as a 'desk', and track the folder "dev" as a desk containing "new-search-engine".
# no other sibling folders adjacent to "new-search-engine" contained in dev will be tracked
```
Under the hood, writ maintains a single "library", which is in practice a single git monorepo for your entire computer. By default, this monorepo can never be pushed to a remote server, such as GitHub. Instead, every writing tracked through writ can be seen through different "desks". A "desk" is a tag on all files in writ, filtered based on user-defined conditions. 

You can use these tags to create views. By default, your library (monorepo) comes with the following desks (tags) that could be useful:
```bash
writ desk -today # show all writings modified today
# ~/creative_writing/essays/my-personal-essay.txt
# ~/dev/new_search_engine/README.md
# ~/dev/new_search_engine/dist/index.html
# ~/dev/new_search_engine/src/index.ts
# ~/dev/new_search_engine/package.json
# ~/dev/new_search_engine/tsconfig.json
writ desk -0102003 # show all writings from January 02, 2003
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
You can pass in commands that must be compiled as flags, like a specific date into a unix timestamp that can be run in the machine, or a natural language date that must be calculated against your local timezone. You can also pass in the name of any desk as a variable. Folder names automatically become desks.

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

// require git commits in a desk that make a feature addition or bug fix as describe above to always include a documentation change
const Documented = Accountable.narrow((commit) =>
	commit.change === "docs" || commit.touches("docs/** | **/*.md")
)
```

If desks are ArkType types defining collections of arbitrary text-based files managed through Writ, and scopes are ArkType types managed through Harkness and assigned to arbitrary human and AI agents, do they compose?

This isn't amateur hour:
```TypeScript
import { ground, scope, workspace } from "harkness"
// writ codegens the "writ/desks" module from your library — every desk,
// whether auto-created from a folder name or defined in TypeScript,
// becomes an importable, typechecked identifier, regenerated as desks change
import { poetry, RedTests } from "writ/desks"

// A Desk snapshot is an ArkType resource definition with frozen membership.
// ground() binds that definition to the authenticated workspace.
const PoetrySnapshot = poetry.snapshot()
const Poet = ground(
	scope({
		operation: "'fs.read'",
		resource: PoetrySnapshot,
	}),
	workspace("~/poetry"),
)

Poet.allows({
	operation: "fs.read",
	resource: { kind: "file", relativePath: "is_the_bird_still_singing.docx" },
}) // true

// RedTests selects the resources; the surrounding Scope supplies operations.
const RedTestsSnapshot = RedTests.snapshot()
const Fixer = ground(
	scope({
		operation: "'fs.read' | 'fs.write'",
		resource: RedTestsSnapshot,
	}),
	workspace("~/dev/new_search_engine"),
)
```

Because writ runs git under the hood, you can use standard git commands in any folder you run Writ on.
```bash
cd ~/dev/new_search_engine
git status
# On branch main
# nothing to commit, working tree clean

# set upstream remote to be at GitHub
git remote add origin git@github.com:you/new_search_engine.git
# push local git repo to GitHub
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


## Renown 
Renown is a soft superset of natural language. It extends natural language text files, such as Markdown and comments in high level computer code, with two constructs: sequences and rags. A sequence is any span of text wrapped in `{<` and `>}`, and any `^word` inside the span is a rag on it. Rags are also sequences.

Rags are a portmanteau of 'row' and 'tag'. In data science, 'rows' are slices of datasets that refer to an aspect of the overall data. 'tags' are metadata that refer to an aspect of the data they modify. rows and tags are related tools to understand data, but are not identical — rows are mutually exclusive with one another, while tags are non-exclusive. Philosophically, rags are *neither* rows *nor* tags. Computationally, the renown compiler will collapse a rag to function as either a row or a tag depending on what you require.
> *Ask, and you shall receive:* A rag can be evaluated as a row — you can search an entire set of renown files by a rag named "confidence-level", and find all information in the set that relates to "confidence-level". A rag can also be evaluated as a tag — you can consider an entire set of data points and pull the "confidence-level" for each such point.

> *Seek, and you shall find:* rags are *not* Retrieval-Augmented Generation (RAG), which are common systems used alongside Large Language Models (LLM's) to improve consistency and accuracy of queries to established questions. Renown does not require LLM's or machine learning (ML) at all in order to function. But, the similarity between rags and RAG does not represent a conceptual collision in the Soverain worldview. They compose very well —> rags are a natural entrypoint to base RAG systems on.
>> Philosophically, RAG can be thought of as an extension of rags to a subset of LLM systems. The common issue using RAG is building the retrieval dataset — how should a dataset be categorized and analyzed such that RAG systems can deterministically guarantee the highest levels of accuracy and helpfulness? rags can function as an underlying primitive that obviates that question. Because rags don't require RAG to be useful, it is in the interest of users to maintain them and use them. Initial experimentation by the dev team suggests rags are far more scalable and useful when used by LLM agents, since rags can encode context that is handled intuitively by the human brain but is difficult to communicate through linear text.

> *Knock, and the door will be opened.* The non-rigorous but beautiful intuition is that rags enable countable degrees of contextualization of sequences, which are in turn arbitrary sets of natural language. The semantic content of a sequence can be expressed as a summation over the every subsequence of a sequence and every contained power series of rags, recursively. The base case is natural language documents with a single footnote — for computational ease we have confined the size of a footnote to be a single concept expressed by a finite set of hyphenated words, optionally modified by a real scalar quantity.

> Personal update: to every physicist I have ever mocked, forgive me. I knew not what you were doing. The next time someone at the narrows insults you for "cancelling the infitesimals" I will find someone to hold my beer. The world owes you that much.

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
[`renown-types.md`](renown-types.md).

Files can be flagged as renown files by appending `.rn` to the extension, e.g. "scraping_script.py.rn" or "numericalTypes.ts.rn" by convention and compile to the initial base extension (e.g. scraping_script.py.rn —> scraping_script.py). Files written with plain .rn extensions compile to vanilla markdown. Compilation is one-way —> you lose sequence definitions and all rags.

The guarantee has two halves, and both are load-bearing. All files readable as .txt files that contain no unescaped `{<` or `>}` outside code blocks — in practice, ~all of it — are already valid Renown documents and compile down to what consumers are used to. And no document is ever silently corrupted: Renown compiles faithfully or fails loudly with a location. There is no third outcome.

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
{<I shall retire to a writing life now ^posh,comedy>}.>}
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

Renown depends on nothing else in Soverain — no Harkness, no Writ, no AI anywhere in the loop. It is a compiler and an index, and both run standalone:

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

### Renown + Harkness

`tag()` accepts any ArkType type — and a Harkness scope *is* an ArkType type. The composition is 1:1 and one-directional: Renown never imports Harkness, but anything Harkness defines is already a valid tag declaration.

```typescript
import { ground, workspace } from "harkness"
import { tag } from "renown"
import { Builder, Deployer, Reviewer } from "sva"

// the scope becomes the renown tag ^builder
export const builder = tag(Builder)
```

A scope tag nested under an authorship tag records the role under which the work was authorized. The human or AI agent remains the author; its identity is provenance separate from the Harkness scope:

```renown
{<Rewrote the tokenizer as a two-state lexer. ^author(builder)>}
```

```bash
renown query --inspect '^author(builder)' ~/notes   # every span builder wrote
```

A scope tag modifying an operation tag is access control. `read`, `write`, and `exec` ship with Renown, and the shorthands are nothing but type composition — each one is exactly the operations beneath it:

```typescript
import { tag, read, write, exec } from "renown"

// these ship as built-ins; shown because they are two lines each, not magic
export const rw = tag(read.and(write))   // read + write, no exec
export const rx = tag(read.and(exec))    // read + exec, no write
```

```renown
{<^rw(builder) ^rx(deployer)
# Deploy checklist
Builder may revise this checklist; deployer may only read and run it.
>}
```

With the Harkness daemon running, permission tags compose by intersection with
the grounded scope assigned to an agent — both must allow, so the system stays
safe-by-default:

```typescript
const Notes = workspace("~/notes")
const BuilderInNotes = ground(Builder, Notes)
const DeployerInNotes = ground(Deployer, Notes)
const ReviewerInNotes = ground(Reviewer, Notes)

const writeDeploy = {
	operation: "fs.write",
	resource: { kind: "file", relativePath: "deploy.rn" },
} as const

BuilderInNotes.allows(writeDeploy)   // true — ^rw(builder) includes write
DeployerInNotes.allows(writeDeploy)  // false — ^rx(deployer) excludes write
ReviewerInNotes.allows(writeDeploy)  // false — no grant names reviewer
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
import { ground, scope, workspace } from "harkness"
import { desk } from "writ"
import { tag, rw } from "renown"

const Editor = scope({
	operation: "'fs.write'",
	resource: {
		kind: "'file'",
		relativePath: /\.rn$/,
	},
})
export const editor = tag(Editor)

// the queue of documents whose own text grants editor read+write
const EditorQueue = desk({
	writings: "**/*.rn",
	renown: "^rw(editor)",
})
const EditorQueueSnapshot = EditorQueue.snapshot()

// The Desk is an ArkType resource definition. Intersect it with the editor's
// request type, then ground the result before it becomes authority.
const ScopedEditor = ground(
	Editor.and(
		scope({
			operation: "'fs.write'",
			resource: EditorQueueSnapshot,
		}),
	),
	workspace("~/notes"),
)
```

Drop `^rw(editor)` into a draft and Writ publishes a new queue snapshot;
Harkness grounds that revision before the draft enters the editor's operative
scope. Delete the tag and the next grounded revision removes it. No config file
changed hands, and no authorization decision depends on live mutable query
state.

### The mathematics, briefly

Renown's semantics is order-theoretic, not geometric. Sequences nest but never partially overlap, so a document's spans form a forest under containment; tags propagate upward, so the spans in scope of a tag always form an up-set of that forest — which is why every scope query has a unique answer, a canonical set of maximal disjoint spans. Written tags and full inherited tag sets are two coordinates of one structure, interconvertible by Möbius inversion on the containment order. Exact matching is canonical equality (hashable — the O(1) probe above); field matching is set intersection (interval-indexable). None of this requires vector spaces or machine learning; when a statistical layer is wanted, the multiset of tags in scope of a sequence embeds canonically into a real vector space, and that embedding — not the core semantics — is the interface for it.

## Memore

Memore extends the concept of memory, across both AI and human agents. It is pronounced like "memoir" for good reason — in addition to being one of the highest forms of art, memoirs are stylized memories -- they mix fact and fiction in an effort to create truth beyond what can be discovered in reality.

Memore exposes one base type for users: Spectacles. Spectacles are ways of looking as things, and include deterministic guarantees enforced by ArkType at both compile-time and run-time along with natural language guidance about how that thing is done. A "spectacle" is also something visually striking, and a well written spectacle should lead to spectacles in your work.

```typescript
import { scope } from "harkness"
import { spectacle } from "memore"

// the hard half: a deterministic guarantee. `never` is Harkness exclusion
// packaged as a field — changes merge, always; rebase does not exist here
const git_prefer_merge = spectacle({
	never: scope({
		operation: "'process.spawn'",
		resource: {
			kind: "'command'",
			executable: "'git'",
			subcommand: "'rebase'",
		},
	}),
})


// the spectacle contains the deterministic guarantee and the guidance — read by a human or injected as a prompt into an AI agent
const commit_message = spectacle({
	guarantee: git_prefer_merge
	guidance: `One imperative subject line under 50 characters, a blank line,
	then a body explaining what changed and why — never how. The diff
	already says how.`,
})

const git_merge_no_breaking = spectacle({
	guarantee: [link to script that runs conformance test suite]
	guidance: "make sure the guarantee is evaluating if the potential merge changes the guaranteed functinonality of the applictaion per the documentation"
})

// spetacles compose the way scopes compose — spectacle(a, b) is intersection
export const git = spectacle(git_merge_no_breaking, commit_message)
```

A spectacle exported under the name of a command binds to that command — soverain compiles your `sva` the same way writ codegens `writ/desks`, so `export const git` shims `git` in every soverain-active terminal. The shim enforces `git_prefer_merge` deterministically: `git rebase` is refused, and `git pull` runs with merge preconfigured, so git never stops to ask how to reconcile divergent branches. `commit_message` rides the same shim through git's own commit-template mechanism — a human sees the guide in their editor at commit time. An AI agent receives both halves through the type system instead: the Soverain scope assigned to the agent is intersected with the `git` spectacle, so the rebase exclusion is checked like any other Harkness permission, and the guide is injected into the agent's prompt when it generates a commit message.

spectacles take other spectacles as readily as config:

```typescript
const modular_change = spectacle({
	guide: `A modular change is the smallest edit that leaves the document
	coherent: one idea, one seam, reviewable alone, reversible alone.
	Make one at a time.`,
})

// a style of work: test-driven development. a spectacle is a Harkness scope,
// so every guarantee Harkness scopes get, spectacles get too
export const tdd = spectacle(git, modular_change)
```

Memore spectacles aren't just composable with other primitive types exposed by Soverain -- they are isomorphic. Under the hood, a tdd type and a builder type are both soverain scopes.
```typescript
import { ScopeType } from "harkness"
import { Builder, tdd } from "sva"

Builder.extends(ScopeType)   // true — a builder is a soverain scope
tdd.extends(ScopeType)       // true — and so is a spectacle
Builder.and(tdd)             // one .and(), no adapter: both sides are scopes
```

All of your scopes can have the same git spectacle:
```typescript
// sva/scopes.ts — the same override pattern harkness itself documents
import { ScopeType } from "harkness"
import { git } from "./spectacles"

// every scope defined through your constructor carries the git spectacle
export const scope = ScopeType.merge(git)
```
This is one of the beautiful conceits of making types first class. Library types are lower-case by convention. As you develop your own defaults, you can create your own types in your "sva" directory. This enables you to have fine-grained control over your system.

Although the tdd spectacle is technically a scope, it is a scope that has no file permissions -- no right to read, write, or execute anything. This is by design. Test-driven development is a style of work. Any agent (builder, breaker, writer, designer) may want to work in that style.
```typescript
import { Builder, Designer, tdd } from "sva"

// intersection, not union: a spectacle constrains, and constraints conjoin.
// tdd names no files, so it removes nothing — permissions pass through
// untouched, and the discipline binds on top
export const TddBuilder = Builder.and(tdd)
export const TddDesigner = Designer.and(tdd)
```

spectacles have natural composition with Desks too.
```typescript
import { scope } from "harkness"
import { desk } from "writ"
import { spectacle } from "memore"
import { tdd } from "sva"

// redefined with a spectacle: every interaction with a writing in RedTests —
// human or agent — now happens through test-driven development
const RedTests = desk({
	writings: "**/*.{ts,tsx}",
	tests: "'failing'",
	spectacle: tdd,
})

// the hard half provably bans linting; the soft half is just good taste
const Poetry = desk({
	writings: "~/poetry/**",
	spectacle: spectacle({
		never: scope({
			operation: "'process.spawn'",
			resource: {
				kind: "'command'",
				executable: "'eslint' | 'prettier'",
			},
		}),
		guide: "Never use the word 'moist'.",
	}),
})
```

And rags.
```typescript
import { spectacle } from "memore"
import { confidenceLevel } from "renown/tags"

// provenance as law: modifying any sequence appends the actor's identity —
// the human or AI agent's uid, actor kind, and name ride as meta-tags under
// ^author. the daemon appends them for managed work; a human editing outside
// Soverain is asked for them at commit time
const attributed = spectacle({
	modify: { renown: "^author" },
})

// a confidence rag that carries the spectacle of its own evaluation
export const evaluatedConfidence = confidenceLevel.and({
	spectacle: spectacle({
		guide: `Confidence is the probability you would bet at. Check the claim
		against its sources before scoring. 0.5 means you learned nothing;
		never write 1.`,
	}),
})
```

## Sprint
A sprint is an extension of programming linting tools. A sprint is a recursive data structure containing a spine (deterministic code), tissue (non-deterministic judgement criteria), and a pointer to another sprint or None.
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

Sprints are spectacles, which are tags, which are desks, which are scopes.
```typescript
import { spectacle } from "memore"
import { scraper, modular_change } from "sva"

// spine and tissue are spectacle anatomy — the hard half and the soft half.
// spectacle() composes a sprint like any other spectacle: intersection
export const careful_scraper = spectacle(scraper, modular_change)
```
```typescript
import { tag } from "renown"
import { scraper } from "sva"

// same move as tag(poetry): the sprint becomes a renown tag, and writing
// {<paste the raw table here ^scrape>} claims that span for the sprint
export const scrape = tag(scraper)
```
```typescript
import { desk } from "writ"
import { scraper } from "sva"

// a sprint viewed as a desk is everything the sprint has ever touched
const ScrapeQueue = desk(scraper)
```
```typescript
import { ground, workspace } from "harkness"
import { scraper } from "sva"

// a sprint viewed as a scope may let its assigned agent read the worklist,
// edit the sprint's spine,
// and execute it — nothing else.
const Scraper = ground(scraper, workspace("~/sva/scrape"))

const readSpine = {
	operation: "fs.read",
	resource: { kind: "file", relativePath: "spine.ts" },
} as const

scraper.matches(readSpine)  // true — symbolic membership, no authority
Scraper.allows(readSpine)   // true — live, fail-closed elsewhere
```
