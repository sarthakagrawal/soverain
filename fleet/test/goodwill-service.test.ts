import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { decisionCandidateDigest, decisionChangedLines } from "../src/goodwill/candidate.ts";
import { goodwillDigest } from "@soverain/goodwill-core";
import { createDecisionPacket, type FleetDecisionPacket, type FleetDecisionPacketBody } from "../src/goodwill/decisions.ts";
import { handleGoodwillRequest, type GoodwillServiceContext } from "../src/goodwill/service.ts";
import { GoodwillStore } from "../src/goodwill/store.ts";

const root = join(import.meta.dir, "../..");
const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim();
const digest = goodwillDigest("fixture");

function packetBody(protection: FleetDecisionPacketBody["protection"] = "unprotected"): FleetDecisionPacketBody {
  const exactPaths = ["fleet/README.md"];
  return {
    schema: "fleet-decision-packet@2", packetId: `packet:${protection}`, question: "Approve this exact Goodwill review documentation?", recommendation: "approve",
    expectedBenefit: "Makes the review contract visible without granting authority.", summary: "The candidate documents the existing local Goodwill review path.",
    evidence: ["The exact candidate bytes are content-addressed."], counterarguments: ["The evidence corpus is still synthetic."], uncertainty: "Low about bytes; high about product lift.", sensitivity: "The disposition holds across the approved weight grid.",
    baseCommit: head, candidateDigest: protection === "unprotected" ? decisionCandidateDigest(root, exactPaths) : digest, exactPaths, displayPaths: ["fleet"], novelChangedLines: decisionChangedLines(root, head, exactPaths), relocatedLines: 0, relocationEvidenceDigest: digest, exactChangeManifestDigest: digest,
    proposalDigest: digest, auditDigest: digest, gateEvidenceDigest: digest, nonce: "fixture-nonce", enforcement: "advisory", protection,
    ...(protection === "receipt-gated" ? { protectedChangeId: "fixture-change" } : {}), rollback: "Discard the uncommitted documentation change.", createdAt: "2026-08-19T00:00:00Z", expiresAt: "2099-08-20T00:00:00Z",
  };
}

function context(store: GoodwillStore): GoodwillServiceContext {
  return { root, store, principal: "primary-superuser", assetsRoot: join(root, "fleet/goodwill-inbox") };
}

function legacyPacket(): FleetDecisionPacket {
  const current = createDecisionPacket(packetBody("receipt-gated"));
  const body = { ...current, schema: "fleet-decision-packet@1", exactPaths: ["fleet/README.md"], changedLines: 1 } as Record<string, unknown>;
  for (const key of ["packetDigest", "displayPaths", "novelChangedLines", "relocatedLines", "relocationEvidenceDigest", "exactChangeManifestDigest"]) delete body[key];
  return { ...body, packetDigest: goodwillDigest(body) } as unknown as FleetDecisionPacket;
}

async function install(store: GoodwillStore, packet: FleetDecisionPacket): Promise<void> {
  store.appendDecisionPacket({ ...packet, createdAt: packet.createdAt });
}

describe("Fleet Goodwill inbox service", () => {
  test("serves a CSP-bound b&w-thinking interface with exact revision provenance", async () => {
    const store = new GoodwillStore(":memory:"); const response = await handleGoodwillRequest(new Request("http://fleet.local/"), context(store)); const html = await response.text();
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'"); expect(html).toContain("data-principle-revision=\"def-v4\""); expect(html).toContain("Approve exact change"); store.close();
  });

  test("times the exact decision on the server after first presentation", async () => {
    const store = new GoodwillStore(":memory:"); const packet = createDecisionPacket(packetBody()); await install(store, packet);
    const stateResponse = await handleGoodwillRequest(new Request("http://fleet.local/api/state"), context(store));
    const state = await stateResponse.json() as { activePacket: FleetDecisionPacket; presentation: { presentedAt: string } };
    expect(state.activePacket.packetDigest).toBe(packet.packetDigest); expect(state.presentation.presentedAt).toEndWith("Z");
    const response = await handleGoodwillRequest(new Request("http://fleet.local/api/decisions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ packetDigest: packet.packetDigest, decision: "approve", reason: "Exact bytes reviewed." }) }), context(store));
    const receipt = await response.json() as { decision: string; decisionDurationMs: number };
    expect(receipt.decision).toBe("approve"); expect(receipt.decisionDurationMs).toBeLessThan(60_000); expect(store.decisionPackets()).toHaveLength(0); store.close();
  });

  test("withholds receipt-gated packets before interruption when signing is unavailable", async () => {
    const store = new GoodwillStore(":memory:"); const packet = createDecisionPacket(packetBody("receipt-gated")); await install(store, packet);
    const response = await handleGoodwillRequest(new Request("http://fleet.local/api/state"), context(store));
    const state = await response.json() as { activePacket: unknown; blockedReason: string; presentation: unknown };
    expect(state.activePacket).toBeNull(); expect(state.presentation).toBeNull(); expect(state.blockedReason).toContain("signature"); store.close();
  });

  test("keeps accepted v1 records read-only and out of the live inbox", async () => {
    const store = new GoodwillStore(":memory:"); const packet = legacyPacket(); await install(store, packet);
    const response = await handleGoodwillRequest(new Request("http://fleet.local/api/state"), context(store));
    const state = await response.json() as { activePacket: unknown; blockedReason: string; presentation: unknown };
    expect(state.activePacket).toBeNull(); expect(state.presentation).toBeNull(); expect(state.blockedReason).toContain("read-only");
    const post = await handleGoodwillRequest(new Request("http://fleet.local/api/packets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(packet) }), context(store));
    expect(post.status).toBe(400); expect(await post.text()).toContain("read-only"); store.close();
  });

  test("withholds a byte-stale unprotected packet before interruption", async () => {
    const store = new GoodwillStore(":memory:"); const packet = createDecisionPacket({ ...packetBody(), candidateDigest: digest }); await install(store, packet);
    const response = await handleGoodwillRequest(new Request("http://fleet.local/api/state"), context(store));
    const state = await response.json() as { activePacket: unknown; blockedReason: string };
    expect(state.activePacket).toBeNull(); expect(state.blockedReason).toContain("bytes changed"); store.close();
  });

  test("records an abandoned presented card as insufficient", async () => {
    const store = new GoodwillStore(":memory:"); const packet = createDecisionPacket(packetBody()); await install(store, packet);
    store.presentDecisionPacket(packet.packetDigest, "2000-01-01T00:00:00Z");
    await handleGoodwillRequest(new Request("http://fleet.local/api/state"), context(store));
    expect(store.decisionPackets()).toHaveLength(0); store.close();
  });
});
