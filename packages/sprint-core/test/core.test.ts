import { describe, expect, test } from "bun:test";
import { has } from "@soverain/soverain-kernel";
import {
  MAX_CHAIN_LENGTH,
  SprintError,
  canonicalChain,
  chainDigest,
  nextOf,
  parseSprintChain,
  sprintChain,
  sprintStep,
} from "../src/index.js";

const digest = "a".repeat(64);

describe("sprint definitions", () => {
  test("defaults to a real operation gate and round-trips canonically", () => {
    const step = sprintStep({ noun: "greet", spine: { artifact: "greet.mjs", digest }, tissue: "Greet once." });
    const chain = sprintChain("hello", [step]);
    expect(step.print.op).toBe("atom");
    expect(canonicalChain(chain)).toBe(canonicalChain(chain));
    const parsed = parseSprintChain(JSON.parse(canonicalChain(chain)));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(chainDigest(parsed.chain)).toBe(chainDigest(chain));
  });

  test("preserves an evidence gate", () => {
    const step = sprintStep({
      noun: "greet",
      spine: { artifact: "steps/greet.mjs", digest },
      tissue: "The greeting is observable.",
      print: has("evidence", "greeted"),
    });
    expect(canonicalChain(sprintChain("hello", [step]))).toContain('"value":"greeted"');
  });

  test.each(["/absolute.mjs", "../escape.mjs", "a/../b.mjs", "a\\b.mjs", "a//b.mjs"])(
    "rejects fenced artifact path %s",
    (artifact) => {
      expect(() => sprintStep({ noun: "greet", spine: { artifact, digest }, tissue: "x" })).toThrow(SprintError);
    },
  );

  test("rejects duplicate nouns and chains longer than the fence", () => {
    const step = sprintStep({ noun: "greet", spine: { artifact: "greet.mjs", digest }, tissue: "x" });
    expect(() => sprintChain("hello", [step, step])).toThrow(SprintError);
    expect(() => sprintChain("hello", Array.from({ length: MAX_CHAIN_LENGTH + 1 }, (_, i) => sprintStep({
      noun: `step_${i}`,
      spine: { artifact: `step-${i}.mjs`, digest },
      tissue: "x",
    })))).toThrow(SprintError);
  });

  test("rejects unknown fields and executable values", () => {
    const step = sprintStep({ noun: "greet", spine: { artifact: "greet.mjs", digest }, tissue: "x" });
    const value = JSON.parse(canonicalChain(sprintChain("hello", [step]))) as Record<string, unknown>;
    value["unknown"] = true;
    expect(parseSprintChain(value).ok).toBe(false);
    expect(parseSprintChain({ ...value, unknown: () => true }).ok).toBe(false);
  });

  test("nextOf is total", () => {
    const first = sprintStep({ noun: "first", spine: { artifact: "first.mjs", digest }, tissue: "x" });
    const second = sprintStep({ noun: "second", spine: { artifact: "second.mjs", digest }, tissue: "x" });
    const chain = sprintChain("hello", [first, second]);
    expect(nextOf(chain, 0)?.noun).toBe("second");
    expect(nextOf(chain, 1)).toBeNull();
    expect(nextOf(chain, -1)).toBeNull();
  });
});
