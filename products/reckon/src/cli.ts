#!/usr/bin/env bun
/**
 * `reckon` — the CLI. The only module in this package that touches stdout or
 * `process`.
 *
 * Reckon does not wrap `renown query`. Task records are ordinary renown
 * documents in `tasks/`, so the full query language is already available:
 *
 *   bun run renown index .
 *   bun run renown query --written '^completion[0,0.5)' --overlap .
 */
import { parseArgs } from "node:util";

import {
  READY,
  ReckonError,
  scalarCompletion,
  waitStates,
  waitingOn,
  type Task,
  type Wait,
} from "./model.js";
import { normalizeTag, parseInline, resolveDate, resolvePriority } from "./compose.js";
import { openSubject, ruleSubject, setSubject } from "./subject.js";
import { parseCompletion, renderCompletion, slugify, taskLine, todayIso } from "./format.js";
import { completionAcross, completionHistory } from "./history.js";
import { NO_FILTER, SORTS, select, type Filter, type Sort } from "./query.js";
import { runRepl } from "./repl.js";
import {
  deleteTask,
  openStore,
  readAllTasks,
  readStore,
  readTask,
  resolveId,
  saveTask,
  uniqueId,
  type BrokenRecord,
  type Store,
} from "./store.js";

const USAGE = `usage:
  reckon                                   the REPL — type a task, tab to add rags
  reckon repl [--no-colour]

  reckon add <title> [--kind task|decision] [--due YYYY-MM-DD] [--prio 0..1]
                     [--defer YYYY-MM-DD] [--after <id>] [--project <name>]
                     [--rungs 0,0.5,1] [--tag <rag>]... [--body <text>]
                     [--question <q>] [--options 'a || b'] [--recommend <r>]
                     [--default <what happens if never answered>]
  reckon chain '<link> || <link> || ...'    each link waits on the one before
  reckon list [--open|--done] [--kind task|decision] [--tag <rag>]...
              [--project <name>] [--waiting] [--ready]
              [--due-by YYYY-MM-DD] [--has-due|--no-due] [--min-prio <0..1>]
              [--min <0..1>] [--max <0..1>] [--unanswered] [--ids]
              [--sort due|priority|due-then-priority]
  reckon show <id>
  reckon set <id> --completion <0..1|[lo,hi]> [--note <why>]
  reckon decide <id> (--yes | --no | --alt <words>) [--decider <name>]
  reckon drop <id> --yes
  reckon log <id>
  reckon as-of <treeish>

  global: [--root <dir>] [--json]`;

function fail(message: string, code = 2): never {
  process.stderr.write(`reckon: ${message}\n`);
  process.exit(code);
}

const today = todayIso;
const line = taskLine;

interface Options {
  readonly root: string;
  readonly json: boolean;
}

function emit(options: Options, human: string, data: unknown): void {
  process.stdout.write(options.json ? `${JSON.stringify(data)}\n` : `${human}\n`);
}

/**
 * {<Records the reader could not read are named on STDERR and do not touch the
 * exit code. Stderr because `reckon list --json | jq` has to keep working while
 * a broken file is being fixed, and because a warning that appeared only inside
 * the JSON would be invisible to the human who has to fix it; exit 0 because a
 * list that is one record short is still a list, and a to-do tool that starts
 * failing scripts over a stray character has picked the wrong fight.
 * ^decision ^broken-records-go-to-stderr>}
 */
function warnBroken(broken: readonly BrokenRecord[]): void {
  for (const record of broken) process.stderr.write(`! ${record.why}\n`);
}

// ─── verbs ───────────────────────────────────────────────────────────────────

