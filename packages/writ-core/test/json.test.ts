import { describe, expect, test } from "bun:test";
import type { ContentId } from "@soverain/version-core";
import { canonicalJson } from "../src/json.ts";
import { appendRecord } from "../src/record.ts";
import { MemoryShelf } from "../src/shelf.ts";
import { defineDesk } from "../src/workspace.ts";

describe("canonical JSON", () => {
  test("normalizes object order recursively", () => {
    expect(canonicalJson({ z: [{ b: 2, a: 1 }], a: true })).toBe('{"a":true,"z":[{"a":1,"b":2}]}');
    const shelf = new MemoryShelf();
    const left = defineDesk(shelf, "ordered", { z: 2, nested: { b: 2, a: 1 } });
    const right = defineDesk(shelf, "ordered", { nested: { a: 1, b: 2 }, z: 2 });
    expect(right.ruleId).toBe(left.ruleId);
    const first = appendRecord(shelf, { z: 2, a: 1 });
    const second = appendRecord(shelf, { a: 1, z: 2 });
    expect(shelf.getVersion(first.versionId)?.[1] as ContentId).toBe(shelf.getVersion(second.versionId)?.[1] as ContentId);
  });

  test("rejects values outside closed JSON", () => {
    expect(() => canonicalJson(Number.NaN)).toThrow("finite");
    expect(() => canonicalJson(undefined)).toThrow("undefined");
    const cycle: Record<string, unknown> = {};
    cycle["cycle"] = cycle;
    expect(() => canonicalJson(cycle)).toThrow("cycle");
  });
});
