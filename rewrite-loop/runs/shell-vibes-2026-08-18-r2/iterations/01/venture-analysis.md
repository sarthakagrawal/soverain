# Shell Vibes — commercially severe venture analysis

## Bottom line up front

Shell Vibes deserves continued first-class investment only if, within 90 days, at least 3 of 10 small software agencies pay $500 per month for a five-seat local “closeout gate,” at least 60% of invited users complete two verified repository closeouts in 30 days, and the product prevents or catches a consequential mistake in at least 20% of closeouts without any undisclosed privileged action; until then, it is an interesting safety prototype, not a fundable company.

The current draft is technically thoughtful and commercially overextended. It bundles five businesses: an agent safety layer, a Git worktree closeout tool, a shell tutor, a personal workflow system, and a user-modeling platform. No evidence in the bound inputs establishes urgent demand, a repeatable distribution channel, acceptable support economics, or a compounding moat for any one of them. “First-class product” is a portfolio decision, not customer validation. Renown, Mita, Moves, and the Soverain composition may improve the implementation, but buyers do not pay for an ontology.

Do not finance the broad vision yet. Finance one paid test of one painful job for one accountable buyer. If that test works, Shell Vibes can become a good vertical software business. It is not yet credible as a venture-scale business.

## The economic problem with the draft

### Willingness to pay is asserted, not demonstrated

The proposed individual price of $20–$40 per month sits in the worst part of the market: high enough to require recurrent, visible value, but too low to fund high-touch support for a security-sensitive developer tool. A novice who does not understand the shell may value rescue but have low frequency and high support needs. An intermediate user may have more frequency but can switch to an IDE agent, Git client, CI check, disposable branch, or manual review. The draft provides no evidence that safe closeout is frequent enough to retain either user.

The initial gate “8 of 20 pay” is also weak. Eight friendly pilot users can produce $160–$320 in monthly recurring revenue while consuming thousands of dollars of founder time. That is evidence of courtesy, not a business. Payment must come from a buyer with a budget and a measurable cost of failure.

### The buyer and user should be different in the first test

The best first buyer is the owner or engineering lead of a 5–25-person software agency that permits junior staff or non-engineers to use coding agents. The user is the person closing out generated work. The buyer carries the cost of broken builds, leaked secrets, unreproducible changes, and senior review time.

This is a stronger hypothesis than selling directly to novice hobbyists because an agency can attach money to the failure: assume one avoidable closeout incident or senior rescue costs 2–8 engineer-hours. At a loaded cost of $75–$150 per hour, one incident costs roughly $150–$1,200 before customer damage. A $500 monthly tool needs to prevent roughly one modest incident or save 3–7 senior hours per month to pay for itself. Those are assumptions to measure, not facts in the input bundle.

### Distribution is absent

“Vibe coders” is an audience description, not a channel. There is no evidence of search demand, a trusted brand, a community with purchase authority, an integration partner, or a product-led loop. A local security tool also asks users to install privileged-looking software and point it at valuable repositories; that raises acquisition friction.

The first channel should be founder-led outbound to 50 agency principals drawn from an existing trusted network or a tightly qualified list. The offer should be a paid operational-risk pilot, not a consumer launch. If 50 qualified contacts cannot produce 10 serious discovery calls and 3 paid pilots, adding a marketplace, learning system, or new metaphor will not fix distribution.

### Switching costs and moat are weak

Receipts, safe apply, and undo are useful features, but they can be copied or absorbed by IDE agents, Git clients, coding-agent vendors, and CI platforms. A Move is portable by design and therefore creates limited lock-in. The world model may increase personalization, but it also increases privacy burden and does not obviously improve the core safety outcome.

A plausible compounding asset would be a proprietary, consented corpus linking repository state, proposed changes, detected hazards, verification outcomes, reversals, and human adjudications across many closeouts. That could improve failure prediction and policy quality. Yet local-first operation, data minimization, client confidentiality, and user deletion rights appropriately constrain collection. The company must not quietly turn privacy promises into a data moat. Until customers explicitly contribute privacy-safe aggregate outcomes and those outcomes measurably improve detection, there is no demonstrated compounding moat.

