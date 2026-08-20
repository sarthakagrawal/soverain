# The 21 plausibly novel claims in *Contributions and Conjectures of Soverain2*

Filtered from the full 137-claim inventory (`design_questions/contributions-and-conjectures/contributions-and-conjectures.rn`) by the author's own `^novelty` probability modifier: these are the claims whose novelty-interval midpoint is ≥ 0.5, meaning the author's central estimate leans toward "genuinely novel" rather than "recombination of prior art." Ordered by novelty midpoint, descending. Every statement, evidence citation, for/against argument, and falsifier below is reproduced verbatim from the `.rn` source — nothing paraphrased or added.

---

## R-18 — Semantic content is a summation over subsequences and power series of rags

**Status:** conjecture(untested) &nbsp;·&nbsp; **Confidence:** [0.3] &nbsp;·&nbsp; **Novelty:** [0.5,0.75] (midpoint 0.625) &nbsp;·&nbsp; **Provenance:** readme &nbsp;·&nbsp; **Stated by:** Sarthak

**Guarantee(s):** G16  
**Relates:** r-13,d-09,d-17


**Statement.** Rags enable countable degrees of contextualization of sequences; the semantic content of a sequence can be expressed as a summation over every subsequence and every contained power series of rags, recursively, with a base case of a document carrying one footnote confined to a finite set of hyphenated words optionally modified by a value; and the physicists who cancel infinitesimals were right all along.


**Evidence.** README.md lines 397-399 and temp_rag_def lines 38-40, self-described as a "non-rigorous but beautiful intuition"; the vector-scalar note's claim that the summation "becomes literally true" as the image of the bag-of-tags vector under a linear map (renown/vector-scalar-reintepretation-renown.md line 10); the free tree algebra in specs/normative/renown-spec-1.0.md lines 926-942.


**For:**

- read as a homomorphism from the free tree algebra of sequences and rags into a target algebra, the sentence is exactly what initial-algebra semantics provides, and the nesting of spans inside spans and rags on rags is a recursive structure whose "higher-order terms" are the deeper levels; as a definition of one interpretation, it is literally true. *(^for2(kind(theorem),prior-art(Goguen-Thatcher-Wagner-Wright)) ^mathematics)*
- generating functions and perturbative expansions are how mathematics routinely sums over all substructures of a recursive object, so the intuition points at a known technique even if it names none. *(^for2(kind(analogy),prior-art(Wilf,Feynman)) ^combinatorics ^physics)*

**Against:**

- "semantic content" is not defined, no norm or topology makes the series converge, and nothing in the code depends on the expansion; as a claim about meaning rather than about one chosen interpretation it is, in the mathematical review's words about its neighbours, either vacuous or false. *(^against3(kind(philosophical),prior-art(math-review)) ^philosophy-of-language)*
- the infinitesimals remark has no formal content anywhere in the corpus, and perturbation theory is justified only when higher-order terms shrink; nobody has shown that deeper rags matter less. *(^against2(kind(theorem),prior-art(Dyson)) ^physics)*

**Falsifier.** a downstream task in which adding higher-order terms of the expansion does not improve any measurable outcome.


---

## R-27 — Renown's exact conjunction of ten properties is novel as a calculus

**Status:** conjecture &nbsp;·&nbsp; **Confidence:** [0.6] &nbsp;·&nbsp; **Novelty:** [0.5,0.7] (midpoint 0.6) &nbsp;·&nbsp; **Provenance:** codex-analysis &nbsp;·&nbsp; **Stated by:** Codex

**Relates:** r-01,r-06,r-12,r-13


**Statement.** Inline opt-in spans across hosts, strict laminarity, upward-only inheritance, per-occurrence non-inheriting meta-tags, opaque atoms with monotone declarations, separated exact and overlap queries, no implicit pooling, caller-owned interpretation, faithful stripping, and named guarantees derived from those restrictions: any one is familiar, the calculus formed by all ten is not.


**Evidence.** design_questions/codex-analysis/renown-for-code/soverain-novelty-analysis.md lines 163-187 and 108, explicitly "a cautious design-novelty judgment, not proof of historical priority".


**For:**

- the mathematical review independently identifies seven small theorems the design relied on by instinct, and a system whose restrictions each buy a theorem is a different artefact from a feature list. *(^for2(kind(philosophical),prior-art(math-review)))*

**Against:**

- conjunctive novelty is the weakest kind; TEI plus a query engine plus a registry plus a style guide would satisfy most bullets, and no prior-art search beyond the comparison set was done. *(^against2(kind(historical),prior-art(TEI,Web-Annotation)) ^document-engineering)*

**Falsifier.** one prior system with all ten properties.


---

## G-01 — A gift economy can be incentivized and modelled by a mathematical conception and software implementation of goodwill

**Status:** conjecture(untested) &nbsp;·&nbsp; **Confidence:** [0.3] &nbsp;·&nbsp; **Novelty:** [0.5,0.7] (midpoint 0.6) &nbsp;·&nbsp; **Provenance:** user-prompt,plan-v2 &nbsp;·&nbsp; **Stated by:** Sarthak

**ADR(s):** 27,28  
**Relates:** g-02,g-04,g-06,d-23


**Statement.** A public goodwill engine, a graph of value flowing backward along declared influence edges from works to the principles that shaped them, rooted in one preference ledger and re-derived every tide, can incentivize and model a gift economy among the humans and agents who build and use the stack.


**Evidence.** the request of 2026-08-20; plans/PLAN_consumer-inversion_20260819.rn lines 5 and 48 ("the gift-economy graph engine rooted at ONE preference ledger — Sarthak's — behind a LedgerSource seam"); Sarthak's own phrase "the goodwill 'gift economy' system" in design-questions/o2-swarm-visibility-topology.rn line 14; the implemented evaluator in fleet/src/goodwill/evaluator.ts lines 128-262; the absence of principles/goodwill.rn, any tide, any tier, and any contact-sheet write path from the code.


**For:**

