import { describe, expect, test } from "bun:test";
import { goodwillDigest, rational, type GoodwillLedger, type GoodwillValueEvent } from "../src/index.ts";

const baseEvent: GoodwillValueEvent = {
  schema: "goodwill-value-event@1", eventId: "event:one", evaluatorPrincipal: "user:a",
  work: { workId: "work:one", revision: 1, digest: goodwillDigest("work:one") },
  kind: "explicit-acceptance", evidenceClass: "observed", value: rational(1), unit: "count",
  sourceReceipt: { scheme: "test", digest: goodwillDigest("receipt") },
  visibility: { scope: "project", sensitivity: "internal" }, emitter: "test", sequence: 1,
  observedAt: "2026-08-19T10:00:00Z", idempotencyKey: "event:one",
};

export function ledgerContract(name: string, create: () => GoodwillLedger): void {
  describe(name, () => {
    test("appends idempotently and returns immutable canonical ACL-filtered evidence", async () => {
      const ledger = create();
      expect((await ledger.appendEvidence(baseEvent)).disposition).toBe("appended");
      expect((await ledger.appendEvidence(baseEvent)).disposition).toBe("duplicate");
      const alpha = { ...baseEvent, eventId: "event:alpha", emitter: "alpha", idempotencyKey: "event:alpha" };
      const second = { ...baseEvent, eventId: "event:two", sequence: 2, idempotencyKey: "event:two", observedAt: "2026-08-19T10:01:00Z" };
      const other = { ...baseEvent, eventId: "event:other", evaluatorPrincipal: "user:b", emitter: "other", idempotencyKey: "event:other" };
      await ledger.appendEvidence(alpha); await ledger.appendEvidence(second); await ledger.appendEvidence(other);
      const visible = await ledger.readEvidence({ evaluatorPrincipal: "user:a", cutoff: "2026-08-19T11:00:00Z", permittedVisibility: [baseEvent.visibility] });
      expect(visible.map((event) => event.eventId)).toEqual(["event:alpha", "event:one", "event:two"]);
      expect(Object.isFrozen(visible)).toBeTrue(); expect(Object.isFrozen(visible[0]!.work)).toBeTrue();
      expect((await ledger.readEvidence({ evaluatorPrincipal: "user:a", cutoff: "2026-08-19T11:00:00Z", permittedVisibility: [{ scope: "project", sensitivity: "public" }] })).length).toBe(0);
      expect((await ledger.readEvidence({ evaluatorPrincipal: "user:a", cutoff: "2026-08-19T09:00:00Z", permittedVisibility: [baseEvent.visibility] })).length).toBe(0);
      await expect(ledger.readEvidence({ evaluatorPrincipal: "user:a", cutoff: "not-a-time", permittedVisibility: [] })).rejects.toThrow("cutoff");
    });

    test("rejects a conflicting idempotency key", async () => {
      const ledger = create();
      await ledger.appendEvidence(baseEvent);
      await expect(ledger.appendEvidence({ ...baseEvent, eventId: "event:conflict" })).rejects.toThrow("idempotency");
    });

    test("rejects sequence gaps and ACL-weakening corrections", async () => {
      const ledger = create();
      await expect(ledger.appendEvidence({ ...baseEvent, sequence: 2 })).rejects.toThrow("sequence");
      const restricted = { ...baseEvent, visibility: { scope: "secret", sensitivity: "restricted" as const } };
      await ledger.appendEvidence(restricted);
      await expect(ledger.appendEvidence({ ...baseEvent, eventId: "event:correction", sequence: 2, idempotencyKey: "event:correction", correctsEventId: restricted.eventId, visibility: { scope: "secret", sensitivity: "internal" as const } })).rejects.toThrow("sensitivity");
    });
  });
}

export { baseEvent };
