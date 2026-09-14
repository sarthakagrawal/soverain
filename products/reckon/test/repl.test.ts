import { describe, expect, test } from "bun:test";

import { EMPTY, FILTER_SIGIL, applyKey, view, type Composer } from "../src/compose.ts";
import {
  clip,
  decodeKeys,
  inheritedFields,
  renderScreen,
  rowsOf,
  visibleWidth,
  withHeading,
  type ListRow,
  type Row,
  type Screen,
} from "../src/repl.ts";
import { scalarCompletion, type Task, type Wait } from "../src/model.ts";
import { dueHeadings, taskLine } from "../src/format.ts";
import type { Chosen } from "../src/filters.ts";

const TODAY = "2026-08-29";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "get-eye-appointment",
    title: "get eye appointment",
    kind: "task",
    created: TODAY,
    due: "2026-09-01",
    defer: null,
    after: null,
    project: null,
    completion: scalarCompletion("0"),
    rungs: null,
    priority: null,
    tags: [],
    body: "",
    question: null,
    options: [],
    recommendation: null,
    defaultIfUnanswered: null,
    answer: null,
    ...overrides,
  };
}

function screen(composer: Composer, rows: readonly Row[] = [], over: Partial<Screen> = {}): Screen {
  return {
    rows,
    composer: view(composer, TODAY),
    message: null,
    showDone: false,
    showIds: false,
    total: rows.length,
    mode: "compose",
    selected: null,
    menu: null,
    filters: [],
    asleep: 0,
    queued: 0,
    unreadable: 0,
    editing: null,
    headed: false,
    asking: null,
    naming: null,
    staged: null,
    ...over,
  };
}

/** Rendering without colour is exactly the text, which is what these assert on. */
const PLAIN = {
  dim: (t: string) => t,
  bold: (t: string) => t,
  reverse: (t: string) => `<${t}>`,
  red: (t: string) => t,
  green: (t: string) => t,
  cyan: (t: string) => t,
};

/** A caret marker one cell wide, matching what reverse video actually costs. */
const CARET = { ...PLAIN, reverse: () => "▮" };

describe("decoding keystrokes", () => {
  test("printable text becomes one char key per code point", () => {
    expect(decodeKeys("hi")).toEqual([
      { kind: "char", text: "h" },
      { kind: "char", text: "i" },
    ]);
  });

  test("tab and shift-tab are distinguished", () => {
    expect(decodeKeys("\t")).toEqual([{ kind: "tab" }]);
    expect(decodeKeys("\x1b[Z")).toEqual([{ kind: "shift-tab" }]);
  });

  test("both carriage return and newline submit", () => {
    expect(decodeKeys("\r")).toEqual([{ kind: "enter" }]);
    expect(decodeKeys("\n")).toEqual([{ kind: "enter" }]);
  });

  test("arrows, home, end and delete decode", () => {
    expect(decodeKeys("\x1b[A")).toEqual([{ kind: "up" }]);
    expect(decodeKeys("\x1b[B")).toEqual([{ kind: "down" }]);
    expect(decodeKeys("\x1b[C")).toEqual([{ kind: "right" }]);
    expect(decodeKeys("\x1b[D")).toEqual([{ kind: "left" }]);
    expect(decodeKeys("\x1b[H")).toEqual([{ kind: "home" }]);
    expect(decodeKeys("\x1b[F")).toEqual([{ kind: "end" }]);
    expect(decodeKeys("\x1b[3~")).toEqual([{ kind: "delete" }]);
  });

  test("control keys decode to their editing verbs", () => {
    expect(decodeKeys("\x7f")).toEqual([{ kind: "backspace" }]);
    expect(decodeKeys("\x03")).toEqual([{ kind: "interrupt" }]);
    expect(decodeKeys("\x04")).toEqual([{ kind: "eof" }]);
    expect(decodeKeys("\x15")).toEqual([{ kind: "kill-line" }]);
    expect(decodeKeys("\x17")).toEqual([{ kind: "kill-word" }]);
    expect(decodeKeys("\x01")).toEqual([{ kind: "home" }]);
    expect(decodeKeys("\x05")).toEqual([{ kind: "end" }]);
  });

  test("a bare escape is escape, and never leaks its bracket into the buffer", () => {
    expect(decodeKeys("\x1b")).toEqual([{ kind: "escape" }]);
    const stray = decodeKeys("\x1bq");
    expect(stray.some((k) => k.kind === "char" && k.text === "[")).toBe(false);
  });

  test("a paste arrives as one chunk and every character survives", () => {
    const keys = decodeKeys("get eye appointment\r");
    expect(keys.filter((k) => k.kind === "char").length).toBe(19);
    expect(keys.at(-1)).toEqual({ kind: "enter" });
  });

  test("a chunk carrying several keys decodes in order", () => {
    expect(decodeKeys("a\t\x1b[Zb")).toEqual([
      { kind: "char", text: "a" },
      { kind: "tab" },
      { kind: "shift-tab" },
      { kind: "char", text: "b" },
    ]);
  });

  test("multi-byte characters decode as single keys", () => {
    expect(decodeKeys("café")).toEqual([
      { kind: "char", text: "c" },
      { kind: "char", text: "a" },
      { kind: "char", text: "f" },
      { kind: "char", text: "é" },
    ]);
  });
});

