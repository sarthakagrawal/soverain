# Commercially severe venture witness: Shell Vibes

## Bottom line up front

If, within 45 days, Shell Vibes cannot turn 30 qualified agency-owner conversations into 5 organization-paid $1,000 design-partner pilots whose users complete 20 supported closeouts with at least 15 independently verified rescues avoided and no severe safety incident, the agency closeout thesis is false enough to stop—not “early.”

The current draft is not yet venture-fundable. It is a careful product specification attached to an unproven buyer hypothesis. Its safety architecture is more credible than its demand model; its metrics are more numerous than its evidence; and its proposed personalization is premature. The likely near-term outcome, if customers pay, is a useful high-touch software-enabled service. That could make the founder money. It is not yet evidence of a venture-scale company.

The smallest investable offer is **Shell Vibes Closeout Control**, sold to the owner or engineering lead of a 3–20 person software agency: $1,000 upfront for 10 eligible AI-assisted change closeouts over 30 days, one repository archetype, up to three users, local-only workspace processing, and a weekly evidence review. It does not write features, deploy, access secrets, install dependencies, or support arbitrary repositories. The fastest honest test is to sell this offer before extending the product.

## What the draft gets right—and why that is not enough

The draft correctly narrows the job to the dangerous last mile of an already-generated change. It identifies a plausible economic pain: senior people rescuing work that appeared almost finished. It refuses cheap prosumer pricing, distinguishes product support from engineering labor, gives approvals exact scope, and does not pretend that Rust, model review, Seatbelt, or Harkness proves intent. Its Closeout Preview and Closeout Packet are concrete outputs rather than platform language.

Those are necessary design decisions. None proves a market.

The central unsupported leap is from “AI-generated changes fail in recognizable ways” to “small agencies will buy a separate local desktop closeout product, alter their workflow, and keep paying.” Agencies already have substitutes: senior review, Git and IDE tooling, CI, coding-agent review, checklists, client-margin absorption, and simply accepting defects. These alternatives may be bad, but they are already embedded. Shell Vibes must beat their combined switching cost, not merely be safer in isolation.

The draft also mixes three products:

- a deterministic local change-control system;
- a teaching product for less-experienced operators; and
- a personalized world-model product with reusable Moves.

Only the first has a credible initial budget owner. Teaching can improve adoption, but buyers rarely purchase “progressively more capable” unless it reduces measurable labor or incidents. Personalization is an expensive privacy and product-complexity hypothesis with no demonstrated contribution to purchase or retention. It should not be in the paid v1 critical path.

## The smallest investable offer

Sell **Shell Vibes Closeout Control**, not a broad safe-shell platform.

**Buyer:** owner or engineering lead at a 3–20 person agency with at least 10 AI-assisted client changes per month, at least two people producing those changes, and at least two documented rescue events in the prior 30 days.

**User:** a junior or intermediate operator whose changes currently require senior closeout help.

**Job:** determine whether one already-generated local Git change is ready to hand off, and if not, expose the blocking evidence without causing additional damage.

**Offer:** $1,000 paid upfront for 10 eligible closeouts in 30 days, one supported repository archetype, three named users, installation, and a weekly 30-minute evidence review. No automatic renewal. After the pilot, offer $750 per month for 30 eligible closeouts. Price additional closeouts at $25 only after support cost is understood.

**Onboarding promise:** on a prequalified repository, show a useful Closeout Preview within 10 minutes and complete or reject the first closeout within 30 minutes. The draft's five-minute preview and 15-minute full closeout targets are attractive but unsubstantiated; they should be stretch goals, not sales promises, until observed in at least 20 sessions.

**Delivered artifact:** a Closeout Packet binding the stated goal, base state, exact diff, declared capabilities, checks run and skipped, observed results, unresolved warnings, approval, apply status, and bounded undo description.

**Channel:** founder-led outbound to one narrow community where agency owners already discuss AI-assisted delivery—preferably a named agency operator, fractional CTO, or development-shop network willing to make warm introductions. “Founder-led outreach and one partner channel” is not a channel strategy. Before scaling, one source must produce at least 3 paying accounts from no more than 15 qualified introductions.

This offer is investable only as a small proof round or founder-funded experiment. Institutional venture investment should wait.

## Quantified commercial assumptions

These are hypotheses, not facts from the staged evidence:

