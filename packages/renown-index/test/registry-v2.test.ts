/**
 * Red-phase suite for packages/renown-index/src/registry.ts — the R1
 * `renown/registry@2` widening.
 * Contract: specs/contracts/r1-interfaces.md §1 (file format @1/@2, the four
 * new declaration kinds, pool widening, path/grammar pins, conjunctive merge
 * extension, cross-referential pool-policy validation, §1.4 RN006 unchanged,
 * §1.5 digest byte-stability with tdd-embedded oracles), §5.3 (this task
 * creates conformance/fixtures-r1.ts with the five §5.1 registry exports),
 * §4.1 (RX006/RX008 coverage). Normative: renown-spec-1.0.md §4.6 (never
 * resolved by precedence), §5.5 (pooling is declared, never default).
 *
 * Single subtask: 12 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as M2FIX from "../../../conformance/fixtures-m2.ts";
import * as FIX from "../../../conformance/fixtures-r1.ts";
import * as M from "../src/registry.ts";

const fixtureUrl = (mod: Record<string, unknown>, name: string): URL => {
  const value = mod[name];
  if (!(value instanceof URL)) throw new Error(`fixture index does not export URL ${name}`);
  return value;
};
const r1Text = (name: string): string =>
  readFileSync(fileURLToPath(fixtureUrl(FIX as Record<string, unknown>, name)), "utf8");
const m2Text = (name: string): string =>
  readFileSync(fileURLToPath(fixtureUrl(M2FIX as Record<string, unknown>, name)), "utf8");

const rec = (value: unknown): Record<string, unknown> => value as Record<string, unknown>;

function okLayer(text: string): M.RegistryLayer {
  const outcome = M.parseRegistryFile(text);
  if (!outcome.ok) throw new Error(`expected ok layer: ${JSON.stringify(outcome.errors)}`);
  return outcome.layer;
}

function okEnv(layers: readonly M.RegistryLayer[]): M.RegistryEnvironment {
  const outcome = M.mergeRegistryLayers(layers);
  if (!outcome.ok) throw new Error(`expected ok environment: ${JSON.stringify(outcome.errors)}`);
  return outcome.environment;
}

function rx008(text: string): void {
  const outcome = M.parseRegistryFile(text);
  expect(outcome.ok).toBe(false);
  if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "RX008")).toBe(true);
}

/** The two §1.5 oracles, computed on main before this task merges (tdd-developer). */
const M2_FIXTURE_ENV_DIGEST = "428f3b19bd11ea5731e8a1adbc36e5758c00055529dddcf3577286361d8ff0b8";
const EMPTY_ENVIRONMENT_DIGEST = "d2760506227249d4dd70ef60dfdb95218567b75f6ff93bc4d5edaa9b65c31942";

describe("fixtures-r1.ts (§5.3 — created by this task)", () => {
  test("exports the five §5.3 names and each URL names an existing path", () => {
    for (const name of [
      "REGISTRY_V2",
      "REGISTRY_V2_USER_LAYER",
      "REGISTRY_V2_CONFLICT",
      "PROFILES_CORPUS_DIR",
      "FUZZ_SEEDS",
    ]) {
      expect(existsSync(fileURLToPath(fixtureUrl(FIX as Record<string, unknown>, name)))).toBe(true);
    }
  });
});

describe("@1 is closed (§1.1 pin 1)", () => {
  test("@1 files parse exactly as before, gaining the four empty new-kind arrays", () => {
    const layer = okLayer(m2Text("QUERY_CORPUS_REGISTRY"));
    expect(layer.dimensions.length).toBe(4);
    expect(layer.tags.length).toBe(4);
    for (const kind of ["entities", "propositions", "adapters", "poolPolicies"]) {
      const held = rec(layer)[kind];
      expect(Array.isArray(held)).toBe(true);
      expect((held as readonly unknown[]).length).toBe(0);
    }
  });

  test("@1 rejects pool other than none and any @2-only section with RX008", () => {
    rx008(
      JSON.stringify({
        schemaVersion: "renown/registry@1",
        dimensions: { d: { scale: "ratio", integersOnly: false, pool: "max" } },
        tags: {},
      }),
    );
    rx008(
      JSON.stringify({
        schemaVersion: "renown/registry@1",
        dimensions: {},
        tags: {},
        entities: { e_x: { card: "entities/e_x.rn" } },
      }),
    );
    rx008(
      JSON.stringify({
        schemaVersion: "renown/registry@1",
        dimensions: {},
        tags: {},
        poolPolicies: { p: { dimension: "d", reduction: "sum", independence: "assumed" } },
      }),
    );
  });
});

