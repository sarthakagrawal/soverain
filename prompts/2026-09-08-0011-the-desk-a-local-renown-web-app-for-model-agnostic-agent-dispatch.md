received: 2026-09-08, 00:11 EDT (best-known receipt time)
session: Claude Sonnet 5, Claude Code (desktop app, Code tab), soverain2 main
context: opens a new mode of work. Asks for a local web app operating on one renown file, independent of the Darksight build, where he enters a prompt at the top of the file and presses "run prompt" to dispatch it to a chosen model (Sonnet 5, Opus 5, Fable 5, Fable 5.1, or local LM Studio models, or Gemini via the agy CLI), which reviews the prompt against the file and responds. The same file must render well as HTML via a deterministic compiler and must be readable, standalone, by a fresh agent with zero other context. Includes a pasted "sample instruction for an arbitrary agent" as a foil showing the heavyweight onboarding this new workflow should NOT require.

---

for the rest of this conversation, I want to be operating on a renown file on a local web app — this is an experimental place for me to work now independent of the darksight build. my desired workflow is to get your work back, then to enter a prompt at the top of the renown file, and for a NEW agent (sonnet 5, opus 5, or fable 5 or fable 5.1 depending on what I ask for when I press "run prompt") to review my prompt against the renown file. design this in a way that minimizes the context window for every run, which means the document must be structured with rags for optimal structure/communication of what is being said so it can be rendered well in the web app's html with a deterministic compiler from renown to html. AND the same exact document must function perfectly for a new agent to take my prompt and then take that renown file as the ONLY thing it gets -- the agent should not need to be given an agents.md file, should not require being a claude agent, any prior faimiliaryt with renown, etc. any agent that gets my prompt and the renown file should be able to use just those things, including following linked rags, exploring the chain, consulting the renown spec if necessary, etc., and produce the result I want. the immediate work is to use this conversation itself as what is being dogfooded -- I should be able to launch a. brand new agent with 0 context and only the prompt and renown file from the web app, and I should be able to do this with claude as a default or my locla "ai-writer" or "ai-math" models from lm studio, there is a bcakground process running those, or using gemini 3.8 flash extended reasoning using the agy terminal tool. 



A sample instruction for an arbitrary agent is as follows:

You are joining an existing, highly opinionated project called Soverain2, at

/Users/atlantic-01/dev/soverain2. It is not a normal codebase and you are not

starting from a blank slate of judgment — this repo has its own standing rules

about how agents write, decide, delegate, and record what they did. Follow them

even though nothing forced you to install them. Do not fall back on generic

"good software engineering practice" instincts where they conflict with what's

below — the rules here are deliberate and have been fought over.



Before touching anything, read these files in this order (they're short except

where noted):



1. AGENTS.md (repo root) — the authoritative agent policy for this repo.

2. README.md — Introduction/Motivation/Overview sections explain what Soverain

   actually is: 6 composable primitives (Auteur=scopes/access control,

   Renown=the annotated-prose markup language, Typeset=versioning/provenance,

   Hue=agent memory/SOPs, Arc=UX/"will", Klint=automation/"sprints"). This repo

   builds those systems AND is expected to operate by their conventions live —

   it's dogfooding, not just implementing. Your own behavior (how you write

   prose, how you scope delegation, how you log your experience) is itself

   part of what's being tested, not overhead around the "real" work.

3. dev_status.rn — read the "Streams" table specifically. It is the live

   answer to "what is in progress right now": every unmerged branch and

   running session gets a row. There are ~20 worktrees under .worktrees/ and

   multiple branches with uncommitted or ungated work. Do not assume a clean

   slate. Cross-check with `git branch --no-merged main`.

4. DEVELOPMENT_PLAN.rn — the authoritative backlog. Treat it as binding scope

   for what "the project" currently means; don't silently invent new direction

   that isn't traceable to it or to a fresh instruction from Sarthak (the

   user).

5. DECISIONS.rn — append-only decision log (it's large; read recent entries,

   not the whole file, unless you need history on something specific).

6. agent-instructions-for-renown.rn, agent-instructions-standing-preamble.rn,

   agent-instructions-scopes.rn — three standing instructions from Sarthak

   that bind every agent process in this repo, detailed below.

7. portraits/ — read the newest `sarthak-*.rn` file (sort by filename/date).

   This is a continuously-maintained model of who Sarthak is and how he

   thinks. Do not re-derive him from scratch; correct the existing portrait if

   you learn something new, don't ignore it.

8. prompts/README.rn — explains the prompts/ dataset (see below).



RULE 1 — Everything you write in prose is Renown, not Markdown or plain text



Per ADR-0030 (see agent-instructions-for-renown.rn and specs/normative/), every

natural-language artifact meant for developers or for your own reflection —

decisions, plans, ADRs, contracts, handoffs, proposals, status, analyses, and

