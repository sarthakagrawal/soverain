/**
 * `@soverain/renown-index` — the index database's schema and its opener.
 *
 * Contract: specs/contracts/m2-interfaces.md §2.1 — `INDEX_SCHEMA_VERSION`,
 * `INDEX_MIGRATIONS` (append-only migrations), `IndexHandle`,
 * `OpenIndexOptions`, `openIndex`; the migration-1 DDL below is reproduced from
 * that section, where **table and column names are contract** (executors may
 * add non-`UNIQUE` indexes beyond the three named ones, and nothing else).
 * §4.2 pins RX002 as the code a fail-closed schema-version mismatch surfaces
 * with — it wraps soverain-sqlite's SQ004 (§1.3: "database written by newer
 * code — fail closed, never best effort").
 *
 * Normative: renown-spec-1.0.md §9.6 — the exact-selector **posting list** is
 * `idx_occ_written`, keyed `(corpus_id, name, exact_key, target_kind)` so that
 * a written-form lookup for `(name, canonical modifier)` is one index seek;
 * §9.7 — the **interval index with exact recheck** is `idx_ivl` over the
 * pre-widened float mirrors plus `idx_setv` over set members, both of which
 * over-approximate on purpose and are rechecked exactly against the canonical
 * decimal columns (`lo`/`hi`/`value`) that sit beside them.
 *
 * Two design notes the DDL encodes rather than states:
 *
 * - Every table carries `corpus_id` and keys on it, so a corpus is a partition
 *   of the file: one index database can hold several roots without a query ever
 *   crossing between them.
 * - Only `documents` declares a foreign key (`ON DELETE CASCADE` to `corpora`).
 *   The derived tables key on `(corpus_id, rag_id)`/`(corpus_id, sequence_id)`
 *   and are rewritten wholesale per document by the indexer (§2.3), so they are
 *   cleaned by that rewrite rather than by cascade.
 *
 * IO happens only inside `openIndex`, and only through soverain-sqlite.
 */
import {
  migrate,
  openDatabase,
  resolveDatabasePath,
  SqliteError,
  type Migration,
  type SqliteDatabase,
} from "@soverain/soverain-sqlite";

import { RenownIndexError } from "./errors.js";

// ─── §2.1 surface ────────────────────────────────────────────────────────────

/** The schema version this build writes and is willing to read. */
export const INDEX_SCHEMA_VERSION = 2 as const;

export interface IndexHandle {
  readonly db: SqliteDatabase;
  close(): void;
}

export interface OpenIndexOptions {
  /** Overrides §1.4 resolution entirely (tests, `--db`). */
  readonly db?: string;
  /** Explicit environment (§0 purity: no module here reads `process.env`). */
  readonly env: Readonly<Record<string, string | undefined>>;
}

// ─── §2.1 migration 1 DDL ────────────────────────────────────────────────────

/**
 * One statement per array element: `migrate` (§1.3) runs the list inside a
 * single transaction and stamps `user_version` itself, so `statements` carry
 * DDL only — never a `PRAGMA user_version` of their own.
 */
const MIGRATION_1: readonly string[] = [
  `CREATE TABLE corpora (
  corpus_id INTEGER PRIMARY KEY,
  root TEXT NOT NULL UNIQUE,              -- canonical absolute path (realpath)
  registry_digest TEXT NOT NULL,          -- §2.3 environment digest
  parser_version TEXT NOT NULL,           -- implementation parser contract
  indexed_at TEXT NOT NULL                -- ISO-8601 UTC seconds ("…Z")
)`,
  `CREATE TABLE documents (
  document_id INTEGER PRIMARY KEY,
  corpus_id INTEGER NOT NULL REFERENCES corpora(corpus_id) ON DELETE CASCADE,
  path TEXT NOT NULL,                     -- forward-slash path relative to root = DocumentId
  profile TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  byte_length INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok','failed')),
  diagnostics TEXT,                       -- JSON array of RenownDiagnostic; NULL when ok
  UNIQUE (corpus_id, path)
)`,
  `CREATE TABLE sequences (
  sequence_id TEXT NOT NULL,              -- m1-interfaces §1.9.2 node id
  corpus_id INTEGER NOT NULL,
  document_path TEXT NOT NULL,
  parent_id TEXT,                         -- NULL only for the document root row
  top_id TEXT,                            -- depth-1 (maximal non-virtual) ancestor; self for top-level; NULL for the root row
  virtual_kind TEXT,                      -- 'document' | NULL (corpus roots are not stored)
  start_byte INTEGER, end_byte INTEGER, start_line INTEGER, end_line INTEGER,
  value TEXT NOT NULL,
  PRIMARY KEY (corpus_id, sequence_id)
)`,
  `CREATE TABLE occurrences (
  rag_id TEXT NOT NULL,                   -- node id over the lexeme span (§1.9.3)
  corpus_id INTEGER NOT NULL,
  document_path TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('sequence','rag')),
  level0_id TEXT NOT NULL,                -- itself when target_kind='sequence'; else its level-0 ancestor occurrence
  name TEXT NOT NULL,
  lexeme TEXT NOT NULL,                   -- as written
  modifier_kind TEXT CHECK (modifier_kind IN ('scalar','interval','set')), -- NULL = bare
  exact_key TEXT NOT NULL,                -- renown-core exactKey(name, modifier)
  start_byte INTEGER NOT NULL, end_byte INTEGER NOT NULL,
  seq INTEGER NOT NULL,                   -- written order within the document, 0-based
  PRIMARY KEY (corpus_id, rag_id)
)`,
  // renown-spec §9.6: the exact-selector posting list.
  `CREATE INDEX idx_occ_written ON occurrences (corpus_id, name, exact_key, target_kind)`,
  `CREATE TABLE modifier_intervals (          -- scalars stored as closed [v,v]; sets excluded
  corpus_id INTEGER NOT NULL, rag_id TEXT NOT NULL, name TEXT NOT NULL,
  lo TEXT NOT NULL, hi TEXT NOT NULL,      -- canonical decimal strings (exact)
  lo_closed INTEGER NOT NULL, hi_closed INTEGER NOT NULL,
  lo_f REAL NOT NULL, hi_f REAL NOT NULL,  -- pre-widened float mirrors (§2.6.3)
  PRIMARY KEY (corpus_id, rag_id)
)`,
  // renown-spec §9.7: the widened interval index; §2.6.3 rechecks it exactly.
  `CREATE INDEX idx_ivl ON modifier_intervals (corpus_id, name, lo_f, hi_f)`,
  `CREATE TABLE modifier_set_values (
  corpus_id INTEGER NOT NULL, rag_id TEXT NOT NULL, name TEXT NOT NULL,
  value TEXT NOT NULL, value_f REAL NOT NULL,
  PRIMARY KEY (corpus_id, rag_id, value)
)`,
  `CREATE INDEX idx_setv ON modifier_set_values (corpus_id, name, value_f)`,
  `CREATE TABLE dimensions (
  corpus_id INTEGER NOT NULL, name TEXT NOT NULL,
  scale TEXT NOT NULL, encoding TEXT, integers_only INTEGER NOT NULL,
  domain_lo TEXT, domain_hi TEXT, lo_closed INTEGER, hi_closed INTEGER,
  pool TEXT NOT NULL,
  PRIMARY KEY (corpus_id, name)
)`,
  `CREATE TABLE declarations (
  corpus_id INTEGER NOT NULL, tag_name TEXT NOT NULL,
  dimension TEXT NOT NULL, required INTEGER NOT NULL,
  modifier_kinds TEXT,                     -- JSON array or NULL
  PRIMARY KEY (corpus_id, tag_name)
)`,
];

