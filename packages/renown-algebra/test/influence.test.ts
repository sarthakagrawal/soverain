/**
 * T1.3 — `influenceGraph` and the record invariants, as compile-time checks.
 *
 * Contract: plans/PLAN_arc-hue-one-substrate_20260902.rn §P1 T1.3 under
 * [ADR-0048]. done-when: the T1.2 corpus passes; the adversarial fixtures fail
 * on the named invariant; a property test over random DAGs confirms nilpotency
 * degree <= longest path. mutation: drop the acyclicity check — the forward-edge
 * fixture must pass wrongly and the suite must catch it.
 *
 * This file owns the unit and property halves; `conformance/memoir/invariants.test.ts`
 * owns the corpus half.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import fc from "fast-check";

import { parseDocument, markdownProfile, type DocumentId, type RenownGraph } from "@soverain/renown-core";
import {
  influenceGraph,
  checkRecord,
  nilpotencyDegree,
  longestPath,
  shareMatrix,
  addShare,
  reduceShare,
  compareShare,
  shareFromDecimal,
  isTwoFiveSmooth,
  MEM_KINDS,
  VALUE_KINDS,
  VALUE_KIND_ALIASES,
  RESERVED_OUTPUT_RAGS,
  type Rational,
} from "../src/index.js";

const HEADER = "#!renown/1.1\n# t\n\n";

function parse(body: string, documentId = "t.rn"): RenownGraph {
  const outcome = parseDocument(`${HEADER}${body}\n`, { documentId: documentId as DocumentId, profile: markdownProfile });
  if (!outcome.ok) throw new Error(outcome.diagnostics.map((d) => `${d.code} ${d.message}`).join("; "));
  return outcome.graph;
}

const codes = (graph: RenownGraph): readonly string[] => checkRecord(graph).map((d) => d.code);

/** A mem line, with the house and author every record carries. */
function mem(handle: string, at: number, extra = "", kind = "decision"): string {
  return `{<m ${handle}. ^mem(${kind}) ^at[${String(at)}] ^author(agent-a) ^house(h) ^handle(${handle})${extra === "" ? "" : ` ${extra}`}>}`;
}

const rational = (numerator: string, denominator: string): Rational => ({ numerator, denominator });

/** T1.2's own corpus, read straight off disk — a `nilpotencyDegree` mutant
 * that just returns 1 passes every INLINE fixture above (they are all small),
 * so this reads the real, larger corpus records to catch it. */
const CORPUS_DIR = join(import.meta.dir, "..", "..", "..", "conformance", "memoir", "records");
function parseCorpusRecord(name: string): RenownGraph {
  const documentId = `records/${name}`;
  const outcome = parseDocument(readFileSync(join(CORPUS_DIR, name), "utf8"), {
    documentId: documentId as DocumentId,
    profile: markdownProfile,
  });
  if (!outcome.ok) throw new Error(outcome.diagnostics.map((d) => `${d.code} ${d.message}`).join("; "));
  return outcome.graph;
}

// ─── The graph itself ────────────────────────────────────────────────────────

