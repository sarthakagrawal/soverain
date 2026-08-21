/**
 * Red-phase suite for packages/soverain-kernel/src/evaluate.ts
 * Contract: specs/contracts/m1-interfaces.rn §2.3 (evaluate/evaluateForm/
 * normalize pins, compileForm homomorphism, sameExtension/subsetOf KR010,
 * explain pre-order no-short-circuit deterministic, brand-preserving
 * combinators = normalized compositions), §2.4 (kernel src/index.ts manifest,
 * [ADR-0005]); specs/normative/kernel-1.0.md §2, §4, §8.
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 rule-evaluation            → 8
 *   2 form-evaluation-normalize  → 15
 *   3 compile-and-extension      → 22
 *   4 explain-algebra-and-index  → 31
 */
import { describe, test, expect } from "bun:test";
import * as M from "../src/evaluate.ts";
import * as R from "../src/rule.ts";
import { paper } from "../src/types.ts";

type AnyAtom = {
  id: string; process: string; resource: string; operation: string; method: string;
  before: string | null; after: string | null;
  labels: ReadonlySet<string>; evidence: ReadonlySet<string>;
};

function mkAtom(overrides: Partial<AnyAtom> = {}): AnyAtom {
  return {
    id: "a1", process: "p1", resource: "src/a.ts", operation: "read", method: "m1",
    before: null, after: "h2",
    labels: new Set(["test"]), evidence: new Set(["failing-test-result"]),
    ...overrides,
  };
}

const snapshot = (id: string, atoms: AnyAtom[]) => ({ id, atoms }) as never;

const formOf = (noun: string, rule: unknown) =>
  paper({ noun: noun as never, rule: rule as never, guidance: `Atoms of ${noun}.` } as never);

describe("evaluate — total pure rule semantics (kernel-1.0 §2)", () => {
  test("always accepts and never rejects", () => {
    expect(M.evaluate(R.always as never, mkAtom() as never)).toBe(true);
    expect(M.evaluate(R.never as never, mkAtom() as never)).toBe(false);
  });

  test("eq compares with === and admits null", () => {
    expect(M.evaluate(R.eq("operation", "read") as never, mkAtom() as never)).toBe(true);
    expect(M.evaluate(R.eq("operation", "write") as never, mkAtom() as never)).toBe(false);
    expect(M.evaluate(R.eq("before", null) as never, mkAtom() as never)).toBe(true);
  });

  test("in tests membership including null members", () => {
    expect(M.evaluate(R.inSet("operation", [null, "read"]) as never, mkAtom() as never)).toBe(true);
    expect(M.evaluate(R.inSet("before", [null]) as never, mkAtom() as never)).toBe(true);
    expect(M.evaluate(R.inSet("operation", ["write"]) as never, mkAtom() as never)).toBe(false);
  });

  test("has tests set-field membership", () => {
    expect(M.evaluate(R.has("labels", "test") as never, mkAtom() as never)).toBe(true);
    expect(M.evaluate(R.has("evidence", "missing") as never, mkAtom() as never)).toBe(false);
  });

  test("glob evaluates via glob-v1 and is false on null fields", () => {
    expect(M.evaluate(R.glob("resource", "src/**") as never, mkAtom() as never)).toBe(true);
    expect(M.evaluate(R.glob("before", "*") as never, mkAtom() as never)).toBe(false);
  });

  test("prefix is startsWith and false on null fields", () => {
    expect(M.evaluate(R.prefix("resource", "src/") as never, mkAtom() as never)).toBe(true);
    expect(M.evaluate(R.prefix("before", "h") as never, mkAtom() as never)).toBe(false);
  });

  test("rule-level all([]) is true and any([]) is false", () => {
    expect(M.evaluate(R.all() as never, mkAtom() as never)).toBe(true);
    expect(M.evaluate(R.any() as never, mkAtom() as never)).toBe(false);
  });

  test("not and nested composition", () => {
    const rule = R.all(R.has("labels", "test"), R.not(R.eq("operation", "write")));
    expect(M.evaluate(rule as never, mkAtom() as never)).toBe(true);
    expect(M.evaluate(R.not(rule) as never, mkAtom() as never)).toBe(false);
  });
});

