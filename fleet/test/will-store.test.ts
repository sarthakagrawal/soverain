import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { willDigest } from "../src/will/canonical.ts";
import { WillStore } from "../src/will/store.ts";
import type { WillValueEvent } from "../src/will/contracts.ts";

function event(sequence = 1): WillValueEvent {
  return { schema: "will-value-event@1", eventId: `value:${String(sequence)}`, evaluatorPrincipal: "user:a", work: { workId: "work:a", revision: 1, digest: willDigest("work") }, kind: "explicit-acceptance", evidenceClass: "observed", value: { numerator: "1", denominator: "1" }, unit: "count", sourceReceipt: { scheme: "test", digest: willDigest("receipt") }, visibility: { scope: "test", sensitivity: "internal" }, emitter: "test", sequence, observedAt: `2026-08-19T10:00:0${String(sequence)}Z`, idempotencyKey: `key:${String(sequence)}` };
}

describe("Will append-only store", () => {
  test("appends idempotently with transactional outbox and checkpoint", () => {
    const root = mkdtempSync(join(tmpdir(), "will-store-")); const store = new WillStore(join(root, "will.sqlite"));
    expect(store.append(event()).created).toBeTrue(); expect(store.append(event()).created).toBeFalse();
    expect(store.events({ evaluatorPrincipal: "user:a", maximumSensitivity: "internal" })).toHaveLength(1);
    const pending = store.pendingOutbox(); expect(pending).toHaveLength(1); store.recordDelivery(pending[0]!.outboxId, "2026-08-19T10:00:10Z"); expect(store.pendingOutbox()).toHaveLength(0);
    const checkpoint = store.checkpoint("user:a", "2026-08-19T10:00:11Z"); expect(checkpoint.frontier).toEqual({ test: 1 }); expect(checkpoint.evidenceDigest).toHaveLength(64);
    store.close();
  });

  test("rejects sequence gaps and conflicting idempotency", () => {
    const store = new WillStore(":memory:"); store.append(event());
    expect(() => store.append(event(3))).toThrow("expected sequence 2");
    expect(() => store.append({ ...event(), eventId: "changed" })).toThrow("conflicts");
    store.close();
  });

  test("propagates source sensitivity and survives reopen without replay inflation", () => {
    const root = mkdtempSync(join(tmpdir(), "will-reopen-")); const path = join(root, "will.sqlite");
    const first = new WillStore(path); first.append(event()); first.append({ ...event(2), eventId: "restricted", visibility: { scope: "secret", sensitivity: "restricted" } }); first.close();
    const reopened = new WillStore(path);
    expect(reopened.events({ maximumSensitivity: "public" })).toHaveLength(0);
    expect(reopened.events({ maximumSensitivity: "internal" })).toHaveLength(1);
    expect(reopened.events({ maximumSensitivity: "restricted" })).toHaveLength(2);
    expect(reopened.append(event()).created).toBeFalse(); reopened.close();
  });

  test("corrections cannot weaken the source ACL", () => {
    const store = new WillStore(":memory:"); const restricted = { ...event(), visibility: { scope: "secret", sensitivity: "restricted" as const } }; store.append(restricted);
    const correction = { ...event(2), correctsEventId: restricted.eventId, visibility: { scope: "secret", sensitivity: "internal" as const } };
    expect(() => store.append(correction)).toThrow("cannot weaken source sensitivity"); store.close();
  });
});

// "Two tables, not one" (attention.ts's module doc): a view is anonymous
// and cannot write the contact sheet the way a named like can, so it lives
// in its own table entirely, with its own idempotency and frontier rules.
function attentionEventFixture(sequence = 1) {
  return {
    schema: "will-attention-event@1" as const,
    evaluatorPrincipal: "user:a",
    work: { workId: "work:a", revision: 1, digest: willDigest("work") },
    observedAt: `2026-08-20T10:00:0${String(sequence)}Z`,
    emitter: "site:test",
    sequence,
    idempotencyKey: `attn:${String(sequence)}`,
  };
}

describe("Will attention (page-view) store", () => {
  test("appends idempotently, keyed on its own emitter/sequence frontier", () => {
    const store = new WillStore(":memory:");
    expect(store.appendAttention(attentionEventFixture()).created).toBeTrue();
    expect(store.appendAttention(attentionEventFixture()).created).toBeFalse();
    expect(store.attentionEvents("user:a")).toHaveLength(1);
    store.close();
  });

  test("rejects sequence gaps, independent of the evidence_events frontier", () => {
    const store = new WillStore(":memory:");
    store.appendAttention(attentionEventFixture(1));
    expect(() => store.appendAttention(attentionEventFixture(3))).toThrow("expected sequence 2");
    store.close();
  });

  test("never appears in events() -- it is not evidence, and it does not touch the contact sheet", () => {
    const store = new WillStore(":memory:");
    store.appendAttention(attentionEventFixture());
    expect(store.events({ evaluatorPrincipal: "user:a" })).toHaveLength(0);
    expect(store.attentionEvents("user:a")).toHaveLength(1);
    store.close();
  });

  test("scoped per evaluator principal, like every other Will table", () => {
    const store = new WillStore(":memory:");
    store.appendAttention(attentionEventFixture());
    expect(store.attentionEvents("user:b")).toHaveLength(0);
    store.close();
  });
});
