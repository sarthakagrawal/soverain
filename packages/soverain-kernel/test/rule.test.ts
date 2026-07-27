/**
 * Red-phase suite for packages/soverain-kernel/src/rule.ts
 * Contract: specs/contracts/m1-interfaces.md §2.2 (constructors, glob-v1 pinned
 * semantics, parseRule/parseFormExpr boundary with KR001/KR002/KR003/KR004/
 * KR005/KR006, encodeRuleCanonical/encodeFormExprCanonical §3.3 conventions);
 * specs/normative/kernel-1.0.md §2 + frozen-header amendment 1 (glob/prefix).
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 rule-constructors           → 7
 *   2 glob-v1-semantics           → 15
 *   3 parse-rule-boundary         → 22
 *   4 parse-form-expr-boundary    → 29
 *   5 canonical-dsl-serialization → 35
 */
import { describe, test, expect } from "bun:test";
import * as M from "../src/rule.ts";

describe("rule constructors (§2.2)", () => {
  test("always and never are the two constant rules", () => {
    expect(M.always).toEqual({ op: "always" } as never);
    expect(M.never).toEqual({ op: "never" } as never);
  });

  test("eq admits null values", () => {
    expect(M.eq("before", null)).toEqual({ op: "eq", field: "before", value: null } as never);
    expect(M.eq("operation", "read")).toEqual({ op: "eq", field: "operation", value: "read" } as never);
  });

  test("inSet materializes a deduplicated ReadonlySet from any iterable", () => {
    const rule = M.inSet("operation", ["read", "read", null]) as unknown as { op: string; values: ReadonlySet<string | null> };
    expect(rule.op).toBe("in");
    expect(rule.values instanceof Set).toBe(true);
    expect(rule.values.size).toBe(2);
    expect(rule.values.has(null)).toBe(true);
  });

  test("has and prefix build their shapes", () => {
    expect(M.has("labels", "test")).toEqual({ op: "has", field: "labels", value: "test" } as never);
    expect(M.prefix("resource", "docs/")).toEqual({ op: "prefix", field: "resource", value: "docs/" } as never);
  });

  test("all() and any() are variadic and permit zero operands at rule level", () => {
    expect(M.all()).toEqual({ op: "all", rules: [] } as never);
    expect(M.any()).toEqual({ op: "any", rules: [] } as never);
    expect(M.all(M.always, M.never)).toEqual({ op: "all", rules: [{ op: "always" }, { op: "never" }] } as never);
  });

  test("not nests", () => {
    expect(M.not(M.always)).toEqual({ op: "not", rule: { op: "always" } } as never);
    expect(M.not(M.not(M.never))).toEqual({ op: "not", rule: { op: "not", rule: { op: "never" } } } as never);
  });

  test("glob preserves its pattern and validates it eagerly (KR003)", () => {
    expect(M.glob("resource", "src/**")).toEqual({ op: "glob", field: "resource", pattern: "src/**" } as never);
    expect(() => M.glob("resource", "{unclosed")).toThrow();
  });
});

describe("glob-v1 semantics — pinned, shared with M3/M4 (§2.2)", () => {
  test("* matches zero or more characters excluding /", () => {
    expect(M.matchGlobV1("src/*.ts", "src/a.ts")).toBe(true);
    expect(M.matchGlobV1("src/*.ts", "src/.ts")).toBe(true);
    expect(M.matchGlobV1("src/*.ts", "src/a/b.ts")).toBe(false);
  });

  test("** matches across path separators", () => {
    expect(M.matchGlobV1("src/**", "src/a/b.ts")).toBe(true);
    expect(M.matchGlobV1("src/**", "src/x")).toBe(true);
    expect(M.matchGlobV1("src/**", "src/")).toBe(true);
    expect(M.matchGlobV1("src/**", "src")).toBe(false);
  });

  test("? matches exactly one character that is not /", () => {
    expect(M.matchGlobV1("a?c", "abc")).toBe(true);
    expect(M.matchGlobV1("a?c", "ac")).toBe(false);
    expect(M.matchGlobV1("a?c", "a/c")).toBe(false);
  });

  test("{a,b} alternation, alternatives may contain * and ?", () => {
    expect(M.matchGlobV1("*.{ts,tsx}", "index.tsx")).toBe(true);
    expect(M.matchGlobV1("*.{ts,tsx}", "index.js")).toBe(false);
    expect(M.matchGlobV1("{src,test}/**", "test/x/y")).toBe(true);
  });

  test("empty alternatives are allowed", () => {
    expect(M.matchGlobV1("a{,b}", "a")).toBe(true);
    expect(M.matchGlobV1("a{,b}", "ab")).toBe(true);
    expect(M.matchGlobV1("a{,b}", "ac")).toBe(false);
  });

  test("} and , outside braces are literals", () => {
    expect(M.matchGlobV1("a,b", "a,b")).toBe(true);
    expect(M.matchGlobV1("a}b", "a}b")).toBe(true);
  });

  test("an unmatched { is invalid and throws KernelError KR003", () => {
    try {
      M.matchGlobV1("{never-closed", "x");
      throw new Error("expected KR003");
    } catch (e) {
      expect((e as { code: string }).code).toBe("KR003");
    }
  });

  test("matching is anchored and compares by code point", () => {
    expect(M.matchGlobV1("a", "xa")).toBe(false);
    expect(M.matchGlobV1("a", "ax")).toBe(false);
    expect(M.matchGlobV1("A", "a")).toBe(false);
    expect(M.matchGlobV1("Ω*", "Ωmega")).toBe(true);
  });
});

