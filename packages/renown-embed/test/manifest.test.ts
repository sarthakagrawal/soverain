/**
 * Red-phase suite for packages/renown-embed/src/manifest.ts — subtask 1: the
 * `renown-embed/1` manifest schema, licensing, and ω (bag weights).
 * Contract: specs/contracts/r2-interfaces.md §4.1 (FROZEN manifest schema;
 * arktype with unknown-field rejection; atom_text/meta_trees/fusion admit
 * only their pinned v1 values — RE001; validateManifestAgainstEnvironment
 * requires declared weights dimensions and licenses "value" only on
 * probability/ratio scales; ω pinned: presence → 1 with repeats counted
 * (I12), value → scalar value with percent ÷ 100, bare = 1, interval/set per
 * the declared exclude/midpoint policy). Fixtures:
 * conformance/fixtures/renown-embed/char-ngram.json + manifest-invalid/*.
 *
 * Subtask 1 of 2: 6 tests must pass (11 for the task).
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseRegistryFile, mergeRegistryLayers } from "@soverain/renown-index";
import * as M from "../src/manifest.ts";

const FIXTURES = new URL("../../../conformance/fixtures/renown-embed/", import.meta.url);
const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, FIXTURES)), "utf8");

function okManifest(text: string): M.EmbedManifest {
  const outcome = M.parseManifest(text);
  if (!outcome.ok) throw new Error(`expected ok manifest: ${JSON.stringify(outcome)}`);
  return (outcome as { manifest: M.EmbedManifest }).manifest;
}

function re001(outcome: { ok: boolean }): void {
  expect(outcome.ok).toBe(false);
  expect(JSON.stringify(outcome)).toContain("RE001");
}

function environment(dimensions: Record<string, unknown>, tags: Record<string, unknown>) {
  const layer = parseRegistryFile(JSON.stringify({ schemaVersion: "renown/registry@2", dimensions, tags }));
  if (!layer.ok) throw new Error("registry failed to parse");
  const merged = mergeRegistryLayers([layer.layer]);
  if (!merged.ok) throw new Error("environment failed to merge");
  return merged.environment;
}

const LICENSING_ENV = environment(
  {
    confidence: { scale: "probability", encoding: "unit", integersOnly: false, domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true }, pool: "none" },
    percentage: { scale: "probability", encoding: "percent", integersOnly: false, domain: { lo: "0", hi: "100", loClosed: true, hiClosed: true }, pool: "none" },
    emphasis: { scale: "ratio", integersOnly: false, domain: { lo: "0", loClosed: true }, pool: "none" },
    salience: { scale: "ordinal", integersOnly: true, domain: { lo: "0", hi: "100", loClosed: true, hiClosed: true }, pool: "none" },
  },
  {
    confidence: { dimension: "confidence" },
    sureness: { dimension: "percentage" },
    emphasis: { dimension: "emphasis" },
    salience: { dimension: "salience" },
  },
);

/** full_pairs-shaped rows (r1 §2.5): the inherited multiset of one sequence. */
let provenanceCounter = 0;
const pair = (name: string, modifier: { kind: "scalar" | "interval" | "set"; lo?: string; hi?: string; set?: readonly string[] } | null) => {
  provenanceCounter += 10;
  return {
    seq_id: "doc.rn#b0-10",
    name,
    modifier_kind: modifier?.kind ?? null,
    lo: modifier?.kind === "set" ? null : modifier?.lo ?? null,
    hi: modifier?.kind === "set" ? null : modifier?.hi ?? null,
    lo_open: modifier === null || modifier.kind === "set" ? null : 0,
    hi_open: modifier === null || modifier.kind === "set" ? null : 0,
    set_json: modifier?.kind === "set" ? JSON.stringify(modifier.set) : null,
    provenance_occ: `doc.rn#b${provenanceCounter}-${provenanceCounter + 8}`,
  };
};

