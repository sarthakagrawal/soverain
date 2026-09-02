import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AuditRecord } from "@soverain/harkness-core";
import { SqliteAuditStore } from "../src/audit-store.ts";
import { FileShelf } from "../../writ-core/src/shelf.ts";
import { readRecords } from "../../writ-core/src/record.ts";
import { RecordAuditStore, VersionedAuditStore, type DecisionWriting } from "../src/record-audit-store.ts";

const record: AuditRecord = Object.freeze({
  kind: "decision",
  timestamp: "2026-08-21T12:00:00Z",
  policyDigest: "a".repeat(64),
  workspaceIdentity: `ws:${"b".repeat(64)}`,
  groundingRevision: "1",
  canonicalResourceDecision: '{"operation":"fs.write","resource":"src/a.ts"}',
  enforcement: "advisory",
  shadowed: false,
  principalContext: Object.freeze({ principal: "builder", tool: "write" }),
});

describe("RecordAuditStore", () => {
  test("appends every broker decision as a versioned record writing", () => {
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "hark-record-shelf-")) });
    const store = new RecordAuditStore({ shelf });
    store.append(record);
    expect(store.tail(1)).toEqual([record]);
    const writing = readRecords<unknown>(shelf).map((entry) => entry.value).find((value) => (value as Partial<DecisionWriting>).schema === "harkness/decision@1") as DecisionWriting;
    expect(writing.policyPin).toBe(record.policyDigest);
    expect(writing.proposedAction).toBe(record.canonicalResourceDecision);
    expect(writing.concernedVersionId).toMatch(/^[0-9a-f]{64}$/);
  });

  test("preserves append order independently of member hashes", () => {
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "hark-record-order-")) });
    const store = new RecordAuditStore({ shelf });
    const earlier = Object.freeze({ ...record, timestamp: "2026-08-21T12:00:01Z" });
    const later = Object.freeze({ ...record, timestamp: "2026-08-21T12:00:02Z", canonicalResourceDecision: '{"operation":"fs.write","resource":"src/b.ts"}' });
    store.append(earlier);
    store.append(later);
    expect(store.tail(2)).toEqual([later, earlier]);
    expect(store.tail(0)).toEqual([]);
    expect(readRecords<DecisionWriting>(shelf).map((entry) => entry.value.record.timestamp)).toEqual([
      earlier.timestamp,
      later.timestamp,
    ]);
  });

  test("keeps the record authoritative when the derived index cannot open", () => {
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "hark-record-derived-shelf-")) });
    const directory = mkdtempSync(join(tmpdir(), "hark-record-derived-db-"));
    mkdirSync(join(directory, "not-a-database"));
    const store = new VersionedAuditStore({ env: {}, db: join(directory, "not-a-database"), shelf });
    expect(store.derivedAvailable).toBe(false);
    expect(store.derivedError?.code).toBe("HK101");
    store.append(record);
    expect(store.tail(1)).toEqual([record]);
    expect(readRecords<DecisionWriting>(shelf).map((entry) => entry.value.record)).toEqual([record]);
  });

  test("rebuilds a lost derived index from the authoritative record desk", () => {
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "hark-record-rebuild-shelf-")) });
    const root = mkdtempSync(join(tmpdir(), "hark-record-rebuild-db-"));
    const db = join(root, "audit.db");
    const first = new VersionedAuditStore({ env: {}, db, shelf });
    const later = Object.freeze({ ...record, timestamp: "2026-08-21T12:00:01Z", canonicalResourceDecision: '{"operation":"fs.write","resource":"src/b.ts"}' });
    first.append(record);
    first.append(later);
    first.close();
    for (const suffix of ["", "-shm", "-wal"]) {
      const path = `${db}${suffix}`;
      if (existsSync(path)) unlinkSync(path);
    }
    const rebuilt = new VersionedAuditStore({ env: {}, db, shelf });
    expect(rebuilt.derivedAvailable).toBe(true);
    rebuilt.close();
    const projection = new SqliteAuditStore({ env: {}, db });
    expect(projection.tail(10)).toEqual([later, record]);
    projection.close();
  });

  test("rejects a divergent derived index without admitting it as authority", () => {
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "hark-record-divergent-shelf-")) });
    const db = join(mkdtempSync(join(tmpdir(), "hark-record-divergent-db-")), "audit.db");
    const divergent = new SqliteAuditStore({ env: {}, db });
    divergent.append(record);
    divergent.close();
    const store = new VersionedAuditStore({ env: {}, db, shelf });
    expect(store.derivedAvailable).toBe(false);
    expect(store.derivedError?.code).toBe("HK101");
    expect(store.tail(10)).toEqual([]);
    store.close();
  });
});
