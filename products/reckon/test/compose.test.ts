import { describe, expect, test } from "bun:test";

import {
  EMPTY,
  FIELDS,
  TITLE_FOCUS,
  applyKey,
  draft,
  errors,
  fieldError,
  nextFocus,
  previousFocus,
  resolveDate,
  resolvePriority,
  view,
  type Composer,
  type Key,
  parseInline,
  tryDate,
  tryPriority,
  looksLikeTime,
} from "../src/compose.ts";
import { ReckonError } from "../src/model.ts";
import { taskLine } from "../src/format.ts";

/** 2026-08-29 is a Saturday — every weekday case below is anchored on it. */
const TODAY = "2026-08-29";

function type(state: Composer, text: string): Composer {
  let next = state;
  for (const ch of text) next = applyKey(next, { kind: "char", text: ch });
  return next;
}

function press(state: Composer, ...keys: readonly Key["kind"][]): Composer {
  let next = state;
  for (const kind of keys) next = applyKey(next, { kind } as Key);
  return next;
}

describe("typing a title", () => {
  test("characters land in the title buffer and advance the caret", () => {
    const state = type(EMPTY, "get eye appointment");
    expect(state.title).toBe("get eye appointment");
    expect(state.caret).toBe(19);
    expect(state.focus).toBe(TITLE_FOCUS);
  });

  test("backspace deletes before the caret, delete deletes after it", () => {
    const state = press(type(EMPTY, "abc"), "left");
    expect(applyKey(state, { kind: "backspace" }).title).toBe("ac");
    expect(applyKey(state, { kind: "delete" }).title).toBe("ab");
  });

  test("the caret cannot walk off either end", () => {
    expect(press(EMPTY, "left", "left").caret).toBe(0);
    expect(press(type(EMPTY, "ab"), "right", "right").caret).toBe(2);
  });

  test("insertion happens at the caret, not at the end", () => {
    const state = type(press(type(EMPTY, "ac"), "left"), "b");
    expect(state.title).toBe("abc");
  });

  test("kill-word removes the word before the caret", () => {
    expect(press(type(EMPTY, "get eye appointment"), "kill-word").title).toBe("get eye ");
  });

  test("kill-line removes everything before the caret", () => {
    expect(press(type(EMPTY, "get eye"), "kill-line").title).toBe("");
  });
});

describe("tab cycles the rags", () => {
  test("the first tab leaves the title for the first rag field", () => {
    const state = press(type(EMPTY, "get eye appointment"), "tab");
    expect(state.focus).toBe(0);
    expect(FIELDS[0]?.key).toBe("due");
    expect(state.title).toBe("get eye appointment");
  });

  test("tab walks every field and wraps back to the title", () => {
    let state: Composer = type(EMPTY, "t");
    const seen: number[] = [];
    for (let i = 0; i < FIELDS.length; i += 1) {
      state = applyKey(state, { kind: "tab" });
      seen.push(state.focus);
    }
    expect(seen).toEqual(FIELDS.map((_, index) => index));
    expect(applyKey(state, { kind: "tab" }).focus).toBe(TITLE_FOCUS);
  });

  test("shift-tab is the exact inverse of tab", () => {
    for (let focus = TITLE_FOCUS; focus < FIELDS.length; focus += 1) {
      expect(previousFocus(nextFocus(focus))).toBe(focus);
      expect(nextFocus(previousFocus(focus))).toBe(focus);
    }
  });

  test("shift-tab from the title lands on the last field", () => {
    expect(press(EMPTY, "shift-tab").focus).toBe(FIELDS.length - 1);
  });

  test("typing in a rag field writes that field, never the title", () => {
    const state = type(press(type(EMPTY, "get eye appointment"), "tab"), "2026-09-01");
    expect(state.values.due).toBe("2026-09-01");
    expect(state.title).toBe("get eye appointment");
  });

  test("escape returns to the title from any field, keeping what was typed", () => {
    const filled = type(press(type(EMPTY, "task"), "tab"), "tomorrow");
    const back = applyKey(filled, { kind: "escape" });
    expect(back.focus).toBe(TITLE_FOCUS);
    expect(back.values.due).toBe("tomorrow");
    expect(back.caret).toBe(4);
  });

  test("landing on a filled field parks the caret at its end", () => {
    const filled = type(press(type(EMPTY, "t"), "tab"), "fri");
    const away = press(filled, "escape");
    const backAgain = applyKey(away, { kind: "tab" });
    expect(backAgain.focus).toBe(0);
    expect(backAgain.caret).toBe(3);
  });

  test("each field keeps its own buffer as focus moves across them", () => {
    let state = type(press(type(EMPTY, "t"), "tab"), "+3d");
    state = type(press(state, "tab"), "high");
    expect(state.values.due).toBe("+3d");
    expect(state.values.prio).toBe("high");
  });
});

