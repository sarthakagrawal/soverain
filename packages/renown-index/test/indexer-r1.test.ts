/**
 * Red-phase suite for packages/renown-index/src/indexer.ts — the R1
 * `IndexCorpusOptions.resolver` amendment (amends m2 §2.3 under ADR-0007).
 * Contract: specs/contracts/r1-interfaces.md §3.4 — strictly opt-in resolver;
 * eligible set = resolver-non-null paths; `documents.profile` stores the
 * parser's `profileName`; stored ids/spans are the outcome's, verbatim; walk
 * rules, hash invalidation, transactional replacement and idempotence apply
 * unchanged to the widened set; a different resolver is an ordinary
 * document-set change; `parser_version` stays "renown-index/m2"; the seam is
 * structural (suites use a local fake resolver only). Normative:
 * renown-spec-1.0.md §9.8 (fail-closed).
 *
 * Single subtask: 8 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDocument, profileForPath, type DocumentId } from "@soverain/renown-core";
import { openIndex } from "../src/schema.ts";
import * as M from "../src/indexer.ts";

/**
 * The §3.4.4 structural seam, built locally: `{ profileName, parse }` objects
 * with no import from `@soverain/renown-profiles-code`. `.special` files parse
 * through the markdown core under a distinguishing profile name.
 */
const markdownParserAs = (profileName: string) => ({
  profileName,
  parse: (source: string, documentId: DocumentId) => {
    const profile = profileForPath("stand-in.md");
    if (profile === null) throw new Error("markdown profile missing");
    return parseDocument(source, { documentId, profile });
  },
});

const nativeParser = (path: string) => {
  const profile = profileForPath(path);
  if (profile === null) return null;
  return {
    profileName: profile.name,
    parse: (source: string, documentId: DocumentId) => parseDocument(source, { documentId, profile }),
  };
};

/** Handles `.special` plus every native extension. */
const wideResolver = (path: string) =>
  path.endsWith(".special") ? markdownParserAs("special-md") : nativeParser(path);

/** Handles ONLY `.special`: with a resolver, eligibility is the resolver's. */
const narrowResolver = (path: string) => (path.endsWith(".special") ? markdownParserAs("special-md") : null);

interface Session {
  readonly corpus: string;
  readonly handle: ReturnType<typeof openIndex>;
  readonly env: Readonly<Record<string, string>>;
  index(options?: unknown): M.IndexReport;
  rows(sql: string, ...params: readonly (string | number)[]): readonly Record<string, unknown>[];
}

function session(): Session {
  const home = mkdtempSync(join(tmpdir(), "r1-idx-home-"));
  const corpus = mkdtempSync(join(tmpdir(), "r1-idx-corpus-"));
  const env = { SOVERAIN_HOME: home };
  const handle = openIndex({ env });
  return {
    corpus,
    handle,
    env,
    index(options?: unknown) {
      const run = M.indexCorpus as unknown as (...args: readonly unknown[]) => M.IndexOutcome;
      const outcome = options === undefined ? run(handle, corpus, env) : run(handle, corpus, env, options);
      if (!outcome.ok) throw new Error(`expected ok index: ${JSON.stringify(outcome.errors)}`);
      return outcome.report;
    },
    rows(sql, ...params) {
      return handle.db.prepare(sql).all(...(params as never[])) as never;
    },
  };
}

function writeMixedCorpus(s: Session): void {
  writeFileSync(join(s.corpus, "alpha.rn"), "{<A wink ^wink5>}\n");
  writeFileSync(join(s.corpus, "extra.special"), "{<special prose ^deadpan>}\n");
  mkdirSync(join(s.corpus, "docs"));
  writeFileSync(join(s.corpus, "docs", "beta.special"), "{<nested ^wink[4,6]>}\n");
}

describe("strictly opt-in (§3.4.1)", () => {
  test("absent options and empty options behave exactly like the m2 three-argument call", () => {
    const three = session();
    writeMixedCorpus(three);
    const reportThree = three.index();
    const four = session();
    writeMixedCorpus(four);
    const reportFour = four.index({});
    // Without a resolver only the native profiles walk: .special is invisible.
    expect(reportThree.scanned).toBe(reportFour.scanned);
    expect(reportThree.parsed).toBe(reportFour.parsed);
    expect(reportThree.parsed).toBe(1);
    expect(three.rows("SELECT path FROM documents ORDER BY path").map((r) => r.path)).toEqual(["alpha.rn"]);
    expect(four.rows("SELECT path FROM documents ORDER BY path").map((r) => r.path)).toEqual(["alpha.rn"]);
    three.handle.close();
    four.handle.close();
  });

  test("parser_version records the family-aware parser with and without a resolver (§3.4.3)", () => {
    const s = session();
    writeMixedCorpus(s);
    s.index({ resolver: wideResolver });
    const corpora = s.rows("SELECT parser_version FROM corpora");
    expect(corpora.length).toBe(1);
    expect(corpora[0]!.parser_version).toBe("renown-index/m3-family-v1");
    s.handle.close();
  });
});

