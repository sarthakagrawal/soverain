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
import { createHash, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";

import {
  READY,
  ReckonError,
  scalarCompletion,
  waitStates,
  waitingOn,
  kindsOf,
  type Task,
  type Wait,
} from "./model.js";
import { normalizeTag, parseInline, resolveDate, resolvePriority } from "./compose.js";
import { openSubject, ruleSubject, setSubject } from "./subject.js";
import { parseCompletion, renderCompletion, slugify, taskLine, todayIso } from "./format.js";
import { completionAcross, completionHistory } from "./history.js";
import { NO_FILTER, SORTS, select, type Filter, type Sort } from "./query.js";
import { runRepl } from "./repl.js";
import { DecisionService, defaultReckonStateDir, openControlPlane } from "./control-plane.js";
import { renderInbox, startInboxServer } from "./inbox.js";
import { PlaywrightCoreBrowserPort } from "./playwright-browser.js";
import { EncryptedHandleVault } from "./privacy.js";
import { AGENT_TOOLS, digestOf, type AgentToolName } from "./agent-records.js";
import { CodexAppServerRuntime } from "./agent-runtime.js";
import { feedbackDirectiveForCard, resumeProductionAgent, resumeProductionContinuation, runProductionAgent, type TaskProcessOverride } from "./agent-host.js";
import { validateAgentOutcome } from "./orchestrator.js";
import type { ProcessSelection } from "./process.js";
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
  reckon inbox                              review pending agent decision cards
  reckon respond <card> yes|no|feedback [feedback words]
  reckon resume <node>                      retry persisted agent work
  reckon daemon [--port <loopback port>]    serve the local decision inbox
  reckon grant <adapter> --scope <scope>... --origin <origin>...
               --expires <ISO UTC> [--max-requests <n>]
               [--max-amount-minor <n>] [--currency <code>] --yes
  reckon agent <task> --goal <cloud-safe goal> [--source <scope>]...
               [--tool <tool>]... [--risk ordinary|medical-administration|purchase|time-sensitive-booking]

  global: [--root <dir>] [--state-dir <dir>] [--json]`;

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

type AgentRiskClass = "ordinary" | "medical-administration" | "purchase" | "time-sensitive-booking";

export interface StoredAgentContext {
  readonly schema: "soverain/reckon-agent-context@1";
  readonly riskClass: AgentRiskClass;
  readonly processSelection: ProcessSelection;
  readonly pendingFeedback: { readonly text: string; readonly observedAt: string } | null;
  readonly processOverrides: readonly TaskProcessOverride[];
}

function agentContextId(nodeId: string): string {
  return `agent-context-${nodeId}`;
}

function readAgentContext(records: ReturnType<typeof openControlPlane>["records"], nodeId: string): StoredAgentContext {
  const value = records.getJson<unknown>(agentContextId(nodeId));
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`No durable agent context for ${nodeId}`);
  const context = value as Record<string, unknown>;
  if (Object.keys(context).sort().join(",") !== "pendingFeedback,processOverrides,processSelection,riskClass,schema" || context.schema !== "soverain/reckon-agent-context@1" ||
    (context.riskClass !== "ordinary" && context.riskClass !== "medical-administration" && context.riskClass !== "purchase" && context.riskClass !== "time-sensitive-booking") ||
    typeof context.processSelection !== "object" || context.processSelection === null || Array.isArray(context.processSelection) || !Array.isArray(context.processOverrides)) {
    throw new Error(`Durable agent context for ${nodeId} is invalid`);
  }
  if (context.pendingFeedback !== null) {
    if (typeof context.pendingFeedback !== "object" || Array.isArray(context.pendingFeedback)) throw new Error(`Durable agent context for ${nodeId} is invalid`);
    const feedback = context.pendingFeedback as Record<string, unknown>;
    if (Object.keys(feedback).sort().join(",") !== "observedAt,text" || typeof feedback.text !== "string" || feedback.text.trim() === "" ||
      typeof feedback.observedAt !== "string" || !Number.isFinite(Date.parse(feedback.observedAt))) {
      throw new Error(`Durable Feedback context for ${nodeId} is invalid`);
    }
  }
  const overrideIds = new Set<string>();
  for (const item of context.processOverrides) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) throw new Error(`Durable process overrides for ${nodeId} are invalid`);
    const override = item as Record<string, unknown>;
    if (Object.keys(override).sort().join(",") !== "instructionId,observedAt,text" || typeof override.instructionId !== "string" || override.instructionId.trim() === "" ||
      typeof override.text !== "string" || override.text.trim() === "" || typeof override.observedAt !== "string" || !Number.isFinite(Date.parse(override.observedAt)) ||
      overrideIds.has(override.instructionId)) throw new Error(`Durable process overrides for ${nodeId} are invalid`);
    overrideIds.add(override.instructionId);
  }
  const selection = context.processSelection as Record<string, unknown>;
  if (Object.keys(selection).sort().join(",") !== "contextIds,kindIds,projectId,taskId" || typeof selection.taskId !== "string" ||
    (selection.projectId !== null && typeof selection.projectId !== "string") || !Array.isArray(selection.contextIds) ||
    !selection.contextIds.every((item) => typeof item === "string") || !Array.isArray(selection.kindIds) || selection.kindIds.length === 0 ||
    !selection.kindIds.every((item) => typeof item === "string" && item.trim() !== "") || new Set(selection.kindIds).size !== selection.kindIds.length) {
    throw new Error(`Durable process selection for ${nodeId} is invalid`);
  }
  return context as unknown as StoredAgentContext;
}

export function agentContextAfterFeedback(context: StoredAgentContext, directive: ReturnType<typeof feedbackDirectiveForCard>): StoredAgentContext {
  if (directive.instructionId === undefined) {
    return { ...context, pendingFeedback: { text: directive.text, observedAt: directive.observedAt } };
  }
  const replacement = { text: directive.text, observedAt: directive.observedAt, instructionId: directive.instructionId };
  const processOverrides = [...context.processOverrides.filter((override) => override.instructionId !== replacement.instructionId), replacement]
    .sort((left, right) => left.instructionId.localeCompare(right.instructionId));
  return { ...context, processOverrides };
}

export function processContinuationNodeId(nodeId: string, proposalDigest: string): string {
  return `node-process-${createHash("sha256").update(`${nodeId}\0${proposalDigest}`, "utf8").digest("hex").slice(0, 32)}`;
}

/** {<Production process selection includes every title-derived work kind and the risk class used by action policy. ^invariant ^process-learning>} */
export function agentProcessSelection(task: Task, riskClass: AgentRiskClass): ProcessSelection {
  return {
    taskId: task.id,
    projectId: task.project,
    contextIds: [...new Set(task.tags)].sort(),
    kindIds: [...new Set([...kindsOf(task), riskClass])].sort(),
  };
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

function withDecisionService(stateDir: string, taskRoot: string): { readonly plane: ReturnType<typeof openControlPlane>; readonly decisions: DecisionService } {
  const plane = openControlPlane({ stateDir });
  const handles = new EncryptedHandleVault(plane.records);
  const browser = new PlaywrightCoreBrowserPort({ records: plane.records, resolveHandle: (handle) => handles.resolve(handle) });
  const runtime = new CodexAppServerRuntime();
  const store = openStore(taskRoot);
  const tasks = {
    complete(taskId: string, outcome: "rejected" | "verified"): void {
      const binding = plane.records.getJson<unknown>(`task-binding-${taskId}`);
      const boundId = typeof binding === "object" && binding !== null && !Array.isArray(binding) && typeof (binding as Record<string, unknown>).taskId === "string"
        ? (binding as { readonly taskId: string }).taskId
        : taskId;
      const task = readTask(store, boundId);
      if (task.completion.kind === "scalar" && task.completion.value === "1") return;
      saveTask(store, { ...task, completion: scalarCompletion("1") }, setSubject(task.id, renderCompletion(task.completion), "1", outcome));
    },
  };
  const readyRuntime = async (): Promise<void> => {
    const availability = await runtime.available();
    if (!availability.ready) throw new Error(availability.why ?? "Codex App Server is unavailable");
  };
  const resumption = {
    ready: readyRuntime,
    resume: async (nodeId: string, feedback: { readonly cardId: string; readonly text: string; readonly observedAt: string }) => {
      const context = readAgentContext(plane.records, nodeId);
      const directive = feedbackDirectiveForCard(plane.records, nodeId, feedback);
      const updatedContext = agentContextAfterFeedback(context, directive);
      /** {<Pending task Feedback and exact conflict overrides remain encrypted across every later task turn and process continuation. ^invariant ^process-learning ^privacy>} */
      plane.records.putJson(agentContextId(nodeId), updatedContext);
      return resumeProductionAgent({
        records: plane.records,
        graph: plane.graph,
        browser,
        runtime,
        nodeId,
        riskClass: context.riskClass,
        processes: plane.processes,
        processSelection: context.processSelection,
        feedback: directive,
        feedbackOverrides: updatedContext.processOverrides,
      });
    },
    continueAfterProcess: async (nodeId: string) => {
      await readyRuntime();
      const context = readAgentContext(plane.records, nodeId);
      const run = plane.graph.getRun(nodeId);
      if (run === null) throw new Error(`No persisted agent run ${nodeId}`);
      const processCard = plane.graph.latestCardForNode(nodeId);
      if (run.state !== "completed" || processCard === null || processCard.proposal.schema !== "soverain/reckon-process-patch@1") {
        throw new Error(`Run ${nodeId} is not a completed process decision`);
      }
      const nextNodeId = processContinuationNodeId(nodeId, processCard.proposal.digest);
      const next = plane.graph.getRun(nextNodeId);
      if (next !== null && next.state !== "queued" && next.state !== "researching") {
        const persisted = plane.graph.latestAgentOutcome(nextNodeId);
        if (persisted === null) throw new Error(`Persisted continuation ${nextNodeId} has no durable agent outcome`);
        return validateAgentOutcome(persisted, next.envelope);
      }
      if (plane.records.getJson<unknown>(agentContextId(nextNodeId)) === null) {
        plane.records.putJson(agentContextId(nextNodeId), context);
      } else if (digestOf(readAgentContext(plane.records, nextNodeId)) !== digestOf(context)) {
        throw new Error(`Persisted continuation ${nextNodeId} has different durable context`);
      }
      if (next !== null) {
        return resumeProductionContinuation({
          records: plane.records,
          graph: plane.graph,
          browser,
          runtime,
          nodeId: nextNodeId,
          riskClass: context.riskClass,
          processes: plane.processes,
          processSelection: context.processSelection,
          ...(context.pendingFeedback === null ? {} : { feedback: context.pendingFeedback }),
          feedbackOverrides: context.processOverrides,
        });
      }
      return runProductionAgent({
        records: plane.records,
        graph: plane.graph,
        browser,
        runtime,
        rootTaskId: run.envelope.rootTaskId,
        nodeId: nextNodeId,
        goal: run.envelope.goal,
        sourceScopes: run.envelope.sourceScopes,
        tools: run.envelope.tools,
        riskClass: context.riskClass,
        processes: plane.processes,
        processSelection: context.processSelection,
        ...(context.pendingFeedback === null ? {} : { feedback: context.pendingFeedback }),
        feedbackOverrides: context.processOverrides,
        startedAt: run.updatedAt,
      });
    },
  };
  return { plane, decisions: new DecisionService(plane, browser, tasks, resumption) };
}

async function verbAgent(options: Options, stateDir: string, taskRoot: string, argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      goal: { type: "string" },
      source: { type: "string", multiple: true },
      tool: { type: "string", multiple: true },
      risk: { type: "string" },
    },
  });
  if (positionals.length !== 1) fail("agent needs exactly one task id");
  if (values.goal === undefined || values.goal.trim() === "") fail("agent needs a cloud-safe --goal");
  const risk = values.risk ?? "ordinary";
  if (risk !== "ordinary" && risk !== "medical-administration" && risk !== "purchase" && risk !== "time-sensitive-booking") {
    fail("--risk must be ordinary, medical-administration, purchase, or time-sensitive-booking");
  }
  const tools = values.tool === undefined ? [...AGENT_TOOLS] : values.tool;
  if (tools.length === 0 || tools.some((tool) => !AGENT_TOOLS.includes(tool as AgentToolName))) {
    fail(`--tool must name one of ${AGENT_TOOLS.join(", ")}`);
  }
  const sourceScopes = [...new Set(values.source ?? ["public:web"])];
  const store = openStore(taskRoot);
  const localTaskId = resolveId(store, positionals[0]!);
  const task = readTask(store, localTaskId);
  const runtime = new CodexAppServerRuntime();
  const availability = await runtime.available();
  if (!availability.ready) fail(availability.why ?? "Codex App Server is unavailable", 1);
  const plane = openControlPlane({ stateDir });
  try {
    const rootTaskId = `task-${randomUUID()}`;
    const nodeId = `node-${randomUUID()}`;
    const processSelection = agentProcessSelection(task, risk);
    plane.records.putJson(`task-binding-${rootTaskId}`, { taskId: localTaskId });
    plane.records.putJson(agentContextId(nodeId), {
      schema: "soverain/reckon-agent-context@1",
      riskClass: risk,
      processSelection,
      pendingFeedback: null,
      processOverrides: [],
    } satisfies StoredAgentContext);
    const handles = new EncryptedHandleVault(plane.records);
    const browser = new PlaywrightCoreBrowserPort({ records: plane.records, resolveHandle: (handle) => handles.resolve(handle) });
    const outcome = await runProductionAgent({
      records: plane.records,
      graph: plane.graph,
      browser,
      runtime,
      rootTaskId,
      nodeId,
      goal: values.goal.trim(),
      sourceScopes,
      tools: tools as AgentToolName[],
      riskClass: risk,
      processes: plane.processes,
      processSelection,
    });
    if (outcome.kind === "decision-card") {
      emit(options, `${outcome.card.cardId} awaiting-decision`, outcome.card);
    } else if (outcome.kind === "missing-access") {
      emit(options, `missing access: ${outcome.finding.capability}: ${outcome.finding.reason}`, outcome.finding);
    } else {
      throw new Error("Root agent returned an internal critique outcome");
    }
    return 0;
  } finally {
    plane.close();
  }
}

function verbInbox(options: Options, stateDir: string): number {
  const plane = openControlPlane({ stateDir });
  try {
    const cards = plane.graph.awaitingDecision();
    emit(options, renderInbox(plane.graph), cards);
    return 0;
  } finally {
    plane.close();
  }
}

async function verbRespond(options: Options, stateDir: string, taskRoot: string, argv: readonly string[]): Promise<number> {
  const cardId = argv[0];
  const ruling = argv[1];
  if (cardId === undefined || (ruling !== "yes" && ruling !== "no" && ruling !== "feedback")) fail("respond needs <card> yes|no|feedback");
  const feedback = ruling === "feedback" ? argv.slice(2).join(" ").trim() : null;
  if (ruling === "feedback" && feedback === "") fail("feedback needs words for the agents");
  if (ruling !== "feedback" && argv.length > 2) fail("only feedback may carry additional words");
  const { plane, decisions } = withDecisionService(stateDir, taskRoot);
  try {
    const result = await decisions.respond(cardId, ruling, feedback);
    const resumed = result.agent?.kind === "decision-card"
      ? ` -> ${result.agent.card.cardId} awaiting-decision`
      : result.agent?.kind === "missing-access" ? ` -> missing access: ${result.agent.finding.capability}` : "";
    emit(options, `${cardId} ${result.ruling.state}${result.action === null ? "" : ` -> ${result.action.state}`}${resumed}`, result);
    return 0;
  } finally {
    plane.close();
  }
}

async function verbResume(options: Options, stateDir: string, taskRoot: string, argv: readonly string[]): Promise<number> {
  const nodeId = argv[0];
  if (nodeId === undefined || argv.length !== 1) fail("resume needs exactly one node id");
  const { plane, decisions } = withDecisionService(stateDir, taskRoot);
  try {
    const outcome = await decisions.resumeFeedback(nodeId);
    const human = "state" in outcome
      ? `${nodeId} -> ${outcome.state}`
      : outcome.kind === "decision-card"
        ? `${nodeId} -> ${outcome.card.cardId} awaiting-decision`
        : outcome.kind === "missing-access"
          ? `${nodeId} -> missing access: ${outcome.finding.capability}`
          : `${nodeId} -> critique completed`;
    emit(options, human, outcome);
    return 0;
  } finally {
    plane.close();
  }
}

async function verbDaemon(options: Options, stateDir: string, taskRoot: string, port: number): Promise<number> {
  const { plane, decisions } = withDecisionService(stateDir, taskRoot);
  const inbox = await startInboxServer({ graph: plane.graph, decisions, port });
  emit(options, inbox.url, { url: inbox.url, host: "127.0.0.1", port: Number(new URL(inbox.url).port) });
  return new Promise<number>((resolvePromise) => {
    let closing = false;
    const close = (): void => {
      if (closing) return;
      closing = true;
      void inbox.close().finally(() => { plane.close(); resolvePromise(0); });
    };
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
  });
}

function verbGrant(options: Options, stateDir: string, argv: readonly string[]): number {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      scope: { type: "string", multiple: true },
      origin: { type: "string", multiple: true },
      expires: { type: "string" },
      "max-requests": { type: "string" },
      "max-amount-minor": { type: "string" },
      currency: { type: "string" },
      yes: { type: "boolean" },
    },
  });
  const adapter = positionals[0];
  if (adapter === undefined || positionals.length !== 1) fail("grant needs exactly one adapter name");
  if (values.yes !== true) fail("grant changes standing connector authority; repeat with --yes");
  if (values.expires === undefined) fail("grant needs --expires <ISO UTC>");
  const maxRequests = Number(values["max-requests"] ?? "1");
  const maxAmountMinor = values["max-amount-minor"] === undefined ? null : Number(values["max-amount-minor"]);
  const plane = openControlPlane({ stateDir });
  try {
    const grant = plane.grants.grant({
      adapter,
      connectorScopes: values.scope ?? [],
      effectCeiling: {
        maxRequests,
        maxAmountMinor,
        currency: values.currency ?? null,
        allowedOrigins: values.origin ?? [],
      },
      grantedAt: new Date().toISOString(),
      expiresAt: values.expires,
    });
    emit(options, `${grant.adapter} granted until ${grant.expiresAt}`, grant);
    return 0;
  } finally {
    plane.close();
  }
}

// ─── entry ───────────────────────────────────────────────────────────────────

export function run(argv: readonly string[]): number | Promise<number> {
  const rest: string[] = [];
  let root = process.cwd();
  let json = false;
  let colour = true;
  let stateDir: string | null = null;
  let port = 0;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") { json = true; continue; }
    if (arg === "--no-colour" || arg === "--no-color") { colour = false; continue; }
    if (arg === "--root") { root = argv[i + 1] ?? root; i += 1; continue; }
    if (arg === "--state-dir") { stateDir = argv[i + 1] ?? stateDir; i += 1; continue; }
    if (arg === "--port") {
      const parsed = Number(argv[i + 1]);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) fail("--port must be an integer from 0 through 65535");
      port = parsed;
      i += 1;
      continue;
    }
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
  const privateState = stateDir ?? defaultReckonStateDir();
  if (verb === "inbox") return verbInbox(options, privateState);
  if (verb === "respond") return verbRespond(options, privateState, root, rest.slice(1));
  if (verb === "resume") return verbResume(options, privateState, root, rest.slice(1));
  if (verb === "daemon") return verbDaemon(options, privateState, root, port);
  if (verb === "grant") return verbGrant(options, privateState, rest.slice(1));
  if (verb === "agent") return verbAgent(options, privateState, root, rest.slice(1));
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
