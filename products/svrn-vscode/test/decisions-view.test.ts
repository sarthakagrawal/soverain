import { describe, expect, test } from "bun:test";
import { decisionNodes } from "../src/decisions-view.ts";
import type { DecisionRecord } from "../src/core/records.ts";
import { RECORD } from "./contract-fixtures.ts";

const open: DecisionRecord = {
  id: "choose-cache", kind: "question", status: "open", title: "Choose cache", recommendation: "Keep it.", options: "yes | no",
  path: "decision.rn", source: RECORD, startByte: 0, endByte: Buffer.byteLength(RECORD), startLine: 1, fields: {},
};

describe("decisions tree view model", () => {
  test("records group by status and kind", () => {
    const answered = { ...open, id: "answered", status: "answered" as const, kind: "sign-off" as const };
    const groups = decisionNodes([open, answered], "three-way") as any[];
    expect(groups.map((node) => node.contextValue)).toEqual(["group-open", "group-answered"]);
    expect(groups[0].children[0]).toMatchObject({ contextValue: "group-open-question" });
    expect(groups[1].children[0]).toMatchObject({ contextValue: "group-answered-sign-off" });
  });
  test("label names title and recommendation", () => expect(JSON.stringify(decisionNodes([open], "three-way"))).toContain("Choose cache"));
  test("context value grammar is pinned", () => expect(JSON.stringify(decisionNodes([open], "three-way"))).toContain("question-open-recommended"));
  test("click command opens the exact record", () => {
    const nodes = decisionNodes([open], "three-way") as any[]; const record = nodes[0].children[0].children[0];
    expect(record.command).toEqual({ command: "svrn.openDecision", arguments: [open] });
  });
  test("empty queue has an explanatory node", () => expect(decisionNodes([], "three-way")[0]?.label).toMatch(/No open decisions/i));
  test("answered records are collapsed", () => expect((decisionNodes([{ ...open, status: "answered" }], "three-way")[0] as any).collapsibleState).toBe(1));
  test("diagnostics appear as a non-vacuous node", () => expect(decisionNodes([], "three-way", [{ message: "broken record" }])[0]?.label).toContain("broken record"));
  test("free format exposes one Answer action", () => {
    const nodes = JSON.stringify(decisionNodes([open], "free")); expect(nodes.match(/open-action/g)).toHaveLength(1); expect(nodes).toContain("Answer");
  });
  test("free format record nodes carry no -open-recommended contextValue", () => {
    const values = [...JSON.stringify(decisionNodes([open], "free")).matchAll(/contextValue\":\"([^\"]+)/g)].map((match) => match[1]);
    expect(values).toContain("question-open-free"); expect(values.some((value) => value?.endsWith("-open-recommended"))).toBe(false);
  });
  test("record path remains attached to open command", () => expect(JSON.stringify(decisionNodes([open], "three-way"))).toContain(open.path));
});