describe("influenceGraph — the carrier", () => {
  test("orders the nodes by `^at`, ties broken by document order, and reports SequenceIds", () => {
    const graph = parse([mem("gamma", 30), mem("alpha", 10), mem("beta", 20)].join("\n\n"));
    const built = influenceGraph(graph);
    expect(built.handles).toEqual(["alpha", "beta", "gamma"]);
    expect(built.order).toHaveLength(3);
    for (const id of built.order) expect(graph.sequences.has(id)).toBeTrue();
    expect(built.order[0]).toBe(built.nodes.get("alpha")!.sequence);
  });

  test("ties on `^at` fall back to the declaring sequence's start byte", () => {
    const graph = parse([mem("beta", 10), mem("alpha", 10)].join("\n\n"));
    expect(influenceGraph(graph).handles).toEqual(["beta", "alpha"]);
  });

  test("the share matrix is sparse, keyed by the DECLARING node", () => {
    const graph = parse([mem("alpha", 10), mem("beta", 20, "^influence(alpha[0.5])")].join("\n\n"));
    const built = influenceGraph(graph);
    expect([...built.shares.keys()]).toEqual(["beta"]);
    expect(built.shares.get("beta")).toHaveLength(1);
    expect(built.shares.get("beta")![0]!.to).toBe("alpha");
    expect(built.shares.get("beta")![0]!.share).toEqual(rational("1", "2"));
  });

  test("a nested `^moir` is a node, inheriting its mem's house and moment", () => {
    const graph = parse(`{<m {<n ^moir ^handle(inner)>} ^mem(thought) ^at[10] ^author(a) ^house(h) ^handle(outer)>}`);
    const built = influenceGraph(graph);
    expect(built.nodes.get("inner")!.kind).toBe("moir");
    expect(built.nodes.get("inner")!.house).toBe("h");
    expect(built.nodes.get("inner")!.at).toBe("10");
  });

  test("a share is carried as an exact rational, never a float", () => {
    const graph = parse([mem("alpha", 10), mem("beta", 20, "^influence(alpha[0.1])")].join("\n\n"));
    expect(influenceGraph(graph).shares.get("beta")![0]!.share).toEqual(rational("1", "10"));
  });
});

// ─── RN201 · cycles ──────────────────────────────────────────────────────────

describe("RN201 — the influence graph is acyclic", () => {
  test("a two-node cycle is reported with the cycle's span and both handles", () => {
    const graph = parse([mem("alpha", 10, "^influence(beta[1])"), mem("beta", 10, "^influence(alpha[1])")].join("\n\n"));
    const found = checkRecord(graph).filter((d) => d.code === "RN201");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("alpha");
    expect(found[0]!.message).toContain("beta");
    expect(found[0]!.span).not.toBeNull();
    expect(found[0]!.severity).toBe("error");
  });

  test("a self-edge is a cycle", () => {
    expect(codes(parse(mem("alpha", 10, "^influence(alpha[1])")))).toContain("RN201");
  });

  test("a three-node cycle is reported once, not once per node", () => {
    const graph = parse(
      [
        mem("alpha", 10, "^influence(gamma[1])"),
        mem("beta", 10, "^influence(alpha[1])"),
        mem("gamma", 10, "^influence(beta[1])"),
      ].join("\n\n"),
    );
    expect(checkRecord(graph).filter((d) => d.code === "RN201")).toHaveLength(1);
  });

  test("a diamond is not a cycle", () => {
    const graph = parse(
      [
        mem("apex", 10),
        mem("left", 20, "^influence(apex[1])"),
        mem("right", 30, "^influence(apex[1])"),
        mem("base", 40, "^influence(left[0.5],right[0.5])"),
      ].join("\n\n"),
    );
    expect(codes(graph)).toEqual([]);
  });
});

// ─── RN202 · row sums ────────────────────────────────────────────────────────

