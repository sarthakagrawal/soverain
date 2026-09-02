/**
 * `fleet assign` — a scope for a person (ADR-0047 Track J).
 *
 * Contract: PLAN_portrait-one-shot_20260902.rn, Track J. `fleet assign
 * "<reckon line>" --people <people.rn> --out <dir>` reads one reckon-style
 * line, resolves its one caret to a person in a people registry, and writes
 * (a) a `soverain/assignment@1` record and (b) an `approvals/FORMAT.rn`
 * shaped desk card whose payload is the literal email (To/Subject/Body).
 * `fleet assign --return <id> --deliverable <path> --out <dir>` reads that
 * record back and writes the review card his checkpoint-as-deliverable
 * semantics describe. Sending the email, and judging the deliverable, are
 * both his acts — this verb only ever writes bytes to `--out`.
 *
 * {<He named the case himself, 2026-08-28: "your employee Paula or mentee
 * John" — a scope for a person is the same primitive whether the assignee is
 * a model, an employee, or a mentee (prompts/2026-08-28-1520-per-process-
 * identity-and-checkpoint-semantics.md). ^who ^quote(sarthak) ^verbatim>}
 *
 * {<Sending is his act, never this verb's (`approvals/FORMAT.rn`: a card
 * carries the literal bytes of the act, it does not perform the act). The
 * verb writes a `.txt` payload with the literal To/Subject/Body and an
 * `act: run` card that names it; nothing in this file opens a socket, calls
 * a mail API, or touches `approvals/items.rn` — sample cards live only under
 * `--out`. ^invariant ^why>}
 *
 * {<Reckon's full grammar (`@` dates/context, `#` project, `!` priority,
 * relative-date phrases) is not reimplemented here — only what
 * `assignment@1` needs: the ONE caret that names the assignee, and an
 * optional explicit `@YYYY-MM-DD` due date. `task:` keeps the entire input
 * line verbatim regardless, so nothing he typed is lost even though only two
 * tokens are interpreted. Zero or more than one caret is a failure (exit 1),
 * not a guess, per the reckon README's own "a carrot means ASSIGNED" rule —
 * assign is one concrete realization of that generalized primitive (the
 * `person` runner), not reckon's whole `^kind` machinery. ^decision ^scope>}
 *
 * {<The checkpoint-as-deliverable clause is quoted, never paraphrased, by
 * verifying it byte-for-byte against the live prompt file at run time
 * (`readCheckpointClause`) rather than trusting a copy that could silently
 * drift from the source. `--prompts <dir>` (default "prompts") makes this
 * hermetic for tests instead of reading whatever the process's cwd happens
 * to be; the field is simply omitted when the file cannot confirm the
 * clause, rather than fabricating it. ^decision ^verbatim>}
 *
 * {<The `task:` field is written with renown's own backslash escapes
 * (`^` -> `\^`, and the two delimiter forms) applied to the raw line, never
 * to any OTHER copy of it — the escape survives reparse (`\^` becomes a
 * literal `^` again in the parsed value, per the grammar) so `--return`
 * reads the caret back correctly, while the email and review payloads (plain
 * text, never renown) always use the unescaped original. Reckon's own README
 * documents the identical hazard and the identical fix ("the caret is kept
 * in the title, escaped"). ^decision ^why>}
 *
 * {<Record reading follows `cascade.ts`'s established convention: a sequence
 * is a record iff it carries the record's own rag, and its fields are
 * `key: value` lines inside the sequence's already-rag-stripped value —
 * reused here for `person` records and for reading assign's own
 * `assignment` record back on `--return`, rather than inventing a second
 * reader for the same shape. ^decision ^record-reading>}
 *
 * {<IDs are `slug(task)`, never a clock or a counter, so a rerun of the same
 * line is idempotent (byte-identical record) and the file honours the plan's
 * "no wall-clock timestamp anywhere in the output" rule (§1). `--return`
 * looks the record up at `<out>/<id>.rn`, so the id a first run prints is the
 * handle the second run needs. ^invariant ^byte-identical>}
 *
 * {<No path argument (`--out`, `--people`, `--deliverable`, `--prompts`) is
 * ever resolved to an absolute form before being read, written, or embedded
 * in a card's `payload:` field: Node's fs calls take a relative path fine,
 * and pre-resolving would bake the machine's own absolute filesystem
 * location into a COMMITTED card — wrong the moment the repository is
 * cloned somewhere else. Every path in this file's output is exactly the
 * string the caller passed. ^invariant ^why>}
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import {
  markdownProfile,
  parseDocument,
  parseRagLexeme,
  type DocumentId,
  type RagId,
  type RenownGraph,
} from "../../packages/renown-core/src/index.ts";
import { slug, stableJson } from "./util.ts";

const USAGE = `fleet assign "<reckon line>" --people <people.rn> --out <dir> [--prompts <dir>] [--json]
fleet assign --return <assignment-id> --deliverable <path> --out <dir> [--json]

A scope for a person (ADR-0047 Track J): the caret in a reckon-style line
names an assignee in a people registry; the verb writes an assignment@1
record and an approval-desk card whose payload is the literal email.
Sending it is his act — this verb never sends anything.

  --people <file.rn>    a file of soverain/person@1 records (first form)
  --return <id>         produce the review card for a returned deliverable
  --deliverable <path>  the file the assignee sent back (with --return)
  --out <dir>           where records, cards and payloads are written (required)
  --prompts <dir>       where to verify the checkpoint clause (default: prompts)
  --json                machine-readable output
  --help                print this message
`;

const CHECKPOINT_PROMPT_FILE = "2026-08-28-1520-per-process-identity-and-checkpoint-semantics.md";
const CHECKPOINT_CLAUSE = "I have completed this task or set of tasks, and I am sending them back for review";

function readCheckpointClause(promptsDir: string): string | null {
  let text: string;
  try {
    text = readFileSync(join(promptsDir, CHECKPOINT_PROMPT_FILE), "utf8");
  } catch {
    return null;
  }
  return text.includes(CHECKPOINT_CLAUSE) ? CHECKPOINT_CLAUSE : null;
}

// ─── record reading (cascade.ts's convention) ────────────────────────────────

function ragNameOf(graph: RenownGraph, id: RagId): string | null {
  const record = graph.sequences.get(id);
  if (record === undefined) return null;
  const parsed = parseRagLexeme(record.sequence[1]);
  return parsed === null ? null : parsed.name;
}

/** `key: value` lines inside a sequence's (already rag-stripped) prose value. */
function fieldsFromValue(value: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const rawLine of value.split("\n")) {
    const line = rawLine.trim();
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim();
    if (key.length === 0 || !/^[a-zA-Z][a-zA-Z0-9-]*$/.test(key)) continue;
    fields.set(key, line.slice(colon + 1).trim());
  }
  return fields;
}

