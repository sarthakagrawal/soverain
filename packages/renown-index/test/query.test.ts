/**
 * Red-phase suite for packages/renown-index/src/query.ts
 * Contract: specs/contracts/m2-interfaces.rn §2.4 (selector grammar, three
 * query kinds, exact §6.4/CONFLICTS #3, overlap §6.5/CONFLICTS #5, dimension
 * §6.6 with coverage, ordering pins, RX004/RX005), §2.6.3 (candidates from
 * float mirrors, verdict from exact compareDecimal). Normative:
 * renown-spec-1.0.md §6.1–§6.7 (worked example S1–S4), §9.8 (failed documents
 * answer nothing).
 *
 * Single subtask: 15 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as FIX from "../../../conformance/fixtures-m2.ts";
import { openIndex } from "../src/schema.ts";
import { indexCorpus } from "../src/indexer.ts";
import * as M from "../src/query.ts";

const fixtureText = (name: string): string =>
  readFileSync(fileURLToPath((FIX as Record<string, unknown>)[name] as URL), "utf8");

const WE = "sub/worked-example.rn";

interface Session {
  readonly handle: ReturnType<typeof openIndex>;
  readonly corpus: string;
}

let shared: Session | null = null;

/** One indexed corpus for the read-only query tests: worked example under sub/, modifiers at root, corpus registry. */
function corpusSession(): Session {
  if (shared !== null) return shared;
  const home = mkdtempSync(join(tmpdir(), "rx-q-home-"));
  const corpus = mkdtempSync(join(tmpdir(), "rx-q-corpus-"));
  mkdirSync(join(corpus, "sub"));
  writeFileSync(join(corpus, "sub", "worked-example.rn"), fixtureText("QUERY_WORKED_EXAMPLE"));
  writeFileSync(join(corpus, "modifiers.rn"), fixtureText("QUERY_MODIFIERS"));
  writeFileSync(join(corpus, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
  const env = { SOVERAIN_HOME: home };
  const handle = openIndex({ env });
  const outcome = indexCorpus(handle, corpus, env);
  if (!outcome.ok) throw new Error(`corpus did not index: ${JSON.stringify(outcome.errors)}`);
  shared = { handle, corpus };
  return shared;
}

function selector(lexeme: string, mode?: M.SelectorMode): M.Selector {
  const outcome = M.parseSelector(lexeme, mode === undefined ? undefined : { mode });
  if (!outcome.ok) throw new Error(`selector rejected: ${JSON.stringify(outcome.errors)}`);
  return outcome.selector;
}

function written(lexeme: string, mode?: M.SelectorMode, options?: M.QueryOptions) {
  const s = corpusSession();
  const outcome = M.queryWritten(s.handle, s.corpus, selector(lexeme, mode), options);
  if (!outcome.ok) throw new Error(`written failed: ${JSON.stringify(outcome.errors)}`);
  return outcome;
}

const writtenLexemes = (lexeme: string, mode?: M.SelectorMode): readonly string[] =>
  written(lexeme, mode)
    .matches.flatMap((m) => m.occurrences.map((o) => o.lexeme))
    .sort();

describe("parseSelector (§2.4)", () => {
  test("parses names, optional ^ prefix, modifiers, and the mode option", () => {
    const bare = selector("deadpan");
    expect(bare).toEqual({ kind: "name", name: "deadpan", modifier: null, mode: "exact" } as never);
    expect(selector("^deadpan")).toEqual(bare);
    const ranged = selector("wink[4,6]", "overlap");
    expect(ranged.kind).toBe("name");
    if (ranged.kind === "name") {
      expect(ranged.mode).toBe("overlap");
      expect(ranged.modifier).not.toBeNull();
    }
  });

  test("rejects invalid lexemes with RX004", () => {
    const bad = M.parseSelector("9bad!");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]!.code).toBe("RX004");
  });
});

