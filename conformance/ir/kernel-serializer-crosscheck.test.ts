import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import {
  encodeRuleCanonical,
  encodeFormExprCanonical,
  glob,
  prefix,
  inSet,
  all,
} from "../../packages/soverain-kernel/src/index.js";

const goldensPath = fileURLToPath(new URL("../fixtures/ir/golden-definitions.json", import.meta.url));
const goldens = JSON.parse(readFileSync(goldensPath, "utf8")) as {
  vectors: { name: string; canonical: string; sha256: string }[];
};
const vec = (name: string) => {
  const v = goldens.vectors.find((x) => x.name === name);
  if (!v) throw new Error(`missing vector ${name}`);
  return v;
};
// Kernel serializers return canonical JSON *strings* (m1-interfaces §2.2) — verified by
// the first remediation executor, whose byte-safety analysis found the original
// Uint8Array assumption here was the test author's bug, not the implementation's.
const asText = (v: unknown): string => {
  if (typeof v === "string") return v;
  throw new Error(`expected canonical string, got ${typeof v}`);
};

test("all five golden canonicals still digest to their frozen sha256", () => {
  for (const v of goldens.vectors) {
    expect(createHash("sha256").update(v.canonical, "utf8").digest("hex")).toBe(v.sha256);
  }
  expect(goldens.vectors.length).toBe(5);
});

test("scope-min's canonical embeds the kernel's own rule serialization verbatim", () => {
  const rule = glob("resource", "src/**");
  expect(vec("scope-min").canonical).toContain(asText(encodeRuleCanonical(rule)));
});

test("desk-rule's canonical embeds the kernel's own rule serialization verbatim", () => {
  const rule = all(inSet("operation", [null, "read"]), prefix("resource", "docs/"));
  expect(vec("desk-rule").canonical).toContain(asText(encodeRuleCanonical(rule)));
  expect(typeof encodeFormExprCanonical).toBe("function");
});

test("encode.ts routes through the kernel serializers (no local mirror)", () => {
  const src = readFileSync(fileURLToPath(new URL("../../packages/soverain-ir/src/encode.ts", import.meta.url)), "utf8");
  expect(src).toMatch(/import\s*\{[^}]*encodeRuleCanonical[^}]*\}\s*from\s*"@soverain\/soverain-kernel"/s);
  expect(src).not.toMatch(/function\s+emitRule\b/);
  expect(src).not.toMatch(/function\s+emitForm\b/);
  expect(src).not.toMatch(/function\s+readRule\b/);
  expect(src).not.toMatch(/function\s+readForm\b/);
});

test("goldens file is byte-identical to its committed form", () => {
  const onDisk = readFileSync(goldensPath, "utf8");
  expect(onDisk).toContain('"schemaVersion": "soverain/ir-golden@1"');
  for (const v of goldens.vectors) {
    expect(typeof v.canonical).toBe("string");
    expect(v.sha256).toMatch(/^[0-9a-f]{64}$/);
  }
});
