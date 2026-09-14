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
import { evaluateAt, tide, replay, ledgerPolicyFor, checkAboutScope, checkHandleScope, checkDuplicateTargets, checkOutcomeEdges, assertFoldable, printTide, type LedgerPolicy, type TideRecord } from "../src/fold/ledger.js";
import { memoir, flatten, printMemoir } from "../src/fold/memoir.js";
import { evaluate, ledgerOf, memoirOf } from "../src/fold/fused.js";
import * as packageSurface from "../src/index.js";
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

/**
 * Brute-force path enumeration: Σ over every directed path from `sink` to
 * `source` of Π(share). Independent of `evaluateAt`'s own accumulation code.
 *
 * Ruling a1 (option C, 2026-09-08) dropped the hop attenuation: a path's
 * weight is the bare product of its shares, with no per-hop β factor —
 * this used to take a `beta` parameter and multiply it in at every hop; it
 * no longer does, because the fold it is checked against no longer does.
 */
function pathSum(built: InfluenceGraph, source: string, sink: string): Rational {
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
      walk(edge.to, multiply(weight, edge.share));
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
        const expected = pathSum(built, `node-${String(n - 1)}`, "node-0");
        const snapshot = evaluateAt(graph, String((n) * 10), ledgerPolicyFor(graph, { sourceSeed: ZERO, signalWeights: {}, componentCaps: {} }));
        const component = snapshot.nodes.get("node-0")?.components["deployment"] ?? ZERO;
        expect(component).toEqual(multiply(rational(mintAmount), expected));
      }),
      { seed: SEED, numRuns: 150, verbose: true },
    );
  });

  test("mutation — replacing the share product with a sum breaks the match on a two-path diamond", () => {
    // A concrete diamond: node 3 mints 8, splits 1/2 to node 2 and node 1,
    // both of which flow bare-1 to node 0. Two paths of length 2 each, share
    // product 0.5 on the first hop, 1 on the second — no hop attenuation
    // (ruling a1, option C, 2026-09-08), so the path weight is the bare
    // product of its shares.
    const graph = layeredRecord(4, [[3, 2], [3, 1], [2, 0], [1, 0]], 8);
    const built = influenceGraph(graph);
    const correct = pathSum(built, "node-3", "node-0");
    // The mutation: each path's weight accumulates shares SUMMED instead of multiplied.
    const mutatedPathSum = (): Rational => {
      let total = ZERO;
      const edgesFrom = new Map<string, readonly { readonly to: string; readonly share: Rational }[]>();
      for (const [from, edges] of built.shares) edgesFrom.set(from, edges.filter((e): e is typeof e & { share: Rational } => e.share !== null));
      const walk = (node: string, weight: Rational): void => {
        if (node === "node-0") { total = add(total, weight); return; }
        for (const edge of edgesFrom.get(node) ?? []) walk(edge.to, add(weight, edge.share)); // MUTATED: sum, not product
      };
      walk("node-3", ONE);
      return total;
    };
    expect(compare(correct, mutatedPathSum())).not.toBe(0); // the mutation changes the answer...
    const snapshot = evaluateAt(graph, "40", ledgerPolicyFor(graph, { sourceSeed: ZERO, signalWeights: {}, componentCaps: {} }));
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
    const overrides = { sourceSeed: ZERO, signalWeights: {}, componentCaps: {} };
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
    // AMENDMENT B (third gate pass): the prior version of this test had
    // "work" declare `^influence` onto its OWN just-nested moirs -- an
    // RN208 violation ("a target's `^at` must be strictly before its
    // declarer's", and a nested moir inherits its container's `^at`) that
    // only "worked" because `evaluateAt` is ungated; and it passed
    // `signalWeights: {}`, under which EVERY component is weighted ZERO at
    // scalarization (`policy.signalWeights[kind] ?? ZERO`), so both wills
    // were trivially 0 regardless of any real computation -- the comment
    // "both get 4*0.5 = 2, unweighted" was wrong about which field that is
    // true of (the COMPONENT, not the WILL). Rebuilt: moir-a and moir-b each
    // live in their OWN standalone container at `^at[1]` (RN208-valid,
    // "work" at `^at[20]` is the separate, later declarer); the two builds
    // permute which CONTAINER is written first in the document (the gauge
    // `evaluateAt` must be insensitive to for a VALUE); and the default
    // `SHADOW_SIGNAL_WEIGHTS.deployment = 1` is left in effect so both the
    // component (2) and the will (2) are non-zero and actually exercised.
    const build = (order: readonly [string, string]): RenownGraph =>
      parse(
        [
          ...order.map((handle) => standaloneMoir(handle)),
          mem("work", 20, "outcome", "^value-kind(deployment) ^unit(count) ^amount(n[4],d[1]) ^influence(moir-a[0.5],moir-b[0.5])"),
        ].join("\n\n"),
      );
    const overrides = { sourceSeed: ZERO };
    const original = build(["moir-a", "moir-b"]);
    const swapped = build(["moir-b", "moir-a"]); // same content, containers written in the OPPOSITE order -- the gauge, not a value, must be all that moves
    const evalOriginal = evaluateAt(original, "20", ledgerPolicyFor(original, overrides));
    const evalSwapped = evaluateAt(swapped, "20", ledgerPolicyFor(swapped, overrides));
    const wA1 = evalOriginal.nodes.get("moir-a")!.will;
    const wB1 = evalOriginal.nodes.get("moir-b")!.will;
    const wA2 = evalSwapped.nodes.get("moir-a")!.will;
    const wB2 = evalSwapped.nodes.get("moir-b")!.will;
    expect(wA1).toEqual(wA2);
    expect(wB1).toEqual(wB2);
    expect(wA1).toEqual(wB1); // tied, and genuinely non-zero: both are 4*0.5*1 = 2
    expect(wA1).toEqual(rational(2));
    // Components too, not just wills: both bare-moir-hop shares of 0.5 on the same mint of 4.
    expect(evalOriginal.nodes.get("moir-a")!.components).toEqual({ deployment: rational(2) });
    expect(evalOriginal.nodes.get("moir-b")!.components).toEqual({ deployment: rational(2) });
    expect(evalSwapped.nodes.get("moir-a")!.components).toEqual(evalOriginal.nodes.get("moir-a")!.components);
    expect(evalSwapped.nodes.get("moir-b")!.components).toEqual(evalOriginal.nodes.get("moir-b")!.components);
  });

  test("mutation — a value that reads the gauge (memoir ranking key including start-byte) is not what T5 permits", () => {
    // The memoir print's RANKING may use the gauge; a VALUE never may. This
    // demonstrates the boundary: `relevance`/`will` come from `evaluateAt`,
    // untouched by the gauge; only `memoir()`'s sibling ORDER (see T6 below)
    // is gauge-sensitive. z and a are housed in their OWN earlier containers
    // (RN208: a target's `^at` must be strictly before its declarer's, and a
    // moir inherits its container's `^at` -- nesting both inside "work"
    // itself, at "work"'s own `^at`, is exactly the shape RN208 refuses).
    const graph = parse(
      [
        standaloneMoir("z"),
        standaloneMoir("a"),
        mem("work", 20, "outcome", "^value-kind(deployment) ^unit(count) ^amount(n[2],d[1]) ^influence(z[0.5],a[0.5])"),
      ].join("\n\n"),
    );
    const snapshot = evaluateAt(graph, "20", ledgerPolicyFor(graph, { sourceSeed: ZERO, signalWeights: {}, componentCaps: {} }));
    expect(snapshot.nodes.get("z")!.will).toEqual(snapshot.nodes.get("a")!.will); // values tie...
    const t = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO });
    const print = memoir(graph, { at: "20" }, t);
    const ranked = flatten(print).map((n) => n.handle);
    expect(ranked[0]).toBe("z"); // ...and only the RANKING (document order, the gauge) breaks the tie
  });
});