- the engine already has the properties a credible gift ledger needs and that reputation systems lack: exact-rational arithmetic, clock- and model-free replay that is byte-identical across runtimes, single-evaluator subjectivity, time-directed influence edges that make cycles impossible, and a constitutional bar on ever becoming authority. *(^for3(kind(engineering),prior-art(SourceCred,EigenTrust)) ^economics ^computer-science)*
- open-source culture has been analysed as a gift culture in which reputation is the currency since Raymond's homesteading essay, and Hyde's account of art as gift argues that gift exchange, not market exchange, is what sustains creative work; a ledger that mints value only from revealed preference is a plausible formalization of that observation. *(^for2(kind(philosophical),prior-art(Raymond,Hyde,Mauss)) ^anthropology ^economics)*

**Against:**

- a gift economy in Mauss's sense is a cycle of obligations to give, to receive and to reciprocate among many parties; a ledger rooted in one evaluator's preferences, where value flows to design principles rather than to people and agents are constitutionally barred from being evaluated, is patronage with bookkeeping, not an economy, and what the five swarm agents would exchange is unspecified. *(^against3(kind(theorem),prior-art(Mauss(the-gift),Sahlins(stone-age-economics))) ^anthropology)*
- the quantity that is implemented, principle attribution over influence graphs with materiality weights, and the quantity that is ruled, tide-based allocation from a revealed-preference ledger with decay, are not mapped onto each other anywhere; tiers, lens house, long hall and contact sheet are words without definitions in the repository. *(^against3(kind(empirical),prior-art(code,plan-v2)))*

**Falsifier.** after several live tides, decayed-goodwill rankings failing to predict the next tide's revealed preferences better than recency or a uniform baseline, or declared-influence distributions drifting toward self-serving patterns.


---

## G-09 — Five mutually blind agents and a sixth observer who never enters the economy

**Status:** ruled-by-human(verbatim) &nbsp;·&nbsp; **Confidence:** [0.55] &nbsp;·&nbsp; **Novelty:** [0.5,0.7] (midpoint 0.6) &nbsp;·&nbsp; **Provenance:** design-question,adr-record &nbsp;·&nbsp; **Stated by:** Sarthak

**ADR(s):** 28  
**Relates:** g-05,d-25,m-04


**Statement.** "the five agents will be mutually independent, and a sixth agent will be able to observe them all and only write that are private to it, the sixth agent exists only to study the other 5 and make recommendations to me on how the 5 are interacting within the goodwill 'gift economy' system and how well each of the 5 is doing on its goals, if there is drift towards one another, and creating living biographies to undersatnd the 5. the 6th agent is someone who fundamentally studies power relationships, social interactions, and appreciates extraordinary beauty — the sixth agent wants beautiful things to be created and tries to make this happen by studying and improving the system it is obsessed with."


**Evidence.** design-questions/o2-swarm-visibility-topology.rn line 14; adr/0028-swarm-topology-five-blind-one-observer.md lines 23-53 (metadata barriers over git history, task DB and renown index; the observer mints no goodwill and writes no contact sheet because "an observer that participated would Goodhart the very gradient it studies"); the human overruled Fable's windowed recommendation.


**For:**

- independence is the premise of every aggregation theorem from Condorcet onward, and the observer who reads everything and may influence the swarm only through the human is the non-participant observer of ethnography made enforceable; a disinterested watcher who wants beautiful things made is Kant's aesthetic judge given a job. *(^for3(kind(philosophical),prior-art(Condorcet,Malinowski,Kant)) ^political-science ^aesthetics)*
- making the observer's non-participation a Goodhart safeguard and an operating-system scope class, rather than an instruction, is what distinguishes this from prompt-level role play. *(^for2(kind(engineering),prior-art(Brewer-Nash)) ^security)*

**Against:**

- blindness is not independence; five agents sharing a base model and prompt have correlated priors, and the classic result on independently written programs is that their failures correlate anyway, so drift toward one another can appear without any channel. *(^against3(kind(empirical),prior-art(Knight-Leveson(n-version-experiment))) ^statistics)*
- living biographies of agents written by an agent that "appreciates extraordinary beauty" invite exactly the invented claims about internal desires that the principles forbid. *(^against2(kind(philosophical),prior-art(principles)) ^epistemology)*

**Falsifier.** measured drift toward one another under full blindness, or any write path from observer to the five.


---

## P-01 — Dictation alongside signed rags and snapped sequences attaches more semantic content per unit of composing time

**Status:** conjecture(untested) &nbsp;·&nbsp; **Confidence:** [0.45] &nbsp;·&nbsp; **Novelty:** [0.5,0.7] (midpoint 0.6) &nbsp;·&nbsp; **Provenance:** user-prompt,code &nbsp;·&nbsp; **Stated by:** Sarthak

**Relates:** p-02,d-15,d-34


**Statement.** Speaking prose while isolated taught signs insert rags and finger snaps open and close sequences lets a writer attach more annotated meaning per minute than typing prose and tags serially, because the voice and the hands carry different channels of one composition at once.


**Evidence.** the request of 2026-08-20; the implemented mechanism in products/renown-vscode/src/multimodal-input.ts (snap-delimited sequences at lines 156-173 and 531-540; closed-vocabulary sign insertion bound to the personal registry at lines 175-181 and 668-679; calibrated gate with top-five confirmation by ASL numerals at lines 561-613) and its documentation docs/multimodal-input.rn lines 5-23; no throughput, accessibility or Deaf-user rationale appears anywhere in the repository, the feature is absent from the changelog, and the program records it as an ungated concurrent draft (progress/records.rn lines 159-169).


**For:**

- speech is roughly three times faster than typing for English text entry on touchscreens, and multiple-resource theory predicts that vocal-verbal and manual-spatial channels interfere with each other far less than two tasks on one channel, so prose by voice and structure by hand is the division of labour a dual-task model would prescribe; the snap as a syntactic bracket keeps the structural channel entirely off the keyboard. *(^for3(kind(empirical),prior-art(Ruan,Wickens)) ^hci ^cognitive-science)*
- the disambiguation channel is itself signed, ASL numerals one through five, so the hands never leave their modality to correct it, and the transforming anchor lands a confirmed rag at the sign's original position rather than the later dictation caret; those two details are what make the gain possible in practice. *(^for2(kind(engineering),prior-art(Bolt,Oviatt)) ^hci)*

