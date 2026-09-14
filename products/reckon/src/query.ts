/**
 * `@soverain/reckon` — selecting tasks.
 *
 * Reckon does NOT ship a query language. Renown already has one, with three
 * query kinds and two matching modes, and duplicating it here would be exactly
 * the reinvention this product exists to avoid. What lives here is the small
 * set of predicates a task list needs in order to render itself, over records
 * already parsed; anything sharper is `renown query` over the same files, which
 * `reckon index` makes available.
 */
import { completionPoint, isDone, type Task } from "./model.js";

export interface Filter {
  readonly done: boolean | null;
  /** Inclusive completion band. */
  readonly minCompletion: number | null;
  readonly maxCompletion: number | null;
  /** Every named rag must be present on the record. */
  readonly tags: readonly string[];
  readonly kind: Task["kind"] | null;
  /** The one project a task may belong to. */
  readonly project: string | null;
  /** Due on or before this ISO date. A task with no due date never matches. */
  readonly dueBy: string | null;
  /** Whether the record carries a due date at all. */
  readonly hasDue: boolean | null;
  /** Inclusive priority floor. A task with no priority never matches. */
  readonly minPriority: number | null;
  /** Decisions only: whether the record has been ruled on. */
  readonly unanswered: boolean | null;
  /**
   * A fixed set of ids to match, or `null` for "no such restriction" — never
   * an empty array standing in for "everything", which would read as the
   * opposite of what an empty saved list means.
   */
  readonly ids: readonly string[] | null;
}

export const NO_FILTER: Filter = {
  done: null,
  minCompletion: null,
  maxCompletion: null,
  tags: [],
  kind: null,
  project: null,
  dueBy: null,
  hasDue: null,
  minPriority: null,
  unanswered: null,
  ids: null,
};

export function matches(task: Task, filter: Filter): boolean {
  if (filter.done !== null && isDone(task.completion) !== filter.done) return false;

  const point = completionPoint(task.completion);
  if (filter.minCompletion !== null && point < filter.minCompletion) return false;
  if (filter.maxCompletion !== null && point > filter.maxCompletion) return false;

  if (filter.kind !== null && task.kind !== filter.kind) return false;

  if (filter.project !== null && task.project !== filter.project) return false;

  for (const tag of filter.tags) {
    if (!task.tags.includes(tag)) return false;
  }

  if (filter.hasDue !== null && (task.due !== null) !== filter.hasDue) return false;

  if (filter.dueBy !== null) {
    if (task.due === null) return false;
    if (task.due > filter.dueBy) return false;
  }

  // {<An absent priority does NOT read as 0.5 here, the way it does in `rank`.
  // Ranking has to place every task somewhere, so it needs a neutral stand-in;
  // filtering answers "did someone mark this urgent", and an unmarked task is
  // an honest no. ^decision ^unset-priority-is-not-a-priority>}
  if (filter.minPriority !== null) {
    if (task.priority === null) return false;
    if (Number(task.priority) < filter.minPriority) return false;
  }

  if (filter.unanswered !== null) {
    const answered = task.answer !== null;
    if (answered === filter.unanswered) return false;
  }

  if (filter.ids !== null && !filter.ids.includes(task.id)) return false;

  return true;
}

/**
 * The orders a list can be put in. `due-then-priority` is the default and the
 * one the other two are cut from: a date is a bucket, and priority decides who
 * comes first inside it.
 */
export type Sort = "due" | "priority" | "due-then-priority";

export const SORTS: readonly Sort[] = ["due-then-priority", "due", "priority"];

/** Undated sorts last, always — a task with no date has not claimed a slot. */
const dueKey = (task: Task): string => task.due ?? "9999-12-31";

/**
 * {<Priority absent reads as 0.5 — neither promoted nor buried — in EVERY
 * order, including the one that sorts by priority alone. Reading it as zero
 * would bury the whole unprioritized list under three tasks somebody happened
 * to mark, which turns "sort by priority" into "hide everything I have not
 * triaged". ^invariant ^unset-priority-is-the-middle>}
 */
const prioKey = (task: Task): number => (task.priority === null ? 0.5 : Number(task.priority));

const byId = (a: Task, b: Task): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const byDue = (a: Task, b: Task): number => {
  const x = dueKey(a);
  const y = dueKey(b);
  return x === y ? 0 : x < y ? -1 : 1;
};

const byPriority = (a: Task, b: Task): number => prioKey(b) - prioKey(a);

/**
 * {<Finished tasks sink in every order, before the chosen sort is consulted at
 * all. A done task is not a low-priority task and not a distant due date; it
 * is out of the way, and no ordering the person picks should be able to
 * interleave it back into the work. ^invariant ^done-sinks-in-every-order>}
 */
export function order(sort: Sort = "due-then-priority"): (a: Task, b: Task) => number {
  const within: readonly ((a: Task, b: Task) => number)[] =
    sort === "due" ? [byDue] : sort === "priority" ? [byPriority] : [byDue, byPriority];
  return (a, b) => {
    const doneA = isDone(a.completion) ? 1 : 0;
    const doneB = isDone(b.completion) ? 1 : 0;
    if (doneA !== doneB) return doneA - doneB;
    for (const compare of within) {
      const outcome = compare(a, b);
      if (outcome !== 0) return outcome;
    }
    return byId(a, b);
  };
}

/** The default order: unfinished first, then by due date, then by priority. */
export const rank = order("due-then-priority");

export function select(
  tasks: readonly Task[],
  filter: Filter,
  sort: Sort = "due-then-priority",
): readonly Task[] {
  return tasks.filter((t) => matches(t, filter)).sort(order(sort));
}
