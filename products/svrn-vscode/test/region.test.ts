import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { BEGIN_MARKER, END_MARKER, spliceRegion } from "../src/core/region.ts";

describe("generated region law", () => {
  test("append when absent uses exactly one blank line", () => {
    expect(spliceRegion("handwritten", "generated")).toEqual({ ok: true, changed: true, text: `handwritten\n\n${BEGIN_MARKER}\ngenerated\n${END_MARKER}\n` });
  });
  test("present region is replaced", () => {
    const result = spliceRegion(`before\n${BEGIN_MARKER}\nold\n${END_MARKER}\nafter`, "new");
    expect(result.ok && result.text).toBe(`before\n${BEGIN_MARKER}\nnew\n${END_MARKER}\nafter`);
  });
  for (const [name, input] of [
    ["lone BEGIN", `${BEGIN_MARKER}\n`],
    ["lone END", `${END_MARKER}\n`],
    ["END before BEGIN", `${END_MARKER}\n${BEGIN_MARKER}\n`],
    ["duplicate markers", `${BEGIN_MARKER}\n${BEGIN_MARKER}\n${END_MARKER}\n`],
  ] as const) {
    test(`${name} refuses malformed-region`, () => {
      const result = spliceRegion(input, "x");
      expect(!result.ok && result.diagnostic.class).toBe("malformed-region");
    });
  }
  test("inline marker mention is not a marker", () => {
    const result = spliceRegion(`Text says ${BEGIN_MARKER} inline.`, "x");
    expect(result.ok && result.text).toContain("Text says");
  });
  test("CRLF marker detection emits an LF region", () => {
    const result = spliceRegion(`${BEGIN_MARKER}\r\nold\r\n${END_MARKER}\r\n`, "new");
    expect(result.ok && result.text).toBe(`${BEGIN_MARKER}\nnew\n${END_MARKER}\r\n`);
  });
  test("unchanged region reports no write", () => {
    expect(spliceRegion(`${BEGIN_MARKER}\nsame\n${END_MARKER}\n`, "same")).toEqual({ ok: true, changed: false, text: `${BEGIN_MARKER}\nsame\n${END_MARKER}\n` });
  });
  test("prefix and suffix bytes are preserved", () => {
    fc.assert(fc.property(fc.string({ unit: fc.constantFrom("a", "β", "\n") }), fc.string({ unit: fc.constantFrom("z", "γ", "\n") }), (prefix, suffix) => {
      const input = `${prefix}${BEGIN_MARKER}\nold\n${END_MARKER}${suffix}`;
      const result = spliceRegion(input, "new");
      return result.ok && result.text.startsWith(prefix) && result.text.endsWith(suffix);
    }), { numRuns: 40 });
  });
  test("region replacement is idempotent", () => {
    fc.assert(fc.property(fc.string(), (content) => {
      const first = spliceRegion("outside", content);
      return first.ok && (() => { const second = spliceRegion(first.text, content); return second.ok && !second.changed && second.text === first.text; })();
    }), { numRuns: 40 });
  });
  test("splice composed with itself is stable", () => {
    const first = spliceRegion("preamble\n", "body");
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(spliceRegion(first.text, "body")).toEqual({ ok: true, changed: false, text: first.text });
  });
});
