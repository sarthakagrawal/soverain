import { createHash } from "node:crypto";
import { posix } from "node:path";
import { type } from "arktype";

const nonNegativeInteger = "number % 1 >= 0";
const positiveInteger = "number % 1 > 0";

const relativeRoot = type("string > 0").narrow((value, ctx) => {
  if (value.startsWith("/") || value.split("/").includes("..")) {
    return ctx.mustBe("a repository-relative path root without '..'");
  }
  return true;
});

/**
 * Recursive delegation is deliberately absent unless a user opts into the
 * narrowing-only mode. The numeric ceilings are user policy, not model-name
 * guesses: a launcher maps its model/runtime catalogue onto these ordinals.
 */
export const DelegationSettingsInput = type({
  "mode?": "'disabled' | 'narrowing-only'",
  "max_depth?": nonNegativeInteger,
  "max_children_per_task?": nonNegativeInteger,
});

export const ExecutionEnvelope = type({
  schema: "'subagent/execution-envelope@1'",
  scope: {
    read: relativeRoot.array(),
    write: relativeRoot.array(),
  },
  responsibilities: type("string > 0").array().atLeastLength(1),
  compute: {
    ability_level: nonNegativeInteger,
    reasoning_level: nonNegativeInteger,
    max_context_tokens: positiveInteger,
    max_parallelism: positiveInteger,
  },
  spend: {
    max_tokens: nonNegativeInteger,
    max_cost_microusd: nonNegativeInteger,
    max_runtime_ms: nonNegativeInteger,
  },
  delegation: {
    remaining_depth: nonNegativeInteger,
    max_children: nonNegativeInteger,
  },
});

export type DelegationSettingsInput = typeof DelegationSettingsInput.infer;
export type ExecutionEnvelope = typeof ExecutionEnvelope.infer;

export interface DelegationSettings {
  readonly mode: "disabled" | "narrowing-only";
  readonly max_depth: number;
  readonly max_children_per_task: number;
}

export interface SpendUsage {
  readonly tokens: number;
  readonly cost_microusd: number;
  readonly runtime_ms: number;
}

export interface DelegationIssue {
  readonly code:
    | "DG001"
    | "DG002"
    | "DG003"
    | "DG004"
    | "DG005"
    | "DG006"
    | "DG007"
    | "DG008";
  readonly path: string;
  readonly message: string;
}

export interface DelegationManifest {
  readonly schema: "subagent/delegation-manifest@1";
  readonly parent_task_id: string;
  readonly child_task_id: string;
  readonly parent_envelope_digest: string;
  readonly child_envelope_digest: string;
  readonly settings: DelegationSettings;
  readonly reserved_spend: SpendUsage;
  readonly manifest_digest: string;
}

export type DelegationOutcome =
  | { readonly ok: true; readonly envelope: ExecutionEnvelope; readonly manifest: DelegationManifest }
  | { readonly ok: false; readonly issues: readonly DelegationIssue[] };

export const DEFAULT_DELEGATION_SETTINGS: DelegationSettings = Object.freeze({
  mode: "disabled",
  max_depth: 0,
  max_children_per_task: 0,
});

export function normalizeDelegationSettings(
  input?: DelegationSettingsInput,
): DelegationSettings {
  if (!input || input.mode !== "narrowing-only") return DEFAULT_DELEGATION_SETTINGS;
  return Object.freeze({
    mode: "narrowing-only",
    max_depth: input.max_depth ?? 1,
    max_children_per_task: input.max_children_per_task ?? 1,
  });
}

