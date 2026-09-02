import { describe, expect, test } from "bun:test";
import {
  apply,
  between,
  checkDeskInvariants,
  checkVersionInvariants,
  checkWritingInvariants,
  desk,
  ruleIdOf,
  versionIdOf,
  was,
  writing,
} from "@soverain/version-core";
import { MemoryShelf, type Shelf } from "@soverain/writ-core";

function keepWriting(shelf: Shelf, antecedent: ReturnType<typeof writing>["id"] | null, source: string) {
  const bytes = new TextEncoder().encode(source);
  const made = writing(antecedent, bytes);
  expect(shelf.putBytes(bytes)).toBe(made.contentId);
  expect(shelf.putVersion(made.version)).toBe(made.id);
  return made;
}

describe("version and shelf public contract", () => {
  test("the order and its delta reconstruct a desk head", () => {
    const shelf = new MemoryShelf();
    const first = keepWriting(shelf, null, "first");
    const second = keepWriting(shelf, first.id, "second");
    const ruleBytes = new TextEncoder().encode('{"pattern":"**"}');
    const rule = ruleIdOf(ruleBytes);
    shelf.putBytes(ruleBytes);
    const before = desk(null, rule, [first.id]);
    shelf.putVersion(before.version);
    expect(shelf.advance(rule, null, before.id)).toBe(true);
    const after = desk(before.id, rule, [second.id]);
    shelf.putVersion(after.version);
    expect(shelf.advance(rule, before.id, after.id)).toBe(true);

    expect(was(shelf, after.id)).toEqual([after.id, before.id]);
    expect(versionIdOf(apply(before.version, between(shelf, before.id, after.id)))).toBe(after.id);
    expect(checkVersionInvariants(shelf, [after.id])).toEqual({ ok: true, errors: [] });
    expect(checkDeskInvariants(shelf, [after.id])).toEqual({ ok: true, errors: [] });
    expect(checkWritingInvariants(shelf, [first.id, second.id])).toEqual({ ok: true, errors: [] });
  });
});
