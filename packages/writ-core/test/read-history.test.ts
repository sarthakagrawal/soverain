import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  commitPaths,
  desk,
  deskHistory,
  initLibrary,
  readBlobText,
  snapshotDesk,
  snapshotDeskAt,
  stagedEntries,
  systemGitRunner,
  type Library,
} from "../src/index.js";

function scratch(): string {
  return mkdtempSync(join(tmpdir(), "writ-read-"));
}

function library(root: string): Library {
  const outcome = initLibrary(root, systemGitRunner);
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.errors));
  return outcome.library;
}

function raw(root: string, ...args: string[]): string {
  const result = systemGitRunner.run({ cwd: root, args });
  if (result.exitCode !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

function commit(root: string, subject: string): string {
  raw(root, "add", "-A");
  raw(root, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", subject);
  return raw(root, "rev-parse", "HEAD");
}

describe("generic Writ read surfaces", () => {
  test("reads exact committed blob text", () => {
    const root = scratch();
    const writ = library(root);
    writeFileSync(join(root, "one.md"), "alpha\n", "utf8");
    commit(root, "one");
    const blob = raw(root, "rev-parse", "HEAD:one.md");
    expect(readBlobText(writ, blob)).toEqual({ ok: true, text: "alpha\n" });
    expect(readBlobText(writ, "not-a-blob").ok).toBe(false);
  });

  test("reports staged add, modify, deletion, and rename targets in path order", () => {
    const root = scratch();
    const writ = library(root);
    writeFileSync(join(root, "delete.md"), "delete\n");
    writeFileSync(join(root, "modify.md"), "before\n");
    writeFileSync(join(root, "rename.md"), "rename\n");
    commit(root, "seed");
    writeFileSync(join(root, "add.md"), "add\n");
    writeFileSync(join(root, "modify.md"), "after\n");
    unlinkSync(join(root, "delete.md"));
    renameSync(join(root, "rename.md"), join(root, "renamed.md"));
    raw(root, "add", "-A");
    const outcome = stagedEntries(writ);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.entries.map((entry) => entry.path)).toEqual(["add.md", "delete.md", "modify.md", "renamed.md"]);
      expect(outcome.entries.find((entry) => entry.path === "delete.md")?.blobSha).toBeNull();
      expect(outcome.entries.filter((entry) => entry.path !== "delete.md").every((entry) => /^[0-9a-f]{40}$/.test(entry.blobSha ?? ""))).toBe(true);
    }
  });

  test("commits only named paths and is an idempotent no-op when bytes are unchanged", () => {
    const root = scratch();
    const writ = library(root);
    writeFileSync(join(root, "record.json"), "{}\n");
    writeFileSync(join(root, "private.txt"), "do not stage\n");
    const first = commitPaths(writ, ["record.json"], { verb: "track", subject: "record resolution", meta: { schema: "shore/resolution@1" } });
    expect(first.ok).toBe(true);
    expect(raw(root, "status", "--porcelain")).toContain("?? private.txt");
    const second = commitPaths(writ, ["record.json"], { verb: "track", subject: "record resolution", meta: { schema: "shore/resolution@1" } });
    expect(second).toEqual(first);
  });

  test("snapshots and histories are available at explicit commits", () => {
    const root = scratch();
    const writ = library(root);
    const notes = desk({ name: "notes", pattern: "notes/**", guidance: "Selected notes." });
    mkdirSync(join(root, "notes"));
    writeFileSync(join(root, "notes", "one.md"), "first\n");
    const first = commit(root, "first note");
    writeFileSync(join(root, "notes", "one.md"), "second\n");
    const second = commit(root, "revise note");
    writeFileSync(join(root, "outside.txt"), "outside\n");
    commit(root, "outside");

    const atFirst = snapshotDeskAt(writ, notes, first);
    const atSecond = snapshotDeskAt(writ, notes, second);
    const current = snapshotDesk(writ, notes);
    expect(atFirst.ok && atSecond.ok && current.ok).toBe(true);
    if (atFirst.ok && atSecond.ok && current.ok) {
      expect(atFirst.snapshot.members[0]?.blobSha).not.toBe(atSecond.snapshot.members[0]?.blobSha);
      expect(current.snapshot.members).toEqual(atSecond.snapshot.members);
    }
    const history = deskHistory(writ, notes);
    expect(history.ok).toBe(true);
    if (history.ok) {
      expect(history.entries.map((entry) => entry.subject)).toEqual(["revise note", "first note"]);
      expect(history.entries[0]?.changes).toEqual([
        expect.objectContaining({ path: "notes/one.md", kind: "modified" }),
      ]);
      expect(history.entries[1]?.changes).toEqual([
        expect.objectContaining({ path: "notes/one.md", kind: "added" }),
      ]);
    }
  });

  test("preserves Git rev-list order and first-parent changes across a merge", () => {
    const root = scratch();
    const writ = library(root);
    const notes = desk({ name: "merge-notes", pattern: "notes/**", guidance: "Selected merge notes." });
    mkdirSync(join(root, "notes"));
    writeFileSync(join(root, "notes", "root.md"), "root\n");
    commit(root, "root");
    raw(root, "branch", "feature");
    writeFileSync(join(root, "notes", "main.md"), "main\n");
    commit(root, "main");
    raw(root, "switch", "feature");
    writeFileSync(join(root, "notes", "feature.md"), "feature\n");
    commit(root, "feature");
    raw(root, "switch", "main");
    raw(root, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "merge", "--no-ff", "feature", "-m", "merge feature");
    const expected = raw(root, "rev-list", "HEAD").split(/\r?\n/).filter(Boolean);
    const outcome = deskHistory(writ, notes);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.entries.map((entry) => entry.commitId)).toEqual(expected);
      expect(outcome.entries[0]?.subject).toBe("merge feature");
      expect(outcome.entries[0]?.changes).toEqual([
        expect.objectContaining({ path: "notes/feature.md", kind: "added" }),
      ]);
    }
  });
});
