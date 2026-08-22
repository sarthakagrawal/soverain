import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { upgradeRegistry } from "../src/core/registry-upgrade.ts";

const base = `${JSON.stringify({
  schema: "renown/registry@2",
  dimensions: { salience: { scale: "ordinal", encoding: "integer", integersOnly: true, domain: { lo: "0", hi: "100", loClosed: true, hiClosed: true }, pool: "none" } },
  tags: { salience: { dimension: "salience", modifierKinds: ["scalar"] } },
  entities: { existing: { kind: "test" } },
  propositions: { existing: { kind: "test" } },
  adapters: { other: { manifest: "other.rn" } },
  poolPolicies: { existing: { rule: "keep" } },
}, null, 2)}\n`;

describe("continuous assessment registry upgrade", () => {
  test("adds five dimensions and tags", () => {
    const value = JSON.parse(upgradeRegistry(base, []).text);
    expect(Object.keys(value.dimensions)).toEqual(["salience", "confidence", "probability", "enjoyment", "excitement"]);
    expect(value.dimensions.confidence).toEqual({ scale: "probability", encoding: "unit", integersOnly: false, domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true }, pool: "none" });
    expect(value.tags.excitement.modifierKinds).toEqual(["scalar"]);
  });
  test("adds adapters svrn3", () => expect(JSON.parse(upgradeRegistry(base, []).text).adapters.svrn3).toEqual({ manifest: "svrn/config.rn" }));
  test("never removes a top-level key", () => {
    fc.assert(fc.property(fc.dictionary(fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/), fc.jsonValue()), (extra) => {
      const original = { ...JSON.parse(base), extra };
      const next = JSON.parse(upgradeRegistry(`${JSON.stringify(original)}\n`, []).text);
      return JSON.stringify(next.extra) === JSON.stringify(extra)
        && Object.keys(original).every((key) => Object.hasOwn(next, key));
    }), { numRuns: 30 });
  });
  test("never removes dimension tag entity proposition adapter or pool policy", () => {
    const next = JSON.parse(upgradeRegistry(base, []).text);
    for (const [container, key] of [["dimensions", "salience"], ["tags", "salience"], ["entities", "existing"], ["propositions", "existing"], ["adapters", "other"], ["poolPolicies", "existing"]] as const) expect(next[container][key]).toBeDefined();
  });
  test("retypes ordinal salience when scan is clean", () => expect(JSON.parse(upgradeRegistry(base, []).text).dimensions.salience.scale).toBe("probability"));
  test("registry-retype-blocked names spans", () => {
    const result = upgradeRegistry(base, [{ name: "salience", value: "42", path: "rated.rn", startByte: 12, endByte: 25 }]);
    expect(result.diagnostics[0]).toMatchObject({ class: "registry-retype-blocked", path: "rated.rn", startByte: 12, endByte: 25 });
    expect(JSON.parse(result.text).dimensions.salience.scale).toBe("ordinal");
  });
  test("key order is preserved and additions are ordered", () => {
    const value = JSON.parse(upgradeRegistry(base, []).text);
    expect(Object.keys(value)).toEqual(Object.keys(JSON.parse(base)));
    expect(Object.keys(value.dimensions)).toEqual(["salience", "confidence", "probability", "enjoyment", "excitement"]);
  });
  test("format is two spaces and trailing newline", () => {
    const text = upgradeRegistry(base, []).text;
    expect(text.endsWith("\n")).toBe(true);
    expect(text).toContain('\n  "dimensions":');
  });
  test("second run reports changed false", () => {
    const first = upgradeRegistry(base, []);
    expect(first.changed).toBe(true);
    expect(upgradeRegistry(first.text, [])).toEqual({ text: first.text, changed: false, diagnostics: [] });
  });
  test("off leaves bytes untouched", () => expect(upgradeRegistry(base, [], { enabled: false })).toEqual({ text: base, changed: false, diagnostics: [] }));
  test("outside upper bound blocks a retype", () => expect(upgradeRegistry(base, [{ name: "salience", value: "1.01", path: "x.rn", startByte: 0, endByte: 16 }]).diagnostics[0]?.class).toBe("registry-retype-blocked"));
  test("inside unit interval permits a retype", () => expect(upgradeRegistry(base, [{ name: "salience", value: "0.6", path: "x.rn", startByte: 0, endByte: 15 }]).diagnostics).toEqual([]));
  test("five hundred rated sequences are scanned deterministically", () => {
    const scan = Array.from({ length: 500 }, (_, index) => ({ name: "salience", value: index === 499 ? "42" : "0.5", path: `rated-${index}.rn`, startByte: index, endByte: index + 1 }));
    const start = performance.now();
    const result = upgradeRegistry(base, scan);
    expect(result.diagnostics[0]?.path).toBe("rated-499.rn");
    expect(performance.now() - start).toBeLessThan(500);
  });
});
