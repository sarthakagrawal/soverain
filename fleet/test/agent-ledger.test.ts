/**
 * Red suite for the agent-effectiveness ledger.
 *
 * {<Contract: plans/PLAN_fleet-launch_20260829.rn §5, itself the Fable-reviewed
 * narrowing of the governing plan's Track L. The question this ledger exists to
 * answer is not "did a run happen" but "are scoped agents landing work" — so
 * every test below is written against a VIEW the governing plan names, not
 * against row insertion for its own sake. ^contract ^red-first>}
 *
 * {<Two laws are pinned here because they are the ones a later edit would
 * quietly drop: the row shape must carry PRODUCT and OWNER TIER, without which
 * two of the five required views and the pre-registered owner-tier experiment
 * are foreclosed; and merge-success must be computed from real outcome rows,
 * never defaulted, so an unjudged run cannot inflate a success rate.
 * ^invariant ^anti-vacuity>}
 */
import { describe, expect, test } from "bun:test";

import { AgentLedger } from "../src/agent-ledger.ts";

function ledger(): AgentLedger {
  return new AgentLedger(":memory:");
}

const AGENT = {
  agentId: "owner-darksight",
  model: "gpt-5.6-sol",
  effort: "max",
  promptDigest: "a".repeat(64),
  promptPath: "fleet/spawn/prompts/owner-darksight.rn",
} as const;

const SCOPE = { scopeId: "darksight-owner-v1", manifestDigest: "b".repeat(64), policyDigest: "c".repeat(64) } as const;

let counter = 0;

function run(l: AgentLedger, over: Partial<Parameters<AgentLedger["startRun"]>[0]> = {}): string {
  l.recordAgent(AGENT);
  l.recordScope(SCOPE);
  counter += 1;
  return l.startRun({
    runId: `run-${String(counter)}`,
    agentId: AGENT.agentId,
    scopeId: SCOPE.scopeId,
    venue: "/srv/fleet/venues/darksight",
    product: "darksight",
    ownerTier: "sol-max",
    branch: "fleet/darksight-1",
    startedAt: "2026-08-29T00:00:00Z",
    preflightVerdict: "ok",
    ...over,
  });
}

describe("the row shape carries what the required views group by", () => {
  test("a run records product and owner tier, not merely agent and scope", () => {
    const l = ledger();
    const id = run(l);
    const row = l.getRun(id);
    expect(row?.product).toBe("darksight");
    expect(row?.ownerTier).toBe("sol-max");
  });

  test("a run cannot be started without a product or an owner tier", () => {
    const l = ledger();
    l.recordAgent(AGENT);
    l.recordScope(SCOPE);
    expect(() => run(l, { product: "" })).toThrow();
    expect(() => run(l, { ownerTier: "" as never })).toThrow();
  });

  test("the preflight verdict is on the run — a launch that never authenticated is visible", () => {
    const l = ledger();
    const id = run(l, { preflightVerdict: "auth-revoked" });
    expect(l.getRun(id)?.preflightVerdict).toBe("auth-revoked");
  });
});

describe("merge success is computed from outcomes, never defaulted", () => {
  test("a run with no outcome yields NO rate — not zero, and certainly not one", () => {
    // The mutation this kills: defaulting an unjudged rate to 1 (or to 0)
    // lets a fleet nobody has reviewed report a merge-success number.
    const l = ledger();
    run(l);
    const row = l.mergeSuccessByProduct().find((r) => r.product === "darksight");
    expect(row?.judged).toBe(0);
    expect(row?.rate).toBeNull();
  });

  test("merged and unmerged outcomes move the rate in opposite directions", () => {
    const l = ledger();
    const a = run(l, { runId: "r-a" });
    const b = run(l, { runId: "r-b" });
    l.finishRun({ runId: a, endedAt: "2026-08-29T00:05:00Z", exitCode: 0, memoryPeakKb: 114288, queueWaitMs: 0 });
    l.finishRun({ runId: b, endedAt: "2026-08-29T00:06:00Z", exitCode: 0, memoryPeakKb: 120000, queueWaitMs: 4200 });
    l.recordOutcome({ runId: a, gateVerdict: "approved", attempts: 1, merged: true, mergeCommit: "d".repeat(40) });
    l.recordOutcome({ runId: b, gateVerdict: "blocked", attempts: 3, merged: false, mergeCommit: null });
    const row = l.mergeSuccessByProduct().find((r) => r.product === "darksight");
    expect(row?.judged).toBe(2);
    expect(row?.merged).toBe(1);
    expect(row?.rate).toBeCloseTo(0.5, 6);
  });

  test("the owner-tier view exists and separates tiers — the pre-registered experiment needs it", () => {
    const l = ledger();
    const a = run(l, { runId: "t-a" });
    l.recordAgent({ ...AGENT, agentId: "owner-opus" });
    const b = l.startRun({
      runId: "t-b", agentId: "owner-opus", scopeId: SCOPE.scopeId, venue: "/srv/fleet/venues/darksight",
      product: "darksight", ownerTier: "opus-local", branch: "fleet/darksight-2",
      startedAt: "2026-08-29T00:00:00Z", preflightVerdict: "ok",
    });
    l.recordOutcome({ runId: a, gateVerdict: "approved", attempts: 1, merged: true, mergeCommit: "e".repeat(40) });
    l.recordOutcome({ runId: b, gateVerdict: "blocked", attempts: 2, merged: false, mergeCommit: null });
    const tiers = l.mergeSuccessByOwnerTier();
    expect(tiers.find((t) => t.ownerTier === "sol-max")?.rate).toBe(1);
    expect(tiers.find((t) => t.ownerTier === "opus-local")?.rate).toBe(0);
  });
});

describe("the concurrency evidence the acceptance line depends on", () => {
  test("queue-wait and memory peak survive the round trip — the resize signal is real data", () => {
    const l = ledger();
    const id = run(l);
    l.finishRun({ runId: id, endedAt: "2026-08-29T00:05:00Z", exitCode: 0, memoryPeakKb: 114288, queueWaitMs: 7300 });
    const row = l.getRun(id);
    expect(row?.memoryPeakKb).toBe(114288);
    expect(row?.queueWaitMs).toBe(7300);
  });

  test("concurrent runs are distinguishable by their overlapping windows", () => {
    const l = ledger();
    const a = run(l, { runId: "c-a", startedAt: "2026-08-29T00:00:00Z" });
    const b = run(l, { runId: "c-b", startedAt: "2026-08-29T00:00:30Z" });
    l.finishRun({ runId: a, endedAt: "2026-08-29T00:02:00Z", exitCode: 0, memoryPeakKb: 1, queueWaitMs: 0 });
    l.finishRun({ runId: b, endedAt: "2026-08-29T00:03:00Z", exitCode: 0, memoryPeakKb: 1, queueWaitMs: 900 });
    expect(l.maxConcurrent()).toBe(2);
  });
});

describe("files touched are recorded per run", () => {
  test("a run's touched paths are retrievable and scoped to that run", () => {
    const l = ledger();
    const a = run(l, { runId: "f-a" });
    l.recordFiles(a, ["products/darksight/src/app.ts", "products/darksight/test/app.test.ts"]);
    expect(l.filesFor(a).length).toBe(2);
    expect(l.filesFor("nope").length).toBe(0);
  });
});
