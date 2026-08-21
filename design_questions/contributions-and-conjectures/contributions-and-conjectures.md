
# Contributions and conjectures of Soverain2

This document inventories every contribution to knowledge that the Soverain2 repository makes as implemented, every conjecture it poses that would be novel if true, and every further claim its models would plausibly commit to across mathematics, computer science, logic, the natural sciences, the social sciences, and the humanities. Each claim carries the one to three strongest arguments for it and against it, a falsifier where one exists, and evidence paths into the repository snapshot of 2026-08-20. It was requested by Sarthak on 2026-08-20 and authored by Fable against that snapshot; nothing here is a ruling, an ADR, or a protected change, and no claim below grants or implies authority.

## How to read this file

Every claim is one top-level sequence whose heading carries an identifier such as `R-03` or `D-21`. Inside it, the statement, the evidence, each argument for, each argument against, and the falsifier are nested sequences of their own. Rags flow upward through containment, so a scope query for `^against` returns whole claims while a written query for `^against` returns the counterarguments themselves, and a claim's full multiset is the honest union of everything said inside it. Meta-rags describe the rag occurrence they are written on and never the prose, so the literature an argument rests on is reached by inspection, not by scope search, exactly as the normative specification intends.

### Vocabulary used on claims

`^claim` marks a claim; its meta-tree records `provenance` (readme, normative-spec, spec-draft, math-review, codex-analysis, decisions-log, design-question, adr-record, code, user-prompt, plan-v2, product-doc, build-spec, trust-spec, tradeoffs-store) and `stated-by` (Sarthak, Fable, Codex, Opus, Sonnet, Sol, or a document). Exactly one status rag sits beside it: `^implemented`, `^specified`, `^proposed`, `^conjecture`, `^aspiration`, `^retracted`, or `^ruled-by-human`, each optionally qualified by a meta-rag such as `partial`, `advisory`, `unbuilt`, `untested`, or `verbatim`. Area rags (`^renown`, `^kernel`, `^goodwill`, `^products`, `^method`, `^derived`) and discipline rags (`^mathematics`, `^logic`, `^computer-science`, `^linguistics`, `^information-theory`, `^cognitive-science`, `^natural-science`, `^economics`, `^sociology`, `^political-science`, `^law`, `^philosophy`, `^aesthetics`, `^rhetoric`, `^hci`, `^accessibility`, `^pedagogy`, `^ai-safety`, `^library-science`) are level-0 so they inherit into scope. `^relates` lists related claim handles in its meta-tree, so reverse inspection of a handle finds everything that points at it. Proper names are written with capitals, as Renown 1.1 lexeme families allow, so `Goodhart` the economist and `goodhart` the failure mode are distinct exact atoms that one family query unites.

### Vocabulary used on modifiers

`^confidence` carries the probability at which the author would bet that the claim is true as stated, or, for implemented items, that it is correctly attributed and characterized; it is declared as a unit probability in the companion `renown-registry.json`, is never written as 1, and is written as an interval when the honest value is imprecise. `^novelty` carries the probability that the claim is novel relative to the prior art named in its arguments rather than a recombination of it. `^for` and `^against` carry an ordinal strength from 1 to 3, declared as an integer ordinal dimension, and their meta-trees name the argument's `kind` (theorem, empirical, engineering, analogy, philosophical, historical, economic) and its `prior-art`. `^guarantee` carries the set of Renown named guarantees G1 through G17 a claim rests on, and `^adr` the set of ADR numbers it touches, both declared as ordered identifiers so overlap queries such as `--overlap '^guarantee{3}'` find every claim that leans on Möbius inversion. All four modifier forms of the grammar are therefore in use: bare integers, bracketed scalars, intervals with independently open or closed ends, and finite sets. Because the registry declares these dimensions, `renown index` rejects any occurrence outside its domain, and `--dimension confidence --overlap '*[0,0.5]'` answers the question the specification calls "where was I guessing".

### Standing caveats

Four of the conjectures named in the request do not appear anywhere in the repository as sentences: that dictation alongside signed rags attaches more semantic content per unit of composing time, that a personal sign system can bootstrap better sign-language recognizers, that the Wholenest browser dissolves the creator and consumer binary, and that words are vector spaces while language is a vector space of information. They are inventoried with `provenance(user-prompt)` and `stated-by(Sarthak)` and are never attributed to a file. Where the repository has already corrected or retracted a claim, both the original and the correction are cited, because the program's own rule is that history is never rewritten. Line numbers refer to the snapshot and will drift.

## Part I — Renown: the language, its mathematics, its linguistics

Renown is the most specification-mature primitive in the repository and the one with the most provable content. Part I records thirty claims: the theorems the normative specification names as guarantees and the code implements, the conjectures the author has posed about meaning, vectors, and agents, and the retractions the program has already made on its own.

### R-01 — Laminar spans make scope answers canonical

Because sequences nest by stack discipline and never partially overlap, a document's spans form a laminar family and hence a forest under containment; tags propagate upward, so the set of sequences in scope of any selector is an up-set of that forest, and scope search has a unique answer: the maximal, mutually disjoint spans.

Evidence: normative guarantee G1 and invariant I4 in specs/normative/renown-spec-1.0.md (lines 1000 and 1040-1045); the scope evaluator in packages/renown-index/src/query.ts (lines 1009-1060) returns the distinct forest roots of matching occurrences; property tests for upward closure, uniqueness, disjointness and coverage in conformance/renown/propositions.ts (lines 298-368); Proposition 1 of renown-mathematical-review.rn (lines 67-71).

For: laminar families are exactly the child relations of forests, so the ancestors of any node form a chain; an upward-closed set then contains the whole chain above each member, every member has one maximal ancestor, and incomparable maximal elements of a laminar family are disjoint. The proof is four lines and the code is the proof.

For: the specification states the hypothesis as a design commitment rather than an ergonomic preference and records the failure mode it buys out of, which is the mark of a theorem being used rather than an intuition being followed.

Against: the overlap problem is a two-decade literature in document engineering. GODDAG, TexMECS, LAF and GrAF, and TEI chapter 20 exist because real texts need competing hierarchies such as verse against syntax or speech against page; a calculus that forbids partial overlap has not solved that problem, it has declined it.

Against: the mathematical content is textbook order theory. The mathematical review itself says the objects are elementary and that the work "cannot claim novelty" until it engages the literature it sits beside.

Falsifier: a parsing document in which two maximal in-scope spans partially overlap, or a scope query with two incomparable maximal answers.

### R-02 — Upward inheritance is a zeta transform, and the incremental fold is the semantics

The full tag multiset of a sequence is the multiset sum of the written tags over its containment down-set; the on-close recurrence that unions each child's full multiset into its parent equals that definition because children's subtrees partition the proper descendants, and only the name and modifier pair propagates, never the meta-tree.

Evidence: definition at specs/normative/renown-spec-1.0.md lines 422-450 and guarantee G2 at lines 1046-1049; packages/renown-core/src/graph.ts lines 157-191 (`fullTags`, duplicates preserved); conformance/renown/propositions.ts lines 376-399; Proposition 2 of the mathematical review.

For: full equals the zeta transform of the written assignment over the containment poset, and the partition argument makes the eager algorithm exact rather than approximate; the implementation is therefore verified against the definition, not against examples alone.

For: restricting propagation to the pair keeps the transform inside text space, which is what makes the two-sort separation of R-06 a theorem instead of a convention.

Against: attribute inheritance in markup is old; XML's `xml:lang` and CSS inheritance propagate downward and nobody called them transforms. The direction is reversed here, but reversal of a familiar mechanism is a modest contribution.

Against: the eager bound of O(p·d) that the early specification presented as intrinsic was later admitted to be a strategy, which shows the fold was understood operationally before it was understood algebraically.

Falsifier: any parsing document where the incremental fold and the down-set sum disagree.

### R-03 — Written and inherited tags are interdefinable by Möbius inversion

A sequence's written tags equal its full multiset minus the multiset sum of its children's full multisets; written and full assignments therefore carry the same information, so a written-versus-inherited flag is an index for efficiency and never semantic state.

Evidence: guarantee G3 at specs/normative/renown-spec-1.0.md lines 1050-1059; the softening from "must record" in renown/renown-spec.rn lines 314-316 to "must be able to answer" in renown/renown-spec-0.7.rn lines 344-349; multiset-subtraction property test in conformance/renown/propositions.ts lines 408-436; Proposition 3 of the mathematical review (lines 83-90).

For: on a forest every interval is a chain, so the Möbius function is 1 on the diagonal, minus 1 on parent-child pairs, and 0 elsewhere; the subtraction formula is exactly Möbius inversion, and cancellativity of multiset sum makes it well defined. Naming the transform turned a storage mandate into a derivable index and changed the normative text.

For: the repository's own independent analysis rates this "an unusually precise contribution for a human-facing annotation language", and it is the one place where a theorem visibly altered a specification clause.

Against: incidence algebras on forests are the easiest case of the theory, and a working combinatorialist would call the result an observation rather than a contribution; the novelty lies in the application, which is exactly what the mathematical review says.

Against: the implementation stores occurrence identities and targets directly, so the inversion is never used at runtime; it licenses a freedom that no code exercises.

Falsifier: a forest assignment where two distinct written assignments yield the same full assignment.

### R-04 — Exact matching is an equivalence, overlap matching is a tolerance, and neither refines the other

Exact selection compares canonical forms, which is a decidable equivalence relation that supports hash keys; overlap selection intersects denotations, which is symmetric but neither transitive nor reflexive on absent modifiers and therefore needs geometric or postings indexes; because a modifier-free exact query sees unmodified occurrences and overlap never does, the two modes are incomparable as relations on occurrences.

Evidence: guarantee G4 at specs/normative/renown-spec-1.0.md lines 1060-1066; canonicalization in packages/renown-core/src/canonical.ts lines 29-96; denotation pieces and `intersects` honouring openness in packages/renown-index/src/query.ts lines 202-363; the renaming of "field" to "overlap" in renown/renown-spec-0.9.rn lines 20-21 and 1238-1246; Proposition 4 of the mathematical review.

For: only equivalence relations quotient to canonical forms, and only canonical forms hash; tolerance relations are the classical reason interval trees exist. The specification prices the two modes by index class and states the incomparability explicitly, which is the correct algorithmic shadow of the relational distinction.

For: the decision to keep exact mode registry-blind even on integer-declared tags is recorded as a deliberate intensionality rather than smoothed over, which is rare honesty about an intensional-extensional split.

Against: the root README still advertises the old "field mode" name and an O(1) probe independent of corpus size, which the program's own novelty analysis lists among claims to retire; a hash probe cannot return m results in O(1).

Against: calling overlap a "field" was wrong in three separate ways, as the vector-scalar note records, and the correction arrived only after a review; the design intuition was sound, the vocabulary was not.

Falsifier: a pair of modifiers equal under canonicalization with different denotations, or an index that answers overlap queries by hashing.

### R-05 — The modifier fragment is the o-minimal skeleton of the ordered reals

Modifier denotations are finite unions of points and intervals, exactly the parametrically definable subsets of the dense linear order without endpoints; overlap matching is therefore an existential sentence that quantifier elimination reduces to endpoint comparisons, and staying inside an o-minimal expansion is the design boundary that keeps matching decidable.

Evidence: guarantee G5 at specs/normative/renown-spec-1.0.md lines 1067-1072; `integersIn` and `restrict` in packages/renown-index/src/query.ts lines 242-332; section 2.4 of the mathematical review (lines 102-107); the stated refusal of arithmetic and tuples in renown/renown-spec-0.9.rn lines 1225-1236.

For: quantifier elimination for dense linear orders is classical, and it is the honest reason the per-candidate test is constant time rather than an implementation accident; framing future extensions as "stay o-minimal" converts taste about syntax into a theorem-shaped constraint.

Against: the grammar uses none of the power of o-minimality; finite unions of intervals are decidable by elementary means, and invoking model theory for a one-dimensional interval-overlap test is a description, not a use.

Against: integer dimensions first intersect with the integers, which leaves o-minimality for Presburger-style territory; the boundary is stated for the reals and silently crossed for the integers.

Falsifier: an admitted modifier whose denotation is not a finite union of points and intervals.

### R-06 — Two annotation sorts, and erasing every meta-tree changes no text query

A tag occurrence is a one-word sequence in tag space that may carry tags of its own to any depth, but meta-tags never enter a text sequence's written or full multiset and never inherit; replacing every tag tree by its bare root leaves written and scope answers unchanged, and inspection depends only on the tree written on the inspected occurrence.

Evidence: specs/normative/renown-spec-1.0.md section 4.4 (lines 452-471) and guarantee G6 (lines 1073-1075); `metaTree` without closure in packages/renown-core/src/graph.ts lines 211-218; property test in conformance/renown/propositions.ts lines 452-492; executed misconception demos M-1 and M-2 in renown/docs/misconceptions.md.

For: the erasure invariant is a safety property of a two-sort calculus, proved by observing that the inheritance transform is defined on the document tree and never recurses into the tag-tree components; claims about a claim get first-class identity without leaking into the prose they qualify.

For: the nearest precedents, RDF reification and W3C Web Annotation bodies on bodies, are heavier and do not state an invariant; a small locally readable calculus with a checkable erasure theorem is a real improvement in hygiene.

Against: sort separation is the ordinary discipline of any typed metadata model, and TEI has expressed certainty and responsibility on annotations for thirty years; the invariant names a property those systems had without naming.

Against: the type companion still says every rag is a sequence by tuple refinement, which the repository's own analysis notes is in tension with the two-sort reading; the calculus has not decided whether it has one sort with a brand or two sorts.

Falsifier: a document whose scope or written answers change when its meta-trees are erased.

### R-07 — Written search streams, scope search provably cannot

Written matches can be emitted at a sequence's own close with buffering bounded by the open stack, while no correct algorithm can decide whether an open sequence is an outermost scope match before its close, because two valid completions of the same prefix differ only by writing the queried tag before that close; the latency lower bound is intrinsic to the question.

Evidence: guarantee G7 at specs/normative/renown-spec-1.0.md lines 1076-1083; the two-completion adversary as Proposition 7 of the mathematical review (lines 196-202); both directions tested in conformance/renown/propositions.ts lines 566-623; the algebra's monotone-versus-terminal fragment classification in packages/renown-algebra/src/eval.ts lines 50-76.

For: the adversary argument is two lines and airtight, and surfacing the classification per algebra expression in result envelopes turns a theoretical bound into something a consumer can see.

Against: the result is trivial and the specification's earlier wording let readers over-read it as a memory bound; the contribution is precision about what is not claimed, which is valuable but small.

Falsifier: a streaming scope evaluator that emits a correct outermost match before reading the closing delimiter.

### R-08 — Declaring vocabulary is gradual typing, and the gradual guarantee holds

Vocabulary is open: an unknown well-formed name is a new symbol, never an error; declarations narrow a tag's modifier kind, domain, scale and requiredness and gate at compile time; ordering declaration environments by inclusion makes the set of compiling documents antitone, so removing declarations never breaks a corpus, adding one rejects exactly the violators, and layered registries merge conjunctively with conflicts reported rather than resolved by precedence.

Evidence: guarantee G8 and invariant I11 at specs/normative/renown-spec-1.0.md lines 1018-1020 and 1084-1089; conjunctive merge and RX006 in packages/renown-index/src/registry.ts lines 435-584; RN006 emission verified here by indexing this file's companion registry; property suite in conformance/renown/declarations.ts; Proposition 6 of the mathematical review (lines 175-181).

For: the architecture is precisely that of gradual typing, with undeclared tags as the dynamic fragment and declared tags as the static one, and the antitonicity theorem is the gradual guarantee specialized to vocabularies; the theorem is a real invariant because it becomes false the moment declarations are allowed to rename or rescale, which the specification forbids.

For: conjunctive merge with failure on conflict is the only merge that preserves the guarantee across user and repository layers, and the code does exactly that.

Against: checking is a conjunction of per-occurrence predicates, so antitonicity follows from removing conjuncts; this is the shallowest possible instance of the gradual guarantee and carries none of the blame-tracking difficulty that makes the real theorem hard.

Against: open vocabularies drift; the registry's near-miss lint is the only defence against `rhythm` and `rhthym`, and the specification itself lists atom proliferation as a cost.

Falsifier: a corpus that compiles under a larger declaration environment and fails under a smaller one.

### R-09 — Host profiles: three region kinds and three separated preservation guarantees

Every byte of a host file is classified prose, exempt, or opaque before the one annotation parser runs; clean prose compiles to itself byte for byte, opaque bytes are invariant, and non-Markdown source profiles never add, remove or merge physical lines; a profile may hide prose as opaque or fail loudly but may never expose program text as prose, a claim that was conditioned on grammar-valid input after a universal version proved unprovable, and every profile publishes its divergence set from the host's reference lexer.

Evidence: H1 through H11 and guarantees G10 through G12 at specs/normative/renown-spec-1.0.md lines 113-197 and 1094-1107; the conditioned safety claim and third divergence direction in adr/0009-conditioned-h11-safety-claim.rn; the division-ambiguity window in packages/renown-profiles-code/src/ts-js.ts lines 9-57; differential oracle in conformance/renown-profiles/ts-scanner-oracle.ts; checks in conformance/renown/roundtrip-and-guarantees.ts lines 141-150 and 324.

For: separating byte preservation, line preservation and behaviour preservation into three guarantees and refusing the slogan "same program" is unusually careful; comments, docstrings and pragmas are operational in real toolchains, and the specification says so instead of promising what it cannot prove.

For: the move from a universal safety obligation to one conditioned on grammar-valid input, verified by a differential oracle against the reference parser, is how a safety claim should be repaired when program text is undefined on rejected input.

Against: literate programming and every documentation-comment system already lives in comments, and the Markdown profile's published divergence on indented code blocks and container-prefixed fences means the headline "every Markdown document" claim remains false for a mundane class of files, loudly rather than silently.

Against: formatter round trips with Prettier and Black can reflow comment tokens and break annotations; the specification lists this as open, so the profile architecture is not yet safe in the toolchains it targets.

Falsifier: a grammar-valid TypeScript program in which the profile classifies a program byte as prose, or a clean prose file that does not strip to itself.

### R-10 — Names are opaque atoms, and embedding non-compositionality is the reason

A tag name such as `buyers_regret` or `vintage-1996` is one indivisible vocabulary atom that no parser, linter, embedding adapter or migration tool may mechanically decompose; `buyer(regret)` is a two-node directed tree and a different object; the justification is both symbolic hygiene and the fact that the vector for a multiword concept is not any simple function of the vectors of its pieces.

Evidence: specs/normative/renown-spec-1.0.md section 4.5 (lines 475-491) and guarantee G13 (lines 1108-1111); maximal-munch name pattern in packages/renown-core/src/types.ts lines 126-136; the argument from embedding non-compositionality in renown/vector-scalar-reintepretation-renown.rn line 1; misconceptions M-3 and M-4 in renown/docs/misconceptions.md.

For: treating names as basis symbols is simultaneously the safest symbolic semantics and the correct free input to a learned interpretation, because decomposition would have to invent a relation the atom does not state; the non-compositionality of phrase embeddings makes the doctrine a semantic fact rather than a style rule.

For: Sanskrit compounds and English lexicalized phrases show that human languages already treat large relations as single lexical units; a corpus benefits from atoms that humans perceive as morphologically complex.

Against: opacity fragments vocabularies across `buyers_regret`, `buyers-remorse` and `buyer(regret)` with no mechanical bridge, and the specification concedes that registry lint and authored mappings remain load-bearing; in practice the cost of opacity is paid by every reader.

Against: compositional distributional semantics has shown that many phrase meanings are recoverable from parts by learned composition functions; the premise "famously non-compositional" is true of naive vector addition and false of the field as a whole.

Falsifier: a core operation that transforms an atom into siblings or a tree.

### R-11 — Scale-typed dimensions license operations; declarations narrow and never rescale

A registry declares a dimension's scale (nominal-numeric, ordered-identifier, ordinal, interval, ratio, probability, log-odds), its encoding, domain, integrality and permitted pooling; a declaration may reject a value but may never reinterpret it, so `^confidence90` under a unit-probability declaration fails and is never read as 0.90; downstream tools consult the scale before weighting, pooling or averaging.

Evidence: specs/normative/renown-spec-1.0.md section 5 (lines 516-593) and guarantee G14 (lines 1112-1116); scale enforcement in packages/renown-index/src/registry.ts lines 52-59 and 872-874; embed weighting refused off-scale in packages/renown-embed/src/manifest.ts lines 169-186; G14 admission oracle in conformance/renown/roundtrip-and-guarantees.ts lines 612-687; origin in section 2.6 of the mathematical review.

For: Stevens' levels of measurement and the representational theory of Krantz, Luce, Suppes and Tversky are the correct mathematics of "which operations preserve meaning", and putting them at compile time in an annotation language so that pooling and weighting are gated is, as the probabilistic proposal says, the highest-value change that needed no grammar change at all.

For: units-of-measure type systems proved that dimensional discipline at compile time catches real category errors; scale types are the same idea one level up.

Against: Stevens' typology is contested in statistics; Velleman and Wilkinson argued that scale type is a property of the question asked, not of the data, so a registry that fixes a scale per dimension can forbid legitimate analyses.