describe("renown/registry@2 (§1.1–§1.2)", () => {
  test("accepts the pre-committed @2 corpus layer: widened pool plus all four kinds with defaults", () => {
    const layer = okLayer(r1Text("REGISTRY_V2"));
    const evidence = layer.dimensions.find((d) => d.name === "evidence")!;
    expect(rec(evidence).pool).toBe("sum");
    const peak = layer.dimensions.find((d) => d.name === "peak-signal")!;
    expect(rec(peak).pool).toBe("max");
    const confidence = layer.dimensions.find((d) => d.name === "confidence")!;
    expect(rec(confidence).pool).toBe("none");

    const entities = rec(layer).entities as readonly Record<string, unknown>[];
    expect(entities.map((e) => e.handle).sort()).toEqual(["e_acme-corp", "e_river-lab"]);
    const acme = entities.find((e) => e.handle === "e_acme-corp")!;
    expect(acme.card).toBe("entities/e_acme-corp.rn");
    expect(acme.kind).toBe("org");
    const river = entities.find((e) => e.handle === "e_river-lab")!;
    expect(river.kind).toBeNull();

    const propositions = rec(layer).propositions as readonly Record<string, unknown>[];
    const bare = propositions.find((p) => p.handle === "prop_lab-replicates")!;
    expect(bare.card).toBeNull();
    const carded = propositions.find((p) => p.handle === "prop_acme-ships-2026")!;
    expect(carded.card).toBe("entities/prop_acme-ships-2026.rn");

    const adapters = rec(layer).adapters as readonly Record<string, unknown>[];
    expect(adapters.length).toBe(1);
    expect(adapters[0]!.name).toBe("char-ngram");
    expect(adapters[0]!.manifest).toBe(".renown/adapters/char-ngram.json");

    const policies = rec(layer).poolPolicies as readonly Record<string, unknown>[];
    expect(policies.map((p) => p.name).sort()).toEqual(["evidence-pool", "peak-pool"]);
    const evidencePool = policies.find((p) => p.name === "evidence-pool")!;
    expect(evidencePool.dimension).toBe("evidence");
    expect(evidencePool.reduction).toBe("sum");
    expect(evidencePool.independence).toBe("independent-sources-assumed");
  });

  test("path and grammar pins reject with RX008 (§1.1 pins 2–3)", () => {
    const v2 = (sections: object): string =>
      JSON.stringify({ schemaVersion: "renown/registry@2", dimensions: {}, tags: {}, ...sections });
    // Paths: non-empty, forward-slash, relative; no leading `/`, no `.`/`..` segments.
    rx008(v2({ entities: { e_x: { card: "/abs/e_x.rn" } } }));
    rx008(v2({ entities: { e_x: { card: "a/../e_x.rn" } } }));
    rx008(v2({ entities: { e_x: { card: "./e_x.rn" } } }));
    rx008(v2({ entities: { e_x: { card: "" } } }));
    rx008(v2({ adapters: { good: { manifest: "x/./m.json" } } }));
    // Handles ride the Renown 1.1 grammar; adapter/pool names remain lowercase infrastructure keys.
    expect(M.parseRegistryFile(v2({ entities: { Bad_Handle: { card: "entities/x.rn" } } })).ok).toBe(true);
    rx008(v2({ propositions: { "prop_mixed-q3": { card: "entities/x.rn" } } }));
    rx008(v2({ adapters: { "Char-Ngram": { manifest: "m.json" } } }));
    rx008(
      v2({ poolPolicies: { "9bad": { dimension: "d", reduction: "sum", independence: "assumed" } } }),
    );
    // Pool values outside the closed set are shape errors.
    rx008(
      JSON.stringify({
        schemaVersion: "renown/registry@2",
        dimensions: { d: { scale: "ratio", integersOnly: false, pool: "avg" } },
        tags: {},
      }),
    );
  });
});

