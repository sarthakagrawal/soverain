/**
 * Red-phase suite for packages/soverain-kernel/src/types.ts
 * Contract: specs/contracts/m1-interfaces.rn §2.1 (WorkAtom universe, closed
 * Rule DSL type, compound nouns, five brand constructors, KernelError
 * KR004/KR005, no rebranding function, no unbranded FormExpr builder);
 * specs/normative/kernel-1.0.md §1, §3, §5.
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 compound-noun-pattern → 6
 *   2 form-constructors     → 12
 *   3 module-surface        → 18
 */
import { describe, test, expect } from "bun:test";
import * as M from "../src/types.ts";

const atom = (noun: string, guidance = "Non-empty guidance.") => ({
  noun: noun as never,
  rule: { op: "always" } as never,
  guidance,
});

describe("compoundNounPattern — same grammar as renown ragNamePattern (§2.1)", () => {
  test("accepts kernel-1.0 example nouns", () => {
    for (const noun of ["source-editing", "red-tests", "failing-test", "verified-change", "test-driven-change"]) {
      expect(M.compoundNounPattern.test(noun)).toBe(true);
    }
  });

  test("accepts underscore and digit segments", () => {
    for (const noun of ["buyers_regret", "vintage-1996", "a-1-b", "a"]) {
      expect(M.compoundNounPattern.test(noun)).toBe(true);
    }
  });

  test("rejects capitals and leading separators", () => {
    for (const noun of ["Paper", "_x", "-x"]) {
      expect(M.compoundNounPattern.test(noun)).toBe(false);
    }
  });

  test("rejects doubled and trailing separators", () => {
    for (const noun of ["a--b", "a_", "a-", "a__b"]) {
      expect(M.compoundNounPattern.test(noun)).toBe(false);
    }
  });

  test("rejects glued digits, non-ascii, and the empty string", () => {
    for (const noun of ["a1", "naïve", ""]) {
      expect(M.compoundNounPattern.test(noun)).toBe(false);
    }
  });

  test("is anchored to the whole string", () => {
    expect(M.compoundNounPattern.test(" paper")).toBe(false);
    expect(M.compoundNounPattern.test("paper ")).toBe(false);
  });
});

describe("the five form constructors (§2.1, kernel-1.0 §5)", () => {
  test("paper() wraps its atom as a FormExpr atom node", () => {
    const a = atom("source-editing");
    const p = M.paper(a as never) as unknown as { op: string; value: typeof a };
    expect(p.op).toBe("atom");
    expect(p.value.noun).toBe("source-editing" as never);
    expect(p.value.guidance).toBe("Non-empty guidance.");
  });

  test("all five constructors share one runtime shape (brands are type-level)", () => {
    const a = atom("red-tests");
    const built = [M.paper(a as never), M.book(a as never), M.rag(a as never), M.note(a as never), M.print(a as never)];
    for (const form of built) expect(form).toEqual(built[0] as never);
  });

  test("an invalid compound noun throws KernelError KR004", () => {
    expect(() => M.paper(atom("Bad_Noun") as never)).toThrow(M.KernelError);
    try {
      M.book(atom("a--b") as never);
      throw new Error("expected KR004");
    } catch (e) {
      expect((e as { code: string }).code).toBe("KR004");
    }
  });

  test("empty guidance throws KernelError KR005", () => {
    try {
      M.note(atom("fine-noun", "") as never);
      throw new Error("expected KR005");
    } catch (e) {
      expect(e).toBeInstanceOf(M.KernelError);
      expect((e as { code: string }).code).toBe("KR005");
    }
  });

  test("KernelError instances are Errors carrying a stable code", () => {
    try {
      M.print(atom("_bad") as never);
      throw new Error("expected throw");
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      expect(e).toBeInstanceOf(M.KernelError);
      expect(typeof (e as { code: string }).code).toBe("string");
      expect((e as { code: string }).code).toMatch(/^KR\d{3}$/);
    }
  });

  test("constructors preserve the rule payload structurally", () => {
    const rule = { op: "eq", field: "operation", value: "write" };
    const p = M.paper({ noun: "writes" as never, rule: rule as never, guidance: "Writes only." } as never) as unknown as {
      value: { rule: typeof rule };
    };
    expect(p.value.rule).toEqual(rule);
  });
});

describe("module surface (§2.1)", () => {
  test("the five constructors are exported functions", () => {
    for (const name of ["paper", "book", "rag", "note", "print"] as const) {
      expect(typeof (M as Record<string, unknown>)[name]).toBe("function");
    }
  });

  test("the five constructors are distinct functions", () => {
    const fns = [M.paper, M.book, M.rag, M.note, M.print];
    expect(new Set(fns).size).toBe(5);
  });

  test("compoundNounPattern is a RegExp export", () => {
    expect(M.compoundNounPattern).toBeInstanceOf(RegExp);
  });

  test("KernelError extends Error via the prototype chain", () => {
    expect(Object.getPrototypeOf(M.KernelError.prototype)).toBe(Error.prototype);
  });

  test("no rebranding function and no unbranded FormExpr builder is exported", () => {
    for (const forbidden of ["rebrand", "rebrandForm", "asForm", "toForm", "formExpr", "makeForm", "brand"]) {
      expect((M as Record<string, unknown>)[forbidden]).toBeUndefined();
    }
  });

  test("single-letter and digit-segment nouns construct fine", () => {
    expect(() => M.paper(atom("a") as never)).not.toThrow();
    expect(() => M.paper(atom("model-year-1996") as never)).not.toThrow();
  });
});
