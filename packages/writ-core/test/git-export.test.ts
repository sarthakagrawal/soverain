import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desk as versionDesk, writing } from "../../version-core/src/testing.ts";
import { adopt } from "../src/git-bridge.ts";
import { exportAdoptedGit, exportNativeGit } from "../src/git-export.ts";
import { initLibrary, systemGitRunner } from "../src/git.ts";
import { appendRecord } from "../src/record.ts";
import { FileShelf } from "../src/shelf.ts";
import { keep, trackPath } from "../src/workspace.ts";

function git(root: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

describe("Git export without invoking Git", () => {
  test("writes an adopted repository with exact commit OIDs", () => {
    const source = mkdtempSync(join(tmpdir(), "writ-pure-adopt-source-"));
    const opened = initLibrary(source, systemGitRunner);
    if (!opened.ok) throw new Error("git init failed");
    writeFileSync(join(source, "a.txt"), "a\n");
    git(source, "add", "a.txt");
    git(source, "-c", "user.name=A", "-c", "user.email=a@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "a");
    const original = git(source, "rev-parse", "HEAD");
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "writ-pure-adopt-shelf-")) });
    const receipt = adopt(opened.library, shelf, "adopted");
    const target = mkdtempSync(join(tmpdir(), "writ-pure-adopt-target-"));
    exportAdoptedGit(shelf, receipt, target);
    expect(git(target, "rev-parse", "HEAD")).toBe(original);
    expect(git(target, "fsck", "--full", "--no-dangling")).toBe("");
    expect(git(target, "status", "--porcelain")).toBe("");
  });

  test("folds every Git merge parent into member lineage and restores the merge exactly", () => {
    const source = mkdtempSync(join(tmpdir(), "writ-pure-adopt-merge-source-"));
    const opened = initLibrary(source, systemGitRunner);
    if (!opened.ok) throw new Error("git init failed");
    writeFileSync(join(source, "conflict.txt"), "base\n");
    git(source, "add", "conflict.txt");
    git(source, "-c", "user.name=A", "-c", "user.email=a@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "base");
    const base = git(source, "rev-parse", "HEAD");

    git(source, "switch", "-c", "left");
    writeFileSync(join(source, "conflict.txt"), "left\n");
    writeFileSync(join(source, "left.txt"), "left\n");
    git(source, "add", "conflict.txt", "left.txt");
    git(source, "-c", "user.name=A", "-c", "user.email=a@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "left");
    const left = git(source, "rev-parse", "HEAD");

    git(source, "switch", "-c", "right", base);
    writeFileSync(join(source, "conflict.txt"), "right\n");
    writeFileSync(join(source, "right.txt"), "right\n");
    git(source, "add", "conflict.txt", "right.txt");
    git(source, "-c", "user.name=A", "-c", "user.email=a@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "right");
    const right = git(source, "rev-parse", "HEAD");

    git(source, "switch", "left");
    const conflicted = spawnSync("git", ["-c", "user.name=A", "-c", "user.email=a@example.invalid", "-c", "commit.gpgsign=false", "merge", "--no-ff", "right", "-m", "merge"], { cwd: source, encoding: "utf8" });
    expect(conflicted.status).toBe(1);
    writeFileSync(join(source, "conflict.txt"), "merged\n");
    git(source, "add", "conflict.txt");
    git(source, "-c", "user.name=A", "-c", "user.email=a@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "merge");
    const merge = git(source, "rev-parse", "HEAD");
    expect(git(source, "rev-list", "--parents", "-n", "1", "HEAD").split(" ")).toEqual([merge, left, right]);

    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "writ-pure-adopt-merge-shelf-")) });
    const receipt = adopt(opened.library, shelf, "adopted-merge");
    const byOid = new Map(receipt.commits.map((commit) => [commit.oid, commit]));
    const leftState = byOid.get(left);
    const rightState = byOid.get(right);
    const mergeState = byOid.get(merge);
    if (leftState === undefined || rightState === undefined || mergeState === undefined) throw new Error("adopted merge states are missing");
    expect(mergeState.parents).toEqual([left, right]);
    expect(shelf.getVersion(mergeState.deskId)?.[0]).toBe(leftState.deskId);
    const rightConflict = rightState.files.find((file) => file.path === "conflict.txt");
    const mergeConflict = mergeState.files.find((file) => file.path === "conflict.txt");
    if (rightConflict === undefined || mergeConflict === undefined) throw new Error("adopted conflict lineage is missing");
    expect(shelf.getVersion(mergeConflict.versionId)?.[0]).toBe(rightConflict.versionId);
    expect(mergeState.files.find((file) => file.path === "right.txt")?.versionId)
      .toBe(rightState.files.find((file) => file.path === "right.txt")?.versionId);

    const target = mkdtempSync(join(tmpdir(), "writ-pure-adopt-merge-target-"));
    exportAdoptedGit(shelf, receipt, target);
    expect(git(target, "rev-list", "--parents", "-n", "1", "HEAD").split(" ")).toEqual([merge, left, right]);
    expect(git(target, "fsck", "--full", "--no-dangling")).toBe("");
    expect(git(target, "status", "--porcelain")).toBe("");
  });

  test("writes a clean SHA-256 index for an adopted repository", () => {
    const source = mkdtempSync(join(tmpdir(), "writ-pure-adopt-sha256-source-"));
    git(source, "init", "--object-format=sha256", "-b", "main");
    const opened = initLibrary(source, systemGitRunner);
    if (!opened.ok) throw new Error("git open failed");
    writeFileSync(join(source, "wide.txt"), "sha256\n");
    git(source, "add", "wide.txt");
    git(source, "-c", "user.name=A", "-c", "user.email=a@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "sha256");
    const original = git(source, "rev-parse", "HEAD");
    expect(original).toHaveLength(64);
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "writ-pure-adopt-sha256-shelf-")) });
    const receipt = adopt(opened.library, shelf, "adopted-sha256");
    const target = mkdtempSync(join(tmpdir(), "writ-pure-adopt-sha256-target-"));
    exportAdoptedGit(shelf, receipt, target);
    expect(git(target, "rev-parse", "HEAD")).toBe(original);
    expect(git(target, "fsck", "--full", "--no-dangling")).toBe("");
    expect(git(target, "status", "--porcelain")).toBe("");
  });

  test("writes a native desk as a Git-readable commit line", () => {
    const root = mkdtempSync(join(tmpdir(), "writ-pure-native-source-"));
    writeFileSync(join(root, "a.txt"), "a\n");
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "writ-pure-native-shelf-")) });
    const desk = trackPath(shelf, root, "native");
    keep(shelf, desk, "first", new Date("2026-01-01T00:00:00Z"));
    writeFileSync(join(root, "a.txt"), "b\n");
    keep(shelf, desk, "second", new Date("2026-01-02T00:00:00Z"));
    const target = mkdtempSync(join(tmpdir(), "writ-pure-native-target-"));
    const receipt = exportNativeGit(shelf, desk, target);
    expect(git(target, "rev-list", "--count", "HEAD")).toBe("2");
    expect(git(target, "show", "HEAD:a.txt")).toBe("b");
    expect(receipt.gitHead).toBe(git(target, "rev-parse", "HEAD"));
    expect(git(target, "status", "--porcelain")).toBe("");
  });

  test("synthesizes native Git merge parents from member lineage", () => {
    const root = mkdtempSync(join(tmpdir(), "writ-pure-native-merge-source-"));
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "writ-pure-native-merge-shelf-")) });
    const tracked = trackPath(shelf, root, "native-merge");
    const makeWriting = (antecedent: ReturnType<typeof writing>["id"] | null, text: string) => {
      const bytes = new TextEncoder().encode(text);
      const made = writing(antecedent, bytes);
      shelf.putBytes(bytes);
      shelf.putVersion(made.version);
      return made;
    };
    const record = (deskId: ReturnType<typeof versionDesk>["id"], antecedent: ReturnType<typeof versionDesk>["id"] | null, made: ReturnType<typeof writing>, message: string, keptAt: string): void => {
      appendRecord(shelf, Object.freeze({
        schema: "writ/keep@1",
        root,
        name: tracked.name,
        ruleId: tracked.ruleId,
        deskId,
        antecedent,
        files: Object.freeze([Object.freeze({ path: "poem.txt", contentId: made.contentId, versionId: made.id, executable: false })]),
        message,
        keptAt,
      }));
    };

    const baseWriting = makeWriting(null, "base\n");
    const baseDesk = versionDesk(null, tracked.ruleId, [baseWriting.id]);
    shelf.putVersion(baseDesk.version);
    expect(shelf.advance(tracked.ruleId, null, baseDesk.id)).toBe(true);
    record(baseDesk.id, null, baseWriting, "base", "2026-01-01T00:00:00.000Z");

    const leftWriting = makeWriting(baseWriting.id, "left\n");
    const leftDesk = versionDesk(baseDesk.id, tracked.ruleId, [leftWriting.id]);
    shelf.putVersion(leftDesk.version);
    expect(shelf.advance(tracked.ruleId, baseDesk.id, leftDesk.id)).toBe(true);
    record(leftDesk.id, baseDesk.id, leftWriting, "left", "2026-01-02T00:00:00.000Z");

    const rightWriting = makeWriting(baseWriting.id, "right\n");
    const rightDesk = versionDesk(baseDesk.id, tracked.ruleId, [rightWriting.id]);
    shelf.putVersion(rightDesk.version);
    record(rightDesk.id, baseDesk.id, rightWriting, "right", "2026-01-03T00:00:00.000Z");

    const mergeDesk = versionDesk(leftDesk.id, tracked.ruleId, [rightWriting.id]);
    shelf.putVersion(mergeDesk.version);
    expect(shelf.advance(tracked.ruleId, leftDesk.id, mergeDesk.id)).toBe(true);
    record(mergeDesk.id, leftDesk.id, rightWriting, "merge", "2026-01-04T00:00:00.000Z");
    writeFileSync(join(root, "poem.txt"), "right\n");

    const target = mkdtempSync(join(tmpdir(), "writ-pure-native-merge-target-"));
    exportNativeGit(shelf, tracked, target);
    const [head, firstParent, secondParent] = git(target, "rev-list", "--parents", "-n", "1", "HEAD").split(" ");
    expect(head).toBe(git(target, "rev-parse", "HEAD"));
    expect(git(target, "show", "-s", "--format=%s", firstParent)).toBe("left");
    expect(git(target, "show", "-s", "--format=%s", secondParent)).toBe("right");
    expect(git(target, "rev-list", "--count", "HEAD")).toBe("4");
    expect(git(target, "fsck", "--full", "--no-dangling")).toBe("");
    expect(git(target, "status", "--porcelain")).toBe("");
  });

  test("refuses to overwrite unkept bytes when initializing a tracked folder", () => {
    const root = mkdtempSync(join(tmpdir(), "writ-pure-native-preserve-"));
    writeFileSync(join(root, "a.txt"), "kept\n");
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "writ-pure-native-preserve-shelf-")) });
    const desk = trackPath(shelf, root, "preserve");
    keep(shelf, desk);
    writeFileSync(join(root, "a.txt"), "unkept\n");
    expect(() => exportNativeGit(shelf, desk, root)).toThrow("unkept bytes");
    expect(existsSync(join(root, ".git"))).toBe(false);
  });
});
