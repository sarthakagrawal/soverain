/**
 * `@soverain/reckon` — the composer: what a keystroke does to a half-written task.
 *
 * {<This module is PURE. It owns the whole interaction the REPL exists for —
 * type a title, press Tab, cycle the rags, fill them in — and it does so with
 * no terminal, no filesystem and no clock. `src/repl.ts` is the only module
 * that draws it. The split is not tidiness: an interaction reduced to
 * `(state, key) -> state` is the only kind that can be tested without driving
 * a pty, and the Tab-cycle IS the feature, so it is the part that must be
 * provably right. ^decision ^pure-composer>}
 *
 * {<Focus is one integer, not a mode flag. `TITLE_FOCUS` (-1) is the title
 * buffer and 0..n-1 are the rag fields, so Tab is `focus + 1` wrapped through
 * the title and Shift-Tab is its inverse. A separate boolean "am I in rag
 * mode" would admit the state where the mode says rags and the index says
 * title; this shape cannot represent that. ^invariant ^focus-is-an-index>}
 *
 * {<Field values are stored as the RAW TEXT the human typed, never as parsed
 * values, and are resolved only at submit. That is what lets `due` accept
 * `fri`, `+3d` and `2026-09-01` alike while the record on disk keeps exactly
 * one canonical form: the leniency lives in `resolveField`, one function, and
 * the record shape never learns about it. ^constraint ^raw-until-submit>}
 */
import { ReckonError, epochDayOf, isoDateOfEpochDay, scalarCompletion, type Task } from "./model.js";

// ─── fields ──────────────────────────────────────────────────────────────────

export type FieldKey =
  | "due" | "defer" | "after" | "prio" | "kind" | "project" | "tag" | "rungs" | "body";

export interface RagField {
  readonly key: FieldKey;
  /** What the strip shows when the field is empty. */
  readonly label: string;
  /** The one-line coaching shown while the field holds focus. */
  readonly hint: string;
}

/**
 * {<The order is the Tab order, and it is ranked by how often a human actually
 * fills the field: due and priority first because they are the two a task
 * almost always has, body last because it is the one that wants a real editor.
 * `kind` sits third so that turning a task into a decision is two Tabs away —
 * decisions are the record type the corpus most wants and the CLI made
 * hardest. ^decision ^tab-order>}
 */
/**
 * {<The strip is ordered by how often a hand reaches for it, not by how the
 * record is laid out: date, priority, project, context, then the two that make
 * a chain, then the structural rest. Tab is a cost paid per field crossed, so
 * the order IS the ranking of what people actually fill in.
 * ^decision ^strip-is-ordered-by-reach>}
 */
export const FIELDS: readonly RagField[] = [
  { key: "due", label: "due", hint: "2026-09-01 · today · tomorrow · +3d · +2w · fri · eom" },
  { key: "prio", label: "prio", hint: "0..1, or low · med · high · urgent" },
  { key: "project", label: "project", hint: "one project — #juneau-apartment · say it with a hash" },
  { key: "tag", label: "context", hint: "free rags, comma separated — home, eyes, health" },
  { key: "defer", label: "until", hint: "hide it until this date — same words as due" },
  { key: "after", label: "after", hint: "wait for the task before it — an id, or a prefix" },
  { key: "kind", label: "kind", hint: "task · decision" },
  { key: "rungs", label: "rungs", hint: "the ladder for this task — 0, 0.5, 1" },
  { key: "body", label: "note", hint: "free prose kept on the record" },
];

export const TITLE_FOCUS = -1;

// ─── state ───────────────────────────────────────────────────────────────────

export interface Composer {
  readonly title: string;
  /** Caret offset inside whichever buffer holds focus. */
  readonly caret: number;
  /** `TITLE_FOCUS` for the title, else an index into `FIELDS`. */
  readonly focus: number;
  readonly values: Readonly<Partial<Record<FieldKey, string>>>;
}

export const EMPTY: Composer = { title: "", caret: 0, focus: TITLE_FOCUS, values: {} };

export type Key =
  | { readonly kind: "char"; readonly text: string }
  | { readonly kind: "backspace" }
  | { readonly kind: "delete" }
  | { readonly kind: "left" }
  | { readonly kind: "right" }
  | { readonly kind: "home" }
  | { readonly kind: "end" }
  | { readonly kind: "tab" }
  | { readonly kind: "shift-tab" }
  | { readonly kind: "escape" }
  | { readonly kind: "kill-line" }
  | { readonly kind: "kill-word" };

function bufferOf(state: Composer): string {
  if (state.focus === TITLE_FOCUS) return state.title;
  const field = FIELDS[state.focus];
  return field === undefined ? "" : state.values[field.key] ?? "";
}

