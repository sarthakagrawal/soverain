# Renown Full Implementation Plan (Core + Four Extensions, Strong Identity)

**Status:** Plan v1.0. Builds on `renown-spec-0.9.md` and
`renown-extensions-proposal.md`. Supersedes the weak "assertion-layer
identity" of the extensions proposal §1 with the **versioned identity**
model justified in §1 below, which is enabled by the standing assumption
this plan adopts: definitions are served at write time to every writer —
humans through a VS Code extension/LSP, LLMs through an MCP definition
service.

---

## 1. Can the stronger identity claim be maintained? Yes — conditionally, and the condition is buildable

### 1.1 What write-time definition service changes

Vocabulary drift is normally a continuous ambient process: meaning lives in
writers' heads and diverges silently with every use. When every use is
mediated by a toolchain that serves the active definition at the moment of
writing, drift stops being ambient and becomes **localized to definition
edits** — discrete, logged, diffable events. Uses between two edits are
uses of one displayed text.

That licenses this claim, which is stronger than assertion-layer identity
but weaker than metaphysical identity — and is exactly the identity a
programming language gives an identifier:

> **Versioned identity (definitional identity by construction).** Two
> occurrences of handle `H` bound to the same definition version, each
> written under definition service, are identical by construction — in the
> same sense that two uses of one enum constant are identical: both resolve
> to the same authoritative definition text. Identity questions survive
> only *across* definition-version boundaries, where they are answered once
> per edit, not once per occurrence pair.

The judgment layer does not disappear; its workload collapses from
O(occurrence pairs) to O(definition edits). Each non-trivial edit gets one
LLM-assessable drift judgment, made from the card diff alone.

### 1.2 The four mechanisms that carry the claim

1. **Single source of definition.** Every handle has exactly one entity
   card (`entities/<handle>.rn`, itself a renown document). A corpus
   lockfile pins each handle's active definition version.
2. **Write-time serving with receipts.** The LSP serves the definition on
   completion and hover; completion acceptance is recorded. The MCP server
   enforces *serve-before-accept*: an agent's first use of a handle in a
   session is accepted only after the definition has been served into its
   context, and the service logs a receipt. Every occurrence is thereby
   classifiable as **informed** (receipt exists) or **raw** (written
   outside the toolchain — quarantined by lint, not silently trusted).
3. **Write-time binding.** `binding(occurrence) = the definition version
   active when the occurrence was introduced`, resolved mechanically from
   git history (introduction commit × card version history) and cached in
   the generated registry. An explicit pin meta-tag `(def-v3)` may
   override. No syntax cost in the common case; prose stays clean.
4. **Edit-kind discipline (semver for meaning).** A card edit fails lint
   unless classified:
   - `clarify` — wording only; identity class preserved; versions merge
     into one identity class.
   - `narrow` / `widen` — new identity class; a drift annotation
     (`drift-kind` atom + `drift-likelihood[p]` + `judge(...)`) is
     required on the superseded version.
   - `split` / `merge` — the old handle is frozen (new uses lint); new
     handles are coined; the card records `split-into`/`merged-into`.

   The strict equality relation the system maintains is
   `(handle, identity-class, informed)`. Everything across class
   boundaries remains graded, provenance-carrying, and never pooled —
   unchanged from the extensions proposal, but now needed only at edit
   boundaries.

### 1.3 Honest residuals

- **Display is not comprehension.** A writer can accept a completion
  without reading. Receipts bound the claim ("the definition was served"),
  not cognition. This is the same residual every typed language accepts.
- **World drift.** Reality can diverge from a still-unedited definition.
  The claim is about *definitional* identity, not truth — consistent with
  §5.3's doctrine that annotations are stored evidence. When the divergence
  is noticed and the card edited, the correction enters the edit
  discipline like any other.
- **Raw uses.** Files edited outside the toolchain produce receipt-less
  occurrences. They are first-class lint targets (`renown entities audit`)
  and may receive per-occurrence `binds(def-vN)[p]` judgments — the only
  place per-occurrence judgment work survives.
- **Identity strength is measurable, not assumed.** The audit reports
  informed-use rate, unclassified-edit count, frozen-handle violations,
  and raw-use backlog per corpus. The strong claim holds exactly as far as
  those numbers say it does.

**Verdict:** the strong claim is maintainable as *conditional strict
identity* — strict within `(handle, identity-class, informed use)`, graded
only across class boundaries. The condition is a toolchain property, so the
VS Code extension and MCP server move from "nice ecosystem item" to the
critical path of this plan.

---

## 2. Scope and locked stack decisions

**Language/runtime:** TypeScript on Bun (matches repo tooling). SQLite for
indexes, export, caches (sqlite-vec for vectors). Git required for binding
resolution (degrades to explicit pins without it).

