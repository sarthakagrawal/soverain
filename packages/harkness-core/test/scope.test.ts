/**
 * Red-phase suite for packages/harkness-core/src/scope.ts
 * Contract: specs/contracts/m3-interfaces.rn §1.2 (template algebra; field
 * restriction to {operation, resource}; matches() is pure membership with NO
 * authority; templateAllows throws HK001 with the exact string; neutralScope
 * fail-closed; guidance travels by clause identity), §4 (HK001/HK002).
 * Normative: harkness-grounding-1.0.md ("pure ArkType membership through
 * matches()"), authority-model-1.0.md §4.2 (composition can only narrow),
 * kernel-1.0.md (composition never rebrands).
 *
 * Single subtask: 14 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { prefix, eq, glob, has } from "@soverain/soverain-kernel";
import { UNGROUNDED_SCOPE_ERROR } from "../src/types.ts";
import * as M from "../src/scope.ts";

const codeOf = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? null;
  }
};

const readSrc = () =>
  M.scope({
    noun: "read-src",
    guidance: "Read and list sources under src/ and nothing else.",
    operations: ["fs.read", "fs.list"],
    resources: prefix("resource", "src/"),
  });

const writeDocs = () =>
  M.scope({
    noun: "write-docs",
    guidance: "Write documentation under docs/.",
    operations: ["fs.write", "fs.create"],
    resources: glob("resource", "docs/**"),
  });

/** Every atom of a form expression, pre-order. */
function atomsOf(expr: unknown): readonly { noun: string; guidance: string }[] {
  const out: { noun: string; guidance: string }[] = [];
  const walk = (node: unknown): void => {
    const n = node as { op: string; value?: { noun: string; guidance: string }; forms?: unknown[]; form?: unknown };
    if (n.op === "atom" && n.value !== undefined) out.push({ noun: n.value.noun, guidance: n.value.guidance });
    for (const child of n.forms ?? []) walk(child);
    if (n.form !== undefined) walk(n.form);
  };
  walk(expr);
  return out;
}

describe("scope() construction (§1.2)", () => {
  test("builds a template whose paper carries the atom noun and guidance", () => {
    const template = readSrc();
    const atoms = atomsOf(template.paper);
    expect(atoms.length).toBe(1);
    expect(atoms[0]!.noun).toBe("read-src");
    expect(atoms[0]!.guidance).toBe("Read and list sources under src/ and nothing else.");
  });

  test("rejects rules over fields outside {operation, resource} with HK002", () => {
    expect(
      codeOf(() =>
        M.scope({ noun: "leak", guidance: "g.", operations: ["fs.read"], resources: eq("process", "x") }),
      ),
    ).toBe("HK002");
    expect(
      codeOf(() =>
        M.scope({ noun: "leak", guidance: "g.", operations: ["fs.read"], resources: has("labels", "x") }),
      ),
    ).toBe("HK002");
  });

  test("rejects bad nouns and empty guidance with HK002", () => {
    expect(
      codeOf(() => M.scope({ noun: "Bad Noun", guidance: "g.", operations: ["fs.read"], resources: prefix("resource", "s/") })),
    ).toBe("HK002");
    expect(
      codeOf(() => M.scope({ noun: "fine", guidance: "", operations: ["fs.read"], resources: prefix("resource", "s/") })),
    ).toBe("HK002");
  });
});

describe("matches() — pure membership, no authority (§1.2.2)", () => {
  test("admits actions the operations and resource rule both admit", () => {
    const template = readSrc();
    expect(M.matches(template, { operation: "fs.read", resource: "src/app.ts" })).toBe(true);
    expect(M.matches(template, { operation: "fs.list", resource: "src/lib" })).toBe(true);
  });

  test("denies the wrong operation and the wrong resource", () => {
    const template = readSrc();
    expect(M.matches(template, { operation: "fs.write", resource: "src/app.ts" })).toBe(false);
    expect(M.matches(template, { operation: "fs.read", resource: "docs/readme.md" })).toBe(false);
  });

  test("is workspace-blind: membership never consults a filesystem", () => {
    const template = readSrc();
    expect(M.matches(template, { operation: "fs.read", resource: "src/definitely/not/created/anywhere.ts" })).toBe(true);
    const again = M.matches(template, { operation: "fs.read", resource: "src/definitely/not/created/anywhere.ts" });
    expect(again).toBe(true);
  });
});