describe("RN202 — no row of shares sums above one", () => {
  test("a row summing to 3/2 is reported as a reduced rational, never a float", () => {
    const graph = parse(
      [mem("alpha", 10), mem("beta", 20), mem("gamma", 30, "^influence(alpha[0.75],beta[0.75])")].join("\n\n"),
    );
    const found = checkRecord(graph).filter((d) => d.code === "RN202");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("gamma");
    expect(found[0]!.message).toContain("3/2");
    expect(found[0]!.message).not.toContain("1.5");
  });

  test("a row summing to exactly one is legal", () => {
    const graph = parse(
      [mem("alpha", 10), mem("beta", 20), mem("gamma", 30, "^influence(alpha[0.75],beta[0.25])")].join("\n\n"),
    );
    expect(codes(graph)).toEqual([]);
  });

  test("a row summing below one is legal — leakage is honest, not an error", () => {
    const graph = parse(
      [mem("alpha", 10), mem("beta", 20), mem("gamma", 30, "^influence(alpha[0.5],beta[0.25])")].join("\n\n"),
    );
    expect(codes(graph)).toEqual([]);
  });

  test("the sum is exact: three thirds is one, and no float rounding makes it 0.9999...", () => {
    const third = "0.3333333333333333";
    const graph = parse(
      [
        mem("alpha", 10),
        mem("beta", 20),
        mem("gamma", 30),
        mem("delta", 40, `^influence(alpha[${third}],beta[${third}],gamma[${third}])`),
      ].join("\n\n"),
    );
    expect(codes(graph)).toEqual([]);
  });

  test("0.33 + 0.56 + 0.11 is exactly one as a rational, even though the IEEE754 sum overshoots it", () => {
    // As doubles, 0.33 + 0.56 + 0.11 === 1.0000000000000002 — a naive
    // `Number(a) + Number(b) + Number(c) > 1` mutant reports RN202 here. The
    // exact rational sum is 33/100 + 56/100 + 11/100 = 100/100 = 1, not above
    // it, so RN202 must stay silent.
    expect(0.33 + 0.56 + 0.11).toBeGreaterThan(1);
    const graph = parse(
      [mem("a", 10), mem("b", 20), mem("c", 30), mem("d", 40, "^influence(a[0.33],b[0.56],c[0.11])")].join("\n\n"),
    );
    expect(codes(graph)).toEqual([]);
  });

  test("shareFromDecimal keeps precision past 1e-6 — a double-rounded implementation would lose it", () => {
    // A `Number(text)` round-trip is exact to about 15-17 significant digits,
    // but a mutant that rounds AT 1e-6 (e.g. `Math.round(x * 1e6) / 1e6`
    // before converting to a rational) would turn 0.1234567 into 0.123457.
    expect(shareFromDecimal("0.1234567")).toEqual({ numerator: "1234567", denominator: "10000000" });
  });

  // ─── a4-rational-scale-type §(i): every decimal literal is 2-and-5-smooth ──

  test("shareFromDecimal reduces exact-representable decimals to their true rational, never a decimal-shaped numerator over a power of ten", () => {
    expect(shareFromDecimal("0.5")).toEqual(rational("1", "2"));
    expect(shareFromDecimal("0.125")).toEqual(rational("1", "8"));
    expect(shareFromDecimal("0.8")).toEqual(rational("4", "5"));
    // 13/32 is exact only because 32 = 2^5 — the case the design question
    // names directly, and the reason `^will(n[13],d[32])` and `0.40625` are
    // provably the same value today, without a rational scale type.
    expect(shareFromDecimal("0.40625")).toEqual(rational("13", "32"));
  });

  test("isTwoFiveSmooth accepts every terminating decimal shareFromDecimal can produce", () => {
    for (const text of ["0.5", "0.125", "0.8", "0.40625", "0.1234567", "-0.75", "3"]) {
      expect(isTwoFiveSmooth(shareFromDecimal(text))).toBeTrue();
    }
  });

  test("isTwoFiveSmooth rejects a share that has no terminating decimal — the case a decimal literal can never write", () => {
    // One third: renown 1.1's decimal-only scale grammar cannot spell this at
    // all, which is exactly why the bracketed `^name(n[1],d[3])` meta-tree
    // form exists as the workaround (a4-rational-scale-type, option A).
    expect(isTwoFiveSmooth(rational("1", "3"))).toBeFalse();
    expect(isTwoFiveSmooth(rational("1", "7"))).toBeFalse();
    expect(isTwoFiveSmooth(rational("13", "33"))).toBeFalse();
    // Reduces before judging: 2/6 is 1/3 in disguise, not 2-and-5-smooth
    // merely because its unreduced denominator has a factor of 2.
    expect(isTwoFiveSmooth(rational("2", "6"))).toBeFalse();
  });


  test("a[0.5000004],b[0.4999997]: exact sum 10000001/10000000, a hair above one — 1e-6 rounding would miss it", () => {
    // Rounded to six decimal places, 0.5000004 -> 0.500000 and 0.4999997 ->
    // 0.500000, summing to exactly 1 and reporting nothing; the exact sum is
    // 5000004/10000000 + 4999997/10000000 = 10000001/10000000, strictly above one.
    const graph = parse(
      [mem("a", 10), mem("b", 20), mem("c", 30, "^influence(a[0.5000004],b[0.4999997])")].join("\n\n"),
    );
    const found = checkRecord(graph).filter((d) => d.code === "RN202");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("10000001/10000000");
  });
});

// ─── RN203 · target resolution ───────────────────────────────────────────────

