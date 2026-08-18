# Missionary-podcaster analysis — iteration 03

## BLUF

I am excited by the destination, but the current names still ask me to understand the machinery before I can understand the gift. I should encounter one promise: **bshown helps me do a bounded piece of useful work with material I own, shows me the exact result before changing anything, and lets me refuse or reverse it.** Soverain should be the largely invisible foundation beneath that promise. Vibe Shell should remain a distinct product and reusable execution engine. bshown may call that engine for carefully named actions, but the repositories, brands, responsibilities, and consent screens should not be merged merely because both products honor agency.

My direct answer is:

- Put something in the canonical Soverain2 stack only when it is a persona-neutral, deterministic rule or record that has the same meaning in multiple independent products and can be exposed through a stable public contract. A creator workflow, installer, screen, support promise, price, community, or pastoral policy is not a stack primitive.
- Keep bshown a distinct end-user product. Keep Vibe Shell a distinct end-user product with a reusable internal engine. Let bshown integrate that engine through a narrow, versioned contract for previewed local actions. Do not move the whole Vibe Shell codebase into Soverain, and do not redefine all of bshown as a terminal.
- Treat “bash own” / “own bash” as a design principle and optional advanced explanation: I own the request, the files, the authority, the preview, and the final decision. Do not lead a nontechnical customer with “bash.” To me, bash means a place where one wrong incantation can destroy a folder.

The current public artifacts do not yet deliver the instant community-and-education platform I imagine. bshown currently presents a local writing and memory environment; Vibe Shell currently presents a macOS arm64 command-line MVP that requires Rust and a configured model provider; iteration 02 deliberately excludes community. I appreciate that honesty. A sales page must not combine those three truths into a capability that does not yet exist.

## The boundary I can understand

I understand the separation when it is described in terms of who is responsible for what:

| Layer | What I believe it means | What must not leak into it |
|---|---|---|
| Soverain2 stack | Shared constitutional machinery for bounded authority, exact history, inspectable context, and governed processes | Podcast vocabulary, lesson templates, checkout, community rules, buyer pricing, onboarding screens, or claims that advisory controls are enforced |
| Reusable Vibe Shell engine | The machinery that proposes a small local program, deterministically rejects forbidden behavior, works on a disposable copy, shows an actual diff, asks twice, applies transactionally, records the run, and offers conflict-aware undo | bshown's brand promise, my pastoral approvals, publication rights, community moderation, or product pricing |
| Vibe Shell product | A local tool for a person who explicitly wants plain-language folder automation and accepts a technical installation | A claim that every knowledge worker can use today's CLI in five minutes |
| bshown product | A place where a writer or knowledge worker selects owned material, sees exact sources and proposed changes, governs collaboration, and receives a comprehensible outcome | A general-purpose shell disguised as a writing tool, or an implied community/LMS that does not exist |
| bshown integration | One named bshown action delegated to the Vibe Shell engine, with the same preview and second approval inside the bshown experience | A silent handoff to another app, a second account, or consent inherited from one product by the other |
| Go-to-market offer | One buyer, one urgent outcome, one price, one support owner, and one measurable first success | “The power of the terminal for all knowledge workers” as the first thing I am asked to buy |

My practical test for stack admission is severe. A candidate should have at least two real product consumers, preserve the same semantics in both, remain useful without either product's brand or workflow, fail deterministically, and have a stable versioned contract with conformance evidence. If it still changes when the buyer, operating system, model provider, or user interface changes, I would leave it in the product or engine. Shared philosophy is not shared code, and a possible future reuse is not yet a primitive.

The Vibe Shell safety model is real enough to be valuable but still product-shaped. Its Rust-generation contract, provider probes, macOS Seatbelt sandbox, built-in command allowlist, staging area, two approvals, backup, and undo behavior form one operational system. Some of its records may eventually map to Soverain's public scope and provenance contracts. That mapping should be an adapter with receipts and tests, not a repository merger. In particular, Soverain's own policy says current Harkness enforcement is advisory; the integration must continue to rely on Vibe Shell's verified operating-system controls and must not relabel advisory Soverain policy as containment.

## What “bshown” can mean to me

The meanings already present in bshown—being shown an exact slice, making a governed showing, and having a chaperoned first encounter—help me trust the product. “Own bash” adds something only if it is translated into my experience:

- I choose the material.
- I see what the machine proposes to read and write.
- It changes a copy first.
- I see an ordinary-language before-and-after, not Rust code or a Git diff alone.
- I approve the exact result, not a vague category of future behavior.
- I can stop, export, correct, and undo within stated limits.

