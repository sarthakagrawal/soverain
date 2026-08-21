/**
 * Red-phase suite for packages/renown-core/src/parse.ts
 * Contract: specs/contracts/m1-interfaces.rn §1.3 (parseDocument/ParseOutcome),
 * §1.9 pins 2–6 (node identities, span extents, tuple values, sequence value,
 * scar repair), §1.9.7 + §4.1 (RN001 vs RN008 divergence adjudication D1/D2),
 * §4.1 error table RN001–RN007; specs/normative/renown-spec-1.0.md §3.2–§3.3,
 * §9.8; renown-types-1.0.md §1, §6.
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 clean-and-simple        → 7
 *   2 identities-and-tuples   → 14
 *   3 strictness-diagnostics  → 22
 *   4 escapes-and-values      → 28
 *   5 modifier-payloads       → 35
 *   6 code-region-divergence  → 42
 */
import { describe, test, expect } from "bun:test";
import * as M from "../src/parse.ts";
import { markdownProfile } from "../src/tokens.ts";

const DOC = "doc.md";

type AnyGraph = {
  corpusRootId: string;
  sequences: ReadonlyMap<string, {
    id: string;
    sequence: readonly [string | null, string, readonly string[]];
    span: { documentId: string; startByte: number; endByte: number; startLine: number; endLine: number } | null;
    virtualKind: "corpus" | "document" | null;
  }>;
  ragIds: ReadonlySet<string>;
};

function parse(source: string) {
  return M.parseDocument(source, { documentId: DOC as never, profile: markdownProfile }) as
    | { ok: true; graph: AnyGraph; documentRootId: string; lints: readonly { code: string }[] }
    | { ok: false; diagnostics: readonly { code: string; severity: string; span: { startByte: number; startLine: number } | null }[] };
}

function parseOk(source: string) {
  const out = parse(source);
  if (!out.ok) throw new Error(`expected ok parse, got ${JSON.stringify((out as { diagnostics: unknown }).diagnostics)}`);
  return out;
}

function parseErr(source: string) {
  const out = parse(source);
  if (out.ok) throw new Error("expected failing parse");
  return out.diagnostics;
}

function codes(source: string): string[] {
  return parseErr(source).map((d) => d.code);
}

/** Text sequences (span-backed, not rags) in document order. */
function textSequences(g: AnyGraph) {
  return [...g.sequences.values()]
    .filter((r) => r.span !== null && !g.ragIds.has(r.id))
    .sort((a, b) => a.span!.startByte - b.span!.startByte);
}

describe("clean and simple documents (§1.3, §1.9.2)", () => {
  test("a document with no sequences has only the two virtual roots", () => {
    const out = parseOk("plain prose, nothing else\n");
    expect(out.graph.sequences.size).toBe(2);
    expect(out.documentRootId).toBe(`${DOC}#doc`);
  });

  test("the corpus root is the only null-parent node", () => {
    const out = parseOk("prose\n");
    const corpus = out.graph.sequences.get(out.graph.corpusRootId)!;
    expect(out.graph.corpusRootId).toBe("#corpus");
    expect(corpus.sequence[0]).toBeNull();
    expect(corpus.virtualKind).toBe("corpus");
    const nullParents = [...out.graph.sequences.values()].filter((r) => r.sequence[0] === null);
    expect(nullParents.length).toBe(1);
  });

  test("the document root is virtual with empty value and no rags", () => {
    const out = parseOk("prose\n");
    const doc = out.graph.sequences.get(out.documentRootId)!;
    expect(doc.virtualKind).toBe("document");
    expect(doc.span).toBeNull();
    expect(doc.sequence[0]).toBe(out.graph.corpusRootId);
    expect(doc.sequence[1]).toBe("");
    expect(doc.sequence[2]).toEqual([]);
  });

  test("one tagged sequence yields one text sequence and one rag record", () => {
    const out = parseOk("{<hi ^wink5 there>}");
    expect(out.graph.sequences.size).toBe(4); // corpus + doc + sequence + rag
    expect(out.graph.ragIds.size).toBe(1);
    expect(textSequences(out.graph).length).toBe(1);
  });

  test("sequence value is scar-repaired text without the tag token", () => {
    const out = parseOk("{<hi ^wink5 there>}");
    expect(textSequences(out.graph)[0]!.sequence[1]).toBe("hi there");
  });

  test("sequence span covers {< through >} inclusive (§1.9.3)", () => {
    const src = "I went {<to the store ^wink5 today>}";
    const out = parseOk(src);
    const seq = textSequences(out.graph)[0]!;
    expect(seq.span!.startByte).toBe(src.indexOf("{<"));
    expect(seq.span!.endByte).toBe(src.indexOf(">}") + 2);
    expect(seq.span!.startLine).toBe(1);
    expect(seq.span!.endLine).toBe(1);
  });

  test("top-level sequences parent to the document root with no lints", () => {
    const out = parseOk("{<hi ^wink5 there>}");
    expect(textSequences(out.graph)[0]!.sequence[0]).toBe(out.documentRootId);
    expect(out.lints).toEqual([]);
  });
});

