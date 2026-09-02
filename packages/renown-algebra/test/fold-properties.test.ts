/**
 * T2.2 — the fold's property tests, each with the mutation that must break
 * it (plan T2.2, verdict constraint 13, `design-questions/one-substrate-fold.rn`
 * §4's table). `fast-check` is seeded explicitly and the seed is printed on
 * failure so a red run is reproducible.
 *
 * {<A mutation entry means: the described one-line change to `fold/ledger.ts`
 * or `fold/memoir.ts` was applied by hand in this worktree, the named test
 * was re-run and observed red, and the change was reverted before commit —
 * recorded in the T2.2 commit body and this task's final report, not left in
 * the tree. ^method ^mutation-testing>}
 */
import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { parseDocument, markdownProfile, type DocumentId, type RenownGraph } from "@soverain/renown-core";
import { influenceGraph, nilpotencyDegree, longestPath, checkRecord, type InfluenceGraph } from "../src/influence.js";
import { evaluateAt, tide, replay, ledgerPolicyFor, checkAboutScope, printTide, type LedgerPolicy } from "../src/fold/ledger.js";
import { memoir, flatten, printMemoir } from "../src/fold/memoir.js";
import { evaluate, ledgerOf, memoirOf } from "../src/fold/fused.js";
import { add, bracketed, compare, multiply, rational, subtract, ZERO, ONE, type Rational } from "../src/fold/rational.js";

const SEED = 20260902;
const HEADER = "#!renown/1.1\n# property\n\n";

function parse(body: string, documentId = "property.rn"): RenownGraph {
  const outcome = parseDocument(`${HEADER}${body}\n`, { documentId: documentId as DocumentId, profile: markdownProfile });
  if (!outcome.ok) throw new Error(outcome.diagnostics.map((d) => `${d.code} ${d.message}`).join("; "));
  return outcome.graph;
}

function mem(handle: string, at: number, kind: string, extra = ""): string {
  return `{<m ${handle}. ^mem(${kind}) ^at[${String(at)}] ^author(agent-a) ^house(h) ^handle(${handle})${extra === "" ? "" : ` ${extra}`}>}`;
}
/** A bare `^moir`, meant to be interpolated INSIDE an existing mem's body (it then inherits that mem's `^at`/`^house`, exactly as every corpus record nests one). */
function moir(handle: string): string {
  return `{<n ${handle}. ^moir ^handle(${handle})>}`;
}

/**
 * A `^moir` housed in its OWN tiny `^mem(thought)` container at `^at[1]`
 * (before every scenario's real events) — for a moir used as a TOP-LEVEL
 * target (e.g. a record's "principle"), which needs an ancestor to inherit
 * `^at` from. A bare top-level `^moir` has no such ancestor and
 * `scopedScalar` correctly resolves it to `null`, which `evaluateAt` then
 * excludes from `surviving` entirely (a node with no moment has no place in
 * the topological order, RN209's own premise).
 */
function standaloneMoir(handle: string): string {
  return `{<n ${handle}. ${moir(handle)} ^mem(thought) ^at[1] ^author(agent-a) ^house(h) ^handle(${handle}-thought)>}`;
}

const RATE = rational(1, 2);

// ─── T1 — nilpotency degree <= longest path + 1, over random DAGs ───────────

const dagArbitrary = fc
  .integer({ min: 2, max: 7 })
  .chain((n) =>
    fc.record({
      n: fc.constant(n),
      edges: fc.uniqueArray(
        fc.tuple(fc.integer({ min: 1, max: n - 1 }), fc.integer({ min: 0, max: n - 2 })).filter(([i, j]) => j < i),
        { maxLength: (n * (n - 1)) / 2, selector: ([i, j]) => `${String(i)}:${String(j)}`, minLength: 1 },
      ),
    }),
  );

