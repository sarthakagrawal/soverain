README.md is yours to edit directly (ADR-0035 §1). This is a suggestion, not
an agent's change: no agent has touched README.md, and nothing applies until
you run one command from the repository root.

    git apply approvals/payloads/readme-rags.txt

It adds 28 renown sequences to README.md and changes no other byte: 20
^claim, 5 ^example, 1 ^theorem, 2 ^guarantee. Nothing is deleted, reworded,
reflowed or moved. After it applies:

    renown query --scope '^theorem' README.md      -> "The mathematics, briefly"
    renown query --written '^guarantee' README.md  -> the two halves of the
                                                      no-corruption promise
    renown query --written '^claim' README.md      -> the front page's promises,
                                                      as a list a census can walk

Verified before it reached this desk: `git apply --check` passes against
README.md at this revision, and `renown check --profile markdown` is clean on
a patched copy (exit 0, no diagnostics, no RNL01 — every sequence sits inside
one prose block).

To undo: `git apply -R approvals/payloads/readme-rags.txt`.

--- 8< --- the diff itself begins on the next line --- 8< ---

--- a/README.md
+++ b/README.md
@@ -1,8 +1,8 @@
 # Soverain
 ## Overview
-Soverain is an open source stack of 5 composable primitives that attempt to generalize best-practices from traditional software engineering to computer based knowledge work. The system can be used with or without modern LLM systems, including frontier AI providers and local AI setups. All data stays local by default. 
+{<Soverain is an open source stack of 5 composable primitives that attempt to generalize best-practices from traditional software engineering to computer based knowledge work. ^claim>} The system can be used with or without modern LLM systems, including frontier AI providers and local AI setups. All data stays local by default. 
 
-The 5 primitives can be called as libraries into individual pieces of software, run as individual background services to enforce invariants for computer based knowledge work, or used as a single composed application to create higher levels of control and oversight over your work. 
+{<The 5 primitives can be called as libraries into individual pieces of software, run as individual background services to enforce invariants for computer based knowledge work, or used as a single composed application to create higher levels of control and oversight over your work. ^claim>} 
 
 ## Motivation
 As of July 2, 2026, the rate of progress of frontier AI models has rapidly eclipsed the world's expectations of what machines can do. Soverain takes as given that the potential capability of machines is unbounded and trivially exceeds the capacity of the present day global economy. While many ask: "what can machines do?", we ask a better question: "what should machines do?" In the words of arguably the greatest writer of the 20th century — with great power comes great responsibility.
@@ -46,7 +46,7 @@
 })
 ```
 
-The five primitives are the five coordinates of a process, and every soverain value already is one. Read as a constraint — the default — a value fixes the coordinates it names and stays maximally permissive on the rest: a desk is a process that fixes only `p-substrate`, a harkness scope one that fixes only `p-scope`. Composition is intersection, coordinate by coordinate, which is why any two soverain values `.and()` together without an adapter:
+{<The five primitives are the five coordinates of a process, and every soverain value already is one. ^claim>} Read as a constraint — the default — a value fixes the coordinates it names and stays maximally permissive on the rest: a desk is a process that fixes only `p-substrate`, a harkness scope one that fixes only `p-scope`. Composition is intersection, coordinate by coordinate, which is why any two soverain values `.and()` together without an adapter:
 
 ```typescript
 import { process } from "soverain"
@@ -81,14 +81,14 @@
 // p-method     the chain the rag carries, if any
 ```
 
-Constraints compose and enactments run. `.and()` never surprises you, because unnamed coordinates stay open; `enact()` never surprises you, because derived defaults only ever narrow.
+{<Constraints compose and enactments run. `.and()` never surprises you, because unnamed coordinates stay open; `enact()` never surprises you, because derived defaults only ever narrow. ^claim>}
 
 ## Harkness
 Harkness extends the TypeScript validator "ArkType" to transform resource and
-process access control into type membership. Harkness does not define human or
+process access control into type membership. {<Harkness does not define human or
 AI agents. It defines scopes around them: what a given agent or process can see
 and do on a computer or individual workspace, plus infrastructure to enforce
-those boundaries. Soverain contains and manages agents by assigning and
+those boundaries. ^claim>} Soverain contains and manages agents by assigning and
 composing scopes; the identity and implementation of the actor remain separate
 from its scope.
 
@@ -192,18 +192,18 @@
 const EngineBuilder = ground(SandboxedBuilder, workspace("~/dev/new_search_engine"))
 ```
 
