/**
 * Red-phase suite for packages/soverain-ir/src/encode.ts
 * Contract: specs/contracts/m1-interfaces.rn §3.2 (encodeCanonical /
 * digestDefinition / refOf / decodeDefinition validating + re-encode
 * comparison, IrError), §3.3 canonical-encoding rules 1–7, §4.3 IR001–IR007,
 * §3.4 (ir src/index.ts manifest, [ADR-0005]);
 * specs/normative/definition-protocol-1.0.md §4–§5.
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 canonical-encoding-shape → 7
 *   2 digest-and-ref           → 13
 *   3 decode-validating        → 22
 *   4 canonical-fine-print     → 31
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import * as M from "../src/encode.ts";

const HEX64 = "0123456789abcdef".repeat(4);

/** A minimal scope definition mirroring the golden scope-min input (§5.1). */
function scopeDef(): Record<string, unknown> {
  return {
    id: "scope-min",
    namespace: "soverain.dev",
    kind: "scope",
    intension: {
      expr: "form",
      form: {
        op: "atom",
        value: {
          noun: "scope-min",
          rule: { op: "glob", field: "resource", pattern: "src/**" },
          guidance: "Work atoms whose resource lies under src/.",
        },
      },
    },
    guidance: [],
    revision: "0",
    provenance: { author: "conformance", tool: "encode-suite", source: null, createdAt: "2026-07-27T00:00:00Z" },
    schemaVersion: "soverain/definition@1",
    sourceDigest: HEX64,
    compilerVersion: "m1",
    importGraph: [],
    requiredEffects: [],
  };
}

function setupDef(): Record<string, unknown> {
  return { ...scopeDef(), id: "setup-min", kind: "setup", intension: { expr: "rule", rule: { op: "always" } } };
}

function deskDef(): Record<string, unknown> {
  return {
    ...scopeDef(),
    id: "desk-rule",
    kind: "desk",
    intension: {
      expr: "form",
      form: {
        op: "atom",
        value: {
          noun: "desk-rule",
          rule: { op: "in", field: "operation", values: new Set(["read", null]) },
          guidance: "Reads or unspecified operations.",
        },
      },
    },
  };
}

const enc = (d: Record<string, unknown>) => M.encodeCanonical(d as never);

