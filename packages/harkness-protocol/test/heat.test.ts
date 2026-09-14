import { describe, expect, test } from "bun:test";
import { type } from "arktype";
import {
  HEAT_NAMES,
  HEAT_SHIPPING_CEILING,
  HEAT_VERSIONS,
  MAX_VERSIONS,
  MIN_VERSIONS,
  heatByName,
  heatByVersions,
  isHeatName,
  parseHeat,
  HeatWire,
} from "../src/heat.js";

describe("the visible ladder", () => {
  test("is coldest first and strictly increasing in versions", () => {
    const counts = HEAT_NAMES.map((n) => HEAT_VERSIONS[n]);
    expect(counts).toEqual([1, 2, 3, 5, 8]);
    for (let i = 1; i < counts.length; i += 1) {
      expect(counts[i]!).toBeGreaterThan(counts[i - 1]!);
    }
  });

  test("cold is exactly one version, because cold means no dialectic at all", () => {
    expect(heatByName("cold").versions).toBe(1);
  });

  test("spans the declared bounds end to end", () => {
    expect(HEAT_VERSIONS[HEAT_NAMES[0]]).toBe(MIN_VERSIONS);
    expect(HEAT_VERSIONS[HEAT_NAMES[HEAT_NAMES.length - 1]!]).toBe(MAX_VERSIONS);
  });

  test("names the rung whose machinery is native today", () => {
    expect(isHeatName(HEAT_SHIPPING_CEILING)).toBe(true);
    expect(HEAT_VERSIONS[HEAT_SHIPPING_CEILING]).toBe(3);
  });
});

describe("heatByName", () => {
  test("is total over every rung and never explicit", () => {
    for (const name of HEAT_NAMES) {
      const heat = heatByName(name);
      expect(heat.name).toBe(name);
      expect(heat.versions).toBe(HEAT_VERSIONS[name]);
      expect(heat.explicit).toBe(false);
    }
  });
});

describe("heatByVersions labels at or below, never above", () => {
  test("an off-rung count takes the lower rung's name", () => {
    const four = heatByVersions(4);
    expect(four.ok).toBe(true);
    if (!four.ok) throw new Error("unreachable");
    expect(four.heat.name).toBe("warm");
    expect(four.heat.versions).toBe(4);
    expect(four.heat.explicit).toBe(true);
  });

  test("seven is hot and not searing", () => {
    const seven = heatByVersions(7);
    if (!seven.ok) throw new Error("unreachable");
    expect(seven.heat.name).toBe("hot");
  });

  test("every on-rung count recovers its own rung", () => {
    for (const name of HEAT_NAMES) {
      const outcome = heatByVersions(HEAT_VERSIONS[name]);
      if (!outcome.ok) throw new Error("unreachable");
      expect(outcome.heat.name).toBe(name);
    }
  });

  test("refuses a non-integer with HP003", () => {
    const outcome = heatByVersions(2.5);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) throw new Error("unreachable");
    expect(outcome.issue.code).toBe("HP003");
  });

  test("refuses zero and nine with HP002", () => {
    for (const bad of [0, -1, 9, 100]) {
      const outcome = heatByVersions(bad);
      expect(outcome.ok).toBe(false);
      if (outcome.ok) throw new Error("unreachable");
      expect(outcome.issue.code).toBe("HP002");
    }
  });
});

describe("parseHeat is the one command-line seam", () => {
  test("accepts a rung name, case-insensitively and with surrounding space", () => {
    const outcome = parseHeat("  WARM ");
    if (!outcome.ok) throw new Error("unreachable");
    expect(outcome.heat.name).toBe("warm");
    expect(outcome.heat.explicit).toBe(false);
  });

  test("accepts a bare integer as the expert override", () => {
    const outcome = parseHeat("5");
    if (!outcome.ok) throw new Error("unreachable");
    expect(outcome.heat.versions).toBe(5);
    expect(outcome.heat.explicit).toBe(true);
  });

  test("refuses an unknown word with HP001 and lists what it wanted", () => {
    const outcome = parseHeat("tepid");
    expect(outcome.ok).toBe(false);
    if (outcome.ok) throw new Error("unreachable");
    expect(outcome.issue.code).toBe("HP001");
    expect(outcome.issue.message).toContain("searing");
  });

  test("refuses an out-of-range integer rather than clamping it", () => {
    const outcome = parseHeat("40");
    expect(outcome.ok).toBe(false);
    if (outcome.ok) throw new Error("unreachable");
    expect(outcome.issue.code).toBe("HP002");
  });
});

describe("the wire shape", () => {
  test("accepts every rung", () => {
    for (const name of HEAT_NAMES) {
      expect(HeatWire(heatByName(name))).toEqual(heatByName(name));
    }
  });

  test("rejects a count outside the bounds", () => {
    const out = HeatWire({ name: "hot", versions: 9, explicit: true });
    expect(out instanceof type.errors).toBe(true);
  });
});