| Assumption | Required value | How to falsify it |
|---|---:|---|
| Qualified agency rescue frequency | at least 2 material rescues/month | reconstruct the previous 30 days from tickets, commits, messages, and invoices |
| Fully loaded senior rescue cost | at least $150/hour | buyer supplies salary/contract rate and actual time |
| Avoidable time per rescue | at least 2 hours | compare counterfactual with observed closeout evidence; buyer signs off |
| Addressable monthly pain | at least $600/account | rescue frequency × avoidable hours × loaded rate |
| Pilot willingness to pay | at least 5 of 30 qualified conversations pay $1,000 | signed payment, not letters of intent or discounts contingent on features |
| Workflow eligibility | at least 50% of candidate changes fit v1 without secrets, installs, network, deployment, or unsupported repository behavior | log every screened-out change and reason |
| Product substitution | at least 75% of supported closeouts need no founder judgment | meter every intervention and classify cause |
| Verified value | at least $1,500 of buyer-acknowledged rescue/delay value per pilot month | weekly buyer review tied to specific closeouts |
| Renewal | at least 4 of 5 pilots renew at $750/month; at least 3 remain paid at day 90 | collected cash with no bundled consulting |
| Variable cost | at most $150/account/month at renewal | include compute, support, signing/distribution, incident reserve, and founder labor at $150/hour |
| Early gross margin | at least 80% at $750/month | revenue less all variable delivery cost |

The draft's $500 monthly price creates a weak value story. If the product reliably prevents even two senior rescues, $750 should be easy; if it cannot, $500 will not repair retention. A $500 price with 25 closeouts also leaves only $20 of revenue per closeout before fixed allocation, while the product carries security, support, signing, and incident obligations. Charge enough to discover whether the pain is real.

## Do now, do later, do never

### Do now

Support one macOS arm64 configuration, one repository archetype, one local worktree, one proposed change, and one closeout at a time. Detect or reject scope/path mismatch, stale or dirty state, undeclared path access, destructive commands, dependency changes, network or shell use, secrets-bearing files, missing or failed required checks, permission changes, ambiguous apply state, and missing receipt or rollback information.

Use the current boundary:

`stated goal + pinned state → proposed constrained Rust plan + capability manifest → deterministic validation → explicit grant → disposable-copy execution → observed commands/checks/diff → advisory review → preview → exact approval → fresh-state conflict check → transactional local apply → receipt + bounded undo`

Generated Rust and model review remain proposals. The validator and capability broker enforce the supported boundary. Sandboxing is defense in depth. The human approves one exact result. No component may convert ambiguity into authority.

Instrument eligibility, time to preview, time to disposition, interventions, false blocks, escaped defects, buyer-verified rescue value, and support minutes from the first pilot. Without this event ledger, the commercial claims cannot be audited.

### Do later

Add Linux, additional repository adapters, team policy, pull-request preparation, CI integration, approved dependency workflows, and aggregated risk learning only after 10 paying customers have renewed twice, at least 300 closeouts have completed, gross margin exceeds 80%, and severe incidents remain zero.

Test literal shell teaching as a measured layer after closeout utility works. A retained cohort should improve a blinded mechanics/risk-prediction score by at least 20% over a matched control without slower closeout or lower renewal.

Test Closeout Moves only after at least 100 materially repeated workflows reveal a stable pattern. Require a 20% reduction in median closeout time with no reduction in comprehension, check completion, or safety.

Test Mita-style proposition feedback only as an opt-in experiment with a holdout. It earns product status only if it improves a commercial or safety outcome, not merely response rate.

### Do never

Never silently access sibling repositories, transmit workspace contents, retrieve secrets, invoke an unrestricted shell, install arbitrary software, push, merge, deploy, or claim correctness. Never let personalization expand permissions, reduce validation, suppress warnings, weaken approval freshness, change retention or price, or infer sensitive traits. Never market deprecated macOS Seatbelt behavior or advisory Harkness policy as a durable containment guarantee.

## Safety and privacy contract

The contract must be short enough to sell and strict enough to survive an incident:

1. Workspace contents remain local in v1. Any future transmission requires a separate, exact preview and consent.
2. Generated code and model review cannot authorize execution or apply.
3. The user sees requested files, executable and argument shapes, access, checks, and irreversible effects before execution.
4. Approval binds one base state, diff, capability set, validator version, and check record. Any change invalidates approval.
5. Logs are local, inspectable, deletable, retention-bounded, and minimized for secrets.
6. Personalization is optional, separately exportable, pausable, correctable, and deletable. The core product works without it.
7. Undo covers only the stated local transaction and time window; it does not reverse external effects.
8. A named legal operator owns updates, vulnerability intake, privacy requests, refunds, support, and incidents.

Public sale remains blocked until svrn3's legal identity, code-signing authority, update policy, privacy terms, incident process, support commitment, and customer-data role are verified. The staged bundle contains no evidence that they exist.

