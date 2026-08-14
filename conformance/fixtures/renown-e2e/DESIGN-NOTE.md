# Wave-R4 e2e fixture corpus — design note

> Authored at pre-dispatch by tdd-developer, PASS 1 (fixture inputs only).
> Governing contract: `specs/contracts/r4-interfaces.md` §0, §1.1–§1.6, §5.1.
> Upstream: r2 §2.1/§2.2/§2.4/§2.5/§2.7/§2.8/§3.1/§3.2/§4.1/§4.3, m2 §2.2–§2.5,
> r1 §1.1. Guarded path — these bytes commit `[ADR-0011]`.
>
> **Write-once law.** The judge fixtures (§5 below) are keyed against the FINAL
> corpus bytes. Any later edit to any card re-keys them, and regeneration after
> the freeze is a new ADR (r2 §6.1). Treat every file under `corpus/` as frozen
> the moment it is committed.
>
> **No shell was available to the author.** Every value below that must be
> *derived by running something* is listed in §6 and is flagged, never guessed.

---

## 0. Inventory

| Path | Role |
|---|---|
| `corpus/stage-1/renown-registry.json` | the §1.1 registry (88 lines) |
| `corpus/stage-1/.renown/adapters/char-ngram.json` | r2 §4.1 manifest (11 lines) |
| `corpus/stage-1/entities/e_harbor-office.rn` | clarify chain + both `same-as` edges + the `binds` judgment |
| `corpus/stage-1/entities/e_quay-crane.rn` | pre-edit card (one active version) |
| `corpus/stage-1/entities/e_dockyard-trust.rn` | the split card — **frozen in stage-1** (see §7 defect D1) |
| `corpus/stage-1/entities/e_slipway-works.rn`, `e_ropewalk-yard.rn` | the two declared split successors |
| `corpus/stage-1/entities/e_pilot-boat.rn`, `e_tug-fleet.rn` | the `same-as` targets (include / control) |
| `corpus/stage-1/entities/prop_hull-refit-ships.rn`, `prop_dredging-completes.rn`, `prop_berth-lease-renews.rn` | the three declared propositions, all carded |
| `corpus/stage-1/docs/harbor-notes.md` | binds target · the exonerated frozen-handle use · the pinned use |
| `corpus/stage-1/docs/intake-log.md` | the MCP `check` target (exactly two resolvable handles) |
| `corpus/stage-1/docs/forecasts.md` | the calibrate predictions + the `judge(...)` doctrine |
| `corpus/stage-1/docs/outcomes.md` | the two resolved binary outcomes |
| `corpus/stage-1/docs/corroboration.md` | the pooling multiset + the planted near-atom (underscore spelling) |
| `corpus/stage-1/src/ship-estimate.ts` | the annotated code host |
| `corpus/stage-2/entities/e_quay-crane.rn` | the narrow edit, drift deliberately absent |
| `corpus/stage-2/docs/quarter-close.md` | the ONE quarantined post-freeze use + the LSP drive target |
| `adopt/collisions.md` | outside both overlays — the `open-digraph` vector for step 05 |
| `judge/PENDING-KEY-edit-drift-e_quay-crane.json` | recorded fixture for step 13 (**filename is a placeholder**, §5) |
| `judge/PENDING-KEY-raw-use-binds-e_harbor-office.json` | recorded fixture backing the card's `binds` judgment (§5) |

**stage-2 is a strict overlay**: it restates nothing. Exactly two paths change or
appear at the stage-2 commit — `entities/e_quay-crane.rn` (overwrite) and
`docs/quarter-close.md` (add). Everything else is stage-1 bytes, so every
`git blame` line outside those two files resolves to the stage-1 commit.

**Every corpus byte is ASCII and every line ends `\n`.** Byte offsets therefore
equal character offsets, which is what makes §4's occurrence-id arithmetic
checkable by inspection.

---

## 1. Requirement-to-bytes table (r4 §1.1, row by row)

### 1.1 `registry`

