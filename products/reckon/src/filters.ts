/**
 * `@soverain/reckon` — the filter menu, as data.
 *
 * {<Reckon still ships no query language — `src/query.ts` says why. What lives
 * here is narrower: the handful of NAMED narrowings a person reaches for while
 * looking at their own list, and the arithmetic that turns them into the
 * `Filter` that module already understands. The menu is built FROM the tasks
 * on hand, so the contexts it offers are the contexts that exist and each one
 * carries the count it would leave behind; a filter that silently empties the
 * list teaches you to stop trusting the list. ^decision ^menu-is-built-from-the-corpus>}
 *
 * {<Like `compose.view`, this is data and not escape codes: `src/repl.ts`
 * decides what a highlighted option looks like, this decides what is true
 * about it. That is what lets the whole menu — its entries, its counts, what
 * toggling does — be tested without a terminal attached. ^constraint ^view-is-data>}
 */
import { epochDayOf, isoDateOfEpochDay, type Task } from "./model.js";
import { NO_FILTER, matches, type Filter, type Sort } from "./query.js";

/** What the person has picked. Contexts are ANDed; due and priority are radios. */
export interface Chosen {
  readonly tags: readonly string[];
  readonly project: string | null;
  readonly due: string | null;
  readonly priority: string | null;
  /** Whether deferred and chained-behind tasks are shown as well as the ready ones. */
  readonly asleep: boolean;
  readonly sort: Sort;
}

export const NOTHING_CHOSEN: Chosen = {
  tags: [],
  project: null,
  due: null,
  priority: null,
  asleep: false,
  sort: "due-then-priority",
};

/**
 * {<Sort sits in the SAME menu as the filters, and is a radio like the rest,
 * because "which of these do I see" and "in what order" are one question asked
 * twice — you narrow to a context and immediately want the urgent ones on top.
 * A separate control for it would be a second place to look for the reason the
 * list is arranged the way it is. ^decision ^sort-lives-with-the-filters>}
 */
export const SORT_CHOICES: readonly { readonly key: Sort; readonly label: string }[] = [
  { key: "due-then-priority", label: "due date, then priority within it" },
  { key: "due", label: "due date only" },
  { key: "priority", label: "priority only" },
];

const shift = (today: string, days: number): string => isoDateOfEpochDay(epochDayOf(today) + days);

interface Choice {
  readonly key: string;
  readonly label: string;
  readonly of: (today: string) => Partial<Filter>;
}

/**
 * {<Every due choice is expressed as `dueBy` or `hasDue`, never as a new
 * predicate of its own, because a window this list can show has to be a window
 * `renown query` can also ask for over the same records. "Overdue" is
 * `dueBy: yesterday`; there is no `isOverdue` flag anywhere on a task.
 * ^invariant ^windows-not-flags>}
 */
export const DUE_CHOICES: readonly Choice[] = [
  { key: "overdue", label: "overdue", of: (today) => ({ dueBy: shift(today, -1) }) },
  { key: "today", label: "due today or sooner", of: (today) => ({ dueBy: today }) },
  { key: "week", label: "due within 7 days", of: (today) => ({ dueBy: shift(today, 7) }) },
  { key: "dated", label: "has a due date", of: () => ({ hasDue: true }) },
  { key: "undated", label: "no due date", of: () => ({ hasDue: false }) },
];

export const PRIORITY_CHOICES: readonly Choice[] = [
  { key: "any", label: "!   marked at all", of: () => ({ minPriority: 0.4 }) },
  { key: "high", label: "!!  high and up", of: () => ({ minPriority: 0.7 }) },
  { key: "urgent", label: "!!! urgent", of: () => ({ minPriority: 0.9 }) },
];

function choice(choices: readonly Choice[], key: string | null): Choice | undefined {
  return key === null ? undefined : choices.find((c) => c.key === key);
}

/** The `Filter` a set of picks means, over a base that already fixes `done`. */
export function filterOf(base: Filter, chosen: Chosen, today: string): Filter {
  return {
    ...base,
    tags: [...base.tags, ...chosen.tags],
    project: chosen.project ?? base.project,
    ...(choice(DUE_CHOICES, chosen.due)?.of(today) ?? {}),
    ...(choice(PRIORITY_CHOICES, chosen.priority)?.of(today) ?? {}),
  };
}

export function anyChosen(chosen: Chosen): boolean {
  return (
    chosen.tags.length > 0 ||
    chosen.project !== null ||
    chosen.due !== null ||
    chosen.priority !== null ||
    chosen.asleep ||
    chosen.sort !== NOTHING_CHOSEN.sort
  );
}

/** The active picks, said in the shortest words that still name them. */
export function summary(chosen: Chosen): readonly string[] {
  return [
    ...(chosen.project === null ? [] : [`#${chosen.project}`]),
    ...chosen.tags.map((tag) => `^${tag}`),
    ...(chosen.asleep ? ["waiting shown"] : []),
    ...(choice(DUE_CHOICES, chosen.due) === undefined ? [] : [choice(DUE_CHOICES, chosen.due)?.label ?? ""]),
    ...(choice(PRIORITY_CHOICES, chosen.priority) === undefined
      ? []
      : [choice(PRIORITY_CHOICES, chosen.priority)?.label.trim() ?? ""]),
    // The default order is not worth a word; any other one is, because it is
    // the reason the top of the list is not what it was a moment ago.
    ...(chosen.sort === NOTHING_CHOSEN.sort ? [] : [`by ${chosen.sort}`]),
  ];
}

