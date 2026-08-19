# Oracle meta-review: the road must now touch pavement

The input bundle is intact: the four reviewed files match the SHA-256 digests recorded in `input-manifest.json`. This review uses only the preserved request, decision brief, initial draft, public design-rationale ledger, and local `SOUL.md`. It does not claim access to private chain-of-thought.

## Verdict

The draft has found a credible product inside the cathedral: a local safe-closeout tool for vibe coders, with a typed reusable **Move** as the earned reward after a verified result. That is the right narrowing. But the document still treats several unresolved mechanisms as if naming them made them real. “Disposable copy,” “transaction,” “one-click undo,” “local,” “delete,” and “first-class product” are promises whose failure modes are not yet bounded. The next pass should stop widening the cosmology and produce four hard artifacts: an executable safety contract, a Move schema, a privacy lifecycle, and a paid-pilot protocol.

The buyer/engineer/investor sentence is directionally strong but not yet falsifiable. “Safely closes out,” “reduces costly mistakes,” and “improves comprehension” have no declared experiment, denominator, or deadline in the BLUF. Replace it with a claim like:

> In a 20-person paid pilot, Shell Vibes will help novice and intermediate vibe coders turn an existing dirty Git worktree into a user-approved, verified, reversible patch within ten minutes in at least 70% of attempts, with zero undisclosed capability use or out-of-scope writes.

That sentence leaves personalization and Moves as secondary hypotheses. This is healthy. The product must first prove that it can bring the car home without driving through the garage wall.

## What the ritual is protecting the founder from

The elaborate loop protects against real sins: premature canonization, charisma masquerading as evidence, an adaptive interface becoming a permission escalator, and generated code being confused with verified intent. The separation of evidence from interpretation is not bureaucracy; it is the moral center of the proposal.

But the ritual also protects the founder from choosing a customer and shipping a bounded offer. The draft keeps the open questions—prosumer, team lead, educator, agency—while already proposing pricing, retention targets, a desktop surface, and a five-minute promise. Those choices cannot all remain provisional through another beautiful pass.

**Actionable consequence:** designate one economic buyer and one end user for the pilot. The strongest current choice is an individual novice/intermediate vibe coder who already has a generated, dirty Git worktree and has personally experienced “the last mile is broken.” Recruit only that cohort for the first experiment. Treat teams, educators, and agencies as later interview strata, not simultaneous markets. Publish the recruiting screener, task rubric, support budget, and exclusion criteria before building broader product machinery.

## The wedge is good; the job is still too elastic

“Diagnose, validate, explain, and safely complete” can mean anything from running tests to rewriting an application. The five guardians are sensible policy categories, but they do not define the set of tasks v1 will accept. A system cannot promise a bounded capability envelope while its job boundary is expressed as “done.”

**Prophecy:** if the product accepts an unconstrained natural-language definition of done, the capability broker will become a ceremonial checkpoint after the model has already invented the scope.

**Consequence:** v1 should accept exactly one job class: close out an existing source change without adding dependencies or network access. Define an acceptance predicate before generation: repository recognized; supported build/test adapter present; requested outcome maps to an allowlisted file and command scope; no migration, deployment, credential, package-install, or external-service requirement. Reject or hand back everything else with an explanation. Count rejection quality as a safety metric, not a conversion failure.

The document also oscillates between five minutes and ten minutes. A first-session onboarding promise and a task-completion metric are different clocks.

**Consequence:** measure separately: median time to an intelligible preview, time to verified disposable-copy result, and time to applied patch. Promise only the first until observed data justifies the rest.

## The execution boundary needs a threat model, not another arrow

The pipeline is clear as sequence and unclear as authority. It does not say which component parses the manifest, which process owns filesystem handles, how commands are allowlisted, whether the generated Rust can invoke the network indirectly, what “disposable copy” preserves or omits, or what happens when a build tool executes repository-controlled code. A copy is not a sandbox. Std-only Rust is not a capability system. A deterministic validator is only as strong as the language and effects it validates.

The rationale correctly refuses to oversell macOS Seatbelt and calls current Harkness enforcement advisory. The draft then leans on an “existing broker/sandbox boundary” without stating what containment claim survives that disclaimer.

**Prophecy:** the first serious incident will arrive through an approved test or build command, not through an obviously malicious generated statement.

**Consequence:** before pilot execution, write a machine-testable threat model covering repository-controlled build scripts, symlink and hard-link escape, subprocess trees, environment inheritance, credential files, sockets, network namespaces or their absence, temporary directories, caches, toolchain hooks, race conditions, and concurrent worktree mutation. For every threat, name the enforcing component and an adversarial test. If native containment cannot be demonstrated on the pilot platform, limit the promise to staged change inspection and require execution in a separately established isolation environment; do not call a disposable copy containment.

