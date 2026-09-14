/**
 * `reckon` — the REPL. The second of exactly two modules that touch the
 * terminal, and the only one that touches raw mode.
 *
 * {<The shape is a REPL, not a full-screen app: the alternate screen buffer is
 * never entered, so every task opened and every ruling made stays in the
 * terminal's scrollback where the rest of a working session already lives. A
 * to-do tool that erases its own transcript on exit is a tool you cannot grep
 * afterwards. What redraws is a fixed block at the bottom — the list, the
 * prompt, the rag strip — and the transcript scrolls above it untouched.
 * ^decision ^repl-not-fullscreen>}
 *
 * {<The caret is drawn INSIDE the block with reverse video rather than by
 * parking the terminal's real cursor. Parking the cursor would mean computing
 * a row offset back up through a block whose height changes with the task
 * list, and getting that arithmetic wrong corrupts the user's scrollback
 * rather than merely looking odd. Reverse video is one escape pair, needs no
 * arithmetic, and lets the erase routine always assume the cursor sits on the
 * block's last line. ^decision ^inline-caret>}
 *
 * {<Every keystroke redraws the whole block, and the block is capped to the
 * terminal's height. Redrawing everything is not thrift, but a block redraw is
 * one write of a few kilobytes and the alternative — tracking which line
 * changed — is the class of bug that shows a stale due date next to a fresh
 * title. The cap is what keeps the erase honest: lines that scrolled off
 * cannot be erased, so the block must never be taller than the screen.
 * ^constraint ^redraw-whole-block>}
 */
import {
  READY,
  ReckonError,
  completionPoint,
  isDone,
  scalarCompletion,
  waitStates,
  type Task,
  type Wait,
} from "./model.js";
import {
  EMPTY,
  TITLE_FOCUS,
  applyKey,
  draft,
  errors,
  fieldsOf,
  parseInline,
  preview,
  view,
  type Composer,
  type ComposerView,
  type FieldKey,
  type FieldView,
  type Key,
} from "./compose.js";
import {
  dueHeading,
  dueHeadings,
  parseCompletion,
  renderCompletion,
  slugify,
  taskLine,
  todayIso,
} from "./format.js";
import { kindsIn } from "./kinds.js";
import {
  assignmentRelativePath,
  newAssignment,
  readAssignment,
  saveAssignment,
  seedVocabulary,
  unassigned,
} from "./assign.js";
import {
  NOTHING_CHOSEN,
  anyChosen,
  filterOf,
  firstOption,
  imprint,
  menuItems,
  registerFacet,
  showsWaiting,
  sortOf,
  step,
  summary,
  toggle,
  type Chosen,
  type MenuItem,
} from "./filters.js";
import { completionHistory } from "./history.js";
import {
  hasSavedList,
  listAllSavedLists,
  newSavedList,
  savedListFacet,
  saveSavedList,
  type SavedList,
} from "./lists.js";
import { RunQueue, outcomeLines } from "./queue.js";
import { doneSubject, editSubject, openSubject, ruleSubject, setSubject } from "./subject.js";
import { NO_FILTER, select, type Filter } from "./query.js";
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

// ─── ansi ────────────────────────────────────────────────────────────────────

interface Paint {
  readonly dim: (text: string) => string;
  readonly bold: (text: string) => string;
  readonly reverse: (text: string) => string;
  readonly red: (text: string) => string;
  readonly green: (text: string) => string;
  readonly cyan: (text: string) => string;
}

const PLAIN: Paint = {
  dim: (t) => t,
  bold: (t) => t,
  reverse: (t) => t,
  red: (t) => t,
  green: (t) => t,
  cyan: (t) => t,
};

const COLOUR: Paint = {
  dim: (t) => `\x1b[2m${t}\x1b[22m`,
  bold: (t) => `\x1b[1m${t}\x1b[22m`,
  reverse: (t) => `\x1b[7m${t}\x1b[27m`,
  red: (t) => `\x1b[31m${t}\x1b[39m`,
  green: (t) => `\x1b[32m${t}\x1b[39m`,
  cyan: (t) => `\x1b[36m${t}\x1b[39m`,
};

/** Erase a block of `height` lines, assuming the cursor sits on its last line. */
function eraseBlock(height: number): string {
  if (height <= 0) return "";
  let out = "\r\x1b[2K";
  for (let i = 1; i < height; i += 1) out += "\x1b[1A\r\x1b[2K";
  return out;
}

// ─── keys ────────────────────────────────────────────────────────────────────

export type ReplKey =
  | Key
  | { readonly kind: "enter" }
  | { readonly kind: "up" }
  | { readonly kind: "down" }
  /**
   * {<Ctrl-F opens the filters from ANYWHERE, including the prompt and an empty
   * list. It used to be `f` in list mode only, which meant the menu was two
   * keystrokes behind a mode you had to know existed — and unreachable at the
   * moment you most want it, when a filter has already emptied the list.
   * A control chord is the one thing that can mean "filters" while a plain `f`
   * still has to mean the letter f. ^decision ^filters-are-one-key-away>}
   */
  | { readonly kind: "filter" }
  | { readonly kind: "interrupt" }
  | { readonly kind: "eof" };

/**
 * {<Decoding is a small hand-rolled state machine over the chunk rather than a
 * library, because reckon's dependency governance means a keypress parser is a
 * governed dependency and this one is forty lines. It covers what a terminal
 * actually sends for the keys the composer names, and treats anything else
 * beginning with ESC as a bare Escape rather than leaking `[B` into the title.
 * ^constraint ^hand-rolled-keys>}
 */
