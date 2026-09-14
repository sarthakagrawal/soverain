import { describe, expect, test } from "bun:test";
import { MODEL_VERDICT_MIN_RUNS } from "@soverain/harkness-protocol/verdict";
import {
  AdversarialFindingWire,
  FINDING_CATEGORIES,
  T0_CODE_CHECKS,
  T0_VERBS,
  disagrees,
  escalates,
  findingAdmissible,
  foldReadings,
  preClassify,
  runsRequired,
  type AdversarialFinding,
} from "../src/bar.js";

const finding = (evidence: readonly (readonly string[])[]): AdversarialFinding => ({
  id: "f1",
  category: "bounds",
  critique: "the loop reads one past the end",
  requirement: "index must stop at length minus one",
  evidence,
});

describe("tier zero calls verbs it does not reimplement", () => {
  test("every deterministic verb this product relies on is named", () => {
    for (const verb of ["dialectic units", "dialectic check", "dialectic citations", "renown check"]) {
      expect(T0_VERBS).toContain(verb);
    }
    expect(T0_CODE_CHECKS).toEqual(["tests", "typecheck", "lint"]);
  });
});

describe("a finding with no runnable demonstration is not a finding", () => {
  test("empty evidence is inadmissible", () => {
    expect(findingAdmissible(finding([]))).toBe(false);
  });

  test("an empty invocation is inadmissible, so a placeholder cannot pass", () => {
    expect(findingAdmissible(finding([[]]))).toBe(false);
    expect(findingAdmissible(finding([["bun", "test"], []]))).toBe(false);
  });

  test("one real invocation is admissible", () => {
    expect(findingAdmissible(finding([["bun", "test", "test/loop.test.ts"]]))).toBe(true);
  });

  test("the wire carries the five categories the prior harness used", () => {
    expect(FINDING_CATEGORIES).toEqual(["deduction", "overstatement", "bounds", "omission", "other"]);
    expect(AdversarialFindingWire(finding([["x"]]))).toBeTruthy();
  });
});

describe("the referee is asked only what exit codes leave open", () => {
  test("every check clean is a pass no model needs to confirm", () => {
    expect(preClassify([{ check: "tests", exitCode: 0, diagnostics: "" }])).toBe("pass");
  });

  test("a failure with diagnostics is a fail", () => {
    expect(preClassify([{ check: "tests", exitCode: 1, diagnostics: "2 failing" }])).toBe("fail");
  });

  test("a failure with NOTHING to read is ambiguous, because an exit code alone cannot explain it", () => {
    expect(preClassify([{ check: "tests", exitCode: 1, diagnostics: "   " }])).toBe("ambiguous");
  });

  test("no results at all is ambiguous, never a pass", () => {
    expect(preClassify([])).toBe("ambiguous");
  });

  test("one failure among passes still fails", () => {
    expect(
      preClassify([
        { check: "tests", exitCode: 0, diagnostics: "" },
        { check: "typecheck", exitCode: 2, diagnostics: "TS2345" },
      ]),
    ).toBe("fail");
  });
});

describe("escalation happens on failure, never on success and never because heat is high", () => {
  test("a pass never escalates", () => {
    expect(escalates("pass", false)).toBe(false);
    expect(escalates("pass", true)).toBe(false);
  });

  test("an ambiguous reading always escalates", () => {
    expect(escalates("ambiguous", true)).toBe(true);
  });

  test("a repaired failure stays cheap; an unrepaired one escalates", () => {
    expect(escalates("fail", true)).toBe(false);
    expect(escalates("fail", false)).toBe(true);
  });
});

describe("disagreement across readings abstains rather than voting", () => {
  test("unanimity carries", () => {
    expect(foldReadings(["pass", "pass", "pass"])).toBe("pass");
    expect(foldReadings(["fail", "fail", "fail"])).toBe("fail");
  });

  test("two against one abstains, because a majority over a judge known to flip has no content", () => {
    expect(foldReadings(["pass", "pass", "fail"])).toBe("abstain");
  });

  test("no readings abstains", () => {
    expect(foldReadings([])).toBe("abstain");
  });

  test("disagreement is detected at any position", () => {
    expect(disagrees(["pass", "fail"])).toBe(true);
    expect(disagrees(["pass", "pass", "abstain"])).toBe(true);
    expect(disagrees(["pass"])).toBe(false);
    expect(disagrees([])).toBe(false);
  });
});

describe("the replication floor", () => {
  test("a deterministic tier needs one reading and every other needs three", () => {
    expect(runsRequired("t0-deterministic")).toBe(1);
    for (const tier of ["t0.5-adversarial", "t1-referee", "t2-judgment"] as const) {
      expect(runsRequired(tier)).toBe(MODEL_VERDICT_MIN_RUNS);
    }
  });
});
