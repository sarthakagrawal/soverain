# r1-interfaces — the pre-committed Wave-R1 renown-delta contract

> **Status:** binding for all R1 TaskRequests · ADR-0007 · 2026-08-12 (system-architect).
> Packages: `@soverain/renown-index` (extended), `@soverain/renown-profiles-code` (new).
> Normative sources: `specs/normative/renown-spec-1.0.md` (§2 H1–H11, §2.3, §3.2, §7, §9,
> §13.1), `renown/renown-extensions-proposal.md` §3.1, `renown/renown-implementation-plan.md`
> §3 (WP0.4/0.7/0.8/0.9 acceptance), `specs/contracts/m1-interfaces.md` (frozen, consumed),
> `specs/contracts/m2-interfaces.md` (amended here — see §0.3). Where this file names a
> signature, code, schema object, pinned string, or encoding rule, it is final: executors
> implement it verbatim. Changing anything here = contract change (new ADR + conformance
> update, architecture.md §5).

## 0. Ground rules

### 0.1 Packages and dependencies

| Package | Dependencies | Notes |
|---|---|---|
| `@soverain/renown-index` | unchanged (m2 §0: `arktype`, `@soverain/renown-core` `*`, `@soverain/soverain-ir` `*` (still dormant), `@soverain/soverain-sqlite` `*`) | new modules `ast.ts`, `adopt.ts`, `compile.ts`, `export.ts`; amendments to `registry.ts`, `indexer.ts`, `cli.ts`, `errors.ts`, `index.ts` |
| `@soverain/renown-profiles-code` (NEW) | `arktype` `^2.2.0`, `@soverain/renown-core` `*` | scaffold pre-committed: ADR-0005 §3 dual export conditions (`"bun": "./src/index.ts"`, `"default": "./dist/index.js"`, `"types"`), engines `node >= 24`, private, type module. tsconfig references `../renown-core` only |

**No new npm dependencies anywhere in R1.** No `dependency-registry.json` entries exist or
are needed. `arktype` is the repo's one validation library (one-per-class law); the new
package reuses it. Neither package may import the other statically in either direction:
the only couplings are the lazy CLI seam (§2.1.4) and the structural parser seam (§3.4.4).

### 0.2 Inherited ground rules

m1-interfaces §0 error style (hostile input → discriminated outcomes; programmer misuse →
package error class with stable code), m2 §0 purity (library modules take explicit handles/
roots/`env`; only `cli.ts` reads `process` directly), and m2 §0 fail-closed (failed
documents have no query semantics; invalid registry environment fails the operation) all
apply verbatim. `@soverain/renown-profiles-code` is a **pure package**: no IO of any kind
in any module (sources arrive as strings; the CLI does the reading).

### 0.3 Amendment discipline

This contract **amends** m2-interfaces §2.2 (registry), §2.3 (indexer), and §2.5 (CLI)
under ADR-0007. The m2 file's text is not edited (contracts are append-only; architecture.md
§5). Where this file is silent, m2 pins stand unchanged. Guarded-surface commits in R1
(`*/src/index.ts`, `conformance/fixtures/**`) cite `[ADR-0007]`.

### 0.4 Stability laws (the wave's two theorems + the floor)

1. **Default-walk byte identity.** With no injected resolver and no new flags, `index`,
   `query`, `check`, `strip` behave byte-identically to the m2 implementation. The m2 §5.2
   conformance suites (selectors, declarations, reindex) and `checkpoints/m{1,2}-demo.sh`
   run unmodified and stay green. New behavior is reachable only through new verbs, new
   flags, new `--profile` values, previously-failing inputs (RN101 paths), or an explicitly
   injected resolver.
2. **Digest stability.** A registry environment declaring no @2-only content produces the
   byte-identical `environmentDigest` as under the m2 implementation (§1.5). Frozen
   fixtures (`query-expected.json`, reindex vectors) do not churn.
3. **The existing test suite (732 tests at R1 entry) stays green under every R1 task.**
   Frozen goldens are untouched; intended frozen-golden *changes* this wave: **none**.
   New frozen goldens (H11 divergence sets and region goldens, §5.1) are additions.

### 0.5 Single-writer rules

- `packages/renown-index/src/index.ts` (named exports, never star): written this wave
  **only** by the export task (§6), which adds every §1–§3.4 renown-index name, `[ADR-0007]`.
- `packages/renown-index/src/errors.ts`: extended (RX009/RX010) **only** by the export task.
- `packages/renown-profiles-code/src/index.ts`: written **only** by the resolve task,
  `[ADR-0007]`.
- `conformance/fixtures-r1.ts`: created by the registry task, extended only by the export
  task (both stream A). Streams B and C reference fixture files by direct
  `new URL(...)` constants local to their suites (three parallel streams cannot share one
  index file — architecture.md §4 addendum 6 logic).
- Root `package.json` and root `tsconfig.json`: **untouched by every R1 task.** The
  `renown-profiles-code` reference + `conformance/build-health.test.ts` package-list
  extension land only in the R1 gate commit.

---

## 1. `renown-index/src/registry.ts` — `renown/registry@2`

### 1.1 File format

`parseRegistryFile` accepts `schemaVersion` `"renown/registry@1"` **or**
`"renown/registry@2"`. An @1 file parses under exactly the m2 §2.2 shape — bytes
unchanged, results unchanged. An @2 file additionally admits:

```jsonc
{ "schemaVersion": "renown/registry@2",
  "dimensions": { "<name>": { /* m2 §2.2 fields */,
      "pool": "none" /* | "max" | "sum"; optional, default "none" */ } },
  "tags": { /* m2 §2.2, unchanged */ },
  "entities": { "<handle>": {                    // handle: rag-name grammar (ragNamePattern)
      "card": "entities/e_acme-corp.rn",         // required: corpus-relative path
      "kind": "org" } },                         // optional; free identifier, default null
  "propositions": { "<handle>": {                // handle: rag-name grammar
      "card": "entities/prop_acme-q3-ship.rn" } }, // optional, default null
  "adapters": { "<name>": {                      // name: /^[a-z][a-z0-9-]*$/
      "manifest": ".renown/adapters/char-ngram.json" } }, // required path
  "poolPolicies": { "<name>": {                  // name: /^[a-z][a-z0-9-]*$/
      "dimension": "evidence",                   // required
      "reduction": "sum",                        // required: "none" | "max" | "sum"
      "independence": "independent-sources-assumed" } } } // required non-empty free text
```

