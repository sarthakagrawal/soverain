/**
 * T1.3 — the invariants, over the T1.2 corpus and its adversarial twins.
 *
 * {<Contract: plans/PLAN_arc-hue-one-substrate_20260902.rn §P1 T1.3 under
 * [ADR-0048]. done-when: the T1.2 corpus passes; the adversarial fixtures fail
 * on the NAMED invariant — not merely on something. mutation: drop the
 * acyclicity check, and the forward-edge fixture must pass wrongly while the
 * suite catches it. ^contract ^t1-3>}
 *
 * {<Each adversarial fixture is bound to the code it must raise, and the
 * binding is checked in both directions: the fixture raises its code, and no
 * corpus record raises any code at all. A fixture that started passing would
 * fail here rather than quietly widening what the corpus admits. ^rule
 * ^both-directions>}
 */
import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { RECORDS_DIR, ADVERSARIAL_DIR, parseRecordFile } from "./harness.ts";
import { influenceGraph, checkRecord } from "../../packages/renown-algebra/src/index.ts";

const CORPUS = readdirSync(RECORDS_DIR).filter((entry) => entry.endsWith(".rn")).sort();

/** Every adversarial fixture, and the one code it exists to raise. */
const ADVERSARIAL: Readonly<Record<string, string>> = {
  "influence-cycle.rn": "RN201",
  "row-sum-above-one.rn": "RN202",
  "unresolved-target.rn": "RN203",
  "undeclared-share-above-one.rn": "RN204",
  "reserved-will.rn": "RN205",
  "unknown-mem-kind.rn": "RN206",
  "unknown-value-kind.rn": "RN207",
  "forward-edge.rn": "RN208",
  "at-missing.rn": "RN209",
  "duplicate-handle.rn": "RN210",
  "unresolved-about.rn": "RN211",
  "corrects-unresolved.rn": "RN212",
};

describe("T1.3 — the T1.2 corpus passes every invariant", () => {
  for (const name of CORPUS) {
    test(`${name} raises no diagnostic`, () => {
      const graph = parseRecordFile(join(RECORDS_DIR, name), `records/${name}`);
      expect(checkRecord(graph)).toEqual([]);
    });
  }

  test("every corpus record's influence graph is nilpotent and its order covers every node", () => {
    for (const name of CORPUS) {
      const built = influenceGraph(parseRecordFile(join(RECORDS_DIR, name), `records/${name}`));
      expect(built.order).toHaveLength(built.nodes.size);
      expect(built.handles).toHaveLength(built.nodes.size);
      expect(new Set(built.handles).size).toBe(built.handles.length);
    }
  });
});

describe("T1.3 — each adversarial fixture fails on its NAMED invariant", () => {
  for (const [name, code] of Object.entries(ADVERSARIAL)) {
    test(`${name} raises ${code}`, () => {
      const graph = parseRecordFile(join(ADVERSARIAL_DIR, name), `adversarial/${name}`);
      const found = checkRecord(graph);
      expect(found.map((diagnostic) => diagnostic.code)).toContain(code);
      for (const diagnostic of found) {
        expect(diagnostic.severity).toBe("error");
        expect(diagnostic.message.length).toBeGreaterThan(0);
      }
    });
  }

  test("`share-above-one.rn` is the registry's to catch, and the algebra agrees on the domain", () => {
    // It is in the adversarial corpus for RN006, and RN204 is the algebra's
    // independent statement of the same domain — the two layers overlap here on
    // purpose, because a declared handle must not be the only protected one.
    const graph = parseRecordFile(join(ADVERSARIAL_DIR, "share-above-one.rn"), "adversarial/share-above-one.rn");
    expect(checkRecord(graph).map((diagnostic) => diagnostic.code)).toContain("RN204");
  });

  test("every adversarial fixture is bound to a code, and every code has a fixture", () => {
    const onDisk = readdirSync(ADVERSARIAL_DIR).filter((entry) => entry.endsWith(".rn")).sort();
    expect(onDisk).toEqual([...Object.keys(ADVERSARIAL), "share-above-one.rn"].sort());
    expect([...new Set(Object.values(ADVERSARIAL))].sort()).toEqual([
      "RN201",
      "RN202",
      "RN203",
      "RN204",
      "RN205",
      "RN206",
      "RN207",
      "RN208",
      "RN209",
      "RN210",
      "RN211",
      "RN212",
    ]);
  });

  test("every diagnostic carries the offending sequence's span", () => {
    for (const name of Object.keys(ADVERSARIAL)) {
      const graph = parseRecordFile(join(ADVERSARIAL_DIR, name), `adversarial/${name}`);
      for (const diagnostic of checkRecord(graph)) {
        expect(diagnostic.span).not.toBeNull();
        expect(diagnostic.span!.documentId).toBe(`adversarial/${name}`);
        expect(diagnostic.span!.endByte).toBeGreaterThan(diagnostic.span!.startByte);
      }
    }
  });
});
