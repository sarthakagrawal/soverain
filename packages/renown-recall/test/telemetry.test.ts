/**
 * {<Telemetry ledger + summary tests: append is single-line and non-throwing,
 * read tolerates torn lines, and the summary answers "what is each lane finding
 * and how useful is it" over hand-built events with known set relationships.
 * ^contract>}
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  appendRetrievalEvent,
  ledgerPath,
  readRetrievalEvents,
  summarizeRetrieval,
  type RetrievalEvent,
} from "../src/telemetry.ts";

function event(over: Partial<RetrievalEvent>): RetrievalEvent {
  return {
    ts: "2026-08-28T00:00:00Z",
    task: "unattributed",
    query: "q",
    grepPattern: "q",
    corpusRoot: ".",
    grep: { count: 0, ms: 1, paths: [] },
    structured: { count: 0, ms: 1, paths: [] },
    onlyGrep: [],
    onlyStructured: [],
    both: [],
    overlap: 1,
    ...over,
  };
}

describe("ledgerPath", () => {
  test("honours the override, else the git-ignored default", () => {
    expect(ledgerPath({ SOVERAIN_RETRIEVAL_LEDGER: "/tmp/x.jsonl" })).toBe("/tmp/x.jsonl");
    expect(ledgerPath({})).toBe("fleet/.local/retrieval-telemetry.jsonl");
  });
});

describe("append + read round-trip", () => {
  test("append writes exactly one line and read parses it back", () => {
    const dir = mkdtempSync(join(tmpdir(), "telemetry-"));
    const path = join(dir, "ledger.jsonl");
    const env = { SOVERAIN_RETRIEVAL_LEDGER: path };
    const a = appendRetrievalEvent(event({ task: "alpha" }), env);
    const b = appendRetrievalEvent(event({ task: "beta" }), env);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(readFileSync(path, "utf8").trim().split("\n")).toHaveLength(2);
    const events = readRetrievalEvents(path);
    expect(events.map((e) => e.task)).toEqual(["alpha", "beta"]);
  });

  test("a torn final line is skipped, not fatal", () => {
    const dir = mkdtempSync(join(tmpdir(), "telemetry-"));
    const path = join(dir, "ledger.jsonl");
    writeFileSync(path, `${JSON.stringify(event({ task: "ok" }))}\n{"partial":`, "utf8");
    const events = readRetrievalEvents(path);
    expect(events).toHaveLength(1);
    expect(events[0]?.task).toBe("ok");
  });

  test("reading a missing ledger yields no events", () => {
    expect(readRetrievalEvents(join(tmpdir(), "does-not-exist-xyzzy.jsonl"))).toEqual([]);
  });
});

describe("summarizeRetrieval", () => {
  const now = () => "2026-08-28T12:00:00Z";

  test("counts where each lane added a file the other missed, per task", () => {
    const events: RetrievalEvent[] = [
      // structured found a file grep missed
      event({
        task: "wire-auth",
        grep: { count: 1, ms: 5, paths: ["a.ts"] },
        structured: { count: 2, ms: 10, paths: ["a.ts", "b.ts"] },
        both: ["a.ts"],
        onlyStructured: ["b.ts"],
        overlap: 0.5,
      }),
      // grep found a file structured missed
      event({
        task: "wire-auth",
        grep: { count: 2, ms: 4, paths: ["a.ts", "c.ts"] },
        structured: { count: 1, ms: 9, paths: ["a.ts"] },
        both: ["a.ts"],
        onlyGrep: ["c.ts"],
        overlap: 0.5,
      }),
      // exact agreement
      event({
        task: "docs",
        grep: { count: 1, ms: 3, paths: ["d.ts"] },
        structured: { count: 1, ms: 8, paths: ["d.ts"] },
        both: ["d.ts"],
        overlap: 1,
      }),
    ];
    const s = summarizeRetrieval(events, now);
    expect(s.totalQueries).toBe(3);
    expect(s.attributedQueries).toBe(3);
    expect(s.usefulness.structuredAddedValueRate).toBeCloseTo(1 / 3, 3);
    expect(s.usefulness.grepAddedValueRate).toBeCloseTo(1 / 3, 3);
    expect(s.usefulness.agreedExactlyRate).toBeCloseTo(1 / 3, 3);
    const authTask = s.byTask.find((t) => t.task === "wire-auth");
    expect(authTask?.queries).toBe(2);
    expect(authTask?.structuredAddedFiles).toBe(1);
    expect(authTask?.grepAddedFiles).toBe(1);
  });

  test("unattributed queries are counted but not attributed", () => {
    const s = summarizeRetrieval([event({}), event({ task: "real" })], now);
    expect(s.totalQueries).toBe(2);
    expect(s.attributedQueries).toBe(1);
  });

  test("empty ledger summarizes to zeros without throwing", () => {
    const s = summarizeRetrieval([], now);
    expect(s.totalQueries).toBe(0);
    expect(s.usefulness.medianOverlap).toBe(0);
    expect(s.byTask).toEqual([]);
  });
});
