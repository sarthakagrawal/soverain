import { describe, expect, test } from "bun:test";

import { binomialUpperTail, choose, decide, fisherExact, less, parseRational, rational, toDecimal } from "../src/experiment.ts";

describe("exact rationals", () => {
  test("parse, reduce, compare, render", () => {
    expect(parseRational("0.15")).toEqual({ num: 3n, den: 20n });
    expect(parseRational("1/20")).toEqual({ num: 1n, den: 20n });
    expect(rational(6n, -8n)).toEqual({ num: -3n, den: 4n });
    expect(less(parseRational("0.149999"), parseRational("0.15"))).toBe(true);
    expect(less(parseRational("0.15"), parseRational("0.15"))).toBe(false);
    expect(toDecimal(rational(1n, 3n), 4)).toBe("0.3333");
    expect(toDecimal(rational(5n, 4n), 2)).toBe("1.25");
  });
  test("choose", () => {
    expect(choose(5n, 2n)).toBe(10n);
    expect(choose(20n, 10n)).toBe(184756n);
    expect(choose(3n, 5n)).toBe(0n);
  });
});

describe("Fisher exact, two-sided", () => {
  test("the textbook tea-tasting table [[3,1],[1,3]] gives p = 0.4857...", () => {
    const r = fisherExact(3, 1, 1, 3);
    // 2 * (16 + 1) / 70 = 34/70 = 17/35
    expect(r.p).toEqual({ num: 17n, den: 35n });
    expect(toDecimal(r.p, 4)).toBe("0.4857");
  });
  test("a perfectly balanced table has p = 1", () => {
    expect(fisherExact(5, 5, 5, 5).p).toEqual({ num: 1n, den: 1n });
  });
  test("a lopsided table falls under alpha 0.15", () => {
    const r = fisherExact(9, 1, 2, 8);
    expect(less(r.p, parseRational("0.15"))).toBe(true);
    expect(less(r.p, parseRational("0.01"))).toBe(true);
  });
  test("X1-shaped table: 10 of 11 complied in A, 8 of 9 in B — survives", () => {
    const r = fisherExact(10, 1, 8, 1);
    expect(less(r.p, parseRational("0.15"))).toBe(false);
  });
});

describe("binomial upper tail", () => {
  test("P(X >= 3 | n = 3, p = 1/2) = 1/8", () => {
    expect(binomialUpperTail(3, 3, parseRational("0.5")).p).toEqual({ num: 1n, den: 8n });
  });
  test("X2-shaped: 16 violations of 22 against p0 = 0.05 is astronomically unlikely", () => {
    const r = binomialUpperTail(16, 22, parseRational("0.05"));
    expect(less(r.p, parseRational("0.000001"))).toBe(true);
  });
  test("k = 0 gives exactly 1", () => {
    expect(binomialUpperTail(0, 7, parseRational("0.05")).p).toEqual({ num: 1n, den: 1n });
  });
});

describe("decide", () => {
  test("alpha is a parameter and min-n is honest", () => {
    const alpha = parseRational("0.15");
    expect(decide(parseRational("0.10"), alpha, 20, 16)).toBe("FALSIFIED");
    expect(decide(parseRational("0.20"), alpha, 20, 16)).toBe("SURVIVES");
    expect(decide(parseRational("0.01"), alpha, 4, 16)).toBe("UNDERPOWERED");
    expect(decide(parseRational("0.10"), parseRational("0.05"), 20, 16)).toBe("SURVIVES");
  });
});

describe("assignment ledger", () => {
  test("voided agents are excluded from the arms", async () => {
    const { parseAssignments } = await import("../src/readings.ts");
    const ledger = `{<record: assignment\nexperiment: X1\nagent: a-1\narm: A\nfirst-byte: 2\nwave: 1\n^assignment>}\n\n{<record: assignment\nexperiment: X1\nagent: b-1\narm: B\nfirst-byte: 3\nwave: 1\n^assignment>}\n\n{<record: assignment-void\nexperiment: X1\nagent: b-1\nreason: killed\n^assignment-void>}\n`;
    expect(parseAssignments(ledger).map((a) => a.agent)).toEqual(["a-1"]);
  });
});
