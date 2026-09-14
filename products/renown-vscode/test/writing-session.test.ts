import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, readdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WritingSession, WritingSessionStore, p95UpperBound, recordTiming, renderWritingReport, writingPriorities } from "../src/writing-session.js";

describe("local writing evidence", () => {
  test("counts editing without retaining manuscript text, paths, or inferred word error rates", () => {
    const session = new WritingSession("build-a", 300_000, 1_000, "fluid-voice");
    session.changed([{ rangeLength: 9, text: "A secret manuscript sentence." }], 1);
    session.friction("annotations", 1_500);
    session.metric({ kind: "sign", outcome: "teaching-rejected" });
    const snapshot = session.snapshot(2_000);
    expect(snapshot.editorChanges).toBe(1);
    expect(snapshot.undoEvents).toBe(1);
    expect(snapshot.removedCharacters).toBe(9);
    expect(snapshot.insertedCharacters).toBe(29);
    expect(snapshot.inputSource).toBe("fluid-voice");
    expect(snapshot.recentFriction).toEqual([{ kind: "annotations", elapsedMs: 500 }]);
    expect(JSON.stringify(snapshot)).not.toContain("secret");
    expect(renderWritingReport(snapshot)).not.toContain("secret");
    expect(renderWritingReport(snapshot)).toContain("not an inferred word-error rate");
    expect(writingPriorities(snapshot).join(" ")).toContain("held-out takes");
  });

  test("timing histograms stay bounded and disclose the p95 approximation and sample count", () => {
    const session = new WritingSession("build", 0, 0);
    for (let i = 0; i < 10_000; i++) session.metric({ kind: "speech", outcome: "applied", latencyMs: 40 });
    recordTiming(session.value.speechLatency, Number.NaN);
    recordTiming(session.value.speechLatency, -10);
    expect(session.value.speechLatency.count).toBe(10_000);
    expect(session.value.speechLatency.buckets).toHaveLength(10);
    expect(p95UpperBound(session.value.speechLatency)).toBe(50);
    expect(renderWritingReport(session.snapshot(5_000))).toContain("histogram bound; 10000 samples");
    expect(p95UpperBound(session.value.signLatency)).toBeNull();
  });

  test("friction storage is bounded while lifetime totals remain exact", () => {
    const session = new WritingSession("build", 0, 0);
    for (let i = 0; i < 1_000; i++) session.friction("words", i);
    expect(session.value.recentFriction).toHaveLength(64);
    expect(session.value.friction.words).toBe(1_000);
    expect(session.value.recentFriction[0]?.elapsedMs).toBe(936);
  });

  test("stopped sessions freeze and snapshots cannot mutate live evidence", () => {
    const session = new WritingSession("build", 0, 1_000);
    const copy = session.snapshot(1_100);
    copy.speech.applied = 900;
    session.stop("document-closed", 2_000);
    session.changed([{ rangeLength: 0, text: "ignored" }]);
    session.metric({ kind: "speech", outcome: "applied", latencyMs: 5 });
    session.friction("words");
    expect(session.snapshot(9_000)).toMatchObject({ elapsedMs: 1_000, editorChanges: 0, speech: { applied: 0 }, friction: { words: 0 } });
  });

  test("rapid snapshot writes retain the final session and independently readable Renown report", async () => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), "renown-writing-")));
    const store = new WritingSessionStore(directory);
    const session = new WritingSession("build-a", 0, 1_000);
    const writes: Promise<void>[] = [];
    for (let i = 0; i < 100; i++) {
      session.changed([{ rangeLength: 0, text: "private" }]);
      writes.push(store.save(session.snapshot(1_000 + i)));
    }
    writes.push(store.save(session.stop("stopped", 3_000)));
    await Promise.all(writes);
    await store.flush();
    const saved = JSON.parse(readFileSync(join(directory, `${session.value.sessionId}.json`), "utf8"));
    expect(saved).toMatchObject({ status: "stopped", editorChanges: 100 });
    expect(readdirSync(directory).sort()).toEqual([`${session.value.sessionId}.json`, `${session.value.sessionId}.rn`]);
    expect(readFileSync(join(directory, `${session.value.sessionId}.rn`), "utf8")).toContain("^next-experiment");
  });

  test("a symlinked storage directory is rejected before writing a report", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "renown-writing-link-")));
    const destination = realpathSync(mkdtempSync(join(tmpdir(), "renown-writing-destination-")));
    symlinkSync(destination, join(root, "sessions"));
    const store = new WritingSessionStore(join(root, "sessions"));
    await expect(store.save(new WritingSession("build", 0).snapshot())).rejects.toThrow("symlink");
    expect(readdirSync(destination)).toEqual([]);
  });
});