Pins:

1. **@1 is closed.** In an @1 file, `pool` (when present) must be `"none"` and the four
   new sections must be absent — anything else is a shape error (RX008), exactly as the
   m2 arktype schema already enforces (unknown fields reject). All @2-only content
   requires the @2 schemaVersion.
2. **Paths** (`entities.*.card`, `propositions.*.card`, `adapters.*.manifest`): non-empty,
   forward-slash, relative; no leading `/`, no `.` or `..` segments — else RX008.
3. Handles/names violating their grammar → RX008. New sections are optional and default
   to empty; an @2 file containing only dimensions/tags is legal.
4. `.renown/lock.json` (active card versions) is **not** R1: the identity stream pins it
   in the r2 contract. R1 stores and validates declarations only; no card file is read.

### 1.2 Surface (additions and widenings)

```ts
export type PoolReduction = "none" | "max" | "sum";
export interface DimensionDeclaration { /* m2 §2.2 fields */ readonly pool: PoolReduction; } // widened from "none"
export interface EntityDeclaration { readonly handle: RagName; readonly card: string; readonly kind: string | null; }
export interface PropositionDeclaration { readonly handle: RagName; readonly card: string | null; }
export interface AdapterDeclaration { readonly name: string; readonly manifest: string; }
export interface PoolPolicyDeclaration { readonly name: string; readonly dimension: string; readonly reduction: PoolReduction; readonly independence: string; }
export interface RegistryLayer {   // m2 fields plus:
  readonly entities: readonly EntityDeclaration[];
  readonly propositions: readonly PropositionDeclaration[];
  readonly adapters: readonly AdapterDeclaration[];
  readonly poolPolicies: readonly PoolPolicyDeclaration[];
}
export interface RegistryEnvironment { // m2 fields plus:
  readonly entities: ReadonlyMap<RagName, EntityDeclaration>;
  readonly propositions: ReadonlyMap<RagName, PropositionDeclaration>;
  readonly adapters: ReadonlyMap<string, AdapterDeclaration>;
  readonly poolPolicies: ReadonlyMap<string, PoolPolicyDeclaration>;
}
```

All m2 §2.2 function signatures are unchanged. `EMPTY_ENVIRONMENT` gains the four empty
maps; **its `digest` string is byte-identical to the m2 value** (§1.5).

### 1.3 Conjunctive merge, extended (never precedence)

Same-name declarations across layers, per kind — compatible iff:

| Kind | Compatibility condition |
|---|---|
| dimension | m2 §2.2.2 conditions **and** identical `pool` |
| tag | m2 §2.2.2, unchanged |
| entity | identical `card` and identical `kind` |
| proposition | identical `card` (null counts) |
| adapter | identical `manifest` |
| pool-policy | identical `dimension`, `reduction`, `independence` |

Any incompatibility ⇒ RX006. Cross-referential validation at merge time (also RX006):
a `poolPolicies` entry whose `dimension` is not declared in the effective environment, or
whose `reduction` differs from that dimension's effective `pool`. A name appearing both as
an entity/proposition handle and as a tag name is **legal and orthogonal in R1** (handles
are atoms; the identity semantics arrive in R2 and may add constraints there).

### 1.4 RN006 unchanged

`checkDeclarations(graph, environment)` ignores the four new kinds and the `pool` value
entirely. The m2 §2.2.3 firing table (cases a–f) is byte-identical; entity/proposition
handles impose **no** occurrence-level checks in R1. Prop 6/G8 remain theorems over the
dimensions/tags fragment.

### 1.5 Digest byte-stability (the pinned mechanism)

`environmentDigest` remains sha256 (lowercase hex) over the canonical JSON (sorted maps,
declared field order, no whitespace, single line) of the effective shape. The mechanism:

1. The inner schemaVersion string stays the constant `"renown/registry-effective@1"` in
   **all** cases (it names the digest input family; it never bumps).
2. `dimensions` entries serialize exactly as in m2 — `pool` was already a serialized field
   (value `"none"`), so a pool-less corpus digests byte-identically and a `"max"`/`"sum"`
   value changes the digest exactly when it changes the environment.
3. The four new sections (`entities`, `propositions`, `adapters`, `poolPolicies`, in that
   key order, each an array sorted by handle/name with fields in the §1.2 declaration
   order) are appended to the digest input **only when non-empty**. An empty section
   contributes zero bytes — it is omitted, not serialized as `[]`.

**Theorem (conformance-pinned):** for every environment expressible under @1, the @2
digest equals the @1 digest byte-for-byte. Oracles: (a) the digest of the m2 fixture
environment (`query-corpus/renown-registry.json` + `registry-user-layer.json`) equals a
hex literal computed on main *before* this task merges (tdd-developer embeds it);
(b) `EMPTY_ENVIRONMENT.digest` equals its pre-change literal; (c) re-indexing an @1
corpus after this task merges reports `parsed: 0` (digest unchanged ⇒ no invalidation).

### 1.6 Index database

`INDEX_SCHEMA_VERSION` stays `1`; `INDEX_MIGRATIONS` unchanged. The existing
`dimensions.pool` column now stores the effective `PoolReduction`. The four new kinds are
**not persisted** to the index database in R1 — they live in the loaded environment (their
bytes reach the digest, so declaring them still triggers reindex invalidation correctly).
R2 owns any persistence they need.

---

## 2. `renown-index` CLI and new verb modules

### 2.1 `src/cli.ts` — the verb router (written once, then frozen for the program)

The R1 cli task refactors `cli.ts` into a table-driven router. **After R1 no wave edits
cli.ts again**; every later capability arrives through the seams pinned here.

**The frozen verb table** (complete at birth; renown-spec §13.1 verbs + the m1/m2 legacy
verbs + all four extension CLIs + the two launchers):

