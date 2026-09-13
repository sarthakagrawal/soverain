/**
 * Saved lists: a named, fixed snapshot of task ids, its bytes, and the rule
 * that saving over an existing name is refused rather than silent.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  LISTS_DIR,
  SAVED_LIST_SCHEMA,
  hasSavedList,
  listAllSavedLists,
  listRelativePath,
  newSavedList,
  parseSavedList,
  readSavedList,
  savedListFacet,
  saveSavedList,
  serializeSavedList,
  type SavedList,
} from "../src/lists.ts";
import {
  FACETS,
  NOTHING_CHOSEN,
  anyChosen,
  filterOf,
  menuItems,
  registerFacet,
  summary,
  toggle,
  type MenuItem,
} from "../src/filters.ts";
import { ReckonError, scalarCompletion, type Task } from "../src/model.ts";
import { NO_FILTER, matches } from "../src/query.ts";
import { openStore } from "../src/store.ts";

const TODAY = "2026-09-11";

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

const option = (items: readonly MenuItem[], key: string): MenuItem & { kind: "option" } => {
  const found = items.find((i) => i.kind === "option" && i.key === key);
  if (found === undefined || found.kind !== "option") throw new Error(`no option ${key}`);
  return found;
};

let root = "";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "reckon-lists-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("a saved list is a renown document", () => {
  test("a list survives serialize -> parse unchanged", () => {
    const list = newSavedList("grocery-run", ["buy-milk", "buy-eggs"], TODAY);
    expect(parseSavedList(listRelativePath("grocery-run"), serializeSavedList(list))).toEqual(list);
  });

  test("an empty list of ids still round-trips as an empty list, not a missing one", () => {
    const list = newSavedList("empty-batch", [], TODAY);
    expect(parseSavedList(listRelativePath("empty-batch"), serializeSavedList(list)).ids).toEqual([]);
  });

  test("the document carries the schema and the record tag", () => {
    const text = serializeSavedList(newSavedList("grocery-run", ["buy-milk"], TODAY));
    expect(text).toContain(`schema: ${SAVED_LIST_SCHEMA}`);
    expect(text).toContain("^saved-list ^list(grocery-run)");
  });

  test("a document with no saved-list record is refused", () => {
    expect(() => parseSavedList(listRelativePath("x"), "{<just prose\n^brief>}\n")).toThrow(
      /holds no `\^saved-list` record sequence/,
    );
  });

  test("a document missing a required field is refused", () => {
    const text = serializeSavedList(newSavedList("grocery-run", ["buy-milk"], TODAY)).replace(
      "created: 2026-09-11\n",
      "",
    );
    expect(() => parseSavedList(listRelativePath("grocery-run"), text)).toThrow(ReckonError);
  });
});

describe("the store side", () => {
  test("a saved list writes, reads back and lists", () => {
    const store = openStore(root);
    const list = newSavedList("grocery-run", ["buy-milk", "buy-eggs"], TODAY);
    saveSavedList(store, list);

    expect(hasSavedList(store, "grocery-run")).toBe(true);
    expect(readSavedList(store, "grocery-run")).toEqual(list);
    expect(listAllSavedLists(store)).toEqual([list]);
  });

  test("a name with no document reads as null, never as an empty list", () => {
    const store = openStore(root);
    expect(readSavedList(store, "grocery-run")).toBeNull();
    expect(hasSavedList(store, "grocery-run")).toBe(false);
  });

  test("listing with nothing saved yet is empty, not a missing directory error", () => {
    expect(listAllSavedLists(openStore(root))).toEqual([]);
  });

  test("saving over an existing name is refused, never a silent overwrite", () => {
    const store = openStore(root);
    saveSavedList(store, newSavedList("grocery-run", ["buy-milk"], TODAY));
    expect(() => saveSavedList(store, newSavedList("grocery-run", ["buy-eggs"], TODAY))).toThrow(
      /already exists/,
    );
    // The first save is still what is on disk — the refused second call wrote nothing.
    expect(readSavedList(store, "grocery-run")?.ids).toEqual(["buy-milk"]);
  });

  test("two different names save side by side under one directory", () => {
    const store = openStore(root);
    saveSavedList(store, newSavedList("grocery-run", ["buy-milk"], TODAY));
    saveSavedList(store, newSavedList("urgent-triage", ["fix-the-sink"], TODAY));
    expect(listAllSavedLists(store).map((l) => l.name)).toEqual(["grocery-run", "urgent-triage"]);
    expect(listRelativePath("grocery-run")).toBe(`${LISTS_DIR}/grocery-run.rn`);
  });
});

describe("a saved list is a filter facet", () => {
  const corpus = [
    task({ id: "buy-milk", tags: ["errands"] }),
    task({ id: "buy-eggs", tags: ["errands"] }),
    task({ id: "fix-the-sink", tags: ["home"] }),
  ];

  /**
   * {<Same shape as the generic "colour" facet regression in
   * `filters.test.ts` — register, exercise through `menuItems`/`toggle`/
   * `filterOf`/`summary`, unregister, assert no leakage — because a saved
   * list is meant to be an ordinary facet, not a special case the menu has
   * to know about. ^regression ^filters-are-facets>}
   */
  test("registered against a mutable array, it offers, narrows and counts by exact id membership", () => {
    const lists: SavedList[] = [newSavedList("grocery-run", ["buy-milk", "buy-eggs"], TODAY)];
    const unregister = registerFacet(savedListFacet(lists));
    try {
      const items = menuItems(corpus, NOTHING_CHOSEN, TODAY);
      expect(option(items, "grocery-run").label).toBe("grocery-run");
      // Counted by id membership over the corpus on hand, not `ids.length` —
      // a member id that has since dropped out of the corpus would not count.
      expect(option(items, "grocery-run").count).toBe(2);

      const chosen = toggle(NOTHING_CHOSEN, option(items, "grocery-run"));
      expect(anyChosen(chosen)).toBe(true);
      expect(summary(chosen)).toContain("saved:grocery-run");
      const filter = filterOf(NO_FILTER, chosen, TODAY);
      expect(corpus.filter((t) => matches(t, filter)).map((t) => t.id)).toEqual(["buy-milk", "buy-eggs"]);

      // A push onto the SAME array reaches the facet without re-registering —
      // this is what lets `S` add a new list mid-session.
      lists.push(newSavedList("urgent-triage", ["fix-the-sink"], TODAY));
      expect(option(menuItems(corpus, NOTHING_CHOSEN, TODAY), "urgent-triage").count).toBe(1);
    } finally {
      unregister();
    }
    expect(FACETS.some((f) => f.group === "saved")).toBe(false);
  });

  test("a task with no saved list chosen matches regardless of any list's membership", () => {
    const lists: SavedList[] = [newSavedList("grocery-run", ["buy-milk"], TODAY)];
    const unregister = registerFacet(savedListFacet(lists));
    try {
      expect(matches(task({ id: "fix-the-sink" }), filterOf(NO_FILTER, NOTHING_CHOSEN, TODAY))).toBe(true);
    } finally {
      unregister();
    }
  });
});