| §1.1 pin | Where | Argument |
|---|---|---|
| one corpus-root `renown-registry.json`, `renown/registry@2` | `corpus/stage-1/renown-registry.json:1-2` | single registry, at the corpus root; stage-2 does not restate it |
| the r2 §2.8 drift vocabulary, **byte-per-§2.8** (as `entities scaffold` would merge it) | dimensions `drift-likelihood` L4-10, `binds-likelihood` L11-17, `same-as-likelihood` L18-24; tags `scope-narrowed` L51, `scope-widened` L52, `referent-split` L53, `referent-merged` L54, `renamed` L55, `attribute-changed` L56, `binds` L57, `same-as` L58 | all three dimensions and all eight tags, in §2.8 order, with §2.8's exact field values. Diff-checkable against the frozen `conformance/fixtures/renown-identity/drift-vocabulary.json` |
| a `confidence` dimension (scale `probability`, encoding `unit`) | L25-31, tag L59 | probability scale is what licenses `calibrate` (r2 §3.1.3, RC002 otherwise) |
| an `outcome` dimension forming the r2 §3.1 join | L32-36, tag L60 (`modifierKinds: ["scalar","set"]`) | mirrors the renown-calibrate synthetic declarations; `nominal-numeric` + `integersOnly` admits `outcome1`/`outcome0` and rejects intervals (RN006 rule b) |
| one `salience`-style dimension for the review-queue step | L37-42, tag L61 | ordinal, `[0,100]`, integers only — matches the synthetic fixture, so `report review-queue --salience-dimension salience` joins |
| one poolable dimension with `pool: "sum"` + a matching `poolPolicies` entry (reduction `sum`, named independence) | dimension `corroboration` L43-48 (`"pool": "sum"`), policy `corroboration-sum` L82-86 (`reduction: "sum"`, `independence: "independent-sources-assumed"`) | r1 §1.3's merge law requires policy reduction == dimension pool; both are `sum`. Named `corroboration`, not `evidence`, for near-atom hygiene (§3.4) |
| one `adapters` entry naming `.renown/adapters/char-ngram.json` | L78-80 | resolves the manifest below |
| manifest byte-per-r2 §4.1 | `corpus/stage-1/.renown/adapters/char-ngram.json:1-11` | every §4.1 key present; `atom_text`/`meta_trees`/`fusion` at their only v1 values; `weights.corroboration: "value"` is licensed because `corroboration` is a declared `ratio` dimension (§4.1's licensing table) |
| ≥ 4 `entities` | L64-72 — **7** | `e_harbor-office`, `e_quay-crane`, `e_dockyard-trust`, `e_slipway-works`, `e_ropewalk-yard`, `e_pilot-boat`, `e_tug-fleet` |
| ≥ 3 `propositions` | L73-77 — **3** | `prop_hull-refit-ships`, `prop_dredging-completes`, `prop_berth-lease-renews` |

Every declared handle (7 + 3) carries a `card` path and a card file, so
`entities scaffold` is not needed — which is exactly why r4 §1.3 leaves it out
of the catalog, and why no `handle-without-card` finding can arise.

### 1.2 `entity cards`

| §1.1 pin | Where | Argument |
|---|---|---|
| one handle with a **clarify chain** (def-v1→def-v2, one class) | `entities/e_harbor-office.rn:5` (`def-v2(active)`) and `:9` (`def-v1(superseded_by(def-v2),edit(clarify))`) | r2 §2.1.4: a class is a maximal run joined by `clarify`, so this card has exactly one class labelled `def-v1` with members `[def-v1, def-v2]` |
| one handle with a **narrow edit** whose drift arrives via `judge-drift`; superseded version `superseded_by`-marked with `edit(narrow)` and **NO drift subtree** | `corpus/stage-2/entities/e_quay-crane.rn:9` | `driftValidityFindings` (r2 §2.2) fires `missing-drift` for a non-clarify, non-active edit with no valid `drift(...)`; step 13 inserts it, step 14 re-indexes, step 22 no longer reports it |
| stage-1 pre-edit form of that card | `corpus/stage-1/entities/e_quay-crane.rn:5` (`def-v1(active)`) | gives the narrow edit a real history: def-v1 was the active version at the stage-1 commit |
| one handle **split** (frozen; `split-into` naming two declared successor handles with cards) | `entities/e_dockyard-trust.rn:9` (`def-v2(edit(split),drift(referent-split[0.9](...)))`) and `:13` (`split-into(e_slipway-works,e_ropewalk-yard,effective(def-v2))`) | frozen ⇔ card carries a `split-into` (r2 §2.1.5); zero `active` markers, as rule 2 requires of a frozen handle. Both successors are declared **and carded** (`entities/e_slipway-works.rn`, `entities/e_ropewalk-yard.rn`). Structure mirrors the passing precedent `renown-identity/entity-corpus/entities/e_river-lab.rn` |
| one `same-as[p]` edge with `p` inside the §1.3 expand threshold | `entities/e_harbor-office.rn:13` — `same-as[0.85](e_pilot-boat,...)` | step 21 runs `--expand-same-as 0.8`; 0.85 ≥ 0.8 |
| a second, lower-`p` **control** edge that is excluded | `entities/e_harbor-office.rn:15` — `same-as[0.35](e_tug-fleet,...)` | 0.35 < 0.8. These are the only two `same-as` edges in the corpus, in either direction, so the expansion set is exactly `{e_harbor-office, e_pilot-boat}` |

### 1.3 `propositions`

| §1.1 pin | Where | Argument |
|---|---|---|
| ≥ 3 declared, with same-sequence confidence occurrences (r2 §3.1.1) | `docs/forecasts.md:6,8,10,12` | each sequence co-writes a proposition handle and a level-0 `confidence` at level 0 — the only join shape §3.1.1 admits |
| two resolved-binary (outcomes 0 and 1 both represented) | `docs/outcomes.md:4` (`prop_hull-refit-ships,outcome1`), `:6` (`prop_dredging-completes,outcome0`) | each proposition has exactly one outcome value, so both resolve; the two values are 1 and 0 |
| one unresolved | `prop_berth-lease-renews` — prediction at `docs/forecasts.md:12`, no outcome anywhere | `propositions.unresolved = 1` |
| enough samples that `calibrate` produces ≥ 2 non-empty bins with ≥ 1 `belowFloor` under the default `--min-bin-n` | predictions 0.8, 0.6, 0.3 → three distinct bins | see §2 step 15. Default `--min-bin-n` is 10 and no bin can reach 10, so *every* bin is `belowFloor` — the ≥1 requirement is satisfied structurally, and 3 ≥ 2 non-empty bins |
| the `judge(...)` meta-tag doctrine on confidence occurrences (the `--group-by` vector) | `judge(tidewatch)` at `:6` and `:12`, `judge(sextant)` at `:8`, **no judge tag** at `:10` | three group keys (`tidewatch`, `sextant`, `(ungrouped)`) and `doctrineLint.missing ≥ 1`. Two distinct judge ids make `--group-by judge` non-degenerate |

### 1.4 `docs`

| §1.1 pin | Where | Argument |
|---|---|---|
| ≥ 8 level-0 occurrences of declared handles (the audit denominator) | **16**, enumerated in §3.1 | comfortably over the floor and chosen so the frozen rate is exactly representable in float64 |
| one **post-freeze unpinned** use of the split handle in stage-2 (exactly one `frozen-handle-use`) | `corpus/stage-2/docs/quarter-close.md:1` — `^e_dockyard-trust` | its blame commit is stage-2; the freeze commit is stage-1; `isAncestor(stage-2, stage-1)` is false → not exempt. See §7 D1 for why the split must freeze in stage-1 |
| the pre-freeze use that history exonerates | `corpus/stage-1/docs/harbor-notes.md:3` — `^e_dockyard-trust` | blame commit is stage-1 == freeze commit; `isAncestor` is ancestor-**or-equal** → exempt |
| one **pinned** `(def-vN)` use (survives) | `corpus/stage-1/docs/harbor-notes.md:5` — `^e_quay-crane(def-v1)` | `def-v1` exists on the card in both stages → no `invalid-pin`; it exercises `basis: "pin"` in `entities report`. It is deliberately **not** a use of the frozen handle: with git available, r2 §2.2's exemption (b) does not apply, so a pinned post-freeze use would be a *second* `frozen-handle-use`. See §7 D2 |
| ≥ 1 raw use with a `binds` judgment on its card clearing one backlog entry | occurrence `docs/harbor-notes.md#b19-34` (`corpus/stage-1/docs/harbor-notes.md:1`); judgment at `entities/e_harbor-office.rn:17` | arithmetic in §4. That occurrence is never informed by the drive, so it stays a raw use and `rawUses.judged` is 1 at both audits |
| one occurrence each of a planted near-pair (separator-variant names, char-ngram distance ≤ 0.4) | `src/ship-estimate.ts:1` — `^warehouse-intake`; `docs/corroboration.md:11` — `^warehouse_intake` | distance argument in §3.4. Planting them across a `.ts` and a `.md` also makes the "one corpus, every extension" point of §1 |
| plus control atoms | `docs/intake-log.md:5` — `^depot-receiving` | the *control pair* is `(depot-receiving, warehouse-intake)`: synonymous in meaning, trigram-disjoint in spelling, so the lint correctly does not report it. This is the honest demonstration that `--near-atoms` is a spelling-fragmentation lint, never a meaning lint (r2 §4 nondeterminism quarantine, I15) |

### 1.5 `code host`, `adopt vector`, `judge fixtures`, `indexability`, `rate bounds`

| §1.1 pin | Where | Argument |
|---|---|---|
| one annotated `.ts.rn` (or `.ts`) under `src/` with ≥ 1 sequence + tag in comments; indexes clean under `--profiles code` | `corpus/stage-1/src/ship-estimate.ts:1` and `:3` (line comments), `:7-10` (block comment) | **`.ts`, not `.ts.rn`, deliberately** — see §7 D3: `profileForPath` claims `.ts.rn` as *markdown* before the code profiles are consulted, so `ast`/`compile` on a `.ts.rn` path would silently use the markdown host and put G12's identity-map claim at risk. A bare `.ts` resolves to `ts-js` under both `profileForPathExtended` (indexing) and the §2.1.3 fall-through (`ast`/`compile`) with no flag |
| `adopt/collisions.md` OUTSIDE the corpus overlays, ≥ 1 `open-digraph` collision in prose | `adopt/collisions.md:9` (`{<` mid-sentence), `:10` (`>}`), `:12` (a bare `{<`), `:14` (a literal `^`) | three collision sites and one escape site; a literal `{<` inside either overlay would break the corpus parse, which is why this file is a sibling of `corpus/`, not a member |
| recorded-provider fixtures (r2 §2.4.1 keying) for the `judge-drift` `edit-drift` run and the card's `binds` judgment | `judge/PENDING-KEY-edit-drift-e_quay-crane.json`, `judge/PENDING-KEY-raw-use-binds-e_harbor-office.json` | contents authored exactly; **filenames are placeholders** — the content-addressed key cannot be computed without running the tool (§5, §6) |
| every corpus doc indexes `ok` | all 17 indexed documents | the quarantined use and the raw uses are *identity-level* findings produced by `entities audit`, not parse failures. No document contains a bare `{<`, an unterminated sequence, an RN006-violating modifier, or a non-ASCII byte |
| `0 < rate < 1` | 3/16 = **0.1875** | full argument in §3.1 |

---

## 2. Step-expectation table (r4 §1.3, all 22 steps)

`<c>` = the staged corpus root, `<tmp>` = a suite-created temp dir. Exit codes
are the contract's; the "expected" column is what *this corpus* should produce
and is the reviewer's checklist. Values marked **(D)** are derived — see §6.

| # | step id | exit | Expected from this corpus, and why |
|---|---|---|---|
| 01 | `index` | 0 | **17 documents parsed, 0 failed**: 10 cards + 6 docs + 1 `.ts`. `renown-registry.json` has no host profile and `.renown/**` is skipped by the dot-segment rule (m2 §2.3.1). `scanned`/`skipped` **(D)** |
| 02 | `query-written` | 0 | `--written '^e_harbor-office'` → **2 matches** (`docs/harbor-notes.md:1`, `docs/quarter-close.md:3`). The card's own `^def-vN` occurrences are not occurrences of the handle name, so the card contributes none |
| 03 | `ast-code` | 0 | `ast src/ship-estimate.ts --json` → `renown-ast/1`, profile `ts-js`, **3 sequences** (two line comments, one block comment). No `--profile` flag is needed or wanted (§7 D3) |
| 04 | `compile-map` | 0 | `compile src/ship-estimate.ts --json` → `renown-compile/1` whose `renown-linemap/1` is the **identity** (G12 live): the ts-js host strips the digraphs inside comments and removes no line |
| 05 | `adopt-scan` | 1 | `renown-adopt/1` over a temp copy of `adopt/collisions.md`: **≥ 2 `open-digraph`** collisions (`:9`, `:12`) plus a `close-digraph` (`:10`); exit 1 because collisions exist. Exact collision count/spans **(D)** |
| 06 | `export` | 0 | `renown-export/1` + a `<tmp>/dataset` directory carrying `manifest.json` (`renown-dataset/1`) and the JSONL tables. This dataset is the **pre-judge** snapshot and is what steps 15/16/17/18 consume — recorded here so nobody "fixes" the ordering (r4 §1.3 note) |
| 07 | `algebra-monotone` | 0 | `renown-algebra-result/1`, `fragment: "monotone"`. Suggested expression: `scope(salience) & written(confidence)` — non-empty, because `docs/forecasts.md:10` and `:12` write `salience` and `confidence` on one sequence. Match count **(D)** |
| 08 | `algebra-terminal` | 0 | `renown-algebra-result/1`, `fragment: "terminal"`. Suggested expression: `all() \ scope(salience)` — the r2-demo shape, and the corpus has many sequences outside any `salience` scope |
| 09 | `entities-list` | 0 | `renown-entities-list/1` with **10 rows**: 7 entities + 3 propositions, every one carded. `e_dockyard-trust` is the only row with `frozen: true` and `active: null`; every other row has one active version |
| 10 | `entities-refresh` | 0 | `renown-entities-refresh/1`; writes `<c>/.renown/lock.json` with **10 handle entries**, `activeVersion: null` for `e_dockyard-trust`. Timestamp-free and idempotent (r2 §2.1) — re-running it changes no byte |
| 11 | `entities-report` | 0 | `renown-entities-report/1`, **`bindingBasis: "git"`** (the staged corpus is a real repo). Bases present: `"history"` (most occurrences), `"pin"` (the `e_quay-crane(def-v1)` use at `docs/harbor-notes.md:5`) |
| 12 | `audit-preflight` | 1 | `renown-entities-audit/1` with `receipts: null`, `informedUseRate: null`, `note: "no receipts recorded (write-time service not yet in use)"`, `rawUses: { count: 16, judged: 1, backlog: 15 }`, `unclassifiedEdits: 0`, **`frozenHandleViolations: 1`**, findings = **one `missing-drift`** (`e_quay-crane`, `def-v1`) + **one `frozen-handle-use`** (`e_dockyard-trust` @ `docs/quarter-close.md:1`). Exit 1 because both are error-grade. `missing-drift ≥ 1` ✓, `frozenHandleViolations = 1` ✓ |
| 13 | `judge-drift` | 0 | `renown-judge/1`, `provider: "recorded"`, `accepted: true`, `written: true`, one annotation. `--write` splices `drift(scope-narrowed[0.8](judge(recorded),basis(tonnage-floor-added)))` into `def-v1`'s meta group in `entities/e_quay-crane.rn` (r2 §2.4.5 insert mode, not append) |
| 14 | `reindex` | 0 | `parsed: 1` — exactly one document changed (the judged card); the hash-based invalidation of m2 §2.3.3 re-parses only it. `removed: 0`, `failed: 0` |
| 15 | `calibrate` | 1 | `renown-calibrate/1`: `dimension: "confidence"`, `outcome: "outcome"`, `encoding: "unit"`, **`propositions: { declared: 3, resolved: 2, unresolved: 1, conflicted: 0, nonBinary: 0 }`**, **`samples: 3`**, `excluded: { nonScalarPredictions: 0, metaTagUses: 0 }`, **3 non-empty bins** (`[0.3,0.4]`, `[0.6,0.7]`, `[0.8,0.9]`, each `n: 1`; the boundary rule sends a value equal to a boundary to the upper bin), **every bin `belowFloor: true`** (`minBinN: 10`), `logLossInfinite: 0` (no 0/1 prediction). `brier` ≈ 0.0967, `logLoss` ≈ 0.3636, `ece` = 0.3 **(D — exact float bytes)**. `groups` has 3 keys (`tidewatch`, `sextant`, `(ungrouped)`); `doctrineLint: { groupBy: "judge", missing: 1, bare: 0, multiChild: 0 }`. Exit 1 from `belowFloor` and the doctrine hit |
| 16 | `report-segments` | 1 | `renown-report/1`, **`segmentation: "identity-class"`**. The step-11 report is written to a file and fed as `--segments`. Every proposition has one version, so every sample lands in class `def-v1` of its own handle: segments `(prop_hull-refit-ships, def-v1)` n=2 and `(prop_dredging-completes, def-v1)` n=1, with no `unbound` samples. Exit 1 from below-floor bins |
| 17 | `pool` | 0 | `renown-pool/1`, `policy: "corroboration-sum"`, `dimension: "corroboration"`, `reduction: "sum"`, **`independence: "independent-sources-assumed"`** (named, per I12/G15). `prop_hull-refit-ships`: `pooled: "3.5"` by exact decimal string addition of `"1.5"` and `"2"`, `values` carrying the **full multiset with provenance** (2 entries, both occurrence ids), `unpoolable` = the `corroboration[1,2]` interval at `docs/corroboration.md:9` — itemized, never midpointed. Whether the two corroboration-free propositions appear as empty rows **(D)** |
| 18 | `review-queue` | 0 | `renown-report/1`, `report: "review-queue"`. Rows = level-0 `confidence` ≤ 0.5: `docs/forecasts.md:10` (0.3, salience 90), `docs/forecasts.md:12` (0.5, salience 20), `src/ship-estimate.ts:3` (0.4, **no salience**). Sorted `(salience desc NULLS LAST, confidence asc, document, source_lo)` → 0.3, then 0.5, then the code-host row last. The code-host row is the point: the R1 code surface reaches the calibration reports |
| 19 | `similar-hybrid` | 0 | `renown-similar/1` with **`filtered` non-null** (the piped `renown-algebra-result/1` restricts the candidate universe) and the adapter stamped `{ name: "char-ngram", model: { id: "soverain-char-ngram", version: "1", dim: 256 } }` (r2 §4.3.5). Scores/ranks **(D)** |
| 20 | `near-atoms` | 1 | `renown-near-atoms/1`, `epsilon: 0.4`, sorted `(distance asc, a asc)`. **Present: `{ a: "warehouse-intake", b: "warehouse_intake" }` at distance ≈ 0.1875.** **Absent: the control pair `{ depot-receiving, warehouse-intake }` at distance ≈ 1.0.** One further pair is expected and is honest: `{ a: "def-v1", b: "def-v2" }` at ≈ 0.3333 — the lint fires on the program's own version atoms, which is the correct behavior for a mechanical spelling lint. Two more sit just outside the default epsilon and may or may not appear: `{ active, effective }` ≈ 0.456 and `{ split, split-into` } ≈ 0.434. **(D — all five distances)** |
| 21 | `expand` | 0 | `renown-identity-query/1`. `base` = the m2 query object for `^e_harbor-office`. **`identity.expansions` has exactly one entry**: `{ from: "e_harbor-office", to: "e_pilot-boat", likelihood: "0.85", judge: "tidewatch", basis: "same-operating-body", card: "entities/e_harbor-office.rn" }`. The `e_tug-fleet` edge at 0.35 is excluded by the 0.8 threshold. `classFilter: null`. Merged matches: 2 (base) + 1 (`e_pilot-boat` @ `docs/intake-log.md:1`) = 3 |
| — | *(drive)* | — | see §3.2 |
| 22 | `audit-informed` | 1 | `renown-entities-audit/1` with **`receipts: { records: 4, malformed: 0, files: 2 }`**, **`informedUseRate: 0.1875`**, `receiptJoins` reporting **`joinGrain: "span"`** for all three informed handles, `rawUses: { count: 13, judged: 1, backlog: 12 }` (**13 < 16** ✓), `unclassifiedEdits: 0`, `frozenHandleViolations: 1`. The binds-judged entry `docs/harbor-notes.md#b19-34` is **absent from the backlog** and counted in `judged`. Exit 1 from the surviving `frozen-handle-use` |

---

## 3. The §1.6 self-check argument

### 3.1 (b) `0 < informedUseRate < 1` — the exact fraction

`renown entities audit` computes `informedUseRate = informedCount / totalCount`
over **level-0 written occurrences of declared handles, excluding occurrences
that live inside the handle's own card**. (r2 §2.5; the implementation walks
`queryWritten` per declared handle and skips `hit.span.path === card.path`.)

