# dev_plan.md — Soverain program execution plan

> **Role of this file:** the executable elaboration of `DEVELOPMENT_PLAN.md` (the
> authoritative backlog — milestone names, order, waves, and gates are owned there and
> reproduced here unchanged). This file adds the dispatch-ready work breakdown: modules,
> subtask/test sizing, acceptance criteria against `specs/normative/*`, demo commands,
> intra-milestone waves, and the conformance suites each milestone contributes.
> Produced by project-planner 2026-07-27 (M0 step 5). Edited only at milestone gates,
> alongside `DEVELOPMENT_PLAN.md`'s changelog.

## 1. Sources and precedence

1. `DEVELOPMENT_PLAN.md` — backlog, dogfood ratchet, standing rules (authoritative).
2. `DECISIONS.md` + `adr/0003-m0-bootstrap-and-toolchain.md` + `adr/0004-normative-spec-freeze.md` — fixed constraints.
3. `specs/normative/*` — the only citable spec text; drift resolved by `specs/normative/CONFLICTS.md`.
4. Approved program plan: `~/.claude/plans/review-the-soverain-build-spec-md-docume-squishy-marble.md`.
Historical corpus (`renown/`, `design_questions/`, root drafts) is provenance only — never cited in a TaskRequest.

## 2. Operating rules

### 2.1 Dispatch mechanics (harness contract — `subagent/schema.ts`)

- Single task: `echo '<TaskRequest JSON>' | bun subagent/orchestrator-commands/dispatch-task.ts --auto-merge --model claude-opus-5`
- Epoch: `echo '<OrchestrateRequest JSON>' | bun subagent/orchestrator-commands/orchestrate.ts --auto-merge --model claude-opus-5 --max-concurrent 3`
- `TaskRequest = {file, subagent_instructions, subagent_definition, subagent_context[], subtasks[]}`;
  `SubtaskDefinition = {name, instructions, test_suite, test_content, number_of_tests, evaluation_criteria}`.
  `depends_on_tasks` entries are the **`task.file` strings** of prerequisite tasks.
- One task = one primary module file in its own worktree off `main`; success auto-merges `--no-ff`.
  Same-wave tasks own **disjoint files** and never import each other; a task imports only earlier-wave/`main` code.
- **Cumulative test rule (binding):** all subtasks of a task share ONE colocated
  `<module>.test.ts`; each subtask's `test_content` is a cumulative superset of the previous
  (final subtask = full suite); `number_of_tests` is the cumulative pass threshold, strictly increasing.
- Colocated tests: every shipped `foo.ts` carries `foo.test.ts` in the same commit (diff-scoped `bun test` hook).
- Shared contract files a wave depends on (types, fixtures exports, package.json scaffolds, tsconfig) are
  **pre-committed to `main` by system-architect before dispatch**, never authored inside a task.
- Gates at commit time: diff-scoped `bun test`; `check-deps` vs `dependency-registry.json`
  (any new dependency needs a registry entry first — one library per capability class);
  `commit-msg` requires `[ADR-NNNN]` when a guarded surface is staged (see 2.6) — the
  ADR number goes into `subagent_instructions`.
- After every merge-back: run full `conformance/` suite; from M1, `conformance/node-smoke.mjs` at merge gates.

### 2.2 Task authoring rules

- TaskRequest = **one module boundary**; 3–7 subtasks; each subtask 5–15 tests (shorthand below: `5st×~10t`).
- Wave 0 of every milestone = interfaces + fixtures + conformance skeletons.
- One designated **manifest-owner task per wave** (the first-listed) makes all `package.json`/workspace edits for that wave.
- Every subtask carries real `test_content` authored first by tdd-developer (process rule; DECISIONS 2026-07-27 — schema keeps it optional, merge gate rejects its absence).
- Shared fixtures are imported from `conformance/fixtures.ts` named exports — `test_content` never guesses paths.
- Tests are hermetic: temp-dir SQLite via `SOVERAIN_HOME=$PWD/.soverain-dev`, injected clock/GitRunner/Spawner/Judge/broker, `Bun.serve` on port 0 for HTTP stubs, no real network or credentials.
- The **final task of every milestone** owns `checkpoints/mN-demo.sh` + an end-to-end acceptance test exercising the demo path.
- Every TaskRequest cites `specs/normative/*` paths in `subagent_context`; from D1, it must also include relevant `renown query` output.

