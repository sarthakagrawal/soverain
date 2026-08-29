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
  /** Due on or before this ISO date. */
  readonly dueBy: string | null;
  /** Decisions only: whether the record has been ruled on. */
  readonly unanswered: boolean | null;
}

export const NO_FILTER: Filter = {
  done: null,
  minCompletion: null,
  maxCompletion: null,
  tags: [],
  kind: null,
  dueBy: null,
  unanswered: null,
};

export function matches(task: Task, filter: Filter): boolean {
  if (filter.done !== null && isDone(task.completion) !== filter.done) return false;

  const point = completionPoint(task.completion);
  if (filter.minCompletion !== null && point < filter.minCompletion) return false;
  if (filter.maxCompletion !== null && point > filter.maxCompletion) return false;

  if (filter.kind !== null && task.kind !== filter.kind) return false;

  for (const tag of filter.tags) {
    if (!task.tags.includes(tag)) return false;
  }

  if (filter.dueBy !== null) {
    if (task.due === null) return false;
    if (task.due > filter.dueBy) return false;
  }

  if (filter.unanswered !== null) {
    const answered = task.answer !== null;
    if (answered === filter.unanswered) return false;
  }

  return true;
}

/**
 * The default order for a list: unfinished before finished, then the most
 * urgent, then the highest priority, then stable by id. Priority absent reads
 * as 0.5 — neither promoted nor buried — so an unprioritized task never
 * silently sinks below everything.
 */
export function rank(a: Task, b: Task): number {
  const doneA = isDone(a.completion) ? 1 : 0;
  const doneB = isDone(b.completion) ? 1 : 0;
  if (doneA !== doneB) return doneA - doneB;

  const dueA = a.due ?? "9999-12-31";
  const dueB = b.due ?? "9999-12-31";
  if (dueA !== dueB) return dueA < dueB ? -1 : 1;

  const prioA = a.priority === null ? 0.5 : Number(a.priority);
  const prioB = b.priority === null ? 0.5 : Number(b.priority);
  if (prioA !== prioB) return prioB - prioA;

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function select(tasks: readonly Task[], filter: Filter): readonly Task[] {
  return tasks.filter((t) => matches(t, filter)).sort(rank);
}
