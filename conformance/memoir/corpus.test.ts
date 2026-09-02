/**
 * T1.2 — the conformance corpus of records.
 *
 * {<Contract: plans/PLAN_arc-hue-one-substrate_20260902.rn §P1 T1.2 under
 * [ADR-0048]. done-when: every record parses with `renown check`; goldens are
 * byte-stable across two runs; the re-expressed will fixtures round-trip to the
 * same event list the fleet tests consume today. mutation: reorder two `^at`
 * values so an influence edge points forward in time — the corpus test must
 * fail. ^contract ^t1-2>}
 *
 * {<The manifest below is the corpus, and it is exhaustive in both directions:
 * a record on disk that is not in the manifest fails, and a manifest entry with
 * no record fails. A corpus that can silently lose a fixture is not a
 * conformance corpus. ^rule ^exhaustive>}
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

import {
  RECORDS_DIR,
  GOLDENS_DIR,
  ADVERSARIAL_DIR,
  parseRecordFile,
  parseDiagnostics,
  indexHermetic,
  metaTree,
  writtenTags,
  type RenownGraph,
  type SequenceId,
} from "./harness.ts";
import { deriveGolden, goldenBytes, influenceEdges, recordNodes } from "./golden.ts";
import {
  influenceGraph,
  formatShare,
  shareFromDecimal,
  addShare,
  compareShare,
  ONE_SHARE,
  ZERO_SHARE,
} from "../../packages/renown-algebra/src/index.ts";

/**
 * The corpus, in the order the plan names it: the five synthetic shapes first,
 * then the existing will fixtures re-expressed event for event.
 */
const CORPUS: readonly string[] = [
  "one-agent.rn",
  "outcome-two-influences.rn",
  "leakage.rn",
  "diamond.rn",
  "chain-of-four.rn",
  "will-evaluation-example.rn",
  "will-tide-conservation.rn",
  "will-tide-contact-sheet.rn",
  "will-tide-attention-pool.rn",
  "will-attention-pools.rn",
  "will-house-ledger.rn",
  "will-evaluator-backward.rn",
  "will-evaluator-depth.rn",
  "will-evaluator-correction.rn",
];

/** The five that re-express a fleet suite, and the suite each one answers to. */
const RE_EXPRESSED: Readonly<Record<string, string>> = {
  "will-evaluation-example.rn": "fleet/examples/will/evaluation.json",
  "will-tide-conservation.rn": "fleet/test/will-tide.test.ts",
  "will-tide-contact-sheet.rn": "fleet/test/will-tide.test.ts",
  "will-tide-attention-pool.rn": "fleet/test/will-tide.test.ts",
  "will-attention-pools.rn": "fleet/test/will-attention.test.ts",
  "will-house-ledger.rn": "fleet/test/will-house-ledger.test.ts",
  "will-evaluator-backward.rn": "fleet/test/will-evaluator.test.ts",
  "will-evaluator-depth.rn": "fleet/test/will-evaluator.test.ts",
  "will-evaluator-correction.rn": "fleet/test/will-evaluator.test.ts",
};

const documentIdOf = (name: string): string => `records/${name}`;
const goldenPathOf = (name: string): string => join(GOLDENS_DIR, `${name.replace(/\.rn$/, "")}.json`);

describe("T1.2 — the corpus is exactly the manifest", () => {
  test("every manifest entry exists on disk", () => {
    for (const name of CORPUS) expect(existsSync(join(RECORDS_DIR, name))).toBeTrue();
  });

  test("every record on disk is in the manifest", () => {
    const onDisk = readdirSync(RECORDS_DIR).filter((entry) => entry.endsWith(".rn")).sort();
    expect(onDisk).toEqual([...CORPUS].sort());
  });

  test("every re-expressed record names the fleet fixture it re-expresses", () => {
    for (const [name, source] of Object.entries(RE_EXPRESSED)) {
      expect(CORPUS).toContain(name);
      expect(readFileSync(join(RECORDS_DIR, name), "utf8")).toContain(source);
    }
  });
});

