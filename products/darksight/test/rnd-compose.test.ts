import { describe, expect, test } from "bun:test";

// @ts-expect-error JavaScript web module intentionally has no generated declarations.
import * as RndCompose from "../web/rnd-compose.js";

const { composeRequest, migrationViewModel } = RndCompose;
const corpus = { documents: [{ path: "a.rn", kind: "rn" }, { path: "notes/b.rn", kind: "rn" }, { path: "old.rnd", kind: "rnd" }] };

describe("Darksight Reknown-document composition", () => {
  test("builds create, ordered-adoption, and conversion requests", () => {
    expect(composeRequest("create", { targetPath: "notes/new", title: " New ", source: "{<One.>}" }, corpus)).toEqual({
      method: "rnd.create", path: "notes/new.rnd", params: { path: "notes/new.rnd", title: "New", sources: ["{<One.>}\n"] },
    });
    expect(composeRequest("adopt", { targetPath: "joined.rnd", title: "Joined", files: "notes/b.rn\na.rn\n" }, corpus)).toEqual({
      method: "rnd.adopt", path: "joined.rnd", params: { path: "joined.rnd", title: "Joined", files: ["notes/b.rn", "a.rn"] },
    });
    expect(composeRequest("convert", { targetPath: "made", title: "Made", sourcePath: "a.rn" }, corpus)).toEqual({
      method: "rnd.convert", path: "made.rnd", params: { sourcePath: "a.rn", targetPath: "made.rnd", title: "Made" },
    });
  });

  test("fails before RPC for unsafe paths, duplicate adoption, and hidden sources", () => {
    expect(() => composeRequest("create", { targetPath: "../escape", title: "Escape", source: "{<One.>}" }, corpus)).toThrow("stay inside");
    expect(() => composeRequest("adopt", { targetPath: "joined", title: "Joined", files: "a.rn\na.rn" }, corpus)).toThrow("only once");
    expect(() => composeRequest("convert", { targetPath: "made", title: "Made", sourcePath: "hidden.rn" }, corpus)).toThrow("visible .rn source");
  });

  test("preserves reviewed legacy recovery evidence", () => {
    expect(migrationViewModel({ migrated: false, previewToken: "review-1", preview: { title: "Old", recoveryPath: ".renown/migrations/old", members: [{ source: "one" }] } })).toMatchObject({ title: "Old", recoveryPath: ".renown/migrations/old", memberCount: 1, previewToken: "review-1" });
    expect(() => migrationViewModel({ migrated: false })).toThrow("invalid migration evidence");
  });
});