describe("the frozen manifest schema (§4.1)", () => {
  test("the committed char-ngram fixture parses with every pinned field", () => {
    const manifest = okManifest(read("char-ngram.json"));
    expect(manifest.name).toBe("char-ngram");
    expect(manifest.model).toEqual({ id: "soverain-char-ngram", version: "1", dim: 256 } as never);
    expect(manifest.atom_text).toBe("verbatim");
    expect(manifest.weights).toEqual({ default: "presence" } as never);
    expect(manifest.intervals).toBe("exclude");
    expect(manifest.sets).toBe("exclude");
    expect(manifest.meta_trees).toBe("ignore");
    expect(manifest.fusion).toBe("rrf");
  });

  test("bad v1 values and unknown fields are RE001 — the committed invalid fixtures reject", () => {
    re001(M.parseManifest(read("manifest-invalid/bad-values.json")));
    re001(M.parseManifest(read("manifest-invalid/unknown-field.json")));
    re001(M.parseManifest("not json at all"));
    const base = JSON.parse(read("char-ngram.json")) as Record<string, unknown>;
    re001(M.parseManifest(JSON.stringify({ ...base, meta_trees: "tree-kernel" })));
    re001(M.parseManifest(JSON.stringify({ ...base, fusion: "linear" })));
    re001(M.parseManifest(JSON.stringify({ ...base, atom_text: "decomposed" })));
  });

  test("environment licensing: undeclared weight dimensions and value-on-ordinal are RE001", () => {
    const valueOnOrdinal = okManifest(read("manifest-invalid/value-on-ordinal.json"));
    re001(M.validateManifestAgainstEnvironment(valueOnOrdinal, LICENSING_ENV));
    const base = JSON.parse(read("char-ngram.json")) as Record<string, unknown>;
    const ghostDimension = okManifest(JSON.stringify({ ...base, weights: { default: "presence", ghost: "presence" } }));
    re001(M.validateManifestAgainstEnvironment(ghostDimension, LICENSING_ENV));
    // "value" on probability and ratio scales is licensed.
    const licensed = okManifest(
      JSON.stringify({ ...base, weights: { default: "presence", confidence: "value", emphasis: "value" } }),
    );
    expect(M.validateManifestAgainstEnvironment(licensed, LICENSING_ENV).ok).toBe(true);
  });
});

describe("ω — bag weights (§4.1, §8.2–§8.3 verbatim)", () => {
  test("presence mode weighs every inherited pair 1, repeats counted (I12), modifiers ignored", () => {
    const manifest = okManifest(read("char-ngram.json"));
    const weights = M.bagWeights(
      [
        pair("deadpan", null),
        pair("deadpan", null), // repeat — a distinct provenance row
        pair("confidence", { kind: "scalar", lo: "0.7", hi: "0.7" }),
        pair("salience", { kind: "interval", lo: "4", hi: "6" }),
      ] as never,
      manifest,
      LICENSING_ENV,
    );
    expect(weights.length).toBe(4);
    for (const w of weights) expect((w as { weight: number }).weight).toBe(1);
    const atoms = weights.map((w) => (w as { atom: string }).atom).sort();
    expect(atoms).toEqual(["confidence", "deadpan", "deadpan", "salience"]);
  });

  test("value mode: scalar value, percent ÷ 100 declared, bare = 1, exclude drops interval/set", () => {
    const base = JSON.parse(read("char-ngram.json")) as Record<string, unknown>;
    const manifest = okManifest(
      JSON.stringify({ ...base, weights: { default: "presence", confidence: "value", percentage: "value" } }),
    );
    const weights = M.bagWeights(
      [
        pair("confidence", { kind: "scalar", lo: "0.7", hi: "0.7" }),
        pair("sureness", { kind: "scalar", lo: "80", hi: "80" }), // percent-encoded probability
        pair("confidence", null), // bare under value mode = 1
        pair("confidence", { kind: "interval", lo: "0.2", hi: "0.4" }), // exclude ⇒ skipped
      ] as never,
      manifest,
      LICENSING_ENV,
    );
    const byAtomWeights = weights.map((w) => w as { atom: string; weight: number });
    expect(byAtomWeights.length).toBe(3);
    expect(byAtomWeights.find((w) => w.weight === 0.7)?.atom).toBe("confidence");
    expect(byAtomWeights.find((w) => w.weight === 0.8)?.atom).toBe("sureness");
    expect(byAtomWeights.filter((w) => w.weight === 1).length).toBe(1);
  });

  test("midpoint policy: interval midpoint and set arithmetic mean become the weights", () => {
    const base = JSON.parse(read("char-ngram.json")) as Record<string, unknown>;
    const manifest = okManifest(
      JSON.stringify({
        ...base,
        weights: { default: "presence", emphasis: "value" },
        intervals: "midpoint",
        sets: "midpoint",
      }),
    );
    const weights = M.bagWeights(
      [
        pair("emphasis", { kind: "interval", lo: "4", hi: "6" }), // midpoint 5
        pair("emphasis", { kind: "set", set: ["4", "5"] }), // mean 4.5
      ] as never,
      manifest,
      LICENSING_ENV,
    );
    const values = weights.map((w) => (w as { weight: number }).weight).sort();
    expect(values).toEqual([4.5, 5]);
  });
});