| Verb | Dispatch | Target |
|---|---|---|
| `check` | native (m1 §1.7 byte-pinned; §2.1.3 profile-resolution rule) | in cli.ts |
| `strip` | native (m1 §1.7 byte-pinned; §2.1.3) | in cli.ts |
| `index` | native (m2 §2.5 byte-pinned; + `--profiles`, §2.1.5) | in cli.ts |
| `query` | native (m2 §2.5 byte-pinned; + identity flags, §2.1.6) | in cli.ts |
| `compile` | in-package module | `./compile.js` |
| `ast` | in-package module | `./ast.js` |
| `adopt` | in-package module | `./adopt.js` |
| `export` | in-package module | `./export.js` |
| `algebra` | future package | `@soverain/renown-algebra` |
| `entities` | future package | `@soverain/renown-identity` |
| `judge` | future package | `@soverain/renown-identity` |
| `calibrate` | future package | `@soverain/renown-calibrate` |
| `pool` | future package | `@soverain/renown-calibrate` |
| `report` | future package | `@soverain/renown-calibrate` |
| `similar` | future package | `@soverain/renown-embed` |
| `lsp` | launcher (future package) | `@soverain/renown-lsp` |
| `mcp` | launcher (future package) | `@soverain/renown-mcp` |

Pins:

1. **Byte behavior preserved.** For every invocation whose verb is
   `check|strip|index|query` and which uses no R1-new flag, no new `--profile` value, and
   no previously-RN101 input, stdout/stderr bytes and exit codes are identical to the m2
   implementation. Unknown verbs (outside the table) and missing files keep exiting `2`.
   The m2 §5.2 byte cross-checks re-run against the refactored router.
2. **Lazy dispatch, computed specifiers.** In-package verb modules and future packages are
   loaded with `await import(specifier)` where `specifier` is a *value read from the
   dispatch table* — never a string literal inside the `import()` call — so `tsc -b`
   resolves nothing that does not exist yet and root build-health stays green all wave.
   Seam shapes (cast once at the table, conformance-checked):
   - in-package module: `export function run(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number>` — argv = the args after the verb;
   - future package root: `export function runCli(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number>` — argv = `[verb, ...rest]` (one seam serves multi-verb packages; launchers resolve when the server exits).
   A failed import of a future package prints exactly
   `renown <verb>: not yet installed (provided by @soverain/<pkg>)` to stderr, exit `2` —
   the sanctioned dangling pattern. A failed import of an in-package module can occur only
   mid-R1 (module task not yet merged) and uses the same message with the package name
   `@soverain/renown-index`.
3. **Profile resolution rule** (shared by `check`, `strip`, `compile`, `ast`, `adopt`):
   M1 `profileForPath` first; when it returns null, lazily attempt
   `@soverain/renown-profiles-code` (`hostParserFor`/`stripHostDocument` per §3.4.4); if
   the package is not installed, the existing RN101 path runs (byte-identical to today —
   exit 1, reported diagnostic). Explicit `--profile` gains the values `ts-js` and
   `python`, routed the same lazy way; not installed →
   `renown: --profile <name> requires @soverain/renown-profiles-code (not yet installed)`,
   exit `2`. `--profile markdown|text` behavior is unchanged.
4. This monotonicity claim is contract: R1 changes the behavior only of invocations that
   previously exited non-zero (unknown verb, unknown `--profile`, RN101 inputs) or that
   use new flags.
5. **`index --profiles code`**: the only accepted `--profiles` value in R1 is the literal
   `code` (anything else: usage error, exit 2). It lazily imports
   `@soverain/renown-profiles-code` and passes `hostParserFor` as
   `IndexCorpusOptions.resolver` (§3.4). Not installed →
   `renown index: --profiles code requires @soverain/renown-profiles-code (not yet installed)`,
   exit `2`. Without the flag, `indexCorpus` is called exactly as m2 (no options argument).
6. **Identity flags on `query`**: `--expand-same-as <p>` and `--identity-class <c>` (both
   `type: "string"`) parse in the query option set now. If either is present, the router
   delegates the *entire* invocation — `runCli(["query", ...argvAfterVerb], env)` with the
   original args verbatim — to `@soverain/renown-identity` (computed specifier). Until R2
   lands that package, the import fails and prints exactly
   `renown query: identity expansion requires @soverain/renown-identity (not yet installed)`,
   exit `2`. No R2 wave will touch cli.ts: R2 implements the delegate.
7. No verb, `--help`, or an unknown verb: usage text listing all seventeen verbs, exit `2`
   (usage prose unpinned; the verb list and exit code pinned).

### 2.2 `src/ast.ts` — canonical occurrence graph (renown-spec §13.1.4)

`renown ast <file> [--profile <name>] [--root <path>] [--json]`

Always emits a single-line JSON envelope to stdout (the `--json` flag is accepted and
redundant). `--root` (default: cwd) locates the registry layers via
`loadRegistryEnvironment` — the *files*, not the index; no index database is touched.
Invalid environment → RX006, exit 2. Parse/partition failure → failure envelope, exit 1.
Usage/IO/missing profile per §2.1.3.

**Envelope `renown-ast/1` (FROZEN at wave close — C2):**

```jsonc
{ "ok": true, "schema": "renown-ast/1",
  "document": { "path": "<as given>", "profile": "<profile name>" },
  "sequences": [ { "id": "...", "parentId": "... | null", "virtualKind": "document" | null,
      "span": { "startByte": 0, "endByte": 0, "startLine": 1, "endLine": 1 } /* | null when virtual */,
      "value": "…", "rags": ["<ragId>", "…"] } ],
  "occurrences": [ { "id": "...", "targetId": "...", "targetKind": "sequence" | "rag",
      "name": "…", "lexeme": "…",
      "modifier": null /* | {"kind":"scalar","value":"0.7"} | {"kind":"interval","lower":"0","upper":"1","lowerClosed":true,"upperClosed":false} | {"kind":"set","values":["4","5"]} */,
      "metaRags": ["<ragId>", "…"],
      "span": { … } } ],
  "declarationsUsed": { "tags": { "<name>": { "dimension": "…", "scale": "…" } },
                        "undeclaredNames": ["…"] },
  "lints": [ /* RenownDiagnostic, RNL01 only */ ] }
// failure: { "ok": false, "schema": "renown-ast/1", "diagnostics": [RenownDiagnostic…] }
```

Pins: ids/spans are the stored node identities (m1 §1.9.2/.3 for native profiles; §3.4.2
host-remapped ids for code profiles — identical to what the indexer stores). The corpus
root (`#corpus`) is excluded; the document root row comes first, then sequences by
`(startByte, id)`; occurrences in document order. Modifiers serialize canonicalized.
`declarationsUsed.tags` lists exactly the document's names that carry a tag declaration in
the effective environment (sorted); `undeclaredNames` the rest (sorted). Library surface:

```ts
export interface AstEnvelope { /* the shape above */ }
export type AstOutcome = { readonly ok: true; readonly envelope: AstEnvelope } | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };
export function astDocument(source: string, path: string, parser: DocumentParser, environment: RegistryEnvironment): AstOutcome;
```

### 2.3 `src/adopt.ts` — collision report (renown-spec §13.1.5)

`renown adopt <file>... [--profile <name>] [--write] [--json]`

Reports pre-existing digraph/escape collisions in **prose content** (opaque/exempt bytes
are inert and never collide); changes files only under `--write`.

Collision kinds (closed set):

| kind | trigger (in prose content) | `--write` action |
|---|---|---|
| `open-digraph` | literal `{<` | escape → `\{<` |
| `close-digraph` | literal `>}` | escape → `\>}` |
| `escape` | pre-existing `\{<`, `\>}`, or `\^` spelling (renown would eat it as an escape — the file is not a compile fixpoint) | none — reported `unresolvable` |

**Envelope `renown-adopt/1` (FROZEN at C2)** — emitted with `--json`; human report
unpinned:

```jsonc
{ "ok": true, "schema": "renown-adopt/1", "written": false,
  "files": [ { "path": "…", "profile": "…",
      "collisions": [ { "kind": "open-digraph", "excerpt": "{<",
          "span": { "startByte": n, "endByte": n, "startLine": n, "endLine": n } } ],
      "unresolvable": 0 } ] }
```

Pins: exit `0` no collisions anywhere; `1` collisions reported, or `--write` left
`unresolvable` remainder; `2` usage/IO/partition failure (a file that fails partition is
exit 2 with its diagnostics on stderr — adopt precedes annotation, so hard failure is the
honest answer). Spans in host bytes. `--write` for code profiles edits content and
re-renders per §3.1.5 (line counts preserved). **Round-trip property (conformance):**
after a `--write` with `unresolvable: 0`, `check` passes and `strip` output equals the
*original* file bytes. Library surface:

```ts
export interface AdoptCollision { readonly kind: "open-digraph" | "close-digraph" | "escape"; readonly span: SpanOut; readonly excerpt: string; }
export interface AdoptFileReport { readonly path: string; readonly profile: string; readonly collisions: readonly AdoptCollision[]; readonly unresolvable: number; }
export function adoptScan(source: string, path: string, parser: DocumentParser): AdoptFileReport;      // pure
export function adoptRewrite(source: string, path: string, parser: DocumentParser): { readonly output: string; readonly report: AdoptFileReport }; // pure; CLI does IO
```

### 2.4 `src/compile.ts` — strip + source map (renown-spec §7, §13.1.2)

`renown compile <file> [--profile <name>] [--map <path>] [--json]`

Without `--json`: stdout = the stripped host output, byte-identical to `strip` for the
same input (conformance-cross-checked); `--map <path>` additionally writes the line map
as a JSON file. With `--json`: envelope on stdout (map inline; `--map` also writes it).

**Line map `renown-linemap/1` (FROZEN at C2)** — the cheap v1 format; full segment maps
are **explicitly deferred** (a later ADR):

```jsonc
{ "schema": "renown-linemap/1", "file": "<input path as given>",
  "pairs": [ [1, 1], [2, 2], [3, 5] ] }   // [outputLine, sourceLine], both 1-based
```

Pins: exactly one pair per output line; `outputLine` strictly increasing from 1;
`sourceLine` strictly increasing (strip deletes whole lines but never merges or reorders —
§7.1, H8; the alignment is deletion-only and unique). `sourceLine` = the source line of
the first byte emitted into that output line. Clean files (G10 hypothesis) ⇒ the identity
map. Code-host and text-profile compiles ⇒ identity map always (G12: no line is ever
removed); only the Markdown collapse produces gaps.

**Envelope `renown-compile/1` (FROZEN at C2):**
`{"ok":true,"schema":"renown-compile/1","output":"…","map":{…linemap…} | null}` /
`{"ok":false,"schema":"renown-compile/1","diagnostics":[…]}`. Exit codes as `strip`.
Library: `export function compileWithMap(source: string, path: string, parser: DocumentParser): CompileOutcome` with
`CompileOutcome = { ok: true; output: string; map: LineMap } | { ok: false; diagnostics: readonly RenownDiagnostic[] }`.

### 2.5 `src/export.ts` — `renown-dataset/1` (extensions-proposal §3.1)

`renown export --out <dir> [--root <path>] [--db <path>] [--format sqlite|jsonl|all] [--json]`

Exports the **indexed** corpus (`--root` walk-up default as m2 query; not indexed →
RX003 exit 2). Reads only the index database — never re-parses. `--out` required (else
usage, exit 2); `--format` default `all`. Parquet is **explicitly deferred** (recorded in
ADR-0007; the schema is designed so a parquet writer is purely additive).

**Dataset schema `renown-dataset/1` (FROZEN at C2).** Output files in `<dir>`:
`dataset.db` (sqlite), `documents.jsonl`, `sequences.jsonl`, `occurrences.jsonl`,
`full_pairs.jsonl`, `manifest.json`. Tables (JSONL rows carry the same keys; explicit
`null`s, never omitted keys):