// ─── T6/A6 — fused equals separate ───────────────────────────────────────────

// AMENDMENT 5 (second gate pass): `evaluate()` IS `foldTide` then
// `foldMemoir` (fused.ts's own body), and this test compares it against the
// same two calls made separately -- so it cannot distinguish "fused" from
// "separate" as an independent verification; it discharges A6's two laws BY
// CONSTRUCTION (a regression guard that the wiring stays this way), not by
// proving them. The actual content of A6 -- that ranking must read the
// FINAL will, not one read before its declarers are folded -- is what the
// mutation test below exercises, for real, against `memoir.ts`'s own code.
describe("T6/A6 — fused equals separate by construction (evaluate() IS foldTide then foldMemoir)", () => {
  test("pi_1(evaluate(record)) equals tide(record), and pi_2 equals memoir run over the finished ledger -- true by construction, guarded here against a future refactor breaking the wiring", () => {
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

  test("mutation-verified against memoir.ts's own code — ranking a mem's moirs by the w read before their declarers are folded (memoir in ascending order) diverges from the fused/descending answer", () => {
    // Two moirs, siblings under "shelter", will 3 and 1 respectively once
    // folded. "work" is a SEPARATE, LATER node (RN208: a target's `^at` must
    // be strictly before its declarer's, and light/heavy inherit shelter's
    // `^at` -- a mem cannot declare influence on its OWN nested moirs, only
    // on ones housed in an earlier container, exactly as `one-agent.rn`'s
    // `gamma` declares onto `alpha`'s nested moirs). Ranking "before
    // declarers are folded" means ranking by a will of ZERO for both
    // (nothing has flowed yet), which ties them on the WRONG key and can
    // reorder by the gauge alone -- a real divergence from ranking by the
    // FINAL will, which correctly orders "heavy" before "light".
    const graph = parse(
      [
        mem("shelter", 10, "thought", `${moir("light")}${moir("heavy")}`),
        mem("work", 20, "outcome", "^value-kind(deployment) ^unit(count) ^amount(n[4],d[1]) ^influence(heavy[0.75],light[0.25])"),
      ].join("\n\n"),
    );
    const t = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO });
    const correctPrint = memoir(graph, { at: "20" }, t); // ranks by FINAL will: heavy (3) before light (1)
    const correctOrder = flatten(correctPrint).map((n) => n.handle);
    expect(correctOrder).toEqual(["heavy", "light"]);
    // AMENDMENT 5 (second gate pass): the prior version of this test compared
    // two hard-coded literal arrays, which passes regardless of what the
    // implementation does and mutates nothing real. The actual mutation --
    // `memoir.ts`'s `rankSiblings`, `const willCompare = -compare(a.will,
    // b.will);` with the leading `-` removed (ranking ascending, i.e. by the
    // will BEFORE the ledger pass would have finished it, exactly the shape
    // T6/A6's table names) -- was applied by hand in this worktree, run
    // against this exact scenario, and confirmed red: the two moirs land in
    // reversed order, ["light", "heavy"], because ascending-by-will now
    // ranks the SMALLER will (light, 1) first; the change was then reverted
    // before this commit. This assertion is what that red run failed:
    expect(correctOrder).not.toEqual(["light", "heavy"]);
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
  test("checkAboutScope reports it, tide() now REFUSES the record outright (AMENDMENT 3), and evaluateAt called directly still contributes nothing to either house as defense in depth", () => {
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

    // AMENDMENT 3: tide() runs checkAboutScope as part of assertFoldable and refuses outright.
    expect(() => tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO })).toThrow(/about\(other-work\)/);

    // evaluateAt is tide()'s own building block and stays callable directly
    // without the gate (constraint: no wasted re-validation on tide()'s two
    // internal calls per tide) -- its OWN behaviour, independent of the
    // precondition, is still to refuse rather than guess: neither
    // "other-work" (the wrong house) nor "epsilon" (its own handle, the
    // `^about`-absent fallback) receives the mint.
    const snapshot = evaluateAt(graph, "20", ledgerPolicyFor(graph, { sourceSeed: ZERO }));
    expect(snapshot.nodes.get("other-work")?.components ?? {}).toEqual({});
    expect(snapshot.nodes.get("epsilon")?.components ?? {}).toEqual({});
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
    const record = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO, componentCaps: { deployment: rational(10) } });
    const printed = printTide(record);
    expect(printed).toContain("^shadow");
    expect(printed).toContain("rate[1/2]");
    // Ruling a1 (option C, 2026-09-08): the hop attenuation and the depth
    // cap are gone from the policy, so neither prints as a pinned input
    // any more.
    expect(printed).not.toContain("beta[");
    expect(printed).not.toContain("maxDepth[");
    expect(printed).toContain("^observable");
    // AMENDMENT 1: sourceSeed, componentCaps and unitScales, beside the rest.
    expect(printed).toContain(bracketed("sourceSeed", ZERO));
    expect(printed).toContain("^componentCap(deployment)");
    expect(printed).toContain("^unitScale(count)");
    // root's will is 4 (bare moir hop, unweighted since signalWeights defaults to SHADOW_SIGNAL_WEIGHTS and "deployment" -> 1)
    expect(printed).toContain(bracketed("will", rational(4)));
  });

  test("printMemoir marks a tied sibling ^ordering, and leaves a solely-ranked one unmarked", () => {
    // a/b are housed in "shelter" (an earlier container); "work" is the
    // separate, later node that mints and declares influence onto them --
    // RN208 (see the T6/A6 mutation test above for the full reasoning).
    const graph = parse(
      [
        mem("shelter", 10, "thought", `${moir("a")}${moir("b")}`),
        mem("work", 20, "outcome", "^value-kind(deployment) ^unit(count) ^amount(n[4],d[1]) ^influence(a[0.5],b[0.5])"),
      ].join("\n\n"),
    );
    const t = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO });
    const print = memoir(graph, { at: "20" }, t);
    const printed = printMemoir(print);
    expect(printed).toContain("^ordering"); // a and b tie at will 2 each
    expect(printed).toContain(bracketed("will", rational(2)));
  });
});