function verbAdd(store: Store, options: Options, argv: readonly string[]): number {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      kind: { type: "string" },
      due: { type: "string" },
      defer: { type: "string" },
      after: { type: "string" },
      prio: { type: "string" },
      project: { type: "string" },
      rungs: { type: "string" },
      tag: { type: "string", multiple: true },
      body: { type: "string" },
      question: { type: "string" },
      options: { type: "string" },
      recommend: { type: "string" },
      default: { type: "string" },
    },
  });
  // {<`reckon add "fix the sink @home @fri"` reads the line the REPL reads,
  // because they are the same product seen twice: a syntax that works only
  // where the caret blinks is a syntax you cannot script. ^invariant ^one-leniency>}
  const now = today();
  const inline = parseInline(positionals.join(" "), now);
  for (const problem of inline.problems) fail(problem);
  const title = inline.title;
  if (title === "") fail("add needs a title");

  const kindRaw = values.kind ?? "task";
  if (kindRaw !== "task" && kindRaw !== "decision") fail("--kind must be task or decision");

  const rungs = values.rungs === undefined
    ? null
    : values.rungs.split(",").map((r) => r.trim()).filter((r) => r !== "");

  // {<`--due` and `--prio` go through the SAME resolvers the REPL's rag strip
  // uses, so `--due tomorrow` and `--prio high` mean here exactly what they
  // mean there. Before this, `--prio` wrote its argument into the modifier
  // unchecked and `--prio high` minted `^prio[high]` — a record that parses but
  // whose priority is not a real, so every numeric `renown query` over `^prio`
  // silently skipped it. ^invariant ^one-leniency>}
  const task: Task = {
    id: uniqueId(store, slugify(title)),
    title,
    kind: kindRaw,
    created: now,
    due: values.due === undefined ? inline.due : resolveDate(values.due, now),
    defer: values.defer === undefined ? null : resolveDate(values.defer, now),
    after: values.after === undefined ? null : resolveId(store, values.after),
    completion: scalarCompletion("0"),
    rungs,
    priority: values.prio === undefined ? inline.priority : resolvePriority(values.prio),
    project: values.project === undefined ? inline.project : values.project.trim().toLowerCase(),
    tags: [...inline.tags, ...(values.tag ?? []).map(normalizeTag).filter((tag) => !inline.tags.includes(tag))],
    body: values.body ?? "",
    question: values.question ?? null,
    options: values.options === undefined
      ? []
      : values.options.split("||").map((o) => o.trim()).filter((o) => o !== ""),
    recommendation: values.recommend ?? null,
    defaultIfUnanswered: values.default ?? null,
    answer: null,
  };

  const outcome = saveTask(store, task, openSubject(task.id));
  // The confirmation says whether the task is awake, because `--defer` and
  // `--after` mean the thing you just added is deliberately not on the list.
  const wait = waitingOn(task, now, task.after === null ? null : readTask(store, task.after));
  emit(
    options,
    `${task.id}\n${line(task, { wait })}${outcome.note === null ? `\nversion ${String(outcome.version)}` : `\n${outcome.note}`}`,
    { id: task.id, path: outcome.path, version: outcome.version, note: outcome.note },
  );
  return 0;
}

