# r2-interfaces — the pre-committed Wave-R2 renown-extensions contract

> **Status:** binding for all R2 TaskRequests · ADR-0008 · 2026-08-12 (system-architect).
> Packages (all NEW): `@soverain/renown-algebra`, `@soverain/renown-identity`,
> `@soverain/renown-calibrate`, `@soverain/renown-embed`. Normative sources:
> `specs/normative/renown-spec-1.0.md` (§5, §6, §8, §10 I12/I15, G1/G4/G7/G13/G14/G15),
> `renown/renown-extensions-proposal.md` §1–§4, `renown/renown-implementation-plan.md`
> §1 (versioned identity) + §3 (P1/P2/P4/P5 acceptance), `specs/contracts/m1-interfaces.md`
> (frozen, consumed), `specs/contracts/m2-interfaces.md` (frozen, consumed — the index
> schema §2.1 is a read contract here), `specs/contracts/r1-interfaces.md` (frozen,
> consumed — registry@2 §1, verb-router seams §2.1, `renown-dataset/1` §2.5). Where this
> file names a signature, code, schema object, pinned string, or encoding rule, it is
> final: executors implement it verbatim. Changing anything here = contract change
> (new ADR + conformance update, architecture.md §5).

## 0. Ground rules

### 0.1 Packages and dependencies

| Package | Dependencies | tsconfig references |
|---|---|---|
| `@soverain/renown-algebra` | `arktype` `^2.2.0`, `@soverain/renown-core` `*`, `@soverain/renown-index` `*`, `@soverain/soverain-sqlite` `*` | `../renown-core`, `../renown-index`, `../soverain-sqlite` |
| `@soverain/renown-identity` | `arktype` `^2.2.0`, `@soverain/renown-core` `*`, `@soverain/renown-index` `*` | `../renown-core`, `../renown-index` |
| `@soverain/renown-calibrate` | `arktype` `^2.2.0`, `@soverain/renown-index` `*` | `../renown-index` |
| `@soverain/renown-embed` | `arktype` `^2.2.0`, `@soverain/renown-core` `*`, `@soverain/renown-index` `*`, `@soverain/soverain-sqlite` `*` | `../renown-core`, `../renown-index`, `../soverain-sqlite` |

All four scaffolds are pre-committed with the ADR-0005 §3 dual export conditions
(`"types": "./dist/index.d.ts"`, `"bun": "./src/index.ts"`, `"default": "./dist/index.js"`),
`engines.node >= 24`, `private: true`, `type: module`, scripts `build: tsc -b` /
`test: bun test`.

**Zero new npm dependencies in R2.** `arktype` is the repo's one validation library
(one-per-class law). Exact-decimal arithmetic (§3.2), the char-n-gram embedder (§4.1),
cosine (§4.2), RRF (§4.3), and git access (§2.3) are hand-rolled or ride existing
surfaces. **sqlite-vec is declined** (ADR-0003 §2 zero-native-dependency law, reaffirmed
ADR-0007 §3 and ADR-0008); vector search is pure-TS brute force over SQLite BLOBs.

**No R2 package imports another R2 package, statically or dynamically, in any
direction.** The only inter-stream couplings are: (a) the R1 verb-router lazy seams
(r1 §2.1.2/.6 — each package exports `runCli(argv, env): Promise<number>` from its root,
argv includes the verb); (b) pinned file formats (`.renown/lock.json` §2.1,
`renown-dataset/1` r1 §2.5, receipts §2.7); (c) pinned CLI envelopes (§3.3 consumes
`renown-entities-report/1` as a *file*, never the identity library). Streams are
file-disjoint: every R2 task writes only under its own package directory and its own
`conformance/renown-<stream>/` directory (fan-in exceptions in §0.5).

### 0.2 Inherited ground rules

m1-interfaces §0 error style (hostile input → discriminated outcomes; programmer misuse →
package error class with stable code), m2 §0 purity (library modules take explicit
handles/roots/bytes/`env`; only `cli.ts` reads `process` directly — plus the two
designated process-spawning sites: `systemGitHistory` §2.3 and the claude judge provider
§2.4, both injected seams), and m2 §0 fail-closed (failed documents have no query
semantics; invalid registry environment fails the operation) apply verbatim. No R2
surface interprets tags as authority (m2 §6.3). Tests are hermetic: temp
`SOVERAIN_HOME`, temp corpus roots, temp git repos; never touch `~/.renown`; never
assert clean `git status`.

### 0.3 The `.renown/` corpus-substate layout (pinned once, program-wide)

`<corpusRoot>/.renown/` is the corpus-substate directory: state that belongs to *one
corpus* and travels with it. It is distinct from `resolveDataDir("renown", env)` (m2
§1.4 — the machine-local data home holding `index.db` and the user registry layer);
when a corpus root happens to be `$HOME` the two coincide harmlessly (no filename
collides). Layout:

| Path | Owner (writer) | Reader(s) | Nature |
|---|---|---|---|
| `.renown/lock.json` | identity (`entities scaffold`/`refresh`, §2.1) | identity, R3 LSP/MCP | durable, commit-worthy |
| `.renown/receipts/*.jsonl` | **R3** (LSP/MCP; shape pinned here, §2.7) | identity `entities audit` (§2.5) | durable, corpus policy whether committed |
| `.renown/cache/embeddings/<adapter-name>.db` | embed (§4.2) | embed | ephemeral, regenerable, gitignore-worthy |
| `.renown/adapters/<name>.json` | user/scaffold (convention; r1 §1.1 example path) | embed (§4.1) | durable, commit-worthy |
| `.renown/dataset/` | conventional default `--dataset` target (§3.1; user runs `renown export --out .renown/dataset`) | calibrate | ephemeral, regenerable |
| `.renown/near-atoms.json` | user/CI (`renown similar --near-atoms --json > .renown/near-atoms.json`) | R3 LSP (near-atom hints + quick-fix, r3 §1.2.6 — row added under ADR-0010) | ephemeral, regenerable |

Pins:

1. **The m2 walk's dot-segment skip (m2 §2.3.1) keeps everything under `.renown/` out
   of the index** — cards do get indexed (they live under `entities/`, not `.renown/`),
   but locks, receipts, caches, adapter manifests, and exported datasets never do. No
   R2 code may relax the walk.
2. No R2 module writes anywhere under `.renown/` except its own row above. R2 never
   writes `.renown/receipts/` (R3 does); R2's audit only reads it.
3. All paths inside `.renown/`-resident JSON are corpus-relative forward-slash (r1
   §1.1.2 path rules).

### 0.4 Stability laws

1. **No R2 task edits any existing source file.** `packages/renown-core`,
   `packages/renown-index`, `packages/renown-profiles-code`, `packages/soverain-*`,
   `packages/harkness-*`, `packages/writ-core`, every existing conformance suite, the
   root `package.json`, and the root `tsconfig.json` are all untouched by all 19 tasks.
   The four package references + the `conformance/build-health.test.ts` package-list
   extension land only in the R2 gate commit. `renown-index/src/cli.ts` is frozen
   (ADR-0007): every R2 verb arrives through the already-pinned lazy seams, and the r1
   §5.2.3 "not yet installed" byte-checks simply start passing through to real
   implementations as packages merge (that suite asserts the message only *until* the
   package exists — its guard is `import`-probe-based, not calendar-based).
2. **Frozen goldens are untouched; intended frozen-golden changes this wave: none.**
   New frozen artifacts (all `[ADR-0008]`, computed-then-frozen or tdd-authored): §6.1
   fixture inputs, algebra oracle vectors, identity scenario fixtures + judge recorded
   fixtures, the drift vocabulary, calibration synthetic-corpus expected metrics, embed
   determinism vectors.
3. **The full existing suite (the R1-close baseline) stays green under every R2 task.**
   All new behavior is additive: new packages, new verbs, new files.
4. Byte-identity of `check|strip|index|query` without identity flags is untouched
   (r1 §0.4.1 continues to hold; §2.6's delegation activates only when a flag is
   present, and the identity CLI must reproduce the m2 base behavior exactly, §2.6.4).

### 0.5 Single-writer rules

- `packages/renown-algebra/src/index.ts`: written **only** by the algebra cli task
  (§1.5), `[ADR-0008]`.
