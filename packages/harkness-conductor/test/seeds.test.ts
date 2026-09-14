import { describe, expect, test } from "bun:test";
import {
  OPENINGS,
  ORDERS,
  SEED_FAMILIES,
  STANCES,
  STANCE_OBLIGATION,
  assignSeeds,
  minimumSeedDistance,
  seedDistance,
} from "../src/seeds.js";

describe("the three stances are priors, not personas", () => {
  test("there are three and each carries an obligation discharged before the work", () => {
    expect(STANCES.length).toBe(3);
    for (const stance of STANCES) expect(STANCE_OBLIGATION[stance].length).toBeGreaterThan(40);
  });

  test("they sit on one axis: the instrument, the problem, the failure", () => {
    expect(STANCE_OBLIGATION["tool-first"]).toContain("tool definitions");
    expect(STANCE_OBLIGATION["problem-first"]).toContain("no obligation");
    expect(STANCE_OBLIGATION["failure-first"]).toContain("would be wrong");
  });

  test("no obligation names a personality, a persona or a character", () => {
    const text = Object.values(STANCE_OBLIGATION).join(" ").toLowerCase();
    for (const costume of ["you are a", "persona", "personality", "in the style of", "act as"]) {
      expect(text).not.toContain(costume);
    }
  });

  test("every obligation is the same shape — write the list, then honour it", () => {
    for (const stance of STANCES) expect(STANCE_OBLIGATION[stance]).toMatch(/write|solve/);
  });
});

describe("assignment is deterministic and rotates rather than draws", () => {
  test("the same request yields the same assignment", () => {
    expect(JSON.stringify(assignSeeds(3, ["a", "b"]))).toBe(JSON.stringify(assignSeeds(3, ["a", "b"])));
  });

  test("two versions differ on every family when providers allow it", () => {
    const seeds = assignSeeds(2, ["a", "b"]);
    expect(seedDistance(seeds[0]!, seeds[1]!)).toBe(1);
  });

  test("three versions still differ on every family", () => {
    expect(minimumSeedDistance(assignSeeds(3, ["a", "b", "c"]))).toBe(1);
  });

  test("one provider costs exactly one family of four", () => {
    const seeds = assignSeeds(2, ["only"]);
    expect(seeds[0]!.providerId).toBe("only");
    expect(seeds[1]!.providerId).toBe("only");
    expect(seedDistance(seeds[0]!, seeds[1]!)).toBe(0.75);
  });

  test("no provider at all omits the field rather than inventing one", () => {
    expect(assignSeeds(2, [])[0]!.providerId).toBeUndefined();
  });

  test("two providers across three versions puts the third back on the first, and the pair that shares one still differs on the rest", () => {
    const seeds = assignSeeds(3, ["a", "b"]);
    expect(seeds[2]!.providerId).toBe("a");
    expect(seedDistance(seeds[0]!, seeds[2]!)).toBe(0.75);
    expect(minimumSeedDistance(seeds)).toBe(0.75);
  });

  test("each version's index is its own", () => {
    assignSeeds(3, []).forEach((seed, index) => expect(seed.versionIndex).toBe(index));
  });
});

describe("the predicted floor is the weakest pair, matching the spread headline", () => {
  test("one version predicts nothing, rather than predicting perfection", () => {
    expect(minimumSeedDistance(assignSeeds(1, ["a"]))).toBeNull();
  });

  test("mutation guard: the minimum is not a constant and is not the mean", () => {
    const strong = assignSeeds(2, ["a", "b"]);
    const weak = assignSeeds(2, ["only"]);
    expect(minimumSeedDistance(strong)).not.toBe(minimumSeedDistance(weak));
    const three = assignSeeds(3, ["a", "b"]);
    const distances = [
      seedDistance(three[0]!, three[1]!),
      seedDistance(three[0]!, three[2]!),
      seedDistance(three[1]!, three[2]!),
    ];
    const mean = distances.reduce((s, d) => s + d, 0) / distances.length;
    expect(minimumSeedDistance(three)).toBeLessThan(mean);
  });
});

describe("the families are ordered strongest first", () => {
  test("provider leads, because a different vendor is the strongest seed and is free when two are plugged in", () => {
    expect(SEED_FAMILIES[0]).toBe("provider");
    expect(SEED_FAMILIES.length).toBe(4);
  });

  test("the three rotating families each have at least three values, so three versions never repeat one", () => {
    expect(STANCES.length).toBeGreaterThanOrEqual(3);
    expect(ORDERS.length).toBeGreaterThanOrEqual(3);
    expect(OPENINGS.length).toBeGreaterThanOrEqual(3);
  });
});
