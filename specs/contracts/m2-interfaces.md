# m2-interfaces — the pre-committed Wave-B M2 public-interface contract

> **Status:** binding for all M2 TaskRequests · ADR-0006 · 2026-07-27 (system-architect).
> Packages: `@soverain/soverain-sqlite`, `@soverain/renown-index`. Normative sources:
> `specs/normative/renown-spec-1.0.md` (§4.6, §5, §6, §9), `renown-types-1.0.md` §5,
> `CONFLICTS.md` (#2, #3, #5), ADR-0003 §2, `specs/contracts/m1-interfaces.md` (renown-core
> and ir surfaces consumed here). Where this file names a signature, code, schema object,
> or encoding rule, it is final: executors implement it verbatim. Changing anything here =
> contract change (new ADR + conformance update, architecture.md §5).

## 0. Ground rules

- **Dependencies.** `@soverain/soverain-sqlite`: **no npm dependencies** (builtins only:
  `bun:sqlite`, `node:sqlite`, `node:module`, `node:path`, `node:os`, `node:fs`).
  `@soverain/renown-index`: `arktype`, `@soverain/renown-core` (`*`),
  `@soverain/soverain-ir` (`*`), `@soverain/soverain-sqlite` (`*`). The ir dependency is
  **dormant in M2** (see §6 note 4): no M2 module imports from it; executors must not
  invent IR usage. No new `dependency-registry.json` entries exist or are needed —
  SQLite arrives via runtime builtins (ADR-0003 §2 zero-native-dependency rule).
- **Purity.** soverain-sqlite touches the filesystem only inside `openDatabase` /
  `resolveDataDir`. renown-index library modules take an open handle or an explicit
  corpus root; only `src/cli.ts` reads `process.argv`/env directly. All env access goes
  through an explicit `env` parameter (tests pass `{ SOVERAIN_HOME: tmp }`).
- **Error style** (m1-interfaces §0): hostile-input boundaries return discriminated
  outcomes; programmer misuse throws the package's error class with a stable code
  (`SqliteError`/`SqCode` §4.1, `RenownIndexError`/`RxCode` §4.2). No `neverthrow`.
- **Fail-closed.** A document that fails partition, parse, `validateGraph`, or
  declaration checking (RN006) has **no query semantics** (renown-spec §9.8): it is
  recorded as `failed` with its diagnostics and excluded from every query result. An
  invalid registry environment (§2.3) fails the whole index/query operation — the
  implementation may not pick a layer by precedence and continue (renown-spec §4.6).
- Both packages re-export their entire public surface flat from `src/index.ts`
  (guarded; commits cite `[ADR-0006]`). No deep imports by any consumer.

---

## 1. `@soverain/soverain-sqlite` — `src/db.ts` (single-module package)

### 1.1 Surface

```ts
export type SqliteRuntime = "bun" | "node";
export type SqliteValue = null | number | bigint | string | Uint8Array;
export type SqliteRow = Readonly<Record<string, SqliteValue>>;
export interface SqliteRunResult { readonly changes: number; readonly lastInsertRowid: number | bigint; }
export interface SqliteStatement {
  run(...params: readonly SqliteValue[]): SqliteRunResult;
  get(...params: readonly SqliteValue[]): SqliteRow | undefined;
  all(...params: readonly SqliteValue[]): readonly SqliteRow[];
}
export interface SqliteDatabase {
  readonly path: string;                       // as opened; ":memory:" allowed
  readonly runtime: SqliteRuntime;
  prepare(sql: string): SqliteStatement;
  exec(sql: string): void;
  transaction<T>(fn: () => T): T;              // BEGIN IMMEDIATE … COMMIT/ROLLBACK
  userVersion(): number;                        // PRAGMA user_version
  close(): void;                                // idempotent; use-after-close → SQ006
}
export interface OpenOptions { readonly readonly?: boolean; readonly create?: boolean; } // defaults: false, true
export function openDatabase(path: string, options?: OpenOptions): SqliteDatabase;

export interface Migration { readonly version: number; readonly statements: readonly string[]; }
export interface MigrationReport { readonly applied: readonly number[]; readonly userVersion: number; }
export function migrate(db: SqliteDatabase, migrations: readonly Migration[]): MigrationReport;

export function resolveDataDir(component: string, env: Readonly<Record<string, string | undefined>>): string;
export function resolveDatabasePath(component: string, filename: string, env: Readonly<Record<string, string | undefined>>): string;

export class SqliteError extends Error { readonly code: SqCode; }
export type SqCode = "SQ001" | "SQ002" | "SQ003" | "SQ004" | "SQ005" | "SQ006" | "SQ007";
```

### 1.2 The dual runtime seam (pinned)

