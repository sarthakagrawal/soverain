/**
 * Red-phase suite for packages/renown-algebra/src/ast.ts — the `renown-algebra/1`
 * JSON AST (the stable API).
 * Contract: specs/contracts/r2-interfaces.rn §1.1 (document shape, arktype with
 * unknown-field rejection, r1 §2.2 modifier serialization verbatim, layer-1
 * predicate table, layer-2 set table, astLeaves pre-order numbering, RA001 at
 * parse time), §1.5 hard separation law (no similarity construct exists in
 * this AST), §5 (RA codes). Normative: renown-extensions-proposal §4.1–§4.2.
 *
 * Single subtask: 9 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import * as M from "../src/ast.ts";

/** The extensions §4.2 example: scope(deadpan & dim(confidence)~[0,0.2]) \ written(posh). */
const EXAMPLE = {
  schema: "renown-algebra/1",
  expr: {
    op: "difference",
    left: {
      op: "scope",
      pred: {
        op: "and",
        args: [
          { op: "exact", name: "deadpan", modifier: null },
          {
            op: "dimension",
            dimension: "confidence",
            denotation: { kind: "interval", lower: "0", upper: "0.2", lowerClosed: true, upperClosed: true },
            name: null,
          },
        ],
      },
    },
    right: { op: "written", pred: { op: "exact", name: "posh", modifier: null } },
  },
} as const;

function okAst(value: unknown): M.AlgebraAst {
  const outcome = M.validateAst(value);
  if (!outcome.ok) throw new Error(`expected ok ast: ${JSON.stringify(outcome.errors)}`);
  return outcome.ast;
}

function ra001(value: unknown): void {
  const outcome = M.validateAst(value);
  expect(outcome.ok).toBe(false);
  if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "RA001")).toBe(true);
}

describe("renown-algebra/1 document shape (§1.1)", () => {
  test("validateAst accepts the extensions §4.2 example and parseAstJson agrees", () => {
    const fromValue = okAst(EXAMPLE);
    const fromText = M.parseAstJson(JSON.stringify(EXAMPLE));
    expect(fromText.ok).toBe(true);
    if (fromText.ok) expect(fromText.ast).toEqual(fromValue);
    expect(fromValue.schema).toBe("renown-algebra/1");
  });

  test("unknown fields and wrong or missing schema strings reject with RA001 at every level", () => {
    ra001({ ...EXAMPLE, extra: 1 });
    ra001({
      schema: "renown-algebra/1",
      expr: { op: "written", pred: { op: "exact", name: "deadpan", modifier: null }, extra: true },
    });
    ra001({
      schema: "renown-algebra/1",
      expr: { op: "written", pred: { op: "exact", name: "deadpan", modifier: null, mood: "calm" } },
    });
    ra001({ schema: "renown-algebra/2", expr: { op: "all" } });
    ra001({ expr: { op: "all" } });
    ra001({ schema: "renown-query/1", expr: { op: "all" } });
  });
});

describe("modifier serialization (§1.1 — r1 §2.2 verbatim)", () => {
  test("null, scalar, interval (incl. open ends), and set forms are accepted and preserved", () => {
    const forms = [
      null,
      { kind: "scalar", value: "0.7" },
      { kind: "interval", lower: "0", upper: "1", lowerClosed: true, upperClosed: false },
      { kind: "set", values: ["4", "5"] },
    ];
    for (const modifier of forms) {
      const ast = okAst({
        schema: "renown-algebra/1",
        expr: { op: "written", pred: { op: "exact", name: "wink", modifier } },
      });
      const pred = (ast.expr as { pred: { modifier: unknown } }).pred;
      expect(pred.modifier).toEqual(modifier as never);
    }
  });

  test("non-canonical decimal strings reject with RA001 (canonicity re-validated)", () => {
    for (const bad of ["0.70", "+1", ".5", "01", "1.", "-0"]) {
      ra001({
        schema: "renown-algebra/1",
        expr: { op: "written", pred: { op: "exact", name: "wink", modifier: { kind: "scalar", value: bad } } },
      });
    }
  });
});

describe("predicate and set-expression structure (§1.1)", () => {
  test("and/or require ≥ 2 args; not takes a single arg; meta nests arbitrarily", () => {
    ra001({
      schema: "renown-algebra/1",
      expr: { op: "written", pred: { op: "and", args: [{ op: "exact", name: "a", modifier: null }] } },
    });
    ra001({
      schema: "renown-algebra/1",
      expr: { op: "written", pred: { op: "or", args: [{ op: "exact", name: "a", modifier: null }] } },
    });
    okAst({
      schema: "renown-algebra/1",
      expr: {
        op: "written",
        pred: { op: "not", arg: { op: "meta", arg: { op: "meta", arg: { op: "exact", name: "judge", modifier: null } } } },
      },
    });
  });

  test("layer discipline: a Pred cannot sit where a SetExpr is required and vice versa", () => {
    ra001({ schema: "renown-algebra/1", expr: { op: "exact", name: "deadpan", modifier: null } });
    ra001({
      schema: "renown-algebra/1",
      expr: { op: "written", pred: { op: "all" } },
    });
    ra001({
      schema: "renown-algebra/1",
      expr: { op: "union", args: [{ op: "exact", name: "a", modifier: null }, { op: "all" }] },
    });
  });

  test("difference carries left/right; union/intersect require ≥ 2 args", () => {
    okAst({
      schema: "renown-algebra/1",
      expr: { op: "difference", left: { op: "all" }, right: { op: "scope", pred: { op: "exact", name: "deadpan", modifier: null } } },
    });
    ra001({ schema: "renown-algebra/1", expr: { op: "difference", left: { op: "all" } } });
    ra001({ schema: "renown-algebra/1", expr: { op: "union", args: [{ op: "all" }] } });
    ra001({ schema: "renown-algebra/1", expr: { op: "intersect", args: [{ op: "all" }] } });
  });
});

describe("astLeaves (§1.1 — the provenance key of §1.3)", () => {
  test("pre-order numbering over selector-bearing leaves; combinators are not leaves", () => {
    const leaves = M.astLeaves(okAst(EXAMPLE));
    expect(leaves.length).toBe(3);
    expect(leaves.map((l) => l.index)).toEqual([0, 1, 2]);
    expect((leaves[0]!.pred as { op: string; name?: string }).op).toBe("exact");
    expect((leaves[0]!.pred as { name?: string }).name).toBe("deadpan");
    expect((leaves[1]!.pred as { op: string }).op).toBe("dimension");
    expect((leaves[2]!.pred as { name?: string }).name).toBe("posh");
  });
});

describe("the hard separation law (§1.5, I15)", () => {
  test("similarity-shaped nodes reject with RA001 anywhere in the tree", () => {
    ra001({ schema: "renown-algebra/1", expr: { op: "similar", text: "buyers regret", k: 10 } });
    ra001({
      schema: "renown-algebra/1",
      expr: { op: "written", pred: { op: "similar", text: "x" } },
    });
    ra001({
      schema: "renown-algebra/1",
      expr: { op: "union", args: [{ op: "all" }, { op: "embedding", vector: [] }] },
    });
  });
});
