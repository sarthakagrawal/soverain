/**
 * Red-phase suite for packages/renown-profiles-code/src/python.ts — the
 * Python scanner (renown-spec §2.3).
 * Contract: specs/contracts/r1-interfaces.md §3.2 — prose = `#` comments
 * found string-aware plus module/class/function docstrings in first-statement
 * position; all other strings (every f-string included), all code, the
 * shebang and the encoding-declaration line are opaque; decoration = `#` plus
 * one optional space, and for docstrings the quote delimiters and declared
 * indentation as prefix/suffix restored exactly; H3 blocks; RN102 for an
 * unterminated string; §3.2.5 H11 artifacts (`<file>.regions.json` goldens
 * frozen `[ADR-0007]`, `divergences-python.json` false-negative-only).
 * §5.4.5: scans are pure functions of (source, documentId).
 *
 * Fixture addressing is suite-local by URL (r1 §0.5).
 *
 * Single subtask: 13 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pythonProfile } from "../src/python.ts";

const PY_DIR = new URL("../../../conformance/fixtures/renown-profiles/py/", import.meta.url);
const REAL_DIR = new URL("../../../conformance/fixtures/renown-profiles/real-world/", import.meta.url);

const text = (dir: URL, name: string): string => readFileSync(fileURLToPath(new URL(name, dir)), "utf8");
const goldenPath = (dir: URL, name: string): string => fileURLToPath(new URL(`${name}.regions.json`, dir));

type Region = { readonly kind: string; readonly startByte: number; readonly endByte: number };
type Line = {
  readonly hostStartByte: number;
  readonly hostEndByte: number;
  readonly prefixBytes: string;
  readonly contentText: string;
  readonly suffixBytes: string;
};
type Block = { readonly lines: readonly Line[] };

function okScan(source: string, documentId: string): { regions: readonly Region[]; blocks: readonly Block[] } {
  const outcome = pythonProfile.scan(source, documentId as never);
  if (!outcome.ok) throw new Error(`expected ok scan: ${JSON.stringify(outcome)}`);
  return outcome as never;
}

function joined(source: string, regions: readonly Region[], kind: string): string {
  return regions
    .filter((region) => region.kind === kind)
    .map((region) => source.slice(region.startByte, region.endByte))
    .join("");
}

const allLines = (blocks: readonly Block[]): readonly Line[] => blocks.flatMap((block) => [...block.lines]);

describe("wiring and purity (§3.3, §5.4.5)", () => {
  test("pythonProfile is the python CodeProfile and scanning is pure", () => {
    expect(pythonProfile.name).toBe("python");
    expect(typeof pythonProfile.scan).toBe("function");
    const source = text(PY_DIR, "basic.py");
    const first = pythonProfile.scan(source, "basic.py" as never);
    const second = pythonProfile.scan(source, "basic.py" as never);
    expect(second).toEqual(first as never);
  });
});

describe("H1 total partition (§3.2)", () => {
  test("regions are ordered, non-overlapping, and exhaustive over basic.py", () => {
    const source = text(PY_DIR, "basic.py");
    const { regions } = okScan(source, "basic.py");
    let cursor = 0;
    for (const region of regions) {
      expect(region.startByte).toBe(cursor);
      expect(region.endByte).toBeGreaterThan(region.startByte);
      expect(["prose", "exempt", "opaque"]).toContain(region.kind);
      cursor = region.endByte;
    }
    expect(cursor).toBe(Buffer.byteLength(source, "utf8"));
  });

  test("comments are prose; strings are opaque; the shebang and encoding lines are opaque", () => {
    const source = text(PY_DIR, "basic.py");
    const { regions } = okScan(source, "basic.py");
    const prose = joined(source, regions, "prose");
    const opaque = joined(source, regions, "opaque");
    expect(prose).toContain("A leading comment block");
    expect(prose).toContain("An indented comment.");
    expect(prose).toContain("trailing comment");
    expect(opaque).toContain('"not # a comment"');
    expect(prose).not.toContain("{< a comment >}");
    // The shebang and the encoding-declaration line are opaque even though
    // the encoding line is spelled like a comment (§3.2.2).
    expect(opaque).toContain("#!/usr/bin/env python3");
    expect(opaque).toContain("coding: utf-8");
    expect(prose).not.toContain("coding: utf-8");
    expect(prose).not.toContain("def main");
  });

  test("module, class, and function docstrings are prose", () => {
    const source = text(PY_DIR, "docstrings.py");
    const { regions } = okScan(source, "docstrings.py");
    const prose = joined(source, regions, "prose");
    expect(prose).toContain("Module docstring: the first statement of the module suite.");
    expect(prose).toContain("Class docstring.");
    expect(prose).toContain("Function docstring with an indented body.");
    expect(prose).toContain("A single-quoted docstring.");
  });

  test("annotation digraphs in comments and docstrings reach the scan as plain prose bytes", () => {
    const source = text(PY_DIR, "annotated.py.rn");
    const { regions } = okScan(source, "annotated.py.rn");
    const prose = joined(source, regions, "prose");
    // The scanner classifies; it never parses renown — the §7.2 example's
    // comment bytes and the annotated docstring are prose, digraphs included.
    expect(prose).toContain("{<A guess ^confidence[0.4]");
    expect(prose).toContain("^evidence{1,2}>}");
    expect(prose).toContain("Docstrings carry annotations too");
    expect(prose).not.toContain('return "Q3"');
  });

  test("non-docstring triple-quoted strings and every f-string are opaque", () => {
    const source = text(PY_DIR, "docstrings.py");
    const { regions } = okScan(source, "docstrings.py");
    const prose = joined(source, regions, "prose");
    const opaque = joined(source, regions, "opaque");
    expect(opaque).toContain("triple-quoted but assigned, so not a docstring.");
    expect(prose).not.toContain("triple-quoted but assigned");
    expect(opaque).toContain("is always opaque");
    expect(prose).not.toContain("is always opaque");
    expect(prose).not.toContain("value={value}");
  });
});

describe("decoration and blocks (§3.2.3, §3.1.3)", () => {
  test("prefixBytes + contentText + suffixBytes reproduces every prose line byte-for-byte", () => {
    for (const name of ["basic.py", "docstrings.py"]) {
      const source = text(PY_DIR, name);
      const { blocks } = okScan(source, name);
      const lines = allLines(blocks);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line.prefixBytes + line.contentText + line.suffixBytes).toBe(
          source.slice(line.hostStartByte, line.hostEndByte),
        );
      }
    }
  });

  test("`#` decoration strips one optional space; docstring quotes and indentation are prefix/suffix", () => {
    const basic = okScan(text(PY_DIR, "basic.py"), "basic.py");
    const comment = allLines(basic.blocks).find((line) => line.contentText.includes("A leading comment block"))!;
    expect(comment.contentText).toBe("A leading comment block");
    expect(comment.prefixBytes.endsWith("# ")).toBe(true);

    const docstrings = okScan(text(PY_DIR, "docstrings.py"), "docstrings.py");
    const classDoc = allLines(docstrings.blocks).find((line) => line.contentText.includes("Class docstring"))!;
    expect(classDoc.contentText).toBe("Class docstring.");
    expect(classDoc.prefixBytes).toBe('    """');
    expect(classDoc.suffixBytes).toBe('"""');
  });

  test("consecutive comments form one block; code separates blocks; each docstring is one block", () => {
    const { blocks } = okScan(text(PY_DIR, "basic.py"), "basic.py");
    expect(blocks.length).toBe(3);
    expect(blocks[0]!.lines.length).toBe(2);
    expect(blocks[1]!.lines.length).toBe(1);
    expect(blocks[2]!.lines.length).toBe(1);
    const docstrings = okScan(text(PY_DIR, "docstrings.py"), "docstrings.py");
    const docstringBlocks = docstrings.blocks.filter((block) =>
      block.lines.some((line) => line.contentText.includes("docstring")),
    );
    expect(docstringBlocks.length).toBeGreaterThanOrEqual(3);
  });
});

describe("failure, never guessing (H9)", () => {
  test("an unterminated string is RN102 with the span pinned to the opening quote", () => {
    const source = text(PY_DIR, "unterminated.py");
    const outcome = pythonProfile.scan(source, "unterminated.py" as never);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.diagnostics.length).toBe(1);
      const diagnostic = outcome.diagnostics[0]!;
      expect(diagnostic.code).toBe("RN102");
      expect(diagnostic.severity).toBe("error");
      expect(diagnostic.span).not.toBeNull();
      expect(diagnostic.span!.startByte).toBe(source.indexOf('"'));
    }
  });
});

describe("H11 artifacts (§3.2.5)", () => {
  test("curated fixtures carry frozen `<file>.regions.json` goldens equal to a fresh scan", () => {
    for (const name of ["basic.py", "docstrings.py", "annotated.py.rn"]) {
      const golden = goldenPath(PY_DIR, name);
      expect(existsSync(golden)).toBe(true);
      const frozen = JSON.parse(readFileSync(golden, "utf8")) as readonly (readonly [string, number, number])[];
      expect(frozen.length).toBeGreaterThan(0);
      const { regions } = okScan(text(PY_DIR, name), name);
      expect(regions.map((region) => [region.kind, region.startByte, region.endByte])).toEqual(frozen as never);
    }
  });

  test("the real-world corpus scans clean with frozen goldens and zero opaque-to-prose divergence", () => {
    const vectors: readonly (readonly [string, string, string])[] = [
      ["textwrap-style.py", "Split on runs of whitespace", "re.compile("],
      ["inventory-style.py", "append-only list of items", "field(default_factory=list)"],
    ];
    for (const [name, proseMarker, codeMarker] of vectors) {
      const source = text(REAL_DIR, name);
      const { regions } = okScan(source, name);
      const prose = joined(source, regions, "prose");
      expect(prose).toContain(proseMarker);
      expect(prose).not.toContain(codeMarker);
      const golden = goldenPath(REAL_DIR, name);
      expect(existsSync(golden)).toBe(true);
      const frozen = JSON.parse(readFileSync(golden, "utf8")) as readonly (readonly [string, number, number])[];
      expect(regions.map((region) => [region.kind, region.startByte, region.endByte])).toEqual(frozen as never);
    }
  });

  test("divergences-python.json publishes only the two sanctioned directions", () => {
    const path = fileURLToPath(
      new URL("../../../conformance/fixtures/renown-profiles/divergences-python.json", import.meta.url),
    );
    expect(existsSync(path)).toBe(true);
    const divergences = JSON.parse(readFileSync(path, "utf8")) as readonly {
      case: string;
      direction: string;
      example: string;
    }[];
    expect(Array.isArray(divergences)).toBe(true);
    expect(divergences.length).toBeGreaterThan(0);
    for (const divergence of divergences) {
      expect(typeof divergence.case).toBe("string");
      expect(typeof divergence.example).toBe("string");
      expect(["prose-hidden-as-opaque", "loud-failure"]).toContain(divergence.direction);
    }
  });
});
