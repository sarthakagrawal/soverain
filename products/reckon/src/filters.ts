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

// ─── facets ──────────────────────────────────────────────────────────────────

/**
 * {<A filter is a SET OF FACETS, not a record of fields. `Chosen` used to be
 * `{tags, project, due, priority, asleep, sort}` and `filterOf`, `summary`,
 * `anyChosen`, `toggle` and `menuItems` were each a hand-written fold over
 * those six names — five places that had to agree about a seventh dimension
 * before it worked, and five places that could disagree. A facet declares what
 * it offers, how it narrows, and whether it can imprint; every one of those
 * five functions becomes one loop over `FACETS` and learns nothing new when a
 * dimension is added. ^decision ^filters-are-facets>}
 *
 * {<The sketch this was drawn from was generic in the value type — `Facet<T>`
 * with a `key: (value: T) => string`. It is not generic here, because
 * `Chosen` is a map from a facet's name to the KEYS it has picked: every value
 * that survives a toggle is already a string, so the type parameter would have
 * existed only to be erased one call later. What the sketch was reaching for —
 * a facet that offers something richer than a name — is `Offer`, which carries
 * the label beside the key. ^decision ^facets-are-keyed-by-strings>}
 */
export interface Facet {
  /** The facet's name: its heading in the menu, and its key in `Chosen`. */
  readonly group: string;
  /** `many` accumulates (contexts AND up); `one` is a radio. */
  readonly cardinality: "one" | "many";
  /**
   * The key a radio falls back to when nothing is picked, and which therefore
   * cannot be toggled off. `null` for every facet that can be cleared.
   */
  readonly fallback: string | null;
  /** What this facet offers, given the tasks on hand. */
  readonly offer: (tasks: readonly Task[], today: string) => readonly Offer[];
  /** How it narrows, folded onto the filter built so far. */
  readonly narrow: (key: string, into: Filter, today: string) => Filter;
  /** Whether its options carry a count — see `^count-the-option-alone`. */
  readonly counts: boolean;
  /** How a live pick reads on the line under the list. */
  readonly say: (key: string) => string;
  /**
   * How this facet IMPRINTS on a new task — or `null` when it cannot.
   *
   * {<`null` is a FIRST-CLASS ANSWER, not a gap. A facet that returns it is
   * declaring that membership in it is not a fact about a task, and the
   * declaration is the useful part. "Overdue" is not a property a new task can
   * be given — a *date* is, and the window is not a date; `!!` and up is a
   * band, and imprinting its floor would invent a claim. The alternative —
   * stamping `today+7` because the filter said "within 7 days" — puts a date
   * on the record that nobody claimed, which is exactly the failure
   * `^unset-priority-is-not-a-priority` already names in `src/query.ts`.
   * ^invariant ^imprint-or-say-you-cannot>}
   */
  readonly imprint: ((key: string, task: Task) => Task) | null;
}

/** One thing a facet offers: its stable key and how it reads. */
export interface Offer {
  readonly key: string;
  readonly label: string;
}

const shift = (today: string, days: number): string => isoDateOfEpochDay(epochDayOf(today) + days);

const named = (keys: readonly string[]): readonly Offer[] => keys.map((key) => ({ key, label: key }));

/**
 * {<Every due choice is expressed as `dueBy` or `hasDue`, never as a new
 * predicate of its own, because a window this list can show has to be a window
 * `renown query` can also ask for over the same records. "Overdue" is
 * `dueBy: yesterday`; there is no `isOverdue` flag anywhere on a task.
 * ^invariant ^windows-not-flags>}
 */
const DUE_WINDOWS: Readonly<Record<string, (today: string) => Partial<Filter>>> = {
  overdue: (today) => ({ dueBy: shift(today, -1) }),
  today: (today) => ({ dueBy: today }),
  week: (today) => ({ dueBy: shift(today, 7) }),
  dated: () => ({ hasDue: true }),
  undated: () => ({ hasDue: false }),
};