### Implementation and support burden are understated

The product promises repository discovery, disposable execution, deterministic validation, capability brokering, sandboxing, diffing, conflict handling, backup, undo, explanation, pedagogy, personalization, data lifecycle controls, packaging, updates, and support. The bound evidence describes only a macOS arm64 MVP with deprecated and undocumented Seatbelt dependence. Cross-platform containment alone can consume a product roadmap. Repository-specific build systems and flaky tests will create expensive “inconclusive” cases precisely when users need certainty.

Assume a five-seat customer generates 20 closeouts per week and only 5% require 30 minutes of human support. That is 2.5 support-hours per customer per month. At a fully loaded support cost of $60 per hour, support consumes $150 of a $500 account before infrastructure, model calls, sales, and engineering. At a 10% exception rate it consumes $300. The pilot must measure this directly.

### Gross margin and liability are not product footnotes

Local execution can keep inference costs low, but human rescue, incident investigation, and environment-specific debugging can destroy software margins. Target at least 80% gross margin at steady state and require a credible path above 70% during pilots. At $500 per month, direct support, model, logging, and incident costs must remain below $150 per customer per month before the product is allowed to scale.

The words “safe,” “verified,” “prevent,” and “undo” create reliance. A failed rollback, secret disclosure, license violation, or destructive command could exceed years of subscription revenue. Before selling, svrn3 needs verified entity and contracting authority, terms allocating risk, privacy disclosures, subprocess/model-provider disclosures, retention defaults, security and incident-response ownership, update signing, support boundaries, and an end-of-life/export policy. The input bundle explicitly says these facts are unresolved. Sell no security guarantee that the current containment mechanism cannot prove.

### Founder-market fit is unknown

The materials show deep product and systems thinking. They provide no evidence that the founder has sold developer-security software, owns an agency distribution channel, has run production incident response, or can support heterogeneous customer repositories. This is not a character judgment. It is a diligence gap. Close it by having the founder personally recruit, onboard, and support the first ten accounts, then publish measured objections, support load, and loss reasons.

## Smallest investable offer

Sell **Shell Vibes Closeout Gate**, not the personal shell.

- **Buyer:** owner or engineering lead at a 5–25-person software agency using coding agents with junior developers, designers, operators, or client-facing builders.
- **Job:** before generated work reaches a shared branch, identify dangerous scope or dependency changes, run an allowlisted verification plan in a disposable environment, present the diff and uncertainty, and either apply with a receipt and bounded undo or refuse safely.
- **Offer:** five named seats, macOS arm64 only, Git repositories using one explicitly supported stack selected from customer interviews, local workspace processing, administrator-visible local/exportable receipts, and concierge onboarding.
- **Price:** $1,500 for a 30-day paid pilot, credited toward $500 per month for five seats for the following three months. No free pilot. Charge $100 per additional seat only after support economics are known.
- **Onboarding promise:** one supported repository and one real closeout completed with the team lead in 30 minutes; no promise of universal repository compatibility.
- **Channel:** founder-led outbound and referrals to 50 qualified agency principals. Use the cost of senior rescue and client-delivery risk as the message. Do not lead with Renown, Rust, “AI that knows you,” or Schelling points.
- **Proof:** lower senior rescue time and fewer unsafe or unverifiable merges, while keeping completion time and support burden acceptable.

This is the smallest offer I would consider investing in because it has a budget owner, a repeated operational checkpoint, a calculable return, and a path to team policy. It is still a hypothesis.

## Do now, do later, do never

### Do now

