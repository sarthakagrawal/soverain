commit e9b0bf5fc3093aeac785a8918edbc78059494a1a
Author: VSC E2E <vsc-e2e@soverain.invalid>
Date:   Wed Sep 2 11:17:37 2026 -0400

    docs(readme): consistency fixes from reviews/readme-v2-review.rn — potential/kinetic Arc, coordinates on the six nouns, five→six, svrn, section order, spec-valid examples
    
    Protected-path: README.md — agent-authored bytes under Sarthak's directive to
    replace the README with READMEv2 (prompts/2026-09-02-0253-...). Every edit is
    listed in reviews/readme-v2-review.rn §6 and is a consistency fix, not new
    design: B1 rewritten on his 02:53 clarification (interactions accumulate
    potential; will mints only at a confirmed outcome at the outcome's weight plus
    the potential gathered; minted will flows backward); B2 examples and prose
    seated on the five coordinates his type names, sprint as the process; B3 six
    not five, svrn not sva, lowercase auteur, `## Typeset` with `### Writ`
    beneath, sections ordered as the Overview (Auteur, Renown, Typeset, Hue, Arc,
    Klint), spectacle imported from klint; carried defects: `^confidence[0.95]`
    per spec §2.3 rule 2, renown-types.rn link, comment-carried renown per
    ADR-0035, the maintenance parenthetical removed, the goodwill remnant, human.
    Two narrowings he may reverse: "Obsidian" removed (no such extension ships),
    and Auteur's enforcement sentence qualified per AGENTS.md's advisory rule.
    Human-Approved: directive-level; these edits are on the approvals desk
    (card readme-v2-fixes) for his read
    AI-Authored: true
    
    Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>

diff --git a/README.md b/README.md
index e62e0c4..1402143 100644
--- a/README.md
+++ b/README.md
@@ -4,7 +4,7 @@ Soverain is an open source stack of 6 composable primitives that attempt to gene
 
 The 6 primitives are computer science constructions independent of language implementation. We offer 6 libraries distributed as open source software that may be run as individual systems to enforce invariants for computer based knowledge work, and may also be used compositionally as the Soverain stack proper to attain higher levels of sovereignty over your work. 
 
-In Soverain, they are built in Rust with Typescript bindings to achieve a consistently performant, type safe, and easy to use environment for human and machine users. But the primitives are described with enough detail in this readme that they can be implemented into different environments, languages, and contexts of your choice with freely available frontier models (circa Summer 2026).
+In Soverain, they are built in TypeScript with low-level utilities in Rust, to achieve a consistently performant, type safe, and easy to use environment for human and machine users. But the primitives are described with enough detail in this readme that they can be implemented into different environments, languages, and contexts of your choice with freely available frontier models (circa Summer 2026).
 
 ## Motivation
 As of July 2, 2026, the rate of progress of frontier AI models has rapidly eclipsed the world's expectations of what machines can do. Soverain takes as given that the potential capability of machines is unbounded and trivially exceeds the capacity of the present day global economy. While many ask: "what can machines do?", we ask a better question: "what should machines do?" In the words of arguably the greatest writer of the 20th century — with great power comes great responsibility.
@@ -13,22 +13,22 @@ These primitives are a first-pass attempt to democratize the institutional knowl
 
 ## Overview
 Soverain is a proposal to invert computer science from the study of information in computers to the study of computers for information. To this end, Soverain provides 6 open source software libraries that each construct one aspect of knowledge work.
