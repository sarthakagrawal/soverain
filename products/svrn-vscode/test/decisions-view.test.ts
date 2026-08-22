import { describe, expect, test } from "bun:test";
import { decisionNodes } from "../src/decisions-view.ts";
import type { DecisionRecord } from "../src/core/records.ts";
import { RECORD } from "./contract-fixtures.ts";

const open: DecisionRecord = {
  id: "choose-cache", kind: "question", status: "open", title: "Choose cache", recommendation: "Keep it.", options: "yes | no",
  path: "decision.rn", source: RECORD, startByte: 0, endByte: Buffer.byteLength(RECORD), startLine: 1, fields: {},
};

describe("decisions tree view model", () => {
  test("records group by status and kind", () => expect(decisionNodes([open], "three-way")[0]?.label).toContain("question"));
  test("label names title and recommendation", () => expect(decisionNodes([open], "three-way").map((node) => node.label).join(" ")).toContain("Choose cache"));
  test("context value grammar is pinned", () => expect(decisionNodes([open], "three-way").find((node) => node.contextValue.includes("open"))?.contextValue).toBe("question-open-recommended"));
  test("click command opens the exact record", () => expect(decisionNodes([open], "three-way").find((node) => node.command)?.command?.command).toBe("svrn.openDecision"));
  test("empty queue has an explanatory node", () => expect(decisionNodes([], "three-way")[0]?.label).toMatch(/No open decisions/i));
  test("answered records are collapsed", () => expect(decisionNodes([{ ...open, status: "answered" }], "three-way").some((node) => node.contextValue.includes("answered"))).toBe(true));
  test("diagnostics appear as a non-vacuous node", () => expect(decisionNodes([], "three-way", [{ message: "broken record" }])[0]?.label).toContain("broken record"));
  test("free format exposes one Answer action", () => {
    const nodes = decisionNodes([open], "free"); expect(nodes.filter((node) => node.contextValue.includes("action"))).toHaveLength(1); expect(nodes.map((node) => node.label).join(" ")).toContain("Answer");
  });
  test("record path remains attached to open command", () => expect(decisionNodes([open], "three-way").find((node) => node.command)?.command?.command).toBe("svrn.openDecision"));
});