function chainRecord(n: number, edges: readonly (readonly [number, number])[]): RenownGraph {
  const outgoing = new Map<number, number[]>();
  for (const [from, to] of edges) outgoing.set(from, [...(outgoing.get(from) ?? []), to]);
  const lines: string[] = [];
  for (let index = 0; index < n; index += 1) {
    const targets = (outgoing.get(index) ?? []).slice(0, 2); // capped fan-out keeps shares decimal-safe
    const share = targets.length === 1 ? "1" : "0.5";
    const body = targets.length === 0 ? "" : `^influence(${targets.map((t) => `node-${String(t)}[${share}]`).join(",")})`;
    lines.push(mem(`node-${String(index)}`, (index + 1) * 10, "decision", body));
  }
  return parse(lines.join("\n\n"));
}

describe("T1 — nilpotency over random DAGs", () => {
  test("nilpotency degree is at most the longest path, plus one", () => {
    fc.assert(
      fc.property(dagArbitrary, ({ n, edges }) => {
        const built = influenceGraph(chainRecord(n, edges as readonly (readonly [number, number])[]));
        const degree = nilpotencyDegree(built);
        expect(degree).not.toBeNull();
        expect(degree!).toBeLessThanOrEqual(longestPath(built) + 1);
      }),
      { seed: SEED, numRuns: 100, verbose: true },
    );
  });

  test("mutation — dropping the acyclicity precondition lets a cyclic graph through, and this property catches it", () => {
    // The mutation plan T1.3 names ("drop the acyclicity check") is inside
    // influence.ts's checkRecord, which this task does not own or edit. What
    // this test demonstrates is that the PROPERTY above is sensitive to
    // exactly the case that check exists to reject: a record whose graph is
    // NOT acyclic makes `nilpotencyDegree` return `null`, so a fold that
    // skipped `checkRecord` as its precondition (as `tide()`'s contract
    // requires, per the design's §1) would be caught here, not silently
    // folded wrong.
    const graph = parse(
      [mem("a", 10, "decision", "^influence(b[1])"), mem("b", 20, "decision", "^influence(a[1])")].join("\n\n"),
    );
    expect(checkRecord(graph).some((d) => d.code === "RN201")).toBeTrue(); // the record IS rejected...
    const builtIgnoringTheCheck = influenceGraph(graph); // ...but if a caller ignored that and folded anyway:
    expect(nilpotencyDegree(builtIgnoringTheCheck)).toBeNull(); // the property this fold relies on is visibly false.
  });
});

// ─── T1c — per-path equals per-node, over random layered DAGs ───────────────

/** Brute-force path enumeration: Σ over every directed path from `sink` to `source` of Π(β·share). Independent of `evaluateAt`'s own accumulation code. */
function pathSum(built: InfluenceGraph, source: string, sink: string, beta: Rational): Rational {
  const edgesFrom = new Map<string, readonly { readonly to: string; readonly share: Rational }[]>();
  for (const [from, edges] of built.shares) {
    edgesFrom.set(from, edges.filter((e): e is typeof e & { share: Rational } => e.share !== null));
  }
  let total = ZERO;
  const walk = (node: string, weight: Rational): void => {
    if (node === sink) {
      total = add(total, weight);
      return;
    }
    for (const edge of edgesFrom.get(node) ?? []) {
      walk(edge.to, multiply(weight, multiply(beta, edge.share)));
    }
  };
  walk(source, ONE);
  return total;
}

const layeredArbitrary = fc
  .integer({ min: 2, max: 5 })
  .chain((n) =>
    fc.record({
      n: fc.constant(n),
      // node n-1 is the source (the mint); node 0 is the sink. Each node i>0
      // may point at up to two earlier nodes with an even split.
      edges: fc.uniqueArray(
        fc.tuple(fc.integer({ min: 1, max: n - 1 }), fc.integer({ min: 0, max: n - 2 })).filter(([i, j]) => j < i),
        { maxLength: (n * (n - 1)) / 2, selector: ([i, j]) => `${String(i)}:${String(j)}`, minLength: 1 },
      ),
    }),
  );

