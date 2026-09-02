import { describe, expect, test } from "bun:test";
import { type } from "arktype";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { createDb } from "../db";
import { resolveAuthoritativeDelegationSettings, resolveDelegationSettings, writeConfig } from "../config";
import { authorizeDelegation, type ExecutionEnvelope } from "../delegation";
import { TaskRequest, type TaskId } from "../schema";
import { getDelegatedTaskEnvelopes, getTask, insertTask } from "../repository";
import { loadPromptContext, renderPrompt } from "../render-prompt";

const envelope: ExecutionEnvelope = {
  schema: "subagent/execution-envelope@1",
  scope: { read: ["src", "test"], write: ["src"] },
  responsibilities: ["implementation"],
  compute: { ability_level: 2, reasoning_level: 2, max_context_tokens: 20_000, max_parallelism: 1 },
  spend: { max_tokens: 10_000, max_cost_microusd: 1_000_000, max_runtime_ms: 60_000 },
  delegation: { remaining_depth: 1, max_children: 1 },
};

function request(childEnvelope: ExecutionEnvelope = envelope): TaskRequest {
  const validated = TaskRequest({
    file: "src/widget.ts",
    subagent_instructions: "Implement the widget.",
    subagent_definition: "A bounded widget implementation.",
    subagent_context: ["Stay within the envelope."],
    execution_envelope: childEnvelope,
    subtasks: [{
      name: "implementation",
      instructions: "Implement it.",
      test_suite: "test/widget.test.ts",
      number_of_tests: 1,
      evaluation_criteria: "The test passes.",
    }],
  });
  if (validated instanceof type.errors) throw new Error(validated.summary);
  return validated;
}

describe("delegation integration", () => {
  test("migrates an existing task database without a separate command", () => {
    const root = mkdtempSync(join(tmpdir(), "delegation-migration-"));
    const path = join(root, "tasks.sqlite");
    const legacy = new Database(path, { create: true });
    legacy.run(`CREATE TABLE tasks (
      id TEXT PRIMARY KEY, file TEXT NOT NULL, subagent_instructions TEXT NOT NULL,
      subagent_definition TEXT NOT NULL, subagent_context TEXT NOT NULL,
      current_subtask_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'in_progress', probes_dir TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    )`);
    legacy.close();
    const migrated = createDb(path);
    const columns = (migrated.query("PRAGMA table_info(tasks)").all() as Array<{ name: string }>).map((column) => column.name);
    expect(columns).toContain("execution_envelope");
    expect(columns).toContain("parent_task_id");
    expect(columns).toContain("delegation_manifest");
    migrated.close();
  });

  test("root setting is authoritative and copied into worktrees", async () => {
    const root = mkdtempSync(join(tmpdir(), "delegation-root-"));
    const worktree = mkdtempSync(join(tmpdir(), "delegation-worktree-"));
    writeFileSync(join(root, ".subagent-config.json"), JSON.stringify({
      db_path: join(root, "subagent_tasks.sqlite"),
      repo_root: root,
      delegation: { mode: "narrowing-only", max_depth: 3, max_children_per_task: 2 },
    }));
    await writeConfig(worktree, root);
    expect(resolveDelegationSettings(worktree).max_depth).toBe(3);
    const local = JSON.parse(readFileSync(join(worktree, ".subagent-config.json"), "utf8"));
    local.delegation = { mode: "narrowing-only", max_depth: 99, max_children_per_task: 99 };
    writeFileSync(join(worktree, ".subagent-config.json"), JSON.stringify(local));
    expect(resolveAuthoritativeDelegationSettings(worktree)).toEqual({
      mode: "narrowing-only",
      max_depth: 3,
      max_children_per_task: 2,
    });
  });

  test("stores a child reservation and manifest inside serialized admission", () => {
    const db = createDb(":memory:");
    const parentId = insertTask(db, request());
    expect(parentId.isOk()).toBe(true);
    if (parentId.isErr()) return;
    const childEnvelope: ExecutionEnvelope = {
      ...envelope,
      spend: { max_tokens: 2_000, max_cost_microusd: 200_000, max_runtime_ms: 20_000 },
      delegation: { remaining_depth: 0, max_children: 0 },
    };
    const childId = "child" as TaskId;
    const authorization = authorizeDelegation({
      parent_task_id: parentId.value,
      child_task_id: childId,
      parent: envelope,
      child: childEnvelope,
      settings: { mode: "narrowing-only", max_depth: 1, max_children_per_task: 1 },
    });
    expect(authorization.ok).toBe(true);
    if (!authorization.ok) return;
    db.run("BEGIN IMMEDIATE");
    const inserted = insertTask(db, request(childEnvelope), {
      id: childId,
      parentTaskId: parentId.value,
      delegationManifest: authorization.manifest,
    });
    db.run("COMMIT");
    expect(inserted.isOk()).toBe(true);
    expect(getDelegatedTaskEnvelopes(db, parentId.value)).toEqual([childEnvelope]);
    const row = getTask(db, childId);
    expect(row.isOk()).toBe(true);
    if (row.isOk()) {
      expect(row.value.parent_task_id).toBe(parentId.value);
      expect(JSON.parse(row.value.delegation_manifest!).manifest_digest).toBe(authorization.manifest.manifest_digest);
    }
    db.run("UPDATE tasks SET execution_envelope = '{' WHERE id = ?", [childId]);
    expect(() => getDelegatedTaskEnvelopes(db, parentId.value)).toThrow("Invalid delegated envelope");
  });

  test("prompt exposes the command only to an enabled, enveloped task", () => {
    const root = mkdtempSync(join(tmpdir(), "delegation-prompt-"));
    writeFileSync(join(root, ".subagent-config.json"), JSON.stringify({
      db_path: join(root, "subagent_tasks.sqlite"),
      repo_root: root,
      delegation: { mode: "narrowing-only" },
    }));
    const db = createDb(":memory:");
    const task = insertTask(db, request());
    expect(task.isOk()).toBe(true);
    if (task.isErr()) return;
    const context = loadPromptContext(db, task.value, root);
    expect(context).not.toBeNull();
    const prompt = renderPrompt(context!);
    expect(prompt).toContain("delegate-task.ts --input .task-delegation.json");
    expect(prompt).toContain("subagent/execution-envelope@1");
    expect(prompt).toContain("Enforcement is advisory");
  });

  test("dispatch command pins the full reserve, verify, merge lifecycle", () => {
    const path = fileURLToPath(new URL("../developer-commands/delegate-task.ts", import.meta.url));
    const source = readFileSync(path, "utf8");
    expect(source).toContain("resolveAuthoritativeDelegationSettings");
    expect(source.indexOf('db.run("BEGIN IMMEDIATE")')).toBeLessThan(source.indexOf("insertTask(db, validated"));
    expect(source.indexOf("insertTask(db, validated")).toBeLessThan(source.indexOf("spawnJules("));
    expect(source.indexOf("verifyBranchAdvanced(")).toBeLessThan(source.indexOf("mergeWorktreeInto("));
    expect(source).toContain('enforcement: "advisory"');
  });
});