describe("the drawn block", () => {
  test("an empty store still draws a prompt and a rag strip", () => {
    const lines = renderScreen(screen(EMPTY), 80, PLAIN);
    expect(lines.join("\n")).toContain("nothing open");
    expect(lines.some((l) => l.startsWith("▸"))).toBe(true);
    expect(lines.join("\n")).toContain("due ·");
  });

  test("the caret is drawn inside the title", () => {
    const composer = applyKey(applyKey(EMPTY, { kind: "char", text: "a" }), { kind: "left" });
    const prompt = renderScreen(screen(composer), 80, PLAIN).find((l) => l.startsWith("▸"));
    expect(prompt).toBe("▸ <a>");
  });

  test("with focus on a rag field the caret leaves the title", () => {
    const composer = applyKey(applyKey(EMPTY, { kind: "char", text: "a" }), { kind: "tab" });
    const lines = renderScreen(screen(composer), 80, PLAIN);
    expect(lines.find((l) => l.startsWith("▸"))).toBe("▸ a");
    expect(lines.join("\n")).toContain("due < >");
  });

  test("the footer coaches the focused field", () => {
    const idle = renderScreen(screen(EMPTY), 80, PLAIN).at(-1) ?? "";
    expect(idle).toContain("@tomorrow");
    expect(idle).toContain("!! priority");
    expect(idle).toContain("⇥ rags");
    expect(idle).toContain("↑↓ list");
    expect(idle).toContain("^f filter");
    const onDue = renderScreen(screen(applyKey(EMPTY, { kind: "tab" })), 80, PLAIN).at(-1) ?? "";
    expect(onDue).toContain("tomorrow");
  });

  test("the footer stops promising that enter opens the task once a rag holds focus", () => {
    const onDue = renderScreen(screen(applyKey(EMPTY, { kind: "tab" })), 80, PLAIN).at(-1) ?? "";
    expect(onDue).toContain("back to title");
    expect(onDue).not.toContain("open the task");
  });

  test("rows are numbered so a command can name one", () => {
    const rows: readonly Row[] = [
      { kind: "task", index: 1, task: task() },
      { kind: "task", index: 2, task: task({ id: "other", title: "other" }) },
    ];
    const lines = renderScreen(screen(EMPTY, rows), 80, PLAIN);
    expect(lines.some((l) => l.startsWith("   1. "))).toBe(true);
    expect(lines.some((l) => l.startsWith("   2. "))).toBe(true);
    expect(lines.join("\n")).toContain("2 shown of 2");
  });

  /**
   * {<The list line carries the completion ONCE. A ten-cell bar drawn from the
   * same number said `---------- 0` on every open task — a column of noise for
   * a fact the next column already stated. ^regression ^no-bar>}
   */
  test("no row draws a completion bar beside the completion", () => {
    const rows: readonly Row[] = [{ kind: "task", index: 1, task: task() }];
    const drawn = renderScreen(screen(EMPTY, rows), 120, PLAIN).join("\n");
    expect(drawn).not.toContain("----------");
    expect(drawn).toContain("get eye appointment");
  });

  /**
   * {<`slugify` derives the id from the title, so a list drawing both prints
   * the same words twice on every short task — `call-ma  call ma` — and the
   * eye has to check each pair before believing it is one row.
   * ^regression ^id-behind-a-flag>}
   */
  test("the id is off by default and on when asked for", () => {
    const rows: readonly Row[] = [{ kind: "task", index: 1, task: task() }];
    const off = renderScreen(screen(EMPTY, rows), 120, PLAIN).join("\n");
    expect(off).not.toContain("get-eye-appointment");
    const on = renderScreen(screen(EMPTY, rows, { showIds: true }), 120, PLAIN).join("\n");
    expect(on).toContain("get-eye-appointment");
  });

  test("the list cursor marks exactly one row", () => {
    const rows: readonly Row[] = [
      { kind: "task", index: 1, task: task() },
      { kind: "task", index: 2, task: task({ id: "other", title: "other" }) },
    ];
    const lines = renderScreen(screen(EMPTY, rows, { mode: "list", selected: 2 }), 80, PLAIN);
    expect(lines.filter((l) => l.startsWith("▸")).length).toBe(1);
    expect(lines.some((l) => l.startsWith("▸  2. "))).toBe(true);
  });

  test("the hint line follows the mode", () => {
    const rows: readonly Row[] = [{ kind: "task", index: 1, task: task() }];
    expect(renderScreen(screen(EMPTY, rows), 100, PLAIN).at(-1)).toContain("↑↓ list");
    const list = renderScreen(screen(EMPTY, rows, { mode: "list", selected: 1 }), 100, PLAIN);
    expect(list.at(-1)).toContain("d drop");
    expect(list.at(-1)).toContain("⏎ done");
    const menu = renderScreen(
      screen(EMPTY, rows, {
        mode: "filter",
        selected: 1,
        menu: { items: [{ kind: "option", group: "due", key: "week", label: "due within 7 days", active: true, count: 3 }], at: 0, above: false, below: false },
      }),
      100,
      PLAIN,
    );
    expect(menu.at(-1)).toContain("toggle");
    expect(menu.join("\n")).toContain("due within 7 days");
  });

  /**
   * {<A narrowed list must never read as a short one: `6 shown of 24` alone
   * does not say why. ^invariant ^say-what-is-hiding-things>}
   */
  test("active filters are named under the list", () => {
    const rows: readonly Row[] = [{ kind: "task", index: 1, task: task() }];
    const drawn = renderScreen(screen(EMPTY, rows, { filters: ["^juneau", "overdue"], total: 9 }), 100, PLAIN);
    const count = drawn.find((l) => l.includes("shown of")) ?? "";
    expect(count).toContain("1 shown of 9");
    expect(count).toContain("^juneau");
    expect(count).toContain("overdue");
  });

  /**
   * {<A record that could not be read is a task that is not on the list. The
   * count line is where the list admits what it is not showing.
   * ^invariant ^say-what-is-hiding-things>}
   */
  test("unreadable records are counted under the list", () => {
    const rows: readonly Row[] = [{ kind: "task", index: 1, task: task() }];
    const drawn = renderScreen(screen(EMPTY, rows, { unreadable: 2 }), 100, PLAIN);
    expect(drawn.find((l) => l.includes("shown of")) ?? "").toContain("2 unreadable");
  });

  test("nothing is said about unreadable records when there are none", () => {
    const rows: readonly Row[] = [{ kind: "task", index: 1, task: task() }];
    const drawn = renderScreen(screen(EMPTY, rows), 100, PLAIN);
    expect(drawn.find((l) => l.includes("shown of")) ?? "").not.toContain("unreadable");
  });

  test("a broken field is still rendered, with its value intact", () => {
    let composer = applyKey(EMPTY, { kind: "char", text: "t" });
    composer = applyKey(composer, { kind: "tab" });
    for (const ch of "someday") composer = applyKey(composer, { kind: "char", text: ch });
    const drawn = renderScreen(screen(composer), 80, PLAIN).join("\n");
    expect(drawn).toContain("someday");
  });

  /**
   * {<`format.ts` is pure and holds no colour, so the emphasis around a `^kind`
   * marker is INJECTED. The default is identity, which is what `reckon list |
   * cat` and every existing test depend on: a task naming a kind renders
   * exactly the characters it did before.
   * ^regression ^inject-the-emphasis-do-not-import-the-colour>}
   */
  test("a kind renders as plain text when nobody supplies emphasis", () => {
    const marked = task({ title: "^buy a kettlebell" });
    expect(taskLine(marked)).toContain("^buy a kettlebell");
    expect(taskLine(marked)).toBe(taskLine(marked, { emphasis: (t) => t }));
  });

  /**
   * {<The emphasis lands on the MARKER, by offset, and never on a lookalike
   * word later in the sentence. A renderer that highlighted the wrong `buy` is
   * worse than one that highlighted none, and it is the whole reason the caret
   * stays in the title. ^regression ^emphasise-the-marker-not-the-word>}
   */
  test("only the marked word is emphasised, even when the word repeats", () => {
    const line = taskLine(task({ title: "^buy what people buy twice" }), {
      emphasis: (t) => `<${t}>`,
    });
    expect(line).toContain("<^buy> what people buy twice");
  });

  test("every marker in a title is emphasised, and nothing between them", () => {
    const line = taskLine(task({ title: "^research and ^buy a rack" }), {
      emphasis: (t) => `<${t}>`,
    });
    expect(line).toContain("<^research> and <^buy> a rack");
  });

  test("a title with no marker is untouched by the emphasis", () => {
    const line = taskLine(task({ title: "pay the rent" }), { emphasis: () => "NEVER" });
    expect(line).toContain("pay the rent");
    expect(line).not.toContain("NEVER");
  });

  /**
   * {<A coloured span INSIDE a line is new, and the block's whole erase
   * arithmetic rests on a line's width in cells equalling its width in rows.
   * `clip` and `visibleWidth` already strip SGR when measuring — that is
   * existing machinery, and it is now load-bearing, so it is asserted here.
   * ^regression ^clip-to-width>}
   */
  test("a coloured kind costs no columns", () => {
    const marked = task({ title: "^buy a kettlebell" });
    const plain = taskLine(marked);
    const painted = taskLine(marked, { emphasis: (t) => `\x1b[36m${t}\x1b[39m` });
    expect(painted).not.toBe(plain);
    expect(visibleWidth(painted)).toBe(visibleWidth(plain));
    // Clipped mid-title, the escapes still cost nothing and the line still fits.
    expect(clip(painted, 24)).toContain("\x1b[36m");
    expect(visibleWidth(clip(painted, 24))).toBe(24);
  });

  test("the block never renders a trailing newline of its own", () => {
    for (const line of renderScreen(screen(EMPTY), 80, PLAIN)) {
      expect(line).not.toContain("\n");
    }
  });
});