export function decodeKeys(chunk: string): readonly ReplKey[] {
  const keys: ReplKey[] = [];
  const chars = [...chunk];
  let i = 0;

  while (i < chars.length) {
    const ch = chars[i] ?? "";
    const code = ch.codePointAt(0) ?? 0;

    if (ch === "\x1b") {
      const rest = chars.slice(i + 1).join("");
      if (rest === "") { keys.push({ kind: "escape" }); i += 1; continue; }
      const sequence = /^\[(\d*)([A-Z~])/.exec(rest) ?? /^\[(\d*)(Z)/.exec(rest);
      if (sequence === null) { keys.push({ kind: "escape" }); i += 1; continue; }
      const [matched, digits, final] = sequence;
      i += 1 + (matched?.length ?? 0);
      switch (final) {
        case "A": keys.push({ kind: "up" }); break;
        case "B": keys.push({ kind: "down" }); break;
        case "C": keys.push({ kind: "right" }); break;
        case "D": keys.push({ kind: "left" }); break;
        case "H": keys.push({ kind: "home" }); break;
        case "F": keys.push({ kind: "end" }); break;
        case "Z": keys.push({ kind: "shift-tab" }); break;
        case "~":
          if (digits === "3") keys.push({ kind: "delete" });
          else if (digits === "1" || digits === "7") keys.push({ kind: "home" });
          else if (digits === "4" || digits === "8") keys.push({ kind: "end" });
          break;
        default: break;
      }
      continue;
    }

    i += 1;
    if (ch === "\r" || ch === "\n") { keys.push({ kind: "enter" }); continue; }
    if (ch === "\t") { keys.push({ kind: "tab" }); continue; }
    if (code === 0x7f || code === 0x08) { keys.push({ kind: "backspace" }); continue; }
    if (code === 0x03) { keys.push({ kind: "interrupt" }); continue; }
    if (code === 0x04) { keys.push({ kind: "eof" }); continue; }
    if (code === 0x01) { keys.push({ kind: "home" }); continue; }
    if (code === 0x05) { keys.push({ kind: "end" }); continue; }
    if (code === 0x06) { keys.push({ kind: "filter" }); continue; }
    if (code === 0x15) { keys.push({ kind: "kill-line" }); continue; }
    if (code === 0x17) { keys.push({ kind: "kill-word" }); continue; }
    if (code < 0x20) continue;
    keys.push({ kind: "char", text: ch });
  }

  return keys;
}

// ─── the drawn block ─────────────────────────────────────────────────────────

export interface ListRow {
  readonly kind: "task";
  /** The printed row number. Headings take none — see `^rows-and-headings`. */
  readonly index: number;
  readonly task: Task;
  /** What the task is waiting for; absent reads as ready. */
  readonly wait?: Wait;
}

/** A due-date heading. It names the run of rows beneath it and nothing else. */
export interface HeadingRow {
  readonly kind: "heading";
  readonly label: string;
}

/**
 * {<The list is a list of ROWS AND HEADINGS, and it wears the same shape the
 * filter menu already wears: a `kind` discriminant, group rows that hold no
 * selection, and one `windowAt` over the whole sequence. Inventing a second
 * heading mechanism beside `MenuItem`'s would mean two answers to "what is a
 * row that cannot be selected", and the second one would be the one that
 * forgot about the window arithmetic. ^constraint ^rows-and-headings>}
 *
 * {<The cursor is unaffected, and deliberately so: `selected` counts TASKS,
 * not rows, so stepping over it skips headings by construction. The menu needs
 * `step()` because its cursor IS a row index; here the number the person reads
 * off the line is the ordinal the keys move through, and there is no ordinal
 * for a heading to occupy. ^decision ^the-cursor-counts-tasks-not-rows>}
 */
export type Row = ListRow | HeadingRow;

/**
 * The `room`-tall window over `rows` starting at `from`, carrying the heading
 * its first row belongs under.
 *
 * {<A window that opens in the MIDDLE of a run would show rows whose date is
 * on a heading that has scrolled off — and since a headed row no longer says
 * its own date, those rows would be undated on screen entirely. Scrolling must
 * not be able to delete a fact. The heading is carried down at the cost of the
 * window's last row, because the alternative is a block one line taller than
 * `eraseBlock` was told about. ^invariant ^a-heading-follows-its-run-down>}
 */
export function withHeading(
  rows: readonly Row[],
  from: number,
  room: number,
): readonly Row[] {
  const first = rows[from];
  if (from === 0 || room <= 1 || first === undefined || first.kind !== "task") {
    return rows.slice(from, from + room);
  }
  for (let at = from - 1; at >= 0; at -= 1) {
    const row = rows[at];
    if (row?.kind === "heading") return [row, ...rows.slice(from, from + room - 1)];
  }
  return rows.slice(from, from + room);
}

/**
 * Interleave due-date headings into a sorted list.
 *
 * {<A heading is emitted whenever the date CHANGES from the row above, which
 * is a claim about a contiguous run and never about the whole list. It has to
 * be the run and not the date, because `^done-sinks-in-every-order` can put a
 * finished task with an old date below a later one: two runs, two headings,
 * both true. A heading keyed on the date alone would either lie about what
 * sits under it or silently drop the second run's label.
 * ^invariant ^a-heading-names-the-run-beneath-it>}
 */
export function rowsOf(
  tasks: readonly Task[],
  waits: ReadonlyMap<string, Wait>,
  headed: boolean,
): readonly Row[] {
  const rows: Row[] = [];
  let heading: string | null = null;
  tasks.forEach((task, index) => {
    if (headed) {
      const label = dueHeading(task);
      if (label !== heading) {
        rows.push({ kind: "heading", label });
        heading = label;
      }
    }
    rows.push({ kind: "task", index: index + 1, task, wait: waits.get(task.id) ?? READY });
  });
  return rows;
}

/**
 * {<The REPL has three modes and exactly one of them owns the arrow keys at a
 * time: `compose` types, `list` walks the tasks, `filter` walks the menu. The
 * arrows used to replay the command history, which is the shell's job and not
 * a to-do tool's — the list is the thing on screen, so the list is what the
 * key that means "up" should move through. Nothing is lost: what you typed is
 * a record in `tasks/` a keystroke after you typed it. ^decision ^arrows-move-the-list>}
 */
/**
 * {<`assign` is the fourth mode and the only one that is not a place you can
 * navigate to: it is ENTERED by the tool, when a title names a kind that has no
 * brief behind it, and left as soon as that kind has been answered or declined.
 * The other three are chosen; this one is asked. That is why it owns every key
 * while it is up — there is nowhere else to be until the question is settled.
 * ^decision ^assign-is-asked-not-chosen>}
 */
/**
 * {<`naming` is a fifth mode, entered only from `list` by pressing `S` — it is
 * CHOSEN, the way `filter` is, not asked the way `assign` is. It borrows the
 * same "lend the composer out as a bare text buffer" trick `assign` already
 * uses (`^the-ask-borrows-the-composer`), because a name is exactly the kind
 * of one-line text `assign`'s ask already knows how to collect, and a second,
 * private text buffer would be the same code again with fewer tests behind
 * it. ^decision ^naming-borrows-the-composer>}
 */
export type Mode = "compose" | "list" | "filter" | "assign" | "naming";

/**
 * The question a new kind asks, once.
 *
 * {<The ask fires on the KIND, not on the task: the second `^buy` task never
 * asks again, because a document already stands behind `buy`. That is what
 * makes the caret cheap enough to type — the cost is paid the first time and
 * the standing brief is the payoff. A caret that interrogated you on every task
 * would be a caret you stopped typing. ^decision ^ask-once-per-kind>}
 */
export interface AskView {
  /** The kind being asked about. */
  readonly kind: string;
  /** What has been typed for it so far. */
  readonly text: string;
  readonly caret: number;
  /** How many kinds are still to be asked about, this one included. */
  readonly left: number;
}

/** What has been typed for a new saved list's name, while `mode` is `naming`. */
export interface NamingView {
  readonly text: string;
  readonly caret: number;
  /** How many tasks would be filed under this name. */
  readonly count: number;
}

/**
 * The staged overview: what `A` has collected, said in the fewest words that
 * still answer "is what's on screen already in there" and "how much is
 * there, all told". `null` when nothing has been staged this session, so a
 * person who never presses `A` never sees a line about it.
 */
export interface StagedView {
  /** How many of the tasks currently on screen are already staged. */
  readonly inView: number;
  readonly total: number;
  /** Rags across every staged task, most-common first. */
  readonly tags: readonly { readonly tag: string; readonly count: number }[];
}

export interface MenuView {
  /** Already windowed to what fits; `at` indexes into THIS slice. */
  readonly items: readonly MenuItem[];
  readonly at: number;
  readonly above: boolean;
  readonly below: boolean;
}

export interface Screen {
  readonly rows: readonly Row[];
  readonly composer: ComposerView;
  readonly message: string | null;
  readonly showDone: boolean;
  readonly showIds: boolean;
  readonly total: number;
  readonly mode: Mode;
  /** The printed row number the list cursor sits on, or null when it is elsewhere. */
  readonly selected: number | null;
  readonly menu: MenuView | null;
  /** Active filters, said in words, for the line under the list. */
  readonly filters: readonly string[];
  /** How many tasks the wait filter is holding back. */
  readonly asleep: number;
  /**
   * {<Runs in flight, said out loud. A queue you cannot see is
   * indistinguishable from a tool that ignored you — and since a run is
   * detached and can take minutes, the count line is the only place the
   * session says work is happening. ^invariant ^say-what-is-hiding-things>}
   */
  readonly queued: number;
  /** How many records on disk the reader could not read — never a silent omission. */
  readonly unreadable: number;
  /** The id being re-edited, when the composer holds an existing record. */
  readonly editing: string | null;
  /** Whether the rows carry due-date headings — the sort decides, not the filter. */
  readonly headed: boolean;
  /** The new kind being asked about, when the tool is in `assign` mode. */
  readonly asking: AskView | null;
  /** The name being typed for a new saved list, when the tool is in `naming` mode. */
  readonly naming: NamingView | null;
  /** What `A` has collected so far this session — `null` until the first press. */
  readonly staged: StagedView | null;
}

const RULE = "─";

/** The SGR escapes `Paint` emits — the only escapes that reach a rendered line. */
const SGR = /\x1b\[[0-9;]*m/;

/** The columns a line will occupy, ignoring the escapes that colour it. */
export function visibleWidth(text: string): number {
  return [...text.replace(new RegExp(SGR.source, "g"), "")].length;
}

/**
 * {<Every line the block draws is CLIPPED to the terminal's width, because a
 * line that wraps costs two physical rows while `eraseBlock` — which walks up
 * one row per line it was handed — erases one. The rows it cannot reach
 * survive into the next redraw, so the block grows a stale copy of every wide
 * row on every keystroke, which is exactly what a long task id and a due date
 * on the same line produce. Clipping is what makes the block's height in lines
 * equal its height in rows, which is the assumption the erase is built on.
 * ^invariant ^clip-to-width>}
 */
export function clip(text: string, width: number): string {
  if (width <= 0) return "";
  if (visibleWidth(text) <= width) return text;
  const room = width > 1 ? width - 1 : width;
  const escape = new RegExp(SGR.source, "y");
  let out = "";
  let seen = 0;
  let styled = false;
  let at = 0;
  while (at < text.length && seen < room) {
    escape.lastIndex = at;
    const matched = escape.exec(text);
    if (matched !== null) {
      out += matched[0];
      styled = true;
      at = escape.lastIndex;
      continue;
    }
    const ch = String.fromCodePoint(text.codePointAt(at) ?? 0);
    out += ch;
    at += ch.length;
    seen += 1;
  }
  return `${out}${styled ? "\x1b[0m" : ""}${width > 1 ? "…" : ""}`;
}

function caretInto(text: string, caret: number, paint: Paint): string {
  const chars = [...text];
  const at = Math.max(0, Math.min(chars.length, caret));
  const under = chars[at] ?? " ";
  return chars.slice(0, at).join("") + paint.reverse(under) + chars.slice(at + 1).join("");
}

/**
 * {<A buffer wider than its cell SCROLLS under the caret rather than being
 * clipped at the right, because clipping an edited buffer means the letter you
 * just typed lands off screen and the tool looks frozen. The window is `room`
 * cells wide and always holds the caret — including the empty cell one past
 * the end, which is where the caret sits while you are still typing.
 * ^decision ^window-follows-the-caret>}
 */
function windowAround(text: string, caret: number, room: number): { text: string; caret: number } {
  if (room <= 0) return { text: "", caret: 0 };
  const chars = [...text];
  const at = Math.max(0, Math.min(chars.length, caret));
  if (chars.length < room) return { text, caret: at };
  const start = Math.max(0, Math.min(chars.length - room + 1, at - room + 1));
  return { text: chars.slice(start, start + room).join(""), caret: at - start };
}

const SEPARATOR = " │ ";

function ragCell(field: FieldView, caret: number, room: number, paint: Paint): string {
  if (field.focused) {
    const shown = windowAround(field.value, caret, Math.max(1, room - field.label.length - 1));
    return paint.bold(paint.cyan(`${field.label} ${caretInto(shown.text, shown.caret, paint)}`));
  }
  // A value the title supplied wears the `@` it was typed with, so the strip
  // says WHERE each rag came from without a legend.
  const body = field.filled
    ? `${field.label} ${field.sigil ?? ""}${field.value}`
    : `${field.label} ·`;
  if (field.error !== null) return paint.red(body);
  if (field.filled) return body;
  return paint.dim(body);
}

/**
 * The rag strip: one cell per field, the focused one emphasised, filled ones
 * showing their value and empty ones their label. A strip too wide for the
 * terminal shows the window of cells that contains the focused one, elided
 * with `…` on whichever side was dropped.
 */
function ragStrip(composer: ComposerView, room: number, paint: Paint): string {
  const cells = composer.fields.map((field) => ragCell(field, composer.caret, room, paint));
  const anchor = Math.max(0, composer.fields.findIndex((field) => field.focused));
  const gap = SEPARATOR.length;

  let lo = anchor;
  let hi = anchor;
  let used = visibleWidth(cells[anchor] ?? "");
  while (hi + 1 < cells.length && used + gap + visibleWidth(cells[hi + 1] ?? "") <= room) {
    hi += 1;
    used += gap + visibleWidth(cells[hi] ?? "");
  }
  while (lo > 0 && used + gap + visibleWidth(cells[lo - 1] ?? "") <= room) {
    lo -= 1;
    used += gap + visibleWidth(cells[lo] ?? "");
  }

  const head = lo > 0 ? paint.dim("…") : "";
  const tail = hi < cells.length - 1 ? paint.dim("…") : "";
  return clip(`${head}${cells.slice(lo, hi + 1).join(paint.dim(SEPARATOR))}${tail}`, room);
}

/**
 * Render the whole bottom block. Pure over `(screen, width, paint)` so the
 * layout can be reasoned about — and tested — without a terminal attached.
 */
/** The filter menu, drawn from the already-windowed view the session built. */
function menuLines(menu: MenuView, paint: Paint): readonly string[] {
  // Counts sit in one column, so the eye can compare them down the menu rather
  // than hunting for each one at the end of a different-length label.
  const column = menu.items.reduce(
    (widest, item) => (item.kind === "option" ? Math.max(widest, [...item.label].length) : widest),
    0,
  );
  const out: string[] = [];
  if (menu.above) out.push(paint.dim("      ⋮"));
  menu.items.forEach((item, index) => {
    if (item.kind === "group") {
      out.push(item.label === "" ? "" : paint.dim(`    ${item.label}`));
      return;
    }
    const here = index === menu.at;
    const body = `  ${here ? "▸" : " "} ${item.active ? "✓" : " "} ${item.label.padEnd(column)}`;
    const count = item.count === null ? "" : paint.dim(`  ${String(item.count).padStart(3)}`);
    const painted = here ? paint.bold(paint.cyan(body)) : item.active ? body : paint.dim(body);
    out.push(`${painted}${count}`.trimEnd());
  });
  if (menu.below) out.push(paint.dim("      ⋮"));
  return out;
}

/**
 * {<A kind is drawn in the same cyan the focused rag cell uses, because both
 * mean "this is the thing the tool is paying attention to" — and never in red
 * or green, which already mean a refusal and a write. The colour is handed to
 * `taskLine` as a function; nothing here reaches into `format.ts` to paint.
 * ^decision ^a-kind-is-cyan>}
 */
function kindPaint(paint: Paint): (text: string) => string {
  return (text) => paint.cyan(text);
}

/**
 * {<The ask replaces the prompt and the rag strip rather than appearing above
 * them, because there is exactly one thing to type and the rags belong to a
 * task that has not been opened yet. Showing a half-filled strip under a
 * question about something else would invite Tab, and Tab has nowhere to go.
 * ^decision ^the-ask-takes-the-prompt>}
 */
function askLines(ask: AskView, room: number, paint: Paint): readonly string[] {
  const more = ask.left > 1 ? paint.dim(`  (${String(ask.left)} to go)`) : "";
  const shown = windowAround(ask.text, ask.caret, room);
  return [
    `  ${paint.bold(`new kind ${paint.cyan(`^${ask.kind}`)}`)} — what should be worked out for it?${more}`,
    paint.dim("  (enter on an empty line leaves it a plain marker)"),
    `${paint.bold(paint.cyan("✎"))} ${caretInto(shown.text, shown.caret, paint)}`,
  ];
}

/** The two lines `naming` shows in place of the prompt and the rag strip. */
function namingLines(naming: NamingView, room: number, paint: Paint): readonly string[] {
  const plural = naming.count === 1 ? "task" : "tasks";
  const shown = windowAround(naming.text, naming.caret, room);
  return [
    `  ${paint.bold(`name this list of ${String(naming.count)} staged ${plural}`)} — enter to save, esc to abandon`,
    `${paint.bold(paint.cyan("✎"))} ${caretInto(shown.text, shown.caret, paint)}`,
  ];
}

/**
 * {<The hint line says what the keys do IN THE MODE YOU ARE IN, and nothing
 * about the other two. A single legend covering all three would be four rows
 * of a block that has to fit above the prompt, and every key on it would be
 * live only a third of the time — which is how a legend teaches you to stop
 * reading it. ^decision ^hint-is-modal>}
 */
function hintFor(screen: Screen): string {
  if (screen.mode === "assign") {
    return "  ⏎ writes the brief and takes a version   ⏎ empty leaves a marker   esc abandons the task";
  }
  if (screen.mode === "naming") return "  type a name   ⏎ save the staged list   esc abandon";
  if (screen.mode === "filter") return "  ↑↓ move   ⏎/space toggle   esc back to the list";
  if (screen.mode === "list") {
    return "  ↑↓ move   ⏎ done   e edit   a add-after   d drop   s show"
      + "   ⇧a stage   ⇧s save list   ^f filter   esc type";
  }
  const hint = screen.composer.hint;
  if (hint !== null) return `  ⇥ next rag   ⇧⇥ back   ⏎/esc back to title   ${hint}`;
  return screen.editing === null
    ? "  @home · @tomorrow · #project · !! priority   ⇥ rags   ↑↓ list   ^f filter"
    : "  editing — ⏎ saves a new version   esc abandons it";
}

export function renderScreen(screen: Screen, width: number, paint: Paint): readonly string[] {
  const columns = Math.max(1, width);
  const rule = RULE.repeat(Math.max(10, Math.min(columns, 100)));
  const lines: string[] = [paint.dim(rule)];

  if (screen.rows.length === 0) {
    lines.push(
      paint.dim(
        screen.filters.length === 0
          ? "  nothing open — type a title and press enter"
          : "  nothing matches these filters — ↑↓ into the list, f to change them",
      ),
    );
  } else {
    // {<The project column is padded to the widest project ON SCREEN, and the
    // caller is the only one who can see the screen. `taskLine` renders one
    // task and stays pure; this is the same division the menu's count column
    // already makes. ^decision ^the-caller-owns-the-column-width>}
    const projectWidth = screen.rows.reduce(
      (widest, row) => (row.kind === "task" ? Math.max(widest, [...(row.task.project ?? "")].length) : widest),
      0,
    );
    for (const row of screen.rows) {
      if (row.kind === "heading") {
        lines.push(paint.dim(`  ${row.label}`));
        continue;
      }
      const here = row.index === screen.selected;
      // A heading above already said the date; saying it again on every row
      // under it is the repetition the heading exists to remove.
      const drawn = taskLine(row.task, {
        id: screen.showIds,
        wait: row.wait ?? READY,
        projectWidth,
        due: !screen.headed,
        emphasis: kindPaint(paint),
      });
      const text = `${here ? "▸" : " "} ${String(row.index).padStart(2)}. ${drawn}`;
      lines.push(here ? paint.bold(text) : isDone(row.task.completion) ? paint.dim(text) : text);
    }
  }

  if (screen.menu !== null) lines.push(...menuLines(screen.menu, paint));

  // {<Active filters are named on the count line whether or not the menu is
  // open, because a list that is narrower than the store must never look like
  // a list that is short. `6 shown of 24` alone does not say why.
  // ^invariant ^say-what-is-hiding-things>}
  // {<`shown` counts TASKS and not rows, because a heading is not a thing that
  // was shown to you — it is a label on the things that were. Counting rows
  // made a headed list claim eight of five, which is the count line failing at
  // the one job it has. ^invariant ^a-heading-is-not-a-task>}
  const shownCount = screen.rows.filter((row) => row.kind === "task").length;
  const said = [
    `${String(shownCount)} shown of ${String(screen.total)}`,
    ...screen.filters,
    ...(screen.asleep === 0 ? [] : [`${String(screen.asleep)} waiting`]),
    ...(screen.queued === 0 ? [] : [`${String(screen.queued)} queued`]),
    ...(screen.unreadable === 0 ? [] : [`${String(screen.unreadable)} unreadable`]),
    ...(screen.showDone ? [] : ["done hidden"]),
    "/help",
  ];
  lines.push(paint.dim(`  ${said.join(" · ")}`));

  // {<What `A` has collected reads from the RIGHT edge, on its own line,
  // because it is an aside about a batch you are building up rather than
  // another clause of what the current view is narrowed to — the two counts
  // answer different questions and reading them off the same margin as the
  // filter summary would blur that. Reckon has no panes to pin a corner
  // widget to; a right-aligned line is the nearest a single scrolling column
  // of text can come to one. ^decision ^staged-reads-from-the-right>}
  if (screen.staged !== null) {
    const tagged = screen.staged.tags.map((t) => `${t.tag} ${String(t.count)}`).join(" · ");
    const text = `staged ${String(screen.staged.inView)} of ${String(shownCount)} shown · `
      + `${String(screen.staged.total)} total`
      + (tagged === "" ? "" : ` · ${tagged}`);
    const pad = Math.max(0, columns - visibleWidth(text));
    lines.push(paint.dim(`${" ".repeat(pad)}${text}`));
  }

  if (screen.message !== null) lines.push(`  ${screen.message}`);

  const room = Math.max(1, columns - 2);

  // The one place `assign` diverges from the other three modes: the question
  // takes the prompt, and the rag strip has nothing to say until it is settled.
  if (screen.mode === "assign" && screen.asking !== null) {
    lines.push(...askLines(screen.asking, room, paint));
    lines.push(paint.dim(hintFor(screen)));
    return lines.map((line) => clip(line, columns));
  }

  // `naming` diverges the same way `assign` does, but takes only the two
  // lines compose already spends on the prompt and the rag strip — there is
  // no third line here, so `build`'s `chrome` does not need to grow for it.
  if (screen.mode === "naming" && screen.naming !== null) {
    lines.push(...namingLines(screen.naming, room, paint));
    lines.push(paint.dim(hintFor(screen)));
    return lines.map((line) => clip(line, columns));
  }

  const shown = windowAround(screen.composer.title, screen.composer.caret, room);
  const composing = screen.mode === "compose";
  const title = composing && screen.composer.titleFocused
    ? caretInto(shown.text, shown.caret, paint)
    : clip(screen.composer.title, room);
  // {<Only ONE `▸` is ever on screen: it marks whatever the arrows are moving.
  // When the list or the menu holds it, the prompt goes back to a dot — two
  // identical nibs would be two claims about where the keys are going.
  // ^invariant ^one-nib>}
  const nib = composing
    ? paint.bold(screen.editing === null ? paint.green("▸") : paint.cyan("✎"))
    : paint.dim("·");
  lines.push(`${nib} ${composing ? title : paint.dim(title)}`);
  lines.push(`  ${composing ? ragStrip(screen.composer, room, paint) : paint.dim(ragStrip(screen.composer, room, PLAIN))}`);

  lines.push(paint.dim(hintFor(screen)));

  return lines.map((line) => clip(line, columns));
}

// ─── the session ─────────────────────────────────────────────────────────────

const HELP = [
  "  type a title, and say the rest in the line:",
  "    @home @ally-home   a context — any word becomes a rag on the record",
  "    @tomorrow @fri     a due date — @today @+3d @next week @in 2 weeks @sep 1 @2026-09-01",
  "    ! !! !!!           a priority — or say it: !low !med !high !urgent !0.8",
  "    #juneau-apartment  the project — one per task, hyphen-separated words",
  "    @^tom              force the context reading of a word that is also a date",
  "",
  "  ^kind marks a word in the sentence as a KIND of work, and leaves it there:",
  "    ^buy a kettlebell  `buy` is the kind — the word stays in the title, coloured",
  "    many per task; the first time reckon sees a kind it asks what should be",
  "    worked out for it. answer it and the brief stands for every later ^buy task;",
  "    press enter on the empty line and the caret is just a marker.",
  "    briefs live in assignments/kind/<name>.rn — renown, versioned, editable.",
  "    nothing runs: a caret means ASSIGNED, and no runner is implemented yet.",
  "",
  "  or step into the rags:",
  "    ⇥ tab          step into the rags and cycle them (due, prio, kind, context, rungs, note)",
  "    ⇧⇥ shift-tab   step back one rag",
  "    esc            back to the title",
  "    ⏎ enter        open the task — one Writ version, one record in tasks/",
  "",
  "  ↑ / ↓ step into the list itself, and there:",
  "    ↑ / ↓          move over the tasks — ↑ past the top puts you back in the prompt",
  "    ⏎ enter        advance it — a plain task flips [ ] ⇄ [x]; a laddered one",
  "                   climbs to its next rung and shows it as [/], then wraps",
  "    x  or  space   the same thing, for hands that already know x",
  "    e              edit it — the record loads back into the prompt and its rags",
  "    a              open a new task that waits for this one",
  "    d              drop it — asks first; the removal is a version like any other",
  "    s              show the whole record",
  "    esc            back to typing",
  "",
  "  ^f opens the filters from anywhere — the prompt, the list, an empty screen:",
  "    the menu is built from the tasks you have: the projects and contexts that",
  "    exist, each with the count it would keep. ↑↓ move, ⏎ or space toggles,",
  "    esc goes back to the list it just narrowed, ready to work on.",
  "    contexts add up; project, due window, priority floor and sort are radios.",
  "",
  "  a task opened under a filter carries what makes it one of that set:",
  "    a context and a project are inherited, and show in the rags marked `+`",
  "    before you press enter — `project +deck` is the filter's, `project #deck`",
  "    is yours. saying it yourself wins: `#kitchen` under a `#deck` filter",
  "    opens a kitchen task. a due window and a priority floor inherit NOTHING:",
  "    `within 7 days` is not a date and `!! and up` is not a priority, and",
  "    neither may put a claim on the record that you did not make.",
  "",
  "  commands (a ref is a list number or an id prefix):",
  "    /list [all|open|done|decisions]   /show <ref>      /log <ref>",
  "    /done <ref>                       /set <ref> <0..1 | [lo,hi]>",
  "    /edit <ref>                       /drop <ref>      /filter  (or ^f)",
  "    /rule <ref> yes|no|<words>        /ids             /help      /quit",
  "    /work <ref>                       re-run a kind whose brief has changed",
  "",
  "  the box says the state: [ ] not started · [/] under way · [x] done",
  "                          [~] asleep until a date · [>] waiting on the one in front",
  "",
  "  the line reads: [state] priority  project  title  due  (contexts)",
  "    the project sits in its own column, unprefixed — a column needs no sigil",
  "    the contexts sit in parentheses, because `^` means a rag in renown",
  "    the completion number is NOT on the line: [/] says a laddered task has",
  "    moved, not how far. `s` on the row and `reckon show` both say how far.",
  "    sorted by a due date, the date becomes a heading and leaves the rows;",
  "    sorted by priority it stays on each row, where a heading could not be true.",
  "",
  "  waiting, and chains:",
  "    the `until` rag defers a task — it is hidden, marked [~], until that date",
  "    the `after` rag chains it behind another — marked [>] until that one is done",
  "    /after <ref>                      the next task you open waits for <ref>",
  "    /chain buy paint @mon || sand it @wed || paint it @fri",
  "      one task per link, each waiting on the one before, each with its own due date",
  "    a task that wakes up says so on its own line, once — nothing beeps",
  "",
  "  assigned work:",
  "    a ^kind with a brief FIRES when you press enter — detached, so the prompt",
  "    comes straight back. Both CLIs answer, one after the other, and each",
  "    answer is filed as its own renown note under notes/<task>/.",
  "    the count line says how many runs are in flight; a finished run says so",
  "    on one line above the block, like a task waking up.",
  "    reckon spends your gemini and codex SUBSCRIPTIONS and never API credit —",
  "    every credential is stripped from the agent's environment, and the pin is",
  "    a literal in src/billing.ts that only a human can change.",
];

/** A destructive act that has been asked for but not yet confirmed. */
interface Pending {
  readonly id: string;
  readonly prompt: string;
}

interface SessionState {
  composer: Composer;
  rows: readonly Row[];
  message: string | null;
  showDone: boolean;
  showIds: boolean;
  mode: Mode;
  /** The printed row number under the list cursor. */
  selected: number;
  chosen: Chosen;
  /** Index into the FULL menu item list, not the drawn window. */
  menuAt: number;
  /** The id the composer is re-editing, when it holds an existing record. */
  editing: string | null;
  confirm: Pending | null;
  /** Set once the session is up; `runCommand` dispatches through it. */
  queue: RunQueue;
  /** The kinds still to be asked about, and the answer being typed for the first. */
  asking: Asking | null;
  /**
   * {<Kinds answered with an empty line, remembered for THIS SESSION only.
   * Declining writes nothing — that is what "leaves it a plain marker" means —
   * so there is nothing on disk to stop the next `^buy` task asking again, and
   * being asked twice in one sitting is a nag. Remembering it in the session
   * rather than in a `declined:` record keeps `assignments/` a directory of
   * briefs and nothing else, at the price of being asked once more tomorrow —
   * which is the cheaper of the two mistakes. ^decision ^a-decline-is-not-a-record>}
   */
  declined: Set<string>;
  /** Task ids `A` has collected this session, from any view — nothing until pressed. */
  staged: ReadonlySet<string>;
  /** The name being typed for a new saved list, while `mode` is `naming`. */
  naming: Naming | null;
}

/** The name in flight for a new saved list: the composer borrowed as its buffer. */
interface Naming {
  readonly buffer: Composer;
}

/** The ask in flight: the queue of kinds, and the buffer for the first of them. */
interface Asking {
  readonly queue: readonly string[];
  /**
   * {<The ask reuses the COMPOSER as its text buffer rather than growing a
   * second one. Every editing key — backspace, kill-word, home, the caret
   * window — is already `applyKey`'s and already tested; a private buffer would
   * be the same code again with fewer tests behind it, and it would be the one
   * that got the arrow keys wrong. Only Tab is dropped, because the ask has no
   * rags to step into. ^decision ^the-ask-borrows-the-composer>}
   */
  readonly buffer: Composer;
}

function baseFilter(showDone: boolean): Filter {
  return { ...NO_FILTER, done: showDone ? null : false };
}

/**
 * {<Two lists come out of one read: the BASE — everything the done switch
 * admits — and the narrowed list the filters leave. The menu counts against
 * the base, so `(juneau)  3` keeps saying three while you toggle a due window
 * on and off; counting against the narrowed list would make every option read
 * zero the moment any other option was picked, which is a menu that punishes
 * you for using it. ^invariant ^count-against-the-base>}
 */
interface Listing {
  /** Every readable record, whatever the done switch or any filter says — what
   *  a STAGED task is looked up against, since staging outlives the view it
   *  happened in. */
  readonly all: readonly Task[];
  /** Everything the done switch admits, awake or not — what the MENU counts. */
  readonly menuBase: readonly Task[];
  /** The same, minus what the wait filter is holding back — what `of N` counts. */
  readonly base: readonly Task[];
  readonly shown: readonly Task[];
  readonly waits: ReadonlyMap<string, Wait>;
  /** How many the wait filter is holding back — never a silent omission. */
  readonly asleep: number;
  /** Records on disk the reader could not read — counted, and named once each. */
  readonly broken: readonly BrokenRecord[];
}

function visibleTasks(store: Store, state: SessionState, today: string): Listing {
  const read = readStore(store);
  const all = read.tasks;
  // Wait states are resolved over EVERY record, not the filtered set: a task
  // waiting on one that a filter happens to hide is still waiting on it.
  const waits = waitStates(all, today);
  const awake = (task: Task): boolean =>
    showsWaiting(state.chosen) || (waits.get(task.id) ?? READY).kind === "ready";

  // {<The menu counts against the tasks the WAIT FILTER HAS NOT SEEN, because
  // that filter is itself one of the menu's options: counting after it ran
  // would make every project and context number jump the moment you toggled
  // "show deferred", which reads as the corpus changing under you.
  // ^invariant ^count-against-the-base>}
  const sort = sortOf(state.chosen);
  const menuBase = select(all, baseFilter(state.showDone), sort);
  const base = menuBase.filter(awake);
  const shown = select(base, filterOf(NO_FILTER, state.chosen, today), sort);
  return { all, menuBase, base, shown, waits, asleep: menuBase.length - base.length, broken: read.broken };
}

/**
 * What the staged overview line says, or `null` before `A` is first pressed.
 * The rag tally runs over `all` rather than `shown`, because a task staged
 * under one filter is still staged after the view moves on to another —
 * `^count-against-the-base`'s reasoning applies here just as it does to the
 * menu.
 */
function stagedView(staged: ReadonlySet<string>, all: readonly Task[], shown: readonly Task[]): StagedView | null {
  if (staged.size === 0) return null;
  const inView = shown.filter((task) => staged.has(task.id)).length;
  const tally = new Map<string, number>();
  for (const task of all) {
    if (!staged.has(task.id)) continue;
    for (const tag of task.tags) tally.set(tag, (tally.get(tag) ?? 0) + 1);
  }
  const tags = [...tally.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([tag, count]) => ({ tag, count }));
  return { inView, total: staged.size, tags };
}

/** Load an existing record back into the composer, rags and all. */
function composerOf(task: Task): Composer {
  return {
    title: task.title,
    caret: [...task.title].length,
    focus: TITLE_FOCUS,
    values: fieldsOf(task),
  };
}

/**
 * What the active filter would ADD to the task the composer is holding, said in
 * the cells the rag strip draws.
 *
 * {<The difference is taken over the REAL imprint applied to the REAL draft,
 * not guessed from what is picked, which is what makes the strip incapable of
 * lying: a facet whose `imprint` declines — because the title already typed
 * `#kitchen` under a `#deck` filter — produces no difference and therefore no
 * mark, with no second copy of the precedence rule living here to disagree
 * with the one in `filters.ts`. And because the diff is over every cell
 * `fieldsOf` knows, a facet registered next year that imprints some other
 * field shows up in the strip with nothing edited here either.
 * ^invariant ^the-strip-shows-the-imprint-itself>}
 */
export function inheritedFields(
  chosen: Chosen,
  composer: Composer,
  today: string,
): Readonly<Partial<Record<FieldKey, string>>> {
  const bare = preview(composer, today);
  if (bare === null) return {};
  const before = fieldsOf(bare);
  const after = fieldsOf(imprint(chosen, bare));
  const added: Partial<Record<FieldKey, string>> = {};
  for (const key of Object.keys(after) as FieldKey[]) {
    const value = after[key];
    if (value !== undefined && value !== before[key]) added[key] = value;
  }
  return added;
}

/**
 * {<An edit rewrites the FIELDS the composer owns and nothing else. `created`,
 * `completion` and a decision's ruling are not on the prompt, so an edit must
 * not be able to reset them — retitling a half-finished task would otherwise
 * quietly send it back to zero, and the completion history in `reckon log`
 * would show a fall no one performed. ^invariant ^edit-touches-only-the-prompt>}
 */
function edited(previous: Task, composer: Composer, today: string): Task {
  const next = draft(composer, previous.id, today);
  return {
    ...previous,
    title: next.title,
    kind: next.kind,
    due: next.due,
    defer: next.defer,
    after: next.after,
    project: next.project,
    rungs: next.rungs,
    priority: next.priority,
    tags: next.tags,
    body: next.body,
    question: next.kind === "decision" ? previous.question ?? next.title : null,
  };
}

/** What an edit actually changed, for the version subject. */
function changes(before: Task, after: Task): readonly string[] {
  const said: string[] = [];
  if (before.title !== after.title) said.push("title");
  if (before.due !== after.due) said.push("due");
  if (before.defer !== after.defer) said.push("until");
  if (before.after !== after.after) said.push("after");
  if (before.project !== after.project) said.push("project");
  if (before.priority !== after.priority) said.push("prio");
  if (before.kind !== after.kind) said.push("kind");
  if (before.tags.join(",") !== after.tags.join(",")) said.push("context");
  if ((before.rungs ?? []).join(",") !== (after.rungs ?? []).join(",")) said.push("rungs");
  if (before.body !== after.body) said.push("note");
  return said;
}

function refTo(state: SessionState, store: Store, ref: string): string {
  const asIndex = /^\d+$/.test(ref) ? Number(ref) : null;
  if (asIndex !== null) {
    const row = state.rows.find((r): r is ListRow => r.kind === "task" && r.index === asIndex);
    if (row === undefined) throw new ReckonError("RK004", `no line ${ref} on screen`);
    return row.task.id;
  }
  return resolveId(store, ref);
}

/**
 * Run one command line. Returns the transcript to print above the block, or
 * `null` to quit. Command handling is separated from key handling so that the
 * REPL's vocabulary can grow without touching the redraw loop.
 */
function runCommand(store: Store, state: SessionState, input: string): readonly string[] | null {
  const [verb = "", ...rest] = input.slice(1).trim().split(/\s+/);
  const arg = rest.join(" ");

  switch (verb) {
    case "help":
    case "h":
    case "?":
      return HELP;

    case "quit":
    case "q":
    case "exit":
      return null;

    case "list":
    case "ls": {
      const which = arg.trim().toLowerCase();
      state.showDone = which === "all" || which === "done";
      const filter = {
        ...NO_FILTER,
        done: which === "done" ? true : which === "all" ? null : false,
        kind: which === "decisions" ? ("decision" as const) : null,
      };
      const tasks = select(readAllTasks(store), filter);
      const projectWidth = tasks.reduce((w, t) => Math.max(w, [...(t.project ?? "")].length), 0);
      return tasks.length === 0
        ? ["  (nothing matches)"]
        : tasks.map((t) => `  ${taskLine(t, { id: state.showIds, projectWidth })}`);
    }

    case "ids": {
      state.showIds = !state.showIds;
      return [`  ids ${state.showIds ? "shown" : "hidden"}`];
    }

    case "filter": {
      state.mode = "filter";
      return [];
    }

    case "show": {
      const task = readTask(store, refTo(state, store, arg));
      // {<`show` names the completion in full, because the line no longer
      // does: `[/]` says a laddered task has moved and not how far. This view
      // and `reckon show` are the two places the number survives, so neither
      // of them may drop it. ^invariant ^the-number-leaves-the-line>}
      const out = [
        `  ${taskLine(task, { id: true })}`,
        `  created  ${task.created}`,
        `  complete ${renderCompletion(task.completion)}`,
        `  rungs    ${task.rungs === null ? "(continuous)" : task.rungs.join(", ")}`,
      ];
      if (task.kind === "decision") {
        out.push(`  question ${task.question ?? "(none)"}`, `  answer   ${task.answer ?? "(unanswered)"}`);
      }
      if (task.body !== "") out.push("", `  ${task.body.split("\n").join("\n  ")}`);
      return out;
    }

    case "done": {
      const id = refTo(state, store, arg);
      const previous = readTask(store, id);
      const next: Task = { ...previous, completion: scalarCompletion("1") };
      const outcome = saveTask(store, next, doneSubject(id));
      return [`  ${taskLine(next, { id: true })}`, `  ${versionNote(outcome.version, outcome.note)}`];
    }

    // {<A chain is written in ONE line, `a || b || c`, and each link is an
    // ordinary reckon line — `@fri`, `!!`, `#project` all work inside a
    // segment. That is what makes the numbered list the person is imagining
    // real without a list object: link n defers behind link n-1, each carries
    // its own due date, and every one of them is a task like any other, so
    // every key and every query already knows what to do with it.
    // ^decision ^a-chain-is-links-not-a-list>}
    case "chain": {
      const segments = arg.split("||").map((part) => part.trim()).filter((part) => part !== "");
      if (segments.length < 2) {
        throw new ReckonError("RK001", "a chain needs at least two links: /chain first || then || last");
      }
      const today = todayIso();
      const out: string[] = [];
      let previous: string | null = null;
      for (const segment of segments) {
        const inline = parseInline(segment, today);
        for (const problem of inline.problems) throw new ReckonError("RK001", problem);
        if (inline.title === "") throw new ReckonError("RK001", `a link needs a title: \`${segment}\``);
        const composer: Composer = { ...EMPTY, title: segment, caret: 0 };
        const id = uniqueId(store, slugify(inline.title));
        const task: Task = { ...draft(composer, id, today), after: previous };
        const outcome = saveTask(store, task, openSubject(id));
        const wait: Wait = previous === null ? READY : { kind: "after", id: previous, title: "" };
        out.push(`  ${taskLine(task, { id: true, wait })}`, `  ${versionNote(outcome.version, outcome.note)}`);
        previous = id;
      }
      out.push(`  ${String(segments.length)} links — only the first is awake`);
      return out;
    }

    case "after": {
      const [ref = ""] = arg.split(/\s+/);
      const id = refTo(state, store, ref);
      state.composer = { ...EMPTY, values: { after: id } };
      state.editing = null;
      state.mode = "compose";
      return [`  the next task you open will wait for ${id}`];
    }

    case "edit": {
      const task = readTask(store, refTo(state, store, arg));
      state.composer = composerOf(task);
      state.editing = task.id;
      state.mode = "compose";
      return [`  editing ${task.id} — enter saves a new version, esc abandons it`];
    }

    // {<`/work` exists even though a kind fires on Enter, for the two cases the
    //  automatic path cannot serve: a brief that has since been written or
    //  rewritten, and a task opened before its kind had one. Re-running is
    //  cheap to ask for and impossible to get otherwise. ^decision ^work-is-the-re-run>}
    case "work": {
      const id = refTo(state, store, arg);
      const task = readTask(store, id);
      const lines = dispatchFor(store, task, state.queue);
      return lines.length > 0 ? lines : [`  no kind on \`${id}\` has a brief — nothing to run`];
    }

    case "drop": {
      const id = refTo(state, store, arg);
      const outcome = deleteTask(store, id);
      return [`  dropped ${id}`, `  ${versionNote(outcome.version, outcome.note)}`];
    }

    case "set": {
      const [ref = "", ...value] = arg.split(/\s+/);
      const id = refTo(state, store, ref);
      const previous = readTask(store, id);
      const completion = parseCompletion(value.join(" "));
      const next: Task = { ...previous, completion };
      const outcome = saveTask(
        store,
        next,
        setSubject(id, renderCompletion(previous.completion), renderCompletion(completion)),
      );
      return [`  ${taskLine(next, { id: true })}`, `  ${versionNote(outcome.version, outcome.note)}`];
    }

    case "rule": {
      const [ref = "", ...words] = arg.split(/\s+/);
      const id = refTo(state, store, ref);
      const previous = readTask(store, id);
      if (previous.kind !== "decision") throw new ReckonError("RK004", `\`${id}\` is a task, not a decision`);
      const spoken = words.join(" ").trim();
      const verdict = spoken === "yes" ? "yes" : spoken === "no" ? "no" : "alternative";
      const answer = `${verdict} — (user, ${todayIso()}) ${verdict === "alternative" ? spoken : ""}`.trim();
      const next: Task = { ...previous, answer, completion: scalarCompletion("1") };
      const outcome = saveTask(store, next, ruleSubject(id, verdict));
      return [
        `  ${taskLine(next, { id: true })}`,
        `  answer   ${answer}`,
        `  ${versionNote(outcome.version, outcome.note)}`,
      ];
    }

    case "log": {
      const id = refTo(state, store, arg);
      const outcome = completionHistory(store, id);
      if (outcome.note !== null) return [`  ${outcome.note}`];
      if (outcome.points.length === 0) return ["  (no versions yet)"];
      return outcome.points.map(
        (p) =>
          `  ${p.recordedAt}  ${renderCompletion(p.completion).padEnd(9)} ${p.version.slice(0, 10)}  ${p.subject}`,
      );
    }

    default:
      throw new ReckonError("RK004", `unknown command \`/${verb}\` — /help lists them`);
  }
}

function versionNote(version: string | null, note: string | null): string {
  return note === null ? `version ${String(version)}` : note;
}

/**
 * {<Opening a task is one keystroke and one Writ version, and the REPL says
 * which version it got. A to-do tool whose saves are silent trains you to stop
 * checking; reckon's whole claim is that the history IS the record, so the
 * version id belongs on screen at the moment it is minted. When the tree is
 * not a library the save still happens and the note says so — never a silent
 * unversioned write. ^invariant ^say-the-version>}
 */
interface Opened {
  readonly lines: readonly string[];
  /** The task just opened, when one was — an edit opens nothing. */
  readonly task: Task | null;
}

function openTask(store: Store, state: SessionState): Opened {
  const today = todayIso();
  const problems = errors(state.composer, today);
  const first = problems[0];
  if (first !== undefined) throw new ReckonError("RK001", first);

  // The slug comes from the title the RECORD will carry — the one with the `@`
  // tokens already lifted out — or every task typed with a context would be
  // named `fix-the-sink-home`.
  if (state.editing !== null) {
    const previous = readTask(store, state.editing);
    const next = edited(previous, state.composer, today);
    const said = changes(previous, next);
    if (said.length === 0) return { lines: ["  nothing changed — no version taken"], task: null };
    const outcome = saveTask(store, next, editSubject(next.id, said));
    return {
      lines: [`  ${taskLine(next, { id: true })}`, `  ${versionNote(outcome.version, outcome.note)}`],
      task: null,
    };
  }

  const id = uniqueId(store, slugify(parseInline(state.composer.title, today).title));
  // {<One call, no fold, no dimension named: a task carries whatever makes it a
  // member of the filtered set it was born in, and which facets can honestly
  // claim that is `filters.ts`'s business alone. This line is what §1 means by
  // "generalizably" — a facet registered with a non-null `imprint` is
  // inherited without an edit here. Note where it is NOT: the edit path above
  // returned already, because re-saving an old record under today's filter
  // would stamp it with a context it never had. ^invariant ^inheritance-is-one-fold>}
  const task = imprint(state.chosen, draft(state.composer, id, today));
  const outcome = saveTask(store, task, openSubject(id));
  return {
    lines: [`  ${taskLine(task, { id: true })}`, `  ${versionNote(outcome.version, outcome.note)}`],
    task,
  };
}

/**
 * {<Every kind, context, and project on a task that HAS a brief is dispatched, and the task is saved
 * and versioned FIRST. The run is a separate thing that happens to a record
 * that already exists — so a crash, a refusal or a model that never answers
 * costs the run and never the task. ^invariant ^the-task-lands-before-the-run>}
 */
export function dispatchFor(store: Store, task: Task, queue: RunQueue): readonly string[] {
  const targets = [
    ...kindsIn(task.title).map((id) => ({ facet: "kind" as const, id, label: `^${id}` })),
    ...task.tags.map((id) => ({ facet: "context" as const, id, label: `@${id}` })),
    ...(task.project === null ? [] : [{ facet: "project" as const, id: task.project, label: `#${task.project}` }]),
  ];
  const briefed = targets.flatMap((target) => {
    const assignment = readAssignment(store, target.facet, target.id);
    return assignment === null ? [] : [{ ...target, runner: assignment.runner }];
  });
  for (const target of briefed) {
    queue.enqueue({ runner: target.runner, facet: target.facet, id: target.id, taskId: task.id });
  }
  if (briefed.length === 0) return [];
  const depth = queue.depth();
  return [
    `  ⋯ ${briefed.map((target) => target.label).join(" ")} queued${depth > 1 ? ` — ${String(depth)} in line` : ""}`,
  ];
}

export interface ReplOptions {
  readonly root: string;
  readonly colour: boolean;
}

/**
 * {<`runRepl` returns a PROMISE, and the bin awaits it. An event-driven loop
 * that returned an exit code synchronously would have the process exit before
 * the first keystroke was ever read — which is exactly what a synchronous
 * version of this function did. The promise settles in `finish`, the single
 * place raw mode is handed back. ^invariant ^repl-is-awaited>}
 */
export function runRepl(options: ReplOptions): Promise<number> {
  const stdin = process.stdin;
  const stdout = process.stdout;

  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    process.stderr.write(
      "reckon: the REPL needs an interactive terminal.\n" +
        "        Piped or redirected input has no keys to cycle — use `reckon add` instead.\n",
    );
    return Promise.resolve(2);
  }

  const store = openStore(options.root);
  const paint = options.colour ? COLOUR : PLAIN;
  let drawnHeight = 0;

  const state: SessionState = {
    composer: EMPTY,
    rows: [],
    message: null,
    showDone: false,
    showIds: false,
    mode: "compose",
    selected: 1,
    chosen: NOTHING_CHOSEN,
    menuAt: 0,
    editing: null,
    confirm: null,
    asking: null,
    declined: new Set<string>(),
    staged: new Set<string>(),
    naming: null,
    queue: null as unknown as RunQueue,
  };

  // {<The vocabulary is seeded on the first session that has none, so a corpus
  //  that has never assigned anything still hands its first agent a rag list.
  //  Idempotent: a corpus that has one is left alone, including one the person
  //  has edited. ^decision ^seed-once-never-overwrite>}
  seedVocabulary(store);
  /** The filtered list as of the last build — what the cursor and the keys act on. */
  let listed: readonly Task[] = [];
  /** The full menu as of the last build; `state.menuAt` indexes into this. */
  let items: readonly MenuItem[] = [];
  /** What was asleep at the last check, and why — the notice is the difference. */
  let asleep = new Map<string, Wait>();
  /** Which records were unreadable at the last check — the notice is the difference. */
  let unreadable = new Set<string>();

  /**
   * {<Saved lists are read once at startup and appended to as `S` writes new
   * ones, rather than re-read from disk every build — the same posture
   * `listed`/`items` already take toward everything else `build` needs. The
   * facet is registered ONCE against this array's reference, so a push here
   * is all a new list needs to appear in the menu without restarting.
   * ^decision ^saved-lists-load-once-append-on-save>}
   */
  const savedLists: SavedList[] = [...listAllSavedLists(store)];
  const unregisterSavedFacet = registerFacet(savedListFacet(savedLists));

  const write = (text: string): void => {
    stdout.write(text);
  };

  /**
   * {<A finished run announces itself the way a woken task does — one line
   * above the block, in the transcript, no bell. Enter returned long ago; this
   * is the same "something changed while you were typing" surface the deferred
   * tasks already use, and having two would be two things to learn.
   * ^decision ^a-notice-is-one-line>}
   */
  const queue = new RunQueue(store, {
    onDone: (outcome) => {
      if (finished) return;
      let title = outcome.dispatch.taskId;
      try { title = readTask(store, outcome.dispatch.taskId).title; } catch { /* dropped meanwhile */ }
      const lines = outcomeLines(outcome, title).map((line) =>
        outcome.failed === null ? paint.cyan(line) : paint.red(line),
      );
      write(eraseBlock(drawnHeight));
      drawnHeight = 0;
      write(`${lines.join("\n")}\n`);
      draw();
    },
  });
  state.queue = queue;

  /** The first row of a `room`-tall window over `count` rows that holds `at`. */
  const windowAt = (count: number, at: number, room: number): number => {
    if (count <= room) return 0;
    return Math.max(0, Math.min(count - room, at - Math.floor(room / 2)));
  };

  const build = (): readonly string[] => {
    const today = todayIso();
    const tasks = visibleTasks(store, state, today);
    listed = tasks.shown;
    items = state.mode === "filter" ? menuItems(tasks.menuBase, state.chosen, today) : [];
    const staged = stagedView(state.staged, tasks.all, listed);

    // A list that shrank under the cursor — a filter toggled, a task dropped —
    // takes the cursor with it rather than leaving it pointing past the end.
    state.selected = Math.max(1, Math.min(listed.length, state.selected));
    if (listed.length === 0 && state.mode === "list") state.mode = "compose";
    if (items.length > 0) {
      state.menuAt = Math.max(0, Math.min(items.length - 1, state.menuAt));
      if (items[state.menuAt]?.kind !== "option") state.menuAt = firstOption(items);
    }

    // `||`, not `??`: a terminal that reports 0 rows (a pty with no winsize
    // yet) must fall back the same way one that reports nothing does.
    // The ask draws three lines where the prompt and the strip draw two.
    // The staged line, when shown, is one more row than the count line alone.
    const chrome = (state.message === null ? 8 : 9)
      + (state.mode === "assign" ? 1 : 0)
      + (staged === null ? 0 : 1);
    const available = Math.max(1, (stdout.rows || 24) - chrome);

    // {<The menu takes at most HALF the room and the list keeps the rest,
    // because the menu exists to narrow the list and a menu that covered it
    // would hide the only thing that tells you whether the narrowing was the
    // one you wanted. ^constraint ^the-menu-never-hides-the-list>}
    const menuRoom = items.length === 0 ? 0 : Math.min(items.length, Math.max(3, Math.floor(available / 2)));
    const listRoom = Math.max(1, available - menuRoom);

    // {<The window is taken over ROWS, and the cursor is found among them
    // rather than assumed to sit at `selected - 1`. Once a heading occupies a
    // line without taking a number, the row a task sits on and the number
    // printed beside it are two different counts, and a window computed from
    // the number scrolls the list adrift by one line per heading above it.
    // ^invariant ^the-window-counts-rows>}
    const headed = dueHeadings(sortOf(state.chosen));
    const rows = rowsOf(listed, tasks.waits, headed);
    const cursorAt = rows.findIndex((row) => row.kind === "task" && row.index === state.selected);
    const from = windowAt(rows.length, Math.max(0, cursorAt), listRoom);
    state.rows = withHeading(rows, from, listRoom);

    let menu: MenuView | null = null;
    if (items.length > 0) {
      const start = windowAt(items.length, state.menuAt, menuRoom);
      menu = {
        items: items.slice(start, start + menuRoom),
        at: state.menuAt - start,
        above: start > 0,
        below: start + menuRoom < items.length,
      };
    }

    return renderScreen(
      {
        rows: state.rows,
        composer: view(state.composer, today, inheritedFields(state.chosen, state.composer, today)),
        message: state.message,
        showDone: state.showDone,
        showIds: state.showIds,
        total: tasks.base.length,
        mode: state.mode,
        selected: state.mode === "compose" ? null : state.selected,
        menu,
        filters: summary(state.chosen),
        asleep: tasks.asleep,
        queued: queue.depth(),
        unreadable: tasks.broken.length,
        editing: state.editing,
        headed,
        asking: state.asking === null
          ? null
          : {
              kind: state.asking.queue[0] ?? "",
              text: state.asking.buffer.title,
              caret: state.asking.buffer.caret,
              left: state.asking.queue.length,
            },
        naming: state.naming === null
          ? null
          : { text: state.naming.buffer.title, caret: state.naming.buffer.caret, count: state.staged.size },
        staged,
      },
      stdout.columns || 80,
      paint,
    );
  };

  const draw = (): void => {
    const lines = build();
    write(eraseBlock(drawnHeight) + lines.join("\n"));
    drawnHeight = lines.length;
  };

  /**
   * {<A task that wakes up says so ONCE, on the line above the block, in the
   * transcript where the rest of the session's history is. Not a bell, not a
   * banner that has to be dismissed, not a repeat on every redraw: the thing
   * that makes a follow-up reminder tolerable is that it is a sentence you
   * scroll past, and the thing that makes it useful is that the row it names
   * is now in the list underneath it. ^decision ^a-notice-is-one-line>}
   */
  const wakeNotices = (): readonly string[] => {
    const today = todayIso();
    const all = readAllTasks(store);
    const waits = waitStates(all, today);
    const now = new Map<string, Wait>();
    for (const task of all) {
      const wait = waits.get(task.id) ?? READY;
      if (wait.kind !== "ready" && !isDone(task.completion)) now.set(task.id, wait);
    }

    const notices: string[] = [];
    for (const [id, was] of asleep) {
      if (now.has(id)) continue;
      const task = all.find((t) => t.id === id);
      // A task that was dropped, or finished while asleep, woke into nothing.
      if (task === undefined || isDone(task.completion)) continue;
      const why = was.kind === "deferred"
        ? `deferred until ${was.until}`
        : was.kind === "after"
          ? `was waiting on ${was.id}`
          : "";
      notices.push(`${paint.bold(paint.cyan("  → ready now"))}  ${task.title}  ${paint.dim(`(${why})`)}`);
    }
    asleep = now;
    return notices;
  };

  /**
   * {<A record reckon cannot read is NAMED once, in the transcript, with the
   * reader's own complaint — and then only counted on the line under the list
   * for as long as it stays broken. It is not fatal: one malformed file used to
   * take the session down at startup, which is the least useful moment to lose
   * the tool that would have told you which file to open and what is wrong with
   * it. ^decision ^a-broken-record-is-a-notice>}
   */
  const brokenNotices = (): readonly string[] => {
    const broken = readStore(store).broken;
    const notices = broken
      .filter((record) => !unreadable.has(record.id))
      .map((record) => `${paint.bold(paint.red("  ! unreadable"))}  ${record.why}`);
    unreadable = new Set(broken.map((record) => record.id));
    return notices;
  };

  /** Print above the block: erase it, emit the transcript, redraw beneath. */
  const emit = (lines: readonly string[]): void => {
    const all = [...lines, ...wakeNotices(), ...brokenNotices()];
    write(eraseBlock(drawnHeight));
    drawnHeight = 0;
    if (all.length > 0) write(`${all.join("\n")}\n`);
    draw();
  };

  /**
   * {<A resize is a redraw, because the block the terminal already reflowed no
   * longer matches the height `draw` recorded for it. Erasing the recorded
   * height and drawing again at the new width is not perfect — the reflow
   * happened before we were told — but it converges on the next keystroke,
   * where doing nothing leaves a permanently mis-counted block.
   * ^decision ^resize-is-a-redraw>}
   */
  const resized = (): void => {
    if (!finished) draw();
  };

  const restore = (): void => {
    write(eraseBlock(drawnHeight));
    drawnHeight = 0;
    write("\x1b[?25h");
    if (stdin.isTTY) stdin.setRawMode(false);
    stdin.pause();
  };

  let settle: (status: number) => void = () => undefined;
  const closed = new Promise<number>((resolve) => {
    settle = resolve;
  });

  let finished = false;
  const finish = (status: number): void => {
    if (finished) return;
    finished = true;
    clearInterval(tick);
    restore();
    write("reckon: closed. tasks/ holds the records; git holds the history.\n");
    stdin.removeAllListeners("data");
    stdout.removeListener("resize", resized);
    // `finished` above is what makes this exactly-once, the same guard that
    // already protects the rest of this function's side effects.
    unregisterSavedFacet();
    settle(status);
  };

  /**
   * {<Enter inside a rag field FINISHES THE FIELD and returns to the title; only
   * Enter on the title opens the task. Enter-submits-from-anywhere reads fine
   * until you are six fields deep, mistype the due date, and the key that you
   * meant as "done with this rag" instead mints a record and a Git commit. One
   * keystroke that means "finish what I am editing" everywhere is both safer
   * and the thing every other tabbed form already taught the hands.
   * ^decision ^enter-finishes-the-field>}
   */
  /** Report a thrown ReckonError on the message line rather than out of the loop. */
  const complain = (thrown: unknown): void => {
    const text = thrown instanceof ReckonError ? `${thrown.code}: ${thrown.message}` : String(thrown);
    state.message = paint.red(text);
    draw();
  };

  /** Write the task the composer holds, with anything the ask already said above it. */
  const commit = (said: readonly string[] = []): void => {
    try {
      const out = openTask(store, state);
      state.composer = EMPTY;
      state.editing = null;
      emit([
        ...said,
        ...out.lines,
        ...(out.task === null ? [] : dispatchFor(store, out.task, queue)),
      ]);
    } catch (thrown) {
      complain(thrown);
    }
  };

  /**
   * {<The kinds this composer names that have no brief behind them, and the ONE
   * condition that keeps contexts and projects dark. `unassigned` is
   * facet-agnostic and the loader, the document shape, the registry and the
   * tests all cover the other two — the whole of §2.6's gate is the string
   * `"kind"` on this line. Turning contexts on later is a change here and
   * nowhere else. ^scope ^built-dark>}
   */
  const kindsToAsk = (): readonly string[] => {
    const today = todayIso();
    const title = parseInline(state.composer.title, today).title;
    return unassigned(store, "kind", kindsIn(title)).filter((kind) => !state.declined.has(kind));
  };

  const submit = (): void => {
    if (!view(state.composer, todayIso()).titleFocused) {
      state.composer = applyKey(state.composer, { kind: "escape" });
      state.message = null;
      draw();
      return;
    }

    const raw = state.composer.title.trim();
    state.message = null;

    if (raw.startsWith("/")) {
      try {
        const out = runCommand(store, state, raw);
        if (out === null) { finish(0); return; }
        state.composer = EMPTY;
        state.editing = null;
        emit(out);
      } catch (thrown) {
        complain(thrown);
      }
      return;
    }

    // {<The ask comes BEFORE anything is written, and only over a composer that
    // would otherwise have opened cleanly: asking what `^buy` is for and then
    // refusing the task for a missing title would have spent a question on a
    // record that never existed. A composer with problems goes straight to the
    // write, which is the code that already knows how to name them.
    // ^invariant ^ask-only-for-a-task-that-would-open>}
    const asks = errors(state.composer, todayIso()).length > 0 ? [] : kindsToAsk();
    if (asks.length > 0) {
      state.asking = { queue: asks, buffer: EMPTY };
      state.mode = "assign";
      draw();
      return;
    }
    commit();
  };

  /**
   * {<Esc in the ask abandons the WHOLE task, not just the question. The
   * alternative — dropping back to the prompt with the title intact — leaves
   * you one Enter away from the same question, which is a loop rather than a
   * way out. Nothing has been written at that point: the assignment is not
   * saved and the task is not opened. ^decision ^esc-abandons-the-whole-task>}
   */
  const askKey = (key: ReplKey): void => {
    const asking = state.asking;
    if (asking === null) { state.mode = "compose"; draw(); return; }
    const kind = asking.queue[0];
    if (kind === undefined) { state.asking = null; state.mode = "compose"; draw(); return; }

    switch (key.kind) {
      case "escape":
        state.asking = null;
        state.composer = EMPTY;
        state.editing = null;
        state.mode = "compose";
        state.message = paint.dim("  abandoned — no task, no assignment");
        draw();
        return;
      case "enter": {
        const said = asking.buffer.title.trim();
        const out: string[] = [];
        try {
          if (said === "") {
            state.declined.add(kind);
            out.push(paint.dim(`  ^${kind} stays a plain marker — nothing assigned`));
          } else {
            const outcome = saveAssignment(store, newAssignment(kind, "kind", said, todayIso()));
            out.push(
              `  ${paint.bold(paint.cyan(`^${kind}`))} assigned — ${assignmentRelativePath("kind", kind)}`,
              `  ${versionNote(outcome.version, outcome.note)}`,
            );
          }
        } catch (thrown) {
          complain(thrown);
          return;
        }
        const rest = asking.queue.slice(1);
        if (rest.length > 0) {
          state.asking = { queue: rest, buffer: EMPTY };
          state.message = null;
          emit(out);
          return;
        }
        state.asking = null;
        state.mode = "compose";
        state.message = null;
        commit(out);
        return;
      }
      // Tab means "step into the rags", and the ask has none to step into.
      case "tab":
      case "shift-tab":
      case "filter":
      case "up":
      case "down":
      // Both are intercepted before the mode is consulted; naming them keeps
      // the default branch narrowed to the keys the composer can actually take.
      case "interrupt":
      case "eof":
        return;
      default:
        state.asking = { ...asking, buffer: applyKey(asking.buffer, key) };
        state.message = null;
        draw();
        return;
    }
  };

  /**
   * {<Unlike `assign`, `naming` is CHOSEN — see `^naming-borrows-the-composer`
   * at the `Mode` declaration — so escape costs nothing already written: the
   * staged set survives it untouched, exactly as it was before `S` was
   * pressed, and the person is back in `list` free to stage more or try `S`
   * again. Only a successful save clears it. ^decision ^escape-abandons-only-the-name>}
   */
  const namingKey = (key: ReplKey): void => {
    const naming = state.naming;
    if (naming === null) { state.mode = "list"; draw(); return; }

    switch (key.kind) {
      case "escape":
        state.naming = null;
        state.mode = "list";
        state.message = null;
        draw();
        return;
      case "enter": {
        const typed = naming.buffer.title.trim();
        if (typed === "") {
          state.message = paint.red("a saved list needs a name");
          draw();
          return;
        }
        const name = slugify(typed);
        if (hasSavedList(store, name)) {
          state.message = paint.red(`a saved list named \`${name}\` already exists — pick another name`);
          draw();
          return;
        }
        try {
          const list = newSavedList(name, [...state.staged], todayIso());
          const outcome = saveSavedList(store, list);
          savedLists.push(list);
          state.staged = new Set();
          state.naming = null;
          state.mode = "list";
          state.message = null;
          emit([
            `  saved ${String(list.ids.length)} task${list.ids.length === 1 ? "" : "s"} as \`${name}\``,
            `  ${versionNote(outcome.version, outcome.note)}`,
          ]);
        } catch (thrown) {
          complain(thrown);
        }
        return;
      }
      // The naming buffer has no rags to step into and nothing above it to
      // arrow into — see the identical reasoning on `askKey`, just above.
      case "tab":
      case "shift-tab":
      case "filter":
      case "up":
      case "down":
      case "interrupt":
      case "eof":
        return;
      default:
        state.naming = { buffer: applyKey(naming.buffer, key) };
        state.message = null;
        draw();
        return;
    }
  };

  /** The task the list cursor is on, or null when the list is empty. */
  const under = (): Task | null => listed[state.selected - 1] ?? null;

  /**
   * {<Stepping UP off the top of the list lands back in the prompt, and
   * stepping down off the bottom stays put. Up-into-the-list and up-out-of-it
   * being the same key makes the prompt and the list one strip rather than two
   * screens with a door between them — and the asymmetry is deliberate: the
   * prompt is above the list on screen, so leaving it downwards would move the
   * cursor the wrong way. ^decision ^one-strip>}
   */
  const moveList = (delta: number): void => {
    const at = state.selected + delta;
    if (at < 1) {
      state.mode = "compose";
      state.selected = 1;
    } else {
      state.selected = Math.min(listed.length, at);
    }
    state.message = null;
    draw();
  };

  const enterList = (from: "top" | "bottom"): void => {
    if (listed.length === 0) return;
    state.mode = "list";
    state.selected = from === "top" ? 1 : listed.length;
    state.message = null;
    draw();
  };

  /** Run something over the selected task, reporting whatever it says. */
  const onSelected = (act: (task: Task) => readonly string[]): void => {
    const task = under();
    if (task === null) return;
    try {
      emit(act(task));
    } catch (thrown) {
      const text = thrown instanceof ReckonError ? `${thrown.code}: ${thrown.message}` : String(thrown);
      state.message = paint.red(text);
      draw();
    }
  };

  /**
   * {<Marking done from the list TOGGLES, because the key that closes a task
   * by accident has to be the key that reopens it. The undo writes `0`, not
   * the completion the task held before — reckon does not keep an undo stack,
   * and inventing a prior value would put a number on the record that nobody
   * claimed. The real prior value is in `reckon log`, one command away.
   * ^decision ^done-is-a-toggle>}
   */
  const toggleDone = (task: Task): readonly string[] => {
    const finished = isDone(task.completion);
    const next: Task = { ...task, completion: scalarCompletion(finished ? "0" : "1") };
    const outcome = finished
      ? saveTask(store, next, setSubject(task.id, renderCompletion(task.completion), "0"))
      : saveTask(store, next, doneSubject(task.id));
    return [`  ${taskLine(next, { id: true })}`, `  ${versionNote(outcome.version, outcome.note)}`];
  };

  /**
   * {<Enter on a row ADVANCES the task, and what "advance" means is the task's
   * own business: a binary one flips between done and not, and a laddered one
   * climbs to its next rung and wraps round to the bottom. That is one key
   * whose meaning is read off the record rather than off a mode, which is why
   * it can be the key you press without looking — and `rungs` is exactly the
   * declaration of what the steps are. ^decision ^enter-advances-the-task>}
   */
  const advance = (task: Task): readonly string[] => {
    const rungs = task.rungs;
    if (rungs === null || rungs.length === 0) return toggleDone(task);

    const here = completionPoint(task.completion);
    const at = rungs.findIndex((rung) => Number(rung) > here);
    const to = rungs[at === -1 ? 0 : at] ?? "0";
    const next: Task = { ...task, completion: scalarCompletion(to) };
    const from = renderCompletion(task.completion);
    const outcome = isDone(next.completion)
      ? saveTask(store, next, doneSubject(task.id))
      : saveTask(store, next, setSubject(task.id, from, to));
    return [`  ${taskLine(next, { id: true })}`, `  ${versionNote(outcome.version, outcome.note)}`];
  };

  const listKey = (key: ReplKey): void => {
    const task = under();
    switch (key.kind) {
      case "up": moveList(-1); return;
      case "down": moveList(1); return;
      case "escape":
        state.mode = "compose";
        state.message = null;
        draw();
        return;
      case "enter":
        onSelected(advance);
        return;
      case "filter":
        state.mode = "filter";
        state.menuAt = 0;
        state.message = null;
        draw();
        return;
      case "char":
        break;
      default:
        return;
    }

    switch (key.text) {
      case "x":
      case " ":
        onSelected(advance);
        return;
      case "s":
        onSelected((t) => runCommand(store, state, `/show ${t.id}`) ?? []);
        return;
      case "e":
        onSelected((t) => runCommand(store, state, `/edit ${t.id}`) ?? []);
        return;
      case "a":
        onSelected((t) => runCommand(store, state, `/after ${t.id}`) ?? []);
        return;
      // {<Shift+a and Shift+s are free — the terminal reports them as the
      // literal uppercase character, and nothing here reads "A" or "S" until
      // now — so staging sits right beside the lowercase keys it is a
      // capitalized cousin of, rather than needing to steal `a`/`s` from
      // `/after` and `/show`. ^decision ^shift-is-a-second-alphabet>}
      case "A":
        onSelected((t) => {
          state.staged = new Set(state.staged).add(t.id);
          return [paint.dim(`  staged ${t.id} (${String(state.staged.size)} total)`)];
        });
        return;
      case "S":
        if (state.staged.size === 0) {
          state.message = paint.dim("  nothing staged yet — press ⇧a on a task first");
          draw();
          return;
        }
        state.naming = { buffer: EMPTY };
        state.mode = "naming";
        state.message = null;
        draw();
        return;
      case "d":
        if (task === null) return;
        // {<A drop asks first, because `d` is one cell away from the arrows
        // that put the cursor there. The version is still taken either way, so
        // the confirmation is not what makes the removal recoverable — it is
        // what keeps a misplaced finger from writing a commit at all.
        // ^decision ^one-keystroke-never-deletes>}
        state.confirm = { id: task.id, prompt: `drop \`${task.id}\`? y to confirm, any other key cancels` };
        state.message = paint.red(state.confirm.prompt);
        draw();
        return;
      case "f":
        state.mode = "filter";
        state.menuAt = 0;
        state.message = null;
        draw();
        return;
      case "/":
        state.mode = "compose";
        state.composer = { ...EMPTY, title: "/", caret: 1 };
        state.message = null;
        draw();
        return;
      default:
        return;
    }
  };

  const menuKey = (key: ReplKey): void => {
    switch (key.kind) {
      case "up":
        state.menuAt = step(items, state.menuAt, -1);
        break;
      case "down":
        state.menuAt = step(items, state.menuAt, 1);
        break;
      case "enter":
        state.chosen = toggle(state.chosen, items[state.menuAt] ?? { kind: "group", label: "" });
        break;
      case "char":
        if (key.text === " ") {
          state.chosen = toggle(state.chosen, items[state.menuAt] ?? { kind: "group", label: "" });
        }
        break;
      case "filter":
      case "escape":
        // Leaving the menu lands on the list it just narrowed, which is the
        // whole point of having narrowed it — unless there is nothing left.
        state.mode = listed.length === 0 ? "compose" : "list";
        break;
      default:
        return;
    }
    state.message = null;
    draw();
  };

  /** A pending destructive act: `y` performs it, anything else calls it off. */
  const confirmKey = (key: ReplKey): void => {
    const pending = state.confirm;
    state.confirm = null;
    if (pending === null) return;
    if (key.kind === "char" && (key.text === "y" || key.text === "Y")) {
      try {
        const outcome = deleteTask(store, pending.id);
        state.message = null;
        emit([`  dropped ${pending.id}`, `  ${versionNote(outcome.version, outcome.note)}`]);
      } catch (thrown) {
        const text = thrown instanceof ReckonError ? `${thrown.code}: ${thrown.message}` : String(thrown);
        state.message = paint.red(text);
        draw();
      }
      return;
    }
    state.message = paint.dim("  kept");
    draw();
  };

  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  write("\x1b[?25l");
  emit([
    paint.bold("reckon"),
    paint.dim("  type a task and press enter · tab to add rags · /help for commands"),
  ]);

  stdin.on("data", (chunk: string) => {
    for (const key of decodeKeys(chunk)) {
      // A pending confirmation swallows the next key whatever the mode, so
      // there is no way to answer `drop this?` by accident with a cursor move.
      if (state.confirm !== null) { confirmKey(key); continue; }

      if (key.kind === "eof") { finish(0); return; }
      if (key.kind === "interrupt") {
        if (
          state.mode === "compose" &&
          state.composer.title === "" &&
          Object.keys(state.composer.values).length === 0
        ) {
          finish(130);
          return;
        }
        state.mode = "compose";
        state.composer = EMPTY;
        state.editing = null;
        state.asking = null;
        state.naming = null;
        state.message = null;
        draw();
        continue;
      }

      if (state.mode === "assign") { askKey(key); continue; }
      if (state.mode === "naming") { namingKey(key); continue; }
      if (state.mode === "filter") { menuKey(key); continue; }
      if (state.mode === "list") { listKey(key); continue; }

      switch (key.kind) {
        case "enter":
          submit();
          break;
        case "filter":
          state.mode = "filter";
          state.menuAt = 0;
          state.message = null;
          draw();
          break;
        case "up":
          enterList("bottom");
          break;
        case "down":
          enterList("top");
          break;
        case "escape":
          // Escape on the title abandons an edit; inside a rag it still just
          // returns focus to the title, which is `applyKey`'s business.
          if (state.editing !== null && view(state.composer, todayIso()).titleFocused) {
            state.editing = null;
            state.composer = EMPTY;
            state.message = paint.dim("  edit abandoned");
            draw();
            break;
          }
          state.composer = applyKey(state.composer, key);
          state.message = null;
          draw();
          break;
        default:
          state.composer = applyKey(state.composer, key);
          state.message = null;
          draw();
          break;
      }
    }
  });

  /**
   * {<A defer date arrives while nobody is typing, so something has to look
   * without being asked. The tick is a MINUTE and it redraws only when it has
   * something to say — a silent tick that repainted the block would move the
   * caret under the user's hands once a minute for no reason. The timer is
   * unref'd, so it is never the thing keeping the process alive.
   * ^decision ^the-clock-is-a-quiet-tick>}
   */
  const tick = setInterval(() => {
    if (finished) return;
    const notices = wakeNotices();
    if (notices.length === 0) return;
    write(eraseBlock(drawnHeight));
    drawnHeight = 0;
    write(`${notices.join("\n")}\n`);
    draw();
  }, 60_000);
  tick.unref?.();

  stdout.on("resize", resized);
  process.on("exit", restore);
  return closed;
}