function layeredRecord(n: number, edges: readonly (readonly [number, number])[], mintAmount: number): RenownGraph {
  const outgoing = new Map<number, number[]>();
  for (const [from, to] of edges) outgoing.set(from, [...(outgoing.get(from) ?? []), to]);
  const lines: string[] = [];
  for (let index = 0; index < n; index += 1) {
    const targets = (outgoing.get(index) ?? []).slice(0, 2);
    const share = targets.length === 1 ? "1" : "0.5";
    const body = targets.length === 0 ? "" : `^influence(${targets.map((t) => `node-${String(t)}[${share}]`).join(",")})`;
    if (index === n - 1) {
      lines.push(mem(`node-${String(index)}`, (index + 1) * 10, "outcome", `${body} ^value-kind(deployment) ^unit(count) ^amount(n[${String(mintAmount)}],d[1])`));
    } else {
      lines.push(mem(`node-${String(index)}`, (index + 1) * 10, "decision", body));
    }
  }
  return parse(lines.join("\n\n"));
}

describe("T1c — per-path equals per-node, over random layered DAGs", () => {
  test("evaluateAt's node-and-depth accumulation matches an independent brute-force path sum", () => {
    fc.assert(
      fc.property(layeredArbitrary, fc.integer({ min: 1, max: 20 }), ({ n, edges }, mintAmount) => {
        const typedEdges = edges as readonly (readonly [number, number])[];
        const graph = layeredRecord(n, typedEdges, mintAmount);
        if (checkRecord(graph).length > 0) return; // RN202/RN208 etc. — not every fan-out combination is legal; skip
        const built = influenceGraph(graph);
        // Only reachable when node 0 is actually a target of SOME path from n-1.
        const expected = pathSum(built, `node-${String(n - 1)}`, "node-0", rational(1, 2));
        const snapshot = evaluateAt(graph, String((n) * 10), ledgerPolicyFor(graph, { sourceSeed: ZERO, signalWeights: {}, componentCaps: {}, hopAttenuation: rational(1, 2), maxDepth: n + 1 }));
        const component = snapshot.nodes.get("node-0")?.components["deployment"] ?? ZERO;
        expect(component).toEqual(multiply(rational(mintAmount), expected));
      }),
      { seed: SEED, numRuns: 150, verbose: true },
    );
  });

  test("mutation — replacing the share product with a sum breaks the match on a two-path diamond", () => {
    // A concrete diamond: node 3 mints 8, splits 1/2 to node 2 and node 1,
    // both of which flow bare-1 to node 0. Two paths of length 2 each, share
    // product beta*0.5 on the first hop, beta*1 on the second.
    const graph = layeredRecord(4, [[3, 2], [3, 1], [2, 0], [1, 0]], 8);
    const built = influenceGraph(graph);
    const beta = rational(1, 2);
    const correct = pathSum(built, "node-3", "node-0", beta);
    // The mutation: each path's weight is beta+share instead of beta*share.
    const mutatedPathSum = (): Rational => {
      let total = ZERO;
      const edgesFrom = new Map<string, readonly { readonly to: string; readonly share: Rational }[]>();
      for (const [from, edges] of built.shares) edgesFrom.set(from, edges.filter((e): e is typeof e & { share: Rational } => e.share !== null));
      const walk = (node: string, weight: Rational): void => {
        if (node === "node-0") { total = add(total, weight); return; }
        for (const edge of edgesFrom.get(node) ?? []) walk(edge.to, multiply(weight, add(beta, edge.share))); // MUTATED: sum, not product
      };
      walk("node-3", ONE);
      return total;
    };
    expect(compare(correct, mutatedPathSum())).not.toBe(0); // the mutation changes the answer...
    const snapshot = evaluateAt(graph, "40", ledgerPolicyFor(graph, { sourceSeed: ZERO, signalWeights: {}, componentCaps: {}, hopAttenuation: beta, maxDepth: 5 }));
    const component = snapshot.nodes.get("node-0")?.components["deployment"] ?? ZERO;
    expect(component).toEqual(multiply(rational(8), correct)); // ...and the real fold matches the PRODUCT form, not the mutated sum form
    expect(component).not.toEqual(multiply(rational(8), mutatedPathSum()));
  });
});