**Denominator = 16.** Complete enumeration:

| Document | Occurrence | Handle |
|---|---|---|
| `docs/harbor-notes.md:1` | 1 | `e_harbor-office` |
| `docs/harbor-notes.md:3` | 2 | `e_dockyard-trust` |
| `docs/harbor-notes.md:5` | 3 | `e_quay-crane` |
| `docs/intake-log.md:1` | 4 | `e_pilot-boat` |
| `docs/intake-log.md:3` | 5 | `e_tug-fleet` |
| `docs/forecasts.md:6` | 6 | `prop_hull-refit-ships` |
| `docs/forecasts.md:8` | 7 | `prop_hull-refit-ships` |
| `docs/forecasts.md:10` | 8 | `prop_dredging-completes` |
| `docs/forecasts.md:12` | 9 | `prop_berth-lease-renews` |
| `docs/outcomes.md:4` | 10 | `prop_hull-refit-ships` |
| `docs/outcomes.md:6` | 11 | `prop_dredging-completes` |
| `docs/corroboration.md:5` | 12 | `prop_hull-refit-ships` |
| `docs/corroboration.md:7` | 13 | `prop_hull-refit-ships` |
| `docs/corroboration.md:9` | 14 | `prop_hull-refit-ships` |
| `docs/quarter-close.md:1` | 15 | `e_dockyard-trust` |
| `docs/quarter-close.md:3` | 16 | `e_harbor-office` |

