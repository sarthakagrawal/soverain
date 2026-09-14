import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  EncryptedRecordStore,
  InjectedKeyProvider,
  canonicalJson,
  openBytes,
  recoverKeys,
  sealBytes,
  wrapKeysForRecovery,
  type EncryptedEnvelope,
} from "../src/private-store.ts";

const roots: string[] = [];

function temporary(label: string): string {
  const root = mkdtempSync(join(tmpdir(), label));
  roots.push(root);
  return root;
}

function provider(fill = 7): InjectedKeyProvider {
  return new InjectedKeyProvider({ id: "test-key", bytes: Buffer.alloc(32, fill) });
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("authenticated private envelopes", () => {
  test("round-trips bytes without exposing plaintext", () => {
    const keys = provider();
    const sentinel = "HEALTH-SENTINEL-7ea4962d";
    const aad = Buffer.from("record:opaque-1");
    const envelope = sealBytes(keys, Buffer.from(sentinel), aad);
    expect(JSON.stringify(envelope)).not.toContain(sentinel);
    expect(openBytes(keys, envelope, aad).toString()).toBe(sentinel);
  });

  test("detects ciphertext, tag, and context tampering", () => {
    const keys = provider();
    const aad = Buffer.from("record:opaque-1");
    const envelope = sealBytes(keys, Buffer.from("private"), aad);
    const bytes = Buffer.from(envelope.ciphertext, "base64");
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    const tampered: EncryptedEnvelope = { ...envelope, ciphertext: bytes.toString("base64") };
    expect(() => openBytes(keys, tampered, aad)).toThrow();
    expect(() => openBytes(keys, envelope, Buffer.from("record:opaque-2"))).toThrow("context");
  });

  test("canonical JSON is independent of object insertion order", () => {
    expect(canonicalJson({ z: 1, a: { y: 2, x: 3 } })).toBe('{"a":{"x":3,"y":2},"z":1}');
  });
});

describe("associated-data binding", () => {
  test("refuses a ciphertext moved to another record id or kind", () => {
    const root = temporary("private-store-aad-");
    const keys = provider();
    const store = new EncryptedRecordStore(root, keys);
    store.putJson("record-a", { secret: "for-a-only" });
    const stolenBytes = readFileSync(join(root, "records", "record-a.private"), "utf8");
    writeFileSync(join(root, "records", "record-b.private"), stolenBytes);
    expect(() => store.getJson("record-b")).toThrow("context");
    store.putBlob("blob-a", Buffer.from("for-a-only"));
    const stolenBlob = readFileSync(join(root, "blobs", "blob-a.private"), "utf8");
    mkdirSync(join(root, "blobs"), { recursive: true });
    writeFileSync(join(root, "records", "record-c.private"), stolenBlob);
    expect(() => store.getJson("record-c")).toThrow("context");
  });
});

describe("key lifecycle", () => {
  test("rotation re-encrypts records while retaining decryptability", () => {
    const root = temporary("private-store-");
    const keys = provider();
    const store = new EncryptedRecordStore(root, keys);
    store.putJson("record-1", { secret: "one" });
    const before = readFileSync(join(root, "records", "record-1.private"), "utf8");
    const rotated = store.rotate();
    const after = readFileSync(join(root, "records", "record-1.private"), "utf8");
    expect(rotated.id).not.toBe("test-key");
    expect(after).not.toBe(before);
    expect(store.getJson("record-1")).toEqual({ secret: "one" });
  });

  test("a recovery envelope restores every retained key", () => {
    const keys = provider();
    keys.rotate();
    const recovery = wrapKeysForRecovery(keys, "correct horse battery staple");
    expect(() => recoverKeys(recovery, "incorrect passphrase")).toThrow();
    const restored = recoverKeys(recovery, "correct horse battery staple");
    expect(restored.active().id).toBe(keys.active().id);
    expect(restored.all().map((key) => key.id).sort()).toEqual(keys.all().map((key) => key.id).sort());
  });
});

describe("encrypted records and blobs", () => {
  test("backs up encrypted bytes and purges only on an explicit call", () => {
    const root = temporary("private-store-");
    const backup = join(temporary("private-store-backup-parent-"), "backup");
    const store = new EncryptedRecordStore(root, provider());
    store.putJson("record-1", { private: "value" });
    store.putBlob("blob-1", Buffer.from("binary private value"));
    expect(store.getJson("record-1")).toEqual({ private: "value" });
    expect(store.getBlob("blob-1")?.toString()).toBe("binary private value");
    expect(readFileSync(join(root, "records", "record-1.private"), "utf8")).not.toContain("value");
    store.backupEncrypted(backup, "correct horse battery staple");
    expect(existsSync(join(backup, "recovery.private"))).toBe(true);
    store.purge();
    expect(existsSync(root)).toBe(false);
  });

  test("recovers an atomic lock only after its recorded process is absent", () => {
    const root = temporary("private-store-lock-");
    const locks = join(root, "locks");
    mkdirSync(locks, { recursive: true });
    const path = join(locks, "record-1.lock");
    writeFileSync(path, canonicalJson({
      schema: "soverain/private-lock@1",
      pid: 2_147_483_647,
      ownerToken: "a".repeat(32),
      createdAt: "2026-09-02T14:00:00.000Z",
    }));
    const store = new EncryptedRecordStore(root, provider());
    expect(store.withExclusiveLock("record-1", () => "recovered")).toBe("recovered");
    expect(existsSync(path)).toBe(false);
  });

  test("does not steal a live or malformed lock owner record", () => {
    const root = temporary("private-store-lock-");
    const locks = join(root, "locks");
    mkdirSync(locks, { recursive: true });
    const path = join(locks, "record-1.lock");
    writeFileSync(path, canonicalJson({
      schema: "soverain/private-lock@1",
      pid: process.pid,
      ownerToken: "b".repeat(32),
      createdAt: "2026-09-02T14:00:00.000Z",
    }));
    const store = new EncryptedRecordStore(root, provider());
    expect(() => store.withExclusiveLock("record-1", () => null)).toThrow("locked by another operation");
    writeFileSync(path, "{}\n");
    expect(() => store.withExclusiveLock("record-1", () => null)).toThrow("invalid lock owner");
  });
});
