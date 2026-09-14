import { describe, expect, test } from "bun:test";
import { heatByName } from "@soverain/harkness-protocol/heat";
import { MoveWire } from "@soverain/harkness-protocol/move";
import { TIER_ABILITY } from "@soverain/harkness-protocol/tier";
import { type } from "arktype";
import { MAX_FOLDED_TRANSITIONS, advance, conduct, initialState, withinEnvelope, type RunState } from "../src/conduct.js";
import { schedule, type Budget, type Inventory } from "../src/schedule.js";

const inv: Inventory = { providerIds: ["p1", "p2", "p3"], tiers: ["referee", "builder", "judge"], hasTests: true, cores: 32 };
const budget: Budget = { maxTokens: 1_000_000, maxCostMicroUsd: 5_000_000, maxRuntimeMs: 1_800_000 };

function plan(name: "cold" | "cool" | "warm") {
  const out = schedule(heatByName(name), inv, budget);
  if (!out.ok) throw new Error(out.issue.message);
  return out.schedule;
}

/** Fill in whatever the current phase is waiting to be told. */
function satisfy(state: RunState, spreadMet: boolean | null, approval: "approve" | "return"): RunState {
  switch (state.phase) {
    case "building":
      return { ...state, built: state.built.map(() => true) };
    case "opposing":
      return { ...state, opposed: state.opposed.map(() => true) };
    case "barring":
      return { ...state, barred: state.barred.map(() => "pass" as const) };
    case "spreading":
      return { ...state, spreadMet };
    case "synthesizing":
      return { ...state, synthesized: true };
    case "approving":
      return { ...state, approval };
    default:
      return state;
  }
}

/** Drive the machine to `landed` or `blocked`, answering every move optimistically. */
function run(
  name: "cold" | "cool" | "warm",
  opts: { spreadMet?: boolean | null; approvals?: readonly ("approve" | "return")[] } = {},
) {
  const s = plan(name);
  let state = initialState("r1", s.versions);
  const approvals = opts.approvals ?? ["approve"];
  let approvalIndex = 0;
  const emitted: string[] = [];
  for (let guard = 0; guard < 60; guard += 1) {
    const step = conduct(s, state);
    if (step.kind === "landed" || step.kind === "blocked") return { step, emitted, state: step.state };
    if (step.kind === "moves") {
      expect(step.moves.length).toBeGreaterThan(0);
      for (const move of step.moves) emitted.push(`${move.transport}:${move.tier}`);
    }
    const approval = approvals[Math.min(approvalIndex, approvals.length - 1)]!;
    if (step.state.phase === "approving") approvalIndex += 1;
    state = satisfy(step.state, opts.spreadMet ?? true, approval);
  }
  throw new Error("machine did not settle");
}

describe("a cool run reaches the landing", () => {
  test("it lands", () => {
    expect(run("cool").step.kind).toBe("landed");
  });

  test("it dispatches two builders, opposes, referees each, then judges twice", () => {
    const { emitted } = run("cool");
    expect(emitted.filter((m) => m === "workspace:builder").length).toBe(4); // 2 builds + 2 breakers
    expect(emitted.filter((m) => m === "chat:referee").length).toBe(2);
    expect(emitted.filter((m) => m === "workspace:judge").length).toBe(2); // synthesis + approval
  });
});

describe("a cold run skips what one version cannot have", () => {
  test("it lands with one builder, no breaker, and no synthesis", () => {
    const { step, emitted } = run("cold");
    expect(step.kind).toBe("landed");
    expect(emitted.filter((m) => m === "workspace:builder").length).toBe(1);
    expect(emitted.filter((m) => m === "workspace:judge").length).toBe(1); // approval only, no synthesis
  });

  test("it is still approved by a scope that did not build it", () => {
    expect(run("cold").emitted).toContain("workspace:judge");
  });
});

describe("a warm run drives three arms", () => {
  test("three builders and three referees", () => {
    const { emitted, step } = run("warm");
    expect(step.kind).toBe("landed");
    expect(emitted.filter((m) => m === "workspace:builder").length).toBe(6);
    expect(emitted.filter((m) => m === "chat:referee").length).toBe(3);
  });
});