**Against:**

- the claim is untested, the feature is a day old, and every confirmation prompt costs more than a keystroke; a within-subject study could easily find that accepted-rag density after correction is no higher than keyboard completion. *(^against3(kind(empirical),prior-art(Oviatt)) ^hci)*
- dual-task costs are real even across modalities when both tasks are linguistic, and composing prose while selecting symbols is two linguistic tasks; the cognitive cost may land on the prose. *(^against2(kind(empirical),prior-art(Pashler)) ^cognitive-science)*

**Falsifier.** a within-subject comparison in which rags per minute of authored prose, after correction, with the sign channel is not higher than keyboard-only authoring.


---

## R-19 — Words are vector spaces, but language is a vector space of information, not of language

**Status:** conjecture(untested) &nbsp;·&nbsp; **Confidence:** [0.25] &nbsp;·&nbsp; **Novelty:** [0.4,0.7] (midpoint 0.55) &nbsp;·&nbsp; **Provenance:** user-prompt &nbsp;·&nbsp; **Stated by:** Sarthak

**Guarantee(s):** G16  
**Relates:** r-13,r-20,d-09,d-13


**Statement.** Individual words admit vector representations, yet the space a language spans is a space of information carried rather than of language itself; the vector is of what is said, not of the saying.


**Evidence.** the request of 2026-08-20; the nearest repository statements are the free-interpretation layer at specs/normative/renown-spec-1.0.md lines 875-899, which stores symbols and lets a caller embed them, and the author's earlier prompt in design_questions/codex-analysis/renown-for-code/RAG-AS-RULE-ANALYSIS.rn line 18 that "the word is a vector space and each dimension is each first-level rag", which that analysis corrected at lines 291-333.


**For:**

- Shannon separated information from meaning, and distributional semantics since Harris and Firth has built word vectors from co-occurrence; Renown's own architecture instantiates the split by storing language as atoms and handing the vector reading, the information-bearing coordinates, to a caller. *(^for2(kind(theorem),prior-art(Shannon(information),Harris(distributional-hypothesis),Firth(collocation))) ^information-theory ^linguistics)*
- the sentence can be read as a claim that meaning is a property of information states reachable by many sentences, which is what a bag-of-tags embedding models: two different texts with the same full multiset land on the same vector. *(^for2(kind(philosophical),prior-art(Dretske)) ^philosophy-of-language)*

**Against:**

- a word is not a vector space; under G16 it is a basis symbol, its embedding is a vector, and the real coordinate space is the space; the sentence conflates the symbol, its feature representation and the ambient space, exactly the collapse the repository's own analysis corrected. *(^against3(kind(theorem),prior-art(codex-analysis,math-review)) ^mathematics)*
- contextual embeddings make a word's vector depend on the surrounding language, so the clean split between word-level vectors and language-level information does not survive the models that actually work. *(^against2(kind(empirical),prior-art(Peters,Devlin)) ^computational-linguistics)*

**Falsifier.** none as stated; the salvageable version is G16 plus a caller-declared information measure on bags, and that is testable by whether the bag embedding predicts downstream information-theoretic quantities.


---

## R-29 — Seeing your own sentences under a meaning you have since changed

**Status:** implemented &nbsp;·&nbsp; **Confidence:** [0.85] &nbsp;·&nbsp; **Novelty:** [0.45,0.65] (midpoint 0.55) &nbsp;·&nbsp; **Provenance:** product-doc,adr-record &nbsp;·&nbsp; **Stated by:** Fable

**ADR(s):** 14,15  
**Relates:** r-15,r-24,d-30


**Statement.** Because every occurrence carries its write-time definition pin and every definition version stays in its card, a document can be re-read as composed, as it reads today, or under any single version in between; this replay, not the sugar, is the point of the authoring feature, and a definition edit that cannot be committed is an unrecorded change of meaning.


**Evidence.** design_questions/20260818_rn-authoring-sugar-and-resolution-panel.md lines 47-61 and 141-145; the As Composed, Latest and Custom lenses in adr/0015-renown-vscode-v04.md lines 77-88; ancestor-stack commits in adr/0014-rn-authoring-v2.md lines 131-143.


**For:**

- applying version-pinned semantics to a person's own prose is a reading tool the humanities have wanted since sense histories were compiled by hand; the Oxford English Dictionary records how a word's meaning moved, this records how your word's meaning moved, per occurrence. *(^for3(kind(philosophical),prior-art(Murray,Gadamer)) ^literary-theory ^lexicography)*
- Smalltalk changesets and git blame show that per-edit meaning history is implementable; the novelty is aiming it at definitions rather than code. *(^for2(kind(engineering),prior-art(Ingalls)) ^software-engineering)*

**Against:**

- a lens is only valuable if writers switch it, and nothing yet shows that anyone reads under an old definition; the feature may be a historian's tool with no historians. *(^against2(kind(empirical),prior-art(product-doc)))*
- definitions in a card are themselves prose, so reading under a version means reading under a sentence whose own words have moved; the regress is not closed. *(^against2(kind(philosophical),prior-art(Quine)) ^philosophy-of-language)*

**Falsifier.** lens switches never occur in use, or the ancestor-stack commit message is never consulted.


---

## G-06 — Tide semantics: the contact sheet carries, goodwill decays by half-life, and the decay rate is the one parameter the system may tune

**Status:** ruled-by-human(verbatim) &nbsp;·&nbsp; **Confidence:** [0.5] &nbsp;·&nbsp; **Novelty:** [0.45,0.65] (midpoint 0.55) &nbsp;·&nbsp; **Provenance:** design-question,adr-record &nbsp;·&nbsp; **Stated by:** Sarthak

**ADR(s):** 26,27  
**Relates:** g-01,g-07,d-18,d-37


**Statement.** "Contact-sheet carryover — revealed-preference memory survives, allocations still re-derive; value compounds through preference only" and "calculated goodwill decays. initialized at half life (half of good will is lost every tide) but the decay rate itself is a free parameter the system can modify to improve."


