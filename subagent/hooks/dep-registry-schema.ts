import { type } from "arktype";

const CapabilityEntry = type({
  production: "string | null",
  dev: "string | null",
  reason: "string",
  alternatives_considered: "string[]",
  bundle_cost: "string",
  license: "string",
  owner: "string",
  rollback_plan: "string",
});

export const DependencyRegistry = type({
  capabilities: type("Record<string, unknown>").narrow((v, ctx) => {
    for (const [key, val] of Object.entries(v)) {
      const result = CapabilityEntry(val);
      if (result instanceof type.errors) {
        return ctx.reject({
          expected: `valid capability entry for "${key}"`,
          actual: result.summary,
        });
      }
    }
    return true;
  }),
});

export type CapabilityEntry = typeof CapabilityEntry.infer;
export type DependencyRegistry = typeof DependencyRegistry.infer;
