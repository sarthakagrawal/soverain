/**
 * Red-phase suite for conformance/renown/roundtrip-and-guarantees.ts,
 * subtask 2: the G13/G14 seeded properties.
 * Contract: specs/contracts/r1-interfaces.md §5.2.2 st2 — G13: generated
 * atoms survive parse → compile → exact-key round trips un-decomposed
 * (`vintage-1996` never becomes siblings; exact keys partition by canonical
 * spelling); G14: generated modifiers against generated @2 declarations are
 * accepted exactly when their denotation is admitted, bound-by-bound
 * including openness, and no value is ever rescaled (`90` ≠ `0.9` under
 * percent encodings; RN006 fires rather than converts). Normative:
 * renown-spec-1.0.md §10.2 G13/G14, §6.4 (exact canonicalization vectors),
 * renown-types-1.0.md §5 (containment proved, never sampled).
 *
 * Module surface under test (st2 exports of roundtrip-and-guarantees.ts):
 *   arbAtomName: fc.Arbitrary<string>;      // valid v0.9 atoms
 *   arbG14Spec: fc.Arbitrary<unknown>;      // @2 declaration + occurrence
 *   checkG13AtomStability(name: string): string | null;
 *   checkG13Vectors(): string | null;
 *   checkExactKeyPartition(): string | null;
 *   checkG14Admission(spec: unknown): string | null;  // oracle re-derived
 *   checkG14NoRescaling(): string | null;
 *   checkG14Openness(): string | null;
 * Checkers return null when the law holds, else a counterexample string.
 *
 * Subtask 2 of 2: 8 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import fc from "fast-check";
import * as R from "./roundtrip-and-guarantees.ts";

const FC = { numRuns: 60, seed: 20260812 };

const fn = <T extends readonly unknown[]>(name: string): ((...args: T) => string | null) => {
  const value = (R as Record<string, unknown>)[name];
  if (typeof value !== "function") throw new Error(`roundtrip-and-guarantees.ts does not export ${name}()`);
  return value as (...args: T) => string | null;
};
const arb = <T>(name: string): fc.Arbitrary<T> => {
  const value = (R as Record<string, unknown>)[name];
  if (value === undefined) throw new Error(`roundtrip-and-guarantees.ts does not export ${name}`);
  return value as fc.Arbitrary<T>;
};

describe("st2 wiring", () => {
  test("exports the two arbitraries and the six G13/G14 checkers", () => {
    expect((R as Record<string, unknown>)["arbAtomName"]).toBeDefined();
    expect((R as Record<string, unknown>)["arbG14Spec"]).toBeDefined();
    for (const name of [
      "checkG13AtomStability",
      "checkG13Vectors",
      "checkExactKeyPartition",
      "checkG14Admission",
      "checkG14NoRescaling",
      "checkG14Openness",
    ]) {
      expect(typeof (R as Record<string, unknown>)[name]).toBe("function");
    }
  });
});

describe("G13 — atomic non-decomposition", () => {
  test("property: generated atoms survive parse → compile → exact-key round trips un-decomposed", () => {
    const check = fn<[string]>("checkG13AtomStability");
    fc.assert(
      fc.property(arb<string>("arbAtomName"), (name) => {
        const counterexample = check(name);
        if (counterexample !== null) throw new Error(counterexample);
        return true;
      }),
      FC,
    );
  });

  test("vectors: vintage-1996 is one atom; model_year1996 is model_year carrying scalar 1996", () => {
    expect(fn("checkG13Vectors")()).toBeNull();
  });

  test("exact keys partition by canonical spelling: 5 ≡ [5] ≡ [5,5] ≡ {5}; {4,5} ≢ [4,5]; [0,1) ≢ [0,1]", () => {
    expect(fn("checkExactKeyPartition")()).toBeNull();
  });
});

describe("G14 — scalar confinement and narrowing", () => {
  test("property: generated modifiers are accepted exactly when their denotation is admitted", () => {
    const check = fn<[unknown]>("checkG14Admission");
    fc.assert(
      fc.property(arb<unknown>("arbG14Spec"), (spec) => {
        const counterexample = check(spec);
        if (counterexample !== null) throw new Error(counterexample);
        return true;
      }),
      FC,
    );
  });

  test("no declaration rescales: 90 stays 90 under percent encodings and RN006 fires rather than converts", () => {
    expect(fn("checkG14NoRescaling")()).toBeNull();
  });

  test("admission is bound-by-bound including openness", () => {
    expect(fn("checkG14Openness")()).toBeNull();
  });
});

describe("seeded determinism (§5.2.2)", () => {
  test("both properties replay clean under the pinned seed", () => {
    const g13 = fn<[string]>("checkG13AtomStability");
    const g14 = fn<[unknown]>("checkG14Admission");
    for (let round = 0; round < 2; round++) {
      fc.assert(
        fc.property(arb<string>("arbAtomName"), (name) => g13(name) === null),
        FC,
      );
      fc.assert(
        fc.property(arb<unknown>("arbG14Spec"), (spec) => g14(spec) === null),
        FC,
      );
    }
  });
});