/** Deterministic sorted-key stringify matching §3.3 for plain JSON values. */
function stringifySorted(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stringifySorted).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value as object).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stringifySorted((value as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Re-encode a mutated parse of a canonical text in canonical format. */
function mutate(canonical: string, edit: (parsed: Record<string, never>) => void): string {
  const parsed = JSON.parse(canonical) as Record<string, never>;
  edit(parsed);
  return stringifySorted(parsed);
}

function decodeCodes(text: string): string[] {
  const out = M.decodeDefinition(text) as { ok: boolean; errors?: readonly { code: string }[] };
  if (out.ok) throw new Error("expected decode failure");
  return (out.errors ?? []).map((e) => e.code);
}

describe("encodeCanonical shape (§3.3 rules 1–4)", () => {
  test("emits one single-line JSON object", () => {
    const text = enc(scopeDef());
    expect(typeof text).toBe("string");
    expect(text).not.toContain("\n");
    expect(text.startsWith("{")).toBe(true);
    expect(() => JSON.parse(text)).not.toThrow();
  });

  test("is a JSON.stringify fixpoint (compact, sorted, normal escaping)", () => {
    const text = enc(scopeDef());
    expect(JSON.stringify(JSON.parse(text))).toBe(text);
  });

  test("top-level keys sort lexicographically", () => {
    expect(Object.keys(JSON.parse(enc(scopeDef())) as object)).toEqual([
      "compilerVersion", "guidance", "id", "importGraph", "intension", "kind",
      "namespace", "provenance", "requiredEffects", "revision", "schemaVersion", "sourceDigest",
    ]);
  });

  test("nested objects sort recursively", () => {
    const parsed = JSON.parse(enc(scopeDef())) as {
      provenance: object;
      intension: { form: { value: object } };
    };
    expect(Object.keys(parsed.provenance)).toEqual(["author", "createdAt", "source", "tool"]);
    expect(Object.keys(parsed.intension.form.value)).toEqual(["guidance", "noun", "rule"]);
  });

  test("no JSON numbers anywhere; revision stays a string", () => {
    const text = enc(scopeDef());
    expect(text).toContain('"revision":"0"');
    const walk = (v: unknown): void => {
      expect(typeof v).not.toBe("number");
      if (Array.isArray(v)) v.forEach(walk);
      else if (v !== null && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(JSON.parse(text));
  });

  test("invalid records are programmer errors: encodeCanonical throws IrError", () => {
    expect(() => enc({ ...scopeDef(), sourceDigest: "nope" })).toThrow(M.IrError);
    expect(() => enc({ ...scopeDef(), revision: "01" })).toThrow(M.IrError);
  });

  test("SCHEMA_VERSION is pinned and embedded", () => {
    expect(M.SCHEMA_VERSION).toBe("soverain/definition@1");
    expect(enc(scopeDef())).toContain('"schemaVersion":"soverain/definition@1"');
  });
});

describe("digestDefinition and refOf (§3.3 rule 7)", () => {
  test("digests are 64 lowercase hex characters", () => {
    expect(M.digestDefinition(scopeDef() as never)).toMatch(/^[0-9a-f]{64}$/);
  });

  test("digest = sha256(utf8(encodeCanonical(d)))", () => {
    const expected = createHash("sha256").update(enc(scopeDef()), "utf8").digest("hex");
    expect(M.digestDefinition(scopeDef() as never)).toBe(expected);
  });

  test("digesting is deterministic", () => {
    expect(M.digestDefinition(scopeDef() as never)).toBe(M.digestDefinition(scopeDef() as never));
  });

  test("any field change moves the digest", () => {
    const base = M.digestDefinition(scopeDef() as never);
    expect(M.digestDefinition({ ...scopeDef(), revision: "1" } as never)).not.toBe(base);
    expect(M.digestDefinition({ ...scopeDef(), namespace: "user" } as never)).not.toBe(base);
  });

  test("refOf returns { id, revision, digest }", () => {
    const ref = M.refOf(scopeDef() as never) as { id: string; revision: string; digest: string };
    expect(ref.id).toBe("scope-min");
    expect(ref.revision).toBe("0");
    expect(Object.keys(ref).sort()).toEqual(["digest", "id", "revision"]);
  });

  test("refOf embeds digestDefinition", () => {
    expect((M.refOf(scopeDef() as never) as { digest: string }).digest)
      .toBe(M.digestDefinition(scopeDef() as never));
  });
});

describe("decodeDefinition — validating, fail-closed (§3.2, §4.3)", () => {
  test("decode ∘ encode round-trips with field fidelity", () => {
    const out = M.decodeDefinition(enc(scopeDef())) as {
      ok: true; definition: { id: string; kind: string; revision: string; namespace: string };
    };
    expect(out.ok).toBe(true);
    expect(out.definition.id).toBe("scope-min");
    expect(out.definition.kind).toBe("scope");
    expect(out.definition.revision).toBe("0");
    expect(out.definition.namespace).toBe("soverain.dev");
  });

  test("decoded in.values rebuilds as a ReadonlySet (§3.3 rule 6)", () => {
    const out = M.decodeDefinition(enc(deskDef())) as {
      ok: true;
      definition: { intension: { form: { value: { rule: { values: ReadonlySet<string | null> } } } } };
    };
    expect(out.ok).toBe(true);
    const values = out.definition.intension.form.value.rule.values;
    expect(values instanceof Set).toBe(true);
    expect(values.has(null)).toBe(true);
    expect(values.has("read")).toBe(true);
  });

  test("unknown fields reject with IR001", () => {
    const text = mutate(enc(scopeDef()), (p) => { (p as Record<string, unknown>).aextra = "x"; });
    expect(decodeCodes(text)).toContain("IR001");
  });

  test("unsupported schemaVersion rejects with IR002", () => {
    const text = mutate(enc(scopeDef()), (p) => { (p as Record<string, unknown>).schemaVersion = "soverain/definition@2"; });
    expect(decodeCodes(text)).toContain("IR002");
  });

  test("format violations reject with IR003", () => {
    const millis = mutate(enc(scopeDef()), (p) => {
      (p as { provenance: { createdAt: string } }).provenance.createdAt = "2026-07-27T00:00:00.000Z";
    });
    expect(decodeCodes(millis)).toContain("IR003");
    const digest = mutate(enc(scopeDef()), (p) => { (p as Record<string, unknown>).sourceDigest = "abc"; });
    expect(decodeCodes(digest)).toContain("IR003");
    const revision = mutate(enc(scopeDef()), (p) => { (p as Record<string, unknown>).revision = "01"; });
    expect(decodeCodes(revision)).toContain("IR003");
  });

  test("closed-expr violations reject with IR004 (via kernel)", () => {
    const text = mutate(enc(setupDef()), (p) => {
      (p as { intension: { rule: unknown } }).intension.rule = { op: "exec", cmd: "rm -rf" };
    });
    expect(decodeCodes(text)).toContain("IR004");
  });

  test("canonical array-order violations reject with IR005", () => {
    const effects = mutate(enc(scopeDef()), (p) => {
      (p as Record<string, unknown>).requiredEffects = ["spawn", "fs-read"];
    });
    expect(decodeCodes(effects)).toContain("IR005");
    const dupEffects = mutate(enc(scopeDef()), (p) => {
      (p as Record<string, unknown>).requiredEffects = ["fs-read", "fs-read"];
    });
    expect(decodeCodes(dupEffects)).toContain("IR005");
    const imports = mutate(enc(scopeDef()), (p) => {
      (p as Record<string, unknown>).importGraph = [
        { digest: HEX64, id: "zeta", revision: "0" },
        { digest: HEX64, id: "alpha", revision: "0" },
      ];
    });
    expect(decodeCodes(imports)).toContain("IR005");
  });

  test("non-canonical input rejects with IR006 (re-encode mismatch)", () => {
    const canonical = enc(scopeDef());
    const spaced = canonical.replace('"id":', '"id": ');
    expect(decodeCodes(spaced)).toContain("IR006");
    const trailing = M.decodeDefinition(canonical + "\n") as { ok: boolean };
    expect(trailing.ok).toBe(false);
  });

  test("kind/intension admissibility mismatches reject with IR007", () => {
    const processKind = mutate(enc(scopeDef()), (p) => { (p as Record<string, unknown>).kind = "process"; });
    expect(decodeCodes(processKind)).toContain("IR007");
    const deskRule = mutate(enc(setupDef()), (p) => { (p as Record<string, unknown>).kind = "desk"; });
    expect(decodeCodes(deskRule)).toContain("IR007");
    const ref = { digest: HEX64, id: "scope-min", revision: "0" };
    const scopeProcess = mutate(enc(scopeDef()), (p) => {
      (p as Record<string, unknown>).intension = {
        expr: "process",
        process: { criteria: ref, goal: ref, method: ref, scope: ref, substrate: ref },
      };
    });
    expect(decodeCodes(scopeProcess)).toContain("IR007");
  });
});

describe("canonical fine print (§3.3 rules 3, 5, 6) and the index manifest (§3.4)", () => {
  const withGuidance = (text: string) => ({
    ...scopeDef(),
    guidance: [{ clauseId: "c1", source: "spec", priority: "1", text }],
  });

  test("string escaping is ECMAScript JSON.stringify semantics", () => {
    const text = enc(withGuidance('He said "hi"\nté'));
    expect(text).toContain('He said \\"hi\\"\\nté');
    expect(text).not.toContain("\\u00e9");
  });

  test("control characters escape as \\u00xx lowercase hex", () => {
    const text = enc(withGuidance(`a${String.fromCharCode(1)}b`));
    expect(text).toContain("a\\u0001b");
  });

  test("lone surrogates reject as IrError carrying IR003", () => {
    try {
      enc(withGuidance("broken \uD800 surrogate"));
      throw new Error("expected IrError");
    } catch (e) {
      expect(e).toBeInstanceOf(M.IrError);
      expect(((e as { issues: readonly { code: string }[] }).issues ?? []).map((i) => i.code)).toContain("IR003");
    }
  });

  test("the encoder rejects unsorted importGraph — it never re-sorts (§3.3 rule 5)", () => {
    const bad = {
      ...scopeDef(),
      importGraph: [
        { id: "zeta", revision: "0", digest: HEX64 },
        { id: "alpha", revision: "0", digest: HEX64 },
      ],
    };
    expect(() => enc(bad)).toThrow(M.IrError);
  });

  test("importGraph revisions order numerically, duplicates reject", () => {
    const ok = {
      ...scopeDef(),
      importGraph: [
        { id: "x", revision: "2", digest: HEX64 },
        { id: "x", revision: "10", digest: HEX64 },
      ],
    };
    expect(() => enc(ok)).not.toThrow();
    const reversed = { ...scopeDef(), importGraph: [...(ok.importGraph as unknown[])].reverse() };
    expect(() => enc(reversed)).toThrow(M.IrError);
    const dup = {
      ...scopeDef(),
      importGraph: [
        { id: "x", revision: "2", digest: HEX64 },
        { id: "x", revision: "2", digest: HEX64 },
      ],
    };
    expect(() => enc(dup)).toThrow(M.IrError);
  });

  test("guidance clause order is authored order, preserved through round-trip", () => {
    const def = {
      ...scopeDef(),
      guidance: [
        { clauseId: "zulu", source: "s", priority: "2", text: "first" },
        { clauseId: "alpha", source: "s", priority: "1", text: "second" },
      ],
    };
    const text = enc(def);
    expect(text.indexOf("zulu")).toBeLessThan(text.indexOf("alpha"));
    const out = M.decodeDefinition(text) as { ok: true; definition: { guidance: readonly { clauseId: string }[] } };
    expect(out.definition.guidance.map((c) => c.clauseId)).toEqual(["zulu", "alpha"]);
  });

  test("in.values from a Set embed sorted null-first then by code point", () => {
    expect(enc(deskDef())).toContain('"values":[null,"read"]');
  });

  test("JSON numbers in numeric positions reject at decode (§3.3 rule 4)", () => {
    const text = mutate(enc(scopeDef()), (p) => {
      (p as Record<string, unknown>).revision = 0 as never;
    });
    const out = M.decodeDefinition(text) as { ok: boolean };
    expect(out.ok).toBe(false);
  });

  test("ir src/index.ts re-exports the §3.1–§3.2 surface flat (§3.4)", async () => {
    const idx = (await import("../src/index.ts")) as Record<string, unknown>;
    for (const fn of ["encodeCanonical", "digestDefinition", "refOf", "decodeDefinition"]) {
      expect(typeof idx[fn]).toBe("function");
    }
    expect(idx.SCHEMA_VERSION).toBe("soverain/definition@1");
    expect(idx.IrError).toBeDefined();
    expect(Array.isArray(idx.KIND_VALUES)).toBe(true);
    expect(Array.isArray(idx.IR_OP_NAMES)).toBe(true);
  });
});
