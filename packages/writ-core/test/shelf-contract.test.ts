import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desk, ruleIdOf, writing } from "@soverain/version-core";
import { initLibrary, systemGitRunner } from "../src/git.ts";
import { GitShelf } from "../src/git-shelf.ts";
import { FileShelf, MemoryShelf, type Shelf } from "../src/shelf.ts";
import { back, history, keep, now, trackPath } from "../src/workspace.ts";

const stores: readonly { readonly name: string; readonly create: () => Shelf }[] = [
  { name: "memory", create: () => new MemoryShelf() },
  { name: "file", create: () => new FileShelf({ root: mkdtempSync(join(tmpdir(), "writ-contract-file-")) }) },
  {
    name: "git",
    create: () => {
      const root = mkdtempSync(join(tmpdir(), "writ-contract-git-"));
      const opened = initLibrary(root, systemGitRunner);
      if (!opened.ok) throw new Error("cannot initialize GitShelf contract fixture");
      return new GitShelf(opened.library);
    },
  },
];

describe("Shelf contract", () => {
  for (const store of stores) {
    test(`${store.name} preserves the same bytes, versions, heads, CAS, and order`, () => {
      const shelf = store.create();
      const firstBytes = new Uint8Array([0, 1, 255, 2]);
      const first = writing(null, firstBytes);
      shelf.putBytes(firstBytes);
      shelf.putVersion(first.version);
      const secondBytes = new TextEncoder().encode("second");
      const second = writing(first.id, secondBytes);
      shelf.putBytes(secondBytes);
      shelf.putVersion(second.version);
      const ruleBytes = new TextEncoder().encode('{"kind":"contract","pattern":"**"}');
      const rule = ruleIdOf(ruleBytes);
      shelf.putBytes(ruleBytes);
      const before = desk(null, rule, [first.id]);
      shelf.putVersion(before.version);
      expect(shelf.advance(rule, null, before.id)).toBe(true);
      const after = desk(before.id, rule, [second.id]);
      shelf.putVersion(after.version);
      expect(shelf.advance(rule, before.id, after.id)).toBe(true);
      expect(shelf.advance(rule, before.id, after.id)).toBe(false);
      expect(shelf.getBytes(first.contentId)).toEqual(firstBytes);
      expect(shelf.getVersion(second.id)).toEqual(second.version);
      expect(shelf.head(rule)).toBe(after.id);
      expect(shelf.was(after.id)).toEqual([after.id, before.id]);
    });

    test(`${store.name} preserves the same track, keep, history, status, and restore behavior`, () => {
      const shelf = store.create();
      const root = mkdtempSync(join(tmpdir(), `writ-contract-workspace-${store.name}-`));
      const path = join(root, "note.txt");
      const tracked = trackPath(shelf, root, `contract-${store.name}`);
      writeFileSync(path, "first\n");
      const first = keep(shelf, tracked, "first", new Date("2026-01-01T00:00:00Z"));
      writeFileSync(path, "second\n");
      expect(now(shelf, tracked).unkept.map((entry) => entry.kind)).toEqual(["modified"]);
      const second = keep(shelf, tracked, "second", new Date("2026-01-02T00:00:00Z"));
      expect(history(shelf, tracked).map((entry) => entry.deskId)).toEqual([second.deskId, first.deskId]);
      unlinkSync(path);
      expect(back(shelf, first.deskId)).toEqual(["note.txt"]);
      expect(readFileSync(path, "utf8")).toBe("first\n");
    });
  }
});
