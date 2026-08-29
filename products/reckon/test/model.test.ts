import { describe, expect, test } from "bun:test";

import {
  ReckonError,
  epochDayOf,
  escapeProse,
  isoDateOfEpochDay,
  parseTask,
  scalarCompletion,
  serializeTask,
  unescapeProse,
  type Task,
} from "../src/model.ts";

function sample(overrides: Partial<Task> = {}): Task {
  return {
    id: "pay-rent",
    title: "Pay September rent",
    kind: "task",
    created: "2026-08-29",
    due: "2026-09-01",
    defer: null,
    after: null,
    project: null,
    completion: scalarCompletion("0"),
    rungs: null,
    priority: "0.8",
    tags: ["home"],
    body: "Transfer before the 1st.",
    question: null,
    options: [],
    recommendation: null,
    defaultIfUnanswered: null,
    answer: null,
    ...overrides,
  };
}

describe("round trip", () => {
  test("a task survives serialize -> parse unchanged", () => {
    const task = sample();
    const parsed = parseTask("tasks/pay-rent.rn", serializeTask(task));
    expect(parsed).toEqual(task);
  });

  test("a decision keeps every design-question field", () => {
    const task = sample({
      id: "adopt-rust",
      kind: "decision",
      title: "Adopt Rust for the daemon",
      question: "Do we write the daemon in Rust?",
      options: ["Rust — fast, new toolchain", "TypeScript — one language, slower"],
      recommendation: "Rust, because the daemon touches the kernel",
      defaultIfUnanswered: "stay on TypeScript",
      answer: null,
      body: "",
    });
    const parsed = parseTask("tasks/adopt-rust.rn", serializeTask(task));
    expect(parsed).toEqual(task);
  });

  test("an interval completion round-trips with its bounds intact", () => {
    const task = sample({
      defer: null,
      after: null,
      project: null,
      completion: { kind: "interval", lower: "0.4", upper: "0.6", lowerClosed: true, upperClosed: false },
    });
    const parsed = parseTask("tasks/pay-rent.rn", serializeTask(task));
    expect(parsed.completion).toEqual(task.completion);
  });

  test("a fractional modifier is written in bracket form, never bare", () => {
    // `^prio0.8` would lex as the bare name `prio` and leave `.8` as prose.
    expect(serializeTask(sample({ priority: "0.8" }))).toContain("^prio[0.8]");
    expect(serializeTask(sample({ completion: scalarCompletion("1") }))).toContain("^completion1 ");
  });

  test("per-task rungs survive as a meta-tag on ^completion", () => {
    const task = sample({ completion: scalarCompletion("0.5"), rungs: ["0", "0.25", "0.5", "1"] });
    const text = serializeTask(task);
    expect(text).toContain("^completion[0.5](rungs{0,0.25,0.5,1})");
    expect(parseTask("tasks/pay-rent.rn", text).rungs).toEqual(["0", "0.25", "0.5", "1"]);
  });
});

describe("prose is never allowed to break the document", () => {
  test("renown delimiters in a body are escaped and restored", () => {
    const hostile = "Use {< and >} and ^tag in the body.";
    const task = sample({ body: hostile });
    const text = serializeTask(task);
    // The record is still exactly one sequence — the body's delimiters are inert.
    expect(parseTask("tasks/pay-rent.rn", text).body).toBe(hostile);
  });

  test("escape/unescape is an involution on hostile text", () => {
    const hostile = "^a {< b >} ^c";
    expect(unescapeProse(escapeProse(hostile))).toBe(hostile);
  });

  test("a title containing a colon keeps its whole value", () => {
    const task = sample({ title: "Rent: September, incl. utilities" });
    expect(parseTask("tasks/pay-rent.rn", serializeTask(task)).title).toBe(task.title);
  });
});

describe("dates become modifiers without drifting", () => {
  test("epoch day round-trips", () => {
    for (const iso of ["1970-01-01", "2026-08-29", "2026-09-01", "2033-01-19"]) {
      expect(isoDateOfEpochDay(epochDayOf(iso))).toBe(iso);
    }
  });

  test("the serialized ^due rag agrees with the human line", () => {
    const text = serializeTask(sample({ due: "2026-09-01" }));
    expect(text).toContain(`^due${String(epochDayOf("2026-09-01"))}`);
    expect(text).toContain("due: 2026-09-01");
  });

  test("a malformed date is refused rather than encoded as nonsense", () => {
    expect(() => epochDayOf("Sept 1")).toThrow(ReckonError);
  });
});

describe("a record without completion is not a task", () => {
  test("parse refuses a record carrying no ^completion", () => {
    const text = "{<record: reckon\nid: x\ntitle: X\nkind: task\ncreated: 2026-08-29\n\n^reckon>}\n";
    expect(() => parseTask("tasks/x.rn", text)).toThrow(ReckonError);
  });
});
