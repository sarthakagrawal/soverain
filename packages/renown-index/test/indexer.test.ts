/**
 * Red-phase suite for packages/renown-index/src/indexer.ts
 * Contract: specs/contracts/m2-interfaces.rn §2.3 (walk rules, DocumentId =
 * forward-slash corpus-relative path, hash-based invalidation, idempotence,
 * failed documents, occurrence/modifier rows), §2.6 (node ids stored verbatim,
 * exactKey from renown-core, float mirrors pre-widened, parser_version
 * "renown-index/m2"), §4.2 (RX006). Normative: renown-spec-1.0.md §9.8
 * (fail-closed: failed documents have no query semantics), §4.6.
 *
 * Single subtask: 12 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, utimesSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as FIX from "../../../conformance/fixtures-m2.ts";
import { openIndex } from "../src/schema.ts";
import * as M from "../src/indexer.ts";
import { parseSelector, queryFamily, queryWritten } from "../src/query.ts";

const fixtureText = (name: string): string =>
  readFileSync(fileURLToPath((FIX as Record<string, unknown>)[name] as URL), "utf8");

interface Session {
  readonly home: string;
  readonly corpus: string;
  readonly handle: ReturnType<typeof openIndex>;
  readonly env: Readonly<Record<string, string>>;
  index(): M.IndexReport;
  rows(sql: string, ...params: readonly (string | number)[]): readonly Record<string, unknown>[];
}

function session(): Session {
  const home = mkdtempSync(join(tmpdir(), "rx-idx-home-"));
  const corpus = mkdtempSync(join(tmpdir(), "rx-idx-corpus-"));
  const env = { SOVERAIN_HOME: home };
  const handle = openIndex({ env });
  return {
    home,
    corpus,
    handle,
    env,
    index() {
      const outcome = M.indexCorpus(handle, corpus, env);
      if (!outcome.ok) throw new Error(`expected ok index: ${JSON.stringify(outcome.errors)}`);
      return outcome.report;
    },
    rows(sql, ...params) {
      return handle.db.prepare(sql).all(...(params as never[])) as never;
    },
  };
}

function writeBasicCorpus(s: Session): void {
  writeFileSync(join(s.corpus, "alpha.rn"), "{<A wink ^wink5 and a range ^wink[4,6]>}\n");
  mkdirSync(join(s.corpus, "docs"));
  writeFileSync(join(s.corpus, "docs", "beta.md"), "{<pair ^wink{4,5} bare ^wink>}\n");
  writeFileSync(join(s.corpus, "notes.txt"), "plain prose with no tags\n");
}

describe("corpus walk (§2.3.1–§2.3.2)", () => {
  test("indexes exactly the profiled files, skipping dot-paths, node_modules, dist, and symlinks", () => {
    const s = session();
    writeBasicCorpus(s);
    writeFileSync(join(s.corpus, ".hidden.rn"), "{<x ^wink1>}\n");
    mkdirSync(join(s.corpus, ".secret"));
    writeFileSync(join(s.corpus, ".secret", "z.rn"), "{<x ^wink1>}\n");
    mkdirSync(join(s.corpus, "node_modules"));
    writeFileSync(join(s.corpus, "node_modules", "x.rn"), "{<x ^wink1>}\n");
    mkdirSync(join(s.corpus, "dist"));
    writeFileSync(join(s.corpus, "dist", "y.md"), "{<x ^wink1>}\n");
    writeFileSync(join(s.corpus, "binary.png"), "not-a-profiled-extension\n");
    symlinkSync(join(s.corpus, "alpha.rn"), join(s.corpus, "link.rn"));

    const report = s.index();
    expect(report.parsed).toBe(3);
    expect(report.failed).toBe(0);
    const paths = s.rows("SELECT path FROM documents ORDER BY path").map((r) => r.path);
    expect(paths).toEqual(["alpha.rn", "docs/beta.md", "notes.txt"]);
    s.handle.close();
  });

  test("stored node ids are the M1 ids over the corpus-relative DocumentId (§2.6.1)", () => {
    const s = session();
    writeBasicCorpus(s);
    s.index();
    const roots = s.rows(
      "SELECT sequence_id, parent_id, top_id, virtual_kind FROM sequences WHERE document_path = ? AND virtual_kind = 'document'",
      "docs/beta.md",
    );
    expect(roots.length).toBe(1);
    expect(roots[0]!.sequence_id).toBe("docs/beta.md#doc");
    expect(roots[0]!.parent_id).toBeNull();
    expect(roots[0]!.top_id).toBeNull();
    const tops = s.rows(
      "SELECT sequence_id, top_id FROM sequences WHERE document_path = ? AND virtual_kind IS NULL",
      "docs/beta.md",
    );
    expect(tops.length).toBeGreaterThan(0);
    for (const row of tops) {
      expect(String(row.sequence_id).startsWith("docs/beta.md#b")).toBe(true);
    }
    // depth-1 sequences carry themselves as top_id
    const top = tops.find((r) => r.top_id === r.sequence_id);
    expect(top).toBeDefined();
    s.handle.close();
  });

  test("the corpora row records the parser version and a registry digest (§2.6.4)", () => {
    const s = session();
    writeBasicCorpus(s);
    const report = s.index();
    const corpora = s.rows("SELECT parser_version, registry_digest FROM corpora");
    expect(corpora.length).toBe(1);
    expect(corpora[0]!.parser_version).toBe("renown-index/m3-family-v1");
    expect(corpora[0]!.registry_digest).toBe(report.registryDigest);
    expect(String(report.registryDigest)).toMatch(/^[0-9a-f]{64}$/);
    s.handle.close();
  });
});

describe("occurrence and modifier rows (§2.3.6)", () => {
  test("scalar occurrences store exact_key = renown-core exactKey and a closed [v,v] interval row", () => {
    const s = session();
    writeBasicCorpus(s);
    s.index();
    const occ = s.rows(
      "SELECT rag_id, name, lexeme, modifier_kind, exact_key, target_kind, seq FROM occurrences WHERE lexeme = ?",
      "wink5",
    );
    expect(occ.length).toBe(1);
    expect(occ[0]!.name).toBe("wink");
    expect(occ[0]!.exact_key).toBe("wink[5]");
    expect(occ[0]!.modifier_kind).toBe("scalar");
    expect(occ[0]!.target_kind).toBe("sequence");
    expect(occ[0]!.seq).toBe(0);
    const ivl = s.rows("SELECT lo, hi, lo_closed, hi_closed, lo_f, hi_f FROM modifier_intervals WHERE rag_id = ?", String(occ[0]!.rag_id));
    expect(ivl.length).toBe(1);
    expect(ivl[0]!.lo).toBe("5");
    expect(ivl[0]!.hi).toBe("5");
    expect(Number(ivl[0]!.lo_closed)).toBe(1);
    expect(Number(ivl[0]!.hi_closed)).toBe(1);
    // pre-widened float mirrors (§2.6.3): strictly bracket the exact value
    expect(Number(ivl[0]!.lo_f)).toBeLessThan(5);
    expect(Number(ivl[0]!.hi_f)).toBeGreaterThan(5);
    s.handle.close();
  });

  test("interval, set, and bare occurrences store exactly their contract rows", () => {
    const s = session();
    writeBasicCorpus(s);
    s.index();
    const byLexeme = (lexeme: string) =>
      s.rows("SELECT rag_id, modifier_kind, exact_key FROM occurrences WHERE lexeme = ?", lexeme);
    const range = byLexeme("wink[4,6]");
    expect(range[0]!.modifier_kind).toBe("interval");
    expect(s.rows("SELECT lo, hi FROM modifier_intervals WHERE rag_id = ?", String(range[0]!.rag_id))).toEqual([
      { lo: "4", hi: "6" },
    ] as never);
    const set = byLexeme("wink{4,5}");
    expect(set[0]!.modifier_kind).toBe("set");
    const members = s.rows(
      "SELECT value, value_f FROM modifier_set_values WHERE rag_id = ? ORDER BY value_f",
      String(set[0]!.rag_id),
    );
    expect(members.map((m) => m.value)).toEqual(["4", "5"]);
    const bare = byLexeme("wink");
    expect(bare.length).toBe(1);
    expect(bare[0]!.modifier_kind).toBeNull();
    expect(bare[0]!.exact_key).toBe("wink");
    expect(s.rows("SELECT * FROM modifier_intervals WHERE rag_id = ?", String(bare[0]!.rag_id)).length).toBe(0);
    expect(s.rows("SELECT * FROM modifier_set_values WHERE rag_id = ?", String(bare[0]!.rag_id)).length).toBe(0);
    s.handle.close();
  });
});

describe("incremental reindex (§2.3.3–§2.3.4)", () => {
  test("re-indexing an unchanged corpus is the pinned no-op", () => {
    const s = session();
    writeBasicCorpus(s);
    s.index();
    const second = s.index();
    expect(second.parsed).toBe(0);
    expect(second.failed).toBe(0);
    expect(second.removed).toBe(0);
    expect(second.skipped).toBe(3);
    s.handle.close();
  });

  test("an mtime-only touch does not reparse; a byte change reparses exactly that document", () => {
    const s = session();
    writeBasicCorpus(s);
    s.index();
    const future = new Date(Date.now() + 60_000);
    utimesSync(join(s.corpus, "alpha.rn"), future, future);
    expect(s.index().parsed).toBe(0);
    writeFileSync(join(s.corpus, "alpha.rn"), "{<rewritten ^wink9>}\n");
    const report = s.index();
    expect(report.parsed).toBe(1);
    expect(s.rows("SELECT lexeme FROM occurrences WHERE document_path = ?", "alpha.rn").map((r) => r.lexeme)).toEqual([
      "wink9",
    ]);
    s.handle.close();
  });

  test("a registry digest change invalidates every document", () => {
    const s = session();
    writeBasicCorpus(s);
    s.index();
    writeFileSync(join(s.corpus, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
    const report = s.index();
    expect(report.parsed).toBe(3);
    s.handle.close();
  });

  test("deleted files are removed from the index", () => {
    const s = session();
    writeBasicCorpus(s);
    s.index();
    rmSync(join(s.corpus, "notes.txt"));
    const report = s.index();
    expect(report.removed).toBe(1);
    const paths = s.rows("SELECT path FROM documents ORDER BY path").map((r) => r.path);
    expect(paths).toEqual(["alpha.rn", "docs/beta.md"]);
    s.handle.close();
  });
});

describe("failed documents and invalid environments (§2.3.5, §0 fail-closed)", () => {
  test("a declaration-violating document is recorded failed with diagnostics and no rows", () => {
    const s = session();
    writeFileSync(join(s.corpus, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
    writeFileSync(join(s.corpus, "violations.rn"), fixtureText("QUERY_VIOLATIONS"));
    writeFileSync(join(s.corpus, "fine.rn"), "{<ok ^salience30>}\n");
    const report = s.index();
    expect(report.failed).toBe(1);
    const doc = s.rows("SELECT status, diagnostics FROM documents WHERE path = ?", "violations.rn")[0]!;
    expect(doc.status).toBe("failed");
    const diagnostics = JSON.parse(String(doc.diagnostics)) as readonly { code: string }[];
    expect(diagnostics.some((d) => d.code === "RN006")).toBe(true);
    expect(s.rows("SELECT * FROM sequences WHERE document_path = ?", "violations.rn").length).toBe(0);
    expect(s.rows("SELECT * FROM occurrences WHERE document_path = ?", "violations.rn").length).toBe(0);
    const fine = s.rows("SELECT status FROM documents WHERE path = ?", "fine.rn")[0]!;
    expect(fine.status).toBe("ok");
    s.handle.close();
  });

  test("a parse-failing document is recorded failed while the rest of the corpus indexes", () => {
    const s = session();
    writeFileSync(join(s.corpus, "broken.rn"), "{<never closed\n");
    writeFileSync(join(s.corpus, "fine.rn"), "{<ok ^wink1>}\n");
    const report = s.index();
    expect(report.failed).toBe(1);
    expect(s.rows("SELECT status FROM documents WHERE path = ?", "broken.rn")[0]!.status).toBe("failed");
    expect(s.rows("SELECT status FROM documents WHERE path = ?", "fine.rn")[0]!.status).toBe("ok");
    s.handle.close();
  });

  test("an invalid registry environment fails the whole operation with RX006 (§0 fail-closed)", () => {
    const s = session();
    writeBasicCorpus(s);
    mkdirSync(join(s.home, "renown"), { recursive: true });
    writeFileSync(join(s.home, "renown", "registry.json"), fixtureText("REGISTRY_CONFLICT"));
    writeFileSync(join(s.corpus, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
    const outcome = M.indexCorpus(s.handle, s.corpus, s.env);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "RX006")).toBe(true);
    s.handle.close();
  });

  test("schema 2 indexes case-distinct exact forms under one additive family", () => {
    const s = session();
    writeFileSync(
      join(s.corpus, "future.rn"),
      "#!renown/1.1\n{<future\n^Sarthak ^sarthak5 ^SARTHAK[0,1] ^SarThak{2,1}>}\n",
    );
    const outcome = M.indexCorpus(s.handle, s.corpus, s.env);
    expect(outcome.ok).toBe(true);
    expect(s.rows("SELECT grammar_version FROM documents")[0]!.grammar_version).toBe("renown/1.1");
    expect(
      s.rows("SELECT name, base_family, family_algorithm FROM occurrences ORDER BY seq"),
    ).toEqual([
      { name: "Sarthak", base_family: "sarthak", family_algorithm: "base_ascii_v1" },
      { name: "sarthak", base_family: "sarthak", family_algorithm: "base_ascii_v1" },
      { name: "SARTHAK", base_family: "sarthak", family_algorithm: "base_ascii_v1" },
      { name: "SarThak", base_family: "sarthak", family_algorithm: "base_ascii_v1" },
    ]);

    const exact = parseSelector("Sarthak");
    if (!exact.ok) throw new Error("selector failed");
    const exactResult = queryWritten(s.handle, s.corpus, exact.selector);
    expect(exactResult.ok).toBe(true);
    if (exactResult.ok) {
      expect(exactResult.matches.flatMap((match) => match.occurrences.map((hit) => hit.name))).toEqual([
        "Sarthak",
      ]);
    }
    const family = queryFamily(s.handle, s.corpus, "sarthak");
    expect(family.ok).toBe(true);
    if (family.ok) {
      expect(family.family.occurrences.map((hit) => hit.exactName)).toEqual([
        "Sarthak",
        "sarthak",
        "SARTHAK",
        "SarThak",
      ]);
      expect(family.family.occurrences.map((hit) => hit.exactLexeme)).toEqual([
        "Sarthak",
        "sarthak5",
        "SARTHAK[0,1]",
        "SarThak{2,1}",
      ]);
      expect(family.family.occurrences.map((hit) => hit.modifier?.kind ?? null)).toEqual([
        null,
        "scalar",
        "interval",
        "set",
      ]);
      expect(family.family.occurrences.map((hit) => hit.order)).toEqual([0, 1, 2, 3]);
      expect(new Set(family.family.occurrences.map((hit) => hit.ragId)).size).toBe(4);
      expect(family.family.occurrences.map((hit) => [hit.span.startLine, hit.span.endLine])).toEqual([
        [3, 3],
        [3, 3],
        [3, 3],
        [3, 3],
      ]);
      expect(
        family.family.occurrences.every(
          (hit) =>
            hit.provenance.documentPath === "future.rn" &&
            hit.span.path === "future.rn" &&
            hit.targetKind === "sequence" &&
            hit.familyAlgorithm === "base_ascii_v1" &&
            hit.grammarVersion === "renown/1.1",
        ),
      ).toBe(true);
    }
    s.handle.close();
  });

  test("a family-algorithm mismatch rejects reindexing before any corpus row changes", () => {
    const s = session();
    writeBasicCorpus(s);
    s.index();
    const before = s.rows("SELECT rag_id, name, lexeme, exact_key, seq FROM occurrences ORDER BY rag_id");
    s.handle.db.prepare("UPDATE corpora SET family_algorithm = ?").run("future_fold_v9");
    let thrown: unknown;
    try {
      M.indexCorpus(s.handle, s.corpus, s.env);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: "RX002" });
    expect(s.rows("SELECT rag_id, name, lexeme, exact_key, seq FROM occurrences ORDER BY rag_id")).toEqual(before);
    s.handle.close();
  });
});