Nothing else contributes: `e_slipway-works`, `e_ropewalk-yard`, `e_pilot-boat`
and `e_tug-fleet` appear inside `entities/e_dockyard-trust.rn` and
`entities/e_harbor-office.rn` only as **meta** children of `split-into(...)` /
`same-as[p](...)`, and `queryWritten` matches level-0 written occurrences only.
`src/ship-estimate.ts` writes no declared handle at all.

**Numerator = 3.** The §1.5 drive produces four strict receipt lines across two
files, and exactly three of them can join:

| # | Channel | Receipt `handle` / `document` / `span` | Informs |
|---|---|---|---|
| 1 | MCP gate (`check` on `docs/intake-log.md`) | `e_pilot-boat` / `docs/intake-log.md` / `firstOccurrenceSpan` | occurrence 4 |
| 2 | MCP gate (same call) | `e_tug-fleet` / `docs/intake-log.md` / `firstOccurrenceSpan` | occurrence 5 |
| 3 | MCP `definition` (proactive) | `<handle>` / **`null`** / **`null`** | **nothing** — the audit join requires `receipt.document === document`, and `null` matches no document. This is by design in r3 §3.3: a proactive serve is not a use |
| 4 | LSP `renown.recordReceipt` after completion acceptance | `e_harbor-office` / `docs/quarter-close.md` / the textEdit replace-run span | occurrence 16 |

