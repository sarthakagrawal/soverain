import { describe, expect, test } from "bun:test";

import {
  FACETS,
  NOTHING_CHOSEN,
  anyChosen,
  filterOf,
  firstOption,
  imprint,
  menuItems,
  registerFacet,
  showsWaiting,
  sortOf,
  step,
  summary,
  toggle,
  type Chosen,
  type Facet,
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
    const narrowed: Chosen = new Map([["due", ["overdue"]]]);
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
    expect(on.get("due")).toEqual(["week"]);
    expect(toggle(on, option(items, "week")).get("due")).toBeUndefined();
  });

  test("contexts accumulate; a project replaces", () => {
    const items = menuItems(corpus, NOTHING_CHOSEN, TODAY);
    let chosen = toggle(NOTHING_CHOSEN, option(items, "home"));
    chosen = toggle(chosen, option(items, "errands"));
    expect([...(chosen.get("context") ?? [])].sort()).toEqual(["errands", "home"]);
    expect(toggle(chosen, option(items, "deck")).get("project")).toEqual(["deck"]);
  });

  /** {<A list is always in some order. ^regression ^a-list-is-always-ordered>} */
  test("the sort radio cannot be turned off", () => {
    const items = menuItems(corpus, NOTHING_CHOSEN, TODAY);
    const chosen = toggle(NOTHING_CHOSEN, option(items, "priority"));
    expect(sortOf(chosen)).toBe("priority");
    expect(sortOf(toggle(chosen, option(items, "priority")))).toBe("priority");
    // Nothing picked still reads as the default, and the menu ticks it.
    expect(sortOf(NOTHING_CHOSEN)).toBe("due-then-priority");
    expect(option(menuItems(corpus, NOTHING_CHOSEN, TODAY), "due-then-priority").active).toBe(true);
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
    const chosen: Chosen = new Map([["project", ["deck"]]]);
    const kept = select(corpus, filterOf(NO_FILTER, chosen, TODAY));
    expect(kept.map((t) => t.id)).toEqual(["one", "three"]);
  });

  test("active picks are named so a short list is never mistaken for a whole one", () => {
    const chosen: Chosen = new Map([
      ["project", ["deck"]],
      ["context", ["home"]],
      ["due", ["overdue"]],
    ]);
    expect(summary(chosen)).toContain("#deck");
    expect(summary(chosen)).toContain("(home)");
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

  /**
   * {<The project stands in the column the completion number vacated, and a
   * column needs no sigil to say what it is. ^regression ^the-project-takes-the-middle>}
   */
  test("it stands unprefixed in its own column", () => {
    const drawn = taskLine(task({ project: "juneau-apartment", title: "call the office" }));
    expect(drawn).toContain("juneau-apartment call the office");
    expect(drawn).not.toContain("#juneau-apartment");
  });

  /**
   * {<A column is only a column if it lines up, and only the caller can see
   * how wide it has to be. ^regression ^the-caller-owns-the-column-width>}
   */
  test("the caller pads it to the widest project on screen", () => {
    const wide = taskLine(task({ project: "deck", title: "sand it" }), { projectWidth: 10 });
    expect(wide).toContain("deck       sand it");
    expect(taskLine(task({ project: "deck", title: "sand it" }))).toContain("deck sand it");
    // A task with no project still holds the column open for the ones that do.
    expect(taskLine(task({ title: "sand it" }), { projectWidth: 4 })).toContain("     sand it");
  });
});

describe("a fixed set of ids", () => {
  /**
   * {<`ids` is the one restriction meant for a HAND-PICKED batch rather than a
   * property every matching task shares — see `savedListFacet` in
   * `src/lists.ts`, the sole caller that ever sets it. ^regression ^saved-lists-are-snapshots>}
   */
  test("only a task named in the set matches", () => {
    const kept = task({ id: "kept" });
    const dropped = task({ id: "dropped" });
    const filter = { ...NO_FILTER, ids: ["kept"] };
    expect(matches(kept, filter)).toBe(true);
    expect(matches(dropped, filter)).toBe(false);
  });

  test("`null` means no restriction at all, unlike an empty set", () => {
    const anyTask = task({ id: "whatever" });
    expect(matches(anyTask, { ...NO_FILTER, ids: null })).toBe(true);
    expect(matches(anyTask, { ...NO_FILTER, ids: [] })).toBe(false);
  });

  test("combines with every other restriction, not just its own", () => {
    const filter = { ...NO_FILTER, ids: ["one", "two"], project: "deck" };
    expect(matches(task({ id: "one", project: "deck" }), filter)).toBe(true);
    // Named in the set, but the project no longer matches.
    expect(matches(task({ id: "one", project: "kitchen" }), filter)).toBe(false);
  });
});

/**
 * §1 — a task inherits the filter it was born in, and the registry is what
 * makes that generalize.
 */