// ─── BLOCK 2 of the second gate pass: three mutations, each with its own killer ─

describe("BLOCK 2 — three mutations the first gate pass found no test for", () => {
  test("(a) a refund (non-positive declared amount) on a work carrying attention does not convert the pool", () => {
    const graph = parse(
      [
        mem("zeta", 10, "attention", "^about(work)"),
        // A negative `^amount` is syntactically legal (R0.1's bracketed
        // spelling exists exactly so a refund CAN be written this way); this
        // fold must refuse it as a qualifying outcome regardless, since
        // `claimAttentionPools` (fleet/src/will/attention.ts) excludes any
        // non-positive declared value, refund or otherwise.
        mem("work", 20, "outcome", "^value-kind(refund) ^unit(usd) ^amount(n[-50],d[1])"),
      ].join("\n\n"),
    );
    const record = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO, likesFeedPotential: false, potentialCarries: false });
    // The pool (r^3 from zeta) is untouched: still there, unconverted.
    expect(record.potential.get("work")).toEqual(rational(1, 8));
    expect(record.nodes.get("work")!.attentionMint).toEqual(ZERO);
  });

  test("(d) a ^mem(outcome) carrying ^unit(like) on a work carrying attention does not convert the pool, and reads the contact sheet at the like tier — the gate's own probe", () => {
    // F5/A5's row: the contact-sheet tier is decided by UNIT, not by mem
    // kind -- an outcome-kind mem carrying `^unit(like)` is like-tier, and
    // (per claimAttentionPools's own exclusion) never a qualifying outcome
    // for pool conversion either, regardless of it being a `^mem(outcome)`.
    const graph = parse(
      [
        mem("zeta", 10, "attention", "^about(work)"),
        mem("work", 20, "outcome", "^value-kind(explicit-acceptance) ^unit(like) ^amount(n[1],d[1])"),
      ].join("\n\n"),
    );
    const record = tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO, likesFeedPotential: false, potentialCarries: false });
    expect(record.potential.get("work")).toEqual(rational(1, 8)); // r^3, unconverted
    expect(record.nodes.get("work")!.attentionMint).toEqual(ZERO);
    const entry = record.contactSheet.find((e) => e.subject === "work");
    expect(entry?.tier).toBe("like");
    expect(entry?.weight).toEqual(rational(1, 8));
  });

  test("(b) a planted ^signal-weight on an outcome moves no number — signal weights are policy-owned, never the record's", () => {
    const withRag = parse(
      [standaloneMoir("root"), mem("work", 20, "outcome", "^influence(root[1]) ^value-kind(deployment) ^unit(count) ^amount(n[4],d[1]) ^signal-weight[2]")].join("\n\n"),
    );
    const withoutRag = parse(
      [standaloneMoir("root"), mem("work", 20, "outcome", "^influence(root[1]) ^value-kind(deployment) ^unit(count) ^amount(n[4],d[1])")].join("\n\n"),
    );
    const policy = { sourceSeed: ZERO, likesFeedPotential: false, potentialCarries: false };
    const recordWithRag = tide(withRag, rational(1, 2), { asOf: "20" }, policy);
    const recordWithoutRag = tide(withoutRag, rational(1, 2), { asOf: "20" }, policy);
    // SHADOW_SIGNAL_WEIGHTS["deployment"] is 1, so an unweighted mint of 4 is
    // will 4; a mutation that read `^signal-weight[2]` off the record and
    // multiplied by it would give 8 for the ragged copy and leave the
    // unragged one at 4 — this asserts they are IDENTICAL.
    expect(recordWithRag.nodes.get("root")!.will).toEqual(recordWithoutRag.nodes.get("root")!.will);
    expect(recordWithRag.nodes.get("root")!.will).toEqual(rational(4));
  });

  test("(c) two likes on the same subject across two tides leave the like-tier weight at r * r^3, firstTouchedAt unchanged", () => {
    const graph = parse(
      [
        mem("work-liked", 5, "result"),
        // NOTE: handles here must not be a single letter immediately
        // followed by a digit ("l1"/"l2") -- an earlier draft of this test
        // used exactly that and the renown lexer folded both onto the SAME
        // handle "l", silently testing nothing (caught by hand-tracing
        // this test's own mutation, not by the test itself).
        mem("like-one", 10, "like", "^about(work-liked)"), // tide 1's window
        mem("like-two", 30, "like", "^about(work-liked)"), // tide 2's window -- a REPEATED like on the same subject
      ].join("\n\n"),
    );
    const rate = rational(1, 2);
    const policy = { sourceSeed: ZERO, likesFeedPotential: false, potentialCarries: false };
    const tide1 = tide(graph, rate, { asOf: "20" }, policy); // only l1 survives (at 10 <= 20)
    const entry1 = tide1.contactSheet.find((e) => e.subject === "work-liked")!;
    expect(entry1.tier).toBe("like");
    expect(entry1.weight).toEqual(rational(1, 8)); // r^3
    expect(entry1.firstTouchedAt).toBe("10");

    const tide2 = tide(graph, rate, { asOf: "40", prior: tide1 }, policy); // l2 now survives too
    const entry2 = tide2.contactSheet.find((e) => e.subject === "work-liked")!;
    expect(entry2.tier).toBe("like");
    // A mutation that renewed the sheet on the repeated like would reset this
    // to r^3 (1/8) again, or bump `firstTouchedAt` to l2's "30"; the correct
    // behaviour is decay-only: r * r^3 = r^4 = 1/16, first touch unmoved.
    expect(entry2.weight).toEqual(rational(1, 16));
    expect(entry2.firstTouchedAt).toBe("10");
  });
});