Support one platform and one or two repository archetypes. Implement scope/path checks, destructive-operation refusal, secret and permission boundaries, dependency/install/network refusal, exact capability disclosure, disposable execution, honest verification states, staged diff, stale-state conflict detection, explicit apply, receipt, backup, and tested bounded undo. Show the literal commands and why each check ran. Export a machine-readable and human-readable receipt.

Keep generated Rust, model review, and explanations behind the same invariant boundary: generated code proposes; deterministic validation rejects; the broker grants only approved capabilities; the sandbox limits execution; the disposable copy exposes effects; verification reports passed, failed, not-run, or inconclusive; the user separately approves application; a conflict check protects current state; transaction, backup, receipt, and rollback finish the operation. Model review is advisory. Rust typing is representation, not proof of intent. Harkness is advisory until native enforcement is verified.

### Do later, only after the paid wedge passes

Add team policy templates, additional operating systems, more repository archetypes, CI or pull-request integrations, administrator reporting, and reusable Moves. Test teaching as a retention or support-reduction mechanism. Test sparse Mita calibration only after the core workflow retains users without it. Consider product-led individual pricing only if team users independently request personal licenses.

### Do never

Never let personalization expand permission, lower risk classification, suppress warnings, skip preview, bypass approval, alter telemetry consent, or imply psychological truth. Never infer protected or high-sensitivity traits for this job. Never claim universal containment, guaranteed safety, guaranteed correctness, or guaranteed rollback. Never use undisclosed customer code or personalization data to build a moat. Never make a user accept profiling to obtain core safety.

## V1 safety and privacy contract

V1 must prevent or stop on scope/path/intent mismatch, symlink escape, undisclosed out-of-scope writes, destructive or irreversible operations, secret reads, network or exfiltration attempts, surprise dependencies and install scripts, direct unbrokered subprocesses, stale-state application, unreviewed Git effects, false claims of successful verification, missing receipts, and untested rollback.

V1 should detect and explain, but may refuse rather than repair, environment drift, flaky checks, generated junk, insecure application defaults, excessive abstraction, and unsupported build systems. Supply-chain evaluation beyond blocking new downloads belongs later. Autonomous dependency repair, broad vulnerability scanning, deploy, commit, push, and pull-request creation are out of scope.

Workspace content and personalization remain local by default. Any remote model transfer must be itemized before consent by data category and provider. Logs need bounded retention and redaction. A user can inspect, correct, export, pause, and delete personalization without losing closeout safety. A decline must not degrade warnings or execution controls. Security-relevant receipts may need contractual retention for the business buyer; that team record must be separated from the personal world model and disclosed before use.

One undisclosed read, write, network call, dependency installation, permission escalation, or irreversible application is a release-blocking incident. A disclosed but incorrectly classified privileged act is also a failure.

## Renown, Mita, and the personal abstraction

For the paid wedge, Renown should hold evidence-addressed facts: exact user statements, repository observations, action and check outcomes, provenance, confidence, contradictions, adjudications, versions, and actor identity. Product-local code may derive preferences about wording, explanation depth, tool choice, and suggested workflow. It must not convert those observations into personality, mental-health, political, religious, financial, or other sensitive claims. Renown is the evidence substrate, not a profiler.

The Mita flow should remain sparse and experimentally separable from safety:

`completed closeout evidence → product-local candidate proposition → sealed wording and evidence references → user sees statement without confidence → True / Partly / Wrong or direct correction → immutable response → successor proposition → optional evidence/confidence inspection → export, pause, or deletion`

Trigger at most once after a meaningful successful closeout and no more than once per seven days during the pilot. Randomize eligible accounts between calibration on and off, with consent, to test whether it changes 30-day repeat use, correct Move reuse, support time, or mechanics comprehension. Stop the interaction if fewer than 20% answer after three eligible prompts, if more than 10% disable it citing annoyance or intrusion, or if the treatment arm improves none of those outcomes by at least 10% relative. Small pilot samples will not establish statistical certainty; this threshold is a directional gate for whether to spend more.

A **Move** may be introduced only after the base closeout wedge passes. Its minimum schema is:

