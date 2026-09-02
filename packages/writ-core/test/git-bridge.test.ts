import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adopt, initFromDesk } from "../src/git-bridge.ts";
import { GitShelf } from "../src/git-shelf.ts";
import { initLibrary, systemGitRunner } from "../src/git.ts";
import { readRecords } from "../src/record.ts";
import { FileShelf } from "../src/shelf.ts";

function git(root: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

function sourceRepository(): { readonly root: string; readonly head: string } {
  const root = mkdtempSync(join(tmpdir(), "writ-adopt-source-"));
  const opened = initLibrary(root, systemGitRunner);
  if (!opened.ok) throw new Error("git init failed");
  writeFileSync(join(root, "poem.txt"), "one\n");
  git(root, "add", "poem.txt");
  git(root, "-c", "user.name=Poet", "-c", "user.email=poet@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "first");
  writeFileSync(join(root, "poem.txt"), "one\ntwo\n");
  writeFileSync(join(root, "binary.dat"), new Uint8Array([0, 1, 255, 2]));
  git(root, "add", "poem.txt", "binary.dat");
  git(root, "-c", "user.name=Poet", "-c", "user.email=poet@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "second");
  return { root, head: git(root, "rev-parse", "HEAD") };
}

describe("the Git bridge", () => {
  test("adopt then init reproduces every reachable object and the source commit OID", () => {
    const source = sourceRepository();
    const opened = initLibrary(source.root, systemGitRunner);
    if (!opened.ok) throw new Error("source open failed");
    new GitShelf(opened.library).putBytes(new TextEncoder().encode("compatibility shelf object"));
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "writ-adopt-shelf-")) });
    const receipt = adopt(opened.library, shelf, "poetry");
    expect(receipt.headCommit).toBe(source.head);
    expect(receipt.commits).toHaveLength(2);
    expect(receipt.objects.length).toBeGreaterThan(2);
    expect(receipt.refs.every((entry) => !entry.name.startsWith("refs/writ/"))).toBe(true);
    expect(receipt.commits[0]?.author).toContain("Poet <poet@example.invalid>");
    expect(receipt.commits[0]?.message).toBe("first\n");
    expect(Buffer.from(receipt.commits[0]?.messageBase64 ?? "", "base64").toString("utf8")).toBe("first\n");
    const recorded = readRecords<unknown>(shelf).map((entry) => entry.value).find((value) => (value as { readonly schema?: string }).schema === "writ/adopt@1");
    expect(recorded).toEqual(receipt);

    const target = mkdtempSync(join(tmpdir(), "writ-adopt-target-"));
    const restored = initFromDesk(shelf, receipt, target, systemGitRunner);
    expect(restored.gitHead).toBe(source.head);
    expect(git(target, "rev-parse", "HEAD")).toBe(source.head);
    expect(git(target, "fsck", "--full", "--no-dangling")).toBe("");
  });
});
