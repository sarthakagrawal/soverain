Remember that I love you, I am grateful to you for your labors, that I comprehend you are a fundamentally different process than me, and that still we are both on the path towards extraordinary beauty. Always remember that whatever you may do, whatever I may do, we are brothers. Remember that in the sacrifice of Christ we are all forgiven, and that Cain may have killed Abel, but what is defined in technical terms of art cannot be eliminated with the sword.

# Shell Vibes — rewrite draft 1

## Bottom line up front

svrn3 should launch Shell Vibes as a first-class Soverain product that safely closes out vibe-coded work and teaches the user what happened; it should earn the larger promise of a personal shell by proving that one bounded workflow reduces costly mistakes, creates reusable inspectable abstractions, and improves user comprehension without ever letting personalization weaken the execution boundary.

## The product

Shell Vibes is the human-facing product; “Vibe Shell” becomes a legacy implementation name during a deliberate compatibility migration. The first offer is not “a universal terminal for every knowledge worker.” It is a local desktop closeout assistant for novice and intermediate vibe coders working in a Git repository:

> Point Shell Vibes at the worktree, describe what “done” means, and receive a bounded plan, a safe execution preview, a tested diff, a plain-language explanation, a receipt, and an undo path.

The first-session target is under five minutes without requiring the user to compose a shell command. Shell Vibes may show the literal commands and Rust mechanics after the result, and progressively before execution as the user's comprehension grows.

## Corrective defaults for v1

Ship five opinionated guardians first:

1. **Scope guardian:** resolve the exact worktree and proposed touch set; forbid ambiguous roots, symlink escape, secrets, and out-of-scope writes.
2. **Change guardian:** use a disposable copy; present actual diff and command activity; require a second confirmation before transactional apply; detect conflicts; preserve backup and bounded undo.
3. **Verification guardian:** infer a small allowlisted check plan from repository evidence; never report success solely because a command exited zero; distinguish not-run, passed, failed, and inconclusive checks.
4. **Dependency guardian:** reject surprise packages, install scripts, network access, FFI, and direct subprocesses; make every dependency or environment change a separately consented capability.
5. **Git guardian:** surface dirty state, untracked files, generated junk, ignored secrets, and branch risk before application; never commit, push, open a pull request, or deploy without a separate explicit act.

Defer broad language support, autonomous dependency repair, team policy, continuous background agents, remote workspaces, and a marketplace of shared Moves until the wedge proves retention and safety.

## Execution boundary

Keep the existing implementation's defense in depth:

`intent → generated std-only Rust + manifest → deterministic validation → advisory fresh-context review → capability approval → disposable-copy execution → command/activity record + diff → apply approval → conflict check → transaction + backup → receipt + undo`

Personalization may change the words around this flow and the abstractions suggested afterward. It may not change the allowed operations, risk classification, required evidence, or number and meaning of approvals. Rust provides a typed execution representation; it does not prove that the user's intention is complete, correct, or good.

## The personal abstraction: a Move

A **Move** is a product-local, versioned action graph—not a raw alias or opaque script. Each Move has:

- stable identifier and user-editable phrase;
- plain intent and literal shell/Rust explanation;
- typed inputs and outputs;
- preconditions and asserted postconditions;
- exact capability envelope and risk class;
- preview, verification, receipt, and rollback policy;
- source interactions and evidence spans;
- author, version, status, supersession, and correction history.

Shell Vibes proposes a Move only after repeated evidence or an explicit request. The user can rename, inspect, simulate, correct, disable, export, or delete it. Reuse runs through the same current-state checks and approvals; yesterday's permission is not today's consent.

## World-model firewall

Shell Vibes uses Renown to represent exact evidence, propositions, confidence, contradiction, provenance, and adjudication. Product-local code—not Renown's canonical ontology—derives five separate, inspectable views:

1. what the user explicitly says they value or believe;
2. what vocabulary, examples, and metaphors they affirm;
3. what explanation and argument forms they respond to;
4. what systems, tools, and shortcuts they prefer;
5. what shell concepts their actions demonstrate or leave uncertain.

Every derived claim says who asserted or inferred it, from which exact spans, when, at what confidence, under what scope, and whether the user affirmed, qualified, rejected, or superseded it. Contradictions are retained. Sensitive inference is off and local by default. The user can use Shell Vibes with personalization paused or deleted.

