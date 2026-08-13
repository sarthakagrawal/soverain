/**
 * Red-phase suite for packages/renown-profiles-code/src/ts-js.ts — the
 * TypeScript/JavaScript scanner (renown-spec §2.3).
 * Contract: specs/contracts/r1-interfaces.md §3.1 — prose = line/block
 * comments in unambiguous code state including comments inside `${…}`
 * interpolation; strings, template text, regexes, program tokens and the
 * shebang are opaque; conservative by construction (H11: uncertainty may hide
 * prose as opaque or fail loudly, never expose program text as prose);
 * per-line decoration invariant §3.1.3 exact; H3 blocks; RN102 at EOF for
 * unterminated constructs with the span pinned to the opening construct;
 * §3.1.6 H11 artifacts: `<file>.regions.json` goldens (ordered
 * [kind, startByte, endByte] triples, computed once by this task then frozen
 * `[ADR-0007]`) and `divergences-ts-js.json` with the closed direction set.
 * §5.4.5: scans are pure functions of (source, documentId).
 *
 * Fixture addressing is suite-local by URL (r1 §0.5: streams B/C never share
 * a fixture index file with stream A).
 *
 * Single subtask: 13 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tsJsProfile } from "../src/ts-js.ts";

const TS_DIR = new URL("../../../conformance/fixtures/renown-profiles/ts/", import.meta.url);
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
  const outcome = tsJsProfile.scan(source, documentId as never);
  if (!outcome.ok) throw new Error(`expected ok scan: ${JSON.stringify(outcome)}`);
  return outcome as never;
}

/** The bytes of every region of `kind`, joined — fixtures are pure ASCII. */
function joined(source: string, regions: readonly Region[], kind: string): string {
  return regions
    .filter((region) => region.kind === kind)
    .map((region) => source.slice(region.startByte, region.endByte))
    .join("");
}

const allLines = (blocks: readonly Block[]): readonly Line[] => blocks.flatMap((block) => [...block.lines]);

describe("wiring and purity (§3.3, §5.4.5)", () => {
  test("tsJsProfile is the ts-js CodeProfile and scanning is a pure function of its inputs", () => {
    expect(tsJsProfile.name).toBe("ts-js");
    expect(typeof tsJsProfile.scan).toBe("function");
    const source = text(TS_DIR, "basic.ts");
    const first = tsJsProfile.scan(source, "basic.ts" as never);
    const second = tsJsProfile.scan(source, "basic.ts" as never);
    expect(second).toEqual(first as never);
  });
});

describe("H1 total partition over basic.ts (§3.1)", () => {
  test("regions are ordered, non-overlapping, exhaustive, and drawn from the three kinds", () => {
    const source = text(TS_DIR, "basic.ts");
    const { regions } = okScan(source, "basic.ts");
    expect(regions.length).toBeGreaterThan(0);
    let cursor = 0;
    for (const region of regions) {
      expect(region.startByte).toBe(cursor);
      expect(region.endByte).toBeGreaterThan(region.startByte);
      expect(["prose", "exempt", "opaque"]).toContain(region.kind);
      cursor = region.endByte;
    }
    expect(cursor).toBe(Buffer.byteLength(source, "utf8"));
  });

  test("comments are prose; strings, the shebang, and program tokens are opaque", () => {
    const source = text(TS_DIR, "basic.ts");
    const { regions } = okScan(source, "basic.ts");
    const prose = joined(source, regions, "prose");
    const opaque = joined(source, regions, "opaque");
    expect(prose).toContain("A leading line comment.");
    expect(prose).toContain("no space after the slashes");
    expect(prose).toContain("division after an identifier");
    expect(prose).toContain("a block comment");
    // The string literal keeps its digraph and comment lookalikes opaque.
    expect(opaque).toContain('"not // a comment {< either >}"');
    expect(prose).not.toContain("{< either >}");
    // The shebang line is opaque (§3.1.1).
    expect(opaque).toContain("#!/usr/bin/env bun");
    expect(prose).not.toContain("#!");
    // Program text never turns up as prose.
    expect(prose).not.toContain("const label");
    expect(prose).not.toContain("label.length / 2");
  });

  test("comments inside ${...} interpolation are prose; template text is opaque", () => {
    const source = text(TS_DIR, "basic.ts");
    const { regions } = okScan(source, "basic.ts");
    const prose = joined(source, regions, "prose");
    const opaque = joined(source, regions, "opaque");
    expect(prose).toContain("a comment inside interpolation");
    expect(opaque).toContain("`template ${");
    expect(prose).not.toContain("template ${");
  });
});

