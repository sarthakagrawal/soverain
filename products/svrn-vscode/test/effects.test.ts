import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG, parseConfig } from "../src/core/config.ts";
import { effectsFromText } from "../src/core/effects.ts";

describe("action rag effects", () => {
  test("effects record is parsed", () => expect(effectsFromText(DEFAULT_CONFIG).rags.has("to")).toBe(true));
  test("core action set exists in default config", () => {
    const rags = effectsFromText(DEFAULT_CONFIG).rags;
    for (const rag of ["to", "no-propagate", "instruction", "agent-definition", "design-question"]) expect(rags.has(rag)).toBe(true);
  });
  test("missing effects is a named diagnostic", () => expect(effectsFromText("{<record: svrn-config\nschema: svrn/config@1\n^svrn-config>}").diagnostics[0]?.class).toBe("missing-effects"));
  test("rule rag absent from effects is refused", () => {
    const text = DEFAULT_CONFIG.replace("when: product-philosophy | design-philosophy | philosophy | principle", "when: MALFORMED-ACTION");
    expect(parseConfig(text, "/home").diagnostics.map((diagnostic) => diagnostic.class)).toContain("rule-rag-not-action");
  });
  test("leading caret in effects list is canonicalized", () => {
    const text = DEFAULT_CONFIG.replace("rags: to |", "rags: ^to |");
    expect(effectsFromText(text).rags.has("to")).toBe(true);
  });
  test("an ordinary sequence is not an effects declaration", () => expect(effectsFromText("{<rags: to ^note>}").rags).toEqual(new Set()));
});