function withBuffer(state: Composer, text: string, caret: number): Composer {
  const clamped = Math.max(0, Math.min(text.length, caret));
  if (state.focus === TITLE_FOCUS) return { ...state, title: text, caret: clamped };
  const field = FIELDS[state.focus];
  if (field === undefined) return state;
  return { ...state, values: { ...state.values, [field.key]: text }, caret: clamped };
}

/**
 * {<Moving focus always parks the caret at the END of the field it lands on,
 * because every one of these buffers is short and the first thing a human does
 * on arriving at a filled field is amend its tail. Preserving a per-field caret
 * across a Tab would be more state for a worse landing. ^decision ^caret-on-move>}
 */
function focusOn(state: Composer, focus: number): Composer {
  const moved: Composer = { ...state, focus, caret: 0 };
  return { ...moved, caret: bufferOf(moved).length };
}

/** Tab order: title -> field 0 -> ... -> field n-1 -> title. */
export function nextFocus(focus: number): number {
  if (focus === TITLE_FOCUS) return FIELDS.length === 0 ? TITLE_FOCUS : 0;
  return focus + 1 >= FIELDS.length ? TITLE_FOCUS : focus + 1;
}

export function previousFocus(focus: number): number {
  if (focus === TITLE_FOCUS) return FIELDS.length - 1;
  return focus - 1 < 0 ? TITLE_FOCUS : focus - 1;
}

const WORD_BOUNDARY = /\s/;

export function applyKey(state: Composer, key: Key): Composer {
  const buffer = bufferOf(state);
  const caret = Math.max(0, Math.min(buffer.length, state.caret));

  switch (key.kind) {
    case "char":
      return withBuffer(state, buffer.slice(0, caret) + key.text + buffer.slice(caret), caret + key.text.length);
    case "backspace":
      if (caret === 0) return state;
      return withBuffer(state, buffer.slice(0, caret - 1) + buffer.slice(caret), caret - 1);
    case "delete":
      if (caret >= buffer.length) return state;
      return withBuffer(state, buffer.slice(0, caret) + buffer.slice(caret + 1), caret);
    case "left":
      return { ...state, caret: Math.max(0, caret - 1) };
    case "right":
      return { ...state, caret: Math.min(buffer.length, caret + 1) };
    case "home":
      return { ...state, caret: 0 };
    case "end":
      return { ...state, caret: buffer.length };
    case "tab":
      return focusOn(state, nextFocus(state.focus));
    case "shift-tab":
      return focusOn(state, previousFocus(state.focus));
    case "escape":
      // Esc is the one-keystroke way back to the title from anywhere.
      return state.focus === TITLE_FOCUS ? state : focusOn(state, TITLE_FOCUS);
    case "kill-line":
      return withBuffer(state, buffer.slice(caret), 0);
    case "kill-word": {
      let at = caret;
      while (at > 0 && WORD_BOUNDARY.test(buffer[at - 1] ?? "")) at -= 1;
      while (at > 0 && !WORD_BOUNDARY.test(buffer[at - 1] ?? "")) at -= 1;
      return withBuffer(state, buffer.slice(0, at) + buffer.slice(caret), at);
    }
  }
}

// ─── leniency ────────────────────────────────────────────────────────────────

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const RELATIVE = /^([+-]?)(\d+)([dwmy])?$/;
const IN_N = /^in (a|an|\d+) (day|week|month|year)s?$/;
const NEXT_UNIT = /^next (week|month|year)$/;

const WEEKDAYS: readonly string[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const MONTHS: readonly string[] = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/**
 * {<A time of day is REFUSED rather than rounded to its date, because reckon's
 * due date is a day — `^due<epochDay>` is the rag every query sorts on — and a
 * tool that silently drops the `3pm` you typed has told you it understood
 * something it did not. The refusal names the granularity so the next thing
 * typed is a date. ^invariant ^days-not-times>}
 */
const TIME_OF_DAY = /^(\d{1,2}([:.]\d{2})?\s?(am|pm)|\d{1,2}:\d{2}|noon|midday|midnight)$/;

export function looksLikeTime(raw: string): boolean {
  return TIME_OF_DAY.test(raw.trim().toLowerCase());
}

/** The month a name or three-letter prefix names, or -1. */
function monthOf(word: string): number {
  if (word.length < 3) return -1;
  return MONTHS.findIndex((month) => month === word || month.startsWith(word));
}

/** `today` shifted by whole months, with the day clamped into the shorter month. */
function shiftMonths(today: string, months: number): string {
  const [year = 0, month = 1, day = 1] = today.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, last)),
  )
    .toISOString()
    .slice(0, 10);
}

