import { describe, expect, test } from "bun:test";
import { inlineDiagnosticLines } from "../src/inline-diagnostics-model.js";

function diagnostic(line: number, severity: number, message: string, code: string, source = "renown") {
  return {
    range: { start: { line, character: 0 }, end: { line, character: 1 } },
    severity,
    message,
    code,
    source,
  };
}

describe("native inline diagnostic aggregation", () => {
  test("one highest-severity Renown message is rendered per line", async () => {
    const lines = inlineDiagnosticLines([
      diagnostic(4, 1, "warning", "RN-W"),
      diagnostic(4, 0, "error", "RN-E"),
      diagnostic(2, 2, "information", "RN-I"),
      diagnostic(2, 0, "foreign", "TS1", "typescript"),
    ], 120);
    expect(lines).toEqual([
      { line: 2, severity: 2, text: "Info · RN-I information" },
      { line: 4, severity: 0, text: "Error · RN-E error (+1 more)" },
    ]);
  });

  test("messages are bounded to the configured 40–240 range", async () => {
    const shortLimit = inlineDiagnosticLines([diagnostic(0, 0, "x".repeat(100), "RN1")], 2)[0];
    expect(shortLimit?.text.length).toBe(40);
    expect(shortLimit?.text.endsWith("…")).toBe(true);
    const longLimit = inlineDiagnosticLines([diagnostic(0, 0, "x".repeat(300), "RN1")], 999)[0];
    expect(longLimit?.text.length).toBe(240);
  });
});