describe("the anti-gaming rule is code, not advice", () => {
  test("an unmet floor blocks and asks for a decision rather than lowering the bound", () => {
    const { step } = run("cool", { spreadMet: false });
    expect(step.kind).toBe("blocked");
    if (step.kind !== "blocked") throw new Error("unreachable");
    expect(step.reason).toContain("rather than lowering the bound");
  });

  test("a null floor waits rather than proceeding", () => {
    const s = plan("cool");
    const waiting: RunState = { ...initialState("r1", 2), phase: "spreading" };
    const step = conduct(s, waiting);
    expect(step.kind).toBe("waiting");
    if (step.kind !== "waiting") throw new Error("unreachable");
    expect(step.awaiting).toBe("the measured spread");
    expect(step.state.phase).toBe("spreading");
  });
});

describe("the return path is counted and capped", () => {
  test("one return then an approval lands", () => {
    expect(run("cool", { approvals: ["return", "approve"] }).step.kind).toBe("landed");
  });

  test("returns beyond the round cap block", () => {
    const { step } = run("cool", { approvals: ["return", "return", "return"] });
    expect(step.kind).toBe("blocked");
    if (step.kind !== "blocked") throw new Error("unreachable");
    expect(step.reason).toContain("returned at round");
  });

  test("a return resets the synthesis rather than reusing it", () => {
    const s = plan("cool");
    const returned: RunState = { ...initialState("r1", 2), phase: "approving", synthesized: true, approval: "return" };
    const step = advance(s, returned);
    if (step.kind !== "moves") throw new Error("unreachable");
    expect(step.state.phase).toBe("synthesizing");
    expect(step.state.synthesized).toBe(false);
    expect(step.state.approval).toBeNull();
    expect(step.state.round).toBe(2);
  });
});

describe("no version clearing the bar blocks the run", () => {
  test("all failed is blocked, not landed on the least bad", () => {
    const s = plan("cool");
    const state: RunState = { ...initialState("r1", 2), phase: "barring", barred: ["fail", "fail"] };
    const step = conduct(s, state);
    expect(step.kind).toBe("blocked");
    if (step.kind !== "blocked") throw new Error("unreachable");
    expect(step.reason).toBe("no version cleared the bar");
  });

  test("one survivor of two proceeds", () => {
    const s = plan("cool");
    const state: RunState = { ...initialState("r1", 2), phase: "barring", barred: ["pass", "fail"] };
    const step = advance(s, state);
    expect(step.kind).toBe("moves");
    if (step.kind !== "moves") throw new Error("unreachable");
    expect(step.state.phase).toBe("spreading");
  });

  test("an abstaining version does not count as a pass", () => {
    const s = plan("cool");
    const state: RunState = { ...initialState("r1", 2), phase: "barring", barred: ["abstain", "abstain"] };
    expect(conduct(s, state).kind).toBe("blocked");
  });
});

describe("every emitted move is within the envelope and valid on the wire", () => {
  test("no move exceeds the run's ability level", () => {
    const s = plan("warm");
    for (const tier of ["referee", "builder", "judge"] as const) {
      expect(withinEnvelope(s, tier)).toBe(TIER_ABILITY[tier] <= s.envelope.compute.ability_level);
    }
  });

  test("a move asking above the envelope throws rather than being silently downgraded", () => {
    const s = plan("cool");
    const narrowed = { ...s, envelope: { ...s.envelope, compute: { ...s.envelope.compute, ability_level: TIER_ABILITY.referee } } };
    expect(() => conduct(narrowed, initialState("r1", 2))).toThrow(/exceeds the run envelope/);
  });

  test("every move the machine emits validates against MoveWire", () => {
    const s = plan("warm");
    let state = initialState("r2", s.versions);
    let checked = 0;
    for (let guard = 0; guard < 40; guard += 1) {
      const step = conduct(s, state);
      if (step.kind === "landed" || step.kind === "blocked") break;
      if (step.kind === "waiting") {
        state = satisfy(step.state, true, "approve");
        continue;
      }
      for (const move of step.moves) {
        expect(MoveWire(move) instanceof type.errors).toBe(false);
        checked += 1;
      }
      state = satisfy(step.state, true, "approve");
    }
    expect(checked).toBeGreaterThan(5);
  });

  test("a move carries no field naming a role or a position in the sequence", () => {
    const s = plan("cool");
    const step = conduct(s, initialState("r1", 2));
    if (step.kind !== "moves") throw new Error("unreachable");
    for (const move of step.moves) {
      for (const leak of ["role", "stance", "seed", "phase", "round", "soul"]) {
        expect(Object.keys(move)).not.toContain(leak);
      }
    }
  });
});

