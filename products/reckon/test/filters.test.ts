import { describe, expect, test } from "bun:test";

import {
  NOTHING_CHOSEN,
  anyChosen,
  filterOf,
  firstOption,
  menuItems,
  step,
  summary,
  toggle,
  type Chosen,
} from "../src/filters.ts";
import { NO_FILTER, matches, order, select } from "../src/query.ts";
import { READY, scalarCompletion, waitStates, waitingOn, type Task } from "../src/model.ts";
import { taskLine } from "../src/format.ts";

const TODAY = "2026-08-29";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "a-task",
    title: "a task",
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

const option = (items: readonly { kind: string }[], key: string): never | any => {
  const found = items.find((i) => i.kind === "option" && (i as { key: string }).key === key);
  if (found === undefined) throw new Error(`no option ${key}`);
  return found;
};

describe("the filter menu", () => {
  const corpus = [
    task({ id: "one", tags: ["home"], project: "deck", due: "2026-08-28", priority: "0.95" }),
    task({ id: "two", tags: ["home", "errands"], due: "2026-09-02" }),
    task({ id: "three", project: "deck" }),
  ];

  test("it offers the contexts and projects the corpus actually has", () => {
    const items = menuItems(corpus, NOTHING_CHOSEN, TODAY);
    expect(option(items, "home").count).toBe(2);
    expect(option(items, "errands").count).toBe(1);
    expect(option(items, "deck").label).toBe("#deck");
    expect(option(items, "deck").count).toBe(2);
    expect(items.some((i) => i.kind === "option" && (i as { key: string }).key === "nonexistent")).toBe(false);
  });

  /**
   * {<A count says how many that option alone would keep, so it does not fall
   * to zero the moment another option is picked. ^regression ^count-the-option-alone>}
   */
  test("counts do not move when an unrelated filter is on", () => {
    const narrowed: Chosen = { ...NOTHING_CHOSEN, due: "overdue" };
    expect(option(menuItems(corpus, narrowed, TODAY), "home").count).toBe(2);
  });

  test("overdue, today and the week are windows over the same due date", () => {
    const items = menuItems(corpus, NOTHING_CHOSEN, TODAY);
    expect(option(items, "overdue").count).toBe(1);
    expect(option(items, "week").count).toBe(2);
    expect(option(items, "undated").count).toBe(1);
  });

  test("toggling a radio twice turns it off", () => {
    const items = menuItems(corpus, NOTHING_CHOSEN, TODAY);
    const on = toggle(NOTHING_CHOSEN, option(items, "week"));
    expect(on.due).toBe("week");
    expect(toggle(on, option(items, "week")).due).toBeNull();
  });

  test("contexts accumulate; a project replaces", () => {
    const items = menuItems(corpus, NOTHING_CHOSEN, TODAY);
    let chosen = toggle(NOTHING_CHOSEN, option(items, "home"));
    chosen = toggle(chosen, option(items, "errands"));
    expect([...chosen.tags].sort()).toEqual(["errands", "home"]);
    expect(toggle(chosen, option(items, "deck")).project).toBe("deck");
  });

  /** {<A list is always in some order. ^regression ^a-list-is-always-ordered>} */
  test("the sort radio cannot be turned off", () => {
    const items = menuItems(corpus, NOTHING_CHOSEN, TODAY);
    const chosen = toggle(NOTHING_CHOSEN, option(items, "priority"));
    expect(chosen.sort).toBe("priority");
    expect(toggle(chosen, option(items, "priority")).sort).toBe("priority");
  });

  test("clear puts every pick back", () => {
    const items = menuItems(corpus, NOTHING_CHOSEN, TODAY);
    let chosen = toggle(NOTHING_CHOSEN, option(items, "home"));
    chosen = toggle(chosen, option(items, "week"));
    expect(anyChosen(chosen)).toBe(true);
    const withClear = menuItems(corpus, chosen, TODAY);
    expect(anyChosen(toggle(chosen, option(withClear, "clear")))).toBe(false);
  });

  test("the picks narrow the list they describe", () => {
    const chosen: Chosen = { ...NOTHING_CHOSEN, project: "deck" };
    const kept = select(corpus, filterOf(NO_FILTER, chosen, TODAY));
    expect(kept.map((t) => t.id)).toEqual(["one", "three"]);
  });

  test("active picks are named so a short list is never mistaken for a whole one", () => {
    const chosen: Chosen = { ...NOTHING_CHOSEN, project: "deck", tags: ["home"], due: "overdue" };
    expect(summary(chosen)).toContain("#deck");
    expect(summary(chosen)).toContain("^home");
    expect(summary(chosen)).toContain("overdue");
    expect(summary(NOTHING_CHOSEN)).toEqual([]);
  });

  test("stepping skips the group headings and stops at both ends", () => {
    const items = menuItems(corpus, NOTHING_CHOSEN, TODAY);
    const first = firstOption(items);
    expect(items[first]?.kind).toBe("option");
    expect(step(items, first, -1)).toBe(first);
    expect(items[step(items, first, 1)]?.kind).toBe("option");
  });
});

