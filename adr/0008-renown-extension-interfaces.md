# ADR-0008: Wave-R2 renown-extension public interfaces (algebra ∥ identity ∥ calibrate ∥ embed)

## Status

accepted (2026-08-12)

## Context

Wave R2 of the Renown deep-build program builds the four extensions of
`renown/renown-extensions-proposal.md` under the **versioned-identity** model of
`renown/renown-implementation-plan.md` §1, on top of the R1 surfaces (ADR-0007:
registry@2, the frozen verb router and its lazy seams, `renown-dataset/1`). Four new
packages dispatch as four parallel, file-disjoint streams (19 tasks): P1 query algebra
(`@soverain/renown-algebra`), P2 identity (`@soverain/renown-identity`), P4 calibration
(`@soverain/renown-calibrate`), P5 embeddings (`@soverain/renown-embed`). Per the
milestone-entry protocol (architecture.md §2.2, ADR-0005/0006/0007 pattern), the
binding contract is pre-committed as `specs/contracts/r2-interfaces.md` and the 19-task
DAG as architecture.md §2.5. Executors implement signatures verbatim; all R2
guarded-surface commits cite `[ADR-0008]`.

## Decision

1. `specs/contracts/r2-interfaces.md` is the binding public-interface contract for
   Wave R2. Changing a signature, error code, schema object, pinned string, envelope,
   or fixture named there is a contract change: new ADR + conformance update, per
   architecture.md §5. It consumes m1/m2/r1 without amending them; **no R2 task edits
   any existing source file** — `renown-core`, `renown-index` (cli.ts is
   ADR-0007-frozen; the R2 verbs arrive through the pinned lazy seams),
   `renown-profiles-code`, the root manifests, and every frozen golden are untouched
   all wave. The four package references + build-health extension land only in the R2
   gate commit.
2. **Package manifests** (scaffolds pre-committed with ADR-0005 §3 dual export
   conditions, engines `node >= 24`): renown-algebra depends on arktype + renown-core
   + renown-index + soverain-sqlite; renown-identity on arktype + renown-core +
   renown-index; renown-calibrate on arktype + renown-index (it consumes
   `renown-dataset/1` **JSONL files**, never sqlite); renown-embed on arktype +
   renown-core + renown-index + soverain-sqlite. **Zero new npm dependencies.** No R2
   package imports another R2 package in either direction — couplings are the R1
   router seams, pinned file formats, and pinned envelopes only.
