import { describe, expect, test } from "bun:test";

import { fieldKappa, incidentAgreement } from "./kappa.ts";
import type { Incident, Session } from "./score.ts";

const S = (id: string, fields: Record<string, string>): Session => ({ id, date: "2026-09-03", fields });
const m = (rows: Session[]) => new Map(rows.map((s) => [s.id, s] as const));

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
});
