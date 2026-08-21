/**
 * Red-phase suite for packages/renown-core/src/types.ts
 * Contract: specs/contracts/m1-interfaces.rn §1.1 (identities, modifiers,
 * canonical decimals, ArkType boundary validators), §1.9.1 (canonical decimal
 * grammar); specs/normative/renown-types-1.0.md §2–§4; CONFLICTS #1 (v0.9 name
 * grammar), #2 (decimal-string payloads).
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 canonical-decimal            → 10
 *   2 rag-name-grammar             → 17
 *   3 parse-rag-lexeme             → 26
 *   4 arktype-boundary-validators  → 32
 */
import { describe, test, expect } from "bun:test";
import { type } from "arktype";
import * as M from "../src/types.ts";

const cd = (s: string) => M.canonicalDecimal(s);

describe("canonical decimal (§1.9.1, fixture decimals.json subset)", () => {
  test("integers are their own canonical form", () => {
    expect(cd("5")).toBe("5");
    expect(cd("0")).toBe("0");
    expect(cd("1996")).toBe("1996");
  });

  test("negative zero family canonicalizes to 0", () => {
    expect(cd("-0")).toBe("0");
    expect(cd("-0.0")).toBe("0");
    expect(cd("-0.000")).toBe("0");
  });

  test("trailing fraction zeros are trimmed", () => {
    expect(cd("0.50")).toBe("0.5");
    expect(cd("2.0")).toBe("2");
    expect(cd("1.230")).toBe("1.23");
  });

  test("negative fractions keep sign and digits", () => {
    expect(cd("-1.5")).toBe("-1.5");
    expect(cd("-0.25")).toBe("-0.25");
  });

  test("leading zeros are not grammar-real", () => {
    expect(cd("00")).toBeNull();
    expect(cd("05")).toBeNull();
    expect(cd("-01")).toBeNull();
  });

  test("dangling fraction dots are rejected", () => {
    expect(cd("1.")).toBeNull();
    expect(cd(".5")).toBeNull();
  });

  test("exponents, plus signs, and non-finite spellings are rejected", () => {
    expect(cd("1e3")).toBeNull();
    expect(cd("+1")).toBeNull();
    expect(cd("Infinity")).toBeNull();
    expect(cd("NaN")).toBeNull();
    expect(cd("-")).toBeNull();
    expect(cd("")).toBeNull();
  });

  test("compareDecimal orders numerically, not lexicographically", () => {
    expect(M.compareDecimal(cd("10")!, cd("9")!)).toBe(1);
    expect(M.compareDecimal(cd("2")!, cd("0.5")!)).toBe(1);
    expect(M.compareDecimal(cd("-2")!, cd("-1.5")!)).toBe(-1);
  });

  test("compareDecimal equality is canonical string identity", () => {
    expect(M.compareDecimal(cd("0.5")!, cd("0.50")!)).toBe(0);
    expect(M.compareDecimal(cd("2.0")!, cd("2")!)).toBe(0);
  });

  test("compareDecimal splits around zero", () => {
    expect(M.compareDecimal(cd("-1.5")!, cd("0")!)).toBe(-1);
    expect(M.compareDecimal(cd("0")!, cd("0.5")!)).toBe(-1);
    expect(M.compareDecimal(cd("-0")!, cd("0")!)).toBe(0);
  });
});

describe("rag name grammar (v0.9, CONFLICTS #1)", () => {
  test("accepts lowercase atoms with hyphen segments", () => {
    for (const name of ["poetic-rhythm", "confidence-level", "a", "wink"]) {
      expect(M.ragNamePattern.test(name)).toBe(true);
    }
  });

  test("accepts underscore and digit segments", () => {
    for (const name of ["buyers_regret", "vintage-1996", "a-1-b", "model_year"]) {
      expect(M.ragNamePattern.test(name)).toBe(true);
    }
  });

  test("rejects uppercase and leading separators", () => {
    for (const name of ["Poetic", "_regret", "-rhythm"]) {
      expect(M.ragNamePattern.test(name)).toBe(false);
    }
  });

  test("rejects doubled and trailing separators", () => {
    for (const name of ["dead--pan", "name_", "a-", "a__b"]) {
      expect(M.ragNamePattern.test(name)).toBe(false);
    }
  });

  test("rejects non-ascii and glued digits", () => {
    for (const name of ["naïve", "a1", "1a", ""]) {
      expect(M.ragNamePattern.test(name)).toBe(false);
    }
  });

  test("ragName validator accepts valid atoms as branded strings", () => {
    const out = M.ragName("buyers_regret");
    expect(out instanceof type.errors).toBe(false);
    expect(out).toBe("buyers_regret" as typeof out);
  });

  test("ragName validator rejects invalid atoms", () => {
    expect(M.ragName("Poetic") instanceof type.errors).toBe(true);
    expect(M.ragName("dead--pan") instanceof type.errors).toBe(true);
  });
});

