import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { serveBAndWThinking } from "../src/goodwill/definition.ts";
import { GoodwillStore } from "../src/goodwill/store.ts";

const root = join(import.meta.dir, "../..");

describe("progressively served b&w-thinking definitions", () => {
  test("limits depth by superuser-configured principal access and receipts the result", () => {
    const served = serveBAndWThinking({ root, principal: "agent:brief", requestedDepth: "full", grants: { "agent:brief": "operational" }, servedAt: "2026-08-19T12:00:00Z", emitter: "renown-served-definitions", sequence: 1 });
    expect(served.servedDepth).toBe("operational"); expect(served.limitedByAccess).toBeTrue(); expect(served.clauses).toContain("fact-parity"); expect(served.clauses).not.toContain("derived-non-authority");
    expect(served.sourceDigest).toHaveLength(64); expect(served.receiptDigest).toHaveLength(64);
    const store = new GoodwillStore(":memory:"); expect(store.appendDefinitionReceipt(served)).toBeTrue(); expect(store.appendDefinitionReceipt(served)).toBeFalse(); store.close();
  });

  test("defaults unknown principals to the brief definition", () => {
    const served = serveBAndWThinking({ root, principal: "agent:unknown", requestedDepth: "full", grants: {}, servedAt: "2026-08-19T12:00:00Z", emitter: "renown-served-definitions", sequence: 1 });
    expect(served.servedDepth).toBe("brief"); expect(served.definition).toContain("technical-research"); expect(served.definition).not.toContain("accessibility");
  });
});