describe("T1.2 — every record parses", () => {
  for (const name of CORPUS) {
    test(`${name} parses with no diagnostic and no lint`, () => {
      const source = readFileSync(join(RECORDS_DIR, name), "utf8");
      expect(source.startsWith("#!renown/1.1\n")).toBeTrue();
      expect(parseDiagnostics(source, documentIdOf(name))).toEqual([]);
    });
  }

  test("the whole records corpus indexes clean against its own declarations", () => {
    const indexed = indexHermetic(RECORDS_DIR);
    expect(indexed.diagnostics).toEqual([]);
    expect(indexed.ok).toBeTrue();
  });
});

describe("T1.2 — the goldens", () => {
  for (const name of CORPUS) {
    test(`${name} re-derives its golden byte for byte`, () => {
      const graph = parseRecordFile(join(RECORDS_DIR, name), documentIdOf(name));
      const derived = goldenBytes(deriveGolden(graph, documentIdOf(name)));
      expect(derived).toBe(readFileSync(goldenPathOf(name), "utf8"));
    });
  }

  test("a second derivation of every golden agrees with the first (byte stability)", () => {
    for (const name of CORPUS) {
      const path = join(RECORDS_DIR, name);
      const first = goldenBytes(deriveGolden(parseRecordFile(path, documentIdOf(name)), documentIdOf(name)));
      const second = goldenBytes(deriveGolden(parseRecordFile(path, documentIdOf(name)), documentIdOf(name)));
      expect(second).toBe(first);
    }
  });

  test("no golden embeds an absolute path", () => {
    for (const name of CORPUS) {
      expect(readFileSync(goldenPathOf(name), "utf8")).not.toContain("/Users/");
    }
  });

  test("the goldens directory holds exactly one golden per record", () => {
    const onDisk = readdirSync(GOLDENS_DIR).filter((entry) => entry.endsWith(".json")).sort();
    expect(onDisk).toEqual(CORPUS.map((name) => `${name.replace(/\.rn$/, "")}.json`).sort());
  });
});

describe("T1.2 — the shapes the plan asks the corpus to contain", () => {
  function nodesOf(name: string): ReturnType<typeof recordNodes> {
    return recordNodes(parseRecordFile(join(RECORDS_DIR, name), documentIdOf(name)));
  }
  function edgesOf(name: string): ReturnType<typeof influenceEdges> {
    return influenceEdges(parseRecordFile(join(RECORDS_DIR, name), documentIdOf(name)));
  }

  test("one-agent: thoughts, decisions, results, two moirs on one mem, and a reflection beneath a moir", () => {
    const graph = parseRecordFile(join(RECORDS_DIR, "one-agent.rn"), documentIdOf("one-agent.rn"));
    const nodes = recordNodes(graph);
    const kinds = nodes.map((node) => node.kind);
    expect(kinds).toContain("thought");
    expect(kinds).toContain("decision");
    expect(kinds).toContain("result");
    expect(kinds.filter((kind) => kind === "moir").length).toBeGreaterThanOrEqual(3);
    // Two moirs share one mem as their parent sequence, and one moir nests
    // inside another (the reflection beneath the lesson).
    const bySequence = new Map(nodes.map((node) => [node.sequence, node]));
    const moirs = nodes.filter((node) => node.kind === "moir");
    const parents = moirs.map((moir) => graph.sequences.get(moir.sequence)!.sequence[0]!);
    const memParents = parents.filter((parent) => bySequence.get(parent)?.kind !== "moir");
    expect(new Set(memParents).size).toBeLessThan(memParents.length); // two moirs, one mem
    expect(parents.some((parent) => bySequence.get(parent)?.kind === "moir")).toBeTrue(); // a reflection
  });

  test("outcome-two-influences: one confirmed outcome, two edges, shares summing to exactly one", () => {
    const edges = edgesOf("outcome-two-influences.rn");
    expect(edges).toHaveLength(2);
    expect(edges.map((edge) => edge.share).sort()).toEqual(["0.25", "0.75"]);
    expect(nodesOf("outcome-two-influences.rn").filter((node) => node.kind === "outcome")).toHaveLength(1);
  });

  test("leakage: the shares of one row sum below one", () => {
    const edges = edgesOf("leakage.rn");
    const sum = edges.reduce((total, edge) => (edge.share === null ? total : addShare(total, shareFromDecimal(edge.share))), ZERO_SHARE);
    expect(edges.length).toBeGreaterThan(1);
    expect(compareShare(sum, ONE_SHARE)).toBeLessThan(0);
  });

  test("diamond: two decisions declare the same moir", () => {
    const edges = edgesOf("diamond.rn");
    const targets = edges.map((edge) => edge.to);
    const shared = targets.filter((target, index) => targets.indexOf(target) !== index);
    expect(shared.length).toBeGreaterThan(0);
    expect(new Set(edges.filter((edge) => shared.includes(edge.to)).map((edge) => edge.from)).size).toBe(2);
  });

  test("chain-of-four: four nodes, three edges, each pointing at the one before it", () => {
    const edges = edgesOf("chain-of-four.rn");
    expect(edges).toHaveLength(3);
    expect(nodesOf("chain-of-four.rn")).toHaveLength(4);
    expect(edges.map((edge) => `${edge.from}->${edge.to}`)).toEqual([
      "chain-two->chain-one",
      "chain-three->chain-two",
      "chain-four->chain-three",
    ]);
  });
});