type RecordsOutcome =
  | { readonly ok: true; readonly records: readonly ReadonlyMap<string, string>[] }
  | { readonly ok: false; readonly errors: readonly string[] };

function recordsNamed(source: string, path: string, ragName: string): RecordsOutcome {
  const outcome = parseDocument(source, { documentId: path as DocumentId, profile: markdownProfile });
  if (!outcome.ok) return { ok: false, errors: outcome.diagnostics.map((d) => `${path}: ${d.code} ${d.message}`) };
  const { graph } = outcome;
  const records: ReadonlyMap<string, string>[] = [];
  for (const record of graph.sequences.values()) {
    if (record.span === null) continue; // the virtual corpus/document roots
    const [, value, ragIds] = record.sequence;
    if (!ragIds.some((id) => ragNameOf(graph, id) === ragName)) continue;
    records.push(fieldsFromValue(value));
  }
  return { ok: true, records };
}

// ─── people registry ──────────────────────────────────────────────────────────

interface Person {
  readonly id: string;
  readonly channel: string;
}

type PeopleOutcome = { readonly ok: true; readonly people: ReadonlyMap<string, Person> } | { readonly ok: false; readonly errors: readonly string[] };

function loadPeople(source: string, path: string): PeopleOutcome {
  const outcome = recordsNamed(source, path, "person");
  if (!outcome.ok) return outcome;
  const people = new Map<string, Person>();
  const errors: string[] = [];
  for (const fields of outcome.records) {
    const id = fields.get("id");
    const channel = fields.get("channel");
    if (id === undefined || channel === undefined) {
      errors.push(`${path}: a person record is missing "id:" or "channel:"`);
      continue;
    }
    people.set(id, { id, channel });
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, people };
}