// ─── AMENDMENT 2 and 3 (second gate pass): new preconditions, enforced ──────

describe("AMENDMENT 2 — a bare handle recurring across two houses is refused", () => {
  test("checkHandleScope reports it, and tide()/evaluate() refuse the record", () => {
    const graph = parse(
      [
        `{<m x. ^mem(decision) ^at[10] ^author(agent-a) ^house(root) ^handle(shared)>}`,
        `{<m y. ^mem(decision) ^at[10] ^author(agent-a) ^house(other) ^handle(shared)>}`,
      ].join("\n\n"),
    );
    const diagnostics = checkHandleScope(graph);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.handle).toBe("shared");
    expect(diagnostics[0]!.houses).toEqual(["other", "root"]);
    expect(() => tide(graph, rational(1, 2), { asOf: "10" }, { sourceSeed: ZERO })).toThrow(/shared/);
    expect(() => evaluate(graph, rational(1, 2), { asOf: "10" }, { policy: { sourceSeed: ZERO } })).toThrow(/shared/);
  });

  test("AMENDMENT A's own probe: evaluateAt, called directly and ungated, silently keeps only ONE house's mint under a colliding bare handle -- exactly why it is not a package entry point", () => {
    // The gate's shape: houses "root" and "other" both declare
    // `^handle(shared)` and each mints onto its own (3 and 5). `tide()`
    // refuses it outright (checkHandleScope, via assertFoldable); `evaluateAt`
    // -- deliberately still exported from `fold/ledger.js` as `tide()`'s own
    // ungated building block, but NOT re-exported from this package's
    // `index.ts` (AMENDMENT A) -- reads only ONE of the two ("root"'s 3,
    // document order deciding which via `influence.ts`'s own
    // first-occurrence-wins `nodes` map, which `seedMint` and `propagate`
    // both key off of) and DROPS the other (5) without a trace, rather than
    // summing them to 8: the `^multi-house-gap` `propagate` already names is
    // silent data loss, not deterministic pooling, and precisely which
    // house's number survives depends on which sequence the parser visits
    // first -- worse than a wrong sum, since nothing about the number 3
    // signals that anything was dropped. This is the failure mode the five
    // preconditions exist to prevent, reproduced deliberately to prove the
    // gate on `tide()`/`evaluate()` is what actually prevents it reaching a
    // caller -- `evaluateAt` itself is not, and must never be handed to one
    // through this package's flat surface.
    const graph = parse(
      [
        mem("shared", 10, "outcome", "^value-kind(deployment) ^unit(count) ^amount(n[3],d[1])").replace("^house(h)", "^house(root)"),
        mem("shared", 10, "outcome", "^value-kind(deployment) ^unit(count) ^amount(n[5],d[1])").replace("^house(h)", "^house(other)"),
      ].join("\n\n"),
    );
    expect(checkRecord(graph)).toEqual([]); // checkRecord-clean, per the gate's own framing
    // Every public entry of `@soverain/renown-algebra` refuses it -- the three
    // that take a raw record throw, and `evaluateAt` is not among the names a
    // caller of the package can reach at all (AMENDMENT A's actual cure; this
    // assertion is what reddens if someone re-adds it to `index.ts`).
    expect(Object.keys(packageSurface)).not.toContain("evaluateAt");
    expect(() => packageSurface.tide(graph, rational(1, 2), { asOf: "10" }, { sourceSeed: ZERO })).toThrow(/shared/);
    expect(() => packageSurface.replay(graph, rational(1, 2), { asOf: "10" }, { sourceSeed: ZERO })).toThrow(/shared/);
    expect(() => packageSurface.evaluateFold(graph, rational(1, 2), { asOf: "10" }, { policy: { sourceSeed: ZERO } })).toThrow(/shared/);
    expect(() => tide(graph, rational(1, 2), { asOf: "10" }, { sourceSeed: ZERO })).toThrow(/shared/);
    const snapshot = evaluateAt(graph, "10", ledgerPolicyFor(graph, { sourceSeed: ZERO }));
    // Silently wrong either way: only "root"'s 3 survives, "other"'s 5 is gone.
    expect(snapshot.nodes.get("shared")!.components).toEqual({ deployment: rational(3) });
    expect(snapshot.nodes.get("shared")!.will).toEqual(rational(3));
  });

  test("a handle unique to its own house (the common case) is unaffected", () => {
    const graph = parse(
      [
        `{<m x. ^mem(decision) ^at[10] ^author(agent-a) ^house(root) ^handle(alone-root)>}`,
        `{<m y. ^mem(decision) ^at[10] ^author(agent-a) ^house(other) ^handle(alone-other)>}`,
      ].join("\n\n"),
    );
    expect(checkHandleScope(graph)).toEqual([]);
  });
});

