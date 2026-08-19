# architecture.md — Soverain stream decomposition

> System-architect deliverable (M0 step, 2026-07-27). Companion to `dev_plan.md`
> (work breakdown) and `DEVELOPMENT_PLAN.md` (authoritative backlog). Exact M1 API
> signatures live in `specs/contracts/m1-interfaces.md` (binding, ADR-0005). This file
> owns: the package DAG, wave/dispatch mapping, shared-file ownership, the
> contract-change protocol, and the Rust boundary.

## 1. Package dependency DAG (source of all wave structure)

```
                 renown-core (arktype only; standalone — products-1.0 renown row)
                 soverain-kernel (arktype only; pure, no IO)
                 soverain-ir ──▶ soverain-kernel            (intension = kernel DSL; ADR-0005)
                 soverain-sqlite (dual seam bun:sqlite/node:sqlite; $SOVERAIN_HOME; ADR-0003 §2)
M2  renown-index ──▶ renown-core, soverain-ir, soverain-sqlite
M3  harkness-core ──▶ soverain-kernel, soverain-ir
    harkness-run ──▶ harkness-core, soverain-sqlite
M4  writ-core ──▶ soverain-kernel                           (git via injected GitRunner)
M5  memore-core ──▶ soverain-kernel, soverain-ir, soverain-sqlite   (NEVER harkness-*)
M6  sprint-core ──▶ soverain-kernel, soverain-ir, soverain-sqlite   (Spawner/Judge = injected interfaces)
    soverain-llm ──▶ soverain-ir                            (provenance digests)
    soverain-lifts ──▶ kernel, ir, harkness-core, writ-core, memore-core, sprint-core
M7+ products/{harken,written,reknown,mesmer,print} ──▶ @soverain/* entry points only
M12 packages/harkness-native (Rust) — no TS dependency; consumes frozen IR bytes (§6)
```

Must-not-depend (merge-gate enforced): renown-core → nothing Soverain; kernel → nothing;
memore-core → any `harkness-*` (guarantee is an IR ref); sprint-core → harkness-run or
soverain-llm (injection seams only); products → products; apps → apps; nobody deep-imports
past a package's `src/index.ts`. Injection seams (Spawner, Judge, GitRunner, broker,
clock) are interfaces declared by the consuming package and implemented upstream —
dependency arrows never flow toward implementations.

## 2. Streams, waves, and dispatch mapping

A **stream** = one package's task chain (sequential within, independent across). A
**milestone wave** (A–D in the graph) = the set of packages whose DAG prerequisites are
merged; each runs as one orchestrate epoch, `--max-concurrent 3`, disjoint package
ownership. Intra-milestone ordering is expressed *only* via `depends_on_tasks` keyed on
`task.file` — the W-labels in dev_plan.md are cosmetic groupings.

### 2.1 M1 task DAG (Wave A: three streams + conformance)

| task.file | depends_on_tasks |
|---|---|
| `packages/renown-core/src/types.ts` | — (M1 manifest owner) |
| `packages/soverain-kernel/src/types.ts` | — |
| `packages/soverain-ir/src/types.ts` | kernel types (imports Rule/FormExpr) |
| `packages/renown-core/src/tokens.ts` | renown types |
| `packages/soverain-kernel/src/rule.ts` | kernel types |
| `packages/soverain-ir/src/encode.ts` | ir types, kernel rule (reuses canonical DSL serializers) |
| `packages/renown-core/src/parse.ts` | renown tokens |
| `packages/renown-core/src/canonical.ts` | renown types (schedulable early; dev_plan lists W3) |
| `packages/soverain-kernel/src/evaluate.ts` | kernel rule |
| `conformance/ir/golden-vectors.ts` | ir encode |
| `packages/renown-core/src/graph.ts` | renown parse |
| `packages/renown-core/src/strip.ts` | renown parse |
| `conformance/renown/propositions.ts` | renown graph, renown canonical |
| `packages/renown-core/src/cli.ts` | renown strip+graph+canonical, kernel evaluate, ir golden-vectors, propositions |

Every task cites `specs/contracts/m1-interfaces.md` (its package's section + §4 codes +
§5 fixtures) in `subagent_context`, plus only the `specs/normative/*` sections dev_plan
names for that module. That is the whole context budget for a Wave-A chunk — no
full-repo context, no historical corpus.

### 2.2 M2+ streams (contracts authored at each milestone entry)

Wave B: `renown-index` (with `soverain-sqlite` first), `harkness-core`+`harkness-run`,
`writ-core` — three epochs' streams, disjoint packages, all off M1 main. Wave C:
`memore-core`, `sprint-core` (+`soverain-llm`, `soverain-lifts`), products `harken`,
`written`. Wave D: `reknown`, `mesmer`, `print`. Background: M12→M13. Apps serialized
M14→M17. Before each milestone's first dispatch, system-architect pre-commits a
`specs/contracts/mN-interfaces.md` in the same style as M1's (public surface, error
codes, fixture list) — Wave-0 "interfaces + fixtures" tasks then *implement* the
pre-committed contract rather than inventing one.

### 2.3 Wave-B task DAGs (M2 ∥ M3 ∥ M4; contracts: m2/m3/m4-interfaces.md, ADR-0006)

Wave B dispatches as **one orchestrate epoch** (§2 default) of 27 tasks in three
streams. Tasks within a stream are strictly sequential (each `depends_on_tasks` its
predecessor — this also makes same-stream shared files safe); streams touch disjoint
files; exactly **one cross-stream edge** exists (M3's audit-store → M2's sqlite task,
a declared §1 DAG edge, not file contention). Standing rules honored: every task is
sized 1–3 subtasks (single-subtask preferred; one commit per subtask, in order);
suites are pre-committed red on main by tdd-developer and mirrored in `test_content`;
tests run at pre-commit with files staged. Each task's `subagent_context` = its
contract sections + the normative sections named there — nothing else.

**M2 stream** (contract `specs/contracts/m2-interfaces.md`):

| task.file | depends_on_tasks | contract § | shared-file writes | size |
|---|---|---|---|---|
| `packages/soverain-sqlite/src/db.ts` | — (M2 manifest owner; expected: none) | m2 §1 | `soverain-sqlite/src/index.ts` `[ADR-0006]` | 3st |
| `packages/renown-index/src/schema.ts` | sqlite db | m2 §2.1 | — | 2st |
| `packages/renown-index/src/registry.ts` | index schema | m2 §2.2 | creates `conformance/fixtures-m2.ts` | 3st |
| `packages/renown-index/src/indexer.ts` | index registry | m2 §2.3 | — | 3st |
| `packages/renown-index/src/query.ts` | index indexer | m2 §2.4 | — | 3st |
| `packages/renown-index/src/cli.ts` | index query | m2 §2.5 | `renown-index/src/index.ts` `[ADR-0006]`; root package.json `renown` script repoint (sole Wave-B root-manifest edit) | 3st |
| `conformance/renown-index/selectors.ts` | index cli | m2 §5.2 | freezes `conformance/fixtures/renown/query-expected.json` `[ADR-0006]`; extends fixtures-m2.ts | 3st |
| `conformance/renown/declarations.ts` | selectors | m2 §5.2 | — | 2st |
| `conformance/renown-index/reindex.ts` | declarations | m2 §5.2 | owns `checkpoints/m2-demo.sh`, `conformance/node-smoke-m2.mjs` (multi-file final task) | 2st |

**M3 stream** (contract `specs/contracts/m3-interfaces.md`):