describe("date leniency", () => {
  test("an ISO date passes through", () => {
    expect(resolveDate("2026-09-01", TODAY)).toBe("2026-09-01");
  });

  test("today and tomorrow resolve against the injected day", () => {
    expect(resolveDate("today", TODAY)).toBe("2026-08-29");
    expect(resolveDate("tomorrow", TODAY)).toBe("2026-08-30");
    expect(resolveDate("tom", TODAY)).toBe("2026-08-30");
  });

  test("relative offsets count days and weeks", () => {
    expect(resolveDate("+3d", TODAY)).toBe("2026-09-01");
    expect(resolveDate("+3", TODAY)).toBe("2026-09-01");
    expect(resolveDate("+2w", TODAY)).toBe("2026-09-12");
  });

  test("a weekday resolves strictly forward, never to today", () => {
    // 2026-08-29 is a Saturday.
    expect(resolveDate("mon", TODAY)).toBe("2026-08-31");
    expect(resolveDate("friday", TODAY)).toBe("2026-09-04");
    expect(resolveDate("sat", TODAY)).toBe("2026-09-05");
  });

  test("eom is the last day of the month being lived", () => {
    expect(resolveDate("eom", TODAY)).toBe("2026-08-31");
    expect(resolveDate("eom", "2026-02-10")).toBe("2026-02-28");
  });

  test("nonsense and impossible dates are refused, not guessed", () => {
    expect(() => resolveDate("nextish", TODAY)).toThrow(ReckonError);
    expect(() => resolveDate("2026-13-40", TODAY)).toThrow(ReckonError);
  });
});

describe("priority leniency", () => {
  test("words map to decimals", () => {
    expect(resolvePriority("high")).toBe("0.8");
    expect(resolvePriority("LOW")).toBe("0.2");
    expect(resolvePriority("urgent")).toBe("0.95");
  });

  test("a decimal in the unit interval passes through verbatim", () => {
    expect(resolvePriority("0.8")).toBe("0.8");
  });

  test("out of range and non-numeric are refused", () => {
    expect(() => resolvePriority("1.5")).toThrow(ReckonError);
    expect(() => resolvePriority("soon")).toThrow(ReckonError);
  });
});

describe("live field errors", () => {
  test("an empty field never complains", () => {
    for (const field of FIELDS) expect(fieldError(field.key, "", TODAY)).toBeNull();
  });

  test("a bad value complains in a sentence", () => {
    expect(fieldError("due", "someday", TODAY)).toContain("not a date");
    expect(fieldError("kind", "chore", TODAY)).toContain("task");
    expect(fieldError("tag", "9lives", TODAY)).toContain("rag name");
    expect(fieldError("rungs", "0,half,1", TODAY)).toContain("decimal");
  });

  test("body takes any prose at all", () => {
    expect(fieldError("body", "^weird {< bytes >} \\ ", TODAY)).toBeNull();
  });

  test("a titleless composer is an error even with every rag good", () => {
    expect(errors(EMPTY, TODAY)).toEqual(["a task needs a title"]);
  });
});