-1. Auteur makes identity management and access control in a computing environment a fundamental property of using the computer. Auteur is a background process that can be installed into a Linux environment that can require the creation of "scopes" for any set of processes, including all processes that run on a computer at all — whether originated by the superuser/admin or by a small utility script.
-2. Renown is a markup language that models natural language by humans in greater levels of detail than the written word and existing markup languages such as markdown and html, while defining human and machine-parseable formats for renown (.rn) files. If we consider traditional markdown files and comments within computer code as sequential sets of ANSCII characters, Renown allows the division of any given set of ANSCII characters into arbitrarily divided contiguous sequences and subsequences, and the modification of any given sequence by other sequences or "rags", recursively. Renown produces the eponmyous "renown" markup language, the standard compiler for renown, and extensions that allow writing in renown in both VS Code and Obsidian.
-3. Typeset is a version control system for computer based knowledge work that defines a general system that maintains the priorities of individuals who work extensively in a single file (e.g. fiction writers) such as rapid 'rewind' and 'forward' functionality (local time travel), individuals who work extensively across many files (such as software engineers who affect hundreds of files in a work session), and massive collections of workers on a project (e.g. a large corporation with many workers, or an individaul managing an AI swarm of thousands of AI agents). Typeset offers "writ", a version control app that extends "git".
-4. Hue is an interface design system for communication between individuals — one to one, one to many, many to one, and many to many. Hue introduces the concept of a "lens" for communication, which is a particular kind of input/output style for user interaction. The central contribution of Hue is to design a system where no lens is inherently privileged over another lens in its theory. Hue allows systems to define the lens(es) they wish to interact with content from — this can allow developers to create build in lenses for languages like English, American Sign Language, or American Braille. This could also represent modes of communication, such as poetic, logical, or empirical, if a user prefers certain modes. Hue ships the open source library "Memore" which provides a consumer such as an AI agent or a human writer the ability to attach their own judgement (their moir) to one or more factual occurences (the mem), and defines each such memoir object as a mem as well. Memoir is the way human beings actaully conceive of their past, as opposed to autobiographical "memories", and the Memore OSS library restructures UI/UX design for users and AI agent memory management into the way human memory has successfully worked. Memore "memoir" objects are implemented as renown files; the underlying memory or memories are treated as a single sequence, the "mem" or list of "mems", and the first order modifying rags or sequences constititute the moir.
-5. Arc is an economic model that represents the creation of meaning in an ecosystem. In an Arc economy, there are no fixed assets traded and no currency transacted with. Arc argues that although no man is an island, every individual is a lighthouse. The output of any individual is valued by the interactions with that individual's output like pageviews, likes, inspired work (such as forks on GitHub or reshares on X.com). This output is denominated in "Will", which is then distributed among all inspired work (which is a subset of all interactions), recursively. This means Will can be conserved or lost in every successive tier of distance from the originating lighthouse or 'lens house' (in Arc terms). Any individual in the ecosystem's value of any thing with Will depends on that individual's own interactions with all people who helped value the Will through their own interactions. This means that in Arc, every individual's weighted value of the interactions of every other individual in the economy is measured through Memore, and the individual's weighted value of any piece of content is lazily computed through storing intermediate values as in backpropagation in the chain rule in calculus. Arc ships the OSS package "Will Engine" which allows computing Will. Will Engine is an alternative to early machine learning systems still used by social media platforms that optimize for engagement. It is also a better system to organize cooperation in large economies, by correctly valuing work per the universally understood rule "what have you done for me lately?"
-6. Klint is the management method provided by Soverain. Klint defines an outcome as the result of executing a process and judging the result of that process. Klint ships the primitive "sprint" where a sprint represents an atomically defined individual process that can be executed along with the judgement necessary to decide what should be done next. Sprints can be defined as chains of sprints. Klint is both a play on "key print" in printing as well as a play on "linting" in software engineering — the advent of modern machine learning means that many things that were once human judgement can be made machine judgement, and Klint used with the Soverain stack creates the observable system that allows taking judgement steps from AI and converting them into successively more deterministic processes. As a "Sprint" becomes more deterministic, it becomes cheaper in every sense of the word (less human time, less AI cost) thus allowing more complext sprints to be created, and composing to create extraordinary beauty.
+1. Auteur makes identity management and access control in a computing environment a fundamental property of using the computer. Auteur is a background process that can be installed into a Linux environment that can require the creation of "scopes" for any set of processes, including all processes that run on a computer at all — whether originated by the superuser/admin or by a small utility script. Today, enforcement is kernel-level on Linux for the processes Auteur launches and advisory elsewhere.
+2. Renown is a markup language that models natural language by humans in greater levels of detail than the written word and existing markup languages such as markdown and html, while defining human and machine-parseable formats for renown (.rn) files. If we consider traditional markdown files and comments within computer code as sequential sets of ASCII characters, Renown allows the division of any given set of ASCII characters into nested contiguous sequences and subsequences, and the modification of any given sequence by other sequences or "rags", recursively. Renown produces the eponymous "renown" markup language, the standard compiler for renown, and an extension that allows writing in renown in VS Code.
+3. Typeset is a version control system for computer based knowledge work that defines a general system that maintains the priorities of individuals who work extensively in a single file (e.g. fiction writers) such as rapid 'rewind' and 'forward' functionality (local time travel), individuals who work extensively across many files (such as software engineers who affect hundreds of files in a work session), and massive collections of workers on a project (e.g. a large corporation with many workers, or an individual managing an AI swarm of thousands of AI agents). Typeset offers "writ", a version control app that extends "git".
+4. Hue is an interface design system for communication between individuals — one to one, one to many, many to one, and many to many. Hue introduces the concept of a "lens" for communication, which is a particular kind of input/output style for user interaction. The central contribution of Hue is to design a system where no lens is inherently privileged over another lens in its theory. Hue allows systems to define the lens(es) they wish to interact with content from — this can allow developers to create build in lenses for languages like English, American Sign Language, or American Braille. This could also represent modes of communication, such as poetic, logical, or empirical, if a user prefers certain modes. Hue ships the open source library "Memore" which provides a consumer such as an AI agent or a human writer the ability to attach their own judgement (their moir) to one or more factual occurrences (the mem), and defines each such memoir object as a mem as well. Memoir is the way human beings actually conceive of their past, as opposed to autobiographical "memories", and the Memore OSS library restructures UI/UX design for users and AI agent memory management into the way human memory has successfully worked. Memore "memoir" objects are implemented as renown files; the underlying memory or memories are treated as a single sequence, the "mem" or list of "mems", and the first order modifying rags or sequences constitute the moir.
+5. Arc is an economic model that represents the creation of meaning in an ecosystem. In an Arc economy, there are no fixed assets traded and no currency transacted with. Arc argues that although no man is an island, every individual is a lighthouse. Interactions with an individual's output — pageviews, likes, inspired work (such as forks on GitHub or reshares on X.com) — accumulate as "potential": the will that will be minted. Will itself is minted only at a confirmed outcome — a sale, a citation, a download, a merge — and the value minted is based on the potential the work has gathered, as potential energy becomes kinetic energy, or as readiness potential becomes volition. Minted Will flows backward from the outcome to every work that inspired it, recursively, so Will can be conserved or lost in every successive tier of distance from the outcome back to the originating lighthouse or 'lens house' (in Arc terms). Any individual in the ecosystem's value of any thing with Will depends on that individual's own interactions with all people who helped value the Will through their own interactions. This means that in Arc, every individual's weighted value of the interactions of every other individual's works in the economy is measured through Memore, and the individual's weighted value of any piece of content is lazily computed through storing intermediate values as in backpropagation in the chain rule in calculus. Arc ships the OSS package "Will Engine" which allows computing Will. Will Engine is an alternative to early machine learning systems still used by social media platforms that optimize for engagement. It is also a better system to organize cooperation in large economies, by correctly valuing work per the universally understood rule "what have you done for me lately?"
+6. Klint is the management method provided by Soverain. Klint defines an outcome as the result of executing a process and judging the result of that process. Klint ships the primitive "sprint" where a sprint represents an atomically defined individual process that can be executed along with the judgement necessary to decide what should be done next. Sprints can be defined as chains of sprints. Klint is both a play on "key print" in printing as well as a play on "linting" in software engineering — the advent of modern machine learning means that many things that were once human judgement can be made machine judgement, and Klint used with the Soverain stack creates the observable system that allows taking judgement steps from AI and converting them into successively more deterministic processes. As a "Sprint" becomes more deterministic, it becomes cheaper in every sense of the word (less human time, less AI cost) thus allowing more complex sprints to be created, and composing to create extraordinary beauty.
 
 
 ## Install
 Soverain is built for Linux in Rust and TypeScript. All configuration is TypeScript — types are the interface — and each primitive also ships a small CLI for daily driving. Install Soverain through the package manager of your choice. Low level utilities are built in Rust.
 