- stable ID, human name, author, version, status, and supersession link;
- typed inputs and outputs;
- repository and current-state preconditions;
- exact capability envelope and risk class;
- ordered action graph and literal command/Rust explanation;
- asserted postconditions and verification plan;
- preview, approval, receipt, backup, and rollback policy;
- evidence spans, source interactions, confidence, and contradiction state;
- correction history, disable/delete/export controls, and revocation reason.

Every run revalidates current state and reacquires consent. A Move is not authority. Measure whether it reduces median closeout time without increasing safety exceptions or comprehension errors. If users do not deliberately reuse or edit Moves, delete the feature rather than preserving an ontology nobody buys.

## MVP journey

1. The team lead installs the signed macOS build, selects one supported repository, sees explicit local/remote data handling, and runs a preflight.
2. The user states a bounded closeout outcome. The product returns the proposed touch set, prohibited operations, checks, capabilities, and unsupported assumptions.
3. The user approves capabilities. Execution occurs in a disposable copy under the broker and available sandbox boundary.
4. The product shows exact activity, diff, verification states, uncertainty, and literal shell equivalents.
5. The user approves or refuses application. The product checks for concurrent changes, applies transactionally, and produces a receipt and tested undo path.
6. The team lead records whether the closeout prevented a mistake, saved review time, created support work, or failed to complete.

No world model or Move is needed to prove this journey. Adding them before repeat usage is known confounds the commercial test.

## Commercial gates and fastest honest test

Run a 90-day test in three stages.

**Days 1–14: demand.** Contact 50 qualified agency principals. Require at least 10 discovery calls, 5 observed closeout sessions, and 3 signed $1,500 pilots. Record the buyer's last relevant incident, frequency, hours lost, existing workaround, purchasing authority, and reason for refusal. A verbal expression of interest does not count.

**Days 15–45: delivery.** Onboard the 3–5 paid design partners. Across at least 50 real closeouts, require at least 70% to reach an honestly verified or explicitly inconclusive result within 15 minutes, at least 60% of invited users to complete a second closeout within 30 days, and at least 20% of closeouts to catch a buyer-validated consequential issue or save at least 30 minutes of senior review. Establish the baseline from the preceding four weeks or matched work reviewed by the same lead.

**Days 46–90: economics.** Require at least 3 customers to convert to $500 monthly plans, at least 2 to renew once, monthly logo retention of at least 80% during the observable period, direct cost below $150 per account per month, fewer than 30 minutes of human support per 20 closeouts, and no more than 5% of supported closeouts abandoned because the product cannot resolve an in-scope environment issue. These are early gates, not mature cohort proof.

Also require zero undisclosed privileged actions, zero uncontained secret exposures, 100% receipt production for applied changes, 100% successful rollback in a pre-release destructive test suite, and at least 95% successful rollback for customer-initiated eligible undos. Any rollback failure must be disclosed and investigated; “bounded undo” must name what is not reversible.

The learning claim passes only if repeat users improve by at least 20 percentage points on a preregistered, task-specific mechanics check without taking materially longer to finish. The privacy claim passes only if all exported records match documented data flows, deletion removes the promised data, pause stops new personalization, and an independent audit finds no undisclosed source or inference class before any “knows you” marketing.

## Falsifiable kill criteria

### Kill the current paid wedge

Stop selling Closeout Gate if any of the following occurs:

- fewer than 3 of 50 qualified prospects buy the $1,500 pilot after the pitch and onboarding are revised once;
- fewer than 60% of invited users complete a second real closeout within 30 days;
- fewer than 20% of closeouts catch a buyer-validated consequential issue or save 30 minutes of senior review;
- fewer than 3 pilots convert to $500 per month, or fewer than 2 renew once;
- direct delivery cost remains above 30% of revenue after two workflow revisions;
- more than 5% of supported closeouts are abandoned for in-scope compatibility reasons;
- a severe invariant fails once: undisclosed privileged action, secret exfiltration, out-of-scope write, irreversible application represented as reversible, or concealed uncertainty;
- svrn3 cannot establish the legal, privacy, security, signing, incident, support, and end-of-life commitments required to sell responsibly.