const DUE_LABELS: Readonly<Record<string, string>> = {
  overdue: "overdue",
  today: "due today or sooner",
  week: "due within 7 days",
  dated: "has a due date",
  undated: "no due date",
};

const PRIORITY_FLOORS: Readonly<Record<string, number>> = { any: 0.4, high: 0.7, urgent: 0.9 };

const PRIORITY_LABELS: Readonly<Record<string, string>> = {
  any: "!   marked at all",
  high: "!!  high and up",
  urgent: "!!! urgent",
};

const offersOf = (labels: Readonly<Record<string, string>>): readonly Offer[] =>
  Object.keys(labels).map((key) => ({ key, label: labels[key] ?? key }));

/**
 * The due windows and priority bands on offer, standing still while the shape
 * around them changed.
 *
 * {<These two names are the package barrel's, and the barrel is a guarded
 * file: what `@soverain/reckon` promises a consumer does not get rewritten
 * because the inside of the module did. They are now DERIVED from the same
 * arrays the facets offer rather than being the thing the menu folds over, so
 * there is still exactly one list of due windows in this file.
 * ^constraint ^the-barrel-is-a-promise>}
 */
export const DUE_CHOICES: readonly Offer[] = offersOf(DUE_LABELS);
export const PRIORITY_CHOICES: readonly Offer[] = offersOf(PRIORITY_LABELS);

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

export const DEFAULT_SORT: Sort = "due-then-priority";

/** Whether deferred and chained-behind tasks are shown as well as the ready ones. */
export const WAITING_KEY = "asleep";

const REGISTRY: Facet[] = [
  {
    group: "project",
    cardinality: "one",
    fallback: null,
    offer: (tasks) =>
      named(
        [...new Set(tasks.map((t) => t.project).filter((p): p is string => p !== null))].sort(),
      ).map((o) => ({ ...o, label: `#${o.key}` })),
    narrow: (key, into) => ({ ...into, project: key }),
    counts: true,
    say: (key) => `#${key}`,
    // Membership in a project IS carrying the project.
    imprint: (key, task) => (task.project === null ? { ...task, project: key } : task),
  },
  {
    group: "context",
    cardinality: "many",
    fallback: null,
    // {<The menu and the filter summary draw a context the way the LIST draws
    // it — in parentheses, not behind a caret. `^one-sigil-one-meaning` is the
    // whole reason §7 moved contexts out of `^`: a caret on a reckon screen now
    // means an assigned kind. Leaving `^dc` in the menu while the row under it
    // says `(dc)` would put both readings on screen at once, which is the exact
    // confusion the move was for. ^invariant ^one-sigil-one-meaning>}
    offer: (tasks) => named([...new Set(tasks.flatMap((t) => t.tags))].sort()).map((o) => ({
      ...o,
      label: `(${o.key})`,
    })),
    narrow: (key, into) => ({ ...into, tags: [...into.tags, key] }),
    counts: true,
    say: (key) => `(${key})`,
    // {<A context is a SET, so an inherited one is unioned in rather than
    // yielding to what was typed. "Typed beats inherited" is a rule about a
    // slot that holds one answer — a title saying `#kitchen` under a `#deck`
    // filter opens a kitchen task, because a project is singular and the
    // typing is the more recent act. `@errands` typed under a `^garage`
    // filter is not a correction of `garage`; it is a second context, and a
    // task that lost its filter's context on the way in would leave the list
    // it was born in the moment it was written.
    // ^decision ^typed-beats-inherited-in-a-slot-not-in-a-set>}
    imprint: (key, task) =>
      task.tags.includes(key) ? task : { ...task, tags: [...task.tags, key] },
  },
  {
    group: "due",
    cardinality: "one",
    fallback: null,
    offer: () => DUE_CHOICES,
    narrow: (key, into, today) => ({ ...into, ...(DUE_WINDOWS[key]?.(today) ?? {}) }),
    counts: true,
    say: (key) => DUE_LABELS[key] ?? key,
    // A window is not a date. See `^imprint-or-say-you-cannot`.
    imprint: null,
  },
  {
    group: "priority",
    cardinality: "one",
    fallback: null,
    offer: () => PRIORITY_CHOICES,
    narrow: (key, into) => ({ ...into, minPriority: PRIORITY_FLOORS[key] ?? null }),
    counts: true,
    say: (key) => (PRIORITY_LABELS[key] ?? key).trim(),
    // A band is not a priority. See `^imprint-or-say-you-cannot`.
    imprint: null,
  },
  {
    group: "waiting",
    cardinality: "many",
    fallback: null,
    offer: () => [{ key: WAITING_KEY, label: "show deferred and chained tasks" }],
    // The wait filter is applied over derived state in `visibleTasks`, not over
    // the record — `^readiness-is-derived` — so it narrows nothing here.
    narrow: (_key, into) => into,
    counts: false,
    say: () => "waiting shown",
    // A view switch is not a property. See `^imprint-or-say-you-cannot`.
    imprint: null,
  },
  {
    group: "sort",
    cardinality: "one",
    fallback: DEFAULT_SORT,
    offer: () => SORT_CHOICES.map((c) => ({ key: c.key, label: c.label })),
    narrow: (_key, into) => into,
    counts: false,
    say: (key) => `by ${key}`,
    // Not a filter at all. See `^imprint-or-say-you-cannot`.
    imprint: null,
  },
];