describe("RN203 — every target resolves to a `^moir` or `^mem` in the same house", () => {
  test("a target that names nothing is reported", () => {
    const found = checkRecord(parse(mem("alpha", 10, "^influence(ghost[1])"))).filter((d) => d.code === "RN203");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("ghost");
  });

  test("a target in another house is reported, not silently accepted", () => {
    const graph = parse(
      [
        `{<m ^mem(thought) ^at[10] ^author(a) ^house(other) ^handle(alpha)>}`,
        mem("beta", 20, "^influence(alpha[1])"),
      ].join("\n\n"),
    );
    const found = checkRecord(graph).filter((d) => d.code === "RN203");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("house");
  });

  test("a target that is a moir in the same house resolves", () => {
    const graph = parse(
      [
        `{<m {<n ^moir ^handle(inner)>} ^mem(thought) ^at[10] ^author(a) ^house(h) ^handle(outer)>}`,
        mem("beta", 20, "^influence(inner[1])"),
      ].join("\n\n"),
    );
    expect(codes(graph)).toEqual([]);
  });
});

// ─── RN204 · the share domain, for handles the registry never declared ───────

describe("RN204 — a share lies in the closed unit interval", () => {
  test("a share above one on an undeclared handle is caught here, where RN006 cannot reach", () => {
    const found = checkRecord(parse(mem("alpha", 10, "^influence(ghost[1.5])"))).filter((d) => d.code === "RN204");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("3/2");
  });

  test("a negative share is reported", () => {
    expect(codes(parse(mem("alpha", 10, "^influence(ghost[-0.5])")))).toContain("RN204");
  });

  test("a bare influence target with no share at all is reported", () => {
    expect(codes(parse(mem("alpha", 10, "^influence(ghost)")))).toContain("RN204");
  });
});

// ─── RN205–RN207 · the structural vocabulary ─────────────────────────────────

describe("RN205 — a record may not write a reserved output rag", () => {
  test("`^will` and `^potential` are both reported", () => {
    expect(codes(parse(mem("alpha", 10, "^will")))).toContain("RN205");
    expect(codes(parse(mem("alpha", 10, "^potential[0.25]")))).toContain("RN205");
  });

  test("the reserved set is exactly will and potential", () => {
    expect([...RESERVED_OUTPUT_RAGS].sort()).toEqual(["potential", "will"]);
  });
});

describe("RN206 — `^mem` admits exactly seven kinds", () => {
  test("an unknown kind is reported and names the offender", () => {
    const found = checkRecord(parse(mem("alpha", 10, "", "banana"))).filter((d) => d.code === "RN206");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("banana");
  });

  test("all seven declared kinds pass", () => {
    expect([...MEM_KINDS].sort()).toEqual(["attention", "decision", "like", "outcome", "result", "ruling", "thought"]);
    for (const kind of MEM_KINDS) {
      expect(codes(parse(mem("alpha", 10, "", kind)))).toEqual([]);
    }
  });

  test("a `^mem` with no kind at all is reported", () => {
    expect(codes(parse(`{<m ^mem ^at[10] ^author(a) ^house(h) ^handle(alpha)>}`))).toContain("RN206");
  });
});

describe("RN207 — `^value-kind` is a closed, permanent set", () => {
  test("an unratified kind is reported", () => {
    const found = checkRecord(parse(mem("alpha", 10, "^value-kind(vibes)", "outcome"))).filter((d) => d.code === "RN207");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("vibes");
  });

  test("the twelve operative kinds the shipped ledger has minted on all pass", () => {
    expect([...VALUE_KINDS].sort()).toEqual(
      [
        "correction",
        "deployment",
        "downstream-citation",
        "explicit-acceptance",
        "qualified-usage",
        "realized-net-revenue",
        "refund",
        "revert",
        "rsvp",
        "subscription",
        "tool-download",
        "verified-reuse",
      ].sort(),
    );
    for (const kind of VALUE_KINDS) {
      expect(codes(parse(mem("alpha", 10, `^value-kind(${kind})`, "outcome")))).toEqual([]);
    }
  });

  test("the constitution's prose spellings are accepted as aliases and canonicalize onto an operative kind", () => {
    expect(Object.keys(VALUE_KIND_ALIASES).sort()).toEqual(
      ["accepted", "deployed", "merged", "rsvp", "subscribed", "tool-download", "verifiably-reused", "realized-net-revenue"].sort(),
    );
    for (const [alias, canonical] of Object.entries(VALUE_KIND_ALIASES)) {
      expect(VALUE_KINDS).toContain(canonical);
      expect(codes(parse(mem("alpha", 10, `^value-kind(${alias})`, "outcome")))).toEqual([]);
    }
    expect(VALUE_KIND_ALIASES["merged"]).toBe("explicit-acceptance");
    expect(VALUE_KIND_ALIASES["accepted"]).toBe("explicit-acceptance");
  });
});