### 2.3 STACK-GAP procedure (stack-first, binding)

1. App/product executors are instructed to **fail honestly** on a stack deficiency: write `stack-gap.md`
   in the worktree (context, minimal repro, proposed stack API) and let the subtask fail. No app-side workarounds.
2. Orchestrator files `stack-gaps/NNN-<pkg>-<capability>.md`; design-level gaps go through find-tradeoffs first.
3. The stack fix is dispatched with its **first subtask extending `conformance/<pkg>/`** with a generic test
   (no app names in stack conformance).
4. The app task re-dispatches with its **original `test_content` unchanged** — proof the stack fix served the need.
5. Merge-gate smell list (reject + file stack-gap): regex-reparsing `.rn`; shelling to git where writ has the op;
   retry-wrapping `allows()`; structural re-declaration of a sort; app-local grounding caches. Reviewer question:
   *"Does this diff make an app smarter about a stack deficiency instead of making the stack sufficient?"*
6. Import boundaries (mechanical): apps/products import only `@soverain/*` entry points; no deep imports;
   apps↛apps; products↛products (`specs/normative/products-1.0.md` standing rules).

### 2.4 Dogfood ratchet — gate entry criteria (D0–D5)

Entering a gate = commit `dogfood/gates/dN.json` (process change, monitor, rollback switch) + a DECISIONS.md
entry; leaving requires an explicit DECISIONS reversal. Until a package has 2 milestones without a P0,
dogfooding **wraps** the dev process, never gates it.

- **D0** (at M0 gate): all decisions via DECISIONS.md/find-tradeoffs; harness worktrees audited by git. Enter: M0 demo green.
- **D1** (after M2): dev docs renown-annotated + indexed; TaskRequest `subagent_context` includes relevant
  `renown query` output; pre-commit `renown check` on changed annotated files. Enter: M2 demo green + corpus indexed.
- **D2** (after M7): enter only after **1 week of `HARK_SHADOW=1` on real dispatches with zero false would-denies**;
  then dispatch spawns executors via `hark run` with a per-task scope generated from the TaskRequest file list;
  audit attached to every TaskReport.
- **D3** (after M8): frozen `specs/normative/*` hash-locked via Written; spec edits require unlock commit + new ADR;
  merge gate checks locked paths. Enter: M8 demo green incl. blocked-edit proof.
- **D4** (after M10): pmr-analyst output distilled into Mesmer spectacles; orchestrator matches situations against
  each new task and prepends applicable spectacles to `subagent_context`; weekly composition-consistency check.
- **D5** (after M11): dispatch/orchestrate/merge-gate registered as Print sprints (tissue = merge-gate checklist);
  `dev_status.md` metrics generated from the Print run DB; spine-improvement proposals reviewed at check-ins only.

### 2.5 Lock triage and circuit breakers

- 3 attempts per subtask, then the worktree locks. **Never re-dispatch verbatim.** Triage: tests wrong →
  tdd-developer revises; too big → split subtask (≤~8 new tests each) and re-dispatch off current `main`;
  spec ambiguity → decision (DECISIONS/find-tradeoffs) first; genuinely hard → human-handoff.
- **>20% locked tasks in a milestone halts the milestone for re-architecture** (system-architect pass).
- After M1+M3 land, recalibrate all downstream estimates against actuals (they are the mandated architecture spike).
- User-corrected mistakes → pmr-analyst (feeds D4).

### 2.6 Model policy and guarded surfaces

- Executors: Opus 5 (`--model claude-opus-5`). Design + acceptance (project-planner, system-architect,
  tdd-developer, merge-gate-reviewer): Fable. (DECISIONS 2026-07-27.)
- ADR-guarded (commit needs `[ADR-NNNN]`): harness contract files, every `*/src/index.ts` public entry,
  `specs/normative/`, `conformance/fixtures/`, `dogfood/gates/` (ADR-0003 §4; `subagent/hooks/adr-config.json`).

## 3. Milestone graph (from DEVELOPMENT_PLAN.md, unchanged)

