/**
 * Red-phase suite for packages/renown-core/src/canonical.ts
 * Contract: specs/contracts/m1-interfaces.md §1.5 (canonicalizeModifier,
 * exactEquals, exactKey — registry-blind κ-equality, collapse rules, key
 * rendering), §1.9.1 (canonical decimal payloads);
 * specs/normative/renown-spec-1.0.md §6.4; CONFLICTS #3 (exact mode stays
 * registry-blind).
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 canonicalize-collapse       → 7
 *   2 exact-equality              → 14
 *   3 exact-key-rendering         → 21
 *   4 decimal-canonical-payloads  → 28
 */
import { describe, test, expect } from "bun:test";
import * as C from "../src/canonical.ts";
import * as T from "../src/types.ts";

/** Modifier of a lexeme, via the types-module parser. */
function mod(lexeme: string) {
  const parsed = T.parseRagLexeme(lexeme);
  if (!parsed) throw new Error(`unparseable lexeme in test: ${lexeme}`);
  return parsed.modifier;
}

const name = (s: string) => s as never;

describe("canonicalizeModifier collapse rules (§1.5)", () => {
  test("a closed degenerate interval collapses to its scalar", () => {
    const collapsed = C.canonicalizeModifier({
      kind: "interval", lower: "5", upper: "5", lowerClosed: true, upperClosed: true,
    } as never);
    expect(collapsed).toEqual({ kind: "scalar", value: "5" } as never);
  });

  test("a singleton set collapses to its scalar", () => {
    expect(C.canonicalizeModifier(mod("wink{5}")!)).toEqual({ kind: "scalar", value: "5" } as never);
  });

  test("a multi-member set is unchanged", () => {
    const m = mod("wink{4,5}")!;
    expect(C.canonicalizeModifier(m)).toEqual({ kind: "set", values: ["4", "5"] } as never);
  });

  test("a non-degenerate interval keeps its openness flags", () => {
    const m = mod("wink[0,1)")!;
    expect(C.canonicalizeModifier(m)).toEqual({
      kind: "interval", lower: "0", upper: "1", lowerClosed: true, upperClosed: false,
    } as never);
  });

  test("scalars are unchanged", () => {
    expect(C.canonicalizeModifier(mod("wink5")!)).toEqual({ kind: "scalar", value: "5" } as never);
  });

  test("canonicalizeModifier is idempotent", () => {
    for (const lexeme of ["wink5", "wink[0,1)", "wink{4,5}", "wink{5}", "wink[5,5]"]) {
      const once = C.canonicalizeModifier(mod(lexeme)!);
      expect(C.canonicalizeModifier(once)).toEqual(once as never);
    }
  });

  test("canonicalization is registry-blind (CONFLICTS #3)", () => {
    // No declaration environment exists to reinterpret [0,1) on any tag.
    const m = mod("model_year[0,1)" as string)!;
    expect(C.canonicalizeModifier(m)).toEqual({
      kind: "interval", lower: "0", upper: "1", lowerClosed: true, upperClosed: false,
    } as never);
  });
});

describe("exactEquals — κ-equality (§6.4)", () => {
  test("scalar sugar family: 5 ≡ [5] ≡ [5,5] ≡ {5}", () => {
    const family = ["wink5", "wink[5]", "wink[5,5]", "wink{5}"].map((l) => mod(l));
    for (const a of family) for (const b of family) {
      expect(C.exactEquals(a, b)).toBe(true);
    }
  });

  test("a set is not an interval: {4,5} ≢ [4,5]", () => {
    expect(C.exactEquals(mod("wink{4,5}"), mod("wink[4,5]"))).toBe(false);
  });

  test("openness matters: [0,1) ≢ [0,1] and (0,1] ≢ [0,1]", () => {
    expect(C.exactEquals(mod("wink[0,1)"), mod("wink[0,1]"))).toBe(false);
    expect(C.exactEquals(mod("wink(0,1]"), mod("wink[0,1]"))).toBe(false);
  });

  test("null ≡ null, null ≢ modifier", () => {
    expect(C.exactEquals(null, null)).toBe(true);
    expect(C.exactEquals(null, mod("wink5"))).toBe(false);
    expect(C.exactEquals(mod("wink5"), null)).toBe(false);
  });

  test("set spelling order and duplicates are identified: {2,1,1} ≡ {1,2}", () => {
    expect(C.exactEquals(mod("wink{2,1,1}"), mod("wink{1,2}"))).toBe(true);
  });

  test("exactEquals is reflexive and symmetric", () => {
    const ms = [mod("wink5"), mod("wink[0,1)"), mod("wink{4,5}"), null];
    for (const a of ms) expect(C.exactEquals(a, a)).toBe(true);
    for (const a of ms) for (const b of ms) {
      expect(C.exactEquals(a, b)).toBe(C.exactEquals(b, a));
    }
  });

  test("documented intensionality: [0,1) ≢ [0] even where denotations could agree", () => {
    expect(C.exactEquals(mod("wink[0,1)"), mod("wink[0]"))).toBe(false);
  });
});