describe("the orders a list can be put in", () => {
  const a = task({ id: "a", due: "2026-09-01", priority: "0.2" });
  const b = task({ id: "b", due: "2026-09-01", priority: "0.95" });
  const c = task({ id: "c", due: "2026-08-30", priority: "0.5" });
  const done = task({ id: "d", due: "2026-08-01", priority: "0.95", completion: scalarCompletion("1") });

  test("due date buckets, priority inside the bucket", () => {
    expect([a, b, c].sort(order("due-then-priority")).map((t) => t.id)).toEqual(["c", "b", "a"]);
  });

  test("due date alone leaves the bucket in id order", () => {
    expect([a, b, c].sort(order("due")).map((t) => t.id)).toEqual(["c", "a", "b"]);
  });

  test("priority alone ignores the dates", () => {
    expect([a, b, c].sort(order("priority")).map((t) => t.id)).toEqual(["b", "c", "a"]);
  });

  /** {<Done sinks whatever the order. ^regression ^done-sinks-in-every-order>} */
  test("a finished task sinks in every order", () => {
    for (const sort of ["due", "priority", "due-then-priority"] as const) {
      expect([done, a, b, c].sort(order(sort)).at(-1)?.id).toBe("d");
    }
  });

  /** {<An unmarked task is not a low-priority task. ^regression ^unset-priority-is-the-middle>} */
  test("an unset priority sorts in the middle, not the bottom", () => {
    const unset = task({ id: "u" });
    expect([unset, a, b].sort(order("priority")).map((t) => t.id)).toEqual(["b", "u", "a"]);
  });
});

describe("what a task is waiting for", () => {
  test("a defer date holds it back until that day, then lets go", () => {
    const later = task({ defer: "2026-09-05" });
    expect(waitingOn(later, TODAY, null)).toEqual({ kind: "deferred", until: "2026-09-05" });
    expect(waitingOn(later, "2026-09-05", null)).toEqual(READY);
    expect(waitingOn(later, "2026-09-06", null)).toEqual(READY);
  });

  test("a chained task waits for the one in front of it", () => {
    const first = task({ id: "first" });
    const second = task({ id: "second", after: "first" });
    const chain = waitStates([first, second], TODAY);
    expect(chain.get("second")?.kind).toBe("after");
    const finished = { ...first, completion: scalarCompletion("1") };
    expect(waitStates([finished, second], TODAY).get("second")).toEqual(READY);
  });

  /** {<A chain whose head was dropped must not strand its tail. ^regression ^readiness-is-derived>} */
  test("a task waiting on a record that no longer exists is ready", () => {
    const orphan = task({ id: "orphan", after: "gone" });
    expect(waitStates([orphan], TODAY).get("orphan")).toEqual(READY);
  });

  test("the predecessor outranks the defer date", () => {
    const both = task({ id: "b", after: "a", defer: "2026-01-01" });
    const before = task({ id: "a" });
    expect(waitStates([before, both], TODAY).get("b")?.kind).toBe("after");
  });

  /** {<The box holds the state — one cell, four readings. ^regression ^the-box-holds-the-state>} */
  test("the state box says which of the four a task is in", () => {
    expect(taskLine(task())).toStartWith("[ ]");
    expect(taskLine(task({ completion: scalarCompletion("1") }))).toStartWith("[x]");
    expect(taskLine(task(), { wait: { kind: "deferred", until: "2026-09-05" } })).toStartWith("[~]");
    expect(taskLine(task(), { wait: { kind: "after", id: "first", title: "first" } })).toStartWith("[>]");
  });

  test("a waiting line says what it is waiting for", () => {
    expect(taskLine(task(), { wait: { kind: "deferred", until: "2026-09-05" } })).toContain("until 2026-09-05");
    expect(taskLine(task(), { wait: { kind: "after", id: "first", title: "f" } })).toContain("after first");
  });
});

describe("the project rag", () => {
  test("it filters to exactly one project", () => {
    const deck = task({ id: "d", project: "deck" });
    const other = task({ id: "o", project: "kitchen" });
    expect(matches(deck, { ...NO_FILTER, project: "deck" })).toBe(true);
    expect(matches(other, { ...NO_FILTER, project: "deck" })).toBe(false);
    expect(matches(task(), { ...NO_FILTER, project: "deck" })).toBe(false);
  });

  test("it is drawn with its hash", () => {
    expect(taskLine(task({ project: "juneau-apartment" }))).toContain("#juneau-apartment");
  });
});