/**
 * The fourth mode: the question a new kind asks, once.
 */
describe("the ask takes the prompt", () => {
  const asking = { kind: "buy", text: "which kettlebell, what it costs", caret: 31, left: 1 };

  test("it names the kind and says what an empty line means", () => {
    const drawn = renderScreen(
      screen(EMPTY, [], { mode: "assign", asking }),
      100,
      PLAIN,
    ).join("\n");
    expect(drawn).toContain("new kind ^buy — what should be worked out for it?");
    expect(drawn).toContain("leaves it a plain marker");
    expect(drawn).toContain("which kettlebell, what it costs");
  });

  /**
   * {<The ask replaces the prompt and the rag strip rather than sitting above
   * them: a half-filled strip under a question about something else invites
   * Tab, and Tab has nowhere to go. ^regression ^the-ask-takes-the-prompt>}
   */
  test("the rag strip is not drawn under the question", () => {
    const drawn = renderScreen(screen(EMPTY, [], { mode: "assign", asking }), 100, PLAIN).join("\n");
    expect(drawn).not.toContain("prio ·");
    expect(drawn).not.toContain("context ·");
  });

  test("the hint says what enter does, both ways, and what esc costs", () => {
    const last = renderScreen(screen(EMPTY, [], { mode: "assign", asking }), 110, PLAIN).at(-1) ?? "";
    expect(last).toContain("⏎ writes the brief");
    expect(last).toContain("⏎ empty leaves a marker");
    expect(last).toContain("esc abandons the task");
  });

  /**
   * {<A queue of kinds says how many are left, for the same reason the count
   * line says how many tasks are waiting: a question that is one of three
   * looks exactly like the last one otherwise.
   * ^regression ^say-what-is-hiding-things>}
   */
  test("a second queued kind is counted on the question", () => {
    const drawn = renderScreen(
      screen(EMPTY, [], { mode: "assign", asking: { ...asking, left: 2 } }),
      100,
      PLAIN,
    ).join("\n");
    expect(drawn).toContain("(2 to go)");
  });

  test("one kind on its own says nothing about a queue", () => {
    const drawn = renderScreen(screen(EMPTY, [], { mode: "assign", asking }), 100, PLAIN).join("\n");
    expect(drawn).not.toContain("to go");
  });

  test("the ask still fits the terminal", () => {
    for (const width of [20, 40, 100]) {
      for (const line of renderScreen(screen(EMPTY, [], { mode: "assign", asking }), width, PLAIN)) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }
  });

  test("a screen that says assign with nothing to ask draws the ordinary prompt", () => {
    const drawn = renderScreen(screen(EMPTY, [], { mode: "assign" }), 100, PLAIN).join("\n");
    expect(drawn).toContain("prio ·");
  });
});