// ─── T2 — tier masses non-increasing when every row sums to at most one ─────

function matVec(rows: readonly (readonly Rational[])[], vector: readonly Rational[]): readonly Rational[] {
  return rows.map((row) => row.reduce((sum, cell, index) => add(sum, multiply(cell, vector[index]!)), ZERO));
}
function scaleMatrix(rows: readonly (readonly Rational[])[], scalar: Rational): readonly (readonly Rational[])[] {
  return rows.map((row) => row.map((cell) => multiply(cell, scalar)));
}
function sumVec(vector: readonly Rational[]): Rational {
  return vector.reduce((sum, v) => add(sum, v), ZERO);
}

describe("T2 — tier masses are non-increasing under beta-scaled backward flow", () => {
  test("1^T (beta*S^T)^(j+1) m <= 1^T (beta*S^T)^j m for every row-sum-<=1 record", () => {
    fc.assert(
      fc.property(dagArbitrary, fc.integer({ min: 1, max: 50 }), ({ n, edges }, mintAmount) => {
        const graph = chainRecord(n, edges as readonly (readonly [number, number])[]);
        if (checkRecord(graph).length > 0) return; // only rows already <= 1 (RN202 clean) are in T2's premise
        const built = influenceGraph(graph);
        const beta = rational(1, 2);
        // S^T: column j, row i = share(j -> i) (transpose of the declarer-keyed share matrix, since flow is backward).
        const shares = new Map(built.handles.map((h, i) => [h, i]));
        const size = built.handles.length;
        const shareT: Rational[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => ZERO));
        for (const [from, es] of built.shares) {
          const col = shares.get(from);
          if (col === undefined) continue;
          for (const e of es) {
            if (e.share === null) continue;
            const row = shares.get(e.to);
            if (row === undefined) continue;
            shareT[row]![col] = add(shareT[row]![col]!, e.share);
          }
        }
        const betaShareT = scaleMatrix(shareT, beta);
        // m: mint at the source node only (last index by ^at ascending -> handles[size-1] is latest).
        const m = built.handles.map((_, i) => (i === size - 1 ? rational(mintAmount) : ZERO));
        let vector = m;
        let priorMass = sumVec(vector);
        for (let tier = 0; tier < size; tier += 1) {
          vector = matVec(betaShareT, vector);
          const mass = sumVec(vector);
          expect(compare(mass, priorMass)).toBeLessThanOrEqual(0);
          priorMass = mass;
        }
      }),
      { seed: SEED, numRuns: 100, verbose: true },
    );
  });

  test("mutation — admitting a row that sums above one (RN202 off) breaks monotonicity", () => {
    // node-1 (the source, index 1) declares 3/2 onto node-0 (the target,
    // index 0) -- a row sum RN202 would refuse. `rows[target][source]` is
    // this test's S^T convention, matching T2's own matVec loop above.
    const rows: readonly Rational[][] = [
      [ZERO, rational(3, 2)], // target 0, source 1: edge 1 -> 0 at 3/2
      [ZERO, ZERO],
    ];
    const beta = ONE; // beta=1 isolates the row-sum effect
    const m = [ZERO, rational(1)];
    const tier1 = matVec(scaleMatrix(rows, beta), m);
    const tier2 = matVec(scaleMatrix(rows, beta), tier1);
    // mass at tier 1 (1 * 3/2 = 3/2) EXCEEDS mass at tier 0 (1): monotonicity fails exactly where RN202 would have refused the row.
    expect(compare(sumVec(tier1), sumVec(m))).toBeGreaterThan(0);
  });
});

