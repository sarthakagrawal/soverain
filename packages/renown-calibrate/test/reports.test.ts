/**
 * Red-phase suite for packages/renown-calibrate/src/reports.ts — `renown
 * report` (+ this task writes src/index.ts [ADR-0008], exposing runCli so the
 * frozen router's calibrate/pool/report delegation starts resolving).
 * Contract: specs/contracts/r2-interfaces.rn §3.3 (one FROZEN renown-report/1
 * envelope discriminated on "report"; review-queue's canned dangerous
 * quadrant with the pinned sort; unresolved-propositions partition incl.
 * unused; drift-segmented calibration consuming a renown-entities-report/1
 * envelope as a FILE — never the identity library — with RC004 on schema
 * mismatch and the pinned honest label when unsegmented), §5 (RC codes).
 * Fixtures: renown-calibrate/synthetic + segments-fixture.json [ADR-0008].
 *
 * Single subtask: 9 tests must pass.
 *
 * Stream gate F1 rider (author-path extension): one signed review-queue sort
 * vector over the pure reviewQueue() surface — salience decimals
 * ["-0.5","0.3","-2"] must order salience-descending [0.3, -0.5, -2]. The
 * queue's salience leg sorts numerically today and handles signs correctly;
 * the decimal-string comparator (reports.ts's compareDecimalStrings, shared
 * with pool.ts and sign-blind there) sits on the confidence tiebreak and the
 * --max-confidence filter of the same sort. This vector pins the signed
 * ordering law so the F1 fix — swapping the helpers to renown-core's
 * sign-correct compareDecimal — cannot regress the queue.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRegistryFile, mergeRegistryLayers } from "@soverain/renown-index";
import { reviewQueue } from "../src/reports.ts";

const PKG_INDEX = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const SYNTHETIC = fileURLToPath(new URL("../../../conformance/fixtures/renown-calibrate/synthetic/", import.meta.url));
const SEGMENTS = fileURLToPath(new URL("../../../conformance/fixtures/renown-calibrate/segments-fixture.json", import.meta.url));

const scratch = mkdtempSync(join(tmpdir(), "rc-rep-driver-"));
const DRIVER = join(scratch, "driver.ts");
// The driver goes through the package ROOT: this task owns index.ts, so the
// full runCli surface (calibrate | pool | report) must resolve from the root.
writeFileSync(
  DRIVER,
  `const m = await import(${JSON.stringify(PKG_INDEX)});\nprocess.exit(await m.runCli(process.argv.slice(2), process.env));\n`,
);

function buildDataset() {
  const home = mkdtempSync(join(tmpdir(), "rc-rep-home-"));
  const db = join(home, "rep.db");
  const out = mkdtempSync(join(tmpdir(), "rc-rep-dataset-"));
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
  const out = spawnSync(process.execPath, [DRIVER, "report", ...args], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: built.home },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

const BASE = ["--dataset", built.dataset, "--root", SYNTHETIC, "--json"] as const;

describe("review-queue (§3.3.1)", () => {
  test("the dangerous quadrant sorts (salience desc NULLS LAST, confidence asc, document, source_lo)", () => {
    const out = run(["review-queue", "--confidence-dimension", "confidence", "--salience-dimension", "salience", ...BASE]);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as {
      ok: boolean;
      schema: string;
      report: string;
      rows: readonly { confidence: number; salience: number | null; document: string }[];
    };
    expect(envelope.schema).toBe("renown-report/1");
    expect(envelope.report).toBe("review-queue");
    expect(envelope.rows.map((r) => [r.confidence, r.salience])).toEqual([
      [0.3, 90],
      [0.5, 20],
      [0.4, null],
    ] as never);
  });

  test("--max-confidence tightens the cut and percent encodings compare post-conversion", () => {
    const tightened = run(["review-queue", "--confidence-dimension", "confidence", "--max-confidence", "0.4", ...BASE]);
    expect(tightened.code).toBe(0);
    const rows = (JSON.parse(tightened.stdout.trim()) as { rows: readonly { confidence: number }[] }).rows;
    expect(rows.map((r) => r.confidence).sort()).toEqual([0.3, 0.4]);
    const percent = run(["review-queue", "--confidence-dimension", "certainty", ...BASE]);
    expect(percent.code).toBe(0);
    const percentRows = (JSON.parse(percent.stdout.trim()) as { rows: readonly { confidence: number }[] }).rows;
    // certainty0 → 0.0 ≤ 0.5 after the declared ÷100; certainty80 → 0.8 stays out.
    expect(percentRows.map((r) => r.confidence)).toEqual([0]);
  });
});

describe("unresolved-propositions (§3.3.2)", () => {
  test("declared propositions partition into unresolved, conflicted, and unused", () => {
    const out = run(["unresolved-propositions", ...BASE]);
    expect(out.code).toBe(1); // a conflicted proposition is a warning
    const envelope = JSON.parse(out.stdout.trim()) as {
      schema: string;
      report: string;
      unresolved: readonly string[];
      conflicted: readonly string[];
      unused: readonly string[];
    };
    expect(envelope.report).toBe("unresolved-propositions");
    expect(envelope.unresolved).toEqual(["prop_epsilon-waits"]);
    expect(envelope.conflicted).toEqual(["prop_delta-splits"]);
    expect(envelope.unused).toEqual(["prop_eta-rests"]);
  });
});

describe("calibration report (§3.3.3 — the envelope-decoupled identity join)", () => {
  test("without --segments: one plain block, segmentation none, and the pinned honest label", () => {
    const out = run(["calibration", "--dimension", "confidence", "--outcome", "outcome", ...BASE]);
    expect(out.code).toBe(1); // below-floor bins warn
    const envelope = JSON.parse(out.stdout.trim()) as {
      schema: string;
      report: string;
      segmentation: string;
      note: string;
      brier: number;
      samples: number;
    };
    expect(envelope.report).toBe("calibration");
    expect(envelope.segmentation).toBe("none");
    expect(envelope.note).toBe("no identity data supplied — plain calibration");
    expect(envelope.samples).toBe(4);
    expect(envelope.brier).toBeCloseTo(0.135, 12);
  });

  test("with the fixture segments file: per-(handle, class) metric blocks plus the unbound segment", () => {
    const out = run(["calibration", "--dimension", "confidence", "--outcome", "outcome", "--segments", SEGMENTS, ...BASE]);
    expect(out.code).toBe(1);
    const envelope = JSON.parse(out.stdout.trim()) as {
      segmentation: string;
      segments: readonly { handle: string | null; class: string | null; samples: number; brier: number | null }[];
    };
    expect(envelope.segmentation).toBe("identity-class");
    const v1 = envelope.segments.find((s) => s.handle === "prop_alpha-ships" && s.class === "def-v1")!;
    expect(v1.samples).toBe(1);
    expect(v1.brier).toBeCloseTo(0.04, 10);
    const v3 = envelope.segments.find((s) => s.handle === "prop_alpha-ships" && s.class === "def-v3")!;
    expect(v3.samples).toBe(1);
    expect(v3.brier).toBeCloseTo(0.16, 10);
    const unbound = envelope.segments.find((s) => s.class === null)!;
    expect(unbound.samples).toBe(2); // beta 0.3 and gamma 0.5 have no class entry
    expect(unbound.brier).toBeCloseTo(0.17, 10);
  });

  test("--dataset defaults to the corpus-substate .renown/dataset (§0.3)", () => {
    const root = mkdtempSync(join(tmpdir(), "rc-rep-default-"));
    const { cpSync } = require("node:fs") as typeof import("node:fs");
    cpSync(SYNTHETIC, root, { recursive: true });
    const home = mkdtempSync(join(tmpdir(), "rc-rep-default-home-"));
    const db = join(home, "default.db");
    const indexed = spawnSync(process.execPath, [ROUTER, "index", root, "--db", db], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: home },
    });
    expect(indexed.status).toBe(0);
    const exported = spawnSync(
      process.execPath,
      [ROUTER, "export", "--out", join(root, ".renown", "dataset"), "--root", root, "--db", db],
      { encoding: "utf8", env: { ...process.env, SOVERAIN_HOME: home } },
    );
    expect(exported.status).toBe(0);
    const out = spawnSync(
      process.execPath,
      [DRIVER, "report", "calibration", "--dimension", "confidence", "--outcome", "outcome", "--root", root, "--json"],
      { encoding: "utf8", env: { ...process.env, SOVERAIN_HOME: home } },
    );
    expect(out.status).toBe(1);
    const envelope = JSON.parse((out.stdout ?? "").trim()) as { samples: number; brier: number };
    expect(envelope.samples).toBe(4);
    expect(envelope.brier).toBeCloseTo(0.135, 12);
  });

  test("a file that is not a renown-entities-report/1 envelope is RC004, exit 2", () => {
    const bogus = join(scratch, "bogus-segments.json");
    writeFileSync(bogus, JSON.stringify({ ok: true, schema: "renown-calibrate/1", handles: [] }));
    const out = run(["calibration", "--dimension", "confidence", "--outcome", "outcome", "--segments", bogus, ...BASE]);
    expect(out.code).toBe(2);
    expect(out.stdout + out.stderr).toContain("RC004");
  });
});

describe("envelope discipline and the package surface (§3.3, §0.5)", () => {
  test("all three reports share renown-report/1 discriminated on report; unknown reports are usage errors", () => {
    for (const name of ["review-queue", "unresolved-propositions"] as const) {
      const args = name === "review-queue" ? [name, "--confidence-dimension", "confidence", ...BASE] : [name, ...BASE];
      const out = run(args);
      const envelope = JSON.parse(out.stdout.trim()) as { schema: string; report: string };
      expect(envelope.schema).toBe("renown-report/1");
      expect(envelope.report).toBe(name);
    }
    const unknown = run(["haruspicy", ...BASE]);
    expect(unknown.code).toBe(2);
  });

  test("the package root exports the full §3 surface: runCli, calibrate, and the verbs resolve", async () => {
    const surface = (await import("@soverain/renown-calibrate")) as Record<string, unknown>;
    expect(typeof surface["runCli"]).toBe("function");
    expect(typeof surface["calibrate"]).toBe("function");
    const calibrateVerb = spawnSync(process.execPath, [DRIVER, "calibrate", "--dimension", "confidence", "--outcome", "outcome", ...BASE], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: built.home },
    });
    expect(calibrateVerb.status).toBe(1);
    expect((JSON.parse(calibrateVerb.stdout.trim()) as { schema: string }).schema).toBe("renown-calibrate/1");
    const poolVerb = spawnSync(process.execPath, [DRIVER, "pool", "--policy", "evidence-sum", ...BASE], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: built.home },
    });
    expect(poolVerb.status).toBe(0);
    expect((JSON.parse(poolVerb.stdout.trim()) as { schema: string }).schema).toBe("renown-pool/1");
  });
});

describe("signed salience — stream gate F1 rider", () => {
  test("review-queue orders signed salience decimals correctly: [-0.5, 0.3, -2] sorts [0.3, -0.5, -2]", () => {
    const registry = JSON.stringify({
      schemaVersion: "renown/registry@2",
      dimensions: {
        confidence: { scale: "probability", encoding: "unit", integersOnly: false, domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true }, pool: "none" },
        swing: { scale: "interval", integersOnly: false, pool: "none" },
      },
      tags: { confidence: { dimension: "confidence" }, swing: { dimension: "swing" } },
    });
    const layer = parseRegistryFile(registry);
    if (!layer.ok) throw new Error(JSON.stringify(layer.errors));
    const merged = mergeRegistryLayers([layer.layer]);
    if (!merged.ok) throw new Error(JSON.stringify(merged.errors));

    const saliences = ["-0.5", "0.3", "-2"];
    const occurrences: Record<string, unknown>[] = [];
    for (let i = 0; i < saliences.length; i++) {
      occurrences.push({ occ_id: `d.rn#c${i}`, doc_id: "d.rn", seq_id: `s${i}`, carrier_occ: null, name: "confidence", depth: 0, modifier_kind: "scalar", lo: "0.5", hi: "0.5", set_json: null, dimension: "confidence", scale: "probability", source_lo: i * 10, source_hi: i * 10 + 2 });
      occurrences.push({ occ_id: `d.rn#s${i}`, doc_id: "d.rn", seq_id: `s${i}`, carrier_occ: null, name: "swing", depth: 0, modifier_kind: "scalar", lo: saliences[i], hi: saliences[i], set_json: null, dimension: "swing", scale: "interval", source_lo: i * 10 + 5, source_hi: i * 10 + 7 });
    }
    const rows = { documents: [], sequences: [], occurrences, fullPairs: [] };

    const outcome = reviewQueue(rows, merged.environment, { confidenceDimension: "confidence", salienceDimension: "swing" });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result.rows.map((row) => row.salience)).toEqual([0.3, -0.5, -2]);
  });
});
