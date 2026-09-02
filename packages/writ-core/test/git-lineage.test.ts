import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initLibrary, systemGitRunner } from "../src/git.ts";
import { readRenownRevisionHistory, systemGitLineage } from "../src/git-lineage.ts";

function git(root: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

describe("GitLineage", () => {
  test("projects Git history into version ids without exposing Git ids to the consumer", () => {
    const root = mkdtempSync(join(tmpdir(), "writ-lineage-"));
    const opened = initLibrary(root, systemGitRunner);
    if (!opened.ok) throw new Error("git init failed");
    writeFileSync(join(root, "a.rn"), "first\n");
    git(root, "add", "a.rn");
    git(root, "-c", "user.name=A", "-c", "user.email=a@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "first");
    writeFileSync(join(root, "a.rn"), "second\n");
    git(root, "add", "a.rn");
    git(root, "-c", "user.name=A", "-c", "user.email=a@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "second");

    const lineage = systemGitLineage();
    expect(lineage.shelf(root)?.root).toBe(root);
    const line = lineage.was(root, "a.rn");
    expect(line).toHaveLength(2);
    expect(line[0]?.id).toMatch(/^[0-9a-f]{64}$/);
    expect(lineage.fileAtVersion(root, "a.rn", line[0]!.id)).toBe("first\n");
    expect(lineage.isAncestor(root, line[0]!.id, line[1]!.id)).toBe(true);
    expect(lineage.blameLine(root, "a.rn", 1)?.id).toBe(line[1]!.id);
  });

  test("reads every revision reachable through a legacy merge", () => {
    const root = mkdtempSync(join(tmpdir(), "writ-lineage-revisions-"));
    const opened = initLibrary(root, systemGitRunner);
    if (!opened.ok) throw new Error("git init failed");
    const blob = (source: string): string => {
      const result = spawnSync("git", ["hash-object", "-w", "--stdin"], { cwd: root, encoding: "utf8", input: source });
      if (result.status !== 0) throw new Error(String(result.stderr));
      return String(result.stdout).trim();
    };
    const tree = (sequenceId?: string): string => {
      const source = sequenceId === undefined ? "" : `100644 blob ${blob(sequenceId)}\t${sequenceId}-0.rn\n`;
      const result = spawnSync("git", ["mktree"], { cwd: root, encoding: "utf8", input: source });
      if (result.status !== 0) throw new Error(String(result.stderr));
      return String(result.stdout).trim();
    };
    const commit = (treeId: string, parents: readonly string[]): string => {
      const result = spawnSync("git", ["commit-tree", treeId, ...parents.flatMap((parent) => ["-p", parent])], {
        cwd: root,
        encoding: "utf8",
        input: "revision\n",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Renown Bot",
          GIT_AUTHOR_EMAIL: "renown-bot@localhost",
          GIT_COMMITTER_NAME: "Renown Bot",
          GIT_COMMITTER_EMAIL: "renown-bot@localhost",
        },
      });
      if (result.status !== 0) throw new Error(String(result.stderr));
      return String(result.stdout).trim();
    };
    const sequenceA = "11111111-1111-4111-8111-111111111111";
    const sequenceB = "22222222-2222-4222-8222-222222222222";
    const sequenceC = "33333333-3333-4333-8333-333333333333";
    const base = commit(tree(sequenceA), []);
    const left = commit(tree(sequenceB), [base]);
    const right = commit(tree(sequenceC), [base]);
    const merge = commit(tree(), [left, right]);
    git(root, "update-ref", "refs/renown/revisions", merge);

    const revisions = readRenownRevisionHistory(root);
    expect(revisions.map((revision) => revision.sequenceId).sort()).toEqual([sequenceA, sequenceB, sequenceC]);
    expect(revisions.findIndex((revision) => revision.commit === base)).toBeLessThan(revisions.findIndex((revision) => revision.commit === left));
    expect(revisions.findIndex((revision) => revision.commit === base)).toBeLessThan(revisions.findIndex((revision) => revision.commit === right));
  });
});