-Every dimension a definition does not name is maximally permissive — in
-Harkness, and in every Soverain type that composes with it. An operation-only
+{<Every dimension a definition does not name is maximally permissive — in
+Harkness, and in every Soverain type that composes with it. ^claim>} An operation-only
 scope covers all resources; a resource-only type, like a writ desk, covers all
-operations. That is what makes the set operations idiomatic: a scope that may
+operations. That is what makes the set operations idiomatic: {<a scope that may
 write files, intersected with a desk of your creative writing, is a process
-that may write files in the creative-writing directory — and nothing else.
+that may write files in the creative-writing directory — and nothing else. ^example>}
 Constrain what you mean to constrain; `.and()` supplies the other half.
 Permissiveness is a property of templates, never of authority: nothing is
 enforceable until `ground()` binds a definition to a workspace, and a grounded
 scope decides nothing beyond it.
 
-Harkness is built to be safe-by-default. `matches()` inspects the denotation of
+{<Harkness is built to be safe-by-default. ^claim>} `matches()` inspects the denotation of
 an inert policy template; only a grounded scope exposes the authoritative
 `allows()` decision. Failed or unknown grounding and policy decisions are
 denied. And the policy root is never groundable: `ground()` refuses any
@@ -220,7 +220,7 @@
 ```
 
 ## Writ
-Writ extends the version control system "Git" to apply to computer based knowledge work that can be expressed as text-based documents called "writings". The goal of Writ is to create a database of all such writings on your computer, track the change in those writings over time, and enable performing analytics on them.
+{<Writ extends the version control system "Git" to apply to computer based knowledge work that can be expressed as text-based documents called "writings". ^claim>} The goal of Writ is to create a database of all such writings on your computer, track the change in those writings over time, and enable performing analytics on them.
 
 Writings are broadly construed, to include computer code, billing statements, creative fiction, and personal journals.
 
@@ -232,7 +232,7 @@
 writ "~/dev/new_search_engine" # track the entire folder named "new_search_engine" under your software projects as a 'desk', and track the folder "dev" as a desk containing "new_search_engine".
 # no other sibling folders adjacent to "new_search_engine" contained in dev will be tracked
 ```
-Under the hood, writ maintains a single "library", which is in practice a single git monorepo for your entire computer. The library keeps its own `.git` inside `~/.soverain`, entirely separate from any repository you already manage. By default, this monorepo can never be pushed to a remote server, such as GitHub. Instead, every writing tracked through writ can be seen through different "desks". A "desk" is a tag on all files in writ, filtered based on user-defined conditions. 
+Under the hood, writ maintains a single "library", which is in practice a single git monorepo for your entire computer. The library keeps its own `.git` inside `~/.soverain`, entirely separate from any repository you already manage. {<By default, this monorepo can never be pushed to a remote server, such as GitHub. ^claim>} Instead, every writing tracked through writ can be seen through different "desks". A "desk" is a tag on all files in writ, filtered based on user-defined conditions. 
 
 You can use these tags to create views. By default, your library (monorepo) comes with the following desks (tags) that could be useful:
 ```bash
@@ -332,14 +332,14 @@
 )
 ```
 
-Writ runs git under the hood, but never *your* git. The library is writ's own repository with its own history — no `.git` appears in your folders, and no branch, hook, index, or config of a repository you already manage is ever touched. If a tracked folder is already a git repository, git keeps behaving exactly as if writ did not exist; writ simply observes the same files into the library:
+{<Writ runs git under the hood, but never *your* git. ^claim>} The library is writ's own repository with its own history — no `.git` appears in your folders, and no branch, hook, index, or config of a repository you already manage is ever touched. If a tracked folder is already a git repository, git keeps behaving exactly as if writ did not exist; writ simply observes the same files into the library:
 ```bash
 cd ~/dev/new_search_engine
 git status   # your repo, your branches, your remotes — writ leaves them alone
 git push     # fine — this pushes your repo; the library itself still never pushes
 ```
 
