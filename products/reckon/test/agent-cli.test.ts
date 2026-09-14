import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { agentContextAfterFeedback, agentProcessSelection, processContinuationNodeId, type StoredAgentContext } from "../src/cli.ts";
import { scalarCompletion, type Task } from "../src/model.ts";

const CLI = join(import.meta.dir, "..", "src", "cli.ts");
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function run(...args: readonly string[]) {
  const state = mkdtempSync(join(tmpdir(), "reckon-agent-cli-"));
  roots.push(state);
  const result = Bun.spawnSync(["bun", CLI, "--state-dir", state, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, RECKON_PRIVATE_KEY_BASE64: Buffer.alloc(32, 8).toString("base64") },
  });
  return { code: result.exitCode, out: new TextDecoder().decode(result.stdout), err: new TextDecoder().decode(result.stderr) };
}

describe("bin-only agent review commands", () => {
  test("help names daemon, inbox, respond, grants, and the agent entry point", () => {
    const result = run("--help");
    expect(result.code).toBe(0);
    expect(result.out).toContain("reckon daemon");
    expect(result.out).toContain("reckon inbox");
    expect(result.out).toContain("reckon respond");
    expect(result.out).toContain("reckon resume");
    expect(result.out).toContain("reckon grant");
    expect(result.out).toContain("reckon agent");
  });

  test("an empty encrypted inbox is inspectable in the terminal", () => {
    const result = run("inbox");
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    expect(result.out).toBe("(no decisions are waiting)\n");
  });

  test("production process selection includes every title kind and the action risk class", () => {
    const task: Task = {
      id: "contact-team", title: "^message the team and ^calendar the review", kind: "task", created: "2026-09-02",
      due: null, defer: null, after: null, completion: scalarCompletion("0"), rungs: null, priority: null,
      project: "work", tags: ["remote", "remote"], body: "", question: null, options: [], recommendation: null,
      defaultIfUnanswered: null, answer: null,
    };
    expect(agentProcessSelection(task, "ordinary")).toEqual({
      taskId: task.id, projectId: "work", contextIds: ["remote"], kindIds: ["calendar", "message", "ordinary"],
    });
  });

  test("conflict feedback preserves prior task feedback and continuation identity is digest-bound", () => {
    const context: StoredAgentContext = {
      schema: "soverain/reckon-agent-context@1",
      riskClass: "ordinary",
      processSelection: { taskId: "task-1", projectId: null, contextIds: [], kindIds: ["purchase"] },
      pendingFeedback: { text: "Change the selected item.", observedAt: "2026-09-02T14:01:00.000Z" },
      processOverrides: [],
    };
    const conflict = agentContextAfterFeedback(context, {
      text: "Use the lowest-cost shipping rule.", observedAt: "2026-09-02T14:02:00.000Z", instructionId: "shipping",
    });
    expect(conflict.pendingFeedback).toEqual(context.pendingFeedback);
    expect(conflict.processOverrides).toEqual([{
      text: "Use the lowest-cost shipping rule.", observedAt: "2026-09-02T14:02:00.000Z", instructionId: "shipping",
    }]);
    const later = agentContextAfterFeedback(conflict, { text: "Use the blue option.", observedAt: "2026-09-02T14:03:00.000Z" });
    expect(later.pendingFeedback?.text).toBe("Use the blue option.");
    expect(later.processOverrides).toEqual(conflict.processOverrides);
    expect(processContinuationNodeId("node-1", "a".repeat(64))).toBe(processContinuationNodeId("node-1", "a".repeat(64)));
    expect(processContinuationNodeId("node-1", "a".repeat(64))).not.toBe(processContinuationNodeId("node-1", "b".repeat(64)));
  });
});
