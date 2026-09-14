import { describe, expect, test } from "bun:test";
import { type } from "arktype";
import { TIERS, TIER_ABILITY, TIER_PURPOSE, TierWire, tierWithin } from "../src/tier.js";
import { ProvenanceWire } from "../src/provenance.js";
import { MoveResultWire, MoveWire, TRANSPORTS } from "../src/move.js";
import { BAR_TIERS, MODEL_VERDICT_MIN_RUNS, VERDICTS, VerdictWire, verdictAdmissible } from "../src/verdict.js";

const digest = "b".repeat(64);

describe("tiers name no vendor", () => {
  test("no tier, purpose or ability key names a model or a vendor", () => {
    const words = [...TIERS, ...Object.values(TIER_PURPOSE)].join(" ").toLowerCase();
    for (const forbidden of ["claude", "gpt", "opus", "sonnet", "haiku", "gemini", "anthropic", "openai", "llama"]) {
      expect(words).not.toContain(forbidden);
    }
  });

  test("ability rises with the tier", () => {
    expect(TIER_ABILITY.referee).toBeLessThan(TIER_ABILITY.builder);
    expect(TIER_ABILITY.builder).toBeLessThan(TIER_ABILITY.judge);
  });

  test("a child may not exceed its parent, mirroring the delegation envelope", () => {
    expect(tierWithin("judge", "referee")).toBe(true);
    expect(tierWithin("judge", "judge")).toBe(true);
    expect(tierWithin("referee", "judge")).toBe(false);
    expect(tierWithin("builder", "judge")).toBe(false);
  });

  test("the wire accepts exactly the three tiers", () => {
    for (const tier of TIERS) expect(TierWire(tier)).toBe(tier);
    expect(TierWire("oracle") instanceof type.errors).toBe(true);
  });
});

describe("a move carries no role name", () => {
  const move = {
    moveId: "m1",
    runId: "r1",
    transport: "workspace" as const,
    tier: "builder" as const,
    prompt: "build it",
    promptVersion: "harkness-move@1",
    versionIndex: 0,
    expects: "diff@1",
    caps: { timeoutMs: 600_000 },
  };

  test("validates", () => {
    expect(MoveWire(move)).toEqual(move);
  });

  test("has no field that could name a role or a position in the sequence", () => {
    const keys = Object.keys(move);
    for (const leak of ["role", "step", "phase", "round", "soul", "stance", "seed"]) {
      expect(keys).not.toContain(leak);
    }
  });

  test("rejects an unknown transport", () => {
    expect(MoveWire({ ...move, transport: "telepathy" }) instanceof type.errors).toBe(true);
  });

  test("rejects a non-positive timeout", () => {
    expect(MoveWire({ ...move, caps: { timeoutMs: 0 } }) instanceof type.errors).toBe(true);
  });

  test("both transports validate", () => {
    for (const transport of TRANSPORTS) {
      expect(MoveWire({ ...move, transport }) instanceof type.errors).toBe(false);
    }
  });
});

describe("a result may refuse", () => {
  test("a refusal needs no provenance, because no model ran", () => {
    const refused = { moveId: "m1", runId: "r1", outcome: "refused" as const, reason: "no provider for tier judge" };
    expect(MoveResultWire(refused)).toEqual(refused);
  });

  test("every outcome validates", () => {
    for (const outcome of ["done", "refused", "timeout", "error"] as const) {
      const out = MoveResultWire({ moveId: "m", runId: "r", outcome });
      expect(out instanceof type.errors).toBe(false);
    }
  });
});

describe("provenance", () => {
  const prov = {
    adapter: "agent-cli",
    modelId: "some-model-id",
    tier: "judge" as const,
    promptDigest: digest,
    promptVersion: "harkness-move@1",
    at: "2026-09-12T18:00:00Z",
  };

  test("validates without usage, because absent is honest and zero is a lie", () => {
    expect(ProvenanceWire(prov)).toEqual(prov);
  });

  test("rejects a digest that is not a sha256 hex", () => {
    expect(ProvenanceWire({ ...prov, promptDigest: "nope" }) instanceof type.errors).toBe(true);
  });
});

describe("verdicts", () => {
  test("there are three, and abstain is one of them", () => {
    expect(VERDICTS).toEqual(["pass", "fail", "abstain"]);
    expect(VerdictWire("abstain")).toBe("abstain");
  });

  test("a deterministic verdict needs one reading", () => {
    expect(
      verdictAdmissible({
        verdict: "pass",
        decidedBy: "t0-deterministic",
        checks: ["dialectic units"],
        reason: "no DD001",
        runs: 1,
      }),
    ).toBe(true);
  });

  test("a model verdict at one reading is inadmissible — the judge flips on identical bytes", () => {
    for (const tier of BAR_TIERS.filter((t) => t !== "t0-deterministic")) {
      expect(verdictAdmissible({ verdict: "pass", decidedBy: tier, checks: [], reason: "", runs: 1 })).toBe(false);
      expect(
        verdictAdmissible({ verdict: "pass", decidedBy: tier, checks: [], reason: "", runs: MODEL_VERDICT_MIN_RUNS }),
      ).toBe(true);
    }
  });

  test("the replication floor is three, as the engine's own gate enforces", () => {
    expect(MODEL_VERDICT_MIN_RUNS).toBe(3);
  });
});
