/**
 * `@soverain/soverain-sqlite` — the package's entire public surface, flat.
 *
 * Contract: specs/contracts/m2-interfaces.rn §0 ("both packages re-export their
 * entire public surface flat from `src/index.ts`") and §1.1, which enumerates
 * exactly what follows. Guarded by [ADR-0006]. The re-exports are named rather
 * than star-form so that "nothing else" is checkable by reading this file:
 * adding an export to `db.ts` cannot silently widen the package surface.
 *
 * `src/db.ts` is the single implementation module (§1). No deep imports by any
 * consumer, ever (§0).
 */

// ─── §1.1 types ──────────────────────────────────────────────────────────────

export type {
  SqliteRuntime,
  SqliteValue,
  SqliteRow,
  SqliteRunResult,
  SqliteStatement,
  SqliteDatabase,
  OpenOptions,
  Migration,
  MigrationReport,
  SqCode,
} from "./db.js";

// ─── §1.1 values: the seam, migrations, resolution, and the error class ──────

export {
  openDatabase,
  migrate,
  resolveDataDir,
  resolveDatabasePath,
  SqliteError,
} from "./db.js";