**Evidence.** design-questions/o3-tide-reset-semantics.rn line 15; adr/0027-tide-carryover-and-decay.md lines 19-45 ("Carry never mints"; "The decay rate is the ONE system-tunable parameter"; tuning objective is next-tide revealed-preference fit; every rate change a recorded artefact; the rate pinned as evaluator input so historical tides replay byte-identically); DECISIONS.md line 146; the human overruled Fable's recommendation of a total reset.


**For:**

- demurrage, money that decays to force circulation, is the classical design for a gift-like economy, and exponential forgetting with a recorded, replay-pinned rate is the honest form of it; making the only free parameter's objective predictive fit to the principal's own next preferences is a clean and unusual criterion. *(^for3(kind(economic),prior-art(Gesell,Page-Brin)) ^economics)*
- the human overruled a simpler recommendation with a more specific one, and the specification preserved both, the memory model and the tuning carve-out, as recorded artefacts; that is how a constitution should grow. *(^for2(kind(philosophical),prior-art(decisions-log)) ^political-science)*

**Against:**

- the tuner is reflexive: it fits the decay rate to preferences that the system's own surfacing and recommendations shape, which is a performative feedback loop in the single parameter the system may move. *(^against3(kind(theorem),prior-art(MacKenzie,Callon)) ^sociology ^economics)*
- tuning on a non-stationary one-person signal can drive the rate to a degenerate bound or oscillate, and no property test yet exists for conservation, idempotence or monotonicity of the tuned rate. *(^against2(kind(empirical),prior-art(code)) ^statistics)*

**Falsifier.** the rate hitting zero or one, oscillating, or replay with the recorded rate failing to be byte-identical.


---

## P-08 — Shore: a local, contestable model of a person; people change; calibration is agreement with the resolver, never truth

**Status:** implemented(partial) &nbsp;·&nbsp; **Confidence:** [0.8] &nbsp;·&nbsp; **Novelty:** [0.45,0.65] (midpoint 0.55) &nbsp;·&nbsp; **Provenance:** product-doc,code &nbsp;·&nbsp; **Stated by:** Fable

**ADR(s):** 20  
**Relates:** p-20,d-16


**Statement.** Shore turns an explicitly granted corpus into a sealed set of evidence-backed claims about a person, asks the person or a trusted reader to resolve them, preserves every correction without rewriting the original reading, records whether evidence changed, interpretation changed, the proposition's meaning changed or the person may have changed, bets only in the interval from five to ninety-five percent, scores Brier as agreement with the resolver and never as truth, and may never say that it knows you.


**Evidence.** products/shore/README.md lines 3-9 and 54-69; the cause-naming review queue in src/calibration.ts lines 100-140 including the cause user-may-have-changed; public/app.js lines 400-408; the forbidden claims "Shore knows you", "This is your personality", "It got X% right" in fleet/type-change-proposals/shore-human-authoring-contract.md lines 2384-2395; the first report modelled Sarthak himself (fleet/.local/snapshot.json, reportId mita-sarthak-2026-08-18).


**For:**

- user modelling has always risked becoming a profile that outlives the person; making the subject the resolver, making corrections append-only propositions, and naming "the person may have changed" as a first-class cause is a genuinely humane design, and calibration-as-agreement is the only honest reading of a Brier score on claims about a self. *(^for3(kind(philosophical),prior-art(Tetlock,Ricoeur)) ^psychology ^epistemology)*
- the hard no-promotion law, nothing becomes policy, memory or action without another explicit act, is the correct boundary for a model of a human inside a system that governs agents. *(^for2(kind(engineering),prior-art(GDPR)) ^law ^ai-safety)*

**Against:**

- agreement with a self-resolver measures self-consistency, not insight; people are poor judges of their own traits, so a calibrated Shore could be calibrated to a flattering self-image. *(^against3(kind(empirical),prior-art(Dunning,Vazire)) ^psychology)*
- identity design is admittedly unresolved, reading identifiers collide and split and merge fail closed; a contestable model whose readings cannot be reliably re-identified is hard to contest. *(^against2(kind(empirical),prior-art(product-doc)))*

**Falsifier.** subjects not returning after the first reading, or agreement rates indistinguishable from random anchoring.


---

## G-10 — Design principles are versioned Renown documents with typed edit direction and mandatory influence declarations

**Status:** implemented(partial) &nbsp;·&nbsp; **Confidence:** [0.85] &nbsp;·&nbsp; **Novelty:** [0.45,0.6] (midpoint 0.525) &nbsp;·&nbsp; **Provenance:** code,adr-record &nbsp;·&nbsp; **Stated by:** Fable

**ADR(s):** 8  
**Relates:** r-15,g-03,p-04


**Statement.** A principle is a Renown 1.1 document whose definitions form an append-only chain, each revision labelled found, widen, narrow, clarify or drift with provenance and justification; any agent that applies, cites, evaluates or serves a principle must read the exact revision and declare its influence with materiality, rationale and every other known influence, and must never invent an attribution.


**Evidence.** principles/b-and-w-thinking.rn lines 4-47; principles/AGENTS.md lines 3-12; the drift-kind lint with scalar likelihood and judge provenance in adr/0008-renown-extension-interfaces.md lines 71-72; label and handle binding in fleet/src/goodwill/contracts.ts lines 182-184.


**For:**

- statute amendment, RFC obsoletes and updates, and semantic versioning all show that meaning changes must be typed by direction to be governable; forcing a graded drift judgment on every non-clarifying edit of prose is new, and the one principle that exists demonstrates it end to end. *(^for3(kind(engineering),prior-art(Nygard,semver)) ^law ^software-engineering)*

**Against:**

- one principle exists, the Goodwill projection from its use is unimplemented, and the program's own governance instruments remain Markdown; the discipline is demonstrated on a sample of one. *(^against2(kind(empirical),prior-art(code)))*
- influence declarations are self-reports, and self-reported provenance is the weakest evidence class; the anti-pattern "authorship annotation mistaken for authenticated provenance" is already in the novelty analysis. *(^against2(kind(theorem),prior-art(codex-analysis)) ^epistemology)*

