/**
 * Red-phase suite for packages/renown-core/src/graph.ts
 * Contract: specs/contracts/m1-interfaces.md §1.4 (writtenTags, fullTags,
 * metaTree, occurrenceLexeme, validateGraph; RangeError on rag/unknown ids;
 * virtual roots return []; document-order results; duplicates preserved;
 * meta-tags never appear); specs/normative/renown-spec-1.0.md §4, §6.7 worked
 * example, §10 (G2/G3/G6); renown-types-1.0.md §7 invariants 1–10 (GI1–GI10).
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 written-multisets    → 6
 *   2 full-multisets       → 13
 *   3 meta-trees           → 19
 *   4 id-discipline        → 25
 *   5 graph-invariants     → 33
 *   6 inheritance-laws     → 40
 */
import { describe, test, expect } from "bun:test";
import * as G from "../src/graph.ts";
import * as M from "../src/parse.ts";
import { markdownProfile } from "../src/tokens.ts";

const DOC = "doc.md";

/** renown-spec-1.0 §6.7 worked example. */
const WORKED =
  "{<They have won ^punchline\n" +
  "  {<I have retreated from fishing {<forever ^deadpan(confidence[0.7])>}>}.\n" +
  "  I shall retire {<to a writing life ^deadpan,posh>} now.>}\n";

function parseOk(source: string) {
  const out = M.parseDocument(source, { documentId: DOC as never, profile: markdownProfile }) as {
    ok: boolean;
    graph?: never;
    documentRootId?: string;
    diagnostics?: readonly { code: string }[];
  };
  if (!out.ok) throw new Error(`expected ok parse: ${JSON.stringify(out.diagnostics)}`);
  return out as unknown as { graph: never; documentRootId: string };
}

type Rec = {
  id: string;
  sequence: readonly [string | null, string, readonly string[]];
  span: { startByte: number; endByte: number } | null;
  virtualKind: string | null;
};

function graphOf(source: string) {
  return parseOk(source).graph as unknown as {
    corpusRootId: string;
    sequences: ReadonlyMap<string, Rec>;
    ragIds: ReadonlySet<string>;
  };
}

/** Text sequences in document order. */
function textSequences(g: ReturnType<typeof graphOf>) {
  return [...g.sequences.values()]
    .filter((r) => r.span !== null && !g.ragIds.has(r.id))
    .sort((a, b) => a.span!.startByte - b.span!.startByte);
}

const writtenNames = (g: never, id: never) =>
  (G.writtenTags(g, id) as readonly { name: string }[]).map((p) => p.name);
const fullNames = (g: never, id: never) =>
  (G.fullTags(g, id) as readonly { name: string }[]).map((p) => p.name);

describe("writtenTags — level-0 written multisets (§1.4)", () => {
  test("worked example S1 writes exactly punchline", () => {
    const g = graphOf(WORKED);
    const [s1] = textSequences(g);
    expect(writtenNames(g as never, s1!.id as never)).toEqual(["punchline"]);
  });

  test("worked example S2 writes nothing", () => {
    const g = graphOf(WORKED);
    const s2 = textSequences(g)[1]!;
    expect(G.writtenTags(g as never, s2.id as never)).toEqual([]);
  });

  test("worked example S3 and S4 written multisets", () => {
    const g = graphOf(WORKED);
    const [, , s3, s4] = textSequences(g);
    expect(writtenNames(g as never, s3!.id as never)).toEqual(["deadpan"]);
    expect(writtenNames(g as never, s4!.id as never)).toEqual(["deadpan", "posh"]);
  });

  test("duplicate identical writings are preserved (I12)", () => {
    const g = graphOf("{<a ^wry ^wry>}");
    const seq = textSequences(g)[0]!;
    expect(writtenNames(g as never, seq.id as never)).toEqual(["wry", "wry"]);
  });

  test("written order is document order by occurrence startByte", () => {
    const g = graphOf("{<^b hello ^a>}");
    const seq = textSequences(g)[0]!;
    expect(writtenNames(g as never, seq.id as never)).toEqual(["b", "a"]);
  });

  test("WrittenPair carries the parsed modifier and its occurrence id", () => {
    const g = graphOf("{<x ^wink[0.50]>}");
    const seq = textSequences(g)[0]!;
    const pairs = G.writtenTags(g as never, seq.id as never) as readonly {
      name: string; modifier: { kind: string; value: string } | null; occurrence: string;
    }[];
    expect(pairs.length).toBe(1);
    expect(pairs[0]!.name).toBe("wink");
    expect(pairs[0]!.modifier).toEqual({ kind: "scalar", value: "0.5" } as never);
    expect(g.ragIds.has(pairs[0]!.occurrence)).toBe(true);
  });
});