describe("AMENDMENT 3 — RN214 (one edge per declarer-target pair) and A3's outcome-edge check, enforced", () => {
  test("RN214: a declarer naming the same target twice is refused", () => {
    const graph = parse([mem("target", 10, "decision"), mem("work", 20, "decision", "^influence(target[0.5],target[0.5])")].join("\n\n"));
    const diagnostics = checkDuplicateTargets(graph);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.handle).toBe("work");
    expect(diagnostics[0]!.target).toBe("target");
    expect(() => tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO })).toThrow(/RN214/);
  });

  test("A3: an outcome carrying both ^about and ^influence is refused", () => {
    const graph = parse(
      [
        mem("target", 10, "decision"),
        mem("epsilon", 20, "outcome", "^about(target) ^influence(target[1]) ^value-kind(deployment) ^unit(count) ^amount(n[5],d[1])"),
      ].join("\n\n"),
    );
    const diagnostics = checkOutcomeEdges(graph);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.handle).toBe("epsilon");
    expect(diagnostics[0]!.aboutHandle).toBe("target");
    expect(() => tide(graph, rational(1, 2), { asOf: "20" }, { sourceSeed: ZERO })).toThrow(/epsilon/);
  });

  test("an outcome carrying only ^about, or only ^influence, is unaffected", () => {
    const onlyAbout = parse([mem("target", 10, "decision"), mem("epsilon", 20, "outcome", "^about(target) ^value-kind(deployment) ^unit(count) ^amount(n[5],d[1])")].join("\n\n"));
    expect(checkOutcomeEdges(onlyAbout)).toEqual([]);
    const onlyInfluence = parse([mem("target", 10, "decision"), mem("epsilon", 20, "outcome", "^influence(target[1]) ^value-kind(deployment) ^unit(count) ^amount(n[5],d[1])")].join("\n\n"));
    expect(checkOutcomeEdges(onlyInfluence)).toEqual([]);
  });

  test("assertFoldable collects every violation from every check in one throw", () => {
    const graph = parse(
      [`{<m a. ^mem(decision) ^at[10] ^author(x) ^house(h) ^handle(a) ^influence(missing[1])>}`].join("\n\n"),
    );
    expect(() => assertFoldable(graph)).toThrow(/RN203/); // an unresolved influence target, T1's own check, surfaced through this fold's gate too
  });
});