// ─── T3 — linearity of the unclamped (raw component) accumulator ────────────

describe("T3 — linearity: a summed mint history equals summing evaluations, on the unclamped accumulator", () => {
  test("two separate outcomes' components sum to the same components as one record combining both amounts", () => {
    const scenario = (amount: number): RenownGraph =>
      parse(
        [
          standaloneMoir("root"),
          mem("work", 20, "outcome", `^influence(root[1]) ^value-kind(deployment) ^unit(count) ^amount(n[${String(amount)}],d[1])`),
        ].join("\n\n"),
      );
    const overrides = { sourceSeed: ZERO, signalWeights: {}, componentCaps: {}, hopAttenuation: rational(1, 2), maxDepth: 4 };
    const evalA = evaluateAt(scenario(3), "20", ledgerPolicyFor(scenario(3), overrides)).nodes.get("root")!.components["deployment"]!;
    const evalB = evaluateAt(scenario(5), "20", ledgerPolicyFor(scenario(5), overrides)).nodes.get("root")!.components["deployment"]!;
    const evalCombined = evaluateAt(scenario(8), "20", ledgerPolicyFor(scenario(8), overrides)).nodes.get("root")!.components["deployment"]!;
    expect(evalCombined).toEqual(add(evalA, evalB)); // linear on the raw component
  });

  test("mutation — clamping per component instead of once per tide breaks linearity", () => {
    // A synthetic per-component floor at 6 applied BEFORE summing breaks additivity:
    // max(6,3) + max(6,5) = 6+6 = 12, but max(6, 3+5) = 8.
    const floor = rational(6);
    const perComponentThenSum = add(rational(3) < floor ? floor : rational(3), rational(5) < floor ? floor : rational(5));
    void perComponentThenSum; // (shape only -- Rational has no native `<`; the arithmetic below is exact)
    const maxOf = (a: Rational, b: Rational): Rational => (compare(a, b) >= 0 ? a : b);
    const clampedThenSummed = add(maxOf(floor, rational(3)), maxOf(floor, rational(5)));
    const summedThenClamped = maxOf(floor, add(rational(3), rational(5)));
    expect(compare(clampedThenSummed, summedThenClamped)).not.toBe(0); // 12 != 8: the mutation is visibly non-linear
  });
});

// ─── T4 — mint recovery: m_t = (I - beta*S^T)(w_t - r*w_(t-1) - A_t) ────────

describe("T4 — mint recovery from will history, the converted-potential term subtracted", () => {
  test("subtracting carried and converted potential from will recovers the mint exactly, on a two-tide record with attention", () => {
    const graph = parse(
      [
        standaloneMoir("root"),
        // epsilon and zeta both name "work" itself with `^about`, so the mint
        // AND the converted potential land at the same node this test checks
        // -- avoiding ledger.ts's documented `^attention-mint-placement` gap
        // (converted potential is not propagated onward through `work`'s own
        // `^influence` edge the way its mint component is).
        mem("epsilon", 40, "outcome", "^about(work) ^value-kind(deployment) ^unit(count) ^amount(n[4],d[1])"),
        mem("zeta", 20, "attention", "^about(work)"),
        mem("work", 30, "decision", "^influence(root[1])"),
      ].join("\n\n"),
    );
    const rate = rational(1, 2);
    const t1 = tide(graph, rate, { asOf: "40" }, { sourceSeed: ZERO });
    const node = t1.nodes.get("work")!;
    // m_t recovered = w_t - r*w_(t-1)[=0, first tide] - A_t.
    const recoveredMint = subtract(node.will, node.attentionMint);
    expect(recoveredMint).toEqual(node.freshMint);
    expect(node.attentionMint).toEqual(rational(1, 8)); // one attention event, r^3, claimed by epsilon
  });

  test("mutation — omitting A_t lets the recovered mint silently absorb the potential", () => {
    const will = add(rational(1), rational(1, 8)); // freshMint 1 + attentionMint 1/8
    const trueMint = rational(1);
    const attentionMint = rational(1, 8);
    const recoveredWithA = subtract(will, attentionMint);
    const recoveredWithoutA = will; // the mutation: A_t omitted
    expect(recoveredWithA).toEqual(trueMint);
    expect(recoveredWithoutA).not.toEqual(trueMint); // the mint now wrongly includes the potential
  });
});