The two MCP gate spans are exact because `firstOccurrenceSpan` is a literal
`text.indexOf(handle)`: in `docs/intake-log.md` each handle string occurs
**exactly once and only as the occurrence lexeme** — no handle name appears in
that file's prose, and no handle is a substring of another handle anywhere in
the registry. So the receipt span equals the indexed occurrence span byte for
byte, and span containment holds.

**Strict-subset proof.** 13 occurrences have *no* receipt with a matching
`(handle, document)` pair at all: the 3 in `docs/harbor-notes.md` (a document
the drive never opens), the 9 proposition occurrences in `docs/forecasts.md`,
`docs/outcomes.md` and `docs/corroboration.md` (no proposition handle is ever
served), and `e_dockyard-trust` at `docs/quarter-close.md:1` (frozen handles are
`resolveDefinition`-unresolvable, so no channel will ever serve one). Therefore
`0 < 3 < 16` and

> **`informedUseRate = 3 / 16 = 0.1875`**

which is *exactly* representable in IEEE-754 binary64, so the frozen bytes
cannot drift between bun and node.

**Binding instruction to task #1 (`driveReceipts`), required for this fraction:**
the MCP `check` leg MUST target `docs/intake-log.md` (the only document with
exactly two resolvable handles, so `channels.mcp` is exactly 3), and the LSP leg
MUST take its completion inside the `^e_harbor-office` occurrence at
`docs/quarter-close.md:3`. Driving the LSP leg at a handle the MCP leg already
informed would collapse the numerator to 2 and the rate to 0.125.