/** The next `month`/`day` on or after `today`, rolling into next year if it has passed. */
function nextCalendarDay(today: string, month: number, day: number, year: number | null): string {
  const [thisYear = 1970] = today.split("-").map(Number);
  const candidate = (inYear: number): string =>
    new Date(Date.UTC(inYear, month, day)).toISOString().slice(0, 10);
  if (year !== null) return candidate(year);
  const soonest = candidate(thisYear);
  return soonest >= today ? soonest : candidate(thisYear + 1);
}

/** The coming `wanted` weekday, strictly after `today`. */
function comingWeekday(today: string, wanted: number): string {
  // 1970-01-01 was a Thursday, so `(epochDay + 4) % 7` indexes WEEKDAYS.
  const base = epochDayOf(today);
  const current = (base + 4) % 7;
  const ahead = (wanted - current + 7) % 7;
  return isoDateOfEpochDay(base + (ahead === 0 ? 7 : ahead));
}

/**
 * {<A date shorthand resolves against a `today` passed IN, never against the
 * process clock. `fri` means a different day tomorrow, so a function that read
 * the clock would be a test that passes on Thursday and fails on Saturday —
 * and reckon's whole claim is that its records are reproducible. The CLI hands
 * it `today()`; the tests hand it a fixed Saturday. ^invariant ^injected-today>}
 *
 * {<A bare weekday resolves to the NEXT such day strictly after today. `fri`
 * typed on a Friday means the Friday coming, not the one being lived: a task
 * given a name-of-day due date is being pushed forward, never dated zero days
 * out. `next fri` and `this fri` mean the SAME day, because the two phrases
 * are used interchangeably by the same person within a week and a tool that
 * quietly puts a week between them is a tool that misses deadlines.
 * ^decision ^weekday-is-strictly-future>}
 *
 * {<Every phrase this reads is also what `@` reads inline — there is ONE date
 * grammar, so `due: next friday` typed in the rag and `@next friday` typed in
 * the line resolve through the same code to the same day. A second grammar for
 * the inline form is a second set of edge cases and a guaranteed divergence.
 * ^invariant ^one-date-grammar>}
 */
export function resolveDate(raw: string, today: string): string {
  const text = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (text === "") throw new ReckonError("RK001", "due is empty");
  if (looksLikeTime(text)) {
    throw new ReckonError(
      "RK001",
      `\`${raw}\` is a time of day — reckon dates are days: try \`tomorrow\` or \`2026-09-01\``,
    );
  }
  if (ISO_DATE.test(text)) {
    epochDayOf(text); // rejects 2026-13-40 and friends
    return text;
  }

  const base = epochDayOf(today);
  if (text === "today" || text === "tod") return today;
  if (text === "tomorrow" || text === "tom" || text === "tmrw") return isoDateOfEpochDay(base + 1);
  if (text === "yesterday" || text === "yest") return isoDateOfEpochDay(base - 1);

  const relative = RELATIVE.exec(text);
  if (relative !== null) {
    // A bare number is days; `3` and `+3` are the same push. A bare number with
    // no sign and no unit is still days, which is what `+3` already meant.
    const sign = relative[1] === "-" ? -1 : 1;
    const count = sign * Number(relative[2]);
    const unit = relative[3] ?? "d";
    if (unit === "m") return shiftMonths(today, count);
    if (unit === "y") return shiftMonths(today, count * 12);
    return isoDateOfEpochDay(base + count * (unit === "w" ? 7 : 1));
  }

  const inN = IN_N.exec(text);
  if (inN !== null) {
    const word = inN[1] ?? "1";
    const count = word === "a" || word === "an" ? 1 : Number(word);
    const unit = inN[2] ?? "day";
    if (unit === "month") return shiftMonths(today, count);
    if (unit === "year") return shiftMonths(today, count * 12);
    return isoDateOfEpochDay(base + count * (unit === "week" ? 7 : 1));
  }

  const nextUnit = NEXT_UNIT.exec(text);
  if (nextUnit !== null) {
    if (nextUnit[1] === "month") return shiftMonths(today, 1);
    if (nextUnit[1] === "year") return shiftMonths(today, 12);
    return isoDateOfEpochDay(base + 7);
  }

  if (text === "eom") {
    const date = new Date(`${today}T00:00:00Z`);
    const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0);
    return new Date(end).toISOString().slice(0, 10);
  }
  if (text === "eoy") return `${today.slice(0, 4)}-12-31`;

  const bare = /^(?:next |this )?([a-z]+)$/.exec(text);
  const dayWord = bare?.[1] ?? "";
  const wanted = dayWord === "" ? -1 : WEEKDAYS.findIndex((day) => dayWord.startsWith(day));
  if (wanted !== -1 && dayWord.length <= 9) return comingWeekday(today, wanted);

  // `sep 1`, `sep 1 2027`, `1 sep` — a month name and a day, in either order.
  const named = /^([a-z]+) (\d{1,2})(?: (\d{4}))?$/.exec(text)
    ?? /^(\d{1,2}) ([a-z]+)(?: (\d{4}))?$/.exec(text);
  if (named !== null) {
    const [, first = "", second = "", year] = named;
    const monthWord = /^\d/.test(first) ? second : first;
    const dayNumber = Number(/^\d/.test(first) ? first : second);
    const month = monthOf(monthWord);
    if (month !== -1 && dayNumber >= 1 && dayNumber <= 31) {
      const resolved = nextCalendarDay(today, month, dayNumber, year === undefined ? null : Number(year));
      epochDayOf(resolved); // rejects `feb 31`, which Date would have rolled forward
      if (Number(resolved.slice(8, 10)) !== dayNumber) {
        throw new ReckonError("RK001", `\`${raw}\` is not a real day of that month`);
      }
      return resolved;
    }
  }

  throw new ReckonError("RK001", `\`${raw}\` is not a date — try 2026-09-01, tomorrow, +3d or fri`);
}