describe("H3 blocks and the §3.1.3 per-line invariant", () => {
  test("consecutive line comments form one block; each block comment is one block", () => {
    const source = text(TS_DIR, "basic.ts");
    const { blocks } = okScan(source, "basic.ts");
    expect(blocks.length).toBe(4);
    // Lines 2–3: two consecutive line comments, one block of two lines.
    expect(blocks[0]!.lines.length).toBe(2);
    expect(blocks[0]!.lines[0]!.contentText).toContain("A leading line comment");
    // The trailing comment and the interpolation comment stand alone.
    expect(blocks[1]!.lines.length).toBe(1);
    expect(blocks[2]!.lines.length).toBe(1);
    // The two-line block comment is one block.
    expect(blocks[3]!.lines.length).toBe(2);
  });

  test("prefixBytes + contentText + suffixBytes reproduces every prose line byte-for-byte", () => {
    for (const name of ["basic.ts", "jsdoc.ts"]) {
      const source = text(TS_DIR, name);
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

  test("decoration strips `//` plus one optional space, exactly", () => {
    const source = text(TS_DIR, "basic.ts");
    const { blocks } = okScan(source, "basic.ts");
    const lines = allLines(blocks);
    const spaced = lines.find((line) => line.contentText.includes("A leading line comment"))!;
    expect(spaced.contentText).toBe("A leading line comment.");
    expect(spaced.prefixBytes.endsWith("// ")).toBe(true);
    const unspaced = lines.find((line) => line.contentText.includes("no space after the slashes"))!;
    expect(unspaced.contentText).toBe("no space after the slashes");
    expect(unspaced.prefixBytes.endsWith("//")).toBe(true);
  });

  test("the JSDoc gutter strips only where every interior line carries it", () => {
    const source = text(TS_DIR, "jsdoc.ts");
    const { blocks } = okScan(source, "jsdoc.ts");
    const uniform = blocks.find((block) => block.lines.some((line) => line.contentText.includes("Uniform gutter")))!;
    const uniformContents = uniform.lines.map((line) => line.contentText);
    expect(uniformContents.some((content) => content === "@param value the input")).toBe(true);
    for (const content of uniformContents) {
      expect(content.startsWith("* ")).toBe(false);
    }
    const nonUniform = blocks.find((block) =>
      block.lines.some((line) => line.contentText.includes("Non-uniform gutter")),
    )!;
    expect(nonUniform.lines.some((line) => line.contentText.startsWith("*"))).toBe(true);
  });
});

describe("conservatism (H11) and failure (H9)", () => {
  test("regex and string `//`-lookalikes stay opaque; trailing comments stay prose only in unambiguous contexts", () => {
    const source = text(TS_DIR, "edge-regex.ts");
    const { regions } = okScan(source, "edge-regex.ts");
    const prose = joined(source, regions, "prose");
    const opaque = joined(source, regions, "opaque");
    expect(opaque).toContain("/\\/\\/ not a comment/");
    expect(prose).not.toContain("not a comment/");
    expect(opaque).toContain('"https://example.com/path"');
    expect(opaque).toContain('"/* not a block comment */"');
    expect(prose).not.toContain("not a block comment");
    expect(prose).toContain("division after a number");
    // Author-path flip: the `)`/`]`-division trailing comments are divergence
    // entry #2's canonical instances — hidden as opaque by the EOL-conservative
    // rule since 1f7d521 [ADR-0007]; unambiguous contexts (number above,
    // identifier in basic.ts) keep their stays-prose assertions.
    expect(prose).not.toContain("division after `]`");
    expect(opaque).toContain("division after `]`");
    expect(prose).not.toContain("division after `)`");
    expect(opaque).toContain("division after `)`");
  });

  test("an unterminated block comment is RN102 with the span pinned to the opening construct", () => {
    const source = text(TS_DIR, "unterminated.ts");
    const outcome = tsJsProfile.scan(source, "unterminated.ts" as never);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.diagnostics.length).toBe(1);
      const diagnostic = outcome.diagnostics[0]!;
      expect(diagnostic.code).toBe("RN102");
      expect(diagnostic.severity).toBe("error");
      expect(diagnostic.span).not.toBeNull();
      expect(diagnostic.span!.startByte).toBe(source.indexOf("/*"));
    }
  });
});

describe("H11 artifacts: frozen goldens and the published divergence set (§3.1.6)", () => {
  test("curated fixtures carry frozen `<file>.regions.json` goldens equal to a fresh scan", () => {
    for (const name of ["basic.ts", "jsdoc.ts", "edge-regex.ts", "annotated.ts.rn"]) {
      const golden = goldenPath(TS_DIR, name);
      expect(existsSync(golden)).toBe(true);
      const frozen = JSON.parse(readFileSync(golden, "utf8")) as readonly (readonly [string, number, number])[];
      expect(frozen.length).toBeGreaterThan(0);
      const { regions } = okScan(text(TS_DIR, name), name);
      expect(regions.map((region) => [region.kind, region.startByte, region.endByte])).toEqual(frozen as never);
    }
  });

  test("the real-world corpus scans clean with frozen goldens and zero opaque-to-prose divergence", () => {
    const vectors: readonly (readonly [string, string, string])[] = [
      ["tokens-excerpt.ts", "A surrogate pair", "charCodeAt("],
      ["db-excerpt.ts", "SQ007 (open failed)", "interface DriverDatabase"],
      ["canonical.ts", "registry-blind", "compareDecimal(m.lower"],
      ["schema-excerpt.ts", "schema version this build writes", "INDEX_SCHEMA_VERSION = 1"],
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

  test("divergences-ts-js.json publishes only the three sanctioned directions", () => {
    const path = fileURLToPath(
      new URL("../../../conformance/fixtures/renown-profiles/divergences-ts-js.json", import.meta.url),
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
      // Author-path flip: ADR-0009 ratified the conditioned H11 claim and
      // sanctioned the third direction, `grammar-rejected-residue` — a
      // classification effect reachable only on grammar-rejected input.
      expect(["prose-hidden-as-opaque", "loud-failure", "grammar-rejected-residue"]).toContain(divergence.direction);
    }
  });
});