describe("the draft", () => {
  test("a title alone makes a zero-completion task", () => {
    const task = draft(type(EMPTY, "get eye appointment"), "get-eye-appointment", TODAY);
    expect(task.title).toBe("get eye appointment");
    expect(task.kind).toBe("task");
    expect(task.created).toBe(TODAY);
    expect(task.due).toBeNull();
    expect(task.completion).toEqual({ kind: "scalar", value: "0" });
  });

  test("the rags typed into the strip land on the record, resolved", () => {
    let state = type(EMPTY, "get eye appointment");
    state = type(press(state, "tab"), "+3d");
    state = type(press(state, "tab"), "high");
    state = type(press(state, "tab", "tab"), "health, eyes");
    const task = draft(state, "get-eye-appointment", TODAY);
    expect(task.due).toBe("2026-09-01");
    expect(task.priority).toBe("0.8");
    expect(task.tags).toEqual(["health", "eyes"]);
  });

  test("a leading caret on a context rag is tolerated and stripped", () => {
    let state = type(EMPTY, "t");
    state = type(press(state, "tab", "tab", "tab", "tab"), "^home ^eyes");
    expect(draft(state, "t", TODAY).tags).toEqual(["home", "eyes"]);
  });

  test("kind decision carries the title through as the question", () => {
    let state = type(EMPTY, "tint the lenses or not");
    state = type(press(state, "tab", "tab", "tab", "tab", "tab", "tab", "tab"), "decision");
    const task = draft(state, "tint", TODAY);
    expect(task.kind).toBe("decision");
    expect(task.question).toBe("tint the lenses or not");
    expect(task.answer).toBeNull();
  });

  test("rungs become the per-task ladder", () => {
    let state = type(EMPTY, "t");
    state = type(press(state, "shift-tab", "shift-tab"), "0, 0.5, 1");
    expect(draft(state, "t", TODAY).rungs).toEqual(["0", "0.5", "1"]);
  });

  test("drafting refuses rather than writing a record it cannot resolve", () => {
    const state = type(press(type(EMPTY, "t"), "tab"), "someday");
    expect(() => draft(state, "t", TODAY)).toThrow(ReckonError);
  });
});

describe("the view", () => {
  test("it reports which field holds focus and what it coaches", () => {
    const state = press(type(EMPTY, "t"), "tab");
    const shown = view(state, TODAY);
    expect(shown.titleFocused).toBe(false);
    expect(shown.fields[0]?.focused).toBe(true);
    expect(shown.hint).toBe(FIELDS[0]?.hint);
  });

  test("a filled field says so, and a broken one carries its sentence", () => {
    const state = type(press(type(EMPTY, "t"), "tab"), "someday");
    const shown = view(state, TODAY);
    expect(shown.fields[0]?.filled).toBe(true);
    expect(shown.fields[0]?.error).toContain("not a date");
    expect(shown.fields[1]?.filled).toBe(false);
  });

  test("the title view carries no hint", () => {
    expect(view(type(EMPTY, "t"), TODAY).hint).toBeNull();
  });
});

describe("the date grammar reaches natural language", () => {
  test("the phrases a person actually types resolve to exact days", () => {
    expect(resolveDate("yesterday", TODAY)).toBe("2026-08-28");
    expect(resolveDate("next week", TODAY)).toBe("2026-09-05");
    expect(resolveDate("next friday", TODAY)).toBe("2026-09-04");
    expect(resolveDate("this fri", TODAY)).toBe("2026-09-04");
    expect(resolveDate("in 3 days", TODAY)).toBe("2026-09-01");
    expect(resolveDate("in 2 weeks", TODAY)).toBe("2026-09-12");
    expect(resolveDate("in a month", TODAY)).toBe("2026-09-29");
    expect(resolveDate("3d", TODAY)).toBe("2026-09-01");
    expect(resolveDate("2w", TODAY)).toBe("2026-09-12");
    expect(resolveDate("eoy", TODAY)).toBe("2026-12-31");
  });

  test("`next friday` and `friday` are the same friday", () => {
    expect(resolveDate("next friday", TODAY)).toBe(resolveDate("friday", TODAY));
  });

  test("a month and a day roll into next year once the day has passed", () => {
    expect(resolveDate("sep 1", TODAY)).toBe("2026-09-01");
    expect(resolveDate("1 sep", TODAY)).toBe("2026-09-01");
    expect(resolveDate("september 30 2027", TODAY)).toBe("2027-09-30");
    // August 1st is behind us on the 29th, so it means next August.
    expect(resolveDate("aug 1", TODAY)).toBe("2027-08-01");
  });

  test("adding months clamps into the shorter month rather than spilling over", () => {
    expect(resolveDate("+1m", "2026-01-31")).toBe("2026-02-28");
    expect(resolveDate("+1y", "2026-01-31")).toBe("2027-01-31");
  });

  test("a day that does not exist is refused, not rolled forward", () => {
    expect(() => resolveDate("feb 31", TODAY)).toThrow(ReckonError);
  });

  /**
   * {<Reckon's due date is a DAY — `^due<epochDay>` is what every query sorts
   * on — so a time of day is refused by name rather than silently truncated to
   * its date. ^invariant ^days-not-times>}
   */
  test("a time of day is refused, and says why", () => {
    expect(looksLikeTime("3pm")).toBe(true);
    expect(looksLikeTime("15:00")).toBe(true);
    expect(looksLikeTime("noon")).toBe(true);
    expect(looksLikeTime("3d")).toBe(false);
    expect(() => resolveDate("3pm", TODAY)).toThrow(/time of day/);
  });

  test("`tryDate` asks the same question without throwing", () => {
    expect(tryDate("tomorrow", TODAY)).toBe("2026-08-30");
    expect(tryDate("home", TODAY)).toBeNull();
    expect(tryDate("nextish", TODAY)).toBeNull();
  });
});