1. Detection: `typeof process.versions.bun === "string"` → runtime `"bun"`, driver
   `bun:sqlite`; otherwise runtime `"node"`, driver `node:sqlite` (`DatabaseSync`).
2. Both drivers are loaded synchronously via
   `createRequire(import.meta.url)` from `node:module` — never top-level `import`, so
   each runtime resolves only its own builtin. Neither driver module id appears in a
   static import statement. Unavailable driver → SQ001.
3. Parameters are **positional `?` only** across the seam. Named parameters are outside
   the contract. Integer columns must be read as `number`; consumers may not rely on
   `bigint` except in `lastInsertRowid`.
4. Open-time pragmas, applied in this order for every non-readonly file database:
   `journal_mode=WAL` (skipped for `":memory:"`), `foreign_keys=ON`,
   `synchronous=NORMAL`, `busy_timeout=5000`.
5. `openDatabase` with `create: true` creates missing parent directories
   (`mkdir -p` semantics) before opening. `create: false` on a missing file → SQ007.
6. `transaction` issues `BEGIN IMMEDIATE`; on normal return `COMMIT`, on throw
   `ROLLBACK` then rethrow. Calling `transaction` inside an open transaction → SQ005
   (no savepoint emulation in v1).

### 1.3 Migration discipline (pinned)

- `migrate` validates the set first: versions must be exactly `1..n` contiguous
  ascending, no duplicates — otherwise SQ003 before touching the database.
- Current `user_version` `v`: migrations `v+1..n` each run inside one `transaction`
  whose final statement effect is `PRAGMA user_version = <version>` (the runner sets it;
  `statements` contain only DDL/DML). `user_version > n` → SQ004 (**database written by
  newer code — fail closed, never “best effort”**). Re-running `migrate` on a current
  database is a no-op (`applied: []`).
- No down-migrations in v1.

### 1.4 `$SOVERAIN_HOME` resolution (pinned)

- `component` must match `/^[a-z][a-z0-9-]*$/` (else SQ002).
- If `env.SOVERAIN_HOME` is set and non-empty: it must be an absolute path (else
  SQ002); `resolveDataDir(component) = join(SOVERAIN_HOME, component)`.
- Otherwise: `resolveDataDir(component) = join(os.homedir(), "." + component)`.
- `resolveDatabasePath(c, f, env) = join(resolveDataDir(c, env), f)`. Resolution never
  creates directories (creation happens in `openDatabase`).
- Consequences: renown’s index lives at `~/.renown/index.db` by default and at
  `$SOVERAIN_HOME/renown/index.db` in dev/test mode (`SOVERAIN_HOME=$PWD/.soverain-dev`,
  .gitignore already covers it). M3’s audit DB uses component `"hark"` the same way.

---

## 2. `@soverain/renown-index`

### 2.1 `src/schema.ts` — index database schema v1

```ts
export const INDEX_SCHEMA_VERSION: 1;
export const INDEX_MIGRATIONS: readonly Migration[];   // exactly one migration, version 1
export interface IndexHandle { readonly db: SqliteDatabase; close(): void; }
export interface OpenIndexOptions { readonly db?: string; readonly env: Readonly<Record<string, string | undefined>>; }
export function openIndex(options: OpenIndexOptions): IndexHandle; // resolve path (component "renown", file "index.db" unless options.db), open, migrate; SQ004 surfaces as RX002
```

Migration 1 DDL (table and column names are contract; executors may add non-`UNIQUE`
indexes beyond the three named ones):

