/**
 * The assignment document: its bytes, its three facets, and the law that a
 * brief is read at dispatch.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ASSIGNMENT_SCHEMA,
  FACETS,
  assignmentRelativePath,
  hasAssignment,
  listAssignments,
  newAssignment,
  parseAssignment,
  readAssignment,
  resolveBrief,
  saveAssignment,
  serializeAssignment,
  unassigned,
  type Facet,
} from "../src/assign.ts";
import { ReckonError, serializeTask, scalarCompletion, type Task } from "../src/model.ts";
import { openStore } from "../src/store.ts";

const TODAY = "2026-08-29";

let root = "";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "reckon-assign-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "buy-a-kettlebell",
    title: "^buy a kettlebell",
    kind: "task",
    created: TODAY,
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
    ...overrides,
  };
}

describe("the prompt is a renown document", () => {
  test("an assignment survives serialize -> parse unchanged", () => {
    const assignment = newAssignment("buy", "kind", "which kettlebell, what it costs", TODAY);
    const parsed = parseAssignment("assignments/kind/buy.rn", serializeAssignment(assignment));
    expect(parsed).toEqual(assignment);
  });

  /**
   * {<The brief is a SEQUENCE with `^brief` on it, not a JSON field holding a
   * string, and the kind is on the document twice so a query can find it by
   * name or by facet. This is request 4 applied to reckon's own configuration.
   * ^regression ^prompts-are-renown>}
   */
  test("the document carries the record, the brief and the standing instruction", () => {
    const text = serializeAssignment(newAssignment("buy", "kind", "which one", TODAY));
    expect(text).toContain(`schema: ${ASSIGNMENT_SCHEMA}`);
    expect(text).toContain("^assignment ^kind(buy)");
    expect(text).toContain("^brief ^kind(buy)");
    expect(text).toContain("^instruction ^rag-your-output");
  });

  /**
   * {<`runner:`, never `model:`. A caret means ASSIGNED, and the field name is
   * where that claim either holds or quietly stops holding.
   * ^regression ^the-assignee-is-pluggable>}
   */
  test("the transport is `runner` and the assignees are `agents`", () => {
    const text = serializeAssignment(newAssignment("buy", "kind", "which one", TODAY));
    expect(text).toContain("runner: llm-cli");
    expect(text).toContain("agents: gemini, codex");
    expect(text).not.toContain("model:");
  });

  test("prose that would break the document is escaped and restored", () => {
    const hostile = "Answer with {< and >} and ^caret intact.";
    const parsed = parseAssignment(
      "assignments/kind/buy.rn",
      serializeAssignment(newAssignment("buy", "kind", hostile, TODAY)),
    );
    expect(parsed.brief).toBe(hostile);
  });

  test("a document with no runner is refused rather than defaulted", () => {
    const text = serializeAssignment(newAssignment("buy", "kind", "which one", TODAY))
      .replace("runner: llm-cli\n", "");
    expect(() => parseAssignment("assignments/kind/buy.rn", text)).toThrow(ReckonError);
  });

  test("a document with no assignment record is refused", () => {
    expect(() => parseAssignment("assignments/kind/buy.rn", "{<just prose\n^brief>}\n")).toThrow(
      /holds no `\^assignment` record sequence/,
    );
  });

  test("an unknown facet is named, with the three that exist", () => {
    const text = serializeAssignment(newAssignment("buy", "kind", "which one", TODAY))
      .replace("facet: kind", "facet: person");
    expect(() => parseAssignment("assignments/kind/buy.rn", text)).toThrow(/is not a facet/);
  });
});

describe("contexts and projects are built, not surfaced", () => {
  /**
   * {<All three facets go through ONE loader and one document shape. The only
   * thing keeping contexts and projects dark is the string `"kind"` at the
   * REPL's single call to `unassigned` — nothing here is kind-shaped.
   * ^regression ^built-dark>}
   */
  test.each(FACETS)("a %s assignment writes, reads back and lists", (facet: Facet) => {
    const store = openStore(root);
    const assignment = newAssignment("dc", facet, `what to work out for a ${facet}`, TODAY);
    saveAssignment(store, assignment);

    expect(hasAssignment(store, facet, "dc")).toBe(true);
    expect(readAssignment(store, facet, "dc")).toEqual(assignment);
    expect(listAssignments(store, facet)).toEqual(["dc"]);
    expect(readFileSync(join(root, assignmentRelativePath(facet, "dc")), "utf8")).toContain(
      `facet: ${facet}`,
    );
  });

  test("the same name under two facets is two documents", () => {
    const store = openStore(root);
    saveAssignment(store, newAssignment("buy", "kind", "the kind brief", TODAY));
    saveAssignment(store, newAssignment("buy", "project", "the project brief", TODAY));
    expect(readAssignment(store, "kind", "buy")?.brief).toBe("the kind brief");
    expect(readAssignment(store, "project", "buy")?.brief).toBe("the project brief");
  });

  test("a name with no document reads as null, never as an empty brief", () => {
    expect(readAssignment(openStore(root), "kind", "buy")).toBeNull();
    expect(hasAssignment(openStore(root), "kind", "buy")).toBe(false);
  });

  test("`unassigned` names exactly the ones with no brief behind them", () => {
    const store = openStore(root);
    saveAssignment(store, newAssignment("buy", "kind", "which one", TODAY));
    expect(unassigned(store, "kind", ["buy", "research", "sell"])).toEqual(["research", "sell"]);
  });
});

describe("a brief is resolved at dispatch, never at enqueue", () => {
  /**
   * {<The law Q4 states: a queued run reads its brief when it runs, so run n
   * sees what runs 1..n-1 wrote. A `Dispatch` holds four names and no brief,
   * and this is the test that says holding the brief would have been wrong —
   * editing the document between enqueue and dispatch must change what the
   * runner is handed. ^regression ^resolve-at-dispatch>}
   */
  test("editing the document between enqueue and dispatch changes the brief", () => {
    const store = openStore(root);
    writeFileSync(join(store.tasksDir, "buy-a-kettlebell.rn"), serializeTask(task()), "utf8");
    saveAssignment(store, newAssignment("buy", "kind", "the first brief", TODAY));

    // Enqueue: four names, and deliberately no brief.
    const dispatch = { runner: "llm-cli", facet: "kind" as const, id: "buy", taskId: "buy-a-kettlebell" };

    saveAssignment(store, newAssignment("buy", "kind", "the second brief", TODAY));
    expect(resolveBrief(store, dispatch, TODAY).assignment.brief).toBe("the second brief");
  });

  test("the resolved brief carries the task and the revision it saw", () => {
    const store = openStore(root);
    writeFileSync(join(store.tasksDir, "buy-a-kettlebell.rn"), serializeTask(task()), "utf8");
    saveAssignment(store, newAssignment("buy", "kind", "which one", TODAY));
    const brief = resolveBrief(
      store,
      { runner: "llm-cli", facet: "kind", id: "buy", taskId: "buy-a-kettlebell" },
      TODAY,
      "abc123",
    );
    expect(brief.task.title).toBe("^buy a kettlebell");
    expect(brief.revision).toBe("abc123");
    expect(brief.resolvedAt).toBe(TODAY);
  });

  test("a dispatch with no document behind it names the file it wanted", () => {
    const store = openStore(root);
    expect(() =>
      resolveBrief(store, { runner: "llm-cli", facet: "kind", id: "buy", taskId: "x" }, TODAY),
    ).toThrow(/assignments\/kind\/buy\.rn/);
  });
});
