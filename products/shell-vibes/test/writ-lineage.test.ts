import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { writCommit } from "../src/writ-lineage.ts";

const temporary: string[] = [];
afterEach(() => { for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true }); });

function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

describe("Writ lineage under repository commit governance", () => {
  test("preserves exact staging and metadata without bypassing a conventional-commit hook", () => {
    const root = mkdtempSync(resolve(tmpdir(), "shell-vibes-writ-")); temporary.push(root);
    git(root, "init"); git(root, "config", "user.email", "test@example.invalid"); git(root, "config", "user.name", "Test");
    writeFileSync(resolve(root, "seed.txt"), "seed\n"); git(root, "add", "seed.txt"); git(root, "commit", "-m", "chore: seed");
    const hook = resolve(root, ".git/hooks/commit-msg"); mkdirSync(resolve(hook, ".."), { recursive: true });
    writeFileSync(hook, "#!/bin/sh\nhead -n 1 \"$1\" | grep -Eq '^(feat|fix|test|refactor|docs|chore|perf|ci|build|style)(\\([^)]*\\))?: .+'\n", { mode: 0o755 });
    writeFileSync(resolve(root, "record.json"), "{\"ok\":true}\n");
    const commit = writCommit(root, ["record.json"], "record exact evidence", "shell-vibes/test@1");
    expect(commit).toBe(git(root, "rev-parse", "HEAD"));
    expect(git(root, "log", "-1", "--format=%s")).toBe("chore(writ): record exact evidence");
    expect(git(root, "show", "--format=", "--name-only", "HEAD")).toBe("record.json");
    expect(git(root, "log", "-1", "--format=%B")).toContain("shell-vibes/conventional-writ-envelope@1");
    expect(readFileSync(resolve(root, "record.json"), "utf8")).toContain("true");
  });

  test("accepts an exact requested directory while refusing unrelated staged paths", () => {
    const root = mkdtempSync(resolve(tmpdir(), "shell-vibes-writ-dir-")); temporary.push(root);
    git(root, "init"); git(root, "config", "user.email", "test@example.invalid"); git(root, "config", "user.name", "Test");
    writeFileSync(resolve(root, "seed.txt"), "seed\n"); git(root, "add", "seed.txt"); git(root, "commit", "-m", "chore: seed");
    const hook = resolve(root, ".git/hooks/commit-msg"); mkdirSync(resolve(hook, ".."), { recursive: true });
    writeFileSync(hook, "#!/bin/sh\nhead -n 1 \"$1\" | grep -Eq '^(feat|fix|test|refactor|docs|chore|perf|ci|build|style)(\\([^)]*\\))?: .+'\n", { mode: 0o755 });
    mkdirSync(resolve(root, "records"));
    writeFileSync(resolve(root, "records/a.json"), "{\"a\":true}\n");
    writeFileSync(resolve(root, "records/b.json"), "{\"b\":true}\n");
    const commit = writCommit(root, ["records"], "record directory evidence", "shell-vibes/test@1");
    expect(commit).toBe(git(root, "rev-parse", "HEAD"));
    expect(git(root, "show", "--format=", "--name-only", "HEAD").split("\n").sort()).toEqual(["records/a.json", "records/b.json"]);

    writeFileSync(resolve(root, "records/c.json"), "{\"c\":true}\n");
    writeFileSync(resolve(root, "unrelated.txt"), "no\n"); git(root, "add", "unrelated.txt");
    expect(() => writCommit(root, ["records"], "refuse drift", "shell-vibes/test@1")).toThrow("staged paths drifted");
  });
});