describe("the §6.7 worked example", () => {
  test("written deadpan matches S3 and S4, ordered by (path, startByte)", () => {
    const outcome = written("deadpan");
    expect(outcome.matches.map((m) => m.sequenceId)).toEqual([`${WE}#b61-98`, `${WE}#b119-154`]);
    expect(outcome.coverage).toBeNull();
    for (const match of outcome.matches) {
      expect(match.occurrences.length).toBe(1);
      expect(match.occurrences[0]!.name).toBe("deadpan");
      expect(match.span.path).toBe(WE);
    }
  });

  test("written confidence matches nothing: meta-tags are not written on sequences", () => {
    expect(written("confidence").matches.length).toBe(0);
  });

  test("scope deadpan answers S1 only with ordered contributions; scope confidence answers nothing", () => {
    const s = corpusSession();
    const outcome = M.queryScope(s.handle, s.corpus, selector("deadpan"));
    if (!outcome.ok) throw new Error("scope failed");
    expect(outcome.matches.length).toBe(1);
    expect(outcome.matches[0]!.sequenceId).toBe(`${WE}#b0-161`);
    expect(outcome.matches[0]!.contributions.map((c) => c.source)).toEqual([`${WE}#b61-98`, `${WE}#b119-154`]);
    expect(outcome.matches[0]!.contributions.map((c) => c.occurrence.ragId)).toEqual([
      `${WE}#b72-79`,
      `${WE}#b140-147`,
    ]);
    const meta = M.queryScope(s.handle, s.corpus, selector("confidence"));
    if (!meta.ok) throw new Error("scope failed");
    expect(meta.matches.length).toBe(0);
  });

  test("forward inspection of S3's deadpan returns its meta-tree; unknown refs are RX005", () => {
    const s = corpusSession();
    const outcome = M.inspectOccurrence(s.handle, s.corpus, `${WE}#b72-79`);
    if (!outcome.ok) throw new Error("inspect failed");
    expect(outcome.matches.length).toBe(1);
    const tree = outcome.matches[0]!;
    expect(tree.occurrence.name).toBe("deadpan");
    expect(tree.children.length).toBe(1);
    expect(tree.children[0]!.occurrence.lexeme).toBe("confidence[0.7]");
    const missing = M.inspectOccurrence(s.handle, s.corpus, `${WE}#b1-2`);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors[0]!.code).toBe("RX005");
  });

  test("reverse inspection by dimension confidence over [0,0.8] finds S3's deadpan occurrence", () => {
    const s = corpusSession();
    const sel: M.Selector = { kind: "dimension", dimension: "confidence", denotation: dimDenotation("[0,0.8]") };
    const outcome = M.inspectReverse(s.handle, s.corpus, sel);
    if (!outcome.ok) throw new Error("reverse failed");
    expect(outcome.matches.length).toBe(1);
    expect(outcome.matches[0]!.occurrence.ragId).toBe(`${WE}#b72-79`);
    expect(outcome.matches[0]!.occurrence.name).toBe("deadpan");
  });
});

/** A dimension denotation borrowed from a parsed name selector: the modifier of `wink<mod>`. */
function dimDenotation(modifierLexeme: string) {
  const parsed = selector(`wink${modifierLexeme}`);
  if (parsed.kind !== "name" || parsed.modifier === null) throw new Error("no modifier parsed");
  return parsed.modifier;
}

describe("exact selectors (§6.4, registry-blind)", () => {
  test("a modifier-free name selector matches every occurrence of the name, bare included", () => {
    expect(writtenLexemes("wink")).toEqual(["wink", "wink(0,1)", "wink1", "wink5", "wink[4,6]", "wink{4,5}"]);
  });

  test("exact modifiers compare by canonicalization: wink5 ≡ wink[5] ≢ wink{4,5}", () => {
    expect(writtenLexemes("wink5")).toEqual(["wink5"]);
    expect(writtenLexemes("wink[5]")).toEqual(["wink5"]);
    expect(writtenLexemes("wink[4,5]")).toEqual([]);
    expect(writtenLexemes("wink{4,5}")).toEqual(["wink{4,5}"]);
    expect(writtenLexemes("model_year1996")).toEqual(["model_year1996"]);
  });
});

