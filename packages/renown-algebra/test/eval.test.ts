/**
 * Red-phase suite for packages/renown-algebra/src/eval.ts — subtask 2: the
 * evaluator (posting-list composition over the m2 index, maximal-frontier
 * normalization last, provenance per positive leaf).
 * Contract: specs/contracts/r2-interfaces.rn §1.3 pins 2–6 (reads handle.db
 * against the m2 §2.1 schema; exact/overlap/dimension probes with the m2
 * §2.6.3 exact-recheck discipline; scope per full-pair semantics; frontier
 * last with laminarity-guaranteed disjointness; difference/`not` contribute
 * no provenance; ordering (path, startByte); `under`; RA003 at evaluation).
 * Normative: renown-spec §6, §9; extensions §4.2.1.
 *
 * Subtask 2 of 2: 9 tests must pass (13 for the task).
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openIndex, indexCorpus, queryWritten, queryScope, parseSelector } from "@soverain/renown-index";
import * as M from "../src/eval.ts";
import { parseInfix } from "../src/parse.ts";

const QUERY_CORPUS = new URL("../../../conformance/fixtures/renown/query-corpus/", import.meta.url);
const fixture = (name: string): string => readFileSync(fileURLToPath(new URL(name, QUERY_CORPUS)), "utf8");

function ast(text: string) {
  const outcome = parseInfix(text);
  if (!outcome.ok) throw new Error(`bad vector ${text}`);
  return outcome.ast;
}

/** worked-example + modifiers + a two-sequence extra doc + m2 registry widened by a nominal dimension. */
function buildCorpus() {
  const root = mkdtempSync(join(tmpdir(), "ra-eval-corpus-"));
  const home = mkdtempSync(join(tmpdir(), "ra-eval-home-"));
  writeFileSync(join(root, "worked-example.rn"), fixture("worked-example.rn"));
  writeFileSync(join(root, "modifiers.rn"), fixture("modifiers.rn"));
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
  const outcome = indexCorpus(handle, root, env);
  if (!outcome.ok) throw new Error("corpus failed to index");
  return { root, handle, env };
}

const corpus = buildCorpus();

function evaluate(text: string, options?: { readonly under?: string }) {
  const outcome = M.evaluate(corpus.handle, corpus.root, ast(text), options);
  if (!outcome.ok) throw new Error(`expected ok evaluation of ${text}: ${JSON.stringify(outcome.errors)}`);
  return outcome.result;
}

function selector(lexeme: string, mode?: "exact" | "overlap") {
  const outcome = parseSelector(lexeme, mode === undefined ? undefined : { mode });
  if (!outcome.ok) throw new Error(`bad selector ${lexeme}`);
  return outcome.selector;
}

describe("agreement with the m2 engine (§1.3 pin 2)", () => {
  test("written(deadpan) matches queryWritten byte-for-byte on ids, spans, and corpus counts", () => {
    const result = evaluate("written(deadpan)");
    const m2 = queryWritten(corpus.handle, corpus.root, selector("deadpan"));
    if (!m2.ok) throw new Error("m2 written failed");
    expect(result.matches.map((m) => m.sequenceId)).toEqual(m2.matches.map((m) => m.sequenceId));
    expect(result.matches.map((m) => m.span)).toEqual(m2.matches.map((m) => m.span));
    expect(result.matches.length).toBe(2);
    expect(result.corpus).toEqual({ documents: 3, failed: 0 });
    expect(result.fragment).toBe("monotone");
  });

  test("scope(deadpan)'s frontier is the queryScope top with sourced contributions on leaf 0", () => {
    const result = evaluate("scope(deadpan)");
    const m2 = queryScope(corpus.handle, corpus.root, selector("deadpan"));
    if (!m2.ok) throw new Error("m2 scope failed");
    expect(result.matches.map((m) => m.sequenceId)).toEqual(m2.matches.map((m) => m.sequenceId));
    expect(result.matches.length).toBe(1);
    const contributions = result.matches[0]!.contributions;
    expect(contributions.length).toBe(2);
    for (const c of contributions) {
      expect(c.leaf).toBe(0);
      expect(c.source).not.toBe(result.matches[0]!.sequenceId);
      expect(typeof c.occurrence.ragId).toBe("string");
    }
  });
});