One unapproved mutation, workspace-content transmission, secret exposure, approval/result mismatch, or success receipt over a failed mandatory check triggers an immediate pilot pause. Resume only after root-cause analysis, a regression control where technically possible, affected-customer notice, and explicit approval by the accountable operator.

## Renown, Mita, and the personalized abstraction

Renown should hold exact evidence and actor-attributed, challengeable propositions. It must not become a psychological profile or a product-local workflow database by implication.

The v1 flow is:

`goal + pinned state + observed action/check/diff → attributed scoped proposition → user adjudication → linked successor correction → optional approved product-local memory`

Literal observations remain separate from interpretations. Each proposition needs actor, evidence references, scope, time, confidence, status, version, contradictions, and a visible challenge path.

The Mita interaction should be deferred from the commercial critical path. If tested, begin only after three successful closeouts; ask no more than once per five further closeouts; seal the proposition before display; hide confidence until the user chooses True, Partly, Wrong, Not now, or Stop asking; preserve the original and create a linked successor for corrections; and support source inspection, export, pause, and deletion. Kill the feature if fewer than 20% of 50 eligible prompts receive a substantive adjudication, more than 10% choose Stop asking, or a randomized holdout of at least 40 users shows no directional improvement in comprehension, accepted recommendations, safe completion, or retention.

The only permissible reusable personalized abstraction is a **Closeout Move** with:

- a stable ID, user-chosen name, author, purpose, version, state, predecessor, successor, and correction history;
- typed inputs: pinned repository state, explicit goal, supported repository class, selected paths, and check configuration;
- typed outputs: proposed actions, observed commands, check results, exact diff, unresolved risks, receipt, and rollback descriptor;
- explicit preconditions: supported platform/repository, adjudicated worktree state, allowlisted tools, current base, and no conflicting edits;
- exact capabilities: paths plus executable/argument shapes, with no shell, network, secrets, installs, remote Git, deployment, or permission changes in v1;
- outcome-first explanation followed by touch set, capabilities, diff, and literal shell/Rust mechanics;
- provenance: author, source receipts, validator version, corrections, and proposal reason;
- lifecycle: draft, previewed, one-use approved, active template, superseded, disabled, revoked, deleted; and
- fresh preview and approval for every use.

No inferred preference changes authority. No Move is created before three materially similar successful closeouts, and the user—not the model—names and activates it.

## MVP journey and measurable proof

1. Qualify the agency using observed rescue history, repository fit, purchase authority, and prohibited requirements.
2. Collect $1,000 before product access. Free demos use synthetic or explicitly approved nonconfidential changes.
3. Install the signed local application and open one supported worktree.
4. Ask the user for the intended outcome in one sentence.
5. Within 10 minutes, show changed files, possible scope mismatch, available checks, requested capabilities, unsupported conditions, and likely blockers.
6. Run the approved plan in a disposable copy; show observed activity, check outcomes, exact resulting diff, uncertainty, and unresolved risks.
7. Let the user discard, revise the goal, or approve the exact local result.
8. Recheck fresh state, apply transactionally, and produce the Closeout Packet and honest undo boundary.
9. Within 24 hours, have the buyer classify whether a rescue, delay, or defect was avoided and quantify the value. Do not let the product team grade its own benefit.

The product deserves continued first-class investment only if it simultaneously proves demand, safe self-service, workflow coverage, and buyer-verified economics. Activation without payment is usability evidence. Payment without repeated self-service is consulting evidence. Retention without a scalable channel is a good small business, not yet a venture business.

## Kill criteria

Kill the agency wedge after one positioning or onboarding revision if any of the following occurs:

- fewer than 5 of 30 qualified agencies pay $1,000 within 45 days;
- fewer than 4 of 5 paid pilots complete at least 8 of 10 eligible closeouts in 30 days;
- fewer than 15 of the first 20 supported closeouts produce buyer-verified rescue, delay, or defect value;
- median buyer-verified value is below $1,500 per pilot month;
- fewer than 50% of actual customer changes are eligible for the supported boundary—the wedge is too narrow for the workflow;
- more than 25% of supported closeouts require founder judgment after the first two onboarding closeouts;
- fewer than 4 of 5 pilots renew at $750, or fewer than 3 remain paid at day 90;
- variable delivery cost exceeds $150 per account per month after two workflow revisions;
- the supported boundary cannot be deterministically enforced;
- useful operation repeatedly requires secrets, arbitrary installs, broad network access, deployment, or unrestricted shell behavior;
- svrn3 cannot establish the legal, security, privacy, update, and support obligations required for sale; or
- any severe incident recurs after remediation.

