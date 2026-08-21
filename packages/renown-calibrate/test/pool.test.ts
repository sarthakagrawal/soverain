/**
 * Red-phase suite for packages/renown-calibrate/src/pool.ts — `renown pool`,
 * declared reductions only.
 * Contract: specs/contracts/r2-interfaces.rn §3.2 (only registry-declared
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
 *
 * Stream gate F1 (author-path extension, red): pool.ts's decimal helpers are
 * sign-blind — the canonical grammar admits negatives, interval/log-odds
 * scales are negative-capable, and no contract text restricts pool to
 * non-negative, yet sum(["-0.5","0.2"]) emits the malformed "-.3" and
 * max(["-2","1"]) answers "-2". The signed vectors and the scaled-BigInt
 * property below drive the PURE pool() surface (the arithmetic seam) with
 * in-memory dataset rows; the reference arithmetic is exact BigInt at a
 * common exponent, rendered through renown-core's sign-correct
 * canonicalDecimal — the ADR-0009 §4 posture for the "exact, no floats"
 * universal. Every emitted pooled string must round-trip canonicalDecimal
 * (parse-and-rerender identity; never "-0").
 *
 * 14 tests. At authoring (current main): the mixed-sign sum vector, both
 * max vectors, the property, and the round-trip law fail (5 red); the
 * both-negative and cancelling sums pass by digit-length accident (pins).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { canonicalDecimal } from "@soverain/renown-core";
import { parseRegistryFile, mergeRegistryLayers } from "@soverain/renown-index";
import { pool } from "../src/pool.ts";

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

// ─── Stream gate F1: signed decimals through the pure pool() surface ─────────

/** interval-scale (negative-capable) dimensions with matching pool policies. */
const SIGNED_ENVIRONMENT = (() => {
  const registry = JSON.stringify({
    schemaVersion: "renown/registry@2",
    dimensions: {
      swing: { scale: "interval", integersOnly: false, pool: "sum" },
      "swing-peak": { scale: "interval", integersOnly: false, pool: "max" },
    },
    tags: { swing: { dimension: "swing" }, swing_peak: { dimension: "swing-peak" } },
    propositions: { prop_signed: {} },
    poolPolicies: {
      "swing-sum": { dimension: "swing", reduction: "sum", independence: "independent-sources-assumed" },
      "swing-max": { dimension: "swing-peak", reduction: "max", independence: "single-instrument" },
    },
  });
  const layer = parseRegistryFile(registry);
  if (!layer.ok) throw new Error(`signed registry rejected: ${JSON.stringify(layer.errors)}`);
  const merged = mergeRegistryLayers([layer.layer]);
  if (!merged.ok) throw new Error(`signed merge rejected: ${JSON.stringify(merged.errors)}`);
  return merged.environment;
})();

/** In-memory renown-dataset/1 rows: one proposition filing plus scalar values. */
function signedRows(dimension: string, values: readonly string[]) {
  const occurrences: Record<string, unknown>[] = [
    { occ_id: "docs/s.rn#h", doc_id: "docs/s.rn", seq_id: "s1", carrier_occ: null, name: "prop_signed", depth: 0, modifier_kind: null, lo: null, hi: null, set_json: null, dimension: null, scale: null, source_lo: 0, source_hi: 4 },
    ...values.map((value, i) => ({ occ_id: `docs/s.rn#v${i}`, doc_id: "docs/s.rn", seq_id: "s1", carrier_occ: null, name: dimension, depth: 0, modifier_kind: "scalar", lo: value, hi: value, set_json: null, dimension, scale: "interval", source_lo: 10 + i, source_hi: 20 + i })),
  ];
  return { documents: [], sequences: [], occurrences, fullPairs: [] };
}

function pooledOf(policy: string, dimension: string, values: readonly string[]): string {
  const outcome = pool(signedRows(dimension, values), SIGNED_ENVIRONMENT, { policy });
  if (!outcome.ok) throw new Error(`${policy} refused: ${JSON.stringify(outcome.errors)}`);
  const block = outcome.result.handles.find((h) => h.handle === "prop_signed");
  if (block === undefined || block.pooled === null) throw new Error(`${policy}: no pooled value emitted`);
  return block.pooled;
}

const signedSum = (values: readonly string[]): string => pooledOf("swing-sum", "swing", values);
const signedMax = (values: readonly string[]): string => pooledOf("swing-max", "swing-peak", values);

/** canonical string → exact scaled integer (units × 10^-exponent). */
function parseScaled(value: string): { readonly units: bigint; readonly exponent: number } {
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [integer = "0", fraction = ""] = unsigned.split(".");
  const units = BigInt(integer + fraction) * (negative ? -1n : 1n);
  return { units, exponent: fraction.length };
}