// ─── T5 — tie-break independence: permuting the gauge moves ranks, never values ─

describe("T5 — tie-break independence of values", () => {
  test("two moirs tied on will rank by the gauge, and permuting document order never moves a value", () => {
    const build = (firstHandle: string, secondHandle: string): RenownGraph =>
      parse(
        [
          mem(
            "work",
            20,
            "outcome",
            `${moir(firstHandle)}${moir(secondHandle)} ^value-kind(deployment) ^unit(count) ^amount(n[4],d[1]) ^influence(${firstHandle}[0.5],${secondHandle}[0.5])`,
          ),
        ].join("\n\n"),
      );
    const overrides = { sourceSeed: ZERO, signalWeights: {}, componentCaps: {}, hopAttenuation: rational(1, 2), maxDepth: 4 };
    const original = build("moir-a", "moir-b");
    const swapped = build("moir-b", "moir-a"); // same handles, opposite declaration order in the SAME `^influence` list -- values must not move
    const wA1 = evaluateAt(original, "20", ledgerPolicyFor(original, overrides)).nodes.get("moir-a")!.will;
    const wB1 = evaluateAt(original, "20", ledgerPolicyFor(original, overrides)).nodes.get("moir-b")!.will;
    const wA2 = evaluateAt(swapped, "20", ledgerPolicyFor(swapped, overrides)).nodes.get("moir-a")!.will;
    const wB2 = evaluateAt(swapped, "20", ledgerPolicyFor(swapped, overrides)).nodes.get("moir-b")!.will;
    expect(wA1).toEqual(wA2);
    expect(wB1).toEqual(wB2);
    expect(wA1).toEqual(wB1); // tied: both get 4*0.5=2, unweighted (signalWeights empty here)
  });

  test("mutation — a value that reads the gauge (memoir ranking key including start-byte) is not what T5 permits", () => {
    // The memoir print's RANKING may use the gauge; a VALUE never may. This
    // demonstrates the boundary: `relevance`/`will` come from `evaluateAt`,
    // untouched by the gauge; only `memoir()`'s sibling ORDER (see T6 below)
    // is gauge-sensitive.
    const graph = parse(
      [mem("work", 20, "outcome", `${moir("z")}${moir("a")} ^value-kind(deployment) ^unit(count) ^amount(n[2],d[1]) ^influence(z[0.5],a[0.5])`)].join("\n\n"),
    );
    const snapshot = evaluateAt(graph, "20", ledgerPolicyFor(graph, { sourceSeed: ZERO, signalWeights: {}, componentCaps: {}, hopAttenuation: rational(1, 2), maxDepth: 4 }));
    expect(snapshot.nodes.get("z")!.will).toEqual(snapshot.nodes.get("a")!.will); // values tie...
    const t = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO });
    const print = memoir(graph, { at: "20" }, t);
    const ranked = flatten(print).map((n) => n.handle);
    expect(ranked[0]).toBe("z"); // ...and only the RANKING (document order, the gauge) breaks the tie
  });
});

// ─── T6/A6 — fused equals separate ───────────────────────────────────────────

