/**
 * Red-phase suite for conformance/renown/propositions.ts
 * Contract: specs/contracts/m1-interfaces.md §5.3 (this task adds the
 * RENOWN_CONTRASTIVE / RENOWN_INDENTED_DIGRAPH / RENOWN_SEQ_OVER_INDENTED
 * exports to conformance/fixtures.ts; Prop 6 ships only as its degenerate
 * empty-environment instance at M1); architecture.rn Discrepancy 3;
 * specs/normative/renown-spec-1.0.md §10.2 (G1/G2/G3/G6/G7/G8), §13.2
 * (contrastive set), §4.1 diagnostics (RN001 vs RN008 adjudication D1/D2).
 * Source lineage: renown-mathematical-review.rn Props 1–7 (provenance only;
 * behavior is anchored to renown-spec-1.0 §10).
 *
 * Module surface under test (implemented by this task):
 *   arbDocSpec: fc.Arbitrary<{ source: string; erased: string }> — generated
 *     valid renown documents; `erased` is the same document with every
 *     meta-tree textually removed (bare roots kept).
 *   arbModifierLexeme: fc.Arbitrary<string> — valid `name+modifier` lexemes.
 *   checkProp1(source) / checkProp2(source) / checkProp3(source) /
 *   checkProp5(spec) / checkProp6Degenerate(source) / checkProp7(name):
 *     null when the proposition holds, else a human-readable counterexample.
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 wiring-and-generators       → 5
 *   2 prop1-prop2-scope-fold      → 11
 *   3 prop3-prop5-prop6           → 17
 *   4 prop4-exact-and-contrastive → 24
 *   5 prop7-and-divergence        → 31
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import * as P from "./propositions.ts";
import * as FIX from "../fixtures.ts";
import * as PARSE from "../../packages/renown-core/src/parse.ts";
import * as GRAPH from "../../packages/renown-core/src/graph.ts";
import * as CANON from "../../packages/renown-core/src/canonical.ts";
import * as T from "../../packages/renown-core/src/types.ts";
import { markdownProfile } from "../../packages/renown-core/src/tokens.ts";

const FC = { numRuns: 50, seed: 20260727 };
const DOC = "prop.md";

type Outcome =
  | { ok: true; graph: never; documentRootId: string }
  | { ok: false; diagnostics: readonly { code: string; severity: string; span: { startLine: number } | null }[] };

const parse = (source: string) =>
  PARSE.parseDocument(source, { documentId: DOC as never, profile: markdownProfile }) as unknown as Outcome;

function parseOk(source: string) {
  const out = parse(source);
  if (!out.ok) throw new Error(`expected ok parse: ${JSON.stringify(out.diagnostics)}`);
  return out;
}

type Rec = {
  id: string;
  sequence: readonly [string | null, string, readonly string[]];
  span: { startByte: number; endByte: number } | null;
};

function textSequences(g: { sequences: ReadonlyMap<string, Rec>; ragIds: ReadonlySet<string> }) {
  return [...g.sequences.values()]
    .filter((r) => r.span !== null && !g.ragIds.has(r.id))
    .sort((a, b) => a.span!.startByte - b.span!.startByte);
}

const fullNames = (g: never, id: never) =>
  (GRAPH.fullTags(g, id) as readonly { name: string }[]).map((p) => p.name);

const arbDocSpec = () => (P as { arbDocSpec: fc.Arbitrary<{ source: string; erased: string }> }).arbDocSpec;
const arbModifierLexeme = () => (P as { arbModifierLexeme: fc.Arbitrary<string> }).arbModifierLexeme;
type Check = (input: never) => string | null;
const check = (name: string) => (P as Record<string, unknown>)[name] as Check;

const contrastive = () =>
  JSON.parse(readFileSync(fileURLToPath((FIX as Record<string, unknown>).RENOWN_CONTRASTIVE as URL), "utf8")) as {
    schemaVersion: string;
    pairs: readonly {
      name: string;
      input: { left: string; right: string };
      expected: Record<string, unknown> & { kind: string };
    }[];
  };

describe("fixtures.ts wiring and generators (§5.3)", () => {
  test("RENOWN_CONTRASTIVE resolves and matches its schema", () => {
    const url = (FIX as Record<string, unknown>).RENOWN_CONTRASTIVE as URL;
    expect(url).toBeInstanceOf(URL);
    const data = contrastive();
    expect(data.schemaVersion).toBe("soverain/renown-contrastive@1");
    expect(data.pairs.length).toBe(9);
  });

  test("the two divergence fixture exports resolve to files", () => {
    for (const name of ["RENOWN_INDENTED_DIGRAPH", "RENOWN_SEQ_OVER_INDENTED"]) {
      const url = (FIX as Record<string, unknown>)[name] as URL;
      expect(url).toBeInstanceOf(URL);
      expect(existsSync(fileURLToPath(url))).toBe(true);
    }
  });

  test("arbDocSpec samples deterministic document specs", () => {
    const samples = fc.sample(arbDocSpec(), { numRuns: 5, seed: FC.seed });
    expect(samples.length).toBe(5);
    for (const s of samples) {
      expect(typeof s.source).toBe("string");
      expect(typeof s.erased).toBe("string");
    }
  });

  test("every sampled source parses ok", () => {
    for (const s of fc.sample(arbDocSpec(), { numRuns: 25, seed: FC.seed })) {
      expect(parse(s.source).ok).toBe(true);
    }
  });

  test("every sampled erased twin parses ok", () => {
    for (const s of fc.sample(arbDocSpec(), { numRuns: 25, seed: FC.seed })) {
      expect(parse(s.erased).ok).toBe(true);
    }
  });
});

describe("Prop 1 (scope well-posed, G1) and Prop 2 (fold exactness, G2)", () => {
  const WORKED =
    "{<They have won ^punchline\n" +
    "  {<I have retreated from fishing {<forever ^deadpan(confidence[0.7])>}>}.\n" +
    "  I shall retire {<to a writing life ^deadpan,posh>} now.>}\n";

  test("checkProp1 holds over generated documents", () => {
    fc.assert(fc.property(arbDocSpec(), (s) => check("checkProp1")(s.source as never) === null), FC);
  });

  test("worked example: deadpan's maximal matching sequence is S1 alone", () => {
    const out = parseOk(WORKED);
    const g = out.graph as unknown as { sequences: ReadonlyMap<string, Rec>; ragIds: ReadonlySet<string> };
    const seqs = textSequences(g);
    const matching = seqs.filter((s) => fullNames(g as never, s.id as never).includes("deadpan"));
    const maximal = matching.filter((s) => !matching.some(
      (t) => t.id !== s.id && t.span!.startByte <= s.span!.startByte && s.span!.endByte <= t.span!.endByte,
    ));
    expect(maximal.length).toBe(1);
    expect(maximal[0]!.id).toBe(seqs[0]!.id);
  });

  test("matching sets are upward-closed in the containment order", () => {
    const out = parseOk(WORKED);
    const g = out.graph as unknown as { sequences: ReadonlyMap<string, Rec>; ragIds: ReadonlySet<string> };
    const seqs = textSequences(g);
    for (const s of seqs) {
      if (!fullNames(g as never, s.id as never).includes("deadpan")) continue;
      let parent = s.sequence[0];
      while (parent !== null && seqs.some((q) => q.id === parent)) {
        expect(fullNames(g as never, parent as never)).toContain("deadpan");
        parent = g.sequences.get(parent)!.sequence[0];
      }
    }
  });

  test("checkProp2 holds over generated documents", () => {
    fc.assert(fc.property(arbDocSpec(), (s) => check("checkProp2")(s.source as never) === null), FC);
  });

  test("checkProp2 confirms the worked example fold", () => {
    expect(check("checkProp2")(WORKED as never)).toBeNull();
  });

  test("both props hold on degenerate and deeply nested documents", () => {
    for (const src of ["plain prose\n", "{<>}", "{<a {<b {<c {<d {<e ^t>}>}>}>}>}"]) {
      expect(check("checkProp1")(src as never)).toBeNull();
      expect(check("checkProp2")(src as never)).toBeNull();
    }
  });
});

describe("Prop 3 (Möbius recovery, G3), Prop 5 (erasure invariance, G6), Prop 6 degenerate (G8)", () => {
  test("checkProp3 holds over generated documents", () => {
    fc.assert(fc.property(arbDocSpec(), (s) => check("checkProp3")(s.source as never) === null), FC);
  });

  test("written multisets recover from full multisets on a nested document", () => {
    expect(check("checkProp3")("{<p ^wink2 {<c ^wink5 {<g ^wink2>}>} tail>}" as never)).toBeNull();
  });

  test("checkProp5 holds over generated document pairs", () => {
    fc.assert(fc.property(arbDocSpec(), (s) => check("checkProp5")(s as never) === null), FC);
  });

  test("erasing the worked meta-tree changes no written or full answer", () => {
    const spec = {
      source: "{<a {<b ^deadpan(confidence[0.7])>} c ^posh>}",
      erased: "{<a {<b ^deadpan>} c ^posh>}",
    };
    expect(check("checkProp5")(spec as never)).toBeNull();
  });

  test("Prop 6 degenerate: acceptance is stable under the empty declaration environment", () => {
    fc.assert(fc.property(arbDocSpec(), (s) => check("checkProp6Degenerate")(s.source as never) === null), FC);
  });

  test("re-parsing yields identical graphs (empty-Γ determinism)", () => {
    const src = "{<x ^wink5(kind) y>} {<z ^posh>}";
    expect(check("checkProp6Degenerate")(src as never)).toBeNull();
    const a = parseOk(src);
    const b = parseOk(src);
    const keys = (o: typeof a) =>
      [...(o.graph as unknown as { sequences: ReadonlyMap<string, Rec> }).sequences.keys()].sort();
    expect(keys(a)).toEqual(keys(b));
  });
});

describe("Prop 4 (exact mode is a decidable equivalence, G4) + the §13.2 contrastive set", () => {
  const modOf = (lexeme: string) => {
    const parsed = T.parseRagLexeme(lexeme);
    if (!parsed) throw new Error(`unparseable: ${lexeme}`);
    return parsed.modifier;
  };
  const writtenNamesOf = (source: string): string[] => {
    const out = parseOk(source);
    const g = out.graph as unknown as { sequences: ReadonlyMap<string, Rec>; ragIds: ReadonlySet<string> };
    const outer = textSequences(g)[0]!;
    return (GRAPH.writtenTags(g as never, outer.id as never) as readonly { name: string }[]).map((p) => p.name);
  };
  const firstTree = (source: string): unknown => {
    const out = parseOk(source);
    const g = out.graph as unknown as { sequences: ReadonlyMap<string, Rec>; ragIds: ReadonlySet<string> };
    const outer = textSequences(g)[0]!;
    const occ = (GRAPH.writtenTags(g as never, outer.id as never) as readonly { occurrence: string }[])[0]!;
    const shape = (tree: { name: string; children: readonly never[] }): unknown => ({
      name: tree.name,
      children: (tree.children as readonly { name: string; children: readonly never[] }[]).map(shape),
    });
    return shape(GRAPH.metaTree(g as never, occ.occurrence as never) as never);
  };

  test("κ-equality is reflexive and symmetric over generated lexemes", () => {
    fc.assert(fc.property(arbModifierLexeme(), arbModifierLexeme(), (a, b) => {
      const ma = modOf(a); const mb = modOf(b);
      return CANON.exactEquals(ma, ma) === true &&
        CANON.exactEquals(ma, mb) === CANON.exactEquals(mb, ma);
    }), FC);
  });

  test("κ-equality coincides with canonical-key equality (decidable, hashable)", () => {
    fc.assert(fc.property(arbModifierLexeme(), arbModifierLexeme(), (a, b) => {
      const name = "probe" as never;
      const ma = modOf(a); const mb = modOf(b);
      return CANON.exactEquals(ma, mb) ===
        (CANON.exactKey(name, ma) === CANON.exactKey(name, mb));
    }), FC);
  });

  test("contrastive written-names pairs classify as pinned", () => {
    for (const pair of contrastive().pairs.filter((p) => p.expected.kind === "written-names")) {
      expect(writtenNamesOf(pair.input.left)).toEqual(pair.expected.left as string[]);
      expect(writtenNamesOf(pair.input.right)).toEqual(pair.expected.right as string[]);
    }
  });

  test("contrastive meta-tree-shape pairs classify as pinned", () => {
    for (const pair of contrastive().pairs.filter((p) => p.expected.kind === "meta-tree-shape")) {
      expect(firstTree(pair.input.left)).toEqual(pair.expected.left as never);
      expect(firstTree(pair.input.right)).toEqual(pair.expected.right as never);
    }
  });

  test("contrastive modifier-exact and valid-vs-error pairs classify as pinned", () => {
    for (const pair of contrastive().pairs.filter((p) => p.expected.kind === "modifier-exact")) {
      expect(CANON.exactEquals(modOf(pair.input.left), modOf(pair.input.right))).toBe(pair.expected.equal as boolean);
    }
    for (const pair of contrastive().pairs.filter((p) => p.expected.kind === "valid-vs-error")) {
      expect(parse(pair.input.left).ok).toBe(true);
      const out = parse(pair.input.right);
      expect(out.ok).toBe(false);
      expect((out as { diagnostics: readonly { code: string }[] }).diagnostics.map((d) => d.code))
        .toContain(pair.expected.rightCode as string);
    }
  });

  test("contrastive level0-vs-meta pair: sort separation is observable", () => {
    for (const pair of contrastive().pairs.filter((p) => p.expected.kind === "level0-vs-meta")) {
      const name = pair.expected.name as string;
      const leftOut = parseOk(pair.input.left);
      const gl = leftOut.graph as unknown as { sequences: ReadonlyMap<string, Rec>; ragIds: ReadonlySet<string> };
      expect(fullNames(gl as never, textSequences(gl)[0]!.id as never)).toContain(name);
      const rightOut = parseOk(pair.input.right);
      const gr = rightOut.graph as unknown as { sequences: ReadonlyMap<string, Rec>; ragIds: ReadonlySet<string> };
      expect(fullNames(gr as never, textSequences(gr)[0]!.id as never)).not.toContain(name);
    }
  });

  test("every contrastive pair carries a kind this suite understands", () => {
    const known = new Set(["written-names", "meta-tree-shape", "modifier-exact", "valid-vs-error", "level0-vs-meta"]);
    for (const pair of contrastive().pairs) {
      expect(known.has(pair.expected.kind)).toBe(true);
    }
  });
});

describe("Prop 7 (emission latency, G7) and the divergence fixtures (D1/D2)", () => {
  test("checkProp7 holds for representative names", () => {
    for (const name of ["deadpan", "wink", "poetic-rhythm"]) {
      expect(check("checkProp7")(name as never)).toBeNull();
    }
  });

  test("two completions of one prefix force different scope answers", () => {
    const prefix = "{<alpha ";
    const withTag = parseOk(`${prefix}^late>}`);
    const without = parseOk(`${prefix}beta>}`);
    const gw = withTag.graph as unknown as { sequences: ReadonlyMap<string, Rec>; ragIds: ReadonlySet<string> };
    const go = without.graph as unknown as { sequences: ReadonlyMap<string, Rec>; ragIds: ReadonlySet<string> };
    expect(fullNames(gw as never, textSequences(gw)[0]!.id as never)).toContain("late");
    expect(fullNames(go as never, textSequences(go)[0]!.id as never)).not.toContain("late");
  });

  test("written answers for a closed sequence are stable under document extension", () => {
    const single = parseOk("A {<x ^t>}");
    const extended = parseOk("A {<x ^t>} {<y ^u>}");
    const wn = (o: ReturnType<typeof parseOk>) => {
      const g = o.graph as unknown as { sequences: ReadonlyMap<string, Rec>; ragIds: ReadonlySet<string> };
      return (GRAPH.writtenTags(g as never, textSequences(g)[0]!.id as never) as readonly { name: string }[])
        .map((p) => p.name);
    };
    expect(wn(extended)).toEqual(wn(single));
  });

  test("RENOWN_INDENTED_DIGRAPH fails RN001 (D1: no open sequence at activation)", () => {
    const source = readFileSync(fileURLToPath((FIX as Record<string, unknown>).RENOWN_INDENTED_DIGRAPH as URL), "utf8");
    const out = parse(source);
    expect(out.ok).toBe(false);
    const diags = (out as { diagnostics: readonly { code: string; severity: string }[] }).diagnostics;
    expect(diags.map((d) => d.code)).toContain("RN001");
    expect(diags.find((d) => d.code === "RN001")!.severity).toBe("error");
  });

  test("the indented-digraph fixture does not misclassify as RN008", () => {
    const source = readFileSync(fileURLToPath((FIX as Record<string, unknown>).RENOWN_INDENTED_DIGRAPH as URL), "utf8");
    const out = parse(source) as { ok: false; diagnostics: readonly { code: string }[] };
    expect(out.diagnostics.map((d) => d.code)).not.toContain("RN008");
  });

  test("RENOWN_SEQ_OVER_INDENTED fails RN008 at line 3 (D2)", () => {
    const source = readFileSync(fileURLToPath((FIX as Record<string, unknown>).RENOWN_SEQ_OVER_INDENTED as URL), "utf8");
    const out = parse(source);
    expect(out.ok).toBe(false);
    const diags = (out as { ok: false; diagnostics: readonly { code: string; severity: string; span: { startLine: number } | null }[] }).diagnostics;
    const rn008 = diags.find((d) => d.code === "RN008")!;
    expect(rn008.severity).toBe("error");
    expect(rn008.span!.startLine).toBe(3);
  });

  test("the open-span fixture is rejected at the divergence, not at end of stream", () => {
    const source = readFileSync(fileURLToPath((FIX as Record<string, unknown>).RENOWN_SEQ_OVER_INDENTED as URL), "utf8");
    const out = parse(source) as { ok: false; diagnostics: readonly { code: string }[] };
    expect(out.diagnostics.map((d) => d.code)).not.toContain("RN001");
  });
});
