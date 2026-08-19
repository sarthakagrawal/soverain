import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { goodwillDigest } from "../src/goodwill/canonical.ts";
import { GoodwillStore } from "../src/goodwill/store.ts";
import type { GoodwillValueEvent } from "../src/goodwill/contracts.ts";

function event(sequence = 1): GoodwillValueEvent {
  return { schema: "goodwill-value-event@1", eventId: `value:${String(sequence)}`, evaluatorPrincipal: "user:a", work: { workId: "work:a", revision: 1, digest: goodwillDigest("work") }, kind: "explicit-acceptance", evidenceClass: "observed", value: { numerator: "1", denominator: "1" }, unit: "count", sourceReceipt: { scheme: "test", digest: goodwillDigest("receipt") }, visibility: { scope: "test", sensitivity: "internal" }, emitter: "test", sequence, observedAt: `2026-08-19T10:00:0${String(sequence)}Z`, idempotencyKey: `key:${String(sequence)}` };
}

describe("Goodwill append-only store", () => {
  test("appends idempotently with transactional outbox and checkpoint", () => {
    const root = mkdtempSync(join(tmpdir(), "goodwill-store-")); const store = new GoodwillStore(join(root, "goodwill.sqlite"));
    expect(store.append(event()).created).toBeTrue(); expect(store.append(event()).created).toBeFalse();
    expect(store.events({ evaluatorPrincipal: "user:a", maximumSensitivity: "internal" })).toHaveLength(1);
    const pending = store.pendingOutbox(); expect(pending).toHaveLength(1); store.recordDelivery(pending[0]!.outboxId, "2026-08-19T10:00:10Z"); expect(store.pendingOutbox()).toHaveLength(0);
    const checkpoint = store.checkpoint("user:a", "2026-08-19T10:00:11Z"); expect(checkpoint.frontier).toEqual({ test: 1 }); expect(checkpoint.evidenceDigest).toHaveLength(64);
    store.close();
  });

  test("rejects sequence gaps and conflicting idempotency", () => {
    const store = new GoodwillStore(":memory:"); store.append(event());
    expect(() => store.append(event(3))).toThrow("expected sequence 2");
    expect(() => store.append({ ...event(), eventId: "changed" })).toThrow("conflicts");
    store.close();
  });

  test("propagates source sensitivity and survives reopen without replay inflation", () => {
    const root = mkdtempSync(join(tmpdir(), "goodwill-reopen-")); const path = join(root, "goodwill.sqlite");
    const first = new GoodwillStore(path); first.append(event()); first.append({ ...event(2), eventId: "restricted", visibility: { scope: "secret", sensitivity: "restricted" } }); first.close();
    const reopened = new GoodwillStore(path);
    expect(reopened.events({ maximumSensitivity: "public" })).toHaveLength(0);
    expect(reopened.events({ maximumSensitivity: "internal" })).toHaveLength(1);
    expect(reopened.events({ maximumSensitivity: "restricted" })).toHaveLength(2);
    expect(reopened.append(event()).created).toBeFalse(); reopened.close();
  });

  test("corrections cannot weaken the source ACL", () => {
    const store = new GoodwillStore(":memory:"); const restricted = { ...event(), visibility: { scope: "secret", sensitivity: "restricted" as const } }; store.append(restricted);
    const correction = { ...event(2), correctsEventId: restricted.eventId, visibility: { scope: "secret", sensitivity: "internal" as const } };
    expect(() => store.append(correction)).toThrow("cannot weaken source sensitivity"); store.close();
  });
});