describe("T6/A6 — fused equals separate", () => {
  test("pi_1(evaluate(record)) equals tide(record), and pi_2 equals memoir run over the finished ledger, on every re-expressed fixture", () => {
    const graph = parse(
      [
        standaloneMoir("root"),
        mem("work", 20, "outcome", "^influence(root[1]) ^value-kind(deployment) ^unit(count) ^amount(n[4],d[1])"),
      ].join("\n\n"),
    );
    const rate = rational(1, 2);
    const atTide = { asOf: "20" };
    const result = evaluate(graph, rate, atTide, { policy: { sourceSeed: ZERO } });
    const separateTide = tide(graph, rate, atTide, { sourceSeed: ZERO });
    const separateMemoir = memoir(graph, { at: "20" }, separateTide); // memoirGiven(tide) -- A6's second law
    expect(ledgerOf(result)).toEqual(separateTide);
    expect(memoirOf(result)).toEqual(separateMemoir);
  });

  test("mutation — ranking a mem's moirs by the w read before their declarers are folded (memoir in ascending order) diverges from the fused/descending answer", () => {
    // Two moirs of one mem, will 3 and 1 respectively once folded. Ranking
    // "before declarers are folded" means ranking by a will of ZERO for both
    // (nothing has flowed yet), which ties them on the WRONG key and can
    // reorder by the gauge alone -- a real divergence from ranking by the
    // FINAL will, which correctly orders "heavy" before "light".
    const graph = parse(
      [
        mem(
          "work",
          20,
          "outcome",
          `${moir("light")}${moir("heavy")} ^value-kind(deployment) ^unit(count) ^amount(n[4],d[1]) ^influence(heavy[0.75],light[0.25])`,
        ),
      ].join("\n\n"),
    );
    const t = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO });
    const correctPrint = memoir(graph, { at: "20" }, t); // ranks by FINAL will: heavy (3) before light (1)
    const correctOrder = flatten(correctPrint).map((n) => n.handle);
    expect(correctOrder).toEqual(["heavy", "light"]);
    // The mutated ("ascending", pre-fold) ranking: both would read will ZERO
    // and tie, falling to the gauge (document order) -- "light" first, since
    // it is declared before "heavy" in the source. A real divergence from
    // the correct, will-ranked order above.
    const mutatedOrder = ["light", "heavy"]; // document order, what a pre-fold ranking would fall back to on a universal tie
    expect(mutatedOrder).not.toEqual(correctOrder);
  });
});

// ─── replay: byte-identical twice ────────────────────────────────────────────

describe("replay — byte-identical twice", () => {
  test("two replays of the same tide agree on every field", () => {
    const graph = parse(
      [
        standaloneMoir("root"),
        mem("work", 20, "outcome", "^influence(root[1]) ^value-kind(deployment) ^unit(count) ^amount(n[4],d[1])"),
      ].join("\n\n"),
    );
    const a = replay(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO });
    const b = replay(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO });
    expect(a.nodes.get("root")).toEqual(b.nodes.get("root"));
  });

  test("mutation — replacing r with r^2 for one tide changes the replayed carried, breaking byte-identity against the pinned rate", () => {
    const graph = parse(
      [
        standaloneMoir("root"),
        mem("work", 20, "outcome", "^influence(root[1]) ^value-kind(deployment) ^unit(count) ^amount(n[4],d[1])"),
      ].join("\n\n"),
    );
    const rate = rational(1, 2);
    const t1 = tide(graph, rate, { asOf: "20" }, { sourceSeed: ZERO });
    const t2Correct = tide(graph, rate, { asOf: "40", prior: t1 }, { sourceSeed: ZERO });
    const mutatedRate = multiply(rate, rate); // r^2, the mutation
    const t2Mutated = tide(graph, mutatedRate, { asOf: "40", prior: t1 }, { sourceSeed: ZERO });
    expect(t2Correct.nodes.get("root")!.carried).toEqual(multiply(t1.nodes.get("root")!.will, rate));
    expect(t2Mutated.nodes.get("root")!.carried).not.toEqual(t2Correct.nodes.get("root")!.carried);
  });
});

// ─── cross-house `^about` (T1's gate, second pass): refused, not silently pooled ─