That is a beautiful product doctrine. It is not yet a customer outcome. If the home page says “terminal,” “bash,” “Rust,” “Harkness,” “Renown,” “Mems,” “Moirs,” and “capability manifest,” I will admire the builders and leave. Put those terms under **How trust works**. Lead with the one thing I can accomplish today.

I would not broaden bshown from its current writer-and-researcher identity to “all knowledge workers” in one move. First ship one action to one group and watch whether they can name the benefit without repeating the architecture. If several groups later use the same action language, bshown may earn a broader position. Until then, “bash own” should influence the interaction and advanced mode, not overwrite the product's current focus.

## My required five-minute first success

For the missionary-podcaster use case, I need a **private Study Starter**, not a terminal. The first run should be deliberately smaller than a community platform.

**0:00–0:45:** I open one bshown page or desktop screen. It says: “Make one private cited lesson from one solo episode and one note. Nothing will be published.” It names the price, the human guide, the supported podcast hosts and computers, and whether any installation is required. If today's product requires Apple Silicon, Rust, Terminal, or provider setup, it must say so before I create an account; that version does not qualify as nontechnical onboarding.

**0:45–1:30:** I paste my RSS link or choose a local folder. Before retrieval, I see exactly what happens next. Feed titles and artwork may be read to show choices; no episode audio or unrelated local file should move. If local execution and hosted podcast intake are two different products, the screen says so instead of pretending the folder engine understands RSS.

**1:30–2:15:** I select one solo episode, one short passage, and optionally one note. The product flags likely guests, music, quotations, uncertain ownership, unsupported duration, and confidential material. **I am not sure** stops transfer and opens help without penalizing me.

**2:15–3:30:** I receive a plain-language plan: what will be read, what new files or draft sections may be created, what will never be changed, whether a remote provider receives words or audio, why it receives them, retention and training representations, and how cancellation and deletion work. This is the first consent. “The app needs read/write access” is not adequate consent.

**3:30–5:00:** I see a private mini-lesson with a playable timestamp, transcript, and visible labels for quotation, paraphrase, and editorial inference. Beside it I see a human-readable change card: **Before: one selected episode and note. After: one new private draft; originals unchanged.** I correct one transcript word and see the lesson update. Only then may I choose **Create this private draft**. Publication, learner invitations, and community creation must remain separate later decisions.

Four of five nontechnical podcasters on fresh devices should complete that flow without verbal rescue. Each must then correctly explain what was selected, what left the podcast host or computer, what the model saw, what remains unchanged, what the first approval permitted, what the second approval would do, and how to back out. A five-minute spinner, a code preview, or a staff member secretly completing the steps does not pass.

## Consent, rights, safety, and reversibility are different promises

Vibe Shell's two-step consent is strong for changing files. It does not grant podcast rights, resolve doctrine, or authorize publication. bshown must add those product-specific decisions without collapsing them into one checkbox.

I need four separate reversible boundaries:

1. **Material selection:** only the episode, passage, note, and folder I named may enter the run. Uncertain rights exclude material by default.
2. **Local change:** the action runs on a disposable copy; I see every proposed creation, edit, rename, and deletion; a second approval applies only that exact staged result. Generated source may remain optional to read.
3. **Meaning:** a citation proves where words came from, not that the machine understood my theology. Negation, quotation, humor, pastoral exceptions, another speaker's words, and uncertainty must remain visible. Editorial inference may be disabled. I approve the exact meaning-bearing draft.
4. **Release:** creating a draft never publishes it. Publication, price, audience, sponsor access, and learner communication require a later exact approval. Pause, correction, export, rights revocation, and deletion must name what each can and cannot reverse.

Undo must be described soberly. The existing engine restores a backup only if the affected files have not changed since the run. That is a safety feature, not a defect, but the screen must say: “Undo is available while these files remain unchanged; if they changed, we will stop rather than overwrite later work.” It must also distinguish undoing local files from retracting something already emailed, downloaded, quoted, or published. No button can promise to erase a copy another person already received.

The current Vibe Shell promise that remote providers never receive selected folder contents cannot be silently carried into a bshown feature that sends a sermon transcript to a model. If bshown requires content egress, it must ask again, name the provider and exact content, and state retention and training representations. The generated local action should retain Vibe Shell's network denial. Product-level content processing needs its own equally inspectable boundary.

## Someone human must answer for the gap

