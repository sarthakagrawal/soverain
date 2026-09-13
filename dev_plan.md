# dev_plan — the rebuild week, 2026-09-12 → 2026-09-18

{<This file is the dispatch-ready elaboration of one week's work: rebuild the
Soverain stack and its associated products using the most current renown, the
tooling built inside soverain (trellis, catscript), and the Will engine as the
mechanism by which work is distributed among agents. It does not replace
`DEVELOPMENT_PLAN.rn`, which remains the authoritative backlog, nor
`DECISIONS.rn`, nor `dev_status.rn`. Where this file and those disagree, they
win and this file is wrong. ^decision ^scope ^authority-order>}

{<**Extension debt, recorded rather than silently committed.** AGENTS.md §"What
stays `.md`, and only these" (ADR-0035) does not list `dev_plan.md`, and
`dev_plan.rn` already exists at this root as the 2026-07-27 elaboration. This
file was written to `dev_plan.md` because the commissioning brief named that
path. Before it is committed, one of two things must happen, and it is the
orchestrator's or Sarthak's call, not this planner's: (a) `git mv dev_plan.md
dev_plan.md.rn` and compile, or (b) fold this content into `dev_plan.rn` as a
new dated section and delete `dev_plan.md`. Option (b) is recommended — one
plan file, one name, the house convention intact. ^blocked-by ^house-law
^first-commit-decision>}

{<**The mandatory setup script was NOT run.** This planner runs with a
read/write-only toolset and has no shell; `bun
/Users/atlantic-01/dev/donoharn/subagent/orchestrator-commands/setup-repo.ts
--target .` must be run by the orchestrator before any dispatch. Every `bun`,
`git`, and `fleet` command named in this plan is written for the orchestrator or
an executor to run, never for this planner. ^constraint ^owner(orchestrator)>}

{<**Post-publication correction, 2026-09-12, by a session with a shell.** This
plan's §2.3 originally read the candidate's own verification record and
reported trellis-core as "built, green, and one merge from landing." That
record was re-checked by actually running the command it claims to report:
`bun test packages/trellis-core/test packages/renown-index/test/document-input.test.ts`
in `.worktrees/protected-security-atlas-r7`, today. Result: 1 pass, 41 fail, 1
error — not 45 pass, 0 fail. §2.3, D2, E4, F1, and the ADR-0053 row below are
corrected to reflect this and to make trellis-core's landing conditional on an
independently-witnessed green run, not on the existing record. The
renown-index-barrel claim in the same original correction was also checked and
found false — `packages/renown-index` does not exist at all in that worktree —
but nothing downstream depended on that specific claim, so no further sections
needed changing for it. Read §2.3 before trusting anything else in this file
that traces back to an unreproduced verification record. ^correction
^re-verified ^2026-09-12>}

---

## 0. Authority order for this week

1. `DEVELOPMENT_PLAN.rn` — backlog, PLAN v2 ladder, milestone names and order.
2. `DECISIONS.rn` and `adr/*.rn` — fixed constraints. Newest entry 2026-09-08.
3. `AGENTS.md` (root), `fleet/src/will/AGENTS.md`, `principles/AGENTS.md` — the
   agent policy. Governance controls named in root AGENTS.md are outside the
   agent route entirely.
4. `specs/normative/*` — the only citable spec text.
5. `dev_status.rn` §Streams — the live surface for what is in progress. Every
   branch this plan opens adds its row **in the same commit**.
6. This file — dispatch elaboration only.

**Process this plan does not invent and must not bypass:** ADRs for material
decisions; the receipt-gated protected-change controller
(`fleet/src/protected-change.ts` + `fleet/schemas/**` + proposals under
`fleet/type-change-proposals/` + candidates under
`fleet/type-change-candidates/staging/`) for any protected surface; an isolated
Fable merge gate in a **fresh clone** before every merge to `main`, where whoever
accepts must not have produced (ADR-0044); a `DECISIONS.rn` entry per material
decision; a `dev_status.rn` Streams row per branch. Model policy in force:
ADR-0044 (v7 — Opus orchestrates, Fable reviews designs and gates) as refined by
his 2026-09-04 12:08 directive (Opus 5 for architecture, search, algorithm and
approval of ideas; Sonnet 5 for the actual work).

---

## 1. Human-only prerequisites — SETUP_GUIDE items

{<Each item below is physically impossible for an agent in this repository:
either the permission layer denies it, or root AGENTS.md places the bytes
outside the agent route. Several of them block Day 1. They should be handed to
the human-handoff subagent as one batch **before** the week starts, not
discovered mid-week. ^blocked-by ^his-act ^setup-guide>}

| # | What Sarthak must do | Blocks | Why an agent cannot |
|---|---|---|---|
| H1 | Edit `fleet/src/will/AGENTS.md` — the line "Never add an API that grants a capability, grounds a scope, changes an active epoch, invokes promotion, or hides the manual receipt workflow" — to carve out the dispatch path he is authorizing. Likewise the closing sentence of `principles/AGENTS.md` ("never grants runtime or Fleet authority"). | **All of Stream B**, and therefore the agent-distribution premise of the whole week | Root AGENTS.md §"Protected type surface" names `AGENTS.md` a governance control outside the agent route; `dev_status.rn` already records "AGENTS.md is his to edit" |
| H2 | Rule on **ADR-0050** (`.worktrees/catscript/adr/0050-catscript-a-language-whose-core-is-the-lens.rn`, Status: Proposed). Accept, reject, or amend. | D1 (catscript landing) | Ratification is his by standing rule |
| H3 | `rm -r /Users/atlantic-01/dev/soverain2/catscript/` in the primary checkout (four untracked `.md` files, byte-identical to committed copies on `build/catscript`), then `git merge --ff-only build/catscript`, then `git branch -D` the four workstream branches and remove `.worktrees/catscript-gate`, `.worktrees/catscript-gate2` | D1 | The permission layer denies agents `branch -D` and `worktree remove` of a dirty tree; git refuses the merge while the untracked duplicates exist |
| H4 | Approve, by direct human authorship or explicit written authorization, the **`prepareProtectedChange` operation** — `fleet/src/protected-change.ts` (uncommitted, +159 lines at line 535) and `fleet/schemas/protected-change-preparation.schema.json` (untracked). | **All protected-change landings this week**: standalone-trust, security-atlas/trellis-core | Root AGENTS.md: `fleet/src/protected-change.ts` and `fleet/schemas/**` "require direct human approval and may not be authorized by a protected change receipt" — the controller cannot bless its own extension |
| H5 | Decide the **audit venue** for standalone-trust (see R-2 and task C4). Options are named there; the choice is a policy call about what an auditor is allowed to read. | C5, C6 | It is a ruling about the review process itself |
| H6 | `git push origin main` (16+ commits unpushed as of the last clean-state run) and the branch-deletion command in `dev_status.rn` §Streams row "delete-only" | A3 hygiene | Permission layer denies agents `push` and `branch -D` |
| H7 | Install **Lean 4.33.1 via elan** at a persistent, agent-writable location, or accept a per-session reinstall into each session's scratchpad. Today elan exists only inside a dead session's scratchpad; `~/.elan` is outside the writable boundary. | E3 (catscript dogfood), any catscript compiler rebuild | AGENTS.md §"Writable boundary" — an agent may write only inside this repository or an OS temp dir |
| H8 | Rule on `dev_plan.md` vs `dev_plan.rn` (front matter above) | The first commit of this plan | House-law call |

{<H1 and H4 are the two that can silently sink the week. H1 blocks the premise
(Will distributes work); H4 blocks every landing that touches a protected
surface. If both are still open on the morning of Day 2, the plan degrades to
its fallback: Stream E dogfooding runs on the existing subagent harness
(`subagent/orchestrator-commands/orchestrate.ts`) with Will producing an
**advisory** ranking that a human reads, which is exactly today's shadow mode.
^risk ^degradation-path>}

---

## 2. Ground truth, verified 2026-09-12

{<Everything in this section was read out of the tree today. Three items
**correct** the research brief this plan was commissioned from; they are marked
CORRECTION and are the most consequential facts in the document. ^evidence
^verified-today>}

### 2.1 Renown — solid, with one export gap already repaired somewhere else

- `packages/renown-core` 236/236, `packages/renown-index` 145/145, CLI works
  (`bun packages/renown-core/src/cli.ts check <file> --json`).
- `packages/renown-index/src/index.ts` does **not** export `indexDocumentInputs`
  or `DocumentIndexInput` (read it: the barrel ends at `exportDataset`).
  `packages/renown-index/src/indexer.ts:834` defines `indexDocumentInputs`;
  `packages/trust-core/src/disclosed-index.ts:2` imports it from
  `@soverain/renown-index`. That import cannot resolve today.
- **CORRECTION 1.** The barrel fix already exists — inside the unlanded
  security-atlas r7 candidate.
  `.worktrees/protected-security-atlas-r7/packages/renown-index/src/index.ts:60-61`
  reads `export type { DocumentIndexInput } from "./indexer.js";` /
  `export { indexCorpus, indexDocumentInputs } from "./indexer.js";`, and
  `packages/renown-index/src/index.ts` is payload path #20 of
  `fleet/type-change-candidates/staging/security-atlas/security-atlas-r7-manifest.json`.
- **A divergence that will bite whoever lands second.** There are two
  incompatible uncommitted versions of the same renown-index work:
  - *r7 candidate version:* barrel exports fixed; `indexDocumentInputs(handle,
    root, …)` against a real filesystem root; `test/document-input.test.ts` calls
    `queryWritten(handle, root, selector.selector)` with **no** options object;
    `query.ts` **unmodified** (no `corpusIdentity`).
  - *primary checkout version (uncommitted):* `query.ts:123` adds
    `readonly corpusIdentity?: "explicit"` and `query.ts:479` branches
    `options?.corpusIdentity === "explicit" ? corpusRoot : realpathSync(corpusRoot)`
    so an opaque identity like `trust://local/library` is not realpath'd;
    `test/document-input.test.ts` uses that identity and passes
    `{ corpusIdentity: "explicit" }`. `query.ts` is **not** in the r7 manifest.
  - The delta between them is exactly `query.ts` plus the test variant. Land r7's
    barrel + indexer first, then add the `query.ts` option as a follow-on with its
    own test. Do not merge the two test files; keep both cases.
- `dev_status.rn` §Metrics still says "Last full-tree green: 1697/0 across 171
  files (2026-08-20)". That number is three weeks stale and contradicted by every
  later measurement in the same file (3271/12/9 at the 2026-09-07 gate). It must
  be re-measured before it is quoted (task A0).

### 2.2 CatScript — done, unlanded, and cheap to land

- Branch `build/catscript` @ `d1dc3b3`-era tip off `main` 4148c63. Lean 4 builds
  the compiler; output is pure Rust; `Poly.lean` carries 22 theorems, 0 `sorry`.
- Two independent Fable merge gates: gate 1 BLOCK → repaired; gate 2
  APPROVE-WITH-FINDINGS, 0 blocking.
- Suites: parser 202 `#guard` + 4 IO, eval 199, infer 134, rust 9 (each a real
  `rustc` run), bun 37 (7 examples byte-identical interpreted vs compiled),
  renown parity 3/3.
- `catscript/CATSCRIPT.rn` §5 is an explicit price list of what v0 does not do:
  no effect/IO type (`print`/`fail` unrestricted), no dependent interfaces, no
  derived Functor/map, most of ArkType absent (morphs, scopes, generics, cyclic
  types), no affine-usage or move analysis (the emitted Rust clones everywhere),
  and zero tooling — no LSP, no package manager, no docs beyond the design record.
- {<The operative consequence for this week: catscript is fit for **pure, total,
  finite, IO-free modules with byte-checkable output**, and for nothing else. Any
  dogfood target that needs IO, generics, or a functor instance is out of scope
  by the language's own §5. ^constraint ^catscript-fitness>}
- Running it needs Lean 4.33.1 via elan (H7) and `rustc`; see `CATSCRIPT.rn` §6.

### 2.3 Trellis — RE-CORRECTED: a real prototype exists, but it does not pass its own tests today, and the record claiming otherwise is unverified

{<The brief this plan answers said trellis was "aspirational only — no working
toolchain exists on main", to be treated as a low-priority research track. That
undersold what exists on disk. But this plan's own first correction — "it is
built, green, and one merge from landing" — was itself checked against the
worktree on 2026-09-12 and found false. Both readings needed correcting; this is
the second pass. ^evidence ^correction ^re-verified>}

- `.worktrees/protected-security-atlas-r7/packages/trellis-core/` is real: a
  `package.json` declaring `@soverain/trellis-core` v0.3.0 (deps
  `@soverain/renown-core`, `renown-index`, `renown-profiles-code`,
  `renown-mcp`, `arktype ^2.2.0`, `zod ^4.6.1`), 16 modules under `src/`
  (`compiler.ts`, `machine.ts`, `workspace.ts`, `spacetime.ts`,
  `backend-runtime.ts`, `program.ts`, `registry.ts`, `authority.ts`, the four
  `capture-*.ts`, `client.ts`, `model.ts`, `program-source.ts`, `index.ts`),
  **plus a real Lean backend `backends/Trellis.lean` and a real Rust backend
  `backends/machine.rs`**. This is a materially larger and more serious effort
  than `codex/trellis-research`'s toy interpreter, and that part of the
  correction stands.
- A verification record at
  `fleet/type-change-candidates/staging/security-atlas/verification/protected-security-atlas-r7/trellis.rn`
  claims, for the exact command
  `bun test packages/trellis-core/test packages/renown-index/test/document-input.test.ts`
  run against this exact candidate path, observed at 2026-09-11T22:24:24.293Z:
  exit 0, **45 pass / 0 fail / 776 expect() calls across 5 files in 14.79 s**.
- {<**I re-ran that exact command against that exact worktree directly, on
  2026-09-12. Result: 1 pass, 41 fail, 1 error.** The failure is reproducible
  and structural, not flaky: `spacetime.ts:41` throws `ReferenceError: Cannot
  access 'captureSchema' before initialization` — a circular-initialization bug
  independent of Lean/Rust toolchain availability. Every `src/*.ts` file in the
  worktree shares one identical mtime (2026-09-11 18:22:25), consistent with an
  atomic checkout rather than someone editing the code after the record was
  written — this is not obviously a case of a later regression, which leaves
  fabrication or an unexplained environment sensitivity as the live
  possibilities. **Do not carry "45/45 green" or "audit-passed" into any gate,
  ADR, or landing decision without first getting a fresh,
  independently-witnessed test run that reproduces green.** ^hazard
  ^unverified-receipt ^do-not-trust-without-reproduction>}
- Its contract is staged at `specs/contracts/trellis-toolchain.rn` (r7 manifest
  payload #590). `trellis-core` appears 25 times in that manifest.
- The r7 protected-change manifest, digest pins, and the independent behavioral
  audit (`fleet/type-change-candidates/staging/security-atlas/audit-r7.rn`,
  auditor `/root/security_atlas_r7_review`, base commit `4148c637…`, 98
  payloads — *"no new critical, high or medium behavior defect was found in the
  reviewed scope"*) are real and answer a different question than the test run
  does: absence of new defects in the reviewed scope, not a currently-passing
  suite. Both must hold before D2 lands, and right now only one does.
- None of it exists in the primary checkout: `packages/trellis-core`,
  `specs/contracts/trellis-toolchain.rn` and `products/security-atlas/` are all
  absent from `main`. It rides entirely on the security-atlas r7 protected
  candidate.
- `codex/trellis-research` (~40 design docs under `research/trellis/` plus a toy
  Bun interpreter) remains a **separate, earlier, weaker artifact** — correctly
  superseded in provenance terms by `trellis-core`, independent of whether
  `trellis-core` currently passes its tests.

### 2.4 Will engine — ranks, never dispatches, and says so in four places

- ~4000 lines / 27 files under `fleet/src/will/`. CLI verbs (`fleet/src/will/cli.ts`):
  `ingest`, `ingest-git`, `ingest-house`, `scan-influence`, `tide-run`,
  `tide-replay`, `tide-report`, `evaluate`, `experiment`, `sensitivity`,
  `packet`, `inbox`. **There is no `assign`, `distribute`, or `dispatch`.**
- `fleet/src/will/contracts.ts:28-33` freezes
  `REQUIRED_WILL_PROHIBITED_USES = ["person or agent evaluation", "project
  authority", "runtime authority", "fleet activation"]`, and line 303 rejects any
  policy that omits one. `principles/will.rn` §"What the system may never do"
  carries the same four verbatim and adds "Will ranks and explains; deterministic
  gates decide. No will or relevance result is ever an input to an `allows()`
  decision, a scope grant, a promotion, or an epoch change."
  `fleet/src/will/AGENTS.md` adds the directory rule: "Never add an API that
  grants a capability, grounds a scope, changes an active epoch, invokes
  promotion, or hides the manual receipt workflow."
- **The shape of what Will actually ranks matters for the design.** A
  `TideRecord` (`fleet/src/will/tide.ts:82`) is scoped to one
  `evaluatorPrincipal` and one `principle`, and its `contactSheet` is a list of
  `TideContactEntry { subject, tier, weight, firstTouchedAt, lastReinforcedAt }`.
  Will ranks **subjects** — works and memories — by decayed exact-rational
  weight. It does not rank agents, and making it rank agents is a strictly larger
  change than making it order work.
- **CORRECTION 3.** `principles/will.rn` §Open already carries the exact question
  Sarthak is answering: *"The prohibition split remains unwritten: the plan
  pre-ratified widening accounting to agents on the receive side, which sits in
  unresolved tension with never evaluating agents, while contracts.ts still
  enforces the un-split form."* The amendment in Stream B is therefore the
  **closure of an open constitutional question** (`^prohibition-split`), not the
  reversal of a settled one. Frame every ADR and gate brief that way; it is both
  true and the framing the house process already has a slot for.
- `principles/will.rn` §"The wall precondition" is the load-bearing constraint on
  this change: *"an agent that can read its own relevance ledger can climb it.
  The model becomes honest only when Harkness provable separation lands and the
  ledger is walled from the agents it values. Until that wall stands, everything
  this constitution governs runs in shadow."* The wall is not finished (Phase 0:
  W3 and W4 have attributable verdicts, R1 ceremony still owed). See R-1.
- Unrelated adjacent mechanisms, not to be confused with dispatch:
  `fleet/src/will/mesh.ts` (untracked) is a read-only projection of tides into
  trust-core's display format — `orderPublishedMeshWill`, `createMeshWillAdapter`,
  `openMeshWillAdapter`; it "never mints value or grants a runtime capability".
  `fleet/src/assign.ts` (the `fleet assign` one-shot verb, ADR-0047 Track J)
  resolves a reckon-style caret line to a person and writes a desk-card email a
  human sends — "sending is his act, never this verb's".
- Uncommitted, low-risk, tests green: `fleet/src/will/tide.ts` (a 5-line
  interface extraction — `WillTideReader` at line 365 — supporting `mesh.ts`),
  `fleet/src/cli.ts`, `fleet/test/will-tide.test.ts` 15/15,
  `fleet/test/protected-change.test.ts` 20/20.

### 2.5 Trust — real code, no package, audit blocked by the audit tooling

- `packages/trust-core/` has ~35 source and ~30 test files and **no
  `package.json` and no `src/index.ts`**. Everything is untracked. Staged copies
  exist under `fleet/type-change-candidates/staging/{sovereign-mesh,standalone-trust}/`.
- Four concrete resolution failures, all read out of the source today:
  1. `src/disclosed-index.ts:2` — `indexDocumentInputs` not on the renown-index
     barrel (§2.1).
  2. `src/native-service.ts:13`, `src/publication.ts:8`, `src/browser-api.ts:6` —
     `@soverain/chromatic`. `packages/chromatic/` exists but contains **only**
     `src/hue.ts` and `src/reading.ts`: no `package.json`, so the workspace name
     does not resolve.
  3. `src/broker.ts:1` — `releaseMeshPayload` is not exported from
     `@soverain/harkness-core`'s barrel.
  4. `src/publication.ts:10` — `import … from "../../../fleet/src/will/mesh.js"`.
     A package reaching into `fleet/` by relative path violates root AGENTS.md
     §"Canonical Soverain authority" ("Deep imports into `src/**` … are
     prohibited"). This must be inverted before trust-core can ship: either
     `mesh.ts` moves into a package, or trust-core takes the ordering as an
     injected port.
- `packages/trust-core/test/typecheck-candidate.ts:17` already names two of the
  four repairs as the expected additions — treat it as the acceptance oracle.
- Standalone-trust is further along than sovereign-mesh. Its evidence
  (`reviews/standalone-trust-execution_20260910.rn`): revision two frozen at
  `fleet/type-change-candidates/staging/standalone-trust/inventory-2.json`, 43
  files, prepared digest
  `2615bbeb7fdbd5fe54991ed3eab2e5c9ea8e7d57cbf3bad424c0d1eabea724cb`; 17
  standalone cases / 99 assertions; 43/43 existing trust compatibility cases;
  18 Linux containment checks on Landlock ABI 6 under image
  `sha256:60ad276394be`; a cross-language integration test that moved 9,437,440
  bytes and was independently reproduced from Python.
- **The audit blocker, quoted:** *"The first independent audit session ended with
  a tool security-screening interruption before producing its final report… The
  static follow-up was also stopped by tool security screening, which reported
  that the content was flagged for possible cybersecurity risk. The auditor
  identity was `/root/standalone_audit`. No final independent audit file or
  approval receipt was produced… Further audit retries were stopped; an approved
  independent audit venue and the protected-change approval path are needed for
  activation."* `reviews/standalone-trust-independent-audit_20260910.rn` — the
  file the verdict belongs in — **does not exist**.
- **The entanglement that "deprioritize sovereign-mesh" does not dissolve.**
  `fleet/type-change-proposals/standalone-trust.rn` §4: *"The legacy trust-core
  root export and its mesh dependencies are a pre-existing unactivated candidate.
  A canonical combined activation must reconcile that prerequisite."* Superseding
  sovereign-mesh as a *design* does not remove its candidate from the
  *activation* path. See R-3.
- Sovereign-mesh's fifth audit
  (`reviews/wholenest-sovereign-mesh-frozen-audit-r5-20260911.rn`) returned
  *"verification incomplete… Corrected consumer tests, full Fleet evidence, real
  native interactions, external application and signed human approval remain
  outstanding."*

### 2.6 Repo hygiene — not blocking today, compounding by Wednesday

- `main` @ `4148c63` typechecks clean (`bunx tsc -b --pretty false` exit 0); the
  last 15 commits are well-formed conventional commits of real landed work.
- 149 local branches (84 `dd/*` from the dialectical-development experiment =
  56%), ~120 attached worktrees, 58 GB repo, `.git` alone 583 M, 339 `*.test.ts`
  in the main tree, one stash (`wip-fix-revert-check-cite-comma` on
  `build/renown-corpus-tooling`), **no `.github/workflows` at all** — every
  "green" in this repository is self-reported and local.
- 80 uncommitted paths right now: 16 modified tracked files (`fleet/`,
  `packages/renown-index/`, `products/reckon/`, `desk/session.rn`) and 64
  untracked. {<`prompts/*.md` are **expected and standing** under his
  per-prompt-logging instruction — they are not cleanup candidates and must not
  be deleted or "tidied". ^constraint ^standing-instruction>}
- The five `codex/protected-wholenest-sovereign-mesh-*` branches all point at the
  same commit as `main` HEAD: they are worktree placeholders for isolated audits,
  not history.

---

## 3. Phase structure

```
D1  Sat 09-12  FOUNDATION      A0 baseline · A1 renown barrel · D1 catscript · B0 the Will ADR
D2  Sun 09-13  AUTHORITY       B1 contract amendment · B2 dispatch executor (red) · A2 working-tree disposition
D3  Mon 09-14  DISPATCH LIVE   B3 executor green · B4 the Will dispatch gate · D2 security-atlas/trellis-core (conditional — see 2.3: reproduce green before merge)
D4  Tue 09-15  TRUST I         C1–C3 the four resolution repairs · C4 audit-venue resolution · E1 dogfood wave 1
D5  Wed 09-16  TRUST II        C5 independent audit · C6 protected-change landing · E2 dogfood wave 2
D6  Thu 09-17  DOGFOOD         E3 catscript parity · E4 trellis authoring · E5 process-integrity trial live
D7  Fri 09-18  CLOSE           A3 hygiene · F1 trellis research disposition · close-out ledger + gates
```

{<The critical path is **A0 → A1 → B0 → B1 → B2 → B3 → B4 → E***. Everything in
Stream C is parallel to it and gated on H4, not on Stream B. Stream F gates
nothing and may slip to zero without affecting the week. ^decision ^critical-path>}

{<**The single ordering rule.** Nothing dispatches through Will until B4 passes.
Until then, Stream E dispatches through
`subagent/orchestrator-commands/orchestrate.ts` exactly as the harness does
today, and Will's ordering is printed beside the dispatch as advisory. The point
of the week is that the *executor* becomes real, not that the first agent-run
task waits for it. ^rule ^no-blocking-on-b>}

---

## 4. Work streams

Streams A–F below are maximally parallel. Within a stream, tasks are sequential.
Each task names its owner model, its files, its acceptance, and its gate.

### Stream A — Foundation and hygiene

**A0 — Re-measure the tree. `^deterministic`**
Owner: orchestrator (script, no judgment). Blocks: everything that quotes a number.
- In a **fresh clone** at `main` 4148c63: `bun install --frozen-lockfile`,
  `bunx tsc -b --pretty false`, then one bounded `bun test` **per top-level
  group** — never a single whole-repo run. {<A whole-repo `bun test` goes from 229 MB /
  6 processes to 5230 MB / 528 processes in 15 seconds because three suites
  re-execute other suites as child `bun test` runs:
  `conformance/renown-e2e/final-sweep.test.ts`,
  `conformance/renown-e2e/vscode-doc-claims.test.ts`,
  `packages/harkness-native/test/staging-assembly.test.ts` (DECISIONS 2026-09-08).
  Shard or it dies. ^hazard ^sharded-runs-only>}
- Write the result to `reviews/gates/2026-09-12-week-baseline.rn` and replace
  `dev_status.rn` §Metrics "Last full-tree green".
- Acceptance: a quoted per-shard pass/fail/skip vector with the failing test
  **names** listed, `tsc -b` exit code, and the renown-file clean count. The
  house rule applies: quote the run or do not quote a number.

**A1 — Close the renown-index export gap. `^hybrid`**
Owner: Sonnet 5 executor; gate: isolated Fable. Depends: A0.
- Two possible routes; take (a) if D2 lands early, (b) otherwise.
  - (a) Land it as part of security-atlas r7 (D2) — the fix is already payload #20
    — then add `query.ts`'s `corpusIdentity` option as a separate commit.
  - (b) Standalone: add to `packages/renown-index/src/index.ts`, in the §2.3
    indexer block, `export type { DocumentIndexInput } from "./indexer.js";` and
    `indexDocumentInputs` alongside `indexCorpus`, matching r7's lines 60-61
    byte-for-byte so the two do not conflict later.
- Then, in both routes: commit `query.ts`'s `corpusIdentity?: "explicit"` option
  with **both** test variants (the r7 real-root case and the
  `trust://local/library` opaque-identity case) in
  `packages/renown-index/test/document-input.test.ts`.
- {<`packages/renown-index/src/index.ts` is a `/src/index.ts` path and therefore
  ADR-guarded per ADR-0003. The commit subject line must carry the ADR tag — the
  commit-msg hook reads the **subject**, not the body (DECISIONS 2026-09-02
  evening). ^constraint ^adr-guarded-surface>}
- Acceptance: `bun test packages/renown-index/test` green; a fresh `bunx tsc -b`
  over `packages/trust-core` no longer reports the `disclosed-index.ts` import;
  the exact-export sweeps still pass (`conformance/node-smoke-m2.mjs` pins an
  exact export set — adding a name inverts that assertion, exactly as happened on
  2026-08-13; update the pin in the same commit).

**A2 — Dispose of the 80 uncommitted paths. `^agentic`**
Owner: Opus 5 (judgment: each path gets a real boundary). Depends: A0.
- Produce `plans/PLAN_working-tree-disposition_20260912.rn` with one row per
  path: **commit here / stage for a protected change / leave (standing) /
  discard**, with a reason.
- Standing and untouched: `prompts/*.md` (9 files), and anything another live
  session owns. Under the one-checkout-per-session rule (DECISIONS 2026-09-07)
  this session does not delete another session's files.
- Known groupings, pre-classified by this plan:
  - `fleet/src/will/{tide.ts,mesh.ts}` + `fleet/src/cli.ts` → Stream B commits them.
  - `fleet/src/protected-change.ts` + `fleet/schemas/protected-change-preparation.schema.json`
    → **H4, human only.** Do not commit from an agent seat.
  - `packages/{trust-core,chromatic}/`, `packages/harkness-core/src/mesh-resource.ts`
    + its test → Stream C.
  - `packages/renown-index/{src,test}` → A1.
  - `fleet/type-change-{proposals,candidates}/**`, `reviews/wholenest-*` (14 files),
    `reviews/standalone-trust-*` → commit as the record of the audit rounds; they
    are evidence and belong in history.
  - `plans/*.rn` (4 new PLAN files), `plans/{build-viewer.ts,build-viewer.test.ts,viewer.html}`,
    `lexemes/` → the `wip/codex-2026-09-02` question in `dev_status.rn` Streams;
    his ruling, already pending.
  - `products/{reckon,winnow}/`, `desk/session.rn`, `.codex/config.toml` → their
    owning sessions.
- Acceptance: every one of the 80 paths appears in the plan exactly once with a
  decision; `git status --porcelain | wc -l` after execution equals the count of
  rows marked "leave (standing)".

**A3 — Prune branches, worktrees, stash. `^deterministic` + one human command**
Owner: orchestrator; execution of `-D`/`push` is H6. Schedule: D7.
- Delete the 84 `dd/*` branches after tagging each as
  `archive/2026-09-12/dd-<name>` (tag first; the tag is the reversal).
- Remove worktrees that are clean and merged; **never** remove a dirty worktree —
  snapshot it onto a branch and tag it, as the 2026-09-07 run did.
- Resolve the one stash (`wip-fix-revert-check-cite-comma` on
  `build/renown-corpus-tooling`) onto a branch.
- **Do not remove** `.worktrees/protected-security-atlas-r7`,
  `.worktrees/catscript`, or the `codex/protected-wholenest-sovereign-mesh-*`
  placeholders until D2 and C6 have landed — they carry unlanded payload bytes.
- Acceptance: branch count under 30; worktree count under 20; a quoted `du -sh
  .git` before and after; every deletion has a tag or a remote.

**A4 — The CI question. `^agentic`, decision only**
Owner: Opus 5. Schedule: D7. {<There is no `.github/workflows` in this
repository, so "green" has never been independently reproduced by a machine
neither the producer nor the gate controls. This plan does **not** add CI this
week — a new CI system mid-rebuild is a second moving part — but it writes the
ADR that decides whether the sharded A0 procedure becomes a committed script
(`scripts/verify-tree.ts`) that any seat can run, which is the cheap 80%.
^decision ^scope-cut ^deferred>}

### Stream B — Will authority and the dispatch executor

{<This stream deliberately changes a standing safety decision. It gets its own
ADR, its own contract, its own red suite, and its **own independent Fable gate
(B4) separate from the merge gate** — because the failure mode is not a broken
test, it is a system that grants authority correctly and for the wrong reason.
^decision ^own-gate ^stakes>}

**B0 — ADR-0051: the prohibition split, resolved. `^agentic`**
Owner: Opus 5 architecture; review: fresh Fable. Depends: H1. Schedule: D1.
- File `adr/0051-will-dispatch-and-the-prohibition-split.rn`, Status: Proposed,
  ruling by Sarthak.
- It must close `principles/will.rn` §Open `^prohibition-split` explicitly, and
  say which of the four prohibited uses is lifted, in what direction, and what
  replaces it. Draft the split this way and make him rule on the boundary:

  | prohibition | proposed disposition |
  |---|---|
  | `person or agent evaluation` | **KEPT.** Will ranks works and memories. The dispatch executor consumes the ranking of *work*; it never computes or reads a per-agent score. |
  | `project authority` | **KEPT.** |
  | `runtime authority` | **LIFTED, narrowly** → replaced by `runtime authority beyond ordered work selection`. Will may determine *which work is next*; it may never determine *what a scope allows*. `allows()` remains untouched and no will value ever enters it. |
  | `fleet activation` | **KEPT.** Dispatch is not activation, promotion, or an epoch change. |

- {<The design question Sarthak must actually rule on, stated plainly so it is
  not decided by default: **does routing choose the agent, or only the work?**
  Option W (recommended): Will orders the *work queue*; agent selection stays
  round-robin/capability-match and is outside Will. Option A: Will also ranks
  *agents* and routes work to the highest-ranked. Option A lifts "person or agent
  evaluation" as well, makes every agent's ledger a gradient it can climb, and
  runs head-on into the wall precondition. This plan builds W and leaves A as a
  named, unbuilt extension. ^question ^L6 ^defaults-in-effect(W)>}
- File the question on the design-questions viewer (`design-questions/*.rn` +
  `viewer.html`, ADR-0024) with W as the default in effect, and regenerate the
  viewer with its builder — that is the only question surface.
- Acceptance: ADR filed; the viewer republished; `principles/will.rn` §Open's
  `^prohibition-split` sequence amended to point at ADR-0051 (this is an append,
  authored as renown).

**B1 — Amend the contract. `^hybrid`**
Owner: Sonnet 5; TDD first. Depends: B0 ruled, H1 done. Schedule: D2.
- Files: `fleet/src/will/contracts.ts` (the `REQUIRED_WILL_PROHIBITED_USES`
  constant at :28 and its validator at :303), `principles/will.rn` (§"What the
  system may never do" — an appended amendment sequence, never an in-place
  rewrite of a standing claim), `fleet/src/will/AGENTS.md` is **H1, not this task**.
- {<Every existing `will-policy@1` record in the tree and in every fixture carries
  the old four strings and must keep validating. Do **not** mutate the four values
  in place. Add the lift as a fifth field or a versioned policy — `will-policy@2`
  — with a migration that maps @1 forward. `fleet/test/will-replay.test.ts` is
  already red on main because its fixture policy lacks three newer value kinds
  (DECISIONS 2026-09-02); do not make that worse. ^hazard ^byte-replay
  ^do-not-mutate-values>}
- Acceptance: `fleet/test/will-*.test.ts` green including `will-tide` 15/15;
  `tide-replay` on an existing tide is still **byte-identical**; a policy that
  omits the kept prohibitions is still rejected with the same message.

**B2 — The dispatch executor, red. `^hybrid`**
Owner: tdd-developer (Fable authors the suite) then Sonnet 5. Depends: B1. Schedule: D2.
- New files: `fleet/src/will/dispatch.ts`, `fleet/test/will-dispatch.test.ts`,
  and a `dispatch` action in `fleet/src/will/cli.ts` beside `tide-report`.
- Contract (write this into `specs/contracts/will-dispatch.rn` before code):
  ```
  dispatchPlan(input: {
    tide: TideRecord,                    // the ranked subjects, unmodified
    candidates: readonly WorkItem[],     // work resolved from the backlog
    capacity: readonly AgentSlot[],      // named slots, capability-tagged
    policy: WillPolicy,                  // must validate under B1
  }): {
    schema: "will-dispatch@1",
    tideId: string,                      // the exact tide this plan reads
    ordered: readonly DispatchAssignment[],
    unassigned: readonly { workId: string; reason: string }[],
    derivation: readonly string[],       // per assignment, why it sits where it does
  }
  ```
- Six laws the suite must pin, each with a negative probe beside it:
  1. **Replay.** The same tide + candidates + capacity + policy produces a
     byte-identical plan. No clock, no RNG, no network. (Will's whole ledger is
     reduced rational arithmetic; the plan inherits that or it is not Will.)
  2. **Work, not people.** The plan's inputs contain no per-agent score and the
     implementation reads none. A mutation that introduces an agent ranking must
     turn the suite red.
  3. **Ordering only.** `dispatchPlan` returns data. It spawns nothing, grants
     nothing, calls no `allows()`, touches no epoch, invokes no promotion. The
     negative probe: a mutation that makes it call the broker fails the suite.
  4. **Derivation.** Every assignment carries the chain that produced it —
     the tide entry, its weight, the capability match. An assignment with an
     empty derivation is invalid.
  5. **Empty and degenerate.** No candidates, no capacity, a tide with an empty
     contact sheet, a work item matching nothing → `unassigned` with a stated
     reason, never a silent drop and never an arbitrary pick.
  6. **Prohibition carried.** The plan record carries the policy's
     `prohibitedUses` forward verbatim, like `WillSnapshot` does, so the
     consumer of a plan can see what the plan was allowed to be.
- Acceptance at B2: the suite exists and is **red** for the right reasons (missing
  module, not wrong assertions), with the mechanical vacuity check the house uses.

**B3 — The dispatch executor, green + the harness seam. `^hybrid`**
Owner: Sonnet 5. Depends: B2. Schedule: D3.
- Implement `dispatch.ts`; add `fleet will dispatch --tide <id> --candidates
  <file> --capacity <file> [--json]`.
- The seam to the existing harness: `dispatchPlan` emits an ordered list; the
  orchestrator turns each assignment into a `TaskRequest` and pipes it to
  `subagent/orchestrator-commands/dispatch-task.ts` or batches into an
  `OrchestrateRequest` for `orchestrate.ts`. {<The executor must **not** spawn
  agents itself. Law 3 above is the whole safety argument: Will orders, the
  harness spawns, and the two stay separable so the ordering can be audited
  without reading a process tree. ^decision ^separation ^safety-argument>}
- Every dispatched subtask still carries `test_content` (ADR-0002, and his
  standing process rule). The executor does not relax that.
- Acceptance: suite green; two replay runs byte-identical; `fleet will dispatch`
  over the live ledger produces a plan whose derivation a human can check by hand
  against `tide-report`.

**B4 — The Will-authority gate. `^agentic`**
Owner: **a fresh Fable seat that has produced nothing in Stream B**; fresh clone.
Depends: B3. Schedule: D3. This is a merge condition.
- The gate brief asks, beyond the usual re-derivation:
  - Does any code path let a will value reach `allows()`, a scope grant, a
    promotion, or an epoch change? Trace it, do not assume it.
  - Mutation set, minimum: (i) make the plan read an agent score; (ii) make it
    spawn; (iii) remove the derivation; (iv) make replay clock-dependent;
    (v) drop a kept prohibition from the forwarded list. All five must be killed.
  - Does the ADR-0051 text match what the code does, clause by clause?
  - Does `principles/will.rn` still say something true after the amendment?
- Verdict goes to `reviews/gates/2026-09-14-will-dispatch.rn` verbatim, per the
  standing convention in `reviews/gates/README.rn`.

### Stream C — Trust (standalone-trust is the week's deliverable)

{<Sovereign-mesh is superseded as a design and is **not** worked on this week.
It is not deleted, and its candidate is not abandoned, because standalone-trust's
own proposal makes it an activation prerequisite (R-3). ^decision ^superseded-not-deleted>}

**C1 — Give trust-core a package. `^hybrid`** Owner: Sonnet 5. Depends: A1. Schedule: D4.
- Author `packages/trust-core/package.json` (`@soverain/trust-core`, `private:
  true`, `type: module`, `exports` with the `bun`/`types`/`default` triple, deps
  on `@soverain/renown-core`, `@soverain/renown-index`, `@soverain/harkness-core`,
  `@soverain/chromatic`, plus the pinned `canonicalize 5.0.0`,
  `libsodium-wrappers 0.8.4`, `hpke-js 1.8.0` the proposal names) and
  `packages/trust-core/src/index.ts` as a **flat, named** barrel — star exports
  are forbidden by the house contract convention (`specs/contracts/m2-interfaces.rn`
  §0 reasoning, applied everywhere since).
- {<The staged `package.json` for trust-core is a **protected export path** named
  in `fleet/type-change-proposals/standalone-trust.rn` §3. The agent authors it
  into `fleet/type-change-candidates/staging/standalone-trust/`, never directly
  into `packages/trust-core/`. Installing it is the controller's act (C6).
  ^constraint ^protected-change ^staging-not-installing>}
- Acceptance: `bunx tsc -b` over the staged candidate is clean;
  `packages/trust-core/test/typecheck-candidate.ts` passes both of its declared
  expectations.

**C2 — Make `@soverain/chromatic` a real workspace. `^hybrid`** Owner: Sonnet 5. Schedule: D4.
- `packages/chromatic/package.json` + `src/index.ts` exporting exactly `parseHue`
  and `chromaticView` (the two names trust-core imports), plus a colocated test.
- {<`bunfig.toml` pins `[install] linker = "hoisted"` (DECISIONS 2026-09-02) —
  adding a workspace means re-running `bun install` so all 20 `@soverain` root
  links resolve. Expect the root-link count in the gate brief to move from 19 to
  20 or 21; say so in the brief or the gate will read it as drift. ^hazard ^linker>}

**C3 — Export `releaseMeshPayload`, and invert the fleet import. `^hybrid`** Owner: Sonnet 5. Schedule: D4.
- Add `releaseMeshPayload` (and the `mesh-resource.ts` types trust-core imports)
  to `packages/harkness-core/src/index.ts`. **ADR-guarded `/src/index.ts`
  surface — ADR tag in the commit subject.**
- Replace `packages/trust-core/src/publication.ts:10`'s
  `import { orderPublishedMeshWill } from "../../../fleet/src/will/mesh.js"` with
  an injected port: `publication.ts` takes an `orderPublished: (resources,
  house, evaluations) => readonly string[]` parameter, and `fleet/src/will/mesh.ts`
  supplies it at the call site in fleet. {<This is the right direction of
  dependency regardless of trust: a package must not import a product's internals,
  and `fleet` is the consumer, not the library. It also removes trust-core's
  coupling to the Will change happening in parallel in Stream B. ^decision
  ^dependency-direction ^decouples-b-and-c>}
- Acceptance: `bun test packages/trust-core/test` — the target is the whole
  directory, not just `core.test.ts`. Today it is 16 pass / 15 fail / 14 errors;
  the acceptance bar is **0 errors** and a failing set that is explained
  test-by-test.

**C4 — Resolve the audit-venue blocker. `^agentic`, decision first** Owner: Opus 5 + H5. Schedule: D4. **Blocks C5.**
{<This is not "retry the audit". Two independent audit sessions were terminated
by the reviewing tool's own security screening, which classified standalone
Trust's content — signed releases, HPKE envelopes, Landlock containment, attack
tests — as possible cybersecurity risk. A third retry from the same venue has no
reason to behave differently, and the previous run already recorded that "further
audit retries were stopped". The blocker is a property of the venue, not of the
bytes. ^risk ^named ^not-a-retry>}
- Deliverable: `plans/PLAN_audit-venue_20260912.rn` presenting, with cost and
  what each one gives up, the venues below. Sarthak rules (H5).
  1. **Decompose the review.** Split the 43-file payload into audit units that
     can each be reviewed without the combination that trips the screen —
     canonicalization and wire codec; signature and DSSE; HPKE and streaming;
     grants, revocation and expiry; IPC and CLI; Linux containment. Each unit
     gets its own auditor identity and its own verdict file; a final integrating
     verdict cites the six. *Gives up:* cross-cutting attack reasoning, which must
     then be an explicit seventh unit with the same problem in miniature.
  2. **Change the seat.** Audit from a different model family or a different
     tool venue than `/root/standalone_audit` — the box (`soverain-hetzner`) with
     one of the five named Codex homes (Ariel, Raza, Taiga, Hue, Kavi,
     DECISIONS 2026-09-08), under its own agent unit and bound. *Gives up:*
     nothing structural; costs setup and an unfamiliar seat.
  3. **Audit the evidence, not the exploit.** Freeze the payload and hand the
     auditor a derived artifact — the contract, the diff, the test manifest, the
     containment receipts — with the attack-test source as digests plus a
     read-on-request channel. *Gives up:* the auditor's ability to find a defect
     in a test that is itself wrong, which is exactly what the r1 audit found
     ("the earlier fifteen checks were insufficient to establish the advertised
     protocol restriction"). Weakest option; name it so it is rejected on purpose.
  4. **Human audit of the security core.** Sarthak reviews the crypto boundary
     himself; agents audit everything else. *Gives up:* his time, which is the
     scarcest input in the week.
- {<Whatever is chosen is recorded as an **ADR**, not a footnote, because it
  changes what "independent audit" means in this repository for every future
  security-adjacent candidate — and there will be more. Recommended:
  ADR-0052, option 1 + option 2 together. ^decision ^precedent-setting>}
- Acceptance: the ADR is filed and ruled; the chosen venue is named with an
  identity; `reviews/standalone-trust-independent-audit_20260910.rn` has an owner
  and a date.

**C5 — Run the independent audit. `^agentic`** Owner: per C4's ruling. Depends: C1–C4, H4. Schedule: D5.
- Freeze first: recompute `inventory-2.json`'s digest
  (`2615bbeb…724cb`) **before and after** the review and record both, as the
  sovereign-mesh audits do. Any changed byte invalidates the audit (root
  AGENTS.md §"Protected type surface").
- The implementer and the auditor must have distinct identities. The auditor
  reads root AGENTS.md first.
- Output: `reviews/standalone-trust-independent-audit_20260910.rn` (keep the
  date in the name — it names the candidate, not the review day), with an
  explicit verdict line and an explicit non-receipt line, matching the r7 audit's
  shape.

**C6 — Land through the controller. `^deterministic` + human receipt** Owner: controller. Depends: C5, H4. Schedule: D5.
- `prepareProtectedChange` → `freezeProtectedChange` → auditor receipt → human
  approval receipt → `finalizeProtectedChange` (the four exports at
  `fleet/src/protected-change.ts:535/679/740` and `verifyProtectedChange:453`).
- The commit the controller creates records `AI-Authored: true`,
  `Human-Approved: true`, the proposal/candidate/audit digests and the approval
  receipt id, and **stops before push, activation, promotion or deploy**.
- {<Do not activate from a dirty checkout or a candidate worktree (root AGENTS.md
  §"Safety and preservation"). The protected-surface, stack, parity and
  impacted-consumer gates must have passed. If any has not, the honest outcome is
  a frozen, audited, unactivated candidate — which is a real week's deliverable
  and should be reported as one rather than forced. ^constraint ^honest-stopping-point>}

### Stream D — Landings (cheap, high-leverage, unblock dogfooding)

**D1 — Land CatScript. `^deterministic`** Depends: H2, H3. Schedule: D1.
- After his ruling and his `rm -r catscript/`: `git merge --ff-only
  build/catscript`; delete the four workstream branches; remove
  `.worktrees/catscript-gate` and `-gate2`.
- Flip ADR-0050's Status per his ruling. {<An `Accepted` ADR body admits only
  **appended** amendments, and amendability is read from the **committed** status
  so a same-commit status flip cannot unlock a body (the check-adr rule, DECISIONS
  2026-09-02 afternoon C4). Take any text amendments **before** the flip, in a
  separate commit. ^hazard ^adr-hook ^order-of-commits>}
- `dev_status.rn` Streams row updated; DECISIONS entry appended.
- Acceptance: `main` contains `catscript/`; `bun test catscript/test` green from
  the primary; the branch list shrinks by five.

**D2 — Land security-atlas r7, and with it trellis-core. `^deterministic` + ceremony, gated on reproduction** Depends: H4. Schedule: D3.
- {<**Do this first, before anything else in D2**: `bun test
  packages/trellis-core/test packages/renown-index/test/document-input.test.ts`
  in a fresh checkout of the candidate. As of 2026-09-12 this does not pass —
  1 pass / 41 fail / 1 error, a reproducible `spacetime.ts` circular-init bug —
  against a verification record in the candidate's own audit trail that claims
  45/45 green. Until someone gets a real green run and can say why the earlier
  one differs (stale record vs. environment sensitivity vs. a regression since),
  D2 is a debugging task, not a merge. Do not proceed past this bullet on the
  strength of the existing record alone. ^hazard ^blocking-reproduction>}
- The candidate is otherwise prepared, frozen, digest-pinned and its independent
  behavioral audit found no new defect in the reviewed scope:
  manifest `fleet/protected-changes/security-atlas-r7/manifest.json`
  (digest `58dbd9fb…852a05`), candidate digest `f6237768…825215`, patch digest
  `1bcee022…480670`, 98 payloads / 99 final paths, base `4148c637…` = `main` HEAD,
  `verifyProtectedChange(requireArtifacts=false)` → `ok: true` at both boundaries.
  None of that substitutes for a passing test run.
- What must still be true before it lands:
  1. The reproduction bullet above, green, witnessed by whoever runs it.
  2. H4 (the `prepare` operation is human-approved).
  3. A signed **human approval receipt** — the r7 audit explicitly states it is
     "not a passing controller receipt, approval, signed commit, activation,
     promotion, deployment or release qualification".
  4. The base is still `4148c63`. **If anything else lands on `main` first, the
     candidate is invalidated and must be re-prepared at the new base.**
     {<This is the strongest argument for sequencing D2 **before** A1's standalone
     route and before Stream B's first merge — if it clears reproduction at all.
     Every commit to `main` this week costs a re-freeze of a 98-payload
     candidate. Either land D2 on D1/D2 morning, or accept and schedule the
     re-preparation. ^hazard ^base-pinning ^sequencing>}
- Acceptance: a freshly-witnessed `packages/trellis-core` 45/45 (or corrected
  count) green from a clean clone — not the existing record; then
  `specs/contracts/trellis-toolchain.rn` on `main`;
  `packages/renown-index/src/index.ts` carries the barrel fix (A1 route (a)
  satisfied); the r7 audit and manifest committed as the record.
- {<`bun test packages/trellis-core/test` takes ~14.8 s and includes real `lake`
  and real `rustc` invocations. It therefore has the same Lean prerequisite as
  catscript (H7). Confirm before landing whether the Lean/Rust legs skip or fail
  when the toolchain is absent — a suite that silently skips its two hardest
  tests is worse than one that fails. This is a specific thing for the D2 gate to
  check, in addition to the reproduction bullet above. ^hazard
  ^toolchain-dependent-suite>}
- If reproduction cannot be gotten green within the time D2 has this week, treat
  trellis-core as **not landable this week** and fall back to Stream F's
  research-disposition framing for it — i.e. real and promising, not yet usable.
  This is a legitimate outcome, not a failure of the plan.

**D3 — Archive `codex/trellis-research`. `^deterministic`** Schedule: D7.
- Tag as `archive/2026-09-12/codex-trellis-research`, record in DECISIONS that
  `research/trellis/`'s toy interpreter (`viewer/studio/engine.ts`) is superseded
  by `packages/trellis-core`, and keep the ~40 design docs as provenance.

### Stream E — Dogfooding: build the stack with the stack

{<The targets below are taken from the repository's own backlog
(`dev_status.rn`, `DECISIONS.rn` 2026-09-02 night §next, 2026-09-08 §owed), not
invented for the demo. Each one is work that was already owed; the dogfooding is
that it gets *ordered by Will, dispatched through the harness, written in renown,
and where it fits, built in catscript or authored through trellis.* ^decision
^backlog-sourced>}

**E1 — T3.1 arc-core, dispatched through Will. `^agentic`** Schedule: D4. Depends: B3 (or fallback).
The named next item in plan order. Four sub-tasks, each its own TaskRequest:
  1. Move the exact-rational module out of `fleet/src/will/rational.ts` into
     `packages/arc-core`.
  2. Retire the fleet evaluator in favour of the fused evaluator landed at T2.2.
  3. Reconcile `fleet/src/will/influence-scan.ts`'s reading of
     `^influence(name[0.75])` — it maps the decimal to a materiality tier — with
     the record model's reading of the same token as an exact share. **One token,
     two meanings, two readers**; the gate that found it said T3.1 reconciles it.
  4. Rekey accumulators by `(house, handle)` — today a bare handle lets a
     same-named node in two houses pool silently.
Plus the five items the T2.2 gate left owed: build the influence graph once per
tide; store the written `^about` handle on the fold graph; pin `checkRecord` on
the T5 record; keep arc-core off the ungated primitive `fold/ledger.ts` still
exports; guard `memoir` against a tide from another graph.
- {<E1 is the **flagship dogfood**: the work being ordered by Will is the
  rebuilding of the very engine that computes the ordering. That is either the
  best demonstration of the week or the clearest instance of the instrument
  measuring itself — the stack-sprints program already learned the rule
  *"instrument-never-measures-itself"*. Mitigation: the tide that orders E1 is
  computed **before** E1 starts and pinned by `tideId` in every TaskRequest, so
  the ordering cannot drift as the evaluator it ranks is rewritten.
  ^hazard ^self-reference ^pinned-tide>}

**E2 — Writ native: the two unwritten modules and the two real defects. `^hybrid`** Schedule: D5.
- `packages/writ-core/test/native/` has 13 red suites; 9 modules are built and
  green. Unwritten: `merge.ts` and `attr-index.ts` (with `desks.ts` behind it).
- Two defects in **landed** code, neither a missing module:
  - `invariant` 7 pass / 1 fail — "replay between adjacent checkpoints reproduces
    the later one" fails with `applyDelta: removed bytes at offset 0 do not match
    content`. A genuine reconstruction bug.
  - `bench` 6/1 — "per-append cost at the largest size is at most 1.5x the
    smallest" fails at **2.02x** (0.4471 ms/append at n=500 → 0.9032 at n=8000).
    That is the law guarding the quadratic mechanism the whole design exists to
    kill. A measured super-linear signal, not noise.
- {<Fix the two defects **before** writing the two modules. A green `merge.ts`
  built on a broken reconstruction path is a module that passes and lies.
  ^decision ^order-of-work>}

**E3 — CatScript parity build. `^hybrid`** Schedule: D6. Depends: D1, H7.
- Target: **the exact-rational arithmetic module** — pure, total, finite, no IO,
  no generics beyond what §5 allows, and it is being moved anyway by E1. Rebuild
  it in CatScript, compile to Rust, and assert byte-identical output against the
  TypeScript implementation over a shared vector corpus, exactly as
  `catscript/test`'s seven examples already do (interpreted vs compiled).
- {<Why this target and not something bigger: CATSCRIPT.rn §5 says v0 has no
  effect/IO type, no dependent interfaces, no derived Functor, most of ArkType
  absent, and no move analysis (the emitted Rust clones everywhere). A pure
  rational module is inside every one of those limits; a parser, a store, or
  anything touching the filesystem is outside them. Picking a target catscript
  cannot express is the fastest way to make the dogfood report a language failure
  that is really a scoping failure. ^constraint ^target-selection ^price-list>}
- Acceptance: three artifacts agree byte-for-byte on the corpus — TS, CatScript
  interpreted, CatScript→Rust compiled. Record the delta in `CATSCRIPT.rn` §7.

**E4 — Author through trellis. `^agentic`, conditional on D2 actually reproducing green** Schedule: D6. Depends: D2.
- {<This task only makes sense if D2 got a real, witnessed green run — see 2.3
  and D2's blocking bullet. Do not schedule E4 on the assumption that
  trellis-core works; check D2's outcome first. If D2 fell back to "not
  landable this week," skip E4 and let F1 stand as the week's trellis output
  instead. ^dependency ^conditional-on-d2>}
- Take one real document this week produces — the ADR-0051 text is the natural
  choice — and author it through `packages/trellis-core`'s workspace path rather
  than by hand: first-claim literals preserved, executable profile, canonical
  compiler round-trip, the live draft index. Its suite already pins all of those
  behaviours (once reproduced green); this is the first use by someone who did
  not write it.
- Record the honest result, including what was worse than typing. {<A dogfood
  that reports only success is a marketing artifact. The retrieval-debt
  convention (AGENTS.md §"Search and query") is the house's existing form for
  this: what was asked, why the structure could not answer it, the rags that
  would have, the spans that should carry them. Use it. ^rule ^record-the-debt>}

**E5 — Make the process-integrity trial live. `^hybrid`** Schedule: D6. Depends: B3.
- DECISIONS 2026-09-08 §owed: *"the trial cannot start until a dispatcher calls
  `assign.ts` for every session it launches — the draw, the prompt block and the
  read-back exist and are tested, but nothing in the fleet calls them yet."*
- The Will dispatch executor **is** that dispatcher. Wire `dispatchPlan`'s
  emission path to call `research/process-integrity/harness/assign.ts` for each
  assignment and to carry the returned prompt block into the TaskRequest.
- {<This closes an owed item, dogfoods Will dispatch, and starts a randomized
  trial whose unit is exactly what this week produces — agent sessions. It is the
  highest-value single wire in the plan. Two constraints from that program's own
  ruling: the draw is **blocked within an (slot, hour-band) stratum**, not an
  independent coin flip; and the flip mechanism is text-only and never edits
  product code. Do not let the dispatch wiring quietly widen either.
  ^decision ^closes-owed ^two-birds>}
- Also owed there and cheap while in the file: `math-check` is the one registry
  slot with no challenger, and it is the locus his commissioning prompt named.
  Fill it only if E1–E4 are clear — the program's own lesson is that writing a
  challenger to close a gap noticed the same hour is how the failure it studies
  comes about.

### Stream F — Trellis research (non-gating)

**F1** — After D2 (regardless of whether D2 reproduced green — F1 is the place
this gets written down either way), re-read `research/trellis/`'s ~40 design
docs **against the actual `trellis-core` on disk** and write one document:
which of the four layers (Renown engine, Athena reasoning, TypeScript
structural bindings, Lean formal verification, Rust operational execution) the
package actually implements, which are still aspirational, and whether its own
test suite currently passes. {<`trellis-core` ships a Lean backend and a Rust
backend today, so at minimum the "no Lean or Rust layer exists at all" reading
is false and the research docs need reconciling with the code. But "ships a
backend" and "the backend's tests currently pass in this environment" are
different claims — see 2.3 — and F1 should say both honestly rather than
inheriting either of this plan's two earlier, contradictory readings. This is a
half-day of reading, and it gates nothing. ^scope ^non-gating>}

---

## 5. Integration points and contracts

{<These are the seams where two streams must agree. Each names the file that
holds the contract, so neither side is guessing. ^rule ^contracts-not-conventions>}

| # | Seam | Contract lives at | Owners | When |
|---|---|---|---|---|
| I1 | renown-index barrel — two divergent uncommitted versions (§2.1) | `packages/renown-index/src/index.ts`, matching r7 lines 60-61 byte-for-byte | A1 ↔ D2 | D1–D3 |
| I2 | Will dispatch → the subagent harness | `specs/contracts/will-dispatch.rn` §"the seam": plan out, `TaskRequest` in; the executor never spawns | B3 ↔ E1/E5 | D3 |
| I3 | trust-core ↔ fleet will ordering | the injected `orderPublished` port (C3), replacing the relative import at `publication.ts:10` | C3 ↔ B | D4 |
| I4 | trust-core ↔ chromatic | `packages/chromatic/src/index.ts` exports exactly `parseHue`, `chromaticView` | C2 ↔ C1 | D4 |
| I5 | trust-core ↔ harkness-core | `releaseMeshPayload` + mesh-resource types on the harkness-core barrel | C3 ↔ C1 | D4 |
| I6 | any `main` commit ↔ security-atlas r7's pinned base | the manifest's `baseCommit 4148c637…` | D2 ↔ everything | D1–D3 |
| I7 | Will dispatch ↔ process-integrity draw | `research/process-integrity/harness/assign.ts`'s prompt-block header lines, read back by `derive.ts` from the agent log | B3 ↔ E5 | D6 |
| I8 | catscript rational ↔ arc-core rational | one shared vector corpus, byte-compared three ways | E1 ↔ E3 | D6 |

---

## 6. Risk register

{<Named risks with owners and triggers. R-1 and R-2 are the two that can cost the
week; R-6 is the one most likely to be discovered too late. ^risk ^register>}

**R-1 — Lifting Will's runtime-authority prohibition before the wall stands.**
*Severity: high. Owner: Sarthak + B4 gate.*
`principles/will.rn` §"The wall precondition" states the problem exactly: an
agent that can read its own relevance ledger can climb it, and the model is
honest only once Harkness provable separation walls the ledger from the agents it
values. Phase 0 is not finished. Lifting the prohibition now means dispatch order
is derived from a ledger that the dispatched agents can read and, in principle,
influence.
*Mitigations, all three:* (a) Option W in B0 — Will orders **work**, never agents,
so there is no per-agent gradient to climb; (b) Law 3 in B2 — the executor
orders and never acts, so a corrupted ordering costs sequencing, not authority;
(c) the ledger's **write** path stays where it is — dispatched agents ingest
nothing. *Trigger to stop:* if any design pressure during the week pushes toward
Option A (ranking agents), stop and re-rule. That is a different ADR.

**R-2 — The standalone-trust audit cannot be completed in any available venue.**
*Severity: high. Owner: C4 + H5.*
Two sessions terminated by the reviewing tool's own security screening. A third
retry from the same venue is not a plan. If none of C4's four options is
acceptable, the honest week-end state is *a frozen, verified, audited-by-the-
implementer, independently-unaudited candidate* — which must be **reported as
such** and must not be landed through the controller. *Trigger:* if C4 is not
ruled by end of D4, C5/C6 drop out of the week and Stream C's deliverable becomes
C1–C3 plus the frozen candidate.

**R-3 — Deprioritizing sovereign-mesh does not remove it from the activation path.**
*Severity: medium. Owner: C6.*
`fleet/type-change-proposals/standalone-trust.rn` §4: the legacy trust-core root
export and its mesh dependencies are a pre-existing unactivated candidate, and
"a canonical combined activation must reconcile that prerequisite". Sovereign-mesh's
r5 audit is "verification incomplete". So the standalone landing may require
either reconciling an incompletely-verified prerequisite or explicitly scoping it
out. *Mitigation:* C1's `src/index.ts` barrel decides this — if the standalone
surface can ship without re-exporting the mesh surface, the prerequisite is
scoped out and that scoping is an ADR clause. Settle it in C1, on D4, not in C6
on D5.

**R-4 — Landing anything on `main` invalidates the security-atlas r7 candidate.**
*Severity: medium, certainty high. Owner: D2 sequencing.*
Base pinned at `4148c637…`. 98 payloads. Re-preparation is not free.
*Mitigation:* land D2 first, or explicitly budget the re-freeze. Do not discover
this on D3.

**R-5 — `fleet/src/protected-change.ts` is a governance control an agent may not touch.**
*Severity: high if missed. Owner: H4.*
The `prepare` operation the whole week's landing path needs is an uncommitted
edit to a file root AGENTS.md places outside the agent route. Every downstream
task that "just needs prepare" is blocked on a human. *Mitigation:* H4 is first
in the handoff batch; if it is refused, the week's landings all become
frozen-candidate deliverables.

**R-6 — The tree's real state is unknown, and the status line is three weeks old.**
*Severity: medium, likelihood high. Owner: A0.*
`dev_status.rn` §Metrics says 1697/0 (2026-08-20); later measurements in the same
file say 3271/12/9; the security-atlas r7 verification records `fleet-stack` at
521 pass / **9 fail** and `renown-targeted` at 1093 / **2 fail** on 2026-09-11,
with the nine including four Will attention-pool and replay tests. {<If the Will
suite is red **before** Stream B starts, every B-stream verdict is measured
against a moving baseline and the gate cannot attribute a regression. A0 must
establish and publish the Will suite's exact failing-name set before B1 changes
one byte of `contracts.ts`. ^hazard ^baseline-before-change>}
*Mitigation:* A0 runs first, sharded, in a fresh clone, and its numbers are the
week's only quotable baseline. The house rule stands: a count taken in a shared
checkout is not a count.

**R-7 — Toolchain absence silently degrades two suites.** *Severity: medium. Owner: H7 + D2 gate.*
Lean 4.33.1 exists only in a dead session's scratchpad and `~/.elan` is outside
the writable boundary. Both `catscript/test` and `packages/trellis-core/test`
invoke real Lean and real Rust. Determine whether they **skip** or **fail** when
the toolchain is absent, and make them fail loudly.

**R-8 — Self-reference in E1.** *Severity: medium. Owner: E1.*
Will orders the rebuild of the evaluator that computes the ordering. *Mitigation:*
pin `tideId` in every TaskRequest before E1 begins; never recompute the tide
mid-stream. (The stack-sprints program's own rule: the instrument never measures
itself.)

**R-9 — Parallel-agent load on an unpruned tree.** *Severity: medium. Owner: A2/A3.*
58 GB, ~120 worktrees, 149 branches, no CI, and a week of heavy parallel dispatch.
The 2026-09-08 measurements: an unbounded whole-repo `bun test` reached 5230 MB /
528 processes; a writing agent is 224–446 MB, but an agent running builds inline
peaked at 7.2 GB. *Mitigation:* sharded test runs only; one worktree per session
(the standing rule); A3 on D7 rather than D1 so pruning never races a live
candidate.

**R-10 — Two sessions in the primary checkout.** *Severity: medium, precedent exists.*
Commit `95916c5` once captured another session's file mid-edit. *Mitigation:* the
one-checkout-per-session rule (DECISIONS 2026-09-07): every writing session takes
`.worktrees/<slug>` on its own branch; the primary is where `main` is read,
pulled and pushed. `git -C <tree>` on every call; never `git add -A` in a tree
one does not own.

---

## 7. ADRs owed this week

| ADR | Subject | Owner | Day |
|---|---|---|---|
| 0050 | CatScript (already Proposed) — **his ruling** | Sarthak | D1 |
| 0051 | Will dispatch and the prohibition split — which prohibition is lifted, W vs A | Opus 5 drafts, Sarthak rules | D1–D2 |
| 0052 | The independent-audit venue for security-adjacent candidates | Opus 5 drafts, Sarthak rules | D4 |
| 0053 | trellis-core is the canonical trellis; `research/trellis` is provenance — write this only if D2 reproduced green; otherwise write the honest D7 status instead (real prototype, not yet passing, not yet canonical) | Opus 5 | D7 |
| 0054 *(if taken)* | The tree-verification script as the standing baseline procedure (A4) | Opus 5 | D7 |

Every ADR that lands as `Accepted` takes its text amendments in a **prior**
commit — the hook reads the committed status, and an `Accepted` body admits only
appended amendments.

---

## 8. Cost routing

{<Three classes, routed by what the task actually requires, so the week does not
pay agentic prices for deterministic work. ^decision ^cost-routing>}

- **Deterministic (script or template; no model):** A0's sharded run and its
  report; A3's tag-then-delete; D1 and D2's merge/ceremony mechanics; C6's
  controller invocation; every digest recomputation; viewer regeneration (always
  by its builder, never by hand — the 2026-09-07 gate caught a hand-rebuilt
  viewer with six wrong dates).
- **Hybrid (red suite by Fable, implementation by Sonnet 5):** A1, B1, B2→B3,
  C1, C2, C3, E2, E3, E5. The pattern the harness already enforces: the test is
  the dispatch payload, and `test_content` is mandatory on every subtask.
- **Truly agentic (Opus 5 architecture / fresh Fable judgment):** B0's ADR and
  the W-vs-A question; B4's gate; C4's venue decision; A2's per-path disposition;
  E1's reconciliation of two readings of one rag; E4's honest dogfood record;
  every merge gate.

---

## 9. Dependency governance

One library per capability class; every addition documented with its reason.
Additions this week, all pre-declared in `fleet/type-change-proposals/standalone-trust.rn`:

| Capability | Library | Pin | Why this one |
|---|---|---|---|
| JSON canonicalization | `canonicalize` | 5.0.0 | RFC 8785, which the wire format cites |
| AEAD + streaming | `libsodium-wrappers` | 0.8.4 | secretstream, cited in the proposal's influences |
| Hybrid PKE | `hpke-js` | 1.8.0 | RFC 9180; already in the candidate, retained |
| Schema validation | `arktype` | ^2.2.0 | ADR-0001, house-wide; do not add a second validator |
| — | `zod` ^4.6.1 | **flag** | `trellis-core`'s `package.json` declares `zod` **and** `arktype`. That is two libraries in one capability class, against ADR-0001. Resolve at D2's gate: either justify the split in the ADR-0053 text or remove one. |

{<The `zod` finding is a real dependency-governance hit on a candidate that has
already passed its audit, and it is exactly the kind of thing a payload-digest
audit is not looking for. Raise it at the D2 gate explicitly. ^risk ^dependency-governance>}

---

## 10. Close-out checklist

Nothing below is optional; each is an existing house obligation.

- [ ] `dev_status.rn` §Streams has one row per branch this week opened, and
      `git branch --no-merged main` agrees with the table.
- [ ] `DECISIONS.rn` carries one appended entry per material decision, each with
      driver, evidence reference, and reversal condition.
- [ ] Every merge to `main` has a verdict file under `reviews/gates/`, verbatim,
      from a seat that produced nothing in the change.
- [ ] ADR-0050, 0051, 0052 ruled; 0053 filed.
- [ ] `dev_status.rn` §Metrics quotes A0's run, not 2026-08-20's.
- [ ] Every unlanded candidate's state is stated honestly: prepared / frozen /
      audited / approved / landed — with no step implied by an earlier one.
- [ ] `design-questions/viewer.html` regenerated **by its builder** and
      republished; W-vs-A filed with its default in effect.
- [ ] Portrait observation + `renown-agent-logs/` entry per session, and the
      standing preamble carried into every dispatched agent
      (`agent-instructions-standing-preamble.rn`).
- [ ] Retrieval debt recorded wherever a fallback beat `renown query`/`recall`.
- [ ] The two human commands run: `git push origin main`, and the branch-deletion
      line in `dev_status.rn` §Streams.
- [ ] This file reconciled to `.rn` per the front matter (H8).

---

## 11. What this plan deliberately does not do

{<Named so they are cut on purpose rather than forgotten, and so no one spends a
day on them. ^decision ^scope-cut>}

- **No CI.** A4 writes the decision; the week does not build the pipeline.
- **No sovereign-mesh work** beyond the R-3 reconciliation clause.
- **No writ-native completion beyond E2.** `merge.ts` and `attr-index.ts` plus
  the two defects; the full native tranche is not a week's work.
- **No Phase 0 wall work.** R1's exact-byte ceremony stays owed. This is the
  cost that makes R-1 a live risk, and it is accepted knowingly.
- **No new products.** Everything built this week is a rebuild of something the
  backlog already names.
- **No catscript language features.** §5's price list stands for the week; E3
  works inside it rather than extending it.
