import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contentIdOf, desk, ruleIdOf, writing } from "@soverain/version-core";
import { FileShelf } from "../src/shelf.ts";

describe("FileShelf", () => {
  test("stores bytes and versions, advances by CAS, and rebuilds its derived index", () => {
    const root = mkdtempSync(join(tmpdir(), "writ-shelf-"));
    const shelf = new FileShelf({ root });
    const bytes = new TextEncoder().encode("first");
    const first = writing(null, bytes);
    expect(shelf.putBytes(bytes)).toBe(first.contentId);
    expect(shelf.putVersion(first.version)).toBe(first.id);

    const ruleBytes = new TextEncoder().encode("{\"pattern\":\"**\"}");
    const rule = ruleIdOf(ruleBytes);
    expect(shelf.putBytes(ruleBytes)).toBe(rule as unknown as ReturnType<typeof contentIdOf>);
    const snapshot = desk(null, rule, [first.id]);
    shelf.putVersion(snapshot.version);
    expect(shelf.advance(rule, null, snapshot.id)).toBe(true);
    expect(shelf.advance(rule, null, snapshot.id)).toBe(false);
    expect(shelf.head(rule)).toBe(snapshot.id);
    expect(shelf.was(snapshot.id)).toEqual([snapshot.id]);
    shelf.rebuildIndex();
    expect(readFileSync(join(root, "index.sqlite")).byteLength).toBeGreaterThan(0);
  });

  test("rejects dangling members and a desk that does not continue the CAS antecedent", () => {
    const root = mkdtempSync(join(tmpdir(), "writ-shelf-"));
    const shelf = new FileShelf({ root });
    const bytes = new TextEncoder().encode("first");
    const first = writing(null, bytes);
    expect(() => shelf.putVersion(first.version)).toThrow("unresolved version value");
    shelf.putBytes(bytes);
    shelf.putVersion(first.version);
    const ruleBytes = new TextEncoder().encode("rule");
    const rule = ruleIdOf(ruleBytes);
    shelf.putBytes(ruleBytes);
    const invalid = desk(null, rule, [first.id]);
    shelf.putVersion(invalid.version);
    expect(() => shelf.advance(rule, invalid.id, invalid.id)).toThrow("does not continue");
  });

  test("rejects an object-prefix symlink without writing through it", () => {
    const root = mkdtempSync(join(tmpdir(), "writ-shelf-"));
    const outside = mkdtempSync(join(tmpdir(), "writ-shelf-outside-"));
    const shelf = new FileShelf({ root });
    const bytes = new TextEncoder().encode("symlink probe");
    const id = contentIdOf(bytes);
    mkdirSync(join(root, "bytes"), { recursive: true });
    symlinkSync(outside, join(root, "bytes", id.slice(0, 2)));
    expect(() => shelf.putBytes(bytes)).toThrow("is not a real directory");
    expect(existsSync(join(outside, id.slice(2)))).toBe(false);
  });

  test("repairs a corrupt derived index without losing authoritative objects", () => {
    const root = mkdtempSync(join(tmpdir(), "writ-file-shelf-index-"));
    const shelf = new FileShelf({ root });
    const first = new TextEncoder().encode("first");
    const firstId = shelf.putBytes(first);
    writeFileSync(join(root, "index.sqlite"), "not a sqlite database");
    const second = new TextEncoder().encode("second");
    const secondId = shelf.putBytes(second);
    expect(shelf.getBytes(firstId)).toEqual(first);
    expect(shelf.getBytes(secondId)).toEqual(second);
    expect(() => shelf.rebuildIndex()).not.toThrow();
  });
});
