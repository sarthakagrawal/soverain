/**
 * Red-phase suite for packages/renown-core/src/strip.ts
 * Contract: specs/contracts/m1-interfaces.md §1.6 (stripDocument; fixture #1
 * byte round-trip; G10 clean identity; exempt bytes copied; Markdown
 * empty-annotation-line collapse), §1.9.6 (scar repair);
 * specs/normative/renown-spec-1.0.md §7.1–§7.3, §10.2 G10.
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 clean-identity       → 6
 *   2 scar-repair          → 13
 *   3 error-propagation    → 19
 *   4 fixture-1-round-trip → 26
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import * as M from "../src/strip.ts";
import * as P from "../src/parse.ts";
import { markdownProfile, textProfile } from "../src/tokens.ts";
import { RAG_AS_RULE_RN, RAG_AS_RULE_MD } from "../../../conformance/fixtures.ts";

const DOC = "doc.md";

function strip(source: string, profile = markdownProfile) {
  return M.stripDocument(source, { documentId: DOC as never, profile }) as
    | { ok: true; output: string; lints: readonly unknown[] }
    | { ok: false; diagnostics: readonly { code: string }[] };
}

function stripOk(source: string, profile = markdownProfile): string {
  const out = strip(source, profile);
  if (!out.ok) throw new Error(`expected ok strip: ${JSON.stringify((out as { diagnostics: unknown }).diagnostics)}`);
  return out.output;
}

function stripCodes(source: string): string[] {
  const out = strip(source);
  if (out.ok) throw new Error("expected failing strip");
  return out.diagnostics.map((d) => d.code);
}

describe("clean prose compiles to itself (G10)", () => {
  test("plain prose is byte-identical", () => {
    const src = "Nothing renown-shaped here.\nJust prose.\n";
    expect(stripOk(src)).toBe(src);
  });

  test("markdown decoration survives untouched", () => {
    const src = "# Title\n\n- a list item\n- [a link](https://example.org)\n\n> quote\n";
    expect(stripOk(src)).toBe(src);
  });

  test("escapes rewrite to their literal forms (§7.1 step 4)", () => {
    expect(stripOk("a \\^wink b\n")).toBe("a ^wink b\n");
    expect(stripOk("open \\{< close \\>} done\n")).toBe("open {< close >} done\n");
  });

  test("empty input compiles to empty output", () => {
    expect(stripOk("")).toBe("");
  });

  test("the text profile passes clean text through identically", () => {
    const src = "plain text with `code {< span` inside\n";
    expect(stripOk(src, textProfile)).toBe(src);
  });

  test("ok outcomes expose an empty lints array on clean files", () => {
    const out = strip("clean\n");
    expect(out.ok).toBe(true);
    expect((out as { lints: readonly unknown[] }).lints).toEqual([]);
  });
});

describe("stripping sequences and repairing scars (§1.9.6)", () => {
  test("the §3.4 worked example compiles to its prose", () => {
    expect(stripOk("I went {<to the store ^wink5 today>}")).toBe("I went to the store today");
  });

  test("tokens at sequence open and before close leave no scars", () => {
    expect(stripOk("{<^t hi>}")).toBe("hi");
    expect(stripOk("{<hi ^t>}")).toBe("hi");
  });

  test("a comma the grammar cannot continue stays prose", () => {
    expect(stripOk("{<hello ^wry, friends>}")).toBe("hello , friends");
  });

  test("nested sequences flatten into surrounding prose", () => {
    expect(stripOk("{<They have won ^punchline {<I have retreated ^deadpan>} forever>}"))
      .toBe("They have won I have retreated forever");
  });

  test("markdown collapses a line emptied of everything but annotations (§7.1)", () => {
    expect(stripOk("x\n{<^note>}\ny\n")).toBe("x\ny\n");
  });

  test("multiple tokens in one line strip independently", () => {
    expect(stripOk("{<a ^t1 middle ^t2 b>}")).toBe("a middle b");
  });

  test("meta-trees vanish with their token", () => {
    expect(stripOk("{<x ^wink5(kind,friendly(platonic9)) y>}")).toBe("x y");
  });
});

describe("errors propagate — no partial output (§7.1 strictness)", () => {
  test("RN001 unclosed sequence fails the compile", () => {
    expect(stripCodes("x {<abc")).toContain("RN001");
  });

  test("RN002 stray close fails the compile", () => {
    expect(stripCodes("abc >}")).toContain("RN002");
  });

  test("RN003 malformed tag fails the compile", () => {
    expect(stripCodes("{<a ^Foo b>}")).toContain("RN003");
  });

  test("RN004 and RN005 modifier failures propagate", () => {
    expect(stripCodes("{<a ^wink(0.4) b>}")).toContain("RN004");
    expect(stripCodes("{<a ^wink[1,0] b>}")).toContain("RN005");
  });

  test("RN008 divergence rejection applies to strip too", () => {
    expect(stripCodes("a {<b\n\n    code line\nc>}\n")).toContain("RN008");
  });

  test("strip and parse agree on diagnostics for the same input", () => {
    const src = "{<a ^wink[1,0] b>}";
    const stripOut = strip(src);
    const parseOut = P.parseDocument(src, { documentId: DOC as never, profile: markdownProfile }) as {
      ok: boolean; diagnostics?: readonly { code: string }[];
    };
    expect(stripOut.ok).toBe(false);
    expect(parseOut.ok).toBe(false);
    expect((stripOut as { diagnostics: readonly { code: string }[] }).diagnostics.map((d) => d.code))
      .toEqual(parseOut.diagnostics!.map((d) => d.code));
  });
});

describe("fixture #1 byte round-trip (§1.6, m1 acceptance)", () => {
  const rn = () => readFileSync(RAG_AS_RULE_RN, "utf8");
  const md = () => readFileSync(RAG_AS_RULE_MD, "utf8");

  test("fixture files are present and non-empty", () => {
    expect(rn().length).toBeGreaterThan(0);
    expect(md().length).toBeGreaterThan(0);
  });

  test("the .rn fixture strips ok", () => {
    expect(strip(rn()).ok).toBe(true);
  });

  test("strip(RAG_AS_RULE_RN) equals RAG_AS_RULE_MD byte-for-byte", () => {
    expect(stripOk(rn())).toBe(md());
  });

  test("the .md twin is clean and compiles to itself (G10)", () => {
    expect(stripOk(md())).toBe(md());
  });

  test("annotation lexemes do not survive into the output", () => {
    const out = stripOk(rn());
    expect(out).not.toContain("^original-prompt");
    expect(out).not.toContain("^annotation-convention");
  });

  test("stripping shortens the annotated fixture", () => {
    expect(stripOk(rn()).length).toBeLessThan(rn().length);
  });

  test("strip is deterministic over the fixture", () => {
    expect(stripOk(rn())).toBe(stripOk(rn()));
  });
});
