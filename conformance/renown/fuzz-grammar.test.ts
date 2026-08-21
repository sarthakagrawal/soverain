/**
 * Red-phase suite for conformance/renown/fuzz-grammar.ts — grammar fuzzing
 * against an independent EBNF oracle.
 * Contract: specs/contracts/r1-interfaces.rn §5.2.1 — the suite module holds
 * a recognizer written directly from renown-spec §3.2's EBNF + §3.3's
 * boundary rules (importing nothing from renown-core except types; the SUT is
 * `parseDocument` with the text profile over generated `.txt`-shaped
 * documents that avoid backtick spans, fences, and indented-code lines so the
 * core grammar is the only variable); a seeded deterministic generator over
 * valid productions, mutations, and digraph/escape noise; per-case: (a) no
 * throw, (b) accept/reject agreement, (c) accepted documents strip. CI runs
 * `ciCases` per seed; `RENOWN_FUZZ_DEEP=1` runs the `deepCases` sweep —
 * env-gated, never in the default `bun test`. Divergences found are minimized
 * into committed regression fixtures, not silently tolerated.
 *
 * Module surface under test (implemented by this task):
 *   oracleAccepts(source: string): boolean;
 *   generateCase(seed: number, index: number): string;
 *   checkAgreement(source: string): string | null;   // null = laws hold
 *   runSeedBatch(seed: number, cases: number): string | null;
 *
 * Fixture addressing is suite-local by URL (r1 §0.5: stream B never shares a
 * fixture index file with stream A).
 *
 * Single subtask: 8 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as F from "./fuzz-grammar.ts";

const SEEDS_URL = new URL("../fixtures/renown/fuzz-seeds.json", import.meta.url);
const WORKED_URL = new URL("../fixtures/renown/query-corpus/worked-example.rn", import.meta.url);
const MODIFIERS_URL = new URL("../fixtures/renown/query-corpus/modifiers.rn", import.meta.url);

const seedsFile = JSON.parse(readFileSync(fileURLToPath(SEEDS_URL), "utf8")) as {
  seeds: readonly number[];
  ciCases: number;
  deepCases: number;
};

const fn = <T extends readonly unknown[], R>(name: string): ((...args: T) => R) => {
  const value = (F as Record<string, unknown>)[name];
  if (typeof value !== "function") throw new Error(`fuzz-grammar.ts does not export ${name}()`);
  return value as (...args: T) => R;
};

describe("fuzz-seeds.json (§5.1)", () => {
  test("carries integer seeds, ciCases 1000, deepCases 100000", () => {
    expect(seedsFile.seeds.length).toBeGreaterThan(0);
    for (const seed of seedsFile.seeds) {
      expect(Number.isInteger(seed)).toBe(true);
    }
    expect(seedsFile.ciCases).toBe(1000);
    expect(seedsFile.deepCases).toBe(100000);
  });
});

describe("module wiring", () => {
  test("exports the oracle, the generator, and the two checkers", () => {
    for (const name of ["oracleAccepts", "generateCase", "checkAgreement", "runSeedBatch"]) {
      expect(typeof (F as Record<string, unknown>)[name]).toBe("function");
    }
  });
});

describe("the seeded generator", () => {
  test("is deterministic per (seed, index) and varies across seeds", () => {
    const generate = fn<[number, number], string>("generateCase");
    const seed = seedsFile.seeds[0]!;
    for (let index = 0; index < 50; index++) {
      expect(generate(seed, index)).toBe(generate(seed, index));
    }
    const other = seedsFile.seeds[1] ?? seed + 1;
    let differs = false;
    for (let index = 0; index < 50 && !differs; index++) {
      differs = generate(seed, index) !== generate(other, index);
    }
    expect(differs).toBe(true);
  });
});

describe("the independent oracle (renown-spec §3.2 + §3.3)", () => {
  test("accepts hand-picked valid documents", () => {
    const oracle = fn<[string], boolean>("oracleAccepts");
    for (const source of [
      "plain prose\n",
      "{<hello ^wink5>}\n",
      "{<a ^a,b and {<nested ^deep(meta3)>} more>}\n",
      "escaped \\{< literal and \\^ caret\n",
      "{<x ^score(0,1] and ^set{1,2,3}>}\n",
      "{<x ^vintage-1996[0.9]>}\n",
      "a lone ^word outside sequences\n",
    ]) {
      expect(oracle(source)).toBe(true);
    }
  });

  test("rejects hand-picked invalid documents", () => {
    const oracle = fn<[string], boolean>("oracleAccepts");
    for (const source of [
      "{<never closed\n", // RN001
      "a stray >} close\n", // RN002
      "{<x ^Bad>}\n", // RN003
      "{<x ^a[1,0]>}\n", // RN005 reversed
      "{<x ^a{}>}\n", // RN004 empty set
      "{<x ^a(b>}\n", // RN007 unbalanced meta-tree
      "{<x ^a[1,1)>}\n", // RN005 empty half-open denotation
    ]) {
      expect(oracle(source)).toBe(false);
    }
  });
});

describe("agreement with parseDocument", () => {
  test("checkAgreement holds over the hand vectors and the pre-committed fixture corpus", () => {
    const check = fn<[string], string | null>("checkAgreement");
    for (const source of [
      "plain prose\n",
      "{<hello ^wink5>}\n",
      "{<never closed\n",
      "a stray >} close\n",
      "escaped \\{< literal and \\^ caret\n",
      readFileSync(fileURLToPath(WORKED_URL), "utf8"),
      readFileSync(fileURLToPath(MODIFIERS_URL), "utf8"),
    ]) {
      expect(check(source)).toBeNull();
    }
  });

  test("the CI sweep: ciCases generated documents per committed seed all agree", () => {
    const batch = fn<[number, number], string | null>("runSeedBatch");
    for (const seed of seedsFile.seeds) {
      expect(batch(seed, seedsFile.ciCases)).toBeNull();
    }
  });

  test("the deep sweep runs only under RENOWN_FUZZ_DEEP=1 (env-gated, never default)", () => {
    const deep = process.env["RENOWN_FUZZ_DEEP"] === "1";
    if (!deep) {
      expect(deep).toBe(false);
      return;
    }
    const batch = fn<[number, number], string | null>("runSeedBatch");
    expect(batch(seedsFile.seeds[0]!, seedsFile.deepCases)).toBeNull();
  });
});