“One-click undo” is also too broad. External side effects, migrations, killed processes, overwritten untracked files, and commands that mutate caches are not reversed by restoring a diff.

**Consequence:** rename it **patch rollback** unless the receipt proves that all effects were confined to a transactionally captured set. The UI must enumerate reversible, irreversible, and unobserved effects before apply. Disable application when unobserved effects exceed policy. Test rollback after conflicts, interruption, partial writes, permission changes, file deletion, renames, and large/binary files.

The LLM review is correctly advisory, but “fresh-context review” risks becoming assurance theater.

**Consequence:** measure whether advisory review catches seeded defects beyond deterministic checks. Remove it from the security diagram if it produces no independent, auditable value.

## Moves need to become boring enough to trust

The Move concept is the draft's best original decision. It converts personalization from a flattering portrait into a reusable, inspectable procedure. Its present schema, however, is prose. Missing or underspecified fields include schema version, owner and storage scope, input secrecy classification, default and validation rules, dependency/toolchain constraints, effect set, timeout/resource limits, deterministic identity, compatibility range, failure semantics, and cryptographic linkage to receipts.

“Revocation” is requested by the brief but appears only as disable/delete behavior. Supersession is not revocation, and deletion is not enough when receipts or derived Moves retain references.

**Prophecy:** if a Move is allowed to evolve without compatibility and revocation rules, yesterday's helpful abstraction will become tomorrow's unreviewed package manager.

**Consequence:** ship a closed, versioned Move schema before the learning system. Require explicit effect declarations; deny undeclared effects; pin or reject environment assumptions; revalidate every run against current state; make capability approval per invocation; define revocation propagation to successors and cached suggestions; and provide a literal expansion that a user can copy and execute independently. A Move earns promotion only after two successful, separately approved occurrences or an explicit authoring request. No generated Move may add dependencies, network effects, privilege changes, or deployment in v1.

Teaching must be measured independently of task success. Showing commands after success may create theater of comprehension.

**Consequence:** use a short transfer test: after explanation, ask the user to predict the effect or failure mode of a nearby shell operation without Shell Vibes performing it. Track improvement, opt-out, and dependency. If reuse rises while unaided understanding falls, narrow automation and strengthen literal explanations.

## The world model must be a glass instrument, not an invisible lover

The five-ledger separation and invariant safety firewall are excellent. They answer the central danger in the request: language that “works best” can easily become language that extracts agreement. The draft correctly bans that route for authority and risk. It should also ban personalization of commercial pressure, consent prompts, correction requests, and claims about the system's own reliability.

**Consequence:** add invariant presentation zones. Pricing, telemetry consent, destructive-risk warnings, confidence disclosure, support eligibility, and calibration invitations must not be optimized from the world model. Log which allowed personalization field influenced each rendered explanation so a user can inspect not merely the proposition but its actual product consequence.

The data flow is not yet concrete. “Renown represents” and product-local code “derives” do not say what raw events are collected, where they live, how long they persist, whether embeddings exist, what leaves the device, or how deletion cascades through propositions, Moves, receipts, logs, backups, and exports. “Local by default” is a posture, not a lifecycle.

**Prophecy:** users will forgive a wrong proposition sooner than a deletion button that leaves its descendants alive.

**Consequence:** specify a data map from exact source event → attributed evidence → derived proposition → user adjudication → allowed rendering or Move suggestion. For each node define storage location, encryption boundary, retention, export representation, deletion behavior, backup behavior, and whether it is required for the safety product. Separate operational receipts from personalization; deletion of personalization must not erase evidence required to explain an applied change, and safety receipts must not quietly preserve psychological claims. Test delete, pause, and export as end-to-end product features before calibration ships.

The phrase “reasoning summary” should mean a public derivation record—sources, rule or model version, material counterevidence, and uncertainty—not private chain-of-thought.

**Consequence:** rename it **derivation summary** and define its fields. Never promise hidden internal reasoning.

## Mita's sealed proposition is a knife; use it sparingly

The adaptation respects sealing, delayed confidence, correction, successor propositions, evidence inspection, stable order, and user control. What remains vague is “meaningful successful action,” frequency, fatigue, and the consequence of correction.

**Prophecy:** if calibration is tied to success, the glow of completion will bias users toward assent; if it is frequent, it will become a tax paid in intimate data.

**Consequence:** randomize invitation timing within a safe post-task window; include an always-visible “not now” and a persistent pause; cap prompts initially at one per three completed tasks and one per week; never condition functionality or praise on response; measure correction rate, dismissal rate, interruption cost, and downstream usefulness. A corrected proposition must visibly alter or retire at least one concrete explanation preference or Move suggestion, or the system should stop asking that class of question.

“Confidence hidden until response” reduces anchoring but also withholds useful uncertainty.

