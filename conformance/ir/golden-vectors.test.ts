/**
 * Red-phase suite for conformance/ir/golden-vectors.ts
 * Contract: specs/contracts/m1-interfaces.md §5.1 (golden-definitions schema,
 * five pinned inputs; the W2 task computes canonical/sha256 once, self-checks
 * encode∘decode round-trips, resolves process-min's null ref digests, and the
 * file freezes as the TypeScript↔Rust anchor), §5.2 (decimal cross-check —
 * the sanctioned dual implementation, ADR-0005), §5.3 (this task adds the
 * IR_GOLDEN_DEFINITIONS / IR_DECIMALS exports to conformance/fixtures.ts).
 *
 * Module surface under test (implemented by this task):
 *   loadGoldenFile(): parsed + shape-checked golden-definitions.json
 *   verifyGoldenFile(file): names of vectors whose canonical/sha256 do not
 *     reproduce under @soverain/soverain-ir; [] = frozen file is green.
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 fixture-shape-and-exports → 6
 *   2 vectors-reproduce         → 13
 *   3 decimal-cross-check       → 20
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as GV from "./golden-vectors.ts";
import * as IR from "../../packages/soverain-ir/src/index.ts";
import * as RT from "../../packages/renown-core/src/types.ts";
import * as FIX from "../fixtures.ts";

type GoldenFile = {
  schemaVersion: string;
  vectors: readonly {
    name: string;
    _note?: string;
    definition: Record<string, unknown>;
    canonical: string | null;
    sha256: string | null;
  }[];
};

const PINNED_NAMES = ["scope-min", "desk-rule", "spectacle-guided", "process-min", "effects-imports"];
const load = () => (GV as { loadGoldenFile: () => GoldenFile }).loadGoldenFile();

describe("fixture shape and fixtures.ts exports (§5.1, §5.3)", () => {
  test("IR_GOLDEN_DEFINITIONS is exported as a resolvable URL", () => {
    const url = (FIX as Record<string, unknown>).IR_GOLDEN_DEFINITIONS as URL;
    expect(url).toBeInstanceOf(URL);
    expect(existsSync(fileURLToPath(url))).toBe(true);
  });

  test("IR_DECIMALS is exported as a resolvable URL", () => {
    const url = (FIX as Record<string, unknown>).IR_DECIMALS as URL;
    expect(url).toBeInstanceOf(URL);
    expect(existsSync(fileURLToPath(url))).toBe(true);
  });

  test("loadGoldenFile parses the pinned schema with five vectors", () => {
    const file = load();
    expect(file.schemaVersion).toBe("soverain/ir-golden@1");
    expect(file.vectors.length).toBe(5);
  });

  test("vector names are exactly the five pinned inputs, in file order", () => {
    expect(load().vectors.map((v) => v.name)).toEqual(PINNED_NAMES);
  });

  test("every definition pins namespace, compilerVersion, and provenance", () => {
    for (const v of load().vectors) {
      expect(v.definition.namespace).toBe("soverain.dev");
      expect(v.definition.compilerVersion).toBe("m1");
      expect(v.definition.provenance).toEqual({
        author: "conformance", tool: "golden-vectors", source: null, createdAt: "2026-07-27T00:00:00Z",
      });
    }
  });

  test("kinds cover scope, desk, spectacle, process, and setup", () => {
    expect(load().vectors.map((v) => v.definition.kind))
      .toEqual(["scope", "desk", "spectacle", "process", "setup"]);
  });
});

describe("vectors are computed, frozen, and reproducible (§5.1)", () => {
  test("every canonical is a filled single-line string (W2 fills the nulls)", () => {
    for (const v of load().vectors) {
      expect(typeof v.canonical).toBe("string");
      expect((v.canonical as string).length).toBeGreaterThan(0);
      expect(v.canonical as string).not.toContain("\n");
    }
  });

  test("every sha256 is filled 64-char lowercase hex", () => {
    for (const v of load().vectors) {
      expect(v.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  test("no vector retains a _note placeholder after W2 resolution", () => {
    for (const v of load().vectors) expect(v._note).toBeUndefined();
  });

  test("each canonical decodes through the validating decoder", () => {
    for (const v of load().vectors) {
      const out = IR.decodeDefinition(v.canonical as string) as { ok: boolean };
      expect(out.ok).toBe(true);
    }
  });

  test("encode ∘ decode reproduces each canonical byte-for-byte", () => {
    for (const v of load().vectors) {
      const out = IR.decodeDefinition(v.canonical as string) as { ok: true; definition: never };
      expect(IR.encodeCanonical(out.definition)).toBe(v.canonical as string);
    }
  });

  test("sha256 fields equal sha256(utf8(canonical))", () => {
    for (const v of load().vectors) {
      expect(createHash("sha256").update(v.canonical as string, "utf8").digest("hex")).toBe(v.sha256 as string);
    }
  });

  test("process-min refs resolve to scope-min's digest (nulls filled)", () => {
    const file = load();
    const scopeMin = file.vectors.find((v) => v.name === "scope-min")!;
    const processMin = file.vectors.find((v) => v.name === "process-min")!;
    const body = (processMin.definition.intension as { process: Record<string, { id: string; digest: string }> }).process;
    for (const field of ["goal", "substrate", "criteria", "method", "scope"]) {
      expect(body[field]!.id).toBe("scope-min");
      expect(body[field]!.digest).toBe(scopeMin.sha256 as string);
    }
    const imports = processMin.definition.importGraph as readonly { id: string; digest: string }[];
    expect(imports.length).toBe(1);
    expect(imports[0]!.digest).toBe(scopeMin.sha256 as string);
  });
});

describe("decimal cross-check — dual implementation stays identical (§5.2)", () => {
  type DecimalVector = { input: string; canonical: string | null };
  const decimals = (): DecimalVector[] =>
    JSON.parse(readFileSync(fileURLToPath((FIX as Record<string, unknown>).IR_DECIMALS as URL), "utf8"));

  test("decimals.json carries the contractual vector set", () => {
    const vs = decimals();
    expect(vs.length).toBeGreaterThanOrEqual(18);
    for (const v of vs) {
      expect(typeof v.input).toBe("string");
      expect(v.canonical === null || typeof v.canonical === "string").toBe(true);
    }
  });

  test("renown-core canonicalDecimal agrees on every vector", () => {
    for (const v of decimals()) {
      expect(RT.canonicalDecimal(v.input)).toBe(v.canonical as never);
    }
  });

  test("canonical outputs are fixpoints of canonicalDecimal", () => {
    for (const v of decimals()) {
      if (v.canonical !== null) {
        expect(RT.canonicalDecimal(v.canonical)).toBe(v.canonical as never);
      }
    }
  });

  test("ir accepts canonical integer strings as revisions", () => {
    const scopeMin = load().vectors.find((v) => v.name === "scope-min")!;
    const decoded = (IR.decodeDefinition(scopeMin.canonical as string) as { ok: true; definition: Record<string, unknown> }).definition;
    for (const v of decimals()) {
      if (v.canonical !== null && v.input === v.canonical && /^(0|[1-9][0-9]*)$/.test(v.input)) {
        const text = IR.encodeCanonical({ ...decoded, revision: v.input } as never);
        expect((IR.decodeDefinition(text) as { ok: boolean }).ok).toBe(true);
      }
    }
  });

  test("ir rejects non-canonical integer spellings in revision (IR003)", () => {
    const scopeMin = load().vectors.find((v) => v.name === "scope-min")!;
    const text = (scopeMin.canonical as string).replace('"revision":"0"', '"revision":"05"');
    const out = IR.decodeDefinition(text) as { ok: boolean; errors?: readonly { code: string }[] };
    expect(out.ok).toBe(false);
    expect((out.errors ?? []).map((e) => e.code)).toContain("IR003");
  });

  test("verifyGoldenFile is green over the frozen fixture", () => {
    expect((GV as { verifyGoldenFile: (f: GoldenFile) => readonly string[] }).verifyGoldenFile(load())).toEqual([]);
  });

  test("verifyGoldenFile flags tampered vectors by name", () => {
    const file = load();
    const tampered: GoldenFile = {
      ...file,
      vectors: file.vectors.map((v, i) =>
        i === 0 ? { ...v, sha256: "0".repeat(64) } : v,
      ),
    };
    const bad = (GV as { verifyGoldenFile: (f: GoldenFile) => readonly string[] }).verifyGoldenFile(tampered);
    expect(bad).toContain("scope-min");
  });
});