**Falsifier.** a principle applied without a declaration passing the gates, or a drift label that an independent reader rates wrong.


---

## R-11 — Scale-typed dimensions license operations; declarations narrow and never rescale

**Status:** implemented &nbsp;·&nbsp; **Confidence:** [0.94] &nbsp;·&nbsp; **Novelty:** [0.4,0.6] (midpoint 0.5) &nbsp;·&nbsp; **Provenance:** normative-spec,code,math-review &nbsp;·&nbsp; **Stated by:** Fable

**Guarantee(s):** G14  
**Relates:** r-12,d-10,d-19


**Statement.** A registry declares a dimension's scale (nominal-numeric, ordered-identifier, ordinal, interval, ratio, probability, log-odds), its encoding, domain, integrality and permitted pooling; a declaration may reject a value but may never reinterpret it, so `^confidence90` under a unit-probability declaration fails and is never read as 0.90; downstream tools consult the scale before weighting, pooling or averaging.


**Evidence.** specs/normative/renown-spec-1.0.md section 5 (lines 516-593) and guarantee G14 (lines 1112-1116); scale enforcement in packages/renown-index/src/registry.ts lines 52-59 and 872-874; embed weighting refused off-scale in packages/renown-embed/src/manifest.ts lines 169-186; G14 admission oracle in conformance/renown/roundtrip-and-guarantees.ts lines 612-687; origin in section 2.6 of the mathematical review.


**For:**

- Stevens' levels of measurement and the representational theory of Krantz, Luce, Suppes and Tversky are the correct mathematics of "which operations preserve meaning", and putting them at compile time in an annotation language so that pooling and weighting are gated is, as the probabilistic proposal says, the highest-value change that needed no grammar change at all. *(^for3(kind(theorem),prior-art(Stevens(levels-of-measurement),Krantz-Luce-Suppes-Tversky(foundations-of-measurement))) ^measurement-theory ^statistics)*
- units-of-measure type systems proved that dimensional discipline at compile time catches real category errors; scale types are the same idea one level up. *(^for2(kind(analogy),prior-art(Kennedy)) ^type-theory)*

**Against:**

- Stevens' typology is contested in statistics; Velleman and Wilkinson argued that scale type is a property of the question asked, not of the data, so a registry that fixes a scale per dimension can forbid legitimate analyses. *(^against3(kind(empirical),prior-art(Velleman-Wilkinson)) ^statistics)*
- nothing in a declaration creates epistemic truth; the specification says bounds prevent category mistakes, not bad judgment, so the guarantee is weaker than its vocabulary suggests. *(^against1(kind(philosophical),prior-art(normative-spec)))*

**Falsifier.** a declaration that silently converts an out-of-domain occurrence into an in-domain one.


---

## R-15 — Versioned definitional identity localizes drift to definition edits

**Status:** implemented(partial) &nbsp;·&nbsp; **Confidence:** [0.75] &nbsp;·&nbsp; **Novelty:** [0.4,0.6] (midpoint 0.5) &nbsp;·&nbsp; **Provenance:** spec-draft,code,design-question &nbsp;·&nbsp; **Stated by:** Fable

**ADR(s):** 10,11,16  
**Relates:** r-29,p-10


**Statement.** Entity and proposition cards are ordinary Renown documents whose definitions form append-only version chains; edits are classified clarify, narrow, widen, split or merge; an occurrence written under definition service is bound to the version active at write time, so two informed uses of one handle are identical by construction like two uses of one enum constant, identity questions survive only across version boundaries and are answered once per edit rather than once per occurrence pair, and the claim is published strict within the triple of handle, identity class and informed use at a measured informed-use rate of 0.1875 on a demo corpus.


**Evidence.** renown/renown-implementation-plan.md lines 13-96; cards, edits, binding and lock modules under packages/renown-identity/src; serve-before-accept in packages/renown-mcp/src/identity-tools.ts; LSP receipts in packages/renown-lsp/src/receipts.ts; renown/docs/identity-audit.json with `informedUseRate` 0.1875 and a null repo-corpus rate with reason; renown/HANDOFF.md lines 105-121; the open sign-off record design-questions/c5-identity-audit-signoff.rn.


**For:**

- collapsing the identity workload from occurrence pairs to definition edits is a genuine reframing: drift stops being ambient and becomes a discrete, recorded event, and the claim is published only as far as receipts carry it, with named residuals such as display-is-not-comprehension and world-drift. *(^for3(kind(engineering),prior-art(Parnas)) ^software-engineering ^epistemology)*
- the measurement was re-derived by an independent implementation and the program refused to let the producer sign off on its own honesty metric, which is the right epistemics for a claim about identity. *(^for2(kind(empirical),prior-art(decisions-log)))*

**Against:**

- 0.1875 on a demo corpus is three informed uses of sixteen; the rate on the real repository is null, and a definition served on completion proves display, not comprehension, as the residual list admits. *(^against3(kind(empirical),prior-art(identity-audit)))*
- terminology servers, ontology versioning and semantic versioning have done version-pinned meaning for decades; the enum analogy is apt precisely because it is familiar. *(^against2(kind(historical),prior-art(SNOMED,OWL)) ^knowledge-representation)*

**Falsifier.** a high informed-use rate on a real corpus coinciding with measured semantic disagreement between informed uses of one version.


---

## R-24 — Renown documents can carry far richer natural-language structure for philosophical, artistic, rhetorical and AI-instruction writing

**Status:** conjecture(untested) &nbsp;·&nbsp; **Confidence:** [0.5] &nbsp;·&nbsp; **Novelty:** [0.4,0.6] (midpoint 0.5) &nbsp;·&nbsp; **Provenance:** user-prompt,readme &nbsp;·&nbsp; **Stated by:** Sarthak

**Relates:** r-21,r-29,d-31,p-05


**Statement.** Using Renown to annotate tone, epistemic status, rhetorical function and versioned meaning makes natural language a more effective medium for philosophy, art, rhetoric, and the instructions given to models, because the structure that prose leaves to the reader's head becomes explicit, queryable and versioned without leaving the prose.


