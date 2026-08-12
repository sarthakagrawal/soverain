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