describe("terminal states are stable", () => {
  test("landed stays landed and blocked stays blocked", () => {
    const s = plan("cool");
    expect(conduct(s, { ...initialState("r1", 2), phase: "landed" }).kind).toBe("landed");
    const blocked = conduct(s, { ...initialState("r1", 2), phase: "blocked", reason: "because" });
    expect(blocked.kind).toBe("blocked");
    if (blocked.kind !== "blocked") throw new Error("unreachable");
    expect(blocked.reason).toBe("because");
  });
});

describe("the conductor performs no input or output", () => {
  test("its sources contain no spawn, no fetch and no filesystem", async () => {
    for (const file of ["conduct.ts", "bar.ts", "seeds.ts", "schedule.ts"]) {
      const text = await Bun.file(new URL(`../src/${file}`, import.meta.url)).text();
      for (const forbidden of ["Bun.spawn", "child_process", "fetch(", "node:fs", "node:net", "writeFileSync"]) {
        expect(text).not.toContain(forbidden);
      }
    }
  });
});

describe("the folding driver never hands a caller an empty move list", () => {
  test("a step is always work, a request to report, or terminal", () => {
    const s = plan("warm");
    let state = initialState("r3", s.versions);
    for (let guard = 0; guard < 40; guard += 1) {
      const step = conduct(s, state);
      if (step.kind === "landed" || step.kind === "blocked") return;
      if (step.kind === "moves") expect(step.moves.length).toBeGreaterThan(0);
      else expect(step.awaiting.length).toBeGreaterThan(0);
      state = satisfy(step.state, true, "approve");
    }
    throw new Error("machine did not settle");
  });

  test("a seedless plan waits forever rather than landing vacuously, and no real schedule can produce one", () => {
    const s = plan("cool");
    // A schedule with no seeds dispatches nothing and then waits for artifacts
    // that will never arrive. The machine must WAIT, not land: a run with no
    // builders has produced nothing and must never report success.
    const seedless = { ...s, seeds: [] as never[] };
    const step = conduct(seedless, initialState("r1", 2));
    expect(step.kind).toBe("waiting");
    // And the case is unreachable by construction, because the coldest rung is
    // one version and `schedule` refuses a count below it.
    for (const name of ["cold", "cool", "warm"] as const) expect(plan(name).seeds.length).toBeGreaterThan(0);
  });

  test("the no-progress guard is defensive, and its own branch is reachable only by a hand-built state", () => {
    const s = plan("cool");
    const forged: RunState = { ...initialState("r1", 2), phase: "planned", built: [], barred: [], opposed: [] };
    const seedless = { ...s, seeds: [] as never[], versions: 0 };
    const step = conduct(seedless, forged);
    expect(step.kind).toBe("blocked");
    if (step.kind !== "blocked") throw new Error("unreachable");
    expect(step.reason).toContain("no version cleared the bar");
  });

  test("the fold guard is small enough to catch a loop and large enough for a real run", () => {
    expect(MAX_FOLDED_TRANSITIONS).toBeGreaterThanOrEqual(4);
    expect(MAX_FOLDED_TRANSITIONS).toBeLessThanOrEqual(16);
  });
});