```sql
CREATE TABLE documents (
  doc_id TEXT PRIMARY KEY,            -- DocumentId: corpus-relative forward-slash path
  path TEXT NOT NULL,                 -- equal to doc_id (kept for §3.1 shape compatibility)
  profile TEXT NOT NULL,
  content_hash TEXT NOT NULL          -- sha256 lowercase hex of the source bytes
);
CREATE TABLE sequences (
  seq_id TEXT PRIMARY KEY,            -- stored node id (m1 §1.9.2 / §3.4.2)
  doc_id TEXT NOT NULL,
  byte_lo INTEGER, byte_hi INTEGER,   -- NULL only on the document-root row
  parent_seq TEXT,                    -- NULL only on the document-root row
  text_hash TEXT NOT NULL             -- sha256 lowercase hex of the sequence value
);
CREATE TABLE occurrences (
  occ_id TEXT PRIMARY KEY,            -- stored rag id
  doc_id TEXT NOT NULL,
  seq_id TEXT,                        -- target sequence when level-0, else NULL
  carrier_occ TEXT,                   -- carrier occurrence when meta, else NULL (exactly one non-NULL)
  name TEXT NOT NULL,
  depth INTEGER NOT NULL,             -- 0 = level-0; 1 + carrier depth otherwise
  modifier_kind TEXT,                 -- 'scalar' | 'interval' | 'set' | NULL (bare)
  lo TEXT, hi TEXT,                   -- canonical decimal strings; scalar ⇒ lo = hi; NULL for bare/set
  lo_open INTEGER, hi_open INTEGER,   -- 0/1 (= NOT closed); NULL with lo/hi NULL
  set_json TEXT,                      -- JSON array of canonical decimals, ascending; NULL unless set
  dimension TEXT, scale TEXT,         -- from the effective tag declaration of name; NULL when undeclared
  source_lo INTEGER NOT NULL, source_hi INTEGER NOT NULL   -- host byte span of the lexeme
);
CREATE TABLE full_pairs (             -- full(v): one row per (sequence, inherited written pair) — a multiset
  seq_id TEXT NOT NULL,               -- non-virtual sequences only (I13)
  name TEXT NOT NULL,
  modifier_kind TEXT, lo TEXT, hi TEXT, lo_open INTEGER, hi_open INTEGER, set_json TEXT,
  provenance_occ TEXT NOT NULL        -- the level-0 occurrence contributing the pair
);
```

Pins:

1. **`full_pairs` ≡ the query engine's `full(v)`** (G2/G3): every level-0 occurrence
   contributes a row to its target sequence and to every non-virtual ancestor. Repeats are
   preserved as distinct rows (distinct `provenance_occ`). Conformance cross-check: scope
   answers recomputed from `full_pairs` equal `queryScope` over the §6.7 worked example
   and the modifiers corpus.
2. Failed documents are excluded from all four tables and listed (sorted) in
   `manifest.json.failedDocuments`; exit `1` when any exist, `0` otherwise (mirrors
   `index`).
3. Deterministic ordering (JSONL line order = sqlite insertion order): documents by
   `doc_id`; sequences by `(doc_id, byte_lo NULLS FIRST, seq_id)`; occurrences by
   `(doc_id, source_lo, occ_id)`; full_pairs by `(seq_id, name, provenance_occ)`.
4. `manifest.json`: `{ "schema": "renown-dataset/1", "corpusRoot": "<realpath>",
   "registryDigest": "…", "parserVersion": "renown-index/m2",
   "counts": { "documents": n, "sequences": n, "occurrences": n, "fullPairs": n },
   "failedDocuments": [], "generatedAt": "<ISO-8601 UTC>" }`. `corpusRoot` and
   `generatedAt` are excluded from every determinism assertion; everything else is not.
5. Exporting twice from the same index state produces byte-identical JSONL files;
   `dataset.db` is compared by query results, not file bytes.

**CLI envelope `renown-export/1` (FROZEN at C2):**
`{"ok":true,"schema":"renown-export/1","outDir":"…","formats":["sqlite","jsonl"],"counts":{…},"failedDocuments":[…]}`.
Library: `export interface ExportOptions { readonly out: string; readonly formats: readonly ("sqlite" | "jsonl")[]; }` ·
`export function exportDataset(handle: IndexHandle, corpusRoot: string, options: ExportOptions): ExportOutcome`
(`ExportOutcome` = ok/report or RX errors). This task also writes the §0.5 `index.ts` and
`errors.ts` additions `[ADR-0007]`.

**Envelope freeze:** every `schema` string in §2 (`renown-ast/1`, `renown-adopt/1`,
`renown-compile/1`, `renown-linemap/1`, `renown-export/1`, `renown-dataset/1`) is frozen
at wave close — checkpoint **C2**. R2–R4 consume these envelopes; changing one afterward
is a contract change (new ADR).

---

## 3. `@soverain/renown-profiles-code` — TS/JS + Python host profiles

### 3.0 The wrapper architecture (binding adjudication)

The frozen renown-core parser consumes raw source through a region mask with **identity
content** (the M1 profiles need nothing else): opaque bytes are skipped without emitting
block joins, and a tag token cannot begin immediately after an opaque run. Classifying
comment decoration as opaque would therefore break `^` tokens at content starts (the spec
§7.2 example), and classifying it as prose/exempt would pollute sequence values. H1's
content/render seam does not exist inside the core — so this package supplies it **around**
the core, and renown-core stays byte-frozen:

1. **Partition** the host file into prose/exempt/opaque regions with per-line decoration
   records (§3.1/§3.2).
2. **Assemble the content stream**: decoration-stripped prose lines; lines of one block
   joined by `\n`; consecutive blocks joined by one blank line (`\n\n`) — H3 exactly. Every
   join byte is *synthetic* (maps to no host byte); every content byte maps to its host
   byte.