3. **The `.renown/` corpus-substate layout is pinned once, program-wide** (r2 §0.3):
   `.renown/lock.json` (identity lockfile), `.renown/receipts/*.jsonl` (written by R3,
   shape pinned now, read by R2's audit), `.renown/cache/embeddings/<adapter>.db`
   (embed cache, ephemeral), `.renown/adapters/<name>.json` (manifest convention,
   r1 §1.1's example path), `.renown/dataset/` (conventional export target). The m2
   walk's dot-segment skip keeps all of it out of the index; it is disjoint from the
   `resolveDataDir("renown")` machine home. No R2 module writes outside its own row.
4. Design adjudications made by the r2 contract (recorded for visibility):
   - **Algebra AST is the API** (r2 §1): `renown-algebra/1` JSON, arktype-validated;
     infix is sugar with a pinned grammar (`~` = overlap). Layer-1 `not` is honest
     closed-world over present occurrences; **no bare sequence-level negation** —
     absence is `all() \ x`. Monotone/terminal classification (G7) is reported in
     every envelope; maximal-frontier normalization runs last (G1/I4); provenance
     rides every result. The evaluator reads the m2 §2.1 index schema directly through
     `IndexHandle.db` with the mandatory float-candidate + `compareDecimal` exact
     recheck (CONFLICTS #2 discipline).
   - **The SQL oracle is a conformance obligation** (r2 §1.4): every algebra
     expression translates mechanically to SQL over `renown-dataset/1`; the differ
     runs both engines (fixed matrix + seeded randomized expressions) and compares raw
     sets, frontiers, and per-leaf contributions. The oracle reads declarations from
     the dataset's own columns — a second independence axis. `compareDecimal` is the
     single jointly-trusted primitive.
   - **Cards are ordinary renown documents** (r2 §2.1) at `entities/<handle>.rn`;
     identity is a *reading* of their tag structure: contiguous `def-vN` chains,
     exactly one `active` (zero when frozen), successor-only `superseded_by`,
     `edit(<kind>)` records, identity classes = maximal clarify-runs labeled by
     earliest member. The extensions proposal's informal `same-as(x)[p]` spellings are
     **normalized to the frozen grammar** (modifier before meta-tree:
     `same-as[p](x,…)`, `binds[p](def-vN,…)`); `binds` subjects name their occurrence
     id in prose (ids are not grammar-valid atoms). `.renown/lock.json`
     (`renown-lock/1`) is a **timestamp-free pure function** of cards + environment.
   - **Edit-kind lint** (r2 §2.2): `clarify|narrow|widen|split|merge`; non-clarify
     requires a declared drift-kind with scalar likelihood and `judge(…)` provenance
     on the superseded version; split/merge freezes the handle — post-freeze uses lint
     (by introduction commit under git; by absence of an explicit `(def-vN)` pin
     without git — the honest no-git degradation). Closed finding-kind vocabulary.
   - **Binding resolver** (r2 §2.3): `binding(occ)` = highest version whose
     first-active commit is ancestor-or-equal of the occurrence's introduction commit
     (blame of the lexeme's start line); explicit pins win; uncommitted occurrences
     bind to the lock-active version (`worktree` — write-time binding definitionally);
     no git → pins or `unbound`. `GitHistory` is an injected seam with a system-git
     default (writ-core precedent); tests use temp repos. The cache is **in-process
     only**, keyed `(path, span, commit)` — no persisted rename map or daemon
     (ADR-0007 §3.3 amendment stands; the R3 LSP is the resident process).
   - **Judge provider seam + recorded-fixture CI policy** (r2 §2.4): `JudgeProvider`
     with `recordedFixtureProvider` as the CI default (fixtures keyed by sha256 of the
     canonical *request*, so prompt-template revisions never orphan them; a missing
     fixture errors — never a network call) and `claudeCliProvider` interlocked behind
     `RENOWN_JUDGE=claude`. Output must parse as renown, be RN006-clean, use only the
     declared vocabulary plus the pinned structural/payload table, and carry the
     provider id in `judge(…)` — otherwise rejected, reported, never applied.
     Judgments are annotations: appends to the card's Judgments section, or drift
     subtrees completing an already-superseded version's in-progress edit; definition
     prose, `active` markers, and corpus documents are untouchable. The prompt
     template (`packages/renown-identity/prompts/judge-card-diff.md`) is a **C4
     user-review artifact**, as are the drift vocabulary and the reference-adapter pin.
   - **The drift vocabulary ships as registry@2 declarations** (r2 §2.8, pinned
     byte-level): three probability dimensions (`drift-likelihood`,
     `binds-likelihood`, `same-as-likelihood` — three different questions, §5.1) and
     eight `required: true, scalar-only` tags (six drift kinds + `binds` + `same-as`)
     so RN006 mechanically enforces "all sameness and drift is graded"; structural
     atoms stay undeclared. `entities scaffold` merges it into the corpus registry
     additively (conflicting existing declarations error, never overwrite).
   - **Receipts** (r2 §2.7): `renown-receipt/1` JSONL —
     `servedAt/channel/writer/handle/defVersion/contextSha256/document?/span?` —
     written by R3 only, read by `entities audit`. Pre-R3 the audit reports
     `receipts: null`, `informedUseRate: null`, and a pinned honest note — never a
     fabricated rate; the receipt→occurrence join grain (span vs document) is
     reported. The identity claim publishes exactly as far as the audit numbers
     support (implementation-plan §1.3).
   - **Query integration** (r2 §2.6): the R1 router's whole-invocation delegation
     lands in `renown-identity`; base output is byte-faithful to the m2 shape;
     `--expand-same-as` is one-hop, both directions, threshold-existential over the
     judgment multiset (never pooled, G15), itemized per edge; `--identity-class`
     filters by binding with excluded-unbound counts; the two flags are mutually
     exclusive in v1.
   - **Calibration** (r2 §3): same-sequence written co-occurrence join (proposition
     handle × probability-scale dimension × outcome dimension) over the dataset JSONL;
     percent encodings convert openly (declared, reported); interval/set predictions
     never score (no midpoint invention); infinite log-loss terms null the metric and
     are counted, never clamped; n and floor warnings everywhere. `renown pool`
     executes **only registry-declared pool-policies** (undeclared → pinned refusal),
     with exact-decimal arithmetic, the named independence policy in the output, and
     the pooled value always alongside the full multiset (I12/G15). Drift-segmented
     reports consume a `renown-entities-report/1` **file** — the advisory
     calibrate→identity task edge is replaced by envelope decoupling, so segmentation
     ships in R2 unconditionally and degrades to an honestly-labeled plain report.
   - **Embed** (r2 §4): `renown-embed/1` manifest (verbatim atom text per G13;
     ω = presence|value with scale licensing — value only on probability/ratio;
     interval/set exclude|midpoint; meta_trees ignore; RRF fusion). The **reference
     adapter is pinned**: char-trigram signed hashing — UTF-8 bytes with U+0002/U+0003
     sentinels, FNV-1a-32, bucket `h % dim`, sign from the top bit, dim 256,
     L2-normalized float64 — deterministic across runs and platforms, no network
     (model id `soverain-char-ngram`, version `1`). Content-addressed cache in SQLite
     BLOBs keyed `(adapter-version, atom)` and `(adapter-version, seq-content-hash,
     ω-relevant-declaration-hash, channel)` with per-sequence-exact invalidation;
     **pure-TS brute-force cosine — sqlite-vec declined again** (ADR-0003 §2
     zero-native-dependency law; structure stays ANN-swappable). `renown similar`
     fuses bag+prose channels via RRF (k₀ = 60), stamps the adapter identity on every
     result, accepts an algebra-envelope prefilter as an **outer pipeline stage**, and
     ships the near-atom report; similarity never enters algebra semantics (I15) —
     conformance asserts the separation from both sides.
   - **Error classes**: RA (algebra), RI (identity), RC (calibrate), RE (embed) — one
     class per package, m1 §0 style; uniform failure envelopes; exit-code law
     0/1/2 with `1` = findings (lints, rejections, floor warnings, near-atom pairs).
   - **Parquet stays deferred** (ADR-0007's decline stands; the dataset schema remains
     additively extensible).
5. **Parallel-stream ownership** (r2 §0.5): four streams, file-disjoint by directory;
   each package's `src/index.ts` is written only by its stream's last package task
   (algebra cli, identity expand, calibrate reports, embed similar), `[ADR-0008]`;
   **no `fixtures-r2.ts` exists** — suites use suite-local fixture URLs (four parallel
   streams cannot share an index file, architecture.md §4 addendum 6);
   `checkpoints/r2-demo.sh` + `conformance/node-smoke-r2.mjs` belong to the identity
   scenarios fan-in task, the wave's only multi-file task.
6. **Frozen-golden posture**: intended changes to existing frozen goldens this wave —
   **none**; the full R1-close suite stays green under every task (all behavior is
   additive: new packages, new verbs, new files). New frozen artifacts under this ADR:
   the drift vocabulary and identity scenario/receipt/judge fixtures, the algebra
   oracle vectors (`oracle-expected.json`, computed-then-frozen), the calibration
   synthetic corpus with hand-computed planted metrics, the embed determinism vectors
   (`char-ngram-vectors.json`) and near-atom corpus, and the r2 §6.1 fixture inputs —
   authored by tdd-developer pre-dispatch or frozen by their executing tasks,
   `[ADR-0008]`.

## Consequences

- R2 TaskRequests cite their r2 contract sections in `subagent_context`; executors
  implement verbatim; every guarded commit (`*/src/index.ts`,
  `conformance/fixtures/**`) carries `[ADR-0008]`.
- The envelope set of r2 §7.8 freezes at R2 close (the C2 discipline extended); R3
  (LSP/MCP: receipts, definitions, serve-before-accept) and R4 (demo, docs, audit
  numbers) consume only these envelopes. `renown-receipt/1` binds R3's writers now;
  changing it is a new ADR.
- C4 goes to the user at wave close with three artifacts: the judge prompt template,
  the drift vocabulary, and the reference-adapter pin. Defaults stand unless the
  review changes them (any change = new ADR + conformance update).
- The R2 gate: all merges + `checkpoints/r2-demo.sh` green from a clean checkout →
  root tsconfig gains the four references + build-health list extension →
  `bunx tsc -b --force` → Fable merge-gate review (per-stream smell list; the
  §1.5/§4.3 similarity-separation law and the §2.4.5 append-only judge law are
  explicit checklist items) → wave close bookkeeping.
- The identity audit's honest residuals are contractual: no receipts ⇒ null rate with
  the pinned note (the strong-identity claim cannot be asserted from R2 output alone);
  the informed/raw classification reaches full strength only when R3's writers exist.