### 3.2 (a) the step set equals the catalog

22 ids, no more, no fewer; the fixture supports every one — see §2. The drive
between 21 and 22 is not a step and contributes no `steps` key.

### 3.3 (c) the near-atoms envelope contains the planted pair and not the control pair

The reference embedder (r2 §4.1) hashes every contiguous 3-byte window of
`STX + text + ETX`, so a name of `L` ASCII bytes yields exactly `L` windows, and
in the collision-free case every component is `±1/sqrt(L)`.

*Planted pair.* `warehouse-intake` and `warehouse_intake` are both 16 bytes and
differ in exactly one **interior** byte (index 9). Exactly the three windows
covering that byte differ, so 13 of 16 windows are shared and

> `cosine = 13/16 = 0.8125`, `distance = 3/16 = 0.1875 <= 0.4` ✓

with a 0.21 margin to the default epsilon — large enough to absorb the one or
two hash-bucket collisions that 16 windows over 256 buckets make plausible. The
independent check that this model is right: the committed R2 suite asserts
`d("buyers_regret","buyers-regret") = 0.23076923076923062`, and `buyers_regret`
is 13 bytes — exactly `3/13`.

*Control pair.* `depot-receiving` (15 bytes) and `warehouse-intake` (16 bytes)
share **no** trigram, so `cosine = 0` and `distance = 1.0`, four hundred basis
points clear of any plausible collision perturbation. It is absent. The pair is
chosen to be *synonymous* — a receiving bay under two names — so its absence
demonstrates the separation law rather than an arbitrary negative.

### 3.4 (d) `calibrate.propositions.declared` equals the registry's declared count

The registry declares 3 propositions (`renown-registry.json:73-77`) and
`calibrate` reports `declared: 3`. Nothing else in the corpus can be mistaken
for a proposition: `propositions` is a closed registry section and every
proposition handle uses the `prop_` prefix.

### 3.5 (e) `expand` itemizes exactly one expansion

`entities/e_harbor-office.rn` carries the corpus's only two `same-as` edges
(lines 13 and 15). r2 §2.6.2 reads `same-as` edges from **all** cards in **both**
directions; no other card carries one, so at `p = 0.8` the reachable set is
`{e_pilot-boat}` and `identity.expansions.length === 1`. G15 holds trivially:
there is exactly one clearing judgment for that pair, and it is itemized rather
than pooled.

---

## 4. The `binds` occurrence id — the arithmetic, shown

`docs/harbor-notes.md` line 1 is, byte for byte:

```
{<Raw berth note. ^e_harbor-office>}
```

Occurrence ids are `<path>#b<startByte>-<endByte>` over the **rag-name lexeme
only** — the `^` is excluded and any modifier is excluded (renown-core
`parse.ts`: `ragSpans = spanOf(node.lexemeStart, node.lexemeEnd)`).

| Piece | Bytes | Running offset |
|---|---|---|
| `{` | 1 | 0 |
| `<` | 1 | 1 |
| `Raw berth note. ` (prose incl. the separating space) | 16 | 2 .. 17 |
| `^` | 1 | 18 |
| `e_harbor-office` | 15 | **19 .. 33**, end-exclusive **34** |

> **`docs/harbor-notes.md#b19-34`**

This is the literal written into `entities/e_harbor-office.rn:17`
(`{<Raw use at docs/harbor-notes.md#b19-34. ^binds[0.9](def-v1,judge(recorded))>}`)
and extracted by the audit with the pinned pattern `/\S+#b\d+-\d+/` — the
trailing `.` is not a digit, so the match ends at `34`.

The method is validated against the committed, passing precedent: in
`conformance/fixtures/renown-identity/entity-corpus/docs/field-log.md`, the same
arithmetic yields `docs/field-log.md#b122-133`, which is exactly the id recorded
in that corpus's `binds` judgment. **The occurrence is placed at byte 0 of line
1 on purpose**, so there is no heading or preamble to mis-count.

Consequence if this is off by even one byte: `rawUses.judged` drops 1 → 0 and
the backlog gains an entry, which breaks the step-22 pin. It is listed in §6.

---

## 5. The judge fixtures and their placeholder filenames

`recordedFixtureProvider(dir)` resolves
`<dir>/<first-16-hex-of-sha256(canonicalJson(request))>.json` and then verifies
the stored `request` canonicalises byte-identically to the live one (r2 §2.4.1).
A sha256 cannot be computed without running the tool, so both fixtures are
committed under an obviously-invalid placeholder name:

| Placeholder | Rename to | Produced by |
|---|---|---|
| `judge/PENDING-KEY-edit-drift-e_quay-crane.json` | `<16 hex>.json` | `renown judge e_quay-crane --kind edit-drift --provider recorded --fixtures <dir> --write` at step 13 — run it once, read the key out of the RI006 message (`no recorded judge fixture for request key <16 hex>`), rename, re-run |
| `judge/PENDING-KEY-raw-use-binds-e_harbor-office.json` | `<16 hex>.json` | `renown judge e_harbor-office --kind raw-use-binds --contexts <file> --provider recorded --fixtures <dir>` (**no `--write`**) |

The *contents* are exact and require no derivation:

* **edit-drift.** With no `--contexts`, `runJudge` builds
  `{ kind, handle, cardSource, beforeText, afterText, counterpartHandle: null,
  counterpartCardSource: null, contexts: [] }`. `cardSource` is the verbatim
  **stage-2** bytes of `entities/e_quay-crane.rn`; `beforeText` is the pending
  (superseded, non-clarify, drift-less) version's sequence **value** and
  `afterText` is its successor's — the sequence value is the stripped prose with
  the trailing space before `^` removed, exactly as in the committed precedent
  `conformance/fixtures/renown-identity/judge/d3c04fcc0f2f775b.json`.
  The response emits only a `drift(...)` subtree carrying `judge(recorded)`, as
  r2 §2.4.4(e) requires of this kind.
* **raw-use-binds.** This fixture documents the provenance of the `binds`
  judgment already on `entities/e_harbor-office.rn:17` — the catalog does not
  drive it (there is no `raw-use-binds` step). It is authored against the
  **final committed card bytes** so it is replayable; replaying it with
  `--write` would append a duplicate judgment, so replay must be read-only.
  Driving it needs a `--contexts` file whose parsed JSON is exactly:

  ```json
  [{ "document": "docs/harbor-notes.md", "excerpt": "Raw berth note.", "occurrenceId": "docs/harbor-notes.md#b19-34" }]
  ```

  That file is **not** part of the r4 §5.1 deliverable list — see §7 D4.

---

## 6. Orchestrator must verify mechanically

Nothing below was guessed; each is either a value the tool must compute or a
value chosen with an argument that a run must confirm.

**Blocking — a mismatch breaks a pinned assertion**

1. **Both judge-fixture cache keys.** Placeholder filenames must be replaced
   with `<first-16-hex-of-canonicalRequestKey>.json`. Re-key required after ANY
   card edit. (§5)
2. **`docs/harbor-notes.md#b19-34`.** The `binds` occurrence id. Verify with
   `renown query --inspect` or by reading the step-11 `entities report`
   `occurrences[].ragId`. Drives `rawUses.judged = 1` and the step-22 backlog
   pin. (§4)
3. **`informedUseRate = 0.1875`, denominator 16, numerator 3.** Verify against
   the step-22 envelope and the strict receipt-line counts. Requires the drive
   targets pinned in §3.1. (§3.1)
4. **`channels = { lsp: 1, mcp: 3 }`** and `receipts.records = 4`,
   `receipts.files = 2`, `malformed = 0`. The MCP count is 3 only because
   `docs/intake-log.md` contains **exactly two** resolvable declared handles; if
   a third is ever added the gate emits a third serve receipt.
5. **`frozenHandleViolations = 1`** at *both* audits, and the stage-1
   `e_dockyard-trust` use is exempt while the stage-2 one is not. This depends
   on the split card being frozen at the **stage-1** commit (§7 D1). If the
   executor moves the split into stage-2 the count silently becomes **0**,
   because `isAncestor` is ancestor-**or-equal**.
6. **`missing-drift` count = 1 at preflight, 0 at step 22.**
7. **Planted near-atom distance `d(warehouse-intake, warehouse_intake) ≈ 0.1875 ≤ 0.4`** and
   **control distance `d(warehouse-intake, depot-receiving) ≈ 1.0 > 0.4`**.
   Predicted from the trigram model; both must be read out of the step-20
   envelope. (§3.3)
8. **`same-as[0.85]` clears and `same-as[0.35]` does not at `--expand-same-as 0.8`**,
   yielding exactly one itemized expansion.
9. **`calibrate` yields 3 non-empty bins, all `belowFloor`, `declared: 3`,
   `resolved: 2`, `unresolved: 1`, `samples: 3`, `doctrineLint.missing >= 1`.**
   The bin boundary rule (a value equal to a boundary goes to the *upper* bin)
   places 0.3/0.6/0.8 in three distinct bins; confirm.
10. **`src/ship-estimate.ts` indexes `ok` under `--profiles code` and its
    `compile` map is the identity.** Also confirm `ast`/`compile` resolve
    `ts-js` for a bare `.ts` path with no `--profile` flag. (§7 D3)

**Non-blocking — expected noise to record, not to fix**

11. **Extra near-atom pairs.** `{def-v1, def-v2}` ≈ 0.3333 will appear.
    `{active, effective}` ≈ 0.456 and `{split, split-into}` ≈ 0.434 sit just
    outside the default epsilon and may appear if hash-bucket collisions shift
    them; whatever the tool computes is what freezes. Do **not** edit the corpus
    to suppress them — the version atoms genuinely are near atoms, and the
    §1.6(c) self-check only requires planted-present and control-absent.
12. **All float bytes**: `brier` (≈0.0967), `logLoss` (≈0.3636), `ece` (0.3),
    every `cosineDistance`, every `similar` score. r4 §1.4.1 forbids rounding in
    the normalizer — a platform divergence here is an upstream defect to report.
13. **Envelope counts not pinned above**: `index.scanned`/`skipped`, the
    `adopt` collision spans, `algebra` match counts, `similar.filtered`, and
    whether `pool` emits empty rows for the two corroboration-free propositions.
14. **Finding order** inside `audit.findings` (contract-pinned "sorted"
    upstream; not re-derived here).

---

## 7. Contract defects and under-determinations raised (r4 §2.4's rule)

> None of these was silently resolved in the fixture's favour; each is recorded
> with the mechanism that forces the choice.

### D1 — §1.2 says stage-2 holds the split card; the freeze rule then yields `frozenHandleViolations = 0`, not the pinned 1

r4 §1.2 reads "stage-2 holds the edited cards (**narrow, split**)". r2 §2.2's
exemption (a) is *ancestor-**or-equal***
(`git merge-base --is-ancestor`, implemented as
`isAncestor(introductionCommit, freezeCommit)`), and `findFreezeCommit` returns
the **oldest** commit whose card content is already frozen.