describe("conjunctive merge, extended (§1.3)", () => {
  test("@1×@2 layer mix merges: the @1 user layer narrows confidence, the @2 kinds pass through", () => {
    const user = okLayer(r1Text("REGISTRY_V2_USER_LAYER"));
    const corpus = okLayer(r1Text("REGISTRY_V2"));
    const ab = okEnv([user, corpus]);
    const ba = okEnv([corpus, user]);
    const confidence = ab.dimensions.get("confidence")!;
    expect(confidence.domain).toEqual({ lo: "0", hi: "0.9", loClosed: true, hiClosed: true } as never);
    const entities = rec(ab).entities as ReadonlyMap<string, Record<string, unknown>>;
    expect(entities.get("e_acme-corp")!.card).toBe("entities/e_acme-corp.rn");
    const policies = rec(ab).poolPolicies as ReadonlyMap<string, Record<string, unknown>>;
    expect(policies.get("peak-pool")!.reduction).toBe("max");
    expect(ab.digest).toBe(ba.digest);
  });

  test("new-kind incompatibilities are RX006 in either order — never resolved by precedence", () => {
    const v2 = okLayer(r1Text("REGISTRY_V2"));
    const conflict = okLayer(r1Text("REGISTRY_V2_CONFLICT"));
    for (const layers of [[v2, conflict], [conflict, v2]] as const) {
      const outcome = M.mergeRegistryLayers(layers);
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) {
        expect(outcome.errors.some((e) => e.code === "RX006")).toBe(true);
        // Both authored vectors report: the entity card mismatch and the pool-policy clash.
        expect(outcome.errors.some((e) => e.code === "RX006" && e.path.includes("e_acme-corp"))).toBe(true);
        expect(outcome.errors.some((e) => e.code === "RX006" && e.path.includes("evidence-pool"))).toBe(true);
      }
    }
  });

  test("cross-referential pool-policy validation at merge time is RX006", () => {
    const orphan = okLayer(
      JSON.stringify({
        schemaVersion: "renown/registry@2",
        dimensions: {},
        tags: {},
        poolPolicies: { lonely: { dimension: "ghost", reduction: "sum", independence: "assumed" } },
      }),
    );
    const orphaned = M.mergeRegistryLayers([orphan]);
    expect(orphaned.ok).toBe(false);
    if (!orphaned.ok) expect(orphaned.errors.some((e) => e.code === "RX006")).toBe(true);

    const mismatched = okLayer(
      JSON.stringify({
        schemaVersion: "renown/registry@2",
        dimensions: { d: { scale: "ratio", integersOnly: false, pool: "sum" } },
        tags: {},
        poolPolicies: { p: { dimension: "d", reduction: "max", independence: "assumed" } },
      }),
    );
    const clash = M.mergeRegistryLayers([mismatched]);
    expect(clash.ok).toBe(false);
    if (!clash.ok) expect(clash.errors.some((e) => e.code === "RX006")).toBe(true);
  });

  test("a name serving as both an entity handle and a tag name is legal and orthogonal in R1", () => {
    const layer = okLayer(
      JSON.stringify({
        schemaVersion: "renown/registry@2",
        dimensions: { d: { scale: "ratio", integersOnly: false, pool: "none" } },
        tags: { wink: { dimension: "d" } },
        entities: { wink: { card: "entities/wink.rn" } },
      }),
    );
    const env = okEnv([layer]);
    expect(env.tags.get("wink" as never)).toBeDefined();
    const entities = rec(env).entities as ReadonlyMap<string, unknown>;
    expect(entities.get("wink")).toBeDefined();
  });
});

describe("digest byte-stability (§1.5)", () => {
  test("theorem oracles: the m2 fixture environment and EMPTY digest their pre-change literals", () => {
    const user = okLayer(m2Text("REGISTRY_USER_LAYER"));
    const corpus = okLayer(m2Text("QUERY_CORPUS_REGISTRY"));
    expect(okEnv([user, corpus]).digest).toBe(M2_FIXTURE_ENV_DIGEST);
    expect(M.EMPTY_ENVIRONMENT.digest).toBe(EMPTY_ENVIRONMENT_DIGEST);
    for (const kind of ["entities", "propositions", "adapters", "poolPolicies"]) {
      const held = rec(M.EMPTY_ENVIRONMENT)[kind] as ReadonlyMap<string, unknown>;
      expect(held instanceof Map).toBe(true);
      expect(held.size).toBe(0);
    }
  });

  test("empty sections contribute zero bytes; non-empty @2 content moves the digest", () => {
    const dims = {
      d: {
        scale: "ratio",
        integersOnly: false,
        domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true },
        pool: "none",
      },
    };
    const tags = { t: { dimension: "d" } };
    // A dimensions/tags-only @2 file is legal, defaults its new sections to
    // empty, and digests byte-identically to the same content spelled @1.
    const minimal = okLayer(JSON.stringify({ schemaVersion: "renown/registry@2", dimensions: dims, tags }));
    for (const kind of ["entities", "propositions", "adapters", "poolPolicies"]) {
      expect((rec(minimal)[kind] as readonly unknown[]).length).toBe(0);
    }
    const at1 = okEnv([okLayer(JSON.stringify({ schemaVersion: "renown/registry@1", dimensions: dims, tags }))]);
    const at2 = okEnv([minimal]);
    expect(at2.digest).toBe(at1.digest);

    const full = JSON.parse(r1Text("REGISTRY_V2")) as Record<string, unknown>;
    const trimmed = {
      schemaVersion: "renown/registry@2",
      dimensions: full.dimensions,
      tags: full.tags,
    };
    const withKinds = okEnv([okLayer(r1Text("REGISTRY_V2"))]);
    const withoutKinds = okEnv([okLayer(JSON.stringify(trimmed))]);
    expect(withKinds.digest).not.toBe(withoutKinds.digest);
    expect(withKinds.digest).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("RN006 unchanged (§1.4)", () => {
  test("checkDeclarations ignores the four new kinds and pool; the m2 firing table still fires", async () => {
    const { parseDocument, profileForPath } = await import("@soverain/renown-core");
    const env = okEnv([okLayer(r1Text("REGISTRY_V2"))]);
    const profile = profileForPath("a.rn");
    if (profile === null) throw new Error("no markdown profile");
    const outcome = parseDocument("{<x ^e_acme-corp bare and ^evidence7 and ^peak_signal[150]>}\n", {
      documentId: "a.rn" as never,
      profile,
    });
    if (!outcome.ok) throw new Error("fixture does not parse");
    const diagnostics = M.checkDeclarations(outcome.graph, env);
    // Exactly the peak_signal domain violation: the entity-handle occurrence is
    // an undeclared tag name, and evidence's `pool: "sum"` imposes nothing.
    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]!.code).toBe("RN006");
    expect(diagnostics[0]!.message).toContain("peak-signal");
  });
});