/**
 * The fifth mode: naming a batch `A` has already collected, chosen from
 * `list` rather than asked the way `assign` is.
 */
describe("naming takes the prompt", () => {
  const naming = { text: "grocery-run", caret: 11, count: 3 };

  test("it says how many staged tasks the name would file", () => {
    const drawn = renderScreen(screen(EMPTY, [], { mode: "naming", naming }), 100, PLAIN).join("\n");
    expect(drawn).toContain("name this list of 3 staged tasks");
    expect(drawn).toContain("grocery-run");
  });

  test("one staged task reads as singular", () => {
    const drawn = renderScreen(
      screen(EMPTY, [], { mode: "naming", naming: { ...naming, count: 1 } }),
      100,
      PLAIN,
    ).join("\n");
    expect(drawn).toContain("name this list of 1 staged task ");
    expect(drawn).not.toContain("1 staged tasks");
  });

  test("the rag strip is not drawn under the prompt", () => {
    const drawn = renderScreen(screen(EMPTY, [], { mode: "naming", naming }), 100, PLAIN).join("\n");
    expect(drawn).not.toContain("prio ·");
    expect(drawn).not.toContain("context ·");
  });

  test("the hint says enter saves and esc abandons", () => {
    const last = renderScreen(screen(EMPTY, [], { mode: "naming", naming }), 110, PLAIN).at(-1) ?? "";
    expect(last).toContain("⏎ save the staged list");
    expect(last).toContain("esc abandon");
  });

  test("a screen that says naming with nothing typed yet draws the ordinary prompt", () => {
    const drawn = renderScreen(screen(EMPTY, [], { mode: "naming" }), 100, PLAIN).join("\n");
    expect(drawn).toContain("prio ·");
  });

  test("it still fits the terminal", () => {
    for (const width of [20, 40, 100]) {
      for (const line of renderScreen(screen(EMPTY, [], { mode: "naming", naming }), width, PLAIN)) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }
  });
});