### Narrow rather than kill

Narrow to a productized consulting practice if customers pay for founder-led closeout review but software usage does not repeat or support cannot fall below 30% of revenue. That could make the founder real money: for example, five clients paying $3,000 per month produce $180,000 annual revenue, but this is a services business unless delivery decouples from founder hours.

Narrow to a developer tool or SDK if sophisticated teams value the deterministic broker, receipts, or rollback but reject the novice UI and pedagogy. License the safety layer only if buyers pay and integration support is bounded.

Kill personalization if it does not improve repeat use, correct reuse, comprehension, or support cost by the stated directional threshold, or if privacy/audit burden exceeds the resulting gross profit. Preserve the safe closeout product without it.

### What would make this venture-scale

Evidence that could change my mind is not a beautiful architecture. It is 12-month net revenue retention above 110%, gross margin above 80%, payback on acquisition below 12 months, expansion from users to enforceable team policy, and a credible route to at least $100 million in annual recurring revenue. At $500 per month, that requires about 16,700 accounts before expansion; at $20 per month, it requires about 417,000 subscribers. Neither path is supported by the current evidence.

A venture case becomes plausible if the closeout gate becomes a required control point across agencies and software teams, outcome data improves hazard detection without violating privacy, accounts expand materially through seats and policy, and distribution becomes repeatable beyond the founder. Until then, fund it from pilots, revenue, or a tightly capped validation budget—not from a platform narrative.

## Brand and metaphor decision

“Shell Vibes” may be tested as the product name, but it risks sounding recreational where the buyer needs operational trust. Measure unaided comprehension and purchase intent against a plain descriptor such as “Closeout Gate.” “Schelling point” is founder poetry and an internal design metaphor, not a customer promise. It explains neither the job nor the return and should be cut from acquisition, onboarding, and pricing copy unless customer research independently uses or understands it.

## Influence and acknowledgments

The human request fixed the Shell Vibes name, first-class Soverain status, `svrn3` management, Renown-backed correctable world modeling, the Mita interaction, and the requirement to examine the Schelling-point idea. I treated those as inherited product constraints, not as proof of legal status or demand. The human also asked for commercial severity, quantified assumptions, a smallest investable offer, and falsifiable kill criteria; those requirements caused me to replace the draft's individual willingness-to-pay test with a paid agency-buyer test and explicit unit-economics gates.

The digest-bound current draft supplied the closeout wedge, five guardians, execution boundary, Move concept, privacy firewall, journey, and preliminary metrics. I adopted its deterministic safety boundary and privacy invariants; I rejected its simultaneous investment in closeout, teaching, Moves, and personalization before retention is proven. The bound question brief supplied the required decision surface and non-negotiable safety invariants. The bound design rationale supplied the separation between canonical Renown evidence and product-local interpretation. The bound source register supplied the limited macOS arm64 implementation evidence, advisory Harkness status, deprecated/undocumented Seatbelt constraint, Mita/bshown evidence discipline, and the absence of verified `svrn3` governance facts.

My own decisions are the agency buyer, $1,500 paid pilot, $500 monthly five-seat price, founder-led 50-account channel test, staged 90-day gates, support and gross-margin thresholds, and recommendation to defer Moves and personalization. These are falsifiable commercial hypotheses, not inherited consensus. I consulted no sibling worktree, other branch, other SOUL file, external source, or private reasoning artifact. Unresolved questions for the next iteration are whether the founder has a trusted agency channel, which single repository archetype has the highest costly-failure frequency, what containment boundary can be sold honestly after Seatbelt, what insurance and contractual limits are feasible, and whether any customer will pay before the broader personal-shell vision exists.