describe("layer-1 composition (§1.1, §1.3)", () => {
  test("written(wink & !wink~[4,6]) is closed-world: bare and non-overlapping winks match", () => {
    const result = evaluate("written(wink & !wink~[4,6])");
    const all = queryWritten(corpus.handle, corpus.root, selector("wink"));
    const overlapping = queryWritten(corpus.handle, corpus.root, selector("wink[4,6]", "overlap"));
    if (!all.ok || !overlapping.ok) throw new Error("m2 cross-check failed");
    const excluded = new Set(overlapping.matches.map((m) => m.sequenceId));
    const expected = all.matches.map((m) => m.sequenceId).filter((id) => !excluded.has(id));
    expect(result.matches.map((m) => m.sequenceId)).toEqual(expected);
    expect(result.matches.length).toBe(3); // bare wink, wink1, wink(0,1)
  });

  test("the carrier theorem: carrier(p) ≡ written(meta(p)) on the confidence meta-tree", () => {
    const viaCarrier = evaluate("carrier(confidence)");
    const viaMeta = evaluate("written(meta(confidence))");
    expect(viaCarrier.matches.map((m) => m.sequenceId)).toEqual(viaMeta.matches.map((m) => m.sequenceId));
    expect(viaCarrier.matches.length).toBe(1);
  });
});

describe("layer-2 difference and the frontier (§1.3 pin 3)", () => {
  test("all() \\ scope(deadpan) denotes the ten deadpan-free sequences in pinned order", () => {
    const result = evaluate("all() \\ scope(deadpan)");
    expect(result.fragment).toBe("terminal");
    expect(result.matches.length).toBe(10);
    const paths = result.matches.map((m) => m.span.path);
    expect(paths.slice(0, 2)).toEqual(["extra.rn", "extra.rn"]);
    expect(new Set(paths.slice(2))).toEqual(new Set(["modifiers.rn"]));
    const starts = result.matches.map((m) => m.span.startByte);
    for (let i = 1; i < result.matches.length; i++) {
      const before = result.matches[i - 1]!.span;
      const after = result.matches[i]!.span;
      expect(before.path < after.path || (before.path === after.path && before.startByte < after.startByte)).toBe(true);
    }
  });

  test("absence has no witnesses: matches born of all() minus a set carry no contributions", () => {
    const result = evaluate("all() \\ scope(deadpan)");
    for (const match of result.matches) expect(match.contributions).toEqual([]);
  });
});

describe("dimension leaves, under, and RA003 (§1.3 pins 2, 6; §5)", () => {
  test("written(dim(confidence)~[0,0.8]) matches the level-0 confidence use and reports coverage", () => {
    const result = evaluate("written(dim(confidence)~[0,0.8])");
    expect(result.matches.length).toBe(1);
    expect(result.matches[0]!.span.path).toBe("extra.rn");
    const m2 = queryWritten(corpus.handle, corpus.root, {
      kind: "dimension",
      dimension: "confidence",
      denotation: { kind: "interval", lower: "0", upper: "0.8", lowerClosed: true, upperClosed: true },
    } as never);
    if (!m2.ok) throw new Error("m2 dimension query failed");
    expect(result.coverage["confidence"]).toEqual(m2.coverage as never);
    expect(result.coverage["confidence"]!.declaredNames).toContain("confidence");
  });

  test("under filters the document universe, including all()", () => {
    const all = evaluate("all()", { under: "worked" });
    expect(all.matches.length).toBe(4);
    expect(new Set(all.matches.map((m) => m.span.path))).toEqual(new Set(["worked-example.rn"]));
    const written = evaluate("written(wink)", { under: "worked" });
    expect(written.matches.length).toBe(0);
  });

  test("an interval on a nominal-numeric dimension is RA003 at evaluation, not parse", () => {
    const parsed = parseInfix("written(dim(category)~[1,2])");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const outcome = M.evaluate(corpus.handle, corpus.root, parsed.ast);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "RA003")).toBe(true);
  });
});
