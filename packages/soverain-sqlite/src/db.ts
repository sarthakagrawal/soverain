/**
 * `@soverain/soverain-sqlite` — the whole package, one module.
 *
 * Contract: specs/contracts/m2-interfaces.md §1 — §1.1 (surface), §1.2 (the
 * dual runtime seam), §1.3 (migration discipline), §1.4 (`$SOVERAIN_HOME`
 * resolution), §4.1 (SQ codes). Normative: ADR-0003 §2 — zero native
 * dependencies: SQLite arrives as a *runtime builtin* (`bun:sqlite` under Bun,
 * `node:sqlite`'s `DatabaseSync` under Node), never as an npm package. This
 * file therefore imports nothing outside `node:` builtins, and the two drivers
 * are reached through `createRequire` so that neither module id ever appears in
 * a static import (§1.2.2): a static `import "bun:sqlite"` would fail to
 * resolve under Node and vice versa.
 *
 * The seam is deliberately narrow — prepare / exec / close plus positional `?`
 * parameters (§1.2.3) — because that is the intersection where both drivers
 * behave identically. Everything richer (named parameters, `safeIntegers`,
 * driver-specific transaction helpers) stays outside the contract.
 *
 * Misuse throws `SqliteError` with a stable §4.1 code (m1-interfaces §0: the
 * error style is "discriminated outcomes at hostile-input boundaries, throws
 * for programmer misuse"). Nothing here parses untrusted input, so everything
 * here throws.
 *
 * IO happens in exactly two places: `openDatabase` (which may `mkdir -p` a
 * parent directory) and nowhere else — in particular §1.4 resolution is pure
 * string arithmetic and never creates a directory.
 */
import { existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";

// ─── §1.1 surface types ──────────────────────────────────────────────────────

export type SqliteRuntime = "bun" | "node";
export type SqliteValue = null | number | bigint | string | Uint8Array;
export type SqliteRow = Readonly<Record<string, SqliteValue>>;

export interface SqliteRunResult {
  readonly changes: number;
  readonly lastInsertRowid: number | bigint;
}

export interface SqliteStatement {
  run(...params: readonly SqliteValue[]): SqliteRunResult;
  get(...params: readonly SqliteValue[]): SqliteRow | undefined;
  all(...params: readonly SqliteValue[]): readonly SqliteRow[];
}

export interface SqliteDatabase {
  readonly path: string;
  readonly runtime: SqliteRuntime;
  prepare(sql: string): SqliteStatement;
  exec(sql: string): void;
  transaction<T>(fn: () => T): T;
  userVersion(): number;
  close(): void;
}

export interface OpenOptions {
  readonly readonly?: boolean;
  readonly create?: boolean;
}

export interface Migration {
  readonly version: number;
  readonly statements: readonly string[];
}

export interface MigrationReport {
  readonly applied: readonly number[];
  readonly userVersion: number;
}

/** §4.1. The full code set — no other code is ever thrown by this package. */
export type SqCode = "SQ001" | "SQ002" | "SQ003" | "SQ004" | "SQ005" | "SQ006" | "SQ007";

/**
 * The package's only error class (§1.1). `code` is the stable identity;
 * `message` is free-form and may change without a contract change.
 */
export class SqliteError extends Error {
  readonly code: SqCode;

  constructor(code: SqCode, message: string, options?: { readonly cause?: unknown }) {
    super(message, options === undefined ? undefined : { cause: options.cause });
    this.name = "SqliteError";
    this.code = code;
  }
}

// ─── §1.2 the dual runtime seam ──────────────────────────────────────────────

/**
 * The narrow shape both drivers already satisfy. `bun:sqlite`'s `Database` and
 * `node:sqlite`'s `DatabaseSync` are structurally compatible here; every
 * difference (constructor options, `get()` returning `null` under Bun and
 * `undefined` under Node, `changes` widening to `bigint`) is normalized by the
 * wrappers below rather than leaking to consumers.
 */
interface DriverStatement {
  run(...params: readonly SqliteValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...params: readonly SqliteValue[]): Record<string, SqliteValue> | null | undefined;
  all(...params: readonly SqliteValue[]): readonly Record<string, SqliteValue>[];
}

interface DriverDatabase {
  prepare(sql: string): DriverStatement;
  exec(sql: string): void;
  close(): void;
}

type DriverOpen = (path: string, readOnly: boolean, create: boolean) => DriverDatabase;

/** §1.2.1 detection: the presence of `process.versions.bun` decides, nothing else. */
function detectRuntime(): SqliteRuntime {
  return typeof process.versions.bun === "string" ? "bun" : "node";
}

let cachedRuntime: SqliteRuntime | null = null;
let cachedOpen: DriverOpen | null = null;

/**
 * §1.2.2: load the runtime's own builtin synchronously through
 * `createRequire(import.meta.url)`. The `require` call is the only statement
 * inside the `try` — a driver that loads but then fails to open a particular
 * file is SQ007 (open failed), not SQ001 (no usable driver).
 */
function driverFor(runtime: SqliteRuntime): DriverOpen {
  const cached = cachedOpen;
  if (cached !== null && cachedRuntime === runtime) return cached;

  const require = createRequire(import.meta.url);
  let open: DriverOpen;

  if (runtime === "bun") {
    let Database: new (path: string, options: Record<string, boolean>) => DriverDatabase;
    try {
      ({ Database } = require("bun:sqlite") as { Database: typeof Database });
    } catch (cause) {
      throw new SqliteError("SQ001", "no usable sqlite driver: bun:sqlite is unavailable", { cause });
    }
    // Bun rejects `{ create: false, readwrite: false }` outright (it demands at
    // least one of READONLY/READWRITE), so the three flags are always spelled.
    open = (path, readOnly, create) =>
      new Database(path, { readonly: readOnly, readwrite: !readOnly, create: create && !readOnly });
  } else {
    let DatabaseSync: new (path: string, options?: Record<string, boolean>) => DriverDatabase;
    try {
      ({ DatabaseSync } = require("node:sqlite") as { DatabaseSync: typeof DatabaseSync });
    } catch (cause) {
      throw new SqliteError("SQ001", "no usable sqlite driver: node:sqlite is unavailable", { cause });
    }
    // `DatabaseSync` has no "must already exist" switch; `create: false` is
    // enforced by `openDatabase` itself, uniformly across both runtimes.
    open = (path, readOnly) => new DatabaseSync(path, readOnly ? { readOnly: true } : {});
  }

  cachedRuntime = runtime;
  cachedOpen = open;
  return open;
}

const MEMORY_PATH = ":memory:";

/**
 * §1.2.4, in this exact order, for every non-readonly database. `journal_mode`
 * is meaningless for an in-memory database (SQLite silently answers `memory`),
 * so it is skipped there and the remaining three still apply.
 */
function applyOpenPragmas(driver: DriverDatabase, path: string): void {
  if (path !== MEMORY_PATH) driver.exec("PRAGMA journal_mode = WAL");
  driver.exec("PRAGMA foreign_keys = ON");
  driver.exec("PRAGMA synchronous = NORMAL");
  driver.exec("PRAGMA busy_timeout = 5000");
}

class Handle implements SqliteDatabase {
  readonly path: string;
  readonly runtime: SqliteRuntime;
  readonly #driver: DriverDatabase;
  #closed = false;
  #inTransaction = false;

  constructor(path: string, runtime: SqliteRuntime, driver: DriverDatabase) {
    this.path = path;
    this.runtime = runtime;
    this.#driver = driver;
  }

  /** Every entry point funnels through here: use after `close()` is SQ006. */
  assertOpen(): void {
    if (this.#closed) {
      throw new SqliteError("SQ006", `database ${this.path} is closed`);
    }
  }

  prepare(sql: string): SqliteStatement {
    this.assertOpen();
    return new Statement(this, this.#driver.prepare(sql));
  }

  exec(sql: string): void {
    this.assertOpen();
    this.#driver.exec(sql);
  }

  /**
   * §1.2.6. `BEGIN IMMEDIATE` takes the write lock up front, so a busy writer
   * is reported at the start of the transaction rather than at its commit.
   * v1 has no savepoint emulation: nesting is a programmer error (SQ005), and
   * it is detected *before* any `BEGIN`, leaving the outer transaction intact
   * to roll back on the way out.
   */
  transaction<T>(fn: () => T): T {
    this.assertOpen();
    if (this.#inTransaction) {
      throw new SqliteError("SQ005", "nested transaction: no savepoint emulation in v1");
    }

    this.#driver.exec("BEGIN IMMEDIATE");
    this.#inTransaction = true;
    let result: T;
    try {
      result = fn();
    } catch (error) {
      this.#inTransaction = false;
      this.#driver.exec("ROLLBACK");
      throw error;
    }
    this.#inTransaction = false;
    this.#driver.exec("COMMIT");
    return result;
  }

  userVersion(): number {
    this.assertOpen();
    const row = this.#driver.prepare("PRAGMA user_version").get();
    return Number(row?.["user_version"] ?? 0);
  }

  /** Idempotent (§1.1): closing twice is not an error, using it after is. */
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#driver.close();
  }
}

class Statement implements SqliteStatement {
  readonly #handle: Handle;
  readonly #statement: DriverStatement;

  constructor(handle: Handle, statement: DriverStatement) {
    this.#handle = handle;
    this.#statement = statement;
  }

  run(...params: readonly SqliteValue[]): SqliteRunResult {
    this.#handle.assertOpen();
    const result = this.#statement.run(...params);
    // `changes` widens to bigint on some drivers; the contract pins it to
    // `number` and reserves bigint for `lastInsertRowid` alone (§1.2.3).
    return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
  }

  get(...params: readonly SqliteValue[]): SqliteRow | undefined {
    this.#handle.assertOpen();
    // Bun answers `null` for "no row", Node answers `undefined`; the contract
    // says `undefined`.
    return this.#statement.get(...params) ?? undefined;
  }

  all(...params: readonly SqliteValue[]): readonly SqliteRow[] {
    this.#handle.assertOpen();
    return this.#statement.all(...params);
  }
}

/**
 * §1.1/§1.2.5. Defaults are `readonly: false, create: true`.
 *
 * Existence is checked here rather than delegated to a driver flag so that both
 * runtimes fail identically: a missing file with `create: false` is SQ007 under
 * Bun and Node alike. A read-only open never creates anything — neither the
 * file nor its parents — so it too requires the file to exist.
 */
export function openDatabase(path: string, options?: OpenOptions): SqliteDatabase {
  const readOnly = options?.readonly === true;
  const create = options?.create !== false && !readOnly;
  const runtime = detectRuntime();
  const open = driverFor(runtime);

  if (path !== MEMORY_PATH) {
    if (create) {
      try {
        mkdirSync(dirname(path), { recursive: true });
      } catch (cause) {
        throw new SqliteError("SQ007", `cannot create parent directory for ${path}`, { cause });
      }
    } else if (!existsSync(path)) {
      throw new SqliteError("SQ007", `database ${path} does not exist and create is false`);
    }
  }

  let driver: DriverDatabase;
  try {
    driver = open(path, readOnly, create);
  } catch (cause) {
    throw new SqliteError("SQ007", `cannot open database ${path}`, { cause });
  }

  try {
    if (!readOnly) applyOpenPragmas(driver, path);
  } catch (cause) {
    driver.close();
    throw new SqliteError("SQ007", `cannot apply open-time pragmas to ${path}`, { cause });
  }

  return new Handle(path, runtime, driver);
}

// ─── §1.3 migration discipline ───────────────────────────────────────────────

/**
 * §1.3: the set must be exactly `1..n`, contiguous, ascending, no duplicates,
 * no non-positive versions. Checking `versions[i] === i + 1` decides all five
 * at once, and doing it *before* any statement runs is what makes SQ003 a
 * "nothing was touched" failure.
 */
function validateMigrations(migrations: readonly Migration[]): void {
  for (let i = 0; i < migrations.length; i += 1) {
    const version = migrations[i]?.version;
    if (version !== i + 1) {
      throw new SqliteError(
        "SQ003",
        `invalid migration set: expected version ${i + 1} at position ${i}, found ${String(version)}`,
      );
    }
  }
}

/**
 * §1.3. Applies `v+1..n` where `v` is the current `user_version`, each
 * migration in its own transaction whose final effect is stamping the new
 * `user_version` — so an interrupted run leaves the database at a version it
 * has fully reached, never between two.
 *
 * `user_version > n` means the file was written by newer code. This fails
 * closed (SQ004): there are no down-migrations in v1 and no "best effort"
 * reading of a schema this build has never seen.
 */
export function migrate(db: SqliteDatabase, migrations: readonly Migration[]): MigrationReport {
  validateMigrations(migrations);

  const target = migrations.length;
  const current = db.userVersion();
  if (current > target) {
    throw new SqliteError(
      "SQ004",
      `database at user_version ${current} was written by newer code (this build knows ${target})`,
    );
  }

  const applied: number[] = [];
  for (const migration of migrations) {
    if (migration.version <= current) continue;
    db.transaction(() => {
      for (const statement of migration.statements) db.exec(statement);
      // `PRAGMA user_version` takes no parameters; the value is an integer this
      // module validated itself, so the interpolation carries no input.
      db.exec(`PRAGMA user_version = ${migration.version}`);
    });
    applied.push(migration.version);
  }

  return { applied, userVersion: db.userVersion() };
}

// ─── §1.4 $SOVERAIN_HOME resolution ──────────────────────────────────────────

/** §1.4: components are lowercase kebab, e.g. `renown`, `hark`. */
const COMPONENT_PATTERN = /^[a-z][a-z0-9-]*$/;

/**
 * §1.4. Pure: this never touches the filesystem and never creates a directory
 * (creation is `openDatabase`'s job alone). Environment arrives as an explicit
 * parameter — no module in this package reads `process.env`.
 *
 * A `SOVERAIN_HOME` that is set but relative *or* empty is SQ002 (§4.1): an
 * explicitly configured data home that cannot be resolved is a configuration
 * error, not an invitation to silently fall back to the real user home.
 */
export function resolveDataDir(
  component: string,
  env: Readonly<Record<string, string | undefined>>,
): string {
  if (!COMPONENT_PATTERN.test(component)) {
    throw new SqliteError("SQ002", `invalid component name ${JSON.stringify(component)}`);
  }

  const home = env["SOVERAIN_HOME"];
  if (home === undefined) return join(homedir(), `.${component}`);

  if (home === "" || !isAbsolute(home)) {
    throw new SqliteError("SQ002", `SOVERAIN_HOME must be an absolute path, got ${JSON.stringify(home)}`);
  }
  return join(home, component);
}

/** §1.4: `join(resolveDataDir(component, env), filename)`, creating nothing. */
export function resolveDatabasePath(
  component: string,
  filename: string,
  env: Readonly<Record<string, string | undefined>>,
): string {
  return join(resolveDataDir(component, env), filename);
}
