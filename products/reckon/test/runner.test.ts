/**
 * The registry, exercised as a registry.
 *
 * {<A registry with one implementation is a registry nobody has had to satisfy
 * twice, so every member's refusal is asserted here — including `llm-cli`'s,
 * which is a stub in Phase B like the rest. These tests are what stop the
 * interface quietly becoming "whatever the one runner needed".
 * ^regression ^more-than-one-member>}
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_AGENTS, DEFAULT_RUNNER, RUNNERS, runnerNamed } from "../src/runner.ts";
import { ReckonError, scalarCompletion, type Task } from "../src/model.ts";
import type { Brief } from "../src/runner.ts";
import { newAssignment } from "../src/assign.ts";

const NAMED = ["llm-cli", "person", "email", "message", "script", "purchase"] as const;

function task(): Task {
  return {
    id: "buy-a-kettlebell",
    title: "^buy a kettlebell",
    kind: "task",
    created: "2026-08-29",
    due: null,
    defer: null,
    after: null,
    project: null,
    completion: scalarCompletion("0"),
    rungs: null,
    priority: null,
    tags: [],
    body: "",
    question: null,
    options: [],
    recommendation: null,
    defaultIfUnanswered: null,
    answer: null,
  };
}

function brief(): Brief {
  return {
    assignment: newAssignment("buy", "kind", "which one, what it costs", "2026-08-29"),
    task: task(),
    vocabulary: null,
    revision: null,
    resolvedAt: "2026-08-29",
  };
}

describe("every runner in the registry is named and specified", () => {
  test("the six names are registered", () => {
    expect([...RUNNERS.keys()]).toEqual([...NAMED]);
  });

  test("each one says in a sentence what assigning to it would mean", () => {
    for (const name of NAMED) {
      expect(runnerNamed(name).what.length).toBeGreaterThan(20);
    }
  });

  test("the default runner is a member, and is not a model name", () => {
    expect(RUNNERS.has(DEFAULT_RUNNER)).toBe(true);
    expect(DEFAULT_RUNNER).toBe("llm-cli");
    expect(DEFAULT_AGENTS).not.toContain(DEFAULT_RUNNER);
  });
});

/**
 * {<`llm-cli` is IMPLEMENTED as of Phase C and is excluded from the stub sweep.
 * Nothing here calls its `run`: doing so would launch the real CLIs and spend
 * the user's subscription to satisfy a unit test, which is a cost a suite must
 * never impose. Its behaviour is covered where it can be checked without
 * spending — the prompt it builds, the environment it would hand over, and the
 * refusal it gives when a credential survives. ^constraint ^a-test-never-spends>}
 */
const STUBBED = NAMED.filter((name) => name !== "llm-cli");

describe("the five unbuilt runners say so one at a time", () => {
  for (const name of STUBBED) {
    test(`${name} reports itself unavailable, with a reason`, async () => {
      const availability = await runnerNamed(name).available();
      expect(availability.ready).toBe(false);
      expect(availability.why).not.toBeNull();
      expect((availability.why ?? "").length).toBeGreaterThan(20);
    });

    /**
     * {<A stub that resolved to an empty array would read as "the work was
     * done and produced nothing", which is the one answer a runner must never
     * give by accident. ^regression ^a-refusal-says-why>}
     */
    test(`${name} refuses to run rather than returning nothing`, async () => {
      await expect(runnerNamed(name).run(brief(), task())).rejects.toThrow(ReckonError);
    });
  }

  test("llm-cli is the one that acts, and is still in the registry", () => {
    expect(RUNNERS.has("llm-cli")).toBe(true);
    expect(runnerNamed("llm-cli").what).toContain("subscription");
  });

  test("each refusal is a different sentence where the reason differs", () => {
    const reasons = new Set(NAMED.map((name) => runnerNamed(name).what));
    expect(reasons.size).toBe(NAMED.length);
  });
});

describe("a runner reckon does not know is named, not guessed", () => {
  test("the refusal lists the registry", () => {
    expect(() => runnerNamed("gemini")).toThrow(/no runner `gemini`/);
    expect(() => runnerNamed("gemini")).toThrow(/llm-cli/);
  });

  /**
   * {<`gemini` is an AGENT, not a runner, and the mistake this test names is
   * the one §3 exists to prevent: writing the assignee where the transport
   * goes. ^regression ^runner-is-not-the-agent>}
   */
  test("an agent name is not a runner name", () => {
    for (const agent of DEFAULT_AGENTS) expect(RUNNERS.has(agent)).toBe(false);
  });
});
