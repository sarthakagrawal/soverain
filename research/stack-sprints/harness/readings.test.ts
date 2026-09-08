import { describe, expect, test } from "bun:test";

import type { Reading } from "./evidence.ts";
import { barStatus, fmtDelta, latestDelta } from "./readings.ts";

const r = (value: number, direction: "lower" | "higher", digest = "d1"): Reading => ({
  sprint: "probe",
  at: "2026-09-08T00:00:00Z",
  metric: "m",
  value,
  unit: "u",
  direction,
  inputsDigest: digest,
  evidence: ["measured"],
  fields: {},
  file: "f",
  line: 1,
});

describe("deltas", () => {
  test("a single reading has no delta and no direction", () => {
    const d = latestDelta([r(5, "lower")])!;
    expect(d.delta).toBeNull();
    expect(d.improved).toBeNull();
    expect(fmtDelta(d)).toBe("first reading");
    expect(latestDelta([])).toBeNull();
  });

  test("direction decides what counts as improvement", () => {
    expect(latestDelta([r(5, "lower"), r(3, "lower")])!.improved).toBe(true);
    expect(latestDelta([r(5, "lower"), r(7, "lower")])!.improved).toBe(false);
    expect(latestDelta([r(5, "higher"), r(7, "higher")])!.improved).toBe(true);
    expect(latestDelta([r(5, "higher"), r(3, "higher")])!.improved).toBe(false);
    expect(latestDelta([r(5, "higher"), r(5, "higher")])!.improved).toBeNull();
  });

  test("the latest two readings are compared, not the first two, and same inputs are named", () => {
    const d = latestDelta([r(1, "lower", "a"), r(9, "lower", "b"), r(4, "lower", "b")])!;
    expect(d.delta).toBe(-5);
    expect(d.sameInputs).toBe(true);
    expect(fmtDelta(d)).toBe("-5 (improved, same inputs)");
    expect(fmtDelta(latestDelta([r(1, "lower", "a"), r(1.5, "lower", "b")])!)).toBe("+0.500 (worsened)");
  });
});

describe("bars", () => {
  test("lower-is-better crosses above the bar, inclusive of the bar itself as clear", () => {
    expect(barStatus(0, 0, "lower")).toBe("clear");
    expect(barStatus(1, 0, "lower")).toBe("crossed");
    expect(barStatus(0.9, 0.9, "higher")).toBe("clear");
    expect(barStatus(0.89, 0.9, "higher")).toBe("crossed");
    expect(barStatus(5, null, "lower")).toBe("no-bar");
    expect(barStatus(NaN, 0, "lower")).toBe("no-bar");
  });
});