describe("fullTags — inherited multiset sum over ⪯ (§4.2, §4.3)", () => {
  test("worked example S1 full multiset is {punchline, deadpan, deadpan, posh}", () => {
    const g = graphOf(WORKED);
    const s1 = textSequences(g)[0]!;
    const names = fullNames(g as never, s1.id as never);
    expect(names.length).toBe(4);
    expect(names.filter((n) => n === "deadpan").length).toBe(2);
    expect(names).toContain("punchline");
    expect(names).toContain("posh");
  });

  test("worked example S2 inherits only deadpan from S3", () => {
    const g = graphOf(WORKED);
    const s2 = textSequences(g)[1]!;
    expect(fullNames(g as never, s2.id as never)).toEqual(["deadpan"]);
  });

  test("leaves equal their written multisets", () => {
    const g = graphOf(WORKED);
    const [, , s3, s4] = textSequences(g);
    expect(fullNames(g as never, s3!.id as never)).toEqual(["deadpan"]);
    expect(fullNames(g as never, s4!.id as never)).toEqual(["deadpan", "posh"]);
  });

  test("InheritedPair.source names the sequence the pair was written on", () => {
    const g = graphOf(WORKED);
    const [s1, , s3, s4] = textSequences(g);
    const pairs = G.fullTags(g as never, s1!.id as never) as readonly { name: string; source: string }[];
    const deadpanSources = pairs.filter((p) => p.name === "deadpan").map((p) => p.source).sort();
    expect(deadpanSources).toEqual([s3!.id, s4!.id].sort());
  });

  test("full results are ordered by contributing occurrence startByte", () => {
    const g = graphOf(WORKED);
    const s1 = textSequences(g)[0]!;
    expect(fullNames(g as never, s1.id as never)).toEqual(["punchline", "deadpan", "deadpan", "posh"]);
  });

  test("pair-only inheritance: parent wink2 and child wink5 coexist (§4.3)", () => {
    const g = graphOf("{<p ^wink2 {<c ^wink5>}>}");
    const outer = textSequences(g)[0]!;
    const pairs = G.fullTags(g as never, outer.id as never) as readonly {
      name: string; modifier: { value: string } | null;
    }[];
    expect(pairs.length).toBe(2);
    expect(pairs.map((p) => p.modifier!.value).sort()).toEqual(["2", "5"]);
  });

  test("meta-tags never enter any text multiset (I8)", () => {
    const g = graphOf(WORKED);
    for (const seq of textSequences(g)) {
      expect(fullNames(g as never, seq.id as never)).not.toContain("confidence");
      expect(writtenNames(g as never, seq.id as never)).not.toContain("confidence");
    }
  });
});