function verbList(store: Store, options: Options, argv: readonly string[]): number {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      open: { type: "boolean" },
      done: { type: "boolean" },
      kind: { type: "string" },
      tag: { type: "string", multiple: true },
      "due-by": { type: "string" },
      "has-due": { type: "boolean" },
      "no-due": { type: "boolean" },
      "min-prio": { type: "string" },
      project: { type: "string" },
      waiting: { type: "boolean" },
      ready: { type: "boolean" },
      min: { type: "string" },
      max: { type: "string" },
      unanswered: { type: "boolean" },
      ids: { type: "boolean" },
      sort: { type: "string" },
    },
  });

  const sortRaw = values.sort ?? "due-then-priority";
  if (!SORTS.includes(sortRaw as Sort)) fail(`--sort must be one of ${SORTS.join(", ")}`);

  const kindRaw = values.kind;
  if (kindRaw !== undefined && kindRaw !== "task" && kindRaw !== "decision") {
    fail("--kind must be task or decision");
  }

  const filter: Filter = {
    ...NO_FILTER,
    done: values.done === true ? true : values.open === true ? false : null,
    minCompletion: values.min === undefined ? null : Number(values.min),
    maxCompletion: values.max === undefined ? null : Number(values.max),
    tags: (values.tag ?? []).map(normalizeTag),
    kind: kindRaw ?? null,
    project: values.project ?? null,
    dueBy: values["due-by"] ?? null,
    hasDue: values["has-due"] === true ? true : values["no-due"] === true ? false : null,
    minPriority: values["min-prio"] === undefined ? null : Number(values["min-prio"]),
    unanswered: values.unanswered === true ? true : null,
  };

  const read = readStore(store);
  warnBroken(read.broken);
  const all = read.tasks;
  const waits = waitStates(all, today());
  const waitOf = (task: Task): Wait => waits.get(task.id) ?? READY;

  // {<`list` shows READY tasks by default, the same as the REPL, because the
  // whole point of deferring is that the thing is not on today's list. What is
  // hidden is never hidden silently: `--waiting` shows only those, `--ready`
  // is the default said out loud, and both together are everything.
  // ^invariant ^say-what-is-hiding-things>}
  const wanted = (task: Task): boolean => {
    const asleep = waitOf(task).kind !== "ready";
    if (values.waiting === true && values.ready === true) return true;
    if (values.waiting === true) return asleep;
    return !asleep;
  };

  const tasks = select(all.filter(wanted), filter, sortRaw as Sort);
  // The project column is padded to the widest project IN THIS OUTPUT, which
  // only the caller can see — `^the-caller-owns-the-column-width`.
  const projectWidth = tasks.reduce((widest, t) => Math.max(widest, [...(t.project ?? "")].length), 0);
  const shape = { id: values.ids === true, projectWidth };
  emit(
    options,
    tasks.length === 0 ? "(nothing matches)" : tasks.map((t) => line(t, { ...shape, wait: waitOf(t) })).join("\n"),
    tasks.map((t) => ({
      id: t.id,
      title: t.title,
      kind: t.kind,
      completion: t.completion,
      due: t.due,
      defer: t.defer,
      after: t.after,
      waiting: waitOf(t),
      project: t.project,
      priority: t.priority,
      tags: t.tags,
      answer: t.answer,
    })),
  );
  return 0;
}

/**
 * {<`reckon chain` is `reckon add` run down a line of `||`-separated links,
 * each one deferred behind the last. It is a CLI verb and not a script anyone
 * has to write, because "these three things, in this order, each with its own
 * date" is the shape a plan arrives in. ^decision ^a-chain-is-links-not-a-list>}
 */
function verbChain(store: Store, options: Options, argv: readonly string[]): number {
  const now = today();
  const segments = argv.join(" ").split("||").map((part) => part.trim()).filter((part) => part !== "");
  if (segments.length < 2) fail("a chain needs at least two links, separated by ||");

  const made: { id: string; after: string | null }[] = [];
  let previous: string | null = null;
  for (const segment of segments) {
    const inline = parseInline(segment, now);
    for (const problem of inline.problems) fail(problem);
    if (inline.title === "") fail(`a link needs a title: \`${segment}\``);
    const task: Task = {
      id: uniqueId(store, slugify(inline.title)),
      title: inline.title,
      kind: "task",
      created: now,
      due: inline.due,
      defer: null,
      after: previous,
      project: inline.project,
      completion: scalarCompletion("0"),
      rungs: null,
      priority: inline.priority,
      tags: [...inline.tags],
      body: "",
      question: null,
      options: [],
      recommendation: null,
      defaultIfUnanswered: null,
      answer: null,
    };
    const outcome = saveTask(store, task, openSubject(task.id));
    if (outcome.version === null && outcome.note !== null) process.stderr.write(`reckon: ${outcome.note}\n`);
    made.push({ id: task.id, after: previous });
    previous = task.id;
  }

  emit(
    options,
    made.map((m, i) => `${String(i + 1)}. ${m.id}${m.after === null ? "  (ready)" : `  after ${m.after}`}`).join("\n"),
    made,
  );
  return 0;
}

