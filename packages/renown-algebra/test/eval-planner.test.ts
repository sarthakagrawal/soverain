/**
 * Red-phase suite for packages/renown-algebra/src/eval.ts — subtask 1: the
 * planner (fragment classification, G7 reported honestly).
 * Contract: specs/contracts/r2-interfaces.rn §1.3 pin 1 (`monotone` iff the
 * AST contains no `difference` and no `all`; layer-1 `not` is monotone-safe;
 * classification is pure and reported, never silently weakened).
 * Normative: renown-extensions-proposal §4.2.2 (streaming is a property of
 * the fragment; G7 preserved by classification).
 *
 * Subtask 1 of 2: 4 tests must pass (13 for the task).
 */
import { describe, test, expect } from "bun:test";
import * as M from "../src/eval.ts";
import { parseInfix } from "../src/parse.ts";

function ast(text: string) {
  const outcome = parseInfix(text);
  if (!outcome.ok) throw new Error(`bad vector ${text}: ${JSON.stringify(outcome.errors)}`);
  return outcome.ast;
}

describe("classifyFragment (§1.3 pin 1)", () => {
  test("difference-free, all-free expressions are monotone — including layer-1 not", () => {
    for (const text of [
      "written(deadpan)",
      "scope(deadpan)",
      "carrier(confidence)",
      "written(!deadpan & posh)",
      "scope(meta(judge)) | written(a) & written(b)",
      "written(dim(confidence)~[0,0.2])",
    ]) {
      expect(M.classifyFragment(ast(text))).toBe("monotone");
    }
  });

  test("any difference anywhere makes the expression terminal", () => {
    for (const text of [
      "written(a) \\ written(b)",
      "scope(a) | (written(b) \\ written(c))",
      "written(a) & (written(b) | (scope(c) \\ carrier(d)))",
    ]) {
      expect(M.classifyFragment(ast(text))).toBe("terminal");
    }
  });

  test("any all() anywhere makes the expression terminal", () => {
    for (const text of ["all()", "written(a) | all()", "scope(a) & (all() | written(b))"]) {
      expect(M.classifyFragment(ast(text))).toBe("terminal");
    }
  });

  test("classification is a pure function of the AST", () => {
    const example = ast("scope(deadpan & dim(confidence)~[0,0.2]) \\ written(posh)");
    expect(M.classifyFragment(example)).toBe("terminal");
    expect(M.classifyFragment(example)).toBe("terminal");
    expect(M.classifyFragment(ast("scope(deadpan & dim(confidence)~[0,0.2])"))).toBe("monotone");
  });
});