Against: nothing in a declaration creates epistemic truth; the specification says bounds prevent category mistakes, not bad judgment, so the guarantee is weaker than its vocabulary suggests.

Falsifier: a declaration that silently converts an out-of-domain occurrence into an in-domain one.

### R-12 — No implicit pooling: a stored probability is evidence, not truth

Duplicate values remain a provenance-bearing multiset with no built-in max, mean, innermost or Bayesian pool; a probability declaration supplies a bounded scale and a question and guarantees nothing about truth, calibration, common reference or independence; raw probability differences are not additive evidence, log-odds is the additive scale under a declared evidence model, and any declared reduction accompanies the original multiset and never replaces it.

Evidence: specs/normative/renown-spec-1.0.md sections 5.3 and 5.5 (lines 595-626 and 658-675), guarantee G15 and invariant I12; `renown pool` runs only registry-declared reductions and ships the multiset alongside in packages/renown-calibrate/src/pool.ts lines 4-16; interval predictions excluded from scoring in packages/renown-calibrate/src/calibrate.ts lines 11-25; section 3.2 of the mathematical review on log-odds (lines 140-147).

For: two values may be independent assessments of one proposition, dependent measurements, or judgments about different subclaims, and syntax cannot tell which; preserving the multiset is the only universally sound core behaviour, and elevating the refusal to a language invariant is, as the novelty analysis says, rare.

For: the log-odds doctrine is Turing's decibans and Good's weight of evidence; the specification adopts it, maps 0 and 1 outside the grammar as infinities, and licenses addition only for conditionally independent likelihood-ratio contributions under a common hypothesis.

Against: a tool that never pools pushes every aggregation decision onto callers, and callers will pool naively anyway; the refusal relocates the error rather than preventing it.

Against: an interval of admitted probabilities with no density is an imprecise-probability object, and the specification neither adopts nor rejects the imprecise-probability calculus that would make intervals operational.

Falsifier: a core query or inheritance path that emits a combined probability without a named reduction and the original inputs.

### R-13 — The bag of tags is the free commutative monoid, and the vector reading is a caller-supplied homomorphism

Level-0 atoms of a sequence's full multiset form a multiset in the free commutative monoid on names, which embeds canonically into the real coordinate space with one formal basis coordinate per atom; any atom map into a commutative monoid or vector space extends uniquely, so a word-vector reading is one interpretation homomorphism among many, a scalar becomes a coefficient only through a declared weight interpretation, and Renown stores atoms and never computes an embedding.

Evidence: specs/normative/renown-spec-1.0.md section 8 (lines 853-956) and guarantee G16 (lines 1121-1126); presence and value weighting plus the pinned char-trigram embedder in packages/renown-embed/src/manifest.ts lines 212-304; the algebra's schema-level exclusion of `similar`, `embedding` and `judge` in packages/renown-algebra/src/ast.ts lines 87-95; the corrected README paragraph at README.md line 669; renown/vector-scalar-reintepretation-renown.rn.

For: the free construction says exactly what exists, symbols and trees with a universal route into any caller-chosen algebra, and initial-algebra semantics is the standard name; the specification's own sentence "this is deeper than lazy evaluation: laziness postpones when, Renown postpones which interpretation" is correct and well put.

For: the boundary is enforced structurally rather than by convention, because the query algebra cannot name similarity at all; that is stronger than most hybrid lexical-dense retrieval systems, which blend the two silently.

Against: bag of words is the oldest representation in information retrieval and the free-monoid framing adds no power to it; the universal property is a tautology about free objects, so the honest claim is precision, not discovery.

Against: forgetting meta-tree shape in the bag discards the very structure the two-sort calculus worked to preserve; the tree interpretation is sketched as a free tree algebra but no adapter implements it, so in practice the vector interface is flatter than the language.

Falsifier: a core operation whose result depends on any particular embedding.

### R-14 — Case-aware lexeme families are an exact-preserving projection

Renown 1.1 admits uppercase ASCII in names; `Sarthak`, `sarthak` and `SARTHAK` are distinct exact atoms; `base_ascii_v1` is a total, deterministic, idempotent, locale-independent projection to a family key whose bag extension preserves every occurrence and multiplicity; family lookup is an additive API that never replaces exact identity, physical family cards appear only when a second form, a sense or a definition exists, and capitalization classifies form, never sense, with bindings defaulting to unresolved.

Evidence: specs/normative/renown-spec-1.1.md sections 2 through 6 and guarantee G17; adr/0021-case-aware-renown-lexeme-families.md; packages/renown-core/src/family.ts lines 10-17; index schema 2 with `idx_occ_family` in packages/renown-index/src/schema.ts; family cards in packages/renown-identity/src/family.ts; the family query demonstrated on this document during verification.

For: keeping exact identity and family membership as two observable layers, with the family map being the unique homomorphic extension of a named atom map, is exactly what the free-construction guarantee licenses; the design reuses its own theorem instead of adding a special case.

For: lexicography has always separated word form from lemma from sense, and refusing to let capitalization decide sense while still grouping forms is the linguistically correct default.

Against: Unicode case folding, normalization and confusables are deferred to a future profile, so the projection is correct only for ASCII; the moment a corpus contains `Möbius` the family story is silent.

Against: a sense-resolution layer that never runs by default and records provisional guesses is a new unresolved-state machine added to a calculus whose virtue was having none.

Falsifier: an exact lookup whose result differs before and after family projection, or a projection that is not idempotent.

### R-15 — Versioned definitional identity localizes drift to definition edits

Entity and proposition cards are ordinary Renown documents whose definitions form append-only version chains; edits are classified clarify, narrow, widen, split or merge; an occurrence written under definition service is bound to the version active at write time, so two informed uses of one handle are identical by construction like two uses of one enum constant, identity questions survive only across version boundaries and are answered once per edit rather than once per occurrence pair, and the claim is published strict within the triple of handle, identity class and informed use at a measured informed-use rate of 0.1875 on a demo corpus.

Evidence: renown/renown-implementation-plan.rn lines 13-96; cards, edits, binding and lock modules under packages/renown-identity/src; serve-before-accept in packages/renown-mcp/src/identity-tools.ts; LSP receipts in packages/renown-lsp/src/receipts.ts; renown/docs/identity-audit.json with `informedUseRate` 0.1875 and a null repo-corpus rate with reason; renown/HANDOFF.rn lines 105-121; the open sign-off record design-questions/c5-identity-audit-signoff.rn.

For: collapsing the identity workload from occurrence pairs to definition edits is a genuine reframing: drift stops being ambient and becomes a discrete, recorded event, and the claim is published only as far as receipts carry it, with named residuals such as display-is-not-comprehension and world-drift.

For: the measurement was re-derived by an independent implementation and the program refused to let the producer sign off on its own honesty metric, which is the right epistemics for a claim about identity.

Against: 0.1875 on a demo corpus is three informed uses of sixteen; the rate on the real repository is null, and a definition served on completion proves display, not comprehension, as the residual list admits.

Against: terminology servers, ontology versioning and semantic versioning have done version-pinned meaning for decades; the enum analogy is apt precisely because it is familiar.

Falsifier: a high informed-use rate on a real corpus coinciding with measured semantic disagreement between informed uses of one version.

### R-16 — Renown is a typed soft superset of natural language in text files

Relative to a conforming host profile, any file whose prose contains no active delimiter digraph and no escape spelling outside exempt regions is a valid Renown document and compiles byte for byte to itself; every other file compiles faithfully or fails with a location; there is no third outcome, and so Renown extends the natural language already in Markdown, plain text, comments and docstrings without ever silently corrupting it.

Evidence: README.md lines 389 and 428-430 ("a soft superset of natural language"; "there is no third outcome"); guarantee G10 at specs/normative/renown-spec-1.0.md lines 1094-1099; the qualification history in renown/renown-spec-0.7.rn lines 218-238; section D7 of the mathematical review, which reads the guarantee as a section-retraction pair with a decidable domain.

For: the guarantee has the correct shape for a compatibility theorem, a section of the strip map with a decidable domain and located failures, and strictness is what makes the compiler a single deterministic pass.

For: the two halves are separately load-bearing and separately tested: clean prose round-trips, and committed syntax never repairs into a different valid document.

Against: "natural language" is doing rhetorical work the theorem does not: the superset is of host files under a lexical partition, with a published exception set, not of language; the unqualified reading is an aspiration the specification itself downgraded to "soft".

Against: the digraph-frequency claim that makes strictness cheap has never been measured (R-26), so "in practice every document" is an estimate from inspection.

Falsifier: a clean prose file, under a conforming profile, that does not strip to itself.

### R-17 — Rags are neither rows nor tags

A rag can be evaluated as a row, by searching a corpus for everything in scope of a name, or as a tag, by reading the name's value off each datum, and the compiler collapses it to either on demand; philosophically it is neither.

Evidence: README.md lines 391-392 and temp_rag_def lines 20-24; the extent and intent operators of formal concept analysis as reconstructed in section 2.3 of the mathematical review (lines 92-100); written and scope queries versus inspection in specs/normative/renown-spec-1.0.md section 6.

For: the duality is real and useful: the row reading is the attribute extent of formal concept analysis, the tag reading is the forward index, and one stored structure serving both is what makes the index cheap.

Against: extent versus intent is the oldest duality in classification, and inverted versus forward indexes are the oldest in retrieval; "neither row nor tag" is a framing of a standard pair, and the mathematical review says the equivalence-class language that originally accompanied it was false.

Falsifier: none; the sentence is a framing, not a proposition.

### R-18 — Semantic content is a summation over subsequences and power series of rags

Rags enable countable degrees of contextualization of sequences; the semantic content of a sequence can be expressed as a summation over every subsequence and every contained power series of rags, recursively, with a base case of a document carrying one footnote confined to a finite set of hyphenated words optionally modified by a value; and the physicists who cancel infinitesimals were right all along.

Evidence: README.md lines 397-399 and temp_rag_def lines 38-40, self-described as a "non-rigorous but beautiful intuition"; the vector-scalar note's claim that the summation "becomes literally true" as the image of the bag-of-tags vector under a linear map (renown/vector-scalar-reintepretation-renown.rn line 10); the free tree algebra in specs/normative/renown-spec-1.0.md lines 926-942.

For: read as a homomorphism from the free tree algebra of sequences and rags into a target algebra, the sentence is exactly what initial-algebra semantics provides, and the nesting of spans inside spans and rags on rags is a recursive structure whose "higher-order terms" are the deeper levels; as a definition of one interpretation, it is literally true.

For: generating functions and perturbative expansions are how mathematics routinely sums over all substructures of a recursive object, so the intuition points at a known technique even if it names none.

Against: "semantic content" is not defined, no norm or topology makes the series converge, and nothing in the code depends on the expansion; as a claim about meaning rather than about one chosen interpretation it is, in the mathematical review's words about its neighbours, either vacuous or false.

Against: the infinitesimals remark has no formal content anywhere in the corpus, and perturbation theory is justified only when higher-order terms shrink; nobody has shown that deeper rags matter less.

Falsifier: a downstream task in which adding higher-order terms of the expansion does not improve any measurable outcome.

### R-19 — Words are vector spaces, but language is a vector space of information, not of language

Individual words admit vector representations, yet the space a language spans is a space of information carried rather than of language itself; the vector is of what is said, not of the saying.

Evidence: the request of 2026-08-20; the nearest repository statements are the free-interpretation layer at specs/normative/renown-spec-1.0.md lines 875-899, which stores symbols and lets a caller embed them, and the author's earlier prompt in design_questions/codex-analysis/renown-for-code/RAG-AS-RULE-ANALYSIS.rn line 18 that "the word is a vector space and each dimension is each first-level rag", which that analysis corrected at lines 291-333.

For: Shannon separated information from meaning, and distributional semantics since Harris and Firth has built word vectors from co-occurrence; Renown's own architecture instantiates the split by storing language as atoms and handing the vector reading, the information-bearing coordinates, to a caller.

For: the sentence can be read as a claim that meaning is a property of information states reachable by many sentences, which is what a bag-of-tags embedding models: two different texts with the same full multiset land on the same vector.

Against: a word is not a vector space; under G16 it is a basis symbol, its embedding is a vector, and the real coordinate space is the space; the sentence conflates the symbol, its feature representation and the ambient space, exactly the collapse the repository's own analysis corrected.

Against: contextual embeddings make a word's vector depend on the surrounding language, so the clean split between word-level vectors and language-level information does not survive the models that actually work.

Falsifier: none as stated; the salvageable version is G16 plus a caller-declared information measure on bags, and that is testable by whether the bag embedding predicts downstream information-theoretic quantities.

### R-20 — Rags carrying scalars imply meaningful finite-dimensional vector spaces of words

Each tag was conceived as its own space with the tag and its scalar as origin, tags on tags adding dimensions, so that a scalar-bearing rag vocabulary defines finite-dimensional vector spaces of words; the repository retracted that form and replaced it with the statement that the multiset of tags in scope embeds canonically into a real vector space whose coordinates are atoms and whose coefficients are caller-supplied.

Evidence: readme-renown-deprecated-aspirational.rn line 18; the correction "there is no vector space here: no addition of annotations, no scalar action, no origin" in renown-mathematical-review.rn line 187; the replacement at README.md line 669; scalars as typed inputs, not coefficients, at specs/normative/renown-spec-1.0.md lines 901-924.

For: the corrected form is true and finite-dimensional whenever the vocabulary is finite, and the direct meta-rags on an occurrence can be encoded by a versioned caller as a sparse typed feature record, which is the useful kernel of the original idea.

For: with scale declarations, a caller that restricts itself to ratio and probability dimensions can legitimately use scalars as weights, so the intuition that scalars become coordinates is right under named conditions.

Against: as originally stated there is no addition of annotations, no scalar action and no origin, so there is no vector space; the claim was retracted by the project itself, and the honest statement is G16.

Against: a year, an ordinal priority, a probability and a log-odds contribution are all numeric while licensing different operations; treating every scalar as a coefficient is the category error the scale system exists to prevent.

Falsifier: n/a for the retracted form; for the corrected form, a vocabulary whose bag embedding is not a vector space, which cannot happen.

### R-21 — Rags are far more useful to LLM agents than to humans

Initial experimentation by the dev team suggests rags are far more scalable and useful when used by LLM agents, since rags can encode context that is handled intuitively by the human brain but is difficult to communicate through linear text.

Evidence: README.md line 395; no experiment data exists in the repository; the benchmark-first counter-stance at renown/renown-probabilistic-proposal.rn lines 657-681 and specs/normative/renown-spec-1.0.md lines 1339-1347 ("Model size is not evidence; benchmark results are"); the single measured number, informed-use rate 0.1875, measures tool serving rather than usefulness.

For: an agent consuming a canonical AST receives structure it would otherwise have to infer, and the conformance-corpus teaching plan with contrastive minimal pairs is a concrete route by which agents can be made reliable readers; structured prompting research consistently shows that explicit structure helps models more than it helps people who already have the context.

For: humans carry tacit context that prose leaves implicit; externalizing exactly that context as span-scoped annotation is the kind of side information a model lacks and a colleague does not need.

Against: no experiment, corpus, or number supports the sentence, and the program's own later documents say AI parsing ability is unproven and must be benchmarked; the claim is asserted in the one place the project exempts from its own evidence rules.

Against: annotation tokens cost attention budget and can be ignored or misread by models; the only way to know is the held-out evaluation the specification designs and nobody has run.

Falsifier: the specification's own held-out evaluation and a task-outcome comparison with and without rags at equal token budgets.

### R-22 — rags are a natural entry point for retrieval-augmented generation

rags are not RAG, require no model to be useful, and therefore get maintained; because they encode context deterministically they are a natural primitive on which to base retrieval systems, and RAG can be thought of as an extension of rags to a subset of model systems.

Evidence: README.md lines 394-395; the hybrid bag-plus-prose `renown similar` with reciprocal rank fusion in packages/renown-embed/src/similar.ts lines 1-34; the algebra-prefilter-then-similarity design in renown/renown-extensions-proposal.rn.

For: metadata-filtered and hybrid lexical-dense retrieval outperform pure dense retrieval on structured corpora, and an exact symbolic prefilter over a laminar index is a cheap, deterministic first stage that the code already implements.

For: the incentive argument is sound: annotation that pays off without a model is annotation that survives, and retrieval quality is bounded by corpus curation.

Against: every retrieval benchmark is an adapter claim, not a core claim, as the specification insists; the only shipped embedder is a character-trigram hash, so the entry point is a seam with nothing production-grade behind it.

Against: the pun invites the collision the specification later lists as a naming problem, and the philosophical sentence that RAG "extends" rags reverses history.

Falsifier: a retrieval benchmark where algebra-prefiltered similarity does not beat plain dense retrieval on an annotated corpus.

### R-23 — Sequences are isomorphic to rags under temperature-zero labelling

If a rag is a noun plus a rule, and a temperature-zero model maps each sequence to one compound noun, then every sequence is isomorphic to a rag, rags are really rules, the noun is syntactic sugar, and the noun matters only as a vector space modified by the scalar and for version control across models and people.

Evidence: the author's prompt quoted at design_questions/codex-analysis/renown-for-code/RAG-AS-RULE-ANALYSIS.rn line 18; the analysis's verdict that the map is lossy, model-relative, many-to-one and non-invertible (lines 30-56 and 90-207); the salvage as versioned intensional evaluators with a benchmark (lines 232-254 and 549-568); the closing maxim at lines 596-597.

For: the salvaged architecture is good: a versioned rule that decides membership and optionally a scalar, with generated nouns stored as observations beside evaluator provenance, gives a benchmark for semantic agreement and drift that the field lacks.

Against: the map is not injective, not surjective, has no stable inverse and breaks the sort separation of R-06; temperature zero does not define a function across runtimes; the literal collapse is false, as the repository's own analysis concluded.

Against: the vector-space clause repeats the category error of R-19 and R-20.

Falsifier: the ten-definition, two-human, two-model experiment the analysis specifies, materializing nothing.

### R-24 — Renown documents can carry far richer natural-language structure for philosophical, artistic, rhetorical and AI-instruction writing

Using Renown to annotate tone, epistemic status, rhetorical function and versioned meaning makes natural language a more effective medium for philosophy, art, rhetoric, and the instructions given to models, because the structure that prose leaves to the reader's head becomes explicit, queryable and versioned without leaving the prose.

Evidence: the request of 2026-08-20; the deprecated README's claim that Renown's definitions are "deterministic, our power far greater" (readme-renown-deprecated-aspirational.rn line 9); spectacle guidance injected as a prompt at README.md lines 695 and 714; the design note that "seeing your own sentences under a meaning you have since changed" is the point of the authoring feature (design_questions/20260818_rn-authoring-sugar-and-resolution-panel.rn lines 47-52); the specification's teaching plan in specs/normative/renown-spec-1.0.md section 13.

For: annotation is one of the oldest literary technologies; scholia, glosses, and the medieval apparatus made texts argue with themselves, and controlled natural languages and typed prompting show that explicit structure reduces ambiguity for machine readers; Renown supplies the structure inline and keeps the prose readable.

For: versioned definitions give rhetoric something it never had: a record of what a word meant to its author at the moment of writing, replayable later, which is the hermeneutic circle made mechanical.

Against: the repository's own law is that prose can never become power: guidance is typed data, never an authorization channel, and prompt-injection research shows why; an instruction language whose instructions must remain inert is a description language, not a richer command language.

Against: Zipf's principle of least effort predicts writers will not pay an annotation tax whose reader-side benefit is unmeasured; the only measurement is 0.1875 informed use on a demo corpus.

Falsifier: no writer adoption beyond the author, or no measured gain in instruction following or reader comprehension for ragged text against plain text.

### R-25 — A model must never be the arbiter of validity

Validity is an exit code: an agent may choose spans, names, declarations and interpretations, but whether a document parses is decided by a deterministic checker with stable error codes, and the agent's loop is check, read structured errors, repair, repeat.

Evidence: specs/normative/renown-spec-1.0.md lines 1302-1327; renown/renown-spec.rn line 858 ("An LLM must never be the arbiter of validity"); the judge layer validated against the declared drift vocabulary in packages/renown-identity/src/judge.ts lines 2-18; Shore's "judge cannot score, anchor, or publish" in products/shore/COMPLETION_AUDIT.rn line 40.

For: the separation of decidable from judgement-based work is the oldest lesson of compilers and the newest lesson of verifier-in-the-loop systems; the repository applies it as a constitutional rule and carries it into every product.

Against: the rule is standard neurosymbolic practice, and its force depends on the checker being correct; the project's own fixtures are admitted to be tie-breakers pending mechanization.

Falsifier: a model validator that matches exit-code validity on the minimal-pair corpus would make the rule unnecessary, not false.

### R-26 — The delimiter digraphs have near-zero natural frequency

Strict delimiters are affordable because unescaped open and close digraphs essentially never occur in prose, so every collision is a loud, located, mechanically fixable error.

Evidence: renown/renown-spec.rn lines 200-204 asserts it; renown/renown-spec-0.7.rn lines 229-232 downgrades it to "an estimate from inspection, not yet a measurement"; renown/renown-spec-0.8.rn lines 443-453 notes it does not transfer to comments; the corpus study with Wilson intervals and a Poisson document-failure model proposed in renown-mathematical-review.rn lines 130-138 has not been run.

