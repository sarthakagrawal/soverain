import { describe, expect, test } from "bun:test";

import { countUnits, words } from "../src/units.ts";

const doc = (body: string) => `#!renown/1.1\n# sample\n\n${body}\n`;

function prose(source: string) {
  const outcome = countUnits(source, "sample.rn");
  if (!outcome.ok) throw new Error(outcome.diagnostics.map((d) => d.message).join("; "));
  return outcome;
}

describe("words", () => {
  test("punctuation-only tokens are not words", () => {
    expect(words("one — two, (three) *")).toEqual(["one", "two,", "(three)"]);
  });
  test("digits count as words, any script counts", () => {
    expect(words("15 units déjà 日本")).toHaveLength(4);
  });
});

describe("the fifteen-unit law", () => {
  test("fifteen words pass, sixteen fail", () => {
    const fifteen = prose(doc(`{<${Array.from({ length: 15 }, (_, i) => `w${i}`).join(" ")}>}`));
    expect(fifteen.violations).toHaveLength(0);
    expect(fifteen.counts[0]!.total).toBe(15);
    const sixteen = prose(doc(`{<${Array.from({ length: 16 }, (_, i) => `w${i}`).join(" ")}>}`));
    expect(sixteen.violations).toHaveLength(1);
    expect(sixteen.violations[0]!.code).toBe("DD001");
    expect(sixteen.violations[0]!.message).toContain("16 units");
  });

  test("a rag is a unit; a meta-tree adds nothing; a scalar is inside its rag", () => {
    const outcome = prose(doc(`{<alpha beta ^one ^two(child,other(deep)) ^three[0.5]>}`));
    const count = outcome.counts[0]!;
    expect(count.words).toBe(2);
    expect(count.rags).toBe(3);
    expect(count.total).toBe(5);
    expect(count.ownProse).toBe("alpha beta");
  });

  test("a nested subsequence is one unit and its words belong to it", () => {
    const outcome = prose(doc(`{<outer starts {<inner has four words ^tag>} outer ends ^end>}`));
    const outer = outcome.counts.find((c) => c.depth === 0)!;
    const inner = outcome.counts.find((c) => c.depth === 1)!;
    expect(outer.words).toBe(4);
    expect(outer.subsequences).toBe(1);
    expect(outer.rags).toBe(1);
    expect(outer.total).toBe(6);
    expect(inner.words).toBe(4);
    expect(inner.rags).toBe(1);
    expect(inner.total).toBe(5);
    expect(outer.ownProse).toBe("outer starts outer ends");
    expect(outer.value).toBe("outer starts inner has four words outer ends");
  });

  test("a record sequence is exempt however long it is", () => {
    const long = Array.from({ length: 40 }, (_, i) => `field${i}: value ${i}`).join("\n");
    const outcome = prose(doc(`{<record: sample\n${long}\n^record>}`));
    expect(outcome.counts[0]!.isRecord).toBe(true);
    expect(outcome.counts[0]!.total).toBeGreaterThan(15);
    expect(outcome.violations).toHaveLength(0);
  });

  test("units are counted from bytes, so multibyte prose before a rag does not shift the count", () => {
    const outcome = prose(doc(`{<Geist — the “spirit” that knows itself ^geist ^confidence[0.9]>}`));
    const count = outcome.counts[0]!;
    expect(count.words).toBe(6);
    expect(count.rags).toBe(2);
    expect(count.ownProse).toBe("Geist — the “spirit” that knows itself");
  });

  test("a parse failure is reported, not counted", () => {
    const outcome = countUnits(doc("{<unclosed"), "sample.rn");
    expect(outcome.ok).toBe(false);
  });
});