export const FACETS: readonly Facet[] = REGISTRY;

/**
 * {<`FACETS` aliases a mutable array so a facet can be REGISTERED, and that is
 * what makes "this generalizes" a thing a test can check rather than a claim
 * in a comment. A test that registered a facet by rebuilding the list would be
 * exercising a copy; registering into the array every caller already holds
 * exercises the same registry `openTask` folds over, through the same call.
 * The returned function removes it again, so a test cannot leak a dimension
 * into the next one. ^decision ^the-registry-is-the-seam>}
 */
export function registerFacet(facet: Facet): () => void {
  REGISTRY.push(facet);
  return () => {
    const at = REGISTRY.indexOf(facet);
    if (at >= 0) REGISTRY.splice(at, 1);
  };
}

function facetOf(group: string): Facet | undefined {
  return FACETS.find((f) => f.group === group);
}

// ─── what has been picked ────────────────────────────────────────────────────

/**
 * What the person has picked: a facet's name to the keys it holds. A facet
 * with nothing picked is simply absent, so "nothing chosen" is an empty map
 * and never a record of six nulls that a seventh dimension has to be added to.
 */
export type Chosen = ReadonlyMap<string, readonly string[]>;

export const NOTHING_CHOSEN: Chosen = new Map();

const picked = (chosen: Chosen, group: string): readonly string[] => chosen.get(group) ?? [];

/** The order the list is in — the sort facet's pick, or the default. */
export function sortOf(chosen: Chosen): Sort {
  return (picked(chosen, "sort")[0] as Sort | undefined) ?? DEFAULT_SORT;
}

/** Whether deferred and chained-behind tasks are being shown. */
export function showsWaiting(chosen: Chosen): boolean {
  return picked(chosen, "waiting").includes(WAITING_KEY);
}

/** The `Filter` a set of picks means, over a base that already fixes `done`. */
export function filterOf(base: Filter, chosen: Chosen, today: string): Filter {
  let out = base;
  for (const facet of FACETS) {
    for (const key of picked(chosen, facet.group)) out = facet.narrow(key, out, today);
  }
  return out;
}

/** A pick that is only the facet's own fallback is not a choice anybody made. */
const chosenIn = (chosen: Chosen, facet: Facet): readonly string[] =>
  picked(chosen, facet.group).filter((key) => key !== facet.fallback);

export function anyChosen(chosen: Chosen): boolean {
  return FACETS.some((facet) => chosenIn(chosen, facet).length > 0);
}

