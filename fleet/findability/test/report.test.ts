import { describe, expect, test } from "bun:test";
import type { FindabilityKind } from "../bank.ts";
import { renderReport } from "../report.ts";
import type { BenchmarkResult, FinderModel, ItemResult } from "../run.ts";

function item(id: string, kind: FindabilityKind, exactHit: boolean): ItemResult {
  return {
    id,
    kind,
    question: `${id}?`,
    answerPath: `${id}.rn`,
    answerAnchor: id,
    returnedPath: exactHit ? `${id}.rn` : `miss-${id}.rn`,
    returnedAnchor: exactHit ? id : "miss",
    exactHit,
    nearHit: false,
    anchorHit: exactHit,
    seconds: 0.1,
    stdoutBytes: 10,
    exitCode: 0,
    stderr: "",
  };
}

function result(model: FinderModel, items: readonly ItemResult[]): BenchmarkResult {
  return {
    schema: "soverain/findability-result@1",
    model,
    finder: "fixture",
    bank: "/repo/questions.rn",
    bankDigest: "a".repeat(64),
    worktree: "/repo",
    worktreeCommit: "b".repeat(40),
    startedAt: "2026-09-12T00:00:00.000Z",
    finishedAt: "2026-09-12T00:00:01.000Z",
    items,
    totals: {
      items: items.length,
      exactHits: items.filter((entry) => entry.exactHit).length,
      nearHits: 0,
      anchorHits: items.filter((entry) => entry.anchorHit).length,
      exactRate: 0,
      nearRate: 0,
      anchorRate: 0,
      seconds: 0,
      stdoutBytes: 0,
      byKind: {} as BenchmarkResult["totals"]["byKind"],
    },
  };
}

describe("findability report", () => {
  test("renders per-kind rates, misses, and a two-result delta", () => {
    const first = result("haiku", [item("a", "entry", true), item("b", "entry", false), item("c", "tool", false)]);
    const second = result("sonnet", [item("a", "entry", true), item("b", "entry", true), item("c", "tool", false)]);
    const rendered = renderReport(first, second);
    expect(rendered).toContain("| overall | 3/3 | 33.3% | 66.7% | +33.3 pp |");
    expect(rendered).toContain("## Misses — A");
    expect(rendered).toContain("| b | entry | b.rn | miss-b.rn |");
    expect(rendered).toContain("## Misses — B");
  });
});