describe("T1.2 — every influence edge points strictly backward in time", () => {
  test("no record in the corpus declares influence on a node at or after its own `^at`", () => {
    const offenders: string[] = [];
    for (const name of CORPUS) {
      const graph = parseRecordFile(join(RECORDS_DIR, name), documentIdOf(name));
      const at = new Map(recordNodes(graph).map((node) => [node.handle, node.at]));
      for (const edge of influenceEdges(graph)) {
        const from = at.get(edge.from);
        const to = at.get(edge.to);
        if (from === null || from === undefined || to === null || to === undefined) continue;
        if (BigInt(to) >= BigInt(from)) offenders.push(`${name}: ${edge.from}(${from}) -> ${edge.to}(${to})`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("T1.2 — the adversarial corpus is separate and complete", () => {
  const ADVERSARIAL: readonly string[] = [
    "share-above-one.rn",
    "reserved-will.rn",
    "influence-cycle.rn",
    "forward-edge.rn",
    "row-sum-above-one.rn",
    "unresolved-target.rn",
    "undeclared-share-above-one.rn",
    "unknown-mem-kind.rn",
    "unknown-value-kind.rn",
    "at-missing.rn",
    "duplicate-handle.rn",
    "unresolved-about.rn",
    "corrects-unresolved.rn",
  ];

  test("every adversarial fixture exists and is exactly the manifest", () => {
    const onDisk = readdirSync(ADVERSARIAL_DIR).filter((entry) => entry.endsWith(".rn")).sort();
    expect(onDisk).toEqual([...ADVERSARIAL].sort());
  });

  test("every adversarial fixture still PARSES — it is the declarations and the invariants that reject it", () => {
    for (const name of ADVERSARIAL) {
      expect(parseDiagnostics(readFileSync(join(ADVERSARIAL_DIR, name), "utf8"), `adversarial/${name}`)).toEqual([]);
    }
  });

  test("the two registry-level fixtures fail RN006 and the rest index clean", () => {
    const indexed = indexHermetic(ADVERSARIAL_DIR);
    expect(indexed.failedPaths.map((path) => path.split("/").pop()).sort()).toEqual([
      "reserved-will.rn",
      "share-above-one.rn",
    ]);
    expect([...new Set(indexed.diagnostics.map((entry) => entry.diagnostic.code))]).toEqual(["RN006"]);
  });
});

// --- T1.2 amendment: the re-expressed records round-trip to the fleet's own event list ---
//
// {<Fixed after the Fable BLOCK: T1.2's third done-when -- "the re-expressed
// will fixtures round-trip to the same event list the fleet tests consume
// today" -- was neither tested nor true. This derives each re-expressed
// record's own event list off the shipped parser and `influenceGraph` (never
// off the golden, which the deriver itself produced) and deep-compares it
// against a hand-transcribed table read from the fleet source each record
// names in RE_EXPRESSED. Two tables per record: EVENTS -- every `outcome`,
// `like` or `attention` node's (handle, kind, value-kind, unit, amount, `^at`)
// -- and INFLUENCES -- every `^influence` edge in the record as a (from, to,
// share) triple, `decision` nodes included, since a declaration is an act
// even when it carries no value of its own. ^contract ^t1-2 ^round-trip>}

interface RoundTripEvent {
  readonly handle: string;
  readonly kind: string | null;
  readonly valueKind: string | null;
  readonly unit: string | null;
  readonly amount: { readonly n: string; readonly d: string } | null;
  readonly at: string | null;
}

interface RoundTripInfluence {
  readonly from: string;
  readonly to: string;
  readonly share: string | null;
}

interface RoundTrip {
  readonly events: readonly RoundTripEvent[];
  readonly influences: readonly RoundTripInfluence[];
}

/** The single meta-rag name under `^<rag>(<name>)` written on `sequence`, or `null`. */
function soleMeta(graph: RenownGraph, sequence: SequenceId, rag: string): string | null {
  for (const pair of writtenTags(graph, sequence)) {
    if (pair.name !== rag) continue;
    return metaTree(graph, pair.occurrence).children[0]?.name ?? null;
  }
  return null;
}

/** `^amount(n[..],d[..])`'s two meta-tags, read as the literal digits written -- never reduced. */
function amountOf(graph: RenownGraph, sequence: SequenceId): { readonly n: string; readonly d: string } | null {
  for (const pair of writtenTags(graph, sequence)) {
    if (pair.name !== "amount") continue;
    const tree = metaTree(graph, pair.occurrence);
    const n = tree.children.find((child) => child.name === "n")?.modifier;
    const d = tree.children.find((child) => child.name === "d")?.modifier;
    if (n === null || n === undefined || n.kind !== "scalar" || d === null || d === undefined || d.kind !== "scalar") return null;
    return { n: n.value, d: d.value };
  }
  return null;
}

/** Only these three kinds carry a value the fleet's own event stream produced; `decision` never does. */
const VALUE_EVENT_KINDS: ReadonlySet<string> = new Set(["outcome", "like", "attention"]);

function deriveRoundTrip(graph: RenownGraph): RoundTrip {
  const built = influenceGraph(graph);

  const events: RoundTripEvent[] = [];
  for (const handle of built.handles) {
    const node = built.nodes.get(handle);
    if (node === undefined || node.kind === null || !VALUE_EVENT_KINDS.has(node.kind)) continue;
    events.push({
      handle,
      kind: node.kind,
      valueKind: soleMeta(graph, node.sequence, "value-kind"),
      unit: soleMeta(graph, node.sequence, "unit"),
      amount: amountOf(graph, node.sequence),
      at: node.at,
    });
  }
  events.sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));

  const influences: RoundTripInfluence[] = [];
  for (const [from, edges] of built.shares) {
    for (const edge of edges) influences.push({ from, to: edge.to, share: edge.share === null ? null : formatShare(edge.share) });
  }
  influences.sort((a, b) => {
    const left = `${a.from} ${a.to}`;
    const right = `${b.from} ${b.to}`;
    return left < right ? -1 : left > right ? 1 : 0;
  });

  return { events, influences };
}

/**
 * Every re-expressed record's expected event list, hand-transcribed from the
 * fleet source RE_EXPRESSED names for it -- `fleet/examples/will/evaluation.json`
 * read directly as data, the `.test.ts` fixtures read as source since their
 * `valueEvent`/`influenceEvent`/`attentionEvent` builders are local to each
 * test file and export nothing importable. Every row below cites the fleet
 * call it comes from.
 */
const EXPECTED_ROUND_TRIP: Readonly<Record<string, RoundTrip>> = {
  // fleet/examples/will/evaluation.json: influence:will-example (work:will-example -> b-and-w-thinking,
  // materiality primary/weight 4, one otherInfluences entry "WCAG 2.2 -- ..."), value:will-example
  // (work:will-example, realized-net-revenue, 10 usd). attributionWeights (fleet/src/will/evaluator.ts)
  // puts materialityWeights.supporting (1) into the denominator once per DISTINCT otherInfluences string,
  // so the declared share is 4 / (4 + 1) = 4/5, not the whole. WillValueEvent has no influence field of
  // its own, so epsilon carries ^about(work-will-example) alone -- no ^influence pass-through edge.
  "will-evaluation-example.rn": {
    events: [
      { handle: "epsilon", kind: "outcome", valueKind: "realized-net-revenue", unit: "usd", amount: { n: "10", d: "1" }, at: "1787133720" },
    ],
    influences: [{ from: "work-will-example", to: "b-and-w-thinking", share: "4/5" }],
  },

  // fleet/test/will-tide.test.ts "conservation": valueEvent(1, 10:00, work:a, explicit-acceptance, count, 1/1),
  // influence(1, 11:00, work:a -> principle), valueEvent(2, next-window 10:00, work:a, explicit-acceptance, count, 1/1).
  "will-tide-conservation.rn": {
    events: [
      { handle: "work-a", kind: "outcome", valueKind: "explicit-acceptance", unit: "count", amount: { n: "1", d: "1" }, at: "1787133600" },
      { handle: "work-a-second", kind: "outcome", valueKind: "explicit-acceptance", unit: "count", amount: { n: "1", d: "1" }, at: "1787220000" },
    ],
    influences: [{ from: "work-a", to: "renown-first-search", share: "1" }],
  },

  // fleet/test/will-tide.test.ts "contact sheet": valueEvent(1, 10:00, work:a, explicit-acceptance, count, 1/1),
  // valueEvent(2, 11:00, work:liked, unit "like", kind still explicit-acceptance since unmodified). No influence().
  "will-tide-contact-sheet.rn": {
    events: [
      { handle: "work-a", kind: "outcome", valueKind: "explicit-acceptance", unit: "count", amount: { n: "1", d: "1" }, at: "1787133600" },
      { handle: "work-liked", kind: "like", valueKind: null, unit: null, amount: null, at: "1787137200" },
    ],
    influences: [],
  },

  // fleet/test/will-tide.test.ts "attention pool": influence(1, 08:00, work:a -> principle),
  // attentionEvent(1, 09:00, work:a), attentionEvent(2, 10:00, work:a),
  // valueEvent(2, 12:00, work:a, unit accepted-merge, kind explicit-acceptance).
  "will-tide-attention-pool.rn": {
    events: [
      { handle: "epsilon", kind: "outcome", valueKind: "explicit-acceptance", unit: "accepted-merge", amount: { n: "1", d: "1" }, at: "1787140800" },
      { handle: "eta", kind: "attention", valueKind: null, unit: null, amount: null, at: "1787133600" },
      { handle: "zeta", kind: "attention", valueKind: null, unit: null, amount: null, at: "1787130000" },
    ],
    // epsilon (the outcome) carries ^about(work-a) alone -- WillValueEvent has no influence field.
    influences: [{ from: "work-a", to: "renown-first-search", share: "1" }],
  },

  // fleet/test/will-attention.test.ts "sums r^3 once per attention event within the window, per work":
  // attentionEvent(work:a, 10:00), attentionEvent(work:a, 11:00), attentionEvent(work:b, 12:00). No value/influence events.
  "will-attention-pools.rn": {
    events: [
      { handle: "eta", kind: "attention", valueKind: null, unit: null, amount: null, at: "1787223600" },
      { handle: "theta", kind: "attention", valueKind: null, unit: null, amount: null, at: "1787227200" },
      { handle: "zeta", kind: "attention", valueKind: null, unit: null, amount: null, at: "1787220000" },
    ],
    influences: [],
  },

  // fleet/test/will-house-ledger.test.ts SARTHAK_ONE_LOG + URSA2_LOG: v1 (view), l1 (like, stored as
  // explicit-acceptance/unit like), o1 (outcome, subscription/subscription), "not even json" (malformed,
  // no node), o2 (outcome, kind rsvp, unit "like" -- `parseLine` rejects every outcome with unit "like",
  // so this is the fixture's SECOND malformed line, also no node: report.sites[0] is
  // { views: 1, likes: 1, outcomes: 1, malformedLines: 2 }), v2 (view). Neither the like nor the surviving
  // outcome declares influence -- both merely name the work they touch with `^about`, since neither a
  // WillValueEvent nor the like's own event carries an influence field of its own; the views do not even
  // carry ^about (they are anonymous, per attention.ts's own rule).
  "will-house-ledger.rn": {
    events: [
      { handle: "epsilon", kind: "outcome", valueKind: "subscription", unit: "subscription", amount: { n: "1", d: "1" }, at: "1788171000" },
      { handle: "eta", kind: "like", valueKind: null, unit: null, amount: null, at: "1788170700" },
      { handle: "gamma", kind: "attention", valueKind: null, unit: null, amount: null, at: "1788174000" },
      { handle: "zeta", kind: "attention", valueKind: null, unit: null, amount: null, at: "1788170400" },
    ],
    influences: [],
  },

  // fleet/test/will-evaluator.test.ts "propagates later work backward": valueEvent(later, default 10 usd
  // realized-net-revenue, 10:00), influenceEvent(later -> earlier, 10:01), influenceEvent(earlier -> principle, 10:01).
  "will-evaluator-backward.rn": {
    events: [
      { handle: "work-later", kind: "outcome", valueKind: "realized-net-revenue", unit: "usd", amount: { n: "10", d: "1" }, at: "1787133600" },
    ],
    influences: [
      { from: "work-earlier", to: "b-and-w-thinking", share: "1" },
      { from: "work-later", to: "work-earlier", share: "1" },
    ],
  },

  // fleet/test/will-evaluator.test.ts "caps ... and enforces the configured hop depth": valueEvent(third, 100,
  // 10:00), influenceEvent(third -> second, 10:01), influenceEvent(second -> first, 10:01),
  // influenceEvent(first -> principle, 10:01).
  "will-evaluator-depth.rn": {
    events: [
      { handle: "work-third", kind: "outcome", valueKind: "realized-net-revenue", unit: "usd", amount: { n: "100", d: "1" }, at: "1787133600" },
    ],
    influences: [
      { from: "work-first", to: "b-and-w-thinking", share: "1" },
      { from: "work-second", to: "work-first", share: "1" },
      { from: "work-third", to: "work-second", share: "1" },
    ],
  },

  // fleet/test/will-evaluator.test.ts "corrections preserve provenance ... reversals cannot erase the source
  // seed": original valueEvent(work:corrected, 10, 10:00), correction valueEvent(work:corrected, 4, sequence 2,
  // correctsEventId original, 10:00 -- observedAt unmodified), influenceEvent(work:corrected -> principle, 10:01),
  // refund valueEvent(work:corrected, 100, kind "refund", 10:00 -- observedAt and unit unmodified). The correction
  // and the refund never override `kind`/`observedAt` except the refund's own `kind: "refund"`.
  "will-evaluator-correction.rn": {
    events: [
      { handle: "gamma", kind: "outcome", valueKind: "refund", unit: "usd", amount: { n: "100", d: "1" }, at: "1787133600" },
      { handle: "theta", kind: "outcome", valueKind: "realized-net-revenue", unit: "usd", amount: { n: "4", d: "1" }, at: "1787133600" },
      { handle: "work-corrected", kind: "outcome", valueKind: "realized-net-revenue", unit: "usd", amount: { n: "10", d: "1" }, at: "1787133600" },
    ],
    influences: [{ from: "work-corrected", to: "b-and-w-thinking", share: "1" }],
  },
};

describe("T1.2 amendment -- the re-expressed records round-trip to the fleet's own event list", () => {
  test("EXPECTED_ROUND_TRIP covers every RE_EXPRESSED record, by name, with no leftovers", () => {
    expect(Object.keys(EXPECTED_ROUND_TRIP).sort()).toEqual(Object.keys(RE_EXPRESSED).sort());
  });

  for (const [name, source] of Object.entries(RE_EXPRESSED)) {
    const expected = EXPECTED_ROUND_TRIP[name];
    test(`${name} (${source}) derives the same event list as the fleet source`, () => {
      if (expected === undefined) throw new Error(`${name} is excluded from the round-trip table with no expectation on file`);
      const graph = parseRecordFile(join(RECORDS_DIR, name), `records/${name}`);
      expect(deriveRoundTrip(graph)).toEqual(expected);
    });
  }
});
