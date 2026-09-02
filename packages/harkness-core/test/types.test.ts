/**
 * Red-phase suite for packages/harkness-core/src/types.ts
 * Contract: specs/contracts/m3-interfaces.md §1.1 (UNGROUNDED_SCOPE_ERROR is
 * byte-contractual, KNOWN_OPERATIONS, CREATION_OPERATIONS, HarknessError with
 * stable HkCode, kernel type re-exports), §4 (HK codes). Normative:
 * specs/normative/harkness-grounding-1.0.md amendment 1 (the exact string —
 * the two backticks around ground() are literal characters).
 *
 * Single subtask: 8 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import * as M from "../src/types.ts";

const EXACT =
  "scope is an ungrounded policy template; call `ground()` with an authenticated workspace";

describe("the contractual error string (§1.1, harkness-grounding-1.0 amendment 1)", () => {
  test("UNGROUNDED_SCOPE_ERROR is exactly the amendment-1 literal", () => {
    expect(M.UNGROUNDED_SCOPE_ERROR).toBe(EXACT);
  });

  test("the backticks around ground() are literal characters in the string", () => {
    expect(M.UNGROUNDED_SCOPE_ERROR.includes("`ground()`")).toBe(true);
    expect(M.UNGROUNDED_SCOPE_ERROR.length).toBe(EXACT.length);
  });
});

describe("operation vocabularies (§1.1)", () => {
  test("KNOWN_OPERATIONS is exactly the pinned six-tuple, in order", () => {
    expect([...M.KNOWN_OPERATIONS]).toEqual([
      "fs.read",
      "fs.write",
      "fs.create",
      "fs.delete",
      "fs.list",
      "proc.exec",
    ]);
  });

  test("CREATION_OPERATIONS is exactly the write class", () => {
    expect([...M.CREATION_OPERATIONS]).toEqual(["fs.write", "fs.create", "fs.delete"]);
  });

  test("the creation class is a subset of the known operations", () => {
    for (const op of M.CREATION_OPERATIONS) {
      expect(M.KNOWN_OPERATIONS.includes(op)).toBe(true);
    }
  });
});

describe("HarknessError (§1.1, §4)", () => {
  test("HarknessError is an Error subclass", () => {
    expect(typeof M.HarknessError).toBe("function");
    expect(M.HarknessError.prototype instanceof Error).toBe(true);
  });
});

describe("module hygiene (§0)", () => {
  test("the module exports no authority-transition function — types carry no ground()", () => {
    expect((M as Record<string, unknown>)["ground"]).toBeUndefined();
    expect((M as Record<string, unknown>)["allows"]).toBeUndefined();
  });

  test("advisory is the only M3 enforcement value stamped anywhere: the string constant space is honest", () => {
    // EnforcementMode is a type; its advisory literal must be spelled "advisory"
    // wherever runtime code stamps it. The exported vocabulary carries no
    // "containment" claim (§2.4.4 banner honesty is pinned in the run package).
    const runtimeExports = Object.entries(M as Record<string, unknown>)
      .filter(([, value]) => typeof value === "string")
      .map(([, value]) => value as string);
    expect(runtimeExports.some((s) => s.toLowerCase().includes("containment") && !s.includes("not containment"))).toBe(
      false,
    );
  });
});