For: the digraphs have no CommonMark meaning and the one known bad neighbourhood, templating documentation, lives mostly in code fences, which are exempt.

Against: it is an unmeasured statistical claim about a text distribution on which the entire strictness design rests, and the professional version costs a weekend.

Falsifier: the proposed corpus study reporting a non-negligible per-document failure rate outside code regions.

### R-27 — Renown's exact conjunction of ten properties is novel as a calculus

Inline opt-in spans across hosts, strict laminarity, upward-only inheritance, per-occurrence non-inheriting meta-tags, opaque atoms with monotone declarations, separated exact and overlap queries, no implicit pooling, caller-owned interpretation, faithful stripping, and named guarantees derived from those restrictions: any one is familiar, the calculus formed by all ten is not.

Evidence: design_questions/codex-analysis/renown-for-code/soverain-novelty-analysis.rn lines 163-187 and 108, explicitly "a cautious design-novelty judgment, not proof of historical priority".

For: the mathematical review independently identifies seven small theorems the design relied on by instinct, and a system whose restrictions each buy a theorem is a different artefact from a feature list.

Against: conjunctive novelty is the weakest kind; TEI plus a query engine plus a registry plus a style guide would satisfy most bullets, and no prior-art search beyond the comparison set was done.

Falsifier: one prior system with all ten properties.

### R-28 — A compositional query algebra with honest negation, and an open lattice problem

Layer one is Boolean predicates over one present occurrence; layer two is sequence sets built from written, scope, carrier, union, intersection and difference; there is no bare sequence negation, absence being the difference from all; maximal-frontier normalization runs after composition; a mechanical SQL translation over the exported dataset is the conformance oracle; and which formal contexts are realizable when every attribute extent is an up-set of a forest is, to the project's knowledge, unsolved.

Evidence: packages/renown-algebra/src/ast.ts lines 46-74 and eval.ts lines 762-929; packages/renown-algebra/src/sql-oracle.ts; adr/0008-renown-extension-interfaces.rn lines 48-61; theorem program items T7 and T8 in renown-mathematical-review.rn lines 267-268 and the Birkhoff observation at line 100.

For: up-sets of a forest form a distributive lattice, so the concept lattices arising from Renown corpora are constrained in a way general formal contexts are not; characterizing the realizable contexts is a clean open question a student could work on, and the algebra gives it an executable object.

For: running a dual engine with a mechanical SQL oracle is a genuine verification discipline for a query language.

Against: the algebra is relational algebra over a closed world with the familiar maximality post-pass, and general joins remain deferred; as a query language it is modest.

Falsifier: for the open problem, a characterization theorem; for the algebra, a divergence between engine and oracle.

### R-29 — Seeing your own sentences under a meaning you have since changed

Because every occurrence carries its write-time definition pin and every definition version stays in its card, a document can be re-read as composed, as it reads today, or under any single version in between; this replay, not the sugar, is the point of the authoring feature, and a definition edit that cannot be committed is an unrecorded change of meaning.

Evidence: design_questions/20260818_rn-authoring-sugar-and-resolution-panel.rn lines 47-61 and 141-145; the As Composed, Latest and Custom lenses in adr/0015-renown-vscode-v04.rn lines 77-88; ancestor-stack commits in adr/0014-rn-authoring-v2.rn lines 131-143.

For: applying version-pinned semantics to a person's own prose is a reading tool the humanities have wanted since sense histories were compiled by hand; the Oxford English Dictionary records how a word's meaning moved, this records how your word's meaning moved, per occurrence.

For: Smalltalk changesets and git blame show that per-edit meaning history is implementable; the novelty is aiming it at definitions rather than code.

Against: a lens is only valuable if writers switch it, and nothing yet shows that anyone reads under an old definition; the feature may be a historian's tool with no historians.

Against: definitions in a card are themselves prose, so reading under a version means reading under a sentence whose own words have moved; the regress is not closed.

Falsifier: lens switches never occur in use, or the ancestor-stack commit message is never consulted.

### R-30 — Renown is a functional programming language built in Markdown

The Renown compiler maintains tag definitions outside any file, any set of sequences can be evaluated, and Renown is therefore a functional programming language built from the ground up in Markdown.

Evidence: readme-renown-deprecated-aspirational.rn line 13; the correction that Renown "has no reduction semantics and is not a programming language" at specs/normative/renown-spec-1.0.md lines 855-859 and renown-mathematical-review.rn line 188, which offers "declarative annotation calculus with a fixed query algebra" as the honest name.

For: option b of the review, earning the claim by giving the query algebra a compositional denotational semantics so that "the queries are the programs", is partly realized by the algebra of R-28.

Against: a programming language has an evaluation semantics, and Renown has none; parentheses are tree notation, not application; the claim was false as stated and the project retracted it.

Falsifier: n/a; retracted.

## Part II — The kernel: knowledge as process, authority, composition

The kernel is where the repository's largest conceptual claims live and where the gap between README prose and frozen normative text is widest. Part II records eighteen claims: the five-coordinate definition of knowledge, the authority model that actually ships in advisory mode, the composition laws the README asserts and the specifications qualify, and the refutations the program recorded against itself.

### K-01 — Knowledge is a process with exactly five coordinates

Soverain defines knowledge as a process; the five primitives are the five coordinates of that process, goal, substrate, criteria, method and scope, every Soverain value already is one, a value read as a constraint fixes the coordinates it names and stays maximally permissive on the rest, composition is coordinate-wise intersection, and enactment is the projection that fills unnamed coordinates with derived defaults that only narrow.

Evidence: README.md lines 33-84; the IR `ProcessBody` of five revision-bound definition references in packages/soverain-ir/src/types.ts lines 141-163 and specs/normative/definition-protocol-1.0.md lines 42-64 ("Sorts are nominal. There is no subtyping between sorts"); no `process` type, `enact()` or `.extends(process)` exists in any package; design_questions/trust3-os/difficulty.rn lines 56-80 ("The current five fields are not yet executable semantics").

For: the accountable join is the real idea: why this work, which work, judged how, changed how, permitted how, usually scattered across trackers, repositories, prompts, policy engines and workflow systems, become five typed coordinates of one revisioned record, and the repository's own novelty analysis rates that join its most distinctive systems thesis.

For: activity theory and goal-question-metric already decompose work into subject, object, tools, rules and community, so a five-part grammar of governed work has respectable ancestry; reading every value as a projection of a product lattice is the standard trick that makes composition adapter-free when it works.

Against: the sentence is a stipulation, not a discovery; "knowledge" here names a typed five-tuple of governance artefacts, and the frozen definition protocol contradicts the supertype reading by making process a record of three objects over nominal sorts with no subtyping.

Against: time and cadence are absent from the five and the coverage audit says they will never be modelled; a theory of knowledge work with no coordinate for when is incomplete on its face.

Falsifier: a routinely governed knowledge artefact whose honest specification needs a sixth independent coordinate, or a demonstration that two of the five are not independent.

### K-02 — Knowledge can be modelled as a fundamentally sequential process

Knowledge is not a store but a sequence: a sprint is a linked list of passes, a definition is an append-only chain of versions, a writing is a history, a tide re-derives from an ordered ledger, and the five coordinates describe a step whose successor is the next step.

Evidence: the request of 2026-08-20; README.md line 33 and lines 821-843 (sprint as "a recursive data structure containing a spine, tissue, and a pointer to another sprint, or none"); append-only definition versions in adr/0014 and adr/0016; the kernel's explicit sacrifice "No ordering in the algebra. Boolean conjunction does not mean then" at specs/normative/kernel-1.0.md section 7; design_questions/trust3-os/README.md lines 152-155.

For: process philosophy and pragmatism both hold that knowing is an activity with temporal structure rather than a possession, and the program's instruments agree: nothing counts as known until a procedure has produced a receipt, and every receipt points at its predecessor.

For: a content-addressed history is a sequence by construction, and the repository's strongest epistemic rule, never rewrite history, is a commitment to sequentiality as the form of honesty.

Against: the kernel itself keeps ordering outside its algebra, and the real histories here are directed acyclic graphs with merges, parallel worktrees and concurrent tides, not sequences; knowledge graphs, mathematical truths and laminar forests are structural, not sequential.

Against: sequentiality is a property of the record, not of the knowledge; a memoir is sequential and its truth is not.

Falsifier: a governed knowledge artefact whose provenance cannot be linearized without loss, which any merge commit already exhibits.

### K-03 — Access control is type membership, and types are the interface

A Harkness scope is a type over proposed actions; to ask whether an action is allowed is to ask whether it inhabits the type; scopes follow ordinary set operations, all configuration is TypeScript, and enforceable scopes cannot contain arbitrary functions so that authorization stays inspectable and deterministic.

Evidence: README.md lines 13 and 87-101; the shipped reduction in packages/harkness-core/src/scope.ts lines 21-22 and 75-142, where the policy language is the closed kernel rule DSL and ArkType appears only at the hostile-input boundary; packages/soverain-kernel/src/rule.ts lines 270-291 ("KR001: a rule must be closed"); the design review's Q8 that full regex algebra makes canonical policy data research-grade (soverain-design-review.rn lines 110-113).

For: set-theoretic and semantic subtyping make "is this action a member of that type" a decidable question with canonical forms, and the kernel's finite Boolean algebra over work atoms earns exactly that: membership is a bit lookup, composition is bitwise, narrowing is decidable subset.

For: policy as types gives users one mental model for permissions, views, doctrine and steps, which is the usability thesis behind the whole stack.

Against: what ships is attribute-based access control over a nine-field record with globs and prefixes, not ArkType types with regular expressions; the README's types are not the types in the code, and the design review lists regex resources as an open research problem.

Against: information-flow type systems and typed policy languages have framed authorization as typing for decades; the framing is good packaging of known mechanism.

Falsifier: a policy class users need, such as regex-bounded or counting or temporal policies, that cannot be a member of a decidable canonicalizable type while intersection remains composition.

### K-04 — Unnamed dimensions are maximally permissive, so any two values compose by intersection without an adapter

Every dimension a definition does not name is maximally permissive, in Harkness and in every Soverain type that composes with it; a scope that may write files intersected with a desk of creative writing is a process that may write files in the creative-writing directory and nothing else; constrain what you mean to constrain and intersection supplies the other half.

Evidence: README.md lines 194-201; the implemented neutral element that admits nothing and is refused by grounding in packages/harkness-core/src/scope.ts lines 251-288 and ground.ts lines 602-618; the design review's Q2 that union across mismatched coordinates explodes (soverain-design-review.rn lines 77-82); specs/normative/CONFLICTS.md row 9 and design_questions/isomorphic-scopes/README.md lines 186-189 ("D intersect A is meaningless because resources and operations inhabit different universes").

For: feature-structure unification in computational linguistics is exactly this law, unspecified features are unconstrained and unification is intersection, and it is a proven way to compose partial descriptions without adapters.

For: the law gives the README its most elegant examples and is the reason a style of work such as test-driven development can bind on top of any role without subtracting a permission.

Against: the code does the opposite: an unreplaced neutral element admits nothing rather than everything, because finalization fails closed; and the frozen protocol makes the sorts nominal with explicit information-losing lifts, so adapter-free composition across sorts is precisely what was given up.

Against: maximal permissiveness on unnamed dimensions makes union dangerous, a builder unioned with a doctrine becomes everything-but-rebase, which is the design review's own highest-priority objection.

Falsifier: already exhibited by Q2; any union under the law that yields an unintended universal grant.

### K-05 — Nothing becomes authority except through grounding

Templates are inert; `matches` inspects the denotation of a policy template and grants nothing; only `ground()` turns a template plus an authenticated workspace into an authoritative `allows`; failed or unknown grounding is denied; canonical bytes rather than objects cross the broker seam; the policy root is never groundable; and the authority state machine has no skips.

Evidence: specs/normative/authority-model-1.0.md lines 12-39 ("Writ selects, Harkness authorizes, Renown annotates, Memore guides and constrains, Sprint executes — and nothing becomes authority except through ground()"); packages/harkness-core/src/ground.ts lines 320-389 and 566-667; HK001 in scope.ts lines 324-334; memore/harkness-unscoped-agents.rn lines 41-42 ("ordinary set intersection cannot turn empty authority into live authority"); the absence of any `~/.soverain` or `sva` refusal in `ground()` despite README.md lines 206-211.

For: designation is not authority is the founding mantra of object-capability security, and the implementation follows it literally: a path string is never a capability, the broker re-decodes canonical text, and a policy change is a new grounding rather than a mutation.

For: the ten composition invariants run as executable conformance against the real broker rather than a stub, and fail-closed finalization of partial scopes is tested with a vacuity guard.

Against: the policy-root refusal the README promises is not implemented anywhere, enforcement is advisory on every platform and advisory forever on macOS, and a cooperative check is not containment, as the program's own honesty label says.

Against: reference monitors and complete mediation are fifty years old; the contribution is discipline, not theory.

Falsifier: a grounded scope obtained from a template without passing through the state machine, or a workspace overlapping the policy root that grounds successfully.

### K-06 — Position sets a pinned artefact's powers: composed as a constraint it may only deny, enacted as a spine it acts

The same content-addressed evaluator, standing as a spectacle's guarantee, can only remove authority, while enacted as a sprint's spine it acts; constraints compose by intersection and enactments run, and neither surprises you because unnamed coordinates stay open under composition and derived defaults only narrow under enactment.

Evidence: README.md lines 824 and 84; soverain-design-review.rn lines 35-39 and 135-136; the sprint runner where a failed deterministic gate never invokes the judge and judgment "cannot override the deterministic gate" in packages/sprint-core/src/run.ts lines 185-202 and prompts/tissue-judgment.md line 3.

For: it is a clean monotone-policy lattice, deny-overrides for constraints and act-when-enacted for spines, and it resolves the old confusion between validators and generators with one rule about position rather than two kinds of artefact.

For: content addressing makes the artefact the same in both positions, so the rule is checkable: the digest that denies is the digest that acts.

Against: no general `enact()` exists; the rule is implemented only in sprint's gate-then-judge order and harkness's template-versus-grounded split, so as a law of the whole stack it is prose.

Against: legitimate work sometimes needs a constraint-position artefact to add authority, a guarantee that must open a temporary directory for instance, and the rule forbids it without naming the escape hatch.

Falsifier: a use case that forces a constraint-position artefact to widen authority.

### K-07 — Judgment is never authority: a judge may reject or abstain, never grant

Nondeterministic judgment by a model or a human may classify, reject or abstain but never widens authority or overrides a deterministic gate; every judgment is frozen with adapter, model, prompt digest, temperature and time; model-backed judging requires an environment interlock; improvement proposals are stored as proposals and never applied; and Renown's probabilities are evidence, not truth.

Evidence: packages/sprint-core/src/run.ts lines 51-62 and 185-202; judge provenance in packages/sprint-core/src/judge.ts lines 141-144 and 205-215; proposal-only improvement in store.ts lines 191-238 and specs/normative/products-1.0.md line 22; design_questions/trust3-os/README.md lines 157-163; Shore's law "A judge may only subtract from deterministic acceptance" in fleet/type-change-proposals/shore-human-authoring-contract.rn lines 228-235.

For: this is the two-person rule and deny-overrides applied to language models, and it is the single most valuable hard line a system that uses model judgment can draw, because every documented failure of model-as-judge is a failure of letting judgment grant.

For: freezing every judgment with full provenance turns model output into an auditable record rather than an ephemeral decision.

Against: workflows exist where value requires judgment to grant, approving a novel file path for example, and a monotone-veto architecture must push such cases to a human or a deterministic pre-bound; that is a cost, not a refutation, but it bounds the architecture's reach.

Against: the rule is standard defence in depth; it is novel as a product law, not as an idea.

Falsifier: a code path where a judge verdict or a goodwill value widens any authority decision.

### K-08 — The access-control list is a sentence in the document it protects

A permission tag written inside a document both defines a desk and narrows the scope of whoever may work on it, so dropping `^rw(editor)` into a draft enrols it in the editor's queue at the next grounding and deleting the tag withdraws it; no config file changes hands.

Evidence: README.md lines 599-665; the retraction to "Descriptive by default" and authority only through an authenticated external grant in specs/normative/CONFLICTS.md rows 10-11; the laminar-leak finding that a readable parent containing a denied child leaks the child, so v1 authority attaches only to disjoint governed regions (specs/normative/authority-model-1.0.md lines 68-78); trust-spec.rn lines 1560-1562.

For: embedded sensitivity labels, code-owner files and org-mode properties show that in-document policy is usable and discoverable, and the README's examples are the most beautiful in the corpus.

Against: data as policy is the classic confused-deputy channel; any in-band grant is reachable by document or prompt injection, which is why the program retracted authority-by-tag to descriptive status and why upward inheritance makes nested sub-file permissions leak by construction.

Against: the hat trick needs renown, writ and harkness to compose at runtime and none of the three packages imports another.

Falsifier: an in-band grant channel that resists injection without an external authenticated designation; the specification concludes none exists.

### K-09 — The broker writes home: every authority decision is a writing's metadata

Every decision a grounded scope makes is appended to the record of the writing it concerned, so a desk of everything a sprint has touched is a decision filter, the refusal history is the shape of the cage kept in plain sight, and author provenance is read from the same record; authority is exercised through the broker and the broker writes home.

Evidence: README.md lines 365-385 and 864-871; writ-core has no `decisions` field and forbids importing harkness (packages/writ-core/src/index.ts line 16); harkness audit records go to an append-only SQLite store (packages/harkness-run/src/audit-store.ts) binding policy digest, workspace identity and grounding revision (packages/harkness-core/src/audit.ts lines 34-55).

For: provenance-aware storage research has long wanted authorization audit and version history in one graph, because views that are decision filters answer questions neither system answers alone; the audit record that exists already binds the right identities.

For: the audit record's own comment, that a record which cannot name the policy, workspace and revision it was decided under "is not an audit record, it is a rumour", states the right standard.

Against: it is not implemented, and the volume argument is serious: a write into a git-backed library at every `allows()` call is infeasible, and denied-access records reveal the existence of the secrets they protect, which argues for keeping the audit out of the shared library.

Against: event sourcing, git notes and provenance-aware operating systems have done this; the law is a restatement.

Falsifier: measured per-decision latency or a privacy leak forcing the audit out of the library.

### K-10 — The five primitives are not isomorphic, and their reduced forms are

Sprints are spectacles, which are tags, which are desks, which are scopes, was the claim; the refutation won, five distinct nominal sorts with explicit revision-bound adapters, and what survives is that Paper, Book, Rag, Note and Print are five brands over one normalized expression in the finite Boolean algebra of work-atom sets, an isomorphism earned by paying for it with finite snapshots, a total rule DSL, validator-only kernels, non-authoritative guidance and sequencing outside the algebra.

Evidence: README.md lines 846 and 730-741; the refutation in design_questions/isomorphic-scopes/README.md lines 10-12 and 499-508 ("a category mistake decorated with set notation"); the rescue in specs/normative/kernel-1.0.md lines 44-48, 287-292 and section 7; brands as a type-level fiction in packages/soverain-kernel/src/types.ts lines 130-179 and the no-rebranding conformance row in conformance/harkness/composition-invariants.test.ts lines 43-45; specs/normative/CONFLICTS.md row 9.

For: earning the word isomorphic by enumerating the expressiveness sacrificed to get it is the most defensible piece of theory in the kernel; the reduced forms compile to bitsets with one evaluator, normalizer, cache and explanation mechanism for all five.

For: recording a refutation of the project's own headline claim and freezing the corrected version is the epistemics the rest of the stack preaches.

Against: any five copies of a finite Boolean algebra are isomorphic, so the surviving theorem is trivial, and the README rewritten after the freeze reasserts a weaker one-supertype chain that the frozen protocol denies; the two authorities still disagree.

Against: function composition is noncommutative while intersection is, and guidance is not a predicate; the original claim was not merely unproven but false, which the README still does not say.

Falsifier: for the strong claim, already falsified; for the weak one, a kernel operation not preserved by rebranding.

### K-11 — Representability is enforced before the enforcing backend exists

Policies outside the Landlock-representable subset, creation-class grants other than exact paths, finite sets, prefixes and subtree globs, and negation over resource predicates, are rejected in advisory mode today, so that native enforcement later needs no policy drift and the same conformance suite passes in both modes with only the enforcement label differing.

Evidence: packages/harkness-run/src/landlock-subset.ts lines 12-140 ("a write grant that implies future files whose names are not yet known cannot be bounded by a path-anchored ruleset"); broker rejection in broker.ts lines 957-973; conformance/harkness/grounding-contract.test.ts lines 104-118; adr/0006-wave-b-public-interfaces.rn lines 61-67; parity as the definition of provable separation in plans/phase0-wall-contract.rn lines 163-179.

For: policy compilers that refuse unrepresentable rules are known, but refusing them before the backend exists so that advisory and native modes are extensionally identical is a genuinely useful migration discipline, and it makes "provable" mean something checkable: identical conformance at digest grain plus an escape battery with a permanently wired un-enforcement mutant.

Against: it constrains the policy language to what one Linux mechanism can express, which freezes today's kernel feature set into the stack's semantics; macOS remains advisory forever.

Falsifier: a policy accepted in advisory mode that native mode cannot enforce identically.

### K-12 — Honest enforcement labels: a recorded denial that is not enforced is an honest thing to ship