describe("parseRule — hostile-input boundary (§2.2, KR001/KR002/KR003)", () => {
  test("a plain JSON rule parses ok and round-trips structurally", () => {
    const out = M.parseRule({ op: "eq", field: "id", value: null }) as { ok: boolean; rule?: unknown };
    expect(out.ok).toBe(true);
    expect(out.rule).toEqual({ op: "eq", field: "id", value: null });
  });

  test("in.values arrays rebuild as ReadonlySet with null admitted", () => {
    const out = M.parseRule({ op: "in", field: "operation", values: [null, "read"] }) as {
      ok: true; rule: { values: ReadonlySet<string | null> };
    };
    expect(out.ok).toBe(true);
    expect(out.rule.values instanceof Set).toBe(true);
    expect(out.rule.values.has(null)).toBe(true);
    expect(out.rule.values.has("read")).toBe(true);
  });

  test("functions anywhere reject with KR001", () => {
    const out = M.parseRule({ op: "eq", field: "id", value: () => "x" }) as {
      ok: false; errors: readonly { code: string }[];
    };
    expect(out.ok).toBe(false);
    expect(out.errors.map((e) => e.code)).toContain("KR001");
  });

  test("class instances reject with KR001", () => {
    class Sneaky { op = "always"; }
    const out = M.parseRule(new Sneaky()) as { ok: false; errors: readonly { code: string }[] };
    expect(out.ok).toBe(false);
    expect(out.errors.map((e) => e.code)).toContain("KR001");
  });

  test("unknown ops and unknown fields reject with KR002", () => {
    const badOp = M.parseRule({ op: "regex", field: "id", value: "x" }) as { ok: false; errors: readonly { code: string }[] };
    expect(badOp.errors.map((e) => e.code)).toContain("KR002");
    const badField = M.parseRule({ op: "eq", field: "owner", value: "x" }) as { ok: false; errors: readonly { code: string }[] };
    expect(badField.errors.map((e) => e.code)).toContain("KR002");
  });

  test("invalid glob patterns reject with KR003", () => {
    const out = M.parseRule({ op: "glob", field: "resource", pattern: "{oops" }) as {
      ok: false; errors: readonly { code: string }[];
    };
    expect(out.errors.map((e) => e.code)).toContain("KR003");
  });

  test("nested composites validate recursively with issue paths", () => {
    const out = M.parseRule({ op: "all", rules: [{ op: "always" }, { op: "bogus" }] }) as {
      ok: false; errors: readonly { code: string; path: readonly (string | number)[]; message: string }[];
    };
    expect(out.ok).toBe(false);
    expect(out.errors.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(out.errors[0]!.path)).toBe(true);
    expect(typeof out.errors[0]!.message).toBe("string");
  });
});

