import { test, expect } from "bun:test";
import { parseDocument, markdownProfile, type DocumentId } from "@soverain/renown-core";
import { openIndex } from "../src/schema.ts";
import { EMPTY_ENVIRONMENT } from "../src/registry.ts";
import { indexDocumentInputs } from "../src/indexer.ts";
import { parseSelector, queryWritten } from "../src/query.ts";

test("explicit authorized inventory indexes opaque identities without a filesystem and removes stale rows", () => {
  const handle = openIndex({ db: ":memory:", env: {} });
  const parser = { profileName: markdownProfile.name, parse: (source: string, documentId: DocumentId) => parseDocument(source, { documentId, profile: markdownProfile }) };
  const input = { documentId: "trust://local/documents/opaque" as DocumentId, source: "#!renown/1.1\n{<Disclosed knowledge ^public>}", parser };
  try {
    const first = indexDocumentInputs(handle, "trust://local/library", [input], EMPTY_ENVIRONMENT);
    expect(first.ok).toBe(true);
    expect(handle.db.prepare("SELECT name FROM occurrences").all()).toEqual([{ name: "public" }]);
    const selector = parseSelector("^public");
    if (!selector.ok) throw new Error("selector invalid");
    const result = queryWritten(handle, "trust://local/library", selector.selector, { corpusIdentity: "explicit" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.matches[0]?.span.path).toBe(input.documentId);
    expect(queryWritten(handle, "trust://local/library", selector.selector).ok).toBe(false);
    const again = indexDocumentInputs(handle, "trust://local/library", [input], EMPTY_ENVIRONMENT);
    if (again.ok) expect(again.report.skipped).toBe(1);
    expect(indexDocumentInputs(handle, "trust://local/library", [], EMPTY_ENVIRONMENT).ok).toBe(true);
    expect(handle.db.prepare("SELECT * FROM occurrences").all()).toHaveLength(0);
  } finally { handle.close(); }
});
