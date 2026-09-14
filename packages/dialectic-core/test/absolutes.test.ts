import { describe, expect, test } from "bun:test";

import { ABSOLUTE_WORDS, PERSON_WORDS, lintSource } from "../src/absolutes.ts";

const doc = (body: string) => `#!renown/1.1\n# sample\n\n${body}\n`;

function lint(body: string, subjects: readonly string[] = ["Dennett"]) {
  const outcome = lintSource("sample.rn", doc(body), subjects);
  if (outcome.unparsable.length > 0) throw new Error(outcome.unparsable[0]!.messages.join("; "));
  return outcome;
}

describe("the class DD009 flags", () => {
  test("an absolute about the person with no source and no confidence fails", () => {
    const { findings } = lint(`{<He never conceded intrinsic qualia ^fact>}`);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.code).toBe("DD009");
    expect(findings[0]!.subject).toEqual(["he"]);
    expect(findings[0]!.absolutes).toEqual(["never"]);
    expect(findings[0]!.failing).toBe(true);
    expect(findings[0]!.overTheRecord).toBe(true);
  });

  test("a source in the same prose clears the failure", () => {
    const { findings } = lint(`{<In Quining Qualia, 1988, he argues that no quale is intrinsic ^fact>}`);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.sourcedInProse).toBe(true);
    expect(findings[0]!.failing).toBe(false);
  });

  test("a confidence clears the failure, and does not clear over-the-record", () => {
    const { findings } = lint(`{<Whether a built agent could be conscious, his record does not settle ^judgment ^confidence[0.3]>}`);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.hedged).toBe(true);
    expect(findings[0]!.failing).toBe(false);
    expect(findings[0]!.overTheRecord).toBe(true);
  });

  test("the surname counts as a person reference", () => {
    const { findings } = lint(`{<Dennett adopted the law, and the coinage was never his ^fact>}`);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.subject).toContain("dennett");
  });

  test("a possessive surname counts", () => {
    const { findings } = lint(`{<Dennett's argument leaves no room for a skyhook ^fact>}`, ["Dennett"]);
    expect(findings).toHaveLength(1);
  });
});

describe("what DD009 leaves alone", () => {
  test("an absolute about a concept, with no person in it, is not flagged", () => {
    expect(lint(`{<A skyhook hangs from nothing, and there are none ^fact>}`).findings).toHaveLength(0);
  });

  test("a claim about the person with no absolute is not flagged", () => {
    expect(lint(`{<He argued the case in Brainstorms ^fact>}`).findings).toHaveLength(0);
  });

  test("a record sequence is data and is exempt", () => {
    const body = `{<record: quotation\nauthor: Daniel C. Dennett\ntext: he never said this\n^quotation>}`;
    expect(lint(body).findings).toHaveLength(0);
  });

  test("the projection is what is read, so a rag-only noun cannot supply the absolute", () => {
    const { findings } = lint(`{<He argued the case in Brainstorms ^never-not-a-real-rag>}`);
    expect(findings).toHaveLength(0);
  });
});

describe("the denominator a sweep reports", () => {
  test("examined counts every prose sequence, flagged or not", () => {
    const outcome = lint(`{<He never conceded qualia ^fact>}\n\n{<A crane lifts design ^fact>}\n\n{<record: x\nk: v\n^r>}`);
    expect(outcome.examined).toBe(2);
    expect(outcome.findings).toHaveLength(1);
  });

  test("a nested clause folds into its parent's paragraph and is not counted twice", () => {
    const outcome = lint(`{<He yields on the account, {<and never on the mechanism>} ^judgment ^confidence[0.8]>}`);
    expect(outcome.examined).toBe(1);
    expect(outcome.findings.map((f) => f.line)).toEqual([4]);
    expect(outcome.findings[0]!.projection).toBe("He yields on the account, and never on the mechanism");
    expect(outcome.findings[0]!.hedged).toBe(true);
  });
});

describe("the vocabularies are the ones the finding named", () => {
  test("every word of the returned class is present", () => {
    for (const word of ["never", "always", "only", "no", "not", "none", "nowhere"]) expect(ABSOLUTE_WORDS.has(word)).toBe(true);
    for (const word of ["he", "his", "him"]) expect(PERSON_WORDS.has(word)).toBe(true);
  });
});