describe("parseFormExpr — hostile-input boundary (§2.2, KR004/KR005/KR006)", () => {
  const validAtom = {
    op: "atom",
    value: { noun: "source-editing", rule: { op: "always" }, guidance: "Edit sources." },
  };

  test("a valid atom expression parses ok", () => {
    const out = M.parseFormExpr(validAtom) as { ok: boolean };
    expect(out.ok).toBe(true);
  });

  test("empty guidance rejects with KR005", () => {
    const out = M.parseFormExpr({
      op: "atom", value: { noun: "fine", rule: { op: "always" }, guidance: "" },
    }) as { ok: false; errors: readonly { code: string }[] };
    expect(out.errors.map((e) => e.code)).toContain("KR005");
  });

  test("invalid compound nouns reject with KR004", () => {
    const out = M.parseFormExpr({
      op: "atom", value: { noun: "Bad_Noun", rule: { op: "always" }, guidance: "g" },
    }) as { ok: false; errors: readonly { code: string }[] };
    expect(out.errors.map((e) => e.code)).toContain("KR004");
  });

  test("empty all/any compositions reject with KR006", () => {
    const all = M.parseFormExpr({ op: "all", forms: [] }) as { ok: false; errors: readonly { code: string }[] };
    expect(all.errors.map((e) => e.code)).toContain("KR006");
    const any = M.parseFormExpr({ op: "any", forms: [] }) as { ok: false; errors: readonly { code: string }[] };
    expect(any.errors.map((e) => e.code)).toContain("KR006");
  });

  test("unknown form ops reject with KR002", () => {
    const out = M.parseFormExpr({ op: "xor", forms: [validAtom, validAtom] }) as {
      ok: false; errors: readonly { code: string }[];
    };
    expect(out.errors.map((e) => e.code)).toContain("KR002");
  });

  test("functions inside nested atom rules reject with KR001", () => {
    const out = M.parseFormExpr({
      op: "not",
      form: { op: "atom", value: { noun: "fine", rule: { op: "eq", field: "id", value: () => 1 }, guidance: "g" } },
    }) as { ok: false; errors: readonly { code: string }[] };
    expect(out.errors.map((e) => e.code)).toContain("KR001");
  });

  test("valid nested composites parse with structure preserved", () => {
    const out = M.parseFormExpr({ op: "all", forms: [validAtom, { op: "not", form: validAtom }] }) as {
      ok: true; form: { op: string; forms: readonly { op: string }[] };
    };
    expect(out.ok).toBe(true);
    expect(out.form.op).toBe("all");
    expect(out.form.forms.length).toBe(2);
    expect(out.form.forms[1]!.op).toBe("not");
  });
});

describe("canonical DSL serialization (§2.2, m1-interfaces §3.3 conventions)", () => {
  test("constant rules encode to minimal sorted JSON", () => {
    expect(M.encodeRuleCanonical(M.always)).toBe('{"op":"always"}');
    expect(M.encodeRuleCanonical(M.never)).toBe('{"op":"never"}');
  });

  test("object keys sort lexicographically at every level", () => {
    expect(M.encodeRuleCanonical(M.eq("id", null))).toBe('{"field":"id","op":"eq","value":null}');
    expect(M.encodeRuleCanonical(M.glob("resource", "src/**")))
      .toBe('{"field":"resource","op":"glob","pattern":"src/**"}');
  });

  test("in.values encodes as an array sorted null-first then by code point, unique", () => {
    const rule = M.inSet("operation", ["read", null, "delta", "read"]);
    expect(M.encodeRuleCanonical(rule))
      .toBe('{"field":"operation","op":"in","values":[null,"delta","read"]}');
  });

  test("composite rules keep significance order of their operands", () => {
    const rule = M.all(M.eq("operation", "read"), M.prefix("resource", "docs/"));
    expect(M.encodeRuleCanonical(rule)).toBe(
      '{"op":"all","rules":[{"field":"operation","op":"eq","value":"read"},{"field":"resource","op":"prefix","value":"docs/"}]}',
    );
  });

  test("encodeFormExprCanonical serializes as-is without normalization", () => {
    const atomOf = (noun: string) => ({
      op: "atom" as const,
      value: { noun: noun as never, rule: { op: "always" } as never, guidance: "g" },
    });
    const expr = { op: "any" as const, forms: [atomOf("zeta"), atomOf("alpha")] };
    const encoded = M.encodeFormExprCanonical(expr as never);
    expect(encoded).toBe(
      '{"forms":[{"op":"atom","value":{"guidance":"g","noun":"zeta","rule":{"op":"always"}}},{"op":"atom","value":{"guidance":"g","noun":"alpha","rule":{"op":"always"}}}],"op":"any"}',
    );
    expect(encoded.indexOf("zeta")).toBeLessThan(encoded.indexOf("alpha"));
  });

  test("string escaping follows JSON.stringify shortest-escape semantics", () => {
    const expr = {
      op: "atom" as const,
      value: { noun: "quoted" as never, rule: { op: "always" } as never, guidance: 'say "hi"\nté' },
    };
    const encoded = M.encodeFormExprCanonical(expr as never);
    expect(encoded).toContain('say \\"hi\\"\\nté');
    expect(encoded).not.toContain("\\u00e9");
  });
});