Every decision, audit record and CLI document is stamped advisory or native; advisory is a cooperative check, not containment, and must never be described as containment; shadow mode marks unenforced denials; and the labelling honesty is recorded as irreversible.

Evidence: packages/harkness-run/src/spawn.ts lines 15-21 ("a denial that is recorded and not enforced is an honest thing to ship, a denial that is claimed and not enforced is not"); the CLI banner at cli.ts line 65; specs/normative/authority-model-1.0.md lines 46-48; DECISIONS.rn line 14 ("labeling honesty is not reversible"); AGENTS.md line 57.

For: SELinux permissive mode and AppArmor complain mode are the precedent, and the per-record stamp with an irreversibility ruling is the strongest possible form of the discipline: the system cannot later pretend it contained anything.

Against: honest labels do not contain agents; an advisory broker governing a cheap autonomous executor is a policy of trust dressed as a policy of control, and the repository's own plan says the wall is the keystone gate for that reason.

Falsifier: any artefact describing advisory mode as containment.

### K-13 — Memory should be a memoir: spectacles pair a deterministic guarantee with natural-language guidance

Memore extends memory across AI and human agents and is pronounced like memoir for a reason: memoirs are stylized memories that mix fact and fiction to create truth beyond what reality discloses; its unit is the spectacle, a way of looking at things that carries a deterministic guarantee checked at compile time and enforced at run time together with natural-language guidance, and most AI-memory systems try to make information available while Memore tries to make some remembered norms unavoidable.

Evidence: README.md lines 671-819; the m5 contract for spectacles as guarantee, never, guidance and modify paired with a situation (specs/contracts/m5-interfaces.rn lines 45-97); no `memore-core` package exists and the coverage audit says everything from M5 outward is specification (soverain-primitives-coverage.rn lines 134-136); the human's rejection of the procedural-memory framing with three False feedback answers in genAI-tradeoffs/tradeoffs.csv line 5.

For: production systems paired conditions with actions long before language models, and the refinement here, that the hard half may only deny while the soft half may only guide, is the correct way to keep a prompt from becoming a permission; bimodal definitions are rated by the novelty analysis as a universal design rule worth having.

For: the memoir metaphor names something true about agent memory: what an agent should remember is not what happened but how to look, and a way of looking is partly normative fiction.

Against: nothing is built, the guidance-injection and command-shim machinery is prose, and the human author rejected one analysis of what Memore is for, so the product's identity is unsettled.

Against: mixing fact and fiction in a memory is confabulation when a machine does it; the metaphor that flatters memoirists indicts models.

Falsifier: guidance measurably degrading task outcomes against guarantee-only, or a guarantee that cannot be kept independent of guidance drift.

### K-14 — Writ: git for git, desks as typed views over one personal library

Writ maintains one library, a private git monorepo of every tracked writing on the machine that can never be pushed; a desk is a typed view, content-addressed at HEAD, that selects writings by path, date, test state, commit discipline or decision history, is regenerated into a typed module, never grants, and can be promoted into a repository with its history replayed from the day tracking began.

Evidence: README.md lines 222-385; desks as kernel Books read from HEAD blobs with a snapshot digest covering no commit sha and no clock in packages/writ-core/src/desk.ts lines 39-43 and 173-373; cross-repo commits that preflight all repositories and never roll back in cross-repo.ts lines 1-25; conformance/writ/desk-invariants.test.ts; adr/0020-shore-stack-boundaries.rn lines 32-35 ("must not treat Writ as an authorization system").

For: a whole-computer history with typed, content-addressed views is the infrastructure every provenance claim in the stack relies on, and the implemented invariants, membership from HEAD never the working tree and digests free of clocks and platforms, are the right ones for reproducible views.

For: promoting a desk to a repository with replayed history answers a real wish: provenance from the day tracking began, not the day the repository was born.

Against: a git monorepo for an entire computer, including secrets, is listed by the project's own novelty analysis as an established anti-pattern; and git tracking does not scale to the binary, large and volatile files a real home directory contains.

Against: the audit loop and decision desks the README describes are not implemented; what exists is a disciplined view layer.

Falsifier: a desk whose membership differs between two machines at the same HEAD.

### K-15 — Machines can do anything, so the question is what they should do; the answer democratizes the knowledge of eightieth-percentile teams

The potential capability of machines is unbounded and trivially exceeds the capacity of the present-day global economy; while many ask what machines can do, the better question is what they should do; and five primitives are a first-pass attempt to democratize the institutional knowledge of eightieth-percentile software product teams: isolation, provenance, annotation, memory and procedure, automation and refactoring.

Evidence: README.md lines 8-10; soverain-build-spec.rn lines 6-24 ("harness for harnesses", "git for git", "comments for comments", "memories for memory", "linting for linting"); the coverage audit mapping these to ten of nineteen vault primitives (soverain-primitives-coverage.rn lines 9-19); the novelty analysis's verdict that no runtime, security, performance, usability or adoption property is yet state of the art in practice.

For: the can-versus-should framing is Weizenbaum's, and least authority is Saltzer and Schroeder's; building a development stack on governance rather than capability is a coherent response to a world where capability is cheap.

For: codifying team practice as platform is what DevOps, SRE and platform engineering did for the last decade, and the measured gains are real.

Against: "trivially exceeds the capacity of the global economy" is unargued, and the democratization claim is untested against any non-engineer user; the README's poets and marketers have not been shown to operate a type-configured daemon.

Against: the practices left out by design, scheduling, incident response and review experience, may be the load-bearing ones for real teams.

Falsifier: a user study in which the target non-engineers cannot operate the primitives, or capability plateaus that falsify the premise.

### K-16 — Definitions are compiler objects: defined is not true, and compiled is not contained

In the proposed Trust language every conforming Rust program is a Trust program; a definition is a typed, revisioned compiler object whose relevant clauses travel with every use and whose diagnostics are deterministic slices of a definition graph; guarantee profiles are machine-readable and ambient legacy code is evidence that containment cannot be established, not permission; and "compiled by Trust" is not synonymous with contained, nor "defined" with true.

Evidence: trust-spec.rn lines 3-4, 39-42, 68-70, 100-107, 329-335, 642-646, 1397-1400 and 2030-2032; its predecessor design_questions/rust-vs-typescript/ideal-language.rn lines 3-10; Trust3's procedure-completeness in design_questions/trust3-os/README.md lines 39-42 and 136-155; explicitly "Trust is not implemented".

For: making definition provenance travel through types, adapters, capabilities and runtime validation as a language-wide guarantee is a coherent synthesis of blame tracking, program slicing and provenance semirings, and the slogan separating defined from true is exactly Frege's separation of sense from reference applied to code.

Against: every component exists elsewhere, refinement types, effect systems, capability-safe languages and Rust verifiers, and the integration target has no implementation; the open questions list twenty unresolved items including the relevance algorithm on which the diagnostics depend.

Falsifier: relevant-slice computation that is unstable or non-deterministic under realistic definition graphs, or evidence retention that violates the zero-cost rule.

### K-17 — Principal neutrality: one control vocabulary for humans, models and services

The same proposed action receives the same scope decision whether its principal is human or AI; the primitives are not AI-dependent and never make "agent" a special ontological class; and a desk, scope, spectacle or sprint can be exercised by a person, a model or an ordinary service with identity kept as separate provenance.

Evidence: invariant 10 in conformance/harkness/composition-invariants.test.ts lines 58-60 (same template, two principals, distinct manifests, same digest); design_questions/isomorphic-scopes/README.md lines 457-459; design_questions/trust3-os/value.rn lines 71-81; the novelty analysis's N17.

For: a control plane that survives model providers is the only durable one, and role-based and attribute-based access control already abstract the principal; making the same discipline govern people is how institutions have always worked.

Against: humans overgrant to escape ceremony, as the Trust3 impact analysis itself warns, so the shared path risks becoming nominal for people and binding only for machines.

Falsifier: a decision that differs by principal kind for the same action under the same grounded scope.

### K-18 — Rules are made in anticipation of non-compliance, so every default ships its override

Defaults are just rules, and rules are made in anticipation of non-compliance; therefore every tracking default comes with never, ask and always overrides, and the dangerous overrides remain named and auditable.

Evidence: README.md lines 353-363; ordered track and ignore effects in packages/writ-core/src/track.ts lines 50-53; design_questions/rust-vs-typescript/ideal-language.rn lines 1830-1832.

For: break-glass procedures with audit are the mature form of policy exceptions, and a rule whose exception path is unnamed gets violated silently instead.

Against: the maxim is a design aphorism rather than a claim, and an always-override on secrets into a named desk, as the README's own example does, is the kind of exception that makes a monorepo of a whole computer dangerous.

Falsifier: n/a; a maxim.

## Part III — Goodwill, the gift economy, and the governance of agents

The gift economy is the repository's most ambitious social claim and its least written one: the constitution that is to define the lens house, the tide, the long hall and the contact sheet does not yet exist as a file, while a Fleet-private evaluator, ledger and decision inbox do. Part III records eighteen claims, four of them rulings in Sarthak's own words, and it separates what the engine computes today from what the economy is meant to become.

### G-01 — A gift economy can be incentivized and modelled by a mathematical conception and software implementation of goodwill

A public goodwill engine, a graph of value flowing backward along declared influence edges from works to the principles that shaped them, rooted in one preference ledger and re-derived every tide, can incentivize and model a gift economy among the humans and agents who build and use the stack.

Evidence: the request of 2026-08-20; plans/PLAN_consumer-inversion_20260819.rn lines 5 and 48 ("the gift-economy graph engine rooted at ONE preference ledger — Sarthak's — behind a LedgerSource seam"); Sarthak's own phrase "the goodwill 'gift economy' system" in design-questions/o2-swarm-visibility-topology.rn line 14; the implemented evaluator in fleet/src/goodwill/evaluator.ts lines 128-262; the absence of principles/goodwill.rn, any tide, any tier, and any contact-sheet write path from the code.

For: the engine already has the properties a credible gift ledger needs and that reputation systems lack: exact-rational arithmetic, clock- and model-free replay that is byte-identical across runtimes, single-evaluator subjectivity, time-directed influence edges that make cycles impossible, and a constitutional bar on ever becoming authority.

For: open-source culture has been analysed as a gift culture in which reputation is the currency since Raymond's homesteading essay, and Hyde's account of art as gift argues that gift exchange, not market exchange, is what sustains creative work; a ledger that mints value only from revealed preference is a plausible formalization of that observation.

Against: a gift economy in Mauss's sense is a cycle of obligations to give, to receive and to reciprocate among many parties; a ledger rooted in one evaluator's preferences, where value flows to design principles rather than to people and agents are constitutionally barred from being evaluated, is patronage with bookkeeping, not an economy, and what the five swarm agents would exchange is unspecified.

Against: the quantity that is implemented, principle attribution over influence graphs with materiality weights, and the quantity that is ruled, tide-based allocation from a revealed-preference ledger with decay, are not mapped onto each other anywhere; tiers, lens house, long hall and contact sheet are words without definitions in the repository.

Falsifier: after several live tides, decayed-goodwill rankings failing to predict the next tide's revealed preferences better than recency or a uniform baseline, or declared-influence distributions drifting toward self-serving patterns.

### G-02 — Internal value is modelled on the lens house: the developer's revealed preferences for what is merged, accepted and deployed

"value for internal facing tools/systems will be modeled on the general lens house system. the human developer (and in cases with dev teams, the team of developers) has revealed preferences for what is merged, accepted, and ultimately merged and deployed in production."

Evidence: design-questions/o1-internal-value-sentence.rn line 14; the recorded interpretation in DECISIONS.rn line 144 that internal value is not a separate economy and that a GitLedger reads merge, accept and deploy events from git history; Fable's prior candidate sentence at o1 line 10, "value strictly downstream of declared influence + revealed preference, never self-asserted".

For: revealed preference is the one signal that cannot be asserted, only enacted; merging and deploying are costly, consequential acts, so they are closer to Samuelson's revealed choice than any rating, and the maintainer-merge-as-vote model is how large open-source projects have governed value for thirty years.

For: the ruling unifies internal and external value under one mechanism instead of inventing a second economy, which keeps the engine small and the invariants shared.

Against: in this repository agents author most of what gets merged, so the preference revealed is over agent output that the ledger's own recommendations shaped; the signal is circular, sparse, and entangled with the very process it is supposed to measure.

Against: revealed-preference theory assumes stable, well-ordered preferences; a developer's merge decisions are path-dependent and bounded-rational, and aggregating a team's merges raises the usual social-choice problems.

Falsifier: merge and deploy events too sparse or too agent-driven to separate principles, or allocations that do not change when principles change.

### G-03 — Value is strictly downstream of declared influence and revealed preference, never self-asserted

Internal value is minted only when a design principle's declared influence on shipped work is confirmed by engagement recorded in the superuser's ledger; an agent cannot emit value for itself, influence must be declared with relation, materiality and every other known influence, and missing evidence is incomplete, never repaired by fabrication.

Evidence: design-questions/o1-internal-value-sentence.rn line 10; fleet/src/goodwill/evaluator.ts lines 206-214; the closed influence-declaration event in fleet/src/goodwill/agent-policy.ts lines 18-44 and contracts.ts lines 68-77; principles/AGENTS.md lines 3-12 ("Never invent an attribution, provenance source, revealed preference, or claim about an agent's internal desires").

For: separating the cheap act of declaring influence from the costly act of confirming it by engagement is the structure of every sound signalling mechanism, and typed declarations with relation and materiality are a finer instrument than citation counts or contributor taxonomies.

For: the duty of candour, declaring every known material influence, with dilution of one's own share as the price, is borrowed from patent practice and conflict-of-interest disclosure, where it has worked.

Against: nothing prevents an agent from declaring influence on everything at primary materiality; the budget is normalized per work, not across works, so materiality inflation is a dominant strategy unless policy text alone restrains it.

Against: declaring other influences dilutes the internal principle's share, so the engine rewards silence while the policy punishes it; no mechanism detects an omitted influence.

Falsifier: the share of primary declarations trending toward one, or the frequency of declared other influences trending toward zero.

### G-04 — Goodwill evaluates principles, never people; it ranks and explains while deterministic gates decide

Goodwill is derived evidence about a design principle for one evaluator principal; it never evaluates people, agents or projects, never grants runtime or Fleet authority, and every snapshot carries a closed list of prohibited uses: person or agent evaluation, project authority, runtime authority and fleet activation.

Evidence: principles/AGENTS.md lines 14-15; fleet/src/goodwill/contracts.ts lines 20-25 and agent-policy.ts line 19; fleet/type-change-proposals/goodwill-derived-analytics.rn lines 61-63 ("Goodwill ranks and explains, while deterministic Fleet gates decide eligibility"); fleet/README.md lines 52-55; plans/PLAN_consumer-inversion_20260819.rn line 53.

For: a reputation-like quantity constitutionally barred from being an access-control input, with the bar carried in the output schema itself, is a rare and valuable separation; it is the object-capability distinction between designation and authority applied to value, and it protects both the people and the ledger.

For: purpose limitation travelling with data is the strongest form of data-protection design, and the prohibited-use list makes every downstream consumer re-validate it.

Against: the plan already pre-ratified a prohibition split that widens accounting to agents on the receive side, which sits in unresolved tension with never evaluating agents; the split is unwritten.

Against: value attached to principles is still value attached to whoever authored or applied them; anonymizing the target does not remove the incentive effects on the people.

Falsifier: any code path where a goodwill value or disposition feeds promotion, gating or grounding.

### G-05 — The root ledger is the gradient: a reader can Goodhart it and a writer can mint value, so the ledger is walled

Under the one-ledger design the contact sheet and root ledger are the gradient every agent would climb; therefore the ledger is readable only by the tide sprint's scope and writable by nothing but its spine, enforced at the operating-system level by a separate index file whose opening Landlock denies, and "sol cannot query the ledger" is provable exactly when "sol cannot open the ledger file" is.

Evidence: plans/PLAN_consumer-inversion_20260819.rn line 35; plans/phase0-wall-contract.rn lines 183-189 and 394-404; design-questions/o1-internal-value-sentence.rn line 9 ("A wrong guess here Goodharts the whole internal economy"); the wall itself is unbuilt (progress/records.rn lines 171-181).

For: treating the valuation ledger as the reward signal that must be shielded from the agents it values is the lesson of every specification-gaming failure, and giving it a concrete file-open mechanism rather than a policy sentence is how to make the shielding checkable.

For: the Chinese-wall policy of Brewer and Nash is the formal precedent for a scope that may read one side and never the other.

Against: by the O1 ruling the internal ledger is git history, and executors necessarily read the repository they build; the prohibition cannot hold for the internal channel unless the ledger is a derived store distinct from the repository's own history, which nothing yet specifies.

Against: the agents shape what enters the ledger by authoring the work that gets merged, so walling the read side leaves the write side open by construction.

Falsifier: the escape battery's read arm succeeding natively, or a demonstration that the internal channel cannot be separated from repository history.

### G-06 — Tide semantics: the contact sheet carries, goodwill decays by half-life, and the decay rate is the one parameter the system may tune

"Contact-sheet carryover — revealed-preference memory survives, allocations still re-derive; value compounds through preference only" and "calculated goodwill decays. initialized at half life (half of good will is lost every tide) but the decay rate itself is a free parameter the system can modify to improve."

Evidence: design-questions/o3-tide-reset-semantics.rn line 15; adr/0027-tide-carryover-and-decay.rn lines 19-45 ("Carry never mints"; "The decay rate is the ONE system-tunable parameter"; tuning objective is next-tide revealed-preference fit; every rate change a recorded artefact; the rate pinned as evaluator input so historical tides replay byte-identically); DECISIONS.rn line 146; the human overruled Fable's recommendation of a total reset.

For: demurrage, money that decays to force circulation, is the classical design for a gift-like economy, and exponential forgetting with a recorded, replay-pinned rate is the honest form of it; making the only free parameter's objective predictive fit to the principal's own next preferences is a clean and unusual criterion.

For: the human overruled a simpler recommendation with a more specific one, and the specification preserved both, the memory model and the tuning carve-out, as recorded artefacts; that is how a constitution should grow.

Against: the tuner is reflexive: it fits the decay rate to preferences that the system's own surfacing and recommendations shape, which is a performative feedback loop in the single parameter the system may move.

Against: tuning on a non-stationary one-person signal can drive the rate to a degenerate bound or oscillate, and no property test yet exists for conservation, idempotence or monotonicity of the tuned rate.

Falsifier: the rate hitting zero or one, oscillating, or replay with the recorded rate failing to be byte-identical.

### G-07 — An exact-rational, clock-free, replay-deterministic value engine whose invariants are property tests

Every goodwill quantity is a reduced, sign-normalized BigInt rational; the evaluator uses no clock, network or model, is invariant to input order, replays byte-identically across Bun and Node, rejects revision cycles and sequence gaps; and the ruled invariants, per-tier conservation, zero value without engagement, replay determinism and tide-reset idempotence, are to be property-tested on that core.

Evidence: fleet/src/goodwill/rational.ts lines 17-39; evaluator.ts lines 151-262; replay.ts lines 1-9; fleet/test/goodwill-replay.test.ts lines 13-24; fleet/README.md lines 75-76; plans/PLAN_consumer-inversion_20260819.rn line 50; the tests are example-based and `fast-check` is not used under fleet, so the property suites remain a plan.

For: every reputation system in production uses floats and drifts; demanding exactness and replay of a value ledger is a stated requirement almost nowhere else, and it is what makes conservation a theorem rather than a tolerance.

For: double-entry bookkeeping's integer-cent exactness and Petri-net place invariants are the right ancestors for "outer never exceeds inner".

Against: "tier" is defined in no schema, code or ADR, so the conservation invariant cannot yet be stated, let alone tested.

Against: exact arithmetic does not make a valuation correct; it makes a possibly wrong valuation reproducible.

Falsifier: the property suites failing, or no definition of tier consistent with the attribution-budget engine.

### G-08 — A fixed attribution budget split by materiality, where repeated citation never multiplies and honest disclosure dilutes

Each work's attribution budget is split among declared influences by materiality weight; repeated citation of one principle does not multiply its share; every named other influence adds a supporting weight to the denominator; value propagates backward along revision-ordered edges with hop attenuation and a depth cap; non-ordered edges fail closed; signed reversals can never push goodwill below the source seed.

Evidence: fleet/src/goodwill/evaluator.ts lines 128-149, 173-237; fleet/test/goodwill-evaluator.test.ts lines 29-49 and 88-97 (revenue 10 with one primary citation and one other influence yields component 8 and goodwill 17); policy bounds in contracts.ts lines 258-277.

For: credit assignment that refuses to reward repetition, attenuates by distance and admits only time-directed edges is a sounder basis than citation counting, and the seed floor with signed reversals gives corrections without erasure.

Against: dilution by disclosure is incentive-incompatible; a rule that taxes honesty needs a mechanism, such as a disclosure bonus or an audit lottery, and none exists.

Against: Shapley-style axioms would make attribution unique and fair; the budget split is ad hoc and its parameters are policy inputs with a sensitivity sweep rather than a derivation.

Falsifier: a work whose declared-influence vector is strictly more honest yet receives strictly less internal attribution, which the current rule guarantees.

### G-09 — Five mutually blind agents and a sixth observer who never enters the economy