describe("the contractual throw (§1.2.3)", () => {
  test("templateAllows throws HarknessError HK001 whose message is exactly UNGROUNDED_SCOPE_ERROR", () => {
    const template = readSrc();
    let caught: unknown = null;
    try {
      M.templateAllows(template);
    } catch (error) {
      caught = error;
    }
    expect(caught).not.toBeNull();
    expect((caught as { code?: string }).code).toBe("HK001");
    expect((caught as Error).message).toBe(UNGROUNDED_SCOPE_ERROR);
  });
});

describe("composition — template algebra only (§1.2, invariant 2)", () => {
  test("andScope narrows: the conjunction admits only what both admit", () => {
    const both = M.andScope(readSrc(), writeDocs());
    const samples = [
      { operation: "fs.read", resource: "src/app.ts" },
      { operation: "fs.write", resource: "docs/a.md" },
      { operation: "fs.read", resource: "docs/a.md" },
      { operation: "fs.write", resource: "src/app.ts" },
    ];
    for (const action of samples) {
      const conj = M.matches(both, action);
      expect(conj).toBe(M.matches(readSrc(), action) && M.matches(writeDocs(), action));
    }
  });

  test("orScope is the visibly distinct union constructor", () => {
    const either = M.orScope(readSrc(), writeDocs());
    expect(M.matches(either, { operation: "fs.read", resource: "src/app.ts" })).toBe(true);
    expect(M.matches(either, { operation: "fs.write", resource: "docs/a.md" })).toBe(true);
    expect(M.matches(either, { operation: "fs.delete", resource: "secrets/key.txt" })).toBe(false);
  });

  test("excludeScope subtracts: exclude(x,y) admits x-actions y does not admit", () => {
    const readAll = M.scope({
      noun: "read-all",
      guidance: "Read everything.",
      operations: ["fs.read"],
      resources: glob("resource", "**"),
    });
    const carved = M.excludeScope(readAll, readSrc());
    expect(M.matches(carved, { operation: "fs.read", resource: "docs/a.md" })).toBe(true);
    expect(M.matches(carved, { operation: "fs.read", resource: "src/app.ts" })).toBe(false);
  });

  test("guidance travels by clause identity — nothing concatenates prose (§1.2.5)", () => {
    const composed = M.andScope(readSrc(), writeDocs());
    const guidances = atomsOf(composed.paper).map((a) => a.guidance);
    expect(guidances).toContain("Read and list sources under src/ and nothing else.");
    expect(guidances).toContain("Write documentation under docs/.");
    expect(guidances.length).toBe(2);
  });
});

describe("neutralScope (§1.2.4)", () => {
  test("matches nothing and is detected by containsNeutral, composed or alone", () => {
    expect(M.matches(M.neutralScope, { operation: "fs.read", resource: "src/app.ts" })).toBe(false);
    expect(M.containsNeutral(M.neutralScope)).toBe(true);
    expect(M.containsNeutral(M.andScope(readSrc(), M.neutralScope))).toBe(true);
    expect(M.containsNeutral(readSrc())).toBe(false);
  });
});

describe("parseScopeTemplate — the boundary validator (§1.2)", () => {
  test("accepts a plain-JSON template input and the result matches like scope()", () => {
    const outcome = M.parseScopeTemplate({
      noun: "read-src",
      guidance: "Read and list sources under src/ and nothing else.",
      operations: ["fs.read", "fs.list"],
      resources: { op: "prefix", field: "resource", value: "src/" },
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(M.matches(outcome.template, { operation: "fs.read", resource: "src/app.ts" })).toBe(true);
      expect(M.matches(outcome.template, { operation: "fs.write", resource: "src/app.ts" })).toBe(false);
    }
  });

  test("rejects functions and out-of-sort fields at the boundary", () => {
    const withFunction = M.parseScopeTemplate({
      noun: "sneaky",
      guidance: "g.",
      operations: ["fs.read"],
      resources: (() => true) as never,
    });
    expect(withFunction.ok).toBe(false);
    const wrongField = M.parseScopeTemplate({
      noun: "leak",
      guidance: "g.",
      operations: ["fs.read"],
      resources: { op: "eq", field: "method", value: "git" },
    });
    expect(wrongField.ok).toBe(false);
    if (!wrongField.ok) expect(wrongField.errors.length).toBeGreaterThan(0);
  });
});
