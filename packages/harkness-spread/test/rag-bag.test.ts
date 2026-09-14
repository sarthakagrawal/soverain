import { describe, expect, test } from "bun:test";
import { DEFAULT_FLOOR } from "@soverain/harkness-protocol/spread";
import { bagWeights, charNgramVector, cosine } from "@soverain/renown-embed";
import {
  bagVector,
  defaultRagBagManifest,
  emptyRegistryEnvironment,
  ragBagChannel,
  ragBagFromNames,
  ragBagIdentity,
  type VersionRagBag,
} from "../src/rag-bag.js";
import { fromFloat, quantize, toFloat } from "../src/rational.js";

const MANIFEST = defaultRagBagManifest();
const ENVIRONMENT = emptyRegistryEnvironment();

function version(label: string, names: readonly string[]): VersionRagBag {
  return { label, pairs: ragBagFromNames(label, names) };
}

const ARGUES = ["fact", "judgment", "confidence", "source"];
const CLOSE = ["fact", "judgment", "confidence", "source", "quote"];
const FAR = ["risk", "cost", "outcome", "workflow"];

describe("the channel is wired to renown-embed and not reimplemented", () => {
  test("the default manifest is parsed through renown-embed's own frozen schema", () => {
    expect(MANIFEST.adapter).toBe("renown-embed/1");
    expect(MANIFEST.model.id).toBe("soverain-char-ngram");
    expect(MANIFEST.model.dim).toBe(256);
    expect(MANIFEST.weights.default).toBe("presence");
    expect(MANIFEST.meta_trees).toBe("ignore");
    expect(MANIFEST.fusion).toBe("rrf");
  });

  test("the bag vector is exactly omega's weighted atoms through renown-embed's embedder", () => {
    const pairs = ragBagFromNames("v", ["fact", "fact", "judgment"]);
    const weighted = bagWeights(pairs, MANIFEST, ENVIRONMENT);
    expect(weighted.map((w) => w.weight)).toEqual([1, 1, 1]);
    const expected = new Float64Array(MANIFEST.model.dim);
    for (const { atom, weight } of [...weighted].sort((l, r) => (l.atom < r.atom ? -1 : l.atom > r.atom ? 1 : 0))) {
      const vector = charNgramVector(atom, MANIFEST.model.dim);
      for (let i = 0; i < expected.length; i += 1) expected[i] = expected[i]! + weight * vector[i]!;
    }
    expect([...bagVector(pairs, MANIFEST, ENVIRONMENT)]).toEqual([...expected]);
  });

  test("repeats count, as omega pins them to — a rag twice is not a rag once", () => {
    const once = bagVector(ragBagFromNames("v", ["fact"]), MANIFEST, ENVIRONMENT);
    const twice = bagVector(ragBagFromNames("v", ["fact", "fact"]), MANIFEST, ENVIRONMENT);
    expect([...twice]).not.toEqual([...once]);
    // Same direction, twice the length: the cosine is one, the norm is not.
    expect(cosine(once, twice)).toBeCloseTo(1, 12);
  });

  test("the published distance is one minus the cosine, quantized", () => {
    const result = ragBagChannel([version("v0", ARGUES), version("v1", CLOSE)]);
    const raw = 1 - result.pairs[0]!.cosine;
    expect(result.pairs[0]!.distance).toBe(toFloat(quantize(fromFloat(raw), 9)));
  });
});

