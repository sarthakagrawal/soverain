/**
 * Red-phase suite for conformance/renown-profiles/ts-scanner-oracle.ts — the
 * differential closure evidence the F1 review requires after three refuted
 * fixes (r1 §3.1.2 H11, stated against `typescript`'s own lexer): a byte our
 * scanner calls prose must be comment trivia to the reference; prose may
 * shrink (hidden comments, RN102 loud failures), prose may never grow.
 *
 * Three drives (committed fixtures, the H11 real-world corpus, a seeded
 * fast-check generator over the dangerous grammar) plus the divergence-
 * disclosure pin: whatever loud/interpolation class the next fix ships for
 * template-interpolation division must be published in divergences-ts-js.json
 * (the safety suite's iteration-4 pin (5) holds the vector itself).
 *
 * 4 tests. At authoring (red phase, current main = 1f7d521): the generated
 * property fails (the EOL rule's state loss reaches every multi-line
 * construct in the grammar) and the disclosure entry does not exist yet
 * (2 red); the committed fixtures and the real-world corpus conform under
 * the oracle (2 green).
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import {
  ORACLE_RUNS,
  ORACLE_SEED,
  arbDangerousSource,
  checkFixtureConformance,
  checkRealWorldConformance,
  proseWithinReferenceComments,
} from "./ts-scanner-oracle.ts";

const DIVERGENCES = new URL("../fixtures/renown-profiles/divergences-ts-js.json", import.meta.url);

describe("differential oracle vs typescript trivia (r1 §3.1.2 H11)", () => {
  test("every committed ts fixture conforms: prose only inside reference comment trivia", () => {
    expect(checkFixtureConformance()).toBeNull();
  });

  test("the H11 real-world corpus conforms", () => {
    expect(checkRealWorldConformance()).toBeNull();
  });

  test("seeded dangerous-grammar property: prose never grows past reference comment trivia (300 cases)", () => {
    // On failure fast-check shrinks the input and the thrown message carries
    // the minimized counterexample (source, byte range, snippet, reference
    // spans) — commit it as an enumerated vector in the next iteration.
    fc.assert(
      fc.property(arbDangerousSource, (source) => {
        const divergence = proseWithinReferenceComments(source, "generated");
        if (divergence !== null) throw new Error(divergence);
        return true;
      }),
      // No endOnFailure: it would skip shrinking, and the shrunk source IS
      // the deliverable — the next enumerated vector.
      { numRuns: ORACLE_RUNS, seed: ORACLE_SEED },
    );
  });
});

describe("divergence disclosure (§3.1.6: the published set is the law)", () => {
  test("divergences-ts-js.json publishes the template-interpolation division class", () => {
    // The safety suite's iteration-4 pin (5) allows the fix to keep the loud
    // RN102 outcome for `` `t${(a) / x / 2}u` `` or scan it correctly; either
    // way the shipped behavior for division inside `${…}` interpolation is a
    // divergence from a host-conforming lexer and must appear in the
    // published set. Red until the fix executor writes the entry.
    const entries = JSON.parse(readFileSync(fileURLToPath(DIVERGENCES), "utf8")) as readonly {
      readonly case: string;
      readonly direction: string;
      readonly example: string;
    }[];
    const disclosed = entries.some(
      (entry) => /interpolation/i.test(entry.case) && /division/i.test(entry.case),
    );
    expect(disclosed).toBe(true);
  });
});
