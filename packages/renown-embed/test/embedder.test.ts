/**
 * Red-phase suite for packages/renown-embed/src/manifest.ts — subtask 2: the
 * pinned char-n-gram reference embedder (the C4 pin).
 * Contract: specs/contracts/r2-interfaces.rn §4.1 (charNgramVector: UTF-8 of
 * STX + text + ETX; every contiguous 3-byte window hashed FNV-1a-32 — offset
 * 2166136261, prime 16777619, unsigned 32-bit; bucket = h % dim; sign from
 * the top bit; L2-normalized float64 — byte-identical on every platform),
 * §7.1 (determinism), cosine + providerFor. Expected values below were
 * computed independently by the tdd role from the §4.1 pin — sample:
 * fnv1a32(0x02 'w' 'i') = 525306125 → bucket 13, sign +.
 *
 * Subtask 2 of 2: 5 tests must pass (11 for the task).
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as M from "../src/manifest.ts";

const MANIFEST = fileURLToPath(new URL("../../../conformance/fixtures/renown-embed/char-ngram.json", import.meta.url));

describe("charNgramVector — THE pin (§4.1)", () => {
  test('framed "wink" has exactly four windows landing on the computed buckets with exact ±0.5 components', () => {
    // Framed bytes: 0x02 w i n k 0x03 → windows (0x02,w,i) (w,i,n) (i,n,k) (n,k,0x03)
    // FNV-1a-32: 525306125, 200788825, 2699661231, 4238891863
    // buckets % 256: 13, 89, 175, 87 — signs: +, +, −, − (top bit)
    // L2 norm = 2 ⇒ components ±0.5 exactly (float64-exact).
    const v = M.charNgramVector("wink", 256);
    expect(v.length).toBe(256);
    expect(v[13]).toBe(0.5);
    expect(v[89]).toBe(0.5);
    expect(v[175]).toBe(-0.5);
    expect(v[87]).toBe(-0.5);
    let nonzero = 0;
    for (let i = 0; i < 256; i++) if (v[i] !== 0) nonzero += 1;
    expect(nonzero).toBe(4);
  });

  test("vectors are L2-normalized, deterministic, and byte-identical across calls", () => {
    for (const text of ["wink", "buyers_regret", "buyers-remorse", "a", "the quick brown fox"]) {
      const first = M.charNgramVector(text, 256);
      const second = M.charNgramVector(text, 256);
      expect(first.length).toBe(256);
      let norm = 0;
      for (let i = 0; i < 256; i++) norm += first[i]! * first[i]!;
      expect(Math.sqrt(norm)).toBeCloseTo(1, 12);
      expect(Buffer.from(first.buffer).equals(Buffer.from(second.buffer))).toBe(true);
    }
    // buyers_regret: 13 windows, no bucket collisions ⇒ components ±1/√13.
    const regret = M.charNgramVector("buyers_regret", 256);
    expect(Math.abs(regret[35]!)).toBeCloseTo(0.2773500981126146, 15);
  });

  test("the planted pairs sit at their computed distances — the anti-fragmentation ordering", () => {
    const d = (a: string, b: string): number => 1 - M.cosine(M.charNgramVector(a, 256), M.charNgramVector(b, 256));
    // Separator variant: shares 10 of 13 windows ⇒ distance 3/13.
    expect(d("buyers_regret", "buyers-regret")).toBeCloseTo(0.23076923076923062, 12);
    expect(d("buyers-regret", "buyers-remorse")).toBeCloseTo(0.35948738477965125, 12);
    // The contract's named pair: nearer than every control, though beyond ε = 0.4.
    const planted = d("buyers_regret", "buyers-remorse");
    expect(planted).toBeCloseTo(0.5996796154872821, 12);
    for (const control of ["shipping-delay", "refund-window", "carbon-audit", "emphasis"]) {
      expect(d("buyers_regret", control)).toBeGreaterThan(planted);
      expect(d("buyers-remorse", control)).toBeGreaterThan(planted);
    }
  });

  test("cosine is exact on identical vectors, zero on disjoint supports, and symmetric", () => {
    const a = M.charNgramVector("buyers_regret", 256);
    expect(M.cosine(a, a)).toBeCloseTo(1, 15);
    const disjointA = new Float64Array(256);
    const disjointB = new Float64Array(256);
    disjointA[3] = 1;
    disjointB[7] = 1;
    expect(M.cosine(disjointA, disjointB)).toBe(0);
    const b = M.charNgramVector("carbon-audit", 256);
    expect(M.cosine(a, b)).toBe(M.cosine(b, a));
  });
});

describe("the provider seam (§4.1)", () => {
  test("providerFor serves the built-in char-ngram and returns null for unknown model ids", async () => {
    expect(M.CHAR_NGRAM_MODEL_ID).toBe("soverain-char-ngram");
    const parsed = M.parseManifest(readFileSync(MANIFEST, "utf8"));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const manifest = (parsed as { manifest: M.EmbedManifest }).manifest;
    const provider = M.providerFor(manifest);
    expect(provider).not.toBeNull();
    expect(provider!.modelId).toBe("soverain-char-ngram");
    const vectors = await provider!.embed(["wink", "buyers_regret"]);
    expect(vectors.length).toBe(2);
    expect(Buffer.from(vectors[0]!.buffer).equals(Buffer.from(M.charNgramVector("wink", 256).buffer))).toBe(true);
    const foreign = { ...manifest, model: { ...manifest.model, id: "some-real-model" } } as M.EmbedManifest;
    expect(M.providerFor(foreign)).toBeNull();
  });
});
