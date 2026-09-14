import { describe, expect, test } from "bun:test";
import { canonicalJson, comparableIdentity, methodIdentity, sha256Hex } from "../src/identity.js";
import type { MethodDefinition } from "../src/identity.js";

const definition: MethodDefinition = {
  channel: "decisionAxis",
  version: "decisionAxis/1",
  algorithm: "weighted Hamming over named axes, numerator over total weight",
  parameters: { axes: ["scope", "risk"], weights: { scope: 3, risk: 5 } },
};

describe("canonical JSON", () => {
  test("key order does not change the serialization", () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });

  test("array order does change it, because order is data", () => {
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });

  test("undefined members drop out, so an optional parameter left unset digests like an absent one", () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  test("what cannot be canonicalized is refused rather than silently stringified", () => {
    expect(() => canonicalJson(Number.NaN)).toThrow(RangeError);
    expect(() => canonicalJson(() => 1)).toThrow(TypeError);
  });
});

describe("a method identity is a real content digest", () => {
  test("the digest matches the protocol's shape", () => {
    expect(methodIdentity(definition).digest).toMatch(/^[0-9a-f]{64}$/);
  });

  test("it is sha256 over the canonical definition and nothing else", () => {
    expect(methodIdentity(definition).digest).toBe(sha256Hex(canonicalJson(definition)));
  });

  test("changing one weight changes the digest", () => {
    const moved: MethodDefinition = {
      ...definition,
      parameters: { axes: ["scope", "risk"], weights: { scope: 3, risk: 4 } },
    };
    expect(methodIdentity(moved).digest).not.toBe(methodIdentity(definition).digest);
  });

  test("dropping one axis changes the digest", () => {
    const fewer: MethodDefinition = {
      ...definition,
      parameters: { axes: ["scope"], weights: { scope: 3, risk: 5 } },
    };
    expect(methodIdentity(fewer).digest).not.toBe(methodIdentity(definition).digest);
  });

  test("renaming the formula changes the digest, so an algorithm swap is not invisible", () => {
    expect(methodIdentity({ ...definition, algorithm: "unweighted Hamming" }).digest).not.toBe(
      methodIdentity(definition).digest,
    );
  });

  test("the same definition digests the same twice, so the stamp is stable across runs", () => {
    expect(methodIdentity(definition).digest).toBe(methodIdentity({ ...definition }).digest);
  });
});

describe("comparability", () => {
  test("all three fields must agree", () => {
    const a = methodIdentity(definition);
    expect(comparableIdentity(a, a)).toBe(true);
    expect(comparableIdentity(a, { ...a, version: "decisionAxis/2" })).toBe(false);
    expect(comparableIdentity(a, { ...a, digest: "0".repeat(64) })).toBe(false);
    expect(comparableIdentity(a, { ...a, channel: "ragBag" })).toBe(false);
  });
});
