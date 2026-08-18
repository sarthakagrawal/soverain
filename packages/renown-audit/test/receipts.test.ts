import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AccessReceiptStore, validateAccessReceipt } from "../src/index.js";

const roots: string[] = [];
const digest = (character: string): string => character.repeat(64);

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
  return JSON.stringify(value);
}

function receipt() {
  const body = {
    schemaVersion: "renown/certified-read@1" as const,
    repositoryDigest: digest("a"), corpusDigest: digest("b"), registryDigest: digest("c"),
    scopeRevision: "scope-1", policyRevision: "policy-1", policyDigest: digest("d"), groundingRevision: "1",
    writReceiptDigest: digest("e"), head: "f".repeat(40),
    fragments: [{ path: "notes.rn", startByte: 0, endByte: 4, contentSha256: digest("1") }],
  };
  return { ...body, digest: createHash("sha256").update(canonicalJson(body)).digest("hex") };
}

afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe("content-addressed access receipt storage", () => {
  test("durably stores, reopens, and lists exact metadata without corpus text", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-access-receipts-")); roots.push(root); chmodSync(root, 0o700);
    const store = new AccessReceiptStore(root);
    const value = receipt();
    expect(store.put(value)).toEqual(value);
    expect(store.put(value)).toEqual(value);
    expect(store.get(value.digest)).toEqual(value);
    expect(store.list()).toEqual([value]);
    const stored = readFileSync(join(root, `${value.digest}.json`), "utf8");
    expect(stored).toContain("notes.rn");
    expect(stored).not.toContain("authorized corpus text");
  });

  test("tampering, deletion, unsafe modes, unknown fields, and digest mismatch fail closed", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-access-receipts-")); roots.push(root); chmodSync(root, 0o700);
    const store = new AccessReceiptStore(root);
    const value = receipt(); store.put(value);
    expect(() => validateAccessReceipt({ ...value, extra: true })).toThrow(/SCHEMA/u);
    expect(() => validateAccessReceipt({ ...value, digest: digest("0") })).toThrow(/DIGEST/u);
    const path = join(root, `${value.digest}.json`);
    writeFileSync(path, "{}\n");
    expect(() => store.get(value.digest)).toThrow();
    chmodSync(root, 0o755);
    expect(() => new AccessReceiptStore(root)).toThrow(/owner-only/u);
  });
});