describe("node identities and rag tuples (§1.9.2, §1.9.4)", () => {
  test("source-backed ids are documentId#b{start}-{end}", () => {
    const src = "x {<a ^t b>} y";
    const out = parseOk(src);
    const seq = textSequences(out.graph)[0]!;
    expect(seq.id).toBe(`${DOC}#b${seq.span!.startByte}-${seq.span!.endByte}`);
  });

  test("rag records live in the sequences map with lexeme-only spans", () => {
    const src = "{<hi ^wink5 there>}";
    const out = parseOk(src);
    const ragId = [...out.graph.ragIds][0]!;
    const rag = out.graph.sequences.get(ragId)!;
    expect(rag.virtualKind).toBeNull();
    expect(rag.span!.startByte).toBe(src.indexOf("wink5")); // excludes ^
    expect(rag.span!.endByte).toBe(src.indexOf("wink5") + "wink5".length);
  });

  test("a rag tuple is [target, as-written lexeme, metaRags]", () => {
    const out = parseOk("{<hi ^wink5 there>}");
    const seq = textSequences(out.graph)[0]!;
    const rag = out.graph.sequences.get([...out.graph.ragIds][0]!)!;
    expect(rag.sequence[0]).toBe(seq.id);
    expect(rag.sequence[1]).toBe("wink5");
    expect(rag.sequence[2]).toEqual([]);
    expect(seq.sequence[2]).toEqual([rag.id]);
  });

  test("raw spelling is preserved in the tuple value (no normalization)", () => {
    const out = parseOk("{<x ^wink[0.50]>}");
    const rag = out.graph.sequences.get([...out.graph.ragIds][0]!)!;
    expect(rag.sequence[1]).toBe("wink[0.50]");
  });

  test("meta-trees become metaRags edges (§3.3 rule 6)", () => {
    const out = parseOk("{<to the store ^wink5(kind,friendly(platonic9)) today>}");
    const seq = textSequences(out.graph)[0]!;
    expect(seq.sequence[2].length).toBe(1);
    const wink = out.graph.sequences.get(seq.sequence[2][0]!)!;
    expect(wink.sequence[1]).toBe("wink5");
    const [kindId, friendlyId] = wink.sequence[2];
    expect(out.graph.sequences.get(kindId!)!.sequence[1]).toBe("kind");
    const friendly = out.graph.sequences.get(friendlyId!)!;
    expect(friendly.sequence[1]).toBe("friendly");
    expect(friendly.sequence[2].length).toBe(1);
    expect(out.graph.sequences.get(friendly.sequence[2][0]!)!.sequence[1]).toBe("platonic9");
  });

  test("commas attach siblings at the current depth", () => {
    const a = parseOk("{<x ^a,b y>}");
    expect(textSequences(a.graph)[0]!.sequence[2].length).toBe(2);
    const b = parseOk("{<x ^wink(happy4),grateful y>}");
    const level0 = textSequences(b.graph)[0]!.sequence[2]
      .map((id) => b.graph.sequences.get(id)!.sequence[1]);
    expect(level0).toEqual(["wink", "grateful"]);
  });

  test("parsing is deterministic (same ids on re-parse)", () => {
    const src = "{<a ^t {<b ^u>} c>}";
    const one = parseOk(src);
    const two = parseOk(src);
    expect([...one.graph.sequences.keys()].sort()).toEqual([...two.graph.sequences.keys()].sort());
    expect(one.documentRootId).toBe(two.documentRootId);
  });
});