describe("`@` in the line", () => {
  test("a word is a context, a date is a due date, and both leave the title", () => {
    const inline = parseInline("fix bathroom sink @home @tomorrow", TODAY);
    expect(inline.title).toBe("fix bathroom sink");
    expect(inline.tags).toEqual(["home"]);
    expect(inline.due).toBe("2026-08-30");
    expect(inline.problems).toEqual([]);
  });

  /**
   * {<`@DC` written verbatim serialized to `^DC`, which renown 1.0 rejects as a
   * malformed tag — the record went to disk and every reader of the store then
   * died on it. ^invariant ^tags-are-lowercase>}
   */
  test("a capitalised context is lowered, in the line and in the rag form", () => {
    expect(parseInline("dance schedule @DC", TODAY).tags).toEqual(["dc"]);
    expect(parseInline("dance schedule @DC", TODAY).title).toBe("dance schedule");
    expect(parseInline("call the vet @^Zara-Care", TODAY).tags).toEqual(["zara-care"]);
  });

  test("a multi-word date phrase is taken whole, longest first", () => {
    expect(parseInline("book the flight @in 2 weeks", TODAY).due).toBe("2026-09-12");
    expect(parseInline("book the flight @in 2 weeks", TODAY).title).toBe("book the flight");
    expect(parseInline("call mum @next friday", TODAY).due).toBe("2026-09-04");
  });

  test("a phrase stops at the words that are not part of it", () => {
    const inline = parseInline("practice @sep 1 hour of scales", TODAY);
    expect(inline.due).toBe("2026-09-01");
    expect(inline.title).toBe("practice hour of scales");
  });

  test("a phrase never reads across the next `@`", () => {
    const inline = parseInline("water plants @tomorrow @home", TODAY);
    expect(inline.due).toBe("2026-08-30");
    expect(inline.tags).toEqual(["home"]);
    expect(inline.title).toBe("water plants");
  });

  test("`@` lifts out of the middle of a title without eating its spacing", () => {
    expect(parseInline("fix @home the sink @fri today", TODAY).title).toBe("fix the sink today");
  });

  test("an email address is not a context", () => {
    const inline = parseInline("email dave@example.com about the quote", TODAY);
    expect(inline.tags).toEqual([]);
    expect(inline.title).toBe("email dave@example.com about the quote");
  });

  test("`@^word` forces the context reading of a word that is also a date", () => {
    // `tom` is tomorrow to the date grammar and a person to everyone else.
    expect(parseInline("call @tom", TODAY).due).toBe("2026-08-30");
    const forced = parseInline("call @^tom", TODAY);
    expect(forced.due).toBeNull();
    expect(forced.tags).toEqual(["tom"]);
    expect(forced.title).toBe("call");
  });

  test("a bare month name is a context, since it names no day", () => {
    expect(parseInline("plan @may", TODAY).tags).toEqual(["may"]);
  });

  test("the last date wins and every context sticks", () => {
    const inline = parseInline("thing @fri @home @tomorrow @eyes", TODAY);
    expect(inline.due).toBe("2026-08-30");
    expect(inline.tags).toEqual(["home", "eyes"]);
  });

  test("a token that is neither is a complaint, not a silent drop", () => {
    expect(parseInline("gym @3pm", TODAY).problems[0]).toContain("time of day");
    expect(parseInline("gym @9lives", TODAY).problems[0]).toContain("neither a date nor a rag name");
  });

  test("a lone `@` is just an at sign", () => {
    const inline = parseInline("meet @ the cafe", TODAY);
    expect(inline.title).toBe("meet @ the cafe");
    expect(inline.tags).toEqual([]);
  });
});