describe("metaTree and occurrenceLexeme — inspection (§6.3)", () => {
  test("the worked deadpan occurrence carries confidence[0.7]", () => {
    const g = graphOf(WORKED);
    const s3 = textSequences(g)[2]!;
    const pair = (G.writtenTags(g as never, s3.id as never) as readonly { occurrence: string }[])[0]!;
    const tree = G.metaTree(g as never, pair.occurrence as never) as {
      name: string; modifier: { value: string } | null; children: readonly { name: string; modifier: { value: string } | null }[];
    };
    expect(tree.name).toBe("deadpan");
    expect(tree.children.length).toBe(1);
    expect(tree.children[0]!.name).toBe("confidence");
    expect(tree.children[0]!.modifier).toEqual({ kind: "scalar", value: "0.7" } as never);
  });

  test("wink5(kind,friendly(platonic9)) has the spec §3.4 shape", () => {
    // §3.4's diagram prints the as-written lexeme "platonic9", but RagTree.name is the
    // parsed RagName (m1-interfaces §1.4): glued digits split into name + modifier
    // (CONFLICTS #1, model_year1996 = model_year[1996]) — same rule this suite already
    // pins for ^wink5 → name "wink", modifier 5.
    const g = graphOf("{<to the store ^wink5(kind,friendly(platonic9)) today>}");
    const seq = textSequences(g)[0]!;
    const occ = (G.writtenTags(g as never, seq.id as never) as readonly { occurrence: string }[])[0]!;
    const tree = G.metaTree(g as never, occ.occurrence as never) as {
      name: string;
      children: readonly {
        name: string;
        children: readonly { name: string; modifier: { kind: string; value: string } | null }[];
      }[];
    };
    expect(tree.children.map((c) => c.name)).toEqual(["kind", "friendly"]);
    expect(tree.children[1]!.children.map((c) => c.name)).toEqual(["platonic"]);
    expect(tree.children[1]!.children[0]!.modifier).toEqual({ kind: "scalar", value: "9" } as never);
  });

  test("RagTree roots carry occurrence, name, and modifier", () => {
    const g = graphOf("{<x ^wink5>}");
    const seq = textSequences(g)[0]!;
    const occ = (G.writtenTags(g as never, seq.id as never) as readonly { occurrence: string }[])[0]!;
    const tree = G.metaTree(g as never, occ.occurrence as never) as {
      occurrence: string; name: string; modifier: { kind: string } | null; children: readonly unknown[];
    };
    expect(tree.occurrence).toBe(occ.occurrence);
    expect(tree.name).toBe("wink");
    expect(tree.modifier).toEqual({ kind: "scalar", value: "5" } as never);
    expect(tree.children).toEqual([]);
  });

  test("occurrenceLexeme returns the parsed, canonicalized lexeme", () => {
    const g = graphOf("{<x ^wink[0.50]>}");
    const occ = [...g.ragIds][0]!;
    expect(G.occurrenceLexeme(g as never, occ as never)).toEqual({
      name: "wink", modifier: { kind: "scalar", value: "0.5" },
    } as never);
  });

  test("metaTree of a bare occurrence has no children", () => {
    const g = graphOf("{<x ^plain>}");
    const occ = [...g.ragIds][0]!;
    const tree = G.metaTree(g as never, occ as never) as { children: readonly unknown[] };
    expect(tree.children).toEqual([]);
  });

  test("meta-trees nest to finite depth in written order (§4.4)", () => {
    const g = graphOf("{<x ^a(b(c(d)))>}");
    const seq = textSequences(g)[0]!;
    const occ = (G.writtenTags(g as never, seq.id as never) as readonly { occurrence: string }[])[0]!;
    let node = G.metaTree(g as never, occ.occurrence as never) as {
      name: string; children: readonly never[];
    };
    const chain: string[] = [node.name];
    while (node.children.length > 0) {
      node = node.children[0]! as typeof node;
      chain.push(node.name);
    }
    expect(chain).toEqual(["a", "b", "c", "d"]);
  });
});

describe("id discipline (§1.4 pins)", () => {
  test("writtenTags on a RagId throws RangeError", () => {
    const g = graphOf("{<x ^wink5>}");
    const rag = [...g.ragIds][0]!;
    expect(() => G.writtenTags(g as never, rag as never)).toThrow(RangeError);
  });

  test("fullTags on a RagId throws RangeError", () => {
    const g = graphOf("{<x ^wink5>}");
    const rag = [...g.ragIds][0]!;
    expect(() => G.fullTags(g as never, rag as never)).toThrow(RangeError);
  });

  test("unknown ids throw RangeError from both accessors", () => {
    const g = graphOf("{<x ^wink5>}");
    expect(() => G.writtenTags(g as never, "doc.md#b999-1000" as never)).toThrow(RangeError);
    expect(() => G.fullTags(g as never, "doc.md#b999-1000" as never)).toThrow(RangeError);
  });

  test("the corpus root returns [] from both (I13)", () => {
    const g = graphOf("{<x ^wink5>}");
    expect(G.writtenTags(g as never, g.corpusRootId as never)).toEqual([]);
    expect(G.fullTags(g as never, g.corpusRootId as never)).toEqual([]);
  });

  test("the document root returns [] from both (I13)", () => {
    const out = parseOk("{<x ^wink5>}");
    const g = out.graph as unknown as ReturnType<typeof graphOf>;
    expect(G.writtenTags(g as never, out.documentRootId as never)).toEqual([]);
    expect(G.fullTags(g as never, out.documentRootId as never)).toEqual([]);
  });

  test("virtual roots never appear as inherited sources", () => {
    const out = parseOk(WORKED);
    const g = out.graph as unknown as ReturnType<typeof graphOf>;
    for (const seq of textSequences(g)) {
      const pairs = G.fullTags(g as never, seq.id as never) as readonly { source: string }[];
      for (const p of pairs) {
        expect(p.source).not.toBe(g.corpusRootId);
        expect(p.source).not.toBe(out.documentRootId);
      }
    }
  });
});

