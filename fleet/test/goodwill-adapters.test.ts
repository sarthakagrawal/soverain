import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { canTransitionAdapter, discoverGoodwillAdapters } from "../src/goodwill/adapters.ts";
import { backfillTradeoffUsefulness } from "../src/goodwill/backfill.ts";

const root = join(import.meta.dir, "../..");

describe("Goodwill source adapters", () => {
  test("starts every detected source in shadow and dormant capabilities stay dormant", () => {
    const adapters = discoverGoodwillAdapters(root);
    expect(adapters.filter((item) => item.availability === "available").every((item) => item.lifecycle === "shadow")).toBeTrue();
    expect(adapters.find((item) => item.source === "sprint")).toMatchObject({ availability: "dormant", lifecycle: "discovered", authority: "none" });
    expect(adapters.find((item) => item.source === "product-telemetry")).toMatchObject({ availability: "synthetic-only", lifecycle: "discovered" });
  });

  test("keeps Fleet review lifecycle transitions outside the public evaluator", () => {
    expect(canTransitionAdapter("shadow", "experiment-pass")).toBeTrue();
    expect(canTransitionAdapter("shadow", "active")).toBeFalse();
  });

  test("backfills only explicit useful feedback with stable chronological sequence", () => {
    const events = backfillTradeoffUsefulness(root, "primary-superuser");
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event, index) => event.kind === "explicit-acceptance" && event.evidenceClass === "observed" && event.sequence === index + 1)).toBeTrue();
    expect(new Set(events.map((event) => event.idempotencyKey)).size).toBe(events.length);
  });
});
