/**
 * Red-phase suite for packages/renown-index/src/registry.ts
 * Contract: specs/contracts/m2-interfaces.md §2.2 (renown/registry@1 format,
 * conjunctive merge, RN006 firing table a–f, environment digest, EMPTY
 * degenerate theorem), §5.3 (this task creates conformance/fixtures-m2.ts —
 * architecture.md §4 addendum 6: conformance/fixtures.ts is frozen this wave),
 * §4.2 (RX006/RX008). Normative: renown-spec-1.0.md §4.6 (never resolved by
 * precedence), §5.2 (scales), renown-types-1.0.md §5 (interval containment
 * proved bound-by-bound).
 *
 * Single subtask: 15 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument, profileForPath } from "@soverain/renown-core";
import * as FIX from "../../../conformance/fixtures-m2.ts";
import * as M from "../src/registry.ts";

const fixtureUrl = (name: string): URL => {
  const value = (FIX as Record<string, unknown>)[name];
  if (!(value instanceof URL)) throw new Error(`fixtures-m2.ts does not export URL ${name}`);
  return value;
};
const fixtureText = (name: string): string => readFileSync(fileURLToPath(fixtureUrl(name)), "utf8");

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

const layerJson = (dimensions: object, tags: object): string =>
  JSON.stringify({ schemaVersion: "renown/registry@1", dimensions, tags });

const graphOf = (source: string, documentId: string) => {
  const profile = profileForPath(documentId);
  if (profile === null) throw new Error(`no profile for ${documentId}`);
  const outcome = parseDocument(source, { documentId: documentId as never, profile });
  if (!outcome.ok) throw new Error(`fixture does not parse: ${JSON.stringify(outcome.diagnostics)}`);
  return outcome.graph;
};

describe("fixtures-m2.ts (§5.3 — created by this task)", () => {
  test("exports the seven M2 fixture URLs and each names an existing file", () => {
    for (const name of [
      "QUERY_CORPUS_DIR",
      "QUERY_WORKED_EXAMPLE",
      "QUERY_MODIFIERS",
      "QUERY_VIOLATIONS",
      "QUERY_CORPUS_REGISTRY",
      "REGISTRY_USER_LAYER",
      "REGISTRY_CONFLICT",
    ]) {
      expect(existsSync(fileURLToPath(fixtureUrl(name)))).toBe(true);
    }
  });
});

describe("parseRegistryFile (§2.2)", () => {
  test("accepts the pre-committed corpus layer with contract defaults for absent fields", () => {
    const layer = okLayer(fixtureText("QUERY_CORPUS_REGISTRY"));
    expect(layer.dimensions.length).toBe(4);
    expect(layer.tags.length).toBe(4);
    const salience = layer.dimensions.find((d) => d.name === "salience")!;
    expect(salience.scale).toBe("ordinal");
    expect(salience.integersOnly).toBe(true);
    expect(salience.encoding).toBeNull();
    expect(salience.pool).toBe("none");
    expect(salience.domain).toEqual({ lo: "0", hi: "100", loClosed: true, hiClosed: true } as never);
    const modelYear = layer.dimensions.find((d) => d.name === "model-year")!;
    expect(modelYear.domain).toBeNull();
    const confidenceTag = layer.tags.find((t) => t.name === ("confidence" as never))!;
    expect(confidenceTag.dimension).toBe("confidence");
    expect(confidenceTag.required).toBe(false);
    expect(confidenceTag.modifierKinds).toBeNull();
  });

  test("rejects malformed JSON, wrong schemaVersion, and unknown fields with RX008", () => {
    const broken = M.parseRegistryFile("{not json");
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.errors[0]!.code).toBe("RX008");
    // @2 became valid under r1 §1.1 [ADR-0007]; @3 is the unknown-version probe.
    const wrongVersion = M.parseRegistryFile(
      JSON.stringify({ schemaVersion: "renown/registry@3", dimensions: {}, tags: {} }),
    );
    expect(wrongVersion.ok).toBe(false);
    if (!wrongVersion.ok) expect(wrongVersion.errors[0]!.code).toBe("RX008");
    const unknownField = M.parseRegistryFile(
      JSON.stringify({ schemaVersion: "renown/registry@1", dimensions: {}, tags: {}, extra: 1 }),
    );
    expect(unknownField.ok).toBe(false);
    if (!unknownField.ok) expect(unknownField.errors[0]!.code).toBe("RX008");
  });
});

describe("conjunctive merge (§2.2.2, renown-spec §4.6)", () => {
  test("narrower domain wins: corpus salience [0,100] ∧ user salience [0,50] = [0,50]", () => {
    const env = okEnv([okLayer(fixtureText("QUERY_CORPUS_REGISTRY")), okLayer(fixtureText("REGISTRY_USER_LAYER"))]);
    const salience = env.dimensions.get("salience")!;
    expect(salience.domain).toEqual({ lo: "0", hi: "50", loClosed: true, hiClosed: true } as never);
  });

  test("an incompatible re-declaration is RX006 in either layer order — never resolved by precedence", () => {
    const corpus = okLayer(fixtureText("QUERY_CORPUS_REGISTRY"));
    const conflict = okLayer(fixtureText("REGISTRY_CONFLICT"));
    for (const layers of [[corpus, conflict], [conflict, corpus]] as const) {
      const outcome = M.mergeRegistryLayers(layers);
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "RX006")).toBe(true);
    }
  });

  test("an empty domain intersection is RX006", () => {
    const a = okLayer(
      layerJson(
        { d: { scale: "ratio", integersOnly: false, domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true }, pool: "none" } },
        {},
      ),
    );
    const b = okLayer(
      layerJson(
        { d: { scale: "ratio", integersOnly: false, domain: { lo: "2", hi: "3", loClosed: true, hiClosed: true }, pool: "none" } },
        {},
      ),
    );
    const outcome = M.mergeRegistryLayers([a, b]);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "RX006")).toBe(true);
  });

  test("tags: required OR-combines, modifierKinds intersect, empty intersection is RX006", () => {
    const dim = { d: { scale: "ratio", integersOnly: false, pool: "none" } };
    const a = okLayer(layerJson(dim, { t: { dimension: "d", required: false, modifierKinds: ["scalar", "interval"] } }));
    const b = okLayer(layerJson(dim, { t: { dimension: "d", required: true, modifierKinds: ["interval", "set"] } }));
    const env = okEnv([a, b]);
    const tag = env.tags.get("t" as never)!;
    expect(tag.required).toBe(true);
    expect(tag.modifierKinds).toEqual(["interval"] as never);

    const c = okLayer(layerJson(dim, { t: { dimension: "d", required: false, modifierKinds: ["set"] } }));
    const clash = M.mergeRegistryLayers([a, c]);
    expect(clash.ok).toBe(false);
    if (!clash.ok) expect(clash.errors.some((e) => e.code === "RX006")).toBe(true);
  });
});

describe("environment digest (§2.2.4)", () => {
  test("digest is 64-hex, layer-order-independent for compatible layers, and EMPTY is a real digest", () => {
    const corpus = okLayer(fixtureText("QUERY_CORPUS_REGISTRY"));
    const user = okLayer(fixtureText("REGISTRY_USER_LAYER"));
    const ab = okEnv([corpus, user]);
    const ba = okEnv([user, corpus]);
    expect(ab.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(ab.digest).toBe(ba.digest);
    expect(M.EMPTY_ENVIRONMENT.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(M.EMPTY_ENVIRONMENT.digest).not.toBe(ab.digest);
    expect(M.environmentDigest({ dimensions: M.EMPTY_ENVIRONMENT.dimensions, tags: M.EMPTY_ENVIRONMENT.tags })).toBe(
      M.EMPTY_ENVIRONMENT.digest,
    );
  });
});

describe("loadRegistryEnvironment (§2.2.1)", () => {
  test("merges the user layer at $SOVERAIN_HOME/renown/registry.json with the corpus layer", () => {
    const home = mkdtempSync(join(tmpdir(), "rx-home-"));
    const corpusRoot = mkdtempSync(join(tmpdir(), "rx-corpus-"));
    mkdirSync(join(home, "renown"), { recursive: true });
    writeFileSync(join(home, "renown", "registry.json"), fixtureText("REGISTRY_USER_LAYER"));
    writeFileSync(join(corpusRoot, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
    const outcome = M.loadRegistryEnvironment(corpusRoot, { SOVERAIN_HOME: home });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const salience = outcome.environment.dimensions.get("salience")!;
      expect(salience.domain!.hi).toBe("50");
    }
  });

  test("missing files are empty layers: no registries at all yields the EMPTY digest", () => {
    const home = mkdtempSync(join(tmpdir(), "rx-home-"));
    const corpusRoot = mkdtempSync(join(tmpdir(), "rx-corpus-"));
    const outcome = M.loadRegistryEnvironment(corpusRoot, { SOVERAIN_HOME: home });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.environment.digest).toBe(M.EMPTY_ENVIRONMENT.digest);
  });
});

describe("checkDeclarations — RN006 (§2.2.3)", () => {
  test("(c) a scalar outside the domain fires RN006 with the span pinned to the occurrence lexeme", () => {
    const source = readFileSync(fileURLToPath(fixtureUrl("QUERY_VIOLATIONS")), "utf8");
    const graph = graphOf(source, "violations.rn");
    const env = okEnv([okLayer(fixtureText("QUERY_CORPUS_REGISTRY"))]);
    const diagnostics = M.checkDeclarations(graph, env);
    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]!.code).toBe("RN006");
    expect(diagnostics[0]!.severity).toBe("error");
    const span = diagnostics[0]!.span as { startByte: number; endByte: number } | null;
    expect(span).not.toBeNull();
    expect(source.slice(span!.startByte, span!.endByte)).toBe("judgment[2]");
  });

  test("(a)+(b): modifier kind outside modifierKinds, and interval syntax on nominal-numeric, fire RN006", () => {
    const env = okEnv([
      okLayer(
        layerJson(
          {
            code: { scale: "nominal-numeric", integersOnly: true, pool: "none" },
            score: { scale: "ratio", integersOnly: false, pool: "none" },
          },
          {
            hull: { dimension: "code" },
            score: { dimension: "score", modifierKinds: ["scalar"] },
          },
        ),
      ),
    ]);
    expect(M.checkDeclarations(graphOf("{<x ^hull[1,2]>}\n", "a.rn"), env).map((d) => d.code)).toEqual(["RN006"]);
    expect(M.checkDeclarations(graphOf("{<x ^hull7 and ^hull{1,2}>}\n", "b.rn"), env)).toEqual([] as never);
    expect(M.checkDeclarations(graphOf("{<x ^score[0,1]>}\n", "c.rn"), env).map((d) => d.code)).toEqual(["RN006"]);
  });

  test("(d)+(e): interval containment honors openness; integersOnly rejects fractional scalars, not intervals", () => {
    const env = okEnv([
      okLayer(
        layerJson(
          {
            frac: { scale: "ratio", integersOnly: false, domain: { lo: "0", hi: "1", loClosed: true, hiClosed: false }, pool: "none" },
            whole: { scale: "ordinal", integersOnly: true, domain: { lo: "0", hi: "10", loClosed: true, hiClosed: true }, pool: "none" },
          },
          { frac: { dimension: "frac" }, whole: { dimension: "whole" } },
        ),
      ),
    ]);
    // [0,1] is not wholly inside [0,1): the closed upper bound violates (proved, not sampled).
    expect(M.checkDeclarations(graphOf("{<x ^frac[0,1]>}\n", "a.rn"), env).map((d) => d.code)).toEqual(["RN006"]);
    expect(M.checkDeclarations(graphOf("{<x ^frac[0,1)>}\n", "b.rn"), env)).toEqual([] as never);
    expect(M.checkDeclarations(graphOf("{<x ^whole{0.5,2}>}\n", "c.rn"), env).map((d) => d.code)).toEqual(["RN006"]);
    // Intervals on integer dimensions are legal and denote their admitted integers.
    expect(M.checkDeclarations(graphOf("{<x ^whole[0.5,2.5]>}\n", "d.rn"), env)).toEqual([] as never);
  });

  test("(f) required:true rejects bare occurrences; undeclared tags never violate", () => {
    const env = okEnv([
      okLayer(
        layerJson(
          { conf: { scale: "probability", encoding: "unit", integersOnly: false, domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true }, pool: "none" } },
          { conf: { dimension: "conf", required: true } },
        ),
      ),
    ]);
    expect(M.checkDeclarations(graphOf("{<x ^conf>}\n", "a.rn"), env).map((d) => d.code)).toEqual(["RN006"]);
    expect(M.checkDeclarations(graphOf("{<x ^conf[0.5]>}\n", "b.rn"), env)).toEqual([] as never);
    expect(M.checkDeclarations(graphOf("{<x ^mystery99 and ^unheard[9,10]>}\n", "c.rn"), env)).toEqual([] as never);
  });

  test("the EMPTY environment accepts every valid graph (the M1 Prop 6 instance stays a theorem)", () => {
    const source = readFileSync(fileURLToPath(fixtureUrl("QUERY_WORKED_EXAMPLE")), "utf8");
    expect(M.checkDeclarations(graphOf(source, "worked-example.rn"), M.EMPTY_ENVIRONMENT)).toEqual([] as never);
    const modifiers = readFileSync(fileURLToPath(fixtureUrl("QUERY_MODIFIERS")), "utf8");
    expect(M.checkDeclarations(graphOf(modifiers, "modifiers.rn"), M.EMPTY_ENVIRONMENT)).toEqual([] as never);
  });
});
