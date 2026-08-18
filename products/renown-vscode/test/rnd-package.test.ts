import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  assignMemberIds,
  createReknownPackage,
  parseReknownGenerationManifest,
  projectionForPackage,
  readReknownPackage,
  saveReknownProjection,
} from "../src/rnd-package.js";

const IDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
  "55555555-5555-4555-8555-555555555555",
];

describe(".rnd immutable generation packages", () => {
  test("a literal .rnd file is invalid", () => {
    const path = join(mkdtempSync(join(tmpdir(), "rnd-file-")), "bad.rnd");
    writeFileSync(path, "not a package");
    expect(readReknownPackage(path).ok).toBe(false);
  });

  test("create, project, identical save, and changed save preserve the member id", () => {
    const root = join(mkdtempSync(join(tmpdir(), "rnd-package-")), "films.rnd");
    let at = 0;
    const uuid = () => IDS[at++]!;
    const created = createReknownPackage(root, "Films", ["{<First note.>}\n"], uuid);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const projection = projectionForPackage(created.value);
    const identical = saveReknownProjection(root, projection.text, uuid);
    expect(identical.ok && identical.value.changed).toBe(false);
    const changedText = projection.text.replace("First note.", "First revised note.");
    const changed = saveReknownProjection(root, changedText, uuid);
    expect(changed.ok && changed.value.changed).toBe(true);
    if (!changed.ok) return;
    expect(changed.value.parentGeneration).toBe(created.value.generation.generationId);
    const reread = readReknownPackage(root);
    expect(reread.ok).toBe(true);
    if (reread.ok) expect(reread.value.members[0]?.memberId).toBe(created.value.members[0]?.memberId);
  });

  test("split keeps the largest-overlap member and merge keeps the earliest old member", () => {
    const old = [
      { memberId: "old-a", source: "{<alpha beta gamma.>}\n" },
      { memberId: "old-b", source: "{<delta epsilon.>}\n" },
    ];
    const split = assignMemberIds(old.slice(0, 1), ["{<alpha.>}\n", "{<alpha beta gamma plus.>}\n"], () => "new");
    expect(split).toEqual(["new", "old-a"]);
    const merge = assignMemberIds(old, ["{<alpha beta gamma and delta epsilon.>}\n"], () => "new");
    expect(merge).toEqual(["old-a"]);
  });

  test("generation traversal and symbolic members fail closed", () => {
    const traversal = parseReknownGenerationManifest(JSON.stringify({
      schema: "reknown/generation@1",
      generationId: IDS[0],
      parentGeneration: null,
      members: [{ memberId: IDS[1], path: "../outside.rn", sha256: "0".repeat(64) }],
    }));
    expect(traversal.ok).toBe(false);

    const base = mkdtempSync(join(tmpdir(), "rnd-symlink-"));
    const root = join(base, "notes.rnd");
    let at = 0;
    const created = createReknownPackage(root, "Notes", ["{<Safe note.>}\n"], () => IDS[at++]!);
    if (!created.ok) throw new Error(created.message);
    const member = created.value.members[0]!.absolutePath;
    const outside = join(base, "outside.rn");
    writeFileSync(outside, "{<Outside note.>}\n");
    unlinkSync(member);
    symlinkSync(outside, member);
    expect(readReknownPackage(root).ok).toBe(false);
  });

  test("duplicate UUIDs and generation collisions never swap the package pointer", () => {
    const base = mkdtempSync(join(tmpdir(), "rnd-collision-"));
    const duplicateRoot = join(base, "duplicate.rnd");
    let calls = 0;
    const duplicate = createReknownPackage(duplicateRoot, "Duplicate", ["{<One.>}\n", "{<Two.>}\n"], () => calls++ < 2 ? IDS[calls - 1]! : IDS[2]!);
    expect(duplicate.ok).toBe(false);
    expect(existsSync(duplicateRoot)).toBe(false);

    const root = join(base, "stable.rnd");
    let at = 0;
    const created = createReknownPackage(root, "Stable", ["{<Before.>}\n"], () => IDS[at++]!);
    if (!created.ok) throw new Error(created.message);
    const manifestPath = join(root, "reknown-package.json");
    const beforePointer = readFileSync(manifestPath, "utf8");
    const collision = saveReknownProjection(root, projectionForPackage(created.value).text.replace("Before.", "After."), () => created.value.generation.generationId);
    expect(collision.ok).toBe(false);
    expect(readFileSync(manifestPath, "utf8")).toBe(beforePointer);
  });

  test("a new generation reports changed members separately from its complete member set", () => {
    const root = join(mkdtempSync(join(tmpdir(), "rnd-complete-generation-")), "complete.rnd");
    let at = 0;
    const created = createReknownPackage(root, "Complete", ["{<First.>}\n", "{<Second.>}\n"], () => IDS[at++]!);
    if (!created.ok) throw new Error(created.message);
    const projection = projectionForPackage(created.value);
    const changed = saveReknownProjection(root, projection.text.replace("First.", "First revised."), () => IDS[at++]!);
    if (!changed.ok) throw new Error(changed.message);
    expect(changed.value.changedMembers).toHaveLength(1);
    expect(changed.value.generationMembers).toHaveLength(2);
    expect(changed.value.generationMembers.every((member) => existsSync(member.absolutePath))).toBe(true);
  });
});
