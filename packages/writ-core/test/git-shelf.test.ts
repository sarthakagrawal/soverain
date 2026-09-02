import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desk, ruleIdOf, writing } from "@soverain/version-core";
import { GitShelf } from "../src/git-shelf.ts";
import { initLibrary, systemGitRunner } from "../src/git.ts";

function shelf(): GitShelf {
  const root = mkdtempSync(join(tmpdir(), "writ-git-shelf-"));
  const opened = initLibrary(root, systemGitRunner);
  if (!opened.ok) throw new Error("git init failed");
  return new GitShelf(opened.library);
}

describe("GitShelf", () => {
  test("stores binary writings and desk lines in Git objects and refs", () => {
    const store = shelf();
    const bytes = new Uint8Array([0, 255, 1, 2, 128]);
    const first = writing(null, bytes);
    expect(store.putBytes(bytes)).toBe(first.contentId);
    expect(store.putVersion(first.version)).toBe(first.id);
    expect(store.getBytes(first.contentId)).toEqual(bytes);

    const ruleBytes = new TextEncoder().encode("rule");
    const rule = ruleIdOf(ruleBytes);
    store.putBytes(ruleBytes);
    const firstDesk = desk(null, rule, [first.id]);
    store.putVersion(firstDesk.version);
    expect(store.advance(rule, null, firstDesk.id)).toBe(true);

    const secondBytes = new TextEncoder().encode("second");
    const second = writing(first.id, secondBytes);
    store.putBytes(secondBytes);
    store.putVersion(second.version);
    const secondDesk = desk(firstDesk.id, rule, [second.id]);
    store.putVersion(secondDesk.version);
    expect(store.advance(rule, firstDesk.id, secondDesk.id)).toBe(true);
    expect(store.head(rule)).toBe(secondDesk.id);
    expect(store.was(secondDesk.id)).toEqual([secondDesk.id, firstDesk.id]);
  });
});
