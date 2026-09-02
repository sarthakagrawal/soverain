import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileShelf } from "../../writ-core/src/shelf.ts";
import { createRnd, project, recordLooseHead } from "../src/index.ts";
import {
  applyGitPinnedMigration,
  applyVersionedUpdates,
  openVersionedRnd,
  previewGitPinnedMigration,
  recordVersionedLooseHead,
} from "../src/version-store.ts";

function git(root: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

describe("Git-pinned .rnd migration", () => {
  test("returns closed outcomes for missing and malformed inputs", () => {
    const root = mkdtempSync(join(tmpdir(), "rnd-version-hostile-"));
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "rnd-version-hostile-shelf-")) });
    expect(openVersionedRnd(join(root, "missing.rnd"), shelf)).toMatchObject({ ok: false });
    expect(previewGitPinnedMigration(join(root, "missing.rnd"))).toMatchObject({ ok: false });
    const malformed = join(root, "malformed.rnd");
    writeFileSync(malformed, '{}\n');
    expect(openVersionedRnd(malformed, shelf)).toMatchObject({ ok: false });
  });

  test("previews, imports, and opens through versions without losing sequence identity", () => {
    const root = mkdtempSync(join(tmpdir(), "rnd-version-migration-"));
    git(root, "init", "-b", "main");
    mkdirSync(join(root, ".renown"), { recursive: true });
    const path = join(root, "notes.rnd");
    const created = createRnd(path, "Notes", ["{<first ^lesson>}\n", "{<second ^lesson>}\n"]);
    if (!created.ok) throw new Error(created.message);
    const otherPath = join(root, "other.rnd");
    const other = createRnd(otherPath, "Other", ["{<other ^lesson>}\n"]);
    if (!other.ok) throw new Error(other.message);
    const ids = created.value.members.map((member) => member.sequenceId);
    const otherIds = other.value.members.map((member) => member.sequenceId);
    const before = project(created.value).text;
    const changing = created.value.members[0]!;
    if (changing.currentPath === null) throw new Error("created member has no visible head");
    const changingPath = join(realpathSync(root), changing.currentPath);
    writeFileSync(changingPath, "#!renown/1.1\n{<first interim ^lesson>}\n");
    const interim = recordLooseHead(changingPath);
    if (!interim.ok) throw new Error(interim.message);
    expect(interim.value.changed).toBe(true);
    writeFileSync(changingPath, "#!renown/1.1\n{<first current ^lesson>}\n");
    const current = recordLooseHead(changingPath);
    if (!current.ok) throw new Error(current.message);
    expect(current.value.changed).toBe(true);
    const preview = previewGitPinnedMigration(path);
    if (!preview.ok) throw new Error(preview.message);
    expect(preview.value.members.map((member) => member.sequenceId)).toEqual(ids);
    expect(preview.value.documents).toHaveLength(2);
    expect(git(root, "rev-parse", "--verify", "refs/renown/revisions")).not.toBe("");

    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "rnd-version-shelf-")) });
    const migrated = applyGitPinnedMigration(shelf, preview.value);
    if (!migrated.ok) throw new Error(migrated.message);
    expect(migrated.value.members.map((member) => member.sequenceId)).toEqual(ids);
    expect(migrated.value.members.map((member) => member.pinnedSource).join("\n")).toContain("first");
    expect(shelf.was(migrated.value.members[0]!.currentVersion)).toHaveLength(3);
    expect(migrated.value.members[0]!.looseVersion).toBe(migrated.value.members[0]!.currentVersion);
    const migratedOther = openVersionedRnd(otherPath, shelf);
    if (!migratedOther.ok) throw new Error(migratedOther.message);
    expect(migratedOther.value.members.map((member) => member.sequenceId)).toEqual(otherIds);
    expect(openVersionedRnd(path, shelf).ok).toBe(true);
    const changedMember = migrated.value.members[0]!;
    if (changedMember.currentPath === null) throw new Error("migrated member has no visible head");
    writeFileSync(join(root, changedMember.currentPath), "outside\n{<first invalid ^lesson>}\n");
    expect(recordVersionedLooseHead(join(root, changedMember.currentPath), shelf).ok).toBe(false);
    writeFileSync(join(root, changedMember.currentPath), "{<first revised ^lesson>}\n");
    const recorded = recordVersionedLooseHead(join(root, changedMember.currentPath), shelf);
    if (!recorded.ok) throw new Error(recorded.message);
    expect(recorded.value.changed).toBe(true);
    const compared = openVersionedRnd(path, shelf);
    if (!compared.ok) throw new Error(compared.message);
    expect(compared.value.members.find((member) => member.sequenceId === changedMember.sequenceId)?.state).toBe("newer");
    expect(applyVersionedUpdates(path, shelf, [changedMember.sequenceId], migrated.value.token).ok).toBe(false);
    const applied = applyVersionedUpdates(path, shelf, [changedMember.sequenceId], compared.value.token);
    if (!applied.ok) throw new Error(applied.message);
    expect(applied.value.members.map((member) => member.sequenceId)).toEqual(ids);
    expect(applied.value.members.find((member) => member.sequenceId === changedMember.sequenceId)?.state).toBe("current");
    expect(spawnSync("git", ["rev-parse", "--verify", "refs/renown/revisions"], { cwd: root }).status).not.toBe(0);
    renameSync(join(root, ".git"), join(root, ".git-retired"));
    expect(openVersionedRnd(path, new FileShelf({ root: shelf.root })).ok).toBe(true);
    expect(before).toContain("second");
  });
});