describe("the sign runs the other way from near-atoms", () => {
  test("identical rag multisets are zero apart and do not meet the floor", () => {
    const result = ragBagChannel([version("v0", ARGUES), version("v1", ARGUES)]);
    expect(result.report.minimum).toBe(0);
    expect(result.report.met).toBe(false);
    expect(result.report.availability).toBe("computed");
  });

  test("disjoint rag multisets are one apart and meet the floor", () => {
    const result = ragBagChannel([version("v0", ARGUES), version("v1", FAR)]);
    expect(result.report.minimum).toBe(1);
    expect(result.report.met).toBe(true);
  });

  test("the report says out loud that this is a floor and not a measure", () => {
    const result = ragBagChannel([version("v0", ARGUES), version("v1", FAR)]);
    expect(result.report.note).toContain("FLOOR on divergence and not a measure of it");
    expect(result.report.note).toContain("never the mean");
  });

  test("the method identity records the inversion relative to its origin", () => {
    const identity = ragBagIdentity(MANIFEST, ENVIRONMENT);
    expect(identity.channel).toBe("ragBag");
    expect(identity.version).toBe("ragBag/1");
    expect(identity.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(identity.digest).toBe("6a1db273f9f553a692cc12650f12c12d626ed47671f0e91cc1a584f2b87944aa");
  });

  test("a different manifest is a different method, so the numbers are never silently mixed", () => {
    const other = { ...MANIFEST, model: { ...MANIFEST.model, dim: 512 } };
    expect(ragBagIdentity(other, ENVIRONMENT).digest).not.toBe(ragBagIdentity(MANIFEST, ENVIRONMENT).digest);
  });
});

describe("witnesses point at the rags that moved the number", () => {
  test("a rag present in one version and absent in the other is named", () => {
    const result = ragBagChannel([version("v0", ARGUES), version("v1", CLOSE)]);
    const witnesses = result.pairs[0]!.witnesses.join("\n");
    expect(witnesses).toContain("only in v1: ^quote ×1");
    expect(witnesses).toContain("basis: 4 distinct rags in v0, 5 in v1, 4 shared");
    expect(witnesses).toContain("cosine ");
  });

  test("a differing multiplicity is named as a count difference, not as an absence", () => {
    const result = ragBagChannel([version("v0", ["fact", "fact", "judgment"]), version("v1", ["fact", "judgment"])]);
    expect(result.pairs[0]!.witnesses.join("\n")).toContain("count differs: ^fact v0×2 vs v1×1");
  });

  test("every pair carries at least one witness, including a pair at distance zero", () => {
    const result = ragBagChannel([version("v0", ARGUES), version("v1", ARGUES)]);
    for (const pair of result.pairs) expect(pair.witnesses.length).toBeGreaterThan(0);
    expect(result.pairs[0]!.witnesses.join("\n")).toContain("no rag differs");
  });

  test("a long difference list is capped and says how many it did not list", () => {
    const many = Array.from({ length: 40 }, (_, i) => `alpha${String(i)}`);
    const result = ragBagChannel([version("v0", many), version("v1", ["beta"])]);
    const witnesses = result.pairs[0]!.witnesses;
    expect(witnesses.length).toBe(14);
    expect(witnesses[witnesses.length - 1]).toContain("further rag differences not listed");
  });

  test("rags every version carries are reported as the agreement half", () => {
    const result = ragBagChannel([version("v0", ARGUES), version("v1", CLOSE), version("v2", [...ARGUES, "stray"])]);
    expect([...result.unanimousRags]).toEqual(["confidence", "fact", "judgment", "source"]);
  });
});

describe("absence is never satisfaction", () => {
  test("one version has no pairs, so the minimum is null and met is null", () => {
    const result = ragBagChannel([version("v0", ARGUES)]);
    expect(result.report.minimum).toBeNull();
    expect(result.report.met).toBeNull();
    expect(result.unanimousRags).toEqual([]);
  });

  test("no version carries any rag: the instrument is absent, which is notApplicable and null", () => {
    const result = ragBagChannel([version("v0", []), { label: "v1", pairs: null }]);
    expect(result.report.availability).toBe("notApplicable");
    expect(result.report.met).toBeNull();
    expect(result.report.note).toContain("does not exist for this task");
  });

  test("some versions annotated and some not is uncomputable and false, never skipped", () => {
    const result = ragBagChannel([version("v0", ARGUES), { label: "v1", pairs: null }]);
    expect(result.report.availability).toBe("uncomputable");
    expect(result.report.met).toBe(false);
    expect(result.report.note).toContain("no rag annotations for v1");
  });

  test("no versions at all is notApplicable only when there is nothing, and never a pass", () => {
    const result = ragBagChannel([]);
    expect(result.report.met).toBeNull();
    expect(result.report.minimum).toBeNull();
  });
});

// R1: the mutation guard.
describe("mutation guard: ragBag", () => {
  test("not a constant — a close pair and a far pair give different numbers", () => {
    const close = ragBagChannel([version("v0", ARGUES), version("v1", CLOSE)]).report.minimum!;
    const far = ragBagChannel([version("v0", ARGUES), version("v1", FAR)]).report.minimum!;
    expect(close).not.toBe(far);
    expect(close).toBeGreaterThan(0);
    expect(close).toBeLessThan(far);
  });

  test("not the mean — one far version cannot disguise a near-identical cluster", () => {
    const result = ragBagChannel([version("v0", ARGUES), version("v1", ARGUES), version("v2", FAR)]);
    expect(result.pairs.length).toBe(3);
    const mean = result.pairs.reduce((sum, pair) => sum + pair.distance, 0) / result.pairs.length;
    expect(mean).toBeGreaterThan(DEFAULT_FLOOR);
    expect(result.report.minimum!).toBeLessThan(DEFAULT_FLOOR);
    expect(result.report.met).toBe(false);
  });

  test("not the maximum — the headline is the least of the pairs", () => {
    const result = ragBagChannel([version("v0", ARGUES), version("v1", ARGUES), version("v2", FAR)]);
    const distances = result.pairs.map((pair) => pair.distance);
    const highest = distances.reduce((best, d) => (d > best ? d : best), distances[0]!);
    const lowest = distances.reduce((best, d) => (d < best ? d : best), distances[0]!);
    expect(highest).not.toBe(lowest);
    expect(result.report.minimum).toBe(lowest);
    expect(result.report.minimum).not.toBe(highest);
  });

  test("not sign-inverted — near-atoms hunts the low tail and this hunts the high one", () => {
    const identical = ragBagChannel([version("v0", ARGUES), version("v1", ARGUES)]).report.minimum!;
    const nearby = ragBagChannel([version("v0", ARGUES), version("v1", CLOSE)]).report.minimum!;
    const disjoint = ragBagChannel([version("v0", ARGUES), version("v1", FAR)]).report.minimum!;
    expect(identical).toBe(0);
    expect(nearby).toBeGreaterThan(identical);
    expect(disjoint).toBeGreaterThan(nearby);
    // The inverted metric, cosine itself, would order these the other way.
    const cosines = [
      ragBagChannel([version("v0", ARGUES), version("v1", ARGUES)]).pairs[0]!.cosine,
      ragBagChannel([version("v0", ARGUES), version("v1", FAR)]).pairs[0]!.cosine,
    ];
    expect(cosines[0]!).toBeGreaterThan(cosines[1]!);
  });

  test("not blind to the multiset — dropping a shared rag changes the number", () => {
    const whole = ragBagChannel([version("v0", ARGUES), version("v1", ARGUES)]).report.minimum!;
    const short = ragBagChannel([version("v0", ARGUES), version("v1", ARGUES.slice(1))]).report.minimum!;
    expect(whole).toBe(0);
    expect(short).toBeGreaterThan(0);
    expect(short).not.toBe(whole);
  });
});

describe("the floor-not-measure claim, measured", () => {
  // This is the channel's own limitation, observed rather than asserted, and it
  // is the reason the report note calls the number a floor: WHICH rag is added
  // barely moves the distance, because a fresh rag name is near-orthogonal to the
  // existing sum under signed char-n-gram hashing, so almost all of the movement
  // comes from the norm rather than from the content. A reader can re-run this.
  test("adding a different unshared rag gives the same distance to nine decimals", () => {
    const withQuote = ragBagChannel([version("v0", ARGUES), version("v1", [...ARGUES, "quote"])]).report.minimum!;
    const withElsewhere = ragBagChannel([version("v0", ARGUES), version("v1", [...ARGUES, "elsewhere"])]).report.minimum!;
    expect(withQuote).toBe(withElsewhere);
    expect(withQuote).toBeGreaterThan(0);
  });

  test("adding two unshared rags moves it further than adding one, so the count is what it reads", () => {
    const one = ragBagChannel([version("v0", ARGUES), version("v1", [...ARGUES, "quote"])]).report.minimum!;
    const two = ragBagChannel([version("v0", ARGUES), version("v1", [...ARGUES, "quote", "elsewhere"])]).report.minimum!;
    expect(two).toBeGreaterThan(one);
  });
});
