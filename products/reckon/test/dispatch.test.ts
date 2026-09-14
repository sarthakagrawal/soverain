import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { newAssignment, saveAssignment } from "../src/assign.ts";
import { agentsForBrief } from "../src/llm-cli.ts";
import { scalarCompletion, type Task } from "../src/model.ts";
import { RunQueue } from "../src/queue.ts";
import { dispatchFor } from "../src/repl.ts";
import type { Brief, Runner } from "../src/runner.ts";
import { openStore, saveTask } from "../src/store.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function task(): Task {
  return {
    id: "lamp", title: "^buy lamp", kind: "task", created: "2026-09-02", due: null, defer: null, after: null,
    project: "home", completion: scalarCompletion("0"), rungs: null, priority: null, tags: ["gift"], body: "",
    question: null, options: [], recommendation: null, defaultIfUnanswered: null, answer: null,
  };
}

describe("assignment dispatch dimensions", () => {
  test("dispatches kind, context, and project through each assignment's runner", async () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-dispatch-"));
    roots.push(root);
    const store = openStore(root);
    saveTask(store, task(), "open lamp");
    saveAssignment(store, { ...newAssignment("buy", "kind", "buy it", "2026-09-02"), runner: "kind-runner" });
    saveAssignment(store, { ...newAssignment("gift", "context", "gift rules", "2026-09-02"), runner: "context-runner" });
    saveAssignment(store, { ...newAssignment("home", "project", "home rules", "2026-09-02"), runner: "project-runner" });
    const started: string[] = [];
    const fake = (name: string): Runner => ({
      name, what: "test assignment runner with a complete descriptive sentence", available: () => Promise.resolve({ ready: true, why: null }), run: () => Promise.resolve([]),
    });
    const queue = new RunQueue(store, { onStart: (dispatch) => started.push(`${dispatch.facet}:${dispatch.runner}`) }, fake);
    expect(dispatchFor(store, task(), queue)[0]).toContain("^buy @gift #home");
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 80));
    expect(started).toEqual(["kind:kind-runner", "context:context-runner", "project:project-runner"]);
  });

  test("llm-cli selects the agents named by the resolved assignment", () => {
    const assignment = { ...newAssignment("buy", "kind", "buy it", "2026-09-02"), agents: ["codex"] };
    const brief: Brief = { assignment, task: task(), vocabulary: null, revision: null, resolvedAt: "2026-09-02T14:00:00.000Z" };
    expect(agentsForBrief(brief).map((agent) => agent.name)).toEqual(["codex"]);
    expect(() => agentsForBrief({ ...brief, assignment: { ...assignment, agents: ["unknown"] } })).toThrow("unknown");
  });
});
