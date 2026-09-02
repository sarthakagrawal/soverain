/**
 * Red-phase suite for packages/renown-index/src/schema.ts
 * Contract: specs/contracts/m2-interfaces.md §2.1 (INDEX_SCHEMA_VERSION,
 * INDEX_MIGRATIONS, openIndex, migration-1 DDL: table and column names are
 * contract), §4.2 (RX002 wraps SQ004). Normative: renown-spec-1.0.md §9.6
 * (posting list = idx_occ_written), §9.7 (interval index idx_ivl/idx_setv).
 * Hermetic: every index lives under a temp SOVERAIN_HOME.
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@soverain/soverain-sqlite";
import * as M from "../src/schema.ts";

const home = () => mkdtempSync(join(tmpdir(), "rx-schema-"));

function openTemp() {
  const h = home();
  const handle = M.openIndex({ env: { SOVERAIN_HOME: h } });
  return { h, handle };
}

const TABLES = [
  "corpora",
  "documents",
  "sequences",
  "occurrences",
  "modifier_intervals",
  "modifier_set_values",
  "dimensions",
  "declarations",
] as const;

describe("schema constants (§2.1)", () => {
  test("INDEX_SCHEMA_VERSION is 2 with append-only migrations 1 and 2", () => {
    expect(M.INDEX_SCHEMA_VERSION).toBe(2);
    expect(M.INDEX_MIGRATIONS.length).toBe(2);
    expect(M.INDEX_MIGRATIONS[0]!.version).toBe(1);
    expect(M.INDEX_MIGRATIONS[1]!.version).toBe(2);
    expect(M.INDEX_MIGRATIONS[0]!.statements.length).toBeGreaterThan(0);
  });
});

describe("openIndex (§2.1)", () => {
  test("resolves component 'renown', file 'index.db' under SOVERAIN_HOME and migrates to version 2", () => {
    const { h, handle } = openTemp();
    expect(handle.db.path).toBe(join(h, "renown", "index.db"));
    expect(existsSync(join(h, "renown", "index.db"))).toBe(true);
    expect(handle.db.userVersion()).toBe(2);
    handle.close();
  });

  test("options.db overrides the resolved path", () => {
    const h = home();
    const custom = join(h, "elsewhere", "custom.db");
    const handle = M.openIndex({ db: custom, env: { SOVERAIN_HOME: h } });
    expect(handle.db.path).toBe(custom);
    expect(existsSync(custom)).toBe(true);
    handle.close();
  });

  test("re-opening an initialized index is a no-op at version 2", () => {
    const h = home();
    const first = M.openIndex({ env: { SOVERAIN_HOME: h } });
    first.close();
    const second = M.openIndex({ env: { SOVERAIN_HOME: h } });
    expect(second.db.userVersion()).toBe(2);
    second.close();
  });

  test("a database written by newer code surfaces as RX002", () => {
    const h = home();
    const path = join(h, "renown", "index.db");
    const raw = openDatabase(path);
    raw.exec("PRAGMA user_version = 99");
    raw.close();
    let code: string | null = null;
    try {
      M.openIndex({ env: { SOVERAIN_HOME: h } });
    } catch (error) {
      code = (error as { code?: string }).code ?? null;
    }
    expect(code).toBe("RX002");
  });
});

describe("migration 1 DDL (§2.1 — names are contract)", () => {
  test("creates the eight contract tables", () => {
    const { handle } = openTemp();
    const names = handle.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => String(r.name));
    for (const table of TABLES) expect(names).toContain(table);
    handle.close();
  });

  test("creates the three exact/modifier indexes and dedicated family posting index", () => {
    const { handle } = openTemp();
    const names = handle.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
      .all()
      .map((r) => String(r.name));
    expect(names).toContain("idx_occ_written");
    expect(names).toContain("idx_ivl");
    expect(names).toContain("idx_setv");
    expect(names).toContain("idx_occ_family");
    handle.close();
  });

  test("migration 2 preserves schema-1 exact rows while deriving lowercase family metadata", () => {
    const h = home();
    const path = join(h, "legacy.db");
    const raw = openDatabase(path);
    for (const statement of M.INDEX_MIGRATIONS[0]!.statements) raw.exec(statement);
    raw.prepare(
      "INSERT INTO corpora (corpus_id, root, registry_digest, parser_version, indexed_at) VALUES (?, ?, ?, ?, ?)",
    ).run(1, "/tmp/legacy", "d", "renown-index/m2", "2026-07-27T00:00:00Z");
    raw.prepare(
      "INSERT INTO documents (corpus_id, path, profile, content_sha256, byte_length, status) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(1, "a.rn", "markdown", "0".repeat(64), 10, "ok");
    raw.prepare(
      "INSERT INTO occurrences (rag_id, corpus_id, document_path, target_id, target_kind, level0_id, name, lexeme, modifier_kind, exact_key, start_byte, end_byte, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("a.rn#b3-7", 1, "a.rn", "a.rn#b0-10", "sequence", "a.rn#b3-7", "lower", "lower", null, "lower|bare", 3, 8, 0);
    raw.exec("PRAGMA user_version = 1");
    raw.close();

    const migrated = M.openIndex({ db: path, env: {} });
    const row = migrated.db.prepare(
      "SELECT name, lexeme, exact_key, seq, base_family, family_algorithm, start_line, end_line FROM occurrences",
    ).get()!;
    expect(row).toEqual({
      name: "lower",
      lexeme: "lower",
      exact_key: "lower|bare",
      seq: 0,
      base_family: "lower",
      family_algorithm: "base_ascii_v1",
      start_line: null,
      end_line: null,
    });
    expect(migrated.db.prepare("SELECT grammar_version FROM documents").get()!.grammar_version).toBe("renown/1.0");
    migrated.close();
  });

  test("documents.status is CHECK-constrained to ok|failed", () => {
    const { handle } = openTemp();
    handle.db
      .prepare(
        "INSERT INTO corpora (corpus_id, root, registry_digest, parser_version, indexed_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(1, "/tmp/x", "d", "renown-index/m2", "2026-07-27T00:00:00Z");
    const insert = handle.db.prepare(
      "INSERT INTO documents (corpus_id, path, profile, content_sha256, byte_length, status) VALUES (?, ?, ?, ?, ?, ?)",
    );
    insert.run(1, "a.rn", "markdown", "0".repeat(64), 10, "ok");
    expect(() => insert.run(1, "b.rn", "markdown", "0".repeat(64), 10, "weird")).toThrow();
    handle.close();
  });

  test("documents are UNIQUE per (corpus_id, path)", () => {
    const { handle } = openTemp();
    handle.db
      .prepare(
        "INSERT INTO corpora (corpus_id, root, registry_digest, parser_version, indexed_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(1, "/tmp/x", "d", "renown-index/m2", "2026-07-27T00:00:00Z");
    const insert = handle.db.prepare(
      "INSERT INTO documents (corpus_id, path, profile, content_sha256, byte_length, status) VALUES (?, ?, ?, ?, ?, ?)",
    );
    insert.run(1, "a.rn", "markdown", "0".repeat(64), 10, "ok");
    expect(() => insert.run(1, "a.rn", "markdown", "1".repeat(64), 12, "ok")).toThrow();
    handle.close();
  });

  test("deleting a corpus cascades its documents (foreign_keys are ON)", () => {
    const { handle } = openTemp();
    handle.db
      .prepare(
        "INSERT INTO corpora (corpus_id, root, registry_digest, parser_version, indexed_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(1, "/tmp/x", "d", "renown-index/m2", "2026-07-27T00:00:00Z");
    handle.db
      .prepare(
        "INSERT INTO documents (corpus_id, path, profile, content_sha256, byte_length, status) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(1, "a.rn", "markdown", "0".repeat(64), 10, "ok");
    handle.db.prepare("DELETE FROM corpora WHERE corpus_id = ?").run(1);
    expect(handle.db.prepare("SELECT count(*) AS n FROM documents").get()!.n).toBe(0);
    handle.close();
  });
});
