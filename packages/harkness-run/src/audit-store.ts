/**
 * `SqliteAuditStore` — the append-only audit trail on disk.
 *
 * Contract: specs/contracts/m3-interfaces.rn §2.3 (binding, ADR-0006) — the
 * pinned schema v1 `audit_records` table, `AUDIT_MIGRATIONS` as a single
 * version-1 migration, `resolveDatabasePath("hark", "audit.db", env)` unless
 * `options.db` names a file outright, `append` validating through
 * `validateAuditRecord`, `tail` newest first, `query` filtering by workspace,
 * kind and lower time bound, and the append-only surface: nothing here rewrites
 * or removes a row, neither in the class nor in the SQL — conformance greps
 * both; §4 (HK101 wraps storage failures, HK002 is a malformed record).
 * Normative: authority-model-1.0 §6 (the audit log is append-only and
 * queryable, and every record carries the policy/workspace/revision binding
 * that core's boundary already enforces).
 * architecture.rn §2.3: this module is the declared cross-stream DAG edge from
 * harkness-run to `@soverain/soverain-sqlite`; the sqlite seam is reached only
 * through that package's public surface.
 *
 * The store owns real IO, which is why it lives here and not in core (§0
 * purity): core declares the record shape and the `AuditSink` seam, and this
 * class is the one implementation of that seam that survives the process.
 *
 * Everything the store persists has already passed core's arktype boundary, so
 * reads reconstruct rather than re-parse: the two columns that differ in shape
 * from the record — `shadowed`, stored as SQLite's INTEGER 0/1 because SQLite
 * has no boolean type, and `principalContext`, split into the flat `principal`
 * and `tool` columns the pinned schema names — are the only places a row and a
 * record are not literally the same thing.
 */
/**
 * {<This store is the sqlite-backed half of the append-only audit trail: every
 * row physically persists exactly what the pinned schema names, reached only
 * through `@soverain/soverain-sqlite`'s public surface, never a raw driver.
 * ^sqlite>}
 */
import {
  migrate,
  openDatabase,
  resolveDatabasePath,
} from "@soverain/soverain-sqlite";
import type { Migration, SqliteDatabase, SqliteRow, SqliteValue } from "@soverain/soverain-sqlite";

import { HarknessError, validateAuditRecord } from "@soverain/harkness-core";
import type { AuditKind, AuditRecord, AuditSink, EnforcementMode } from "@soverain/harkness-core";

// --- §2.3 schema v1 (pinned) -------------------------------------------------

/**
 * The pinned table, spelled exactly as §2.3 spells it. `rowid INTEGER PRIMARY
 * KEY` is the declared column *and* SQLite's insertion-ordered rowid alias,
 * which is what makes "newest first" a total order even when two records share
 * a timestamp: the clock has one-second resolution, so ordering by `timestamp`
 * alone would leave same-second records unordered.
 *
 * There are no down-migrations (m2-interfaces §1.3), so v1 is frozen the moment
 * it ships and this list only ever grows.
 */
const AUDIT_SCHEMA_VERSION = 1;

const MIGRATION_1: readonly string[] = [
  `CREATE TABLE audit_records (
  rowid INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  policy_digest TEXT NOT NULL,
  workspace_identity TEXT NOT NULL,
  grounding_revision TEXT NOT NULL,
  canonical_resource_decision TEXT NOT NULL,
  enforcement TEXT NOT NULL,
  shadowed INTEGER NOT NULL,
  principal TEXT NOT NULL,
  tool TEXT NOT NULL
)`,
];

/** §2.3: version 1, one table, nothing else. */
export const AUDIT_MIGRATIONS: readonly Migration[] = [
  { version: AUDIT_SCHEMA_VERSION, statements: MIGRATION_1 },
];

// --- §1.4 placement ----------------------------------------------------------

/** §1.4 resolution: the trail lives at `<data dir>/audit.db` for component `hark`. */
const AUDIT_COMPONENT = "hark";
const AUDIT_FILENAME = "audit.db";

// --- §2.3 the declared surface ----------------------------------------------