```
M0 bootstrap
 └─ Wave A: M1 renown-core ∥ soverain-kernel ∥ soverain-ir
     ├─ Wave B: M2 renown-index ∥ M3 harkness-core+run ∥ M4 writ-core
     │    ├─ Wave C: M5 memore-core ∥ M6 sprint-core ∥ M7 Harken ∥ M8 Written
     │    │    └─ Wave D: M9 Reknown ∥ M10 Mesmer ∥ M11 Print
     │    └─ (background from M7) M12 Linux grounding+Landlock → M13 hark sessions
     └─ Apps (serialized): M14 Athena-rn → M15 Rough Harbors → M16 RSG → M17 Press
```

A milestone is done when `checkpoints/mN-demo.sh` runs green from a clean checkout. Milestones sharing a
wave letter run as one orchestrate epoch (or adjacent epochs) with disjoint package ownership, `--max-concurrent 3`.

## 4. Milestones

### M0 — Bootstrap (orchestrator-level; markdown/JSON + allowed scripts)
Done: harness installed + hooksPath; workspaces + governance scaffold; ADR-0003/0004; spec freeze
(`specs/normative/`, CONFLICTS.md, find-tradeoffs `renown-1.0-freeze`); fixture #1 committed.
Remaining: this file (planner) → system-architect stream decomposition → **smoke dispatch** of one trivial
TaskRequest end-to-end with `--auto-merge` → `checkpoints/m0-demo.sh`.
**Accept:** ADR-0003 consequences hold (registry-gated deps, guarded surfaces); smoke task merges with a real `test_content`.
**Demo:** `bash checkpoints/m0-demo.sh` → `git log --oneline -8`; smoke dispatch merged; `cat dev_status.md`. → enters **D0**.

