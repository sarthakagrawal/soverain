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
  test("inline END mention is not a marker", () => {
    const input = `The marker \`${END_MARKER}\` is documented here.`; const result = spliceRegion(input, "x");
    expect(result).toEqual({ ok: true, changed: true, text: `${input}\n\n${BEGIN_MARKER}\nx\n${END_MARKER}\n` });
  });
  test("inline BEGIN mention at line end is not a marker", () => {
    const input = `Text says ${BEGIN_MARKER}`; const result = spliceRegion(input, "x");
    expect(result).toEqual({ ok: true, changed: true, text: `${input}\n\n${BEGIN_MARKER}\nx\n${END_MARKER}\n` });
  });
  test("append preserves trailing user bytes", () => {
    const input = "handwritten\n\n\n"; const result = spliceRegion(input, "generated");
    expect(result.ok && result.text.slice(0, input.length)).toBe(input);
  });
  test("CRLF marker detection emits an LF region", () => {
    const result = spliceRegion(`${BEGIN_MARKER}\r\nold\r\n${END_MARKER}\r\n`, "new");
    expect(result.ok && result.text).toBe(`${BEGIN_MARKER}\nnew\n${END_MARKER}\r\n`);
  });
  test("unchanged region reports no write", () => {
    expect(spliceRegion(`${BEGIN_MARKER}\nsame\n${END_MARKER}\n`, "same")).toEqual({ ok: true, changed: false, text: `${BEGIN_MARKER}\nsame\n${END_MARKER}\n` });
  });
  test("prefix and suffix bytes are preserved", () => {
    fc.assert(fc.property(fc.string({ unit: fc.constantFrom("a", "β") }), fc.string({ unit: fc.constantFrom("z", "γ") }), (prefix, suffix) => {
      const before = prefix === "" ? "" : `${prefix}\n`; const after = suffix === "" ? "" : `\n${suffix}`;
      const input = `${before}${BEGIN_MARKER}\nold\n${END_MARKER}${after}`;
      const result = spliceRegion(input, "new");
      return result.ok && result.text.startsWith(before) && result.text.endsWith(after);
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
