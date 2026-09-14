import { describe, expect, test } from "bun:test";

import { parseDocument } from "../src/parse.ts";
import { markdownProfile } from "../src/tokens.ts";

function lintCodes(source: string): readonly string[] {
  const outcome = parseDocument(source, { documentId: "boundary.rn" as never, profile: markdownProfile });
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.diagnostics));
  return outcome.lints.map((lint) => lint.code);
}

describe("RNL01 structural Markdown boundaries", () => {
  test("does not lint a sequence whose blank boundaries belong to a fenced code block", () => {
    const source = "{<The claim is demonstrated below.\n\n```ts\nconst answer = 42;\n```\n\nThe demonstration is part of the claim. ^fact>}\n";
    expect(lintCodes(source)).toEqual([]);
  });

  test("does not lint a sequence whose blank boundaries belong to a table", () => {
    const source = "{<The measurements follow.\n\n| item | count |\n| --- | ---: |\n| fixture | 1 |\n\nThe table is evidence for the claim. ^fact>}\n";
    expect(lintCodes(source)).toEqual([]);
  });

  test("keeps every ordinary prose-block boundary linted", () => {
    const source = "{<The first paragraph.\n\nThe second paragraph. ^fact>}\n";
    expect(lintCodes(source)).toEqual(["RNL01"]);
  });
});
