/**
 * Red-phase suite for conformance/harkness/composition-invariants.ts
 * Contract: specs/contracts/m3-interfaces.md §3 — the ten-invariants table is
 * binding row by row, each with its named oracle; the same suite must pass
 * unchanged in M12 native mode. This task also owns checkpoints/m3-demo.sh
 * and conformance/node-smoke-m3.mjs (§5.2, architecture.md §4 addenda 6+9).
 * Normative: authority-model-1.0.md §7 (the ten composition invariants),
 * §4.2 (no soft escalation).
 *
 * Module surface under test (implemented by this task):
 *   checkInvariant(row: 1|2|3|4|5|6|7|8|9|10): string | null — implements
 *     exactly the §3 table row with its conformance oracle (row 2 runs its
 *     fast-check property internally). Returns null when the invariant holds,
 *     else a counterexample string.
 *
 * Single subtask: 13 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as C from "./composition-invariants.ts";

const DEMO = fileURLToPath(new URL("../../checkpoints/m3-demo.sh", import.meta.url));
const SMOKE = fileURLToPath(new URL("../node-smoke-m3.mjs", import.meta.url));

const invariant = (row: number): string | null => {
  const value = (C as Record<string, unknown>)["checkInvariant"];
  if (typeof value !== "function") throw new Error("composition-invariants.ts does not export checkInvariant()");
  return (value as (row: number) => string | null)(row);
};

describe("the ten composition invariants (§3, authority-model §7)", () => {
  test("1 — actor separation: a scope is assigned to a principal, never defines one", () => {
    expect(invariant(1)).toBeNull();
  });
  test("2 — monotone narrowing: and/exclude never admit what the operands refuse (fast-check)", () => {
    expect(invariant(2)).toBeNull();
  });
  test("3 — no soft escalation: nothing widens a grounded scope; or is visibly distinct", () => {
    expect(invariant(3)).toBeNull();
  });
  test("4 — fail-closed finalization: grounding an unresolved neutral is HK003 + grounding-denied", () => {
    expect(invariant(4)).toBeNull();
  });
  test("5 — typed lifting only: neither harkness package exports a lift or rebranding surface", () => {
    expect(invariant(5)).toBeNull();
  });
  test("6 — stable explanation: explain() is deterministic per revision, pre-order, no short-circuit", () => {
    expect(invariant(6)).toBeNull();
  });
  test("7 — snapshot consistency: membership is snapshotted at grounding; re-grounding sees changes", () => {
    expect(invariant(7)).toBeNull();
  });
  test("8 — ordered procedures stay outside the algebra: no sequencing on templates", () => {
    expect(invariant(8)).toBeNull();
  });
  test("9 — guidance provenance: clause identity + source + text verbatim, never concatenation", () => {
    expect(invariant(9)).toBeNull();
  });
  test("10 — principal neutrality: one template, two principals, distinct manifests, same digest", () => {
    expect(invariant(10)).toBeNull();
  });
});

describe("demo artifacts owned by this task (§5.2, architecture.md §4 addenda 6+9)", () => {
  test("checkpoints/m3-demo.sh exists, is executable, and runs the pinned demo lines", () => {
    expect(existsSync(DEMO)).toBe(true);
    expect((statSync(DEMO).mode & 0o100) !== 0).toBe(true);
    const text = readFileSync(DEMO, "utf8");
    expect(text).toContain("hark ground");
    expect(text).toContain("scopes/dev/builder.ts");
    expect(text).toContain("audit tail");
    expect(text).toContain("node-smoke-m3");
  });

  test("the demo greps the exact ungrounded-template string", () => {
    const text = readFileSync(DEMO, "utf8");
    expect(text).toContain("ungrounded policy template");
  });

  test("conformance/node-smoke-m3.mjs builds both harkness packages and exercises node:sqlite under stock Node", () => {
    expect(existsSync(SMOKE)).toBe(true);
    const text = readFileSync(SMOKE, "utf8");
    expect(text).toContain("tsc -b");
    expect(text).toContain("harkness-core");
    expect(text).toContain("harkness-run");
    expect(text).toContain("dist/");
  });
});
