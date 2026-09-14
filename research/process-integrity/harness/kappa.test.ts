import { describe, expect, test } from "bun:test";

import { fieldKappa, incidentAgreement } from "./kappa.ts";
import type { Incident, Session } from "./score.ts";

const S = (id: string, fields: Record<string, string>): Session => ({ id, date: "2026-09-03", fields });
const m = (rows: Session[]) => new Map(rows.map((s) => [s.id, s] as const));

describe("kappa's expected-agreement term", () => {
  test("asymmetric marginals: Pe uses each rater's own marginal, not one rater's twice", () => {
    // A says yes 3 of 4, B says yes 1 of 4, they agree on 2. Po=0.5, Pe=(3/4)(1/4)+(1/4)(3/4)=0.375,
    // kappa=0.2. Computing Pe from either rater's marginal alone gives 0.625 and kappa=-0.333.
    // The old fixtures had identical marginals, which is exactly where the error is invisible.
    const a = m([S("1", { x: "yes" }), S("2", { x: "yes" }), S("3", { x: "yes" }), S("4", { x: "no" })]);
    const b = m([S("1", { x: "yes" }), S("2", { x: "no" }), S("3", { x: "no" }), S("4", { x: "no" })]);
    const k = fieldKappa("x", a, b);
    expect(k.observed).toBeCloseTo(0.5, 9);
    expect(k.expected).toBeCloseTo(0.375, 9);
    expect(k.kappa).toBeCloseTo(0.2, 9);
  });

  test("kappa stays inside [-1, 1] over many random labelings", () => {
    const values = ["yes", "no", "unknown"];
    let x = 11;
    const rand = () => {
      x = (x * 1103515245 + 12345) % 2147483648;
      return x / 2147483648;
    };
    for (let trial = 0; trial < 200; trial++) {
      const rowsA: Session[] = [];
      const rowsB: Session[] = [];
      for (let i = 0; i < 20; i++) {
        rowsA.push(S(String(i), { x: values[Math.floor(rand() * 3)]! }));
        rowsB.push(S(String(i), { x: values[Math.floor(rand() * 3)]! }));
      }
      const k = fieldKappa("x", m(rowsA), m(rowsB));
      if (k.degenerate) continue;
      expect(k.kappa).toBeGreaterThanOrEqual(-1);
      expect(k.kappa).toBeLessThanOrEqual(1);
    }
  });

  test("a field both raters wrote one value on is undefined, not perfect", () => {
    const a = m([S("1", { x: "no" }), S("2", { x: "no" }), S("3", { x: "no" })]);
    const k = fieldKappa("x", a, a);
    expect(k.observed).toBe(1);
    expect(k.degenerate).toBe(true);
    expect(k.distinctValues).toBe(1);
    expect(Number.isNaN(k.kappa)).toBe(true);
  });
});

describe("kappa", () => {
  test("perfect agreement is 1, and chance-level agreement is about 0", () => {
    const a = m([S("1", { x: "yes" }), S("2", { x: "no" }), S("3", { x: "yes" }), S("4", { x: "no" })]);
    expect(fieldKappa("x", a, a).kappa).toBeCloseTo(1, 6);
    const b = m([S("1", { x: "no" }), S("2", { x: "yes" }), S("3", { x: "yes" }), S("4", { x: "no" })]);
    const k = fieldKappa("x", a, b);
    expect(k.n).toBe(4);
    expect(k.observed).toBe(0.5);
    expect(k.kappa).toBeCloseTo(0, 6);
    expect(k.disagreements).toHaveLength(2);
  });

  test("only sessions both raters labeled are compared", () => {
    const a = m([S("1", { x: "yes" }), S("2", { x: "no" }), S("9", { x: "yes" })]);
    const b = m([S("1", { x: "yes" }), S("2", { x: "no" })]);
    expect(fieldKappa("x", a, b).n).toBe(2);
  });

  test("incident agreement is session-level per class", () => {
    const a = m([S("1", {}), S("2", {}), S("3", {}), S("4", {})]);
    const inc = (session: string, cls: string): Incident => ({ id: `${session}#1`, session, class: cls, fields: {} });
    const ia = [inc("1", "rederivation"), inc("2", "rederivation"), inc("3", "other")];
    const ib = [inc("1", "rederivation"), inc("2", "rederivation"), inc("4", "other")];
    const r = incidentAgreement(a, a, ia, ib);
    const red = r.byClass.find((c) => c.class === "rederivation")!;
    expect(red.observed).toBe(1);
    expect(red.kappa).toBeCloseTo(1, 6);
    const oth = r.byClass.find((c) => c.class === "other")!;
    expect(oth.observed).toBe(0.5);
    expect(r.anyIncident.n).toBe(4);
  });

  test("the class-level expected term counts agreement on absence, not only on presence", () => {
    // A finds the class in 2 of 10, B in 1 of 10, agreeing on 9. Po=0.9,
    // Pe = (0.2)(0.1) + (0.8)(0.9) = 0.74, kappa = 0.6154. Dropping the second term
    // gives Pe=0.02 and kappa=0.898 — every rare class turns near-perfect.
    const ids = Array.from({ length: 10 }, (_, i) => S(String(i), {}));
    const inc = (session: string): Incident => ({ id: `${session}#1`, session, class: "rare", fields: {} });
    const r = incidentAgreement(m(ids), m(ids), [inc("0"), inc("1")], [inc("0")]);
    const rare = r.byClass.find((c) => c.class === "rare")!;
    expect(rare.observed).toBeCloseTo(0.9, 9);
    expect(rare.kappa).toBeCloseTo(0.61538, 4);
    expect(rare.degenerate).toBe(false);
  });

  test("a class neither rater ever found is undefined, not perfect", () => {
    const ids = [S("1", {}), S("2", {})];
    const r = incidentAgreement(m(ids), m(ids), [], []);
    expect(r.anyIncident.degenerate).toBe(true);
    expect(Number.isNaN(r.anyIncident.kappa)).toBe(true);
  });
});
