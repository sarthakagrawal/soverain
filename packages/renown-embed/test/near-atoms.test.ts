/**
 * Red-phase suite for packages/renown-embed/src/similar.ts — subtask 2: the
 * near-atom report, the determinism golden, end-to-end cache invalidation,
 * and the package surface (src/index.ts + char-ngram-vectors.json, both
 * [ADR-0008], are written by this task).
 * Contract: specs/contracts/r2-interfaces.rn §4.3.6 (pairs with cosine
 * distance ≤ ε — default 0.4 — sorted (distance asc, a asc) with a < b
 * lexicographic; exit 1 when any pair reports, else 0; the FROZEN
 * renown-near-atoms/1 envelope), §6.1/§6.2 (the planted pair asserted
 * RELATIVELY nearer than every control AND the default-ε absolute check on
 * the separator-variant pair), §4.2.3 (a registry edit invalidates exactly
 * the affected sequences — observed in sequence_vectors), §7.1 (the frozen
 * vector golden), §0.5 (single index.ts writer).
 *
 * Subtask 2 of 2: 5 tests must pass (11 for the task).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "@soverain/soverain-sqlite";

const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const NEAR_CORPUS = fileURLToPath(new URL("../../../conformance/fixtures/renown-embed/near-corpus/", import.meta.url));
const VECTOR_GOLDEN = fileURLToPath(new URL("../../../conformance/fixtures/renown-embed/char-ngram-vectors.json", import.meta.url));

function session() {
  const root = mkdtempSync(join(tmpdir(), "re-near-corpus-"));
  cpSync(NEAR_CORPUS, root, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "re-near-home-"));
  const db = join(home, "near.db");
  const indexed = spawnSync(process.execPath, [ROUTER, "index", root, "--db", db], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  if (indexed.status !== 0) throw new Error(`near-corpus failed to index: ${indexed.stderr}`);
  return { root, home, db };
}

function run(args: readonly string[], home: string) {
  const out = spawnSync(process.execPath, [ROUTER, ...args], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

interface NearAtomsEnvelope {
  ok: boolean;
  schema: string;
  adapter: { name: string; model: { id: string } };
  epsilon: number;
  pairs: readonly { a: string; b: string; cosineDistance: number }[];
}

describe("the near-atom report (§4.3.6)", () => {
  test("at the default ε = 0.4 exactly the two separator-family pairs report, sorted, exit 1", () => {
    const { root, home, db } = session();
    const out = run(["similar", "--near-atoms", "--root", root, "--db", db, "--json"], home);
    expect(out.code).toBe(1); // the lint fired
    const envelope = JSON.parse(out.stdout.trim()) as NearAtomsEnvelope;
    expect(envelope.schema).toBe("renown-near-atoms/1");
    expect(envelope.epsilon).toBe(0.4);
    expect(envelope.pairs.length).toBe(2);
    expect(envelope.pairs[0]!.a).toBe("buyers-regret");
    expect(envelope.pairs[0]!.b).toBe("buyers_regret");
    expect(envelope.pairs[0]!.cosineDistance).toBeCloseTo(0.23076923076923062, 12);
    expect(envelope.pairs[1]!.a).toBe("buyers-regret");
    expect(envelope.pairs[1]!.b).toBe("buyers-remorse");
    expect(envelope.pairs[1]!.cosineDistance).toBeCloseTo(0.35948738477965125, 12);
  });

  test("the contract's planted pair reports at ε 0.65 and sits nearer than every control pair", () => {
    const { root, home, db } = session();
    const wide = run(["similar", "--near-atoms", "--epsilon", "0.65", "--root", root, "--db", db, "--json"], home);
    expect(wide.code).toBe(1);
    const envelope = JSON.parse(wide.stdout.trim()) as NearAtomsEnvelope;
    expect(envelope.pairs.length).toBe(3);
    expect(envelope.pairs[2]!.a).toBe("buyers-remorse");
    expect(envelope.pairs[2]!.b).toBe("buyers_regret");
    expect(envelope.pairs[2]!.cosineDistance).toBeCloseTo(0.5996796154872821, 12);
    // Relative property: at ε 0.95 the three planted-family pairs still lead
    // and every cross-family pair that appears sits beyond them.
    const wider = run(["similar", "--near-atoms", "--epsilon", "0.95", "--root", root, "--db", db, "--json"], home);
    const widerEnvelope = JSON.parse(wider.stdout.trim()) as NearAtomsEnvelope;
    expect(widerEnvelope.pairs.length).toBeGreaterThanOrEqual(4);
    const planted = new Set(["buyers-regret", "buyers-remorse", "buyers_regret"]);
    for (const pair of widerEnvelope.pairs.slice(0, 3)) {
      expect(planted.has(pair.a)).toBe(true);
      expect(planted.has(pair.b)).toBe(true);
    }
    for (const pair of widerEnvelope.pairs.slice(3)) {
      expect(pair.cosineDistance).toBeGreaterThan(0.9);
    }
    // A tight ε reports nothing and exits 0.
    const tight = run(["similar", "--near-atoms", "--epsilon", "0.2", "--root", root, "--db", db, "--json"], home);
    expect(tight.code).toBe(0);
    expect((JSON.parse(tight.stdout.trim()) as NearAtomsEnvelope).pairs).toEqual([]);
  });
});

describe("the frozen determinism golden (§6.1, §7.1)", () => {
  test("char-ngram-vectors.json exists and matches live recomputation for its pinned atoms", async () => {
    expect(existsSync(VECTOR_GOLDEN)).toBe(true);
    const golden = JSON.parse(readFileSync(VECTOR_GOLDEN, "utf8")) as { dim: number; atoms: Record<string, readonly number[]> };
    expect(golden.dim).toBe(256);
    const atoms = Object.keys(golden.atoms);
    expect(atoms.length).toBeGreaterThanOrEqual(4);
    expect(atoms).toContain("wink");
    expect(atoms).toContain("buyers_regret");
    expect(atoms).toContain("buyers-remorse");
    const { charNgramVector } = (await import("@soverain/renown-embed")) as unknown as {
      charNgramVector(text: string, dim: number): Float64Array;
    };
    for (const atom of atoms) {
      const live = charNgramVector(atom, golden.dim);
      const stored = golden.atoms[atom]!;
      expect(stored.length).toBe(golden.dim);
      for (let i = 0; i < golden.dim; i++) {
        expect(live[i]).toBe(stored[i]!); // byte-identical float64, not approximate
      }
    }
    // The tdd-computed spot values pin the golden against drift.
    expect(golden.atoms["wink"]![13]).toBe(0.5);
    expect(golden.atoms["wink"]![89]).toBe(0.5);
    expect(golden.atoms["wink"]![175]).toBe(-0.5);
    expect(golden.atoms["wink"]![87]).toBe(-0.5);
  });
});

describe("end-to-end cache invalidation (§4.2.3)", () => {
  test("a registry edit re-embeds exactly the sequences whose declared names it touches", () => {
    const { root, home, db } = session();
    const value = ["similar", "warm-up query", "--root", root, "--db", db, "--json"] as const;
    // First run populates the cache under the current declaration hash.
    expect(run(value, home).code).toBe(0);
    const cachePath = join(root, ".renown", "cache", "embeddings", "char-ngram.db");
    expect(existsSync(cachePath)).toBe(true);
    const countRows = (): Map<string, number> => {
      const cache = openDatabase(cachePath, { readonly: true });
      const rows = cache
        .prepare("SELECT sequence_id, COUNT(DISTINCT decl_hash) AS variants FROM sequence_vectors WHERE channel = 'bag' GROUP BY sequence_id")
        .all();
      cache.close();
      return new Map(rows.map((r) => [String(r["sequence_id"]), Number(r["variants"])]));
    };
    const before = countRows();
    expect(before.size).toBeGreaterThanOrEqual(7);
    for (const variants of before.values()) expect(variants).toBe(1);
    // Edit the emphasis declaration (scale ratio → probability, still
    // value-licensable): only the one sequence carrying `emphasis` re-keys.
    const registryPath = join(root, "renown-registry.json");
    const registry = JSON.parse(readFileSync(registryPath, "utf8")) as { dimensions: Record<string, Record<string, unknown>> };
    registry.dimensions["emphasis"] = {
      scale: "probability",
      encoding: "unit",
      integersOnly: false,
      domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true },
      pool: "none",
    };
    writeFileSync(registryPath, JSON.stringify(registry, null, 2));
    // The manifest weighs emphasis by value so the declaration enters decl_hash.
    const manifestPath = join(root, ".renown", "adapters", "char-ngram.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { weights: Record<string, string> };
    manifest.weights = { default: "presence", emphasis: "value" };
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    const reindex = run(["index", root, "--db", db], home);
    expect(reindex.code).toBe(0);
    expect(run(value, home).code).toBe(0);
    const between = countRows();
    // The manifest edit moves every sequence's decl_hash once (the ω block is
    // part of the hash); capture this state, then a second registry-only edit
    // must move ONLY the emphasis-bearing sequence.
    registry.dimensions["emphasis"] = {
      scale: "probability",
      encoding: "percent",
      integersOnly: false,
      domain: { lo: "0", hi: "100", loClosed: true, hiClosed: true },
      pool: "none",
    };
    writeFileSync(registryPath, JSON.stringify(registry, null, 2));
    expect(run(["index", root, "--db", db], home).code).toBe(0);
    expect(run(value, home).code).toBe(0);
    const after = countRows();
    let moved = 0;
    for (const [sequenceId, variants] of after) {
      if (variants > (between.get(sequenceId) ?? 0)) moved += 1;
    }
    expect(moved).toBe(1); // exactly the emphasis-bearing sequence gained a decl_hash variant
  });
});

describe("the package surface (§0.5)", () => {
  test("src/index.ts exports the full §4 surface flat", async () => {
    const surface = (await import("@soverain/renown-embed")) as Record<string, unknown>;
    for (const name of [
      "runCli",
      "CHAR_NGRAM_MODEL_ID",
      "charNgramVector",
      "cosine",
      "providerFor",
      "parseManifest",
      "validateManifestAgainstEnvironment",
      "bagWeights",
      "openEmbeddingCache",
    ]) {
      expect(surface[name]).toBeDefined();
    }
    expect(surface["CHAR_NGRAM_MODEL_ID"]).toBe("soverain-char-ngram");
  });
});