**Repo layout:**

```text
renown-impl/
  packages/
    core/          # decimal, lexer, parser, AST, compiler (strip/render)
    profiles/      # markdown, plaintext, ts-js, python (+ H11 artifacts)
    registry/      # loader, conjunctive merge, declaration kinds, lockfile
    index/         # occurrence IDs, exact hash, interval trees, postings
    query/         # selectors, written/scope/inspection, algebra
    export/        # renown-dataset/1 (sqlite + JSONL)
    identity/      # cards, versions, binding resolver, edit-kind lint, judge
    calibrate/     # calibrate, pool, reports
    embed/         # adapter manifest, cache, channels, similar
    cli/           # `renown` command
    lsp/           # language server (stdio)
  editors/vscode/  # extension (client for lsp + receipts UI)
  mcp/             # MCP server: check/compile/query/entities/definition/judge
  conformance/     # minimal pairs, goldens, fuzz corpus, SQL-oracle tests
```

**Design decisions locked now** (each becomes a short decisions-record
entry in WP0.1; changing one later is a versioned event):

1. **Registry format:** `renown.toml` (authored declarations) +
   `.renown/lock.json` (generated: active card versions, registry epoch).
   Entity/proposition cards are `.rn` files under `entities/`. Rationale:
   TOML is human-editable and deterministic; cards get the full renown
   treatment because they *are* corpus content.
2. **Canonical decimal:** normalized exact-decimal strings (sign, integer,
   fraction; no exponent) as identity for hashing; a small fixed-point
   comparison module; IEEE-754 never used for identity, only for
   display/export where lossless.
3. **Occurrence IDs:** content-derived stable IDs —
   `hash(doc-path, seq-path-in-forest, name, modifier-canonical, ordinal-among-identical-siblings)` —
   with a persisted rename map maintained by the daemon across edits.
4. **Whitespace-scar algorithm:** specified as an explicit function
   (token removal collapses to a single space, then boundary trimming
   against line starts/ends; annotation-only lines follow §7.2), shipped
   with goldens before the compiler is written.
5. **Token-boundary character classes:** full enumeration of continuing vs
   terminating characters after a tag token, ASCII-complete, all other
   Unicode terminating; shipped as a table + fixtures.
6. **Diagnostics:** complete RN001–RN0xx / RN1xx / RNL0x catalog, JSON
   envelope `{code, message, file, line, col, endLine, endCol, hint}`.