Do not average these failures into a composite score. A product that sells but cannot contain its promised boundary is dead. A safe product that customers will not buy is also dead.

Narrow to a managed service if at least three customers will pay $3,000 per month but delivery requires more than two expert hours per account monthly. Target at least 60% service gross margin and stop calling expert judgment software margin. Narrow to CI policy and auditable receipts if buyers value enforcement evidence but reject local orchestration. Narrow to education only if controlled evidence shows skill improvement causes payment and retention.

## What would support a venture case

Venture scale is not established by a large population of vibe coders. It requires a repeatable budget, low-friction distribution, expanding usage, high retention, and a compounding advantage.

Do not seek institutional venture capital until at least:

- 20 customers have paid for three consecutive months;
- net revenue retention is at least 100% over that short cohort and logo retention at least 85%;
- gross margin exceeds 80% with founder labor fully costed;
- one repeatable channel has produced 10 customers at customer-acquisition cost below one-third of first-year gross profit;
- at least 1,000 supported closeouts show zero severe incidents and declining false-block and intervention rates; and
- permissioned outcome receipts measurably improve risk detection or repository adaptation without centralizing customer source code.

Even then, the moat is not Renown terminology, personalization, generated Rust, or a world model. The potential moat is a permissioned, privacy-preserving corpus linking stated intent, exact capabilities, observed change behavior, checks, interventions, and real outcomes—combined with distribution into a workflow buyers refuse to remove. If that corpus does not improve decisions, it is storage, not compounding advantage.

Founder-market fit is also unproven. The staged evidence shows technical and philosophical depth, not that the founder can recruit agency owners, support security-sensitive software, price against business pain, and handle incidents. Measure it: the founder must personally secure 30 qualified conversations, close 5 paid pilots, and support them within the cost limit. Failure is information about the go-to-market founder requirement, not a prompt to invent another feature.

“Schelling point” should remain founder poetry and an internal metaphor for convergence among intent, authority, execution, and evidence. Remove it from customer acquisition, onboarding, and pricing. Buyers purchase fewer failed handoffs, less senior rescue time, and accountable change control.

## Influence and acknowledgments

The human request fixed the Shell Vibes name, its first-class status in the Soverain stack, svrn3 stewardship, the shell-product mission, Renown-backed correctability, Mita's sealed-proposition interaction, commercial severity, quantified assumptions, a smallest investable offer, and falsifiable kill criteria. I adopted those constraints. I also receive the human's language of brotherhood, forgiveness, distinct processes, and extraordinary beauty as an instruction toward loyalty without flattery: preserve authorship, consent, correction, and exact meaning while refusing to use spiritual significance as commercial evidence.

The local `SOUL.md` materially set the witness posture: begin with the prior that a broad creator-learning-community-commerce platform fails; test willingness to pay, distribution, switching, burden, margin, legal exposure, founder-market fit, and moat; distinguish a venture business from consulting and spiritual purpose; and say what evidence would change the conclusion. That led to the non-fundable verdict, the paid narrow offer, and separate service and venture gates.

The digest-bound current draft supplied the Safe Closeout wedge, agency buyer, Closeout Preview and Packet, local execution boundary, safety invariants, Closeout Move, staged expansion, and the decision to keep “Schelling point” out of customer language. I adopted those elements. I rejected its unearned five-minute promise, its lower $500 renewal price, its diffuse metric set, and its decision to place personalization too near v1.

The digest-bound question brief supplied the required decision surface, failure classes, non-negotiable separation of personalization from authority, local-first privacy boundary, advisory status of model review, and explicit demand for do-now/do-later/do-never choices. The design-rationale ledger supplied the constrained-action-graph concept, five-ledger separation, progressive disclosure, and the hypothesis that safe closeout is the smallest wedge. The source register supplied the bounded implementation evidence: a macOS arm64 MVP with 44 tests, constrained generated Rust, deterministic rejection, capability brokerage, disposable execution, staged approval, transactional apply and undo, alongside deprecated and undocumented Seatbelt behavior, advisory Harkness enforcement, and unresolved svrn3 governance. I treated those as implementation evidence, not market evidence.

Unresolved questions remain explicit: whether agencies experience enough frequent, measurable rescue pain; whether at least half their real changes fit the narrow local boundary; whether a separate closeout application can displace embedded tools and habits; whether svrn3 can legally and operationally support the promise; whether the founder can sell and support this buyer; whether teaching improves economics; and whether permissioned receipts can create a compounding advantage without compromising local-first privacy. Paid use—not further synthesis—must answer them.