| task.file | depends_on_tasks | contract § | shared-file writes | size |
|---|---|---|---|---|
| `packages/harkness-core/src/types.ts` | — (M3 manifest owner; expected: none) | m3 §1.1 | — | 2st |
| `packages/harkness-core/src/scope.ts` | hk types | m3 §1.2 | — | 3st |
| `packages/harkness-core/src/ground.ts` | hk scope | m3 §1.3 | — | 3st |
| `packages/harkness-core/src/audit.ts` | hk ground | m3 §1.4 | `harkness-core/src/index.ts` `[ADR-0006]` (last core task) | 2st |
| `packages/harkness-run/src/landlock-subset.ts` | hk audit | m3 §2.1 | creates `conformance/fixtures-m3.ts` | 3st |
| `packages/harkness-run/src/broker.ts` | landlock-subset | m3 §2.2 | — | 3st |
| `packages/harkness-run/src/audit-store.ts` | broker, **`packages/soverain-sqlite/src/db.ts`** (cross-stream) | m3 §2.3 | — | 2st |
| `packages/harkness-run/src/spawn.ts` | audit-store | m3 §2.4 | — | 3st |
| `packages/harkness-run/src/cli.ts` | spawn | m3 §2.5 | `harkness-run/src/index.ts` `[ADR-0006]`; creates `scopes/dev/{builder,read-only}.ts` | 2st |
| `conformance/harkness/grounding-contract.ts` | run cli | m3 §5.2 | — | 3st |
| `conformance/harkness/composition-invariants.ts` | grounding-contract | m3 §3, §5.2 | owns `checkpoints/m3-demo.sh`, `conformance/node-smoke-m3.mjs` (multi-file final task) | 3st |

**M4 stream** (contract `specs/contracts/m4-interfaces.md`):

| task.file | depends_on_tasks | contract § | shared-file writes | size |
|---|---|---|---|---|
| `packages/writ-core/src/git.ts` | — (M4 manifest owner; expected: none) | m4 §1 | — | 2st |
| `packages/writ-core/src/track.ts` | writ git | m4 §2 | — | 2st |
| `packages/writ-core/src/desk.ts` | writ track | m4 §3 | — | 3st |
| `packages/writ-core/src/codegen.ts` | writ desk | m4 §4 | — | 2st |
| `packages/writ-core/src/cross-repo.ts` | writ codegen | m4 §5 | — | 3st |
| `packages/writ-core/src/cli.ts` | writ cross-repo | m4 §6 | `writ-core/src/index.ts` `[ADR-0006]` | 2st |
| `conformance/writ/desk-invariants.ts` | writ cli | m4 §8.2 | owns `checkpoints/m4-demo.sh`, `conformance/node-smoke-m4.mjs` (multi-file final task) | 3st |

**Wave-B pre-dispatch checklist (orchestrator actions, in order):**

1. Commit `adr/0006-wave-b-public-interfaces.md`, the three contract files, and this
   §2.3 (one commit, `[ADR-0006]`).
2. Commit the pre-written scaffolds (`packages/{soverain-sqlite,renown-index,
   harkness-core,harkness-run,writ-core}/{package.json,tsconfig.json}` — deps per the
   contracts' §0), the root package.json `hark`/`writ` script additions (dangling
   until their cli tasks merge — harmless), and the Wave-B fixture files of m2 §5.1 +
   m3 §5.1 (`[ADR-0006]` — guarded path). Run `bun install` so the lockfile matches.
   Do **not** touch the root tsconfig.json or `conformance/fixtures.ts`.
3. tdd-developer authors every task's `test_content` against the contract sections
   (suites land on main red first — standing rule), then dispatch the 27-task
   OrchestrateRequest with `--auto-merge --model claude-opus-5 --max-concurrent 3`;
   full `conformance/` after every merge-back.
4. **At the Wave-B gate** (all three demos green): add the five package references to
   the root `tsconfig.json`, extend `conformance/build-health.test.ts`'s package list,
   run `checkpoints/m{2,3,4}-demo.sh` from a clean checkout, then the M2→D1 entry
   per dev_plan §2.4.

#### Discrepancies (Wave B; found while architecting — resolutions binding, no plan-text edits made)

