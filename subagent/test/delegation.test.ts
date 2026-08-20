import { describe, expect, test } from "bun:test";
import {
  DEFAULT_DELEGATION_SETTINGS,
  authorizeDelegation,
  envelopeContainsPath,
  executionEnvelopeDigest,
  normalizeDelegationSettings,
  type ExecutionEnvelope,
} from "../delegation";

function parentEnvelope(): ExecutionEnvelope {
  return {
    schema: "subagent/execution-envelope@1",
    scope: { read: ["src", "test"], write: ["src"] },
    responsibilities: ["implementation", "documentation"],
    compute: {
      ability_level: 4,
      reasoning_level: 3,
      max_context_tokens: 100_000,
      max_parallelism: 2,
    },
    spend: {
      max_tokens: 20_000,
      max_cost_microusd: 2_000_000,
      max_runtime_ms: 120_000,
    },
    delegation: { remaining_depth: 2, max_children: 2 },
  };
}

function childEnvelope(): ExecutionEnvelope {
  return {
    schema: "subagent/execution-envelope@1",
    scope: { read: ["src/widget", "test/widget.test.ts"], write: ["src/widget"] },
    responsibilities: ["implementation"],
    compute: {
      ability_level: 3,
      reasoning_level: 3,
      max_context_tokens: 50_000,
      max_parallelism: 1,
    },
    spend: {
      max_tokens: 5_000,
      max_cost_microusd: 500_000,
      max_runtime_ms: 30_000,
    },
    delegation: { remaining_depth: 1, max_children: 1 },
  };
}

describe("narrowing-only delegation policy", () => {
  test("ships disabled, with a one-setting conservative opt-in", () => {
    expect(normalizeDelegationSettings()).toEqual(DEFAULT_DELEGATION_SETTINGS);
    expect(normalizeDelegationSettings({ mode: "narrowing-only" })).toEqual({
      mode: "narrowing-only",
      max_depth: 1,
      max_children_per_task: 1,
    });
  });

  test("admits a child whose complete envelope is contained by its parent", () => {
    const result = authorizeDelegation({
      parent_task_id: "parent",
      child_task_id: "child",
      parent: parentEnvelope(),
      child: childEnvelope(),
      settings: { mode: "narrowing-only", max_depth: 2, max_children_per_task: 2 },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.parent_envelope_digest).toHaveLength(64);
      expect(result.manifest.child_envelope_digest).toHaveLength(64);
      expect(result.manifest.manifest_digest).toHaveLength(64);
    }
  });

  test("rejects by default", () => {
    const result = authorizeDelegation({
      parent_task_id: "parent",
      child_task_id: "child",
      parent: parentEnvelope(),
      child: childEnvelope(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.map((issue) => issue.code)).toContain("DG001");
  });

  test("rejects widening across depth, count, scope, responsibility, compute, and spend", () => {
    const child = childEnvelope();
    child.scope.write = ["fleet"];
    child.responsibilities = ["release"];
    child.compute.ability_level = 5;
    child.spend.max_tokens = 25_000;
    child.delegation = { remaining_depth: 2, max_children: 3 };
    const result = authorizeDelegation({
      parent_task_id: "parent",
      child_task_id: "child",
      parent: parentEnvelope(),
      child,
      settings: { mode: "narrowing-only", max_depth: 2, max_children_per_task: 2 },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const codes = new Set(result.issues.map((issue) => issue.code));
      expect(codes).toEqual(new Set(["DG003", "DG004", "DG005", "DG006", "DG007"]));
    }
  });

  test("counts usage and sibling reservations against the parent's spend", () => {
    const result = authorizeDelegation({
      parent_task_id: "parent",
      child_task_id: "second-child",
      parent: parentEnvelope(),
      child: childEnvelope(),
      settings: { mode: "narrowing-only", max_depth: 2, max_children_per_task: 2 },
      parent_usage: { tokens: 11_000, cost_microusd: 1_100_000, runtime_ms: 61_000 },
      existing_reservations: [childEnvelope()],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.some((issue) => issue.code === "DG007")).toBe(true);
  });

  test("path containment is segment-aware and envelope hashes are canonical", () => {
    const envelope = parentEnvelope();
    expect(envelopeContainsPath(envelope, "write", "src/widget/index.ts")).toBe(true);
    expect(envelopeContainsPath(envelope, "write", "src-secret/index.ts")).toBe(false);

    const reordered = parentEnvelope();
    reordered.scope.read = ["test", "src/widget", "src"];
    reordered.responsibilities = ["documentation", "implementation", "implementation"];
    expect(executionEnvelopeDigest(reordered)).toBe(executionEnvelopeDigest(envelope));
  });
});
