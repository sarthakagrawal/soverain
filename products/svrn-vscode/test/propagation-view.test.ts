import { describe, expect, test } from "bun:test";
import { propagationNodes } from "../src/propagation-view.ts";
import type { PropagationPlan } from "../src/core/propagate.ts";

const plan: PropagationPlan = { diagnostics: [], targets: [{ id: "claude", kind: "markdown-region", path: "/h/CLAUDE.md", action: "update", settled: 2, debatable: 1, refused: 0, brief: { path: "/h/CLAUDE.svrn.rn", action: "update", text: "brief" } }] };

describe("propagation tree view model", () => {
  test("target node names its action", () => expect(propagationNodes(plan)[0]?.label).toContain("update"));
  test("refused reason is visible", () => expect(propagationNodes({ diagnostics: [], targets: [{ ...plan.targets[0]!, action: "refused", reason: "malformed-region" }] })[0]?.label).toContain("malformed-region"));
  test("click opens target", () => expect(propagationNodes(plan)[0]?.command).toEqual({ command: "svrn.openDecision", arguments: ["/h/CLAUDE.md"] }));
  test("inline propagate command is present", () => expect(propagationNodes(plan).some((node) => node.command?.command === "svrn.propagateNow")).toBe(true));
  test("empty config node contains init hint", () => expect(propagationNodes(null)[0]?.label).toContain("Initialize Config"));
  test("all unchanged renders in sync", () => expect(propagationNodes({ diagnostics: [], targets: [{ ...plan.targets[0]!, action: "unchanged" }] }).map((node) => node.label).join(" ")).toContain("in sync"));
  test("counts state settled debatable and refused", () => expect(propagationNodes(plan)[0]?.description).toBe("2 settled, 1 debatable, 0 refused"));
  test("brief appears as a child node", () => expect(propagationNodes(plan).some((node) => node.label.includes("CLAUDE.svrn.rn"))).toBe(true));
});