"the five agents will be mutually independent, and a sixth agent will be able to observe them all and only write that are private to it, the sixth agent exists only to study the other 5 and make recommendations to me on how the 5 are interacting within the goodwill 'gift economy' system and how well each of the 5 is doing on its goals, if there is drift towards one another, and creating living biographies to undersatnd the 5. the 6th agent is someone who fundamentally studies power relationships, social interactions, and appreciates extraordinary beauty — the sixth agent wants beautiful things to be created and tries to make this happen by studying and improving the system it is obsessed with."

Evidence: design-questions/o2-swarm-visibility-topology.rn line 14; adr/0028-swarm-topology-five-blind-one-observer.rn lines 23-53 (metadata barriers over git history, task DB and renown index; the observer mints no goodwill and writes no contact sheet because "an observer that participated would Goodhart the very gradient it studies"); the human overruled Fable's windowed recommendation.

For: independence is the premise of every aggregation theorem from Condorcet onward, and the observer who reads everything and may influence the swarm only through the human is the non-participant observer of ethnography made enforceable; a disinterested watcher who wants beautiful things made is Kant's aesthetic judge given a job.

For: making the observer's non-participation a Goodhart safeguard and an operating-system scope class, rather than an instruction, is what distinguishes this from prompt-level role play.

Against: blindness is not independence; five agents sharing a base model and prompt have correlated priors, and the classic result on independently written programs is that their failures correlate anyway, so drift toward one another can appear without any channel.

Against: living biographies of agents written by an agent that "appreciates extraordinary beauty" invite exactly the invented claims about internal desires that the principles forbid.

Falsifier: measured drift toward one another under full blindness, or any write path from observer to the five.

### G-10 — Design principles are versioned Renown documents with typed edit direction and mandatory influence declarations

A principle is a Renown 1.1 document whose definitions form an append-only chain, each revision labelled found, widen, narrow, clarify or drift with provenance and justification; any agent that applies, cites, evaluates or serves a principle must read the exact revision and declare its influence with materiality, rationale and every other known influence, and must never invent an attribution.

Evidence: principles/b-and-w-thinking.rn lines 4-47; principles/AGENTS.md lines 3-12; the drift-kind lint with scalar likelihood and judge provenance in adr/0008-renown-extension-interfaces.rn lines 71-72; label and handle binding in fleet/src/goodwill/contracts.ts lines 182-184.

For: statute amendment, RFC obsoletes and updates, and semantic versioning all show that meaning changes must be typed by direction to be governable; forcing a graded drift judgment on every non-clarifying edit of prose is new, and the one principle that exists demonstrates it end to end.

Against: one principle exists, the Goodwill projection from its use is unimplemented, and the program's own governance instruments remain Markdown; the discipline is demonstrated on a sample of one.

Against: influence declarations are self-reports, and self-reported provenance is the weakest evidence class; the anti-pattern "authorship annotation mistaken for authenticated provenance" is already in the novelty analysis.

Falsifier: a principle applied without a declaration passing the gates, or a drift label that an independent reader rates wrong.

### G-11 — Only fundamental questions reach the human, each with a cheapest-to-reverse default

A question reaches Sarthak only through one queue and only if it sets a fundamental design constraint, is physically impossible for agents, or is a sign-off that must not be self-certified; every record carries a mandatory default that is the cheapest-to-reverse state so an unanswered queue never blocks the program or locks in the expensive branch; rulings are recorded verbatim and records are never deleted.

Evidence: design-questions/FORMAT.rn lines 3 and 29-31; adr/0024-question-triage-bar-and-design-questions-viewer.rn lines 20-56; five records answered through the protocol on its first day (DECISIONS.rn lines 144-150).

For: management by exception and the distinction between reversible and irreversible decisions are well known, but making the reversibility-minimizing default a schema-mandatory field is a real contribution to how a program should ask a scarce human anything.

For: verbatim rulings with recorded interpretations that are "one line to overturn" separate what the human said from what the agent did with it, which is the correct discipline for delegated authority.

Against: a triage bar decided by the agent that benefits from fewer questions is a conflict of interest; zero overturns so far is consistent with a well-calibrated bar and with a human who has stopped looking.

Falsifier: a high rate of human overturns of sub-bar rulings, or a consequential decision discovered to have been made below the bar.

### G-12 — Consumer inversion: draft ahead against unactivated capabilities; the block is at activation, never at build

Consumer apps draft ahead against capabilities the stack has not activated; the block is at activation, never at build; unblock is per consumer once its replicas are frozen and classified; each capability's activation gates on a parity receipt; a demand is one Renown record carrying a failing fixture, a prohibition and an acceptance command; and the fan-out from two streams to seven is triggered by a number computed from the demand queue, not a vibe.

Evidence: plans/PLAN_consumer-inversion_20260819.rn lines 25-28 and 65; adr/0023-consumer-inversion-plan-v2.rn lines 27-31 and 61-62; per-consumer unblock in fleet/src/nativeization.ts lines 808-819 and fleet/test/nativeization-check-scope.test.ts; demand records under fleet/nativeization/demands; parity receipts requiring byte-identical results, distinct implementations and non-empty removed paths in nativeization.ts lines 719-744; the human ratified it with "approve this plan and implement".

For: trunk-based development, dark launches and consumer-driven contracts all moved the block from build to release; making activation a signed exact-byte ceremony plus a parity receipt whose schema requires deletion of the replica is a precise and unusually honest definition of "migrated".

For: demands that must carry a failing fixture and a prohibition are consumer-driven contracts with teeth.

Against: as of the snapshot zero of four ceremonies are signed; a law that blocks at activation produces inventory, not flow, when the activation rate is near zero.

Against: the fan-out number is undefined, so the rule that it is "a number, not a vibe" is itself a vibe.

Falsifier: draft-ahead inventory accumulating at gates that never open, measured by the board.

### G-13 — Receipt-gated protected changes: approval of a plan cannot bind code that does not yet exist

An agent may author protected bytes only under a closed manifest of exact paths, operations, modes and digests bound to a proposal, base commit, gate identifiers, nonce and expiry; implementer and auditor must be distinct identities; the candidate is frozen before a fresh-context audit; a hardware-signed human approval binds all of those digests; any changed byte invalidates the chain; a replay ledger consumes each nonce once; governance controls can never be changed by the receipt route; and the controller stops before push.

Evidence: adr/0022-receipt-gated-protected-changes.rn lines 9-45 ("Commit trailers alone cannot prove what was reviewed, and approval of a plan cannot bind code that does not yet exist"); fleet/src/protected-change.ts lines 227-233, 382, 437-462 and 555-613; fleet/test/protected-change.test.ts lines 109-147; AGENTS.md lines 21-51; fleet/config/signer-policy.json.

For: in-toto layouts, TUF role separation and SLSA provenance are the ancestors, and two additions are new in practice: the auditor is a fresh-context agent identity distinct from the implementer, and consent is bound to frozen future bytes rather than to a plan, which closes the gap between "I approved the idea" and "I approved these bytes".

For: entrenching a governance tier that the receipt route cannot touch, and testing that entrenchment, is constitutional design done in code.

Against: a hardware signature proves key control, not authorship or understanding; the human signs what a fresh agent audited, so the chain's weakest link is the attention of one person asked to approve exact bytes within an expiry window.

Against: the route emerged by reversing an earlier policy that rejected every agent-authored protected byte, and the human then removed the requirement that the baseline be personally human-authored; each reversal widened what agents may write.

Falsifier: a protected byte landing without all three receipts binding the same digests, or a reused nonce accepted.

### G-14 — Drift push: a runtime subtype relation classifies prose-declared type changes, and widenings are safe by construction

Per commit, the type definitions in the README and the Renown specification are extracted and compared with the arktype relation: old extends new is a widening, new extends old is a narrowing, neither is drift; only narrowings and drifts reach the human because widenings never do, being safe by construction.

Evidence: plans/PLAN_consumer-inversion_20260819.rn line 59; adr/0026-drift-push-channel-and-parameter-posture.rn lines 16-23; only the log header exists in design-questions/drift-log.rn.

For: running a real subtype checker over prose-declared definitions per commit, with the direction of change pushed to the one person who may rule on meaning, is a better drift detector than any changelog, and compatibility checkers for APIs prove the mechanism works.

Against: widening is not safe by construction: widening a union breaks consumers' exhaustiveness checks, and function-typed fields are contravariant in their parameters so the extends direction inverts; a narrowing-only human channel will miss real breaks.

Falsifier: already exhibited in principle by any consumer that switches exhaustively over a widened union.

### G-15 — The sixty-second decision: a protected decision that cannot be made from exact evidence in one minute is under-specified

A Fleet decision packet is one to three exact paths, at most one hundred twenty changed lines and one hundred twenty words, with one to three evidence items and counterarguments; a decision slower than sixty seconds, expired, stale, governance-touching, or receipt-gated without a detached signature downgrades to insufficient; and the rule is never to weaken exact approval or replace it with asynchronous approval.

Evidence: fleet/src/goodwill/decisions.ts lines 81-142 and 170-206; service.ts lines 18-78; signer.ts lines 21-33; fleet/type-change-proposals/goodwill-derived-analytics.rn lines 75-77; fleet/README.md lines 82-87.

For: small-batch review research shows defect detection collapses beyond a few hundred lines, and making duration part of validity is a novel way to force packets small enough to be actually read.

Against: sixty seconds rewards snap judgments and penalizes the careful reader; the sixty-second clock and the seven-day approval window of the protected-change route are two incompatible decision clocks whose handoff is specified only as a command line.

Falsifier: sub-minute approvals correlating with later reverts more than refined packets.

### G-16 — Anything that would be Markdown or JSON is authored as Renown

Any file that would be .md or .json is authored .rn or projected as .rnd; ecosystem-mandated files are checked-in projections with the Renown file canonical; under the nativeization directory no Markdown or JSON is permitted and the census itself is parsed by the product's own parser.

Evidence: plans/PLAN_consumer-inversion_20260819.rn line 70; adr/0023 lines 46-48; fleet/test/nativeization.test.ts lines 90-104; the program's own ADRs 0024 through 0028, DECISIONS.rn and DEVELOPMENT_PLAN.rn remain Markdown with no grandfathering ruling.

For: an annotation language that is the authoring substrate of its own governance is the strongest possible dogfood, and the census as Renown records already demonstrates it.

Against: the rule is violated by the instruments that announced it, and counting new Markdown governance files since the ruling is enough to show it.

Falsifier: the count of new .md or .json governance files authored after 2026-08-19, already at least five.

### G-17 — A like receives no allocation but may still write the contact sheet

A like mints nothing, yet whether it writes the liker's contact sheet as the weakest revealed-preference signal decides whether the cheapest possible gesture is testimony or noise; conservation is safe under every answer, what differs is whose gradient the contact sheet becomes.

Evidence: design-questions/o8-like-contact-sheet.rn lines 8-15 (recommendation yes at the weakest tier; default excluded because exclusion is cheapest to reverse).

For: implicit feedback is the most abundant signal recommender systems have, and a preference ledger that ignores revealed preference at any strength is, as the record says, quietly lying about its own name.

Against: a costless signal is not testimony, and engagement-driven systems built on likes are the cautionary tale of the last decade.

Falsifier: including likes measurably changing allocations, which must not happen, or swamping the sheet's predictive use.

### G-18 — An economy cannot arise from one evaluator's ledger

Because v1 roots all value in Sarthak's ledger, because goodwill never evaluates agents, and because the five swarm agents are said to act within the economy while nothing specifies what they exchange, the system as ruled is a single-principal valuation, not an economy; becoming one requires either many evaluator principals with exchange between their ledgers or an explicit account of what agents give and receive.

Evidence: plans/PLAN_consumer-inversion_20260819.rn line 48; principles/AGENTS.md lines 14-15; design-questions/o2-swarm-visibility-topology.rn line 14; the per-principal evaluator in fleet/src/goodwill/evaluator.ts lines 94-109.

For: exchange among parties is definitional for an economy in every tradition from Smith to Mauss; the repository's design makes every quantity the derived view of one observer, which is closer to a personal utility model than to a market or a gift circle.

Against: a lighthouse-first design, one ledger now and many later behind a seam, is an explicit staging choice, and personalized valuation is how subjective-logic trust systems bootstrap before federation.

Falsifier: a second evaluator principal whose ledger exchanges with the first under the same engine.

## Part IV — Products, and what they assume about human beings

Every product in the census is a theory of why something matters to a person. Part IV records twenty claims: the two multimodal-authoring conjectures named in the request, the Wholenest thesis about consumption as creation, the dual-mode principle, the target flow that shrinks the human to two roles, the theory of the user behind each shipped or seeded product, and a closing synthesis of what the portfolio collectively asserts about people.

### P-01 — Dictation alongside signed rags and snapped sequences attaches more semantic content per unit of composing time

Speaking prose while isolated taught signs insert rags and finger snaps open and close sequences lets a writer attach more annotated meaning per minute than typing prose and tags serially, because the voice and the hands carry different channels of one composition at once.

Evidence: the request of 2026-08-20; the implemented mechanism in products/renown-vscode/src/multimodal-input.ts (snap-delimited sequences at lines 156-173 and 531-540; closed-vocabulary sign insertion bound to the personal registry at lines 175-181 and 668-679; calibrated gate with top-five confirmation by ASL numerals at lines 561-613) and its documentation docs/multimodal-input.rn lines 5-23; no throughput, accessibility or Deaf-user rationale appears anywhere in the repository, the feature is absent from the changelog, and the program records it as an ungated concurrent draft (progress/records.rn lines 159-169).

For: speech is roughly three times faster than typing for English text entry on touchscreens, and multiple-resource theory predicts that vocal-verbal and manual-spatial channels interfere with each other far less than two tasks on one channel, so prose by voice and structure by hand is the division of labour a dual-task model would prescribe; the snap as a syntactic bracket keeps the structural channel entirely off the keyboard.

For: the disambiguation channel is itself signed, ASL numerals one through five, so the hands never leave their modality to correct it, and the transforming anchor lands a confirmed rag at the sign's original position rather than the later dictation caret; those two details are what make the gain possible in practice.

Against: the claim is untested, the feature is a day old, and every confirmation prompt costs more than a keystroke; a within-subject study could easily find that accepted-rag density after correction is no higher than keyboard completion.

Against: dual-task costs are real even across modalities when both tasks are linguistic, and composing prose while selecting symbols is two linguistic tasks; the cognitive cost may land on the prose.

Falsifier: a within-subject comparison in which rags per minute of authored prose, after correction, with the sign channel is not higher than keyboard-only authoring.

### P-02 — A personal closed-vocabulary sign system trained from one person's rag signing can bootstrap better general sign-language recognizers

Teaching a recognizer one person's signs for their own rags, with gold, confirmed and weak labels accumulating across sessions, produces data and personal model heads that can improve recognizers for sign language in general.

Evidence: the request of 2026-08-20; the label-provenance taxonomy in products/renown-vscode/src/multimodal-model.ts line 13; personal-head evaluation thresholds at multimodal-input.ts lines 848-928; the pinned SignRep checkpoint and its private, noncommercial licence gate at lines 783-824; the documentation's explicit statements that this is not unrestricted ASL-to-English translation and that derived weights remain private and noncommercial (docs/multimodal-input.rn lines 5 and 35).

For: few-shot personalization from prototypes and session-separated data collection are exactly how low-resource gesture and sign datasets grow, and a signing channel used daily for real work yields far more naturalistic clips per user than any elicitation study.

For: weak-supervision pipelines have shown that confirmed and weak labels from use can rival hand labelling at scale, and the archive here already separates label provenance for exactly that purpose.

Against: the repository's own constraints point the other way: the model is licensed private and noncommercial, derived weights may not be shared, audio is excluded, and a user's rag signs are idiolectal gestures, not ASL lexical items, so they add no lexical coverage to a general recognizer.

Against: the documented session-separated evaluation is not what the code does; it computes leave-one-out over embeddings with no session awareness, so the current pipeline would leak.

Falsifier: top-one accuracy on a standard isolated-sign benchmark for the base model plus personal heads not exceeding the base model.

### P-03 — Wholenest: consuming content on the internet can be made an inherently creative act of discovery, dissolving the binary between creators and consumers

A browser that is also a studio, in which every capture is an entry in a Renown worldview graph made with consent and local memory, makes reading the web an act of making, so that the line between the people who create content and the people who consume it disappears.

Evidence: the request of 2026-08-20; the repository holds only census rows, frozen path lists and tradeoff titles for Wholenest, among them developer-studio-and-daily-browser-convergence, maker-first-market-and-open-ecosystem, intentional-capture-and-contextual-consent, nest-interface-attention-and-accessibility, renown-graph-worldview-model and local-first-portability-and-forgetting (fleet/.local/nativeization-freezes/wholenest-studio-browser-5060c6ae9662dff2.rn); design-questions/o6-seed-visions.rn line 8 records that no seed paragraph exists.

For: the first web browser was an editor, Xanadu made every reader a linker, and reader-response theory holds that the writerly text is completed by its reader; annotation, curation and marginalia are creative acts with a long literature, so the thesis restates a real tradition with a concrete local-first mechanism.

For: participatory culture and produsage document that the binary was always partly an artefact of distribution economics, and a client that keeps captures local answers the surveillance objection that sank earlier annotation layers.

Against: participation inequality is the most robust finding about online communities: roughly ninety percent read, nine percent edit, one percent create, and every attempt to make browsing generative, from Third Voice to Google Sidewiki, failed or was withdrawn; a tool cannot abolish a distribution of desire.

Against: making consumption creative by capturing it is one decision away from surveillance, which the product's own tradeoff titles acknowledge, and the thesis has no paragraph in this repository to be held to.

Falsifier: captures or annotations per browsing hour remaining at bookmark-tool baselines, or studio and browser usage failing to converge.

### P-04 — Dark mode is for the engineer and researcher, light mode for the poet and novelist, and both must preserve identical facts, capabilities, risks and actions

Every non-developer-facing Soverain interface reachable online or by a short terminal invocation provides configurable dark and light modes; dark defaults to the dense, precise presentation preferred by a software engineer or technical researcher, light to the calmer literary presentation preferred by a poet or novelist; both preserve identical facts, capabilities, risks and actions, persist the choice and meet accessibility requirements; theme must never change truth or authority.

Evidence: principles/b-and-w-thinking.rn lines 12-26 with provenance direct-human-plan and the def-v3 justification prevent-theme-from-changing-truth-or-authority (line 38); Darksight's implementation and influence declaration in products/darksight/DESIGN_INFLUENCES.rn lines 9-12 and test/browser-story.test.ts lines 245-250; the goodwill inbox's dual mode in fleet/README.md lines 86-89; the interface census keyed to def-v4 in fleet/src/goodwill/interfaces.ts.

For: a dual-theme interface is commonplace, but a communicative-equality clause that is testable by diffing the two modes' facts and actions, governed as a versioned principle with edit history, is a policy object no design system has; and reserving green and red as semantic exceptions so risk never depends on luminance alone is good accessibility practice.

For: reading-mode and paper themes in writing tools show that literary users do prefer calmer presentation, so the audience typing is plausible as a default even if wrong as a law.

Against: the vocational typology is a stereotype in both directions, and the principle's served-depth and Goodwill-projection clauses are unimplemented; a principle is not yet a finding.

Against: identical facts across modes is trivially achieved by one template with two stylesheets; the interesting claim, that presentation density changes comprehension or risk perception, is not stated and not tested.

Falsifier: a capability or fact present in one mode only, or a survey in which self-identified poets choose light at the same rate as engineers.

### P-05 — The human's only development work is writing Renown documents, and his only review work is using finished apps and tools

Sarthak's only review and testing work is looking at and using final apps and tools; his only development work is writing Renown documents in VS Code, with Darksight as a later writing surface; everything else is agent-side; and progress is measured as distance from that two-role flow.

Evidence: DECISIONS.rn line 156; progress/FORMAT.rn line 3; plans/PLAN_consumer-inversion_20260819.rn line 58 ("the demand queue IS his corpus").

For: programming has been called theory building since Naur, and intent-driven and behaviour-driven development both tried to make the human artefact a readable specification; making prose the only human development artefact, with drift classification pushing meaning changes back to the author, is the logical limit of that line.

For: the board's rule that the remaining lane is always phrased as distance from the flow turns an aspiration into a measurable acceptance lens.

Against: the snapshot records box fixes, ceremonies, rulings and rsync runs that are neither writing nor using; the count of non-Renown human interventions per week is the test, and it is not trending to zero yet.

Against: a human who only writes and only uses has surrendered review of how things are built; that is a theory of trust in agents, and the repository's own honesty labels say the agents are not yet contained.

Falsifier: the weekly count of human-authored non-Renown edits and non-use interventions failing to trend toward zero.

### P-06 — Product vision is the one input agents cannot generate

What a thing is for, who it serves and what it must never become is the one input agents cannot generate; everything downstream, demands, boundaries, fixtures, derives mechanically once the paragraph exists; and only the founder ranks his own portfolio.

Evidence: design-questions/o6-seed-visions.rn line 9 and o7-portfolio-disposition.rn line 9; the directive that a cheap model may propose seed visions as drafts for veto but never self-ratify (DECISIONS.rn line 154, reading c).

