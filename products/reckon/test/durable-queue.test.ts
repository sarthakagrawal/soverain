import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DurableDispatchJournal, RunQueue } from "../src/queue.ts";
import { newAssignment, saveAssignment } from "../src/assign.ts";
import { scalarCompletion, type Task } from "../src/model.ts";
import type { Brief, Runner } from "../src/runner.ts";
import { openStore, saveTask } from "../src/store.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe("durable legacy dispatch queue", () => {
  test("recovers queued and interrupted dispatches in FIFO order", () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-durable-queue-"));
    roots.push(root);
    const first = new DurableDispatchJournal(root);
    const one = first.enqueue({ runner: "llm-cli", facet: "kind", id: "buy", taskId: "one" });
    const two = first.enqueue({ runner: "message", facet: "context", id: "friend", taskId: "two" });
    first.mark(one.queueId, "running");
    const recovered = new DurableDispatchJournal(root).recover();
    expect(recovered.map((item) => item.queueId)).toEqual([one.queueId, two.queueId]);
    expect(first.status(one.queueId)).toBe("queued");
  });

  test("records the exact resolved brief context digest on an outcome", async () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-durable-queue-"));
    roots.push(root);
    const store = openStore(root);
    const task: Task = {
      id: "one", title: "^buy one", kind: "task", created: "2026-09-02", due: null, defer: null, after: null,
      project: null, completion: scalarCompletion("0"), rungs: null, priority: null, tags: [], body: "", question: null,
      options: [], recommendation: null, defaultIfUnanswered: null, answer: null,
    };
    saveTask(store, task, "open one");
    saveAssignment(store, newAssignment("buy", "kind", "choose one", "2026-09-02"));
    const seen: Brief[] = [];
    const runner: Runner = {
      name: "llm-cli", what: "test runner with a sufficiently long description", available: () => Promise.resolve({ ready: true, why: null }),
      run: (brief) => { seen.push(brief); return Promise.resolve([]); },
    };
    const outcomes: (string | null)[] = [];
    const queue = new RunQueue(store, { onDone: (outcome) => outcomes.push(outcome.revision) }, () => runner);
    queue.enqueue({ runner: "llm-cli", facet: "kind", id: "buy", taskId: "one" });
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 80));
    expect(outcomes[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(seen[0]?.revision).toBe(outcomes[0]);
  });
});
