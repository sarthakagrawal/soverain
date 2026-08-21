/**
 * Red-phase suite for conformance/renown/declarations.ts
 * Contract: specs/contracts/m2-interfaces.rn §5.2 (Prop 6/G8 as a fast-check
 * property: adding declarations rejects exactly violations, removing never
 * breaks a compiling corpus; RN006 firing table §2.2.3 a–f; conjunctive-merge
 * laws; decimal cross-check of floatLo/floatHi §2.6.3). Normative:
 * renown-spec-1.0.md §10.2 G8, §4.6 (precedence never resolves conflicts);
 * renown-types-1.0.md §5. CONFLICTS #2 (floats are candidate-only).
 *
 * Module surface under test (implemented by this task):
 *   arbDeclaredDoc: fc.Arbitrary<unknown> — generated {document, declaration
 *     set, narrowing} specs (shape is module-private; checkers consume it).
 *   checkProp6Restriction(spec): string | null — G8: declarations reject
 *     exactly the violating occurrences, and removing declarations restores
 *     acceptance of every compiling corpus.
 *   checkRn006Case(c: "a"|"b"|"c"|"d"|"e"|"f"): string | null — §2.2.3 rows.
 *   checkMergeNarrowerWins(): string | null;
 *   checkMergeEmptyIntersectionInvalid(): string | null;
 *   checkMergeOrderIndependent(): string | null — conflicts are RX006 in both
 *     orders; compatible merges digest identically in both orders.
 *   arbCanonicalDecimal: fc.Arbitrary<string>;
 *   checkFloatWidening(decimal: string): string | null — floatLo(v) < v <
 *     floatHi(v) exactly, verified against the exact decimal order.
 * Checkers return null when the law holds, else a counterexample string.
 *
 * Single subtask: 13 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import fc from "fast-check";
import * as D from "./declarations.ts";

const FC = { numRuns: 40, seed: 20260727 };

const fn = <T extends unknown[]>(name: string) => {
  const value = (D as Record<string, unknown>)[name];
  if (typeof value !== "function") throw new Error(`declarations.ts does not export ${name}()`);
  return value as (...args: T) => string | null;
};
const arb = (name: string): fc.Arbitrary<unknown> => {
  const value = (D as Record<string, unknown>)[name];
  if (value === undefined) throw new Error(`declarations.ts does not export ${name}`);
  return value as fc.Arbitrary<unknown>;
};

describe("module wiring", () => {
  test("exports the generators and checkers", () => {
    expect((D as Record<string, unknown>)["arbDeclaredDoc"]).toBeDefined();
    expect((D as Record<string, unknown>)["arbCanonicalDecimal"]).toBeDefined();
    for (const name of [
      "checkProp6Restriction",
      "checkRn006Case",
      "checkMergeNarrowerWins",
      "checkMergeEmptyIntersectionInvalid",
      "checkMergeOrderIndependent",
      "checkFloatWidening",
    ]) {
      expect(typeof (D as Record<string, unknown>)[name]).toBe("function");
    }
  });
});

describe("Prop 6 / G8 — the real suite (the M1 degenerate instance goes live)", () => {
  test("adding declarations rejects exactly violations; removing never breaks a compiling corpus", () => {
    const check = fn<[unknown]>("checkProp6Restriction");
    fc.assert(
      fc.property(arb("arbDeclaredDoc"), (spec) => {
        const counterexample = check(spec);
        if (counterexample !== null) throw new Error(counterexample);
        return true;
      }),
      FC,
    );
  });
});

describe("the RN006 firing table (§2.2.3)", () => {
  const check = () => fn<[string]>("checkRn006Case");
  test("(a) modifier kind outside modifierKinds", () => {
    expect(check()("a")).toBeNull();
  });
  test("(b) interval syntax on a nominal-numeric dimension", () => {
    expect(check()("b")).toBeNull();
  });
  test("(c) scalar or set member outside the domain", () => {
    expect(check()("c")).toBeNull();
  });
  test("(d) interval not wholly contained, openness included — proved, not sampled", () => {
    expect(check()("d")).toBeNull();
  });
  test("(e) integersOnly fractional members; integer intervals stay legal", () => {
    expect(check()("e")).toBeNull();
  });
  test("(f) required tags reject bare occurrences", () => {
    expect(check()("f")).toBeNull();
  });
});

describe("conjunctive-merge laws (§2.2.2, renown-spec §4.6)", () => {
  test("the narrower layer wins", () => {
    expect(fn("checkMergeNarrowerWins")()).toBeNull();
  });
  test("an empty intersection is an invalid environment", () => {
    expect(fn("checkMergeEmptyIntersectionInvalid")()).toBeNull();
  });
  test("precedence never resolves conflicts: outcomes are order-independent", () => {
    expect(fn("checkMergeOrderIndependent")()).toBeNull();
  });
});

describe("float mirrors are candidate-only (§2.6.3, CONFLICTS #2)", () => {
  test("floatLo(v) < v < floatHi(v) for generated canonical decimals", () => {
    const check = fn<[string]>("checkFloatWidening");
    fc.assert(
      fc.property(arb("arbCanonicalDecimal") as fc.Arbitrary<string>, (decimal) => {
        const counterexample = check(decimal);
        if (counterexample !== null) throw new Error(counterexample);
        return true;
      }),
      FC,
    );
  });

  test("floatLo/floatHi bracket the edge decimals, zero included", () => {
    const check = fn<[string]>("checkFloatWidening");
    for (const decimal of ["0", "1", "-1", "0.5", "-0.1", "123456789.000001", "0.000000001", "99999999999999999"]) {
      expect(check(decimal)).toBeNull();
    }
  });
});