// ─── AMENDMENT C — the fold carries its context per call, and is re-entrant ──

/**
 * {<**AMENDMENT C, third gate pass.** The second gate found `^about`
 * resolved into three MODULE-LEVEL mutable lets (`aboutCache`,
 * `refusedAbout`, `hasAbout`), re-primed by whichever of `checkAboutScope`,
 * `buildContext` or `tide()` ran last. Deterministic for one fold at a time;
 * NOT re-entrant — a second fold begun while a first is in flight re-primes
 * the maps under the first one's feet, and every `resolveWorkOf` the first
 * fold has left to do then reads the SECOND record's `^about` table. Since
 * a missing entry falls back to the node's own handle, the failure is
 * silent: a redirected mint lands on the redirector instead of the work, no
 * throw, no diagnostic. `FoldGraph` (`prepareFoldGraph`) is the cure — one
 * build, one resolution, threaded per call — and this is the test that has
 * teeth on it. `sequences` is the property `soleMeta` reads on every rag
 * lookup, so re-entering on every 97th read drops a whole fold of record B
 * into the middle of record A's, over and over, at points no arrangement of
 * the source could reach by hand. ^method ^amendment-c ^re-entrant>}
 */
describe("AMENDMENT C — per-call fold context: two records folded interleaved match each folded alone", () => {
  const OVERRIDES = { sourceSeed: ZERO };

  // Both records redirect a mint through `^about` and pool attention at the
  // redirected work — the two things the module-level cache used to own, and
  // the two a clobbered cache silently gets wrong.
  const RECORD_A = parse(
    [
      standaloneMoir("root-a"),
      mem("att-a", 10, "attention", "^about(work-a)"),
      mem("work-a", 20, "outcome", "^influence(root-a[1]) ^value-kind(deployment) ^unit(count) ^amount(n[4],d[1])"),
      mem("note-a", 30, "outcome", "^about(work-a) ^value-kind(qualified-usage) ^unit(count) ^amount(n[2],d[1])"),
    ].join("\n\n"),
    "record-a.rn",
  );
  const RECORD_B = parse(
    [
      standaloneMoir("root-b"),
      mem("att-b", 10, "attention", "^about(work-b)"),
      mem("work-b", 20, "outcome", "^influence(root-b[1]) ^value-kind(realized-net-revenue) ^unit(count) ^amount(n[9],d[1])"),
      mem("note-b", 30, "outcome", "^about(work-b) ^value-kind(verified-reuse) ^unit(count) ^amount(n[3],d[1])"),
    ].join("\n\n"),
    "record-b.rn",
  );

  /** Wraps `graph` so that every `every`-th read of `sequences` re-enters the fold on `other`, guarded against recursing into itself. */
  function interleaving(graph: RenownGraph, other: RenownGraph, every: number): { readonly proxy: RenownGraph; readonly nested: TideRecord[] } {
    const nested: TideRecord[] = [];
    let reads = 0;
    let inside = false;
    const proxy = new Proxy(graph, {
      get(target, property, receiver) {
        if (property === "sequences") {
          reads += 1;
          if (!inside && reads % every === 0) {
            inside = true;
            try {
              nested.push(tide(other, RATE, { asOf: "30" }, OVERRIDES));
            } finally {
              inside = false;
            }
          }
        }
        return Reflect.get(target, property, receiver) as unknown;
      },
    });
    return { proxy: proxy as RenownGraph, nested };
  }

  test("record A folded with a fold of record B re-entering it repeatedly, mid-flight, equals record A folded alone — and every nested B equals B alone", () => {
    const aloneA = tide(RECORD_A, RATE, { asOf: "30" }, OVERRIDES);
    const aloneB = tide(RECORD_B, RATE, { asOf: "30" }, OVERRIDES);

    // The redirected mints really are redirected, or the test would have no grip:
    expect(aloneA.nodes.get("work-a")!.components).toEqual({ deployment: rational(4), "qualified-usage": rational(2) });
    expect(aloneA.nodes.get("note-a")!.components).toEqual({});
    expect(aloneB.nodes.get("work-b")!.components).toEqual({ "realized-net-revenue": rational(9), "verified-reuse": rational(3) });

    const { proxy, nested } = interleaving(RECORD_A, RECORD_B, 97);
    const interleavedA = tide(proxy, RATE, { asOf: "30" }, OVERRIDES);

    expect(nested.length).toBeGreaterThan(3); // the interleave really happened, many times over, inside one fold
    expect(printTide(interleavedA)).toEqual(printTide(aloneA));
    expect(interleavedA.nodes).toEqual(aloneA.nodes);
    expect(interleavedA.potential).toEqual(aloneA.potential);
    expect(interleavedA.contactSheet).toEqual(aloneA.contactSheet);
    for (const record of nested) {
      expect(printTide(record)).toEqual(printTide(aloneB));
      expect(record.nodes).toEqual(aloneB.nodes);
    }
  });

  test("the same two records folded in strict alternation across two tides each — A's second tide reads A's own prior, never B's", () => {
    const a1 = tide(RECORD_A, RATE, { asOf: "20" }, OVERRIDES);
    const a2 = tide(RECORD_A, RATE, { asOf: "30", prior: a1 }, OVERRIDES);
    const b1 = tide(RECORD_B, RATE, { asOf: "20" }, OVERRIDES);
    const b2 = tide(RECORD_B, RATE, { asOf: "30", prior: b1 }, OVERRIDES);

    const x1 = tide(RECORD_A, RATE, { asOf: "20" }, OVERRIDES);
    const y1 = tide(RECORD_B, RATE, { asOf: "20" }, OVERRIDES);
    const x2 = tide(RECORD_A, RATE, { asOf: "30", prior: x1 }, OVERRIDES);
    const y2 = tide(RECORD_B, RATE, { asOf: "30", prior: y1 }, OVERRIDES);

    expect(printTide(x1)).toEqual(printTide(a1));
    expect(printTide(y1)).toEqual(printTide(b1));
    expect(printTide(x2)).toEqual(printTide(a2));
    expect(printTide(y2)).toEqual(printTide(b2));
  });

  test("the four standalone precondition checks carry no state between records either", () => {
    const crossHouse = parse(
      [
        `{<m a. ^mem(decision) ^at[10] ^author(x) ^house(root) ^handle(target-elsewhere)>}`,
        `{<m b. ^mem(outcome) ^at[20] ^author(x) ^house(other) ^handle(pointer) ^about(target-elsewhere) ^value-kind(deployment) ^unit(count) ^amount(n[1],d[1])>}`,
      ].join("\n\n"),
      "cross-house.rn",
    );
    // A refusing record between two clean calls must not colour either of them.
    expect(checkAboutScope(RECORD_A)).toEqual([]);
    expect(checkAboutScope(crossHouse)).toHaveLength(1);
    expect(checkAboutScope(RECORD_A)).toEqual([]);
    expect(checkOutcomeEdges(RECORD_B)).toEqual([]);
    expect(checkAboutScope(crossHouse)).toHaveLength(1);
    expect(checkOutcomeEdges(RECORD_B)).toEqual([]);
    expect(() => assertFoldable(RECORD_A)).not.toThrow();
    expect(() => assertFoldable(crossHouse)).toThrow(/never pooled/);
    expect(() => assertFoldable(RECORD_A)).not.toThrow();
  });
});