/**
 * {<A bang RUN is a priority, and the run you type is the run the list draws
 * back: `!` is 0.5, `!!` is 0.8, `!!!` is 0.95, which are exactly the values
 * `bangs()` renders as one, two and three. A scale whose input and output
 * disagree — type `!!`, read `!!!` — teaches you to stop trusting the column.
 * ^invariant ^bangs-round-trip>}
 */
const BANG_RUNS: Readonly<Record<string, string>> = { "!": "0.5", "!!": "0.8", "!!!": "0.95" };

/** `resolvePriority` as a question: `null` when it is not one. */
export function tryPriority(raw: string): string | null {
  try {
    return resolvePriority(raw);
  } catch {
    return null;
  }
}

/** `resolveDate` as a question rather than a demand: `null` when it is not a date. */
export function tryDate(raw: string, today: string): string | null {
  try {
    return resolveDate(raw, today);
  } catch {
    return null;
  }
}

const PRIORITY_WORDS: Readonly<Record<string, string>> = {
  low: "0.2",
  med: "0.5",
  medium: "0.5",
  high: "0.8",
  urgent: "0.95",
};

export function resolvePriority(raw: string): string {
  const text = raw.trim().toLowerCase();
  if (text === "") throw new ReckonError("RK001", "prio is empty");
  const word = PRIORITY_WORDS[text];
  if (word !== undefined) return word;
  if (!/^\d+(\.\d+)?$/.test(text)) {
    throw new ReckonError("RK001", `\`${raw}\` is not a priority — try 0.8, or low/med/high/urgent`);
  }
  const value = Number(text);
  if (value < 0 || value > 1) {
    throw new ReckonError("RK001", `priority must be between 0 and 1, got \`${raw}\``);
  }
  return text;
}

function splitList(raw: string): readonly string[] {
  return raw
    .split(/[,\s]+/)
    .map((item) => item.trim().replace(/^\^/, ""))
    .filter((item) => item !== "");
}

// ─── the inline line ─────────────────────────────────────────────────────────

const RAG_NAME = /^[A-Za-z][A-Za-z0-9-]*$/;

/**
 * {<A tag is LOWERCASED on the way in, exactly as `#project` is. Uppercase rag
 * letters exist in renown only under the `renown/1.1` directive, and a reckon
 * record does not carry one — so `@DC` captured as typed serialized to `^DC`
 * and wrote a record reckon itself could not read back. The friendlier half of
 * refusing to write what we cannot read is lowering the capital rather than
 * refusing the line: nobody typing `@DC` meant a different tag from `@dc`.
 * ^invariant ^tags-are-lowercase>}
 */
export function normalizeTag(raw: string): string {
  return raw.trim().replace(/^\^/, "").toLowerCase();
}

/**
 * {<A project name is hyphen-separated words and nothing else — no leading or
 * trailing hyphen, no run of two. It is going onto the record as a rag name,
 * where `^project(juneau--apartment)` and `^project(-juneau)` are shapes the
 * corpus would carry forever, and it is what a person types after `#` a dozen
 * times a day. ^invariant ^a-project-name-is-a-handle>}
 */
const PROJECT_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** How many words after an `@` a date phrase may span — `sep 1 2027` is the longest. */
const PHRASE_WORDS = 3;

/**
 * What an `@` in the title turned out to mean.
 *
 * {<ONE sigil, two readings, and the TEXT decides which: `@` followed by
 * something the date grammar can read is a due date, and `@` followed by a
 * word is a context. Two sigils would be the obvious design and the wrong one
 * — the hand does not want to remember which of `@` and `!` was the date while
 * the sentence is still being typed, and the two vocabularies do not overlap:
 * no context is named `tomorrow` that was not asking for this. Where they do
 * collide — `@tom` is tomorrow to the grammar and a person to everyone else —
 * `@^tom` forces the context reading, because the caret is already trained to
 * `^` as reckon's rag sigil. ^decision ^one-sigil-two-readings>}
 *
 * {<The `@` must open a WORD. `dave@example.com` is an email address, not a
 * context called `example.com`, and a to-do tool that eats addresses out of
 * titles is one you stop typing addresses into. ^invariant ^at-opens-a-word>}
 */