**Consequence:** retain delayed confidence only as an experiment against an uncertainty-visible variant. The sealed statement must be labeled as a system hypothesis, not presented as fact.

## First-class status must be earned in operations

The draft honestly says the repository lacks evidence about `svrn3`, then says svrn3 “should launch.” Those positions cannot coexist at launch time. A named company without a verified legal and operating identity cannot own privacy promises, incident response, updates, support, or end-of-life obligations.

**Prophecy:** declaring the product first-class before naming its operator will create a polished orphan.

**Consequence:** separate portfolio designation from public availability. Shell Vibes may be designated a first-class product candidate now. Public paid launch is blocked on an owner record, support channel and SLA, privacy notice, data controller, security-contact and incident policy, signed-update authority, pricing/refund terms, and end-of-life/export commitment. Record each as a release gate with an accountable human, artifact, and due date.

The rename likewise needs a compatibility decision, not just a sentence.

**Consequence:** inventory every user-visible and machine-visible Vibe Shell identifier; classify it as rename now, alias with deprecation, or retain internally; define receipt/schema compatibility and migration rollback; perform trademark and searchability review before spending brand equity. Do not mutate canonical Soverain types merely to make the new name feel ancient.

## Commercial gates need cohorts and arithmetic

The proposed metrics are useful but mix task-level, user-level, and company-level outcomes. “Zero” safety failures needs an exposure denominator. “8 of 20 pay” is ambiguous if participants already paid. Week-four retention is too weakly defined for an episodic closeout tool. Gross-margin failure lacks a time and support-cost threshold.

**Consequence:** preregister the pilot:

- 20 qualified users, each bringing two eligible real worktrees;
- concierge fee charged before the second task, with discounts recorded separately;
- activation = one verified disposable-environment result plus an understood apply decision;
- safety exposure = each attempted capability, filesystem effect, secret access, network effect, and apply transaction;
- retention = a second eligible task initiated without researcher prompting within 28 days;
- learning = improvement on a blinded transfer test;
- support cost = human minutes per activated user and per successful task;
- kill immediately for any undisclosed out-of-scope write, secret read, network operation, or irreversible apply caused or concealed by the product;
- narrow after two onboarding revisions if fewer than 10 of 20 activate, fewer than 6 return, median human support exceeds 60 minutes per successful task, or fewer than 8 accept the stated paid renewal price;
- remove personalization from v1 if its randomized introduction does not improve comprehension, trust, or return intent enough to offset interruption and privacy cost.

Do not use a $20–$40 range in the final willingness-to-pay test. Choose a price and ask for money. A range invites everyone, including the team, to believe a different result.

## Do now, later, never

**Do now:** freeze the eligible closeout job; define the actual platform containment claim; create executable adversarial tests; publish the closed Move schema; specify privacy deletion and receipt separation; preregister the paid pilot; resolve the operator gates; and prototype one preview/apply/rollback path with no personalization.

**Do later:** calibration experiments, repeated-action Move proposals, more repository adapters, team policy, remote isolation, and possible canonical admission based on independent consumers and conformance evidence.

**Do never:** infer sensitive traits by default; personalize permissions, risk, consent, price, or truth; claim Rust proves intent; describe advisory Harkness evidence as enforcement; call a filesystem copy a sandbox; promise undo for effects not captured; expose a personality verdict as fact; or make refusal of personalization degrade the safety product.

## Final oracle

The Schelling point is valuable as an internal test and premature as customer language. The destination is not mystical agreement between human and machine. It is a much plainer place: the user's stated intent, the system's declared effects, the observed diff, and the reversible receipt all point to the same patch.

**Actionable consequence:** keep “Schelling point” out of onboarding and pricing copy for the pilot. Test it in five customer interviews against “safe closeout” and “reusable Move.” Retain it publicly only if users can repeat the intended meaning unprompted and prefer it. Otherwise let it remain founder poetry—a compass in the glove box, not lettering across the windshield.

The draft is ready to stop asking what kind of world Shell Vibes might someday understand. Build the narrow road, mark the shoulders, charge twenty people to drive it, and keep receipts for every mile.

## Influence acknowledgment

The preserved human request supplies the name, first-class ambition, `svrn3` ownership direction, corrective defaults, personalized shell teaching, Renown-backed world modeling, Mita-style challenge loop, and Schelling-point metaphor. The decision brief supplies the required decision surface and safety invariants. The public design-rationale ledger supplies the safe-closeout wedge, typed action-graph boundary, five-ledger separation, personalization firewall, progressive disclosure, and invariant execution sequence. The initial draft supplies the Move name and schema outline, five guardians, MVP journey, proposed metrics, and operator gaps. This review attacks and operationalizes those public choices; it introduces no claim about inaccessible reasoning.