describe("parseRagLexeme (§1.1 modifier semantics)", () => {
  test("bare name has null modifier", () => {
    expect(M.parseRagLexeme("wink")).toEqual({ name: "wink", modifier: null } as never);
    expect(M.parseRagLexeme("vintage-1996")).toEqual({ name: "vintage-1996", modifier: null } as never);
  });

  test("glued digits are a bare scalar modifier", () => {
    expect(M.parseRagLexeme("wink5")).toEqual({
      name: "wink",
      modifier: { kind: "scalar", value: "5" },
    } as never);
    expect(M.parseRagLexeme("model_year1996")).toEqual({
      name: "model_year",
      modifier: { kind: "scalar", value: "1996" },
    } as never);
  });

  test("bracketed scalars parse with canonical decimal payloads", () => {
    expect(M.parseRagLexeme("wink[-1.5]")?.modifier).toEqual({ kind: "scalar", value: "-1.5" } as never);
    expect(M.parseRagLexeme("wink[0]")?.modifier).toEqual({ kind: "scalar", value: "0" } as never);
  });

  test("closed singleton interval is scalar sugar", () => {
    expect(M.parseRagLexeme("wink[5,5]")?.modifier).toEqual({ kind: "scalar", value: "5" } as never);
  });

  test("singleton set keeps its written set kind", () => {
    expect(M.parseRagLexeme("wink{5}")?.modifier).toEqual({ kind: "set", values: ["5"] } as never);
  });

  test("intervals keep independent endpoint openness", () => {
    expect(M.parseRagLexeme("confidence[0,1]")?.modifier).toEqual({
      kind: "interval", lower: "0", upper: "1", lowerClosed: true, upperClosed: true,
    } as never);
    expect(M.parseRagLexeme("score(0,1]")?.modifier).toEqual({
      kind: "interval", lower: "0", upper: "1", lowerClosed: false, upperClosed: true,
    } as never);
    expect(M.parseRagLexeme("wink(0,1)")?.modifier).toEqual({
      kind: "interval", lower: "0", upper: "1", lowerClosed: false, upperClosed: false,
    } as never);
  });

  test("sets are sorted ascending and deduplicated", () => {
    expect(M.parseRagLexeme("vintage{1996,1998}")?.modifier).toEqual({
      kind: "set", values: ["1996", "1998"],
    } as never);
    expect(M.parseRagLexeme("wink{2,1,1}")?.modifier).toEqual({
      kind: "set", values: ["1", "2"],
    } as never);
  });

  test("numeric payloads canonicalize (-0 → 0, trailing zeros trimmed)", () => {
    expect(M.parseRagLexeme("wink[2.0]")?.modifier).toEqual({ kind: "scalar", value: "2" } as never);
    expect(M.parseRagLexeme("wink[-0]")?.modifier).toEqual({ kind: "scalar", value: "0" } as never);
    expect(M.parseRagLexeme("wink{1.50,0.5}")?.modifier).toEqual({
      kind: "set", values: ["0.5", "1.5"],
    } as never);
  });

  test("rejections return null", () => {
    for (const lexeme of [
      "wink[1,0]",   // reversed interval
      "wink(1,1)",   // empty interval
      "wink[1,1)",   // empty interval
      "wink(1,1]",   // empty interval
      "wink{}",      // empty set unparseable
      "wink[1e3]",   // non-real numeral
      "wink[+1]",    // non-real numeral
      "wink[05]",    // leading zero
      "Foo5",        // bad name
      "wink(happy)", // meta-trees are graph edges, not lexeme syntax
    ]) {
      expect(M.parseRagLexeme(lexeme)).toBeNull();
    }
  });
});

describe("ArkType boundary validators (renown-types-1.0 §4)", () => {
  test("sequenceId and ragId brand plain strings", () => {
    expect(M.sequenceId("doc.md#b0-10") instanceof type.errors).toBe(false);
    expect(M.ragId("doc.md#b2-7") instanceof type.errors).toBe(false);
  });

  test("ragLexeme narrows through parseRagLexeme", () => {
    expect(M.ragLexeme("wink5") instanceof type.errors).toBe(false);
    expect(M.ragLexeme("wink[0,1]") instanceof type.errors).toBe(false);
    expect(M.ragLexeme("wink[1,0]") instanceof type.errors).toBe(true);
    expect(M.ragLexeme("Foo") instanceof type.errors).toBe(true);
  });

  test("sequence validator accepts virtual-root and text tuples", () => {
    expect(M.sequence([null, "", []]) instanceof type.errors).toBe(false);
    const parent = M.sequenceId("doc.md#doc");
    expect(M.sequence([parent as never, "hello", []]) instanceof type.errors).toBe(false);
  });

  test("sequence validator rejects malformed tuples", () => {
    expect(M.sequence([null, 5, []] as never) instanceof type.errors).toBe(true);
    expect(M.sequence([null, "x"] as never) instanceof type.errors).toBe(true);
    expect(M.sequence([null, "x", null] as never) instanceof type.errors).toBe(true);
  });

  test("rag validator requires a non-null target and a valid lexeme", () => {
    expect(M.rag([null, "wink5", []] as never) instanceof type.errors).toBe(true);
    const target = M.sequenceId("doc.md#b0-10");
    expect(M.rag([target as never, "not a lexeme!", []] as never) instanceof type.errors).toBe(true);
  });

  test("rag validator accepts a well-formed rag tuple (a Rag is a Sequence)", () => {
    const target = M.sequenceId("doc.md#b0-10");
    const out = M.rag([target as never, "wink5", []] as never);
    expect(out instanceof type.errors).toBe(false);
    expect(M.sequence(out as never) instanceof type.errors).toBe(false);
  });
});
