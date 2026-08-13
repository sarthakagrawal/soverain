/**
 * `@soverain/renown-index` -- the index database's schema and its opener.
 *
 * Contract: specs/contracts/m2-interfaces.md S2.1 -- `INDEX_SCHEMA_VERSION`,
 * `INDEX_MIGRATIONS` (exactly one migration, version 1), `IndexHandle`,
 * `OpenIndexOptions`, `openIndex`; the migration-1 DDL below is reproduced from
 * that section, where **table and column names are contract** (executors may
 * add non-`UNIQUE` indexes beyond the three named ones, and nothing else).
 * S4.2 pins RX002 as the code a fail-closed schema-version mismatch surfaces
 * with -- it wraps soverain-sqlite's SQ004 (S1.3: "database written by newer
 * code -- fail closed, never best effort").
 *
 * Normative: renown-spec-1.0.md S9.6 -- the exact-selector **posting list** is
 * `idx_occ_written`, keyed `(corpus_id, name, exact_key, target_kind)` so that
 * a written-form lookup for `(name, canonical modifier)` is one index seek;
 * S9.7 -- the **interval index with exact recheck** is `idx_ivl` over the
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
 *   and are rewritten wholesale per document by the indexer (S2.3), so they are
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

// --- S2.1 surface ------------------------------------------------------------

/** The schema version this build writes and is willing to read. */
export const INDEX_SCHEMA_VERSION = 1 as const;

export interface IndexHandle {
  readonly db: SqliteDatabase;
  close(): void;
}

export interface OpenIndexOptions {
  /** Overrides S1.4 resolution entirely (tests, `--db`). */
  readonly db?: string;
  /** Explicit environment (S0 purity: no module here reads `process.env`). */
  readonly env: Readonly<Record<string, string | undefined>>;
}