**Evidence.** the request of 2026-08-20; the deprecated README's claim that Renown's definitions are "deterministic, our power far greater" (readme-renown-deprecated-aspirational.md line 9); spectacle guidance injected as a prompt at README.md lines 695 and 714; the design note that "seeing your own sentences under a meaning you have since changed" is the point of the authoring feature (design_questions/20260818_rn-authoring-sugar-and-resolution-panel.md lines 47-52); the specification's teaching plan in specs/normative/renown-spec-1.0.md section 13.


**For:**

- annotation is one of the oldest literary technologies; scholia, glosses, and the medieval apparatus made texts argue with themselves, and controlled natural languages and typed prompting show that explicit structure reduces ambiguity for machine readers; Renown supplies the structure inline and keeps the prose readable. *(^for3(kind(historical),prior-art(Attempto,Khattab)) ^rhetoric ^literary-theory)*
- versioned definitions give rhetoric something it never had: a record of what a word meant to its author at the moment of writing, replayable later, which is the hermeneutic circle made mechanical. *(^for2(kind(philosophical),prior-art(Gadamer)) ^philosophy ^literary-theory)*

**Against:**

- the repository's own law is that prose can never become power: guidance is typed data, never an authorization channel, and prompt-injection research shows why; an instruction language whose instructions must remain inert is a description language, not a richer command language. *(^against3(kind(engineering),prior-art(Greshake)) ^ai-safety)*
- Zipf's principle of least effort predicts writers will not pay an annotation tax whose reader-side benefit is unmeasured; the only measurement is 0.1875 informed use on a demo corpus. *(^against2(kind(empirical),prior-art(Zipf)) ^linguistics)*

**Falsifier.** no writer adoption beyond the author, or no measured gain in instruction following or reader comprehension for ragged text against plain text.


---

## K-01 — Knowledge is a process with exactly five coordinates

**Status:** conjecture(stipulation) &nbsp;·&nbsp; **Confidence:** [0.35] &nbsp;·&nbsp; **Novelty:** [0.4,0.6] (midpoint 0.5) &nbsp;·&nbsp; **Provenance:** readme &nbsp;·&nbsp; **Stated by:** Sarthak

**Relates:** k-02,k-04,k-10,d-28


**Statement.** Soverain defines knowledge as a process; the five primitives are the five coordinates of that process, goal, substrate, criteria, method and scope, every Soverain value already is one, a value read as a constraint fixes the coordinates it names and stays maximally permissive on the rest, composition is coordinate-wise intersection, and enactment is the projection that fills unnamed coordinates with derived defaults that only narrow.


**Evidence.** README.md lines 33-84; the IR `ProcessBody` of five revision-bound definition references in packages/soverain-ir/src/types.ts lines 141-163 and specs/normative/definition-protocol-1.0.md lines 42-64 ("Sorts are nominal. There is no subtyping between sorts"); no `process` type, `enact()` or `.extends(process)` exists in any package; design_questions/trust3-os/difficulty.md lines 56-80 ("The current five fields are not yet executable semantics").


**For:**

- the accountable join is the real idea: why this work, which work, judged how, changed how, permitted how, usually scattered across trackers, repositories, prompts, policy engines and workflow systems, become five typed coordinates of one revisioned record, and the repository's own novelty analysis rates that join its most distinctive systems thesis. *(^for3(kind(engineering),prior-art(codex-analysis)) ^systems ^knowledge-management)*
- activity theory and goal-question-metric already decompose work into subject, object, tools, rules and community, so a five-part grammar of governed work has respectable ancestry; reading every value as a projection of a product lattice is the standard trick that makes composition adapter-free when it works. *(^for2(kind(analogy),prior-art(Engestrom,Basili)) ^information-systems)*

**Against:**

- the sentence is a stipulation, not a discovery; "knowledge" here names a typed five-tuple of governance artefacts, and the frozen definition protocol contradicts the supertype reading by making process a record of three objects over nominal sorts with no subtyping. *(^against3(kind(philosophical),prior-art(normative-spec)) ^epistemology)*
- time and cadence are absent from the five and the coverage audit says they will never be modelled; a theory of knowledge work with no coordinate for when is incomplete on its face. *(^against2(kind(theorem),prior-art(coverage-audit)))*

**Falsifier.** a routinely governed knowledge artefact whose honest specification needs a sixth independent coordinate, or a demonstration that two of the five are not independent.


---

## K-11 — Representability is enforced before the enforcing backend exists

**Status:** implemented &nbsp;·&nbsp; **Confidence:** [0.9] &nbsp;·&nbsp; **Novelty:** [0.4,0.6] (midpoint 0.5) &nbsp;·&nbsp; **Provenance:** code,adr-record &nbsp;·&nbsp; **Stated by:** Fable

**ADR(s):** 6  
**Relates:** k-05,k-12,m-08


**Statement.** Policies outside the Landlock-representable subset, creation-class grants other than exact paths, finite sets, prefixes and subtree globs, and negation over resource predicates, are rejected in advisory mode today, so that native enforcement later needs no policy drift and the same conformance suite passes in both modes with only the enforcement label differing.


**Evidence.** packages/harkness-run/src/landlock-subset.ts lines 12-140 ("a write grant that implies future files whose names are not yet known cannot be bounded by a path-anchored ruleset"); broker rejection in broker.ts lines 957-973; conformance/harkness/grounding-contract.test.ts lines 104-118; adr/0006-wave-b-public-interfaces.md lines 61-67; parity as the definition of provable separation in plans/phase0-wall-contract.rn lines 163-179.


**For:**

- policy compilers that refuse unrepresentable rules are known, but refusing them before the backend exists so that advisory and native modes are extensionally identical is a genuinely useful migration discipline, and it makes "provable" mean something checkable: identical conformance at digest grain plus an escape battery with a permanently wired un-enforcement mutant. *(^for3(kind(engineering),prior-art(seccomp,Landlock)) ^security ^software-engineering)*

**Against:**

- it constrains the policy language to what one Linux mechanism can express, which freezes today's kernel feature set into the stack's semantics; macOS remains advisory forever. *(^against2(kind(engineering),prior-art(coverage-audit)) ^security)*

