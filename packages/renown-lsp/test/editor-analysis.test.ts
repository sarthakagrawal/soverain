import { describe, expect, test } from "bun:test";

import {
  EditorAnalysisCache,
  acceptsRagCompletion,
  analyzeEditorDocument,
  isProsePosition,
  occurrenceAt,
  sequenceDepthAt,
} from "../src/analysis.js";

function bytesBefore(text: string, fragment: string, offset = 0): number {
  const index = text.indexOf(fragment);
  if (index < 0) throw new Error(`missing fragment ${fragment}`);
  return Buffer.byteLength(text.slice(0, index + offset), "utf8");
}

describe("editor analysis authority", () => {
  test("valid documents expose canonical occurrences", () => {
    const text = "{<A claim ^confidence[0.5]>}\n";
    const analysis = analyzeEditorDocument({ uri: "file:///claim.rn", path: "claim.rn", text, version: 1 });
    expect(analysis.strict.ok).toBe(true);
    const occurrence = occurrenceAt(analysis, bytesBefore(text, "confidence", 3));
    expect(occurrence?.name).toBe("confidence");
    expect(occurrence?.provisional).toBe(false);
  });

  test("an unrelated open sequence does not suppress local completion or provisional hover", () => {
    const text = "{<unfinished\n\n{<A claim ^confidence";
    const analysis = analyzeEditorDocument({ uri: "file:///draft.rn", path: "draft.rn", text, version: 2 });
    expect(analysis.strict.ok).toBe(false);
    const cursor = Buffer.byteLength(text, "utf8");
    expect(sequenceDepthAt(analysis, cursor)).toBe(2);
    expect(acceptsRagCompletion(analysis, cursor)).toBe(true);
    const occurrence = occurrenceAt(analysis, bytesBefore(text, "confidence", 4));
    expect(occurrence?.name).toBe("confidence");
    expect(occurrence?.provisional).toBe(true);
  });

  test("TypeScript program text stays opaque while comments are active prose", () => {
    const text = [
      "const fake = '{<not renown ^confidence>}';",
      "// {<A real note ^confidence>}",
      "const caret = value ^ mask;",
      "",
    ].join("\n");
    const analysis = analyzeEditorDocument({ uri: "file:///sample.ts", path: "sample.ts", text, version: 1 });
    expect(analysis.profileName).toBe("ts-js");
    const program = bytesBefore(text, "not renown", 2);
    const comment = Buffer.byteLength(text.slice(0, text.lastIndexOf("confidence") + 2), "utf8");
    expect(isProsePosition(analysis, program)).toBe(false);
    expect(isProsePosition(analysis, comment)).toBe(true);
    expect(acceptsRagCompletion(analysis, program)).toBe(false);
    expect(acceptsRagCompletion(analysis, comment)).toBe(true);
  });

  test("compound code-host names select the same canonical profile", () => {
    const text = "# {<A note ^confidence>}\nvalue = 1\n";
    const analysis = analyzeEditorDocument({ uri: "file:///sample.py.rn", path: "sample.py.rn", text, version: 1 });
    expect(analysis.profileName).toBe("python");
    expect(analysis.strict.ok).toBe(true);
  });

  test("the URI/version cache reuses only exact snapshots", () => {
    const cache = new EditorAnalysisCache();
    const first = { uri: "file:///cache.rn", path: "cache.rn", text: "{<x ^a>}", version: 1 };
    const a = cache.analyze(first);
    const b = cache.analyze(first);
    expect(b).toBe(a);
    const c = cache.analyze({ ...first, text: "{<x ^b>}", version: 2 });
    expect(c).not.toBe(a);
    cache.invalidate(first.uri);
    expect(cache.analyze({ ...first, text: "{<x ^b>}", version: 2 })).not.toBe(c);
  });
});