export interface Inline {
  /** The title with its `@` tokens lifted out — what the record will carry. */
  readonly title: string;
  /** The resolved due date, or `null` when the line named none. */
  readonly due: string | null;
  /** The words `due` was read from, so the strip can show its provenance. */
  readonly dueFrom: string | null;
  /** The resolved priority, or `null` when the line named none. */
  readonly priority: string | null;
  /** The project the line named with `#`, or `null`. */
  readonly project: string | null;
  readonly tags: readonly string[];
  /** Human sentences about `@` tokens that could not be read either way. */
  readonly problems: readonly string[];
}

/**
 * Read the `@` tokens out of a title.
 *
 * {<A date phrase is matched GREEDILY, longest first, and never across the
 * next `@`. `@sep 1 hour of practice` is due September 1st with `hour of
 * practice` left in the title, because `sep 1 hour` is not a date and `sep 1`
 * is; `@home @tomorrow` cannot read `home @tomorrow` as one phrase because the
 * span stops at the marker. Shortest-first would make `@in 2 weeks` mean today
 * plus nothing, which is the failure that makes people stop typing dates.
 * ^decision ^longest-phrase-wins>}
 *
 * {<Two `@dates` in one line: the LAST wins, because retyping a date is how a
 * person corrects one. Two `@contexts` both stick, because contexts are a set.
 * ^decision ^last-date-wins>}
 */
export function parseInline(title: string, today: string): Inline {
  const words: { text: string; start: number; end: number }[] = [];
  const scan = /\S+/g;
  for (let found = scan.exec(title); found !== null; found = scan.exec(title)) {
    words.push({ text: found[0], start: found.index, end: found.index + found[0].length });
  }

  const isMarker = (at: number): boolean => (words[at]?.text ?? "").startsWith("@");
  const cuts: [number, number][] = [];
  const tags: string[] = [];
  const problems: string[] = [];
  let due: string | null = null;
  let dueFrom: string | null = null;
  let priority: string | null = null;
  let project: string | null = null;

  for (let i = 0; i < words.length; ) {
    const word = words[i];
    if (word === undefined) {
      i += 1;
      continue;
    }

    // {<`!` is its own sigil because priority is its own question. `@` asks
    // WHEN or WHERE and answers with a date or a word; `!` asks HOW MUCH, and
    // the answer is a run of the same character — `!!!` is the priority AND
    // the picture of it, which is the one place a second sigil earns its keep.
    // ^decision ^bang-is-priority>}
    if (word.text.startsWith("!")) {
      const said = word.text;
      const run = /^!+$/.test(said) ? BANG_RUNS[said] ?? null : null;
      const named = /^!+$/.test(said) ? null : tryPriority(said.replace(/^!/, ""));
      if (run !== null || named !== null) {
        priority = run ?? named;
        cuts.push([word.start, word.end]);
      } else {
        problems.push(
          `\`${said}\` is not a priority — try \`!\`, \`!!\`, \`!!!\`, \`!high\` or \`!0.8\``,
        );
      }
      i += 1;
      continue;
    }

    // {<`#` is the project sigil, and a third sigil is justified by the same
    // test the second one passed: it asks a question the others cannot. `@`
    // answers WHEN or WHERE and may answer several times; `#` answers WHICH
    // ONE, and answering it twice is a mistake worth naming rather than a set
    // to union. The character is the one every other tool already spends on
    // exactly this — a hashtag is the shape of a project handle.
    // ^decision ^hash-is-the-project>}
    if (word.text.startsWith("#") && word.text.length > 1) {
      const name = word.text.slice(1).toLowerCase();
      if (!PROJECT_NAME.test(name)) {
        problems.push(
          `\`${word.text}\` is not a project — hyphen-separated words, like \`#juneau-apartment\``,
        );
      } else if (project !== null && project !== name) {
        problems.push(`a task belongs to one project — \`#${project}\` or \`#${name}\`, not both`);
      } else {
        project = name;
        cuts.push([word.start, word.end]);
      }
      i += 1;
      continue;
    }

    if (!word.text.startsWith("@") || word.text.length === 1) {
      i += 1;
      continue;
    }
    const body = word.text.slice(1);

    if (body.startsWith("^")) {
      const name = body.slice(1);
      if (RAG_NAME.test(name)) {
        tags.push(normalizeTag(name));
        cuts.push([word.start, word.end]);
      } else {
        problems.push(`\`${word.text}\` is not a rag name — letters, digits and dashes`);
      }
      i += 1;
      continue;
    }

    // A phrase runs to the next marker at the furthest, and never past it.
    let reach = 1;
    while (reach < PHRASE_WORDS && i + reach < words.length && !isMarker(i + reach)) reach += 1;

    let span = 0;
    for (let width = reach; width >= 1 && span === 0; width -= 1) {
      const phrase = [body, ...words.slice(i + 1, i + width).map((w) => w.text)].join(" ");
      const resolved = tryDate(phrase, today);
      if (resolved === null) continue;
      due = resolved;
      dueFrom = phrase;
      span = width;
    }
    if (span > 0) {
      cuts.push([word.start, words[i + span - 1]?.end ?? word.end]);
      i += span;
      continue;
    }

    if (looksLikeTime(body)) {
      problems.push(
        `\`${word.text}\` is a time of day — reckon dates are days: try \`@tomorrow\` or \`@2026-09-01\``,
      );
    } else if (RAG_NAME.test(body)) {
      tags.push(normalizeTag(body));
      cuts.push([word.start, word.end]);
    } else {
      problems.push(
        `\`${word.text}\` is neither a date nor a rag name — try \`@fri\` or \`@home\``,
      );
    }
    i += 1;
  }

  // Lift each token out with one of the spaces that surrounded it, so removing
  // it from the middle of a title leaves the title spaced as it was typed.
  let kept = "";
  let at = 0;
  for (const [from, to] of cuts) {
    let cutFrom = Math.max(at, from);
    let cutTo = to;
    if (cutFrom > at && /\s/.test(title[cutFrom - 1] ?? "")) cutFrom -= 1;
    else if (/\s/.test(title[cutTo] ?? "")) cutTo += 1;
    kept += title.slice(at, cutFrom);
    at = cutTo;
  }
  kept += title.slice(at);

  return { title: kept.trim(), due, dueFrom, priority, project, tags, problems };
}