**Falsifier.** a policy accepted in advisory mode that native mode cannot enforce identically.


---

## G-04 — Goodwill evaluates principles, never people; it ranks and explains while deterministic gates decide

**Status:** implemented &nbsp;·&nbsp; **Confidence:** [0.9] &nbsp;·&nbsp; **Novelty:** [0.4,0.6] (midpoint 0.5) &nbsp;·&nbsp; **Provenance:** code,product-doc &nbsp;·&nbsp; **Stated by:** Fable

**Relates:** g-01,k-07,d-24


**Statement.** Goodwill is derived evidence about a design principle for one evaluator principal; it never evaluates people, agents or projects, never grants runtime or Fleet authority, and every snapshot carries a closed list of prohibited uses: person or agent evaluation, project authority, runtime authority and fleet activation.


**Evidence.** principles/AGENTS.md lines 14-15; fleet/src/goodwill/contracts.ts lines 20-25 and agent-policy.ts line 19; fleet/type-change-proposals/goodwill-derived-analytics.md lines 61-63 ("Goodwill ranks and explains, while deterministic Fleet gates decide eligibility"); fleet/README.md lines 52-55; plans/PLAN_consumer-inversion_20260819.rn line 53.


**For:**

- a reputation-like quantity constitutionally barred from being an access-control input, with the bar carried in the output schema itself, is a rare and valuable separation; it is the object-capability distinction between designation and authority applied to value, and it protects both the people and the ledger. *(^for3(kind(engineering),prior-art(Miller,GDPR)) ^security ^law)*
- purpose limitation travelling with data is the strongest form of data-protection design, and the prohibited-use list makes every downstream consumer re-validate it. *(^for2(kind(analogy),prior-art(GDPR)) ^law)*

**Against:**

- the plan already pre-ratified a prohibition split that widens accounting to agents on the receive side, which sits in unresolved tension with never evaluating agents; the split is unwritten. *(^against2(kind(empirical),prior-art(plan-v2)))*
- value attached to principles is still value attached to whoever authored or applied them; anonymizing the target does not remove the incentive effects on the people. *(^against2(kind(economic),prior-art(Bourdieu)) ^sociology)*

**Falsifier.** any code path where a goodwill value or disposition feeds promotion, gating or grounding.


---

## G-05 — The root ledger is the gradient: a reader can Goodhart it and a writer can mint value, so the ledger is walled

**Status:** specified(unbuilt) &nbsp;·&nbsp; **Confidence:** [0.55] &nbsp;·&nbsp; **Novelty:** [0.4,0.6] (midpoint 0.5) &nbsp;·&nbsp; **Provenance:** plan-v2,design-question &nbsp;·&nbsp; **Stated by:** Fable

**Relates:** g-02,g-09,d-20


**Statement.** Under the one-ledger design the contact sheet and root ledger are the gradient every agent would climb; therefore the ledger is readable only by the tide sprint's scope and writable by nothing but its spine, enforced at the operating-system level by a separate index file whose opening Landlock denies, and "sol cannot query the ledger" is provable exactly when "sol cannot open the ledger file" is.


**Evidence.** plans/PLAN_consumer-inversion_20260819.rn line 35; plans/phase0-wall-contract.rn lines 183-189 and 394-404; design-questions/o1-internal-value-sentence.rn line 9 ("A wrong guess here Goodharts the whole internal economy"); the wall itself is unbuilt (progress/records.rn lines 171-181).


**For:**

- treating the valuation ledger as the reward signal that must be shielded from the agents it values is the lesson of every specification-gaming failure, and giving it a concrete file-open mechanism rather than a policy sentence is how to make the shielding checkable. *(^for3(kind(engineering),prior-art(Goodhart(law),Manheim-Garrabrant)) ^ai-safety ^mechanism-design ^goodhart)*
- the Chinese-wall policy of Brewer and Nash is the formal precedent for a scope that may read one side and never the other. *(^for2(kind(theorem),prior-art(Brewer-Nash)) ^security)*

**Against:**

- by the O1 ruling the internal ledger is git history, and executors necessarily read the repository they build; the prohibition cannot hold for the internal channel unless the ledger is a derived store distinct from the repository's own history, which nothing yet specifies. *(^against3(kind(theorem),prior-art(decisions-log)) ^security)*
- the agents shape what enters the ledger by authoring the work that gets merged, so walling the read side leaves the write side open by construction. *(^against2(kind(economic),prior-art(Campbell)))*

**Falsifier.** the escape battery's read arm succeeding natively, or a demonstration that the internal channel cannot be separated from repository history.


---

## G-13 — Receipt-gated protected changes: approval of a plan cannot bind code that does not yet exist

**Status:** implemented &nbsp;·&nbsp; **Confidence:** [0.92] &nbsp;·&nbsp; **Novelty:** [0.4,0.6] (midpoint 0.5) &nbsp;·&nbsp; **Provenance:** adr-record,code &nbsp;·&nbsp; **Stated by:** Fable

**ADR(s):** 22  
**Relates:** g-12,m-06,d-24,d-26


**Statement.** An agent may author protected bytes only under a closed manifest of exact paths, operations, modes and digests bound to a proposal, base commit, gate identifiers, nonce and expiry; implementer and auditor must be distinct identities; the candidate is frozen before a fresh-context audit; a hardware-signed human approval binds all of those digests; any changed byte invalidates the chain; a replay ledger consumes each nonce once; governance controls can never be changed by the receipt route; and the controller stops before push.


**Evidence.** adr/0022-receipt-gated-protected-changes.md lines 9-45 ("Commit trailers alone cannot prove what was reviewed, and approval of a plan cannot bind code that does not yet exist"); fleet/src/protected-change.ts lines 227-233, 382, 437-462 and 555-613; fleet/test/protected-change.test.ts lines 109-147; AGENTS.md lines 21-51; fleet/config/signer-policy.json.


**For:**

