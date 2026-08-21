# Renown Capability Extensions: Four Designs and Their Compositions

**Status:** Proposal draft v0.1 — *not part of the spec.* Companion to
`renown-spec-0.9.md`; §ref = that document. Proposes implementations for four
extensions: (1) cross-document entity identity, (2) a standard embedding
adapter with hybrid retrieval, (3) calibration and evidence tooling, and
(4) a compositional query algebra. Each design is stated independently first,
then the full composition, then the subsets that are cheaper together.

**Design rule applied throughout:** every extension must be expressible as
(a) ordinary renown syntax, (b) registry declarations, or (c) external
tooling over the export interface — never as new core semantics. The
invariants I1–I15 and guarantees G1–G16 do not move.

---

## 1. Cross-document entity identity: assertion-layer identity

### 1.1 The compromise on "identity"

The re-import risk in the earlier review was that entity identity drags
coreference resolution and world modeling into the core. This design avoids
that by weakening the claim on purpose:

> **The only identity the system knows is "these occurrences share a
> handle."** A handle is an ordinary opaque name atom. Whether two uses of a
> handle *still mean the same thing* is never computed by the core; it is a
> judgment, stored as annotations, produced by a separate judgment layer
> (human or LLM), and always graded rather than boolean.

Identity therefore has exactly the semantics of exact-name retrieval, which
v0.9 already provides corpus-wide through the registry. I14 (per-document
inheritance isolation) is untouched: nothing inherits across documents; a
corpus-level entity view is a *query result* (the union of per-document exact
matches on the handle), not a semantic scope.

### 1.2 Mechanics

**Entity handles are declared atoms.** A registry declaration kind marks an
atom as a handle:

```text
entity acme-corp   { card: entities/acme-corp.rn }
entity prop_acme-q3-ship { card: entities/prop_acme-q3-ship.rn, kind: proposition }
```

Conventions, not grammar: handles for things may be prefixed `e_`, handles
for claims/propositions `prop_`. The prefix is human legibility only; atom
opacity (I9, G13) is fully preserved — the registry declaration, not the
spelling, makes something a handle.

**Usage is ordinary tagging.** Any document tags a span with the handle:

```renown
{<Acme announced a recall ^e_acme-corp,recall,confidence[0.9]>}
```

No new syntax, no new query kind. "Everything about Acme across the corpus"
is exact search for `e_acme-corp` — O(1) expected per document via the
existing name hash.

**Each handle has an entity card — itself a renown document.** The card is
the one place definitions, drift, and judgments live, laid out so a single
file read gives an LLM everything needed to assess a use:

```renown
# e_acme-corp

Current definition:
{<Acme Corporation, the US industrial holding company headquartered in
Toledo, post-2024 restructuring. ^def-v2(active)>}

History:
{<Acme Corporation, the industrial conglomerate including the EU subsidiary.
^def-v1(superseded_by(def-v2),
        drift(scope-narrowed[0.8](judge(model-x_2026-08),
              basis(eu-subsidiary-divested))))>}

Judgments:
{<Relation to e_acme-corp-eu ^same-as(e_acme-corp-eu)[0.35](
    basis(shared-name-only),judge(model-x_2026-08))>}
{<Successor scope ^split-into(e_acme-corp-us,e_acme-corp-eu)(effective(def-v2))>}
```

Everything above is valid v0.9: `def-v1`, `scope-narrowed`, `same-as` are
name atoms; `[0.8]` and `[0.35]` are scalars on declared probability
dimensions; the structure is ordinary meta-trees.

### 1.3 Drift is annotated, never resolved

A **drift vocabulary** ships as registry declarations, not grammar:

- drift-kind atoms: `scope-narrowed`, `scope-widened`, `referent-split`,
  `referent-merged`, `renamed`, `attribute-changed`;
- `drift-likelihood : probability [0,1]` — how likely the flagged drift is
  real;
- `binds : probability [0,1]` — for a specific occurrence: how likely this
  use binds to a given definition version, written
  `^binds(def-v1)[0.9](judge(...))` by the judgment layer on a *copy* of the
  occurrence reference in the card or a sidecar, never by rewriting the
  source document.

Rules that keep history immutable:

1. **Never rewrite old occurrences.** A split coins new handles
   (`e_acme-corp-us`, `e_acme-corp-eu`); old text keeps `e_acme-corp`. The
   card records `split-into` with an effective version. The judgment layer
   may *suggest* per-occurrence refinements; suggestions are annotations,
   not edits.
2. **Definition versions supersede, never replace.** `superseded_by` chains
   are append-only; `active` marks the current one.
