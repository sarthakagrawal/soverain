import { describe, expect, test } from "bun:test";
import {
  ONE,
  ZERO,
  compareRational,
  floorAsRational,
  fromFloat,
  meetsFloor,
  quantize,
  rational,
  subtractRational,
  toDecimalString,
  toFloat,
} from "../src/rational.js";

describe("rationals are canonical", () => {
  test("reduces to lowest terms with a positive denominator", () => {
    expect(rational(6, 8)).toEqual({ numerator: 3n, denominator: 4n });
    expect(rational(3, -4)).toEqual({ numerator: -3n, denominator: 4n });
    expect(rational(0, -5)).toEqual({ numerator: 0n, denominator: 1n });
  });

  test("a zero denominator is refused", () => {
    expect(() => rational(1, 0)).toThrow(RangeError);
  });

  test("equal values compare equal whatever form they arrived in", () => {
    expect(compareRational(rational(1, 3), rational(100, 300))).toBe(0);
    expect(compareRational(rational(1, 3), rational(1, 4))).toBe(1);
    expect(compareRational(rational(1, 4), rational(1, 3))).toBe(-1);
  });

  test("subtraction is exact where floats are not", () => {
    // 0.1 + 0.2 - 0.3 is not zero in float64; in rationals it is.
    const tenth = rational(1, 10);
    const fifth = rational(2, 10);
    const threeTenths = rational(3, 10);
    const sum = rational(
      tenth.numerator * fifth.denominator + fifth.numerator * tenth.denominator,
      tenth.denominator * fifth.denominator,
    );
    expect(subtractRational(sum, threeTenths)).toEqual(ZERO);
    expect(0.1 + 0.2 - 0.3).not.toBe(0);
  });
});

describe("fromFloat is lossless", () => {
  test("recovers the exact dyadic value of 0.1, which is not one tenth", () => {
    const exact = fromFloat(0.1);
    expect(compareRational(exact, rational(1, 10))).toBe(1);
    expect(exact.denominator).toBe(1n << 55n);
    expect(exact.numerator).toBe(3602879701896397n);
  });

  test("round-trips a spread of values through toFloat", () => {
    for (const value of [0, 1, -1, 0.5, 0.25, 1 / 3, 0.9999999999, 1e-300, 123456.789]) {
      expect(toFloat(fromFloat(value))).toBe(value);
    }
  });

  test("handles a subnormal", () => {
    expect(toFloat(fromFloat(Number.MIN_VALUE))).toBe(Number.MIN_VALUE);
  });

  test("refuses what is not a finite float", () => {
    expect(() => fromFloat(Number.NaN)).toThrow(RangeError);
    expect(() => fromFloat(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe("quantize rounds exactly, half away from zero", () => {
  test("rounds at the halfway point away from zero", () => {
    expect(quantize(rational(1, 2), 0)).toEqual(ONE);
    expect(quantize(rational(-1, 2), 0)).toEqual(rational(-1));
    expect(quantize(rational(1, 3), 2)).toEqual(rational(33, 100));
    expect(quantize(rational(2, 3), 2)).toEqual(rational(67, 100));
  });

  test("a value already on the grid is unchanged", () => {
    expect(quantize(rational(1, 4), 2)).toEqual(rational(25, 100));
  });

  test("refuses a nonsense digit count", () => {
    expect(() => quantize(ONE, -1)).toThrow(RangeError);
    expect(() => quantize(ONE, 1.5)).toThrow(RangeError);
  });
});

describe("decimal strings do not drift", () => {
  test("pads the fraction and keeps the sign", () => {
    expect(toDecimalString(rational(1, 8), 9)).toBe("0.125000000");
    expect(toDecimalString(rational(-1, 8), 3)).toBe("-0.125");
    expect(toDecimalString(rational(7, 2), 0)).toBe("4");
    expect(toDecimalString(ZERO, 4)).toBe("0.0000");
  });
});

describe("the floor comparison is exact", () => {
  test("a distance exactly at the floor meets it", () => {
    const floor = floorAsRational(0.1);
    expect(meetsFloor(fromFloat(0.1), floor)).toBe(true);
    expect(meetsFloor(rational(1, 10), floor)).toBe(false);
    expect(meetsFloor(rational(1, 9), floor)).toBe(true);
  });

  test("one tenth as a ratio of counts is just under the float 0.1, and the exact comparison says so", () => {
    // This is the whole reason the comparison is exact: 3/30 as a rational is
    // less than the float64 nearest 0.1, and a float comparison would call them equal.
    const threeOfThirty = rational(3, 30);
    expect(toFloat(threeOfThirty)).toBe(0.1);
    expect(meetsFloor(threeOfThirty, floorAsRational(0.1))).toBe(false);
  });
});