function verbShow(store: Store, options: Options, argv: readonly string[]): number {
  const id = argv[0];
  if (id === undefined) fail("show needs a task id");
  const task = readTask(store, id);
  const wait = waitStates(readAllTasks(store), today()).get(task.id) ?? READY;
  const parts = [
    line(task, { id: true, wait }),
    "",
    `created  ${task.created}`,
    // {<The completion is named here in full, because the line no longer
    // carries it: `[/]` says a laddered task has moved, not how far. `reckon
    // show` and `s` on a row are the two places the number survives, so
    // neither may drop it. ^invariant ^the-number-leaves-the-line>}
    `complete ${renderCompletion(task.completion)}`,
    `project  ${task.project ?? "(none)"}`,
    `contexts ${task.tags.length === 0 ? "(none)" : task.tags.join(", ")}`,
    `waiting  ${wait.kind === "ready" ? "no — ready" : wait.kind === "deferred" ? `until ${wait.until}` : `on ${wait.id}`}`,
    `rungs    ${task.rungs === null ? "(continuous)" : task.rungs.join(", ")}`,
  ];
  if (task.kind === "decision") {
    parts.push(
      `question ${task.question ?? "(none)"}`,
      `options  ${task.options.length === 0 ? "(none)" : task.options.join(" || ")}`,
      `recommend ${task.recommendation ?? "(none)"}`,
      `default  ${task.defaultIfUnanswered ?? "(none)"}`,
      `answer   ${task.answer ?? "(unanswered)"}`,
    );
  }
  if (task.body !== "") parts.push("", task.body);
  emit(options, parts.join("\n"), task);
  return 0;
}

function verbSet(store: Store, options: Options, argv: readonly string[]): number {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: { completion: { type: "string" }, note: { type: "string" } },
  });
  const id = positionals[0];
  if (id === undefined) fail("set needs a task id");
  if (values.completion === undefined) fail("set needs --completion");

  const previous = readTask(store, id);
  const completion = parseCompletion(values.completion);
  const next: Task = { ...previous, completion };

  const subject = setSubject(
    id,
    renderCompletion(previous.completion),
    renderCompletion(completion),
    values.note ?? "",
  );
  const outcome = saveTask(store, next, subject, values.note === undefined ? {} : { note: values.note });
  emit(
    options,
    `${line(next, { id: true })}${outcome.note === null ? `\nversion ${String(outcome.version)}` : `\n${outcome.note}`}`,
    { id, from: previous.completion, to: completion, version: outcome.version, note: outcome.note },
  );
  return 0;
}

function verbDecide(store: Store, options: Options, argv: readonly string[]): number {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      yes: { type: "boolean" },
      no: { type: "boolean" },
      alt: { type: "string" },
      decider: { type: "string" },
    },
  });
  const id = positionals[0];
  if (id === undefined) fail("decide needs a decision id");

  const chosen = [values.yes === true, values.no === true, values.alt !== undefined].filter(Boolean).length;
  if (chosen !== 1) fail("decide needs exactly one of --yes, --no, --alt");

  const previous = readTask(store, id);
  if (previous.kind !== "decision") fail(`\`${id}\` is a task, not a decision`);

  // The ruling grammar is `design-questions/FORMAT.rn`'s, verbatim, so a reckon
  // decision and a design-question ruling read the same.
  const decider = values.decider ?? "user";
  const verdict = values.yes === true ? "yes" : values.no === true ? "no" : "alternative";
  const words = values.alt ?? (values.yes === true ? previous.recommendation ?? "" : previous.defaultIfUnanswered ?? "");
  const answer = `${verdict} — (${decider}, ${today()}) ${words}`.trim();

  // A ruled decision is settled: completion goes to 1, because the work the
  // record names is the DECIDING, not whatever the decision unblocks.
  const next: Task = { ...previous, answer, completion: scalarCompletion("1") };
  const outcome = saveTask(store, next, ruleSubject(id, verdict));
  emit(
    options,
    `${line(next, { id: true })}\nanswer   ${answer}${outcome.note === null ? `\nversion ${String(outcome.version)}` : `\n${outcome.note}`}`,
    { id, answer, version: outcome.version, note: outcome.note },
  );
  return 0;
}

/**
 * {<`--yes` is REQUIRED, not a way to skip a prompt: the CLI has no prompt to
 * skip, and a `reckon drop` that removed a record on the strength of the verb
 * alone would be one tab-completion away from a mistake in any shell history.
 * The REPL asks instead, which is the same rule stated for a place where
 * asking is possible. ^decision ^one-keystroke-never-deletes>}
 */
