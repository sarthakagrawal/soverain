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