1. **dev_plan M3 places the audit DB in `harkness-core/src/audit.ts`** ("audit DB via
   soverain-sqlite"), but §1's DAG gives harkness-core no sqlite edge (core is pure).
   *Resolution:* core owns the record shape + `AuditSink` seam (m3 §1.4, pure);
   persistence moves to a new module `harkness-run/src/audit-store.ts` (m3 §2.3). The
   DAG is unchanged; the injection-seam rule of §1 decides.
2. **`renown` bin collision:** dev_plan M2 promises `bun renown index|query`, but the
   root `renown` script and the `renown` bin belong to renown-core (check|strip,
   m1 §1.7). renown-core cannot dispatch to renown-index (standalone; dependency
   direction). *Resolution:* the root script repoints to `renown-index/src/cli.ts`,
   which implements all four verbs; check|strip behavior is byte-pinned to m1 §1.7 and
   cross-checked in conformance so `checkpoints/m1-demo.sh` stays green; renown-core's
   own bin is untouched (products-1.0 standalone row). The repoint is the single
   sanctioned root-manifest edit of Wave B (M2 cli task).
3. **dev_plan M2 lists no registry module**, yet its acceptance needs registry-aware
   selectors (spec §6.5–§6.6) and the M1 gate deferred Prop 6 + RN006 here. v0.9 also
   leaves the registry *file format* tooling-defined. *Resolution:* added
   `renown-index/src/registry.ts` + `conformance/renown/declarations.ts` tasks; the
   file format `renown/registry@1` is pinned by ADR-0006 (m2 §2.2).
4. **§4.5 gives `conformance/node-smoke.mjs` to "the milestone's final task"** — one
   shared file across three *parallel* streams is contention. *Resolution:* Wave B
   never edits node-smoke.mjs; each stream's final task owns its own
   `conformance/node-smoke-m{2,3,4}.mjs`; the gate ritual runs all of them.
5. **§4.3 has milestone conformance tasks extending `conformance/fixtures.ts`** —
   same cross-stream contention (and the architect cannot pre-add export lines: the
   file is TypeScript, outside the orchestrator's writable formats). *Resolution:*
   per-stream index files `conformance/fixtures-m2.ts` / `fixtures-m3.ts` (M4 needs
   none), created and extended only inside their own sequential stream; fixtures.ts is
   untouched in Wave B.
6. **Root tsconfig references to src-less packages break `tsc -b`**, and
   `conformance/build-health.test.ts` runs `tsc -b --force` at every merge-back.
   *Resolution:* the five new packages join the root tsconfig only at the Wave-B gate
   (checklist step 4); demos build their own packages explicitly
   (`bunx tsc -b packages/<p>`); build-health stays green all wave.
7. **§1 lists `renown-index → soverain-ir`, but no honest M2 use exists**: the frozen
   Definition envelope rejects unknown fields, so declarations cannot ride IR records
   without abusing `guidance`, and ir exports no generic canonicalizer. *Resolution:*
   the workspace dep stays in the scaffold (the edge feeds M5+/M10 index consumers),
   but M2 code imports nothing from ir and executors are barred from inventing IR
   usage (m2 §6.4). Revisit at M5 entry.
8. **dev_plan M3 demo loads scope templates from TS files** (`hark ground
   scopes/dev/builder.ts`) — fine bun-invoked (dev CLI dynamic-imports the default
   export), but Node products cannot import TS. *Resolution:* accepted for M3
   (dev_plan already says "bun-invoked until M7"); M7's Harken entry decision must pick
   the Node-loadable template form (compiled dist or IR-file input). Flagged for the
   M7 contract.
9. **dev_plan's M2 demo overloads `--scope` as a path filter**
   (`renown query --scope specs/ --written '^scope'`) while the deliverable names
   `--scope` as the scope-search verb. *Resolution:* m2 §2.5 pins the disambiguation
   (leading `^` = selector; trailing `/` non-selector = `--under` sugar), keeping the
   demo line valid verbatim.
10. **authority-model §7 invariant 5 (typed lifting only) names `soverain-lifts`,
    which is M6.** *Resolution:* the M3 suite tests the negative boundary (no lift or
    rebranding exports in harkness packages, m3 §3 row 5); the positive lift tests
    land with M6 and extend the same file in that milestone's stream.
11. **Revocation semantics:** authority-model §4 requires stale-revision denial, but
    mid-session fencing is M13's plan. *Resolution:* M3 pins staleness checks at
    `spawnScoped` preflight (m3 §2.2.5, §2.4.1) and labels in-flight non-fencing as an
    advisory-mode limit (audit-contract honesty); the revocation fence itself is
    explicitly deferred to M13.

### 2.4 R1 task DAG (renown delta; contract: r1-interfaces.md, ADR-0007)

Wave R1 dispatches as one orchestrate epoch of **13 tasks** in three streams —
**A** (renown-index: registry@2, verb router, new verbs, export), **C** (code profiles),
**B** (hardening) — plus one fan-in conformance task. Stream A runs a sequential trunk
(registry → indexer → cli) and then fans out to four module tasks that touch disjoint
files (only export writes shared files, and it is serialized behind the trunk); C and B
are sequential chains. Cross-stream `depends_on_tasks` edges (roundtrip → resolve; fan-in
→ everything) are declared DAG edges, not file contention. Standing rules honored:
single-subtask tasks except #10/#12 (2st); one commit per subtask; suites pre-committed
red on main by tdd-developer and mirrored byte-exact in `test_content`; tests run at
pre-commit with files staged; `subagent_context` = contract §refs + normative §refs only.

| # | task.file | depends_on_tasks | contract § | shared-file writes | size |
|---|---|---|---|---|---|
| 1 | `packages/renown-index/src/registry.ts` | — | r1 §1 | creates `conformance/fixtures-r1.ts` | 1st, 12t |
| 2 | `packages/renown-index/src/indexer.ts` | #1 | r1 §3.4 | — | 1st, 8t |
| 3 | `packages/renown-index/src/cli.ts` | #2 | r1 §2.1 | — (no index.ts export; no root edits) | 1st, 10t |
| 4 | `packages/renown-index/src/ast.ts` | #3 | r1 §2.2 | — | 1st, 9t |
| 5 | `packages/renown-index/src/adopt.ts` | #3 | r1 §2.3 | — | 1st, 10t |
| 6 | `packages/renown-index/src/compile.ts` | #3 | r1 §2.4 | — | 1st, 8t |
| 7 | `packages/renown-index/src/export.ts` | #3, #4, #5, #6 | r1 §2.5 | `renown-index/src/index.ts` + `src/errors.ts` `[ADR-0007]`; extends fixtures-r1.ts | 1st, 12t |
| 8 | `packages/renown-profiles-code/src/ts-js.ts` | — (C manifest owner; expected: none) | r1 §3.1 | freezes ts region goldens + `divergences-ts-js.json` `[ADR-0007]` | 1st, 13t |
| 9 | `packages/renown-profiles-code/src/python.ts` | #8 | r1 §3.2 | freezes py goldens + `divergences-python.json` `[ADR-0007]` | 1st, 13t |
| 10 | `packages/renown-profiles-code/src/resolve.ts` | #9 | r1 §3.0/§3.3 | writes `src/host.ts` (st1) + `profiles-code/src/index.ts` `[ADR-0007]` (st2) | 2st, 14t |
| 11 | `conformance/renown/fuzz-grammar.ts` | — | r1 §5.2.1 | — | 1st, 8t |
| 12 | `conformance/renown/roundtrip-and-guarantees.ts` | #11, #1, #10 | r1 §5.2.2 | — | 2st, 16t |
| 13 | `conformance/renown-index/dataset-and-verbs.ts` | #4, #5, #6, #7, #10, #12 | r1 §5.2.3 | owns `checkpoints/r1-demo.sh`, `conformance/node-smoke-r1.mjs` | 1st, 11t |

144 tests total. Ownership notes: cli.ts is written by #3 **once for the program** (verb
table complete at birth — merge-gate review item; later verbs arrive via the r1 §2.1.2
lazy seams); `renown-index/src/index.ts` and `errors.ts` have exactly one R1 writer (#7);
`profiles-code/src/index.ts` exactly one (#10); `fixtures-r1.ts` is stream-A-owned
(#1 creates, #7 extends); streams B/C use suite-local fixture URLs. No R1 task touches
the root `package.json`, the root `tsconfig.json`, `conformance/fixtures.ts`, or any
frozen golden.

**R1 pre-dispatch checklist (orchestrator actions, in order):**

1. Verify the R0 floor: Wave-B gate closed (root tsconfig carries the five Wave-B
   references, `bunx tsc -b --force` green, full suite green — the 732-test baseline).
2. Commit `adr/0007-renown-delta-interfaces.md`, `specs/contracts/r1-interfaces.md`, and
   this §2.4 (one commit, `[ADR-0007]`).
3. Commit the pre-written scaffold `packages/renown-profiles-code/{package.json,
   tsconfig.json}` and run `bun install` so the lockfile registers the workspace member.
   Do **not** touch the root `tsconfig.json` (the package reference + the
   `conformance/build-health.test.ts` package-list extension land only at the R1 gate)
   or the root `package.json` (no new scripts — the existing `renown` script carries all
   new verbs).
4. tdd-developer authors the r1 §5.1 fixture inputs (`[ADR-0007]` — guarded path; the
   `.ts`/`.py` sources are tdd-authored because the architect writes only md/json),
   computes the two §1.5 @1-digest hex literals **on main before anything merges**, and
   pre-commits every task's suite red on main with `test_content` mirroring the bytes.
5. Dispatch the 13-task OrchestrateRequest:
   `--auto-merge --model claude-sonnet-5 --max-concurrent 3 --timeout-min 60`.
   Full `conformance/` after every merge-back; recover died-post-commit branches by
   verifying gated commits and merging manually (standing rule).
6. **At the R1 gate** (all merges + `checkpoints/r1-demo.sh` green from a clean
   checkout): add the `renown-profiles-code` reference to the root `tsconfig.json`,
   extend build-health's package list, run `bunx tsc -b --force`, Fable merge-gate
   review (cli verb-table completeness is an explicit checklist item), freeze the §2
   envelopes (checkpoint **C2**), then close the wave (DEVELOPMENT_PLAN/dev_status/
   DECISIONS updates).

### 2.5 R2 task DAG (four streams; contract: r2-interfaces.md, ADR-0008)

Wave R2 dispatches as one orchestrate epoch of **19 tasks** in four parallel,
file-disjoint streams over four NEW packages — **A** algebra (`renown-algebra`, 6),
**B** identity (`renown-identity`, 7 — the critical stream), **C** calibrate
(`renown-calibrate`, 3), **D** embed (`renown-embed`, 3). Every task writes only under
its own package directory and its stream's `conformance/renown-<stream>/` directory;
**no R2 task touches any existing source file** (renown-index cli.ts is ADR-0007-frozen;
verbs arrive via the R1 lazy seams), the root manifests, `conformance/fixtures.ts`, any
`fixtures-*.ts`, or any frozen golden. There is **no fixtures-r2.ts** (four parallel
streams; §4 addendum 6) — suites use suite-local fixture URLs. Within-stream tasks are
strictly sequential; the only cross-stream edges are the fan-in's (#13 ← #6, #16, #19 —
declared DAG edges, not file contention). Standing rules honored: 1–2-subtask tasks,
one commit per subtask, suites pre-committed red on main by tdd-developer and mirrored
byte-exact in `test_content`, `subagent_context` = contract §refs + normative §refs
only.

| # | task.file | depends_on_tasks | contract § | shared-file writes | size |
|---|---|---|---|---|---|
| 1 | `packages/renown-algebra/src/ast.ts` | — (A manifest owner; expected: none) | r2 §1.1 | — | 1st, 9t |
| 2 | `packages/renown-algebra/src/parse.ts` | #1 | r2 §1.2 | — | 1st, 9t |
| 3 | `packages/renown-algebra/src/eval.ts` | #2 | r2 §1.3 | — | 2st, 13t |
| 4 | `packages/renown-algebra/src/sql-oracle.ts` | #3 | r2 §1.4 | — | 1st, 10t |
| 5 | `packages/renown-algebra/src/cli.ts` | #4 | r2 §1.5 | `renown-algebra/src/index.ts` `[ADR-0008]` | 1st, 7t |
| 6 | `conformance/renown-algebra/oracle.test.ts` | #5 | r2 §6.2.1 | freezes `conformance/fixtures/renown-algebra/oracle-expected.json` `[ADR-0008]` | 1st, 10t |
| 7 | `packages/renown-identity/src/cards.ts` | — (B manifest owner; expected: none) | r2 §2.1 | — | 2st, 11t |
| 8 | `packages/renown-identity/src/edits.ts` | #7 | r2 §2.2 | — | 1st, 9t |
| 9 | `packages/renown-identity/src/binding.ts` | #8 | r2 §2.3 | — | 1st, 11t |
| 10 | `packages/renown-identity/src/judge.ts` | #9 | r2 §2.4 | authors `renown-identity/prompts/judge-card-diff.md` (C4 artifact) | 1st, 9t |
| 11 | `packages/renown-identity/src/cli.ts` | #10 | r2 §2.5, §2.7 | — | 2st, 11t |
| 12 | `packages/renown-identity/src/expand.ts` | #11 | r2 §2.6 | `renown-identity/src/index.ts` `[ADR-0008]` | 1st, 7t |
| 13 | `conformance/renown-identity/scenarios.test.ts` | #12, **#6, #16, #19** (fan-in) | r2 §6.2.2 | owns `checkpoints/r2-demo.sh`, `conformance/node-smoke-r2.mjs` | 2st, 12t |
| 14 | `packages/renown-calibrate/src/calibrate.ts` | — (C manifest owner; expected: none) | r2 §3.1 | — | 1st, 11t |
| 15 | `packages/renown-calibrate/src/pool.ts` | #14 | r2 §3.2 | — | 1st, 7t |
| 16 | `packages/renown-calibrate/src/reports.ts` | #15 | r2 §3.3 | `renown-calibrate/src/index.ts` `[ADR-0008]` | 1st, 9t |
| 17 | `packages/renown-embed/src/manifest.ts` | — (D manifest owner; expected: none) | r2 §4.1 | — | 2st, 11t |
| 18 | `packages/renown-embed/src/cache.ts` | #17 | r2 §4.2 | — | 1st, 9t |
| 19 | `packages/renown-embed/src/similar.ts` | #18 | r2 §4.3 | `renown-embed/src/index.ts` `[ADR-0008]`; freezes `conformance/fixtures/renown-embed/char-ngram-vectors.json` `[ADR-0008]` | 2st, 11t |

~186 tests estimated (tdd-developer finalizes counts). Ownership notes: each package's
`src/index.ts` has exactly one writer — its stream's **last package task** (#5, #12,
#16, #19) with `[ADR-0008]`; #13 is the wave's only multi-file task; #9's suites build
temp git repos programmatically (never the host repo); #10's claude provider is
interlocked behind `RENOWN_JUDGE=claude` and never runs in CI (recorded fixtures are
the default).

**Deviations from the advisory DAG (binding; rationale in r2 §8):** (1) the advisory
calibrate-reports → identity-cli cross-stream edge is **replaced by envelope
decoupling** — r2 §3.3's `--segments` consumes the pinned `renown-entities-report/1`
envelope as a file, reports' own suite uses a fixture segments file, and the live join
is #13's scenario 7; the advisory R4 fallback ("defer segmentation if identity slips")
is thereby discharged — segmentation ships in R2 unconditionally, honestly labeled when
unsegmented, and stream C never waits on stream B. (2) The identity `src/index.ts`
writer is #12 (expand — the last package task), not the cli task the advisory tagged
(single-writer law: last task writes the manifest). (3) The extensions proposal's
informal `same-as(x)[p]`/`binds(x)[p]` card spellings are normalized to the frozen
grammar (`same-as[p](x,…)`) — recorded in ADR-0008. (4) Conformance task files carry
their real `.test.ts` names (R1's landed that way).

**R2 pre-dispatch checklist (orchestrator actions, in order):**

1. Verify the R1 gate closed: root tsconfig carries the `renown-profiles-code`
   reference, `bunx tsc -b --force` green, full suite green, §2 envelopes frozen (C2),
   `checkpoints/r1-demo.sh` green from a clean checkout.
2. Commit `adr/0008-renown-extension-interfaces.md`, `specs/contracts/r2-interfaces.md`,
   and this §2.5 (one commit, `[ADR-0008]`).
3. Commit the four pre-written scaffolds
   (`packages/renown-{algebra,identity,calibrate,embed}/{package.json,tsconfig.json}` —
   deps per r2 §0.1) and run `bun install` so the lockfile registers the workspace
   members. Do **not** touch the root `package.json` (no new scripts — the frozen
   `renown` router carries all four verbs' delegations already) or the root
   `tsconfig.json` (the four references + `conformance/build-health.test.ts`
   package-list extension land only at the R2 gate).
3a. **Sanctioned author-path amendment (before any R2 dispatch):** the R1 suites
   `packages/renown-index/test/cli-r1.test.ts` (§2.1.2 not-yet-installed loop +
   §2.1.5 identity-flag lines) and `conformance/renown-index/dataset-and-verbs.test.ts`
   (nine-verb byte checks) assert package ABSENCE unconditionally — correct during R1,
   red the moment each R2 stream's final task lands its `src/index.ts`. The tdd role
   amends them to resolution-conditional form (probe the package; assert the pinned
   not-installed line when absent, successful delegation when present), citing r1
   §5.2.3's R1-scoped intent; one DECISIONS line records the amendment. Found
   2026-08-12 during R2 contract authoring (r2 open point); do not skip.
4. tdd-developer authors the r2 §6.1 fixture inputs (`[ADR-0008]` — guarded path; the
   `.rn`/corpus/JSONL fixture sources are tdd-authored because the architect writes
   only md/json; `drift-vocabulary.json` byte-per-r2 §2.8, the embed manifest
   byte-per-r2 §4.1), hand-computes the calibration planted metrics as suite literals,
   and pre-commits every task's suite red on main with `test_content` mirroring the
   bytes.
5. Dispatch the 19-task OrchestrateRequest:
   `--auto-merge --model claude-sonnet-5 --max-concurrent 3 --timeout-min 60`.
   Full `conformance/` after every merge-back; recover died-post-commit branches by
   verifying gated commits and merging manually (standing rule).
6. **At the R2 gate** (all merges + `checkpoints/r2-demo.sh` green from a clean
   checkout): add the four package references to the root `tsconfig.json`, extend
   build-health's package list, run `bunx tsc -b --force`, Fable merge-gate review
   (explicit checklist items: the r2 §1.5/§4.3.7 similarity-separation law, the §2.4.5
   append-only judge law, the §2.5 audit honesty pins, digest/golden non-churn), freeze
   the r2 envelope set, deliver the **C4 packet** (judge prompt + drift vocabulary +
   reference-adapter pin) for user review, then close the wave
   (DEVELOPMENT_PLAN/dev_status/DECISIONS updates).

### 2.6 R3 task DAG (write-time surface; contract: r3-interfaces.md, ADR-0010)

Wave R3 dispatches as one orchestrate epoch of **7 tasks** in two file-disjoint
streams plus a fan-in over two NEW packages and the program's first product — **L**
lsp (`renown-lsp` + `products/renown-vscode`, 4 tasks — the critical stream: the
identity claim's condition) and **M** mcp (`renown-mcp`, 2 tasks). Every task writes
only under its own home; **no R3 task touches any existing source file** (the router
stays ADR-0007-frozen — `lsp`/`mcp` arrive via the pinned launcher seams), the root
manifests (the workspace glob already covers `products/*`), any `fixtures-*.ts`, or
any frozen golden. R3 is the first and only writer of `renown-receipt/1`
(`.renown/receipts/{lsp,mcp}.jsonl`); at the fan-in, `renown entities audit` reports
a **non-null informedUseRate** for the first time in the program. Standing rules
honored: 1–2-subtask tasks, one commit per subtask, suites pre-committed red on main
by tdd-developer and mirrored byte-exact in `test_content`, `subagent_context` =
contract §refs + normative §refs only, plus the r3 §0.7 delegation-link ritual in
EVERY task's instructions block.

| # | task.file | depends_on_tasks | contract § | shared-file writes | size |
|---|---|---|---|---|---|
| 1 | `packages/renown-lsp/src/server.ts` | — (L manifest owner; expected: none) | r3 §1.1, §0.6 | — | 1st, ~10t |
| 2 | `packages/renown-lsp/src/features.ts` | #1 | r3 §1.2 | — | 2st, ~13t |
| 3 | `packages/renown-lsp/src/receipts.ts` | #2 | r3 §1.3–1.5, §5.2.1 | `renown-lsp/src/index.ts` `[ADR-0010]` | 1st, ~11t |
| 4 | `products/renown-vscode/src/extension.ts` | #3 | r3 §2 | owns `products/renown-vscode/**` (may add `.vscodeignore`, `.vscode/launch.json`) | 2st, ~12t |
| 5 | `packages/renown-mcp/src/server.ts` | — (M manifest owner; expected: none) | r3 §3.1–3.2 | — | 1st, ~12t |
| 6 | `packages/renown-mcp/src/identity-tools.ts` | #5 | r3 §3.3, §0.6 | `renown-mcp/src/index.ts` `[ADR-0010]` | 1st, ~13t |
| 7 | `conformance/renown-mcp/transcripts.test.ts` | #6, **#4** (fan-in) | r3 §5.2.2, §5.3 | owns `checkpoints/r3-demo.sh`, `conformance/node-smoke-r3.mjs`, `conformance/renown-mcp/demo-driver.ts` | 2st, ~13t |

~84 tests estimated (tdd-developer finalizes; `number_of_tests` = mechanically
verified suite totals — standing rule). Ownership notes: each package's
`src/index.ts` has exactly one writer — its stream's last package task (#3, #6),
`[ADR-0010]`; #7 is the wave's only multi-file task; #4's suites never launch a real
editor (mocked-vscode seam, r3 §2.3) and its packaging smoke asserts the pinned vsix
listing (r3 §2.5); the r3 §0.2 stdout + EOF-exit laws are merge-gate checklist items
for #1–#6.

**Deviations from the advisory DAG (binding; rationale in r3 §0/§7):** (1) the R3
ADR is **ADR-0010**, not the advisory's "ADR-0009" — 0009 was consumed 2026-08-13 by
the conditioned H11 safety claim; R4's close ADR shifts to 0011. (2) The extension
task is **serialized after receipts** (#4 ← #3), not parallel as drawn: the vsix
bundles the finished server (self-contained artifact, r3 §2.4–2.5). (3) Dependency
pins are **^10.1.0** for vscode-languageserver/-client (registry-verified current
stable major, ESM builds; the advisory's ^9 is CJS-only and superseded), floors
`engines.vscode`/`@types/vscode` at `^1.106.0`/`~1.106.0`; `@vscode/vsce` `^3.9.0`
joins as an adjudicated fifth dep (devDep — r3 §2.5). (4) `entities audit`/`judge`
data rides the **router subprocess seam** (r3 §0.6): renown-identity exports `runCli`
only, and stdio servers cannot share their stdout with a CLI — the R2
envelope-decoupling doctrine extended to a process boundary rather than widening
R2's frozen surface. (5) The MCP `entities` tool excludes `scaffold` and the server
writes nothing to the corpus but receipts (v1 fence). (6) The near-atom quick-fix is
implemented **server-side** (LSP codeAction consuming `.renown/near-atoms.json` — a
new r2 §0.3 layout row under ADR-0010), so every LSP client gets it; the extension
stays thin. (7) The conformance task carries its real `.test.ts` name (R1
precedent).

**R3 pre-dispatch checklist (orchestrator actions, in order):**

1. Verify the R2 gate closed: four package references in the root tsconfig,
   `bunx tsc -b --force` green, full suite green, the r2 §7.8 envelope set frozen
   (receipts shape now law), `checkpoints/r2-demo.sh` green from a clean checkout,
   C4 packet delivered, or queued with the recorded one-shot deviation
   (DECISIONS 2026-08-14).
2. **Merge `specs/contracts/r3-dependency-entries.json` into
   `dependency-registry.json` and commit — BEFORE the scaffolds** (check-deps gate;
   the entries are the binding governance even where the hook's root-only trigger
   does not fire).
3. Commit `adr/0010-renown-write-time-surface.md`,
   `specs/contracts/r3-interfaces.md`, and this §2.6 (one commit, `[ADR-0010]`);
   the same commit ALSO adds the one `.renown/near-atoms.json` row to
   r2-interfaces.md §0.3's layout table, citing ADR-0010 inline (the sanctioned
   r2 amendment — r3 §1.2.6/§6 — lands with the commit that sanctions it).
4. Commit the three pre-written scaffolds
   (`packages/renown-{lsp,mcp}/{package.json,tsconfig.json}`,
   `products/renown-vscode/{package.json,tsconfig.json,README.md,src/server-main.ts}`)
   and run
   `bun install` so the lockfile registers the members and the vscode-* deps
   resolve. Do **not** touch the root `package.json` or `tsconfig.json` (the three
   references + build-health extension land only at the R3 gate).
5. Recreate the six delegation links (r3 §0.7 ritual) in the repo root, and verify
   the R1 resolution-conditional suites still pass with scaffolds present and
   implementations absent (the not-installed branch must still hold for `lsp`/`mcp`
   until #3/#6 merge; DECISIONS 2026-08-13 precedent — dry-run the delegation branch
   with a throwaway `src/index.ts` before dispatch, then remove it).
6. tdd-developer authors the r3 §5.1 fixture inputs (`[ADR-0010]` — corpus, cards,
   `.renown/near-atoms.json`, MCP transcripts with `clientInfo.name` pinned
   `"conformance"`, session seeds) and pre-commits every task's suite red on main
   with `test_content` mirroring the bytes and `number_of_tests` mechanically
   verified.
7. Dispatch the 7-task OrchestrateRequest:
   `--auto-merge --model claude-sonnet-5 --max-concurrent 3 --timeout-min 45`.
   Full `conformance/` after every merge-back. **Standing operating procedure for
   crash-after-gate** (the R2 lessons, now ritual): a task whose executor dies after
   gated commits is recovered by verifying the branch's gated commits and
   branch-ahead state, merging manually (`Merge …` prefix, `[ADR-0010]` when a
   guarded surface is staged), and only then cleaning up; extraction and worktree
   destruction never share a command chain, and artifacts are verified non-empty
   before any worktree removal; dependents of a failed/unmerged dependency are held
   (the dependency-dispatch hole) — watch locks/deaths and intervene before
   dependents burn attempts.
8. **At the R3 gate** (all merges + `checkpoints/r3-demo.sh` green from a clean
   checkout): add the three references (`renown-lsp`, `renown-mcp`,
   `products/renown-vscode`) to the root `tsconfig.json`, extend build-health's
   package list, run `bunx tsc -b --force`, Fable merge-gate review (explicit
   checklist: the stdout law over recorded sessions, the EOF-exit law, receipt
   pre-write validation + append-onlyness, serve-set correctness vs the §3.3.4
   oracle, the vsix listing, no MCP corpus writes beyond receipts), freeze the r3 §6
   set, queue the **C3 handoff** (human drives the extension — the gate does not
   substitute), then close the wave (DEVELOPMENT_PLAN/dev_status/DECISIONS updates).

### 2.7 R4 task DAG (integration + program close; contract: r4-interfaces.md, ADR-0011)

Wave R4 executes as **three sequential `dispatch-task.ts` runs** — deliberately
not one orchestrate epoch (the chain is strict #1→#2→#3 and the
dependency-dispatch hole is still open; completion-plan Phase-8 ruling) — over
**zero new packages**: R4 writes no line under `packages/**` or `products/**`
and adds no npm dependency. Homes: `conformance/renown-e2e/` (all executable
work), `conformance/fixtures/renown-e2e/` (corpus + frozen expectation),
`renown/docs/` (published docs + the audit publication),
`checkpoints/renown-demo.sh`. The wave's product is the program's close: the
e2e demo corpus exercising all four R2 extensions AND the R3 write-time surface
(receipts → the first *published* informed-use rate), the machine-verified
docs, the program-wide seeded sweep, and the §1.3-honest identity-audit
publication. Standing rules honored: 2-subtask tasks, one commit per subtask,
suites pre-committed red on main by tdd-developer and mirrored byte-exact in
`test_content`, `subagent_context` = contract §refs + normative §refs only,
plus the r4 §0.5 **seven-link** delegation ritual in EVERY task's instructions
block (adds `renown-profiles-code` to r3 §0.7's six — the demo and sweep drive
`--profiles code` and code-host verbs through the router).

| # | task.file | depends_on_tasks | contract § | shared-file writes | size |
|---|---|---|---|---|---|
| 1 | `conformance/renown-e2e/demo-corpus.test.ts` | — (sequenced by dispatch order) | r4 §1, §5.2.1 | creates `conformance/renown-e2e/harness.ts`; freezes `conformance/fixtures/renown-e2e/demo-corpus-expected.json` `[ADR-0011]` | 2st, ~13t |
| 2 | `conformance/renown-e2e/doc-claims.ts` | #1 (merge-gated, not epoch-scheduled) | r4 §2, §5.2.2 | writes `renown/docs/guide.md`, `renown/docs/misconceptions.md`, `conformance/renown-e2e/doc-claims.test.ts` | 2st, ~13t |
| 3 | `conformance/renown-e2e/final-sweep.test.ts` | #2 (merge-gated) | r4 §3, §4, §5.2.3, §6 | owns `checkpoints/renown-demo.sh`, `conformance/node-smoke-r4.mjs`; freezes `renown/docs/identity-audit.json` `[ADR-0011]` | 2st, ~9t |

~35 tests total (tdd-developer finalizes; `number_of_tests` = mechanically
verified suite totals — standing rule). Ownership notes: `harness.ts` (staging
+ normalization + receipt driver) has exactly one writer (#1); #2 and #3 import
it, never edit it. `renown/docs/` holds documents and the frozen publication
only — the doc-claims checker lives in `conformance/renown-e2e/` (executables
belong to conformance). Both frozen artifacts follow the computed-then-frozen
first-green-run pattern with the r4 §1.6/§3.3 self-checks mandatory before any
freeze. No `fixtures-r4.ts`; suite-local fixture URLs (§4 addendum 6).

**Deviations from the advisory DAG (binding; rationale in ADR-0011 + r4 §0.6):**
(1) the demo is **`checkpoints/renown-demo.sh`**, not the advisory's
"r4-demo.sh" — the approved plan's own line 91 and the completion-plan Phase-7
ruling supersede line 130; the close-out demo carries the program's name.
(2) R4's guarded tag is **`[ADR-0011]`**, not the advisory map's "ADR-0010" —
0009 was consumed by the conditioned H11 claim, shifting R3→0010, R4→0011
(ADR-0010 numbering note). (3) Task files carry their real homes and `.test.ts`
names (R1–R3 precedent): advisory `demo-corpus.ts` →
`conformance/renown-e2e/demo-corpus.test.ts`; advisory "renown/docs/…
doc-claims.ts" → checker in `conformance/renown-e2e/doc-claims.ts` with the
docs in `renown/docs/`; advisory `final-sweep.ts` → `final-sweep.test.ts`.
(4) Three sequential single-task dispatches replace the epoch (Phase-8 ruling).
(5) The delegation ritual is seven links (r4 §0.5). (6) The audit publication
`renown/docs/identity-audit.json` is written by #3 (final sweep — the task that
generates the receipts it publishes), not by the docs task; #2's guide cites
the artifact by path and rule and inlines no numbers.

**R4 pre-dispatch checklist (orchestrator actions, in order):**

1. Verify the R3 gate closed: three references (`renown-lsp`, `renown-mcp`,
   `products/renown-vscode`) in the root tsconfig, `bunx tsc -b --force` green,
   full suite green, the r3 §6 envelope/method set frozen,
   `checkpoints/r3-demo.sh` green from a clean clone, C3 handoff queued.
2. **Fold this §2.7 into architecture.md** (from `specs/contracts/
   r4-dag-draft.md`, which is deleted in the same commit), flip
   `adr/0011-renown-program-close.md` Status → `accepted (2026-MM-DD)`, and
   commit ADR-0011 + `specs/contracts/r4-interfaces.md` + this §2.7 as one
   commit, `[ADR-0011]`.
3. **No scaffolds, no `bun install`, no dependency-registry merge** — R4 adds
   no packages and no deps (record the zero explicitly). The task-created
   directories (`conformance/renown-e2e/`, `renown/docs/`) need no
   pre-commit.
4. Recreate/verify the **seven** delegation links (r4 §0.5 ritual verbatim) and
   confirm the R1 resolution-conditional suites still pass (all seven packages
   now resolve — every probe takes the delegation branch; DECISIONS 2026-08-13
   step-3a precedent).
5. tdd-developer authors the r4 §5.1 fixture inputs (`[ADR-0011]` — the
   stage-1/stage-2 corpus, cards, docs, the annotated code host, the adapter
   manifest, `adopt/collisions.md`, the recorded judge fixtures keyed against
   the final corpus bytes), pre-commits all three suites red on main with
   `test_content` mirroring the bytes and `number_of_tests` mechanically
   verified, and writes the three TaskRequest JSONs to
   `specs/requests/r4/task-{1,2,3}.json` — committed BEFORE any dispatch
   (DECISIONS 2026-08-14 standing practice).
6. **Three sequential dispatches** — for N in 1, 2, 3:
   `bun subagent/orchestrator-commands/dispatch-task.ts --input
   specs/requests/r4/task-N.json --auto-merge --model claude-sonnet-5
   --timeout-min 60`, launching N+1 only after task N is **merged**
   (branch-ahead verified), full `conformance/` is green, and N's frozen
   artifact (if any) is committed `[ADR-0011]`. Standing crash-after-gate SOP
   applies unchanged (§2.6 step 7: verify gated commits + branch-ahead, manual
   `Merge …` with the ADR tag when guarded surfaces are staged, extraction and
   destruction never share a chain, artifacts verified non-empty before any
   worktree removal).
7. **At the R4 gate** (all three merged): full-tree `bun test`; `bunx tsc -b
   --force`; the clean-clone demo batch — `checkpoints/m{1,2,3,4}-demo.sh`,
   `r1-demo.sh`, `r2-demo.sh`, `r3-demo.sh`, **`renown-demo.sh`** — ALL green
   from one fresh clone (bun install → tsc -b --force → seven links → demos);
   Fable merge-gate review with the pinned checklist: **audit-number honesty**
   vs implementation-plan §1.3 (fresh regeneration ≡ committed
   `identity-audit.json` ≡ the expectation's `audit-informed` step; every null
   carries a reason; no published metric beyond the frozen audit envelope +
   strict receipt counts; strict-writer counts equal the reader's — the A2
   cross-check), **doc-claims coverage** (extracted ids = registry = appendix
   table; the §2.3 floor complete; every claim green), **freeze integrity**
   (both frozen artifacts committed `[ADR-0011]` and byte-stable under re-run),
   **program-wide golden non-churn** (clean `git status` over
   `conformance/fixtures/**` and all frozen artifacts after the full batch — a
   gate ritual, never a suite assertion), **demo content law** (the §1.3 step
   catalog complete incl. the code-profile steps; the pinned
   `RENOWN CHECK-IN: PASS` final line), and **claims-appendix ≡ inline
   markers**.
8. **Close the program**: freeze the r4 §6 set (the program's last freeze —
   every renown envelope corpus-wide is now closed; later changes = new ADR);
   deliver `renown/HANDOFF.md` via the human-handoff role (C3 vsix drive, C4
   judge-prompt/vocabulary/adapter-pin review, C5 demo + audit-numbers
   sign-off — all queued, none blocking; a C5-driven claim change = new ADR);
   then the close bookkeeping — DEVELOPMENT_PLAN renown-program tick +
   changelog, dev_status final rewrite, DECISIONS close entries (wave close,
   publication record, handoff record), memory update (retire the stale
   "Opus executes" note), and a PMR via pmr-analyst if any user correction
   occurred during the program, else a recorded skip-with-reason.

---8<--- verbatim §2.7 text ends ---8<---

## 3. M1 boundary contracts — `src/index.ts` surfaces (summary; signatures in specs/contracts/m1-interfaces.md)

### 3.1 `@soverain/renown-core` (m1-interfaces §1)

- Brands + tuples: `SequenceId, RagId, RagName, RagLexeme, DocumentId, CanonicalDecimal,
  Sequence, Rag`; modifiers `ScalarModifier | IntervalModifier | SetModifier`,
  `ParsedRagLexeme` (decimal-string payloads, CONFLICTS #2).
- Graph records: `RegionKind, SourceSpan, SequenceRecord, RenownGraph`; diagnostics
  `RnCode, RenownDiagnostic` (RN001–RN008, RN101/RN102, RNL01).
- Values: `ragNamePattern` (v0.9 grammar, CONFLICTS #1), `parseRagLexeme`,
  `canonicalDecimal`, `compareDecimal`; ArkType validators `sequenceId, ragId, ragName,
  ragLexeme, sequence, rag`.
- Host layer: `HostProfile, HostRegion, PartitionOutcome, markdownProfile, textProfile,
  profileForPath` (M1 profiles: markdown, text only).
- Core: `parseDocument` → `ParseOutcome`; `writtenTags, fullTags, metaTree,
  occurrenceLexeme, validateGraph` (GI1–GI10); `canonicalizeModifier, exactEquals,
  exactKey` (registry-blind, CONFLICTS #3); `stripDocument` → `StripOutcome`.
- Bin `renown` (check|strip, `--json`, exit 0/1/2) — not re-exported.

### 3.2 `@soverain/soverain-kernel` (m1-interfaces §2)

- Universe: `WorkAtom, WorkSnapshot` + nine branded ids; `ScalarField, SetField`.
- Closed `Rule` DSL (`always|never|eq|in|has|all|any|not` + pinned `glob`(glob-v1) +
  `prefix`); constructors `always, never, eq, inSet, has, all, any, not, glob, prefix`;
  boundary validators `parseRule, parseFormExpr`; `matchGlobV1` (single shared glob
  implementation for M3/M4).
- Forms: `FormAtom, FormExpr, KernelBrand, Form<B>`, brands `Paper, Book, Rag, Note,
  Print`, constructors `paper, book, rag, note, print`; combinators `and, or, exclude,
  notForm` (brand-preserving; no rebranding function exists).
- Semantics: `evaluate, evaluateForm, normalize, compileForm, CompiledForm,
  sameExtension, subsetOf, explain` (deterministic, pre-order).
- Serialization: `encodeRuleCanonical, encodeFormExprCanonical` (consumed by ir).
- Errors: `KernelError`, `KrCode` KR001–KR006, KR010.

### 3.3 `@soverain/soverain-ir` (m1-interfaces §3)

- Envelope: `Definition<K>`, `DefinitionKind` (7 nominal kinds), `DefinitionId,
  NamespaceId, RevisionId, IntString, Sha256Hex, IsoUtcTimestamp, EffectTag,
  GuidanceClause, DefinitionRef, RenownSourceRef, Provenance, ProcessBody, ClosedExpr`;
  op vocabulary `IrOpName, IR_OP_NAMES` (8 named ops — semantics land with consumers).
- Encoding: `SCHEMA_VERSION, encodeCanonical, digestDefinition, refOf,
  decodeDefinition` (validating + re-encode comparison, fail-closed), `IrError, IrCode`
  IR001–IR007.
- Canonical rules (m1-interfaces §3.3): sorted keys, JSON.stringify escaping, decimals
  as strings, pinned array orders, SHA-256 lowercase hex — pinned by
  `conformance/fixtures/ir/golden-definitions.json`.

## 4. Shared-file ownership rules

1. **Pre-committed by system-architect to `main` before a milestone's first dispatch**
   (never authored inside a task): package scaffolds (`package.json`, `tsconfig.json`
   per new package), fixture *files* under `conformance/fixtures/` (`[ADR-0005]` for
   M1), and the milestone's `specs/contracts/mN-interfaces.md`. Package.json scaffolds
   carry `"exports": {".": {"bun": "./src/index.ts", "default": "./dist/index.js"}}`
   (ADR-0005 §3) so hook-time `bun test` needs no build.
2. **Manifest owner** (one per dispatch wave, the first-listed task): the only task in
   its wave allowed to stage `package.json`/`tsconfig`/root-workspace edits. M1:
   `renown-core/src/types.ts` (wave 0; expected: none needed post-scaffold) and
   `renown-core/src/cli.ts` (final wave; adds `bin`, root `renown` script). All other
   tasks must not stage manifests.
3. **`conformance/fixtures.ts`** (named-export index): edited only by each milestone's
   designated conformance tasks — M1: `conformance/ir/golden-vectors.ts` task (IR
   exports) and `conformance/renown/propositions.ts` task (renown exports). They are in
   different dispatch waves, so the shared file is never contended.
4. **`src/index.ts`** of each package: written/extended only by that package's *last*
   M1 task — renown-core: cli task; kernel: evaluate task; ir: encode task — with
   `[ADR-0005]` in the commit message (guarded surface; goes in `subagent_instructions`).
5. **`checkpoints/mN-demo.sh` + `conformance/node-smoke.mjs`**: owned by the milestone's
   final task (M1: the cli task), which is also the only multi-file task (primary
   `task.file` remains the module).

Wave-B addenda (parallel-stream ownership; rationale in §2.3 Discrepancies):

6. **`conformance/fixtures.ts` and `conformance/node-smoke.mjs` are frozen for Wave B.**
   Per-stream substitutes: `conformance/fixtures-m2.ts` (M2 stream), `fixtures-m3.ts`
   (M3 stream), and `conformance/node-smoke-m{2,3,4}.mjs` (each stream's final task).
   A stream's index file is created/extended only by that stream's own sequential
   tasks.
7. **Root `package.json`:** `hark`/`writ` scripts pre-committed by system-architect at
   pre-dispatch; the `renown` script repoint is staged only by the M2 cli task. No
   other Wave-B task stages any root or foreign-package manifest.
8. **Root `tsconfig.json`:** untouched by every Wave-B task; the five new package
   references land in the gate commit (§2.3 checklist step 4) together with the
   build-health package-list extension.
9. **`checkpoints/m{2,3,4}-demo.sh`:** owned by each stream's final conformance task
   (not the cli task — the cli task still writes its package's `src/index.ts` with the
   milestone ADR tag, m1-pattern §4.4 → ADR-0006 for Wave B).

## 5. Cross-package contract-change protocol

A *contract surface* = anything named in a `specs/contracts/*` file, any `src/index.ts`
export, any `conformance/fixtures/` byte, any RN/KR/IR/GI code. To change one:

1. Write a new ADR (next number) stating the change, the affected packages, and the
   migration; supersede the relevant decision lines of the old ADR (append-only).
2. Update the contract file and the conformance vectors/fixtures **in the same commit**,
   citing `[ADR-NNNN]` (the guard hooks require it on `src/index.ts`,
   `specs/normative/`, `conformance/fixtures/`).
3. Only then dispatch implementation tasks; downstream TaskRequests cite the new ADR.
   IR golden vectors are additionally the Rust contract — changing them after M12
   starts requires the M12 stream's sign-off in the ADR.

Stack-gap flow (dev_plan §2.3) is unchanged: gaps become generic `conformance/<pkg>/`
tests first; the smell list applies at merge gate.

## 6. The Rust boundary (M12)

The only thing that crosses the TypeScript↔Rust boundary is **bytes of the frozen IR
canonical encoding** (definition-protocol-1.0 §4) plus the ProtectedManifest fields of
authority-model-1.0 §2. No TS types, no structural sharing:

- `harkd` + launcher revalidate every Definition independently (same validating-decode +
  re-encode-comparison discipline as `decodeDefinition`; hostile-input stance).
- `conformance/fixtures/ir/golden-definitions.json` and `decimals.json` are the
  cross-language anchors: the Rust workspace's tests parse the same files and must
  reproduce `canonical` and `sha256` byte-for-byte before any IPC work starts.
- The M3 conformance suite (grounding contract, fail-closed table, ten invariants) runs
  identically against advisory (TS) and native (Rust/Landlock) modes; only the
  `enforcement` label and OS effect differ. Unrepresentable policies are rejected,
  never approximated. IPC framing, socket layout, and the Rust-task harness adaptation
  are M12 Gate-0 ADRs — deliberately not decided here.

## 7. Pre-dispatch checklist for M1 (orchestrator actions, in order)

1. Commit `adr/0005-m1-public-interfaces.md`, `specs/contracts/m1-interfaces.md`,
   `architecture.md` (this file).
2. Pre-commit scaffolds: `packages/{renown-core,soverain-kernel,soverain-ir}/
   {package.json,tsconfig.json}` per ADR-0005 §3 (deps per §1 above; `engines.node
   >=24`; tsconfig extends `../../tsconfig.base.json`, `outDir dist`, ir references
   kernel).
3. Pre-commit fixture files `conformance/fixtures/renown/{contrastive.json,
   indented-code-digraph.md,sequence-over-indented-code.md}` and
   `conformance/fixtures/ir/{decimals.json,golden-definitions.json}` (inputs only, per
   m1-interfaces §5) with `[ADR-0005]`.
4. tdd-developer authors all `test_content` against m1-interfaces sections; dispatch the
   14-task OrchestrateRequest of §2.1 with `--auto-merge --model claude-opus-5
   --max-concurrent 3`; full `conformance/` after every merge-back.

## Discrepancies (found while architecting; recommendations, no plan edits made)

1. **dev_plan M1 lists `soverain-ir/src/types.ts` in W0** beside kernel types, but
   `definition-protocol-1.0` §1 makes `intension` a kernel-DSL expression, so ir types
   must import kernel types. *Resolution:* keep the plan text; the dispatch DAG (§2.1)
   carries `depends_on_tasks` edges (ir types ← kernel types; ir encode ← kernel rule).
   W-labels are cosmetic; orchestrate schedules by DAG.
2. **dev_plan M1 demo says "indented-code file → loud RN001"**, while frozen-header
   adjudication D2 requires rejecting a sequence that spans a code-region boundary.
   *Resolution:* both hold — RN001 when no sequence is open (D1 published divergence),
   new stable code RN008 when an open sequence's span reaches a divergence region (D2).
   Spec §13.1 is an "at least" list, so adding RN008 is contract-legal (ADR-0005).
   Fixture #1 proves H5-exempt fences inside sequences stay legal.
3. **dev_plan M1 promises "Props 1–7" suites**, but Prop 6 (declaration monotonicity)
   and RN006 need the M2 registry. *Resolution:* M1 ships Props 1–5 and 7 plus Prop 6's
   degenerate empty-environment instance; RN006 is reserved; both complete in M2
   conformance. Note this in the M1→M2 gate check-in.
4. **dev_plan §2.1 says the architect pre-commits package.json scaffolds, §2.2 says a
   manifest-owner task makes all package.json edits.** *Resolution:* both, sequenced —
   architect commits initial scaffolds before dispatch; only manifest-owner tasks may
   *edit* manifests thereafter (§4.2). No text change needed.
5. **renown-types-1.0 §3 `ragNamePattern` (hyphen-only)** is already superseded by its
   own frozen-header amendment 1; m1-interfaces pins the v0.9 pattern
   `/^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/` under the exported name `ragNamePattern`.
   Flagged only because the spec body still shows the old regex — the header wins.
