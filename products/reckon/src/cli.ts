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
  ReckonError,
  completionPoint,
  isDone,
  scalarCompletion,
  type Completion,
  type Task,
} from "./model.js";
import { completionAcross, completionHistory } from "./history.js";
import { NO_FILTER, select, type Filter } from "./query.js";
import { openStore, readAllTasks, readTask, saveTask, type Store } from "./store.js";

const USAGE = `usage:
  reckon add <title> [--kind task|decision] [--due YYYY-MM-DD] [--prio 0..1]
                     [--rungs 0,0.5,1] [--tag <rag>]... [--body <text>]
                     [--question <q>] [--options 'a || b'] [--recommend <r>]
                     [--default <what happens if never answered>]
  reckon list [--open|--done] [--kind task|decision] [--tag <rag>]...
              [--due-by YYYY-MM-DD] [--min <0..1>] [--max <0..1>] [--unanswered]
  reckon show <id>
  reckon set <id> --completion <0..1|[lo,hi]> [--note <why>]
  reckon decide <id> (--yes | --no | --alt <words>) [--decider <name>]
  reckon log <id>
  reckon as-of <treeish>

  global: [--root <dir>] [--json]`;

function fail(message: string, code = 2): never {
  process.stderr.write(`reckon: ${message}\n`);
  process.exit(code);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function slugify(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug === "" ? `task-${String(Date.now())}` : slug;
}

function uniqueId(store: Store, base: string): string {
  let id = base;
  let n = 2;
  while (true) {
    try {
      readTask(store, id);
    } catch {
      return id;
    }
    id = `${base}-${String(n)}`;
    n += 1;
  }
}

function parseCompletion(raw: string): Completion {
  const trimmed = raw.trim();
  const interval = /^([[(])\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*([\])])$/.exec(trimmed);
  if (interval !== null) {
    const [, open, lower, upper, close] = interval;
    return {
      kind: "interval",
      lower: lower ?? "0",
      upper: upper ?? "1",
      lowerClosed: open === "[",
      upperClosed: close === "]",
    };
  }
  return scalarCompletion(trimmed);
}

function renderCompletion(completion: Completion): string {
  if (completion.kind === "scalar") return completion.value;
  const open = completion.lowerClosed ? "[" : "(";
  const close = completion.upperClosed ? "]" : ")";
  return `${open}${completion.lower},${completion.upper}${close}`;
}

function bar(value: number): string {
  const filled = Math.max(0, Math.min(10, Math.round(value * 10)));
  return `${"#".repeat(filled)}${"-".repeat(10 - filled)}`;
}

function line(task: Task): string {
  const point = completionPoint(task.completion);
  const mark = isDone(task.completion) ? "x" : " ";
  const due = task.due === null ? "" : `  due ${task.due}`;
  const kind = task.kind === "decision" ? "  [decision]" : "";
  const ruled = task.kind === "decision" && task.answer === null ? "  (unanswered)" : "";
  const tags = task.tags.length === 0 ? "" : `  ${task.tags.map((t) => `^${t}`).join(" ")}`;
  return `[${mark}] ${bar(point)} ${renderCompletion(task.completion).padEnd(9)} ${task.id.padEnd(28)} ${task.title}${kind}${ruled}${due}${tags}`;
}

interface Options {
  readonly root: string;
  readonly json: boolean;
}

function emit(options: Options, human: string, data: unknown): void {
  process.stdout.write(options.json ? `${JSON.stringify(data)}\n` : `${human}\n`);
}

// ─── verbs ───────────────────────────────────────────────────────────────────

function verbAdd(store: Store, options: Options, argv: readonly string[]): number {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      kind: { type: "string" },
      due: { type: "string" },
      prio: { type: "string" },
      rungs: { type: "string" },
      tag: { type: "string", multiple: true },
      body: { type: "string" },
      question: { type: "string" },
      options: { type: "string" },
      recommend: { type: "string" },
      default: { type: "string" },
    },
  });
  const title = positionals.join(" ").trim();
  if (title === "") fail("add needs a title");

  const kindRaw = values.kind ?? "task";
  if (kindRaw !== "task" && kindRaw !== "decision") fail("--kind must be task or decision");

  const rungs = values.rungs === undefined
    ? null
    : values.rungs.split(",").map((r) => r.trim()).filter((r) => r !== "");

  const task: Task = {
    id: uniqueId(store, slugify(title)),
    title,
    kind: kindRaw,
    created: today(),
    due: values.due ?? null,
    completion: scalarCompletion("0"),
    rungs,
    priority: values.prio ?? null,
    tags: values.tag ?? [],
    body: values.body ?? "",
    question: values.question ?? null,
    options: values.options === undefined
      ? []
      : values.options.split("||").map((o) => o.trim()).filter((o) => o !== ""),
    recommendation: values.recommend ?? null,
    defaultIfUnanswered: values.default ?? null,
    answer: null,
  };

  const outcome = saveTask(store, task, `reckon: open ${task.id}`);
  emit(
    options,
    `${task.id}\n${line(task)}${outcome.note === null ? `\nversion ${String(outcome.version)}` : `\n${outcome.note}`}`,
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
      min: { type: "string" },
      max: { type: "string" },
      unanswered: { type: "boolean" },
    },
  });

  const kindRaw = values.kind;
  if (kindRaw !== undefined && kindRaw !== "task" && kindRaw !== "decision") {
    fail("--kind must be task or decision");
  }

  const filter: Filter = {
    ...NO_FILTER,
    done: values.done === true ? true : values.open === true ? false : null,
    minCompletion: values.min === undefined ? null : Number(values.min),
    maxCompletion: values.max === undefined ? null : Number(values.max),
    tags: values.tag ?? [],
    kind: kindRaw ?? null,
    dueBy: values["due-by"] ?? null,
    unanswered: values.unanswered === true ? true : null,
  };

  const tasks = select(readAllTasks(store), filter);
  emit(
    options,
    tasks.length === 0 ? "(nothing matches)" : tasks.map(line).join("\n"),
    tasks.map((t) => ({
      id: t.id,
      title: t.title,
      kind: t.kind,
      completion: t.completion,
      due: t.due,
      priority: t.priority,
      tags: t.tags,
      answer: t.answer,
    })),
  );
  return 0;
}

