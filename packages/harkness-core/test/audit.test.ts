/**
 * Red-phase suite for packages/harkness-core/src/audit.ts
 * Contract: specs/contracts/m3-interfaces.rn §1.4 (AuditRecord binds the
 * authority-model §6 minimum; validateAuditRecord arktype boundary;
 * memorySink; append-only — AuditSink has exactly one method) and §1.1–§1.4
 * via src/index.ts: this task writes harkness-core's index (flat, guarded,
 * `[ADR-0006]`, architecture.rn §2.3 M3 table). Normative:
 * authority-model-1.0.md §6 (audit contract), harkness-grounding-1.0.md
 * amendment 2 (triple binding in both modes).
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import * as M from "../src/audit.ts";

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

describe("validateAuditRecord (§1.4)", () => {
  test("accepts a fully bound record and returns it", () => {
    const outcome = M.validateAuditRecord(record());
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.record.kind).toBe("decision");
      expect(outcome.record.principalContext.principal).toBe("alice");
    }
  });

  test("accepts every audit kind of §1.4", () => {
    for (const kind of ["grounding", "grounding-denied", "decision", "spawn", "spawn-denied"]) {
      const outcome = M.validateAuditRecord(record({ kind }));
      expect(outcome.ok).toBe(true);
    }
  });

  test("rejects unknown kinds", () => {
    const outcome = M.validateAuditRecord(record({ kind: "mutation" }));
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.length).toBeGreaterThan(0);
  });

  test("rejects records missing any minimum binding field", () => {
    for (const missing of [
      "policyDigest",
      "workspaceIdentity",
      "groundingRevision",
      "canonicalResourceDecision",
      "enforcement",
      "timestamp",
      "principalContext",
    ]) {
      const value = record();
      delete (value as Record<string, unknown>)[missing];
      expect(M.validateAuditRecord(value).ok).toBe(false);
    }
  });

  test("rejects non-boolean shadowed and non-advisory/native enforcement", () => {
    expect(M.validateAuditRecord(record({ shadowed: "yes" })).ok).toBe(false);
    expect(M.validateAuditRecord(record({ enforcement: "contained" })).ok).toBe(false);
  });
});

describe("memorySink (§1.4)", () => {
  test("appends in order and exposes the records readonly", () => {
    const sink = M.memorySink();
    const first = record({ canonicalResourceDecision: "fs.read a allow rule-allow" });
    const second = record({ canonicalResourceDecision: "fs.read b deny rule-deny" });
    sink.append(first as never);
    sink.append(second as never);
    expect(sink.records.length).toBe(2);
    expect(sink.records[0]!.canonicalResourceDecision).toContain(" a ");
    expect(sink.records[1]!.canonicalResourceDecision).toContain(" b ");
  });

  test("the sink surface is append-only: exactly one mutating method, no update/delete", () => {
    const sink = M.memorySink();
    expect(typeof sink.append).toBe("function");
    for (const name of ["update", "delete", "remove", "clear", "truncate"]) {
      expect((sink as unknown as Record<string, unknown>)[name]).toBeUndefined();
    }
  });
});

describe("src/index.ts — the guarded flat surface (§0, [ADR-0006])", () => {
  test("re-exports the §1.1–§1.4 surface flat", async () => {
    const index = (await import("../src/index.ts")) as Record<string, unknown>;
    for (const name of [
      "UNGROUNDED_SCOPE_ERROR",
      "KNOWN_OPERATIONS",
      "CREATION_OPERATIONS",
      "HarknessError",
      "scope",
      "andScope",
      "orScope",
      "excludeScope",
      "neutralScope",
      "containsNeutral",
      "matches",
      "templateAllows",
      "parseScopeTemplate",
      "compileTemplate",
      "ground",
      "validateAuditRecord",
      "memorySink",
    ]) {
      expect(index[name]).toBeDefined();
    }
  });

  test("exports no lift, rebranding, or desk-typed helper (invariant 5 negative boundary)", async () => {
    const index = (await import("../src/index.ts")) as Record<string, unknown>;
    for (const name of ["liftDesk", "rebrand", "deskToScope", "asScope", "fromBook"]) {
      expect(index[name]).toBeUndefined();
    }
  });

  test("ground() through the index emits records that validate at the audit boundary", async () => {
    const index = (await import("../src/index.ts")) as Record<string, unknown>;
    const scopeFn = index["scope"] as (input: unknown) => unknown;
    const groundFn = index["ground"] as (t: unknown, w: unknown, b: unknown, o: unknown) => { ok: boolean };
    const sink = M.memorySink();
    const template = scopeFn({
      noun: "read-src",
      guidance: "Read sources.",
      operations: ["fs.read"],
      resources: { op: "prefix", field: "resource", value: "src/" },
    });
    const refusing = {
      ground: () => ({ ok: false, errors: [{ code: "HK005", path: [], message: "denied" }] }),
      isCurrent: () => false,
    };
    const outcome = groundFn(template, { root: "/nope" }, refusing, {
      clock: { now: () => "2026-07-27T12:00:00Z" },
      sink,
      principal: { principal: "alice", tool: "test" },
    });
    expect(outcome.ok).toBe(false);
    expect(sink.records.length).toBe(1);
    expect(sink.records[0]!.kind).toBe("grounding-denied");
    expect(M.validateAuditRecord(sink.records[0]).ok).toBe(true);
  });
});