/** The tags a composer will write: what the line named, then what the rag holds. */
function mergedTags(inline: Inline, fieldRaw: string): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of [...inline.tags, ...splitList(fieldRaw)].map(normalizeTag)) {
    if (seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

/**
 * {<A due date given BOTH inline and in the rag is an error, not a silent
 * precedence rule. Whichever side lost, the tool would be carrying a date the
 * human typed and did not get — and the whole reason to say the version out
 * loud on every save is that reckon does not quietly disagree with you. When
 * the two agree, there is nothing to complain about. ^invariant ^due-said-twice>}
 */
function saidTwice(
  label: string,
  spoken: string,
  rag: string,
  fromLine: string | null,
  fromRag: string | null,
): string | null {
  if (rag.trim() === "" || fromLine === null) return null;
  if (fromRag === null || fromRag === fromLine) return null;
  return `${label} given twice — \`${spoken}\` in the line (${fromLine}) and \`${rag.trim()}\` in the rag (${fromRag})`;
}

function conflicts(state: Composer, inline: Inline, today: string): readonly string[] {
  const dueRag = state.values.due ?? "";
  const prioRag = state.values.prio ?? "";
  return [
    saidTwice("due", `@${inline.dueFrom ?? ""}`, dueRag, inline.due, tryDate(dueRag.trim(), today)),
    saidTwice("prio", `!${inline.priority ?? ""}`, prioRag, inline.priority, tryPriority(prioRag.trim())),
  ].filter((problem): problem is string => problem !== null);
}

/**
 * The one-field validation the strip shows live: `null` when the field is
 * empty or good, a human sentence when it is not.
 */
export function fieldError(key: FieldKey, raw: string, today: string): string | null {
  if (raw.trim() === "") return null;
  try {
    resolveField(key, raw, today);
    return null;
  } catch (thrown) {
    return thrown instanceof ReckonError ? thrown.message : String(thrown);
  }
}

function resolveField(key: FieldKey, raw: string, today: string): void {
  switch (key) {
    case "due":
    case "defer":
      resolveDate(raw, today);
      return;
    case "after": {
      const text = raw.trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(text)) {
        throw new ReckonError("RK001", `\`${text}\` is not a task id`);
      }
      return;
    }
    case "prio":
      resolvePriority(raw);
      return;
    case "kind": {
      const text = raw.trim().toLowerCase();
      if (text !== "task" && text !== "decision") {
        throw new ReckonError("RK001", `kind must be \`task\` or \`decision\`, got \`${raw}\``);
      }
      return;
    }
    case "rungs": {
      for (const rung of splitList(raw)) {
        if (!/^-?\d+(\.\d+)?$/.test(rung)) {
          throw new ReckonError("RK001", `rung \`${rung}\` is not a decimal`);
        }
      }
      return;
    }
    case "project": {
      if (!PROJECT_NAME.test(raw.trim())) {
        throw new ReckonError(
          "RK001",
          `\`${raw.trim()}\` is not a project — hyphen-separated words, like \`juneau-apartment\``,
        );
      }
      return;
    }
    case "tag": {
      for (const tag of splitList(raw)) {
        if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(tag)) {
          throw new ReckonError("RK001", `\`${tag}\` is not a rag name — letters, digits and dashes`);
        }
      }
      return;
    }
    case "body":
      return;
  }
}

