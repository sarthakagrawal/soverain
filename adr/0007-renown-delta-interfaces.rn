# ADR-0007: Wave-R1 renown-delta public interfaces (P0 completion: code profiles, verb router, registry@2, export)

## Status

accepted (2026-08-12)

## Context

The Renown deep-build program (approved plan, 2026-08-12) executes the full
`renown/renown-implementation-plan.md` scope against the frozen spec
(`specs/normative/renown-spec-1.0.md`) on top of the ~60% of Phase 0 already landed under
ADR-0005/0006 (`@soverain/renown-core`, `@soverain/renown-index`). Wave R1 builds the P0
delta: WP0.4 (TS/JS + Python profiles), WP0.7 delta (`ast`/`adopt`/`compile` verbs),
WP0.8 (`renown export` → `renown-dataset/1`), WP0.9 delta (fuzzing, G10/G12/G13/G14).
Per the milestone-entry protocol (architecture.md §2.2, ADR-0005/0006 pattern), the
binding contract is pre-committed as `specs/contracts/r1-interfaces.md` and the 13-task
DAG as architecture.md §2.4. Executors implement signatures verbatim; all R1
guarded-surface commits cite `[ADR-0007]`.

## Decision

1. `specs/contracts/r1-interfaces.md` is the binding public-interface contract for Wave
   R1. Changing a signature, error code, schema object, pinned string, envelope, or
   fixture named there is a contract change: new ADR + conformance update, per
   architecture.md §5. It **amends** m2-interfaces §2.2/§2.3/§2.5 under this ADR; the m2
   file text is not edited (contracts are append-only).
2. Design adjudications made by the r1 contract (recorded here for visibility):
   - **Verb router, complete at birth** (r1 §2.1): `renown-index/src/cli.ts` is refactored
     once into a table-driven router whose verb table is frozen for the whole program —
     `check strip compile index query ast adopt export algebra entities judge calibrate
     pool report similar` plus the `lsp`/`mcp` launchers. `check|strip|index|query` keep
     m1 §1.7 / m2 §2.5 byte behavior (the m2 conformance cross-checks re-run against the
     router). New in-package verbs and future-package verbs are reached by lazy
     `import()` of **computed specifiers** (never literals — `tsc -b` must resolve
     nothing that does not exist yet); a missing package exits `2` with the pinned
     "not yet installed" message — the sanctioned Wave-B dangling pattern. The two R2
     identity flags (`--expand-same-as`, `--identity-class`) parse on `query` now and
     delegate the whole invocation to `@soverain/renown-identity.runCli` when present, so
     no later wave touches cli.ts. Seams: in-package modules export
     `run(argv, env) → Promise<number>`; packages export `runCli(argv, env)` (argv
     includes the verb).
   - **Registry format `renown/registry@2`** (r1 §1): JSON, extending
     `renown/registry@1` (ADR-0006) with declaration kinds `entity` (card path, optional
     kind), `proposition` (optional card), `adapter` (manifest path), `pool-policy`
     (dimension, reduction ∈ none|max|sum, named independence note), and the dimension
     `pool` field widened to `none|max|sum`. @1 files parse unchanged; @2-only content
     requires the @2 schemaVersion. Conjunctive merge extends to the new kinds
     (identical-or-RX006, never precedence); RN006's firing table is untouched (new kinds
     impose no occurrence checks in R1). `INDEX_SCHEMA_VERSION` stays 1; new kinds are
     not persisted to the index database in R1.
   - **Digest byte-stability rule** (r1 §1.5): the digest input keeps the constant inner
     schemaVersion `renown/registry-effective@1`; `pool` was already serialized under @1;
     the four new sections enter the digest input **only when non-empty**. Theorem: every
     @1-expressible environment digests byte-identically under @2 code — oracled by hex
     literals computed on main before the registry task merges. Frozen m2 fixtures
     (`query-expected.json`, reindex vectors) therefore do not churn.
   - **Code profiles are a wrapper around the frozen core** (r1 §3.0): the M1 parser has
     no content/render seam (identity-content profiles only; opaque runs suppress tag
     boundaries; the §7.1 collapse is markdown-only). So `@soverain/renown-profiles-code`
     partitions the host file with per-line decoration records, assembles the H3 content
     stream (blocks joined by one blank line; join bytes synthetic), runs **one core
     parse** over it with the text profile (H4 preserved; H8/G12 by construction), and
     remaps every span/id back to host coordinates (ids recomputed from remapped spans —
     the m1 id ↔ span equation holds corpus-wide). renown-core is not modified anywhere
     in R1.
   - **Conservative scanners, published divergence** (r1 §3.1–§3.2, H11): TS/JS
     regex-vs-division ambiguity resolves to opaque-or-RN102, never prose; Python
     docstrings via indent/header-aware statement classification with a
     false-negative-only divergence set. Both profiles publish
     `divergences-{ts-js,python}.json` and frozen region goldens under
     `conformance/fixtures/renown-profiles/` — **new frozen goldens** guarded by this
     ADR. RN1xx is not extended: code-host partition failures reuse RN102 (the RnCode
     union is frozen in renown-core).
   - **Indexer amendment, strictly opt-in** (r1 §3.4, amending m2 §2.3): `indexCorpus`
     gains an optional `IndexCorpusOptions.resolver` (a structural `DocumentParser` seam;
     no static dependency between renown-index and renown-profiles-code in either
     direction). With no resolver the walk is byte-identical to m2 —
     `checkpoints/m2-demo.sh` and the default repo index do not change. `--profiles code`
     is the only CLI activation. `parser_version` stays `"renown-index/m2"`.
   - **`renown-dataset/1`** (r1 §2.5): sqlite + JSONL export of
     documents/sequences/occurrences/full_pairs per extensions-proposal §3.1, keyed by
     the repo's span-derived node ids; `full_pairs` must equal the query engine's
     `full(v)` (G2/G3, conformance-cross-checked); failed documents excluded and listed
     in the manifest; deterministic orderings pinned. **Parquet is deferred** (additive
     later; recorded decline).
   - **Envelope freeze = C2**: `renown-ast/1`, `renown-adopt/1`, `renown-compile/1`,
     `renown-linemap/1`, `renown-export/1`, `renown-dataset/1` freeze at R1 close;
     R2–R4 (algebra SQL oracle, identity, calibrate, LSP/MCP) consume only envelopes.
   - **Error codes**: RX009/RX010 added (export); new package class RP (RP001 internal
     invariant, RP002 bad profile name) per the one-error-class-per-package convention.
   - **No new npm dependencies in R1**; `arktype` reused in the new package (one
     validation library per capability class).