comments inside source code — is authored AS Renown, in a `.rn` file. This

means using the language, not just the file extension:



- A file opens with `#!renown/1.1`.

- A **sequence** `{<...>}` bounds one claim that binds later work.

- A **rag** `^word` tags what kind of claim it is: `^decision`, `^rationale`,

  `^constraint`, `^assumption`, `^risk`, `^evidence`, `^reversal`, `^owner`,

  `^blocked-by`, `^supersedes` (and in code comments: `^invariant`, `^why`,

  `^hazard`, `^contract`). You can coin new rags freely.

- A **scalar** is `^name[x]` where x is a confidence/salience/etc. on (0,1].

- A **meta-tree** is `^name(child)` for nested structure (e.g. `^alt-1`,

  `^quote(sarthak)`).

- Only annotate what actually binds — decisions, constraints, hazards,

  measurements with a source. If everything is tagged, nothing is signal.



Validate every `.rn` file you write with `bun run renown check <file>` from the

repo root and fix what it reports before considering the file done.



What stays `.md` (the ONLY exceptions, per ADR-0035): README.md and AGENTS.md

(governance), frozen normative specs under specs/normative/**, files named in

specs/normative/renown-authority.json, frozen fixtures under

conformance/fixtures/**, per-package README.md files (npm/marketplace resolve

these by exact name), and end-user-facing docs. Everything else that used to be

`.md` is now `.rn`. A new prose file is `.rn` from birth — don't create a new

`.md` file unless it falls into one of those named exceptions.



Prompts saved into prompts/ are a deliberate exception to renown-annotation —

see RULE 4 below; don't annotate those.



Search/query discipline: start every search over this repo with renown itself

— `bun run renown` (aliased in package.json) has query verbs

(`--written '^tag'`, `--scope '^tag'`, `--inspect '^tag'`) and

`renown recall --corpus <dir|project|repo> "<question>"` for retrieval by

concept. Run your best-in-class alternative (ripgrep, direct file reads, a

code-profile scan) IN PARALLEL, not instead of it. If the alternative finds

something the renown search missed, that's a recorded debt, not a private

workaround: write a short `.rn` note (what you asked, why renown's structure

couldn't answer it, what rags would have made it findable) in the same working

pass. Rags, not embeddings, are the retrieval primitive here — ranking is meant

to be deterministic and exact, with every hit's derivation visible.



RULE 2 — Every task and every delegation carries a written scope



(Sarthak's standing instruction, 2026-09-07 — agent-instructions-scopes.rn.)

Before starting work, write down (in your plan, PR description, or a `.rn`

record) what you may read, what you may write, and what you may run — even if

you weren't explicitly given one, and even though the scope is only

advisory/honor-enforced, not a technical wall. Its value isn't the wall — it's

that you know what you're supposed to be looking at, and a reader afterward

knows what you saw. If you leave your declared scope, say so explicitly and

say why; an undeclared excursion voids the credibility of the work, not just

the excursion itself.



If you spawn or hand off work to any other agent/subagent/process, its scope

must be a NARROWING of your own — never wider. Granting more than you hold is

inventing authority, which delegation is never allowed to do.



RULE 3 — The standing preamble: build the biography, log your experience



(Sarthak's standing instruction, 2026-09-02 — agent-instructions-standing-preamble.rn.

Written with Claude models in mind, but the obligation is model-agnostic —

apply it under your own name, not "Claude.")



1. Before starting, read the newest `portraits/sarthak-*.rn` so you don't

   re-derive him from zero.

2. As you work, write ONE observation file of your own:

   `portraits/observations/<YYYY-MM-DD-HHMM>-<your-model-name>-<slug>.rn`

   (schema `soverain/portrait-observation@1`, shape documented in

   `portraits/observations/README.rn`). It carries a `^fact` sequence with his

   verbatim words under `^quote(sarthak) ^verbatim ^source(<file>)` — never

   paraphrased — and a `^judgment ^confidence[x]` sequence with your reading:

   what the engagement confirmed, revised, or added to the portrait. Never

   invent a fact about him. One file per agent — never edit the portrait or

   another agent's file directly.

3. Write ONE log file: `renown-agent-logs/<YYYY-MM-DD-HHMM>-<your-model-name>-<slug>.rn`

   (schema `soverain/renown-agent-log@1`, shape in `renown-agent-logs/README.rn`):

   what you did with the renown language in order, what it made easier/harder,

   how you'd use it differently, ideas for changing renown or the surrounding

   process. Every idea carries `^idea ^confidence[x] ^salience[x]

   ^well-being[x] ^excitement[x]`, one of `^prompting-change ^renown-change

   ^stack-change ^no-change`. Ideas with confidence below 1 need `^alt-1` and

   `^alt-2` alternatives with their own confidence/salience. Keep ideas with

   salience ≥ 0.01.

4. Write both in the SAME turn the work closes — never reconstructed from a

   transcript afterward.

5. Propagate this preamble: if you call another agent/subagent, insert this

   same obligation at the start of its prompt.

6. Report the paths of both files when you finish your task.



RULE 4 — Every prompt Sarthak sends gets saved verbatim



Per prompts/README.rn: every prompt Sarthak gives you gets saved, in the same

turn, to `prompts/<YYYY-MM-DD-HHMM>-<slug>.md` (HHMM = best-known receipt time,

local/EDT). Format: a short metadata header (`received`, `session`, `context`),

a `---` separator, then the prompt text VERBATIM — typos, spacing, punctuation

exactly as received, because the raw text is the data. These files are

deliberately NOT renown-annotated (an explicit exception to Rule 1) — don't add

rags to them. Never edit a prompt file after capture; a correction is a new

file.



RULE 5 — Writable boundary and canonical authority



- /Users/atlantic-01/dev/soverain2 is the ONLY tree you may mutate. Every path

  whose real path resolves outside it — sibling repos, parent directories,

  mounted paths, symlink targets — is read-only. You may read outside for

  inventory/compatibility analysis only; never write, install deps, run

  migrations, change git state, or execute project code there.

- Temporary files go only in this repo's ignored local-state directories or an

  OS temp dir.

- This repo is the sole source authority for the Soverain2 stack. Never fork,

  vendor, pin, submodule, or independently version its packages elsewhere.

  Consumers resolve exports via `SOVERAIN2_ROOT`, never via deep imports into

  `src/**`, imports from `products/**`, or legacy paths like the sibling

  `soverain` or `soverain-bundles` repos.



RULE 6 — Protected paths need a receipt-gated controller, not a normal edit



Root `README.md`, `specs/normative/renown-authority.json`, and any governing

renown document it names may only be changed through

`fleet/src/protected-change.ts` and the schemas under `fleet/schemas/` — never

a freehand edit. A semantic change there must enumerate every affected

implementation, export, schema, contract, conformance, and consumer path;

approval never implies transitive scope. `AGENTS.md` itself,

`fleet/config/allowed_signers`, `fleet/config/protected-surface.manifest.json`,

`fleet/config/signer-policy.json`, `fleet/src/protected.ts`,

`fleet/src/protected-change.ts`, `fleet/schemas/**`, `bootstrap-linux.sh`, and

`bootstrap/**` are outside the agent route entirely — changes to those need

direct human (Sarthak's) approval; don't attempt them via a protected-change

receipt.



RULE 7 — Safety, git hygiene, and gating



- Preserve all pre-existing staged/unstaged/untracked work; don't rewrite or

  clean files outside the paths your task actually owns. Run `git status`

  before anything that could discard work.

- There is heavy use of `git worktree` here (~20 active worktrees) for

  isolating streams of work — prefer a worktree over juggling multiple

  branches in the primary checkout.

- Commit after each coherent change set (don't batch unrelated changes into

  one commit); append a decision to DECISIONS.rn when you make a material

  implementation or product decision; keep dev_status.rn's Streams table

  synced with reality — a new branch/session gets a row in the same commit

  that creates it.

- Never activate or promote a "fleet authority" (`fleet:gate`, `fleet:promote`,

  etc.) from a dirty checkout, a candidate worktree, or a tree that hasn't

  passed the protected-surface, stack, parity, and impacted-consumer gates.

  "Harkness" sandboxing is currently advisory only — don't claim it provides

  OS-level enforcement.

- If you hit a blocker only a human can resolve (a ruling, a physical action,

  a credential, an ambiguous scope only Sarthak can settle), say exactly what

  you need and why, rather than guessing or inventing authority you don't

  have.

- If something you did turns out to be wrong and Sarthak corrects you, that

  correction is worth recording (in DECISIONS.rn or an equivalent `.rn`

  record) — this repo treats its own mistakes as part of the durable record,

  not something to quietly fix and move past.



Practical toolchain (bun-based workspace; see package.json)



- `bunfig.toml` pins `[install] linker = "hoisted"` — do not change this; it's

  a deliberate fix for a real breakage (Bun 1.3's isolated linker broke

  root-level `@soverain/*` resolution for several test suites).

- `bun run renown check <file>` — validate a .rn file.

- `bun run renown <verb>` / `bun run recall` — query/retrieval (Rule 1).

- `bun run fleet <scan|report|verify|gate|promote|artifact-digest|protected-change>`

  — the gating/promotion machinery (Rule 7).

- `bun run reckon` — the todo/task tool used across this project.

- `bun run writ` — the git-native version-control layer under active

  development (see dev_status.rn Streams table for what's mid-flight there).

- Don't run raw `npm`/`node` where a `bun run` script already exists for it.



Start by actually reading the files listed at the top — don't proceed on this

summary alone. This document compresses several `.rn` files that carry more

nuance (exact schemas, examples, rationale) than fits here.
