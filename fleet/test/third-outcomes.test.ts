/**
 * Tests for fleet/src/third-outcomes.ts — Track G of
 * plans/PLAN_portrait-one-shot_20260902.rn.
 *
 * {<The most important test here is not any single probe's result — it is
 * "the checked-in third-outcomes.rn is not stale relative to live probes":
 * it runs every real probe against the real tree and demands that the
 * authored `status:` line in third-outcomes.rn (repo root) still agrees.
 * That test needs no count hardcoded anywhere and needs no update when the
 * tree's true state doesn't change; it only needs updating (by updating
 * third-outcomes.rn, never this file) the day some outcome's live truth
 * actually moves — the same self-maintaining shape as the README ratchet in
 * scripts/readme-executes.test.ts. ^decision ^why>}
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  evaluateOutcomes,
  parseOutcomesFile,
  renderTable,
  run,
  type OutcomeRecord,
} from "../src/third-outcomes.ts";
import { REPO_ROOT } from "../src/util.ts";

function record(overrides: Partial<OutcomeRecord> = {}): OutcomeRecord {
  return {
    id: "fixture-outcome",
    promise: "the fixture promises X",
    reality: "the fixture reality is Y",
    probeDescription: "a fixture probe",
    status: "confirmed",
    since: "2026-01-01",
    ...overrides,
  };
}

// ─── parseOutcomesFile ──────────────────────────────────────────────────────

describe("parseOutcomesFile", () => {
  const fixture = [
    "#!renown/1.1",
    "# Fixture census",
    "",
    "Some prose introducing the census, no sequences here.",
    "",
    "{<record: third-outcome",
    "schema: soverain/third-outcome@1",
    "id: fixture-one",
    "promise: the readme promises X",
    "reality: the tree does Y instead",
    "probe: does the fixture thing exist",
    "status: confirmed",
    "since: 2026-01-01",
    "^third-outcome ^confirmed>}",
    "",
    "{<record: third-outcome",
    "schema: soverain/third-outcome@1",
    "id: fixture-two",
    "promise: the readme promises Z",
    "reality: the tree does Z too, actually",
    "probe: check Z",
    "status: not-reproduced",
    "since: 2026-01-02",
    "^third-outcome ^not-reproduced>}",
    "",
    "{<This is a plain trailing note, not a third-outcome record, and must be skipped. ^hazard>}",
    "",
  ].join("\n");

  test("extracts every third-outcome record with all its fields", () => {
    const records = parseOutcomesFile(fixture);
    expect(records).toHaveLength(2);
    expect(records[0]).toEqual({
      id: "fixture-one",
      promise: "the readme promises X",
      reality: "the tree does Y instead",
      probeDescription: "does the fixture thing exist",
      status: "confirmed",
      since: "2026-01-01",
    });
    expect(records[1]?.id).toBe("fixture-two");
    expect(records[1]?.status).toBe("not-reproduced");
  });

  test("skips a top-level sequence that is not a third-outcome record", () => {
    const records = parseOutcomesFile(fixture);
    expect(records.some((r) => (r as unknown as { id: string }).id === undefined)).toBe(false);
  });

  test("throws on a record missing a required field", () => {
    const broken = ["{<record: third-outcome", "schema: soverain/third-outcome@1", "id: broken", "^third-outcome>}"].join("\n");
    expect(() => parseOutcomesFile(broken)).toThrow(/missing field/);
  });

  test("throws on an unknown status value", () => {
    const broken = [
      "{<record: third-outcome",
      "id: broken",
      "promise: p",
      "reality: r",
      "probe: pr",
      "status: maybe",
      "since: 2026-01-01",
      "^third-outcome>}",
    ].join("\n");
    expect(() => parseOutcomesFile(broken)).toThrow(/unknown status/);
  });

  test("throws on a malformed (nested or unclosed) sequence", () => {
    const broken = "{<record: third-outcome {<nested>} id: x ^third-outcome>}";
    expect(() => parseOutcomesFile(broken)).toThrow();
  });

  test("a document with zero records returns an empty list without throwing", () => {
    expect(parseOutcomesFile("# just a heading\n\nplain prose, no sequences.\n")).toEqual([]);
  });
});

// ─── evaluateOutcomes ───────────────────────────────────────────────────────

describe("evaluateOutcomes", () => {
  test("an id with no registered probe reports probeOk: false and is flagged stale", async () => {
    const [verdict] = await evaluateOutcomes([record({ id: "no-such-probe", status: "not-reproduced" })]);
    expect(verdict?.probeOk).toBe(false);
    expect(verdict?.probeDetail).toContain("no probe implementation is registered");
    expect(verdict?.liveStatus).toBe("confirmed");
    expect(verdict?.matchesAuthored).toBe(false); // authored "not-reproduced" (clear) but live is confirmed
  });

  test("memore-not-on-main is deterministic and platform-independent: confirmed", async () => {
    const [verdict] = await evaluateOutcomes([record({ id: "memore-not-on-main", status: "confirmed" })]);
    expect(verdict?.probeOk).toBe(false);
    expect(verdict?.liveStatus).toBe("confirmed");
    expect(verdict?.matchesAuthored).toBe(true);
    expect(verdict?.probeDetail).toContain("packages/memore");
  });

  test("relevance-unexported is deterministic and platform-independent: confirmed", async () => {
    const [verdict] = await evaluateOutcomes([record({ id: "relevance-unexported", status: "confirmed" })]);
    expect(verdict?.probeOk).toBe(false);
    expect(verdict?.matchesAuthored).toBe(true);
  });

  test("whole-file-sequences-rnl01 is deterministic and platform-independent: not reproduced (probe passes)", async () => {
    const [verdict] = await evaluateOutcomes([record({ id: "whole-file-sequences-rnl01", status: "not-reproduced" })]);
    expect(verdict?.probeOk).toBe(true);
    expect(verdict?.liveStatus).toBe("clear");
    expect(verdict?.matchesAuthored).toBe(true);
    expect(verdict?.probeDetail).toContain("RNL01");
  });

  test("readme-code-compiles reads the checked-in report and is internally consistent with it", async () => {
    const reportPath = join(REPO_ROOT, "scripts", "readme-executes.report.json");
    const report = JSON.parse(readFileSync(reportPath, "utf8")) as { execution: { fail: number } };
    const [verdict] = await evaluateOutcomes([record({ id: "readme-code-compiles", status: "confirmed" })]);
    expect(verdict?.probeOk).toBe(report.execution.fail === 0);
  });

  test("advisory-containment-macos matches this machine's own detectNativeTools() result", async () => {
    const [verdict] = await evaluateOutcomes([record({ id: "advisory-containment-macos", status: "confirmed" })]);
    if (process.platform === "darwin") {
      expect(verdict?.probeOk).toBe(false);
      expect(verdict?.matchesAuthored).toBe(true);
    } else {
      // Elsewhere, native containment tooling may or may not be present; only demand the shape is honest.
      expect(typeof verdict?.probeOk).toBe("boolean");
    }
    expect(verdict?.probeDetail.length).toBeGreaterThan(0);
  });
});

// ─── renderTable ────────────────────────────────────────────────────────────

describe("renderTable", () => {
  test("marks a passing probe PASS and a failing probe FAIL, and totals the count", () => {
    const text = renderTable([
      { ...record({ id: "a" }), probeOk: false, probeDetail: "d1", liveStatus: "confirmed", matchesAuthored: true },
      { ...record({ id: "b", status: "not-reproduced" }), probeOk: true, probeDetail: "d2", liveStatus: "clear", matchesAuthored: true },
    ]);
    expect(text).toContain("FAIL  a");
    expect(text).toContain("PASS  b");
    expect(text).toContain("count: 1 of 2");
    expect(text).not.toContain("STALE");
  });

  test("flags a stale record when the authored status disagrees with the live probe", () => {
    const text = renderTable([
      { ...record({ id: "a", status: "resolved" }), probeOk: false, probeDetail: "d1", liveStatus: "confirmed", matchesAuthored: false },
    ]);
    expect(text).toContain("STALE");
    expect(text).toContain('third-outcomes.rn says "resolved"');
  });

  test("the census header names the release rule", () => {
    expect(renderTable([])).toContain("release rule: count must read 0");
    expect(renderTable([])).toContain("count: 0 of 0");
  });
});

// ─── run(argv) — the CLI shell ──────────────────────────────────────────────

type WritFn = typeof process.stdout.write;

async function captureStdio(fn: () => Promise<number>): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const outChunks: string[] = [];
  const errChunks: string[] = [];
  const realOut: WritFn = process.stdout.write.bind(process.stdout);
  const realErr: WritFn = process.stderr.write.bind(process.stderr);
  process.stdout.write = ((chunk: string) => {
    outChunks.push(String(chunk));
    return true;
  }) as WritFn;
  process.stderr.write = ((chunk: string) => {
    errChunks.push(String(chunk));
    return true;
  }) as WritFn;
  try {
    const exitCode = await fn();
    return { exitCode, stdout: outChunks.join(""), stderr: errChunks.join("") };
  } finally {
    process.stdout.write = realOut;
    process.stderr.write = realErr;
  }
}

describe("run(argv) against the real third-outcomes.rn", () => {
  test("--help prints usage and exits 0", async () => {
    const { exitCode, stdout } = await captureStdio(() => run(["--help"]));
    expect(exitCode).toBe(0);
    expect(stdout).toContain("fleet third-outcomes");
  });

  test("an unknown flag exits 2 and never runs a probe", async () => {
    const { exitCode, stderr } = await captureStdio(() => run(["--bogus"]));
    expect(exitCode).toBe(2);
    expect(stderr).toContain("unknown flag");
  });

  test("--json prints a machine-readable envelope with all five seeded outcomes and a matching count", async () => {
    const { exitCode, stdout } = await captureStdio(() => run(["--json"]));
    const parsed = JSON.parse(stdout) as { schema: string; count: number; outcomes: readonly { id: string; probeOk: boolean }[] };
    expect(parsed.schema).toBe("third-outcomes/1");
    expect(parsed.outcomes.map((o) => o.id).sort()).toEqual(
      [
        "advisory-containment-macos",
        "memore-not-on-main",
        "readme-code-compiles",
        "relevance-unexported",
        "whole-file-sequences-rnl01",
      ].sort(),
    );
    expect(parsed.count).toBe(parsed.outcomes.filter((o) => !o.probeOk).length);
    expect(exitCode).toBe(parsed.count > 0 ? 1 : 0);
  });

  test(
    "the checked-in third-outcomes.rn is not stale relative to live probes (the actual acceptance bar)",
    async () => {
      const source = readFileSync(join(REPO_ROOT, "third-outcomes.rn"), "utf8");
      const records = parseOutcomesFile(source);
      expect(records.length).toBeGreaterThanOrEqual(5);
      const verdicts = await evaluateOutcomes(records);
      const stale = verdicts.filter((v) => !v.matchesAuthored);
      if (stale.length > 0) {
        const detail = stale.map((v) => `${v.id}: authored "${v.status}" but live probe says ${v.liveStatus} — ${v.probeDetail}`).join("\n");
        throw new Error(`third-outcomes.rn is stale for ${stale.length} record(s):\n${detail}`);
      }
      expect(stale).toHaveLength(0);
    },
    30_000,
  );
});