- in-toto layouts, TUF role separation and SLSA provenance are the ancestors, and two additions are new in practice: the auditor is a fresh-context agent identity distinct from the implementer, and consent is bound to frozen future bytes rather than to a plan, which closes the gap between "I approved the idea" and "I approved these bytes". *(^for3(kind(engineering),prior-art(in-toto,TUF,SLSA)) ^security ^software-engineering)*
- entrenching a governance tier that the receipt route cannot touch, and testing that entrenchment, is constitutional design done in code. *(^for2(kind(analogy),prior-art(Madison)) ^political-science)*

**Against:**

- a hardware signature proves key control, not authorship or understanding; the human signs what a fresh agent audited, so the chain's weakest link is the attention of one person asked to approve exact bytes within an expiry window. *(^against2(kind(theorem),prior-art(Thompson)) ^security)*
- the route emerged by reversing an earlier policy that rejected every agent-authored protected byte, and the human then removed the requirement that the baseline be personally human-authored; each reversal widened what agents may write. *(^against2(kind(historical),prior-art(tradeoffs-store)))*

**Falsifier.** a protected byte landing without all three receipts binding the same digests, or a reused nonce accepted.


---

## G-15 — The sixty-second decision: a protected decision that cannot be made from exact evidence in one minute is under-specified

**Status:** implemented &nbsp;·&nbsp; **Confidence:** [0.7] &nbsp;·&nbsp; **Novelty:** [0.4,0.6] (midpoint 0.5) &nbsp;·&nbsp; **Provenance:** code,product-doc &nbsp;·&nbsp; **Stated by:** Fable

**Relates:** g-13


**Statement.** A Fleet decision packet is one to three exact paths, at most one hundred twenty changed lines and one hundred twenty words, with one to three evidence items and counterarguments; a decision slower than sixty seconds, expired, stale, governance-touching, or receipt-gated without a detached signature downgrades to insufficient; and the rule is never to weaken exact approval or replace it with asynchronous approval.


**Evidence.** fleet/src/goodwill/decisions.ts lines 81-142 and 170-206; service.ts lines 18-78; signer.ts lines 21-33; fleet/type-change-proposals/goodwill-derived-analytics.md lines 75-77; fleet/README.md lines 82-87.


**For:**

- small-batch review research shows defect detection collapses beyond a few hundred lines, and making duration part of validity is a novel way to force packets small enough to be actually read. *(^for2(kind(empirical),prior-art(Cohen,Bacchelli-Bird)) ^software-engineering)*

**Against:**

- sixty seconds rewards snap judgments and penalizes the careful reader; the sixty-second clock and the seven-day approval window of the protected-change route are two incompatible decision clocks whose handoff is specified only as a command line. *(^against2(kind(empirical),prior-art(Kahneman)) ^psychology)*

**Falsifier.** sub-minute approvals correlating with later reverts more than refined packets.


---

## P-05 — The human's only development work is writing Renown documents, and his only review work is using finished apps and tools

**Status:** aspiration &nbsp;·&nbsp; **Confidence:** [0.4] &nbsp;·&nbsp; **Novelty:** [0.4,0.6] (midpoint 0.5) &nbsp;·&nbsp; **Provenance:** decisions-log &nbsp;·&nbsp; **Stated by:** Sarthak

**Relates:** g-11,g-16,r-24,p-20


**Statement.** Sarthak's only review and testing work is looking at and using final apps and tools; his only development work is writing Renown documents in VS Code, with Darksight as a later writing surface; everything else is agent-side; and progress is measured as distance from that two-role flow.


**Evidence.** DECISIONS.md line 156; progress/FORMAT.rn line 3; plans/PLAN_consumer-inversion_20260819.rn line 58 ("the demand queue IS his corpus").


**For:**

- programming has been called theory building since Naur, and intent-driven and behaviour-driven development both tried to make the human artefact a readable specification; making prose the only human development artefact, with drift classification pushing meaning changes back to the author, is the logical limit of that line. *(^for3(kind(philosophical),prior-art(Naur,Knuth)) ^software-engineering ^philosophy)*
- the board's rule that the remaining lane is always phrased as distance from the flow turns an aspiration into a measurable acceptance lens. *(^for2(kind(engineering),prior-art(progress-board)))*

**Against:**

- the snapshot records box fixes, ceremonies, rulings and rsync runs that are neither writing nor using; the count of non-Renown human interventions per week is the test, and it is not trending to zero yet. *(^against3(kind(empirical),prior-art(decisions-log)))*
- a human who only writes and only uses has surrendered review of how things are built; that is a theory of trust in agents, and the repository's own honesty labels say the agents are not yet contained. *(^against2(kind(philosophical),prior-art(Weizenbaum)) ^ai-safety)*

**Falsifier.** the weekly count of human-authored non-Renown edits and non-use interventions failing to trend toward zero.


---

## D-01 — Renown-realizable formal contexts have distributive concept lattices

**Status:** conjecture(derived) &nbsp;·&nbsp; **Confidence:** [0.6] &nbsp;·&nbsp; **Novelty:** [0.4,0.6] (midpoint 0.5) &nbsp;·&nbsp; **Provenance:** math-review &nbsp;·&nbsp; **Stated by:** Fable

**Relates:** r-01,r-28


**Statement.** Because every attribute extent of a Renown corpus is an up-set of a containment forest, and the up-sets of a forest form a distributive lattice under union and intersection, the concept lattices realizable by Renown corpora are a proper and characterizable subclass of all concept lattices; the characterization is open.


**Evidence.** Derivation: R-01 and R-28; renown-mathematical-review.md lines 96-100 and theorem item T8 at line 268.


**For:**

- Birkhoff's representation theorem identifies finite distributive lattices with down-set lattices of finite posets, and attribute extents that are up-sets of a forest are a special case with strong structure, so a characterization in terms of forbidden sublattices or forest dimension is plausible and would be a clean small theorem. *(^for3(kind(theorem),prior-art(Birkhoff,Ganter-Wille)) ^mathematics ^lattice-theory)*

**Against:**

- conjunctive extents across several tags need not be up-sets of one forest in any useful sense once modifiers and cross-document registries enter; the subclass may be too thin to carry the query language the project wants. *(^against2(kind(theorem),prior-art(Ganter-Wille)) ^mathematics)*

**Falsifier.** a characterization theorem, or a proof that the realizable class is all finite contexts.


---
