import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TIERS, TIER_ABILITY, tierWithin } from "@soverain/harkness-protocol/tier";
import { COST_POSTURES, TIER_REQUIREMENT, asTier, requirementFor } from "../src/requirement.js";
import { CATALOG, FORBIDDEN_ARGS, agentArgv, descriptorFor, forbiddenIn, modelFor, PROVIDER_DEFAULT_MODEL } from "../src/catalog.js";

const SRC = join(import.meta.dir, "..", "src");

/**
 * The nine words the protocol's own wire test greps for, and the analogue asked
 * for here: no vendor may appear on the tier/role-facing surface.
 */
const VENDOR_WORDS = ["claude", "gpt", "opus", "sonnet", "haiku", "gemini", "anthropic", "openai", "llama"];

describe("the tier-facing surface names no vendor", () => {
  test("no requirement value, key or posture contains a vendor word", () => {
    const words = JSON.stringify({ TIER_REQUIREMENT, COST_POSTURES, TIERS }).toLowerCase();
    for (const forbidden of VENDOR_WORDS) expect(words).not.toContain(forbidden);
  });

  test("the tier-facing MODULES contain no vendor word at all, in code or in prose", () => {
    for (const module of ["requirement.ts", "registry.ts"]) {
      const text = readFileSync(join(SRC, module), "utf8").toLowerCase();
      for (const forbidden of VENDOR_WORDS) {
        expect({ module, forbidden, present: text.includes(forbidden) }).toEqual({ module, forbidden, present: false });
      }
    }
  });

  test("every tier has a requirement, and the ability rungs come from the protocol", () => {
    for (const tier of TIERS) {
      expect(requirementFor(tier).ability).toBe(TIER_ABILITY[tier]);
    }
  });

  test("either transport is acceptable for every tier, because heat must turn on one subscription", () => {
    for (const tier of TIERS) expect(requirementFor(tier).acceptsEither).toBe(true);
  });

  test("a reader is cheapest and a writer is strongest", () => {
    expect(requirementFor("referee").posture).toBe("cheapest");
    expect(requirementFor("builder").posture).toBe("strongest");
    expect(requirementFor("builder").reply).toBe("workspace-diff");
  });

  test("asTier narrows once and refuses an invented tier", () => {
    expect(asTier("judge")).toBe("judge");
    expect(asTier("oracle")).toBe(null);
    expect(tierWithin("judge", "referee")).toBe(true);
  });
});

describe("the catalog is the only vendor surface", () => {
  test("three families are represented and mock is a first-class citizen", () => {
    const families = new Set(CATALOG.map((entry) => entry.family));
    expect([...families].sort()).toEqual(["agent-cli", "local", "mock", "openai-compatible"]);
    expect(descriptorFor("mock")?.transports).toEqual(["workspace", "chat"]);
  });

  test("an unpinned model is reported as a provider default, never invented", () => {
    const codex = descriptorFor("codex");
    expect(codex).toBeDefined();
    expect(modelFor(codex!, "builder")).toBe(PROVIDER_DEFAULT_MODEL);
  });

  test("the agent-CLI argv carries --safe-mode and neither --bare nor a permission bypass", () => {
    const claude = descriptorFor("claude");
    expect(claude).toBeDefined();
    const argv = agentArgv(claude!, "builder", "do the thing");
    expect(argv).toContain("--safe-mode");
    expect(argv).not.toContain("--bare");
    expect(argv).not.toContain("--dangerously-skip-permissions");
    expect(forbiddenIn(argv)).toBe(null);
    expect(argv.at(-1)).toBe("do the thing");
  });

  test("every forbidden flag is detected, bare and with an attached value", () => {
    for (const bad of FORBIDDEN_ARGS) {
      expect(forbiddenIn(["--print", bad])).toBe(bad);
    }
    expect(forbiddenIn(["--dangerously-skip-permissions=1"])).toBe("--dangerously-skip-permissions");
  });

  test("a prompt that smuggles a bypass flag in as the prompt is still built, because it is one argument", () => {
    const claude = descriptorFor("claude");
    const argv = agentArgv(claude!, "referee", "consider --safe-mode");
    expect(argv.filter((a) => a === "--safe-mode").length).toBe(1);
  });
});
