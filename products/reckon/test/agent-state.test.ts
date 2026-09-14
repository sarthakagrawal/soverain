import { describe, expect, test } from "bun:test";

import { RUN_STATES, allTransitions, assertTransition, canTransition, isTerminalState, rulingState } from "../src/agent-state.ts";

describe("the human-gated run state machine", () => {
  test("contains every locked path", () => {
    const paths = allTransitions().map(({ from, to }) => `${from}->${to}`);
    expect(paths).toContain("queued->researching");
    expect(paths).toContain("researching->verifying");
    expect(paths).toContain("verifying->awaiting-decision");
    expect(paths).toContain("awaiting-decision->approved");
    expect(paths).toContain("approved->committing");
    expect(paths).toContain("committing->verifying-effect");
    expect(paths).toContain("verifying-effect->completed");
    expect(paths).toContain("awaiting-decision->superseded");
    expect(paths).toContain("awaiting-decision->closed-rejected");
  });

  test("maps Yes, No, and Feedback without ambiguity", () => {
    expect(rulingState("yes")).toBe("approved");
    expect(rulingState("no")).toBe("closed-rejected");
    expect(rulingState("feedback")).toBe("superseded");
  });

  test("rejects skipped approval and retry after uncertainty", () => {
    expect(canTransition("awaiting-decision", "committing")).toBe(false);
    expect(canTransition("uncertain", "committing")).toBe(false);
    expect(() => assertTransition("queued", "completed")).toThrow("Invalid");
  });

  test("only intentional closure, verified completion, and uncertainty are terminal", () => {
    expect(RUN_STATES.filter(isTerminalState)).toEqual(["closed-rejected", "completed", "uncertain"]);
  });
});