3. **One core parse**: `parseDocument(content, { documentId, profile: textProfile })`.
   The text profile is the identity-content, H5-exempting, no-collapse profile — H4 ("one
   core") holds because the core pushdown runs unmodified over the content stream, and
   `stripDocument` with `textProfile` never removes lines (the §7.1 collapse is
   markdown-only), which is exactly H8/G12 for source hosts.
4. **Remap to host coordinates**: rebuild the graph with every span translated through the
   byte map (span start = host byte of the first non-synthetic byte; span end = host byte
   after the last) and every node id **recomputed** from the remapped span
   (`${documentId}#b${start}-${end}` — ids are pure functions of spans, m1 §1.9.2), with
   all parent/target/rag references translated. Lines from host line starts. The remapper
   verifies the rebuilt graph with `validateGraph` and that remapped ids are collision-free
   (violation ⇒ RP001 — an internal bug, never user input). Lints (RNL01) pass through
   with remapped spans.
5. **Host-shaped strip** (H8): strip the content stream with the core, redistribute the
   stripped content lines 1:1 back onto the recorded prose lines (line counts are
   preserved by step 3; the inter-block synthetic blank line is dropped during
   redistribution), re-render each changed line as `prefix + content′ + suffix`; a line
   whose content became empty renders as `prefix.trimEnd() + suffix.trimStart()` (the
   §7.2 `# {<…>}` → `#` rule). Unchanged lines and all exempt/opaque bytes are copied from
   the original byte slices (G11).

Inherited, published behavior: the core's divergence-line rule applies to the *content*
stream — an open sequence reaching an indented-code-shaped content line fails RN008, for
code hosts too. This inheritance is part of each profile's published divergence set (loud,
never silent — H9's direction).

### 3.1 `src/ts-js.ts` — TypeScript/JavaScript scanner (spec §2.3)

Extensions (via §3.3 dispatch): `.ts .tsx .js .jsx .mts .cts .mjs .cjs` and their `.rn`
compounds.

1. **Prose** = line comments (`//…` to end of line) and block comments (`/*…*/`) reached
   in unambiguous code state, including comments inside `${…}` template interpolation
   code (interpolation re-enters code state; nesting tracked). Everything else — strings,
   template-literal text, regexes, program tokens, the shebang line — is **opaque**.
2. **Conservative by construction** (H11): at a `/` in code state the scanner applies the
   prev-significant-token rule (after an identifier, number, `)`, `]`, or postfix context
   ⇒ division; else regex start). Where the context is still ambiguous, the scanner
   classifies through the end of the line as opaque and continues — uncertainty may hide
   prose as opaque or fail loudly (RN102), but may **never** expose possible program text
   as prose. Comments not recognized are the published false-negative direction.
3. **Decoration** (per prose line): `//` plus one optional space; block-comment `/*`/`*/`
   delimiters; the JSDoc gutter (optional whitespace + `*` + one optional space) on
   interior lines of block comments where every interior line carries it. The per-line
   invariant `prefixBytes + contentText + suffixBytes === source.slice(hostStart, hostEnd)`
   is exact (this *is* H1's `render(content) = id` for clean prose, testable per line).
4. **Blocks** (H3): consecutive line comments separated only by whitespace form one prose
   block; each block comment is one block.
5. **Failure, never guessing** (H9): an unterminated block comment, string, template
   literal, or regex at EOF ⇒ partition failure, diagnostic code **RN102** (the m1
   host-partition code — the RnCode union is frozen; profile identity rides the message
   and span, both pinned to the opening construct).
6. **H11 artifacts** (all under `conformance/fixtures/renown-profiles/`, `[ADR-0007]`):
   golden region files `<fixture>.regions.json` (ordered `[kind, startByte, endByte]`
   triples, computed once by this task then frozen); the published divergence set
   `divergences-ts-js.json` — every known divergence from a host-conforming lexer, each
   entry `{ "case": …, "direction": "prose-hidden-as-opaque" | "loud-failure", "example": … }`
   (no other direction may appear — that is the safety claim); real-world golden-region
   tests over the §5.1 corpus with **zero opaque-to-prose divergences**.

### 3.2 `src/python.ts` — Python scanner (spec §2.3)

Extensions: `.py .pyi` and their `.rn` compounds.

1. **Prose** = `#` comments found by a string-aware tokenizer, and module/class/function
   docstrings — a string-literal expression statement in first-statement position of its
   suite, recognized by an indent/header-aware statement classifier (the lexical
   approximation the spec sanctions). Anything the classifier is unsure of is opaque —
   the divergence set is **false-negative-only**, published as
   `divergences-python.json` (same shape and direction rule as §3.1.6).
2. All other string literals (including all f-strings), all code, the shebang, and the
   encoding-declaration line are **opaque**.
3. **Decoration**: `#` plus one optional space for comments; for docstrings, the quote
   delimiters and the declared indentation are prefix/suffix bytes, restored exactly by
   render (§3.0.5). Consecutive `#` comments separated only by whitespace form one block;
   each docstring is one block.
4. Unterminated string ⇒ RN102 (as §3.1.5). Changing a docstring can change `__doc__` —
   the profile makes no same-program claim (spec §2.3); H6 still holds for code bytes.
5. H11 artifacts as §3.1.6 (`<fixture>.regions.json`, `divergences-python.json`,
   real-world corpus, zero opaque-to-prose divergences).

### 3.3 `src/resolve.ts` (+ `src/host.ts`) — dispatch and the host engine

`host.ts` implements §3.0 steps 2–5 (`contentStream`, `remapGraph`, `parseHostDocument`,
`stripHostDocument`); `resolve.ts` implements dispatch and the package surface. Public
surface (all re-exported flat from `src/index.ts` by the resolve task, `[ADR-0007]`):

```ts
export type CodeProfileName = "ts-js" | "python";
export interface CodeProfile { readonly name: CodeProfileName; scan(source: string, documentId: DocumentId): ScanOutcome; }
export type ScanOutcome =
  | { readonly ok: true; readonly regions: readonly HostRegion[];    // H1 total partition (golden-testable)
      readonly blocks: readonly ProseBlock[] }
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };  // RN102
export interface ProseBlock { readonly lines: readonly ProseLine[]; }
export interface ProseLine { readonly hostStartByte: number; readonly hostEndByte: number;
  readonly prefixBytes: string; readonly contentText: string; readonly suffixBytes: string; }
export const tsJsProfile: CodeProfile;
export const pythonProfile: CodeProfile;
export function codeProfileByName(name: string): CodeProfile | null;
export function profileForPathExtended(path: string): CodeProfile | HostProfile | null;
  // dispatch (H10): compound `.x.rn` names select by penultimate extension; plain code
  // extensions (§3.1/§3.2 lists) select directly; everything else falls through to M1
  // profileForPath (so `.rn` alone stays markdown and `.txt` stays text).
export function parseHostDocument(source: string, documentId: DocumentId, profile: CodeProfile): ParseOutcome;  // renown-core shape, host coordinates
export function stripHostDocument(source: string, documentId: DocumentId, profile: CodeProfile): StripOutcome;
export function hostParserFor(path: string): DocumentParser | null;   // §3.4.4 seam; total dispatch incl. M1 fall-through
export class RenownProfilesError extends Error { readonly code: RpCode; }
export type RpCode = "RP001" | "RP002";
```

`hostParserFor` returns, for code paths, `{ profileName, parse }` built on
`parseHostDocument`; for M1-native paths, the same wrapper over `profileForPath` +
`parseDocument`; null when neither dispatches. Compound-name compile output naming
(`.ts.rn` → drop the final `.rn`) is a CLI/R3 concern, not this package's.

### 3.4 `renown-index/src/indexer.ts` amendment (amends m2 §2.3 under ADR-0007)

```ts
export interface DocumentParser { readonly profileName: string;
  parse(source: string, documentId: DocumentId): ParseOutcome; }
export type DocumentParserResolver = (path: string) => DocumentParser | null;
export interface IndexCorpusOptions { readonly resolver?: DocumentParserResolver; }
export function indexCorpus(handle: IndexHandle, corpusRoot: string,
  env: Readonly<Record<string, string | undefined>>, options?: IndexCorpusOptions): IndexOutcome;
```

Pins:

1. **Strictly opt-in.** With `options?.resolver` absent, the implementation runs the
   existing code path unchanged — eligible files, parse calls, stored rows, reports, and
   `checkpoints/m2-demo.sh` all byte-identical (§0.4.1).
2. With a resolver: the eligible set = paths where the resolver returns non-null; each
   document is parsed by its `DocumentParser.parse`; `documents.profile` stores
   `profileName`; stored node ids/spans are the outcome's (host-remapped — the index
   still "stores them verbatim and never re-derives", m2 §2.6.1). Walk rules (dot-segment,
   `node_modules`, `dist`, symlink skips; lexicographic DFS), hash-based invalidation,
   transactional replacement, and idempotence (m2 §2.3.3–.5) are unchanged and apply to
   the widened set. Re-indexing with a *different* resolver is an ordinary
   document-set/content change handled by the same invalidation rules (`removed` counts
   departures).
3. `parser_version` stays `"renown-index/m2"` — default behavior is unchanged and the
   resolver is caller-scoped; bumping it remains a contract change.
4. **The seam is structural.** `DocumentParser` here and the return shape of
   `hostParserFor` (§3.3) are identical by construction; neither package imports the
   other's type. Conformance asserts mutual assignability. Suites test the amendment with
   a local fake resolver (no dependency on the profiles package); the real end-to-end
   `--profiles code` walk is the fan-in task's job (§5.2.3).

---

## 4. Error codes

### 4.1 RX-class additions (`@soverain/renown-index`; table m2 §4.2 rows 1–8 unchanged)

| Code | Meaning |
|---|---|
| RX009 | export output location invalid or unwritable (`--out` missing at IO time, unwritable, or a non-directory) |
| RX010 | unsupported export format (anything but `sqlite`, `jsonl`, `all`) |

RX006 additionally covers the §1.3 new-kind incompatibilities and cross-referential
pool-policy failures; RX008 the §1.1 shape/path/grammar rejections. `ast`/`adopt`/
`compile` introduce no codes (their failures are RenownDiagnostics or usage exits).
`errors.ts` is edited only by the export task (§0.5).

### 4.2 RP-class (`@soverain/renown-profiles-code`)

| Code | Meaning |
|---|---|
| RP001 | internal invariant violation (non-total partition, remap id collision, redistribution mismatch) — a bug, thrown, never a user outcome |
| RP002 | invalid profile name where a `CodeProfileName` is required |

Hostile input never throws: scan failures are `{ ok: false }` outcomes carrying **RN102**
(host-partition failure; the frozen RnCode union is not extended) with spans on the
offending construct. RN101 (no profile for path) remains CLI-level, unchanged.

---

## 5. Fixtures and conformance

### 5.1 Pre-committed fixture inputs (`[ADR-0007]`, inputs only)

Authored **by tdd-developer at pre-dispatch** (the architect's writable formats are
md/json; `.ts`/`.py` sources are not among them — Wave-B's architect-authored `.rn`
fixtures were markdown). Committed before the first R1 dispatch:

| File | Content |
|---|---|
| `conformance/fixtures/renown-profiles/ts/basic.ts` | line + block comments, strings, template with `${…}` comment, division-after-identifier |
| `conformance/fixtures/renown-profiles/ts/jsdoc.ts` | JSDoc gutter blocks (uniform and non-uniform gutters) |
| `conformance/fixtures/renown-profiles/ts/edge-regex.ts` | regex-vs-division ambiguity vectors incl. `//`-lookalikes inside regexes/strings |
| `conformance/fixtures/renown-profiles/ts/unterminated.ts` | unterminated block comment (RN102 vector) |
| `conformance/fixtures/renown-profiles/ts/annotated.ts.rn` | sequences + tags in comments, incl. a cross-comment span and the §7.2-style two-line annotation |
| `conformance/fixtures/renown-profiles/py/basic.py` | comments, shebang + encoding line, strings |
| `conformance/fixtures/renown-profiles/py/docstrings.py` | module/class/def docstrings, non-docstring triple-quoted strings, f-strings |
| `conformance/fixtures/renown-profiles/py/unterminated.py` | unterminated string (RN102 vector) |
| `conformance/fixtures/renown-profiles/py/annotated.py.rn` | the renown-spec §7.2 example verbatim + docstring annotations |
| `conformance/fixtures/renown-profiles/real-world/*.ts` (3–5 files) | frozen snapshots of real repo TS sources (e.g. `tokens.ts`, `db.ts` excerpts) |
| `conformance/fixtures/renown-profiles/real-world/*.py` (2 files) | real-world-shaped Python (stdlib-style) |
| `conformance/fixtures/renown/fuzz-seeds.json` | `{ "seeds": [ints], "ciCases": 1000, "deepCases": 100000 }` |
| `conformance/fixtures/renown/registry-v2.json` | @2 corpus layer exercising all four kinds + `pool: "max"`/`"sum"` |
| `conformance/fixtures/renown/registry-v2-user-layer.json` | @1 user layer for @1×@2 layer-mix vectors |
| `conformance/fixtures/renown/registry-v2-conflict.json` | entity `card` mismatch + pool-policy/dimension `reduction` mismatch → RX006 vectors |

Computed-then-frozen by tasks (golden-vector pattern, `[ADR-0007]`):
`renown-profiles/**.regions.json`, `divergences-ts-js.json`, `divergences-python.json`
(profile/resolve tasks). tdd-developer also computes, on main **before** the registry task
merges, the two @1 digest hex literals of §1.5 and embeds them in the registry suite.

### 5.2 Conformance suites (R1 additions)

**§5.2.1 `conformance/renown/fuzz-grammar.ts`** — grammar fuzzing vs an EBNF oracle.
The suite contains an independent recognizer written directly from renown-spec §3.2's
EBNF + §3.3's boundary rules (it may import nothing from `renown-core` except types; the
SUT is `parseDocument`). A seeded deterministic generator (seeds from `fuzz-seeds.json`)
produces documents mixing valid grammar productions, mutations, and digraph/escape noise.
Assertions per case: (a) no throw; (b) accept/reject agreement with the oracle; (c) on
accept, `stripDocument` succeeds. CI runs `ciCases` per seed batch; setting env
`RENOWN_FUZZ_DEEP=1` runs the `deepCases` (10⁵) sweep — env-gated, never in the default
`bun test`. Divergences found are minimized into committed regression fixtures, not
silently tolerated.

