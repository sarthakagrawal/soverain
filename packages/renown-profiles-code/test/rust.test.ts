/**
 * Red-phase suite for packages/renown-profiles-code/src/rust.ts — the Rust
 * host scanner (Track M3 of plans/dogfooding-closure_20260828.rn).
 *
 * {<The fixture is built from real sequences copied byte-for-byte out of
 * packages/harkness-native/native/launcher/src/launch.rs — the five
 * hand-authored renown sequences ADR-0030 already put in Rust comments are
 * the acceptance bar: this profile exists so THAT file's prose becomes
 * visible to the same machinery that counts TS. ^contract ^why>}
 *
 * Contract mirror of ts-js/python: prose = `//`/`///`/`//!` line comments and
 * `/* ... *​/` block comments (nesting honored, as Rust nests them); strings
 * (plain, raw `r#"…"#`, byte, c-string), char literals, and lifetimes are
 * opaque; H1 total partition; H3 blocks; RN102 for an unterminated block
 * comment or string; scans are pure functions of (source, documentId).
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { rustProfile } from "../src/rust.ts";
import { codeProfileByName, hostParserFor, parseHostDocument, profileForPathExtended, stripHostDocument } from "../src/resolve.ts";

const FIXTURE = fileURLToPath(new URL("./fixtures/launch-excerpt.rs", import.meta.url));
const fixture = (): string => readFileSync(FIXTURE, "utf8");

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
  const outcome = rustProfile.scan(source, documentId as never);
  if (!outcome.ok) throw new Error(`expected ok scan: ${JSON.stringify(outcome)}`);
  return outcome as never;
}

function joined(source: string, regions: readonly Region[], kind: string): string {
  return regions
    .filter((region) => region.kind === kind)
    .map((region) => source.slice(region.startByte, region.endByte))
    .join("");
}

describe("wiring and purity", () => {
  test("rustProfile is the rust CodeProfile and scanning is pure", () => {
    expect(rustProfile.name).toBe("rust");
    expect(typeof rustProfile.scan).toBe("function");
    const source = fixture();
    const first = rustProfile.scan(source, "launch-excerpt.rs" as never);
    const second = rustProfile.scan(source, "launch-excerpt.rs" as never);
    expect(second).toEqual(first as never);
  });
});

describe("H1 total partition", () => {
  test("regions are ordered, non-overlapping, and exhaustive over the fixture", () => {
    const source = fixture();
    const { regions } = okScan(source, "launch-excerpt.rs");
    let cursor = 0;
    for (const region of regions) {
      expect(region.startByte).toBe(cursor);
      expect(region.endByte).toBeGreaterThan(region.startByte);
      expect(["prose", "exempt", "opaque"]).toContain(region.kind);
      cursor = region.endByte;
    }
    expect(cursor).toBe(Buffer.byteLength(source, "utf8"));
  });

  test("comments are prose; strings, raw strings, chars, and lifetimes are opaque", () => {
    const source = fixture();
    const { regions } = okScan(source, "launch-excerpt.rs");
    const prose = joined(source, regions, "prose");
    const opaque = joined(source, regions, "opaque");
    expect(prose).toContain("Apply order is fixed");
    expect(prose).toContain("The W1 vectors freeze names");
    expect(prose).toContain("symlink in any component is refused");
    expect(prose).toContain("trailing after 'static");
    expect(opaque).toContain('"// not a comment"');
    expect(opaque).toContain('r#"/* not a comment either */"#');
    expect(opaque).toContain("let slash_char = '/'");
    expect(prose).not.toContain("not a comment");
    expect(prose).not.toContain("pub fn run");
  });

  test("nested block comments stay one prose region", () => {
    const source = fixture();
    const { regions } = okScan(source, "launch-excerpt.rs");
    const prose = joined(source, regions, "prose");
    expect(prose).toContain("nested /* rust block comments */ stay one comment");
  });
});

