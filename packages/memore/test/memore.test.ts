import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileShelf, MemoryShelf } from "../../writ-core/src/shelf.ts";
import { keep, trackPath } from "../../writ-core/src/workspace.ts";
import { memoir, recallMemory, remember, renderMemoir } from "../src/memore.ts";

describe("memore now and novel", () => {
  test("canonicalizes semantically identical memory inputs", () => {
    const left = new MemoryShelf();
    const right = new MemoryShelf();
    const clock = new Date("2026-08-01T00:00:00Z");
    const leftPrior = remember(left, { agent: "EngineBuilder", kind: "thought", text: "prior" }, clock);
    const rightPrior = remember(right, { text: "prior", kind: "thought", agent: "EngineBuilder" }, clock);
    expect(rightPrior.versionId).toBe(leftPrior.versionId);
    const leftRecord = remember(left, {
      agent: "EngineBuilder",
      kind: "result",
      text: "ordered",
      influences: [{ memoryVersionId: leftPrior.versionId, materiality: ["1", "2"] }],
      narratives: [{ lesson: "lesson", reflections: [{ lesson: "reflection" }] }],
    }, clock);
    const rightRecord = remember(right, {
      text: "ordered",
      kind: "result",
      agent: "EngineBuilder",
      narratives: [{ reflections: [{ lesson: "reflection" }], lesson: "lesson" }],
      influences: [{ materiality: ["1", "2"], memoryVersionId: rightPrior.versionId }],
    }, clock);
    expect(rightRecord.versionId).toBe(leftRecord.versionId);
    expect(rightRecord.recordHead).toBe(leftRecord.recordHead);
    expect(recallMemory(left, leftRecord.versionId)?.memory.text).toBe("ordered");
  });

  test("rejects unresolved and malformed memory edges at the boundary", () => {
    const shelf = new MemoryShelf();
    const missing = "a".repeat(64) as never;
    expect(() => remember(shelf, { agent: "EngineBuilder", kind: "thought", text: "bad", concernedVersions: [missing] })).toThrow("unresolved");
    const prior = remember(shelf, { agent: "EngineBuilder", kind: "thought", text: "prior" }, new Date(0));
    expect(() => remember(shelf, {
      agent: "EngineBuilder",
      kind: "result",
      text: "bad materiality",
      influences: [{ memoryVersionId: prior.versionId, materiality: ["1", "0"] }],
    })).toThrow("denominator");
    expect(() => remember(shelf, { agent: "EngineBuilder", kind: "unknown" as never, text: "bad" })).toThrow("kind");
  });

  test("cuts one deterministic narrative order at a desk head or the whole version order", () => {
    const root = mkdtempSync(join(tmpdir(), "memore-workspace-"));
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "memore-shelf-")) });
    const desk = trackPath(shelf, root, "poetry");
    writeFileSync(join(root, "poem.txt"), "first\n");
    const first = keep(shelf, desk, "first", new Date("2026-08-01T00:00:00Z"));
    const firstFile = first.receipt?.files[0];
    if (firstFile === undefined) throw new Error("first file missing");
    remember(shelf, {
      agent: "EngineBuilder",
      kind: "result",
      text: "first result",
      concernedVersions: [firstFile.versionId],
      narratives: [{ lesson: "first lesson" }],
      occurredAt: "2026-08-01T01:00:00Z",
    }, new Date("2026-08-01T01:00:00Z"));

    writeFileSync(join(root, "poem.txt"), "second\n");
    const second = keep(shelf, desk, "second", new Date("2026-08-02T00:00:00Z"));
    const secondFile = second.receipt?.files[0];
    if (secondFile === undefined) throw new Error("second file missing");
    remember(shelf, {
      agent: "EngineBuilder",
      kind: "result",
      text: "second result",
      concernedVersions: [secondFile.versionId],
      narratives: [{ lesson: "second lesson", reflections: [{ lesson: "second reflection" }] }],
      occurredAt: "2026-08-02T01:00:00Z",
    }, new Date("2026-08-02T01:00:00Z"));

    const current = memoir(shelf, { agent: "EngineBuilder", now: "poetry" });
    expect(current.narratives.map((entry) => entry.lesson)).toEqual(["second lesson"]);
    const novel = memoir(shelf, { agent: "EngineBuilder", novel: true });
    expect(novel.narratives.map((entry) => entry.lesson).sort()).toEqual(["first lesson", "second lesson"]);
    const past = memoir(shelf, { agent: "EngineBuilder", now: "poetry", tide: new Date("2026-08-01T12:00:00Z") });
    expect(past.narratives.map((entry) => entry.lesson)).toEqual(["first lesson"]);
    const machineOne = memoir(new FileShelf({ root: shelf.root }), { agent: "EngineBuilder", now: "poetry", tide: new Date("2026-08-01T12:00:00Z") });
    const machineTwo = memoir(new FileShelf({ root: shelf.root }), { agent: "EngineBuilder", now: "poetry", tide: new Date("2026-08-01T12:00:00Z") });
    expect(renderMemoir(machineOne)).toBe(renderMemoir(machineTwo));
    expect(JSON.stringify(machineOne)).toBe(JSON.stringify(machineTwo));
    expect(renderMemoir(past)).toBe(renderMemoir(machineOne));
    expect(past.recordHead).not.toBeNull();
  });
});