// ─── reckon-line reading (the subset this verb needs; see header) ───────────

const CARET_PATTERN = /\^([a-z][a-z0-9]*(?:[-_][a-z0-9]+)*)/g;
const DUE_PATTERN = /@(\d{4}-\d{2}-\d{2})(?:\b|$)/;

function caretNames(line: string): readonly string[] {
  return [...line.matchAll(CARET_PATTERN)].map((m) => m[1] as string);
}

function dueOf(line: string): string | null {
  const match = DUE_PATTERN.exec(line);
  return match === null ? null : (match[1] as string);
}

// ─── the provenance print header (ADR-0047 §1; matches registers.ts) ────────

function printHeader(name: string, from: readonly string[], by: string): string {
  return [`{<print: ${name}`, `provenance: derived`, `from: ${from.join(", ")}`, `by: ${by}`, `^print ^derived>}`].join("\n");
}

// ─── approval-desk card (approvals/FORMAT.rn shape) ──────────────────────────

interface CardSpec {
  readonly id: string;
  readonly act: "run" | "decide";
  readonly title: string;
  readonly why: string;
  readonly after: string;
  readonly payload: string;
  readonly blocking: string;
}

function approvalItem(card: CardSpec): string {
  return [
    "{<record: approval-item",
    "schema: soverain/approval-item@1",
    `id: ${card.id}`,
    `act: ${card.act}`,
    "ready: yes",
    `title: ${card.title}`,
    `why: ${card.why}`,
    `after: ${card.after}`,
    `payload: ${card.payload}`,
    `blocking: ${card.blocking}`,
    "^approval-item>}",
  ].join("\n");
}

// ─── assignment@1 ─────────────────────────────────────────────────────────────

interface Assignment {
  readonly id: string;
  readonly task: string;
  readonly assignee: string;
  readonly channel: string;
  readonly due: string | null;
  readonly checkpointClause: string | null;
}

/**
 * Escapes renown's three grammar-special substrings (`^`, `{<`, `>}`) using
 * renown's OWN backslash escapes, so a reckon line's caret survives as DATA
 * on reparse rather than being consumed as a tag — the exact hazard the
 * reckon README documents and works around the same way ("the caret is kept
 * in the title, escaped"). Only the WRITTEN `.rn` field is escaped; every
 * other use of `task` (the email payload, the review payload) keeps the raw
 * bytes, since those are plain text, never re-parsed as renown.
 */
function escapeForSequence(text: string): string {
  return text.replace(/\{</g, "\\{<").replace(/>\}/g, "\\>}").replace(/\^/g, "\\^");
}

function assignmentDocument(a: Assignment, from: readonly string[], by: string): string {
  const fields = [
    "record: assignment",
    "schema: soverain/assignment@1",
    `id: ${a.id}`,
    `task: ${escapeForSequence(a.task)}`,
    `assignee: ${a.assignee}`,
    `channel: ${a.channel}`,
    `due: ${a.due ?? "none"}`,
  ];
  // No blank line anywhere inside the sequence (RNL01: a blank line inside
  // `{<...>}` is legal but lints as "crosses a prose-block boundary" —
  // avoided here rather than matched, even though it is a widespread
  // pre-existing pattern elsewhere in this corpus, e.g. `tasks/*.rn`.
  if (a.checkpointClause !== null) fields.push(`checkpoint-as-deliverable: "${a.checkpointClause}"`);
  const body = `{<${fields.join("\n")}\n^assignment>}`;
  return ["#!renown/1.1", `# Assignment — ${a.assignee}`, "", printHeader(`assignment-${a.id}`, from, by), "", body, ""].join("\n");
}