describe("strictness diagnostics (§4.1 RN001–RN007, §9.8)", () => {
  test("RN001 unclosed sequence, span at the open delimiter", () => {
    const diags = parseErr("x {<abc");
    const rn001 = diags.find((d) => d.code === "RN001")!;
    expect(rn001.severity).toBe("error");
    expect(rn001.span!.startByte).toBe(2);
  });

  test("RN002 stray close, span at the close", () => {
    const diags = parseErr("abc >}");
    const rn002 = diags.find((d) => d.code === "RN002")!;
    expect(rn002.severity).toBe("error");
    expect(rn002.span!.startByte).toBe(4);
  });

  test("RN003 malformed tag names (^Foo, ^_x, ^a--b)", () => {
    expect(codes("{<a ^Foo b>}")).toContain("RN003");
    expect(codes("{<a ^_x b>}")).toContain("RN003");
    expect(codes("{<a ^a--b c>}")).toContain("RN003");
  });

  test("a word-internal caret is prose, not a tag token", () => {
    const out = parseOk("{<foo^bar>}");
    expect(textSequences(out.graph)[0]!.sequence[1]).toBe("foo^bar");
    expect(out.graph.ragIds.size).toBe(0);
  });

  test("RN004 malformed modifier syntax (D4 split, syntax side)", () => {
    expect(codes("{<a ^wink(0.4) b>}")).toContain("RN004"); // committed interval, comma required
    expect(codes("{<a ^wink[1e3] b>}")).toContain("RN004"); // non-real numeral
    expect(codes("{<a ^wink{} b>}")).toContain("RN004");    // empty set unparseable
    expect(codes("{<a ^wink[1 b>}")).toContain("RN004");    // unterminated bracket
  });

  test("RN005 empty denotation (D4 split, semantic side)", () => {
    expect(codes("{<a ^wink[1,0] b>}")).toContain("RN005"); // reversed
    expect(codes("{<a ^wink(1,1) b>}")).toContain("RN005"); // empty open
    expect(codes("{<a ^wink[1,1) b>}")).toContain("RN005");
    expect(codes("{<a ^wink(1,1] b>}")).toContain("RN005");
  });

  test("RN007 unbalanced meta-tree", () => {
    expect(codes("{<a ^wink(happy b>}")).toContain("RN007");
  });

  test("malformed input has no graph and reports the first failure (§1.3, §9.8)", () => {
    const diags = parseErr("{<a ^Foo b>} {<c ^_x d>} {<open");
    expect(diags.length).toBeGreaterThanOrEqual(1);
    expect(diags[0]!.code).toBe("RN003");
  });
});

describe("escapes, nesting, and sequence values (§1.9.5)", () => {
  test("escapes appear in literal form inside values", () => {
    expect(textSequences(parseOk("{<a \\^b>}").graph)[0]!.sequence[1]).toBe("a ^b");
    expect(textSequences(parseOk("{<a \\{< b>}").graph)[0]!.sequence[1]).toBe("a {< b");
  });

  test("the empty sequence is valid with empty value and no rags", () => {
    const out = parseOk("{<>}");
    const seq = textSequences(out.graph)[0]!;
    expect(seq.sequence[1]).toBe("");
    expect(seq.sequence[2]).toEqual([]);
  });

  test("nested sequence text joins the outer value (worked §4.3)", () => {
    const out = parseOk("{<They have won ^punchline {<I have retreated ^deadpan>} forever>}");
    const [outer, inner] = textSequences(out.graph);
    expect(inner!.sequence[1]).toBe("I have retreated");
    expect(outer!.sequence[1]).toBe("They have won I have retreated forever");
  });

  test("nesting parents chain: inner → outer → document root", () => {
    const out = parseOk("{<They have won ^punchline {<I have retreated ^deadpan>} forever>}");
    const [outer, inner] = textSequences(out.graph);
    expect(inner!.sequence[0]).toBe(outer!.id);
    expect(outer!.sequence[0]).toBe(out.documentRootId);
  });

  test("exempt text joins the sequence value literally", () => {
    const out = parseOk("{<see `{<` inside>}");
    const value = textSequences(out.graph)[0]!.sequence[1];
    expect(value).toContain("{<");
    expect(out.graph.ragIds.size).toBe(0);
  });

  test("tag placement inside its sequence does not change semantics (§3.3 rule 7)", () => {
    const lead = parseOk("{<^wry hello>}");
    const trail = parseOk("{<hello ^wry>}");
    expect(textSequences(lead.graph)[0]!.sequence[1]).toBe("hello");
    expect(textSequences(trail.graph)[0]!.sequence[1]).toBe("hello");
    const nameOf = (o: ReturnType<typeof parseOk>) =>
      o.graph.sequences.get([...o.graph.ragIds][0]!)!.sequence[1];
    expect(nameOf(lead)).toBe(nameOf(trail));
  });
});