/**
 * {<What `A` has collected, read from the right edge — the nearest a single
 * scrolling column of text can come to a corner widget.
 * ^regression ^staged-reads-from-the-right>}
 */
describe("the staged overview line", () => {
  const staged = {
    inView: 1,
    total: 5,
    tags: [
      { tag: "home", count: 3 },
      { tag: "work", count: 2 },
    ],
  };
  const rows: readonly Row[] = [
    { kind: "task", index: 1, task: task({ id: "a" }) },
    { kind: "task", index: 2, task: task({ id: "b" }) },
  ];

  test("says how much of the current view is staged, and the session total", () => {
    const drawn = renderScreen(screen(EMPTY, rows, { staged, total: 2 }), 100, PLAIN).join("\n");
    expect(drawn).toContain("staged 1 of 2 shown · 5 total");
  });

  test("tallies rags across every staged task, not just the ones on screen", () => {
    const drawn = renderScreen(screen(EMPTY, rows, { staged, total: 2 }), 100, PLAIN).join("\n");
    expect(drawn).toContain("home 3 · work 2");
  });

  test("says nothing before `A` has staged anything", () => {
    const drawn = renderScreen(screen(EMPTY, rows, { total: 2 }), 100, PLAIN).join("\n");
    expect(drawn).not.toContain("staged");
  });

  test("reads flush against the right edge of the terminal", () => {
    const lines = renderScreen(screen(EMPTY, rows, { staged, total: 2 }), 100, PLAIN);
    const line = lines.find((l) => l.includes("staged 1 of 2 shown"));
    expect(line).toBeDefined();
    expect(line?.length).toBe(100);
    expect(line?.endsWith("5 total · home 3 · work 2")).toBe(true);
  });

  test("clips rather than overflows in a narrow terminal", () => {
    for (const width of [20, 40, 60, 100]) {
      for (const line of renderScreen(screen(EMPTY, rows, { staged, total: 2 }), width, PLAIN)) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }
  });
});

/**
 * {<These are the regression the duplicate rows were: a task whose id, title,
 * due date and rags together outrun the terminal wrapped onto a second
 * physical row, `eraseBlock` walked up one row per LINE, and the row it could
 * not reach survived every redraw — one fresh copy of the list per keystroke.
 * The assertion that fixes it is the flat one: no line the block draws is ever
 * wider than the terminal. ^regression ^clip-to-width>}
 */