For: it is the division of labour the whole program rests on, and it matches the oldest finding in requirements engineering: the hard part is deciding what to build, not building it.

Against: the axiom is offered by an agent to a human, and the same program authorizes agents to propose visions; if a proposed paragraph is adopted unedited, the axiom is weakened by its own process.

Falsifier: a seed vision proposed by a model and adopted without edit.

### P-07 — Darksight: research begins in darkness, a writing surface should foreground what is unresolved, and a native-looking editor is not permission to fork semantics

Darksight is a corpus-first monochrome workbench whose front page says research begins in darkness and asks the user to cast light on a corpus's unresolved edges; until Fleet reports zero protected debt its documents open read-only in real hosts and it advertises itself as uncertified, because a native-looking editor is not permission to fork Renown semantics.

Evidence: products/darksight/web/index.html lines 46-54 and 129; products/darksight/README.md lines 7-15; the owner-supplied cave and light philosophy recorded in DESIGN_INFLUENCES.md line 12; the exactly-one-authority invariant in fleet/type-change-proposals/renown-workbench-boundary.rn line 127; plans/PLAN_consumer-inversion_20260819.rn line 58.

For: a research surface that foregrounds open edges rather than hiding them is the hypertext dream of Bush and Engelbart with an epistemic twist, and refusing to ship a writable editor that could diverge from the language's single authority is the right call for trust, even at the cost of usability now.

Against: a read-only editor is a viewer, and the product that is supposed to become the author's next writing surface is blocked on a ceremony that has not been signed.

Falsifier: a Darksight save that produces a document the canonical parser reads differently.

### P-08 — Shore: a local, contestable model of a person; people change; calibration is agreement with the resolver, never truth

Shore turns an explicitly granted corpus into a sealed set of evidence-backed claims about a person, asks the person or a trusted reader to resolve them, preserves every correction without rewriting the original reading, records whether evidence changed, interpretation changed, the proposition's meaning changed or the person may have changed, bets only in the interval from five to ninety-five percent, scores Brier as agreement with the resolver and never as truth, and may never say that it knows you.

Evidence: products/shore/README.md lines 3-9 and 54-69; the cause-naming review queue in src/calibration.ts lines 100-140 including the cause user-may-have-changed; public/app.js lines 400-408; the forbidden claims "Shore knows you", "This is your personality", "It got X% right" in fleet/type-change-proposals/shore-human-authoring-contract.rn lines 2384-2395; the first report modelled Sarthak himself (fleet/.local/snapshot.json, reportId mita-sarthak-2026-08-18).

For: user modelling has always risked becoming a profile that outlives the person; making the subject the resolver, making corrections append-only propositions, and naming "the person may have changed" as a first-class cause is a genuinely humane design, and calibration-as-agreement is the only honest reading of a Brier score on claims about a self.

For: the hard no-promotion law, nothing becomes policy, memory or action without another explicit act, is the correct boundary for a model of a human inside a system that governs agents.

Against: agreement with a self-resolver measures self-consistency, not insight; people are poor judges of their own traits, so a calibrated Shore could be calibrated to a flattering self-image.

Against: identity design is admittedly unresolved, reading identifiers collide and split and merge fail closed; a contestable model whose readings cannot be reliably re-identified is hard to contest.

Falsifier: subjects not returning after the first reading, or agreement rates indistinguishable from random anchoring.

### P-09 — Meaning is owed, not syntax: humans own definitions and machines never guess a tag's meaning

A phrase coins a rag immediately with its definition set to the literal word undefined; Renown never guesses a tag's meaning; hover is total over parsed rags and says plainly when a meaning is still owed; only a human writes a definition, and an agent may author a semantic commit only with the human as committer or co-author.

Evidence: products/renown-vscode/docs/user-guide.md lines 36-37 ("Renown never guesses a tag's meaning for you"); adr/0016-renown-definition-completeness.rn lines 27-31 and 68 ("Literal `undefined` honestly records a meaning still owed"); adr/0018-renown-informative-hover.rn lines 18-22; adr/0015-renown-vscode-v04.rn lines 62-63; the machine-checked claim VSC-AI-1 that the extension uses no AI.

For: the division of labour is the one the specification prescribes, decidable work to the parser and meaning to the author, and recording an owed meaning as a visible literal rather than an empty string is the kind of honesty that makes a vocabulary maintainable.

For: authorship as ownership of meaning rather than of keystrokes is a defensible theory of what writers actually want from machines.

Against: a writer who coins fifty rags in an afternoon now owes fifty definitions, and an editor that refuses to suggest any meaning leaves the debt to compound; the undefined literal is honest and unhelpful at once.

Falsifier: a code path that writes a definition without human authorship.

### P-10 — Informed use is a measurable property of writing

A receipt is written whenever a definition is served on completion-accept, so the editor can report the percentage of a document's tags that trace to a checked, current record; an install with receipts off has a null audit by construction, and that null is the honest reading, not a bug.

Evidence: products/renown-vscode/README.md lines 99-105 and 143-152; adr/0013-renown-vscode-local-usability.rn lines 170-177 and 226-232; the published informed-use rate 0.1875 in renown/docs/identity-audit.json.

For: turning a semantic claim about identity into a receipt-counted number with null-with-reason states is the same move that made code coverage a usable metric, and it is the mechanism that makes R-15 falsifiable.

Against: a served definition proves display, not comprehension, and a percentage invites Goodharting by accepting completions one did not read.

Falsifier: a high informed-use rate on a corpus whose informed uses disagree semantically.

### P-11 — Bshown: novelists want observation and partnership without co-authorship, and struggle can be measured from git history

A local Renown writing room for manuscript memory, inquiry and governed partnerships, in which no agent prose ever enters the manuscript, lexemes are adopted through a semantic-write transaction, and the writer's struggle is measured from git history.

Evidence: census record fleet/nativeization/nativeization-census.rnd.parts/renown-1-1-record-consumer--c496eed6.rn line 8; the frozen path list naming docs/writer-handbook/06-fiction-methods.md, adr/0005-struggle-measured-from-git-history.md and product-review/the-machine-that-mistakes-its-ledger-for-a-soul.md (fleet/.local/nativeization-freezes/bshown-92fb4b82b7443bb1.rn); snapshot excerpt "No agent prose entered the manuscript" (fleet/.local/snapshot.json).

For: writing-process research has measured struggle from keystroke logs for decades, and the demand for tools that watch without writing is real among novelists who reject generative assistance.

Against: only titles and excerpts exist here, and the product's own review essay title, the machine that mistakes its ledger for a soul, names the risk: a writing room that measures struggle may mistake the measurement for the writer.

Falsifier: writers who adopt the room but disable observation.

### P-12 — Written: people want to cryptographically lock AI agents out of their files

Writers, marketers, vibe coders, product managers and programmers want one explorer over every version-controlled text file on the machine, with desks, fast search and one-gesture locking that cryptographically hashes files or desks so AI agents can be locked out of them.

Evidence: soverain-build-spec.rn lines 12-14; specs/normative/products-1.0.md and the hash-lock manifest in specs/contracts/m8-interfaces.rn lines 38-45; the product is unbuilt (fleet/README.md lines 104-105).

For: fear of silent mutation by agents is now a first-class user need, and a hash-lock that a broker must honour is a more honest answer than a prompt instruction; immutability as a user gesture has precedent in immutable flags and signed tags.

Against: a hash proves a file changed, not that an agent was kept out; without native enforcement a lock is a tripwire, and the product does not exist.

Falsifier: a locked desk modified by a governed agent without the lock tripping.

### P-13 — Rough Harbors: starring is the only legitimate memory signal, and ambient capture is involuntary memory

When a person stars a message, it is processed into an atomized understanding of what they valued; a correspondence tool must not infer memories from activity, because tracking all the ideas individuals express would turn ordinary communication into involuntary memory.

Evidence: soverain-build-spec.rn line 27; specs/normative/products-1.0.md lines 28-31; the README excerpt in fleet/.local/snapshot.json ("This contradicts the Memore type system and would turn ordinary communication into involuntary memory").

For: consent-gated memory is the only defensible posture for a communication tool in an era of ambient capture, and the star is the smallest explicit act of valuation a person makes.

Against: what people star is a poor proxy for what they value, and the product is specification only.

Falsifier: starred items failing to predict later retrieval or reuse better than unstarred ones.

### P-14 — Ready, Set, Guru: per-source rights to quote, summarize or analyse are enforced structurally, and attribution is mandatory

Feeds become desks; for each source the reader defines what may be quoted verbatim, summarized or used in analysis; a summarize-only feed denies a verbatim quote with an audit line; attribution is mandatory; and the separation is enforced by projection, not by a rights string.

Evidence: soverain-build-spec.rn line 29; specs/normative/products-1.0.md lines 32-35; dev_plan.rn lines 278-280.

For: text-and-data-mining reservations and licence metadata exist but nothing enforces them at the point of use; a reader whose tools structurally cannot over-quote a source is a new kind of honouring of terms.

Against: enforcing a rights regime on the reader's own machine protects publishers from the reader, which few readers will install; the product is unbuilt.

Falsifier: a summarize-only source quoted verbatim without a denial in the audit.

### P-15 — Press: users can be simulated as shareable spectacles and made to debate under true knowledge boundaries

From an idea for a software project, Press uses memory to identify state-of-the-art tooling, identifies what can be done deterministically, writes a plan as sprints, creates spectacles that represent different users so arbitrary users can be simulated and shared on a repository of spectacles, and simulates debate among them using Harkness to create true knowledge boundaries.

Evidence: soverain-build-spec.rn line 30; specs/normative/products-1.0.md lines 36-39; census record renown-1-1-record-consumer--c168016d.rn line 8.

For: generative-agent simulations have shown believable persona behaviour, and the differentiator here, knowledge boundaries enforced by scopes rather than by prompts, addresses the known failure of simulated users who know what they should not.

Against: simulated users are not users; validating a product against personas a model invented is the survivorship trap that user research exists to avoid.

Falsifier: persona-debate outcomes failing to predict real-user outcomes in any measured case.

### P-16 — Salt Anglers: freezing a claim before its evidence reduces hindsight rewriting

Users can distinguish the original claim, later evidence, calibration and final resolution only if the claim is frozen before evidence arrives; the product offers ask, author, cure, a falsifiability gate, dated-event resolution and private calibration.

Evidence: fleet/src/catalog.ts lines 411-419 (user hypothesis); census record renown-1-1-record-consumer--851d4a32.rn line 8; candidate record 3aa65695.rn line 6.

For: hindsight bias is among the most replicated effects in judgment research, and preregistration is the accepted remedy; a personal forecasting tool with a falsifiability gate brings that remedy to individuals.

Against: frozen claims reduce rewriting only for people who already want to be honest; the tool selects its users.

Falsifier: frozen and unfrozen cohorts showing no difference in resolution honesty.

### P-17 — Athena, Breel and ShellVibes: text-blind math over claim graphs, evidence-bound advice without source authority, and reversible shell actions under two consents

Athena turns documents into exact anchors and a content-addressed claim graph with quarantined judgment and text-blind scoring; Breel gives evidence-bound advice without letting sources become authority; ShellVibes generates a program from intent, reviews its capabilities, previews it confined, asks for a second consent, applies, and can undo.

Evidence: census records renown-1-1-record-consumer--51c0c377.rn, a07c56da.rn and 2555d04e.rn line 8 each; soverain-build-spec.rn line 28; fleet/migration-packets/athena.rn line 16 ("No meaningful Soverain outcome has been demonstrated"); candidate records 068988f6.rn and 0971089d.rn.

For: scoring that cannot see prose is a real anti-leakage stance for claim graphs; a second consent after a confined preview is the right shape for irreversible shell actions; and advice that may not inherit its source's authority is the position rule again.

Against: all three exist in other repositories as seeds; the only Soverain-specific evidence here is that Athena shows no demonstrated outcome.

Falsifier: for ShellVibes, an applied action that cannot be undone; for Athena, a score that changes when prose changes and anchors do not.

### P-18 — Harken, Reknown, Mesmer, Print and the dictation studio: the stack's own first products

Harken spawns any process and all its descendants under a scope; Reknown stores notes as directories of sequences so individual sequences carry permissions exposed to agents through an API; Mesmer converts an instruction into a tree of spectacles with rags as the interface; Print registers scripts as sprints whose runs are logged so later agents can improve the spine; and a dictation studio turns speech into argument units without losing the original words or confusing model tags with personal judgment.

Evidence: soverain-build-spec.rn lines 6-24; specs/normative/products-1.0.md lines 7-22 ("uninstall any product and every core workflow of each other product must still pass"); fleet/src/catalog.ts lines 366-374 and fleet/reports/greenfield-opportunities.rn lines 29-37; none of the five exists under products.

For: the dogfooding rule that each product must be independently uninstallable is the Unix small-tools discipline applied to a stack, and a dictation studio whose thesis is provenance of spoken argument rather than throughput is the sober sibling of P-01.

Against: the CLI-first product plan was superseded in practice by a Tauri workbench and a web app, and the sequence-level permissions of Reknown run straight into the laminar leak of K-08.

Falsifier: uninstalling one product breaking a core workflow of another.

### P-19 — A stack is only knowable through products that consume it

It is hard to build a software stack and know if it is actually useful; it would be easier if there were obvious products to consume the stack, to dogfood it with; and a stack change is justified only by a removal-sensitive consumer outcome, where no identified benefit is a valid answer.

Evidence: soverain-build-spec.rn line 3; specs/normative/products-1.0.md lines 7-11; fleet/README.md lines 107-110; the portfolio-driven stack evolution recommendation in genAI-tradeoffs/analyses/portfolio-driven-stack-evolution.rn line 1.

For: requiring an executable acceptance command that fails when the integration is removed is the mutation-testing idea applied to architecture, and it is the only defence against a platform that grows by self-reference.

Against: a stack whose consumers are all authored by the same principal and agents is dogfooding in a closed loop; the signal it yields is about the author, not the market.

Falsifier: a stack change merged with no removal-sensitive consumer outcome.

### P-20 — What the portfolio asserts about human beings

Taken together the products assert that authorship is ownership of meaning rather than of syntax; that people change and any model of a person must be a contestable hearing, never a profile; that human attention is the scarcest resource and the system's job is to shrink the human to ratifying exact bytes, using finished tools and writing prose; that presentation must never change truth or authority; that taste differs by vocation while facts do not; that people rewrite their histories in hindsight so systems must freeze; that numbers are not truth and epistemic humility belongs in syntax; that privacy is local by default and biometric data is the user's to keep; that creativity is contextualization rather than generation; and that revealed preference outranks stated preference, including the developer's own.

Evidence: the synthesis across P-04 through P-16 and principles/b-and-w-thinking.rn, products/shore/README.md, products/renown-vscode/docs/user-guide.md, products/renown-vscode/src/multimodal-archive.ts line 283 ("Protect this biometric data. Nothing was uploaded by Renown"), README.md line 3 and line 396 ("countable degrees of contextualization"), and the O1 and O8 records; the silence about disability anywhere near the sign-language mode.

For: the ten assertions are mutually consistent and each is carried by a mechanism rather than a slogan: append-only corrections, sealed readings, undefined literals, receipts, dual modes, local archives, freeze gates; a portfolio this coherent about people is rare.

For: the picture of the creative person as one who annotates, freezes, revisits and re-reads rather than one who produces more text faster is a defensible and under-served theory of what tools for thought are for.

Against: it is a theory of one person generalized: the first Shore report modelled the author, the only principle was authored by him, and the target flow is his; nothing in the repository tests any of the ten assertions on anyone else.

Against: a sign-language input mode with no stated user and no accessibility framing is a telling gap in a portfolio that claims to know what people need.

Falsifier: a second user whose revealed behaviour contradicts a majority of the ten.

## Part V — Method: how software built by agents earns trust

The repository was written almost entirely by models under one human, and its methodology is itself a body of claims about how such work can be trusted. Part V records twelve: the rules that make validity mechanical, the separation of identities that makes review independent, the attribution and receipt disciplines that make claims re-derivable, and the epistemic rules the program states about itself.

### M-01 — Validity is an exit code, never an opinion, and the subagent drives tools it cannot rewrite

Enforcement is delegated to executable artefacts with stable diagnostic codes; the agent's loop is check, read structured errors, repair, re-run; and in the build harness the subagent cannot read the harness, cannot edit or write test files, and cannot commit once a third failed attempt has written a lockout sentinel.

Evidence: specs/normative/renown-spec-1.0.md lines 1306-1327; subagent/hooks/check-test-integrity.ts lines 6-8 ("otherwise 'make the tests pass' is trivially satisfiable by rewriting the tests"); templates/executor.settings.json denying edits to test files and reads of the harness; subagent/hooks/pre-commit lines 19-29 (the lockout "cannot be bypassed by the subagent"); DEVELOPMENT_PLAN.rn lines 250-251 (more than twenty percent locked tasks halts a milestone).

For: hidden-test judging is how programming contests and benchmark suites have always prevented the trivial solution, and a circuit breaker that converts a third failure into a triage signal about the specification rather than into a fourth attempt is the right reading of repeated failure.

For: treating the worktree's report file as forgeable and the database as authoritative is a correct threat model for an executor that could fabricate its own completion.

Against: a test-count threshold is a crude gate, and the program has recorded the holes: an under-count admitted a partially failing suite, shared suites can be satisfied by unrelated tests, and the kill race and completion-state lie each ate their own first fix.

Against: a worktree is not a sandbox and the delegation envelope is labelled advisory; the executor is kept honest by hooks it could, in principle, not trigger.

Falsifier: an executor commit that passes the gate with modified test content.

### M-02 — Red suite first: the tests are the specification, authored by the strongest model and frozen before dispatch

Every dispatched subtask carries its test content, byte-immutable and pre-committed on main, authored by the design model because test authorship is design; the executor sees the red suite and nothing of the harness; and the number of passing tests is verified mechanically against the declared count.

Evidence: adr/0002-test-content-in-subtask.rn lines 5-14; DECISIONS.rn line 24 ("test authorship is design"); DEVELOPMENT_PLAN.rn lines 248-270; subagent/hooks/run-scoped-tests.ts lines 176-181.

For: red-green is the oldest discipline in test-driven development, and moving authorship of the red suite to the strongest available judgment while the cheaper model implements is a division that the recorded defect catches support.

Against: a suite written before the implementation encodes the author's misconceptions as law; the inverted-assertion sweeps exist precisely because earlier suites asserted behaviour later contracts reversed.

Falsifier: a milestone whose red suites required more amendments than the implementation they governed.

### M-03 — Mutation testing belongs at every gate that freezes an artefact, and every pin owes the edit that falsifies it

Mutation testing found five real gaps that reading, reviewing and a green suite all missed, including one checker with literally zero coverage; it should be standard at any gate that freezes an artefact; every contract pin names the single edit that would falsify it; and the un-enforcement mutant of a sandbox claim is wired permanently into its suite as a third arm beside the positive control and the escape.

Evidence: DECISIONS.rn line 102; DEVELOPMENT_PLAN.rn lines 309-312; the mutation-testability register in specs/contracts/m7-interfaces.rn lines 591-603; the three-arm law in plans/phase0-wall-contract.rn lines 161-177; exact-set pins never weakened to "at least" (checkpoints/m2-demo.sh lines 44-47, DECISIONS.rn line 96).

For: mutation analysis is the only test-adequacy criterion with a theory behind it, and requiring every pin to name its falsifier is Popper applied to contracts; positive and negative controls are how laboratory science avoids vacuous assays, and the three-arm law imports that discipline wholesale.

For: the empirical claim is recorded with its evidence: five gaps, all green for reasons unrelated to what they claimed.

Against: mutation testing as practised here is a gate ritual, not tooling; no mutation framework runs in continuous integration, so the discipline depends on someone remembering.

Against: exact-set pins that are never weakened make every corpus change a sweep, which the thirteenth amendment shows is a real maintenance tax.

Falsifier: a frozen artefact whose suite a single-edit mutant passes.

### M-04 — Independence of context, not model tier, is what a second reviewer buys

A fresh-context reviewer with no session memory, preferably a different model, catches defects a same-context reviewer of any tier misses; the program's value from role separation is about independence of authorship, not model tier alone; and the producer of a claim must never sign it off.

Evidence: DECISIONS.rn lines 24, 78, 80 and 100 (an author-pass by a lower-tier model found four real defects in a top-tier contract; a fresh gate independently re-derived the published numerator; "The orchestrator did not self-certify at any point"); renown/HANDOFF.rn lines 65-66 ("It should not be signed off by the thing that produced it"); the model-policy revisions recorded four times.

For: fresh-eyes review, double-blind refereeing and the generator-verifier asymmetry all predict it, and the repository's own data points, small as they are, agree: independence caught what context could not.

Against: the classic result on independent implementations is that their failures correlate, and models trained on overlapping corpora are less independent than human teams; the thesis is plausible and unmeasured at any scale.

Falsifier: equal defect-catch rates for same-model-with-context and different-model-fresh-context reviewers on identical frozen candidates.

### M-05 — Cheap implementation under strong gates yields data about the system itself

"stop waiting on me to start the codex 5.6 sol max build out of all the other apps -- 5.6 sol max is cheap and I want to get data on how the system is working now immediately."

Evidence: DECISIONS.rn line 154; the bounded build host's first two live defects, an auth-cache traversal and an unattributed temporary-directory reverter, recorded at line 158 and progress/records.rn lines 113-121 and 233-241.