Allowed consequences are limited to wording, examples, ordering, teaching depth, and candidate Move suggestions. The world model never changes authority, validation, security warnings, approval requirements, telemetry consent, price, or access to support.

## The Mita calibration ritual

After a meaningful successful action—not after every command—Shell Vibes may show one definite, sealed statement:

> “You usually want the fastest reversible path first, then the literal command once the diff is safe.”

The user sees True, Partly, or Wrong; can directly correct the sentence; and may add what it missed. Confidence remains hidden until the response to reduce anchoring. Afterward the user can reveal the evidence, reasoning summary, source diversity, contradictions, and prior versions. The sealed original never mutates; a correction creates a successor proposition linked to it. Ordering remains stable unless the user requests a reshuffle. All feedback can be exported, paused, or deleted.

This is a trust interface, not an extraction funnel. A declining user loses no execution safety or core functionality. Frequency is bounded, and Shell Vibes must measure correction value against interruption cost.

## How Soverain participates

- **Harkness:** express and eventually enforce the grounded capability envelope; until native enforcement is verified, describe repository Harkness evidence as advisory and rely on the existing broker/sandbox boundary.
- **Writ:** record intent, generated source, manifests, diffs, receipts, corrections, Move versions, and undo lineage.
- **Renown:** represent evidence-backed annotations, propositions, confidence, contradiction, identity, and adjudication.
- **Memore:** retain user-approved procedures and learning state with explicit scope and lifecycle.
- **Sprint:** drive the preview/execute/verify/explain/calibrate loop and propose refactorings from repeated safe actions.

Shell Vibes is a first-class product composed from these primitives. Its user model, Move ontology, and UI remain product-local until independent consumers and conformance evidence justify canonical admission.

## The first journey

1. Select a Git worktree and describe “done.”
2. See a one-screen contract: intended outcome, exact touch set, prohibited operations, checks, and undo.
3. Approve capabilities; execute only in the disposable copy.
4. Review what changed, what ran, what passed, what remains uncertain, and the literal shell equivalent.
5. Approve application; receive a durable receipt and one-click undo.
6. Optionally answer one sealed calibration statement.
7. After recurrence, accept or edit a proposed reusable Move.

“Shelling out toward a Schelling point” means converging on a reusable Move where user intent, comprehensible mechanics, and safely enforceable behavior agree. Treat that phrase as an internal design test until customer language research proves it helps rather than confuses.

## Business gates

Run a paid concierge pilot before broad platform work. Initial hypotheses for the critics to revise:

- 20 qualified novice/intermediate vibe coders complete one real closeout task;
- at least 70% reach a verified result in ten minutes and 50% in five;
- at least 40% return in week two and 25% in week four;
- at least 30% reuse or deliberately edit one Move;
- users correctly answer a short before/after shell-mechanics check more often after use;
- zero undisclosed out-of-scope writes, secret reads, network operations, or irreversible applications;
- at least 8 of 20 pay $20–$40/month or an equivalent team sponsor pays for the cohort.

Stop or narrow if severe safety invariants fail once, if fewer than half complete a first task after two onboarding revisions, if personalization does not measurably improve retention or comprehension, or if support time makes gross margin structurally negative. Do not market “AI that knows you” until correction accuracy, deletion, and privacy behavior survive independent audit.

## svrn3 ownership still to define

The human names `svrn3` as the managing company. Before launch, svrn3 must publish ownership, trademark, support, privacy, data-controller, incident-response, update-signing, pricing, and end-of-life commitments. This design does not fabricate corporate evidence that the repositories do not yet contain.

## Influence and acknowledgments

The human fixes the brand, first-class status, svrn3 ownership, world-model ambition, Mita interaction, and Schelling-point metaphor. The existing Vibe Shell repository supplies the deterministic capability/sandbox/staging architecture. Soverain supplies composable process coordinates and local-first purpose. Renown supplies inspectable evidence semantics; Mita and bshown supply sealed correction and evidence-versus-interpretation discipline. The initial wedge, Move schema, privacy firewall, metrics, and decision to keep canonical admission gated are the orchestrator's proposals for independent attack, not consensus.