describe("the block fits the terminal", () => {
  const wide = task({
    id: "get-eye-appointment-and-photo-sensitive-lens-tint-glasses",
    title: "get eye appointment and photo-sensitive lens tint glasses",
    due: "2026-09-01",
    tags: ["ally-home", "eyes", "health"],
  });

  test("no drawn line outruns the width, at any width", () => {
    const rows: readonly Row[] = [
      { index: 1, task: wide },
      { index: 2, task: task({ tags: ["ally-home"] }) },
    ];
    for (const width of [20, 40, 80, 100, 108, 200]) {
      for (const line of renderScreen(screen(EMPTY, rows), width, PLAIN)) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }
  });

  test("a title longer than the terminal keeps the caret on screen", () => {
    let composer = EMPTY;
    for (const ch of "a very long title that runs well past the right hand edge of a narrow terminal") {
      composer = applyKey(composer, { kind: "char", text: ch });
    }
    // CARET models the real caret's width: reverse video paints one cell, so
    // the marker must occupy one cell too or the assertion measures the test.
    const prompt = renderScreen(screen(composer), 40, CARET).find((l) => l.startsWith("▸")) ?? "";
    expect(visibleWidth(prompt)).toBe(40);
    expect(prompt).toContain("terminal");
    expect(prompt.endsWith("▮")).toBe(true);
  });

  test("a narrow strip still shows the field that holds focus", () => {
    let composer = applyKey(EMPTY, { kind: "char", text: "t" });
    // Eight tabs from the title lands on `rungs`, the eighth rag.
    for (let step = 0; step < 8; step += 1) composer = applyKey(composer, { kind: "tab" });
    const strip = renderScreen(screen(composer), 34, PLAIN).find((l) => l.includes("rungs")) ?? "";
    expect(strip).toContain("rungs < >");
    expect(strip).toContain("…");
    expect(visibleWidth(strip)).toBeLessThanOrEqual(34);
  });

  test("clipping counts colour as nothing and never leaves a style open", () => {
    const painted = `\x1b[36m${"x".repeat(30)}\x1b[39m`;
    expect(visibleWidth(painted)).toBe(30);
    const cut = clip(painted, 10);
    expect(visibleWidth(cut)).toBe(10);
    expect(cut.endsWith("\x1b[0m…")).toBe(true);
  });

  test("clipping leaves a line that already fits exactly as it was", () => {
    expect(clip("short", 80)).toBe("short");
    expect(clip("exact", 5)).toBe("exact");
  });
});

/**
 * {<Enter is the key you press without looking, so what it means has to be read
 * off the record rather than off a mode. ^regression ^enter-advances-the-task>}
 */
describe("the state box", () => {
  test("it has a reading for every state a task can be in", () => {
    expect(taskLine(task({ completion: scalarCompletion("0") }))).toStartWith("[ ]");
    expect(taskLine(task({ completion: scalarCompletion("0.5") }))).toStartWith("[/]");
    expect(taskLine(task({ completion: scalarCompletion("1") }))).toStartWith("[x]");
    expect(taskLine(task(), { wait: { kind: "deferred", until: "2026-09-05" } })).toStartWith("[~]");
    expect(taskLine(task(), { wait: { kind: "after", id: "a", title: "a" } })).toStartWith("[>]");
  });

  /** An interval that has left zero is under way, like any other claim above it. */
  test("an interval reads as under way once its midpoint has moved", () => {
    const started = task({ completion: { kind: "interval", lower: "0.2", upper: "0.4", lowerClosed: true, upperClosed: false } });
    expect(taskLine(started)).toStartWith("[/]");
  });

  /**
   * {<The completion number has left the line, and with it the line's ability
   * to tell 0.25 from 0.75. That is the trade §6 asked for; what it does NOT
   * permit is the value disappearing, so the two views that still carry it are
   * pinned here. ^regression ^the-number-leaves-the-line>}
   */
  test("no row carries the completion number any more", () => {
    const started = task({ completion: { kind: "interval", lower: "0.2", upper: "0.4", lowerClosed: true, upperClosed: false } });
    expect(taskLine(started)).not.toContain("[0.2,0.4)");
    expect(taskLine(task({ completion: scalarCompletion("0.75") }))).not.toContain("0.75");
    const rows: readonly Row[] = [{ kind: "task", index: 1, task: started }];
    expect(renderScreen(screen(EMPTY, rows), 120, PLAIN).join("\n")).not.toContain("0.2,0.4");
  });
});

