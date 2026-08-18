# Venture Analysis — Iteration 03

## BLUF

Do not put the guided-study product, Vibe Shell, or bshown inside the canonical Soverain2 stack. Do not merge their repositories. Soverain2 should own only domain-neutral, deterministic invariants that have proved useful across independent products; each product should consume those invariants through stable public contracts. A shared philosophy is not shared product-market fit.

Keep three commercial stories separate:

1. The current guided-study proposal—called Learn Haven in this review—is a high-touch productized service for Christian media networks. It may make money, but it is not yet a venture business. Its $15,000 five-study contract is underpriced once sales, rights, account management, and failed catalogs are counted. Charge $2,500 for a paid rights-and-launch audit and $25,000 prepaid for five studies.
2. Vibe Shell is already a distinct macOS product: plain-English folder automation with deterministic Rust validation, sandboxed execution on a disposable copy, exact diff preview, second consent, and undo. Its safety and buyer promise are coherent. Preserve them.
3. bshown is already a distinct Renown-native writing, evidence, memory, and collaboration product. “bash own” / “own bash” is a promising ambition for a bounded command surface, but it is not permission to turn bshown into an umbrella for every knowledge-work tool. The name already carries three writing-centered meanings. A fourth meaning creates explanation cost until users prove otherwise.

The least bad relationship is: Vibe Shell remains the product and repository; its existing core/provider/runner seams may become a versioned reusable engine after a second real consumer proves the contract; bshown may call that engine through a narrow adapter and import its receipts. Soverain may describe scopes and preserve provenance, but it must not claim that advisory Harkness enforcement replaces Vibe Shell's working deterministic controls.

## The canonical-stack admission test

A capability belongs in Soverain2 only if every answer below is yes:

- **Invariant, not workflow:** it expresses a domain-neutral rule about goal, substrate, criteria, method, or scope. “An action must be constrained and auditable” may qualify. “Turn this podcast into a four-week Bible study” does not.
- **Demonstrated reuse:** at least three independent products or teams need materially the same contract. Two products owned by one founder are evidence of architectural taste, not a market standard.
- **Deterministic boundary:** the core can state exact inputs, outputs, failure behavior, and conformance tests. Model judgment may propose work; it cannot become the enforcement theorem.
- **No buyer ontology:** the contract contains no lessons, ministries, manuscripts, podcasts, learners, creators, folder-cleanup recipes, or product UI state.
- **Public consumption:** products can use a versioned public export or protocol without deep imports, copied canonical types, or synchronized repository releases.
- **Net reduction in burden:** centralization removes more duplicated maintenance than it adds release coordination, migration risk, and blast radius.
- **Honest authority:** the implementation provides the guarantee advertised. A symbolic or advisory policy does not inherit the assurance of a Seatbelt sandbox by being adjacent to it.

If one answer is no, keep the capability product-local. If two consumers later converge, promote it to a reusable engine or library outside the kernel. Only after cross-product conformance and independent adoption should it be considered for the canonical stack. This three-step graduation rule—product, shared engine, primitive—prevents speculative abstraction from becoming permanent infrastructure.

The economic reason is severe. Every addition to the stack expands compatibility, documentation, support, and governance obligations for all consumers. Core code does not become a moat merely because several founder-owned products depend on it. A core becomes valuable when external products willingly accept its constraints because replacing it would cost more than integrating it.

## Vibe Shell, bshown, and Soverain by layer

| Layer | Owner now | Decision |
|---|---|---|
| Kernel primitive | Soverain2 | Harkness may express intended scope; Writ may preserve action history; Sprint may describe a generation/review method; Renown may annotate inspectable records. None of these should absorb “plain English to Rust,” folder previews, or transactional apply. |
| Reusable engine/library | Vibe Shell repository | Keep generation contracts, source validation, compiler boundary, capability manifest, sandbox runner, staged diff, transactional apply, and undo together. Expose a stable engine protocol only after bshown or another product actually needs it; do not copy the crates. |
| End-user automation product | Vibe Shell | Own provider setup, `doctor`, guided requests, review, history, consent, undo, macOS support, security claims, and the promise “safe folder automation for a nontechnical user.” |
| Writing/evidence product | bshown | Own Works, Artifacts, Anchors, Assertions, Threads, Showings, Partnerships, writer UX, and its Renown projections. Do not make an open-ended terminal the default writing experience. |
| Product integration | bshown adapter | Submit one bounded job and declared capabilities to the Vibe Shell engine; receive exact preview and run/apply receipt; bind that receipt to the affected Artifact version. Preserve two-step consent. Fail closed if the engine or contract is unavailable. |
| Brand | Separate | Keep Vibe Shell as the automation brand and bshown as the writing/evidence brand. Treat “bash own” / “own bash” as an internal product thesis or feature phrase until unaided buyer comprehension and paid bundle demand justify changing the promise. |
| Go-to-market | Separate | Sell Vibe Shell to operations teams with repetitive local-file work. Sell bshown to writers, researchers, and governed content organizations. Sell Learn Haven's service to one institutional Christian-media ICP. Do not combine funnels, pricing, or success metrics. |