/** exact scaled integer → canonical decimal string, via renown-core's law. */
function renderScaled(units: bigint, exponent: number): string {
  const negative = units < 0n;
  const digits = (negative ? -units : units).toString().padStart(exponent + 1, "0");
  const integer = digits.slice(0, digits.length - exponent);
  const fraction = exponent === 0 ? "" : digits.slice(digits.length - exponent);
  const raw = `${negative ? "-" : ""}${integer}${fraction.length > 0 ? `.${fraction}` : ""}`;
  const canonical = canonicalDecimal(raw);
  if (canonical === null) throw new Error(`renderScaled produced non-canonical ${raw}`);
  return canonical;
}

function referenceSum(values: readonly string[]): string {
  const parsed = values.map(parseScaled);
  const exponent = parsed.reduce((acc, p) => Math.max(acc, p.exponent), 0);
  const total = parsed.reduce((acc, p) => acc + p.units * 10n ** BigInt(exponent - p.exponent), 0n);
  return renderScaled(total, exponent);
}

function referenceMax(values: readonly string[]): string {
  const parsed = values.map(parseScaled);
  const exponent = parsed.reduce((acc, p) => Math.max(acc, p.exponent), 0);
  let best = 0;
  for (let i = 1; i < parsed.length; i++) {
    const a = parsed[i]!.units * 10n ** BigInt(exponent - parsed[i]!.exponent);
    const b = parsed[best]!.units * 10n ** BigInt(exponent - parsed[best]!.exponent);
    if (a > b) best = i;
  }
  return values[best]!;
}

describe("signed decimals — stream gate F1 (canonical grammar admits negatives)", () => {
  test("mixed-sign sum: -0.5 + 0.2 = -0.3, canonical with its leading zero — never the malformed \"-.3\"", () => {
    expect(signedSum(["-0.5", "0.2"])).toBe("-0.3");
  });

  test("both-negative sum: -1.5 + -2.25 = -3.75 (digit-length accident today — pinned so the fix keeps it)", () => {
    expect(signedSum(["-1.5", "-2.25"])).toBe("-3.75");
  });

  test("cancelling sum: 0.5 + -0.5 = \"0\", never \"-0\" (renown-core's canonicalDecimal law)", () => {
    const pooled = signedSum(["0.5", "-0.5"]);
    expect(pooled).toBe("0");
    expect(pooled).not.toBe("-0");
  });

  test("signed max: max(-2, 1) = 1 — a negative never beats a positive", () => {
    expect(signedMax(["-2", "1"])).toBe("1");
  });

  test("signed max: max(-3, -2) = -2 — among negatives the smaller magnitude wins", () => {
    expect(signedMax(["-3", "-2"])).toBe("-2");
  });

  test("scaled-BigInt property: pooled sum and max equal the exact reference over random signed sets (200 seeded runs)", () => {
    // The ADR-0009 §4 posture for the "exact, no floats" universal: values are
    // generated as scaled BigInts over random exponents and rendered through
    // renown-core's canonicalDecimal; the reference computes at a common
    // exponent in exact integer arithmetic. Every emitted pooled string must
    // also round-trip canonicalDecimal unchanged.
    const arbValue = fc
      .tuple(fc.bigInt({ min: -1000000n, max: 1000000n }), fc.integer({ min: 0, max: 4 }))
      .map(([units, exponent]) => renderScaled(units, exponent));
    const arbValues = fc.array(arbValue, { minLength: 1, maxLength: 6 });
    fc.assert(
      fc.property(arbValues, (values) => {
        const sum = signedSum(values);
        const max = signedMax(values);
        if (sum !== referenceSum(values)) {
          throw new Error(`sum(${JSON.stringify(values)}) = ${JSON.stringify(sum)}, reference ${JSON.stringify(referenceSum(values))}`);
        }
        if (max !== referenceMax(values)) {
          throw new Error(`max(${JSON.stringify(values)}) = ${JSON.stringify(max)}, reference ${JSON.stringify(referenceMax(values))}`);
        }
        if (canonicalDecimal(sum) !== sum || canonicalDecimal(max) !== max) {
          throw new Error(`pooled emission is not canonical: sum ${JSON.stringify(sum)}, max ${JSON.stringify(max)}`);
        }
        return true;
      }),
      { numRuns: 200, seed: 20260813 },
    );
  });

  test("every emitted pooled string satisfies the canonicalDecimal round-trip (parse-and-rerender identity)", () => {
    const emissions = [
      signedSum(["-0.5", "0.2"]),
      signedSum(["-1.5", "-2.25"]),
      signedSum(["0.5", "-0.5"]),
      signedMax(["-2", "1"]),
      signedMax(["-3", "-2"]),
    ];
    for (const emission of emissions) {
      expect(canonicalDecimal(emission)).toBe(emission as never);
    }
  });
});
