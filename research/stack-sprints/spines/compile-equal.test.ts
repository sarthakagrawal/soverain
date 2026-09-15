import { describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { appendReading, readReadings, summaryText } from "../harness/evidence.ts";
import { compileEqual } from "../../../scripts/compile-equal.ts";
import {
  CORE,
  PAIRS,
  coreDigest,
  judgePair,
  loadPairs,
  measure,
  report,
  type PairResult,
} from "./compile-equal.ts";

const REPO = resolve(import.meta.dir, "..", "..", "..");
const FIXTURES = join(REPO, "scripts", "fixtures", "compile-equal");
const NOW = "2026-09-12T21:00:00Z";

const rel = (name: string): string => join("scripts", "fixtures", "compile-equal", name);

function pairsFile(pairs: ReadonlyArray<{ annotated: string; source: string }>): string {
  const dir = mkdtempSync(join(tmpdir(), "ss-ce-pairs-"));
  const path = join(dir, "pairs.json");
  writeFileSync(path, JSON.stringify(pairs));
  return path;
}

describe("judgePair — the four verdicts, against the script's own fixtures", () => {
  test("handles at the head of every sequence are equal, and the detail is the shared digest", () => {
    const r = judgePair({ annotated: rel("annotated-head.rn"), source: rel("source.rn") }, REPO);
    expect(r.verdict).toBe("equal");
    expect(r.detail).toMatch(/^[0-9a-f]{64}$/);
  });

  test("a handle at the tail is a mismatch, and the detail carries both digests", () => {
    const r = judgePair({ annotated: rel("annotated-tail.rn"), source: rel("source.rn") }, REPO);
    expect(r.verdict).toBe("mismatch");
    const [annotated, source] = r.detail.split(" ");
    expect(annotated).toMatch(/^[0-9a-f]{64}$/);
    expect(source).toMatch(/^[0-9a-f]{64}$/);
    expect(annotated).not.toBe(source);
  });

  test("a stray delimiter is a diagnostics verdict carrying the checker's code", () => {
    const r = judgePair({ annotated: rel("stray-delimiter.txt"), source: rel("source.rn") }, REPO);
    expect(r.verdict).toBe("diagnostics");
    expect(r.detail).toContain("RN001");
  });

  test("a long valid checkout path retains the checker code within bounded evidence", () => {
    const directory = mkdtempSync(join(tmpdir(), "ss-ce-long-"));
    const filename = "stray-delimiter.txt";
    let fixture = directory;
    while (join(fixture, filename).length <= 200) {
      const remaining = 201 - join(fixture, filename).length;
      fixture = join(fixture, "x".repeat(Math.min(64, Math.max(1, remaining))));
    }
    mkdirSync(fixture, { recursive: true });
    const annotated = join(fixture, filename);
    const source = join(fixture, "source.rn");
    copyFileSync(join(FIXTURES, filename), annotated);
    copyFileSync(join(FIXTURES, "source.rn"), source);

    const direct = compileEqual(annotated, source);
    expect(direct.kind).toBe("diagnostics");
    if (direct.kind !== "diagnostics") return;
    expect(direct.lines[0]!.indexOf("RN001")).toBeGreaterThanOrEqual(200);

    const long = judgePair({ annotated, source }, REPO);
    const short = judgePair({ annotated: rel(filename), source: rel("source.rn") }, REPO);
    expect(long.verdict).toBe("diagnostics");
    expect(long.detail).toContain("RN001");
    expect(long.detail.length).toBeLessThanOrEqual(200);
    expect(long.detail).toBe(short.detail);
  });

  test("an absent source is unreadable, with a machine-independent detail", () => {
    const r = judgePair({ annotated: rel("annotated-head.rn"), source: "no/such/file.rn" }, REPO);
    expect(r.verdict).toBe("unreadable");
    expect(r.detail).toBe("a path could not be read on this machine");
    expect(r.source).toBe("no/such/file.rn"); // the DECLARED path, never the resolved one
  });

  test("the declared paths survive into the result, so two machines summarize identically", () => {
    const r = judgePair({ annotated: rel("annotated-head.rn"), source: rel("source.rn") }, REPO);
    expect(r.annotated).toBe(rel("annotated-head.rn"));
    expect(r.annotated.startsWith("/")).toBe(false);
  });
});

describe("report() — pure, no IO", () => {
  const equal: PairResult = { annotated: "a.rn", source: "b.rn", verdict: "equal", detail: "f".repeat(64) };

  test("every pair equal reports zero and the measured tag alone", () => {
    const r = report([equal], "core");
    expect(r.value).toBe(0);
    expect(r.evidence).toEqual(["measured"]);
    expect(r.summary["not-equal"]).toBe("none");
    expect(r.fields["pair-1"]).toContain("a.rn against b.rn: equal");
  });

  test("each way of failing raises its own tag, and all of them raise the number", () => {
    const r = report(
      [
        equal,
        { annotated: "m.rn", source: "b.rn", verdict: "mismatch", detail: "x y" },
        { annotated: "d.rn", source: "b.rn", verdict: "diagnostics", detail: "RN001" },
        { annotated: "u.rn", source: "b.rn", verdict: "unreadable", detail: "a path could not be read on this machine" },
      ],
      "core",
    );
    expect(r.value).toBe(3);
    expect(r.evidence.slice().sort()).toEqual([
      "diagnostics-present",
      "measured",
      "mismatch-present",
      "source-unreadable",
    ]);
    expect(r.fields.mismatched).toBe(1);
    expect(r.fields.failing).toBe(1);
    expect(r.fields.unreadable).toBe(1);
    expect(r.summary["not-equal"]).toBe("d.rn m.rn u.rn");
  });

  test("a blind instrument is told from a drifted annotation by the tags, never by the number", () => {
    const blind = report([{ annotated: "a.rn", source: "b.rn", verdict: "unreadable", detail: "a path could not be read on this machine" }], "core");
    const drifted = report([{ annotated: "a.rn", source: "b.rn", verdict: "mismatch", detail: "x y" }], "core");
    expect(blind.value).toBe(drifted.value);
    expect(blind.evidence).not.toEqual(drifted.evidence);
  });

  test("the summary carries no digest, so two runs over one state print the same bytes", () => {
    const first = report([equal], "core-one");
    const second = report([equal], "core-two");
    expect(summaryText(first)).toBe(summaryText(second));
    expect(first.inputsDigest).not.toBe(second.inputsDigest); // but the state is distinguishable
  });

  test("the comparison core's digest rides in the inputs digest, since sprint-core pins only the spine file", () => {
    expect(report([equal], "a").inputsDigest).not.toBe(report([equal], "b").inputsDigest);
    expect(report([equal], "a").fields["core-digest"]).toBe("a");
  });

  test("only the first ten pairs reach the fields", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...equal, annotated: `a${i}.rn` }));
    const r = report(many, "core");
    expect(r.fields["pair-10"]).toBeDefined();
    expect(r.fields["pair-11"]).toBeUndefined();
    expect(r.fields.pairs).toBe(12);
  });
});