describe("evaluateForm and normalize pins (§2.3)", () => {
  const fTest = () => formOf("labeled-test", R.has("labels", "test"));
  const fRead = () => formOf("read-atoms", R.eq("operation", "read"));
  const fWrite = () => formOf("write-atoms", R.eq("operation", "write"));

  test("an atom form evaluates its rule", () => {
    expect(M.evaluateForm(fTest() as never, mkAtom() as never)).toBe(true);
    expect(M.evaluateForm(fWrite() as never, mkAtom() as never)).toBe(false);
  });

  test("composite forms follow boolean semantics", () => {
    const both = { op: "all", forms: [fTest(), fRead()] };
    const neither = { op: "not", form: both };
    expect(M.evaluateForm(both as never, mkAtom() as never)).toBe(true);
    expect(M.evaluateForm(neither as never, mkAtom() as never)).toBe(false);
  });

  test("normalize flattens nested same-op composites and collapses singletons", () => {
    const nested = { op: "all", forms: [{ op: "all", forms: [fTest(), fRead()] }, fWrite()] };
    const flat = M.normalize(nested as never) as unknown as { op: string; forms: readonly unknown[] };
    expect(flat.op).toBe("all");
    expect(flat.forms.length).toBe(3);
    const single = { op: "any", forms: [fTest()] };
    expect(M.normalize(single as never)).toEqual(M.normalize(fTest() as never) as never);
  });

  test("normalize drops duplicates and sorts operands canonically", () => {
    const ab = M.normalize({ op: "any", forms: [fWrite(), fRead(), fWrite()] } as never);
    const ba = M.normalize({ op: "any", forms: [fRead(), fWrite()] } as never);
    expect(ab).toEqual(ba as never);
  });

  test("double negation eliminates", () => {
    const f = fTest();
    expect(M.normalize({ op: "not", form: { op: "not", form: f } } as never))
      .toEqual(M.normalize(f as never) as never);
  });

  test("normalize is idempotent", () => {
    const messy = { op: "all", forms: [{ op: "all", forms: [fWrite(), fRead()] }, fRead()] };
    const once = M.normalize(messy as never);
    expect(M.normalize(once as never)).toEqual(once as never);
  });

  test("normalize preserves atom payloads", () => {
    const out = M.normalize(fTest() as never) as unknown as { op: string; value: { noun: string; guidance: string } };
    expect(out.op).toBe("atom");
    expect(out.value.noun).toBe("labeled-test" as never);
    expect(out.value.guidance).toBe("Atoms of labeled-test.");
  });
});

describe("compileForm and extension comparison (kernel-1.0 §4, §8)", () => {
  const atoms = [
    mkAtom({ id: "a1", operation: "read", resource: "src/a.ts" }),
    mkAtom({ id: "a2", operation: "write", resource: "src/b.ts" }),
    mkAtom({ id: "a3", operation: "read", resource: "docs/c.md" }),
  ];
  const snap = () => snapshot("s1", atoms);
  const reads = () => formOf("reads", R.eq("operation", "read"));
  const srcs = () => formOf("srcs", R.prefix("resource", "src/"));

  const members = (form: unknown, s: unknown = snap()) =>
    [...(M.compileForm(form as never, s as never) as unknown as { members: ReadonlySet<string> }).members].sort();

  test("compileForm records the snapshot and the matching member ids", () => {
    const compiled = M.compileForm(reads() as never, snap() as never) as unknown as {
      snapshot: string; members: ReadonlySet<string>;
    };
    expect(compiled.snapshot).toBe("s1");
    expect([...compiled.members].sort()).toEqual(["a1", "a3"]);
  });

  test("compile is a homomorphism onto intersections (∧)", () => {
    expect(members(M.and(reads() as never, srcs() as never))).toEqual(["a1"]);
  });

  test("compile maps ∨ to union and exclude to difference", () => {
    expect(members(M.or(reads() as never, srcs() as never))).toEqual(["a1", "a2", "a3"]);
    expect(members(M.exclude(reads() as never, srcs() as never))).toEqual(["a3"]);
  });

  test("notForm compiles to the snapshot complement", () => {
    expect(members(M.notForm(reads() as never))).toEqual(["a2"]);
  });

  test("sameExtension identifies differently-spelled forms at one snapshot", () => {
    const byOp = reads();
    const byIds = formOf("read-ids", R.inSet("id", ["a1", "a3"]));
    expect(M.sameExtension(
      M.compileForm(byOp as never, snap() as never),
      M.compileForm(byIds as never, snap() as never),
    )).toBe(true);
  });

  test("subsetOf decides monotone narrowing", () => {
    const narrowed = M.and(reads() as never, srcs() as never);
    expect(M.subsetOf(
      M.compileForm(narrowed as never, snap() as never),
      M.compileForm(reads() as never, snap() as never),
    )).toBe(true);
    expect(M.subsetOf(
      M.compileForm(reads() as never, snap() as never),
      M.compileForm(narrowed as never, snap() as never),
    )).toBe(false);
  });

  test("extension comparison across snapshots throws KR010", () => {
    const a = M.compileForm(reads() as never, snap() as never);
    const b = M.compileForm(reads() as never, snapshot("s2", atoms) as never);
    for (const compare of [() => M.sameExtension(a, b), () => M.subsetOf(a, b)]) {
      try {
        compare();
        throw new Error("expected KR010");
      } catch (e) {
        expect((e as { code: string }).code).toBe("KR010");
      }
    }
  });
});

