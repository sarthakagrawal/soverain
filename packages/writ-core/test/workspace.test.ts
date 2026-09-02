import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileShelf } from "../src/shelf.ts";
import { back, betweenKept, configureTracking, history, historyForPath, keep, keepCaptured, now, trackPath } from "../src/workspace.ts";

function setup(): { readonly root: string; readonly shelf: FileShelf } {
  return {
    root: mkdtempSync(join(tmpdir(), "writ-workspace-")),
    shelf: new FileShelf({ root: mkdtempSync(join(tmpdir(), "writ-workspace-shelf-")) }),
  };
}

describe("standalone workspace operations", () => {
  test("tracks, keeps, reports, diffs, and restores without a Git repository", () => {
    const { root, shelf } = setup();
    writeFileSync(join(root, "poem.txt"), "one\n");
    const desk = trackPath(shelf, root, "poetry");
    const first = keep(shelf, desk, "first");
    expect(first.changed).toBe(true);
    expect(history(shelf, desk)).toHaveLength(1);
    expect(now(shelf, desk).unkept).toHaveLength(0);

    writeFileSync(join(root, "poem.txt"), "two\n");
    writeFileSync(join(root, "notes.txt"), "note\n");
    expect(now(shelf, desk).unkept.map((entry) => entry.kind)).toEqual(["added", "modified"]);
    const second = keep(shelf, desk, "second");
    expect(second.changed).toBe(true);
    expect(history(shelf, desk).map((entry) => entry.deskId)).toEqual([second.deskId, first.deskId]);
    expect(historyForPath(shelf, desk, join(root, "poem.txt")).map((entry) => entry.versionId)).toEqual([
      second.receipt?.files.find((file) => file.path === "poem.txt")?.versionId,
      first.receipt?.files.find((file) => file.path === "poem.txt")?.versionId,
    ]);
    expect(betweenKept(shelf, first.deskId, second.deskId).map((entry) => entry.kind)).toEqual(["added", "modified"]);

    back(shelf, first.deskId);
    expect(readFileSync(join(root, "poem.txt"), "utf8")).toBe("one\n");
    expect(existsSync(join(root, "notes.txt"))).toBe(false);
  });

  test("applies ordered tracking rules", () => {
    const { root, shelf } = setup();
    writeFileSync(join(root, "keep.txt"), "yes\n");
    writeFileSync(join(root, "skip.log"), "no\n");
    const desk = trackPath(shelf, root, "rules");
    configureTracking(shelf, desk, [{ pattern: "*.log", effect: "ignore" }]);
    const result = keep(shelf, desk);
    expect(result.receipt?.files.map((file) => file.path)).toEqual(["keep.txt"]);
  });

  test("keeps captured bytes instead of newer working-copy bytes", () => {
    const { root, shelf } = setup();
    const desk = trackPath(shelf, root, "captured");
    writeFileSync(join(root, "note.rn"), "newer working copy\n");
    const first = keepCaptured(shelf, desk, [{ path: "note.rn", bytes: new TextEncoder().encode("captured save\n"), executable: false }], "save", new Date(0));
    expect(first.changed).toBe(true);
    const destination = join(root, "restored.rn");
    back(shelf, first.receipt!.files[0]!.versionId, destination);
    expect(readFileSync(destination, "utf8")).toBe("captured save\n");
  });

  test("rejects a restore path that crosses a symbolic link", () => {
    const { root, shelf } = setup();
    mkdirSync(join(root, "nested"));
    writeFileSync(join(root, "nested", "note.txt"), "kept\n");
    const desk = trackPath(shelf, root, "safe-restore");
    const kept = keep(shelf, desk);
    const destination = mkdtempSync(join(tmpdir(), "writ-restore-target-"));
    const outside = mkdtempSync(join(tmpdir(), "writ-restore-outside-"));
    symlinkSync(outside, join(destination, "nested"));
    expect(() => back(shelf, kept.deskId, destination)).toThrow("symbolic link");
    expect(existsSync(join(outside, "note.txt"))).toBe(false);
  });
});