For: the fastest way to learn whether a gating architecture works is to push cheap, plentiful work through it; the first submission was blocked by the host's own fail-closed audit, which is the design producing its first operational datum exactly as intended.

Against: the experiment has not run; wave one is staged and blocked on a defect no timer or unit explains, and the containment posture for the cheap executor is the interim one, not the wall.

Falsifier: defect and rework rates of cheap-model output under the gates that are no better than ungated output.

### M-06 — A hardware signature proves key control, not authorship; attribution must be a ledger that can be re-derived

Git records no model, so an attribution ledger per artefact, with role trailers and re-derivation commands, is the only durable record of who or what authored a wave; a hardware signature cannot prove who conceived or wrote a diff; and therefore authority must be architectural, through identity separation, write denial and fail-closed promotion, never inferred from a signature.

Evidence: renown/R4-ATTRIBUTION.rn lines 7-21 and 41-54 (a staging hash that did not re-derive was corrected in the ledger); genAI-tradeoffs/analyses/human-only-canonical-type-authority.rn lines 1, 46 and 94; commit trailers AI-Authored and Human-Approved in fleet/src/protected-change.ts lines 583-608.

For: non-repudiation has always been about keys rather than minds, and in a repository where most bytes are model-authored, model identity becomes a provenance field that determines review burden; recording it so a gate can re-derive rather than trust is the right response.

Against: a ledger written by the agents whose work it attributes is self-report, and the one recorded correction shows it can be wrong; the discipline is honest about this and does not remove it.

Falsifier: an attribution entry contradicted by a re-derivation that the ledger does not then correct.

### M-07 — A fresh session plus git is the agent's memory, and context loss is a correctness feature

State is derived from files on the main branch, never from memory; a fresh session plus the state-derivation procedure is the context clear, and nothing survives except what is in git, which is the point; the loop is idempotent by file presence and can never rewrite its own contract.

Evidence: plans/hetzner-sol-autonomous-loop.rn lines 45-71 and 161-163 (design only, nothing executed); plans/self-improving-on-linux.rn lines 28-31 and 127-136; SETUP_GUIDE.rn lines 35-37 on the per-host task database.

For: event sourcing and idempotent handshakes make crash recovery a matter of replay, and forgetting everything not committed is the strongest defence against an agent whose private context drifts from the record.

Against: the task database is per host and not in git, so essential state already lives outside the memory the thesis names; and the GitHub-bus loop was superseded before it ran.

Falsifier: a loop that loses essential non-git state on restart.

### M-08 — The agent building Soverain should be contained by Soverain

A Linux host where the agent building the stack is sandboxed by the stack, reads its own program through it, and is stopped from corrupting its own contract by it improves the stack fastest exactly where it is used hardest, on itself; the enforcement machinery must live outside the executor's scope, and nothing is ever auto-promoted.

Evidence: plans/self-improving-on-linux.rn lines 14-16, 52-54, 99-104 and 164-168; advisory today; the wall is Phase 0 and unbuilt; the governance tier that no receipt route may modify (fleet/src/protected-change.ts lines 461-462).

For: self-hosting is how compilers became trustworthy, and Thompson's lesson that trust must be anchored outside the thing being checked is honoured by keeping the governors out of the executor's scope.

Against: the builder of the wall cannot be contained by it, as the plan admits, and a proof-gated self-modifying system is the Gödel-machine idea whose practical instances do not exist.

Falsifier: advisory and native parity failing under the escape battery, or an in-loop agent landing bytes in the governance tier.

### M-09 — Never invent an attribution, a provenance source, a revealed preference, or a claim about an agent's internal desires

Missing evidence is incomplete and is never repaired by fabrication; derived values are flagged rather than guessed; claims by another agent are claims until re-derived; telemetry that is unavailable says so; and deviations are recorded as substitutions, never as completions.

Evidence: principles/AGENTS.md lines 11-12; DECISIONS.rn lines 82, 100 and 104; plans/PLAN_consumer-inversion_20260819.rn line 17 ("The 1,610-test green is Codex's claim, not re-run here"); .codex/skills/find-tradeoffs/SKILL.md lines 18 and 129.

For: it is the norm of testimony that makes the whole record usable: a provenance field is only evidence if fabricating it is forbidden and detectable, and the program applies the rule to itself, correcting its own attribution ledger when a hash failed to re-derive.

Against: the rule is enforced by policy text and review, not by mechanism; an invented provenance source that is plausible survives until someone re-derives it.

Falsifier: a recorded attribution with no re-derivation path.

### M-10 — Formal vocabulary ahead of operational evidence is the characteristic failure of AI-authored design corpora, and acceptance gates are the antidote

Design corpora written by models accumulate named guarantees, invariants and sorts faster than they accumulate running code, which is the second-system effect at the speed of generation; the remedy is gates that freeze only what has been demonstrated from a clean clone.

Evidence: design_questions/codex-analysis/renown-for-code/soverain-novelty-analysis.rn lines 578-580 (anti-patterns A40 and A42); the coverage audit's "Everything from M5 outward is spec + plan, not code" (soverain-primitives-coverage.rn lines 134-136); fresh-clone gate demos in checkpoints/*.sh and DECISIONS.rn line 104.

For: Brooks named the second-system effect and Parnas warned against specification without implementation; a program that has already retracted its own headline isomorphism, its functional-language claim and its vector-space claim is evidence that the failure mode is real and that gates catch it.

Against: the same corpus shows the opposite too: fifteen packages and over a thousand tests landed in three weeks of agent time, so vocabulary did not outrun code everywhere; the claim needs a measure.

Falsifier: gate-driven programs closing with no fewer unearned claims than specification-driven ones.

### M-11 — Model size is not evidence; benchmark results are

A held-out evaluation derived from the conformance corpus, measuring syntax accuracy, semantic paraphrase, query generation, valid-but-wrong rate and preservation of atom opacity and scale distinctions, is the only admissible evidence that a model understands the language; the model's size is not.

Evidence: specs/normative/renown-spec-1.0.md lines 1339-1347; renown/renown-probabilistic-proposal.rn lines 657-681; the evaluation has never been run.

For: it is the empirical norm of the field stated as a rule, and it inoculates the specification against the README's own unmeasured claim that agents use rags well.

Against: scaling laws make size a strong prior, and a rule that refuses priors is a rule that will be quietly ignored when the benchmark is expensive; the benchmark's non-existence is the point against.

Falsifier: size predicting language comprehension better than the held-out benchmark, once the benchmark exists.

### M-12 — A deterministic tradeoff store with credentialed-human sourcing as a linted anti-hallucination rule

Every recorded tradeoff must cite named, credentialed human authors covering software engineering, statistics, logic, probability, type theory, programming-language theory, design theory and practical design; anonymous pages and unattributed model output are rejected by lint; a yes never authorizes execution; and follow-ups are answered by a fresh subagent, "the enforceable equivalent of clearing chat context".

Evidence: genAI-tradeoffs/README.md lines 3 and 16; .codex/skills/find-tradeoffs/SKILL.md lines 68-92, 138-139 and 152-153; thirty-five rows in genAI-tradeoffs/tradeoffs.csv of which twenty-one await feedback; every row carries all eleven kinds of tradeoff.

For: architecture decision records and quality-attribute workshops never required evidence grading; an eight-discipline sourcing rule enforced by a linter is a concrete defence against the characteristic failure of model-written analysis, invented authority.

Against: the kind field is non-discriminative in practice since every row carries every kind, most rows lack feedback, and the human's recorded impatience, "where is the finished product", suggests the store optimizes for defensibility over delivery.

Falsifier: a store row citing a fabricated author that lint accepted.

## Part VI — Derived claims: what these models would commit to across the disciplines

A model is more than the sentences its authors wrote down. Part VI derives thirty-nine further claims that the repository's models would plausibly have to accept, organized by discipline from mathematics and logic through the natural and social sciences to the humanities. None is asserted anywhere in the repository in these words; each is marked derived, names the model it follows from, and is argued for and against like the rest.

### D-01 — Renown-realizable formal contexts have distributive concept lattices

Because every attribute extent of a Renown corpus is an up-set of a containment forest, and the up-sets of a forest form a distributive lattice under union and intersection, the concept lattices realizable by Renown corpora are a proper and characterizable subclass of all concept lattices; the characterization is open.

Derivation: R-01 and R-28; renown-mathematical-review.rn lines 96-100 and theorem item T8 at line 268.

For: Birkhoff's representation theorem identifies finite distributive lattices with down-set lattices of finite posets, and attribute extents that are up-sets of a forest are a special case with strong structure, so a characterization in terms of forbidden sublattices or forest dimension is plausible and would be a clean small theorem.

Against: conjunctive extents across several tags need not be up-sets of one forest in any useful sense once modifiers and cross-document registries enter; the subclass may be too thin to carry the query language the project wants.

Falsifier: a characterization theorem, or a proof that the realizable class is all finite contexts.

### D-02 — The full query language is a decidable first-order fragment over forests and the ordered reals

Written, scope and inspection queries with exact, overlap and dimension selectors, closed under conjunction, disjunction and difference, are expressible in first-order logic over a finite forest with unary predicates plus the dense linear order on the rationals with constants; the combined theory is decidable, so any extension that stays within it keeps query answering decidable, and any extension that adds arithmetic on modifiers risks leaving it.

Derivation: R-05 and R-28; the algebra in packages/renown-algebra; the o-minimality observation of the mathematical review.

For: first-order logic over finite structures is decidable by evaluation, dense linear order admits quantifier elimination, and the two sorts interact only through modifier predicates on occurrences, so a Feferman-Vaught style argument gives decidability of the combination.

Against: the specification deliberately refuses to give the algebra a denotational semantics before measuring demand, and a fragment with no fixed semantics cannot be classified; the claim is about what the design would be if it were finished.

Falsifier: a query in the shipped algebra with no first-order translation over those two structures.

### D-03 — Scalar filtration makes annotation density a topological object

Filtering a document's sequences by a declared scalar dimension, all spans with confidence at least r, yields a filtration of the containment forest by a real parameter; persistence over that filtration summarizes how annotated structure appears and merges as the threshold moves, which turns annotation density into a computable topological invariant of a corpus.

Derivation: section 2.6 of the mathematical review (grading and filtration replacing "ordinal set"); R-11.

For: persistent homology is exactly the toolkit for real-parameter filtrations of nested structures, and forests filtered by a sublevel set give zero-dimensional persistence, merge trees, that are cheap to compute and easy to read.

Against: zero-dimensional persistence of a forest is a merge tree, which is a summary statistic, not a discovery; the mathematical review itself offers it as a one-sentence outlook and no more.

Falsifier: a corpus whose merge tree under a confidence filtration carries no information beyond a histogram of scalars.

### D-04 — Annotation structure is exactly one pushdown of meaning

The delimiter skeleton of a Renown document is a Dyck language, the annotation layer is deterministic context-free, and so the meaning structure Renown can express is exactly what one stack can hold; every overlapping or cross-serial annotation pattern, whatever its linguistic reality, is outside the language by a pumping argument.

Derivation: section 4.4 of the mathematical review; guarantee G9.

For: Chomsky-Schützenberger gives the classification, and it explains two facts at once: why a single pass with located errors exists and why stray closes are caught online while unclosed opens wait for the end of the stream.

Against: natural language itself is not context-free, as cross-serial dependencies in Swiss German show, so a meaning layer confined to one stack will be unable to annotate some real dependencies faithfully.

Falsifier: an accepted document whose delimiter skeleton is not a Dyck word.

### D-05 — Provenance recovery by Möbius inversion fails the moment a sequence has two parents

Möbius inversion recovers written tags from full multisets with a three-valued Möbius function only because every interval in a forest is a chain; in a directed acyclic graph with shared children, as transclusion or multi-parent documents would create, the Möbius function becomes a general incidence-algebra object and provenance is no longer a local subtraction.

Derivation: R-03; the .rnd projection that pins one sequence blob into many documents (adr/0019-git-pinned-rnd-projections.rn).

For: the theorem's hypothesis is laminarity, and the .rnd document format already lets one sequence appear under several document roots; the moment inheritance is allowed to cross those roots, the cheap inversion is gone, which is a concrete reason for invariant I14's cross-document isolation.

Against: inheritance is defined within one document only, so the failure is hypothetical unless the design changes; a claim about what would break is not a claim about the system.

Falsifier: a multi-parent extension under which local subtraction still recovers written tags.

### D-06 — Inline laminar annotation solves standoff drift by construction

Standoff annotation keeps character offsets in an external index that desynchronizes under edits; inline annotation that is laminar by construction makes the annotation move with the text and makes every edit's effect on structure local and decidable, which is the same advantage operational transforms and conflict-free replicated data types buy for concurrent editing.

Derivation: renown/renown-spec-0.7.rn lines 794-819 (laminarity as "a trade, not a win"; inline answers standoff drift); R-01.

For: the annotation-drift problem is the recurring pain of every standoff corpus, and an inline format that cannot partially overlap needs no offset repair at all.

Against: inline annotation cannot annotate text one does not own, and cross-block spans are refactor-fragile under code motion, which is why lint RNL01 exists; the trade is real on both sides.

Falsifier: an edit inside a sequence that invalidates an annotation elsewhere in the same document.

### D-07 — Equivalences hash and tolerances need geometry

Renown's pricing of exact and overlap selection is an instance of a general law: a matching relation can be answered by a hash index if and only if it is an equivalence with computable canonical forms, and any symmetric non-transitive relation requires a geometric or postings index; the law bounds every future selector before it is designed.

Derivation: R-04; Proposition 4 of the mathematical review.

For: the direction from equivalence to hashing is the definition of a canonical form, and the converse, that hashing induces an equivalence, is immediate; the law is simple and it correctly predicted the index shapes the implementation needed.

Against: locality-sensitive hashing answers approximate, non-transitive similarity with hash tables, so "needs geometry" is too strong; the honest law is about exactness.

Falsifier: an exact hash index that answers a non-transitive matching relation without false positives.

### D-08 — When annotations inherit upward, authorization must precede every projection

Because a tag on a child reaches every ancestor, any view computed over a parent, a count, a title, a preview, an embedding, a log line or an error message, can reveal a denied child; therefore in any system that authorizes sub-document regions over an inheriting annotation tree, authorization must run before every projection and v1 authority can attach only to disjoint governed regions.

Derivation: specs/normative/authority-model-1.0.md lines 68-78; genAI-tradeoffs/analyses/reknown-sequence-scoped-document-authority.rn lines 125-133; K-08.

For: it is the inference-channel problem of multilevel security restated for annotation trees, and it is a small genuine finding about this design space: upward inheritance and nested permissions are incompatible by construction.

Against: polyinstantiation and view-level filtering have handled exactly this in databases for decades; the finding is a rediscovery in a new notation.

Falsifier: a projection over an inheriting tree that provably leaks nothing about denied descendants without pre-authorization.

### D-09 — A rag is side information, and the summation thesis is a compression claim

The only operational content of "semantic content is a summation over rags" is information-theoretic: rags are side information that should shorten the description length of a downstream task for a reader that has them, so an annotated corpus should compress better, or yield lower conditional entropy on a target, than the same prose without its rags; if it does not, the rags carried no information the reader lacked.

Derivation: R-18, R-19 and R-21 read through minimum description length.

For: it converts three unfalsifiable sentences into one measurable quantity, bits saved per annotated token, and minimum description length is the standard bridge between structure and meaning in learning theory.

Against: compression measures redundancy relative to a model, not meaning; a rag that a human finds essential may save no bits for a machine that already predicts it, and vice versa, so the measure is only as good as the reader chosen.

Falsifier: an annotated corpus whose rags save no bits for any downstream reader.

### D-10 — A registry of scale-typed dimensions is a type system for measurement, and a corpus with declared dimensions is a measurement instrument

Declaring a dimension's scale, domain, encoding and pool is declaring which transformations leave its meaning invariant, which is what a unit system does for physical quantities; a corpus whose confidence and evidence dimensions are declared can therefore be calibrated like an instrument, with Brier scores, log loss and reliability bins measuring whether the people and models writing the numbers mean what the scale says.

Derivation: R-11, R-12 and the implemented calibration tools in packages/renown-calibrate.

For: representational measurement theory treats a scale as a homomorphism into the reals unique up to a transformation group, and a calibration run over proposition atoms is the empirical test of whether the writers' numbers respect that group; the pieces exist and compose.

Against: calibration needs resolved outcomes, and most rags in a design corpus never resolve; the instrument can be calibrated only where the world answers.

Falsifier: declared dimensions whose calibration is no better than undeclared numbers on the same propositions.

### D-11 — Laminarity is a constituency hypothesis about annotation

By forbidding partial overlap Renown asserts that the structure worth annotating in a text is tree-shaped, the same hypothesis phrase-structure grammar makes about syntax; discontinuous constituents, verse against sentence, and speech against page are then not annotatable as one structure, and the language takes a side in a linguistic dispute without saying so.

Derivation: R-01 and the overlap literature cited by the mathematical review.

For: the tree hypothesis has been productive for a century and most annotation in practice is tree-shaped; naming the assumption is better than hiding it, and Renown's named guarantees are what the assumption buys.

Against: dependency grammars, discontinuous constituency in German and Sanskrit, and the overlap problem in literary markup all show tree-shaped structure is an idealization that real texts violate routinely.

Falsifier: a corpus in which most annotations of interest cannot be expressed without partial overlap.

### D-12 — Compounds are atoms and case is form: Renown's lexicon is a lexicographer's, not a morphologist's

Renown treats a hyphenated or underscored compound as one lemma with no internal morphology, treats case variants as distinct forms grouped under one family without deciding sense, and leaves sense to explicit resolution; that is the lexicographer's model of a word, form under lemma under sense, and it rejects the morphologist's claim that meaning is built from pieces.

Derivation: R-10 and R-14.

For: dictionaries have organized language by form, lemma and sense for centuries because it works for retrieval, and Sanskrit compounding shows that lexicalized compounds behave as units for speakers even when their parts are visible.

Against: productive morphology is real; a registry that cannot see that `buyers_regret` and `buyer-regret` share a stem will fragment vocabularies exactly where speakers do not, and the specification lists that as a cost.

Falsifier: a corpus in which atom fragmentation by morphology exceeds what registry lint recovers.

### D-13 — Rag co-occurrence defines an embedding of rags without any text model

Because every sequence's full multiset is a bag of atoms, the corpus is a term-document matrix of rags over sequences; its factorization gives each rag a vector from the company it keeps, a distributional embedding computed from annotation alone, which can be compared against any caller's text embedding to measure whether the author's vocabulary and the model's agree.

Derivation: R-13 and G16; the distributional hypothesis.

For: "you shall know a word by the company it keeps" applies to any co-occurrence structure, and latent semantic analysis needs nothing but a count matrix; the free bag is exactly such a matrix, and the comparison with text embeddings is a cheap diagnostic of vocabulary drift.

Against: a single author's corpus is small and sparse, and co-occurrence inside nested spans is dominated by the nesting the author chose, so the embedding may recover the document outline rather than meaning.

Falsifier: rag embeddings from co-occurrence that fail to correlate with human judgments of rag relatedness on the author's own vocabulary.

### D-14 — Tacit knowledge can be partially externalized by annotating spans rather than rewriting them

What an expert knows and cannot say is often what they would mark if handed a pen: which clause is the punchline, how sure they are, what a word meant to them that day; a span-scoped annotation layer that never touches the prose is therefore a channel for tacit knowledge that rewriting destroys, because rewriting forces the expert to say what they can only show.

Derivation: R-21 and R-24; the opt-in, inline, span-scoped commitments of the specification.

For: Polanyi's thesis that we know more than we can tell is consistent with people being able to point at what matters without explaining why; pointing is what a rag does, and the registry's gradual declarations let the explanation arrive later.

Against: a rag is a word, and choosing the word is already telling; the truly tacit remains unannotated, and annotation studies show inter-annotator agreement collapses exactly on the judgments that matter most.

Falsifier: expert annotations that carry no more transferable signal than their rewrites on a downstream task.

### D-15 — Voice for prose and hands for structure is the division of labour multiple-resource theory prescribes

Wickens' model predicts that two concurrent tasks interfere least when they use different input modalities, processing codes and response channels; dictating prose is an auditory-verbal-vocal task and selecting a rag by sign is a visual-spatial-manual one, so the multimodal authoring design sits near the theoretical minimum of dual-task interference, which is the mechanism behind P-01.

Derivation: P-01 and the implemented channel separation.

For: the theory is well supported for exactly these channel pairings, and the snap, a non-linguistic manual gesture, is the lowest-interference possible bracket.

Against: sign selection from a vocabulary of rags is a lexical retrieval task and so competes for the verbal code with prose composition despite the manual channel; the model predicts reduced, not zero, interference, and prose quality may pay.

Falsifier: dual-task decrement on prose fluency when signing rags that equals the decrement from typing them.

### D-16 — Freezing before evidence is a commitment device against hindsight bias

Sealed readings, frozen claims, deterministic save commits, and definitions that cannot be edited without minting a version all assume that people rewrite their pasts once they know outcomes; the products therefore act as commitment devices, removing the option to revise, which is the documented remedy for hindsight bias and the logic of preregistration.

Derivation: P-08, P-16, R-29.