```sql
CREATE TABLE corpora (
  corpus_id INTEGER PRIMARY KEY,
  root TEXT NOT NULL UNIQUE,              -- canonical absolute path (realpath)
  registry_digest TEXT NOT NULL,          -- §2.3 environment digest
  parser_version TEXT NOT NULL,           -- "renown-index/m2"
  indexed_at TEXT NOT NULL                -- ISO-8601 UTC seconds ("…Z")
);
CREATE TABLE documents (
  document_id INTEGER PRIMARY KEY,
  corpus_id INTEGER NOT NULL REFERENCES corpora(corpus_id) ON DELETE CASCADE,
  path TEXT NOT NULL,                     -- forward-slash path relative to root = DocumentId
  profile TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  byte_length INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok','failed')),
  diagnostics TEXT,                       -- JSON array of RenownDiagnostic; NULL when ok
  UNIQUE (corpus_id, path)
);
CREATE TABLE sequences (
  sequence_id TEXT NOT NULL,              -- m1-interfaces §1.9.2 node id
  corpus_id INTEGER NOT NULL,
  document_path TEXT NOT NULL,
  parent_id TEXT,                         -- NULL only for the document root row
  top_id TEXT,                            -- depth-1 (maximal non-virtual) ancestor; self for top-level; NULL for the root row
  virtual_kind TEXT,                      -- 'document' | NULL (corpus roots are not stored)
  start_byte INTEGER, end_byte INTEGER, start_line INTEGER, end_line INTEGER,
  value TEXT NOT NULL,
  PRIMARY KEY (corpus_id, sequence_id)
);
CREATE TABLE occurrences (
  rag_id TEXT NOT NULL,                   -- node id over the lexeme span (§1.9.3)
  corpus_id INTEGER NOT NULL,
  document_path TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('sequence','rag')),
  level0_id TEXT NOT NULL,                -- itself when target_kind='sequence'; else its level-0 ancestor occurrence
  name TEXT NOT NULL,
  lexeme TEXT NOT NULL,                   -- as written
  modifier_kind TEXT CHECK (modifier_kind IN ('scalar','interval','set')), -- NULL = bare
  exact_key TEXT NOT NULL,                -- renown-core exactKey(name, modifier)
  start_byte INTEGER NOT NULL, end_byte INTEGER NOT NULL,
  seq INTEGER NOT NULL,                   -- written order within the document, 0-based
  PRIMARY KEY (corpus_id, rag_id)
);
CREATE INDEX idx_occ_written ON occurrences (corpus_id, name, exact_key, target_kind);
CREATE TABLE modifier_intervals (          -- scalars stored as closed [v,v]; sets excluded
  corpus_id INTEGER NOT NULL, rag_id TEXT NOT NULL, name TEXT NOT NULL,
  lo TEXT NOT NULL, hi TEXT NOT NULL,      -- canonical decimal strings (exact)
  lo_closed INTEGER NOT NULL, hi_closed INTEGER NOT NULL,
  lo_f REAL NOT NULL, hi_f REAL NOT NULL,  -- pre-widened float mirrors (§2.6.3)
  PRIMARY KEY (corpus_id, rag_id)
);
CREATE INDEX idx_ivl ON modifier_intervals (corpus_id, name, lo_f, hi_f);
CREATE TABLE modifier_set_values (
  corpus_id INTEGER NOT NULL, rag_id TEXT NOT NULL, name TEXT NOT NULL,
  value TEXT NOT NULL, value_f REAL NOT NULL,
  PRIMARY KEY (corpus_id, rag_id, value)
);
CREATE INDEX idx_setv ON modifier_set_values (corpus_id, name, value_f);
CREATE TABLE dimensions (
  corpus_id INTEGER NOT NULL, name TEXT NOT NULL,
  scale TEXT NOT NULL, encoding TEXT, integers_only INTEGER NOT NULL,
  domain_lo TEXT, domain_hi TEXT, lo_closed INTEGER, hi_closed INTEGER,
  pool TEXT NOT NULL,
  PRIMARY KEY (corpus_id, name)
);
CREATE TABLE declarations (
  corpus_id INTEGER NOT NULL, tag_name TEXT NOT NULL,
  dimension TEXT NOT NULL, required INTEGER NOT NULL,
  modifier_kinds TEXT,                     -- JSON array or NULL
  PRIMARY KEY (corpus_id, tag_name)
);
```