/**
 * Renown 1.1's projection layer. Existing schema-1 rows are necessarily
 * lowercase Renown 1.0, so their exact name is already their base-family key.
 * The UPDATE preserves every pre-existing exact-identity field and ordering
 * field byte-for-byte while adding the independently queryable projection.
 */
const MIGRATION_2: readonly string[] = [
  `ALTER TABLE corpora ADD COLUMN family_algorithm TEXT NOT NULL DEFAULT 'base_ascii_v1'`,
  `ALTER TABLE documents ADD COLUMN grammar_version TEXT NOT NULL DEFAULT 'renown/1.0'`,
  `ALTER TABLE occurrences ADD COLUMN base_family TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE occurrences ADD COLUMN family_algorithm TEXT NOT NULL DEFAULT 'base_ascii_v1'`,
  `ALTER TABLE occurrences ADD COLUMN start_line INTEGER`,
  `ALTER TABLE occurrences ADD COLUMN end_line INTEGER`,
  `UPDATE occurrences SET base_family = name WHERE base_family = ''`,
  `CREATE INDEX idx_occ_family ON occurrences (corpus_id, base_family, family_algorithm, target_kind)`,
];

/**
 * There are no down-migrations (§1.3). Migration 1 remains frozen; migration 2
 * only adds projection metadata and its posting index.
 */
export const INDEX_MIGRATIONS: readonly Migration[] = [
  { version: 1, statements: MIGRATION_1 },
  { version: INDEX_SCHEMA_VERSION, statements: MIGRATION_2 },
];

// ─── §2.1 openIndex ──────────────────────────────────────────────────────────

/** §1.4: the index lives at `<data dir>/index.db` for component `renown`. */
const INDEX_COMPONENT = "renown";
const INDEX_FILENAME = "index.db";

/**
 * §2.1: resolve (component `"renown"`, file `"index.db"`, unless `options.db`
 * names one outright), open, migrate.
 *
 * Idempotent: `migrate` is a no-op on a database already at the target version,
 * so re-opening an initialized index costs one `PRAGMA user_version` read.
 *
 * A `user_version` this build has never seen is SQ004 inside soverain-sqlite
 * and RX002 here (§4.2) — the database is closed on the way out so that a
 * caller who catches RX002 does not leak the handle. Any other failure is left
 * alone: a `SqliteError` about a path or a driver is not a schema-version
 * problem and must not be relabelled as one.
 */
export function openIndex(options: OpenIndexOptions): IndexHandle {
  const path =
    options.db ?? resolveDatabasePath(INDEX_COMPONENT, INDEX_FILENAME, options.env);
  const db = openDatabase(path);

  try {
    migrate(db, INDEX_MIGRATIONS);
  } catch (error) {
    db.close();
    if (error instanceof SqliteError && error.code === "SQ004") {
      throw new RenownIndexError(
        "RX002",
        `index at ${path} was written by newer code (this build reads schema version ${INDEX_SCHEMA_VERSION})`,
        { cause: error },
      );
    }
    throw error;
  }

  return {
    db,
    close(): void {
      db.close();
    },
  };
}
