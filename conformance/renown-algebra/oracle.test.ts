/**
 * Red-phase suite for conformance/renown-algebra/oracle.test.ts — the algebra
 * stream's conformance task: both engines over real corpora, the randomized
 * differ, and the frozen fixed-matrix golden.
 * Contract: specs/contracts/r2-interfaces.md §6.2.1 — (a) the §6.7 worked
 * example recast as algebra agrees with queryWritten/queryScope and the m2
 * expected vectors; (b) a fixed expression matrix (every op, absence,
 * carrier ≡ written∘meta, nested difference, dimension coverage) runs on both
 * engines and diffs raw + frontier + per-leaf contributions, freezing
 * `conformance/fixtures/renown-algebra/oracle-expected.json` [ADR-0008] on
 * first run, self-checked before freezing; (c) seeded randomized expressions
 * from `expr-seeds.json` diff both engines; (d) fragment vectors; (e) CLI
 * subprocess envelope/agreement/exit checks; (f) the §1.5/§4.3.7 separation
 * assertion. Checkers live in ./oracle.ts (this task's module) and return
 * null when the pin holds, else a counterexample string.
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as M from "./oracle.ts";

const SEEDS = fileURLToPath(new URL("../fixtures/renown-algebra/expr-seeds.json", import.meta.url));
const GOLDEN = fileURLToPath(new URL("../fixtures/renown-algebra/oracle-expected.json", import.meta.url));

interface Session {
  readonly queryRoot: string;
  readonly registryV2Root: string;
  documents(): readonly { path: string; status: string }[];
  close(): void;
}

const exported = (name: string): unknown => (M as Record<string, unknown>)[name];
const checker = (name: string) => {
  const value = exported(name);
  if (typeof value !== "function") throw new Error(`oracle.ts does not export ${name}()`);
  return value as (session: Session) => string | null;
};

let cached: Session | null = null;
const session = (): Session => {
  if (cached === null) {
    const open = exported("openAlgebraCorpora");
    if (typeof open !== "function") throw new Error("oracle.ts does not export openAlgebraCorpora()");
    cached = (open as () => Session)();
  }
  return cached;
};

describe("module wiring", () => {
  test("exports the session opener and the six checkers", () => {
    for (const name of [
      "openAlgebraCorpora",
      "checkWorkedExampleAgreement",
      "checkFixedMatrix",
      "checkRandomizedDiffer",
      "checkFragmentVectors",
      "checkCliEnvelopes",
      "checkSeparationLaw",
    ]) {
      expect(typeof exported(name)).toBe("function");
    }
  });
});

describe("both corpora index and export (§6.2.1)", () => {
  test("the m2 query corpus and the registry-v2 corpus open with the expected document set", () => {
    const documents = session().documents();
    const paths = documents.map((d) => d.path);
    expect(paths).toContain("worked-example.rn");
    expect(paths).toContain("modifiers.rn");
    const failed = documents.filter((d) => d.status === "failed").map((d) => d.path);
    expect(failed).toEqual(["violations.rn"]);
  });
});

describe("engine agreement (§6.2.1 a–c)", () => {
  test("(a) the worked example recast as algebra agrees with queryWritten/queryScope and the m2 vectors", () => {
    expect(checker("checkWorkedExampleAgreement")(session())).toBeNull();
  });

  test("(b) the fixed expression matrix diffs clean on both engines and freezes the golden", () => {
    expect(checker("checkFixedMatrix")(session())).toBeNull();
    expect(existsSync(GOLDEN)).toBe(true);
  });

  test("the frozen golden is populated and stable across a second matrix run", () => {
    const before = readFileSync(GOLDEN, "utf8");
    const parsed = JSON.parse(before) as { entries?: readonly unknown[] } & Record<string, unknown>;
    const entries = (parsed.entries ?? parsed["matrix"]) as readonly unknown[];
    expect(Array.isArray(entries)).toBe(true);
    expect(entries.length).toBeGreaterThanOrEqual(8);
    expect(checker("checkFixedMatrix")(session())).toBeNull();
    expect(readFileSync(GOLDEN, "utf8")).toBe(before);
  });

  test("(c) the seeded randomized differ runs the pinned case budget with zero divergences", () => {
    const seeds = JSON.parse(readFileSync(SEEDS, "utf8")) as { seeds: readonly number[]; ciCases: number; maxDepth: number };
    expect(seeds.seeds.length).toBe(5);
    expect(seeds.ciCases).toBe(200);
    expect(seeds.maxDepth).toBe(4);
    const differ = exported("checkRandomizedDiffer");
    if (typeof differ !== "function") throw new Error("missing checkRandomizedDiffer");
    const report = (differ as (s: Session) => { ran: number; failure: string | null })(session());
    expect(report.failure).toBeNull();
    expect(report.ran).toBeGreaterThanOrEqual(seeds.ciCases);
  });
});

describe("plan, CLI, and the separation law (§6.2.1 d–f)", () => {
  test("(d) fragment classification vectors hold", () => {
    expect((checker("checkFragmentVectors") as () => string | null)()).toBeNull();
  });

  test("(e) the CLI subprocess round: envelope shapes, --ast/infix agreement, stdin, exit codes", () => {
    expect(checker("checkCliEnvelopes")(session())).toBeNull();
  });

  test("(f) the separation law: no similarity node in the AST schema, the grammar, or query output", () => {
    expect((checker("checkSeparationLaw") as () => string | null)()).toBeNull();
  });

  test("the differ is seeded and deterministic: a second sweep reproduces the first (§7.5)", () => {
    const differ = exported("checkRandomizedDiffer");
    if (typeof differ !== "function") throw new Error("missing checkRandomizedDiffer");
    const run = differ as (s: Session) => { ran: number; failure: string | null };
    const first = run(session());
    const second = run(session());
    expect(second.ran).toBe(first.ran);
    expect(second.failure).toBeNull();
  });
});
