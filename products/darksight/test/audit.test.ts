import { describe, expect, test } from "bun:test";

// @ts-expect-error JavaScript web module intentionally has no generated declarations.
import * as Audit from "../web/audit.js";

const { auditViewModel, restartViewModel } = Audit;

describe("Darksight native audit adapters", () => {
  test("renders stable summary values without hiding findings", () => {
    expect(auditViewModel({
      ok: true,
      schema: "renown/audit@1",
      receipts: { records: 8, malformed: 1, files: 2 },
      informedUseRate: 0.625,
      rawUses: { count: 3, judged: 2, backlog: [] },
      findings: [{ code: "raw-use", path: "research.rn" }],
    })).toEqual({
      schema: "renown/audit@1",
      status: "ready",
      informedUseRate: 0.625,
      informedUseLabel: "63%",
      receipts: 8,
      malformedReceipts: 1,
      rawUses: 3,
      judgedUses: 2,
      findings: [{ code: "raw-use", path: "research.rn" }],
      errors: [],
    });
  });

  test("preserves structured failure evidence", () => {
    const model = auditViewModel({ ok: false, findings: [], errors: [{ code: "registry", message: "Registry unavailable." }] });
    expect(model.status).toBe("failed");
    expect(model.errors).toEqual([{ code: "registry", message: "Registry unavailable." }]);
  });

  test("rejects invalid reports and unconfirmed restarts", () => {
    expect(() => auditViewModel({ ok: true })).toThrow("invalid audit report");
    expect(() => restartViewModel({ restarted: false })).toThrow("did not confirm");
    expect(restartViewModel({ restarted: true })).toEqual({ restarted: true });
  });
});