function canonicalRoot(root: string): string {
  const normalized = posix.normalize(root.replaceAll("\\", "/"));
  return normalized === "." ? "." : normalized.replace(/^\.\//, "").replace(/\/$/, "");
}

function containsRoot(parent: string, child: string): boolean {
  if (parent === ".") return true;
  return child === parent || child.startsWith(`${parent}/`);
}

function minimalRoots(roots: readonly string[]): string[] {
  const canonical = [...new Set(roots.map(canonicalRoot))].sort();
  return canonical.filter((candidate, index) =>
    !canonical.some((other, otherIndex) => otherIndex !== index && containsRoot(other, candidate)),
  );
}

function canonicalEnvelope(envelope: ExecutionEnvelope): ExecutionEnvelope {
  return {
    ...envelope,
    scope: {
      read: minimalRoots(envelope.scope.read),
      write: minimalRoots(envelope.scope.write),
    },
    responsibilities: [...new Set(envelope.responsibilities)].sort(),
  };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

export function delegationDigest(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

export function executionEnvelopeDigest(envelope: ExecutionEnvelope): string {
  return delegationDigest(canonicalEnvelope(envelope));
}

function usedSpend(
  usage: SpendUsage,
  reservations: readonly ExecutionEnvelope[],
): SpendUsage {
  return reservations.reduce<SpendUsage>(
    (total, envelope) => ({
      tokens: total.tokens + envelope.spend.max_tokens,
      cost_microusd: total.cost_microusd + envelope.spend.max_cost_microusd,
      runtime_ms: total.runtime_ms + envelope.spend.max_runtime_ms,
    }),
    usage,
  );
}

function noGreater(
  issues: DelegationIssue[],
  path: string,
  parent: number,
  child: number,
): void {
  if (child > parent) {
    issues.push({
      code: "DG006",
      path,
      message: `child value ${child} exceeds parent value ${parent}`,
    });
  }
}

export interface AuthorizeDelegationInput {
  readonly parent_task_id: string;
  readonly child_task_id: string;
  readonly parent: ExecutionEnvelope;
  readonly child: ExecutionEnvelope;
  readonly settings?: DelegationSettingsInput;
  readonly parent_usage?: SpendUsage;
  readonly existing_reservations?: readonly ExecutionEnvelope[];
}

/**
 * Authorize one recursive delegation. Every coordinate is monotone: paths and
 * responsibilities are subsets, compute/spend are no greater, depth strictly
 * decreases, and sibling reservations cannot oversubscribe the parent.
 */
export function authorizeDelegation(input: AuthorizeDelegationInput): DelegationOutcome {
  const settings = normalizeDelegationSettings(input.settings);
  const issues: DelegationIssue[] = [];
  const parent = canonicalEnvelope(input.parent);
  const child = canonicalEnvelope(input.child);
  const reservations = (input.existing_reservations ?? []).map(canonicalEnvelope);
  const usage = input.parent_usage ?? { tokens: 0, cost_microusd: 0, runtime_ms: 0 };

  if (settings.mode !== "narrowing-only") {
    issues.push({ code: "DG001", path: "settings.mode", message: "recursive delegation is disabled" });
  }
  if (parent.delegation.remaining_depth === 0) {
    issues.push({ code: "DG002", path: "parent.delegation.remaining_depth", message: "parent has no delegation depth" });
  }
  if (
    child.delegation.remaining_depth >= parent.delegation.remaining_depth ||
    child.delegation.remaining_depth >= settings.max_depth
  ) {
    issues.push({
      code: "DG003",
      path: "child.delegation.remaining_depth",
      message: "child delegation depth must be below both the parent and the user ceiling",
    });
  }

  const childLimit = Math.min(parent.delegation.max_children, settings.max_children_per_task);
  if (reservations.length >= childLimit) {
    issues.push({ code: "DG004", path: "existing_reservations", message: "parent child-count budget is exhausted" });
  }
  if (child.delegation.max_children > parent.delegation.max_children) {
    issues.push({ code: "DG004", path: "child.delegation.max_children", message: "child may not gain a larger child-count budget" });
  }

  for (const access of ["read", "write"] as const) {
    for (const root of child.scope[access]) {
      if (!parent.scope[access].some((candidate) => containsRoot(candidate, root))) {
        issues.push({
          code: "DG005",
          path: `child.scope.${access}`,
          message: `${root} is outside the parent's ${access} scope`,
        });
      }
    }
  }

  const parentResponsibilities = new Set(parent.responsibilities);
  for (const responsibility of child.responsibilities) {
    if (!parentResponsibilities.has(responsibility)) {
      issues.push({
        code: "DG005",
        path: "child.responsibilities",
        message: `${responsibility} is not a parent responsibility`,
      });
    }
  }

  noGreater(issues, "child.compute.ability_level", parent.compute.ability_level, child.compute.ability_level);
  noGreater(issues, "child.compute.reasoning_level", parent.compute.reasoning_level, child.compute.reasoning_level);
  noGreater(issues, "child.compute.max_context_tokens", parent.compute.max_context_tokens, child.compute.max_context_tokens);
  noGreater(issues, "child.compute.max_parallelism", parent.compute.max_parallelism, child.compute.max_parallelism);
  noGreater(issues, "child.spend.max_tokens", parent.spend.max_tokens, child.spend.max_tokens);
  noGreater(issues, "child.spend.max_cost_microusd", parent.spend.max_cost_microusd, child.spend.max_cost_microusd);
  noGreater(issues, "child.spend.max_runtime_ms", parent.spend.max_runtime_ms, child.spend.max_runtime_ms);

  const reserved = usedSpend(usage, reservations);
  const totals: SpendUsage = {
    tokens: reserved.tokens + child.spend.max_tokens,
    cost_microusd: reserved.cost_microusd + child.spend.max_cost_microusd,
    runtime_ms: reserved.runtime_ms + child.spend.max_runtime_ms,
  };
  if (
    totals.tokens > parent.spend.max_tokens ||
    totals.cost_microusd > parent.spend.max_cost_microusd ||
    totals.runtime_ms > parent.spend.max_runtime_ms
  ) {
    issues.push({
      code: "DG007",
      path: "child.spend",
      message: "parent usage plus child reservations exceed the parent spend budget",
    });
  }

  if (issues.length > 0) return { ok: false, issues };

  const manifestBase = {
    schema: "subagent/delegation-manifest@1" as const,
    parent_task_id: input.parent_task_id,
    child_task_id: input.child_task_id,
    parent_envelope_digest: executionEnvelopeDigest(parent),
    child_envelope_digest: executionEnvelopeDigest(child),
    settings,
    reserved_spend: totals,
  };
  const manifest: DelegationManifest = {
    ...manifestBase,
    manifest_digest: delegationDigest(manifestBase),
  };
  return { ok: true, envelope: child, manifest };
}

export function envelopeContainsPath(
  envelope: ExecutionEnvelope,
  access: "read" | "write",
  path: string,
): boolean {
  const canonical = canonicalRoot(path);
  return minimalRoots(envelope.scope[access]).some((root) => containsRoot(root, canonical));
}