3. **All sameness is graded and provenance-carrying.** `same-as[p]` with
   `basis(...)` and `judge(...)` meta-tags. No default pooling of competing
   judgments (G15 applies verbatim).

### 1.4 The judgment layer

A separate tool (`renown judge`, LLM-backed) whose contract is: read one
entity card plus the occurrence contexts the caller supplies, and emit only
annotations from the drift/judgment vocabulary. It is deliberately outside
the core: the core validates that its output parses and satisfies
declarations; it never trusts or executes the judgments. Query-time identity
expansion is opt-in and explicit:

```text
renown query --expand-same-as 0.8 'e_acme-corp'
# result reports: expanded via 1 same-as judgment ≥ 0.8 (e_acme-corp-us)
```

### 1.5 Implementation sketch

- Registry: add `entity` declaration kind (one new declaration form; fits
  open question §14.1's format work).
- `renown entities`: list handles; report per-handle occurrence counts and
  documents; scaffold/refresh cards; lint (handle without card, use after
  `split-into` effective date, unresolved drift flags above a threshold).
- `renown judge`: card + contexts in, drift/binds/same-as annotations out,
  bounded by the declared vocabulary.
- Query: `--expand-same-as <p>` flag on existing exact search.

**What the core gains: nothing.** That is the point. Re-import risk is
confined to one opt-in expansion flag and one external tool.

Risks that remain: handle proliferation (mitigated by the same near-atom
lint as any vocabulary, and by §2's adapter); judgment quality (explicitly
out of scope — graded, provenance-carrying, and ignorable); card upkeep
(lint makes staleness visible rather than silent).

---

## 2. Standard embedding adapter + hybrid retrieval

### 2.1 Contract, not implementation

An **adapter manifest** (versioned JSON, referenced from the registry) fixes
every choice §8.3 says the caller must state:

```jsonc
{
  "adapter": "renown-embed/1",
  "model": { "id": "some-embedding-model", "version": "2026-05", "dim": 1024 },
  "atom_text": "verbatim",           // the atom string embeds as one phrase;
                                      // never decomposed (G13)
  "weights": {                        // ω per declared dimension, per §8.3
    "default": "presence",            // undeclared/absent modifier → 1
    "judgment-score": "value",        // probability may scale the weight
    "model-year": "presence"          // nominal never weights
  },
  "intervals": "exclude",            // or "midpoint" — declared, never implied
  "sets": "exclude",
  "meta_trees": "ignore",            // matches bag(v); tree kernels are a
                                      // later, separately versioned adapter
  "fusion": "rrf"                    // reciprocal rank fusion across channels
}
```

### 2.2 Three retrieval channels, one fusion

1. **Exact symbol postings** — the core's existing hash/interval indexes.
   Deterministic; always first-class.
2. **Bag-of-tags embedding** — `E#(bag(v))` per sequence: the weighted sum
   of atom embeddings under the manifest's ω. This is exactly §8.2's
   interpretation homomorphism, cached.
3. **Prose-text embedding** — the sequence's compiled text embedded
   directly. Catches meaning the tags don't carry.

`renown similar` fuses 2+3 (default RRF) and may prefilter by channel 1.
The CLI/API boundary is strict: `renown query` returns *matches*;
`renown similar` returns *similarities*, every result stamped with the
adapter id and version. This keeps I15 intact in practice, not just in the
spec text.

### 2.3 Cache and invalidation

Content-addressed, under `.renown/cache/embeddings/`:

- atom vectors keyed by `(adapter-version, atom-string)`;
- sequence vectors keyed by `(adapter-version, sequence-content-hash,
  hash-of-ω-relevant-declarations)`.

Registry edits that change ω-relevant declarations invalidate exactly the
affected sequences; a model bump invalidates everything under that adapter
version while old caches remain valid for reproducing old results.

### 2.4 Implementation sketch

- Reference implementation in TypeScript/Bun; embedding calls behind a
  provider-neutral interface; storage in sqlite (sqlite-vec) — brute force
  is fine below ~10⁵ sequences, HNSW above.
- Ships with two products beyond search: **near-atom report** (atoms within
  cosine ε — the anti-fragmentation lint: `buyers_regret` vs
  `buyers-remorse`) and **query-by-example** (embed a prose snippet, return
  nearest sequences).

Risks: users conflating similarity with matching (mitigated by the hard
CLI/API split and mandatory adapter stamps); operational cost of refresh
(mitigated by content-addressed caching); provider drift (pinned model
versions in the manifest; results are reproducible per version, and only per
version).

---

## 3. Calibration and evidence tooling: the corpus-as-dataset payoff

### 3.1 Export is the foundation

`renown export` materializes a parsed corpus into a versioned relational
schema (`renown-dataset/1`), emitted as sqlite, parquet, and JSONL:

```text
documents  (doc_id, path, profile, content_hash)
sequences  (seq_id, doc_id, byte_lo, byte_hi, parent_seq, text_hash)
occurrences(occ_id, doc_id, seq_id | carrier_occ, name, depth,
            modifier_kind, lo, hi, lo_open, hi_open, set_json,
            dimension, scale, source_lo, source_hi)
full_pairs (seq_id, name, modifier..., provenance_occ)   -- full(v), G2/G3
```

Everything downstream — pandas, DuckDB, SQL, spreadsheets — becomes a renown
consumer for free. This one command is most of the "labeled dataset"
thesis; calibration and pooling are views over it.

### 3.2 The ground-truth channel: proposition atoms

Outcomes need a join key. The design reuses §1's handles: a **proposition
atom** (`prop_*`, registry kind `proposition`) names a claim; predictions
and resolutions both tag it, in any documents:

```renown
{<Acme will ship by Q3 ^prop_acme-q3-ship,confidence[0.8](judge(model-x))>}
...
{<Acme shipped 2026-09-14 ^prop_acme-q3-ship,outcome0(basis(press-release))>}
```

with `outcome : nominal-numeric {0,1}` declared. The join is `GROUP BY
proposition atom`, matching `confidence`-dimension occurrences with
`outcome`-dimension occurrences. No occurrence-ID syntax, no cross-document
core semantics — just shared atoms and export-table joins. If §1 is not
adopted, proposition atoms degrade gracefully to a bare naming convention.

### 3.3 Reports

- `renown calibrate --dimension confidence --outcome outcome
  [--group-by judge]` → reliability-diagram data, Brier score, log loss,
  ECE, counts per bin; grouped by any meta-tag (annotator, model version)
  when the corpus follows a provenance meta-tag convention.
- `renown pool --dimension evidence --policy <declared>` → executes only
  registry-declared reductions (§5.5): per proposition atom, sums
  log-likelihood-ratio contributions under the named independence policy,
  and emits the pooled value **alongside** the full multiset with
  provenance, never replacing it (I12, G15).
- `renown report review-queue` → the canned dangerous-quadrant query:
  high-salience, low-confidence occurrences, sorted.

### 3.4 What it refuses to do

No pooling without a declaration; no calibration claim without n reported
per bin; no cross-proposition aggregation ever; drift-flagged propositions
(§1.3) segmented, not silently merged. The tool's statistics are honest
because the spec's §5.3 refusals are enforced at the report layer too.

Risks: over-trust of small-n calibration (report n everywhere, warn below a
floor); provenance grouping depends on a meta-tag doctrine the corpus must
actually follow (lint for it); the resolution workflow needs discipline
(the review-queue report doubles as the "unresolved propositions" list).

---

## 4. Compositional query algebra

### 4.1 Two layers, honest negation

**Layer 1 — occurrence predicates.** Boolean algebra over selectors,
evaluated per occurrence: exact, overlap, dimension, name-pattern-free.
Closed under `& | !` without open-world trouble, because `!p` means "this
*present* occurrence fails p," quantifying only over annotations that exist.

**Layer 2 — sequence-set algebra.** `written(p)` and `scope(p)` lift
predicates to sequence sets (§6.1–6.2 semantics unchanged); sets compose
with `& | \` (intersection, union, difference). There is **no bare
sequence-level negation**: absence queries are written as difference
against an explicit, finite universe —

```text
all() \ scope(deadpan)
```

— which denotes exactly "parsed sequences with no deadpan in scope," an
honest closed-world statement about *annotations in this corpus*, never a
claim about the world.

**Inspection joins** stay path-shaped in v1: `meta(p)` (occurrences whose
meta-tree contains a p-match) and `carrier(...)` (hop from a meta occurrence
to its carrier's sequence). General relational joins are deferred.

### 4.2 Concrete syntax and semantics

Canonical form is a JSON AST (the API); a small infix front end serves
humans:

```text
scope(deadpan & dim(confidence)~[0,0.2]) \ written(posh)
```

Denotational semantics: every expression denotes a set of occurrences
(layer 1) or sequences (layer 2) over one fixed parsed corpus; composition
is set composition. Two subtleties, stated rather than hidden:

1. **Maximality is a final normalization, not part of composition.**
   `scope(p)` alone is upward-closed and G1 gives its maximal-disjoint
   frontier. Compound expressions (especially with `\`) need not be
   upward-closed; the engine returns the maximal elements of whatever set
   the expression denotes — laminarity (I4) still guarantees those are
   disjoint — plus full contributing-occurrence provenance.
2. **Streaming is a property of the fragment.** The monotone fragment (no
   `\`, no `all()`) streams per G7, emitting at sequence close. Any
   expression containing difference evaluates at end-of-document, and the
   planner *says so* in the result envelope. G7 is preserved by
   classification, not weakened by exception.

### 4.3 Evaluation

Compile to posting-list operations over the existing indexes: exact hash
postings, per-(name, dimension) interval trees, dimension-declaration
unions. Sequence sets are sorted seq-id runs; `& | \` are linear merges.
Layer-1 predicates push down into index probes; layer-2 combines postings.
No new index structures are required for v1 — the algebra is a composition
layer over §9's machinery, and (via §3's export) every expression also has a
mechanical SQL translation, which doubles as the conformance oracle for the
native engine.

Risks: it is a second language — mitigated by shipping the JSON AST as the
only stable API and treating infix as sugar; scope creep toward full
relational algebra — mitigated by the path-shaped-joins v1 rule; user
confusion about absence semantics — mitigated by the explicit `all() \ …`
spelling and by refusing bare `!` at sequence level.

---

## 5. All four together

The composed system is: **an annotated corpus that is simultaneously a
deterministic database (4), a labeled dataset with calibration (3), a
drift-aware entity/claim store (1), and a semantically searchable index
(2)** — with the core spec unchanged.

Three shared substrates make the composition coherent, and all three are
Part-1 implementation blockers anyway, so building them here is not extra:

1. **Stable occurrence IDs + the export schema (§3.1).** The algebra's
   result envelopes, calibration joins, judgment-layer references, and
   embedding caches all point at the same `occ_id`/`seq_id` space.
2. **Registry declaration kinds.** `dimension`, `tag`, `entity`,
   `proposition`, `adapter`, `pool-policy` are one mechanism — the §14.1
   registry format decision, made once.
3. **Handles as join keys.** Entity and proposition atoms are how
   calibration finds outcomes, how judgments name their subjects, and how
   identity expansion feeds queries — all through exact atom identity, the
   cheapest operation the core has.

Composition rules that keep the layers from contaminating each other:

- Determinism boundary: (1)-core, (3), (4) are deterministic; (2) and the
  judgment layer of (1) are not, and their outputs are always stamped
  (adapter id / judge provenance) and never enter (4)'s algebra as
  predicates. Hybrid retrieval is a *pipeline* — algebra filter, then
  similarity rerank — not a fused semantics.
- Everything graded is probability-typed under §5.2 and never pooled by
  default; `same-as`, `binds`, `drift-likelihood`, and calibration inputs
  all reuse the one scale-type machinery.

The full build is roughly: export+IDs → registry kinds → algebra → handles
+ cards → calibration reports → adapter → judgment tool → identity-aware
query expansion.

## 6. Subsets that are easier together

Ranked by synergy per unit of added risk:

**(4)+(3): algebra + export/calibration — the natural first pair.** Both
deterministic; the algebra compiles to SQL over the export schema, so each
implementation checks the other; calibration reports are canned algebra
queries plus one join. This pair alone delivers "corpus as a queryable
dataset" and forces the occurrence-ID and result-schema decisions that
Part 1 flagged as blockers. Lowest combined risk of any pair.

**(1)+(3): handles + calibration.** Proposition atoms *are* entity handles;
the ground-truth join needs exactly the handle mechanism; drift annotations
tell calibration where to segment a proposition's history instead of
pooling across a meaning change. Adopting (3) without (1) means inventing a
worse ad-hoc version of handles anyway — so if (3) is built, (1)'s registry
kind should be built with it, even if cards and the judgment tool come
later.

**(2)+(4): embeddings + algebra — cheap at the API level only.** Hybrid
retrieval as filter-then-rerank is a few dozen lines once both exist.
The trap to avoid: putting similarity *inside* the algebra as a predicate
would poison its compositional, deterministic semantics; keep it an outer
pipeline stage.

**(1)+(2): handles + embeddings — useful, adopt last.** Embedding
definition versions gives a drift *signal* (cosine distance between
`def-v1` and `def-v2` prose) and generates `same-as` candidates for the
judgment layer. Genuinely valuable, but it wires the nondeterministic layer
into the identity workflow — acceptable only as suggest-only input to
judgments, never as auto-asserted relations.

**The deterministic core bundle (1)+(3)+(4)** is the recommended target if
only one composite is funded: everything in it is reproducible, testable
against golden fixtures, and free of model dependencies. **(2) is a pure
overlay** — it reads the same export and registry, adds no semantics, and
can be adopted or dropped at any time without migration.