describe("reaching the filters", () => {
  /** {<^f is the one chord that can mean "filters" while `f` still types an f. */
  test("ctrl-f decodes to its own key, in any mode", () => {
    expect(decodeKeys("\x06")).toEqual([{ kind: "filter" }]);
    expect(decodeKeys("f")).toEqual([{ kind: "char", text: "f" }]);
  });

  test("the prompt advertises it", () => {
    const idle = renderScreen(screen(EMPTY), 100, PLAIN).at(-1) ?? "";
    expect(idle).toContain("^f filter");
  });

  test("the list advertises it, and enter as the way to finish a task", () => {
    const rows: readonly Row[] = [{ kind: "task", index: 1, task: task() }];
    const hint = renderScreen(screen(EMPTY, rows, { mode: "list", selected: 1 }), 100, PLAIN).at(-1) ?? "";
    expect(hint).toContain("^f filter");
    expect(hint).toContain("⏎ done");
    expect(hint).toContain("s show");
  });
});

/**
 * §1.3 — an inherited value is on screen BEFORE Enter, wearing a mark that
 * says the filter put it there.
 */
describe("what the rag strip says about where a value came from", () => {
  const stripOf = (composer: Composer, chosen: Chosen): string => {
    const inherited = inheritedFields(chosen, composer, TODAY);
    const drawn = renderScreen(
      { ...screen(composer), composer: view(composer, TODAY, inherited) },
      100,
      PLAIN,
    );
    return drawn.find((line) => line.includes("project")) ?? "";
  };

  const typed = (text: string): Composer => {
    let state = EMPTY;
    for (const ch of text) state = applyKey(state, { kind: "char", text: ch });
    return state;
  };

  test("a filtered project is pre-filled and marked as the filter's doing", () => {
    const strip = stripOf(typed("sand it"), new Map([["project", ["deck"]]]));
    expect(strip).toContain(`project ${FILTER_SIGIL}deck`);
  });

  /**
   * {<An empty prompt is exactly when a person most needs to see what the
   * filter will hand them. ^regression ^preview-an-empty-prompt>}
   */
  test("it is visible before a single character has been typed", () => {
    expect(stripOf(EMPTY, new Map([["project", ["deck"]]]))).toContain(`project ${FILTER_SIGIL}deck`);
  });

  /**
   * {<A title that names its own project opens that project's task, silently,
   * and the strip must say so rather than showing the filter's.
   * ^regression ^typed-beats-inherited-in-a-slot-not-in-a-set>}
   */
  test("a project typed in the title shows as typed, with no filter mark", () => {
    const strip = stripOf(typed("sand it #kitchen"), new Map([["project", ["deck"]]]));
    expect(strip).toContain("project #kitchen");
    expect(strip).not.toContain(`${FILTER_SIGIL}deck`);
  });

  test("a context the filter adds joins the ones the title named", () => {
    const inherited = inheritedFields(new Map([["context", ["garage"]]]), typed("sand it @errands"), TODAY);
    expect(inherited.tag).toBe("errands, garage");
  });

  test("a due window and a priority floor put nothing in the strip", () => {
    const chosen: Chosen = new Map([["due", ["week"]], ["priority", ["urgent"]]]);
    expect(inheritedFields(chosen, typed("sand it"), TODAY)).toEqual({});
  });
});