7. **Aggregation v1:** `pool: none` and declared `max`, `sum` only.
8. **Dimension declarations bind meta-tag occurrences of a declared name**
   (resolving §6.6's "may"): declarations are per-name everywhere.

---

## 3. Phases and work packages

Acceptance criteria are stated per WP; "goldens" always means committed
fixture files with expected partition/AST/output/diagnostics, run in CI.

### Phase 0 — Core language and substrate

- **WP0.1 Decisions record** (items 1–8 above) written as
  `renown-impl/DECISIONS.md`. *Accept:* every Part-1 hard blocker from the
  readiness review has a written resolution. — *2–3 h*
- **WP0.2 Core lexer/parser.** Modal tokenizer (tree/modifier modes), one
  pushdown, escapes, strict commitment (I3), full grammar of §3.2 with the
  locked boundary classes; AST with source spans. *Accept:* all §13.2
  minimal pairs parse/fail as specified; grammar-based fuzzing (10⁵ cases)
  produces no crashes and no accept/reject divergence from a reference
  oracle written from the EBNF. — *6–8 h*
- **WP0.3 Compiler + Markdown/plaintext profiles.** Strip/render per §7,
  H1–H9, H5 exempt scan (exact algorithm from WP0.1), scar repair.
  *Accept:* G10 property test — clean prose round-trips byte-identically
  on a corpus of real Markdown files; annotated goldens compile to
  expected output; G12 line-count preservation. — *4–6 h*
- **WP0.4 TS/JS + Python profiles.** Conservative scanners
  (regex-ambiguity → opaque-or-error; Python docstrings via AST-equivalent
  statement classification), H11 artifacts: divergence sets + golden
  region tests over real-world files. *Accept:* zero opaque-to-prose
  divergences on the test corpus; published false-negative lists. — *6–9 h*
- **WP0.5 Registry.** TOML loader, conjunctive merge with hard failure on
  incompatible scales (§4.6), declaration gating (I11/G8, G14), scale-type
  operation licensing table. *Accept:* G8 monotonicity property test
  (add/remove declarations vs corpus acceptance). — *3–4 h*
- **WP0.6 Indexes + queries.** Occurrence IDs; exact hash on
  `(name, canonical-modifier)`; per-(name, dimension) interval trees +
  set postings; written/scope/inspection with exact/overlap/dimension
  selectors; provenance in every result; coverage reporting for dimension
  queries. *Accept:* §6.7 worked example reproduced exactly; G1
  maximal-disjoint property test; G3 Möbius-inversion round-trip test. —
  *5–7 h*
- **WP0.7 CLI.** `renown check|compile|query|ast|adopt` with JSON
  diagnostics and result envelopes (the envelopes are the API — versioned).
  — *2–3 h*
- **WP0.8 Export.** `renown export` → `renown-dataset/1` in sqlite + JSONL
  (documents, sequences, occurrences, full_pairs). *Accept:* full_pairs
  equals the query engine's `full(v)` on goldens. — *2–3 h*
- **WP0.9 Conformance + hardening.** Full §13.2 corpus, misconception
  fixtures (§13.3), fuzzing in CI, property suites for G1/G2/G3/G6/G8/G10/
  G12/G13/G14. — *4–6 h*

*Phase 0 serial: 34–49 h. WP0.3/0.4 and WP0.9 fixtures parallelize →
~24–34 h on the critical path.*

### Phase 1 — Compositional query algebra

- **WP1.1** JSON AST schema (the stable API) + infix front end
  (`scope(p) & q \ written(r)`, occurrence predicates with `& | !`,
  sequence sets with `& | \`, `all()`, `meta(p)`/`carrier(...)` path
  joins).
- **WP1.2** Planner: monotone-fragment classification (streams, G7) vs
  terminal evaluation; classification reported in the result envelope.
- **WP1.3** Evaluator over posting lists; maximal-frontier normalization
  as the final step.
- **WP1.4** SQL translation over `renown-dataset/1` as the conformance
  oracle: every algebra test runs on both engines and diffs.
  *Accept:* oracle agreement on the full test matrix incl. randomized
  algebra expressions over fuzzed corpora. — *Phase total: 8–12 h*

### Phase 2 — Identity layer (strong / versioned)

- **WP2.1** Registry kinds `entity`/`proposition`; card scaffolding;
  lockfile with active versions and registry epoch.
- **WP2.2** Definition versioning + **edit-kind lint**: card diffs must
  carry `clarify|narrow|widen|split|merge`; non-clarify requires drift
  annotations; `split`/`merge` freezes the handle (new uses → lint).
- **WP2.3** **Binding resolver**: introduction-commit × card-history →
  `binding(occ)`, cached in the generated registry; explicit `(def-vN)`
  pin support; no-git fallback (pins or `unbound` state).
- **WP2.4** `renown entities` (list, report, scaffold, refresh) and
  `renown entities audit` (informed-use rate, raw-use backlog,
  unclassified edits, frozen-handle violations).
- **WP2.5** `renown judge`: LLM-backed, card-diff in → drift/`binds`/
  `same-as` annotations out, output validated against the declared
  vocabulary before acceptance; per-edit invocation, per-occurrence only
  for raw uses.
- **WP2.6** Query integration: `--expand-same-as <p>` and
  `--identity-class` filters; expansions itemized in the envelope.
  *Accept:* end-to-end scenario tests — clarify edit (classes merge),
  narrow edit (classes separate, drift required), split (freeze
  enforced), raw-use quarantine. — *Phase total: 9–13 h*

### Phase 3 — Write-time surface (critical path for the identity claim)

- **WP3.1** LSP server: registry completion, hover = active definition
  excerpt + version + drift flags, diagnostics from `check`, inlay hints
  for declared dimensions, go-to-card, **receipt recording** on
  completion-accept.
- **WP3.2** VS Code extension: LSP client, card preview panel, audit
  status bar (informed-use rate), quick-fix for near-atom lint.
- **WP3.3** MCP server: tools `check`, `compile`, `query`, `ast`,
  `entities`, `definition`, `judge`; **serve-before-accept** — first use
  of a handle in a session is rejected with the definition attached until
  served; receipts logged to `.renown/receipts/`.
  *Accept:* human smoke test of the extension (checkpoint C3); an agent
  session transcript demonstrating serve-before-accept and receipt
  audit. — *Phase total: 13–19 h (LSP 6–9, extension 4–6, MCP 3–4)*

### Phase 4 — Calibration and dataset tooling

- **WP4.1** `renown calibrate`: proposition-atom join
  (confidence-dimension × outcome-dimension), reliability data, Brier,
  log loss, ECE, per-bin n with small-n warnings, `--group-by` any
  meta-tag (provenance doctrine lint included).
- **WP4.2** `renown pool`: declared reductions only; pooled view always
  alongside the multiset (I12/G15); independence policy named in output.
- **WP4.3** Canned reports: review-queue (low-confidence ×
  high-salience), unresolved propositions, drift-segmented calibration
  (identity classes from Phase 2 segment histories automatically).
  *Accept:* synthetic corpus with known calibration recovers planted
  Brier/ECE; pooling refuses undeclared dimensions. — *Phase total: 5–7 h*

### Phase 5 — Embedding adapter + hybrid retrieval

- **WP5.1** Adapter manifest (model pin, ω per dimension, interval/set/
  meta-tree policy, fusion) + validation.
- **WP5.2** Content-addressed cache (atom and sequence vectors) with
  declaration-hash invalidation; sqlite-vec store.
- **WP5.3** `renown similar` (bag-channel + prose-channel, RRF, optional
  algebra prefilter as an outer pipeline stage), near-atom report,
  query-by-example. Adapter id stamped on every result; hard CLI
  separation from `query`.
  *Accept:* determinism per pinned adapter version; cache invalidation
  tests; near-atom report flags planted `buyers_regret`/`buyers-remorse`
  pair. — *Phase total: 6–8 h*

### Phase 6 — Integration, demo corpus, docs

End-to-end demo corpus exercising all four extensions together (entities
with a split, propositions with outcomes, calibration report, hybrid
search, algebra queries); user guide; API/envelope reference; misconception
doc (§13.3) verified against the shipped behavior; final fuzz + property
sweep. — *6–10 h*

---

## 4. Dependency graph and parallelization

```text
P0 ──┬── P1 (algebra)        ──┐
     ├── P4 (calibration)*    ├── P6
     ├── P5 (embeddings)      │
     └── P2 (identity) ── P3 ─┘
* P4's drift segmentation lands after P2, but P4 core needs only P0.
```

After Phase 0, four streams run in parallel. The critical path is
P0 → P2 → P3 → P6.

## 5. Time estimate (Fable building it)

Focused agent-hours; "wall clock" assumes parallel dispatch through the
repo's orchestrator for the independent streams.

| Phase | Serial hours | On critical path |
|---|---|---|
| P0 core substrate | 34–49 | 24–34 (internal parallelism) |
| P1 algebra | 8–12 | — (parallel) |
| P2 identity | 9–13 | 9–13 |
| P3 LSP/VS Code/MCP | 13–19 | 13–19 |
| P4 calibration | 5–7 | — (parallel) |
| P5 embeddings | 6–8 | — (parallel) |
| P6 integration | 6–10 | 6–10 |
| **Total** | **81–118 h** | **52–76 h wall clock** |

- **Continuous autonomous operation:** ≈ **5–8 days** wall clock with
  parallel dispatch; ≈ 10–15 days if fully serialized.
- **Uncertainty:** ±50–100% concentrated in three places: host-profile
  conservatism against real-world files (WP0.4), VS Code extension
  debugging (WP3.2 — needs a human actually driving the editor), and
  grammar edge cases surfaced by fuzzing (WP0.2/0.9). Everything else is
  well-specified enough to track the estimate.
- Standing model policy note: this estimate prices Fable as the builder
  throughout. Under the repo's usual policy (Opus executes dispatched
  tasks, Fable designs/reviews), expect the same wall clock within the
  stated uncertainty, with Fable hours concentrated in WP0.1, reviews,
  and P2/P3 design.

## 6. Human checkpoints

- **C1 (before WP0.2):** sign off DECISIONS.md — these choices become de
  facto spec.
- **C2 (end P0):** review conformance corpus + diagnostics catalog;
  approve result-envelope schemas (they are the frozen API).
- **C3 (mid P3):** drive the VS Code extension by hand; approve hover/
  completion/receipt UX.
- **C4 (P2/P5):** approve the judge prompt + drift vocabulary, and the
  embedding model pin.
- **C5 (end P6):** review demo corpus and the identity audit numbers; only
  then publish the strong-identity claim for the corpus.

## 7. Top risks

1. **Host-profile false positives** (prose where program text is) — the
   one true safety bug class. Mitigation: conservative-by-construction
   scanners, divergence sets in CI, real-world corpus tests before any
   profile enters the dispatch table (H11).
2. **Envelope/API churn** — result schemas frozen at C2; everything
   downstream (algebra oracle, LSP, MCP, export) consumes only envelopes.
3. **Receipt gaps eroding the identity claim** — the audit makes gaps
   visible and the claim explicitly scales with the informed-use rate;
   never assert corpus-level strong identity without the audit numbers.
4. **Judgment-tool overreach** — output constrained to the declared
   vocabulary and validated before acceptance; judgments are annotations,
   never edits.
5. **Scope creep in the algebra** — v1 fenced to path-shaped joins and the
   two-layer semantics; anything more waits for demand.