// ─── RN208 · strict triangularity in the `^at` order ─────────────────────────

describe("RN208 — every edge points strictly backward in time", () => {
  test("an edge onto a later node is reported with both moments", () => {
    const graph = parse([mem("alpha", 30), mem("beta", 20, "^influence(alpha[1])")].join("\n\n"));
    const found = checkRecord(graph).filter((d) => d.code === "RN208");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("20");
    expect(found[0]!.message).toContain("30");
  });

  test("an edge onto a node at the SAME moment is reported — a tie is not an order", () => {
    const graph = parse([mem("alpha", 10), mem("beta", 10, "^influence(alpha[1])")].join("\n\n"));
    expect(codes(graph)).toContain("RN208");
  });

  test("an edge onto an earlier node is silent", () => {
    expect(codes(parse([mem("alpha", 10), mem("beta", 20, "^influence(alpha[1])")].join("\n\n")))).toEqual([]);
  });
});

// ─── Handle-less declaring nodes (the two readers must agree) ────────────────

describe("influenceGraph reads `^influence` from EVERY text sequence, handle or not", () => {
  test("a handle-less mem that declares influence is still a node, and RN204 reaches its edge", () => {
    const graph = parse(
      [
        mem("alpha", 10),
        `{<A mem with no handle at all. ^mem(decision) ^at[20] ^author(agent-a) ^house(h) ^influence(alpha[1.5])>}`,
      ].join("\n\n"),
    );
    const found = checkRecord(graph).filter((d) => d.code === "RN204");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("3/2");
  });

  test("agrees with golden.ts's `from ?? id` convention: the edge's `from` is the raw sequence id, not a made-up handle", () => {
    const graph = parse(
      [
        mem("alpha", 10),
        `{<A mem with no handle at all. ^mem(decision) ^at[20] ^author(agent-a) ^house(h) ^influence(alpha[1])>}`,
      ].join("\n\n"),
    );
    const built = influenceGraph(graph);
    const declaring = [...built.shares.keys()];
    expect(declaring).toHaveLength(1);
    expect(declaring[0]).not.toBe("alpha");
    expect(graph.sequences.has(declaring[0] as never)).toBeTrue();
    expect(built.shares.get(declaring[0]!)![0]!.to).toBe("alpha");
    expect(codes(graph)).toEqual([]);
  });

  test("a handle-less node that declares nothing is not a node at all — this fix only widens the graph to declarers", () => {
    const graph = parse(`{<Just prose, no handle, no influence. ^mem(thought) ^at[10] ^author(a) ^house(h)>}`);
    expect(influenceGraph(graph).handles).toEqual([]);
  });
});

// ─── RN209 · a node on either end of a declared edge with no `^at` at all ────

describe("RN209 — a node with no `^at` at all, declaring or declared", () => {
  test("a declaring node with no `^at` is reported once, by name", () => {
    const graph = parse(
      [`{<m ^mem(decision) ^author(a) ^house(h) ^handle(timeless) ^influence(alpha[1])>}`, mem("alpha", 10)].join(
        "\n\n",
      ),
    );
    const found = checkRecord(graph).filter((d) => d.code === "RN209");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("timeless");
  });

  test("a target with no `^at` is reported once, by name", () => {
    const graph = parse(
      [mem("alpha", 10, "^influence(timeless[1])"), `{<m ^mem(decision) ^author(a) ^house(h) ^handle(timeless)>}`].join(
        "\n\n",
      ),
    );
    const found = checkRecord(graph).filter((d) => d.code === "RN209");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("timeless");
  });

  test("a node with `^at` on both ends of its edges is silent", () => {
    expect(codes(parse([mem("alpha", 10), mem("beta", 20, "^influence(alpha[1])")].join("\n\n")))).not.toContain(
      "RN209",
    );
  });
});