/** The active picks, said in the shortest words that still name them. */
export function summary(chosen: Chosen): readonly string[] {
  // The default order is not worth a word; any other one is, because it is the
  // reason the top of the list is not what it was a moment ago — which is what
  // the sort facet's `fallback` already says, so `chosenIn` drops it for free.
  return FACETS.flatMap((facet) => chosenIn(chosen, facet).map((key) => facet.say(key)));
}

// ─── inheritance ─────────────────────────────────────────────────────────────

/**
 * Stamp on a new task whatever the active filter can honestly claim about it.
 *
 * {<This is the whole of §1's generalization, and it is deliberately the ONLY
 * place a caller has to know about. `openTask` folds nothing and names no
 * dimension: a facet registered with a non-null `imprint` is inherited without
 * an edit anywhere outside this file. The precedence — what you TYPED beats
 * what you INHERITED — lives in each facet's own `imprint`, because only the
 * facet knows whether its slot holds one answer or a set.
 * ^invariant ^inheritance-is-one-fold>}
 */
export function imprint(chosen: Chosen, task: Task): Task {
  let out = task;
  for (const facet of FACETS) {
    const stamp = facet.imprint;
    if (stamp === null) continue;
    for (const key of picked(chosen, facet.group)) out = stamp(key, out);
  }
  return out;
}

// ─── the menu ────────────────────────────────────────────────────────────────

export type MenuItem =
  | { readonly kind: "group"; readonly label: string }
  | {
      readonly kind: "option";
      /** The facet this option belongs to, or `clear`. */
      readonly group: string;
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
 *
 * {<Which is now ONE rule rather than one per dimension: an option's count is
 * its own narrowing applied to nothing else. The projects and contexts used to
 * count themselves with a hand-written predicate while the due and priority
 * bands went through `matches`; two ways of answering the same question is one
 * more than can be kept in agreement. ^decision ^one-way-to-count>}
 */
function countOf(facet: Facet, key: string, tasks: readonly Task[], today: string): number | null {
  if (!facet.counts) return null;
  const filter = facet.narrow(key, NO_FILTER, today);
  return tasks.filter((task) => matches(task, filter)).length;
}

export function menuItems(
  tasks: readonly Task[],
  chosen: Chosen,
  today: string,
): readonly MenuItem[] {
  const items: MenuItem[] = [];

  for (const facet of FACETS) {
    const offers = facet.offer(tasks, today);
    // A facet the corpus has no answers for is not a heading over nothing.
    if (offers.length === 0) continue;
    items.push({ kind: "group", label: facet.group });
    const live = picked(chosen, facet.group);
    for (const offer of offers) {
      items.push({
        kind: "option",
        group: facet.group,
        key: offer.key,
        label: offer.label,
        // A radio with nothing picked is still sitting on its fallback, and
        // says so — the default sort is ticked before anyone has touched it.
        active: live.includes(offer.key) || (live.length === 0 && facet.fallback === offer.key),
        count: countOf(facet, offer.key, tasks, today),
      });
    }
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
 *
 * {<Except where the facet declares a `fallback`: sort is the one radio that
 * cannot be turned OFF, because a list is always in some order and "no order"
 * would just mean the default under another name. Picking the active one is a
 * no-op, not a reset — and that is now the facet's own statement about itself
 * rather than a case in this switch. ^invariant ^a-list-is-always-ordered>}
 */
export function toggle(chosen: Chosen, item: MenuItem): Chosen {
  if (item.kind !== "option") return chosen;
  if (item.group === "clear") return NOTHING_CHOSEN;
  const facet = facetOf(item.group);
  if (facet === undefined) return chosen;

  const live = picked(chosen, facet.group);
  const next =
    facet.cardinality === "many"
      ? live.includes(item.key)
        ? live.filter((key) => key !== item.key)
        : [...live, item.key]
      : live.includes(item.key) && facet.fallback === null
        ? []
        : [item.key];

  const out = new Map(chosen);
  if (next.length === 0) out.delete(facet.group);
  else out.set(facet.group, next);
  return out;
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