describe("loadPairs", () => {
  test("a well-formed file loads", () => {
    const path = pairsFile([{ annotated: "a.rn", source: "b.rn" }]);
    expect(loadPairs(path)).toEqual([{ annotated: "a.rn", source: "b.rn" }]);
  });

  test("a file that is not an array is refused by name", () => {
    const dir = mkdtempSync(join(tmpdir(), "ss-ce-bad-"));
    const path = join(dir, "pairs.json");
    writeFileSync(path, JSON.stringify({ annotated: "a.rn" }));
    expect(() => loadPairs(path)).toThrow(/must hold a JSON array/);
  });

  test("an entry missing a path is refused by index", () => {
    const path = pairsFile([{ annotated: "a.rn" } as unknown as { annotated: string; source: string }]);
    expect(() => loadPairs(path)).toThrow(/entry 0/);
  });
});

describe("measure — the spine end to end", () => {
  test("--pairs points the spine at fixtures and the reading lands in the scratch ledger", () => {
    const ledger = join(mkdtempSync(join(tmpdir(), "ss-ce-ledger-")), "compile-equal.rn");
    const pairs = pairsFile([
      { annotated: rel("annotated-head.rn"), source: rel("source.rn") },
      { annotated: rel("annotated-tail.rn"), source: rel("source.rn") },
    ]);
    const r = measure({ root: REPO, ledger, now: NOW, json: false, rest: { pairs } });
    expect(r.value).toBe(1);
    expect(r.evidence.slice().sort()).toEqual(["measured", "mismatch-present"]);

    appendReading(ledger, r, NOW);
    const readings = readReadings(ledger);
    expect(readings.length).toBe(1);
    expect(readings[0]!.value).toBe(1);
    expect(readings[0]!.sprint).toBe("compile-equal");
  });

  test("an empty pair list fails loudly rather than reporting a clean zero", () => {
    const pairs = pairsFile([]);
    expect(() => measure({ root: REPO, ledger: null, now: NOW, json: false, rest: { pairs } })).toThrow(/nothing to compare/);
  });

  test("the declared pair list is one pair — layer zero against the file he wrote", () => {
    expect(PAIRS.length).toBe(1);
    expect(PAIRS[0]!.annotated).toBe("plans/d2f/layer0-his-words.rn");
  });

  test("coreDigest reads the comparison core this spine actually imports", () => {
    expect(CORE).toBe("scripts/compile-equal.ts");
    expect(coreDigest()).toMatch(/^[0-9a-f]{64}$/);
    expect(coreDigest(join(tmpdir(), "nowhere-at-all"))).toBe("none");
  });
});

describe("the fixtures are the case, and stay the case", () => {
  test("the source fixture still ends its first sequence in a trailing space", async () => {
    const text = await Bun.file(join(FIXTURES, "source.rn")).text();
    expect(text.split("\n")[0]).toBe("1. {<alpha beta >}");
  });
});