/** Every live complaint the composer has, title first. */
export function errors(state: Composer, today: string): readonly string[] {
  const found: string[] = [];
  const inline = parseInline(state.title, today);
  // The title that must not be empty is the one the RECORD gets: a line that
  // is nothing but `@home` has named a context and no task.
  if (inline.title === "") found.push("a task needs a title");
  found.push(...inline.problems);
  for (const field of FIELDS) {
    const problem = fieldError(field.key, state.values[field.key] ?? "", today);
    if (problem !== null) found.push(`${field.label}: ${problem}`);
  }
  found.push(...conflicts(state, inline, today));
  return found;
}

// ─── the draft ───────────────────────────────────────────────────────────────

/**
 * Turn the composer into the task the store will write. `id` is supplied by
 * the caller because uniqueness is a fact about the store, not about the keys
 * that were pressed.
 */
export function draft(state: Composer, id: string, today: string): Task {
  const problems = errors(state, today);
  const first = problems[0];
  if (first !== undefined) throw new ReckonError("RK001", first);

  const raw = (key: FieldKey): string => (state.values[key] ?? "").trim();
  const kindRaw = raw("kind").toLowerCase();
  const rungsRaw = raw("rungs");
  const inline = parseInline(state.title, today);
  const title = inline.title;

  return {
    id,
    title,
    kind: kindRaw === "decision" ? "decision" : "task",
    created: today,
    due: raw("due") === "" ? inline.due : resolveDate(raw("due"), today),
    defer: raw("defer") === "" ? null : resolveDate(raw("defer"), today),
    after: raw("after") === "" ? null : raw("after"),
    completion: scalarCompletion("0"),
    rungs: rungsRaw === "" ? null : [...splitList(rungsRaw)],
    priority: raw("prio") === "" ? inline.priority : resolvePriority(raw("prio")),
    project: raw("project") === "" ? inline.project : raw("project").trim().toLowerCase(),
    tags: [...mergedTags(inline, raw("tag"))],
    body: raw("body"),
    question: kindRaw === "decision" ? title : null,
    options: [],
    recommendation: null,
    defaultIfUnanswered: null,
    answer: null,
  };
}

/**
 * The composer fields a task's own values fill — the inverse of `draft`, over
 * exactly the fields the prompt owns.
 *
 * {<One function answers "which cell does this fact live in", and both callers
 * use it: loading a record back for an edit, and working out what a filter
 * added to a task that has not been written yet. Two hand-written copies of
 * this mapping would disagree the first time a field was added, and the
 * disagreement would be a rag strip that did not describe the record it was
 * about to mint. ^invariant ^one-mapping-from-record-to-cells>}
 */
export function fieldsOf(task: Task): Readonly<Partial<Record<FieldKey, string>>> {
  const values: Partial<Record<FieldKey, string>> = {};
  if (task.due !== null) values.due = task.due;
  if (task.defer !== null) values.defer = task.defer;
  if (task.after !== null) values.after = task.after;
  if (task.project !== null) values.project = task.project;
  if (task.priority !== null) values.prio = task.priority;
  if (task.kind === "decision") values.kind = "decision";
  if (task.tags.length > 0) values.tag = task.tags.join(", ");
  if (task.rungs !== null) values.rungs = task.rungs.join(", ");
  if (task.body !== "") values.body = task.body;
  return values;
}

/** The id a preview draft carries. It is never written; nothing may read it. */
const PREVIEW_ID = "preview";

/**
 * The task the composer would produce if Enter were pressed now, or `null`
 * while what has been typed cannot be read as one.
 *
 * {<A preview stands in a title when none has been typed, because an empty
 * prompt is exactly when a person most needs to see what the filter is about
 * to hand them — they have just narrowed the list and are deciding what to
 * type. Refusing to preview an untitled draft would make the inheritance
 * appear only after the first character, which reads as the tool changing its
 * mind. The stand-in never reaches disk: `openTask` drafts again, with the
 * real title and the real id. ^decision ^preview-an-empty-prompt>}
 */
