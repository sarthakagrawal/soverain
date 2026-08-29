/**
 * `@soverain/reckon` — the package's public surface, flat.
 *
 * `src/cli.ts` and `src/repl.ts` are deliberately absent: they are the bin and
 * its interactive mode, not API, and they are the only modules here that touch
 * stdout or `process`. The composer BELOW them is exported, because the state
 * machine a keystroke drives is ordinary library code and is tested as such.
 */
export type { Composer, ComposerView, FieldKey, FieldView, Key, RagField } from "./compose.js";
export {
  EMPTY,
  FIELDS,
  TITLE_FOCUS,
  applyKey,
  draft,
  errors,
  fieldError,
  nextFocus,
  normalizeTag,
  previousFocus,
  resolveDate,
  resolvePriority,
  view,
} from "./compose.js";

export type { LineOptions } from "./format.js";
export { parseCompletion, renderCompletion, slugify, taskLine, todayIso } from "./format.js";

export type { Completion, ReckonCode, Task, TaskKind, Wait } from "./model.js";
export {
  READY,
  RECORD_SCHEMA,
  ReckonError,
  completionInUnit,
  completionPoint,
  epochDayOf,
  escapeProse,
  isDone,
  isoDateOfEpochDay,
  parseTask,
  scalarCompletion,
  serializeTask,
  unescapeProse,
  waitStates,
  waitingOn,
} from "./model.js";

export type { BrokenRecord, SaveOutcome, Store, StoreRead } from "./store.js";
export {
  TASKS_DIR,
  listTaskIds,
  openStore,
  readAllTasks,
  readStore,
  readTask,
  repoRelativeTaskPath,
  resolveId,
  deleteTask,
  saveTask,
  taskPath,
  uniqueId,
} from "./store.js";

export type { AsOfOutcome, AsOfTask, CompletionPoint, HistoryOutcome } from "./history.js";
export { completionAcross, completionHistory } from "./history.js";

export type { Filter, Sort } from "./query.js";
export { NO_FILTER, SORTS, matches, order, rank, select } from "./query.js";

export type { Chosen, MenuItem } from "./filters.js";
export {
  DUE_CHOICES,
  NOTHING_CHOSEN,
  PRIORITY_CHOICES,
  SORT_CHOICES,
  anyChosen,
  filterOf,
  firstOption,
  menuItems,
  step,
  summary,
  toggle,
} from "./filters.js";
