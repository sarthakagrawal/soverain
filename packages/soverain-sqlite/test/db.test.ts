/**
 * Red-phase suite for packages/soverain-sqlite/src/db.ts
 * Contract: specs/contracts/m2-interfaces.rn §1 (SqliteDatabase surface, dual
 * runtime seam §1.2, migration discipline §1.3, $SOVERAIN_HOME resolution
 * §1.4), §4.1 SQ codes. Normative: ADR-0003 §2 (zero-native-dependency:
 * builtins only). Tests are hermetic: every database lives under a temp dir;
 * nothing touches the user home or asserts a clean git status.
 *
 * Single subtask: 15 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import * as M from "../src/db.ts";

const dir = () => mkdtempSync(join(tmpdir(), "sq-"));

function codeOf(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? null;
  }
}

describe("openDatabase + statements (§1.1, §1.2)", () => {
  test("in-memory database round-trips positional parameters with number integers", () => {
    const db = M.openDatabase(":memory:");
    expect(db.path).toBe(":memory:");
    expect(db.runtime).toBe("bun"); // detection pin §1.2.1: process.versions.bun is set here
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT NOT NULL)");
    const ins = db.prepare("INSERT INTO t (v) VALUES (?)");
    const r = ins.run("hello");
    expect(r.changes).toBe(1);
    const row = db.prepare("SELECT id, v FROM t WHERE v = ?").get("hello");
    expect(row).toBeDefined();
    expect(typeof row!.id).toBe("number"); // integer columns read as number (§1.2.3)
    expect(row!.v).toBe("hello");
    db.close();
  });

  test("all() returns every row and get() returns undefined on no match", () => {
    const db = M.openDatabase(":memory:");
    db.exec("CREATE TABLE t (v TEXT)");
    db.prepare("INSERT INTO t (v) VALUES (?)").run("a");
    db.prepare("INSERT INTO t (v) VALUES (?)").run("b");
    expect(db.prepare("SELECT v FROM t ORDER BY v").all().map((r) => r.v)).toEqual(["a", "b"]);
    expect(db.prepare("SELECT v FROM t WHERE v = ?").get("zzz")).toBeUndefined();
    db.close();
  });

  test("openDatabase with create:true makes missing parent directories", () => {
    const root = dir();
    const path = join(root, "deep", "nested", "data.db");
    const db = M.openDatabase(path);
    db.exec("CREATE TABLE t (v TEXT)");
    db.close();
    expect(existsSync(path)).toBe(true);
  });

  test("create:false on a missing file throws SQ007", () => {
    const root = dir();
    expect(codeOf(() => M.openDatabase(join(root, "absent.db"), { create: false }))).toBe("SQ007");
  });

  test("open-time pragmas: WAL, foreign_keys, busy_timeout on file databases (§1.2.4)", () => {
    const root = dir();
    const db = M.openDatabase(join(root, "p.db"));
    const mode = String(db.prepare("PRAGMA journal_mode").get()!.journal_mode).toLowerCase();
    expect(mode).toBe("wal");
    expect(Number(db.prepare("PRAGMA foreign_keys").get()!.foreign_keys)).toBe(1);
    expect(Number(db.prepare("PRAGMA busy_timeout").get()!.timeout)).toBe(5000);
    db.close();
  });
});

describe("transactions (§1.1, §1.2.6)", () => {
  test("transaction commits on normal return and passes the value through", () => {
    const db = M.openDatabase(":memory:");
    db.exec("CREATE TABLE t (v TEXT)");
    const out = db.transaction(() => {
      db.prepare("INSERT INTO t (v) VALUES (?)").run("kept");
      return 42;
    });
    expect(out).toBe(42);
    expect(db.prepare("SELECT count(*) AS n FROM t").get()!.n).toBe(1);
    db.close();
  });

  test("transaction rolls back on throw and rethrows the error", () => {
    const db = M.openDatabase(":memory:");
    db.exec("CREATE TABLE t (v TEXT)");
    expect(() =>
      db.transaction(() => {
        db.prepare("INSERT INTO t (v) VALUES (?)").run("gone");
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(db.prepare("SELECT count(*) AS n FROM t").get()!.n).toBe(0);
    db.close();
  });

  test("nested transaction throws SQ005", () => {
    const db = M.openDatabase(":memory:");
    expect(
      codeOf(() =>
        db.transaction(() => db.transaction(() => 1)),
      ),
    ).toBe("SQ005");
    db.close();
  });

  test("close is idempotent and use-after-close throws SQ006", () => {
    const db = M.openDatabase(":memory:");
    db.close();
    db.close(); // idempotent
    expect(codeOf(() => db.exec("SELECT 1"))).toBe("SQ006");
  });
});

describe("migrate (§1.3)", () => {
  const migrations: M.Migration[] = [
    { version: 1, statements: ["CREATE TABLE a (v TEXT)"] },
    { version: 2, statements: ["CREATE TABLE b (v TEXT)"] },
  ];

  test("applies 1..n in order, sets user_version, and re-running is a no-op", () => {
    const db = M.openDatabase(":memory:");
    const first = M.migrate(db, migrations);
    expect(first.applied).toEqual([1, 2]);
    expect(first.userVersion).toBe(2);
    expect(db.userVersion()).toBe(2);
    const again = M.migrate(db, migrations);
    expect(again.applied).toEqual([]);
    expect(again.userVersion).toBe(2);
    db.close();
  });

  test("invalid migration sets throw SQ003 before touching the database", () => {
    const db = M.openDatabase(":memory:");
    expect(
      codeOf(() => M.migrate(db, [{ version: 2, statements: ["CREATE TABLE x (v TEXT)"] }])),
    ).toBe("SQ003"); // not starting at 1
    expect(
      codeOf(() =>
        M.migrate(db, [
          { version: 1, statements: ["CREATE TABLE x (v TEXT)"] },
          { version: 1, statements: ["CREATE TABLE y (v TEXT)"] },
        ]),
      ),
    ).toBe("SQ003"); // duplicate
    expect(db.userVersion()).toBe(0);
    expect(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = ?").get("x")!.n).toBe(0);
    db.close();
  });

  test("a database written by newer code (user_version ahead) throws SQ004", () => {
    const db = M.openDatabase(":memory:");
    db.exec("PRAGMA user_version = 5");
    expect(codeOf(() => M.migrate(db, [{ version: 1, statements: ["CREATE TABLE a (v TEXT)"] }]))).toBe(
      "SQ004",
    );
    db.close();
  });
});

describe("$SOVERAIN_HOME resolution (§1.4)", () => {
  test("set SOVERAIN_HOME wins; unset falls back to ~/.<component>; nothing is created", () => {
    const home = dir();
    const withHome = M.resolveDataDir("renown", { SOVERAIN_HOME: home });
    expect(withHome).toBe(join(home, "renown"));
    expect(existsSync(withHome)).toBe(false); // resolution never creates directories
    const fallback = M.resolveDataDir("renown", {});
    expect(fallback).toBe(join(homedir(), ".renown"));
  });

  test("resolveDatabasePath joins the data dir and filename", () => {
    const home = dir();
    expect(M.resolveDatabasePath("hark", "audit.db", { SOVERAIN_HOME: home })).toBe(
      join(home, "hark", "audit.db"),
    );
  });

  test("relative SOVERAIN_HOME and bad component names throw SQ002", () => {
    expect(codeOf(() => M.resolveDataDir("renown", { SOVERAIN_HOME: "relative/path" }))).toBe("SQ002");
    expect(codeOf(() => M.resolveDataDir("Bad_Component", { SOVERAIN_HOME: dir() }))).toBe("SQ002");
    expect(codeOf(() => M.resolveDataDir("9lead", {}))).toBe("SQ002");
  });
});