**§5.2.2 `conformance/renown/roundtrip-and-guarantees.ts`** (2 subtasks) —
st1 **G10 real-corpus round-trip + G12**: every tracked repo `.md`/`.rn` file that passes
`check` strips byte-identically to its stripped fixpoint (clean files to themselves); the
known-divergence fixtures are asserted to fail loudly (RN008 path), not skipped; G12 over
the §5.1 code corpus + `.txt`: `stripHostDocument`/text-profile strip preserve physical
line count and order exactly (and the §2.4 map is the identity). st2 **G13/G14
properties** (fast-check style, seeded): G13 — generated atoms survive parse → compile →
exact-key round trips un-decomposed (`vintage-1996` never becomes siblings; exact keys
partition by canonical spelling); G14 — generated modifiers against generated @2
declarations are accepted exactly when their denotation is admitted (bound-by-bound incl.
openness), and no value is ever rescaled (`90` ≠ `0.9` under percent encodings; RN006
fires rather than converts).

**§5.2.3 `conformance/renown-index/dataset-and-verbs.ts`** — the fan-in. Indexes the
query corpus + the §5.1 code corpus into a temp `SOVERAIN_HOME` with `--profiles code`;
end-to-end over the real CLI (subprocess): every §2 verb's envelope validates against its
pinned schema string and shape; `export` → `full_pairs` cross-check vs `queryScope`
(§2.5.1); `adopt --write` round-trip property (§2.3) on a temp copy; `compile --map`
invariants; the §2.1.2/.6 not-installed messages byte-exact for `algebra`, `entities`,
`judge`, `calibrate`, `pool`, `report`, `similar`, `lsp`, `mcp`, and
`query --expand-same-as`; default-walk byte identity vs an m2-only index of the same
corpus. Owns `checkpoints/r1-demo.sh` and `conformance/node-smoke-r1.mjs` (builds
`renown-profiles-code` with `bunx tsc -b packages/renown-profiles-code`, imports its
`dist/` root under stock Node, partitions a small TS source).