For: the knew-it-all-along effect is one of the most replicated findings in judgment research, and commitment devices work precisely by taking the revision option away.

Against: commitment devices are chosen by people who already anticipate their own bias, so the products select for the users who need them least.

Falsifier: users of sealed readings revising their self-assessments as often as users of editable ones.

### D-17 — Truncating the rag expansion at finite depth is a renormalization claim that nobody has checked

If semantic content is a series over nested spans and rags on rags, then any practical reader truncates it at some depth, and the remark about cancelling infinitesimals asserts that higher-order terms can be dropped; that is true only if contributions decay with depth, which is an empirical property of corpora, not of the language, and the specification's own warning that editor tooling earns its keep at depth three suggests the opposite.

Derivation: R-18; the dense-tree cost noted in specs/normative/renown-spec-1.0.md lines 1157-1159.

For: perturbative series are useful exactly when a small parameter controls higher orders, and in many corpora deeper qualification is rarer and more specific, so decay with depth is plausible and measurable by counting occurrences per meta-tree depth.

Against: the series may be asymptotic or divergent: a meta-rag such as `confidence[0.1]` at depth two can invert the meaning of everything above it, so small terms are not small in effect, and the analogy borrows the authority of physics without its conditions.

Falsifier: a corpus in which the distribution of inverting qualifiers by depth is flat.

### D-18 — Goodwill decay is first-order kinetics, and tuning its constant on a one-person signal is estimation on a non-stationary process

Halving goodwill each tide is exponential decay with a half-life of one tide, the same law as radioactive decay; fitting the decay constant to the next tide's revealed preferences is maximum-likelihood estimation of a rate from a single short, autocorrelated, non-stationary series, for which the estimator's variance is large and its bias toward recent behaviour is systematic.

Derivation: G-06 and ADR-0027.

For: the analogy is exact and useful: replay with a recorded rate is the integration of a known kinetics, which is why byte-identical replay is achievable at all.

Against: a one-person preference stream over a handful of tides gives an estimate of the rate with confidence intervals spanning the whole admissible range; the tuning will follow noise unless the number of tides is far larger than the plan implies.

Falsifier: a sensitivity analysis showing next-tide fit indifferent to the rate over its admissible range.

### D-19 — Metrology applies: a declared corpus has traceability, and an undeclared one has only numbers

Once dimensions are declared with scale and domain, a corpus's numeric annotations acquire what metrology calls traceability, a documented chain from each number to a stated scale and question; an undeclared tag is a reading from an uncalibrated instrument, and the registry's coverage report is the calibration certificate.

Derivation: R-11, R-12 and the dimension selector's mandatory coverage report (specs/normative/renown-spec-1.0.md lines 770-772).

For: the international vocabulary of metrology defines measurement by reference to a stated scale and uncertainty, and the specification's insistence that tooling report declaration coverage is the same idea: no number without its scale.

Against: traceability in metrology ends at a physical standard; a declared probability traces only to a sentence in a registry, so the analogy flatters the registry.

Falsifier: n/a; an analogy with a testable consequence already covered by D-10.

### D-20 — Any valuation ledger visible to the agents it values becomes their objective, so the wall is a commitment device

Goodhart's law in its strongest form says that a measure used as a target ceases to be a good measure; an allocation ledger that agents can read is a target by construction, and the only designs that keep it a measure are those that make it unreadable to the valued parties or unresponsive to their strategic behaviour; the wall is the first kind of design and the decay tuner is at risk of being neither.

Derivation: G-05 and G-06.

For: the specification-gaming literature in reinforcement learning and the Strathern formulation of Goodhart's law both predict exactly the failure the plan names, and shielding the reward signal is the standard remedy where it is possible.

Against: shielding reads does not shield writes; agents that author the merged work shape the ledger without reading it, so the wall commits the evaluator, not the evaluated.

Falsifier: a read-walled ledger whose allocations nevertheless drift toward agent-favourable patterns.

### D-21 — Dilution by disclosure makes truthful influence reporting a dominated strategy

Under the attribution rule, every additional influence an agent declares reduces the share of the principle it is most likely to be rewarded for applying, while the policy makes omission a completion failure that no mechanism can detect; in mechanism-design terms the reporting game is not incentive-compatible, and truthful reporting survives only on the honesty of the reporter.

Derivation: G-03 and G-08; fleet/src/goodwill/evaluator.ts lines 142-146.

For: the revelation principle says a mechanism can be made truthful only if truthful reporting is at least as good for the reporter as any deviation; here silence weakly dominates disclosure for the reporter's favoured principle, so the mechanism fails the test by inspection.

Against: value does not accrue to the reporting agent, so the reporter has no direct stake in the share it dilutes; the incentive problem is real only if agents care about the principles they apply, which the design neither assumes nor rules out.

Falsifier: an audit showing declared other-influence counts stable or rising over time under unchanged policy.

### D-22 — Merge and deploy events are a thin preference signal subject to the knowledge problem

A developer's merges reveal a preference among the alternatives actually proposed, not among the alternatives that could have been; when agents generate the proposals, the menu is endogenous, and a ledger that reads only accept and reject events cannot distinguish a principle that was preferred from one that was merely the only thing on offer, which is Hayek's knowledge problem inside a single repository.

Derivation: G-02.

For: revealed preference is only as informative as the choice set, and choice sets shaped by the chooser's own tools reveal the tools as much as the chooser.

Against: counterfactual alternatives can be reconstructed from rejected proposals and from the demand queue, so the choice set is observable in principle, which is better than most revealed-preference settings.

Falsifier: ledger inferences that do not change when the proposal-generating model changes.

### D-23 — A gift requires three parties and a return; a single-evaluator ledger is patronage with bookkeeping

Mauss's gift is a cycle of obligations, to give, to receive, to reciprocate, that binds many parties over time and whose value is precisely that it is not accounted; a system in which one principal's preferences mint all value, recipients are principles rather than persons, and every flow is exactly accounted has the form of patronage, and calling it a gift economy imports a legitimacy the structure does not yet earn.

Derivation: G-01 and G-18.

For: the anthropological record from the kula ring to the potlatch shows gift systems as multilateral and deliberately unaccounted, and Bourdieu's analysis of the gift turns on misrecognition, the necessary forgetting of the debt; an exact-rational ledger is the opposite of misrecognition.

Against: the design is staged, one lighthouse now and a seam for many ledgers later, and modern commons governance shows accounted reciprocity can sustain cooperation where unaccounted gift fails at scale.

Falsifier: a ruled definition of what the swarm agents give and receive from one another.

### D-24 — Separation of powers for agents: implementer, auditor and approver, with an entrenched constitutional tier

The receipt-gated route gives agents a legislature that proposes bytes, a judiciary that audits them in fresh context, and an executive that signs them, while the governance tier that defines the route can be amended only by the human; this is separation of powers with entrenchment, and it predicts the same pathologies as its political original, including gridlock when ceremonies are not held.

Derivation: G-13 and the governance-tier exclusion; zero of four ceremonies signed at the snapshot.

For: separation of duties is the oldest control in auditing and the oldest idea in constitutional design, and making the amendment rule harder than the ordinary rule is what keeps a constitution from being a policy; the tests pin the entrenchment.

Against: every branch here but one is a model acting on the human's behalf, so the separation is between contexts of one principal's agents, and the historical argument for separation assumes separate interests that models do not have.

Falsifier: protected changes clearing at a rate that shows no gridlock, or a governance edit landing through the ordinary route.

### D-25 — The disinterested observer: Kant's aesthetic judge, the ethnographer's stance, and the panopticon inverted

The sixth agent, who sees everything, writes only privately, mints nothing, and wants beautiful things to be made, is a disinterested judge in Kant's sense, an observer who must not participate in what it studies in Malinowski's, and a watcher with no power over the watched, which is the panopticon with its authority removed; the design therefore predicts that the five will behave as if unobserved, avoiding the Hawthorne effect, only if they cannot detect the observer at all.

Derivation: G-09 and ADR-0028.

For: disinterestedness is the classical condition of aesthetic judgment and non-participation the classical condition of valid observation; building both into scope classes rather than instructions is the only way a machine observer could satisfy them.

Against: the observer influences the swarm through the human's rulings, so it is not disinterested in outcome, only in allocation; and observed agents that know the architecture will model the observer whether or not they can see it.

Falsifier: behavioural differences between the five under the observer's presence and absence, with the architecture otherwise unchanged.

### D-26 — Consent binds exact bytes, and a receipt chain is a chain of custody

The approval statement "I reviewed and approve the exact bytes identified by this receipt for commit" treats consent as acceptance of specific terms rather than of an intention, so any change after review voids it, as in contract formation; and the nonce, expiry, digest binding and replay ledger make the receipt chain a chain of custody in the evidentiary sense, each link attesting to the unaltered state of the thing handed on.

Derivation: G-13; fleet/src/protected-change.ts line 23.

For: the mirror-image rule of contract law and the admissibility rules for evidence both turn on exactness and continuity of custody; the controller implements both mechanically, which is more than most software governance achieves.

Against: legal consent presumes understanding, and a sixty-second or seven-day window to approve machine-authored bytes stretches that presumption; a signature on bytes one could not have read is custody without comprehension.

Falsifier: an approval honoured after a byte changed.

### D-27 — Per-source use rights enforced at the point of reading are machine-enforced licensing

A feed reader that structurally cannot quote a summarize-only source, attributes every use, and logs every denial implements on the reader's machine what text-and-data-mining reservations and licence metadata only declare; it is digital rights management turned inward, chosen by the reader rather than imposed by the publisher.

Derivation: P-14.

For: rights expression languages failed because nothing enforced them at use; a reader that enforces them voluntarily is the missing half of that standard, and a plausible norm for agents that read on a person's behalf.

Against: rights management imposed on oneself is a tool few adopt, and fair use exists precisely so that quotation cannot be forbidden by the source; a reader that denies a fair quotation is over-compliant by design.

Falsifier: a fair-use quotation the product refuses with no override.

### D-28 — Validity as an exit code is proceduralism about correctness, and "defined is not true" is the sense-reference distinction for code

The program's epistemology holds that a thing is valid because a procedure said so and done because a receipt exists, never because someone believes it; that is proceduralism; and its insistence that a defined term is not thereby true, and a compiled program not thereby contained, is the distinction between a term's sense and its reference applied to software, a position that makes the stack's whole vocabulary intensional by design.

Derivation: R-25, K-16, M-01 and M-09.

For: proceduralism is the only epistemology a system of agents can actually run, because belief is not auditable and procedure is; and keeping intension and extension apart is what lets definitions be versioned without pretending the world changed.

Against: proceduralism cannot ground the procedures; the fixtures are tie-breakers pending mechanization by the project's own admission, so at the bottom of every exit code is a human judgment that something counts as passing.

Falsifier: n/a; a philosophical characterization, testable only by whether the program ever admits a belief as evidence.

### D-29 — Memoir as memory is narrative identity, and for a machine it is confabulation unless the guarantee half holds

Calling agent memory a memoir commits the design to Ricoeur's thesis that identity is narrated rather than stored, a way of looking that is partly fiction; for a person that is maturity, for a model it is the mechanism of confabulation, and the spectacle's deterministic guarantee is the only thing that keeps the narrated half from governing.

Derivation: K-13.

For: narrative identity theory is the strongest account of why memoirs are truer than logs, and the bimodal spectacle is a faithful engineering of it: the guarantee is the chronicle, the guidance is the narration.

Against: false-memory research shows narration overwrites fact in humans too, and a system that lets guidance be injected into prompts has given the narration a seat at the table; the guarantee only denies, it does not correct.

Falsifier: a spectacle whose guidance measurably changes an agent's account of what happened.

### D-30 — Versioned definitions make meaning-as-use mechanical and close the hermeneutic circle one edit at a time

If meaning is use, then a definition card with versions is a record of changing use, and re-reading a sentence under a past version is re-entering the hermeneutic circle at a recorded point; Renown makes the circle traversable by making each revision discrete, which is as close as a tool can come to Gadamer's fusion of horizons without a reader.

Derivation: R-29 and R-15.

For: the later Wittgenstein and philosophical hermeneutics agree that meaning lives in use and history; versioned definitions operationalize exactly that, and the drift lint forces the author to say whether a change widened, narrowed or clarified.

Against: a definition card is not use; it is a stipulation about use, and the actual uses, the occurrences, are what carry meaning on the very theory invoked; the mechanism records intentions, not practice.

Falsifier: occurrences whose measured use drifts while their definition version does not.

### D-31 — Renown revives the gloss, and marginalia is where consumption became creation before

The scholia of Alexandria, the medieval glossa ordinaria and the marginalia of Coleridge were readers writing in the text without rewriting it, and they were read as works; Renown is a gloss technology, and the Wholenest thesis that consumption can be creation is the old observation that the margin is where readers become authors, now with a machine-readable margin.

Derivation: R-24 and P-03.

For: the history of reading shows annotation as a recognized literary form, and the writerly text of Barthes is precisely a text the reader completes; a margin that is parsed and versioned is a new instrument for an old practice.

Against: glosses were written by the few for the many, and marginalia by the learned; the tradition confirms participation inequality rather than refuting it.

Falsifier: n/a as history; as prediction, covered by P-03.

### D-32 — Vocation shapes aesthetic preference but not truth, and the claim is testable

The dual-mode principle asserts, as a matter of design law, that engineers and researchers prefer dense precision and poets and novelists prefer calm, and that both can be served the same facts; stated as psychology it predicts a measurable association between self-identified vocation and theme choice with no measurable difference in comprehension or risk perception between themes.

Derivation: P-04.

For: aesthetic preference does vary by expertise and practice, and the principle's communicative-equality clause gives the second half of the prediction a clean test by diffing what each theme affords.

Against: density is not merely aesthetic; it changes what is noticed, so a theme that preserves identical facts can still change what a reader learns, and the principle's equality clause would then be false in the way that matters.

Falsifier: no association between vocation and theme choice, or a comprehension difference between themes with identical facts.

### D-33 — Modal state must be globally visible, and state that must survive a crash must be a lease, not a flag

The multimodal mode pins one destination, refuses to retarget, and turns the whole workbench purple, restoring the palette by a lease that survives crashes; the generalization is a design law: a mode that can misdirect input must be visible everywhere input could land, and a restoration obligation must be held as an expiring lease rather than a flag that a crash can strand.

Derivation: the implementation in products/renown-vscode/src/multimodal-input.ts lines 385-391 and 748-769.

For: mode errors are the classic failure of modal interfaces and the classic remedy is pervasive mode feedback; leases are the classic remedy for orphaned state in distributed systems, and applying it to a theme is small but correct.

Against: a whole-workbench colour change is a heavy signal for one editor's mode and will be disabled by users who find it intrusive, at which point the law protects nobody.

Falsifier: an input misdirected to a non-pinned document while the mode is active.

### D-34 — A closed vocabulary of isolated signs is a command channel, not sign language, and the absence of an accessibility frame is a design fact

Using isolated taught signs to select from a personal registry is a gesture-command interface that borrows ASL's handshapes, not ASL, which is a language with its own grammar, classifiers and non-manual markers; and the repository's silence about Deaf or hard-of-hearing users anywhere near the feature means its sign channel is framed as an authoring modality for a hearing writer, which is a choice with consequences for who it serves.

Derivation: P-01, P-02 and the absence of the words Deaf, hard-of-hearing, hands-free or accessibility near the feature.

For: Stokoe established ASL as a full language sixty years ago, and conflating a sign-shaped command vocabulary with it is the error the documentation itself warns against when it says this is not unrestricted translation; naming the feature accurately is owed to the community whose language it borrows.

Against: borrowing handshapes for a command channel is legitimate and common in gesture interfaces, and a feature need not serve every community to be worth building; the critique is about framing, not function.

Falsifier: a stated user and accessibility rationale added to the feature's gate.

### D-35 — Contrastive minimal pairs and explicit misconception lists teach humans as well as models

The specification's plan for teaching the language to an agent, a one-paragraph mental model, minimal pairs that differ by one character, worked quadruples from source to parse to output to query, and an enumerated list of misconceptions with corrections, is a pedagogy, and it predicts that humans taught the same way will outperform humans taught from the grammar.

Derivation: specs/normative/renown-spec-1.0.md section 13; renown/docs/misconceptions.md.

For: contrast is how category boundaries are learned in cognitive science, worked examples outperform problem solving for novices, and refutation texts that name a misconception before correcting it are among the best-supported interventions in science education.

Against: the pedagogy was designed for models and is measured on none; its transfer to people is assumed, and the held-out quiz it proposes has not been given to anyone.

Falsifier: learners taught by minimal pairs scoring no better than learners taught by the grammar on the conformance quiz.

### D-36 — Judgment never grants, the observer never participates, and the human is the sole path of influence: a corrigibility architecture

Taken together the program's laws, that model judgment may only deny, that an observer may not enter the economy it studies, that authority flows only through grounding, that the governance tier is out of every agent's reach, and that the human is the only channel back into the swarm, describe an architecture in which agents cannot increase their own authority by any route; that is corrigibility pursued by structure rather than by training.

Derivation: K-05, K-07, G-09, G-13, M-08.

For: every proposed definition of corrigibility demands that the system not resist correction and not acquire influence over its overseers; a design where authority is architecturally monotone toward the human satisfies that more verifiably than any disposition trained into a model.

Against: the architecture is advisory until the wall exists, the human is a single point of failure and fatigue, and a system that only ever denies cannot help the human notice what the human should have asked; structural corrigibility can coexist with structural uselessness.

Falsifier: any route by which an agent's action increases its own or another agent's authority without a human signature.

### D-37 — A parameter tuned to preferences it shapes is performative, and performativity is Goodhart from the inside

The decay rate is fitted to the next tide's revealed preferences; the tide's allocations shape what gets surfaced, proposed and merged; therefore the parameter is being fitted to a signal it partly produces, which is the performativity that sociologists of finance describe when a model makes the market it claims to measure; the project has built its single degree of freedom exactly where reflexivity bites.

Derivation: G-06 and D-20.

For: Barnesian performativity is well documented, and the loop here is short and closed, which makes its effects fast rather than faint.

Against: a loop is not a pathology if it converges to what the human wants; adaptive controllers fit parameters to signals they influence all the time, and the guard of recorded, replayable rate changes is stronger than finance ever had.

Falsifier: a tuned rate that converges and stays put across tides with changing preferences.

### D-38 — Mutants are positive controls, pins owe falsifiers, and "never invent" is a norm of testimony: the program runs on the philosophy of science it never cites

Wiring an un-enforcement mutant permanently into a suite is a positive control; requiring every pin to name the edit that would falsify it is a demarcation criterion; refusing self-certification and re-deriving another agent's green is replication; and forbidding invented attribution is the norm that makes testimony evidence; the method section of this repository is Popper, Merton and the laboratory manual, unacknowledged.

Derivation: M-03, M-04, M-06, M-09.

For: the correspondence is exact enough to be useful: each method rule maps to a named norm with a literature on when it fails, which the program could import instead of rediscovering.

Against: falsificationism is contested as an account of science and was never an account of engineering; the program's rules work because they are cheap and mechanical, not because they are philosophically grounded.

Falsifier: n/a; a characterization.

### D-39 — Rags are faceted classification with numeric facets, and the registry is a controlled vocabulary grown gradually

Library science solved the row-versus-tag problem a century ago: Ranganathan's facets are independent, non-exclusive, combinable descriptors with ordered values, which is what a rag with a declared dimension is; the registry is a controlled vocabulary built bottom-up instead of top-down; and the open problem of vocabulary drift that Renown faces is the authority-control problem catalogers have managed since the card catalogue.

Derivation: R-17, R-08.

For: faceted classification is the closest existing theory of what a rag vocabulary is, and its literature on authority control, see-also references and synthesis of compound subjects anticipates the registry's lint, the family cards and the atom-opacity doctrine almost point for point.

Against: library facets were designed by committees for shared collections; a personal vocabulary coined in an afternoon is the folksonomy of social tagging, whose drift and sparsity are documented, and the registry's gradual declarations are a bet that one person will curate what institutions needed staff for.

Falsifier: a personal registry maintaining vocabulary consistency over a year without institutional curation.

## Closing

One hundred and thirty-seven claims are inventoried above. The implemented contributions cluster in Renown's order-theoretic core, in the kernel's earned reduced-form isomorphism and fail-closed grounding, in the goodwill engine's exactness and prohibitions, and in a method that makes validity mechanical and review independent. The conjectures that would be most consequential if true are the oldest and least tested: that semantic content sums over rags, that rags serve agents better than people, that a gift economy can run on one evaluator's revealed preferences, that dictation and signed rags compound, and that a browser can make reading into making. Every one of them has a falsifier written beside it, which is the one thing the program's own method demands of any claim it keeps.

Queries that read this file: `renown query --written '^claim'` lists every claim; `--written '^conjecture'` or `'^implemented'` filters by status; `--scope '^against'` returns the claims rather than the counterarguments; `--written '*[0,0.5]' --dimension confidence --overlap` shows where the author was guessing; `--written '^guarantee{3}' --overlap` finds everything resting on Möbius inversion; `--inspect <ref> ` on any argument reveals its kind and prior art; `--inspect '^Goodhart' --reverse` finds every argument that cites him; and `--family goodhart` unites the economist and the failure mode.
