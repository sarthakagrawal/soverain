/**
 * Red-phase suite for packages/renown-algebra/src/cli.ts — `renown algebra`
 * through the frozen R1 router seam (+ this task writes src/index.ts
 * [ADR-0008], so the router's computed-specifier import starts resolving).
 * Contract: specs/contracts/r2-interfaces.md §1.5 (flags, stdin `-`, --ast,
 * exit 0 even with zero matches / 2 on parse/environment, the FROZEN
 * `renown-algebra-result/1` envelope with plan.fragment/plan.ast/plan.leaves,
 * the non-json `fragment:` header, the hard separation law), r1 §2.1.2 seam.
 *
 * Single subtask: 7 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const QUERY_CORPUS = new URL("../../../conformance/fixtures/renown/query-corpus/", import.meta.url);
const fixture = (name: string): string => readFileSync(fileURLToPath(new URL(name, QUERY_CORPUS)), "utf8");

function buildCorpus() {
  const root = mkdtempSync(join(tmpdir(), "ra-cli-corpus-"));
  const home = mkdtempSync(join(tmpdir(), "ra-cli-home-"));
  writeFileSync(join(root, "worked-example.rn"), fixture("worked-example.rn"));
  writeFileSync(join(root, "modifiers.rn"), fixture("modifiers.rn"));
  writeFileSync(join(root, "renown-registry.json"), fixture("renown-registry.json"));
  const db = join(home, "algebra.db");
  return { root, home, db };
}

function run(args: readonly string[], options?: { readonly home?: string; readonly cwd?: string; readonly stdin?: string }) {
  const out = spawnSync(process.execPath, [ROUTER, ...args], {
    encoding: "utf8",
    cwd: options?.cwd,
    input: options?.stdin,
    env: { ...process.env, ...(options?.home === undefined ? {} : { SOVERAIN_HOME: options.home }) },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

const corpus = buildCorpus();
const indexed = run(["index", corpus.root, "--db", corpus.db], { home: corpus.home });
if (indexed.code !== 0) throw new Error(`corpus index failed: ${indexed.stderr}`);
const base = ["--root", corpus.root, "--db", corpus.db] as const;

interface Envelope {
  ok: boolean;
  schema: string;
  plan: { fragment: string; ast: { schema: string; expr: { op: string } }; leaves: readonly { index: number; op: string; lexeme: string }[] };
  matches: readonly { sequenceId: string; span: { path: string }; contributions: readonly { leaf: number }[] }[];
  coverage: Record<string, unknown>;
  corpus: { documents: number; failed: number };
}

describe("renown algebra through the router (§1.5)", () => {
  test("an infix expression evaluates to the frozen envelope with the echoed AST and leaves", () => {
    const out = run(["algebra", "written(deadpan)", ...base, "--json"], { home: corpus.home });
    expect(out.code).toBe(0);
    const parsed = JSON.parse(out.stdout.trim()) as Envelope;
    expect(parsed.ok).toBe(true);
    expect(parsed.schema).toBe("renown-algebra-result/1");
    expect(parsed.plan.fragment).toBe("monotone");
    expect(parsed.plan.ast.schema).toBe("renown-algebra/1");
    expect(parsed.plan.ast.expr.op).toBe("written");
    expect(parsed.plan.leaves).toEqual([{ index: 0, op: "exact", lexeme: "deadpan" }]);
    expect(parsed.matches.length).toBe(2);
    expect(parsed.corpus.documents).toBe(2);
  });

  test("--ast on stdin (-) agrees with the equivalent infix run", () => {
    const infix = run(["algebra", "all() \\ scope(deadpan)", ...base, "--json"], { home: corpus.home });
    const astDoc = JSON.stringify(
      JSON.parse(infix.stdout.trim()).plan.ast,
    );
    const viaAst = run(["algebra", "-", "--ast", ...base, "--json"], { home: corpus.home, stdin: astDoc });
    expect(viaAst.code).toBe(0);
    expect(viaAst.stdout).toBe(infix.stdout);
  });

  test("zero matches is still exit 0 with an empty matches array", () => {
    const out = run(["algebra", "written(never-used-tag)", ...base, "--json"], { home: corpus.home });
    expect(out.code).toBe(0);
    const parsed = JSON.parse(out.stdout.trim()) as Envelope;
    expect(parsed.ok).toBe(true);
    expect(parsed.matches).toEqual([]);
  });

  test("an infix syntax error is exit 2 with an RA002 failure envelope carrying the offset", () => {
    const out = run(["algebra", "written(posh", ...base, "--json"], { home: corpus.home });
    expect(out.code).toBe(2);
    const parsed = JSON.parse(out.stdout.trim()) as { ok: boolean; schema: string; errors: readonly { code: string; offset?: number }[] };
    expect(parsed.ok).toBe(false);
    expect(parsed.schema).toBe("renown-algebra-result/1");
    expect(parsed.errors.some((e) => e.code === "RA002" && typeof e.offset === "number")).toBe(true);
  });

  test("an unindexed root is exit 2 (RX003 semantics surfaced as an RA-wrapped failure)", () => {
    const strangeRoot = mkdtempSync(join(tmpdir(), "ra-cli-unindexed-"));
    const strangeHome = mkdtempSync(join(tmpdir(), "ra-cli-unindexed-home-"));
    const out = run(["algebra", "all()", "--root", strangeRoot, "--json"], { home: strangeHome });
    expect(out.code).toBe(2);
  });

  test("non-json output prints the mandatory fragment header (G7 is not optional)", () => {
    const out = run(["algebra", "all() \\ written(posh)", ...base], { home: corpus.home });
    expect(out.code).toBe(0);
    expect(out.stdout).toContain("fragment: terminal");
    const monotone = run(["algebra", "written(deadpan)", ...base], { home: corpus.home });
    expect(monotone.stdout).toContain("fragment: monotone");
  });

  test("the separation law holds at the CLI: no similarity construct parses or validates", () => {
    const infix = run(["algebra", "similar(buyers regret)", ...base, "--json"], { home: corpus.home });
    expect(infix.code).toBe(2);
    const astDoc = JSON.stringify({ schema: "renown-algebra/1", expr: { op: "similar", text: "buyers regret" } });
    const viaAst = run(["algebra", "-", "--ast", ...base, "--json"], { home: corpus.home, stdin: astDoc });
    expect(viaAst.code).toBe(2);
    const parsed = JSON.parse(viaAst.stdout.trim()) as { ok: boolean; errors: readonly { code: string }[] };
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.some((e) => e.code === "RA001")).toBe(true);
  });
});