The bshown integration should begin with one narrow task that already belongs in its workflow—for example, applying an approved deterministic transformation to selected transcript or source files. It should not begin with “run anything.” If the integration requires weakening Vibe Shell's source restrictions, network denial, disposable-copy run, exact preview, or second consent, the integration is invalid.

Vibe Shell's LLM reviewer remains explanation, not security. That distinction is commercially valuable because it is legible to a serious buyer and reduces false claims. Soverain can add inspectable scope declarations and provenance once verified public contracts exist, but today Harkness is advisory. Replacing the working validator/sandbox/apply boundary with a stack-shaped abstraction would increase liability, not reduce duplication.

## The Learn Haven commercial critique still stands

Iteration 02 correctly separated payer from beneficiary and removed commerce, community, and learner support. That rescued the proposal from a guaranteed-loss $99 creator offer. It did not create a venture company.

“Christian podcast network, ministry publisher, or denomination” is not one buyer. These organizations have different budget owners, rights chains, doctrine reviews, procurement calendars, and sales cycles. Start with Christian media networks that already sell curriculum and contractually control paid derivative rights. A feed owner is not necessarily a rights owner; guest releases, music, quotations, translations, and creator approvals can turn a five-catalog portfolio into five legal projects.

At the iteration-02 ceiling, five studies use 60 delivery hours. At $75 per hour plus $500 direct cost, delivery costs $5,000. Add an illustrative 40 hours of founder sales and procurement and 20 hours of account, rights, and launch management, and total labor plus direct cost reaches $9,500. The $15,000 contract then contributes $5,500, or 37%, before overhead. The $12,500 renewal has even less room for a difficult catalog or exception. That is consulting economics wearing software language.

Charge $2,500 for a rights-and-launch audit of five catalogs, one cited sample, the approval map, exclusions, and the launch plan. Credit it only when the buyer signs a **$25,000 prepaid five-study contract**. At a target of ten delivery hours per study, delivery is $4,250 including $500 direct cost. Even after the illustrative $4,500 of sales and account labor, the contract contributes $16,250, or 65%, before overhead. Measure every hour; do not defend the example if reality is worse. Renew at $20,000 only after the fifth study is below ten internal hours and the buyer supplies dated launches.

Do not add Vibe Shell or a bshown terminal surface to this 90-day offer. The beneficiary wants one browser flow and a guide. A local Rust tool, terminal metaphor, or generalized knowledge-work platform adds installation, training, security review, and support while doing nothing to prove that a network will buy studies. The stack should be invisible plumbing where it is genuinely ready.

## Smallest investable tests

### Learn Haven revenue test

- **Buyer:** head of digital products at a Christian media network already selling curriculum, with a named budget owner and documented paid-derivative rights over at least five solo catalogs.
- **Offer and price:** $2,500 paid audit, credited toward a $25,000 prepaid five-study contract.
- **Channel:** founder-led outreach to 20 fully qualified heads of digital products. Record budget owner, rights owner, doctrinal approver, legal reviewer, launch date, and signature authority before counting a prospect.
- **Pass:** two audits paid within 45 days; one converts within 30 days of audit delivery; at least four of five catalogs are rights-ready without new creator contracting; study five takes under ten internal hours; initial contribution margin including attributable sales and account labor is at least 60%; and a second buyer or $20,000 renewal pays within six months.

### Vibe Shell market test