export interface AuditStoreOptions {
  readonly db?: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

/** The column order every statement below shares — insert params and read alike. */
const COLUMNS =
  "kind, timestamp, policy_digest, workspace_identity, grounding_revision, canonical_resource_decision, enforcement, shadowed, principal, tool";

const INSERT_SQL = `INSERT INTO audit_records (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const SELECT_SQL = `SELECT ${COLUMNS} FROM audit_records`;

/** The reconstruction half of the round trip (see the header note on the two shaped columns). */
function toRecord(row: SqliteRow): AuditRecord {
  return Object.freeze({
    kind: String(row["kind"]) as AuditKind,
    timestamp: String(row["timestamp"]),
    policyDigest: String(row["policy_digest"]),
    workspaceIdentity: String(row["workspace_identity"]),
    groundingRevision: String(row["grounding_revision"]),
    canonicalResourceDecision: String(row["canonical_resource_decision"]),
    enforcement: String(row["enforcement"]) as EnforcementMode,
    shadowed: Number(row["shadowed"]) !== 0,
    principalContext: Object.freeze({
      principal: String(row["principal"]),
      tool: String(row["tool"]),
    }),
  });
}

/**
 * §2.3. `implements AuditSink` is the whole mutating surface: `append`, and
 * nothing else. `tail`, `query` and `close` only read or release — no method
 * here rewrites, removes, clears, truncates or prunes a row, and adding one
 * would break authority-model §6 as well as the conformance grep.
 */
export class SqliteAuditStore implements AuditSink {
  readonly #db: SqliteDatabase;

  /**
   * Resolve (unless `options.db` names a file), open — `openDatabase` creates
   * the parent directory — and migrate. Idempotent: re-opening an initialized
   * trail costs one `PRAGMA user_version` read. A failure while migrating
   * closes the handle rather than leaking it, and surfaces as HK101: from a
   * caller's side an audit store that cannot establish its schema is a storage
   * failure like any other.
   */
  constructor(options: AuditStoreOptions) {
    const path = options.db ?? resolveDatabasePath(AUDIT_COMPONENT, AUDIT_FILENAME, options.env);
    let db: SqliteDatabase;
    try {
      db = openDatabase(path);
    } catch (cause) {
      throw new HarknessError("HK101", `cannot open audit store at ${path}`, { cause });
    }

    try {
      migrate(db, AUDIT_MIGRATIONS);
    } catch (cause) {
      db.close();
      throw new HarknessError("HK101", `cannot migrate audit store at ${path}`, { cause });
    }

    this.#db = db;
  }

  /**
   * The one way the log grows. Validation happens first and on the caller's
   * value, so a malformed record is refused *before* any storage is touched —
   * nothing partial is ever stored (HK002, core's invalid-input code; §4 keeps
   * HK101 for storage failures alone).
   */
  append(record: AuditRecord): void {
    const outcome = validateAuditRecord(record);
    if (!outcome.ok) {
      const detail = outcome.errors.map((error) => error.message).join("; ");
      throw new HarknessError("HK002", `refusing to store an invalid audit record: ${detail}`);
    }

    const stored = outcome.record;
    try {
      this.#db
        .prepare(INSERT_SQL)
        .run(
          stored.kind,
          stored.timestamp,
          stored.policyDigest,
          stored.workspaceIdentity,
          stored.groundingRevision,
          stored.canonicalResourceDecision,
          stored.enforcement,
          stored.shadowed ? 1 : 0,
          stored.principalContext.principal,
          stored.principalContext.tool,
        );
    } catch (cause) {
      throw new HarknessError("HK101", `cannot append audit record to ${this.#db.path}`, { cause });
    }
  }

  /** §2.3: newest first, by insertion order, capped at `limit`. */
  tail(limit: number): readonly AuditRecord[] {
    return this.#read(`${SELECT_SQL} ORDER BY rowid DESC LIMIT ?`, [limit]);
  }

  /**
   * §2.3: each filter is optional and they conjoin; `since` is a lower bound
   * *inclusive* of records at the timestamp itself. ISO-8601 UTC timestamps
   * (§1.1 `Clock`) compare correctly as text, so the bound is a plain `>=`.
   * The result keeps `tail`'s newest-first order.
   */
  query(filter: {
    readonly workspaceId?: string;
    readonly kind?: AuditKind;
    readonly since?: string;
  }): readonly AuditRecord[] {
    const conditions: string[] = [];
    const params: SqliteValue[] = [];

    if (filter.workspaceId !== undefined) {
      conditions.push("workspace_identity = ?");
      params.push(filter.workspaceId);
    }
    if (filter.kind !== undefined) {
      conditions.push("kind = ?");
      params.push(filter.kind);
    }
    if (filter.since !== undefined) {
      conditions.push("timestamp >= ?");
      params.push(filter.since);
    }

    const where = conditions.length === 0 ? "" : ` WHERE ${conditions.join(" AND ")}`;
    return this.#read(`${SELECT_SQL}${where} ORDER BY rowid DESC`, params);
  }

  close(): void {
    this.#db.close();
  }

  /** Both read paths share one HK101 wrapper (§4: storage errors on append *or* query). */
  #read(sql: string, params: readonly SqliteValue[]): readonly AuditRecord[] {
    try {
      return Object.freeze(this.#db.prepare(sql).all(...params).map(toRecord));
    } catch (cause) {
      throw new HarknessError("HK101", `cannot read audit records from ${this.#db.path}`, { cause });
    }
  }
}
