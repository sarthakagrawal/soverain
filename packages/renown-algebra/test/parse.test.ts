/**
 * Red-phase suite for packages/renown-algebra/src/parse.ts — the infix front
 * end (sugar; never the API).
 * Contract: specs/contracts/r2-interfaces.rn §1.2 (EBNF grammar, selectorLexeme
 * = m2 parseSelector body → exact leaf, `~` means overlap, dim() forms,
 * RA002 for modifier-then-~ and layer mixing with 0-based offset + caret
 * excerpt, pinned precedence `!` > `&` > `|` and sets `&` > `\` > `|` with
 * left-associative `\`, the §4.2 example pin, formatInfix round-trip).
 * Normative: renown-extensions-proposal §4.2.
 *
 * Single subtask: 9 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import * as M from "../src/parse.ts";

function okParse(text: string) {
  const outcome = M.parseInfix(text);
  if (!outcome.ok) throw new Error(`expected parse of ${JSON.stringify(text)}: ${JSON.stringify(outcome.errors)}`);
  return outcome.ast;
}

function ra002(text: string): { offset: number; message: string } {
  const outcome = M.parseInfix(text);
  expect(outcome.ok).toBe(false);
  if (outcome.ok) throw new Error("unexpected ok");
  const issue = outcome.errors.find((e) => e.code === "RA002");
  expect(issue).toBeDefined();
  expect(typeof issue!.offset).toBe("number");
  return issue as { offset: number; message: string };
}

const exact = (name: string, modifier: unknown = null) => ({ op: "exact", name, modifier });

describe("the §1.2.3 example pin", () => {
  test("the extensions §4.2 expression parses to the obvious AST", () => {
    const ast = okParse("scope(deadpan & dim(confidence)~[0,0.2]) \\ written(posh)");
    expect(ast).toEqual({
      schema: "renown-algebra/1",
      expr: {
        op: "difference",
        left: {
          op: "scope",
          pred: {
            op: "and",
            args: [
              exact("deadpan"),
              {
                op: "dimension",
                dimension: "confidence",
                denotation: { kind: "interval", lower: "0", upper: "0.2", lowerClosed: true, upperClosed: true },
                name: null,
              },
            ],
          },
        },
        right: { op: "written", pred: exact("posh") },
      },
    } as never);
  });
});

describe("selector lexemes and the ~ connective (§1.2 pin 1)", () => {
  test("wink[4,6] is exact; wink~[4,6] is overlap; optional ^ prefix is accepted", () => {
    const exactAst = okParse("written(wink[4,6])");
    expect((exactAst.expr as { pred: unknown }).pred).toEqual({
      op: "exact",
      name: "wink",
      modifier: { kind: "interval", lower: "4", upper: "6", lowerClosed: true, upperClosed: true },
    } as never);
    const overlapAst = okParse("written(wink~[4,6])");
    expect((overlapAst.expr as { pred: unknown }).pred).toEqual({
      op: "overlap",
      name: "wink",
      modifier: { kind: "interval", lower: "4", upper: "6", lowerClosed: true, upperClosed: true },
    } as never);
    const caret = okParse("written(^deadpan)");
    expect((caret.expr as { pred: unknown }).pred).toEqual(exact("deadpan") as never);
  });

  test("dim() forms: bare dimension, name-restricted, and open bounds", () => {
    const bare = okParse("written(dim(confidence)~[0,0.2))");
    expect((bare.expr as { pred: unknown }).pred).toEqual({
      op: "dimension",
      dimension: "confidence",
      denotation: { kind: "interval", lower: "0", upper: "0.2", lowerClosed: true, upperClosed: false },
      name: null,
    } as never);
    const named = okParse("written(dim(confidence,wink)~[0,0.2])");
    expect((named.expr as { pred: { name: string } }).pred.name).toBe("wink");
    expect((named.expr as { pred: { dimension: string } }).pred.dimension).toBe("confidence");
  });

  test("a ~ after a name that already carries a modifier is RA002 with an offset", () => {
    const issue = ra002("written(wink[1]~[4,6])");
    expect(issue.offset).toBeGreaterThan(0);
    expect(issue.message).toContain("^");
  });
});

describe("precedence pins (§1.2 pin 2)", () => {
  test("predicates: ! binds tighter than &, & tighter than |; parentheses override", () => {
    const ast = okParse("written(!deadpan & posh | wink)");
    expect((ast.expr as { pred: unknown }).pred).toEqual({
      op: "or",
      args: [
        { op: "and", args: [{ op: "not", arg: exact("deadpan") }, exact("posh")] },
        exact("wink"),
      ],
    } as never);
    const grouped = okParse("written(!(deadpan & posh))");
    expect((grouped.expr as { pred: unknown }).pred).toEqual({
      op: "not",
      arg: { op: "and", args: [exact("deadpan"), exact("posh")] },
    } as never);
  });

  test("sets: & > \\ > | and \\ left-associates", () => {
    const ast = okParse("written(a) | written(b) \\ written(c) & all()");
    expect(ast.expr).toEqual({
      op: "union",
      args: [
        { op: "written", pred: exact("a") },
        {
          op: "difference",
          left: { op: "written", pred: exact("b") },
          right: { op: "intersect", args: [{ op: "written", pred: exact("c") }, { op: "all" }] },
        },
      ],
    } as never);
    const chain = okParse("all() \\ written(a) \\ written(b)");
    expect(chain.expr).toEqual({
      op: "difference",
      left: { op: "difference", left: { op: "all" }, right: { op: "written", pred: exact("a") } },
      right: { op: "written", pred: exact("b") },
    } as never);
  });
});

describe("layer mixing and malformed input (§1.2 pin 2, RA002)", () => {
  test("a setExpr where a pred is required, and a pred at set level, are RA002", () => {
    ra002("written(scope(deadpan))");
    ra002("deadpan \\ posh");
    ra002("scope(deadpan) & posh");
  });

  test("unclosed constructs and all() with arguments are RA002", () => {
    ra002("written(posh");
    ra002("scope(deadpan) \\");
    ra002("all(deadpan)");
  });
});

describe("formatInfix round-trip (§1.2 pin 4)", () => {
  test("parseInfix(formatInfix(a)) is structurally a for a battery of expressions", () => {
    const battery = [
      "scope(deadpan & dim(confidence)~[0,0.2]) \\ written(posh)",
      "all() \\ scope(deadpan)",
      "written(meta(judge)) | carrier(confidence~[0,0.8])",
      "(written(a) | written(b)) & scope(!c)",
      "written(wink{4,5} & !wink~(0,1))",
      "all() \\ written(a) \\ written(b)",
    ];
    for (const text of battery) {
      const first = okParse(text);
      const rendered = M.formatInfix(first);
      expect(typeof rendered).toBe("string");
      const second = okParse(rendered);
      expect(second).toEqual(first);
    }
  });
});