3. **Plan-§2 amendment record** — the implementation plan's "locked decisions" are
   re-adjudicated against landed repo law (approved plan, "Plan-decision
   reconciliations"); this ADR is the decisions-record entry:
   1. *Registry `renown.toml` + lockfile* → **amended**: JSON `renown/registry@1`
      extended to `@2` (above); no TOML migration. `.renown/lock.json` (active card
      versions) is deferred to R2's identity stream (r2 contract will pin it).
   2. *Canonical decimal* → already law (CONFLICTS #2; `canonicalDecimal`/
      `compareDecimal` shipped and goldened).
   3. *Content-derived occurrence IDs + rename map + daemon* → **amended: span-derived
      IDs stand** (`path#b{start}-{end}`, ADR-0006-frozen in goldens). Content-derived
      IDs, the persisted rename map, and the daemon are **deferred indefinitely**; R2's
      binding cache keys on `(document path, span, introduction commit)`; the LSP server
      (R3) is the resident process; rename tolerance comes from reindex + git-history
      resolution.
   4. *Whitespace-scar algorithm* → already law (m1 §1.9.6, goldened).
   5. *Token-boundary classes* → already law (§3.3 rule 4 as implemented + contrastive
      fixtures).
   6. *Diagnostics catalog* → extend per-package: RN/RNL (core, frozen), RX (index,
      +RX009/RX010), RP (profiles); later layers add their own classes (r2/r3 contracts).
   7. *Aggregation v1 `pool: none|max|sum`* → the declaration side lands in R1
      registry@2 (above); execution lands in R2 calibrate (`renown pool` runs only
      declared reductions, multiset always alongside — I12/G15).
   8. *Dimension declarations bind meta-tag occurrences* → confirmed law (m2 §2.2.3
      "meta-rag occurrences are checked identically"; re-asserted in R1 conformance).
   Additional standing declines re-affirmed for this program: **no sqlite-vec** (native
   extension violates ADR-0003 §2's zero-native-dependency law; embeddings use pure-TS
   vectors over SQLite BLOBs, brute-force < 10⁵ sequences per the extensions proposal,
   ANN-swappable later); **parquet deferred** (above); scar/decimal/boundary decisions
   already law via CONFLICTS + m1 §1.9.
4. **Frozen-golden posture**: intended changes to *existing* frozen goldens this wave —
   **none** (the §0.4 stability laws: default-walk byte identity and digest stability are
   contract theorems, tested). New frozen artifacts added under this ADR: the H11 region
   goldens and divergence sets, `fuzz-seeds.json`, the registry@2 fixtures, and
   `conformance/fixtures-r1.ts`'s referenced inputs (r1 §5.1). The existing suite (732
   tests at R1 entry) must stay green under every R1 task — all new behavior is
   opt-in/additive.
5. Scaffold: `packages/renown-profiles-code/{package.json,tsconfig.json}` pre-committed
   with ADR-0005 §3 export conditions, engines `node >= 24`, deps `arktype` +
   `@soverain/renown-core` (`*`), tsconfig referencing `../renown-core`. Root
   `package.json` is untouched all wave (the existing `renown` script front door carries
   every new verb); root `tsconfig.json` gains the package reference only in the R1 gate
   commit together with the build-health package-list extension.

## Consequences

- R1 TaskRequests cite their r1 contract sections in `subagent_context`; executors
  implement verbatim; every guarded commit (`*/src/index.ts`,
  `conformance/fixtures/**`) carries `[ADR-0007]`.
- Single-writer law (r1 §0.5): `renown-index/src/index.ts` + `errors.ts` are written this
  wave only by the export task; `renown-profiles-code/src/index.ts` only by the resolve
  task; `conformance/fixtures-r1.ts` is stream-A-owned (registry creates, export extends);
  streams B/C use suite-local fixture URLs.
- cli.ts is frozen after its R1 task: R2 (algebra/identity/calibrate/embed CLIs), R3
  (lsp/mcp launchers), and the identity query flags all arrive through the pinned lazy
  seams. **Verb-table completeness is a merge-gate review item for the cli task** —
  a missing verb reopens cli.ts mid-program, which this ADR forbids.
- The H11 divergence sets and region goldens become the safety record for the
  source-profile claim: a code profile may enter `profileForPathExtended` dispatch only
  with zero opaque-to-prose divergences on the committed corpus; false-negative lists are
  published, not hidden.
- The C2 envelope freeze at R1 close is the API the rest of the program builds against;
  the R2 SQL oracle diffs against `renown-dataset/1` as its conformance ground truth.
- The plan-§3 amendments (span-derived IDs; JSON registry; no daemon) bind R2's identity
  contract (r2-interfaces will cite this ADR's amendment record rather than re-litigate).
