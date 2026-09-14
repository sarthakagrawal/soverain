import { describe, expect, test } from "bun:test";
import { heatByName, heatByVersions } from "@soverain/harkness-protocol/heat";
import { DEFAULT_FLOOR } from "@soverain/harkness-protocol/spread";
import { MODEL_VERDICT_MIN_RUNS } from "@soverain/harkness-protocol/verdict";
import { parallelismCap, schedule, tiersRequired, type Budget, type Inventory } from "../src/schedule.js";

const rich: Inventory = { providerIds: ["p1", "p2", "p3"], tiers: ["referee", "builder", "judge"], hasTests: true, cores: 8 };
const budget: Budget = { maxTokens: 1_000_000, maxCostMicroUsd: 5_000_000, maxRuntimeMs: 1_800_000 };

function ok(heatName: "cold" | "cool" | "warm", inv: Inventory = rich) {
  const out = schedule(heatByName(heatName), inv, budget);
  if (!out.ok) throw new Error(`expected ok, got ${out.issue.code}: ${out.issue.message}`);
  return out.schedule;
}

describe("the shipping ceiling is enforced, not assumed", () => {
  test("hot is refused with HS001 and the reason names the pair-typed receipt", () => {
    const out = schedule(heatByName("hot"), rich, budget);
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error("unreachable");
    expect(out.issue.code).toBe("HS001");
    expect(out.issue.message).toContain("pair-typed");
  });

  test("searing is refused too", () => {
    const out = schedule(heatByName("searing"), rich, budget);
    expect(out.ok).toBe(false);
  });

  test("an explicit count above the ceiling is refused, not clamped", () => {
    const four = heatByVersions(4);
    if (!four.ok) throw new Error("unreachable");
    const out = schedule(four.heat, rich, budget);
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error("unreachable");
    expect(out.issue.code).toBe("HS001");
  });

  test("cold, cool and warm all plan", () => {
    for (const name of ["cold", "cool", "warm"] as const) expect(ok(name).versions).toBe({ cold: 1, cool: 2, warm: 3 }[name]);
  });
});

describe("a missing tier changes the answer rather than being ignored", () => {
  test("no judge refuses cool with HS002", () => {
    const out = schedule(heatByName("cool"), { ...rich, tiers: ["referee", "builder"] }, budget);
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error("unreachable");
    expect(out.issue.code).toBe("HS002");
    expect(out.issue.message).toContain("judge");
  });

  test("cold needs no judge, so a user with only a referee and a builder still runs it", () => {
    const cold = schedule(heatByName("cold"), { ...rich, tiers: ["referee", "builder"] }, budget);
    expect(cold.ok).toBe(true);
  });

  test("tiersRequired grows with the bar", () => {
    expect(tiersRequired(["t0-deterministic"])).toEqual(["builder"]);
    expect(tiersRequired(["t0-deterministic", "t1-referee"]).includes("referee")).toBe(true);
    expect(tiersRequired(["t0-deterministic", "t2-judgment"]).includes("judge")).toBe(true);
  });

  test("an empty budget is refused with HS003", () => {
    const out = schedule(heatByName("cold"), rich, { ...budget, maxRuntimeMs: 0 });
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error("unreachable");
    expect(out.issue.code).toBe("HS003");
  });
});

describe("the schedule is deterministic", () => {
  test("the same request yields the same plan, field for field", () => {
    const a = JSON.stringify(ok("warm"));
    const b = JSON.stringify(ok("warm"));
    expect(a).toBe(b);
  });

  test("and it differs between rungs, so it is not a constant", () => {
    expect(JSON.stringify(ok("cool"))).not.toBe(JSON.stringify(ok("warm")));
  });
});

describe("the floor does not move with heat", () => {
  test("every rung carries the same lower bound, so more versions is harder and not easier", () => {
    for (const name of ["cold", "cool", "warm"] as const) expect(ok(name).spreadFloor).toBe(DEFAULT_FLOOR);
  });
});

describe("separation is certified honestly or not at all", () => {
  test("two arms are certifiable and the one pair is named", () => {
    const cool = ok("cool");
    expect(cool.separation.certifiable).toBe(true);
    expect(cool.separation.pairs).toEqual([[0, 1]]);
    expect(cool.separation.reason).toBeUndefined();
  });

  test("three arms are NOT certifiable, only the first pair is covered, and the caveat says so", () => {
    const warm = ok("warm");
    expect(warm.separation.certifiable).toBe(false);
    expect(warm.separation.pairs).toEqual([[0, 1]]);
    expect(warm.separation.reason).toContain("build-a");
    expect(warm.caveats.join(" ")).toContain("1 of the 3 pairs");
  });

  test("one arm has no pair to certify", () => {
    expect(ok("cold").separation.pairs).toEqual([]);
  });
});

describe("caveats say what a user would be misled by not being told", () => {
  test("a single provider loses the strongest seed and says so", () => {
    const plan = ok("cool", { ...rich, providerIds: ["only"] });
    expect(plan.caveats.join(" ")).toContain("strongest divergence seed is unavailable");
  });

  test("no test suite disables behavioural distance and says so", () => {
    expect(ok("cool", { ...rich, hasTests: false }).caveats.join(" ")).toContain("behavioural distance is not applicable");
  });

  test("one version admits it has nothing to compare", () => {
    expect(ok("cold").caveats.join(" ")).toContain("no divergence to measure");
  });

  test("a machine too small to run the versions at once says how many at a time", () => {
    const plan = ok("warm", { ...rich, cores: 4 });
    expect(plan.envelope.compute.max_parallelism).toBe(1);
    expect(plan.caveats.join(" ")).toContain("at a time");
  });

  test("a rich plan on a big machine carries no parallelism caveat", () => {
    const plan = ok("warm", { ...rich, cores: 32 });
    expect(plan.envelope.compute.max_parallelism).toBe(3);
    expect(plan.caveats.join(" ")).not.toContain("at a time");
  });
});

describe("the parallelism guard comes from a near-death regime, not from theory", () => {
  test("three eighths of the cores, never below one", () => {
    expect(parallelismCap(8)).toBe(3);
    expect(parallelismCap(1)).toBe(1);
    expect(parallelismCap(0)).toBe(1);
    expect(parallelismCap(32)).toBe(12);
  });
});

describe("a model verdict carries its replication floor", () => {
  test("every rung that uses a model tier asks for three readings", () => {
    for (const name of ["cold", "cool", "warm"] as const) expect(ok(name).modelRuns).toBe(MODEL_VERDICT_MIN_RUNS);
  });
});

describe("the schedule is the trade secret and behaves like one", () => {
  test("it performs no input or output", async () => {
    const text = await Bun.file(new URL("../src/schedule.ts", import.meta.url)).text();
    for (const forbidden of ["Bun.spawn", "child_process", "fetch(", "node:fs", "writeFile", "readFile"]) {
      expect(text).not.toContain(forbidden);
    }
  });

  test("it names no vendor and no model", async () => {
    const text = (await Bun.file(new URL("../src/schedule.ts", import.meta.url)).text()).toLowerCase();
    for (const vendor of ["claude", "gpt-", "opus", "sonnet", "haiku", "gemini", "anthropic", "openai", "llama", "ollama"]) {
      expect(text).not.toContain(vendor);
    }
  });
});