describe("the composer reads the line", () => {
  function typed(text: string): Composer {
    let state = EMPTY;
    for (const ch of text) state = applyKey(state, { kind: "char", text: ch });
    return state;
  }

  test("the drafted record carries the cleaned title, the date and the rags", () => {
    const task = draft(typed("fix bathroom sink @ally-home @tomorrow"), "fix-bathroom-sink", TODAY);
    expect(task.title).toBe("fix bathroom sink");
    expect(task.due).toBe("2026-08-30");
    expect(task.tags).toEqual(["ally-home"]);
  });

  test("the strip previews what the line supplied, marked as coming from it", () => {
    const fields = view(typed("fix sink @home @fri"), TODAY).fields;
    const due = fields.find((f) => f.key === "due");
    const tag = fields.find((f) => f.key === "tag");
    expect(due?.value).toBe("2026-09-04");
    expect(due?.sigil).toBe("@");
    expect(tag?.value).toBe("home");
    expect(tag?.sigil).toBe("@");
  });

  test("a focused cell shows its own buffer, never the line's reading", () => {
    const focused = applyKey(typed("fix sink @fri"), { kind: "tab" });
    const due = view(focused, TODAY).fields.find((f) => f.key === "due");
    expect(due?.focused).toBe(true);
    expect(due?.value).toBe("");
    expect(due?.sigil).toBeNull();
  });

  test("line contexts and rag contexts merge, without duplicates", () => {
    let state = typed("thing @home");
    state = { ...state, values: { tag: "home, eyes" } };
    expect(draft(state, "t", TODAY).tags).toEqual(["home", "eyes"]);
  });

  test("a due date given both ways, differently, is refused by name", () => {
    const state: Composer = { ...typed("thing @fri"), values: { due: "tomorrow" } };
    const found = errors(state, TODAY);
    expect(found.some((e) => e.includes("due given twice"))).toBe(true);
  });

  test("a due date given both ways, agreeing, is no complaint at all", () => {
    const state: Composer = { ...typed("thing @fri"), values: { due: "2026-09-04" } };
    expect(errors(state, TODAY)).toEqual([]);
  });

  test("a line that is nothing but rags has not named a task", () => {
    expect(errors(typed("@home @tomorrow"), TODAY)).toContain("a task needs a title");
  });

  test("an unreadable `@` token blocks the save", () => {
    expect(errors(typed("gym @3pm"), TODAY).some((e) => e.includes("time of day"))).toBe(true);
  });
});

