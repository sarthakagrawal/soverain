# ADR-0006: Wave-B public interfaces (M2 renown-index ∥ M3 harkness ∥ M4 writ) and their contracts

## Status

accepted (2026-07-27)

## Context

Wave B dispatches three parallel milestone streams — M2 (`@soverain/soverain-sqlite`,
`@soverain/renown-index`), M3 (`@soverain/harkness-core`, `@soverain/harkness-run`),
M4 (`@soverain/writ-core`) — whose `/src/index.ts` entries and `conformance/fixtures/`
additions are ADR-guarded surfaces (ADR-0003 §4). Per the milestone-entry protocol
(architecture.md §2.2, ADR-0005 pattern), the binding interface contracts are
pre-committed as `specs/contracts/m2-interfaces.md`, `m3-interfaces.md`, and
`m4-interfaces.md`; the task DAGs live in architecture.md §2.3. Executors implement
signatures verbatim; all Wave-B guarded-surface commits cite `[ADR-0006]`.

## Decision

1. The three contract files are the binding public-interface contracts for their
   milestones. Changing a signature, error code, schema object, pinned encoding,
   pinned string, or fixture named there is a contract change: new ADR + conformance
   update, per architecture.md §5.
2. Design adjudications made by those contracts (recorded here for visibility):
   - **SQLite seam** (m2 §1): one synchronous interface over `bun:sqlite` /
     `node:sqlite` selected by `process.versions.bun` via `createRequire`; positional
     `?` parameters only; pinned open pragmas (WAL, foreign_keys, synchronous=NORMAL,
     busy_timeout=5000); `user_version` migrations, contiguous from 1, fail-closed
     when the database is ahead (SQ004). `@soverain/soverain-sqlite` has zero npm
     dependencies; no dependency-registry entry is needed anywhere in Wave B (SQLite
     rides runtime builtins — the ADR-0003 §2 zero-native-dependency property holds).
   - **`$SOVERAIN_HOME` resolution** (m2 §1.4): `resolveDataDir(component)` =
     `$SOVERAIN_HOME/<component>` when set (must be absolute), else
     `~/.{component}` — giving `~/.renown/index.db` and `~/.hark/audit.db` by default
     and fully hermetic test homes.
   - **Registry file format `renown/registry@1`** (m2 §2.2): renown-spec-1.0 §5.1
     leaves the format tooling-defined; v1 pins JSON layers (user + corpus),
     conjunctive merge with invalid-environment on any incompatibility (never
     precedence), and the RN006 firing table — completing the M1-deferred Prop 6/G8
     suite and activating the reserved RN006 code.
   - **Float mirrors are candidate-only** (m2 §2.6.3, CONFLICTS #2): the interval
     index stores pre-widened float bounds; every candidate is exact-rechecked via
     `compareDecimal` on canonical decimal strings.
   - **Unified `renown` front door** (m2 §2.5): the root `renown` script repoints to
     `renown-index/src/cli.ts` (verbs check|strip|index|query); check|strip are
     byte-pinned to m1-interfaces §1.7 and conformance-cross-checked against the
     renown-core bin, which is unchanged (products-1.0 standalone row).
   - **renown-index never interprets tags as authority** (m2 §6.3): no authority
     vocabulary in its surface; its `soverain-ir` workspace dep is dormant in M2
     (architecture.md §2.3 Discrepancy 7).
   - **Audit split** (m3 §1.4/§2.3): harkness-core owns the audit *record shape* and
     the `AuditSink` seam (pure); harkness-run owns the append-only SQLite store.
     Resolves dev_plan's core-side "audit DB" against the §1 DAG.
   - **The contractual grounding string** is exported as `UNGROUNDED_SCOPE_ERROR`
     (m3 §1.1), byte-exact per harkness-grounding-1.0 amendment 1; conformance
     compares `===`.
   - **ValidatedIR is a byte seam** (m3 §1.3): templates compile to a Definition of
     kind `scope` with **pinned constant provenance** (policyDigest is a pure function
     of the template); the broker receives the canonical *text* and re-decodes it as
     hostile input — the same discipline the M12 Rust broker repeats.
   - **Landlock-representability at grounding, both modes** (m3 §2.1): the v1
     planner's rules are ported normatively — reads unrestricted; creation-class
     grants only via exact paths, `in` sets, `prefix`, or subtree globs; violation
     kinds `unsupported-extension-write` and `unsupported-pattern-write` verbatim from
     v1 plus `unsupported-resource-predicate-write` for negation over resources;
     unrepresentable policies are **rejected, never approximated**, in advisory mode
     too, so M12's parity suite needs no policy drift.
   - **Enforcement labeling** (m3 §1.1/§2.4): every decision carries
     `enforcement: "advisory" | "native"`; M3 emits `"advisory"` only; the pinned CLI
     banner says "cooperative check, not containment"; `HARK_SHADOW=1` marks
     unenforced denials `shadowed: true` (the D2 monitor's signal).
   - **Stale-revision scope for M3** (m3 §2.2.5): `Broker.isCurrent` + revocation
     bump checked at `spawnScoped` preflight; mid-session fencing is explicitly M13.
   - **Desks as kernel Books with a writ-local snapshot encoding** (m4 §3):
     `writ/snapshot@1` canonical JSON digested over `{desk, definitionDigest, treeRef,
     members}` — content-addressed via git tree/blob ids, never commit SHAs or clocks;
     membership snapshots HEAD (snapshot-consistency invariant). Desk rules are
     restricted to the `resource` field in v1. **Desks never grant** — no authority
     vocabulary, no harkness import; the lift arrives in `soverain-lifts` (M6).
   - **Cross-repo desk commits** (m4 §5): preflight-all-then-commit, `writId` linking
     the N commits, stale-snapshot fence (WR006) between plan and apply, no automatic
     rollback (partial reports instead).
   - **Error-code classes**: SQ (sqlite), RX (renown-index), HK (harkness, 0xx core /
     1xx run), WR (writ), each package one error class, m1-interfaces §0 style.
3. **Parallel-stream ownership rules** (architecture.md §4 addenda 6–9):
   `conformance/fixtures.ts` and `node-smoke.mjs` are frozen for Wave B in favor of
   per-stream `fixtures-m{2,3}.ts` and `node-smoke-m{2,3,4}.mjs`; the root
   tsconfig.json gains the five package references only at the Wave-B gate; the root
   package.json is edited pre-dispatch (hark/writ scripts) and by exactly one task
   (M2 cli: the renown repoint).
4. Package scaffolds ship the ADR-0005 §3 export conditions
   (`"bun": "./src/index.ts"`, `"default": "./dist/index.js"`, `"types"`), engines
   `node >= 24`, and workspace deps exactly as the contracts' §0 tables state.

## Consequences

- Wave-B TaskRequests cite their contract sections in `subagent_context`; executors
  implement verbatim; every guarded commit (`*/src/index.ts`,
  `conformance/fixtures/…`) carries `[ADR-0006]`.
- `conformance/fixtures/renown/query-expected.json` outputs are computed once by the
  M2 selectors task, self-checked against the contract's §6.7 assertions, then frozen
  (golden-vector pattern; changing them thereafter needs a new ADR).
- The M3 conformance pair (grounding contract + ten invariants) becomes the suite M12
  must pass identically in native mode — only the `enforcement` label and the OS
  effect may differ (authority-model-1.0 §3).
- RN006 and Prop 6 leave their M1 "reserved/degenerate" status; the M1→M2 gate note is
  discharged.
- The eleven Wave-B discrepancies and their resolutions are recorded in
  architecture.md §2.3 (Discrepancies subsection); dev_plan.md text is intentionally
  unedited (milestone-gate edit rule).