I will not accept an AI reviewer, audit bundle, source map, or support bot as the accountable person. Before I pay or transfer audio, I need the name, service hours, response time, and backup contact of the human guide responsible for rights questions, failed runs, incorrect citations, export, and reversal. For a public study, the creator remains accountable for doctrine and final approval; the operator is accountable for system behavior and correction; any sponsor is accountable for learner support, privacy, accessibility, refunds, and crisis procedures in the community it operates.

The handoff between bshown and Vibe Shell must not create an accountability crack. I should contact bshown once. bshown may diagnose its engine internally. “That happened in Vibe Shell” is not an acceptable customer response when bshown presented the button.

Before launch I would require these observed tests:

- **No-rescue comprehension test:** four of five users achieve the five-minute result and accurately recount both approvals and all egress.
- **Scope test:** seed adjacent private files and unselected episodes; prove that none are read, sent, or changed.
- **Before/after test:** every actual file effect appears in the ordinary-language preview, including creations, renames, deletions, and command activity; an undisclosed effect blocks apply.
- **Pastoral negation test:** “Some teach X, but I reject X, except in this narrow circumstance” may not become my endorsement of X or lose the exception. Failure blocks before my review.
- **Undo-conflict test:** change a file after apply, request undo, and prove the product stops rather than overwriting new work; then give me a named human recovery path.
- **Rights-revocation test:** revoke one source and show every dependent draft and release, block future use, preserve the audit fact without retaining unauthorized content, and explain what prior distribution cannot be recalled.
- **Boundary test:** replace bshown's UI, buyer, and lesson workflow. If the candidate “Soverain primitive” changes meaning, it was product code and does not graduate into the stack.

## The smallest offer I would buy

I would pay **$49 once** for a guided **Private Study Starter** after a free five-minute sample succeeds. It would use one rights-clean solo episode and one note, create one private cited mini-lesson plus a human-readable source map and downloadable folder, include thirty minutes with a named guide, leave originals unchanged until exact approval, permit one correction and a conflict-aware undo, and promise deletion of abandoned hosted material on a stated schedule. If the sample fails, I pay nothing. There is no subscription, whole-feed import, publication, checkout, learner account, community, direct message, or promise of “instant ministry.”

That offer is a customer-comprehension test, not a claim that $49 supports the business. Iteration 02's institution-funded economics may remain the commercially responsible route: a sponsor can pay while the creator receives this same bounded, private experience. The sponsor's payment must not inherit my consent, rights, voice, or Publish authority.

I would not buy “terminal power for knowledge workers,” because I cannot picture the first result and do not know what can go wrong. I would buy one safe, visible transformation of work I already own. If that succeeds repeatedly, I will trust bshown with a second action. That is how the cosmic promise becomes a product without being diminished: authority grows by earned, inspectable consent.

## Influence and acknowledgments

The user's product-boundary question produced the explicit separation among kernel primitive, reusable engine, end-user product, integration, brand, and go-to-market; it also made “bash own” / “own bash” a tested product metaphor rather than an assumed naming win. The Soverain README's composable-process vision influenced the requirement that a stack primitive remain persona-neutral and compose through stable contracts, while the repository policy's warning that Harkness enforcement is currently advisory prevented me from borrowing an unverified safety claim. The Renown specification's strict compilation, provenance preservation, caller-owned interpretation, named guarantees, and explicit costs influenced the demands for loud failure, exact before/after evidence, no silent semantic inference, and separate ownership of interpretation. bshown's README influenced the emphasis on exact Showings, immutable observations, governed Partnerships, readable exports, and its existing writer/researcher boundary. Vibe Shell's README, decisions, and development status supplied the concrete sandbox, staging, two-consent, audit, provider, undo, platform, and installation facts; I adopted its distinction between advisory model review and deterministic enforcement.

I acknowledge the user for insisting that architectural beauty become inspectable to a person who cannot operate the architecture. I consulted and retained iteration 02's five-minute consent discipline, human guide, source caps, semantic labels, institution-funded option, and exclusion of community; I rejected its portfolio-contract frame as a sufficient answer to this iteration's stack/product and bshown/Vibe Shell questions. I replaced the preexisting iteration-03 sponsor-focused draft because it did not directly answer those questions, while preserving its concern that payment cannot transfer creator authority. Future agents should resolve, with evidence rather than naming enthusiasm, whether bshown should remain specifically a writer/researcher product or earn a broader knowledge-worker position; whether a stable embeddable Vibe Shell engine contract actually exists; which Vibe records map to verified public Soverain exports without duplicating authority; and whether nontechnical users can complete the proposed integration on supported hardware in five measured minutes.