### M1 — renown-core ∥ soverain-kernel ∥ soverain-ir (Wave A)
Deps: M0. Three parallel streams, disjoint packages. Tasks (`task.file` — scope; sizing):
- W0 `packages/renown-core/src/types.ts` — branded identities/refinements + ArkType boundary validators per `specs/normative/renown-types-1.0.md` §2–§4 (grammar per CONFLICTS #1); manifest owner. 4st×~10t
- W0 `packages/soverain-kernel/src/types.ts` — WorkAtom universe + five brands Paper/Book/Rag/Note/Print (`kernel-1.0.md` §1, §5). 3st×~8t
- W0 `packages/soverain-ir/src/types.ts` — Definition record, 7 kinds, 8 named ops (`definition-protocol-1.0.md` §1–§3). 3st×~8t
- W1 `packages/renown-core/src/tokens.ts` — modal lexer, host profiles, lexical fence detection incl. published code-region divergence (`renown-spec-1.0.md` §2, §3.1; CONFLICTS #4). 5st×~12t
- W1 `packages/soverain-kernel/src/rule.ts` — closed Rule DSL `always|never|eq|in|has|all|any|not` + pinned `glob-v1`/`prefix`; rejects functions (`kernel-1.0.md` §2). 5st×~10t
- W1 `packages/soverain-ir/src/encode.ts` — canonical sorted-key JSON, decimals as strings (CONFLICTS #2), SHA-256 digest, no-closures prohibition (`definition-protocol-1.0.md` §4–§5). 4st×~10t
- W2 `packages/renown-core/src/parse.ts` — parser → 3-tuple forest (`renown-types-1.0.md` §6), grammar `renown-spec-1.0.md` §3.2–§3.3, diagnostics RN001–RN007 (§13.1). 6st×~12t
- W2 `packages/soverain-kernel/src/evaluate.ts` — evaluate/compile/explain; deterministic explain (`kernel-1.0.md` §4, §6, §8). 4st×~10t
- W2 `conformance/ir/golden-vectors.ts` — IR golden encode/digest vectors (future Rust cross-language anchors). 3st×~8t
- W3 `packages/renown-core/src/graph.ts` — laminarity, upward inheritance, written/full multisets, meta-tags; the graph invariants (`renown-spec-1.0.md` §4; `renown-types-1.0.md` §7). 6st×~12t
- W3 `packages/renown-core/src/canonical.ts` — canonicalization; exact mode registry-blind (`renown-spec-1.0.md` §6.4; CONFLICTS #3). 4st×~10t
- W4 `packages/renown-core/src/strip.ts` — core strip + host reassembly + superset guarantee (`renown-spec-1.0.md` §7.1–§7.3); fixture #1 byte round-trip. 4st×~10t
- W4 `conformance/renown/propositions.ts` — Props 1–7 property suites (fast-check; source `renown-mathematical-review.md`, behavior anchored to `renown-spec-1.0.md` §10). 5st×~10t
- W5 `packages/renown-core/src/cli.ts` — dev CLI `renown check|strip --json`; `conformance/node-smoke.mjs`; index.ts entries (ADR ref); `checkpoints/m1-demo.sh`. 4st×~10t
**Accept:** fixture #1 (`conformance/fixtures/renown/rag-as-rule.rn|.md`) round-trips byte-identical; RN001–RN007 fire per §13.1; kernel algebra laws + IR golden vectors green; renown-core depends on arktype only.
**Demo:** `bun renown check <fixture.rn>`; `bun renown strip <fixture.rn> | diff - <fixture.md>` (empty); indented-code file → loud RN001.
**Conformance added:** renown round-trip + Props 1–7 + graph invariants; kernel algebra laws; IR golden vectors; node-smoke.

### M2 — renown-index (Wave B)
Deps: M1 (renown-core, soverain-ir). Tasks:
- W0 `packages/soverain-sqlite/src/db.ts` — one sync interface; `bun:sqlite`/`node:sqlite` seam; `$SOVERAIN_HOME` homes (ADR-0003 §2); manifest owner. 4st×~10t
- W1 `packages/renown-index/src/schema.ts` — documents/occurrences/posting lists/interval index/registry storage (`renown-spec-1.0.md` §9, §4.6). 4st×~10t
- W2 `packages/renown-index/src/indexer.ts` — corpus walk + incremental reindex (hash-based invalidation); idempotence. 5st×~12t
- W2 `packages/renown-index/src/query.ts` — written/scope/inspect queries; exact/overlap/dimension selectors (`renown-spec-1.0.md` §6.1–§6.6; overlap naming CONFLICTS #5). 6st×~12t
- W3 `packages/renown-index/src/cli.ts` — `renown index|query --json`; `checkpoints/m2-demo.sh`. 3st×~8t
**Accept:** the 19k-line repo corpus indexes; three query kinds match spec worked example §6.7; reindex of an unchanged corpus is a no-op; selectors registry-aware only where §6.5–§6.6 say so.
**Demo:** `bun renown index .`; `renown query --scope specs/ --written '^scope'`; `--inspect` span tree. → opens **D1**.
**Conformance added:** query-selector suite over fixture corpus; incremental-reindex invariance.

### M3 — harkness-core + harkness-run (Wave B)
Deps: M1 (kernel, ir). Tasks:
- W0 `packages/harkness-core/src/types.ts` — scope template types over `{operation, resource}` (kernel Paper); rejects `.narrow()`/`.pipe()`/functions; manifest owner. 3st×~8t
- W1 `packages/harkness-core/src/scope.ts` — `.and/.or/.exclude`, `matches()`; composition = template algebra only (`harkness-grounding-1.0.md` Decision). 5st×~12t
- W1 `packages/harkness-run/src/broker.ts` — LocalBroker: workspace authentication (canonical identity, not spelled path), canonical resource universe (`authority-model-1.0.md` §2). 5st×~12t
- W2 `packages/harkness-core/src/ground.ts` — `ground(template, workspace, broker)` → `GroundedScope.allows()`; state machine InertTemplate→…→ProtectedManifest (`authority-model-1.0.md` §2); ungrounded `allows()` throws the **exact contractual string** from `harkness-grounding-1.0.md`; fail-closed table §4. 6st×~14t
- W2 `packages/harkness-run/src/landlock-subset.ts` — Landlock-representable planner rules ported from v1 (`/Users/atlantic-01/dev/soverain/packages/harkness/approaches/landlock-runtime/runtime.ts`) into grounding validation; unrepresentable policies rejected, never approximated (`authority-model-1.0.md` §3). 5st×~10t
- W3 `packages/harkness-core/src/audit.ts` — append-only audit binding `{policyDigest, workspaceIdentity, groundingRevision, canonicalResourceDecision, enforcement, timestamp, principalContext}` (`authority-model-1.0.md` §6); audit DB via soverain-sqlite. 4st×~10t
- W3 `packages/harkness-run/src/spawn.ts` — `spawnScoped` (cwd pinning, env allowlist, FD hygiene, preflight, audit) + `superviseAgent`; decisions labeled `enforcement:"advisory"` (`authority-model-1.0.md` §3). 6st×~12t
- W4 `packages/harkness-run/src/cli.ts` — dev CLI `hark ground|explain|audit` (bun-invoked until M7); `checkpoints/m3-demo.sh`. 3st×~8t
- W4 `conformance/harkness/grounding-contract.ts` + `conformance/harkness/composition-invariants.ts` — exact-string + fail-closed suite; the ten invariants of `authority-model-1.0.md` §7. 2 tasks, 5st×~10t each
**Accept:** all ten §7 invariants green; unknown op/resource/workspace/revision ⇒ deny+audit (§4); grounding is the only authority transition; every decision carries `enforcement`.
**Demo:** `hark ground scopes/dev/builder.ts --workspace .` prints decision + digest; ungrounded call throws the exact ADR string; fail-closed suite green; `hark audit tail`.
**Conformance added:** grounding contract (exact string), fail-closed table, 10 composition invariants — the suite M12 must later pass identically in native mode.

### M4 — writ-core (Wave B)
Deps: M1 (kernel). Tasks:
- W0 `packages/writ-core/src/git.ts` — injected GitRunner over system git; library init/state; manifest owner. 4st×~10t
- W1 `packages/writ-core/src/track.ts` — auto-track rules + structured commit messages. 4st×~10t
- W1 `packages/writ-core/src/desk.ts` — desks as typed views (kernel Book, `kernel-1.0.md` §5.2); deterministic `snapshot()` (snapshot-consistency, `authority-model-1.0.md` §7); desks grant nothing (lift lives in soverain-lifts). 5st×~12t
- W2 `packages/writ-core/src/codegen.ts` — codegen'd `writ/desks` module; output typechecks; regeneration idempotent. 4st×~10t
- W2 `packages/writ-core/src/cross-repo.ts` — cross-repo desk commits (one logical commit landing in N repos). 5st×~12t
- W3 `packages/writ-core/src/cli.ts` — `writ desk create|commit --json`; `checkpoints/m4-demo.sh`. 3st×~8t
**Accept:** snapshot determinism (same tree ⇒ same snapshot digest); desk membership snapshotted before use (no TOCTOU); no authority semantics anywhere in writ.
**Demo:** temp-dir script: two scratch repos, `writ desk create readmes --pattern '**/README.md'`, one `writ commit` lands in both; codegen'd module typechecks.
**Conformance added:** desk snapshot determinism; desks-never-grant boundary test.

### M5 — memore-core (Wave C)
Deps: M1 (ir), M2 (sqlite). Tasks:
- W0 `packages/memore-core/src/types.ts` — spectacle `{never, guarantee, guidance, modify}`; situation pairing; recursive tree (kernel Note, `products-1.0.md` table row memore); guarantee = **IR reference** (`definition-protocol-1.0.md`) — memore never imports harkness; manifest owner. 4st×~10t
- W1 `packages/memore-core/src/compose.ts` — intersection composition with clause identity; precedence laws; guidance provenance = clause identity + source + priority, never string concat (`authority-model-1.0.md` §7); guidance never widens (§4.3). 6st×~14t
- W2 `packages/memore-core/src/store.ts` — spectacles.db via soverain-sqlite. 4st×~10t
- W2 `packages/memore-core/src/shim.ts` — command shims wrapping a command with applicable spectacles. 4st×~10t
- W3 `packages/memore-core/src/cli.ts` + `checkpoints/m5-demo.sh`. 3st×~8t
**Accept:** precedence laws hold under property tests; no `@soverain/harkness-*` import (boundary test); composed guidance retains clause provenance.
**Demo:** spectacle intersection precedence laws; a shimmed command runs with injected guidance.
**Conformance added:** composition precedence laws; guarantee-is-IR-ref import-boundary test.

### M6 — sprint-core (Wave C; carries soverain-llm + soverain-lifts v0)
Deps: M1, M3 (Spawner seam), M4 (desks for lifts), M5 (spectacles for lifts). Tasks:
- W0 `packages/sprint-core/src/types.ts` — sprint `{spine, tissue, next}` (kernel Print, `kernel-1.0.md` §5.5); manifest owner. 3st×~8t
- W1 `packages/soverain-llm/src/judge.ts` — Judge seam `claude-cli|lmstudio|fake`; every judgment frozen with provenance `{adapter, modelId, promptHash, promptVersion, temperature, at}`; judgment output is never authority. 5st×~10t
- W1 `packages/sprint-core/src/manifest.ts` — frozen run manifest before execution (digest via soverain-ir); post-freeze mutation rejected. 4st×~10t
- W2 `packages/sprint-core/src/run.ts` — run-log DB; resumable runs; injected Spawner (harkness-run) + Judge; **no auto-promotion** of spine changes (`products-1.0.md` sprint row). 6st×~12t
- W2 `packages/soverain-lifts/src/lifts.ts` — ALL cross-sort adapters as named, directional, information-loss-explicit, revision-bound functions: deskSnapshot→resourceRule, sprintAsDeskSnapshot, spectacleGuarantee→exclusion, processDefinition, hat-trick as authenticated-grant-source (`authority-model-1.0.md` §7 typed-lifting; CONFLICTS #9/#10). 6st×~12t
- W3 `packages/sprint-core/src/cli.ts` — `sprint run --json`; `checkpoints/m6-demo.sh`. 3st×~8t
**Accept:** manifest frozen before any execution; interrupted run resumes from the log; lifts are the only cross-sort path (import-boundary sweep); fake Judge makes CI hermetic.
**Demo:** `sprint run examples/hello.sprint.ts` → frozen manifest + logged, resumable run.
**Conformance added:** manifest-freeze invariant; judgment-never-authority; typed-lifting boundary sweep.

### M7 — Harken (product, Wave C)
Deps: M3. Tasks:
- W0 `products/harken/src/cli.ts` — `hark` binary (`#!/usr/bin/env node`, `util.parseArgs`, `--json`, non-interactive); enforcement banner (`authority-model-1.0.md` §3); manifest owner. 4st×~10t
- W1 `products/harken/src/run.ts` — `hark run <scope> -- <cmd>` spawning process (+children) under a grounded scope; `HARK_SHADOW=1` observe-only mode (`products-1.0.md` harkness row). 6st×~14t
- W1 `products/harken/src/inspect.ts` — `hark ground|explain|audit` verbs over harkness-core/run. 4st×~10t
- W2 `conformance/products/uninstall-independence.ts` — per-product CI harness (Written/Reknown rows added later); `checkpoints/m7-demo.sh`. 3st×~8t
**Accept:** advisory labeling on every decision and banner; deny ⇒ audited; product imports `@soverain/*` only; Node ≥24 runtime proven by node-smoke.
**Demo:** `hark run scopes/dev/read-only.ts -- ls src` allowed vs `-- touch x` denied+audited; `hark run … -- claude -p "list files"`; advisory labeling visible. → opens **D2** (after 1wk clean shadow, §2.4).
**Conformance added:** uninstall-independence harness; shadow-vs-enforce comparison job (D2 monitor).

### M8 — Written (product, Wave C)
Deps: M2, M4. Tasks:
- W0 `products/written/src/cli.ts` — verbs + `--json`; manifest owner. 3st×~8t
- W1 `products/written/src/browse.ts` — desk browsing over writ snapshots. 4st×~10t
- W1 `products/written/src/search.ts` — fast search via renown-index; **authorization precedes projection** for any scoped view (`authority-model-1.0.md` §5). 5st×~12t
- W2 `products/written/src/lock.ts` — cryptographic lock manifest (hash-lock files/desks) + verify hook + scope integration via soverain-lifts (`products-1.0.md` writ row). 6st×~14t
- W3 `checkpoints/m8-demo.sh` + D3 monitor script task. 3st×~8t
**Accept:** locking a file makes any edit fail at pre-commit verify (incl. a dispatched agent's attempt); lock manifest is itself writ-tracked; search results never leak unauthorized regions.
**Demo:** `written search "grounding revision"`; `written lock specs/normative/renown-spec-1.0.md`; a dispatched agent's edit attempt fails at pre-commit verify. → opens **D3**.
**Conformance added:** lock-manifest verify suite; Written row in uninstall-independence.

### M9 — Reknown (product, Wave D)
Deps: M1, M3, M7. Entry decision: `.rnd` on-disk format details (see §5). Tasks:
- W0 `products/reknown/src/container.ts` — `.rnd` = directory of markdown sequence documents (CONFLICTS #8); manifest owner. 4st×~10t
- W1 `products/reknown/src/regions.ts` — per-region permissions over **disjoint governed regions only**; overlapping/nested grant shapes rejected at grant time (`authority-model-1.0.md` §5; CONFLICTS #11); brokered through harkness scopes. 6st×~14t
- W2 `products/reknown/src/api.ts` — localhost agent API exposing granted sequences; authorization precedes every projection (candidates, previews, errors). 5st×~12t
- W3 `products/reknown/src/cli.ts` + `checkpoints/m9-demo.sh`. 3st×~8t
**Accept:** laminar-leak impossible by construction (readable parent with denied child = rejected grant, not runtime filter); all core workflows pass with Written uninstalled.
**Demo:** create `.rnd`, grant a region, agent reads granted sequence via localhost API, overlapping grant rejected; uninstall-independence run with Written absent.
**Conformance added:** region-disjointness grant-shape suite; projection-authorization suite; Reknown row in uninstall-independence.

### M10 — Mesmer (product, Wave D)
Deps: M2, M5, M6 (soverain-llm). Tasks:
- W0 `products/mesmer/src/distill.ts` — `mesmer distill "<instruction>"` → spectacle tree, situations as rags (`products-1.0.md` memore row); LLM via soverain-llm; recorded fixtures for CI; manifest owner. 6st×~12t
- W1 `products/mesmer/src/match.ts` — `mesmer match`: RAG retrieval with renown-index as the retrieval interface to memories. 5st×~12t
- W2 `products/mesmer/src/cli.ts` + `checkpoints/m10-demo.sh` + recorded-fixture CI wiring. 3st×~8t
**Accept:** distill runs green in CI on the fake adapter + recorded fixtures (no live LLM); matched spectacles compose per memore precedence laws; every judgment carries provenance.
**Demo:** `mesmer distill` on a sample instruction → spectacle tree; `mesmer match` retrieves against the rag index; CI replay of recorded fixtures. → opens **D4**.
**Conformance added:** recorded-fixture replay suite; distill-output composes-cleanly check.

### M11 — Print (product, Wave D)
Deps: M3, M4, M6. Tasks:
- W0 `products/print/src/register.ts` — register scripts as sprints with goal-check tissue; manifest owner. 4st×~10t
- W1 `products/print/src/run.ts` — runs execute under harkness scopes with writ/desk-tracked state, logged to run DB; spine improvements proposal-only, never auto-promoted (`products-1.0.md` sprint row). 6st×~12t
- W2 `products/print/src/cli.ts` — `print register|run|runs --last --json`; `checkpoints/m11-demo.sh`. 3st×~8t
**Accept:** a real `dispatch-task` invocation runs through Print end-to-end and appears in the run DB; a spine-change attempt produces a proposal record, not a mutation.
**Demo:** `print register dispatch-task --goal "<merge-gate checklist>"`; real dispatch through it; `print runs --last`. → opens **D5**.
**Conformance added:** run-DB completeness check (D5 monitor); proposal-only invariant.

### M12 — Linux grounding + Landlock subset (background, starts after M7)
Deps: M3, M7. Executes the three existing plans: `genAI-tradeoffs/proposed_plans/hark-linux-grounding-and-launch-boundary.md` (Gate 0's **8 ADR artifacts first** — orchestrator/architect markdown work), then `landlock-representable-harkness-file-subset`. Infra: Lima VM (Ubuntu 24.04) + GitHub Actions ubuntu-24.04 CI (see §6). Rust cargo workspace at `packages/harkness-native/`: `harkd` daemon + minimal launcher, quarrying v1's `tools/harkness-landlock-run` + landlock-runtime planner.
**Entry decision (ADR before first Rust task):** harness adaptation for Rust — each Rust task's colocated `*.test.ts` is a bun-test driver shelling `cargo test`/fixture comparison (keeps the 3-attempt/diff-scoped machinery intact); IR golden vectors from `conformance/ir/` are the cross-language contract.
**Accept:** the **M3 conformance suite passes identically** in advisory and enforced modes — only the `enforcement` label and OS effect differ (`authority-model-1.0.md` §3); unrepresentable policies rejected, never approximated.
**Demo (VM):** `hark run --enforced … -- touch x` → EPERM from Landlock.
**Conformance added:** dual-mode (advisory/native) parity run of the M3 suite; native-subset rejection suite.

### M13 — hark session semantics (background, after M12 starts; phased)
Per `genAI-tradeoffs/proposed_plans/hark-run-shell-session-semantics.md`: frozen launch transaction, 12-step launcher, PTY/session lifecycle, revocation fence. Runs concurrently with apps; module breakdown at entry from that plan's phases (each phase = one task; ProtectedManifest immutability per `authority-model-1.0.md` §2 is the acceptance spine).
**Demo:** launch a session, revoke mid-session, fence proves no post-revocation operation lands.
**Conformance added:** launch-transaction atomicity; revocation-fence suite.

### M14 — Athena-rn (apps track; after Wave B, serialized before M15)
Execute `/Users/atlantic-01/dev/athena/renown-mvp-plan.md` verbatim (gates G1–G4 from that plan): renown vocabulary, deterministic ragraph, typed QueryPlan executed over renown-index; graph scripts registered in Print; user notes in Reknown. Stack stressed: renown-core/index (hardest Renown stressor — expect stack-gaps here first), print, reknown. Task breakdown at entry from that plan's own phases; every task follows §2.3 on any stack gap.
**Accept:** G1–G4 green; zero app-side renown parsing (smell list). **Demo:** end-to-end query-plan user journey script.
**Conformance added:** any stack-gap fixes land as generic `conformance/<pkg>/` tests (no Athena names).

### M15 — Rough Harbors
Reknown as base app; Ship's-Log saves → Mesmer atomization → spectacles (every entry a Memore object); Written as per-user search. Acceptance per `rough_harbors/README-AI.md` §9/§20 (Matrix backend deferred per its own plan gates). Stack stressed: reknown API, mesmer distill quality, written search.
**Demo:** star a message → atomized spectacles visible in Mesmer; search it via Written.

### M16 — RSG
Feedmind rebuild, TS-local-first: feeds as **desks** (not folders); per-source verbatim/summarize/analyze grants enforced via scopes + desks + sequence regions (**separation-projection enforcement — anchor-table separation à la athena, not a rights string**); attribution mandatory; preferences as spectacles. **Entry decision (find-tradeoffs):** vector store (ChromaDB is Python-only; likely sqlite-vec) — registry entry + ADR required.
**Demo:** summarize-only feed → verbatim quote attempt denied with audit line.

### M17 — Press
Extend spectastic pipeline: memore-backed tooling knowledge; sprint decomposition of buildable ideas; simulated users as shareable persona spectacles; debates under harkness knowledge boundaries (`specs/normative/products-1.0.md` Applications #4).
**Demo:** one idea → sprint plan + persona debate transcript, knowledge boundaries audited.

## 5. Deferred decisions (owner milestone; decide at entry, via find-tradeoffs where marked)

Rust IPC details → M12 Gate 0 ADRs · Rust-task harness adaptation → M12 entry ADR · `.rnd` format details → M9 entry ·
RSG vector store → M16 entry (find-tradeoffs) · editor/LSP timing → after M8 · sprint deviation mining → ≥3 months of
Print run data · GUI shells → after CLI products stabilize.

## 6. Human setup (handoff candidates — flag via human-handoff when reached)

- **M12 entry:** install Lima + Ubuntu 24.04 guest; rustup toolchain in guest; enable GitHub Actions ubuntu-24.04 CI (repo push access / runner budget).
- **D2 entry:** confirm 1-week `HARK_SHADOW=1` window on real dispatches (human reads the shadow report).
- **soverain-llm:** `claude` CLI availability for the claude-cli adapter (recorded fixtures keep CI hermetic); LM Studio optional, never required.
- **M15:** Rough Harbors corpus access; Matrix backend explicitly deferred.

## 7. Verification ritual

- Per milestone: `bash checkpoints/mN-demo.sh && cat dev_status.md` (the check-in).
- Continuous: full `conformance/` at every worktree merge-back; `conformance/node-smoke.mjs` at merge gates;
  uninstall-independence CI per product from M7; from M12, advisory/native parity.
- Dogfood gates verified by their own monitors (D2 shadow comparison; D3 lock verify; D5 run-DB completeness).

## Changelog

- 2026-07-27: Created at M0 step 5 (project-planner), elaborating DEVELOPMENT_PLAN.md as approved.
