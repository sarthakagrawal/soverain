/**
 * `@soverain/reckon` — how a task looks, in one place.
 *
 * {<Both front ends render the same task the same way, because they are the
 * same product seen twice. `src/cli.ts` and `src/repl.ts` each used to own a
 * private `line` of their own; one of them would eventually drift, and a
 * column that means one thing in `reckon list` and another in the REPL is
 * worse than no column. The functions here are pure and hold no colour — the
 * REPL adds emphasis around them, never inside them. ^decision ^one-renderer>}
 *
 * {<One thing needs colour INSIDE a line — the `^kind` marker in a title — and
 * the rule survives it because the colour is INJECTED: `LineOptions.emphasis`
 * is a function the caller supplies and identity when nobody does. No escape
 * code is written here. See the note on the field. ^consequence ^emphasis-is-injected>}
 */
import {
  READY,
  completionPoint,
  isDone,
  scalarCompletion,
  type Completion,
  type Task,
  type Wait,
} from "./model.js";
import { kindMarks } from "./kinds.js";
import type { Sort } from "./query.js";
import { SLUG_BUDGET } from "./subject.js";

/** Today, ISO, UTC — the date every record is stamped and every shorthand resolves against. */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function renderCompletion(completion: Completion): string {
  if (completion.kind === "scalar") return completion.value;
  const open = completion.lowerClosed ? "[" : "(";
  const close = completion.upperClosed ? "]" : ")";
  return `${open}${completion.lower},${completion.upper}${close}`;
}

/**
 * {<An interval is written the way it was typed — `[0,0.5)` — and never
 * collapsed to its midpoint for display. The claim is the record, so the claim
 * is what a list shows. There is no second, pictorial rendering of the same
 * number beside it: a ten-cell bar drawn from the midpoint said `----------`
 * next to `0` on every open task, which is one column of noise per row for a
 * fact the row already stated. ^invariant ^interval-shown-whole ^no-bar>}
 */
