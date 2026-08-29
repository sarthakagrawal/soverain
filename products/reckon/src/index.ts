/**
 * `@soverain/reckon` — the package's public surface, flat.
 *
 * `src/cli.ts` is deliberately absent: the CLI is a bin, not API, and it is
 * the only module here that touches stdout or `process`.
 */
export type { Completion, ReckonCode, Task, TaskKind } from "./model.js";
export {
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
} from "./model.js";

export type { SaveOutcome, Store } from "./store.js";
export {
  TASKS_DIR,
  listTaskIds,
  openStore,
  readAllTasks,
  readTask,
  repoRelativeTaskPath,
  saveTask,
  taskPath,
} from "./store.js";

export type { AsOfOutcome, AsOfTask, CompletionPoint, HistoryOutcome } from "./history.js";
export { completionAcross, completionHistory } from "./history.js";

export type { Filter } from "./query.js";
export { NO_FILTER, matches, rank, select } from "./query.js";
