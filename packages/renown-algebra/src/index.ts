/**
 * `@soverain/renown-algebra` — the package's entire public surface, flat.
 *
 * Contract: specs/contracts/r2-interfaces.md §1 (§1.1 `ast.ts`, §1.2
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