function emailPayload(a: Assignment, address: string): string {
  const lines = [`To: ${address}`, `Subject: Assignment: ${a.task}`, "Body:", a.task, "", `Due: ${a.due ?? "no due date"}`];
  if (a.checkpointClause !== null) lines.push("", `When done, reply with your checkpoint: "${a.checkpointClause}"`);
  lines.push("");
  return lines.join("\n");
}

function reviewPayload(assignee: string, task: string, deliverablePath: string, deliverableText: string, checkpointClause: string | null): string {
  const lines = [
    `Deliverable from: ${assignee}`,
    `Task: ${task}`,
    ...(checkpointClause === null ? [] : [`Checkpoint: "${checkpointClause}"`]),
    `Deliverable path: ${deliverablePath}`,
    "---",
    deliverableText,
    "---",
    "Decide: accept | request changes",
  ];
  return `${lines.join("\n")}\n`;
}

// ─── CLI ──────────────────────────────────────────────────────────────────────

interface Values {
  readonly people?: string;
  readonly out?: string;
  readonly prompts?: string;
  readonly json?: boolean;
  readonly help?: boolean;
  readonly return?: string;
  readonly deliverable?: string;
}

function fail(message: string): number {
  process.stderr.write(`fleet assign: ${message}\n`);
  return 2;
}

function findingFailure(message: string): number {
  process.stderr.write(`fleet assign: ${message}\n`);
  return 1;
}

async function runReturn(assignmentId: string, values: Values, outDir: string, argv: readonly string[]): Promise<number> {
  if (values.deliverable === undefined) return fail(`--deliverable <path> is required with --return\n${USAGE}`);

  const recordPath = join(outDir, `${assignmentId}.rn`);
  if (!existsSync(recordPath)) return findingFailure(`no assignment '${assignmentId}' at ${recordPath}`);

  const recordSource = readFileSync(recordPath, "utf8");
  const outcome = recordsNamed(recordSource, recordPath, "assignment");
  if (!outcome.ok || outcome.records.length === 0) return findingFailure(`${recordPath} is not a readable assignment@1 record`);
  const fields = outcome.records[0] as ReadonlyMap<string, string>;
  const task = fields.get("task") ?? "";
  const assignee = fields.get("assignee") ?? assignmentId;

  let deliverableText: string;
  try {
    deliverableText = readFileSync(values.deliverable, "utf8");
  } catch (error) {
    return fail(`cannot read ${values.deliverable}: ${error instanceof Error ? error.message : String(error)}`);
  }

  const checkpointClause = readCheckpointClause(values.prompts ?? "prompts");
  const by = `fleet assign ${argv.join(" ")}`;

  const payloadText = reviewPayload(assignee, task, values.deliverable, deliverableText, checkpointClause);
  const payloadPath = join(outDir, "payloads", `${assignmentId}-review.txt`);
  writeFileSync(payloadPath, payloadText, "utf8");

  const card = approvalItem({
    id: `assign-${assignmentId}-review`,
    act: "decide",
    title: `Review ${assignee}'s returned work on "${escapeForSequence(task)}"`,
    why: "only he can judge whether the deliverable satisfies the task's intent",
    after: "the assignment is marked accepted or sent back for revision",
    payload: payloadPath,
    blocking: "nothing",
  });
  const cardText = [
    "#!renown/1.1",
    `# Approval — review ${assignee}'s deliverable`,
    "",
    printHeader(`assign-${assignmentId}-review-card`, [recordPath, values.deliverable], by),
    "",
    card,
    "",
  ].join("\n");
  const cardPath = join(outDir, `${assignmentId}-review-card.rn`);
  writeFileSync(cardPath, cardText, "utf8");

  const result = { ok: true, id: assignmentId, assignee, task, cardPath, payloadPath };
  if (values.json === true) process.stdout.write(stableJson(result));
  else process.stdout.write(`review card for ${assignee}'s return on "${task}"; wrote ${cardPath}, ${payloadPath}\n`);
  return 0;
}