### 5.3 `conformance/fixtures-r1.ts`

Created by the registry task with all §5.1 registry fixture exports
(`REGISTRY_V2`, `REGISTRY_V2_USER_LAYER`, `REGISTRY_V2_CONFLICT`, `PROFILES_CORPUS_DIR`,
`FUZZ_SEEDS` — `new URL(...)` constants, fixtures.ts style); extended once by the export
task (dataset-era exports it needs). Owned by stream A exclusively; streams B/C use local
constants (§0.5). `conformance/fixtures.ts` and `fixtures-m{2,3}.ts` are not edited in R1.

### 5.4 Determinism pins

1. Node identities: for native profiles, m1 §1.9.2 verbatim (unchanged); for code
   profiles, §3.4.2 host-remapped ids — recomputed from remapped spans, so the id ↔ span
   equation `id = path#b{start}-{end}` holds corpus-wide in both worlds. `ast` envelope
   ids ≡ stored index ids ≡ query/inspect ids.
2. `environmentDigest`: §1.5 mechanism; stability theorem oracled by pre-change literals.
3. `parser_version` `"renown-index/m2"` unchanged (§3.4.3).
4. Dataset determinism: §2.5.3–.5 (orderings pinned; JSONL byte-deterministic;
   `corpusRoot`/`generatedAt` excluded).
5. Profile scans are pure functions of (source, documentId): same bytes ⇒ same regions,
   blocks, and diagnostics. The per-line invariant §3.1.3 is exact.
6. Line maps: §2.4 invariants (total, strictly increasing both columns).

---

## 6. Task → contract-section map (13 tasks; DAG in architecture.md §2.4)

| # | task.file | Contract § | Notes |
|---|---|---|---|
| 1 | `packages/renown-index/src/registry.ts` | §1 | creates `conformance/fixtures-r1.ts` (§5.3) |
| 2 | `packages/renown-index/src/indexer.ts` | §3.4 | structural seam; fake-resolver tests only |
| 3 | `packages/renown-index/src/cli.ts` | §2.1 | the router, written once; needs #2's 4-arg `indexCorpus` |
| 4 | `packages/renown-index/src/ast.ts` | §2.2 | |
| 5 | `packages/renown-index/src/adopt.ts` | §2.3 | |
| 6 | `packages/renown-index/src/compile.ts` | §2.4 | |
| 7 | `packages/renown-index/src/export.ts` | §2.5 | writes `renown-index/src/index.ts` + `errors.ts` `[ADR-0007]`; extends fixtures-r1.ts |
| 8 | `packages/renown-profiles-code/src/ts-js.ts` | §3.1 | freezes its region goldens + `divergences-ts-js.json` `[ADR-0007]` |
| 9 | `packages/renown-profiles-code/src/python.ts` | §3.2 | freezes its goldens + `divergences-python.json` `[ADR-0007]` |
| 10 | `packages/renown-profiles-code/src/resolve.ts` | §3.0, §3.3 | 2 subtasks (host.ts engine, then dispatch); writes `profiles-code/src/index.ts` `[ADR-0007]` |
| 11 | `conformance/renown/fuzz-grammar.ts` | §5.2.1 | env-gated deep sweep |
| 12 | `conformance/renown/roundtrip-and-guarantees.ts` | §5.2.2 | 2 subtasks (G10+G12; G13/G14) |
| 13 | `conformance/renown-index/dataset-and-verbs.ts` | §5.2.3 | owns `checkpoints/r1-demo.sh`, `conformance/node-smoke-r1.mjs` |

Executors implement signatures verbatim; each task's `subagent_context` = its contract
sections + the normative sections named there — nothing else (m2 §6 notes 1–3 bind here
too: hermetic temp homes; parsing imported only from package roots; no authority
vocabulary anywhere in these surfaces).
