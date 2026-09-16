/**
 * `@soverain/renown-algebra` — the package's entire public surface, flat.
 *
 * Contract: specs/contracts/r2-interfaces.rn §1 (§1.1 `ast.ts`, §1.2
 * `parse.ts`, §1.3 `eval.ts`, §1.4 `sql-oracle.ts`, §1.5 `cli.ts`), §0.5
 * (single-writer rule for this file), r1-interfaces.md §2.1.2 (the
 * `runCli(argv, env)` future-package seam the frozen `renown-index` router
 * dispatches through via a computed `import("@soverain/renown-algebra")`).
 * `[ADR-0008]`.
 *
 * Named re-exports only, so "nothing else" is checkable by reading this
 * file: adding an export to a module cannot silently widen the package
 * surface. `src/cli.ts` is the package's one impure module (argv, stdin,
 * fs, the index database) — its `runCli` is re-exported here because it
 * *is* the seam this package exists to serve; nothing else is exported from
 * it.
 */

// ─── §1.1 ast.ts — the `renown-algebra/1` JSON AST (the stable API) ────────

export type { RaCode, RaIssue, AlgebraPred, AlgebraSetExpr, AlgebraAst, AlgebraLeaf, AstOutcome } from "./ast.js";
export { RenownAlgebraError, validateAst, parseAstJson, astLeaves } from "./ast.js";

// ─── §1.2 parse.ts — the infix front end (sugar; never the API) ────────────

export { parseInfix, formatInfix } from "./parse.js";

// ─── §1.3 eval.ts — the planner (fragment) + posting-list evaluator ────────

export type { Fragment, AlgebraContribution, AlgebraMatch, AlgebraResult, EvalOutcome } from "./eval.js";
export { classifyFragment, evaluate } from "./eval.js";

// ─── §1.4 sql-oracle.ts — SQL translation over renown-dataset/1 (the oracle) ─

export type { OracleMatch, OracleResult, OracleOutcome } from "./sql-oracle.js";
export { evaluateOnDataset } from "./sql-oracle.js";

// ─── §1.5 cli.ts — the r1 §2.1.2 future-package seam ────────────────────────

export { runCli } from "./cli.js";

// ─── influence.ts — the memoir record's graph and its RN2xx invariants ──────
//
// {<[ADR-0048] T1.3. Not a contract surface of `specs/contracts/r2-interfaces.rn`:
// this block is the one substrate's addition, and every name in it is listed
// explicitly rather than star-exported, so the single-writer rule above still
// lets "nothing else is exported" be checked by reading this file.
// ^contract ^adr-0048 ^single-writer>}

export type { RnInvariantCode, InvariantDiagnostic, Rational, InfluenceNode, InfluenceEdge, InfluenceGraph } from "./influence.js";
export {
  MEM_KINDS,
  VALUE_KINDS,
  VALUE_KIND_ALIASES,
  RESERVED_OUTPUT_RAGS,
  ZERO_SHARE,
  ONE_SHARE,
  canonicalValueKind,
  reduceShare,
  addShare,
  multiplyShare,
  compareShare,
  isZeroShare,
  formatShare,
  isTwoFiveSmooth,
  shareFromDecimal,
  influenceGraph,
  shareMatrix,
  nilpotencyDegree,
  longestPath,
  checkRecord,
} from "./influence.js";

// ─── fold/{ledger,memoir,fused}.ts — the fused evaluator (T2.2) ─────────────
//
// {<[ADR-0048] T2.2, R0.3: one evaluator, two prints. `tide`, `replay`,
// `memoir` and `evaluate` are the plan's four names; everything else here is
// the pinned-policy and print-shape surface constraint 15 requires ("no
// default hard-coded where a field would do"). Not a contract surface of
// `specs/contracts/r2-interfaces.rn`, named explicitly for the same
// single-writer reason `influence.ts`'s block above is. ^contract ^adr-0048
// ^t2-2 ^single-writer>}
//
// {<**AMENDMENT A, third gate pass.** `evaluateAt` is deliberately NOT
// re-exported here: it runs none of the five preconditions (`checkRecord`,
// `checkAboutScope`, `checkHandleScope`, `checkDuplicateTargets`,
// `checkOutcomeEdges`) and is `tide()`'s own internal building block, called
// twice per tide for the freshMint diff against a graph `tide()` has
// already gated. A caller of `@soverain/renown-algebra` reaches the fold
// only through `tide`, `evaluate` (aliased `evaluateFold` below) and
// `replay` — the three names AMENDMENT A calls "the entry points" — every
// one of which is gated. `evaluateAt` stays exported from `fold/ledger.js`
// directly (imported by this package's own tests, and by a future
// `arc-core` that wants the ungated primitive on purpose), just not from
// this flat package surface. ^decision ^amendment-a ^gated-entry-points>}
export type {
  LedgerPolicy,
  TideCutoff,
  TideRecord,
  NodeTide,
  NodeEvaluation,
  LedgerSnapshot,
  ValueVector,
  ContactEntry,
  AboutScopeDiagnostic,
  HandleScopeDiagnostic,
  DuplicateTargetDiagnostic,
  OutcomeEdgeDiagnostic,
} from "./fold/ledger.js";
export {
  DEFAULT_POLICY,
  SHADOW_SIGNAL_WEIGHTS,
  CONTACT_SHEET_FLOOR,
  SUBSTANTIVE_TOUCH_WEIGHT,
  checkAboutScope,
  checkHandleScope,
  checkDuplicateTargets,
  checkOutcomeEdges,
  assertFoldable,
  weakestTouchWeight,
  tide,
  replay,
  printTide,
} from "./fold/ledger.js";

export type { MemoirPrint, MemoirNode, MemoirProjection } from "./fold/memoir.js";
export { memoir, flatten, relevance, printMemoir } from "./fold/memoir.js";

export type { FusedResult } from "./fold/fused.js";
// `evaluate` collides with §1.3's r2 posting-list `evaluate` above (a frozen
// contract surface this task does not touch); the fold's own module
// (`fold/fused.ts`) keeps the plan's literal name, aliased only at this flat
// top-level re-export.
export { evaluate as evaluateFold, ledgerOf, memoirOf } from "./fold/fused.js";

export { rational as foldRational, bracketed as foldBracketed } from "./fold/rational.js";
