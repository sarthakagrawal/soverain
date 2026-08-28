/**
 * W6 parity harness tests.
 *
 * Contract: plans/phase0-wall-contract.rn §2 `^parity` (two legs, boolean +
 * digest grain only), §6 acceptance; plans/dogfooding-closure_20260828.rn §2
 * Track H (H2). Module under test: `../src/parity.ts`.
 *
 * {<Leg 1's TS digest computation and leg 2's advisory pass run EVERYWHERE (no
 * kernel needed) and carry this suite's non-inert coverage on macOS; the harkd
 * digest comparison and the native OS-outcome comparison SKIP with the explicit
 * reason `requires-landlock` when `detectNativeTools()` is null. Identity is
 * asserted at the boolean-outcome + digest grain only — never "EACCES == reason
 * string", which the contract calls a category error. ^invariant ^honesty>}
 */
import { describe, expect, test } from "bun:test";

import { detectNativeTools } from "../src/battery-native.ts";
import { digestParityLeg1, outcomeParityLeg2 } from "../src/parity.ts";
import type { NativeTools } from "../src/battery-native.ts";

const tools = detectNativeTools();

function nativeTest(name: string, fn: (tools: NativeTools) => void): void {
  if (tools !== null) test(name, () => fn(tools));
  else test.skip(`${name} [requires-landlock]`, () => {});
}

// ─── leg 1 — DIGEST parity ───────────────────────────────────────────────────

describe("leg 1 — digest parity (TS half runs everywhere)", () => {
  test("TS computes a 64-hex policyDigest and planDigest for every representable template", () => {
    const report = digestParityLeg1(null);
    expect(report.tsComputed).toBe(true);
    expect(report.rows.length).toBeGreaterThan(0);
    for (const row of report.rows) {
      expect(row.tsPolicyDigest).toMatch(/^[0-9a-f]{64}$/);
      expect(row.tsPlanDigest).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  test("with no tools, the harkd comparison is honestly skipped (parity null, reason requires-landlock)", () => {
    const report = digestParityLeg1(null);
    expect(report.harkdCompared).toBe(false);
    expect(report.parity).toBeNull();
    expect(report.skip).toBe("requires-landlock");
    for (const row of report.rows) {
      expect(row.harkdPlanDigest).toBeNull();
      expect(row.planParity).toBeNull();
    }
  });

  test("the representable template set includes builder and read-src, and excludes the neutral/unrepresentable ones", () => {
    const names = digestParityLeg1(null).rows.map((row) => row.template).sort();
    expect(names).toContain("builder");
    expect(names).toContain("read-src");
    expect(names).not.toContain("neutral-composed");
    expect(names).not.toContain("ext-write");
  });

  nativeTest("harkd's independent planDigest equals the TS planDigest for every template", (t) => {
    const report = digestParityLeg1(t);
    expect(report.harkdCompared).toBe(true);
    expect(report.counterexample).toBeNull();
    expect(report.parity).toBe(true);
    for (const row of report.rows) {
      expect(row.harkdPlanDigest).toBe(row.tsPlanDigest);
      expect(row.planParity).toBe(true);
    }
  });
});

// ─── leg 2 — OUTCOME parity ──────────────────────────────────────────────────

describe("leg 2 — outcome parity (advisory pass runs everywhere)", () => {
  test("advisory decisions match the fixture's fail-closed table exactly", () => {
    const report = outcomeParityLeg2(null);
    expect(report.advisoryOk).toBe(true);
    expect(report.advisoryCounterexample).toBeNull();
    expect(report.rows.length).toBeGreaterThan(0);
  });

  test("with no tools, the native OS comparison is honestly skipped (parity null, 0 rows compared)", () => {
    const report = outcomeParityLeg2(null);
    expect(report.nativeCompared).toBe(false);
    expect(report.parity).toBeNull();
    expect(report.rowsCompared).toBe(0);
    expect(report.skip).toBe("requires-landlock");
    for (const row of report.rows) expect(row.nativeSucceeded).toBeNull();
  });

  nativeTest("every OS-comparable row's native outcome equals the advisory decision (boolean grain)", (t) => {
    const report = outcomeParityLeg2(t);
    expect(report.advisoryOk).toBe(true);
    expect(report.nativeCompared).toBe(true);
    expect(report.parityCounterexample).toBeNull();
    expect(report.parity).toBe(true);
    // The decision table names 10 rule-allow/rule-deny fs-op rows.
    expect(report.rowsCompared).toBeGreaterThanOrEqual(10);
    for (const row of report.rows) {
      if (row.nativeSucceeded === null) continue;
      expect(row.nativeSucceeded).toBe(row.advisoryAllowed);
      expect(row.parity).toBe(true);
    }
  });
});
