/**
 * Red-phase suite for packages/soverain-ir/src/types.ts
 * Contract: specs/contracts/m1-interfaces.md §3.1 (Definition record, seven
 * nominal kinds via KIND_VALUES, eight named ops via IR_OP_NAMES — semantics
 * land with consuming packages); specs/normative/definition-protocol-1.0.md
 * §1–§3. Kernel types arrive as type-only imports (ADR-0005: ir depends on
 * kernel); this module ships no runtime kernel dependency.
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 definition-kinds → 6
 *   2 op-vocabulary    → 12
 *   3 module-surface   → 18
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import * as M from "../src/types.ts";

const GOLDEN = new URL("../../../conformance/fixtures/ir/golden-definitions.json", import.meta.url);

describe("the seven definition kinds (definition-protocol-1.0 §2)", () => {
  test("KIND_VALUES has exactly seven entries", () => {
    expect(M.KIND_VALUES.length).toBe(7);
  });

  test("KIND_VALUES contains every contractual sort", () => {
    for (const kind of ["desk", "scope", "rag-declaration", "spectacle", "sprint", "process", "setup"]) {
      expect(M.KIND_VALUES).toContain(kind as never);
    }
  });

  test("KIND_VALUES has no duplicates", () => {
    expect(new Set(M.KIND_VALUES).size).toBe(M.KIND_VALUES.length);
  });

  test("rag-declaration is spelled with a hyphen", () => {
    expect(M.KIND_VALUES).toContain("rag-declaration" as never);
    expect(M.KIND_VALUES).not.toContain("rag_declaration" as never);
  });

  test("kinds are lowercase hyphenated words", () => {
    for (const kind of M.KIND_VALUES) expect(kind).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
  });

  test("no envelope or kernel names leak into the sorts", () => {
    for (const notAKind of ["definition", "paper", "book", "note", "print", "form", "rag"]) {
      expect(M.KIND_VALUES).not.toContain(notAKind as never);
    }
  });
});

describe("the eight named operations (definition-protocol-1.0 §3)", () => {
  test("IR_OP_NAMES has exactly eight entries", () => {
    expect(M.IR_OP_NAMES.length).toBe(8);
  });

  test("IR_OP_NAMES contains every contractual op", () => {
    for (const op of ["meet", "join", "difference", "restrict_resources", "annotates", "govern", "then", "worklist_of"]) {
      expect(M.IR_OP_NAMES).toContain(op as never);
    }
  });

  test("IR_OP_NAMES has no duplicates", () => {
    expect(new Set(M.IR_OP_NAMES).size).toBe(M.IR_OP_NAMES.length);
  });

  test("underscore spellings are exact", () => {
    expect(M.IR_OP_NAMES).toContain("restrict_resources" as never);
    expect(M.IR_OP_NAMES).toContain("worklist_of" as never);
    expect(M.IR_OP_NAMES).not.toContain("restrict-resources" as never);
  });

  test("ops are lowercase words with underscores", () => {
    for (const op of M.IR_OP_NAMES) expect(op).toMatch(/^[a-z]+(?:_[a-z]+)*$/);
  });

  test("kind and op vocabularies do not overlap", () => {
    for (const op of M.IR_OP_NAMES) expect(M.KIND_VALUES).not.toContain(op as never);
  });
});

describe("module surface (§3.1)", () => {
  test("KIND_VALUES and IR_OP_NAMES are exported", () => {
    expect("KIND_VALUES" in M).toBe(true);
    expect("IR_OP_NAMES" in M).toBe(true);
  });

  test("both vocabularies are plain arrays of strings", () => {
    expect(Array.isArray(M.KIND_VALUES)).toBe(true);
    expect(Array.isArray(M.IR_OP_NAMES)).toBe(true);
    for (const v of [...M.KIND_VALUES, ...M.IR_OP_NAMES]) expect(typeof v).toBe("string");
  });

  test("the two vocabularies are distinct arrays", () => {
    expect(M.KIND_VALUES as unknown).not.toBe(M.IR_OP_NAMES as unknown);
  });

  test("the module has no default export", () => {
    expect((M as Record<string, unknown>).default).toBeUndefined();
  });

  test("every golden-vector definition kind is a KIND_VALUES member (§5.1 cross-link)", () => {
    const golden = JSON.parse(readFileSync(GOLDEN, "utf8")) as {
      vectors: readonly { definition: { kind: string } }[];
    };
    expect(golden.vectors.length).toBe(5);
    for (const v of golden.vectors) {
      expect(M.KIND_VALUES).toContain(v.definition.kind as never);
    }
  });

  test("golden vectors exercise scope, desk, spectacle, process, and setup", () => {
    const golden = JSON.parse(readFileSync(GOLDEN, "utf8")) as {
      vectors: readonly { definition: { kind: string } }[];
    };
    expect(golden.vectors.map((v) => v.definition.kind).sort())
      .toEqual(["desk", "process", "scope", "setup", "spectacle"]);
  });
});
