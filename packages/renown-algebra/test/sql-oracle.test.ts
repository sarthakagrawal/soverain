/**
 * Red-phase suite for packages/renown-algebra/src/sql-oracle.ts — the SQL
 * translation over `renown-dataset/1` (the conformance oracle).
 * Contract: specs/contracts/r2-interfaces.rn §1.4 (translation rules over
 * documents/sequences/occurrences/full_pairs; raw = pre-frontier sorted
 * seq_id, matches = post-frontier with per-leaf contributions; CAST-widened
 * candidacy with exact TS recheck via compareDecimal; the dataset's own
 * dimension/scale columns serve dimension leaves — the registry is never
 * loaded; RA004 on a non-dataset database). Consumes r1 §2.5 (frozen dataset
 * schema). Normative: extensions §4.3 (SQL translation doubles as oracle).
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openIndex, indexCorpus, exportDataset } from "@soverain/renown-index";
import { openDatabase } from "@soverain/soverain-sqlite";
import * as M from "../src/sql-oracle.ts";
import { evaluate } from "../src/eval.ts";
import { parseInfix } from "../src/parse.ts";

const QUERY_CORPUS = new URL("../../../conformance/fixtures/renown/query-corpus/", import.meta.url);
const fixture = (name: string): string => readFileSync(fileURLToPath(new URL(name, QUERY_CORPUS)), "utf8");

function ast(text: string) {
  const outcome = parseInfix(text);
  if (!outcome.ok) throw new Error(`bad vector ${text}`);
  return outcome.ast;
}

function buildDataset() {
  const root = mkdtempSync(join(tmpdir(), "ra-oracle-corpus-"));
  const home = mkdtempSync(join(tmpdir(), "ra-oracle-home-"));
  const out = join(mkdtempSync(join(tmpdir(), "ra-oracle-out-")), "dataset");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(root, "worked-example.rn"), fixture("worked-example.rn"));
  writeFileSync(join(root, "modifiers.rn"), fixture("modifiers.rn"));
  writeFileSync(join(root, "violations.rn"), fixture("violations.rn"));
  writeFileSync(join(root, "extra.rn"), "{<A categorised note. ^category3>}\n\n{<Assessed confidently. ^confidence[0.7]>}\n");
  const registry = JSON.parse(fixture("renown-registry.json")) as {
    dimensions: Record<string, unknown>;
    tags: Record<string, unknown>;
  };
  registry.dimensions["category"] = { scale: "nominal-numeric", integersOnly: true, pool: "none" };
  registry.tags["category"] = { dimension: "category" };
  writeFileSync(join(root, "renown-registry.json"), JSON.stringify(registry, null, 2));
  const env = { SOVERAIN_HOME: home };
  const handle = openIndex({ env });
  const indexed = indexCorpus(handle, root, env);
  if (!indexed.ok) throw new Error("corpus failed to index");
  const exported = exportDataset(handle, root, { out, formats: ["sqlite"] });
  if (!exported.ok) throw new Error(`export failed: ${JSON.stringify(exported)}`);
  return { root, handle, db: openDatabase(join(out, "dataset.db"), { readonly: true }) };
}

const built = buildDataset();

function oracle(text: string) {
  const outcome = M.evaluateOnDataset(built.db, ast(text));
  if (!outcome.ok) throw new Error(`expected ok oracle run of ${text}: ${JSON.stringify(outcome.errors)}`);
  return outcome.result;
}

function native(text: string) {
  const outcome = evaluate(built.handle, built.root, ast(text));
  if (!outcome.ok) throw new Error(`expected ok native run of ${text}`);
  return outcome.result;
}

function agree(text: string): void {
  const o = oracle(text);
  const n = native(text);
  expect(o.matches.map((m) => m.sequenceId).sort()).toEqual(n.matches.map((m) => m.sequenceId).sort());
}

describe("translation rules (§1.4 pin 1)", () => {
  test("written(deadpan): raw is the sorted level-0 seq_id set; frontier matches native", () => {
    const result = oracle("written(deadpan)");
    expect(result.raw).toEqual([...result.raw].sort());
    expect(result.raw.length).toBe(2);
    agree("written(deadpan)");
  });

  test("scope(deadpan): raw is the upward closure through full_pairs; frontier is the top only", () => {
    const result = oracle("scope(deadpan)");
    expect(result.raw.length).toBe(4);
    expect(result.matches.length).toBe(1);
    agree("scope(deadpan)");
  });

  test("meta reaches depth ≥ 1 only: carrier(confidence) ≡ written(meta(confidence)) on the oracle", () => {
    const viaCarrier = oracle("carrier(confidence)");
    const viaMeta = oracle("written(meta(confidence))");
    expect(viaCarrier.raw).toEqual(viaMeta.raw);
    expect(viaCarrier.raw.length).toBe(1);
    agree("carrier(confidence)");
  });

  test("all() is every non-root sequence of ok documents — the failed document contributes nothing", () => {
    const result = oracle("all()");
    expect(result.raw.length).toBe(14);
    expect(result.raw.some((id) => id.startsWith("violations.rn"))).toBe(false);
    agree("all()");
  });

  test("difference is EXCEPT plus the frontier CTE: all() \\ scope(deadpan)", () => {
    const result = oracle("all() \\ scope(deadpan)");
    expect(result.raw.length).toBe(10);
    expect(result.matches.length).toBe(10);
    agree("all() \\ scope(deadpan)");
  });
});

describe("decimal honesty (§1.4 pin 2)", () => {
  test("widened candidacy never leaks: overlap wink~[1,2] admits wink1, rejects open (0,1)", () => {
    const result = oracle("written(wink~[1,2])");
    const nativeResult = native("written(wink~[1,2])");
    expect(result.matches.map((m) => m.sequenceId).sort()).toEqual(
      nativeResult.matches.map((m) => m.sequenceId).sort(),
    );
    expect(result.raw.length).toBe(1); // wink1 only; (0,1) excludes its endpoint
  });

  test("dimension leaves read the dataset's own dimension/scale columns — no registry load", () => {
    const result = oracle("written(dim(confidence)~[0,0.8])");
    expect(result.raw.length).toBe(1);
    expect(result.raw[0]!.startsWith("extra.rn")).toBe(true);
    agree("written(dim(confidence)~[0,0.8])");
  });
});

describe("contributions and outcomes (§1.4 pins 3–4)", () => {
  test("per-leaf contribution multisets carry occ ids and agree with the native engine", () => {
    const o = oracle("written(wink & !wink~[4,6])");
    const n = native("written(wink & !wink~[4,6])");
    expect(o.matches.length).toBe(n.matches.length);
    const oIds = o.matches.flatMap((m) => m.contributions.map((c) => `${c.leaf}:${c.occId}`)).sort();
    const nIds = n.matches
      .flatMap((m) => m.contributions.map((c) => `${c.leaf}:${c.occurrence.ragId}`))
      .sort();
    expect(oIds).toEqual(nIds);
  });

  test("an empty or foreign sqlite database is RA004, never a crash", () => {
    const empty = openDatabase(join(mkdtempSync(join(tmpdir(), "ra-oracle-empty-")), "empty.db"));
    const outcome = M.evaluateOnDataset(empty, ast("all()"));
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "RA004")).toBe(true);
  });

  test("the oracle is deterministic: two runs of a compound expression byte-agree", () => {
    const text = "(written(wink~[1,6]) | scope(deadpan)) \\ written(posh)";
    const first = oracle(text);
    const second = oracle(text);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    agree(text);
  });
});