- **Buyer:** operations lead at a 5–25 person, Mac-based podcast or media-production agency with recurring local folder work and no dedicated automation engineer.
- **Offer and price:** a $3,000 prepaid, 30-day assisted evaluation using the current Vibe Shell product on three real folder tasks, capped at ten hours of onboarding and support, with an option to continue at $6,000 per year per team.
- **Channel:** founder-led outreach to 20 qualified agency operations leads and a live demo against a disposable copy of one real workflow.
- **Pass:** two paid evaluations; at least one annual conversion; each team completes ten applied runs in 30 days, at least 80% without live rescue; users can explain capabilities, preview, and second consent; no unapproved mutation occurs; and measured time saved is at least five times support time.

Do not build bshown integration, a new shared engine API, or a combined brand to run either test. The existing product and a manual export of receipts are enough to learn whether anyone pays.

## Evidence that would change my mind

I would support promoting a Vibe Shell contract toward shared infrastructure if three independently shipped products use the same versioned capability-manifest, preview, apply, and receipt protocol for six months; conformance tests show identical fail-closed behavior; no product-specific concepts enter the contract; and shared maintenance demonstrably falls.

I would support making “bash own” / “own bash” central to bshown if at least 70% of ten target users can explain the promise without founder interpretation, at least five use the command surface weekly, and three buyers choose and pay more for the combined bshown offer than for Vibe Shell or the writing product separately. Wordplay is not positioning until the buyer repeats it.

I would consider a venture case only after two distinct acquisition channels produce at least ten paying organizations, software—not founder labor—delivers most recurring value, gross retention exceeds 90%, and a second product increases distribution or retention rather than merely reusing code. Until then, Soverain is ambitious infrastructure, Learn Haven is a potentially profitable service, Vibe Shell is an unvalidated but coherent product, and bshown is a separate product thesis.

## Kill criteria

Kill or redesign Learn Haven if fewer than two paid audits close after 20 qualified conversations; fewer than four catalogs per buyer are rights-ready; the first contract fails to convert; study five exceeds ten internal hours; fully loaded contribution falls below 60%; or no renewal/second buyer pays within six months. Preserve it as funded ministry work if beneficiaries love it but institutions will not pay.

Stop Vibe Shell expansion if fewer than two paid evaluations close after 20 qualified conversations; no team converts at $6,000 annually; repeated use misses ten applied runs per team; rescue or support consumes more than one-fifth of measured time saved; or users reject the workflow because they cannot understand the capability and consent model.

Kill the bshown integration if it needs open-ended execution, product-specific forks of the engine, copied Soverain types, synchronized repository releases, or any reduction in deterministic validation, sandboxing, preview, consent, and undo. Kill brand unification if users need the founder's etymology to understand what they are buying. Do not let spiritual resonance or technical elegance overrule evidence of confusion.

## Influence and acknowledgments

The user's request supplied the stack-versus-product question, the “bash own” / “own bash” ambition, and the requirement to make design influence inspectable. The Soverain README's five-coordinate process model and public-composition posture produced the kernel admission test; I adopted its separation of actor, scope, and provenance but rejected any inference that conceptual composability requires repository or product consolidation. The Renown specification's strict boundaries—deterministic core, caller-owned interpretation, named guarantees, and no borrowed semantics—directly produced the rule that Soverain may describe or record Vibe Shell operations without borrowing the sandbox's assurance.

The bshown README in the Mita repository showed that bshown already has a dense writer-specific kernel and three articulated brand meanings; that evidence caused me to reject immediate umbrella branding. Vibe Shell's README, decisions, and development status established that its LLM review is advisory, its deterministic controls are the real safety boundary, its macOS MVP is complete, and its internal crates already provide candidate seams; those facts caused me to preserve it as a distinct product and defer public engine extraction until a second consumer proves demand.

I adopted iteration 02's payer/beneficiary separation, browser-only creator experience, and refusal to sell community. I rejected its mixed institutional ICP, $15,000 price, and 90-day renewal standard as commercially weak. I also retained the strongest critique from the prior venture analysis and the preexisting iteration-03 draft: rights concentration may be fictional, procurement must be measured, and one custom contract proves consulting revenue rather than a repeatable channel. The missing local synthesis was consulted through the orchestrator's explicitly authorized published iteration-02 copy. Future agents should keep unresolved the empirical questions named here—external reuse, paid demand, unaided brand comprehension, support load, rights readiness, and enforceable Harkness assurance—rather than smoothing them into architectural consensus.