describe("exactKey rendering (§1.5)", () => {
  test("a bare name renders as the name alone", () => {
    expect(C.exactKey(name("wink"), null)).toBe("wink");
  });

  test("scalars render as name[v] across the sugar family", () => {
    expect(C.exactKey(name("wink"), mod("wink5"))).toBe("wink[5]");
    expect(C.exactKey(name("wink"), mod("wink{5}"))).toBe("wink[5]");
    expect(C.exactKey(name("wink"), mod("wink[5,5]"))).toBe("wink[5]");
  });

  test("intervals render every openness spelling", () => {
    expect(C.exactKey(name("conf"), mod("conf[0,1]"))).toBe("conf[0,1]");
    expect(C.exactKey(name("conf"), mod("conf[0,1)"))).toBe("conf[0,1)");
    expect(C.exactKey(name("conf"), mod("conf(0,1]"))).toBe("conf(0,1]");
    expect(C.exactKey(name("conf"), mod("conf(0,1)"))).toBe("conf(0,1)");
  });

  test("sets render sorted with braces", () => {
    expect(C.exactKey(name("vintage"), mod("vintage{1996,1998}"))).toBe("vintage{1996,1998}");
    expect(C.exactKey(name("wink"), mod("wink{2,1,1}"))).toBe("wink{1,2}");
  });

  test("keys agree exactly when exactEquals does", () => {
    const pairs: readonly [string, string][] = [
      ["wink5", "wink[5,5]"],
      ["wink{2,1,1}", "wink{1,2}"],
    ];
    for (const [a, b] of pairs) {
      expect(C.exactKey(name("wink"), mod(a))).toBe(C.exactKey(name("wink"), mod(b)));
    }
    expect(C.exactKey(name("wink"), mod("wink{4,5}")))
      .not.toBe(C.exactKey(name("wink"), mod("wink[4,5]")));
  });

  test("keys contain no whitespace", () => {
    for (const lexeme of ["wink5", "conf[0,1)", "vintage{1996,1998}"]) {
      expect(C.exactKey(name("k"), mod(lexeme))).not.toMatch(/\s/);
    }
  });

  test("the name embeds exactly at the front of the key", () => {
    expect(C.exactKey(name("poetic-rhythm"), mod("wink5")).startsWith("poetic-rhythm[")).toBe(true);
    expect(C.exactKey(name("a"), null)).toBe("a");
  });
});

describe("canonical decimal payloads in keys (§1.9.1)", () => {
  test("trailing zeros are trimmed in keys: [2.0] → [2]", () => {
    expect(C.exactKey(name("wink"), mod("wink[2.0]"))).toBe("wink[2]");
  });

  test("negative zero renders as zero (D5)", () => {
    expect(C.exactKey(name("wink"), mod("wink[-0]"))).toBe("wink[0]");
  });

  test("fractional trims: [0.50] → [0.5]", () => {
    expect(C.exactKey(name("wink"), mod("wink[0.50]"))).toBe("wink[0.5]");
  });

  test("duplicate-after-canonicalization sets collapse to scalars: {1.0,1} → [1]", () => {
    expect(C.exactKey(name("wink"), mod("wink{1.0,1}"))).toBe("wink[1]");
  });

  test("set members render in numeric order, not lexicographic", () => {
    expect(C.exactKey(name("wink"), mod("wink{10,-1.5,0.5}"))).toBe("wink{-1.5,0.5,10}");
  });

  test("exactEquals identifies canonical-decimal respellings", () => {
    expect(C.exactEquals(mod("wink[2.0]"), mod("wink[2]"))).toBe(true);
    expect(C.exactEquals(mod("wink{1.50,0.5}"), mod("wink{0.5,1.5}"))).toBe(true);
  });

  test("exactKey is stable under canonicalizeModifier", () => {
    for (const lexeme of ["wink5", "wink[5,5]", "wink{5}", "wink[0,1)", "wink{2,1,1}"]) {
      const m = mod(lexeme)!;
      expect(C.exactKey(name("wink"), C.canonicalizeModifier(m)))
        .toBe(C.exactKey(name("wink"), m));
    }
  });
});