describe("`!` in the line", () => {
  test("a run of bangs is the priority it draws", () => {
    expect(parseInline("call the plumber !", TODAY).priority).toBe("0.5");
    expect(parseInline("call the plumber !!", TODAY).priority).toBe("0.8");
    expect(parseInline("call the plumber !!!", TODAY).priority).toBe("0.95");
    expect(parseInline("call the plumber !!", TODAY).title).toBe("call the plumber");
  });

  /**
   * {<What you type is what the list draws back: `!!` in, `!!` out.
   * ^invariant ^bangs-round-trip>}
   */
  test("the bang run round-trips through the list column", () => {
    for (const run of ["!", "!!", "!!!"]) {
      let state = EMPTY;
      for (const ch of `thing ${run}`) state = applyKey(state, { kind: "char", text: ch });
      const drawn = taskLine(draft(state, "thing", TODAY));
      expect(drawn.split(" ").find((part) => part.startsWith("!"))).toBe(run);
    }
  });

  test("a priority can be said in words or as a number", () => {
    expect(parseInline("thing !high", TODAY).priority).toBe("0.8");
    expect(parseInline("thing !urgent", TODAY).priority).toBe("0.95");
    expect(parseInline("thing !low", TODAY).priority).toBe("0.2");
    expect(parseInline("thing !0.65", TODAY).priority).toBe("0.65");
  });

  test("a bang inside a word is punctuation, not a priority", () => {
    const inline = parseInline("fix it now! @home", TODAY);
    expect(inline.priority).toBeNull();
    expect(inline.title).toBe("fix it now!");
  });

  test("a bang that names no priority is a complaint", () => {
    expect(parseInline("thing !!!!", TODAY).problems[0]).toContain("not a priority");
    expect(parseInline("thing !soon", TODAY).problems[0]).toContain("not a priority");
  });

  test("all three sigils read in one line", () => {
    const inline = parseInline("renew the passport @ally-home !! @in 2 weeks", TODAY);
    expect(inline.title).toBe("renew the passport");
    expect(inline.tags).toEqual(["ally-home"]);
    expect(inline.priority).toBe("0.8");
    expect(inline.due).toBe("2026-09-12");
    expect(inline.problems).toEqual([]);
  });

  test("`tryPriority` asks without throwing", () => {
    expect(tryPriority("high")).toBe("0.8");
    expect(tryPriority("soon")).toBeNull();
  });

  test("the strip shows a line priority under the bang it was typed with", () => {
    let state = EMPTY;
    for (const ch of "thing !!") state = applyKey(state, { kind: "char", text: ch });
    const prio = view(state, TODAY).fields.find((f) => f.key === "prio");
    expect(prio?.value).toBe("0.8");
    expect(prio?.sigil).toBe("!");
  });

  test("a priority given both ways, differently, is refused by name", () => {
    let state = EMPTY;
    for (const ch of "thing !!") state = applyKey(state, { kind: "char", text: ch });
    const found = errors({ ...state, values: { prio: "low" } }, TODAY);
    expect(found.some((e) => e.includes("prio given twice"))).toBe(true);
  });

  test("the drafted record carries the line's priority", () => {
    let state = EMPTY;
    for (const ch of "call the plumber !!!") state = applyKey(state, { kind: "char", text: ch });
    expect(draft(state, "call-the-plumber", TODAY).priority).toBe("0.95");
  });
});

describe("the project sigil", () => {
  test("`#name` lifts the project out of the title", () => {
    const inline = parseInline("buy paint #juneau-apartment @fri", TODAY);
    expect(inline.project).toBe("juneau-apartment");
    expect(inline.title).toBe("buy paint");
  });

  test("a project is hyphen-separated words and nothing else", () => {
    expect(parseInline("t #Deck_Work", TODAY).problems[0]).toContain("not a project");
    expect(parseInline("t #-deck", TODAY).problems[0]).toContain("not a project");
    expect(parseInline("t #deck--work", TODAY).problems[0]).toContain("not a project");
    expect(parseInline("t #deck-work", TODAY).project).toBe("deck-work");
  });

  /** {<One task, one project. ^regression ^a-project-is-singular>} */
  test("two different projects in one line is a complaint, not a set", () => {
    const inline = parseInline("t #deck #kitchen", TODAY);
    expect(inline.problems[0]).toContain("one project");
  });

  test("a bare hash is punctuation, not a project", () => {
    expect(parseInline("issue # 4", TODAY).project).toBeNull();
    expect(parseInline("issue # 4", TODAY).title).toBe("issue # 4");
  });

  test("the project reaches the record, lowercased", () => {
    const state = { ...EMPTY, title: "buy paint #Juneau-Apartment" };
    expect(draft(state, "buy-paint", TODAY).project).toBe("juneau-apartment");
  });
});

describe("deferring and chaining from the strip", () => {
  test("`until` resolves with the same words as `due`", () => {
    const state = { ...EMPTY, title: "renew passport", values: { defer: "+2w" } };
    expect(draft(state, "renew", TODAY).defer).toBe("2026-09-12");
  });

  test("`after` names the task in front of it", () => {
    const state = { ...EMPTY, title: "prime it", values: { after: "sand-the-deck" } };
    expect(draft(state, "prime-it", TODAY).after).toBe("sand-the-deck");
  });

  test("a bad until date is a sentence, not a throw", () => {
    expect(fieldError("defer", "someday", TODAY)).toContain("not a date");
    expect(fieldError("after", "not an id!", TODAY)).toContain("not a task id");
    expect(fieldError("project", "Deck Work", TODAY)).toContain("not a project");
  });
});
