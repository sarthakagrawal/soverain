import { describe, expect, test } from "bun:test";
import { assessmentDimensions, classifySequence } from "../src/core/classify.ts";
import { sourcesFromText } from "../src/core/sources.ts";

function source(text: string) { return sourcesFromText(text, "rated.rn").sources[0]!; }
const dimensions = new Set(["confidence", "salience", "probability"]);

describe("settled and debatable classification", () => {
  test("unrated is settled under unrated-or-one", () => expect(classifySequence(source("{<A. ^principle>}"), dimensions, "unrated-or-one").kind).toBe("settled"));
  test("a rating below one is debatable", () => expect(classifySequence(source("{<A. ^confidence[0.6]>}"), dimensions, "unrated-or-one").kind).toBe("debatable"));
  test("one point zero is settled by canonical comparison", () => expect(classifySequence(source("{<A. ^confidence[1.0]>}"), dimensions, "unrated-or-one").kind).toBe("settled"));
  test("zero point nine nine nine nine nine nine is debatable", () => expect(classifySequence(source("{<A. ^confidence[0.999999]>}"), dimensions, "unrated-or-one").kind).toBe("debatable"));
  test("explicit-one needs confidence and salience", () => expect(classifySequence(source("{<A. ^confidence[1] ^salience[1]>}"), dimensions, "explicit-one").kind).toBe("settled"));
  test("explicit-one rejects only confidence", () => expect(classifySequence(source("{<A. ^confidence[1]>}"), dimensions, "explicit-one").kind).toBe("debatable"));
  test("action-rag mode needs instruction", () => expect(classifySequence(source("{<A. ^principle>}"), dimensions, "action-rag").kind).toBe("debatable"));
  test("instruction forces settled", () => expect(classifySequence(source("{<A. ^instruction>}"), dimensions, "action-rag").kind).toBe("settled"));
  test("instruction with uncertainty remains debatable and diagnostic", () => {
    const result = classifySequence(source("{<A. ^instruction ^confidence[0.4]>}"), dimensions, "unrated-or-one");
    expect(result.kind).toBe("debatable");
    expect(result.diagnostics[0]?.class).toBe("instruction-with-uncertainty");
  });
  test("assessment set comes from probability unit dimensions", () => {
    const registry = { dimensions: { confidence: { scale: "probability", encoding: "unit" }, count: { scale: "ordinal", encoding: "integer" } } };
    expect(assessmentDimensions(registry)).toEqual(new Set(["confidence"]));
  });
  test("non-assessment modifier does not debate", () => expect(classifySequence(source("{<A. ^priority[0.2]>}"), dimensions, "unrated-or-one").kind).toBe("settled"));
  test("inherited ratings do not classify the outer sequence", () => {
    const sources = sourcesFromText("{<outer {<inner ^confidence[0.4]>}>}", "nested.rn").sources;
    expect(classifySequence(sources.find((item) => item.bytes.startsWith("{<outer"))!, dimensions, "unrated-or-one").kind).toBe("settled");
  });
});
