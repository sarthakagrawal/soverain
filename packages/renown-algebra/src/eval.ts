/**
 * `@soverain/renown-algebra` — `src/eval.ts`: the planner (fragment
 * classification) and the posting-list evaluator.
 *
 * Contract: specs/contracts/r2-interfaces.md §1.3 (planner + evaluator pins),
 * §1.1 (leaves), §5 (RA003/RA005). Normative: renown-extensions-proposal.md
 * §4.2.1 (maximality last), §4.2.2 (fragment reported), §4.3 (posting-list
 * evaluation).
 *
 * Subtask 1 of 2: `classifyFragment` — pure, no IO.
 */
import type { AlgebraAst, AlgebraSetExpr } from "./ast.js";

// ─── §1.3 pin 1 — planner classification (G7, reported, never weakened) ─────

export type Fragment = "monotone" | "terminal";

/**
 * `terminal` iff `difference` or `all` appears anywhere in the expression;
 * layer-1 `not` never affects this (it inspects only the one present
 * occurrence, decidable at close, so it is monotone-safe regardless of where
 * it sits in the predicate tree).
 */
function hasTerminalOp(expr: AlgebraSetExpr): boolean {
  switch (expr.op) {
    case "written":
    case "scope":
    case "carrier":
      return false;
    case "all":
      return true;
    case "union":
    case "intersect":
      return expr.args.some(hasTerminalOp);
    case "difference":
      return true;
  }
}

export function classifyFragment(ast: AlgebraAst): Fragment {
  return hasTerminalOp(ast.expr) ? "terminal" : "monotone";
}