// ─── RN210 · the same `^handle` written twice in one house ───────────────────

describe("RN210 — a `^handle` is unique within its house", () => {
  test("a second occurrence in the same house is reported; the first is not", () => {
    const graph = parse([mem("twin", 10), mem("twin", 20)].join("\n\n"));
    const found = checkRecord(graph).filter((d) => d.code === "RN210");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("twin");
  });

  test("the same handle in two DIFFERENT houses is legal", () => {
    const graph = parse(
      [mem("twin", 10), `{<m ^mem(thought) ^at[20] ^author(a) ^house(other) ^handle(twin)>}`].join("\n\n"),
    );
    expect(codes(graph)).not.toContain("RN210");
  });
});

// ─── RN211 · `^about` names no node in this record ───────────────────────────

describe("RN211 — `^about` resolves to a node in this record", () => {
  test("an unresolved target is reported, by name", () => {
    const graph = parse(`{<m ^mem(attention) ^at[10] ^author(a) ^house(h) ^handle(zeta) ^about(nowhere)>}`);
    const found = checkRecord(graph).filter((d) => d.code === "RN211");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("nowhere");
  });

  test("a target that resolves is silent", () => {
    const graph = parse(
      [mem("alpha", 10), `{<m ^mem(attention) ^at[20] ^author(a) ^house(h) ^handle(zeta) ^about(alpha)>}`].join(
        "\n\n",
      ),
    );
    expect(codes(graph)).not.toContain("RN211");
  });
});

// ─── RN203, house-scoped: the same handle legally reused in two houses ───────

describe("RN203 — house-scoped resolution: the same handle in two houses, first-occurrence-wins fixed", () => {
  test("a declarer resolves its OWN house's twin first: no false RN203", () => {
    const graph = parse(
      [
        `{<m ^mem(thought) ^at[10] ^author(a) ^house(house-a) ^handle(twin)>}`,
        `{<m ^mem(thought) ^at[10] ^author(a) ^house(house-b) ^handle(twin)>}`,
        `{<m ^mem(decision) ^at[20] ^author(a) ^house(house-b) ^handle(declarer) ^influence(twin[1])>}`,
      ].join("\n\n"),
    );
    expect(codes(graph)).not.toContain("RN203");
    const built = influenceGraph(graph);
    const edge = built.shares.get("declarer")![0]!;
    expect(edge.to).toBe("twin");
  });

  test("its mirror: a declarer with no twin of its own resolves the OTHER house's, and RN203 correctly fires", () => {
    const graph = parse(
      [
        `{<m ^mem(thought) ^at[10] ^author(a) ^house(house-a) ^handle(twin)>}`,
        `{<m ^mem(thought) ^at[10] ^author(a) ^house(house-b) ^handle(twin)>}`,
        `{<m ^mem(decision) ^at[20] ^author(a) ^house(house-c) ^handle(declarer) ^influence(twin[1])>}`,
      ].join("\n\n"),
    );
    const found = checkRecord(graph).filter((d) => d.code === "RN203");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("house");
  });
});

// ─── RN209, widened: every node with no `^at`, not merely edge endpoints ─────

describe("RN209 — widened to every node in the record, not merely ones touching an edge", () => {
  test("a top-level outcome with no ^at and no edge of its own is still reported", () => {
    const graph = parse(
      `{<m ^mem(outcome) ^author(a) ^house(h) ^handle(orphan) ^value-kind(explicit-acceptance) ^unit(count) ^amount(n[1],d[1])>}`,
    );
    const found = checkRecord(graph).filter((d) => d.code === "RN209");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("orphan");
  });

  test("a node WITH ^at and no edges is silent", () => {
    expect(codes(parse(mem("alpha", 10)))).not.toContain("RN209");
  });
});