-When a desk deserves a repository of its own, promote it. `writ init` asks first, then creates a fresh git repo at the desk's root and seeds it with the desk's history replayed from the library — provenance from the day tracking began, not the day the repo was born:
+{<When a desk deserves a repository of its own, promote it. ^example>} `writ init` asks first, then creates a fresh git repo at the desk's root and seeds it with the desk's history replayed from the library — provenance from the day tracking began, not the day the repo was born:
 ```bash
 writ init poetry
 # Turn desk "poetry" (2 writings, tracked since May) into a git repository at ~/poetry? [y/N] y
@@ -386,7 +386,7 @@
 
 
 ## Renown 
-Renown is a soft superset of natural language. It extends natural language text files, such as Markdown and comments in high level computer code, with two constructs: sequences and rags. A sequence is any span of text wrapped in `{<` and `>}`, and any `^word` inside the span is a rag on it. Rags are also sequences.
+{<Renown is a soft superset of natural language. ^claim>} It extends natural language text files, such as Markdown and comments in high level computer code, with two constructs: sequences and rags. A sequence is any span of text wrapped in `{<` and `>}`, and any `^word` inside the span is a rag on it. Rags are also sequences.
 
 Rags are a portmanteau of 'row' and 'tag'. In data science, 'rows' are slices of datasets that refer to an aspect of the overall data. 'tags' are metadata that refer to an aspect of the data they modify. rows and tags are related tools to understand data, but are not identical — rows are mutually exclusive with one another, while tags are non-exclusive. Philosophically, rags are *neither* rows *nor* tags. Computationally, the renown compiler will collapse a rag to function as either a row or a tag depending on what you require.
 > *Ask, and you shall receive:* A rag can be evaluated as a row — you can search an entire set of renown files by a rag named "confidence-level", and find all information in the set that relates to "confidence-level". A rag can also be evaluated as a tag — you can consider an entire set of data points and pull the "confidence-level" for each such point.
@@ -419,15 +419,15 @@
 ```
 
 Rag membership comes from the modification edge, not from the spelling alone:
-the text sequence `{<hello>}` and the rag `^hello` have the same literal value,
-but only the latter is referenced from another sequence's third element. The
+{<the text sequence `{<hello>}` and the rag `^hello` have the same literal value,
+but only the latter is referenced from another sequence's third element. ^example>} The
 branded identifiers, ArkType validators, modifier representation, graph
 invariants, and virtual corpus/document roots are defined in
 [`renown-types.md`](renown-types.md).
 
 Files can be flagged as renown files by appending `.rn` to the extension, e.g. "scraping_script.py.rn" or "numericalTypes.ts.rn" by convention, and compile to the initial base extension (e.g. scraping_script.py.rn → scraping_script.py). Files written with plain .rn extensions compile to vanilla markdown. Compilation is one-way — you lose sequence definitions and all rags.
 
-The guarantee has two halves, and both are load-bearing. All files readable as .txt files that contain no unescaped `{<` or `>}` outside code blocks — in practice, nearly all of them — are already valid Renown documents and compile down to what consumers are used to. And no document is ever silently corrupted: Renown compiles faithfully or fails loudly with a location. There is no third outcome.
+The guarantee has two halves, and both are load-bearing. {<All files readable as .txt files that contain no unescaped `{<` or `>}` outside code blocks — in practice, nearly all of them — are already valid Renown documents and compile down to what consumers are used to. ^guarantee>} {<And no document is ever silently corrupted: Renown compiles faithfully or fails loudly with a location. There is no third outcome. ^guarantee>}
 
 ### Quickstart
 
@@ -534,7 +534,7 @@
 {<the lexer is single-pass ^confidence1.5>}    RN006 domain-violation
 ```
 
-Declarations are monotone: adding one fails exactly the documents that violate it, and deleting one never breaks a compiling corpus. Migrate a vocabulary the way you migrate a codebase — loosely first, strictly where it earns it.
+{<Declarations are monotone: adding one fails exactly the documents that violate it, and deleting one never breaks a compiling corpus. ^claim>} Migrate a vocabulary the way you migrate a codebase — loosely first, strictly where it earns it.
 
 ### Renown + Harkness
 
@@ -594,7 +594,7 @@
 >}
 ```
 
-To run a document is to run its code blocks: `exec` on a writing grants exactly the fenced commands it contains, nothing more.
+{<To run a document is to run its code blocks: `exec` on a writing grants exactly the fenced commands it contains, nothing more. ^example>}
 
 With the Harkness daemon running, permission tags compose by intersection with
 the grounded scope assigned to an agent — both must allow, and a
@@ -617,7 +617,7 @@
 ReviewerInNotes.allows(writeDeploy)  // false — the tags name no reviewer; both halves must allow
 ```
 
-The access-control list is a sentence in the document it protects.
+{<The access-control list is a sentence in the document it protects. ^claim>}
 
 ### Renown + Writ
 
@@ -658,15 +658,15 @@
 )
 ```
 
-Drop `^rw(editor)` into a draft and it joins the live queue. The next call to
+{<Drop `^rw(editor)` into a draft and it joins the live queue. ^example>} The next call to
 `ground()` snapshots that queue before the draft enters the editor's operative
 scope; existing grounded scopes remain unchanged. Delete the tag and the next
 grounding removes it. No config file changed hands, and no authorization
 decision depends on live mutable query state.
 
-### The mathematics, briefly
+### {<The mathematics, briefly ^theorem>}
 
-Renown's semantics is order-theoretic, not geometric. Sequences nest but never partially overlap, so a document's spans form a forest under containment; tags propagate upward, so the spans in scope of a tag always form an up-set of that forest — which is why every scope query has a unique answer, a canonical set of maximal disjoint spans. Written tags and full inherited tag sets are two coordinates of one structure, interconvertible by Möbius inversion on the containment order. Exact matching is canonical equality (hashable — the O(1) probe above); field matching is set intersection (interval-indexable). None of this requires vector spaces or machine learning; when a statistical layer is wanted, the multiset of tags in scope of a sequence embeds canonically into a real vector space, and that embedding — not the core semantics — is the interface for it.
+{<Renown's semantics is order-theoretic, not geometric. Sequences nest but never partially overlap, so a document's spans form a forest under containment; tags propagate upward, so the spans in scope of a tag always form an up-set of that forest — which is why every scope query has a unique answer, a canonical set of maximal disjoint spans. ^claim>} Written tags and full inherited tag sets are two coordinates of one structure, interconvertible by Möbius inversion on the containment order. Exact matching is canonical equality (hashable — the O(1) probe above); field matching is set intersection (interval-indexable). None of this requires vector spaces or machine learning; when a statistical layer is wanted, the multiset of tags in scope of a sequence embeds canonically into a real vector space, and that embedding — not the core semantics — is the interface for it.
 
 ## Memore
 
@@ -729,7 +729,7 @@
 >}
 ```
 
-This is why memory in Soverain is a graph of sequences. Each narrative on a memory is an embedded sequence; each narrative that is then treated as a memory embeds a further narrative as a subsequence. Depth is unbounded, and the structure is Renown's: sequences nest but never partially overlap, so a record is a forest under containment, rags flow upward from a reflection to the lesson to the memory that taught it, and every recall query has one canonical answer.
+{<This is why memory in Soverain is a graph of sequences. ^claim>} Each narrative on a memory is an embedded sequence; each narrative that is then treated as a memory embeds a further narrative as a subsequence. Depth is unbounded, and the structure is Renown's: sequences nest but never partially overlap, so a record is a forest under containment, rags flow upward from a reflection to the lesson to the memory that taught it, and every recall query has one canonical answer.
 
 ### Relevance is will
 
@@ -744,10 +744,10 @@
 
 Memore does not ask a model which memories matter. It computes it, with the same will engine that runs the gift economy elsewhere in the stack, and the result is a number an agent can trust because it cannot be asserted — only enacted.
 
-Every originating memory — a root of the record, a memory with no narrative above it — is a lens house of its own, and the agent is the evaluator principal of its own house. The agent's revealed preferences are its acts: which narratives it recalled and then acted on, and whether the act was accepted. Value is minted only at confirmed outcomes, never at declarations:
+Every originating memory — a root of the record, a memory with no narrative above it — is a lens house of its own, and the agent is the evaluator principal of its own house. The agent's revealed preferences are its acts: which narratives it recalled and then acted on, and whether the act was accepted. {<Value is minted only at confirmed outcomes, never at declarations ^claim>}:
 
 - When an agent acts, it declares influence: `^influence(boundary_normalization, primary)` on the decision, naming every narrative known to have shaped the act, with materiality. Every declaration dilutes the others; an undeclared influence is a missing edge, never a repaired one.
-- When the outcome is revealed — the broker allowed the act, the tests passed, the writing was merged, accepted, or deployed on the superuser's ledger — will mints at the result and flows backward along the influence edges: result to decision, decision to the narratives it declared, narrative to the memory that taught it, and on down to the reflections beneath.
+- When the outcome is revealed — the broker allowed the act, the tests passed, the writing was merged, accepted, or deployed on the superuser's ledger — {<will mints at the result and flows backward along the influence edges: result to decision, decision to the narratives it declared, narrative to the memory that taught it, and on down to the reflections beneath. ^claim>}
 - Will decays by half-life every tide. The decay rate is pinned as evaluator input, so a historical tide replays byte for byte.
 - Influence edges point backward in time only, so the graph is acyclic. Relevance is one pass over a DAG in reduced rational arithmetic — clock-free, model-free, network-free.
 
@@ -798,12 +798,12 @@
 
 The casing convention is one rule long: everything the libraries ship is lowercase, and so is every ambient default you export from `sva`. Types you name for yourself may take the upper case to mark them as yours: `Builder`, `LexerBuilder`. One glance tells you whose rule you are reading.
 
-Scopes, versions, rags, narratives: s-v-r-n. Every sequence has an antecedent and can be modified by a rag, and a narrative is that rule applied to a life — which is why the stack ships as svrn3.
+{<Scopes, versions, rags, narratives: s-v-r-n. ^claim>} Every sequence has an antecedent and can be modified by a rag, and a narrative is that rule applied to a life — which is why the stack ships as svrn3.
 
 ## Sprint
-A sprint is an extension of programming linting tools. A sprint is a recursive data structure containing a spine (a pinned evaluator), tissue (non-deterministic judgement criteria), and a pointer to another sprint, or none.
+A sprint is an extension of programming linting tools. {<A sprint is a recursive data structure containing a spine (a pinned evaluator), tissue (non-deterministic judgement criteria), and a pointer to another sprint, or none. ^claim>}
 
-A spine is a pinned evaluator: a content-addressed deterministic artifact — a sealed script, or a model frozen together with its decoding parameters. The pin is what keeps the hard half hard: the same spine over the same input reproduces, byte for byte, whether the artifact is code or weights. And position sets a pinned artifact's powers: composed as a constraint — the same artifact standing as a spectacle's guarantee — it may only deny; enacted as a spine, it acts.
+A spine is a pinned evaluator: a content-addressed deterministic artifact — a sealed script, or a model frozen together with its decoding parameters. {<The pin is what keeps the hard half hard: the same spine over the same input reproduces, byte for byte, whether the artifact is code or weights. ^claim>} And position sets a pinned artifact's powers: composed as a constraint — the same artifact standing as a spectacle's guarantee — it may only deny; enacted as a spine, it acts.
 
 Tissue, the soft half, is interpreted by the ambient judge: a pinned evaluator resolved from your `sva-judge`, soverain default supplied — the same sugar as every other coordinate. A sprint never names its judge unless it means to, and a sprint whose work is judgement, like an enacted rag, simply has the judge as its spine.
 ```typescript
