import { describe, expect, test } from "bun:test";
import { sourcesFromText } from "../src/core/sources.ts";

describe("Renown source parsing", () => {
  test("top-level sequences retain exact bytes and written rags", () => {
    const text = "# Notes\n\n{<Keep this. ^product-philosophy ^confidence[0.6]>}\n";
    const result = sourcesFromText(text, "notes.rn");
    expect(result.diagnostics).toEqual([]);
    expect(result.sources[0]?.bytes).toBe("{<Keep this. ^product-philosophy ^confidence[0.6]>}");
    expect(result.sources[0]?.written.map((rag) => [rag.name, rag.modifier])).toEqual([["product-philosophy", null], ["confidence", "0.6"]]);
  });
  test("nested sequences remain separate candidates", () => {
    expect(sourcesFromText("{<Outer {<inner ^principle>} ^philosophy>}", "nested.rn").sources).toHaveLength(2);
  });
  test("malformed input becomes a diagnostic", () => {
    expect(sourcesFromText("{<never closed", "bad.rn").diagnostics.length).toBeGreaterThan(0);
  });
});