export async function run(argv: readonly string[]): Promise<number> {
  let values: Values;
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        people: { type: "string" },
        out: { type: "string" },
        prompts: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
        return: { type: "string" },
        deliverable: { type: "string" },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    return fail(error instanceof Error ? error.message : "could not parse arguments");
  }

  if (values.help === true) {
    process.stdout.write(USAGE);
    return 0;
  }

  if (values.out === undefined) return fail(`--out <dir> is required\n${USAGE}`);
  const outDir = values.out;
  mkdirSync(outDir, { recursive: true });
  mkdirSync(join(outDir, "payloads"), { recursive: true });

  if (values.return !== undefined) return runReturn(values.return, values, outDir, argv);

  const [line, ...extra] = positionals;
  if (line === undefined) return fail(`needs a "<reckon line>" operand\n${USAGE}`);
  if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);
  if (values.people === undefined) return fail(`--people <people.rn> is required\n${USAGE}`);

  let peopleSource: string;
  try {
    peopleSource = readFileSync(values.people, "utf8");
  } catch (error) {
    return fail(`cannot read ${values.people}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const peopleOutcome = loadPeople(peopleSource, values.people);
  if (!peopleOutcome.ok) return fail(peopleOutcome.errors.join("\n"));

  const names = caretNames(line);
  if (names.length === 0) return findingFailure("no ^person found in the reckon line");
  if (names.length > 1) return findingFailure(`ambiguous — ${String(names.length)} carets found (${names.join(", ")}); assign expects exactly one`);
  const assigneeId = names[0] as string;
  const person = peopleOutcome.people.get(assigneeId);
  if (person === undefined) return findingFailure(`no person '${assigneeId}' in ${values.people}`);

  const task = line.trim();
  const id = slug(task);
  const due = dueOf(line);
  const checkpointClause = readCheckpointClause(values.prompts ?? "prompts");
  const assignment: Assignment = { id, task, assignee: person.id, channel: person.channel, due, checkpointClause };

  const by = `fleet assign ${argv.join(" ")}`;
  const recordText = assignmentDocument(assignment, [values.people], by);
  const recordPath = join(outDir, `${id}.rn`);
  writeFileSync(recordPath, recordText, "utf8");

  const colon = person.channel.indexOf(":");
  const channelKind = colon === -1 ? person.channel : person.channel.slice(0, colon);
  const address = colon === -1 ? person.channel : person.channel.slice(colon + 1);
  const payloadText = emailPayload(assignment, address);
  const payloadPath = join(outDir, "payloads", `${id}-email.txt`);
  writeFileSync(payloadPath, payloadText, "utf8");

  const card = approvalItem({
    id: `assign-${id}`,
    act: "run",
    title: `Send the assignment ${channelKind === "email" ? "email" : "message"} to ${person.id}`,
    why: "sending on his behalf is his act, never the verb's",
    after: `${person.id} has the task and can return a deliverable`,
    payload: payloadPath,
    blocking: "nothing",
  });
  const cardText = [
    "#!renown/1.1",
    `# Approval — send the assignment to ${person.id}`,
    "",
    printHeader(`assign-${id}-card`, [values.people], by),
    "",
    card,
    "",
  ].join("\n");
  const cardPath = join(outDir, `${id}-card.rn`);
  writeFileSync(cardPath, cardText, "utf8");

  const result = { ok: true, id, assignee: person.id, channel: person.channel, due, recordPath, cardPath, payloadPath };
  if (values.json === true) process.stdout.write(stableJson(result));
  else process.stdout.write(`assigned "${task}" to ${person.id} (${person.channel}); wrote ${recordPath}, ${cardPath}, ${payloadPath}\n`);
  return 0;
}