The exact-selector **posting list** is `idx_occ_written` (renown-spec §9.6: hash
`(name, canonical modifier)` → occurrences); the **interval index with exact recheck**
is `idx_ivl`/`idx_setv` + the §2.6.3 recheck (renown-spec §9.7, CONFLICTS #2).

### 2.2 `src/registry.ts` — declarations, conjunctive merge, RN006 (completes the M1 deferral)

The v0.9 spec leaves the registry **file format** tooling-defined while making the
fields normative (renown-spec §5.1); ADR-0006 pins the v1 format `renown/registry@1`:

```jsonc
{ "schemaVersion": "renown/registry@1",
  "dimensions": { "<dimension-name>": {
      "scale": "nominal-numeric|ordered-identifier|ordinal|interval|ratio|probability|log-odds",
      "encoding": "unit" /* | "percent"; only meaningful for probability */,
      "integersOnly": false,
      "domain": { "lo": "0", "hi": "1", "loClosed": true, "hiClosed": true }, // bounds optional; absent side = unbounded; whole "domain" optional
      "pool": "none" } },                    // "none" is the only accepted value in M2
  "tags": { "<tag-name>": {
      "dimension": "<dimension-name>",
      "required": false,                      // true ⇒ a bare occurrence violates
      "modifierKinds": ["scalar","interval","set"] } } }  // optional; absent = unconstrained
```

```ts
export type ScaleType = "nominal-numeric" | "ordered-identifier" | "ordinal" | "interval" | "ratio" | "probability" | "log-odds";
export interface DimensionDomain { readonly lo: CanonicalDecimal | null; readonly hi: CanonicalDecimal | null; readonly loClosed: boolean; readonly hiClosed: boolean; }
export interface DimensionDeclaration { readonly name: string; readonly scale: ScaleType; readonly encoding: "unit" | "percent" | null; readonly integersOnly: boolean; readonly domain: DimensionDomain | null; readonly pool: "none"; }
export interface TagDeclaration { readonly name: RagName; readonly dimension: string; readonly required: boolean; readonly modifierKinds: readonly ("scalar" | "interval" | "set")[] | null; }
export interface RegistryLayer { readonly dimensions: readonly DimensionDeclaration[]; readonly tags: readonly TagDeclaration[]; }
export interface RegistryEnvironment { readonly dimensions: ReadonlyMap<string, DimensionDeclaration>; readonly tags: ReadonlyMap<RagName, TagDeclaration>; readonly digest: string; }
export type RegistryOutcome = { readonly ok: true; readonly layer: RegistryLayer } | { readonly ok: false; readonly errors: readonly RxIssue[] };       // RX008
export type EnvironmentOutcome = { readonly ok: true; readonly environment: RegistryEnvironment } | { readonly ok: false; readonly errors: readonly RxIssue[] }; // RX006
export function parseRegistryFile(text: string): RegistryOutcome;                       // arktype-validated; unknown fields reject
export function mergeRegistryLayers(layers: readonly RegistryLayer[]): EnvironmentOutcome;
export function loadRegistryEnvironment(corpusRoot: string, env: Readonly<Record<string, string | undefined>>): EnvironmentOutcome;
export function environmentDigest(environment: Omit<RegistryEnvironment, "digest">): string;
export function checkDeclarations(graph: RenownGraph, environment: RegistryEnvironment): readonly RenownDiagnostic[]; // RN006 records, spans pinned to the offending occurrence
export const EMPTY_ENVIRONMENT: RegistryEnvironment;
```

Pins:

1. **Layers and locations.** `loadRegistryEnvironment` reads, in order: user layer at
   `resolveDataDir("renown", env)/registry.json`, corpus layer at
   `<corpusRoot>/renown-registry.json`. A missing file is an empty layer.
2. **Conjunctive merge** (renown-spec §4.6): the effective declaration is at least as
   restrictive as each layer. Same dimension in two layers: compatible iff identical
   `scale`, `encoding`, `integersOnly`; effective domain = intersection (empty
   intersection ⇒ invalid). Same tag in two layers: must name the same dimension;
   `required` OR-combines; `modifierKinds` intersect (empty ⇒ invalid). Any
   incompatibility ⇒ RX006 — **never resolved by precedence**.
3. **RN006 fires when** (severity `error`, spans = the occurrence lexeme): (a) modifier
   kind outside `modifierKinds`; (b) any interval/set/scalar syntax on a
   `nominal-numeric` dimension other than scalar or set (intervals reject, spec §6.5);
   (c) scalar or set member outside the domain; (d) an interval not **wholly** contained
   in the domain, compared bound-by-bound including openness (renown-types §5 —
   proved, not sampled); (e) `integersOnly` and a scalar/set member with a fractional
   part (intervals on integer dimensions are legal and denote their admitted integers);
   (f) `required: true` and a bare occurrence. Undeclared tags never violate.
   Meta-rag occurrences are checked identically (declarations are per-name).
4. **Digest**: `sha256` (lowercase hex) of the canonical JSON (sorted keys, no
   whitespace, LF-free single line, `JSON.stringify` escaping) of
   `{ schemaVersion: "renown/registry-effective@1", dimensions, tags }` with map entries
   sorted by name and every field in its declared shape. `EMPTY_ENVIRONMENT.digest` is
   the digest of the empty shape, not a sentinel.
5. `checkDeclarations(graph, EMPTY_ENVIRONMENT)` is `[]` for every valid graph — the M1
   degenerate Prop 6 instance remains a theorem.

### 2.3 `src/indexer.ts` — corpus walk + incremental reindex

```ts
export interface IndexReport { readonly corpusRoot: string; readonly scanned: number; readonly parsed: number; readonly skipped: number; readonly failed: number; readonly removed: number; readonly registryDigest: string; }
export type IndexOutcome = { readonly ok: true; readonly report: IndexReport } | { readonly ok: false; readonly errors: readonly RxIssue[] };
export function indexCorpus(handle: IndexHandle, corpusRoot: string, env: Readonly<Record<string, string | undefined>>): IndexOutcome;
```

Pins:

1. **Walk.** Depth-first from the realpath of `corpusRoot`, lexicographic order.
   Skipped: any path whose segment starts with `.`; directories named `node_modules`,
   `dist`; symlinks (never followed). Indexed: exactly the files where M1
   `profileForPath` returns non-null (`.md`, `.markdown`, `.rn`, `.txt`).
2. **DocumentId** = forward-slash path relative to `corpusRoot` — this is the
   `documentId` passed to `parseDocument`, so stored node ids equal M1 §1.9.2 ids.
3. **Incremental invalidation is hash-based**: a document is re-parsed iff its
   `content_sha256` changed, or the corpus `registry_digest` changed, or
   `parser_version` (constant `"renown-index/m2"`) changed. Deleted files’ rows are
   removed (`removed` counts them). All rows for one document are replaced inside one
   `transaction`.
4. **Idempotence (conformance-pinned):** immediately re-indexing an unchanged corpus
   yields `parsed: 0, failed: 0, removed: 0` and identical query results.
5. Failed documents (partition/parse/validateGraph/RN006) store their full diagnostic
   list; their sequences/occurrences are absent. Lint-only outcomes (`RNL01`) index as
   `ok`; lints are not stored in M2.
6. Occurrence rows: `exact_key` = M1 `exactKey` over the canonicalized modifier;
   scalar → one `modifier_intervals` row with `lo = hi = value`, both ends closed;
   interval → one row; set → one `modifier_set_values` row per member. Bare → no
   modifier rows.

### 2.4 `src/query.ts` — three query kinds × three selectors (renown-spec §6)

```ts
export type SelectorMode = "exact" | "overlap";
export interface NameSelector { readonly kind: "name"; readonly name: RagName; readonly modifier: Modifier | null; readonly mode: SelectorMode; }
export interface DimensionSelector { readonly kind: "dimension"; readonly dimension: string; readonly denotation: Modifier; }
export type Selector = NameSelector | DimensionSelector;
export type SelectorOutcome = { readonly ok: true; readonly selector: Selector } | { readonly ok: false; readonly errors: readonly RxIssue[] }; // RX004
export function parseSelector(lexeme: string, options?: { readonly mode?: SelectorMode }): SelectorOutcome; // "^" prefix optional; body via renown-core parseRagLexeme

export interface SpanOut { readonly path: string; readonly startByte: number; readonly endByte: number; readonly startLine: number; readonly endLine: number; }
export interface OccurrenceHit { readonly ragId: string; readonly name: string; readonly lexeme: string; readonly span: SpanOut; }
export interface Coverage { readonly declaredNames: readonly string[]; readonly undeclaredNamesSeen: readonly string[]; } // dimension selectors only
export interface WrittenMatch { readonly sequenceId: string; readonly span: SpanOut; readonly occurrences: readonly OccurrenceHit[]; }
export interface ScopeContribution { readonly occurrence: OccurrenceHit; readonly source: string; }  // source = the sequence it was written on
export interface ScopeMatch { readonly sequenceId: string; readonly span: SpanOut; readonly contributions: readonly ScopeContribution[]; }
export interface RagTreeOut { readonly occurrence: OccurrenceHit; readonly children: readonly RagTreeOut[]; }
export interface QueryOptions { readonly under?: string; }                      // document-path prefix filter
export type QueryOutcome<T> = { readonly ok: true; readonly matches: readonly T[]; readonly coverage: Coverage | null } | { readonly ok: false; readonly errors: readonly RxIssue[] };
export function queryWritten(handle: IndexHandle, corpusRoot: string, selector: Selector, options?: QueryOptions): QueryOutcome<WrittenMatch>;
export function queryScope(handle: IndexHandle, corpusRoot: string, selector: Selector, options?: QueryOptions): QueryOutcome<ScopeMatch>;
export function inspectOccurrence(handle: IndexHandle, corpusRoot: string, ragId: string): QueryOutcome<RagTreeOut>;      // forward §6.3; RX005 on unknown ref
export function inspectReverse(handle: IndexHandle, corpusRoot: string, selector: Selector, options?: QueryOptions): QueryOutcome<ScopeContribution>; // level-0 occurrence whose meta-tree matched
```

Semantics pins:

1. **Written** (§6.1): occurrences with `target_kind='sequence'` satisfying the
   selector; grouped by target sequence; repeats preserved.
2. **Scope** (§6.2): a sequence matches iff a written occurrence matched on it or a
   contained sequence; the returned **maximal** matches are the distinct `top_id`s of
   matching occurrences (virtual roots never answer — I13 — so the maximal matching
   sequence is always the top-level sequence). `contributions` lists every matching
   occurrence with its source sequence, in document order.
3. **Inspection** (§6.3): forward returns the ordered meta-tree written on one
   occurrence; reverse finds `target_kind='rag'` matches and returns each one’s
   `level0_id` occurrence; no inheritance closure.
4. **Exact selector** (§6.4, CONFLICTS #3): registry-blind; comparison =
   `exact_key` equality after canonicalizing the query modifier with renown-core
   `canonicalizeModifier`; a modifier-free name selector matches every occurrence of
   the name including bare ones.
5. **Overlap selector** (§6.5, CONFLICTS #5): denotation intersection; bare
   occurrences never match; scalar = singleton. Candidates come from the float indexes
   (§2.6.3), the verdict from exact `compareDecimal` on the canonical strings with
   openness honored. On `integersOnly` dimensions intervals first intersect the
   integers. `overlap` is the normative name; `--field` exists only as a deprecated CLI
   alias.
6. **Dimension selector** (§6.6): registry-aware; matches occurrences whose tag
   declaration names the dimension and whose modifier overlaps the denotation; in
   written/scope it sees level-0 occurrences, in reverse inspection it sees meta-rags;
   undeclared occurrences never match; `coverage` reports `declaredNames` (names bound
   to the dimension) and `undeclaredNamesSeen` (names observed in the corpus with no
   declaration), both sorted.
7. **Ordering (pinned everywhere):** results sort by `(path asc, startByte asc)`;
   occurrence lists by written order (`seq`).
8. Interval selectors on a `nominal-numeric` dimension → RX004 (spec §6.5 rejects
   pretending codes have order).

### 2.5 `src/cli.ts` — unified `renown` front door (dev CLI)

`node:util.parseArgs` + `node:fs` only. Exit codes: `0` ok · `1` diagnostics/failed
documents reported · `2` usage/environment/IO error. Verbs:

- `renown check <file> [--profile <name>] [--json]` and
  `renown strip <file> [--profile <name>] [--json]` — **byte-identical behavior and
  `--json` shapes to m1-interfaces §1.7**, implemented against `@soverain/renown-core`’s
  exported surface (`parseDocument`, `stripDocument`, `validateGraph`,
  `profileForPath`). The conformance cross-check (§5) runs both this CLI and the
  renown-core bin over the same fixtures and compares bytes. Unknown verbs and missing
  files keep exiting `2` (checkpoints/m1-demo.sh stays green against this front door).
- `renown index <root> [--db <path>] [--json]` — index the corpus; stdout (json):
  `{"ok":boolean,"report":IndexReport,"failedDocuments":[{"path","diagnostics"}...]}`;
  exit 1 iff any document failed, 2 on RX006/RX008/SQ errors.
- `renown query (--written <sel> | --scope <sel-or-path> | --inspect <ref>) [--reverse]
  [--under <prefix>] [--exact | --overlap | --field] [--dimension <name>] [--root <path>]
  [--db <path>] [--json]`
  - `--written <sel>` / `--scope <sel>`: selector lexeme, optional leading `^`.
    Selector value `*` means “no name restriction” and is valid only with
    `--dimension`.
  - `--scope <value>`: a value **not** starting with `^` and ending in `/` is a path
    filter (sugar for `--under <value>`) and requires `--written` or `--inspect`;
    anything else is a scope-search selector. (This makes the dev_plan demo line
    `renown query --scope specs/ --written '^scope'` a written search under `specs/`.)
  - `--inspect <ref>`: forward inspection of the occurrence node id
    (`<path>#b<start>-<end>`); with `--reverse`, `<ref>` is a selector (or `*` with
    `--dimension`) and the reverse mode of §2.4.3 runs.
  - `--dimension <name>` switches to the dimension selector (§6.6). The denotation
    rides the selector lexeme with `*` in name position — the spec’s “dimension
    confidence overlaps [0,0.2]” is spelled `--written '*[0,0.2]' --dimension
    confidence`. A named lexeme (`'wink[0,0.2]'`) with `--dimension` additionally
    restricts to that name.
  - `--root` defaults to the nearest ancestor of `cwd` registered as a corpus root
    (walk-up; none → RX003, exit 2).
  - `--json` shapes: `{"ok":true,"kind":"written"|"scope"|"inspect","matches":[...],
    "coverage":Coverage|null,"corpus":{"documents":n,"failed":n}}` with the §2.4 record
    shapes verbatim; non-json output is a human-readable table/tree (unpinned).
- Not exported from `index.ts`. The root `package.json` script `renown` is repointed to
  this file by this milestone’s cli task (the single sanctioned root-manifest edit of
  Wave B, architecture.md §2.3).

### 2.6 Determinism pins

1. **Node identities** are M1 §1.9.2 ids computed over DocumentId = corpus-relative
   path; the index stores them verbatim and never re-derives ids at query time.
2. **Exact keys** are renown-core `exactKey` outputs; the index never re-implements
   canonicalization (CONFLICTS #3 stays in one place).
3. **Float mirrors are candidate-only** (CONFLICTS #2). Stored pre-widened:
   `lo_f = floatLo(lo)`, `hi_f = floatHi(hi)` with
   `floatLo(x) = x === 0 ? -Number.MIN_VALUE : x - Math.abs(x) * Number.EPSILON * 4` and
   `floatHi` symmetric (`+`); candidate SQL uses non-strict comparisons on the widened
   bounds; every candidate is **exact-rechecked** via `compareDecimal` + openness before
   it may match. Property (conformance): for every canonical decimal `v`,
   `floatLo(v) < v < floatHi(v)` exactly.
4. `parser_version` = `"renown-index/m2"`; bumping it is a contract change.
5. `indexed_at` is wall-clock and excluded from every determinism assertion.

---

## 3. Module → task map (architecture.md §2.3 carries the DAG)

| Module | Contract § | Notes |
|---|---|---|
| `packages/soverain-sqlite/src/db.ts` | §1 | single-module package; its task writes `soverain-sqlite/src/index.ts` `[ADR-0006]` |
| `packages/renown-index/src/schema.ts` | §2.1 | |
| `packages/renown-index/src/registry.ts` | §2.2 | creates `conformance/fixtures-m2.ts` (§5.3) |
| `packages/renown-index/src/indexer.ts` | §2.3 | |
| `packages/renown-index/src/query.ts` | §2.4 | |
| `packages/renown-index/src/cli.ts` | §2.5 | writes `renown-index/src/index.ts` `[ADR-0006]`; repoints root `renown` script |
| `conformance/renown-index/selectors.ts` | §5.2 | freezes `query-expected.json` `[ADR-0006]` |
| `conformance/renown/declarations.ts` | §5.2 | Prop 6 (G8) + RN006 + merge laws |
| `conformance/renown-index/reindex.ts` | §5.2 | owns `checkpoints/m2-demo.sh`, `conformance/node-smoke-m2.mjs` |

## 4. Error-code tables

### 4.1 SQ-class (`@soverain/soverain-sqlite`)

| Code | Meaning |
|---|---|
| SQ001 | no usable sqlite driver in this runtime |
| SQ002 | invalid data home (relative/empty `SOVERAIN_HOME`, bad component name) |
| SQ003 | invalid migration set (non-contiguous, duplicate, or non-positive versions) |
| SQ004 | database written by newer code (`user_version` ahead) — fail closed |
| SQ005 | nested `transaction` |
| SQ006 | use after `close()` |
| SQ007 | open failed (missing file with `create: false`, unwritable parent, IO) |

### 4.2 RX-class (`@soverain/renown-index`; `RxIssue = { code, path, message }`)

| Code | Meaning |
|---|---|
| RX001 | index database missing/uninitialized where required |
| RX002 | index schema version unsupported (wraps SQ004 or unknown `user_version`) |
| RX003 | corpus root not indexed / not resolvable from cwd |
| RX004 | invalid selector (bad lexeme, `*` without `--dimension`, interval on nominal) |
| RX005 | unknown occurrence reference in forward inspection |
| RX006 | invalid registry environment (incompatible layers, empty effective domain, bad pool) |
| RX007 | document parse failure (recorded per document, never thrown) |
| RX008 | malformed registry file (JSON/shape) |

RN006 (`declaration-violation`) is emitted with renown-core’s `RenownDiagnostic` shape
and severity `error` — the reserved M1 code goes live here.

## 5. Fixtures and conformance

### 5.1 Pre-committed fixture files (`[ADR-0006]`, inputs only, authored by system-architect)

| File | Content |
|---|---|
| `conformance/fixtures/renown/query-corpus/worked-example.rn` | renown-spec §6.7 example verbatim (S1–S4) |
| `conformance/fixtures/renown/query-corpus/modifiers.rn` | exact/overlap vectors: `wink5`, `wink[4,6]`, `wink{4,5}`, `wink(0,1)`, `wink1`, bare `wink`, `model_year1996`, `vintage-1996`, `salience30` |
| `conformance/fixtures/renown/query-corpus/violations.rn` | `^judgment[2]` against a `[0,1]` declaration → RN006, document `failed` |
| `conformance/fixtures/renown/query-corpus/renown-registry.json` | corpus layer: dimensions `confidence` (probability/unit/[0,1]), `model-year` (ordered-identifier, integersOnly), `salience` (ordinal/[0,100]/integersOnly), `unit-judgment` (probability/unit/[0,1]); tags `confidence`, `model_year`, `salience`, `judgment` |
| `conformance/fixtures/renown/registry-user-layer.json` | user layer narrowing `salience` to `[0,50]` (conjunctive-merge vector) |
| `conformance/fixtures/renown/registry-conflict.json` | re-declares `confidence` with scale `ordinal` → invalid environment (RX006) |

### 5.2 Conformance suites (M2 additions)

- `conformance/renown-index/selectors.ts` — indexes the query corpus into a temp
  `SOVERAIN_HOME`; pins the §6.7 worked example: written `deadpan` → S3 and S4; scope
  `deadpan` → S1 only with contributions from S3 and S4; inspection of S3’s `deadpan` →
  `confidence[0.7]`; scope `confidence` → no result; reverse inspection by dimension
  `confidence` over `[0,0.8]` → S3’s `deadpan` occurrence. Pins the §6.5 overlap
  vectors and G4 (modifier-free exact sees bare occurrences; overlap does not). First
  run computes `conformance/fixtures/renown/query-expected.json` (full result records,
  ids included), self-checks it against the assertions above, then the file freezes
  (`[ADR-0006]`, golden-vector pattern).
- `conformance/renown/declarations.ts` — Prop 6/G8 as a fast-check property (adding
  declarations rejects exactly violations; removing never breaks a compiling corpus),
  RN006 firing table (§2.2.3 cases a–f), conjunctive-merge laws (narrower wins, empty
  intersection invalid, precedence never resolves conflicts), decimal cross-check of
  `floatLo/floatHi` (§2.6.3).
- `conformance/renown-index/reindex.ts` — reindex idempotence (§2.3.4), hash-based
  invalidation (touch mtime only → skipped; change bytes → reparsed), registry-digest
  invalidation, removed-file cleanup; plus the byte-identity cross-check of the unified
  CLI’s `check|strip` against `packages/renown-core`’s bin over `RAG_AS_RULE_RN`.
  Owns `checkpoints/m2-demo.sh` and `conformance/node-smoke-m2.mjs` (builds
  `soverain-sqlite` + `renown-index` with `tsc -b`, imports both `dist/` roots under
  stock Node, opens a temp db through the node:sqlite side of the seam).

### 5.3 `conformance/fixtures-m2.ts` (M2-stream-owned named-export index)

Created by the registry task, extended only by later M2-stream tasks (streams never
share it; `conformance/fixtures.ts` is not edited in Wave B). Exports (all
`new URL(...)` like fixtures.ts): `QUERY_CORPUS_DIR`, `QUERY_WORKED_EXAMPLE`,
`QUERY_MODIFIERS`, `QUERY_VIOLATIONS`, `QUERY_CORPUS_REGISTRY`, `REGISTRY_USER_LAYER`,
`REGISTRY_CONFLICT`, and (added when frozen) `QUERY_EXPECTED`.

## 6. Notes binding the executors

1. Tests are hermetic: every db under a temp `SOVERAIN_HOME`; never touch
   `~/.renown`; never assert a clean `git status` (hook runs with staged files).
2. The indexer imports parsing **only** from `@soverain/renown-core`’s root; any
   regex-reparsing of `.rn` content in this package is a merge-gate smell.
3. renown-index never interprets tags, sequences, or declarations as authority — no
   scope/grant/permission vocabulary anywhere in its surface (products-1.0; the
   authority lift lives in harkness/lifts land).
4. The `@soverain/soverain-ir` workspace dependency stays in the manifest (DAG edge,
   first real use lands with M5+/M10 consumers) but no M2 module imports it.
5. The demo (`checkpoints/m2-demo.sh`): `SOVERAIN_HOME=$PWD/.soverain-dev bun renown
   index .` over the repo corpus, the dev_plan query lines, `--inspect` on a
   worked-example occurrence, a reindex no-op proof, and the node-smoke-m2 run. The
   repo corpus **deliberately contains failing documents** (the M1 divergence fixtures
   `indented-code-digraph.md`, `sequence-over-indented-code.md`, and M2's
   `violations.rn`): the demo asserts that exactly the expected paths fail (exit 1
   with those failures listed is the green outcome), and that queries still answer
   over the indexed remainder.

## ADR-0021 compatibility bridge addendum

Before opening an indexing transaction or writing corpus, environment,
document, sequence, occurrence, or modifier rows, `indexCorpus` scans every
eligible document for the exact Renown 1.1 declaration. If one is present, the
whole operation returns an issue whose stable code is `RN103`, names the
document path, and performs zero database writes. This bridge code is admitted
at the index boundary in addition to the RX-class vocabulary; existing RX
meanings are unchanged.