describe("explain, algebra laws, and the index manifest (§2.3, §2.4)", () => {
  const fTest = () => formOf("labeled-test", R.has("labels", "test"));
  const fRead = () => formOf("read-atoms", R.eq("operation", "read"));
  const fWrite = () => formOf("write-atoms", R.eq("operation", "write"));

  test("explain's verdict matches evaluateForm", () => {
    const expr = { op: "any", forms: [fWrite(), fTest()] };
    const explanation = M.explain(expr as never, mkAtom() as never) as unknown as { verdict: boolean };
    expect(explanation.verdict).toBe(M.evaluateForm(expr as never, mkAtom() as never));
  });

  test("nodes come in pre-order with root-relative paths", () => {
    const expr = { op: "any", forms: [fWrite(), { op: "not", form: fTest() }] };
    const { nodes } = M.explain(expr as never, mkAtom() as never) as unknown as {
      nodes: readonly { path: readonly number[]; op: string; verdict: boolean }[];
    };
    expect(nodes[0]!.path).toEqual([]);
    expect(nodes[0]!.op).toBe("any");
    expect(nodes.map((n) => n.path.join("."))).toEqual(["", "0", "1", "1.0"]);
  });

  test("explain does not short-circuit (every node is present)", () => {
    const expr = { op: "any", forms: [fTest(), fRead(), fWrite()] }; // first operand already true
    const { nodes } = M.explain(expr as never, mkAtom() as never) as unknown as { nodes: readonly unknown[] };
    expect(nodes.length).toBe(4);
  });

  test("explain is deterministic", () => {
    const expr = { op: "all", forms: [fTest(), { op: "not", form: fWrite() }] };
    expect(M.explain(expr as never, mkAtom() as never))
      .toEqual(M.explain(expr as never, mkAtom() as never) as never);
  });

  test("and/or are commutative after normalization", () => {
    expect(M.and(fTest() as never, fRead() as never)).toEqual(M.and(fRead() as never, fTest() as never) as never);
    expect(M.or(fTest() as never, fRead() as never)).toEqual(M.or(fRead() as never, fTest() as never) as never);
  });

  test("and is associative after normalization", () => {
    const left = M.and(M.and(fTest() as never, fRead() as never), fWrite() as never);
    const right = M.and(fTest() as never, M.and(fRead() as never, fWrite() as never));
    expect(left).toEqual(right as never);
  });

  test("and is idempotent: x ∧ x = normalize(x)", () => {
    expect(M.and(fTest() as never, fTest() as never)).toEqual(M.normalize(fTest() as never) as never);
  });

  test("combinators return normalized compositions (§2.3 signatures)", () => {
    const viaCombinator = M.and(fTest() as never, fRead() as never);
    const viaLiteral = M.normalize({ op: "all", forms: [fTest(), fRead()] } as never);
    expect(viaCombinator).toEqual(viaLiteral as never);
    const excluded = M.exclude(fTest() as never, fRead() as never);
    expect(excluded).toEqual(M.normalize({ op: "all", forms: [fTest(), { op: "not", form: fRead() }] } as never) as never);
  });

  test("kernel src/index.ts re-exports the §2.1–§2.3 surface flat (§2.4)", async () => {
    const idx = (await import("../src/index.ts")) as Record<string, unknown>;
    for (const fn of [
      "paper", "book", "rag", "note", "print",
      "eq", "inSet", "has", "all", "any", "not", "glob", "prefix",
      "parseRule", "parseFormExpr", "matchGlobV1",
      "encodeRuleCanonical", "encodeFormExprCanonical",
      "evaluate", "evaluateForm", "normalize", "compileForm",
      "sameExtension", "subsetOf", "explain",
      "and", "or", "exclude", "notForm",
    ]) {
      expect(typeof idx[fn]).toBe("function");
    }
    expect(idx.always).toBeDefined();
    expect(idx.never).toBeDefined();
    expect(idx.KernelError).toBeDefined();
    expect(idx.compoundNounPattern).toBeInstanceOf(RegExp);
  });
});