If the split card first appears — carrying its `split-into` judgment — at the
stage-2 commit, then the freeze commit *is* the stage-2 commit, and the
quarantined stage-2 use has introduction commit == freeze commit, so
`isAncestor` returns **true** and the use is **exempt**. The corpus would then
report `frozenHandleViolations: 0`, contradicting the §1.3 step-12 pin
(`frozenHandleViolations = 1`) and the §1.6(f) pin that it is identical at both
audits. There is no two-stage arrangement that satisfies the pin with the split
landing in stage-2, and §1.2 explicitly forecloses the worktree-basis escape
("none is, in v1 — recorded fence").

**Resolution taken:** `entities/e_dockyard-trust.rn` is authored **frozen in
stage-1**; the exonerated use is in a stage-1 doc (same commit → exempt by the
"or-equal" clause, which is exactly §1.2's "the use of the split handle that
history exonerates"), and the quarantined use is the stage-2 doc. The narrow
edit still lands in stage-2, so §1.2's phrase remains true of the narrow card.
**Recommend amending §1.2** to read "stage-2 holds the narrow-edited card and
the later docs; the split card is frozen in stage-1 so that a stage-2 use is
strictly post-freeze."

### D2 — §1.1's "one **pinned** `(def-vN)` use (survives)" cannot survive on a frozen handle when git is available

`edits.ts` computes
`exemptGit = git !== null && exemptByGitHistory(...)` and
`exemptNoGit = git === null && explicitPin`. With git available — and the staged
corpus is always a git repo (§1.2) — an explicit pin grants **no** exemption.
So a pinned post-freeze use of the split handle would be a *second*
`frozen-handle-use`, breaking the `= 1` pin. This is correct behavior (r2 §2.2's
exemption (b) is explicitly the *no-git* degradation) but §1.1's sentence reads
as though the pin is what makes the use survive.

**Resolution taken:** the pinned use is `^e_quay-crane(def-v1)` — an unfrozen
handle — which still exercises `invalid-pin`-clean pinning and `basis: "pin"` in
`entities report`. **Recommend clarifying §1.1** that the pinned use is not on
the frozen handle, or that the no-git degradation is out of scope for this
corpus.

### D3 — §1.1's code-host row offers `.ts.rn`, which `ast`/`compile` resolve as **markdown**

`resolveParser` (shared by `check`/`strip`/`ast`/`adopt`/`compile`, r1 §2.1.3)
tries M1 `profileForPath(file)` **first**; `.ts.rn` ends in `.rn`, which M1
claims for the markdown host, so `renown ast src/host.ts.rn` never reaches
`profileForPathExtended` and never sees the ts-js profile. Only the indexer's
`--profiles code` path uses the compound-extension rule (H10). The two step-03/04
invocations would therefore parse the code host as markdown, and step 04's pinned
"identity map — G12 live" would be resting on the markdown host's
empty-annotation-line collapse rather than on the code host's line-preservation
guarantee.

**Resolution taken:** the code host is `src/ship-estimate.ts` (the contract's own
"or `.ts`" alternative), which resolves to `ts-js` under *both* paths with no
flag. **Recommend §1.1 drop the `.ts.rn` option** or require `--profile ts-js` in
the step-03/04 argv.

### D4 — §5.1 lists the `raw-use-binds` judge fixture but no `--contexts` input for it

A `raw-use-binds` request's `contexts` come from a `--contexts <file>` JSON
document, and the recorded provider compares the whole request byte-for-byte. The
fixture is therefore undriveable without that file, which §5.1 does not list and
which the catalog never needs (there is no `raw-use-binds` step). The exact bytes
are given in §5 so an executor can materialise it in a temp dir.
**Recommend** either adding the contexts file to §5.1, or deleting the
`binds`-fixture clause from §1.1 (the card's `binds` judgment is a pre-authored
fixture input and needs no recorded run to exist).

### D5 — §1.6(f)'s "every other finding identical" is falsified by `stale-lock`, and the delta list omits two keys

Step 13 (`judge --write`) rewrites `entities/e_quay-crane.rn`, and the catalog
has **no second `entities refresh`** after it. `staleLockFindings` compares each
lock entry's `cardSha256` to the card's current bytes, so at step 22 a
`stale-lock` **warning** for `e_quay-crane` is present that was absent at step 12.
This is correct, honest behavior — the lock genuinely is stale — but it is a
fifth delta.

Two further keys also change and are not in §1.6(f)'s list: `note` (present only
when `receipts` is null) and `receiptJoins` (emitted only when `receipts` is
non-null). `note` folds naturally into "the receipts block"; `receiptJoins` does
not.

**Recommend amending §1.6(f)** to: *receipts block (incl. the `note` key),
`receiptJoins` (absent → present), `informedUseRate`, `rawUses`, the
`missing-drift` finding (cleared), and one `stale-lock` warning for the judged
card (introduced) — `frozenHandleViolations` and every other finding identical.*
The alternative — inserting a second `entities refresh` between steps 14 and 22 —
changes the frozen §1.3 catalog and is the worse fix.

---

## 8. Notes for the task-#1 executor

1. `stageCorpus` copies `corpus/stage-1/**` (including the dotted
   `.renown/adapters/` path — a plain `cp -r` of the directory *contents* misses
   dotfiles in some shells; copy explicitly), `git init`, commit `stage-1`, then
   overlay-copies `corpus/stage-2/**` and commits `stage-2`.
2. The drive targets are pinned in §3.1 and are load-bearing for the frozen rate.
3. `RENOWN_JUDGE` is never set (r2 §2.4.2 / r4 §0.2). Step 13 uses
   `--provider recorded --fixtures <the judge/ directory>`.
4. Step 15's `--dataset` is the **step-06** export (pre-judge). Do not re-export
   after step 13.
5. Steps 03/04 name `src/ship-estimate.ts` with **no** `--profile` flag (§7 D3).
6. The corpus contains no non-ASCII byte and no CRLF. Keep it that way: the
   §4 occurrence id and every receipt span assume byte == character.
