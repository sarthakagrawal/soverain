import { describe, expect, test } from "bun:test";
import { WillStore } from "../src/will/store.ts";
import { ingestHouseLedger, ingestAttentionEvents, readEngagementSources } from "../src/will/house-ledger.ts";
import type { WillValueEvent } from "../src/will/contracts.ts";

// ADR-0020 sec. 3: HouseLedger is GitLedger's twin for the content channel --
// same idempotent-batch-append shape (fleet/test/will-store.test.ts's real
// WillStore, not a mock), applied to a per-site engagement.ndjson instead of
// git history. Fixture data stands in for the seven real site logs (none of
// which are written by anything yet -- this module is the reader, not the
// site-side emitter).
const SARTHAK_ONE_LOG = [
  '{"id":"v1","type":"view","accession":"TA-26-E-005","observedAt":"2026-08-31T10:00:00.000Z"}',
  '{"id":"l1","type":"like","accession":"TA-26-E-005","observedAt":"2026-08-31T10:05:00.000Z"}',
  '{"id":"o1","type":"outcome","accession":"TA-26-E-005","observedAt":"2026-08-31T10:10:00.000Z","kind":"subscription","value":{"numerator":"1","denominator":"1"},"unit":"subscription"}',
  "not even json",
  '{"id":"o2","type":"outcome","accession":"TA-26-E-005","observedAt":"2026-08-31T10:11:00.000Z","kind":"rsvp","value":{"numerator":"1","denominator":"1"},"unit":"like"}',
].join("\n");

const URSA2_LOG = ['{"id":"v2","type":"view","accession":"TA-20-P-001","observedAt":"2026-08-31T11:00:00.000Z"}'].join("\n");

describe("HouseLedger (ADR-0020 sec. 3, content channel)", () => {
  test("routes view/like/outcome lines to their own destinations and counts malformed lines", () => {
    const store = new WillStore(":memory:");
    const sources = [
      { site: "sarthak-one", path: "n/a", text: SARTHAK_ONE_LOG },
      { site: "ursa2", path: "n/a", text: URSA2_LOG },
    ];
    const report = ingestHouseLedger(sources, store, "sarthak");

    expect(report.sites).toEqual([
      { site: "sarthak-one", views: 1, likes: 1, outcomes: 1, malformedLines: 2 },
      { site: "ursa2", views: 1, likes: 0, outcomes: 0, malformedLines: 0 },
    ]);
    expect(report.valueOutcome).toEqual({ inserted: 2, skipped: 0 });
    expect(report.attentionOutcome).toEqual({ inserted: 2, skipped: 0 });

    const events = store.events({ evaluatorPrincipal: "sarthak" });
    expect(events).toHaveLength(2);
    const like = events.find((event) => event.eventId === "house-like:sarthak-one:l1")! as WillValueEvent;
    expect(like.kind).toBe("explicit-acceptance");
    expect(like.unit).toBe("like");
    const outcome = events.find((event) => event.eventId === "house-outcome:sarthak-one:o1")! as WillValueEvent;
    expect(outcome.kind).toBe("subscription");
    expect(outcome.unit).toBe("subscription");

    const attention = store.attentionEvents("sarthak");
    expect(attention).toHaveLength(2);
    expect(attention.map((event) => event.work.workId).sort()).toEqual([
      "house:sarthak-one:TA-26-E-005",
      "house:ursa2:TA-20-P-001",
    ]);

    store.close();
  });

  test("is idempotent: re-ingesting the same logs inserts nothing", () => {
    const store = new WillStore(":memory:");
    const sources = [{ site: "sarthak-one", path: "n/a", text: SARTHAK_ONE_LOG }];
    const first = ingestHouseLedger(sources, store, "sarthak");
    const second = ingestHouseLedger(sources, store, "sarthak");
    expect(first.valueOutcome.inserted).toBeGreaterThan(0);
    expect(second.valueOutcome).toEqual({ inserted: 0, skipped: first.valueOutcome.inserted });
    expect(second.attentionOutcome).toEqual({ inserted: 0, skipped: first.attentionOutcome.inserted });
    store.close();
  });

  test("a like never competes for or claims the attention pool (unit === \"like\" is excluded, ADR-0036)", () => {
    const store = new WillStore(":memory:");
    ingestHouseLedger([{ site: "sarthak-one", path: "n/a", text: SARTHAK_ONE_LOG }], store, "sarthak");
    const events = store.events({ evaluatorPrincipal: "sarthak" });
    const likeUnits = events.filter((event) => event.eventId.startsWith("house-like:")).map((event) => (event as WillValueEvent).unit);
    expect(likeUnits.every((unit) => unit === "like")).toBeTrue();
    store.close();
  });

  test("readEngagementSources reads a missing engagement.ndjson as an empty log, not an error", () => {
    const sources = readEngagementSources([{ site: "nowhere", path: "/definitely/not/a/real/path/engagement.ndjson" }]);
    expect(sources).toEqual([{ site: "nowhere", path: "/definitely/not/a/real/path/engagement.ndjson", text: "" }]);
  });

  test("ingestAttentionEvents alone is idempotent per (emitter, idempotencyKey), independent of the value stream", () => {
    const store = new WillStore(":memory:");
    const candidate = {
      schema: "will-attention-event@1" as const,
      evaluatorPrincipal: "sarthak",
      work: { workId: "house:take5:TA-26-D-900", revision: 1, digest: "a".repeat(64) },
      observedAt: "2026-08-31T12:00:00.000Z",
      emitter: "house-ledger-attention:take5",
      idempotencyKey: "house-ledger:attention:take5:v9",
    };
    expect(ingestAttentionEvents(store, "sarthak", [candidate])).toEqual({ inserted: 1, skipped: 0 });
    expect(ingestAttentionEvents(store, "sarthak", [candidate])).toEqual({ inserted: 0, skipped: 1 });
    store.close();
  });
});