describe("overlap selectors (§6.5, denotation intersection)", () => {
  test("wink5 overlaps the scalar, the interval, and the containing set — never the bare occurrence", () => {
    expect(writtenLexemes("wink5", "overlap")).toEqual(["wink5", "wink[4,6]", "wink{4,5}"]);
  });

  test("wink[3,4] overlaps the interval and the set; wink1 overlaps only itself (open bounds exclude it)", () => {
    expect(writtenLexemes("wink[3,4]", "overlap")).toEqual(["wink[4,6]", "wink{4,5}"]);
    expect(writtenLexemes("wink1", "overlap")).toEqual(["wink1"]);
  });
});

describe("dimension selectors (§6.6, registry-aware)", () => {
  test("dimension salience over [0,50] matches salience30 and reports coverage, both lists sorted", () => {
    const s = corpusSession();
    const sel: M.Selector = { kind: "dimension", dimension: "salience", denotation: dimDenotation("[0,50]") };
    const outcome = M.queryWritten(s.handle, s.corpus, sel);
    if (!outcome.ok) throw new Error("dimension query failed");
    expect(outcome.matches.flatMap((m) => m.occurrences.map((o) => o.lexeme))).toEqual(["salience30"]);
    expect(outcome.coverage).not.toBeNull();
    expect(outcome.coverage!.declaredNames).toEqual(["salience"]);
    expect(outcome.coverage!.undeclaredNamesSeen).toEqual(["deadpan", "posh", "punchline", "vintage-1996", "wink"]);
  });

  test("an interval denotation on a nominal-numeric dimension is RX004 (spec §6.5)", () => {
    const home = mkdtempSync(join(tmpdir(), "rx-q-nom-home-"));
    const corpus = mkdtempSync(join(tmpdir(), "rx-q-nom-corpus-"));
    const registry = JSON.parse(fixtureText("QUERY_CORPUS_REGISTRY")) as {
      dimensions: Record<string, unknown>;
      tags: Record<string, unknown>;
    };
    registry.dimensions["hull-code"] = { scale: "nominal-numeric", integersOnly: true, pool: "none" };
    registry.tags["hull"] = { dimension: "hull-code" };
    writeFileSync(join(corpus, "renown-registry.json"), JSON.stringify(registry));
    writeFileSync(join(corpus, "codes.rn"), "{<a coded thing ^hull7>}\n");
    const env = { SOVERAIN_HOME: home };
    const handle = openIndex({ env });
    const indexed = indexCorpus(handle, corpus, env);
    if (!indexed.ok) throw new Error("nominal corpus did not index");
    const sel: M.Selector = { kind: "dimension", dimension: "hull-code", denotation: dimDenotation("[1,9]") };
    const outcome = M.queryWritten(handle, corpus, sel);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]!.code).toBe("RX004");
    handle.close();
  });
});

describe("options.under and fail-closed exclusion (§2.4, §9.8)", () => {
  test("the under prefix restricts results to matching document paths", () => {
    expect(written("deadpan", undefined, { under: "sub/" }).matches.length).toBe(2);
    expect(written("wink", undefined, { under: "sub/" }).matches.length).toBe(0);
    expect(written("deadpan", undefined, { under: "modifiers" }).matches.length).toBe(0);
  });

  test("failed documents answer no query", () => {
    const home = mkdtempSync(join(tmpdir(), "rx-q-fail-home-"));
    const corpus = mkdtempSync(join(tmpdir(), "rx-q-fail-corpus-"));
    writeFileSync(join(corpus, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
    writeFileSync(join(corpus, "violations.rn"), fixtureText("QUERY_VIOLATIONS"));
    const env = { SOVERAIN_HOME: home };
    const handle = openIndex({ env });
    const indexed = indexCorpus(handle, corpus, env);
    if (!indexed.ok) throw new Error("violations corpus did not index");
    const outcome = M.queryWritten(handle, corpus, selector("judgment"));
    if (!outcome.ok) throw new Error("query failed");
    expect(outcome.matches.length).toBe(0);
    handle.close();
  });
});
