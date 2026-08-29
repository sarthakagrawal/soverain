/**
 * The design claim under test: completion-as-a-rag and completion-as-a-version
 * are not alternatives. Every save is a Writ version; reading the rag AT each
 * version turns the version chain into a completion line, and reading every
 * record at one version turns a revision into a whole-list snapshot.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

import { completionAcross, completionHistory } from "../src/history.ts";
import { scalarCompletion, type Task } from "../src/model.ts";
import { openStore, readTask, saveTask, type Store } from "../src/store.ts";

const roots: string[] = [];

function newRepo(): Store {
  const root = mkdtempSync(join(tmpdir(), "reckon-"));
  roots.push(root);
  execFileSync("git", ["init", "--quiet", "--initial-branch=main"], { cwd: root });
  execFileSync("git", ["config", "user.email", "reckon@example.invalid"], { cwd: root });
  execFileSync("git", ["config", "user.name", "reckon test"], { cwd: root });
  return openStore(root);
}

function head(store: Store): string {
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: store.root, encoding: "utf8" }).trim();
}

function task(id: string, title: string): Task {
  return {
    id,
    title,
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

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("every save is a Writ version", () => {
  test("saveTask commits and reports the version", () => {
    const store = newRepo();
    const outcome = saveTask(store, task("ship-it", "Ship it"), "reckon: open ship-it");
    expect(outcome.committed).toBe(true);
    expect(outcome.note).toBeNull();
    expect(outcome.version).toBe(head(store));
  });

  test("a directory that is not a Writ library still saves, and says so", () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-bare-"));
    roots.push(root);
    const store = openStore(root);
    const outcome = saveTask(store, task("loose", "Loose"), "reckon: open loose");
    expect(outcome.committed).toBe(false);
    expect(outcome.version).toBeNull();
    expect(outcome.note).toContain("not a Writ library");
    // The record is still on disk and still readable — reckon degrades, it does
    // not refuse.
    expect(readTask(store, "loose").title).toBe("Loose");
  });
});

describe("the version chain read through the completion rag is a line", () => {
  test("completionHistory returns each version's completion, oldest first", () => {
    const store = newRepo();
    const t = task("write-adr", "Write the ADR");
    saveTask(store, t, "reckon: open write-adr");
    saveTask(store, { ...t, completion: scalarCompletion("0.25") }, "reckon: write-adr 0 -> 0.25");
    saveTask(store, { ...t, completion: scalarCompletion("0.5") }, "reckon: write-adr 0.25 -> 0.5");
    saveTask(store, { ...t, completion: scalarCompletion("1") }, "reckon: write-adr 0.5 -> 1");

    const outcome = completionHistory(store, "write-adr");
    expect(outcome.note).toBeNull();
    expect(outcome.points.map((p) => p.value)).toEqual([0, 0.25, 0.5, 1]);
    // Each point carries the version it was read from, so a completion level is
    // an address into history, not just a number.
    expect(new Set(outcome.points.map((p) => p.version)).size).toBe(4);
    expect(outcome.points.at(-1)?.subject).toContain("0.5 -> 1");
  });

  test("an interval completion survives the history read intact", () => {
    const store = newRepo();
    const t = task("estimate", "Estimate the work");
    saveTask(store, t, "open");
    saveTask(
      store,
      { ...t, completion: { kind: "interval", lower: "0.3", upper: "0.7", lowerClosed: true, upperClosed: true } },
      "widen",
    );
    const points = completionHistory(store, "estimate").points;
    expect(points.at(-1)?.completion).toEqual({
      kind: "interval",
      lower: "0.3",
      upper: "0.7",
      lowerClosed: true,
      upperClosed: true,
    });
    expect(points.at(-1)?.value).toBeCloseTo(0.5);
  });

  test("one task's line ignores versions that changed only other tasks", () => {
    const store = newRepo();
    const a = task("alpha", "Alpha");
    const b = task("beta", "Beta");
    saveTask(store, a, "open alpha");
    saveTask(store, b, "open beta");
    saveTask(store, { ...b, completion: scalarCompletion("1") }, "finish beta");

    expect(completionHistory(store, "alpha").points.map((p) => p.value)).toEqual([0]);
    expect(completionHistory(store, "beta").points.map((p) => p.value)).toEqual([0, 1]);
  });
});

describe("a revision read across every record is a snapshot of the list", () => {
  test("as-of returns the completions that stood at that version, not the current ones", () => {
    const store = newRepo();
    const a = task("alpha", "Alpha");
    const b = task("beta", "Beta");
    saveTask(store, a, "open alpha");
    saveTask(store, b, "open beta");
    const midpoint = head(store);

    saveTask(store, { ...a, completion: scalarCompletion("1") }, "finish alpha");
    saveTask(store, { ...b, completion: scalarCompletion("0.5") }, "half beta");

    const then = completionAcross(store, midpoint);
    expect(then.note).toBeNull();
    expect(then.tasks.map((t) => [t.id, t.value])).toEqual([
      ["alpha", 0],
      ["beta", 0],
    ]);

    const now = completionAcross(store, head(store));
    expect(now.tasks.map((t) => [t.id, t.value])).toEqual([
      ["alpha", 1],
      ["beta", 0.5],
    ]);
  });

  test("a task that did not exist yet is absent from an earlier snapshot", () => {
    const store = newRepo();
    saveTask(store, task("first", "First"), "open first");
    const before = head(store);
    saveTask(store, task("second", "Second"), "open second");

    expect(completionAcross(store, before).tasks.map((t) => t.id)).toEqual(["first"]);
    expect(completionAcross(store, head(store)).tasks.map((t) => t.id)).toEqual(["first", "second"]);
  });
});