function verbDrop(store: Store, options: Options, argv: readonly string[]): number {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: { yes: { type: "boolean" } },
  });
  const id = positionals[0];
  if (id === undefined) fail("drop needs a task id");
  if (values.yes !== true) fail(`drop removes the record — say \`reckon drop ${id} --yes\``);
  const task = readTask(store, id);
  const outcome = deleteTask(store, task.id);
  emit(
    options,
    `dropped ${task.id}${outcome.note === null ? `\nversion ${String(outcome.version)}` : `\n${outcome.note}`}`,
    { id: task.id, dropped: true, version: outcome.version, note: outcome.note },
  );
  return 0;
}

function verbLog(store: Store, options: Options, argv: readonly string[]): number {
  const id = argv[0];
  if (id === undefined) fail("log needs a task id");
  const outcome = completionHistory(store, id);
  if (outcome.note !== null) {
    emit(options, outcome.note, { points: [], note: outcome.note });
    return 0;
  }
  const rows = outcome.points.map(
    (p) =>
      `${p.recordedAt}  ${renderCompletion(p.completion).padEnd(9)} ${p.version.slice(0, 10)}  ${p.subject}`,
  );
  emit(options, rows.length === 0 ? "(no versions yet)" : rows.join("\n"), outcome);
  return 0;
}

function verbAsOf(store: Store, options: Options, argv: readonly string[]): number {
  const treeish = argv[0];
  if (treeish === undefined) fail("as-of needs a revision");
  const outcome = completionAcross(store, treeish);
  if (outcome.note !== null) {
    emit(options, outcome.note, outcome);
    return 0;
  }
  const rows = outcome.tasks.map(
    (t) => `${renderCompletion(t.completion).padEnd(9)} ${t.id.padEnd(28)} ${t.title}`,
  );
  emit(options, rows.length === 0 ? "(no tasks at that revision)" : rows.join("\n"), outcome);
  return 0;
}

// ─── entry ───────────────────────────────────────────────────────────────────

export function run(argv: readonly string[]): number | Promise<number> {
  const rest: string[] = [];
  let root = process.cwd();
  let json = false;
  let colour = true;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") { json = true; continue; }
    if (arg === "--no-colour" || arg === "--no-color") { colour = false; continue; }
    if (arg === "--root") { root = argv[i + 1] ?? root; i += 1; continue; }
    if (arg !== undefined) rest.push(arg);
  }

  const verb = rest[0];
  if (verb === "--help" || verb === "-h" || verb === "help") {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  // {<Bare `reckon` opens the REPL rather than printing usage. A to-do tool is
  // reached for a dozen times a day and its most common intent — see what is
  // open, add one more — should cost no argument at all; usage is still one
  // `--help` away. ^decision ^bare-reckon-is-the-repl>}
  if (verb === undefined || verb === "repl") {
    return runRepl({ root, colour: colour && process.env.NO_COLOR === undefined });
  }

  const options: Options = { root, json };
  const store = openStore(root);
  const args = rest.slice(1);

  try {
    switch (verb) {
      case "add": return verbAdd(store, options, args);
      case "list": return verbList(store, options, args);
      case "chain": return verbChain(store, options, args);
      case "show": return verbShow(store, options, args);
      case "set": return verbSet(store, options, args);
      case "decide": return verbDecide(store, options, args);
      case "drop": return verbDrop(store, options, args);
      case "log": return verbLog(store, options, args);
      case "as-of": return verbAsOf(store, options, args);
      default:
        process.stderr.write(`reckon: unknown verb '${verb}'\n${USAGE}\n`);
        return 2;
    }
  } catch (thrown) {
    if (thrown instanceof ReckonError) fail(`${thrown.code}: ${thrown.message}`, 1);
    throw thrown;
  }
}

if (import.meta.main) {
  const outcome = run(process.argv.slice(2));
  // The REPL is event-driven: exiting on its synchronous return would kill the
  // process before the first keystroke was read.
  if (typeof outcome === "number") process.exit(outcome);
  else void outcome.then((code) => { process.exit(code); });
}