describe("validateGraph — GI1–GI10 (renown-types-1.0 §7)", () => {
  /** Minimal hand-built graph helper for violation tests. */
  function mkGraph(records: Rec[], ragIds: string[] = []) {
    return {
      corpusRootId: "#corpus",
      sequences: new Map(records.map((r) => [r.id, r])),
      ragIds: new Set(ragIds),
    };
  }
  const corpus: Rec = { id: "#corpus", sequence: [null, "", []], span: null, virtualKind: "corpus" };
  const doc: Rec = { id: "d#doc", sequence: ["#corpus", "", []], span: null, virtualKind: "document" };

  test("every ok parse validates to [] (§1.3 conjunction)", () => {
    for (const src of [WORKED, "{<x ^a(b,c(d))>}", "plain\n", "{<>}"]) {
      const g = graphOf(src);
      expect(G.validateGraph(g as never)).toEqual([]);
    }
  });

  test("GI1: a second null-parent node is flagged", () => {
    const stray: Rec = { id: "d#b0-4", sequence: [null, "x", []], span: { startByte: 0, endByte: 4 }, virtualKind: null };
    const violations = G.validateGraph(mkGraph([corpus, doc, stray]) as never) as readonly { invariant: string; nodes: readonly string[] }[];
    expect(violations.map((v) => v.invariant)).toContain("GI1");
  });

  test("GI2: dangling rag references are flagged", () => {
    const seq: Rec = { id: "d#b0-9", sequence: ["d#doc", "x", ["d#b2-7"]], span: { startByte: 0, endByte: 9 }, virtualKind: null };
    const violations = G.validateGraph(mkGraph([corpus, doc, seq]) as never) as readonly { invariant: string }[];
    expect(violations.map((v) => v.invariant)).toContain("GI2");
  });

  test("GI3: parent cycles are flagged", () => {
    const a: Rec = { id: "d#b0-9", sequence: ["d#b2-7", "x", []], span: { startByte: 0, endByte: 9 }, virtualKind: null };
    const b: Rec = { id: "d#b2-7", sequence: ["d#b0-9", "y", []], span: { startByte: 2, endByte: 7 }, virtualKind: null };
    const violations = G.validateGraph(mkGraph([corpus, doc, a, b]) as never) as readonly { invariant: string }[];
    expect(violations.map((v) => v.invariant)).toContain("GI3");
  });

  test("GI4: a ragId whose tuple fails the rag validator is flagged", () => {
    const seq: Rec = { id: "d#b0-9", sequence: ["d#doc", "x", ["d#b2-7"]], span: { startByte: 0, endByte: 9 }, virtualKind: null };
    const badRag: Rec = { id: "d#b2-7", sequence: [null, "wink5", []], span: { startByte: 2, endByte: 7 }, virtualKind: null };
    const violations = G.validateGraph(mkGraph([corpus, doc, seq, badRag], ["d#b2-7"]) as never) as readonly { invariant: string }[];
    expect(violations.map((v) => v.invariant)).toContain("GI4");
  });

  test("GI5: rag back-pointer mismatches are flagged", () => {
    const seq: Rec = { id: "d#b0-9", sequence: ["d#doc", "x", ["d#b2-7"]], span: { startByte: 0, endByte: 9 }, virtualKind: null };
    const other: Rec = { id: "d#b10-19", sequence: ["d#doc", "y", []], span: { startByte: 10, endByte: 19 }, virtualKind: null };
    const rag: Rec = { id: "d#b2-7", sequence: ["d#b10-19", "wink5", []], span: { startByte: 2, endByte: 7 }, virtualKind: null };
    const violations = G.validateGraph(mkGraph([corpus, doc, seq, other, rag], ["d#b2-7"]) as never) as readonly { invariant: string }[];
    expect(violations.map((v) => v.invariant)).toContain("GI5");
  });

  test("GI7: a child span escaping its parent span is flagged", () => {
    const parent: Rec = { id: "d#b0-5", sequence: ["d#doc", "p", []], span: { startByte: 0, endByte: 5 }, virtualKind: null };
    const child: Rec = { id: "d#b10-20", sequence: ["d#b0-5", "c", []], span: { startByte: 10, endByte: 20 }, virtualKind: null };
    const violations = G.validateGraph(mkGraph([corpus, doc, parent, child]) as never) as readonly { invariant: string }[];
    expect(violations.map((v) => v.invariant)).toContain("GI7");
  });

  test("violations carry invariant, message, and offending nodes", () => {
    const stray: Rec = { id: "d#b0-4", sequence: [null, "x", []], span: { startByte: 0, endByte: 4 }, virtualKind: null };
    const violations = G.validateGraph(mkGraph([corpus, doc, stray]) as never) as readonly {
      invariant: string; message: string; nodes: readonly string[];
    }[];
    expect(violations.length).toBeGreaterThanOrEqual(1);
    for (const v of violations) {
      expect(typeof v.message).toBe("string");
      expect(Array.isArray(v.nodes)).toBe(true);
      expect(v.nodes.length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("inheritance laws on parsed graphs (§10 G2/G3)", () => {
  /** Multiset of name+modifier-kind keys for law checks. */
  function bag(pairs: readonly { name: string; modifier: { kind: string; value?: string } | null }[]) {
    return pairs
      .map((p) => `${p.name}|${p.modifier ? JSON.stringify(p.modifier) : "null"}`)
      .sort();
  }

  test("fold exactness: full(v) = w(v) ⊎ ⨄ full(child) (G2)", () => {
    const g = graphOf(WORKED);
    const seqs = textSequences(g);
    for (const v of seqs) {
      const children = seqs.filter((c) => c.sequence[0] === v.id);
      const recomputed = [
        ...(G.writtenTags(g as never, v.id as never) as readonly never[]),
        ...children.flatMap((c) => G.fullTags(g as never, c.id as never) as readonly never[]),
      ];
      expect(bag(G.fullTags(g as never, v.id as never) as never)).toEqual(bag(recomputed as never));
    }
  });

  test("Möbius recovery: w(v) = full(v) ∖ ⨄ full(children) (G3)", () => {
    const g = graphOf(WORKED);
    const seqs = textSequences(g);
    for (const v of seqs) {
      const children = seqs.filter((c) => c.sequence[0] === v.id);
      const full = bag(G.fullTags(g as never, v.id as never) as never);
      for (const key of children.flatMap((c) => bag(G.fullTags(g as never, c.id as never) as never))) {
        const i = full.indexOf(key);
        expect(i).toBeGreaterThanOrEqual(0);
        full.splice(i, 1);
      }
      expect(full).toEqual(bag(G.writtenTags(g as never, v.id as never) as never));
    }
  });

  test("the empty sequence has empty multisets", () => {
    const g = graphOf("{<>}");
    const seq = textSequences(g)[0]!;
    expect(G.writtenTags(g as never, seq.id as never)).toEqual([]);
    expect(G.fullTags(g as never, seq.id as never)).toEqual([]);
  });

  test("repeated identical rags keep distinct occurrences through inheritance (I12)", () => {
    const g = graphOf("{<a ^t ^t {<b ^t>}>}");
    const outer = textSequences(g)[0]!;
    const pairs = G.fullTags(g as never, outer.id as never) as readonly { name: string; occurrence: string }[];
    expect(pairs.filter((p) => p.name === "t").length).toBe(3);
    expect(new Set(pairs.map((p) => p.occurrence)).size).toBe(3);
  });

  test("three-level nesting parents to the nearest container (GI7)", () => {
    const g = graphOf("{<a {<b {<c ^t>}>}>}");
    const [s1, s2, s3] = textSequences(g);
    expect(s3!.sequence[0]).toBe(s2!.id);
    expect(s2!.sequence[0]).toBe(s1!.id);
    expect(fullNames(g as never, s1!.id as never)).toEqual(["t"]);
  });

  test("disjoint siblings do not leak inheritance laterally", () => {
    const g = graphOf("{<a ^x>} {<b ^y>}");
    const [sa, sb] = textSequences(g);
    expect(fullNames(g as never, sa!.id as never)).toEqual(["x"]);
    expect(fullNames(g as never, sb!.id as never)).toEqual(["y"]);
  });

  test("virtual roots stay empty even over tagged content (I13)", () => {
    const out = parseOk(WORKED);
    const g = out.graph as unknown as ReturnType<typeof graphOf>;
    expect(G.fullTags(g as never, out.documentRootId as never)).toEqual([]);
    expect(G.fullTags(g as never, g.corpusRootId as never)).toEqual([]);
  });
});
