import { describe, expect, test } from "bun:test";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { appendReading, assertTag, bucket, evidenceLines, parseSpineArgs, readReadings, readingText, sha256, summaryText, type SpineReport } from "./evidence.ts";

const base: SpineReport = {
  sprint: "probe",
  metric: "things",
  value: 3.14159,
  unit: "count",
  direction: "lower",
  fields: { "b-field": 2, "a-field": "x" },
  summary: { zeta: 1.23456, alpha: "hi" },
  evidence: ["measured", "bar-crossed"],
  inputsDigest: sha256(["a"]),
};

describe("evidence tags", () => {
  test("a tag that is not a compound noun throws instead of being silently ignored by the gate", () => {
    expect(() => assertTag("Measured")).toThrow();
    expect(() => assertTag("k1")).toThrow(); // a digit glued to letters is what sprint-core would drop
    expect(() => assertTag("bar crossed")).toThrow();
    expect(() => assertTag("miss-path-over-5s")).toThrow(); // a digit run must be its own segment
    expect(assertTag("miss-path-over-5-seconds")).toBe("miss-path-over-5-seconds");
  });

  test("evidence lines are sorted and unique, one marker per line", () => {
    expect(evidenceLines(["measured", "alpha", "measured"])).toBe("SPRINT-EVIDENCE: alpha\nSPRINT-EVIDENCE: measured\n");
  });
});

describe("the canonical summary", () => {
  test("is byte-identical whatever the insertion order and carries no time or digest", () => {
    const reordered: SpineReport = { ...base, summary: { alpha: "hi", zeta: 1.23456 }, evidence: ["bar-crossed", "measured"] };
    expect(summaryText(base)).toBe(summaryText(reordered));
    expect(summaryText(base)).not.toContain("inputs-digest");
    expect(summaryText(base)).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
    expect(summaryText(base)).toContain("value: 3.142");
    expect(summaryText(base)).toContain("zeta: 1.235");
    expect(summaryText(base)).toContain("evidence: bar-crossed measured");
  });

  test("precision is the spine's to declare", () => {
    expect(summaryText({ ...base, precision: 1 })).toContain("value: 3.1");
  });

  test("a summary value stands in for a metric that would re-key every run, and the reading keeps the number", () => {
    const r: SpineReport = { ...base, value: 17163.2, summaryValue: "over-5-seconds" };
    expect(summaryText(r)).toContain("value: over-5-seconds");
    expect(summaryText(r)).not.toContain("17163");
    expect(readingText(r, "2026-09-08T18:00:00Z")).toContain("value: 17163.2");
    expect(summaryText({ ...r, value: 17170.9 })).toBe(summaryText(r));
  });

  test("a reserved or non-kebab summary key throws", () => {
    expect(() => summaryText({ ...base, summary: { at: "x" } })).toThrow(/reserved/);
    expect(() => summaryText({ ...base, summary: { CamelCase: 1 } })).toThrow(/kebab/);
  });
});

describe("the ledger", () => {
  test("appends readings in order, with exact values, and reads them back", () => {
    const dir = mkdtempSync(join(tmpdir(), "ss-ev-"));
    const path = join(dir, "nested", "probe.rn");
    appendReading(path, base, "2026-09-08T18:00:00Z");
    appendReading(path, { ...base, value: 2, inputsDigest: sha256(["b"]) }, "2026-09-08T19:00:00Z");
    const text = readFileSync(path, "utf8");
    expect(text.startsWith("#!renown/1.1\n")).toBe(true);
    expect(text).toContain("value: 3.14159"); // exact, not rounded
    const back = readReadings(path);
    expect(back.map((r) => r.value)).toEqual([3.14159, 2]);
    expect(back[0]!.at).toBe("2026-09-08T18:00:00Z");
    expect(back[1]!.inputsDigest).toBe(sha256(["b"]));
    expect(back[0]!.fields["a-field"]).toBe("x");
    expect(back[0]!.evidence).toEqual(["bar-crossed", "measured"]);
  });

  test("a missing ledger reads as no readings, and a NaN value is written as n/a", () => {
    expect(readReadings(join(tmpdir(), "does-not-exist.rn"))).toEqual([]);
    expect(readingText({ ...base, value: NaN }, "2026-09-08T18:00:00Z")).toContain("value: n/a");
  });
});

describe("buckets and args", () => {
  test("a value on an edge falls into the upper bucket", () => {
    const labels = ["under-1s", "under-5s", "over-5s"];
    expect(bucket(0.5, [1, 5], labels)).toBe("under-1s");
    expect(bucket(1, [1, 5], labels)).toBe("under-5s");
    expect(bucket(5, [1, 5], labels)).toBe("over-5s");
    expect(() => bucket(1, [1], ["only-one"])).toThrow();
  });

  test("args resolve the ledger under the root unless absolute, and --no-ledger disables it", () => {
    const a = parseSpineArgs(["--root", "/tmp/r", "--ledger", "x/y.rn", "--now", "2026-09-08T00:00:00Z", "--stale-days", "3"], "default.rn");
    expect(a.ledger).toBe("/tmp/r/x/y.rn");
    expect(a.now).toBe("2026-09-08T00:00:00Z");
    expect(a.rest["stale-days"]).toBe("3");
    expect(parseSpineArgs(["--root", "/tmp/r"], "d/e.rn").ledger).toBe("/tmp/r/d/e.rn");
    expect(parseSpineArgs(["--root", "/tmp/r", "--ledger", "/abs.rn"], "d.rn").ledger).toBe("/abs.rn");
    expect(parseSpineArgs(["--no-ledger"], "d.rn").ledger).toBeNull();
    expect(existsSync("/tmp/r/x/y.rn")).toBe(false);
  });
});
