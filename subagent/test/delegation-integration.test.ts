import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "../db";
import { loadPromptContext, renderPrompt } from "../render-prompt";
import { getDelegatedTaskEnvelopes, getTask, insertTask } from "../repository";
import type { TaskId, TaskRequest } from "../schema";
import type { DelegationManifest, ExecutionEnvelope } from "../delegation";

const envelope: ExecutionEnvelope = {
  schema: "subagent/execution-envelope@1",
  scope: { read: ["src", "test"], write: ["src"] },
  responsibilities: ["implementation"],
  compute: {
    ability_level: 2,
    reasoning_level: 2,
    max_context_tokens: 20_000,
    max_parallelism: 1,
  },
  spend: { max_tokens: 10_000, max_cost_microusd: 100_000, max_runtime_ms: 60_000 },
  delegation: { remaining_depth: 1, max_children: 1 },
};

function request(executionEnvelope: ExecutionEnvelope = envelope): TaskRequest {
  return {
    file: "src/result.ts",
    subagent_instructions: "Implement only the assigned responsibility.",
    subagent_definition: "A bounded test agent.",
    subagent_context: [],
    execution_envelope: executionEnvelope,
    subtasks: [{
      name: "implementation",
      instructions: "Implement it.",
      test_suite: "test/result.test.ts",
      number_of_tests: 1,
      evaluation_criteria: "The test passes.",
    }],
  };
}

describe("delegation storage and prompt integration", () => {
  test("stores parentage, manifests, and child reservations without changing legacy calls", () => {
    const db = createDb(":memory:");
    const parent = insertTask(db, request());
    expect(parent.isOk()).toBe(true);
    if (parent.isErr()) return;

    const childId = crypto.randomUUID() as TaskId;
    const manifest = {
      schema: "subagent/delegation-manifest@1",
      parent_task_id: parent.value,
      child_task_id: childId,
      parent_envelope_digest: "a".repeat(64),
      child_envelope_digest: "b".repeat(64),
      settings: { mode: "narrowing-only", max_depth: 1, max_children_per_task: 1 },
      reserved_spend: { tokens: 10_000, cost_microusd: 100_000, runtime_ms: 60_000 },
      manifest_digest: "c".repeat(64),
    } satisfies DelegationManifest;
    const child = insertTask(db, request(), {
      id: childId,
      parentTaskId: parent.value,
      delegationManifest: manifest,
    });
    expect(child.isOk()).toBe(true);
    expect(getDelegatedTaskEnvelopes(db, parent.value)).toEqual([envelope]);
    const row = getTask(db, childId);
    expect(row.isOk()).toBe(true);
    if (row.isOk()) {
      expect(row.value.parent_task_id).toBe(parent.value);
      expect(JSON.parse(row.value.delegation_manifest!)).toEqual(manifest);
    }
  });

  test("prompt advertises the command only for an enabled, enveloped task", () => {
    const directory = mkdtempSync(join(tmpdir(), "subagent-delegation-"));
    writeFileSync(join(directory, ".subagent-config.json"), JSON.stringify({
      db_path: ":memory:",
      repo_root: directory,
      delegation: { mode: "narrowing-only", max_depth: 2, max_children_per_task: 1 },
    }));
    const db = createDb(":memory:");
    const task = insertTask(db, request());
    expect(task.isOk()).toBe(true);
    if (task.isErr()) return;
    const context = loadPromptContext(db, task.value, directory);
    expect(context).not.toBeNull();
    if (!context) return;
    const prompt = renderPrompt(context);
    expect(prompt).toContain("delegate-task.ts --input");
    expect(prompt).toContain('"remaining_depth": 1');
  });
});
