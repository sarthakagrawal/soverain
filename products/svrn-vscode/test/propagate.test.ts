import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { join } from "node:path";
import { applyPlan, planPropagation } from "../src/core/propagate.ts";
import { DEFAULT_CONFIG } from "../src/core/config.ts";
import { put, scratch } from "./contract-fixtures.ts";

function workspace() {
  const root = scratch("svrn-workspace-"); const home = scratch("svrn-home-");
  put(root, "svrn/config.rn", DEFAULT_CONFIG.replaceAll("~", home));
  put(root, "renown-registry.json", `${JSON.stringify({ schema: "renown/registry@2", dimensions: {}, tags: {}, entities: {}, propositions: {}, adapters: {}, poolPolicies: {} }, null, 2)}\n`);
  put(root, "guidance.rn", "{<Build carefully. ^principle>}\n\n{<Maybe cache. ^principle ^confidence[0.6]>}\n");
  return { root, home };
}

describe("propagation plan and receipt", () => {
  test("end to end plan names settled and debatable counts", () => {
    const { root, home } = workspace(); const plan = planPropagation({ workspace: root, home });
    expect(plan.diagnostics).toEqual([]);
    expect(plan.targets.find((target) => target.id === "claude-global")).toMatchObject({ settled: 1, debatable: 1 });
  });
  test("apply receipt carries exactly written paths", () => {
    const { root, home } = workspace(); const receipt = applyPlan(planPropagation({ workspace: root, home }));
    expect(receipt.written.length).toBeGreaterThan(0);
    expect(receipt.written.every((path) => path.startsWith(home))).toBe(true);
  });
  test("second apply is all unchanged with zero writes", () => {
    const { root, home } = workspace(); applyPlan(planPropagation({ workspace: root, home })); const second = applyPlan(planPropagation({ workspace: root, home }));
    expect(second.written).toEqual([]);
    expect(second.targets.every((target) => target.action === "unchanged" || target.action === "refused")).toBe(true);
  });
  test("removing a rule rag removes the item", () => {
    const { root, home } = workspace(); put(root, "guidance.rn", "{<No action. ^note>}\n");
    expect(planPropagation({ workspace: root, home }).targets.reduce((sum, target) => sum + target.settled + target.debatable, 0)).toBe(0);
  });
  test("zero addressed items write nothing to the inbox", () => {
    const { root, home } = workspace(); put(root, "guidance.rn", "{<No action. ^note>}\n"); const plan = planPropagation({ workspace: root, home });
    expect(plan.targets.find((target) => target.id === "soverain2")).toBeUndefined();
    expect(applyPlan(plan).written.some((path) => path.includes("svrn-inbox"))).toBe(false);
  });
  test("one refused target does not block another", () => {
    const { root, home } = workspace(); put(root, "svrn/config.rn", DEFAULT_CONFIG.replace("path: ~/.claude/CLAUDE.md", "path: /outside/CLAUDE.md").replaceAll("~", home));
    const receipt = applyPlan(planPropagation({ workspace: root, home }));
    expect(receipt.targets.some((target) => target.reason === "outside-declared-roots")).toBe(true);
    expect(receipt.written.some((path) => path.includes(".codex"))).toBe(true);
  });
  test("receipt shape retains planned bytes and counts", () => {
    const { root, home } = workspace(); const plan = planPropagation({ workspace: root, home }); const receipt = applyPlan(plan);
    expect(receipt.targets).toEqual(plan.targets); expect(Array.isArray(receipt.written)).toBe(true);
  });
  test("dry plan is deterministic JSON", () => {
    const { root, home } = workspace(); const first = JSON.stringify(planPropagation({ workspace: root, home })); const second = JSON.stringify(planPropagation({ workspace: root, home })); expect(second).toBe(first);
  });
  test("apply composed with apply is idempotent over random rag toggles", () => {
    fc.assert(fc.property(fc.boolean(), (enabled) => {
      const { root, home } = workspace(); put(root, "guidance.rn", enabled ? "{<A. ^principle>}" : "{<A. ^note>}"); applyPlan(planPropagation({ workspace: root, home })); return applyPlan(planPropagation({ workspace: root, home })).written.length === 0;
    }), { numRuns: 12 });
  });
  test("verbatim rollback renders raw bytes", () => {
    const { root, home } = workspace(); put(root, "svrn/config.rn", DEFAULT_CONFIG.replace("propagation.mode: projection", "propagation.mode: verbatim").replaceAll("~", home));
    const target = planPropagation({ workspace: root, home }).targets.find((item) => item.id === "claude-global");
    expect(target?.text).toBe(`<!-- SVRN:BEGIN -->\nsvrn: generated from ${root}; edits inside this region are overwritten\n\n{<Build carefully. ^principle>}\n(svrn: guidance.rn#b0-31)\n\n{<Maybe cache. ^principle ^confidence[0.6]>}\n(svrn: guidance.rn#b33-77)\n<!-- SVRN:END -->\n`);
  });
  test("verbatim rollback emits no classification diagnostics", () => {
    const { root, home } = workspace(); put(root, "svrn/config.rn", DEFAULT_CONFIG.replace("propagation.mode: projection", "propagation.mode: verbatim").replaceAll("~", home)); put(root, "guidance.rn", "{<Act. ^principle ^instruction ^confidence[0.4]>}\n");
    expect(planPropagation({ workspace: root, home }).diagnostics.some((entry) => entry.class === "instruction-with-uncertainty")).toBe(false);
  });
  test("planned paths are expanded from injected home", () => {
    const { root, home } = workspace(); expect(planPropagation({ workspace: root, home }).targets[0]?.path.startsWith(home)).toBe(true);
  });
});