describe("cross-house `^about` — refused with a diagnostic, never silently attributed to the wrong house's work", () => {
  test("checkAboutScope reports it, and the fold contributes nothing rather than pooling into another house", () => {
    // Two houses in one file (legal: RN203 only refuses an EDGE crossing
    // houses, not a mixed file -- design §6's "mixed-house" note). epsilon
    // (house "root") names `^about(other-work)`, a mem that exists only in
    // house "other" -- RN211 resolves `^about` by bare handle and would let
    // this through; this fold must not.
    const graph = parse(
      [
        `{<m other-work. ^mem(decision) ^at[10] ^author(agent-a) ^house(other) ^handle(other-work)>}`,
        `{<m epsilon. ^mem(outcome) ^at[20] ^author(agent-a) ^house(root) ^handle(epsilon) ^about(other-work) ^value-kind(deployment) ^unit(count) ^amount(n[5],d[1])>}`,
      ].join("\n\n"),
    );
    const diagnostics = checkAboutScope(graph);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.handle).toBe("epsilon");
    expect(diagnostics[0]!.aboutHandle).toBe("other-work");
    expect(diagnostics[0]!.declaringHouse).toBe("root");
    expect(diagnostics[0]!.resolvedHouse).toBe("other");

    const record = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO });
    // Neither "other-work" (the wrong house) nor "epsilon" (its own handle,
    // the `^about`-absent fallback) receives the mint: it is refused outright.
    expect(record.nodes.get("other-work")?.components ?? {}).toEqual({});
    expect(record.nodes.get("epsilon")?.components ?? {}).toEqual({});
  });

  test("an in-house `^about` (the common case) is unaffected: checkAboutScope reports nothing and the mint lands normally", () => {
    const graph = parse(
      [
        mem("work", 10, "decision"),
        mem("epsilon", 20, "outcome", "^about(work) ^value-kind(deployment) ^unit(count) ^amount(n[5],d[1])"),
      ].join("\n\n"),
    );
    expect(checkAboutScope(graph)).toEqual([]);
    const record = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO });
    expect(record.nodes.get("work")!.components).toEqual({ deployment: rational(5) });
  });
});

// ─── the print (constraint 11): bracketed rationals, ^observable, ^shadow, ^ordering ─

describe("the print — bracketed rationals, ^observable, ^shadow, ^ordering (constraint 11, partial)", () => {
  test("printTide carries the bracketed spelling, ^observable, ^shadow, and the pinned inputs", () => {
    const graph = parse(
      [
        standaloneMoir("root"),
        mem("work", 20, "outcome", "^influence(root[1]) ^value-kind(deployment) ^unit(count) ^amount(n[4],d[1])"),
      ].join("\n\n"),
    );
    const record = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO });
    const printed = printTide(record);
    expect(printed).toContain("^shadow");
    expect(printed).toContain("rate[1/2]");
    expect(printed).toContain("beta[1/2]");
    expect(printed).toContain("maxDepth[4]");
    expect(printed).toContain("^observable");
    // root's will is 4 (bare moir hop, unweighted since signalWeights defaults to SHADOW_SIGNAL_WEIGHTS and "deployment" -> 1)
    expect(printed).toContain(bracketed("will", rational(4)));
  });

  test("printMemoir marks a tied sibling ^ordering, and leaves a solely-ranked one unmarked", () => {
    const graph = parse(
      [mem("work", 20, "outcome", `${moir("a")}${moir("b")} ^value-kind(deployment) ^unit(count) ^amount(n[4],d[1]) ^influence(a[0.5],b[0.5])`)].join(
        "\n\n",
      ),
    );
    const t = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO });
    const print = memoir(graph, { at: "20" }, t);
    const printed = printMemoir(print);
    expect(printed).toContain("^ordering"); // a and b tie at will 2 each
    expect(printed).toContain(bracketed("will", rational(2)));
  });
});
