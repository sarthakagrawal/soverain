/**
 * {<dualsearch integration: over a tiny real corpus, the paired lane computes
 * the onlyGrep / onlyStructured / both partition correctly and writes exactly
 * one telemetry line. The corpus is built so grep (literal text) and structured
 * (rag vocabulary) find OVERLAPPING-but-different sets — the property the whole
 * mechanism exists to observe. ^contract>}
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { dualSearch } from "../src/dualsearch.ts";
import { readRetrievalEvents } from "../src/telemetry.ts";

function stageCorpus(): { repo: string; ledger: string; env: Record<string, string | undefined> } {
  const repo = mkdtempSync(join(tmpdir(), "dualsearch-"));
  const docs = join(repo, "docs");
  mkdirSync(docs, { recursive: true });
  // a.rn: carries the ^decision rag AND the literal word "widget".
  writeFileSync(join(docs, "a.rn"), "# A\n\n{<the widget choice ^decision>}\n", "utf8");
  // b.rn: carries ^decision but NOT the literal "widget".
  writeFileSync(join(docs, "b.rn"), "# B\n\n{<a second call ^decision>}\n", "utf8");
  // c.rn: has the literal "widget" but no rag at all.
  writeFileSync(join(docs, "c.rn"), "# C\n\nplain widget prose, no sequence.\n", "utf8");
  const ledger = join(repo, "ledger.jsonl");
  const env = { ...process.env, SOVERAIN_RETRIEVAL_LEDGER: ledger, SOVERAIN_HOME: repo };
  return { repo, ledger, env };
}

describe("dualSearch", () => {
  test("partitions grep vs structured results and logs one telemetry line", () => {
    const { repo, ledger, env } = stageCorpus();
    const result = dualSearch({
      query: "decision",
      grepPattern: "widget",
      corpusRoot: "docs",
      grepPaths: ["docs"],
      task: "unit-test",
      repoRoot: repo,
      env,
      now: () => "2026-08-28T00:00:00Z",
    });

    const e = result.event;
    // grep (literal "widget") finds a and c; structured (^decision) finds a and b.
    expect(new Set(e.grep.paths)).toEqual(new Set(["docs/a.rn", "docs/c.rn"]));
    expect(new Set(e.structured.paths)).toEqual(new Set(["docs/a.rn", "docs/b.rn"]));
    expect(e.both).toEqual(["docs/a.rn"]);
    expect(e.onlyGrep).toEqual(["docs/c.rn"]);
    expect(e.onlyStructured).toEqual(["docs/b.rn"]);
    // The overlap is the ledger's only similarity number and the one the
    // retrieval report's medianOverlap is computed from, so it is pinned to a
    // hand-computed value rather than left to whatever jaccard() returns:
    // |{a}| / |{a,b,c}| = 1/3. Without this line a jaccard that always returns
    // zero ships silently into every telemetry line.
    expect(e.overlap).toBeCloseTo(1 / 3, 3);
    expect(e.task).toBe("unit-test");
    expect(result.recorded).toBe(true);

    // Exactly one durable line, matching the returned event.
    const events = readRetrievalEvents(ledger);
    expect(events).toHaveLength(1);
    expect(events[0]?.onlyStructured).toEqual(["docs/b.rn"]);
  });
});