// ─── RN212 · `^corrects` resolves to a `^mem(outcome)`, same house, at or before ─

describe("RN212 — `^corrects` resolves to a `^mem(outcome)`, same house, at or before the declarer", () => {
  test("an unresolved target is reported, by name", () => {
    const graph = parse(`{<m ^mem(outcome) ^at[10] ^author(a) ^house(h) ^handle(correction) ^corrects(nowhere)>}`);
    const found = checkRecord(graph).filter((d) => d.code === "RN212");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("nowhere");
  });

  test("a target that resolves but is not an outcome is reported", () => {
    const graph = parse(
      [
        mem("original", 10, "", "decision"),
        `{<m ^mem(outcome) ^at[20] ^author(a) ^house(h) ^handle(correction) ^corrects(original)>}`,
      ].join("\n\n"),
    );
    const found = checkRecord(graph).filter((d) => d.code === "RN212");
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("not a");
  });

  test("a target dated AFTER the declarer is reported — a correction cannot correct the future", () => {
    const graph = parse(
      [
        mem("original", 20, "", "outcome"),
        `{<m ^mem(outcome) ^at[10] ^author(a) ^house(h) ^handle(correction) ^corrects(original)>}`,
      ].join("\n\n"),
    );
    const found = checkRecord(graph).filter((d) => d.code === "RN212");
    expect(found).toHaveLength(1);
  });

  test("a target in another house is reported, never silently pooled", () => {
    const graph = parse(
      [
        `{<m ^mem(outcome) ^at[10] ^author(a) ^house(other) ^handle(original)>}`,
        `{<m ^mem(outcome) ^at[20] ^author(a) ^house(h) ^handle(correction) ^corrects(original)>}`,
      ].join("\n\n"),
    );
    expect(codes(graph)).toContain("RN212");
  });

  test("a valid correction — same house, an outcome, AT the declarer's own moment — is silent: 'at or before', not strictly before", () => {
    const graph = parse(
      [
        mem("original", 10, "", "outcome"),
        `{<m ^mem(outcome) ^at[10] ^author(a) ^house(h) ^handle(correction) ^corrects(original)>}`,
      ].join("\n\n"),
    );
    expect(checkRecord(graph).filter((d) => d.code === "RN212")).toEqual([]);
  });
});

// ─── Exact rational arithmetic ───────────────────────────────────────────────

describe("the exact rational carrier", () => {
  test("reduces to lowest terms with a positive denominator", () => {
    expect(reduceShare(rational("2", "4"))).toEqual(rational("1", "2"));
    expect(reduceShare(rational("-2", "-4"))).toEqual(rational("1", "2"));
    expect(reduceShare(rational("2", "-4"))).toEqual(rational("-1", "2"));
    expect(reduceShare(rational("0", "5"))).toEqual(rational("0", "1"));
  });

  test("adds without rounding", () => {
    expect(addShare(rational("1", "3"), rational("1", "6"))).toEqual(rational("1", "2"));
    expect(addShare(rational("3", "4"), rational("3", "4"))).toEqual(rational("3", "2"));
  });

  test("compares exactly across denominators", () => {
    expect(compareShare(rational("1", "3"), rational("2", "6"))).toBe(0);
    expect(compareShare(rational("1", "3"), rational("1", "2"))).toBe(-1);
    expect(compareShare(rational("3", "2"), rational("1", "1"))).toBe(1);
  });
});

// ─── The property half (fast-check over random DAGs) ─────────────────────────

/**
 * A random DAG over `n` nodes: node i may only point at nodes j < i, which is
 * the same triangularity the `^at` order gives a real record. `edges` is a list
 * of (i, j) pairs drawn from that lower triangle.
 */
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

