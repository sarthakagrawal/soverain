import { describe, expect, test } from "bun:test";
import {
  authorizeDelegation,
  executionEnvelopeDigest,
  envelopeContainsPath,
  normalizeDelegationSettings,
  type ExecutionEnvelope,
} from "../delegation";

const parent: ExecutionEnvelope = {
  schema: "subagent/execution-envelope@1",
  scope: {
    read: ["packages/app", "specs/contracts"],
    write: ["packages/app/src"],
  },
  responsibilities: ["implementation", "tests", "documentation"],
  compute: {
    ability_level: 4,
    reasoning_level: 4,
    max_context_tokens: 100_000,
    max_parallelism: 4,
  },
  spend: {
    max_tokens: 80_000,
    max_cost_microusd: 2_000_000,
    max_runtime_ms: 3_600_000,
  },
  delegation: {
    remaining_depth: 3,
    max_children: 3,
  },
};

const child: ExecutionEnvelope = {
  schema: "subagent/execution-envelope@1",
  scope: {
    read: ["packages/app/src"],
    write: ["packages/app/src/theme"],
  },
  responsibilities: ["implementation", "tests"],
  compute: {
    ability_level: 3,
    reasoning_level: 3,
    max_context_tokens: 40_000,
    max_parallelism: 2,
  },
  spend: {
    max_tokens: 20_000,
    max_cost_microusd: 500_000,
    max_runtime_ms: 900_000,
  },
  delegation: {
    remaining_depth: 2,
    max_children: 1,
  },
};

const enabled = {
  mode: "narrowing-only" as const,
  max_depth: 4,
  max_children_per_task: 3,
};

describe("recursive delegation policy", () => {
  test("ships disabled and becomes a one-setting narrowing policy", () => {
    expect(normalizeDelegationSettings()).toEqual({
      mode: "disabled",
      max_depth: 0,
      max_children_per_task: 0,
    });
    expect(normalizeDelegationSettings({ mode: "narrowing-only" })).toEqual({
      mode: "narrowing-only",
      max_depth: 1,
      max_children_per_task: 1,
    });
  });

  test("authorizes a coordinate-wise narrower child and emits stable receipts", () => {
    const first = authorizeDelegation({
      parent_task_id: "parent",
      child_task_id: "child",
      parent,
      child,
      settings: enabled,
    });
    const second = authorizeDelegation({
      parent_task_id: "parent",
      child_task_id: "child",
      parent,
      child: {
        ...child,
        scope: { read: ["packages/app/src/./"], write: ["packages/app/src/theme/"] },
        responsibilities: ["tests", "implementation", "tests"],
      },
      settings: enabled,
    });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.manifest.manifest_digest).toBe(second.manifest.manifest_digest);
    expect(first.manifest.parent_envelope_digest).toBe(executionEnvelopeDigest(parent));
    expect(first.manifest.reserved_spend).toEqual({
      tokens: 20_000,
      cost_microusd: 500_000,
      runtime_ms: 900_000,
    });
  });

  test("refuses recursive delegation by default", () => {
    const outcome = authorizeDelegation({
      parent_task_id: "parent",
      child_task_id: "child",
      parent,
      child,
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.issues.map((issue) => issue.code)).toContain("DG001");
  });

  test("rejects every widening coordinate", () => {
    const widened: ExecutionEnvelope = {
      ...child,
      scope: { ...child.scope, write: ["packages"] },
      responsibilities: [...child.responsibilities, "release"],
      compute: { ...child.compute, ability_level: 5 },
      spend: { ...child.spend, max_tokens: 90_000 },
      delegation: { ...child.delegation, remaining_depth: 3, max_children: 4 },
    };
    const outcome = authorizeDelegation({
      parent_task_id: "parent",
      child_task_id: "child",
      parent,
      child: widened,
      settings: enabled,
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(new Set(outcome.issues.map((issue) => issue.code))).toEqual(
      new Set(["DG003", "DG004", "DG005", "DG006", "DG007"]),
    );
  });

  test("charges sibling reservations and observed parent usage to the parent", () => {
    const outcome = authorizeDelegation({
      parent_task_id: "parent",
      child_task_id: "child-3",
      parent,
      child,
      settings: enabled,
      parent_usage: { tokens: 45_000, cost_microusd: 1_000_000, runtime_ms: 1_500_000 },
      existing_reservations: [child],
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.issues.some((issue) => issue.code === "DG007")).toBe(true);
  });

  test("path membership is segment-aware", () => {
    expect(envelopeContainsPath(parent, "write", "packages/app/src/theme/index.ts")).toBe(true);
    expect(envelopeContainsPath(parent, "write", "packages/app/src-old/index.ts")).toBe(false);
    expect(envelopeContainsPath(parent, "read", "specs/contracts/m1.md")).toBe(true);
  });
});