describe("decoration (per-line prefixes)", () => {
  test("`//!`, `///`, and `//` prefixes strip to bare content with one optional space", () => {
    const source = "//! inner doc\n/// outer doc\n// plain\n//no-space\n";
    const { blocks } = okScan(source, "doc.rs");
    const lines = blocks.flatMap((b) => [...b.lines]);
    expect(lines.map((l) => l.contentText)).toEqual(["inner doc", "outer doc", "plain", "no-space"]);
    expect(lines.map((l) => l.prefixBytes)).toEqual(["//! ", "/// ", "// ", "//"]);
  });

  test("H3: consecutive line comments form one block; a blank code line still joins; a code line splits", () => {
    const source = "//! a\n//! b\n\nfn f() {}\n// c\n// d\n";
    const { blocks } = okScan(source, "blocks.rs");
    expect(blocks.length).toBe(2);
    expect(blocks[0]!.lines.map((l) => l.contentText)).toEqual(["a", "b"]);
    expect(blocks[1]!.lines.map((l) => l.contentText)).toEqual(["c", "d"]);
  });
});

describe("loud failure (H9)", () => {
  test("an unterminated block comment fails the whole scan with RN102", () => {
    const outcome = rustProfile.scan("fn f() {}\n/* open forever\n", "bad.rs" as never);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.diagnostics[0]!.code).toBe("RN102");
  });

  test("an unterminated string fails the whole scan with RN102", () => {
    const outcome = rustProfile.scan('let s = "never closed;\n', "bad.rs" as never);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.diagnostics[0]!.code).toBe("RN102");
  });

  test("an unterminated raw string fails the whole scan with RN102", () => {
    const outcome = rustProfile.scan('let s = r#"never closed"\n// hidden\n', "bad.rs" as never);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.diagnostics[0]!.code).toBe("RN102");
  });
});

describe("end-to-end through the §3.0 wrapper engine", () => {
  test("parseHostDocument parses launch.rs's hand-authored sequences into a graph", () => {
    const source = fixture();
    const outcome = parseHostDocument(source, "launch-excerpt.rs" as never, rustProfile);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const values = [...outcome.graph.sequences.values()]
        .filter((r) => r.virtualKind === null)
        .map((r) => r.sequence[1]);
      expect(values.some((v) => typeof v === "string" && v.includes("Apply order is fixed"))).toBe(true);
      expect(values.some((v) => typeof v === "string" && v.includes("The W1 vectors freeze names"))).toBe(true);
      expect(values.some((v) => typeof v === "string" && v.includes("A rule anchor must resolve"))).toBe(true);
      expect(values.some((v) => typeof v === "string" && v.includes("The environment is reconstructed"))).toBe(true);
    }
  });

  test("stripHostDocument removes the sequences and leaves every code byte untouched", () => {
    const source = fixture();
    const outcome = stripHostDocument(source, "launch-excerpt.rs" as never, rustProfile);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.output).not.toContain("{<");
      expect(outcome.output).not.toContain("^decision");
      expect(outcome.output).toContain("pub fn run() -> Result<(), Refusal> {");
      expect(outcome.output).toContain('let comment_lookalike = "// not a comment";');
    }
  });
});

describe("dispatch registration (free-path resolve.ts)", () => {
  test("codeProfileByName resolves rust; profileForPathExtended selects .rs and .rs.rn", () => {
    expect((codeProfileByName("rust") as { name?: string } | null)?.name).toBe("rust");
    expect((profileForPathExtended("native/launcher/src/launch.rs") as { name?: string } | null)?.name).toBe("rust");
    expect((profileForPathExtended("notes.rs.rn") as { name?: string } | null)?.name).toBe("rust");
  });

  test("hostParserFor('*.rs') parses through the same seam the router's auto-detect uses", () => {
    const parser = hostParserFor("launch-excerpt.rs");
    expect(parser).not.toBeNull();
    expect(parser!.profileName).toBe("rust");
    const parsed = parser!.parse(fixture(), "launch-excerpt.rs" as never);
    expect(parsed.ok).toBe(true);
  });
});
