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
} from "./harness.ts";
import { deriveGolden, goldenBytes, influenceEdges, recordNodes } from "./golden.ts";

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
    const sum = edges.reduce((total, edge) => total + Number(edge.share), 0);
    expect(edges.length).toBeGreaterThan(1);
    expect(sum).toBeLessThan(1);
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
