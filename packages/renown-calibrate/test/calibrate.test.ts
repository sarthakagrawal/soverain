/**
 * Red-phase suite for packages/renown-calibrate/src/calibrate.ts — `renown
 * calibrate` over the JSONL form of renown-dataset/1.
 * Contract: specs/contracts/r2-interfaces.rn §3.1 (the co-written join per
 * declared proposition handle; resolved/conflicted/unresolved/nonBinary
 * partition; RC001/RC002; percent ÷ 100 declared and reported; interval/set
 * predictions and meta-tag placements excluded and counted; float64 metrics
 * accumulated in pinned (document, source_lo) order; reliability bins with
 * boundary-goes-upper; logLoss null + logLossInfinite on 0/1-wrong; ECE;
 * --group-by via the first child of the named meta-tag with the doctrine
 * lint; the FROZEN renown-calibrate/1 envelope; exits 0/1/2).
 * Fixture: conformance/fixtures/renown-calibrate/synthetic [ADR-0008] — the
 * planted literals' arithmetic is written out in the fixture prose.
 * The verb module exports run(argv, env) (r1 §2.1.2 in-package seam shape);
 * the pure surface is calibrate(rows, environment, options).
 *
 * Single subtask: 11 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRegistryEnvironment } from "@soverain/renown-index";
import * as M from "../src/calibrate.ts";

const CLI = fileURLToPath(new URL("../src/calibrate.ts", import.meta.url));
const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const SYNTHETIC = fileURLToPath(new URL("../../../conformance/fixtures/renown-calibrate/synthetic/", import.meta.url));

const scratch = mkdtempSync(join(tmpdir(), "rc-cal-driver-"));
const DRIVER = join(scratch, "driver.ts");
writeFileSync(
  DRIVER,
  `const m = await import(${JSON.stringify(CLI)});\nprocess.exit(await m.run(process.argv.slice(2), process.env));\n`,
);

/** Index + export the synthetic corpus once; every test reads the one dataset. */
function buildDataset() {
  const home = mkdtempSync(join(tmpdir(), "rc-cal-home-"));
  const db = join(home, "cal.db");
  const out = mkdtempSync(join(tmpdir(), "rc-cal-dataset-"));
  const index = spawnSync(process.execPath, [ROUTER, "index", SYNTHETIC, "--db", db], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  if (index.status !== 0) throw new Error(`synthetic corpus failed to index: ${index.stderr}`);
  const exported = spawnSync(process.execPath, [ROUTER, "export", "--out", out, "--root", SYNTHETIC, "--db", db], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  if (exported.status !== 0) throw new Error(`export failed: ${exported.stderr}`);
  return { home, dataset: out };
}
const built = buildDataset();

function run(args: readonly string[]) {
  const out = spawnSync(process.execPath, [DRIVER, ...args], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: built.home },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

const BASE = ["--dataset", built.dataset, "--root", SYNTHETIC, "--json"] as const;

interface Bin {
  lo: string;
  hi: string;
  n: number;
  meanPredicted: number;
  observed: number;
  belowFloor: boolean;
}
interface Envelope {
  ok: boolean;
  schema: string;
  dimension: string;
  outcome: string;
  encoding: string;
  propositions: { declared: number; resolved: number; unresolved: number; conflicted: number; nonBinary: number };
  samples: number;
  excluded: { nonScalarPredictions: number; metaTagUses: number };
  bins: readonly Bin[];
  brier: number;
  logLoss: number | null;
  logLossInfinite: number;
  ece: number;
  minBinN: number;
  groups: null | Record<string, { samples: number; brier: number }>;
  doctrineLint: null | { groupBy: string; missing: number; bare: number; multiChild: number };
}

function mainRun(): Envelope {
  const out = run(["--dimension", "confidence", "--outcome", "outcome", ...BASE]);
  expect(out.code).toBe(1); // below-floor bins + a conflicted proposition warn
  return JSON.parse(out.stdout.trim()) as Envelope;
}

/** Parsed JSONL rows for the pure surface. */
function datasetRows(): M.DatasetRows {
  const lines = (name: string): readonly Record<string, unknown>[] =>
    readFileSync(join(built.dataset, name), "utf8")
      .split("\n")
      .filter((l) => l.length > 0)
      .map((l) => JSON.parse(l) as Record<string, unknown>);
  return {
    documents: lines("documents.jsonl"),
    sequences: lines("sequences.jsonl"),
    occurrences: lines("occurrences.jsonl"),
    fullPairs: lines("full_pairs.jsonl"),
  } as never;
}

function fixtureEnvironment() {
  const outcome = loadRegistryEnvironment(SYNTHETIC, { SOVERAIN_HOME: mkdtempSync(join(tmpdir(), "rc-cal-envhome-")) });
  if (!outcome.ok) throw new Error("synthetic registry environment invalid");
  return outcome.environment;
}

describe("dataset and licensing gates (§3.1, RC001/RC002)", () => {
  test("a dataset directory without a renown-dataset/1 manifest is RC001, exit 2", () => {
    const empty = mkdtempSync(join(tmpdir(), "rc-cal-empty-"));
    const out = run(["--dimension", "confidence", "--outcome", "outcome", "--dataset", empty, "--root", SYNTHETIC, "--json"]);
    expect(out.code).toBe(2);
    expect(out.stdout + out.stderr).toContain("RC001");
  });

  test("calibration is licensed by the probability scale alone: ordinal and undeclared are RC002", () => {
    const ordinal = run(["--dimension", "salience", "--outcome", "outcome", ...BASE]);
    expect(ordinal.code).toBe(2);
    expect(ordinal.stdout + ordinal.stderr).toContain("RC002");
    const ghost = run(["--dimension", "ghost", "--outcome", "outcome", ...BASE]);
    expect(ghost.code).toBe(2);
  });
});

describe("the planted synthetic corpus (§3.1 — hand-computed literals)", () => {
  test("the proposition partition and sample/exclusion counts are exact", () => {
    const envelope = mainRun();
    expect(envelope.schema).toBe("renown-calibrate/1");
    expect(envelope.encoding).toBe("unit");
    expect(envelope.propositions).toEqual({ declared: 7, resolved: 3, unresolved: 2, conflicted: 1, nonBinary: 1 });
    expect(envelope.samples).toBe(4);
    expect(envelope.excluded).toEqual({ nonScalarPredictions: 1, metaTagUses: 1 });
  });

  test("Brier = 0.54/4 = 0.135 over the four scoring samples", () => {
    expect(mainRun().brier).toBeCloseTo(0.135, 12);
  });

  test("log loss = -(ln 0.8 + ln 0.6 + ln 0.7 + ln 0.5)/4 with zero infinite terms", () => {
    const envelope = mainRun();
    expect(envelope.logLoss).not.toBeNull();
    expect(envelope.logLoss!).toBeCloseTo(0.4459478248947195, 12);
    expect(envelope.logLossInfinite).toBe(0);
  });

  test("ECE = 1.4/4 = 0.35; ten decimal-string bins; each occupied bin has n = 1 and is belowFloor", () => {
    const envelope = mainRun();
    expect(envelope.ece).toBeCloseTo(0.35, 12);
    expect(envelope.minBinN).toBe(10);
    expect(envelope.bins.length).toBe(10);
    expect(envelope.bins[0]!.lo).toBe("0");
    expect(envelope.bins[0]!.hi).toBe("0.1");
    expect(envelope.bins[9]!.hi).toBe("1");
    const occupied = envelope.bins.filter((b) => b.n > 0);
    expect(occupied.length).toBe(4);
    for (const bin of occupied) {
      expect(bin.n).toBe(1);
      expect(bin.belowFloor).toBe(true);
    }
    const byLo = new Map(envelope.bins.map((b) => [b.lo, b]));
    expect(byLo.get("0.3")!.n).toBe(1);
    expect(byLo.get("0.3")!.observed).toBeCloseTo(0, 12);
    expect(byLo.get("0.8")!.observed).toBeCloseTo(1, 12);
    // Excluded predictions occupy no bin: delta 0.7, epsilon 0.4, zeta 0.9 never score.
    expect(byLo.get("0.7")!.n).toBe(0);
    expect(byLo.get("0.4")!.n).toBe(0);
    expect(byLo.get("0.9")!.n).toBe(0);
  });

  test("the percent-encoded dimension divides by 100, reports the encoding, and nulls the infinite log loss", () => {
    const out = run(["--dimension", "certainty", "--outcome", "outcome", ...BASE]);
    expect(out.code).toBe(1);
    const envelope = JSON.parse(out.stdout.trim()) as Envelope;
    expect(envelope.encoding).toBe("percent");
    expect(envelope.samples).toBe(2);
    expect(envelope.brier).toBeCloseTo(0.52, 12);
    expect(envelope.logLoss).toBeNull();
    expect(envelope.logLossInfinite).toBe(1);
    expect(envelope.ece).toBeCloseTo(0.6, 12);
  });

  test("--group-by judge groups by the meta-tag's first child and lints the doctrine", () => {
    const out = run(["--dimension", "confidence", "--outcome", "outcome", "--group-by", "judge", ...BASE]);
    expect(out.code).toBe(1);
    const envelope = JSON.parse(out.stdout.trim()) as Envelope;
    expect(envelope.groups).not.toBeNull();
    const groups = envelope.groups!;
    expect(groups["model-x"]!.samples).toBe(2);
    expect(groups["model-x"]!.brier).toBeCloseTo(0.065, 12);
    expect(groups["model-y"]!.samples).toBe(1);
    expect(groups["model-y"]!.brier).toBeCloseTo(0.16, 12);
    expect(groups["(ungrouped)"]!.samples).toBe(1);
    expect(groups["(ungrouped)"]!.brier).toBeCloseTo(0.25, 12);
    expect(envelope.doctrineLint).toEqual({ groupBy: "judge", missing: 1, bare: 0, multiChild: 0 });
  });
});

describe("the pure library surface (§3.1)", () => {
  test("calibrate(rows, environment, options) reproduces the CLI numbers", () => {
    const outcome = M.calibrate(datasetRows(), fixtureEnvironment(), { dimension: "confidence", outcome: "outcome" } as never);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const result = outcome as unknown as { result: { samples: number; brier: number } };
    expect(result.result.samples).toBe(4);
    expect(result.result.brier).toBeCloseTo(0.135, 12);
  });

  test("boundary values go to the upper bin under a custom --bins width", () => {
    const outcome = M.calibrate(datasetRows(), fixtureEnvironment(), { dimension: "confidence", outcome: "outcome", bins: 5 } as never);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const bins = (outcome as unknown as { result: { bins: readonly Bin[] } }).result.bins;
    expect(bins.length).toBe(5);
    // 0.6 and 0.8 sit on bin boundaries and land in their upper bins.
    const byLo = new Map(bins.map((b) => [b.lo, b]));
    expect(byLo.get("0.6")!.n).toBe(1);
    expect(byLo.get("0.8")!.n).toBe(1);
    expect(byLo.get("0.2")!.n).toBe(1); // 0.3
    expect(byLo.get("0.4")!.n).toBe(1); // 0.5
  });

  test("determinism: permuting the input rows changes nothing — samples sort by (document, source_lo)", () => {
    const rows = datasetRows();
    const reversed = {
      documents: [...rows.documents].reverse(),
      sequences: [...rows.sequences].reverse(),
      occurrences: [...rows.occurrences].reverse(),
      fullPairs: [...rows.fullPairs].reverse(),
    } as never;
    const straight = M.calibrate(rows, fixtureEnvironment(), { dimension: "confidence", outcome: "outcome" } as never);
    const shuffled = M.calibrate(reversed, fixtureEnvironment(), { dimension: "confidence", outcome: "outcome" } as never);
    expect(JSON.stringify(shuffled)).toBe(JSON.stringify(straight));
  });
});

describe("malformed dataset rows — stream gate F3 rider", () => {
  test("a JSONL row with a wrong-typed field is an RC001 refusal, never undefined join behavior", () => {
    // The §5 error table's RC001 wording names the manifest and missing
    // tables; a wrong-TYPED row field is the same class — "dataset
    // missing/invalid" — and RC001 is the closest code the table implies
    // (flagged: the table has no dedicated row-shape code; RC005 "internal
    // invariant violation" would misattribute an input fault to the tool).
    // Today toOccRow casts blindly (`row.source_lo as number`), so a string
    // source_lo flows NaN into the pinned (document, source_lo) accumulation
    // order — silently undefined behavior instead of a refusal.
    const corrupted = mkdtempSync(join(tmpdir(), "rc-cal-corrupt-"));
    for (const name of ["manifest.json", "documents.jsonl", "sequences.jsonl", "occurrences.jsonl", "full_pairs.jsonl"]) {
      writeFileSync(join(corrupted, name), readFileSync(join(built.dataset, name), "utf8"));
    }
    const lines = readFileSync(join(corrupted, "occurrences.jsonl"), "utf8").split("\n").filter((l) => l.length > 0);
    const row = JSON.parse(lines[0]!) as Record<string, unknown>;
    row["source_lo"] = "not-a-number";
    lines[0] = JSON.stringify(row);
    writeFileSync(join(corrupted, "occurrences.jsonl"), `${lines.join("\n")}\n`);

    const out = run(["--dimension", "confidence", "--outcome", "outcome", "--dataset", corrupted, "--root", SYNTHETIC, "--json"]);
    expect(out.code).toBe(2);
    expect(out.stdout + out.stderr).toContain("RC001");
  });
});