/** §5 — due dates become headings, and the list becomes rows and headings. */
describe("due-date headings", () => {
  const waits = new Map<string, Wait>();
  const first = task({ id: "a", title: "call the plumber", due: "2026-08-29" });
  const second = task({ id: "b", title: "sand the deck", due: "2026-08-29" });
  const later = task({ id: "c", title: "prime it", due: "2026-09-02" });
  const never = task({ id: "d", title: "buy a kettlebell", due: null });

  test("they follow the sort, not the filter", () => {
    expect(dueHeadings("due")).toBe(true);
    expect(dueHeadings("due-then-priority")).toBe(true);
    expect(dueHeadings("priority")).toBe(false);
  });

  test("one heading per run, and the numbering skips them", () => {
    const rows = rowsOf([first, second, later, never], waits, true);
    expect(rows.map((r) => (r.kind === "heading" ? r.label : `${String(r.index)}. ${r.task.title}`))).toEqual([
      "due 2026-08-29",
      "1. call the plumber",
      "2. sand the deck",
      "due 2026-09-02",
      "3. prime it",
      "no due date",
      "4. buy a kettlebell",
    ]);
  });

  /**
   * {<A heading names the RUN beneath it, so a date that comes round again
   * below the done tasks gets its own. ^regression ^a-heading-names-the-run-beneath-it>}
   */
  test("a date that recurs further down gets its own heading", () => {
    const done = task({ id: "e", title: "old thing", due: "2026-08-29", completion: scalarCompletion("1") });
    const rows = rowsOf([first, later, done], waits, true);
    expect(rows.filter((r) => r.kind === "heading").map((r) => (r as { label: string }).label)).toEqual([
      "due 2026-08-29",
      "due 2026-09-02",
      "due 2026-08-29",
    ]);
  });

  test("no headings at all when the sort cannot support them", () => {
    expect(rowsOf([first, later], waits, false).every((r) => r.kind === "task")).toBe(true);
  });

  /** {<The heading already said the date; the row must not repeat it. ^regression ^rows-and-headings>} */
  test("the row drops its own due date once a heading carries it", () => {
    const rows: readonly Row[] = [
      { kind: "heading", label: "due 2026-09-01" },
      { kind: "task", index: 1, task: task() },
    ];
    const drawn = renderScreen(screen(EMPTY, rows, { headed: true, total: 1 }), 100, PLAIN);
    expect(drawn.some((l) => l.includes("due 2026-09-01") && !l.includes("get eye"))).toBe(true);
    expect(drawn.find((l) => l.includes("get eye appointment"))).not.toContain("due 2026-09-01");
    expect(drawn.some((l) => l.startsWith("   1. "))).toBe(true);
  });

  test("a heading is never the row the cursor is on", () => {
    const rows: readonly Row[] = [
      { kind: "heading", label: "due 2026-09-01" },
      { kind: "task", index: 1, task: task() },
      { kind: "task", index: 2, task: task({ id: "other", title: "other" }) },
    ];
    const drawn = renderScreen(screen(EMPTY, rows, { mode: "list", selected: 1, headed: true }), 100, PLAIN);
    expect(drawn.filter((l) => l.startsWith("▸")).length).toBe(1);
    expect(drawn.some((l) => l.startsWith("▸  1. "))).toBe(true);
  });
});

/** §7 — contexts are drawn in parentheses, and `^` is left to renown. */
describe("how contexts are drawn", () => {
  /**
   * {<`^home` on a reckon line and `^home` in a renown document are not the
   * same construct, and the line must stop implying they are.
   * ^regression ^contexts-in-parentheses ^one-sigil-one-meaning>}
   */
  test("they are parenthesised, comma separated, and wear no caret", () => {
    const drawn = taskLine(task({ tags: ["home", "eyes"] }));
    expect(drawn).toContain("(home, eyes)");
    expect(drawn).not.toContain("^home");
    expect(drawn).not.toContain("^eyes");
  });

  test("a task with no contexts draws no parentheses", () => {
    expect(taskLine(task())).not.toContain("(");
  });
});

/**
 * {<A heading is a label on the tasks, not one of them. ^regression ^a-heading-is-not-a-task>}
 */
describe("the count line under a headed list", () => {
  test("it counts the tasks and not the headings", () => {
    const rows: readonly Row[] = [
      { kind: "heading", label: "due 2026-09-01" },
      { kind: "task", index: 1, task: task() },
      { kind: "heading", label: "no due date" },
      { kind: "task", index: 2, task: task({ id: "other", title: "other", due: null }) },
    ];
    const drawn = renderScreen(screen(EMPTY, rows, { headed: true, total: 2 }), 100, PLAIN);
    expect(drawn.find((l) => l.includes("shown of"))).toContain("2 shown of 2");
  });
});

/**
 * {<A headed row does not say its own date, so a window that opened inside a
 * run would show undated rows. Scrolling must not delete a fact.
 * ^regression ^a-heading-follows-its-run-down>}
 */
describe("scrolling a headed list", () => {
  const waits = new Map<string, Wait>();
  const many = Array.from({ length: 6 }, (_, i) =>
    task({ id: `t${String(i)}`, title: `thing ${String(i)}`, due: "2026-09-02" }),
  );

  test("a window that opens mid-run carries the heading down with it", () => {
    const rows = rowsOf(many, waits, true);
    expect(rows[0]?.kind).toBe("heading");
    const windowed = withHeading(rows, 3, 3);
    expect(windowed[0]).toEqual({ kind: "heading", label: "due 2026-09-02" });
    expect(windowed.length).toBe(3);
    expect(windowed.filter((r) => r.kind === "task").map((r) => (r as ListRow).index)).toEqual([3, 4]);
  });

  test("a window already starting on its heading is left alone", () => {
    const rows = rowsOf(many, waits, true);
    expect(withHeading(rows, 0, 3)).toEqual(rows.slice(0, 3));
  });

  test("an unheaded list is windowed as it always was", () => {
    const rows = rowsOf(many, waits, false);
    expect(withHeading(rows, 2, 3)).toEqual(rows.slice(2, 5));
  });
});
