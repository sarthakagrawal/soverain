/**
 * Red-phase suite for packages/harkness-run/src/audit-store.ts
 * Contract: specs/contracts/m3-interfaces.md §2.3 (SqliteAuditStore over
 * soverain-sqlite — the declared cross-stream DAG edge; pinned schema v1;
 * resolveDatabasePath("hark", "audit.db", env); append validates via
 * validateAuditRecord; tail newest-first; query filters; append-only surface),
 * §4 (HK101). Normative: authority-model-1.0.md §6 (audit is append-only and
 * queryable). architecture.md §2.3 (audit-store depends on soverain-sqlite).
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@soverain/soverain-sqlite";
import * as M from "../src/audit-store.ts";

const record = (over: Partial<Record<string, unknown>> = {}) => ({
  kind: "decision",
  timestamp: "2026-07-27T12:00:00Z",
  policyDigest: "a".repeat(64),
  workspaceIdentity: `ws:${"b".repeat(64)}`,
  groundingRevision: "1",
  canonicalResourceDecision: "fs.read src/app.ts allow rule-allow",
  enforcement: "advisory",
  shadowed: false,
  principalContext: { principal: "alice", tool: "test" },
  ...over,
});

const home = () => mkdtempSync(join(tmpdir(), "hk-audit-"));

describe("store placement (§2.3)", () => {
  test("resolves component hark, file audit.db under SOVERAIN_HOME", () => {
    const h = home();
    const store = new M.SqliteAuditStore({ env: { SOVERAIN_HOME: h } });
    store.append(record() as never);
    expect(existsSync(join(h, "hark", "audit.db"))).toBe(true);
    store.close();
  });

  test("options.db overrides the resolved path", () => {
    const h = home();
    const custom = join(h, "custom", "trail.db");
    const store = new M.SqliteAuditStore({ db: custom, env: { SOVERAIN_HOME: h } });
    store.append(record() as never);
    expect(existsSync(custom)).toBe(true);
    store.close();
  });

  test("AUDIT_MIGRATIONS is a single version-1 migration", () => {
    expect(M.AUDIT_MIGRATIONS.length).toBe(1);
    expect(M.AUDIT_MIGRATIONS[0]!.version).toBe(1);
  });
});

describe("append + read back (§2.3)", () => {
  test("a full record round-trips through append and tail", () => {
    const store = new M.SqliteAuditStore({ env: { SOVERAIN_HOME: home() } });
    const value = record();
    store.append(value as never);
    const [tail] = store.tail(1);
    expect(tail).toEqual(value as never);
    store.close();
  });

  test("tail returns newest first and honors the limit", () => {
    const store = new M.SqliteAuditStore({ env: { SOVERAIN_HOME: home() } });
    store.append(record({ timestamp: "2026-07-27T12:00:01Z", canonicalResourceDecision: "fs.read a allow rule-allow" }) as never);
    store.append(record({ timestamp: "2026-07-27T12:00:02Z", canonicalResourceDecision: "fs.read b allow rule-allow" }) as never);
    store.append(record({ timestamp: "2026-07-27T12:00:03Z", canonicalResourceDecision: "fs.read c allow rule-allow" }) as never);
    const tail = store.tail(2);
    expect(tail.length).toBe(2);
    expect(tail[0]!.canonicalResourceDecision).toContain(" c ");
    expect(tail[1]!.canonicalResourceDecision).toContain(" b ");
    store.close();
  });

  test("query filters by workspaceId, kind, and since", () => {
    const store = new M.SqliteAuditStore({ env: { SOVERAIN_HOME: home() } });
    const otherWs = `ws:${"c".repeat(64)}`;
    store.append(record({ timestamp: "2026-07-27T12:00:01Z" }) as never);
    store.append(record({ timestamp: "2026-07-27T12:00:02Z", kind: "grounding", canonicalResourceDecision: "ground - ok 4 decisions" }) as never);
    store.append(record({ timestamp: "2026-07-27T12:00:03Z", workspaceIdentity: otherWs }) as never);
    expect(store.query({ workspaceId: otherWs }).length).toBe(1);
    expect(store.query({ kind: "grounding" }).length).toBe(1);
    expect(store.query({ since: "2026-07-27T12:00:03Z" }).length).toBe(1);
    expect(store.query({}).length).toBe(3);
    store.close();
  });

  test("shadowed round-trips as a boolean through the INTEGER column", () => {
    const store = new M.SqliteAuditStore({ env: { SOVERAIN_HOME: home() } });
    store.append(record({ shadowed: true, kind: "spawn-denied", canonicalResourceDecision: "proc.exec node deny rule-deny" }) as never);
    expect(store.tail(1)[0]!.shadowed).toBe(true);
    store.close();
  });

  test("append validates: an invalid record is refused, not stored", () => {
    const store = new M.SqliteAuditStore({ env: { SOVERAIN_HOME: home() } });
    expect(() => store.append(record({ kind: "mutation" }) as never)).toThrow();
    expect(() => store.append({ nonsense: true } as never)).toThrow();
    expect(store.tail(10).length).toBe(0);
    store.close();
  });
});

describe("append-only contract (§2.3, authority-model §6)", () => {
  test("the store exposes no update or delete surface", () => {
    const store = new M.SqliteAuditStore({ env: { SOVERAIN_HOME: home() } });
    for (const name of ["update", "delete", "remove", "clear", "truncate", "prune"]) {
      expect((store as unknown as Record<string, unknown>)[name]).toBeUndefined();
    }
    store.close();
  });

  test("schema v1 is the pinned audit_records table (verified through the sqlite seam — the DAG edge)", () => {
    const h = home();
    const path = join(h, "hark", "audit.db");
    const store = new M.SqliteAuditStore({ env: { SOVERAIN_HOME: h } });
    store.append(record() as never);
    store.close();
    const db = openDatabase(path, { readonly: true, create: false });
    const columns = db
      .prepare("SELECT name FROM pragma_table_info('audit_records') ORDER BY name")
      .all()
      .map((r) => String(r.name));
    for (const column of [
      "kind",
      "timestamp",
      "policy_digest",
      "workspace_identity",
      "grounding_revision",
      "canonical_resource_decision",
      "enforcement",
      "shadowed",
      "principal",
      "tool",
    ]) {
      expect(columns).toContain(column);
    }
    const sql = String(
      db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'audit_records'").get()!.sql,
    );
    expect(sql.toUpperCase().includes("UPDATE")).toBe(false);
    db.close();
  });
});