export type MenuItem =
  | { readonly kind: "group"; readonly label: string }
  | {
      readonly kind: "option";
      readonly group: "context" | "project" | "due" | "priority" | "waiting" | "sort" | "clear";
      readonly key: string;
      readonly label: string;
      readonly active: boolean;
      /** How many of the tasks on hand this option alone would keep. */
      readonly count: number | null;
    };

/**
 * {<A count is what the option would keep ON ITS OWN, over the tasks already on
 * hand — not what it would leave once combined with everything else picked.
 * The combined number is the one already on screen under the list, and a
 * second, differently-conditioned number beside every row would be read as the
 * same thing and be wrong. This one answers the question the menu is actually
 * asked: how many of these are there. ^decision ^count-the-option-alone>}
 */
export function menuItems(
  tasks: readonly Task[],
  chosen: Chosen,
  today: string,
): readonly MenuItem[] {
  const items: MenuItem[] = [];

  const projects = [...new Set(tasks.map((t) => t.project).filter((p): p is string => p !== null))].sort();
  if (projects.length > 0) {
    items.push({ kind: "group", label: "project" });
    for (const name of projects) {
      items.push({
        kind: "option",
        group: "project",
        key: name,
        label: `#${name}`,
        active: chosen.project === name,
        count: tasks.filter((t) => t.project === name).length,
      });
    }
  }

  const rags = [...new Set(tasks.flatMap((t) => t.tags))].sort();
  if (rags.length > 0) {
    items.push({ kind: "group", label: "context" });
    for (const tag of rags) {
      items.push({
        kind: "option",
        group: "context",
        key: tag,
        label: `^${tag}`,
        active: chosen.tags.includes(tag),
        count: tasks.filter((t) => t.tags.includes(tag)).length,
      });
    }
  }

  const band = (c: Choice): number =>
    tasks.filter((t) => matches(t, { ...NO_FILTER, ...c.of(today) })).length;

  items.push({ kind: "group", label: "due" });
  for (const c of DUE_CHOICES) {
    items.push({
      kind: "option", group: "due", key: c.key, label: c.label,
      active: chosen.due === c.key, count: band(c),
    });
  }

  items.push({ kind: "group", label: "priority" });
  for (const c of PRIORITY_CHOICES) {
    items.push({
      kind: "option", group: "priority", key: c.key, label: c.label,
      active: chosen.priority === c.key, count: band(c),
    });
  }

  items.push({ kind: "group", label: "waiting" });
  items.push({
    kind: "option", group: "waiting", key: "asleep",
    label: "show deferred and chained tasks", active: chosen.asleep, count: null,
  });

  items.push({ kind: "group", label: "sort" });
  for (const c of SORT_CHOICES) {
    items.push({
      kind: "option", group: "sort", key: c.key, label: c.label,
      active: chosen.sort === c.key, count: null,
    });
  }

  if (anyChosen(chosen)) {
    items.push({ kind: "group", label: "" });
    items.push({
      kind: "option", group: "clear", key: "clear",
      label: "clear every filter", active: false, count: null,
    });
  }

  return items;
}

/**
 * {<Toggling an ACTIVE radio turns it off rather than doing nothing, so the
 * key that narrowed the list is also the key that widens it again. A menu you
 * can only walk deeper into is a menu you leave by quitting. ^decision ^toggle-is-a-toggle>}
 */
export function toggle(chosen: Chosen, item: MenuItem): Chosen {
  if (item.kind !== "option") return chosen;
  switch (item.group) {
    case "context":
      return {
        ...chosen,
        tags: chosen.tags.includes(item.key)
          ? chosen.tags.filter((t) => t !== item.key)
          : [...chosen.tags, item.key],
      };
    case "project":
      return { ...chosen, project: chosen.project === item.key ? null : item.key };
    case "waiting":
      return { ...chosen, asleep: !chosen.asleep };
    case "due":
      return { ...chosen, due: chosen.due === item.key ? null : item.key };
    case "priority":
      return { ...chosen, priority: chosen.priority === item.key ? null : item.key };
    // {<Sort is the one radio that cannot be turned OFF, because a list is
    // always in some order and "no order" would just mean the default under
    // another name. Picking the active one is a no-op, not a reset.
    // ^invariant ^a-list-is-always-ordered>}
    case "sort":
      return { ...chosen, sort: item.key as Sort };
    case "clear":
      return NOTHING_CHOSEN;
  }
}

/** The next selectable row in `items`, skipping group headings. Clamps at both ends. */
export function step(items: readonly MenuItem[], at: number, delta: number): number {
  for (let i = at + delta; i >= 0 && i < items.length; i += delta) {
    if (items[i]?.kind === "option") return i;
  }
  return at;
}

export function firstOption(items: readonly MenuItem[]): number {
  const at = items.findIndex((item) => item.kind === "option");
  return at < 0 ? 0 : at;
}