export function parseCompletion(raw: string): Completion {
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

/**
 * {<Priority is shown as a bang run, not a number: `!!!` for urgent down to a
 * blank for unset. A list is scanned, not read, and three glyphs in a fixed
 * column sort themselves by eye where `0.95` and `0.8` do not. The record
 * keeps the decimal — this is the reading, not the value. ^decision ^prio-as-bangs>}
 */
function bangs(priority: string | null): string {
  if (priority === null) return "   ";
  const value = Number(priority);
  if (!Number.isFinite(value)) return "   ";
  if (value >= 0.9) return "!!!";
  if (value >= 0.7) return "!! ";
  if (value >= 0.4) return "!  ";
  return "   ";
}

export interface LineOptions {
  /** Show the id column. Off in lists, on wherever one record is the subject. */
  readonly id?: boolean;
  /** What the task is waiting for, when the caller has worked it out. */
  readonly wait?: Wait;
  /**
   * {<The project column is padded to the widest project ON SCREEN, and that
   * width is the CALLER's to work out, exactly as the filter menu's count
   * column already is. `taskLine` sees one task and cannot know how wide the
   * column has to be; a renderer that read the whole list to draw one row
   * would need the list passed to it on every call and would be pure in name
   * only. Absent, the cell is its own width — which is what a single-record
   * view (`show`, a confirmation line) actually wants.
   * ^decision ^the-caller-owns-the-column-width>}
   */
  readonly projectWidth?: number;
  /**
   * Whether the row says its own due date. Off when a heading above it already
   * did — see `dueHeadings`.
   */
  readonly due?: boolean;
  /**
   * {<How a `^kind` marker inside the title is emphasised, INJECTED rather than
   * imported, and identity by default. A coloured word inside a title is the
   * first thing this module has ever needed colour for, and `^one-renderer`
   * above is the reason it must not simply reach for an escape: both front ends
   * share these functions and `reckon list | cat` must stay plain text. So the
   * split is by question — `format.ts` decides WHAT is a kind and where it
   * sits, `repl.ts` decides what a kind LOOKS like, and `cli.ts` says nothing
   * and gets the same characters it got before.
   * ^decision ^inject-the-emphasis-do-not-import-the-colour>}
   */
  readonly emphasis?: (text: string) => string;
}

/**
 * {<The emphasis is applied over the marker's OFFSETS, never by finding the
 * word again in the title. `^buy the thing people buy twice` has two `buy`s and
 * only one of them was marked; a highlight on the wrong one is a lie about what
 * the record says, and it is exactly the failure that keeping the caret in the
 * sentence was meant to prevent. ^invariant ^emphasise-the-marker-not-the-word>}
 */
function emphasize(title: string, emphasis: (text: string) => string): string {
  const marks = kindMarks(title);
  if (marks.length === 0) return title;
  let out = "";
  let at = 0;
  for (const mark of marks) {
    out += title.slice(at, mark.start) + emphasis(title.slice(mark.start, mark.end));
    at = mark.end;
  }
  return out + title.slice(at);
}

/**
 * {<Every state a task can be in is one glyph in the box that already exists,
 * not a new column: `[ ]` untouched, `[/]` under way, `[x]` done, `[~]` asleep
 * until a date, `[>]` waiting on the task in front of it. The box is the first
 * thing the eye lands on and it is already the answer to "what is the state of
 * this" — a second state column beside it would be a second place to look for
 * one fact. Every glyph is one cell wide, which is what `clip` and
 * `eraseBlock` are built on. ^decision ^the-box-holds-the-state>}
 *
 * {<`[/]` is what makes Enter legible on a laddered task: pressing it moves
 * something visible on the very first rung, where a box that stayed `[ ]` until
 * the task was finished would read as a key that did nothing.
 * ^consequence ^enter-advances-the-task>}
 */
function mark(task: Task, wait: Wait): string {
  if (isDone(task.completion)) return "x";
  if (wait.kind === "deferred") return "~";
  if (wait.kind === "after") return ">";
  return completionPoint(task.completion) > 0 ? "/" : " ";
}

/** What the task is waiting for, said in the fewest words that name it. */
function waitNote(wait: Wait): string {
  if (wait.kind === "deferred") return `  until ${wait.until}`;
  if (wait.kind === "after") return `  after ${wait.id}`;
  return "";
}

/**
 * {<The COMPLETION NUMBER has left the line, and the project stands in its
 * column. The box beside it already answers "what state is this in", which is
 * the only thing the number was being scanned for; the project answers "which
 * of my things is this", which nothing on the line answered at all — it was a
 * `#tail` competing with the due date for the eye at the far right. A column
 * needs no sigil to say what it is, so the hash goes with the number.
 * ^decision ^the-project-takes-the-middle>}
 *
 * {<The cost, stated rather than discovered: a laddered task at 0.25 and one
 * at 0.75 both draw `[/]`, and the line no longer tells them apart. The value
 * is still ON the record, in `reckon show`, in `s` on a row, in `reckon log`
 * and in `--json` — but a person who wants the rung now has to ask for it. That
 * is the trade: the rung is a number you check, not a number you scan.
 * ^consequence ^the-number-leaves-the-line>}
 */
function projectCell(task: Task, options: LineOptions): string {
  const name = task.project ?? "";
  const width = options.projectWidth ?? [...name].length;
  return width === 0 ? "" : `${name.padEnd(width)} `;
}

/**
 * {<Contexts are drawn in PARENTHESES — `(garage, weekend)` — and not as
 * `^garage ^weekend`. Two reasons, and the second is the load-bearing one.
 * English already spends parentheses on exactly this: information that
 * modifies the sentence without being the thing the sentence is about. And in
 * renown, `^name` means "a rag follows"; a reader who sees `^garage` on a
 * reckon line and `^garage` in a renown document is entitled to think they are
 * the same construct — which is a claim reckon is about to stop being able to
 * honour. `@garage` remains the way a context is TYPED and the record keeps
 * plain rags: this is a reading, not a re-encoding.
 * ^decision ^contexts-in-parentheses ^one-sigil-one-meaning>}
 */
function contexts(task: Task): string {
  return task.tags.length === 0 ? "" : `  (${task.tags.join(", ")})`;
}

/**
 * {<Due-date headings follow the SORT, never the filter. Under `due` and the
 * default `due-then-priority` the date is the primary key, so every run of
 * rows sharing a date is contiguous and a heading over it is true. Under
 * `priority` it is not: the dates interleave, and a heading would either
 * repeat every second row or lie about what sits beneath it. A heading is a
 * claim that the rows below it share something, and only the sort can make
 * that claim good. ^ruling ^headings-follow-the-sort>}
 */
export function dueHeadings(sort: Sort): boolean {
  return sort === "due" || sort === "due-then-priority";
}

/**
 * The heading a task belongs under. Undated tasks get a named group of their
 * own rather than being left unlabelled at the bottom — an unlabelled run
 * under a dated heading reads as belonging to it.
 */
export function dueHeading(task: Task): string {
  return task.due === null ? "no due date" : `due ${task.due}`;
}

/**
 * {<The id is OFF by default, because it is a lookup key and not reading
 * material. `slugify` derives it from the title, so a list that prints both
 * prints `call-ma   call ma` on every short task — the same words twice, and
 * the eye has to check each pair before believing they are one row and not
 * two. A list already names its rows by number; the id belongs where a single
 * record is the subject (`show`, and the confirmation after a write) or where
 * it was asked for (`reckon list --ids`, `/ids`). ^decision ^id-behind-a-flag>}
 */
export function taskLine(task: Task, options: LineOptions = {}): string {
  const wait = options.wait ?? READY;
  const due = task.due === null || options.due === false ? "" : `  due ${task.due}`;
  const kind = task.kind === "decision" ? "  [decision]" : "";
  const ruled = task.kind === "decision" && task.answer === null ? "  (unanswered)" : "";
  const id = options.id === true ? `${task.id.padEnd(28)} ` : "";
  const title = emphasize(task.title, options.emphasis ?? ((text) => text));
  return `[${mark(task, wait)}] ${bangs(task.priority)} ${projectCell(task, options)}${id}${title}${kind}${ruled}${due}${waitNote(wait)}${contexts(task)}`;
}

/**
 * The id a title becomes: the slug, which is also what `renown query` will name.
 *
 * {<The slug is cut at a WORD boundary, not at the budget's exact character.
 * `get-eye-appointment-and-photo-sensitive` is a name; `get-eye-appointment-and-photo-sensiti`
 * is a typo that will be read as one for as long as the record exists. The
 * hard cut is kept only for the case where honouring the boundary would throw
 * away more than half the name. ^decision ^cut-the-slug-on-a-word>}
 *
 * {<The budget is `SLUG_BUDGET`, which `src/subject.ts` DERIVES from Writ's
 * 72-character subject pin. The title itself is never truncated — it goes onto
 * the record whole. It is the id, and only the id, that a commit subject has
 * to carry. ^invariant ^cap-the-id-not-the-title>}
 */
export function slugify(title: string, budget: number = SLUG_BUDGET): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug === "") return `task-${String(Date.now())}`;
  if (slug.length <= budget) return slug;
  const boundary = slug.slice(0, budget + 1).lastIndexOf("-");
  const cut = boundary >= Math.floor(budget / 2) ? slug.slice(0, boundary) : slug.slice(0, budget);
  return cut.replace(/-+$/, "");
}