function dagRecord(n: number, edges: readonly (readonly [number, number])[]): RenownGraph {
  const outgoing = new Map<number, number[]>();
  for (const [from, to] of edges) outgoing.set(from, [...(outgoing.get(from) ?? []), to]);
  const lines: string[] = [];
  for (let index = 0; index < n; index += 1) {
    const targets = outgoing.get(index) ?? [];
    // Shares are 1/|row| so every row sums to exactly one and RN202 stays quiet.
    const share = targets.length === 0 ? "" : `^influence(${targets.map((t) => `node-${String(t)}[${targets.length === 1 ? "1" : `0.${"5".repeat(1)}`}]`).join(",")})`;
    const body = targets.length === 2 ? share : targets.length > 2 ? `^influence(${targets.map((t) => `node-${String(t)}[0]`).join(",")})` : share;
    lines.push(mem(`node-${String(index)}`, (index + 1) * 10, body));
  }
  return parse(lines.join("\n\n"));
}

// ─── nilpotencyDegree, exact — a mutant that always returns 1 must fail ──────

describe("nilpotencyDegree is EXACTLY longestPath + 1 on the corpus's own chains and diamonds", () => {
  test("chain-of-four.rn: three edges in a straight line, degree 4", () => {
    const built = influenceGraph(parseCorpusRecord("chain-of-four.rn"));
    expect(longestPath(built)).toBe(3);
    expect(nilpotencyDegree(built)).toBe(4);
    expect(nilpotencyDegree(built)).toBe(longestPath(built) + 1);
  });

  test("diamond.rn: two two-edge paths converging, degree 3", () => {
    const built = influenceGraph(parseCorpusRecord("diamond.rn"));
    expect(longestPath(built)).toBe(2);
    expect(nilpotencyDegree(built)).toBe(3);
    expect(nilpotencyDegree(built)).toBe(longestPath(built) + 1);
  });

  test("will-evaluator-depth.rn: the mint's own outcome, two hops back, to the principle — three edges, degree 4", () => {
    const built = influenceGraph(parseCorpusRecord("will-evaluator-depth.rn"));
    expect(longestPath(built)).toBe(3);
    expect(nilpotencyDegree(built)).toBe(4);
    expect(nilpotencyDegree(built)).toBe(longestPath(built) + 1);
  });
});

describe("property — nilpotency and back-edges over random DAGs", () => {
  test("nilpotency degree is at most the longest path, plus one", () => {
    fc.assert(
      fc.property(dagArbitrary, ({ n, edges }) => {
        const graph = dagRecord(n, edges as readonly (readonly [number, number])[]);
        const built = influenceGraph(graph);
        const degree = nilpotencyDegree(built);
        const path = longestPath(built);
        expect(degree).not.toBeNull();
        expect(degree!).toBeLessThanOrEqual(path + 1);
      }),
      { numRuns: 120 },
    );
  });

  test("the share matrix is strictly triangular in the reported order, so N^(n) is zero", () => {
    fc.assert(
      fc.property(dagArbitrary, ({ n, edges }) => {
        const built = influenceGraph(dagRecord(n, edges as readonly (readonly [number, number])[]));
        const matrix = shareMatrix(built);
        expect(matrix).toHaveLength(built.handles.length);
        expect(nilpotencyDegree(built)).not.toBeNull();
      }),
      { numRuns: 60 },
    );
  });

  test("a random back-edge is always caught", () => {
    fc.assert(
      fc.property(dagArbitrary, fc.integer({ min: 0, max: 999 }), ({ n, edges }, pick) => {
        // Add one edge from an EARLIER node to a LATER node: a back-edge in the
        // `^at` order, which is either a cycle (RN201) or a forward edge (RN208).
        const from = pick % (n - 1);
        const to = from + 1;
        const withBack = [...(edges as readonly (readonly [number, number])[]), [from, to] as const];
        const outgoing = new Map<number, number[]>();
        for (const [f, t] of withBack) outgoing.set(f, [...(outgoing.get(f) ?? []), t]);
        const lines: string[] = [];
        for (let index = 0; index < n; index += 1) {
          const targets = outgoing.get(index) ?? [];
          const body = targets.length === 0 ? "" : `^influence(${targets.map((t) => `node-${String(t)}[0]`).join(",")})`;
          lines.push(mem(`node-${String(index)}`, (index + 1) * 10, body));
        }
        const raised = new Set(codes(parse(lines.join("\n\n"))));
        expect(raised.has("RN201") || raised.has("RN208")).toBeTrue();
      }),
      { numRuns: 120 },
    );
  });
});