describe("what a filter imprints on a new task", () => {
  const corpus = [task({ id: "one", tags: ["home"], project: "deck" }), task({ id: "two" })];
  const born = (chosen: Chosen, over: Partial<Task> = {}): Task => imprint(chosen, task(over));

  test("a context and a project both come with the task", () => {
    const chosen: Chosen = new Map([
      ["context", ["garage"]],
      ["project", ["deck"]],
    ]);
    const made = born(chosen);
    expect(made.tags).toEqual(["garage"]);
    expect(made.project).toBe("deck");
  });

  /**
   * {<A window is not a date and a band is not a priority. Stamping either
   * would put on the record a claim nobody made — the failure
   * `^unset-priority-is-not-a-priority` already names in `query.ts`.
   * ^regression ^imprint-or-say-you-cannot>}
   */
  test("a due window, a priority floor, waiting and sort imprint nothing", () => {
    const chosen: Chosen = new Map([
      ["due", ["week"]],
      ["priority", ["urgent"]],
      ["waiting", ["asleep"]],
      ["sort", ["priority"]],
    ]);
    const made = born(chosen);
    expect(made.due).toBeNull();
    expect(made.priority).toBeNull();
    expect(made).toEqual(task());
    for (const facet of FACETS) {
      if (["due", "priority", "waiting", "sort"].includes(facet.group)) {
        expect(facet.imprint).toBeNull();
      }
    }
  });

  /**
   * {<What you TYPED beats what you inherited, in a slot that holds one
   * answer. ^regression ^typed-beats-inherited-in-a-slot-not-in-a-set>}
   */
  test("a project typed in the title wins over the project filtered on", () => {
    const chosen: Chosen = new Map([["project", ["deck"]]]);
    expect(born(chosen, { project: "kitchen" }).project).toBe("kitchen");
  });

  test("a context typed in the title is joined by the one filtered on, not replaced", () => {
    const chosen: Chosen = new Map([["context", ["garage"]]]);
    expect(born(chosen, { tags: ["errands"] }).tags).toEqual(["errands", "garage"]);
    // And a context already on the task is not doubled.
    expect(born(chosen, { tags: ["garage"] }).tags).toEqual(["garage"]);
  });

  /**
   * {<The regression that makes "this generalizes" checkable rather than
   * claimed: a facet is REGISTERED and nothing else is edited — not
   * `openTask`, which folds nothing and names no dimension, and not
   * `menuItems`, `toggle`, `filterOf` or `summary`, which are one loop each
   * over the same registry. ^regression ^inheritance-is-one-fold ^filters-are-facets>}
   */
  test("a facet added to the registry is offered, narrows and imprints, with no edit anywhere else", () => {
    const colour: Facet = {
      group: "colour",
      cardinality: "one",
      fallback: null,
      offer: () => [{ key: "red", label: "red things" }],
      // It narrows by the rag it also imprints, so the two stay one claim.
      narrow: (key, into) => ({ ...into, tags: [...into.tags, `colour-${key}`] }),
      counts: true,
      say: (key) => `colour ${key}`,
      imprint: (key, t) => (t.tags.includes(`colour-${key}`) ? t : { ...t, tags: [...t.tags, `colour-${key}`] }),
    };
    const unregister = registerFacet(colour);
    try {
      const items = menuItems(corpus, NOTHING_CHOSEN, TODAY);
      expect(option(items, "red").label).toBe("red things");
      expect(option(items, "red").count).toBe(0);

      const chosen = toggle(NOTHING_CHOSEN, option(items, "red"));
      expect(anyChosen(chosen)).toBe(true);
      expect(summary(chosen)).toContain("colour red");
      expect(filterOf(NO_FILTER, chosen, TODAY).tags).toContain("colour-red");
      // The point of the whole exercise: it reaches a new task by itself.
      expect(imprint(chosen, task()).tags).toEqual(["colour-red"]);
    } finally {
      unregister();
    }
    expect(FACETS.some((f) => f.group === "colour")).toBe(false);
  });
});

describe("the picks a facet-shaped filter still has to answer", () => {
  test("the sort and the wait switch are read off the map, not off a field", () => {
    expect(sortOf(NOTHING_CHOSEN)).toBe("due-then-priority");
    expect(showsWaiting(NOTHING_CHOSEN)).toBe(false);
    const chosen: Chosen = new Map([["waiting", ["asleep"]], ["sort", ["due"]]]);
    expect(showsWaiting(chosen)).toBe(true);
    expect(sortOf(chosen)).toBe("due");
  });

  test("the default sort is not said out loud, and any other one is", () => {
    expect(summary(new Map([["sort", ["due-then-priority"]]]))).toEqual([]);
    expect(anyChosen(new Map([["sort", ["due-then-priority"]]]))).toBe(false);
    expect(summary(new Map([["sort", ["priority"]]]))).toEqual(["by priority"]);
  });
});
