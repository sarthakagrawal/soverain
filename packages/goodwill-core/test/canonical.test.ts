import { describe, expect, test } from "bun:test";
import { canonicalJson, evaluateGoodwill, goodwillDigest, validateGoodwillSnapshot } from "../src/index.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("Goodwill public records and canonical identities", () => {
  test("uses locale-independent canonical key order with a pinned digest", () => {
    const value = { "é": 1, z: 2, a: 3, "😀": 4 };
    expect(canonicalJson(value)).toBe('{"a":3,"z":2,"é":1,"😀":4}');
    expect(goodwillDigest(value)).toBe("f63d3965ad6e7a50c1728cd19e9187725fb702cb7ff7b9df20abfee1204e8dbd");
  });

  test("validates closed snapshots", () => {
    const root = join(import.meta.dir, "../../..");
    const evaluation = JSON.parse(readFileSync(join(root, "fleet/examples/goodwill/evaluation.json"), "utf8"));
    const snapshot = evaluateGoodwill(evaluation);
    expect(validateGoodwillSnapshot(snapshot)).toEqual(snapshot);
    expect(() => validateGoodwillSnapshot({ ...snapshot, authority: "granted" })).toThrow("is not allowed");
  });
});