- `packages/renown-identity/src/index.ts`: written **only** by the expand task (§2.6 —
  the stream's last package task), `[ADR-0008]`.
- `packages/renown-calibrate/src/index.ts`: written **only** by the reports task
  (§3.3), `[ADR-0008]`.
- `packages/renown-embed/src/index.ts`: written **only** by the similar task (§4.3),
  `[ADR-0008]`.
- Each stream's first task is its package's manifest owner (expected: no manifest edits
  needed post-scaffold; no other task stages any manifest).
- **There is no `fixtures-r2.ts`.** Four parallel streams cannot share one index file
  (architecture.md §4 addendum 6); every suite uses suite-local `new URL(...)` fixture
  constants. `conformance/fixtures.ts` and `fixtures-m{2,3}.ts`/`fixtures-r1.ts` are
  not edited in R2.
- `checkpoints/r2-demo.sh` and `conformance/node-smoke-r2.mjs`: owned by the identity
  scenarios fan-in task (§6.2.2) — the wave's only multi-file task.
- `packages/renown-identity/prompts/judge-card-diff.md`: written only by the judge task
  (§2.4; C4 artifact).

---

## 1. `@soverain/renown-algebra` — compositional query algebra

Two layers, honest negation (extensions §4): layer-1 boolean predicates over *present
occurrences*; layer-2 sequence-set algebra with difference against an explicit finite
universe, **no bare sequence-level negation** — absence is spelled `all() \ x`. The JSON
AST is the API; infix is sugar. Every expression also has a mechanical SQL translation
over `renown-dataset/1`, which is the conformance oracle.

### 1.1 `src/ast.ts` — `renown-algebra/1` (the stable API)

Document shape (arktype-validated; unknown fields reject):

```jsonc
{ "schema": "renown-algebra/1", "expr": <SetExpr> }
```

Modifier JSON is the r1 §2.2 ast-envelope serialization, verbatim: `null` |
`{"kind":"scalar","value":"0.7"}` | `{"kind":"interval","lower":"0","upper":"1",
"lowerClosed":true,"upperClosed":false}` | `{"kind":"set","values":["4","5"]}` —
canonical decimal strings only.

**Layer-1 predicates** (`Pred`, discriminated on `"op"`):

| op | fields | semantics (per occurrence) |
|---|---|---|
| `exact` | `name`, `modifier` (Modifier \| null) | m2 §2.4.4 exact selector: `exactKey` equality after canonicalizing; `modifier: null` matches every occurrence of the name including bare (G4) |
| `overlap` | `name`, `modifier` (non-null) | m2 §2.4.5: denotation intersection; bare never matches |
| `dimension` | `dimension`, `denotation` (Modifier), `name` (string \| null) | m2 §2.4.6: declared-dimension overlap; `name` non-null additionally restricts |
| `and` \| `or` | `args` (Pred[], ≥ 2) | boolean over one occurrence |
| `not` | `arg` (Pred) | **this present occurrence fails `arg`** — closed-world over annotations that exist; `not(overlap …)` therefore matches bare occurrences |
| `meta` | `arg` (Pred) | true of occurrence `o` iff some node of `o`'s meta-tree satisfies `arg` (evaluated on meta-rag occurrences; no inheritance closure — §6.3) |

**Layer-2 set expressions** (`SetExpr`):

| op | fields | denotes (sets of sequences over one indexed corpus) |
|---|---|---|
| `written` | `pred` | sequences with a level-0 written occurrence satisfying `pred` (§6.1) |
| `scope` | `pred` | sequences whose full inherited multiset contains a satisfying pair — `pred` is evaluated on the **contributing occurrence** (name/modifier are the pair's; `meta`/`dimension` read from that occurrence at its source), matching `queryScope` contribution semantics (§6.2) |
| `carrier` | `pred` | sequences carrying a level-0 occurrence whose meta-tree contains a `pred`-match; theorem: `carrier(p)` ≡ `written(meta(p))` (conformance-checked) |
| `all` | — | every non-virtual sequence of every `ok` document (I13; respects `--under`) |
| `union` \| `intersect` | `args` (SetExpr[], ≥ 2) | set union / intersection |
| `difference` | `left`, `right` | `left \ right` — the only negation at sequence level |

Surface:

```ts
export type AlgebraPred = /* the discriminated union above */;
export type AlgebraSetExpr = /* the discriminated union above */;
export interface AlgebraAst { readonly schema: "renown-algebra/1"; readonly expr: AlgebraSetExpr; }
export type AstOutcome = { readonly ok: true; readonly ast: AlgebraAst } | { readonly ok: false; readonly errors: readonly RaIssue[] }; // RA001
export function parseAstJson(text: string): AstOutcome;               // arktype; also re-validates decimal canonicity
export function validateAst(value: unknown): AstOutcome;
export function astLeaves(ast: AlgebraAst): readonly AlgebraLeaf[];   // pre-order leaf numbering (selector-bearing Pred leaves), the provenance key of §1.3
export interface AlgebraLeaf { readonly index: number; readonly pred: AlgebraPred; }
```

Selector-shape errors mirror m2: an `overlap`/`dimension` leaf whose modifier is an
interval on a `nominal-numeric` dimension is RA003 at *evaluation* time (registry-aware,
like RX004); shape errors are RA001 at parse time.

### 1.2 `src/parse.ts` — infix front end (sugar; never the API)

Grammar (whitespace insignificant outside lexemes):

```ebnf
setExpr  := setUnion ;
setUnion := setDiff  ( "|" setDiff )* ;          (* lowest set precedence *)
setDiff  := setInter ( "\" setInter )* ;         (* left-assoc *)
setInter := setAtom  ( "&" setAtom )* ;          (* highest set precedence *)
setAtom  := "written" "(" pred ")" | "scope" "(" pred ")" | "carrier" "(" pred ")"
          | "all" "(" ")" | "(" setExpr ")" ;
pred     := orPred ;
orPred   := andPred ( "|" andPred )* ;
andPred  := notPred ( "&" notPred )* ;
notPred  := "!" notPred | predAtom ;
predAtom := "meta" "(" pred ")"
          | "dim" "(" ident ( "," name )? ")" "~" modifierLexeme
          | selectorLexeme ( "~" modifierLexeme )?
          | "(" pred ")" ;
```

Pins:

1. `selectorLexeme` is the m2 `parseSelector` body (optional `^`, name + optional
   modifier) → an `exact` leaf. The `~` connective means **overlap**: `wink~[4,6]` is
   `{op:"overlap"}`; `wink[4,6]` is exact; `dim(confidence)~[0,0.2]` is a dimension
   leaf; `dim(confidence,wink)~[0,0.2]` adds the name restriction. A `~` with a
   modifier already attached to the name (`wink[1]~[4,6]`) is RA002.
2. Precedence pinned as the EBNF: predicates `!` > `&` > `|`; sets `&` > `\` > `|`;
   `\` left-associates. Parentheses group both layers; layer mixing errors (a `pred`
   where a `setExpr` is required or vice versa) are RA002 with the offending offset.
3. The extensions §4.2 example parses to the obvious AST:
   `scope(deadpan & dim(confidence)~[0,0.2]) \ written(posh)`.
4. `export function parseInfix(text: string): AstOutcome;` — RA002 carries `offset`
   (0-based char) and a caret excerpt in `message`. `export function formatInfix(ast):
   string` renders canonical infix (round-trip property: `parseInfix(formatInfix(a))`
   is structurally `a`).

### 1.3 `src/eval.ts` — planner + evaluator (2 subtasks)

```ts
export type Fragment = "monotone" | "terminal";
export function classifyFragment(ast: AlgebraAst): Fragment;  // pure
export interface AlgebraMatch { readonly sequenceId: string; readonly span: SpanOut;
  readonly contributions: readonly AlgebraContribution[]; }
export interface AlgebraContribution { readonly leaf: number;          // astLeaves index
  readonly occurrence: OccurrenceHit; readonly source: string; }        // source = sequence it was written on
export interface AlgebraResult { readonly fragment: Fragment; readonly matches: readonly AlgebraMatch[];
  readonly coverage: Readonly<Record<string, Coverage>>;                // one entry per dimension leaf, keyed dimension name
  readonly corpus: { readonly documents: number; readonly failed: number }; }
export type EvalOutcome = { readonly ok: true; readonly result: AlgebraResult } | { readonly ok: false; readonly errors: readonly RaIssue[] };
export function evaluate(handle: IndexHandle, corpusRoot: string, ast: AlgebraAst,
  options?: { readonly under?: string }): EvalOutcome;
```

Pins:

1. **Planner classification (G7, reported, never silently weakened):** `monotone` iff
   the AST contains no `difference` and no `all`; otherwise `terminal`. Layer-1 `not`
   is monotone-safe (it inspects only the one present occurrence, decidable at close).
   The classification is reported in every result envelope; v1 always evaluates over
   the completed index — `fragment` states what a streaming engine *could* do, honestly.
2. **Evaluation is posting-list composition over the m2 §2.1 index schema** — the m2
   DDL is a read contract; the evaluator reads `handle.db` (`IndexHandle.db`,
   soverain-sqlite statements, positional `?` only) directly: exact leaves probe
   `idx_occ_written` via renown-core `exactKey`; overlap/dimension leaves probe the
   float-widened interval/set indexes and **exact-recheck every candidate** with
   `compareDecimal` + openness (the m2 §2.6.3 discipline, mandatory here too); `meta`
   walks `target_kind='rag'` rows to their `level0_id`; `scope` uses `top_id`/full-pair
   semantics per m2 §2.4.2. No parsing of `.rn` content anywhere in this package.
3. **Maximal-frontier normalization is the LAST step** (extensions §4.2.1): compose
   the denoted sequence set first; then return only its maximal elements under
   containment (parent-chain walk); laminarity (I4) guarantees the survivors are
   disjoint. `scope(p)` alone is upward-closed so its frontier is the `top_id` set
   (agreeing with `queryScope`); compound sets (especially with `\`) need not be
   upward-closed and the frontier is of the *actual* set.
4. **Provenance in every result:** each match lists, per positive leaf, every
   contributing occurrence with its source sequence (contributions of a maximal
   survivor include those of its descendants that placed it in the set). `difference`
   right-hand sides and `not`-failures contribute no provenance rows (absence has no
   witnesses); the envelope's `plan.ast` carries the full expression instead.
5. Ordering: matches by `(path asc, startByte asc)`; contributions by `(leaf asc,
   written order)`. Result sets are independent of evaluation order (set semantics —
   the SQL oracle enforces this).
6. `under` filters the document universe (path prefix, m2 §2.4 QueryOptions), and
   applies to `all()` too.

### 1.4 `src/sql-oracle.ts` — SQL translation over `renown-dataset/1` (the oracle)

**Requirement (contract-level):** every valid `renown-algebra/1` expression has a
mechanical translation to SQL over the r1 §2.5 dataset tables
(`documents`/`sequences`/`occurrences`/`full_pairs`), and the conformance differ runs
**both engines** over the same corpus and compares.

```ts
export interface OracleMatch { readonly sequenceId: string; readonly contributions: readonly { readonly leaf: number; readonly occId: string }[]; }
export interface OracleResult { readonly raw: readonly string[];       // the denoted set, pre-frontier, sorted seq_id
  readonly matches: readonly OracleMatch[]; }                          // post-frontier
export type OracleOutcome = { readonly ok: true; readonly result: OracleResult } | { readonly ok: false; readonly errors: readonly RaIssue[] }; // RA004
export function evaluateOnDataset(db: SqliteDatabase, ast: AlgebraAst): OracleOutcome;  // db = dataset.db opened readonly
```

Pins:

1. Translation rules (mechanical; executors write the generator, these anchors are
   conformance-visible): `written(p)` = level-0 rows (`seq_id NOT NULL`) satisfying
   `p`, projected to `seq_id`; `scope(p)` = `full_pairs` rows joined on
   `provenance_occ → occurrences` for `meta`/`dimension` reads, projected to `seq_id`;
   `meta(p)` = depth ≥ 1 rows reached by a recursive CTE over `carrier_occ`, resolved
   to their level-0 ancestor; `all()` = all non-root `sequences` rows of ok documents;
   set ops = SQL `INTERSECT`/`UNION`/`EXCEPT`; the maximal frontier = a recursive CTE
   over `parent_seq` removing any member with a member ancestor.
2. **Decimal honesty:** SQL comparisons on modifier bounds run on `CAST(… AS REAL)`
   *widened* candidates (the m2 §2.6.3 float-mirror discipline, re-derived from the
   canonical strings at query build time); the oracle harness then exact-rechecks each
   candidate row in TS with renown-core `compareDecimal` before set composition.
   `compareDecimal` is the jointly-trusted primitive (m1-goldened); everything else —
   postings, inheritance, laminarity, composition, frontier — is computed twice by
   independent code paths. The dataset's own `dimension`/`scale` columns serve the
   dimension leaves (the oracle never loads the registry — a second independence axis).
3. **The differ compares both the raw sets and the post-frontier matches** (sequence
   ids and per-leaf contribution multisets; spans/ordering are native-side concerns).
4. The oracle is a library module here (not a CLI); the conformance task (§6.2.1) owns
   the randomized-expression differ.

### 1.5 `src/cli.ts` — `renown algebra` (+ writes `src/index.ts` `[ADR-0008]`)

`renown algebra <expr | -> [--ast] [--root <path>] [--db <path>] [--under <prefix>] [--json]`

Root package export `runCli(argv, env)` (argv = `["algebra", ...]`, r1 §2.1.2 seam).
Positional `-` reads stdin. `--ast` declares the input is `renown-algebra/1` JSON;
otherwise infix. `--root` walk-up default as m2 query (not indexed → RX003 semantics,
exit 2; surfaced as RA-wrapped message). Exit codes: `0` evaluated (even with zero
matches) · `1` never (algebra reports no findings) · `2` usage/parse/environment.

**Envelope `renown-algebra-result/1` (FROZEN at R2 close):**

```jsonc
{ "ok": true, "schema": "renown-algebra-result/1",
  "plan": { "fragment": "monotone" /* | "terminal" */, "ast": { /* renown-algebra/1, always echoed — infix users see the API form */ },
            "leaves": [ { "index": 0, "op": "exact", "lexeme": "deadpan" } ] },
  "matches": [ { "sequenceId": "…", "span": SpanOut,
      "contributions": [ { "leaf": 0, "occurrence": OccurrenceHit, "source": "…" } ] } ],
  "coverage": { "confidence": { "declaredNames": ["…"], "undeclaredNamesSeen": ["…"] } },
  "corpus": { "documents": 0, "failed": 0 } }
// failure: { "ok": false, "schema": "renown-algebra-result/1", "errors": [ { "code": "RA002", "message": "…", "offset": 12 } ] }
```

Non-`--json` output is a human table (unpinned) plus a one-line
`fragment: monotone|terminal` header (the G7 report is not optional).

**Hard separation law (I15, extensions §5/§6):** no similarity, embedding, or judge
construct exists in this AST, this grammar, or this package. Hybrid retrieval is an
*outer pipeline* (§4.3.5); conformance asserts the schema admits no such node.

---

## 2. `@soverain/renown-identity` — versioned identity

The conceptual spine is implementation-plan §1: identity is **definitional, by
construction** — strict within `(handle, identity-class, informed use)`, graded across
class boundaries, measurable by audit. Four mechanisms: single source of definition
(cards + lock), write-time serving with receipts (R3 writes; R2 pins the shape and
reads it honestly), write-time binding (git history × card history), and edit-kind
discipline (semver for meaning). Judgments are annotations, never source edits.

### 2.1 `src/cards.ts` — entity cards + `.renown/lock.json` (2 subtasks)

**Cards are ordinary renown documents** at the registry-declared path (convention
`entities/<handle>.rn`, markdown host). They index like any corpus file; identity adds a
*reading* of their structure, validated on top of an ordinary successful
parse + RN006 check. Canonical card layout (extensions §1.2, **normalized to the frozen
grammar: modifier immediately after the name, one meta-tree after it** — the proposal's
informal `same-as(x)[p]` spellings are not grammar-valid and are pinned here in
corrected form, recorded in ADR-0008):

```renown
# e_acme-corp

Current definition:
{<Acme Corporation, the US industrial holding company headquartered in
Toledo, post-2024 restructuring. ^def-v2(active)>}

History:
{<Acme Corporation, the industrial conglomerate including the EU subsidiary.
^def-v1(superseded_by(def-v2),edit(narrow),
        drift(scope-narrowed[0.8](judge(model-x_2026-08),
              basis(eu-subsidiary-divested))))>}

Judgments:
{<Relation to the EU spin-off. ^same-as[0.35](e_acme-corp-eu,
    basis(shared-name-only),judge(model-x_2026-08))>}
{<Successor scope. ^split-into(e_acme-corp-us,e_acme-corp-eu,effective(def-v2))>}
{<Raw use at notes/q3.md#b210-224. ^binds[0.9](def-v1,judge(model-x_2026-08))>}
```

**Card structure rules** (violations are `CardFinding`s with pinned kinds, §2.2.6; the
prose text and section headings are unpinned — only the tag structure is read):

1. **Version sequences.** Every sequence carrying a written `def-v<N>` tag (N a positive
   integer, no leading zeros) is a definition version; versions must be exactly
   `def-v1..def-vN` contiguous. The definition text of a version = its sequence value.
2. **Active marker.** Exactly one version carries the meta atom `active` in its
   `def-vN` meta-tree — unless the handle is frozen (rule 5), in which case exactly
   zero. Every non-active, non-latest-of-frozen version carries
   `superseded_by(def-v{K+1})` — supersession is always by the immediate successor
   (append-only chain).
3. **Edit-kind record** (§2.2): every superseded version's meta-tree carries exactly one
   `edit(<kind>)` with `<kind>` ∈ `clarify|narrow|widen|split|merge`, and — when kind ≠
   `clarify` — at least one `drift(…)` subtree whose child is a declared drift-kind tag
   (§2.8) with a scalar likelihood and a `judge(…)` child.
4. **Identity classes.** A class is a maximal run of versions connected by `clarify`
   edits. A class is labeled by the version atom of its **earliest member** (stable
   under append): with `v1 --clarify→ v2 --narrow→ v3`, classes are
   `def-v1 = {def-v1, def-v2}` and `def-v3 = {def-v3}`.
5. **Handle-level judgments** (sequences in tag terms): `same-as[p](<target-handle>,
   …provenance)` — target = first child, a declared handle; `split-into(<h1>,<h2>,…,
   effective(def-vN))` (≥ 2 declared handles, then one `effective`); `merged-into(<h>,
   effective(def-vN))`; `binds[p](def-vN, judge(…))` — per-occurrence judgment for raw
   uses, whose subject occurrence id is written in the sequence **prose** as the literal
   `<path>#b<start>-<end>` (occurrence ids are not valid atoms — the audit extracts it
   with the pinned pattern `/\S+#b\d+-\d+/`). **frozen(H)** ⇔ the card contains ≥ 1
   `split-into`/`merged-into` judgment.
6. All graded judgments carry scalar modifiers on the §2.8 declared dimensions (RN006
   enforces domains and `required`); provenance rides `judge(…)`/`basis(…)` children.

**`.renown/lock.json` — `renown-lock/1` (FROZEN at R2 close):**

```jsonc
{ "schema": "renown-lock/1",
  "registryDigest": "<environmentDigest of the effective environment>",   // the registry epoch
  "handles": { "<handle>": {
      "card": "entities/e_acme-corp.rn",
      "cardSha256": "<lowercase hex of the card bytes>",
      "activeVersion": "def-v2",              // null when frozen
      "versions": 2,
      "classes": [ { "label": "def-v1", "members": ["def-v1", "def-v2"] } ],
      "frozen": false } } }
```

Pins: canonical JSON (sorted keys, LF-terminated single object, 2-space indent is
**not** used — single line like every canonical form in this repo); **no timestamps**
— `lock.json` is a pure function of (card bytes, effective environment), so `refresh`
is idempotent and the file is git-diff-quiet. Handles = every entity + proposition
declaration in the effective environment. A declared handle with no card file gets
`cardSha256: null, activeVersion: null, versions: 0, classes: [], frozen: false` (and a
`handle-without-card` finding, §2.2.6).

Surface (pure except the two named IO helpers):

```ts
export interface EntityCard { readonly handle: RagName; readonly path: string; readonly sha256: string;
  readonly versions: readonly DefinitionVersion[]; readonly classes: readonly IdentityClass[];
  readonly sameAs: readonly SameAsJudgment[]; readonly splitInto: SplitJudgment | null;
  readonly mergedInto: MergeJudgment | null; readonly binds: readonly BindsJudgment[]; readonly frozen: boolean; }
export interface DefinitionVersion { readonly n: number; readonly atom: string; readonly text: string;
  readonly sequenceId: string; readonly active: boolean; readonly supersededBy: number | null;
  readonly editKind: EditKind | null; readonly drift: readonly DriftAnnotation[]; }
export type EditKind = "clarify" | "narrow" | "widen" | "split" | "merge";
export interface DriftAnnotation { readonly kind: string; readonly likelihood: string /* canonical decimal */;
  readonly judge: string | null; readonly basis: string | null; }
export type CardOutcome = { readonly ok: true; readonly card: EntityCard; readonly findings: readonly CardFinding[] }
  | { readonly ok: false; readonly findings: readonly CardFinding[] };   // ok:true may still carry warning-grade findings
export function readCard(source: string, path: string, handle: RagName, environment: RegistryEnvironment): CardOutcome;
export function scaffoldCardSource(handle: RagName, kind: string | null): string;  // template: title + one def-v1(active) placeholder definition
export function computeLock(cards: readonly CardOutcome[], environment: RegistryEnvironment): LockFile;  // pure
export function encodeLock(lock: LockFile): string;                                // canonical bytes
export function parseLock(text: string): LockOutcome;                              // arktype; RI004
export function readLockFile(corpusRoot: string): LockOutcome | null;              // null = absent
export function writeLockFile(corpusRoot: string, lock: LockFile): void;           // .renown/lock.json, mkdir -p
```

### 2.2 `src/edits.ts` — edit-kind lint (semver for meaning)

```ts
export interface LintOptions { readonly corpusRoot: string; readonly environment: RegistryEnvironment;
  readonly cards: readonly CardOutcome[]; readonly lock: LockFile | null; readonly git: GitHistory | null;
  readonly occurrences: readonly HandleOccurrence[]; }   // handle occurrences from the index, supplied by the CLI
export interface LintReport { readonly findings: readonly CardFinding[]; readonly errorCount: number; readonly warningCount: number; }
export function lintIdentity(options: LintOptions): LintReport;   // pure given its inputs
```

**Finding kinds (closed set; each `{ kind, severity: "error" | "warning", handle,
path, span | null, message }`):**

| kind | severity | fires when |
|---|---|---|
| `unclassified-edit` | error | a superseded version has zero or multiple `edit(…)` records |
| `missing-drift` | error | edit kind ∈ `narrow|widen|split|merge` and no valid `drift(…)` subtree (declared kind tag + scalar likelihood + `judge(…)` child) on the superseded version |
| `bad-supersession` | error | non-contiguous versions, supersession target not the successor, zero/multiple `active` on an unfrozen handle, any `active` on a frozen handle |
| `split-without-freeze` | error | edit kind `split`/`merge` on the latest supersession but no `split-into`/`merged-into` judgment on the card |
| `frozen-handle-use` | error | rule below |
| `invalid-pin` | error | an occurrence's `(def-vN)` pin names a version the card does not have |
| `handle-without-card` | error | declared handle whose card file is missing/unreadable |
| `card-without-declaration` | warning | a file under `entities/` parses as a card for an undeclared handle |
| `stale-lock` | warning | `lock.json` exists and its `registryDigest` or any `cardSha256` mismatches the current state |
| `vocabulary-missing` | warning | the effective environment lacks any §2.8 declaration (drift lint then degrades: `missing-drift` cannot check RN006-declared shapes and says so) |

**The freeze rule** (implementation-plan §1.2.4 — split/merge freezes the handle; new
uses lint): a corpus occurrence of a frozen handle (outside its own card) is a
`frozen-handle-use` **unless** (a) git is available and its introduction commit
(§2.3.2) is ancestor-or-equal of the freeze commit — the oldest commit in the card's
history whose card content contains the split/merge judgment — or (b) git is
unavailable and the occurrence carries an explicit `(def-vN)` pin. No-git corpora
therefore quarantine every unpinned use of a frozen handle — the honest degradation.

Exit-code law for every linting verb (§2.5): `0` no findings · `1` ≥ 1 finding
(errors or warnings present, itemized) · `2` operational failure.

### 2.3 `src/binding.ts` — write-time binding resolver

**`binding(occ) = the definition version active when the occurrence was introduced`,**
resolved from git history, overridable by explicit pins, honest when unresolvable.

**The GitHistory seam** (writ-core §1 precedent: system-git behind an injected
interface; tests build temp repos and may also inject fakes):

```ts
export interface GitCommit { readonly sha: string; readonly committedAt: string /* ISO-8601 UTC */; }
export interface GitHistory {
  repoRoot(pathInside: string): string | null;                       // nearest enclosing worktree root; null = not a repo
  blameLine(repoRoot: string, relPath: string, line: number): GitCommit | null;  // committed blame of the 1-based line; null = uncommitted/untracked
  log(repoRoot: string, relPath: string): readonly GitCommit[];      // committed history of the file, OLDEST first
  fileAtCommit(repoRoot: string, relPath: string, sha: string): string | null;   // file bytes at commit; null = absent
  isAncestor(repoRoot: string, ancestor: string, descendant: string): boolean;   // ancestor-or-equal (merge-base --is-ancestor semantics)
}
export function systemGitHistory(env: Readonly<Record<string, string | undefined>>): GitHistory;
```

`systemGitHistory` shells the system `git` binary (the package's one process-spawning
site outside §2.4's provider); any git failure other than the pinned null cases throws
RI005. Suites exercise the real implementation against **temp git repos built
programmatically** (never the host repo) and use fakes elsewhere.

**Resolution pins:**

1. **Card version history:** `firstActive(version)` = the oldest commit in
   `log(cardPath)` at which `fileAtCommit` parses as a card with that version active.
   Computed once per card per process, memoized.
2. **Introduction commit of an occurrence** = `blameLine` of the occurrence lexeme's
   `startLine`. `null` (uncommitted/worktree-only) means the occurrence is being
   written *now*.
3. **binding(occ):** explicit pin — a direct meta child of the occurrence matching
   `/^def-v[1-9][0-9]*$/` — wins outright (`basis: "pin"`; nonexistent version →
   `invalid-pin` finding and `unbound`). Else, with git: introduction commit `c`
   present → the highest-numbered version `v` with `isAncestor(firstActive(v), c)`
   (`basis: "history"`); no such version → unbound `predates-card`. `c` null → the
   lock-active version (`basis: "worktree"` — write-time binding, definitionally).
   Without git: `unbound` with reason `no-git`.

```ts
export type BindingOutcome =
  | { readonly bound: true; readonly version: string; readonly class: string; readonly basis: "history" | "pin" | "worktree" }
  | { readonly bound: false; readonly reason: "no-git" | "predates-card" | "no-versions" | "invalid-pin" };
export interface BindingResolver { resolve(occ: HandleOccurrence): BindingOutcome; }
export function createBindingResolver(options: { readonly corpusRoot: string; readonly git: GitHistory | null;
  readonly card: EntityCard | null; readonly lock: LockFile | null }): BindingResolver;
```

4. **Cache:** the resolver memoizes on `(documentPath, startByte, endByte,
   introductionCommitSha)` — in-process only. No persisted binding cache exists in R2
   (ADR-0007 §3.3: no daemon; the R3 LSP is the resident process that holds a
   long-lived resolver). `lock.json` stays small.

### 2.4 `src/judge.ts` — the judgment layer (**C4 checkpoint item**)

The judge reads one card (plus caller-supplied occurrence contexts) and may emit
**only** annotations from the declared vocabulary. The core never trusts it: output is
validated before acceptance; rejected output is reported, never applied.

**Provider seam:**

```ts
export type JudgeRequestKind = "edit-drift" | "raw-use-binds" | "same-as";
export interface JudgeRequest { readonly kind: JudgeRequestKind; readonly handle: RagName;
  readonly cardSource: string; readonly beforeText: string | null; readonly afterText: string | null; // edit-drift: superseded/new definition texts
  readonly counterpartHandle: RagName | null; readonly counterpartCardSource: string | null;          // same-as
  readonly contexts: readonly { readonly document: string; readonly excerpt: string; readonly occurrenceId: string | null }[]; }
export interface JudgeProvider { readonly id: string;    // stamped as judge(<id>) provenance requirement on output
  respond(request: JudgeRequest, prompt: string): Promise<string>; }   // returns raw renown text
export function recordedFixtureProvider(dir: string): JudgeProvider;   // id "recorded"
export function claudeCliProvider(env: Readonly<Record<string, string | undefined>>): JudgeProvider; // id "claude-cli"
export function canonicalRequestKey(request: JudgeRequest): string;    // sha256 lowercase hex of canonical JSON (sorted keys, single line)
```

Pins:

1. **Recorded fixtures are the CI default.** `recordedFixtureProvider` resolves
   `<dir>/<first-16-hex-of-canonicalRequestKey>.json` = `{ "request": {…}, "response":
   "<raw renown text>" }`; it verifies the stored request matches byte-for-byte
   (canonical JSON) and returns the response; a missing/mismatched fixture is RI006 —
   **never a network or model call**. Keying on the *request* (not the prompt) keeps
   fixtures stable across prompt-template revisions.
2. **The claude provider is interlocked:** `claudeCliProvider` shells `claude -p` with
   the rendered prompt **only when `env.RENOWN_JUDGE === "claude"`**; otherwise it
   throws RI006 before spawning anything. CI never sets that variable.
3. **The prompt template is a reviewable artifact** (C4):
   `packages/renown-identity/prompts/judge-card-diff.md`, authored by the judge task,
   with pinned required sections — the request rendered verbatim, the §2.8 vocabulary
   listed explicitly as the only permitted tags, the output-format instruction ("emit
   only renown sequences, one judgment per sequence, no prose outside sequences"), and
   the refusal instruction (emit nothing when no judgment is warranted). Its exact
   prose is frozen at C4 review, not by this contract.
4. **Validation (the acceptance gate).** `validateJudgeOutput(raw, request,
   environment)` accepts iff: (a) `raw` parses as a renown document under the markdown
   profile with a valid graph; (b) RN006-clean against the effective environment
   (which must include §2.8); (c) every tag name outside `judge(…)`/`basis(…)`
   subtrees is in the allowed table below; (d) every graded judgment carries the
   provider id inside `judge(…)`; (e) kind-specific shape — `edit-drift` emits only
   `drift(…)` subtrees for the superseded version; `raw-use-binds` only `binds[p]
   (def-vN, judge(…))` sequences whose prose names a supplied occurrence id;
   `same-as` only `same-as[p](<counterpart>, …)` sequences. Anything else →
   `{ ok: false, reasons }` (reported; RI007 carried in the envelope, exit 1).

   | Allowed outside `judge(…)`/`basis(…)` payloads | membership |
   |---|---|
   | version atoms | `/^def-v[1-9][0-9]*$/`, existing on the card |
   | structural atoms | `active, superseded_by, edit, drift, effective, split-into, merged-into, same-as, binds` |
   | edit kinds (only as child of `edit`) | `clarify, narrow, widen, split, merge` |
   | drift kinds | the six §2.8 declared tags |
   | handles | entity/proposition handles declared in the effective environment |
   | payload positions | inside `judge(…)` and `basis(…)`: any grammar-valid atoms (free provenance) |

5. **Judgments are annotations, never source edits.** With `--write`, accepted output
   is applied to the **card only**: whole sequences append to the end of the card
   (Judgments section); an accepted `edit-drift` tree is inserted into the meta-tree of
   a version that is *already* `superseded_by`-marked in the working card (completing
   the in-progress edit the lint demands). The judge never alters definition prose,
   version atoms, `active` markers, or any non-card file. Corpus documents are
   untouchable by this package everywhere.

### 2.5 `src/cli.ts` — `renown entities` + `renown judge` (2 subtasks)

Root export `runCli(argv, env)` handles verbs `entities`, `judge`, and `query` (§2.6).
Shared flags: `[--root <path>] [--db <path>] [--json]`; `--root` defaults to the m2
walk-up rule where the index is needed. Verb split: `scaffold|refresh` work from files +
registry alone (no index needed); `list|report|audit` require an indexed corpus (RX003
→ exit 2 otherwise).

- `renown entities list` — one row per declared handle: handle, kind, versions, active,
  classes, frozen, occurrence count (index). Envelope `renown-entities-list/1`.
- `renown entities scaffold` — creates missing card files from declarations
  (§2.1 `scaffoldCardSource`); **merges the §2.8 drift vocabulary into
  `<root>/renown-registry.json`** — creating the file as `renown/registry@2` when
  absent, upgrading the `schemaVersion` when it must add sections, adding only missing
  declarations, never altering or removing existing ones; an existing same-name
  declaration with a different shape is an error (never overwritten — conjunctive
  spirit). Then refreshes the lock. Envelope `renown-entities-scaffold/1` lists files
  created/registry additions. Exit 0 on success even when nothing was missing.
- `renown entities refresh` — recomputes and rewrites `.renown/lock.json` (§2.1;
  idempotent, timestamp-free). Envelope `renown-entities-refresh/1`.
- `renown entities report [--handle <h>]` — the machine-readable identity state,
  **Envelope `renown-entities-report/1` (FROZEN at R2 close — §3.3 consumes this
  shape as a file):**

```jsonc
{ "ok": true, "schema": "renown-entities-report/1",
  "bindingBasis": "git" /* | "pins-only" */,
  "handles": [ { "handle": "prop_acme-q3-ship", "card": "entities/prop_acme-q3-ship.rn",
      "frozen": false, "activeVersion": "def-v1", "versions": 1,
      "classes": [ { "label": "def-v1", "members": ["def-v1"] } ],
      "occurrences": [ { "ragId": "notes/q3.md#b210-224", "document": "notes/q3.md", "span": SpanOut,
          "binding": "def-v1" /* | null */, "basis": "history" /* | "pin" | "worktree" | null */,
          "class": "def-v1" /* | null */, "reason": null /* | "no-git" | "predates-card" | … */ } ] } ] }
```

- `renown entities audit` — the identity-strength measurement (implementation-plan
  §1.3: the strong claim holds exactly as far as these numbers say). **Envelope
  `renown-entities-audit/1` (FROZEN at R2 close):**

```jsonc
{ "ok": true, "schema": "renown-entities-audit/1",
  "receipts": { "records": 41, "malformed": 1, "files": 3 } /* | null when .renown/receipts/ is absent */,
  "informedUseRate": 0.62 /* | null when receipts null — never 0-by-default */,
  "note": "no receipts recorded (write-time service not yet in use)" /* present iff receipts null */,
  "rawUses": { "count": 12, "judged": 3, "backlog": [ { "ragId": "…", "document": "…", "handle": "…" } ] },
  "unclassifiedEdits": 0, "frozenHandleViolations": 0, "findings": [ /* the §2.2.6 records, sorted */ ] }
```

  Pins: **honest residual** — with no `.renown/receipts/` directory the audit reports
  `receipts: null`, `informedUseRate: null`, and the pinned note; it never fabricates a
  rate (pre-R3 this is the permanent state). An occurrence is **informed** iff ≥ 1
  well-formed receipt matches its handle and document, preferring span containment when
  the receipt carries a span (§2.7) — the join is document-grained without spans, and
  the audit says which grain it used (`"joinGrain": "span" | "document"` per handle
  block). Malformed receipt lines are counted, skipped, never fatal. A raw use is an
  occurrence that is not informed; it leaves the backlog when a `binds` judgment names
  its occurrence id (§2.1.5). Exit `1` iff any error-grade finding or
  frozen-handle-violation exists; else 0.
- `renown judge <handle> [--kind edit-drift|raw-use-binds|same-as] [--against <handle>]
  [--contexts <file>] [--provider recorded|claude] [--fixtures <dir>] [--write]` —
  builds the JudgeRequest from the card/lock/index state, runs the provider, validates
  (§2.4.4), prints proposed annotations, applies them only under `--write` (§2.4.5).
  Envelope `renown-judge/1`:
  `{ "ok": true, "schema": "renown-judge/1", "handle": "…", "kind": "…",
  "provider": "recorded", "accepted": true, "annotations": ["<renown text>"],
  "rejections": [], "written": false }`. Exit: `0` accepted (or nothing emitted) · `1`
  output rejected (RI007 itemized) · `2` operational.

### 2.6 `src/expand.ts` — query integration (+ writes `src/index.ts` `[ADR-0008]`)

R1 pinned the seam (r1 §2.1.6): when `--expand-same-as <p>` or `--identity-class <c>`
appears, the router delegates the **whole invocation** —
`runCli(["query", ...argvAfterVerb], env)` — here. This module implements that verb.

1. **Base fidelity.** The invocation minus the identity flags is executed against the
   exported m2 surface (`parseSelector`, `queryWritten`/`queryScope`,
   `inspectOccurrence`/`inspectReverse`) and rendered into exactly the m2 §2.5 `--json`
   object; conformance cross-checks it byte-equal to the native router's output for the
   same flagless invocation.
2. **`--expand-same-as <p>`**: `p` = canonical decimal in `[0,1]` (else usage, exit 2).
   Requires the selector to be an exact name selector on a declared handle (else
   RI008, exit 2 — expansion is defined only for handle queries). Expansion set = the
   queried handle plus every handle reachable by **one** `same-as` edge with likelihood
   ≥ `p`; edges are read from all cards, in both directions (the judgment lives on one
   card; symmetry is a read rule). Competing judgments for one pair are **never
   pooled** (G15): the edge exists iff any single judgment clears `p`, and every
   clearing judgment is itemized. Transitive closure is deliberately excluded in v1
   (recorded fence). The base query runs once per handle in the set; results merge
   under the m2 ordering.
3. **`--identity-class <def-vN>`**: valid only with `--written`/`--scope` and an exact
   single-handle selector; `<def-vN>` must be a class label on that handle's card.
   Matches are filtered to occurrences whose binding (§2.3) lands in the class;
   occurrences with unbound outcomes are **excluded and counted**, never silently
   dropped. The two identity flags are mutually exclusive in R2 (usage error —
   class labels are per-handle; expansion crosses handles).
4. **Envelope `renown-identity-query/1` (FROZEN at R2 close):**

```jsonc
{ "ok": true, "schema": "renown-identity-query/1",
  "base": { /* the m2 §2.5 query --json object, verbatim shape */ },
  "identity": {
    "bindingBasis": "git" /* | "pins-only" */,
    "expansions": [ { "from": "e_acme-corp", "to": "e_acme-corp-us", "likelihood": "0.85",
        "judge": "model-x_2026-08", "basis": null, "card": "entities/e_acme-corp.rn" } ],
    "classFilter": { "handle": "e_acme-corp", "class": "def-v1", "excludedUnbound": 2 } /* | null */ } }
```

Without `--json` the human output is unpinned but must itemize expansions (extensions
§1.4's "result reports: expanded via …" is a product requirement).

### 2.7 Receipts — `renown-receipt/1` (R3 writes; R2 defines and reads)

One JSON object per line, in any `*.jsonl` file under `.renown/receipts/` (R3 chooses
file granularity; R2's reader contract is "every line of every `*.jsonl` there").
**Record shape (FROZEN at R2 close):**

```jsonc
{ "schema": "renown-receipt/1",
  "servedAt": "2026-08-12T00:00:00Z",       // when (ISO-8601 UTC) — excluded from determinism assertions
  "channel": "lsp" /* | "mcp" */,           // which write-time surface served it
  "writer": "<opaque session/agent id>",    // who
  "handle": "e_acme-corp",                  // rag-name grammar
  "defVersion": "def-v2",                   // the version served (lock-active at serve time)
  "contextSha256": "<lowercase hex>",       // sha256 of the definition text served into the writer's context
  "document": "notes/q3.md",                // corpus-relative path of the use; null when unknown
  "span": { "startByte": 210, "endByte": 224 }  // where the accepted completion landed; null when unknown
}
```

arktype-validated; unknown fields reject (R3 additions require a new ADR). `document`
and `span` are nullable; everything else required. The audit join (§2.5) and the
honest-degradation rules are pinned there. R2 code **never writes** receipts.

### 2.8 The drift vocabulary — registry@2 declarations (**C4 checkpoint item**)

The vocabulary is data, not grammar: one registry@2 layer, pinned here byte-for-byte
(modulo JSON whitespace), shipped as the frozen fixture
`conformance/fixtures/renown-identity/drift-vocabulary.json` `[ADR-0008]`, exported as
`DRIFT_VOCABULARY: RegistryLayer` and `DRIFT_VOCABULARY_VERSION = "renown-drift-vocabulary@1"`,
and merged into corpora by `entities scaffold` (§2.5):

```jsonc
{ "schemaVersion": "renown/registry@2",
  "dimensions": {
    "drift-likelihood":   { "scale": "probability", "encoding": "unit", "integersOnly": false,
                            "domain": { "lo": "0", "hi": "1", "loClosed": true, "hiClosed": true }, "pool": "none" },
    "binds-likelihood":   { /* identical shape */ },
    "same-as-likelihood": { /* identical shape */ } },
  "tags": {
    "scope-narrowed":    { "dimension": "drift-likelihood", "required": true, "modifierKinds": ["scalar"] },
    "scope-widened":     { "dimension": "drift-likelihood", "required": true, "modifierKinds": ["scalar"] },
    "referent-split":    { "dimension": "drift-likelihood", "required": true, "modifierKinds": ["scalar"] },
    "referent-merged":   { "dimension": "drift-likelihood", "required": true, "modifierKinds": ["scalar"] },
    "renamed":           { "dimension": "drift-likelihood", "required": true, "modifierKinds": ["scalar"] },
    "attribute-changed": { "dimension": "drift-likelihood", "required": true, "modifierKinds": ["scalar"] },
    "binds":             { "dimension": "binds-likelihood", "required": true, "modifierKinds": ["scalar"] },
    "same-as":           { "dimension": "same-as-likelihood", "required": true, "modifierKinds": ["scalar"] } } }
```

Design notes (binding): three separate dimensions because they answer three different
questions (§5.1's "one dimension must not mean two things"); `required: true` makes
RN006 enforce "all sameness/drift is graded" mechanically (a bare `same-as` fails the
corpus); the six drift-kind tags share `drift-likelihood`, so
`dim(drift-likelihood)~[0.5,1]` finds confident drift flags across kinds (§6.6's
purpose). Structural atoms (`active`, `superseded_by`, `edit`, `drift`, `effective`,
`split-into`, `merged-into`, edit kinds, `def-vN`, judge/basis payloads) stay
**undeclared** — undeclared tags never violate (m2 §2.2.3), and their shapes are
enforced by the §2.1 card rules and §2.4.4 judge table instead.

---

## 3. `@soverain/renown-calibrate` — calibration, pooling, reports

Consumes the **JSONL form of `renown-dataset/1`** (r1 §2.5) — never the sqlite file
(the package has no sqlite dependency) — plus the effective registry via
`loadRegistryEnvironment`. Library modules take parsed rows (pure); `cli.ts` does the
file IO. Statistics are honest by construction: n everywhere, floors warned,
refusals enforced at this layer too (extensions §3.4).

### 3.1 `src/calibrate.ts` — `renown calibrate`

`renown calibrate --dimension <d> --outcome <d> [--dataset <dir>] [--root <path>]
[--bins <n>] [--min-bin-n <n>] [--group-by <meta-tag>] [--json]`

`--dataset` defaults to `.renown/dataset` (§0.3); the directory must contain a
`manifest.json` with schema `renown-dataset/1` plus the JSONL files, else RC001 exit 2.
`--root` (default cwd) locates registry layers only.

**The join (extensions §3.2, pinned mechanics):** for each **declared proposition
handle** `H` (registry `propositions` section):

1. A **prediction** = (sequence `s`, confidence occurrence `c`) where the
   `occurrences` rows of `s` (level-0: `seq_id` non-null) include an occurrence of `H`
   and `c` is a level-0 occurrence on `s` whose `dimension` column equals
   `--dimension`. Same-sequence written co-occurrence only (the extensions §3.2 shape);
   meta-tag placements of the dimension are counted in `excluded.metaTagUses` and
   reported, not joined (v1 fence, visible).
2. An **outcome** = same pattern with `--outcome`. A proposition resolves when all its
   outcome values are equal after canonicalization; conflicting values → `conflicted`;
   none → `unresolved`; values outside `{0,1}` → `nonBinary`. Only resolved binary
   propositions score.
3. `--dimension` must resolve to a declared dimension with scale `probability` (RC002
   otherwise — calibration is licensed by that scale alone, §5.2). Percent encoding is
   divided by 100 for the statistics — a *declared* conversion, reported as
   `"encoding": "percent"`, never silent (G14 is about undeclared rescaling).
   Interval/set-modified predictions never score (no midpoint invention — I15);
   they are counted in `excluded.nonScalarPredictions`.

**Metrics** (float64; samples sorted by `(document, source_lo)` before every
accumulation — pinned summation order = deterministic floats): reliability bins
(default 10 equal-width over [0,1]; a value equal to a boundary goes to the upper bin,
1 to the last), per-bin `n`/mean-predicted/observed frequency, `belowFloor` flag when
`n < --min-bin-n` (default 10); Brier = mean squared error; log loss (natural log) —
**when any term is infinite (a 0/1 prediction wrong), `logLoss` is `null` and
`logLossInfinite` counts the offenders; never clamp** (§5.3: the infinities stay
external); ECE = Σ (n_b/N)·|observed_b − meanPredicted_b|.

`--group-by <meta-tag>`: the group key of a prediction = the name of the **first
child** of the named meta-tag on the confidence occurrence (`judge(model-x)` →
`model-x`); missing → group `"(ungrouped)"`. The **provenance-doctrine lint** reports
`missing`/`bare` (tag without child)/`multiChild` counts so a corpus sees whether it
actually follows its doctrine.

**Envelope `renown-calibrate/1` (FROZEN at R2 close):**

```jsonc
{ "ok": true, "schema": "renown-calibrate/1",
  "dimension": "confidence", "outcome": "outcome", "encoding": "unit",
  "propositions": { "declared": 4, "resolved": 3, "unresolved": 1, "conflicted": 0, "nonBinary": 0 },
  "samples": 17, "excluded": { "nonScalarPredictions": 1, "metaTagUses": 0 },
  "bins": [ { "lo": "0", "hi": "0.1", "n": 2, "meanPredicted": 0.05, "observed": 0.0, "belowFloor": true } ],
  "brier": 0.19, "logLoss": 0.52, "logLossInfinite": 0, "ece": 0.08, "minBinN": 10,
  "groups": null /* | { "<key>": { …the samples/bins/brier/… block per group… } } */,
  "doctrineLint": null /* | { "groupBy": "judge", "missing": 2, "bare": 0, "multiChild": 0 } */ }
```

Exit: `0` computed · `1` computed with warnings (any `belowFloor`, `conflicted`,
`nonBinary`, or doctrine-lint hit — itemized) · `2` RC-class failure. Library:
`export function calibrate(rows: DatasetRows, environment: RegistryEnvironment,
options: CalibrateOptions): CalibrateOutcome;` (pure).

### 3.2 `src/pool.ts` — `renown pool` (declared reductions only)

`renown pool --policy <name> [--dataset <dir>] [--root <path>] [--json]`

1. **Only registry-declared pool-policies execute.** `--policy` must name a
   `poolPolicies` entry in the effective environment; anything else — an undeclared
   name, or ad-hoc dimension/reduction flags (none exist) — is the pinned refusal
   RC003, exit 2. The r1 §1.3 merge law already guarantees the policy's `reduction`
   equals its dimension's effective `pool`.
2. Scope: per declared **proposition handle**, over the same co-written level-0 join as
   §3.1.1 with the policy's dimension; scalar values only (interval/set occurrences
   are itemized as unpoolable, never averaged). **No cross-proposition aggregation
   exists** (extensions §3.4).
3. Reductions: `max` by `compareDecimal`; `sum` by **exact decimal string arithmetic**
   (hand-rolled fixed-point addition over canonical decimals — no floats anywhere in a
   pooled value); `none` never reaches execution (a policy with reduction `none` is
   RC003 — declaring it is legal, running it is refusing).
4. **The pooled value always accompanies the full multiset with provenance (I12/G15),
   and the named independence policy is in the output**:

```jsonc
{ "ok": true, "schema": "renown-pool/1", "policy": "evidence-sum",
  "dimension": "evidence", "reduction": "sum",
  "independence": "independent-sources-assumed",
  "handles": [ { "handle": "prop_acme-q3-ship", "pooled": "3.5",
      "values": [ { "value": "1.5", "occurrence": "notes/a.md#b10-30", "document": "notes/a.md" } ],
      "unpoolable": [] } ] }
```

`renown-pool/1` FROZEN at R2 close. Exit `0`/`2` (pool emits no findings).

### 3.3 `src/reports.ts` — `renown report` (+ writes `src/index.ts` `[ADR-0008]`)

`renown report <review-queue | unresolved-propositions | calibration> …` — one envelope
`renown-report/1` (FROZEN at R2 close), discriminated on `"report"`.

1. **`review-queue`** — the canned dangerous-quadrant query:
   `--confidence-dimension <d> [--max-confidence <v>=0.5] [--salience-dimension <d>]
   [--min-salience <v>]`. Rows = level-0 occurrences on the confidence dimension with
   scalar ≤ max (post-encoding), joined (same sequence) to salience values when a
   salience dimension is given; sorted `(salience desc NULLS LAST, confidence asc,
   document, source_lo)`.
2. **`unresolved-propositions`** — declared proposition handles partitioned into
   `unresolved` (predictions, no outcome), `conflicted`, `unused` (declared, no
   occurrences); doubles as the resolution work-queue (extensions §3.4).
3. **`calibration`** — drift-segmented calibration:
   `renown report calibration --dimension <d> --outcome <d> [--segments <file>] [...§3.1 flags]`.
   `--segments` takes a **file containing a `renown-entities-report/1` envelope**
   (§2.5) — produced by `renown entities report --json`; schema-validated (RC004 on
   mismatch). When present: each prediction sample is assigned the identity class of
   its proposition-handle occurrence (`ragId` join into the segments file); the §3.1
   metric block is computed per `(handle, class)` segment, plus an `"unbound"` segment
   for samples whose occurrence has no class; `"segmentation": "identity-class"`.
   When absent: one plain block, `"segmentation": "none"`, and the pinned honest label
   `"note": "no identity data supplied — plain calibration"`. **This is the whole
   coupling to the identity stream: a pinned envelope consumed as a file. The package
   never imports renown-identity**; segmentation ships and works in R2 regardless of
   identity timing (fixture segments in its own suite; the live join runs in the §6.2.2
   fan-in).

Exit codes: `0` · `1` (report-specific warnings: below-floor bins, conflicted
propositions) · `2` RC-class.

---

## 4. `@soverain/renown-embed` — adapter manifest, cache, hybrid retrieval

Nondeterminism quarantine (extensions §5): everything here is stamped with the adapter
identity, lives outside the deterministic core, and **never enters algebra semantics**.
The R2 reference adapter is itself deterministic, so CI is hermetic.

### 4.1 `src/manifest.ts` — `renown-embed/1` + the reference embedder (2 subtasks; **C4 checkpoint item**)

**Manifest schema `renown-embed/1` (FROZEN at R2 close):**

```jsonc
{ "adapter": "renown-embed/1",
  "name": "char-ngram",                        // must equal its registry adapters key (r1 §1.1 grammar)
  "model": { "id": "soverain-char-ngram", "version": "1", "dim": 256 },
  "atom_text": "verbatim",                     // the only v1 value: an atom embeds as one phrase, never decomposed (G13)
  "weights": { "default": "presence",          // ω per declared dimension, §8.3
               "<dimension>": "presence" /* | "value" */ },
  "intervals": "exclude" /* | "midpoint" */,   // declared, never implied
  "sets":      "exclude" /* | "midpoint" */,
  "meta_trees": "ignore",                      // only v1 value — matches bag(v); tree kernels are a later adapter version
  "fusion": "rrf" }                            // only v1 value
```

Validation (arktype; unknown fields reject; RE001): `atom_text`/`meta_trees`/`fusion`
admit only their pinned v1 values. `validateManifestAgainstEnvironment` additionally
requires every non-`default` weights key to be a declared dimension, and `"value"` mode
only on dimensions whose scale ∈ {`probability`, `ratio`} (§5.2's licensing table —
nominal/ordinal/ordered-identifier values never become weights; §8.3's "a year is not
an attention weight" is enforced, RE001).

**ω (bag weights), pinned:** for each level-0 inherited pair of a sequence (full
multiset — repeats count, I12): mode `presence` → weight 1 regardless of modifier;
mode `value` → scalar = its numeric value (percent-encoded probability ÷ 100, the
declared conversion), bare = 1, interval/set = per the `intervals`/`sets` policy
(`exclude` → weight 0, i.e. skipped; `midpoint` → interval midpoint / arithmetic mean
of set members). The bag vector is `E#(x(v)) = Σ ω(r)·E(name(r))` (§8.2–§8.3 verbatim —
the caller-supplied interpretation homomorphism, here supplied by the manifest).

**The reference adapter (pinned byte-exactly; the C4 pin):** model id
`"soverain-char-ngram"`, version `"1"`, dim `256`. `charNgramVector(text, dim)`:

1. Bytes = UTF-8 encoding of `"" + text + ""` (sentinels 0x02/0x03 make
   boundary trigrams distinct). Spelled precisely: the prefix sentinel is U+0002 (STX)
   and the suffix sentinel is U+0003 (ETX); implementations concatenate `""`,
   the text, `""` (the backticked string above contains the literal control
   bytes and renders invisibly).
2. For every contiguous 3-byte window: `h = FNV1a32(window)` (offset 2166136261, prime
   16777619, unsigned 32-bit, standard byte loop); bucket = `h % dim`; sign = `+1` when
   `(h & 0x80000000) === 0`, else `−1`; accumulate sign into `vec[bucket]` (the signed
   hashing trick).
3. L2-normalize in float64 (a non-empty text always yields ≥ 1 trigram, so the norm is
   nonzero).

No network, no model download, no randomness; identical bytes on every platform and
runtime (IEEE-754 correctly-rounded ops in a pinned sequence). This genuinely makes
`buyers_regret`/`buyers-remorse` near neighbors (shared trigrams) — the §6.1 planted
pair works for real. Provider seam for future real models:

```ts
export const CHAR_NGRAM_MODEL_ID: "soverain-char-ngram";
export function charNgramVector(text: string, dim: number): Float64Array;   // THE pin
export function cosine(a: Float64Array, b: Float64Array): number;
export interface EmbeddingProvider { readonly modelId: string; embed(texts: readonly string[]): Promise<readonly Float64Array[]>; }
export function providerFor(manifest: EmbedManifest): EmbeddingProvider | null;  // built-in char-ngram only in R2; null → RE003
export function parseManifest(text: string): ManifestOutcome;
export function validateManifestAgainstEnvironment(m: EmbedManifest, env: RegistryEnvironment): ManifestOutcome;
export function bagWeights(pairs: readonly InheritedPairRow[], m: EmbedManifest, env: RegistryEnvironment): readonly WeightedAtom[];
```

### 4.2 `src/cache.ts` — content-addressed embedding cache

SQLite via soverain-sqlite at `.renown/cache/embeddings/<adapter-name>.db`
(`openDatabase` with `create: true`; its own migration set, `user_version` 1; a db
written by newer code fails closed as RE004 wrapping SQ004):

```sql
CREATE TABLE atom_vectors (
  adapter_version TEXT NOT NULL, atom TEXT NOT NULL, vec BLOB NOT NULL,
  PRIMARY KEY (adapter_version, atom));
CREATE TABLE sequence_vectors (
  adapter_version TEXT NOT NULL, seq_hash TEXT NOT NULL, decl_hash TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('bag','prose')), sequence_id TEXT NOT NULL,
  vec BLOB NOT NULL,
  PRIMARY KEY (adapter_version, seq_hash, decl_hash, channel));
```

Pins:

1. `adapter_version` = `"<model.id>/<model.version>/<dim>"`. A model bump changes the
   key — everything under the old version stays valid for reproducing old results
   (extensions §2.3), and stale rows are inert, not deleted.
2. **Atom vectors** keyed `(adapter-version, atom-string)` — the exact spelling (G13).
3. **Sequence vectors** keyed `(adapter-version, sequence-content-hash,
   ω-relevant-declaration-hash, channel)`:
   - `seq_hash` (channel `bag`) = sha256 of the canonical JSON array of the sequence's
     full-pair multiset as sorted `exactKey(name, modifier)` strings (repeats
     preserved, lexicographic); (channel `prose`) = sha256 of the sequence value bytes.
   - `decl_hash` = sha256 of the canonical JSON of `{ weights, intervals, sets }` from
     the manifest **plus** the sorted list of `(tagName, dimension, scale, encoding)`
     for the declared tags *whose names occur in that sequence's full multiset* — so a
     registry edit invalidates **exactly the affected sequences** (extensions §2.3);
     for an all-`presence` manifest the declaration list is empty and only manifest
     bytes matter.
4. BLOB = the Float64Array's bytes, little-endian, length 8·dim (pinned; conformance
   round-trips it on both runtimes).
5. Retrieval is **pure-TS brute-force cosine** over the cached vectors. sqlite-vec is
   declined (§0.1); the structure (one vector row per sequence/channel) is
   ANN-swappable later without a schema break.

```ts
export interface EmbeddingCache { readonly path: string;
  atomVector(adapterVersion: string, atom: string, compute: () => Float64Array): Float64Array;
  sequenceVector(key: SequenceVectorKey, compute: () => Float64Array): Float64Array;
  allSequenceVectors(adapterVersion: string, channel: "bag" | "prose"): readonly StoredVector[];
  close(): void; }
export function openEmbeddingCache(corpusRoot: string, adapterName: string): EmbeddingCache;
```

### 4.3 `src/similar.ts` — `renown similar` (2 subtasks; + writes `src/index.ts` `[ADR-0008]`)

`renown similar <text | -> [--like <sequenceId>] [--adapter <name>] [--k <n>=10]
[--channel bag|prose|both] [--filter - | --filter <file>] [--near-atoms]
[--epsilon <e>=0.4] [--root <path>] [--db <path>] [--json]`

1. **Adapter resolution:** `--adapter` names a registry `adapters` entry → its
   corpus-relative manifest loads and validates (§4.1). Default: the sole declared
   adapter; zero declared → RE002 with the remedial message; several → `--adapter`
   required. A manifest whose `model.id` has no provider → RE003.
2. **Two channels, one fusion (extensions §2.2):** channel `bag` ranks by cosine
   between the query vector and each sequence's `E#(bag(v))` under ω; channel `prose`
   by cosine against the embedded **compiled sequence text** (the stored sequence
   `value` — already stripped prose). Query side: positional text (or `-` = stdin)
   embeds once with the adapter (query-by-example); `--like <sequenceId>` uses that
   sequence's own stored vectors as the query. Sequence universe = non-virtual
   sequences of ok documents (I13), read from the index (`handle.db`, m2 §2.1 schema);
   vectors go through the §4.2 cache.
3. **Fusion = RRF, pinned:** `score(s) = Σ_channels 1/(60 + rank_c(s))`, ranks 1-based
   over the full channel ordering; k₀ = 60. Ties: `(score desc, path asc, startByte
   asc)`. `--channel bag|prose` skips fusion (single-channel ranks).
4. **Prefilter = the outer pipeline** (extensions §6's trap, kept outside): `--filter`
   reads either a newline-separated sequence-id list or a `renown-algebra-result/1`
   envelope (auto-detected by a leading `{`; ids = its matches' sequenceIds) — so
   `renown algebra '…' --json | renown similar --filter - '<text>'` composes. The
   filter restricts the candidate universe before ranking; `filtered` in the envelope
   records the candidate count. Malformed filter input → RE005.
5. **Every result stamped** with the adapter name + model id/version/dim (I15 in
   practice: similarities are never presentable as matches). **Envelope
   `renown-similar/1` (FROZEN at R2 close):**

```jsonc
{ "ok": true, "schema": "renown-similar/1",
  "adapter": { "name": "char-ngram", "model": { "id": "soverain-char-ngram", "version": "1", "dim": 256 } },
  "query": { "kind": "text" /* | "example" */, "value": "…" /* | sequenceId */ },
  "channels": ["bag", "prose"], "filtered": null /* | n */,
  "results": [ { "sequenceId": "…", "span": SpanOut, "score": 0.03226,
      "ranks": { "bag": 3, "prose": 1 }, "cosine": { "bag": 0.82, "prose": 0.91 } } ] }
```

6. **Near-atom report** (the anti-fragmentation lint): `--near-atoms` ranks all
   distinct occurrence-name pairs in the corpus by cosine distance between their atom
   vectors; pairs with distance ≤ ε (default 0.4) are reported, sorted `(distance asc,
   a asc)` with `a < b` lexicographic. **Envelope `renown-near-atoms/1` (FROZEN):**
   `{ "ok": true, "schema": "renown-near-atoms/1", "adapter": {…}, "epsilon": 0.4,
   "pairs": [ { "a": "buyers-remorse", "b": "buyers_regret", "cosineDistance": 0.18 } ] }`.
   Exit `1` when any pair reports (it is a lint), else 0.
7. **Hard separation:** `similar` never appears inside algebra expressions and `query`
   never returns similarities — the CLI/API boundary of extensions §2.2 is a contract
   law, conformance-asserted from both sides (§1.5, §6.2.1).

---

## 5. Error codes (one class per package, m1 §0 style)

**RA — `@soverain/renown-algebra`** (`RenownAlgebraError`; `RaIssue = { code, message,
offset? }`):

| Code | Meaning |
|---|---|
| RA001 | invalid AST document (shape/schema/non-canonical decimal) |
| RA002 | infix syntax error (carries `offset`) |
| RA003 | invalid selector leaf at evaluation (interval on nominal dimension — the RX004 conditions) |
| RA004 | invalid dataset for the SQL oracle (missing tables / wrong schema) |
| RA005 | internal invariant violation (a bug; thrown, never a user outcome) |

**RI — `@soverain/renown-identity`** (`RenownIdentityError`):

| Code | Meaning |
|---|---|
| RI001 | handle not declared in the effective environment |
| RI002 | card unreadable or failed parse/RN006 (findings carried) |
| RI003 | card structure invalid where a valid card is required (findings carried) |
| RI004 | lockfile malformed |
| RI005 | git invocation failed unexpectedly (not the pinned null cases) |
| RI006 | judge provider unavailable (missing/mismatched fixture; claude without `RENOWN_JUDGE=claude`) |
| RI007 | judge output rejected by validation (reported in envelope; exit 1, never thrown) |
| RI008 | invalid identity-flag usage (bad `p`, both flags, non-handle selector, unknown class) |

**RC — `@soverain/renown-calibrate`** (`RenownCalibrateError`):

| Code | Meaning |
|---|---|
| RC001 | dataset missing/invalid (`manifest.json` absent or not `renown-dataset/1`) |
| RC002 | dimension not declared or not licensed (calibration on non-probability scale) |
| RC003 | pool refusal (undeclared policy name, or reduction `none`) |
| RC004 | segments file invalid (not `renown-entities-report/1`) |
| RC005 | internal invariant violation |

**RE — `@soverain/renown-embed`** (`RenownEmbedError`):

| Code | Meaning |
|---|---|
| RE001 | manifest invalid (shape, v1 value, licensing against the environment) |
| RE002 | adapter not declared / ambiguous default |
| RE003 | no provider for the manifest's model id |
| RE004 | cache database unusable (wraps SQ004 fail-closed) |
| RE005 | invalid `--filter` input |
| RE006 | internal invariant violation |

CLI failure envelopes are uniform:
`{ "ok": false, "schema": "<verb schema>", "errors": [ { "code": "…", "message": "…" } ] }`.
Exit-code law everywhere: `0` ok · `1` findings/warnings reported (lint hits, rejected
judge output, below-floor bins, near-atom pairs) · `2` usage/environment/IO/refusals.

## 6. Fixtures and conformance

### 6.1 Pre-committed fixture inputs (`[ADR-0008]`, tdd-authored at pre-dispatch)

The architect's writable formats are md/json; `.rn`/`.ts` fixture *sources* are
tdd-authored (ADR-0007 §5.1 precedent). Committed before the first R2 dispatch:

| File | Content |
|---|---|
| `conformance/fixtures/renown-identity/drift-vocabulary.json` | the §2.8 layer, byte-per-§2.8 |
| `conformance/fixtures/renown-identity/entity-corpus/` | a no-git corpus: registry@2 declaring 2 entities + 2 propositions + the vocabulary; cards exercising every §2.1 rule (clarify chain, narrow with drift, a frozen split handle, a binds judgment); docs with informed-shaped, pinned, and raw uses |
| `conformance/fixtures/renown-identity/receipts/valid.jsonl` + `mixed.jsonl` | §2.7 vectors: well-formed records; one malformed line; span-bearing and span-less records |
| `conformance/fixtures/renown-identity/judge/*.json` | recorded provider fixtures for the §6.2.2 scenarios: one accepting edit-drift response, one out-of-vocabulary response (rejection vector), one raw-use binds response |
| `conformance/fixtures/renown-algebra/expr-seeds.json` | `{ "seeds": [ints], "ciCases": 200, "maxDepth": 4 }` for the randomized differ |
| `conformance/fixtures/renown-calibrate/synthetic/` | corpus + registry with planted calibration: ≥ 3 propositions, predictions at known confidences, outcomes s.t. Brier/ECE/log-loss have hand-computed values (embedded as literals in the suite); one percent-encoded dimension; one conflicted and one unresolved proposition; a `judge(...)` doctrine for `--group-by` |
| `conformance/fixtures/renown-calibrate/segments-fixture.json` | a handwritten `renown-entities-report/1` envelope for §3.3 segmentation tests |
| `conformance/fixtures/renown-embed/char-ngram.json` | the §4.1 reference manifest, byte-per-§4.1 |
| `conformance/fixtures/renown-embed/manifest-invalid/*.json` | RE001 vectors (bad v1 values; `value` on an ordinal dimension) |
| `conformance/fixtures/renown-embed/near-corpus/` | corpus + registry planting `buyers_regret` and `buyers-remorse` on nearby sequences plus unrelated control atoms |

Computed-then-frozen by tasks (golden-vector pattern, `[ADR-0008]`):
`conformance/fixtures/renown-algebra/oracle-expected.json` (§6.2.1 first run),
`conformance/fixtures/renown-embed/char-ngram-vectors.json` (pinned atoms → exact
vector bytes, the determinism golden), judge fixtures if regenerated (new ADR).

### 6.2 Conformance suites

**§6.2.1 `conformance/renown-algebra/oracle.test.ts`** (algebra stream final task) —
indexes the m2 query corpus + the registry-v2 corpus into a temp `SOVERAIN_HOME`;
exports each with `renown export`; then: (a) the §6.7 worked example recast as algebra
(written/scope/meta forms) agrees with `queryWritten`/`queryScope`/m2 expected vectors;
(b) a fixed expression matrix — every op, `all() \ scope(…)` absence, `carrier ≡
written∘meta`, nested difference, dimension leaves with coverage — runs on **both
engines** and diffs raw sets + frontier + per-leaf contributions; (c) seeded randomized
expressions (`expr-seeds.json`; generator depth ≤ 4, leaves drawn from corpus names/
dimensions plus guaranteed misses) diff both engines every CI run; (d) fragment
classification vectors; (e) CLI subprocess: envelope schema/shape, `--ast` and infix
inputs agree, stdin `-`, exit codes; (f) the §1.5/§4.3.7 separation assertion (the AST
schema rejects any similarity-shaped node). First run freezes `oracle-expected.json`
for the fixed matrix, self-checked against (a) before freezing.

**§6.2.2 `conformance/renown-identity/scenarios.test.ts`** (identity stream final task;
**the wave fan-in**, 2 subtasks) — end-to-end scenarios in **temp git repos built
programmatically** (never fixtures-with-history, never the host repo):

1. **clarify merge** — v1 --clarify→ v2: one identity class; bindings before/after the
   edit resolve to their introduction-time versions; `--identity-class def-v1` returns
   uses of both versions.
2. **narrow separation** — a narrow edit without `drift(…)` fails lint
   (`missing-drift`); with it, classes separate and `--identity-class` filters
   correctly.
3. **split freeze** — post-freeze use lints `frozen-handle-use`; a pre-freeze
   (earlier-commit) use does not; in a no-git copy, only the pinned use survives.
4. **raw-use quarantine** — audit with the fixture receipts: informed-use rate
   computed, malformed line counted; audit without receipts: `receipts: null` +
   pinned note (the honest pre-R3 state); a `binds` judgment (recorded-provider judge
   run) clears one backlog entry.
5. **judge validation** — the out-of-vocabulary fixture is rejected (RI007, exit 1,
   card untouched); the accepting fixture applies under `--write` (append-only
   verified by byte prefix).
6. **expansion** — `query --expand-same-as` through the real router (delegation
   works end-to-end); itemized expansion; threshold excludes the 0.35 edge at 0.8.
7. **the live calibrate join** — `renown entities report --json` piped to
   `renown report calibration --segments` segments the synthetic corpus by identity
   class (the cross-stream composition proof).
8. Owns `checkpoints/r2-demo.sh` and `conformance/node-smoke-r2.mjs` (§6.3).

Calibrate and embed have no separate conformance tasks: their package suites carry the
per-module acceptance (synthetic-corpus recovery of planted Brier/ECE + pool refusal on
undeclared; embed determinism + cache invalidation + the planted
`buyers_regret`/`buyers-remorse` pair at the default ε **and** ranked nearer than every
control pair — the robust relative assertion), and the fan-in + demo exercise the
composition.

### 6.3 `checkpoints/r2-demo.sh` + `conformance/node-smoke-r2.mjs`

The demo (temp `SOVERAIN_HOME`, temp git corpus): scaffold entities + vocabulary;
index; an algebra query including `all() \ scope(…)` with the fragment header; a
narrow edit judged via recorded fixture; `entities audit` (shows the honest no-receipts
note); `export` → `calibrate` → `pool` → `report calibration --segments <(entities
report --json)`; `similar` with an algebra prefilter pipe; `--near-atoms` catching the
planted pair; `query --expand-same-as`. Exit 0. node-smoke builds all four packages
(`bunx tsc -b packages/renown-{algebra,identity,calibrate,embed}`), imports each
`dist/` root under stock Node, and performs one pure op per package (parse an infix
expression; read a card fixture; compute a Brier block from literal rows; compute a
reference vector and cosine).

## 7. Determinism pins

1. **Reference embedder:** `charNgramVector` is a pure function of (text, dim) —
   byte-identical Float64Array on every platform/runtime (§4.1 pinned op sequence);
   the frozen vector golden enforces it. Cache BLOBs are LE float64 (§4.2.4).
2. **`lock.json`** is a pure function of (card bytes, effective environment): no
   timestamps, canonical JSON, sorted keys — `refresh` is byte-idempotent.
3. **Receipts:** `servedAt` is wall-clock and excluded from every determinism
   assertion; audit outputs sort `(handle, document, startByte)`.
4. **Judge:** recorded-fixture keying = sha256 of canonical request JSON (§2.4.1);
   CI never spawns a model.
5. **Algebra:** results are order-independent set semantics with pinned output
   ordering `(path, startByte)`; native ≡ SQL-oracle is the wave's conformance
   theorem; exact decimals compared only via `compareDecimal` after widened-float
   candidacy (both engines).
6. **Calibrate/pool:** pooled values use exact decimal arithmetic (no floats);
   statistical floats accumulate in pinned `(document, source_lo)` order — same rows,
   same bytes out.
7. **RRF:** k₀ = 60; tie order `(score desc, path, startByte)`; near-atom order
   `(distance, a)` with `a < b`.
8. **Envelope freeze:** every schema string in this file — `renown-algebra/1`,
   `renown-algebra-result/1`, `renown-lock/1`, `renown-entities-{list,scaffold,refresh,report,audit}/1`,
   `renown-judge/1`, `renown-identity-query/1`, `renown-receipt/1`,
   `renown-calibrate/1`, `renown-pool/1`, `renown-report/1`, `renown-embed/1`,
   `renown-similar/1`, `renown-near-atoms/1` — freezes at R2 close (the C2 discipline
   extended); R3/R4 consume envelopes only. C4 artifacts (judge prompt §2.4.3, drift
   vocabulary §2.8, reference-adapter pin §4.1) go to the user for review at wave
   close; defaults stand unless C4 changes them (a change = new ADR).

## 8. Task → contract-section map (19 tasks; DAG in architecture.md §2.5)

| # | Stream | task.file | Contract § | Notes |
|---|---|---|---|---|
| 1 | algebra | `packages/renown-algebra/src/ast.ts` | §1.1 | manifest owner (expected: none) |
| 2 | algebra | `packages/renown-algebra/src/parse.ts` | §1.2 | |
| 3 | algebra | `packages/renown-algebra/src/eval.ts` | §1.3 | 2st (planner; evaluator+frontier) |
| 4 | algebra | `packages/renown-algebra/src/sql-oracle.ts` | §1.4 | |
| 5 | algebra | `packages/renown-algebra/src/cli.ts` | §1.5 | writes `algebra/src/index.ts` `[ADR-0008]` |
| 6 | algebra | `conformance/renown-algebra/oracle.test.ts` | §6.2.1 | freezes `oracle-expected.json` `[ADR-0008]` |
| 7 | identity | `packages/renown-identity/src/cards.ts` | §2.1 | 2st (cards; lock); manifest owner |
| 8 | identity | `packages/renown-identity/src/edits.ts` | §2.2 | |
| 9 | identity | `packages/renown-identity/src/binding.ts` | §2.3 | temp-git-repo tests |
| 10 | identity | `packages/renown-identity/src/judge.ts` | §2.4 | authors `prompts/judge-card-diff.md` (C4) |
| 11 | identity | `packages/renown-identity/src/cli.ts` | §2.5, §2.7 | 2st (entities; audit+judge) |
| 12 | identity | `packages/renown-identity/src/expand.ts` | §2.6 | writes `identity/src/index.ts` `[ADR-0008]` |
| 13 | identity | `conformance/renown-identity/scenarios.test.ts` | §6.2.2 | 2st; **wave fan-in**; owns `checkpoints/r2-demo.sh`, `conformance/node-smoke-r2.mjs` |
| 14 | calibrate | `packages/renown-calibrate/src/calibrate.ts` | §3.1 | manifest owner |
| 15 | calibrate | `packages/renown-calibrate/src/pool.ts` | §3.2 | |
| 16 | calibrate | `packages/renown-calibrate/src/reports.ts` | §3.3 | writes `calibrate/src/index.ts` `[ADR-0008]` |
| 17 | embed | `packages/renown-embed/src/manifest.ts` | §4.1 | 2st (manifest; reference embedder); manifest owner |
| 18 | embed | `packages/renown-embed/src/cache.ts` | §4.2 | |
| 19 | embed | `packages/renown-embed/src/similar.ts` | §4.3 | 2st; writes `embed/src/index.ts` `[ADR-0008]` |

Within-stream tasks are strictly sequential (`depends_on_tasks` the predecessor). The
fan-in (#13) additionally depends on #6, #16, #19 — declared DAG edges, not file
contention. **The advisory DAG's calibrate-reports → identity-cli edge is replaced**:
§3.3 consumes the pinned `renown-entities-report/1` envelope as a file (fixture
segments in its own suite; the live join is #13's scenario 7), so the calibrate stream
never waits on identity and the advisory's R4 fallback ("defer segmentation if
identity slips") is discharged — segmentation ships in R2 unconditionally, honestly
labeled when unsegmented. Executors implement signatures verbatim; each task's
`subagent_context` = its contract sections + the normative sections named there —
nothing else.
