/**
 * Red-phase suite for packages/renown-embed/src/similar.ts — subtask 1:
 * `renown similar` through the frozen R1 router seam (+ this task writes
 * src/index.ts [ADR-0008]).
 * Contract: specs/contracts/r2-interfaces.rn §4.3 (adapter resolution —
 * default when sole, RE002 with the remedial message at zero, --adapter
 * required at several, RE003 when no provider serves the model id; two
 * channels with pinned RRF fusion k₀ = 60 and tie order; query-by-example
 * via --like; the prefilter as the outer pipeline — id list or a
 * renown-algebra-result/1 envelope, RE005 on malformed input; every result
 * stamped with the adapter; the FROZEN renown-similar/1 envelope).
 * Fixture: conformance/fixtures/renown-embed/near-corpus [ADR-0008].
 *
 * Subtask 1 of 2: 6 tests must pass (11 for the task).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const NEAR_CORPUS = fileURLToPath(new URL("../../../conformance/fixtures/renown-embed/near-corpus/", import.meta.url));

function session() {
  const root = mkdtempSync(join(tmpdir(), "re-similar-corpus-"));
  cpSync(NEAR_CORPUS, root, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "re-similar-home-"));
  const db = join(home, "similar.db");
  const indexed = spawnSync(process.execPath, [ROUTER, "index", root, "--db", db], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  if (indexed.status !== 0) throw new Error(`near-corpus failed to index: ${indexed.stderr}`);
  return { root, home, db };
}

const s = session();
const BASE = ["--root", s.root, "--db", s.db, "--json"] as const;

function run(args: readonly string[], options?: { readonly stdin?: string; readonly home?: string; readonly root?: string; readonly db?: string }) {
  const out = spawnSync(process.execPath, [ROUTER, ...args], {
    encoding: "utf8",
    input: options?.stdin,
    env: { ...process.env, SOVERAIN_HOME: options?.home ?? s.home },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

interface SimilarEnvelope {
  ok: boolean;
  schema: string;
  adapter: { name: string; model: { id: string; version: string; dim: number } };
  query: { kind: string; value: string };
  channels: readonly string[];
  filtered: number | null;
  results: readonly {
    sequenceId: string;
    span: { path: string; startByte: number };
    score: number;
    ranks: Record<string, number>;
    cosine: Record<string, number>;
  }[];
}

describe("renown similar (§4.3)", () => {
  test("a text query returns the frozen envelope: adapter stamp, channels, ranks, cosines", () => {
    const out = run(["similar", "the follow-up interview about the unwound purchase", ...BASE]);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as SimilarEnvelope;
    expect(envelope.ok).toBe(true);
    expect(envelope.schema).toBe("renown-similar/1");
    expect(envelope.adapter).toEqual({ name: "char-ngram", model: { id: "soverain-char-ngram", version: "1", dim: 256 } });
    expect(envelope.query.kind).toBe("text");
    expect(envelope.channels).toEqual(["bag", "prose"]);
    expect(envelope.filtered).toBeNull();
    expect(envelope.results.length).toBeGreaterThan(0);
    // The near-verbatim prose target ranks first, carried by its prose channel.
    expect(envelope.results[0]!.span.path).toBe("docs/atoms.rn");
    expect(envelope.results[0]!.ranks["prose"]).toBe(1);
    // Every result carries both channel ranks and cosines; similarities are
    // never presented as matches (no "matches" key in this envelope).
    for (const result of envelope.results) {
      expect(typeof result.ranks["bag"]).toBe("number");
      expect(typeof result.ranks["prose"]).toBe("number");
      expect(typeof result.cosine["bag"]).toBe("number");
      expect(typeof result.cosine["prose"]).toBe("number");
    }
    expect((JSON.parse(out.stdout.trim()) as Record<string, unknown>)["matches"]).toBeUndefined();
  });

  test("fusion is pinned RRF with k₀ = 60: score(s) = Σ 1/(60 + rank_c)", () => {
    const out = run(["similar", "returns and refunds", ...BASE]);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as SimilarEnvelope;
    for (const result of envelope.results) {
      const expected = 1 / (60 + result.ranks["bag"]!) + 1 / (60 + result.ranks["prose"]!);
      expect(result.score).toBeCloseTo(expected, 12);
    }
    // Scores descend; ties break (path asc, startByte asc).
    for (let i = 1; i < envelope.results.length; i++) {
      const a = envelope.results[i - 1]!;
      const b = envelope.results[i]!;
      const ordered =
        a.score > b.score ||
        (a.score === b.score &&
          (a.span.path < b.span.path || (a.span.path === b.span.path && a.span.startByte < b.span.startByte)));
      expect(ordered).toBe(true);
    }
  });

  test("--channel bag skips fusion and --like queries by example", () => {
    const single = run(["similar", "customer cohort support", "--channel", "bag", ...BASE]);
    expect(single.code).toBe(0);
    const envelope = JSON.parse(single.stdout.trim()) as SimilarEnvelope;
    expect(envelope.channels).toEqual(["bag"]);
    for (const result of envelope.results) {
      expect(result.ranks["prose"]).toBeUndefined();
    }
    const all = run(["similar", "anything at all", ...BASE]);
    const anyId = (JSON.parse(all.stdout.trim()) as SimilarEnvelope).results[0]!.sequenceId;
    const like = run(["similar", "--like", anyId, ...BASE]);
    expect(like.code).toBe(0);
    const likeEnvelope = JSON.parse(like.stdout.trim()) as SimilarEnvelope;
    expect(likeEnvelope.query.kind).toBe("example");
    expect(likeEnvelope.query.value).toBe(anyId);
  });

  test("--filter restricts the candidate universe: id lists, algebra envelopes, RE005 on junk", () => {
    const all = run(["similar", "the annual emissions review", ...BASE]);
    const allResults = (JSON.parse(all.stdout.trim()) as SimilarEnvelope).results;
    expect(allResults.length).toBeGreaterThan(2);
    const keep = allResults.slice(0, 2).map((r) => r.sequenceId);
    const filtered = run(["similar", "the annual emissions review", "--filter", "-", ...BASE], {
      stdin: `${keep.join("\n")}\n`,
    });
    expect(filtered.code).toBe(0);
    const filteredEnvelope = JSON.parse(filtered.stdout.trim()) as SimilarEnvelope;
    expect(filteredEnvelope.filtered).toBe(2);
    expect(filteredEnvelope.results.every((r) => keep.includes(r.sequenceId))).toBe(true);
    // A renown-algebra-result/1 envelope is auto-detected by its leading brace.
    const algebraEnvelope = JSON.stringify({
      ok: true,
      schema: "renown-algebra-result/1",
      plan: { fragment: "monotone", ast: { schema: "renown-algebra/1", expr: { op: "all" } }, leaves: [] },
      matches: keep.map((sequenceId) => ({ sequenceId, span: { path: "docs/atoms.rn", startByte: 0, endByte: 1, startLine: 1, endLine: 1 }, contributions: [] })),
      coverage: {},
      corpus: { documents: 1, failed: 0 },
    });
    const viaAlgebra = run(["similar", "the annual emissions review", "--filter", "-", ...BASE], { stdin: algebraEnvelope });
    expect(viaAlgebra.code).toBe(0);
    expect((JSON.parse(viaAlgebra.stdout.trim()) as SimilarEnvelope).filtered).toBe(2);
    const junk = run(["similar", "x", "--filter", "-", ...BASE], { stdin: "{ this is not json\n" });
    expect(junk.code).toBe(2);
    expect(junk.stdout + junk.stderr).toContain("RE005");
  });

  test("adapter resolution: zero declared is RE002 with the remedial message; several require --adapter", () => {
    // Zero declared adapters.
    const bare = mkdtempSync(join(tmpdir(), "re-similar-bare-"));
    writeFileSync(join(bare, "doc.rn"), "{<A lone sequence. ^solo>}\n");
    const bareHome = mkdtempSync(join(tmpdir(), "re-similar-bare-home-"));
    const bareDb = join(bareHome, "bare.db");
    spawnSync(process.execPath, [ROUTER, "index", bare, "--db", bareDb], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: bareHome },
    });
    const zero = spawnSync(process.execPath, [ROUTER, "similar", "anything", "--root", bare, "--db", bareDb, "--json"], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: bareHome },
    });
    expect(zero.status).toBe(2);
    expect((zero.stdout ?? "") + (zero.stderr ?? "")).toContain("RE002");
    // Two declared adapters: the default is ambiguous.
    const dual = mkdtempSync(join(tmpdir(), "re-similar-dual-"));
    cpSync(NEAR_CORPUS, dual, { recursive: true });
    const registry = JSON.parse(readFileSync(join(dual, "renown-registry.json"), "utf8")) as { adapters: Record<string, unknown> };
    registry.adapters["char-ngram-b"] = { manifest: ".renown/adapters/char-ngram-b.json" };
    writeFileSync(join(dual, "renown-registry.json"), JSON.stringify(registry, null, 2));
    const cloned = JSON.parse(readFileSync(join(dual, ".renown", "adapters", "char-ngram.json"), "utf8")) as { name: string };
    cloned.name = "char-ngram-b";
    writeFileSync(join(dual, ".renown", "adapters", "char-ngram-b.json"), JSON.stringify(cloned, null, 2));
    const dualHome = mkdtempSync(join(tmpdir(), "re-similar-dual-home-"));
    const dualDb = join(dualHome, "dual.db");
    spawnSync(process.execPath, [ROUTER, "index", dual, "--db", dualDb], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: dualHome },
    });
    const ambiguous = spawnSync(process.execPath, [ROUTER, "similar", "anything", "--root", dual, "--db", dualDb, "--json"], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: dualHome },
    });
    expect(ambiguous.status).toBe(2);
    const chosen = spawnSync(
      process.execPath,
      [ROUTER, "similar", "anything", "--adapter", "char-ngram", "--root", dual, "--db", dualDb, "--json"],
      { encoding: "utf8", env: { ...process.env, SOVERAIN_HOME: dualHome } },
    );
    expect(chosen.status).toBe(0);
  });

  test("a manifest naming a providerless model id is RE003", () => {
    const foreign = mkdtempSync(join(tmpdir(), "re-similar-foreign-"));
    cpSync(NEAR_CORPUS, foreign, { recursive: true });
    const manifestPath = join(foreign, ".renown", "adapters", "char-ngram.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { model: { id: string } };
    manifest.model.id = "some-hosted-model";
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    const home = mkdtempSync(join(tmpdir(), "re-similar-foreign-home-"));
    const db = join(home, "foreign.db");
    spawnSync(process.execPath, [ROUTER, "index", foreign, "--db", db], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: home },
    });
    const out = spawnSync(process.execPath, [ROUTER, "similar", "anything", "--root", foreign, "--db", db, "--json"], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: home },
    });
    expect(out.status).toBe(2);
    expect((out.stdout ?? "") + (out.stderr ?? "")).toContain("RE003");
  });
});