describe("modifier payloads through the parser (§3.2 grammar)", () => {
  test("glued digits stay in the raw lexeme (model_year1996)", () => {
    const out = parseOk("{<x ^model_year1996>}");
    expect(out.graph.ragIds.size).toBe(1);
    expect(out.graph.sequences.get([...out.graph.ragIds][0]!)!.sequence[1]).toBe("model_year1996");
  });

  test("digit-ending atoms take bracketed modifiers", () => {
    const out = parseOk("{<x ^vintage-1996[0.9]>}");
    expect(out.graph.sequences.get([...out.graph.ragIds][0]!)!.sequence[1]).toBe("vintage-1996[0.9]");
  });

  test("closed singleton interval is accepted ([5,5] sugar)", () => {
    const out = parseOk("{<x ^wink[5,5]>}");
    expect(out.graph.sequences.get([...out.graph.ragIds][0]!)!.sequence[1]).toBe("wink[5,5]");
  });

  test("unsorted duplicate sets are accepted raw ({2,1,1})", () => {
    const out = parseOk("{<x ^wink{2,1,1}>}");
    expect(out.graph.sequences.get([...out.graph.ragIds][0]!)!.sequence[1]).toBe("wink{2,1,1}");
  });

  test("negative zero never diagnoses (D5)", () => {
    const out = parseOk("{<x ^wink[-0]>}");
    expect(out.graph.ragIds.size).toBe(1);
  });

  test("a comma the grammar cannot continue stays prose (§3.3 rule 4)", () => {
    const out = parseOk("{<hello ^wry, friends>}");
    expect(out.graph.ragIds.size).toBe(1);
    expect(textSequences(out.graph)[0]!.sequence[1]).toBe("hello , friends");
  });

  test("all interval openness spellings parse", () => {
    for (const lexeme of ["wink(0,1]", "wink[0,1)", "wink(0,1)", "wink[0,1]"]) {
      const out = parseOk(`{<x ^${lexeme}>}`);
      expect(out.graph.ragIds.size).toBe(1);
    }
  });
});

describe("code-region divergence (D1/D2, §1.9.7, RN008)", () => {
  test("an open sequence reaching indented code fails RN008 at the first divergence line", () => {
    const diags = parseErr("a {<b\n\n    code line\nc>}\n");
    const rn008 = diags.find((d) => d.code === "RN008")!;
    expect(rn008.severity).toBe("error");
    expect(rn008.span!.startLine).toBe(3);
  });

  test("RN008 is an error and RN001 does not co-fire for the same open span", () => {
    const list = codes("a {<b\n\n    code line\nc>}\n");
    expect(list).toContain("RN008");
    expect(list).not.toContain("RN001");
  });

  test("a digraph activated inside indented code with no open sequence fails RN001 (D1)", () => {
    const list = codes("para\n\n    x {<code\n");
    expect(list).toContain("RN001");
    expect(list).not.toContain("RN008");
  });

  test("container-prefixed fence lines reject an open span (RN008)", () => {
    const list = codes("a {<b\n> ``` fenced\nc>}\n");
    expect(list).toContain("RN008");
  });

  test("a plain fence wholly inside a sequence stays legal (H5)", () => {
    const out = parseOk("{<a\n```\n{< not active\n```\nb>}");
    expect(textSequences(out.graph).length).toBe(1);
  });

  test("indented lines without a preceding blank line are not divergence regions", () => {
    const out = parseOk("a {<b\n    still the same paragraph\nc>}\n");
    expect(textSequences(out.graph).length).toBe(1);
  });

  test("inline code spans inside sequences stay legal (fixture #1 principle)", () => {
    const out = parseOk("{<see `code with {< inside` done>}");
    expect(textSequences(out.graph).length).toBe(1);
  });
});