export function preview(state: Composer, today: string): Task | null {
  const inline = parseInline(state.title, today);
  const titled = inline.title === "" ? { ...state, title: `${state.title} task`.trim() } : state;
  try {
    return draft(titled, PREVIEW_ID, today);
  } catch {
    return null;
  }
}

// ─── the view ────────────────────────────────────────────────────────────────

/**
 * The mark a cell wears when the ACTIVE FILTER supplied its value.
 *
 * {<`+` and not `@`, `!`, `#` or `^`, because every one of those is a
 * character a person types and this is the one provenance nobody typed. It
 * reads as what it is — something added — and it is one cell wide, which is
 * what the strip's width arithmetic is built on.
 * ^decision ^the-filter-wears-a-mark-of-its-own>}
 */
export const FILTER_SIGIL = "+";

export interface FieldView {
  readonly key: FieldKey;
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  readonly focused: boolean;
  readonly filled: boolean;
  readonly error: string | null;
  /**
   * Where this cell's value came from, when it did not come from the cell:
   * the sigil the TITLE supplied it with (`@` or `!`), or `FILTER_SIGIL` when
   * the active filter did. `null` when the value is the field's own.
   *
   * {<A third provenance, not a second meaning for the first two. An inherited
   * value that wore `@` would claim to have been typed, and the one thing a
   * person has to be able to tell about a rag they did not put there is that
   * they did not put it there. ^invariant ^inheritance-is-visible-before-enter>}
   */
  readonly sigil: string | null;
}

export interface ComposerView {
  readonly title: string;
  readonly titleFocused: boolean;
  /** Caret offset within whichever buffer is focused. */
  readonly caret: number;
  readonly fields: readonly FieldView[];
  /** The hint for the focused field; `null` while the title holds focus. */
  readonly hint: string | null;
}

/**
 * {<The view is data, not escape codes. `src/repl.ts` decides what a focused
 * field looks like; this decides what is true about it. That is what keeps the
 * composer testable without a terminal, and it is why `error` is a sentence
 * rather than a colour. ^constraint ^view-is-data>}
 */
export function view(
  state: Composer,
  today: string,
  inherited: Readonly<Partial<Record<FieldKey, string>>> = {},
): ComposerView {
  const inline = parseInline(state.title, today);
  const fields = FIELDS.map((field, index) => {
    const raw = state.values[field.key] ?? "";
    const focused = state.focus === index;
    // {<A focused cell shows the BUFFER, never the merged reading, because the
    // caret is about to edit whatever is under it. An unfocused cell shows what
    // the record will actually get, marked `line` when the title supplied any
    // of it — so `@tomorrow` visibly becomes a due date as it is typed, and the
    // due date you then Tab into is still the one you can edit.
    // ^invariant ^focused-cell-shows-the-buffer>}
    const empty = raw.trim() === "";
    // {<The PROJECT joined the three that report their provenance, because
    // §1's inheritance made its absence a lie: under a `#deck` filter the
    // cell said `+deck` until `#kitchen` was typed and then said nothing at
    // all, so the one keystroke that overrides an inherited value looked like
    // the keystroke that cleared it. A cell that shows what the record will
    // get has to show it however it was said. ^decision ^every-lifted-value-reports-itself>}
    const fromLine = focused
      ? null
      : field.key === "due" && empty
        ? inline.due
        : field.key === "prio" && empty
          ? inline.priority
          : field.key === "project" && empty
            ? inline.project
            : field.key === "tag" && inline.tags.length > 0
              ? mergedTags(inline, raw).join(", ")
              : null;
    // {<What the FILTER supplied outranks what the title supplied in the cell,
    // not on the record: `inherited` is already the difference the imprint
    // makes to this exact draft, so it has taken the title's value into
    // account and any cell it names is a cell the filter is about to change.
    // Where both contributed — a context typed and a context inherited land in
    // the same cell — the filter's mark is the one to show, because it is the
    // one nobody typed. ^decision ^show-the-provenance-nobody-typed>}
    const fromFilter = focused ? undefined : inherited[field.key];
    const value = fromFilter ?? fromLine ?? raw;
    return {
      key: field.key,
      label: field.label,
      hint: field.hint,
      value,
      focused,
      filled: value.trim() !== "",
      error: fieldError(field.key, raw, today),
      sigil:
        fromFilter !== undefined
          ? FILTER_SIGIL
          : fromLine === null
            ? null
            : field.key === "prio"
              ? "!"
              : field.key === "project"
                ? "#"
                : "@",
    };
  });
  const focused = state.focus === TITLE_FOCUS ? undefined : FIELDS[state.focus];
  return {
    title: state.title,
    titleFocused: state.focus === TITLE_FOCUS,
    caret: Math.max(0, Math.min(bufferOf(state).length, state.caret)),
    fields,
    hint: focused === undefined ? null : focused.hint,
  };
}