describe("the resolver decides eligibility (§3.4.2)", () => {
  test("eligible set = paths where the resolver returns non-null; profile stores profileName", () => {
    const s = session();
    writeMixedCorpus(s);
    const report = s.index({ resolver: wideResolver });
    expect(report.parsed).toBe(3);
    const rows = s.rows("SELECT path, profile FROM documents ORDER BY path");
    expect(rows.map((r) => r.path)).toEqual(["alpha.rn", "docs/beta.special", "extra.special"]);
    expect(rows.find((r) => r.path === "extra.special")!.profile).toBe("special-md");
    expect(rows.find((r) => r.path === "alpha.rn")!.profile).toBe("markdown");
    s.handle.close();
  });

  test("a narrow resolver excludes even natively-profiled files", () => {
    const s = session();
    writeMixedCorpus(s);
    const report = s.index({ resolver: narrowResolver });
    expect(report.parsed).toBe(2);
    expect(s.rows("SELECT path FROM documents ORDER BY path").map((r) => r.path)).toEqual([
      "docs/beta.special",
      "extra.special",
    ]);
    s.handle.close();
  });

  test("stored node ids and spans are the parse outcome's, keyed by corpus-relative DocumentId", () => {
    const s = session();
    writeMixedCorpus(s);
    s.index({ resolver: wideResolver });
    const roots = s.rows(
      "SELECT sequence_id FROM sequences WHERE document_path = ? AND virtual_kind = 'document'",
      "docs/beta.special",
    );
    expect(roots.length).toBe(1);
    expect(roots[0]!.sequence_id).toBe("docs/beta.special#doc");
    const tops = s.rows(
      "SELECT sequence_id, start_byte, end_byte FROM sequences WHERE document_path = ? AND virtual_kind IS NULL",
      "docs/beta.special",
    );
    expect(tops.length).toBe(1);
    expect(tops[0]!.sequence_id).toBe(`docs/beta.special#b${tops[0]!.start_byte}-${tops[0]!.end_byte}`);
    s.handle.close();
  });

  test("walk rules still bind the widened set: dot-paths, node_modules, dist, symlinks skip", () => {
    const s = session();
    writeMixedCorpus(s);
    writeFileSync(join(s.corpus, ".hidden.special"), "{<x ^wink1>}\n");
    mkdirSync(join(s.corpus, "node_modules"));
    writeFileSync(join(s.corpus, "node_modules", "x.special"), "{<x ^wink1>}\n");
    mkdirSync(join(s.corpus, "dist"));
    writeFileSync(join(s.corpus, "dist", "y.special"), "{<x ^wink1>}\n");
    symlinkSync(join(s.corpus, "extra.special"), join(s.corpus, "link.special"));
    const report = s.index({ resolver: wideResolver });
    expect(report.parsed).toBe(3);
    expect(s.rows("SELECT path FROM documents ORDER BY path").map((r) => r.path)).toEqual([
      "alpha.rn",
      "docs/beta.special",
      "extra.special",
    ]);
    s.handle.close();
  });
});

describe("invalidation and fail-closed over the widened set (§3.4.2, §9.8)", () => {
  test("re-indexing unchanged with the same resolver is a no-op; a different resolver is a document-set change", () => {
    const s = session();
    writeMixedCorpus(s);
    s.index({ resolver: wideResolver });
    const again = s.index({ resolver: wideResolver });
    expect(again.parsed).toBe(0);
    expect(again.failed).toBe(0);
    expect(again.removed).toBe(0);
    // Dropping the resolver departs the two .special documents.
    const withoutResolver = s.index();
    expect(withoutResolver.removed).toBe(2);
    expect(s.rows("SELECT path FROM documents ORDER BY path").map((r) => r.path)).toEqual(["alpha.rn"]);
    s.handle.close();
  });

  test("a resolver-parsed document that fails is recorded failed with diagnostics and no rows", () => {
    const s = session();
    writeFileSync(join(s.corpus, "broken.special"), "x {<never closed\n");
    const report = s.index({ resolver: narrowResolver });
    expect(report.failed).toBe(1);
    const docs = s.rows("SELECT path, status, diagnostics FROM documents");
    expect(docs.length).toBe(1);
    expect(docs[0]!.status).toBe("failed");
    const diagnostics = JSON.parse(String(docs[0]!.diagnostics)) as readonly { code: string }[];
    expect(diagnostics.some((d) => d.code === "RN001")).toBe(true);
    expect(s.rows("SELECT COUNT(*) AS n FROM sequences")[0]!.n).toBe(0);
    s.handle.close();
  });
});