-On Linux only, to install Soverain and run the 5 primitives on your system as 24/7 background daemons:
+On Linux only, to install Soverain and run the 6 primitives on your system as 24/7 background daemons:
 ```bash 
 npm install -g soverain
-sudo soverain                 # run all five primitives
-sudo soverain Auteur writ   # or name a subset
+sudo soverain                 # run all six primitives
+sudo soverain auteur writ   # or name a subset
 ```
 
 On Mac, Windows, and Linux, to install Soverain and set up a folder where you can customize your personal setup:
@@ -39,7 +39,7 @@ soverain init <target-directory>
 
 Soverain init creates your personal settings folder — named "svrn" by default, with standard defaults inside — at the target directory you give it, or at your home folder ("~/svrn") when you give none. "soverain init" and "sudo soverain" both install the soverain system at ~/.soverain.
 
-**Note:** For Linux users running the Auteur daemon: file visibility and access can only be controlled for a user (an AI model, automated service, or human user) whose access excludes both the `.soverain` install folder and the `svrn` folder. Otherwise, that user can modify the access controls established in sva or the background system in .soverain.
+**Note:** For Linux users running the Auteur daemon: file visibility and access can only be controlled for a user (an AI model, automated service, or human user) whose access excludes both the `.soverain` install folder and the `svrn` folder. Otherwise, that user can modify the access controls established in svrn or the background system in .soverain.
 
 ## Quickstart
 Soverain defines knowledge as a process. All soverain types inherit the canonical process type:
@@ -47,8 +47,8 @@ Soverain defines knowledge as a process. All soverain types inherit the canonica
 import { type } from "arktype"
 
 // each field names a canonical type, and each name is syntactic sugar:
-// "spectacle" resolves to your "sva-spectacle" if you have defined one, and
-// to the soverain default "spectacle" if you have not — likewise for all five
+// "will" resolves to your "svrn-will" if you have defined one, and
+// to the soverain default "will" if you have not — likewise for all five
 export const process = type({
 	"p-purpose": "will",
 	"p-substrate": "writing",
@@ -58,17 +58,17 @@ export const process = type({
 })
 ```
 
-The five primitives are the five coordinates of a process, and every soverain value already is one. Read as a constraint — the default — a value fixes the coordinates it names and stays maximally permissive on the rest: a writ writing is a process that fixes only `p-substrate`, an auteur scope one that fixes only `p-scope`. Composition is intersection, coordinate by coordinate, which is why any two soverain values `.and()` together without an adapter:
+Five of the six primitives own the five coordinates of a process — will from Arc, writings from Typeset, memoirs from Hue, rags from Renown, scopes from Auteur — and the sixth, Klint, ships the process itself: a sprint is a process with its coordinates fixed and a judgment attached. Every soverain value already is a process. Read as a constraint — the default — a value fixes the coordinates it names and stays maximally permissive on the rest: a writ writing is a process that fixes only `p-substrate`, an auteur scope one that fixes only `p-scope`. Composition is intersection, coordinate by coordinate, which is why any two soverain values `.and()` together without an adapter:
 
 ```typescript
 import { process } from "soverain"
 import { RedTests } from "writ/desks"
-import { Builder, evaluatedConfidence, redGreen, tdd } from "sva"
+import { Builder, evaluatedConfidence, redGreen } from "svrn"
 
 // Each entry is a restriction of its corresponding canonical type:
-// spectacle, desk, rag, sprint, and scope, respectively.
-export const svaProcess = process.and({
-	"p-goal": tdd,
+// writing, memore, rag, and scope, respectively. p-purpose is left open —
+// an unnamed coordinate stays maximally permissive.
+export const svrnProcess = process.and({
 	"p-substrate": RedTests,
 	"p-criteria": redGreen,
 	"p-method": evaluatedConfidence,
@@ -82,15 +82,17 @@ The runnable reading is a projection, and you ask for it by name. `enact()` fill
 import { enact } from "soverain"
 import { confidenceLevel } from "renown/tags"
 
-// as a constraint, the ^confidence-level rag touches only p-criteria.
-// enacted, it is a complete process:
+// as a constraint, the ^confidence-level rag touches only p-method.
+// enacted, it is a complete process — a sprint whose spine is the rag's
+// pinned evaluator and whose tissue is the rag's defining sequence:
 const rateConfidence = enact(confidenceLevel)
-// p-criteria   the rag itself
+// p-method     the rag itself
 // p-scope      may read the sequences it evaluates, and write exactly its own
 //              tag and meta-tags on them — never the sequence text
-// p-substrate  the desk of sequences carrying the rag
-// p-goal       tissue: the rag's defining sequence; spine: its pinned evaluator
-// p-method     the chain the rag carries, if any
+// p-substrate  the writings carrying the rag
+// p-criteria   the memoir of prior ratings — the lessons the rag has earned
+// p-purpose    the will the rating serves: open as a constraint; enacted, the
+//              house whose ledger a confirmed outcome mints into
 ```
 
 Constraints compose and enactments run. `.and()` never surprises you, because unnamed coordinates stay open; `enact()` never surprises you, because derived defaults only ever narrow.
@@ -115,7 +117,7 @@ deterministic.
 ### Quickstart 
 Create your first scope:
 ```typescript
-import { ground, scope, workspace } from "Auteur"
+import { ground, scope, workspace } from "auteur"
 
 const ReadableBuilderFiles = scope({
 	operation: "'fs.read'",
@@ -231,172 +233,6 @@ Builder.matches(readIndex)      // true — the policy branch matches, but grant
 EngineBuilder.allows(readIndex)  // true — authoritative inside the grounded workspace
 ```
 
-## Writ
-Writ extends the version control system "Git" to apply to computer based knowledge work that can be expressed as text-based documents called "writings". The goal of Writ is to create a database of all such writings on your computer, track the change in those writings over time, and enable performing analytics on them.
-
-Writings are broadly construed, to include computer code, billing statements, creative fiction, and personal journals.
-
-### Quickstart
-Track your first few writings:
-```bash
-writ "my_personal_essay.txt" # track a single personal essay
-writ "~/poetry" # track an old folder named "poetry" at the home directory as a 'desk'
-writ "~/dev/new_search_engine" # track the entire folder named "new_search_engine" under your software projects as a 'desk', and track the folder "dev" as a desk containing "new_search_engine".
-# no other sibling folders adjacent to "new_search_engine" contained in dev will be tracked
-```
-Under the hood, writ maintains a single "library", which is in practice a single git monorepo for your entire computer. The library keeps its own `.git` inside `~/.soverain`, entirely separate from any repository you already manage. By default, this monorepo can never be pushed to a remote server, such as GitHub. Instead, every writing tracked through writ can be seen through different "desks". A "desk" is a tag on all files in writ, filtered based on user-defined conditions. 
-
-You can use these tags to create views. By default, your library (monorepo) comes with the following desks (tags) that could be useful:
-```bash
-writ desk -today # show all writings modified today
-# ~/creative_writing/essays/my_personal_essay.txt
-# ~/dev/new_search_engine/README.md
-# ~/dev/new_search_engine/dist/index.html
-# ~/dev/new_search_engine/src/index.ts
-# ~/dev/new_search_engine/package.json
-# ~/dev/new_search_engine/tsconfig.json
-writ desk -01022003 # show all writings from January 02, 2003
-#
-writ desk poetry # show all writings in the desk poetry
-# ~/poetry/how_much_wood_really.scriv
-# ~/poetry/is_the_bird_still_singing.docx
-writ desk dev # show all writings in dev
-# ~/dev/new_search_engine/README.md
-# ~/dev/new_search_engine/dist/index.html
-# ~/dev/new_search_engine/src/index.ts
-# ~/dev/new_search_engine/package.json
-# ~/dev/new_search_engine/tsconfig.json
-# NOTE: dev may have other directories beyond new_search_engine, but they are not tracked.
-```
-Flags are compiled before they run: a specific date compiles into a unix timestamp, and a natural-language date is calculated against your local timezone. You can also pass in the name of any desk as a variable. Folder names automatically become desks.
-
-You can also define your own desks as TypeScript types through the writ package:
-```TypeScript 
-import { desk } from "writ"
-
-// define a desk that contains only files that have not been looked at in 24 hours
-const Cold = desk({
-	writings: "**/*",
-	// natural language dates compile against your local timezone, same as flags
-	lastOpened: "before '24 hours ago'",
-})
-
-// define a desk that contains only TypeScript files failing tests also tracked by writ  
-const RedTests = desk({
-	writings: "**/*.{ts,tsx}",
-	tests: "'failing'",
-})
-```
-
-Desks are more than just views. Desks define how a set of files should be measured and tracked.
-```TypeScript
-// require git commits in a desk to define the nature of change (feature addition, bug fix, documentation change).
-const Accountable = desk({
-	writings: "~/dev/**",
-	commit: {
-		change: "'feature' | 'fix' | 'docs'",
-	},
-})
-
-// require git commits in a desk that make a feature addition or bug fix as described above to always include a documentation change
-const Documented = Accountable.narrow((commit) =>
-	commit.change === "docs" || commit.touches("docs/** | **/*.md")
-)
-```
-
-If desks are ArkType types defining collections of arbitrary text-based files managed through Writ, and scopes are ArkType types managed through Auteur and assigned to arbitrary human and AI agents, do they compose?
-
-This isn't amateur hour:
-```TypeScript
-import { ground, scope, workspace } from "Auteur"
-// writ codegens the "writ/desks" module from your library — every desk,
-// whether auto-created from a folder name or defined in TypeScript,
-// becomes an importable, typechecked identifier, regenerated as desks change
-import { poetry, RedTests } from "writ/desks"
-
-// A desk constrains resources but, by default, not operations. An
-// operation-only scope constrains operations but, by default, not resources.
-// Their intersection supplies both halves of the policy. Neither grants any
-// authority until ground() authenticates the workspace and snapshots any
-// dynamic desk membership for the lifetime of the grounded scope.
-const Poet = ground(
-	poetry.and(
-		scope({
-			operation: "'fs.read'",
-		}),
-	),
-	workspace("~/poetry"),
-)
-
-Poet.allows({
-	operation: "fs.read",
-	resource: { kind: "file", relativePath: "is_the_bird_still_singing.docx" },
-}) // true
-
-// RedTests selects the resources; the scope supplies the operations.
-const Fixer = ground(
-	RedTests.and(
-		scope({
-			operation: "'fs.read' | 'fs.write'",
-		}),
-	),
-	workspace("~/dev/new_search_engine"),
-)
-```
-
-Writ runs git under the hood, but never *your* git. The library is writ's own repository with its own history — no `.git` appears in your folders, and no branch, hook, index, or config of a repository you already manage is ever touched. If a tracked folder is already a git repository, git keeps behaving exactly as if writ did not exist; writ simply observes the same files into the library:
-```bash
-cd ~/dev/new_search_engine
-git status   # your repo, your branches, your remotes — writ leaves them alone
-git push     # fine — this pushes your repo; the library itself still never pushes
-```
-
-When a desk deserves a repository of its own, promote it. `writ init` asks first, then creates a fresh git repo at the desk's root and seeds it with the desk's history replayed from the library — provenance from the day tracking began, not the day the repo was born:
-```bash
-writ init poetry
-# Turn desk "poetry" (2 writings, tracked since May) into a git repository at ~/poetry? [y/N] y
-# Initialized ~/poetry/.git — history replayed from the library
-
-cd ~/poetry
-git remote add origin git@github.com:you/poetry.git
-git push -u origin main
-``` 
-
-Writ defaults to several best practices to make accountability painless. But no pain no gain, and defaults are just rules. Rules are made in anticipation of non-compliance, and we provide the following:
-```bash
-# modify writ to never track .txt files
-writ config track --never "**/*.txt"
-# modify writ to always ask before tracking .md files
-writ config track --ask "**/*.md"
-# modify writ to never track files in the directory about your secret crush
-writ config track --never "~/journal/do_not_open/**"
-# modify writ to track all environment and secret files in a desk called "!danger_secrets", regardless of other requirements
-writ config track --always --desk '!danger_secrets' "**/.env* | **/secrets/** | **/*.pem"
-```
-
-### The audit loop
-Every decision a grounded scope makes is recorded in the library. When the Auteur daemon answers `allows()` — yes or no — writ appends the decision to the record of the writing it concerned (the prospective writing, for creations): which grounded scope asked, the proposed action, the deciding branch, and the pin of the policy that decided. Decisions that concern no writing, like `process.spawn`, are recorded against the workspace itself. The library is a history of what happened *and* what was refused.
-
-Decisions are metadata on writings, exactly like `commit` and `lastOpened`, so desks select on them:
-
-```typescript
-import { desk } from "writ"
-import { EngineBuilder } from "sva"
-
-// everything EngineBuilder has ever touched — provenance read off the record
-const BuilderTouched = desk({
-	decisions: { by: EngineBuilder, operation: "'fs.write' | 'fs.create'", allowed: "true" },
-})
-
-// everything it was refused — the shape of the cage, kept in plain sight
-const BuilderDenied = desk({
-	decisions: { by: EngineBuilder, allowed: "false" },
-})
-```
-
-One law carries much of the system: `desk(scraper)` — everything a sprint has ever touched — is a decision filter, and the `^author` provenance meta-tags that memore appends are read from the same record. Authority is exercised through the broker, and the broker writes home.
-
-
 ## Renown 
 Renown is a soft superset of natural language. It extends natural language text files, such as Markdown and comments in high level computer code, with two constructs: sequences and rags. A sequence is any span of text wrapped in `{<` and `>}`, and any `^word` inside the span is a rag on it. Rags are also sequences.
 
@@ -435,9 +271,9 @@ the text sequence `{<hello>}` and the rag `^hello` have the same literal value,
 but only the latter is referenced from another sequence's third element. The
 branded identifiers, ArkType validators, modifier representation, graph
 invariants, and virtual corpus/document roots are defined in
-[`renown-types.md`](renown-types.md).
+[`renown-types.rn`](renown-types.rn).
 
-Files can be flagged as renown files by appending `.rn` to the extension, e.g. "scraping_script.py.rn" or "numericalTypes.ts.rn" by convention, and compile to the initial base extension (e.g. scraping_script.py.rn → scraping_script.py). Files written with plain .rn extensions compile to vanilla markdown. Compilation is one-way — you lose sequence definitions and all rags.
+Prose files are renown files with the `.rn` extension and compile to vanilla markdown. Source files keep their own extensions — `.ts`, `.py`, `.rs`, `.sh` — and carry renown in their comments, which the code profiles scan. Compilation is one-way — you lose sequence definitions and all rags.
 
 The guarantee has two halves, and both are load-bearing. All files readable as .txt files that contain no unescaped `{<` or `>}` outside code blocks — in practice, nearly all of them — are already valid Renown documents and compile down to what consumers are used to. And no document is ever silently corrupted: Renown compiles faithfully or fails loudly with a location. There is no third outcome.
 
@@ -542,20 +378,20 @@ const confidence = tag({ value: "0 <= number <= 1" })
 ```
 
 ```renown
-{<the lexer is single-pass ^confidence0.95>}   compiles
-{<the lexer is single-pass ^confidence1.5>}    RN006 domain-violation
+{<the lexer is single-pass ^confidence[0.95]>}   compiles
+{<the lexer is single-pass ^confidence[1.5]>}    RN006 domain-violation
 ```
 
 Declarations are monotone: adding one fails exactly the documents that violate it, and deleting one never breaks a compiling corpus. Migrate a vocabulary the way you migrate a codebase — loosely first, strictly where it earns it.
 
 ### Renown + Auteur
 
-`tag()` accepts any ArkType type — and a Auteur scope *is* an ArkType type. The composition is 1:1 and one-directional: Renown never imports Auteur, but anything Auteur defines is already a valid tag declaration.
+`tag()` accepts any ArkType type — and an Auteur scope *is* an ArkType type. The composition is 1:1 and one-directional: Renown never imports Auteur, but anything Auteur defines is already a valid tag declaration.
 
 ```typescript
-import { ground, workspace } from "Auteur"
+import { ground, workspace } from "auteur"
 import { tag } from "renown"
-import { Builder } from "sva"
+import { Builder } from "svrn"
 
 // the scope becomes the renown tag ^builder
 export const builder = tag(Builder)
@@ -588,7 +424,7 @@ dimension stays maximally permissive, so the documents themselves, through
 their permission tags, do the narrowing:
 
 ```typescript
-import { scope } from "Auteur"
+import { scope } from "auteur"
 import { tag } from "renown"
 
 export const Editor = scope({ operation: "'fs.read' | 'fs.write'" })
@@ -651,10 +487,10 @@ And because a desk is also an ArkType type, it works as a tag too — `tag(poetr
 And the hat trick? A permission tag written in a document defines a desk, and the desk narrows the scope of the human or AI agent allowed to work on it.
 
 ```typescript
-import { ground, workspace } from "Auteur"
+import { ground, workspace } from "auteur"
 import { desk } from "writ"
 // the read+write Editor and its tag, from the deploy checklist above
-import { Editor, editor } from "sva"
+import { Editor, editor } from "svrn"
 
 // the queue of documents whose own text grants editor read+write
 const EditorQueue = desk({
@@ -680,6 +516,175 @@ decision depends on live mutable query state.
 
 Renown's semantics is order-theoretic, not geometric. Sequences nest but never partially overlap, so a document's spans form a forest under containment; tags propagate upward, so the spans in scope of a tag always form an up-set of that forest — which is why every scope query has a unique answer, a canonical set of maximal disjoint spans. Written tags and full inherited tag sets are two coordinates of one structure, interconvertible by Möbius inversion on the containment order. Exact matching is canonical equality (hashable — the O(1) probe above); field matching is set intersection (interval-indexable). None of this requires vector spaces or machine learning; when a statistical layer is wanted, the multiset of tags in scope of a sequence embeds canonically into a real vector space, and that embedding — not the core semantics — is the interface for it.
 
+## Typeset
+Typeset ships one app, Writ.
+
+### Writ
+Writ extends the version control system "Git" to apply to computer based knowledge work that can be expressed as text-based documents called "writings". The goal of Writ is to create a database of all such writings on your computer, track the change in those writings over time, and enable performing analytics on them.
+
+Writings are broadly construed, to include computer code, billing statements, creative fiction, and personal journals.
+
+### Quickstart
+Track your first few writings:
+```bash
+writ "my_personal_essay.txt" # track a single personal essay
+writ "~/poetry" # track an old folder named "poetry" at the home directory as a 'desk'
+writ "~/dev/new_search_engine" # track the entire folder named "new_search_engine" under your software projects as a 'desk', and track the folder "dev" as a desk containing "new_search_engine".
+# no other sibling folders adjacent to "new_search_engine" contained in dev will be tracked
+```
+Under the hood, writ maintains a single "library", which is in practice a single git monorepo for your entire computer. The library keeps its own `.git` inside `~/.soverain`, entirely separate from any repository you already manage. By default, this monorepo can never be pushed to a remote server, such as GitHub. Instead, every writing tracked through writ can be seen through different "desks". A "desk" is a tag on all files in writ, filtered based on user-defined conditions. 
+
+You can use these tags to create views. By default, your library (monorepo) comes with the following desks (tags) that could be useful:
+```bash
+writ desk -today # show all writings modified today
+# ~/creative_writing/essays/my_personal_essay.txt
+# ~/dev/new_search_engine/README.md
+# ~/dev/new_search_engine/dist/index.html
+# ~/dev/new_search_engine/src/index.ts
+# ~/dev/new_search_engine/package.json
+# ~/dev/new_search_engine/tsconfig.json
+writ desk -01022003 # show all writings from January 02, 2003
+#
+writ desk poetry # show all writings in the desk poetry
+# ~/poetry/how_much_wood_really.scriv
+# ~/poetry/is_the_bird_still_singing.docx
+writ desk dev # show all writings in dev
+# ~/dev/new_search_engine/README.md
+# ~/dev/new_search_engine/dist/index.html
+# ~/dev/new_search_engine/src/index.ts
+# ~/dev/new_search_engine/package.json
+# ~/dev/new_search_engine/tsconfig.json
+# NOTE: dev may have other directories beyond new_search_engine, but they are not tracked.
+```
+Flags are compiled before they run: a specific date compiles into a unix timestamp, and a natural-language date is calculated against your local timezone. You can also pass in the name of any desk as a variable. Folder names automatically become desks.
+
+You can also define your own desks as TypeScript types through the writ package:
+```TypeScript 
+import { desk } from "writ"
+
+// define a desk that contains only files that have not been looked at in 24 hours
+const Cold = desk({
+	writings: "**/*",
+	// natural language dates compile against your local timezone, same as flags
+	lastOpened: "before '24 hours ago'",
+})
+
+// define a desk that contains only TypeScript files failing tests also tracked by writ  
+const RedTests = desk({
+	writings: "**/*.{ts,tsx}",
+	tests: "'failing'",
+})
+```
+
+Desks are more than just views. Desks define how a set of files should be measured and tracked.
+```TypeScript
+// require git commits in a desk to define the nature of change (feature addition, bug fix, documentation change).
+const Accountable = desk({
+	writings: "~/dev/**",
+	commit: {
+		change: "'feature' | 'fix' | 'docs'",
+	},
+})
+
+// require git commits in a desk that make a feature addition or bug fix as described above to always include a documentation change
+const Documented = Accountable.narrow((commit) =>
+	commit.change === "docs" || commit.touches("docs/** | **/*.md")
+)
+```
+
+If desks are ArkType types defining collections of arbitrary text-based files managed through Writ, and scopes are ArkType types managed through Auteur and assigned to arbitrary human and AI agents, do they compose?
+
+This isn't amateur hour:
+```TypeScript
+import { ground, scope, workspace } from "auteur"
+// writ codegens the "writ/desks" module from your library — every desk,
+// whether auto-created from a folder name or defined in TypeScript,
+// becomes an importable, typechecked identifier, regenerated as desks change
+import { poetry, RedTests } from "writ/desks"
+
+// A desk constrains resources but, by default, not operations. An
+// operation-only scope constrains operations but, by default, not resources.
+// Their intersection supplies both halves of the policy. Neither grants any
+// authority until ground() authenticates the workspace and snapshots any
+// dynamic desk membership for the lifetime of the grounded scope.
+const Poet = ground(
+	poetry.and(
+		scope({
+			operation: "'fs.read'",
+		}),
+	),
+	workspace("~/poetry"),
+)
+
+Poet.allows({
+	operation: "fs.read",
+	resource: { kind: "file", relativePath: "is_the_bird_still_singing.docx" },
+}) // true
+
+// RedTests selects the resources; the scope supplies the operations.
+const Fixer = ground(
+	RedTests.and(
+		scope({
+			operation: "'fs.read' | 'fs.write'",
+		}),
+	),
+	workspace("~/dev/new_search_engine"),
+)
+```
+
+Writ runs git under the hood, but never *your* git. The library is writ's own repository with its own history — no `.git` appears in your folders, and no branch, hook, index, or config of a repository you already manage is ever touched. If a tracked folder is already a git repository, git keeps behaving exactly as if writ did not exist; writ simply observes the same files into the library:
+```bash
+cd ~/dev/new_search_engine
+git status   # your repo, your branches, your remotes — writ leaves them alone
+git push     # fine — this pushes your repo; the library itself still never pushes
+```
+
+When a desk deserves a repository of its own, promote it. `writ init` asks first, then creates a fresh git repo at the desk's root and seeds it with the desk's history replayed from the library — provenance from the day tracking began, not the day the repo was born:
+```bash
+writ init poetry
+# Turn desk "poetry" (2 writings, tracked since May) into a git repository at ~/poetry? [y/N] y
+# Initialized ~/poetry/.git — history replayed from the library
+
+cd ~/poetry
+git remote add origin git@github.com:you/poetry.git
+git push -u origin main
+``` 
+
+Writ defaults to several best practices to make accountability painless. But no pain no gain, and defaults are just rules. Rules are made in anticipation of non-compliance, and we provide the following:
+```bash
+# modify writ to never track .txt files
+writ config track --never "**/*.txt"
+# modify writ to always ask before tracking .md files
+writ config track --ask "**/*.md"
+# modify writ to never track files in the directory about your secret crush
+writ config track --never "~/journal/do_not_open/**"
+# modify writ to track all environment and secret files in a desk called "!danger_secrets", regardless of other requirements
+writ config track --always --desk '!danger_secrets' "**/.env* | **/secrets/** | **/*.pem"
+```
+
+### The audit loop
+Every decision a grounded scope makes is recorded in the library. When the Auteur daemon answers `allows()` — yes or no — writ appends the decision to the record of the writing it concerned (the prospective writing, for creations): which grounded scope asked, the proposed action, the deciding branch, and the pin of the policy that decided. Decisions that concern no writing, like `process.spawn`, are recorded against the workspace itself. The library is a history of what happened *and* what was refused.
+
+Decisions are metadata on writings, exactly like `commit` and `lastOpened`, so desks select on them:
+
+```typescript
+import { desk } from "writ"
+import { EngineBuilder } from "svrn"
+
+// everything EngineBuilder has ever touched — provenance read off the record
+const BuilderTouched = desk({
+	decisions: { by: EngineBuilder, operation: "'fs.write' | 'fs.create'", allowed: "true" },
+})
+
+// everything it was refused — the shape of the cage, kept in plain sight
+const BuilderDenied = desk({
+	decisions: { by: EngineBuilder, allowed: "false" },
+})
+```
+
+One law carries much of the system: `desk(scraper)` — everything a sprint has ever touched — is a decision filter, and the `^author` provenance meta-tags that memore appends are read from the same record. Authority is exercised through the broker, and the broker writes home.
+
+
 ## Hue
 Beauty is in the eye of the beholder because meaning is personal.
 
@@ -758,12 +763,12 @@ memore memoir EngineBuilder --tide 2026-08-14   # replayed at a past tide, byte-
 
 ### Narratives are processes
 
-A narrative is a soverain process like every primitive, so every projection is already there — but notice what a narrative does not have. A sprint acts; a narrative remembers. A sprint is a linked list with a pinned spine; a narrative is a forest with no spine at all — nothing in memore is enacted, pinned, or enforced. A sprint's tissue is judged; a narrative's lesson is weighed, by goodwill. Where a scope names files and a narrative names none, the intersection removes nothing and the lesson rides on top as guidance:
+A narrative is a soverain process like every primitive, so every projection is already there — but notice what a narrative does not have. A sprint acts; a narrative remembers. A sprint is a linked list with a pinned spine; a narrative is a forest with no spine at all — nothing in memore is enacted, pinned, or enforced. A sprint's tissue is judged; a narrative's lesson is weighed, by will. Where a scope names files and a narrative names none, the intersection removes nothing and the lesson rides on top as guidance:
 
 ```typescript
 import { tag } from "renown"
 import { desk } from "writ"
-import { Builder, boundary_normalization } from "sva"
+import { Builder, boundary_normalization } from "svrn"
 
 // a builder that carries the lesson: permissions pass through untouched, and
 // the narrative is injected into its prompt in relevance order
@@ -787,16 +792,7 @@ Scopes, versions, rags, narratives: s-v-r-n. Every sequence has an antecedent an
 ## Arc
 ### Relevance is will
 
-*(Renamed from "goodwill" 2026-08-31 — see `principles/will.rn`. Same
-engine, same mechanism; "will" is the bequest and the volition, not the
-accounting residual. This section also has a pre-existing defect, flagged
-here rather than silently fixed: the code sample below imports `relevance`
-from `"memore"`, but `relevance()` is private and unexported in
-`packages/memore/src/memore.ts`, and `recall.narratives()` has no
-implementation — the snippet does not compile against the shipped package.
-Left as a known gap for whoever lands memore's public surface.)*
-
-Memore does not ask a model which memories matter. Neither does Arc; but Arc computes it, with a will engine that models economic transactions between networks of creators (humane, agent, or otherwise) as a gift economy.
+Memore does not ask a model which memories matter. Neither does Arc; but Arc computes it, with a will engine that models economic transactions between networks of creators (human, agent, or otherwise) as a gift economy.
 
 Every originating memory — a root of the record, a memory with no narrative above it — is a lens house of its own, and the agent is the evaluator principal of its own house. The agent's revealed preferences are its acts: which narratives it recalled and then acted on, and whether the act was accepted. Value is minted only at confirmed outcomes, never at declarations:
 
@@ -847,8 +843,8 @@ export const scraper = sprint({
 
 A sprint has spectacle anatomy — and sprints, spectacles, tags, desks, and scopes are all processes, one type seen from five coordinates. Every projection is already there:
 ```typescript
-import { spectacle } from "memore"
-import { scraper, modular_change } from "sva"
+import { spectacle } from "klint"
+import { scraper, modular_change } from "svrn"
 
 // spine and tissue are spectacle anatomy — guarantee and guidance, the
 // hard half and the soft half. spectacle() composes a sprint like any other
@@ -857,7 +853,7 @@ export const careful_scraper = spectacle(scraper, modular_change)
 ```
 ```typescript
 import { tag } from "renown"
-import { scraper } from "sva"
+import { scraper } from "svrn"
 
 // same move as tag(poetry): the sprint becomes a renown tag, and writing
 // {<paste the raw table here ^scrape>} claims that span for the sprint
@@ -865,20 +861,20 @@ export const scrape = tag(scraper)
 ```
 ```typescript
 import { desk } from "writ"
-import { scraper } from "sva"
+import { scraper } from "svrn"
 
 // a sprint viewed as a desk is everything the sprint has ever touched —
 // a decision filter over the audit loop's record
 const ScrapeQueue = desk(scraper)
 ```
 ```typescript
-import { ground, workspace } from "Auteur"
-import { scraper } from "sva"
+import { ground, workspace } from "auteur"
+import { scraper } from "svrn"
 
 // a sprint viewed as a scope may let its assigned agent read the worklist,
 // edit the sprint's spine,
 // and execute it — nothing else.
-const Scraper = ground(scraper, workspace("~/sva/scrape"))
+const Scraper = ground(scraper, workspace("~/svrn/scrape"))
 
 const readSpine = {
 	operation: "fs.read",
