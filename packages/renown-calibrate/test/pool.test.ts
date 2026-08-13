/**
 * Red-phase suite for packages/renown-calibrate/src/pool.ts — `renown pool`,
 * declared reductions only.
 * Contract: specs/contracts/r2-interfaces.md §3.2 (only registry-declared
 * pool-policies execute — RC003 for undeclared names and for reduction
 * `none`; per-proposition scope over the §3.1.1 co-written join; `max` by
 * compareDecimal, `sum` by exact decimal string arithmetic — no floats in a
 * pooled value; interval/set occurrences itemized as unpoolable, never
 * averaged; the pooled value always alongside the full multiset with
 * provenance and the named independence policy — I12/G15; the FROZEN
 * renown-pool/1 envelope; exit 0/2). Fixture: renown-calibrate/synthetic.
 * The verb module exports run(argv, env) (r1 §2.1.2 in-package seam shape).
 *
 * Single subtask: 7 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/pool.ts", import.meta.url));
const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const SYNTHETIC = fileURLToPath(new URL("../../../conformance/fixtures/renown-calibrate/synthetic/", import.meta.url));

const scratch = mkdtempSync(join(tmpdir(), "rc-pool-driver-"));
const DRIVER = join(scratch, "driver.ts");
writeFileSync(
  DRIVER,
  `const m = await import(${JSON.stringify(CLI)});\nprocess.exit(await m.run(process.argv.slice(2), process.env));\n`,
);

function buildDataset() {
  const home = mkdtempSync(join(tmpdir(), "rc-pool-home-"));
  const db = join(home, "pool.db");
  const out = mkdtempSync(join(tmpdir(), "rc-pool-dataset-"));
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

interface PoolEnvelope {
  ok: boolean;
  schema: string;
  policy: string;
  dimension: string;
  reduction: string;
  independence: string;
  handles: readonly {
    handle: string;
    pooled: string | null;
    values: readonly { value: string; occurrence: string; document: string }[];
    unpoolable: readonly { occurrence: string }[];
  }[];
}

function evidenceRun(): PoolEnvelope {
  const out = run(["--policy", "evidence-sum", ...BASE]);
  expect(out.code).toBe(0);
  return JSON.parse(out.stdout.trim()) as PoolEnvelope;
}

describe("declared reductions execute (§3.2)", () => {
  test("the frozen envelope names the policy, dimension, reduction, and independence", () => {
    const envelope = evidenceRun();
    expect(envelope.schema).toBe("renown-pool/1");
    expect(envelope.policy).toBe("evidence-sum");
    expect(envelope.dimension).toBe("evidence");
    expect(envelope.reduction).toBe("sum");
    expect(envelope.independence).toBe("independent-sources-assumed");
  });

  test("alpha pools 1.5 + 2 = 3.5 by exact decimal sum with both values itemized", () => {
    const envelope = evidenceRun();
    const alpha = envelope.handles.find((h) => h.handle === "prop_alpha-ships")!;
    expect(alpha.pooled).toBe("3.5");
    expect(alpha.values.length).toBe(2);
    expect(alpha.values.map((v) => v.value).sort()).toEqual(["1.5", "2"]);
    for (const value of alpha.values) {
      expect(value.occurrence).toMatch(/^docs\/evidence\.rn#b\d+-\d+$/);
      expect(value.document).toBe("docs/evidence.rn");
    }
  });

  test("beta proves the arithmetic is decimal: 0.1 + 0.2 = 0.3 exactly, never 0.30000000000000004", () => {
    const envelope = evidenceRun();
    const beta = envelope.handles.find((h) => h.handle === "prop_beta-lands")!;
    expect(beta.pooled).toBe("0.3");
    expect(JSON.stringify(envelope)).not.toContain("0.30000000000000004");
  });

  test("the interval filing is unpoolable: itemized, never averaged into the sum", () => {
    const envelope = evidenceRun();
    const alpha = envelope.handles.find((h) => h.handle === "prop_alpha-ships")!;
    expect(alpha.unpoolable.length).toBe(1);
    expect(alpha.unpoolable[0]!.occurrence).toMatch(/^docs\/evidence\.rn#b\d+-\d+$/);
    expect(alpha.pooled).toBe("3.5"); // unchanged by the interval
  });

  test("max pools by compareDecimal: max(9, 70) = 70 — the lexicographic trap must not fire", () => {
    const out = run(["--policy", "peak-max", ...BASE]);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as PoolEnvelope;
    expect(envelope.reduction).toBe("max");
    const gamma = envelope.handles.find((h) => h.handle === "prop_gamma-holds")!;
    expect(gamma.pooled).toBe("70");
    expect(gamma.values.map((v) => v.value).sort()).toEqual(["70", "9"]);
  });
});

describe("refusals and scope (§3.2 pins 1–2)", () => {
  test("an undeclared policy name and a reduction-none policy are both RC003, exit 2", () => {
    const ghost = run(["--policy", "ghost-pool", ...BASE]);
    expect(ghost.code).toBe(2);
    expect(ghost.stdout + ghost.stderr).toContain("RC003");
    // flat-none is legally declared (reduction none) — running it is the refusal.
    const flat = run(["--policy", "flat-none", ...BASE]);
    expect(flat.code).toBe(2);
    expect(flat.stdout + flat.stderr).toContain("RC003");
  });

  test("no cross-proposition aggregation exists: per-handle blocks only, sorted by handle", () => {
    const envelope = evidenceRun();
    const handles = envelope.handles.map((h) => h.handle);
    expect(handles).toEqual([...handles].sort());
    expect(handles).toContain("prop_alpha-ships");
    expect(handles).toContain("prop_beta-lands");
    // No top-level combined figure: the only pooled values live inside handle blocks.
    const topLevel = JSON.parse(JSON.stringify(envelope)) as Record<string, unknown>;
    expect(topLevel["pooled"]).toBeUndefined();
    expect(topLevel["total"]).toBeUndefined();
  });
});