function verbShow(store: Store, options: Options, argv: readonly string[]): number {
  const id = argv[0];
  if (id === undefined) fail("show needs a task id");
  const task = readTask(store, id);
  const parts = [
    line(task),
    "",
    `created  ${task.created}`,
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

  const subject = `reckon: ${id} ${renderCompletion(previous.completion)} -> ${renderCompletion(completion)}${
    values.note === undefined ? "" : ` (${values.note})`
  }`;
  const outcome = saveTask(store, next, subject);
  emit(
    options,
    `${line(next)}${outcome.note === null ? `\nversion ${String(outcome.version)}` : `\n${outcome.note}`}`,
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
  const outcome = saveTask(store, next, `reckon: rule ${id} — ${verdict}`);
  emit(
    options,
    `${line(next)}\nanswer   ${answer}${outcome.note === null ? `\nversion ${String(outcome.version)}` : `\n${outcome.note}`}`,
    { id, answer, version: outcome.version, note: outcome.note },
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
      `${p.recordedAt}  ${bar(p.value)} ${renderCompletion(p.completion).padEnd(9)} ${p.version.slice(0, 10)}  ${p.subject}`,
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
    (t) => `${bar(t.value)} ${renderCompletion(t.completion).padEnd(9)} ${t.id.padEnd(28)} ${t.title}`,
  );
  emit(options, rows.length === 0 ? "(no tasks at that revision)" : rows.join("\n"), outcome);
  return 0;
}

// ─── entry ───────────────────────────────────────────────────────────────────

export function run(argv: readonly string[]): number {
  const globalIndex = argv.findIndex((a) => a === "--root" || a === "--json");
  const rest: string[] = [];
  let root = process.cwd();
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") { json = true; continue; }
    if (arg === "--root") { root = argv[i + 1] ?? root; i += 1; continue; }
    if (arg !== undefined) rest.push(arg);
  }
  void globalIndex;

  const verb = rest[0];
  if (verb === undefined || verb === "--help" || verb === "-h" || verb === "help") {
    process.stdout.write(`${USAGE}\n`);
    return verb === undefined ? 2 : 0;
  }

  const options: Options = { root, json };
  const store = openStore(root);
  const args = rest.slice(1);

  try {
    switch (verb) {
      case "add": return verbAdd(store, options, args);
      case "list": return verbList(store, options, args);
      case "show": return verbShow(store, options, args);
      case "set": return verbSet(store, options, args);
      case "decide": return verbDecide(store, options, args);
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
  process.exit(run(process.argv.slice(2)));
}
