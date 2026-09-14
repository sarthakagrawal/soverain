/**
 * `scopes/stack-sprints/_shared.ts` — the rule every research-then-build role
 * composes from: read everything, write the standing two, write the named
 * subtrees (agent-instructions-scopes.rn: "narrow, never widen").
 *
 * {<Prior art, named. scopes/dialectic/_shared.ts on the unmerged branch
 * build/dialectical-development (2026-09-08 15:32) carries this same `role()`
 * helper. A module cannot import across branches, so the helper is restated
 * here and named as a duplicate on purpose; when either branch lands the two
 * fold into one scopes/_shared.ts. The fold is owed in
 * research/stack-sprints/pipeline/README.rn §4. ^decision ^duplicate-named ^fold-owed>}
 *
 * {<Reads are not narrowed, because the Landlock subset bounds write grants
 * only (scopes/dev/builder.ts, §2.1 pin 1). Write grants are subtree globs and
 * nothing else, so every template stays representable in the native launcher
 * without policy drift between the advisory venue and the box. Widening is
 * never a side effect: `orScope` is the only union and each role module spells
 * it. ^invariant ^representable ^narrow-never-widen>}
 *
 * Like every module under `scopes/`, these are inert: a `ScopeTemplate` carries
 * no principal, no workspace and no authority until `ground()` says otherwise.
 */
import { orScope, scope } from "../../packages/harkness-core/src/index.js";
import type { Rule, ScopeTemplate } from "../../packages/harkness-core/src/index.js";

/** Reads are unrestricted by construction (§2.1 pin 1). */
export const EVERY_RESOURCE: Rule = { op: "always" };

export const READ_ALL: ScopeTemplate = scope({
  noun: "stack-sprints-read",
  guidance: "Read and list every file in this workspace, so the work can be understood before it is changed.",
  operations: ["fs.read", "fs.list"],
  resources: EVERY_RESOURCE,
});

/** The two directories the standing preamble obliges every agent to write one file into. */
export const OBSERVATIONS: Rule = { op: "glob", field: "resource", pattern: "portraits/observations/**" };
export const AGENT_LOGS: Rule = { op: "glob", field: "resource", pattern: "renown-agent-logs/**" };

export const STANDING_WRITES: ScopeTemplate = scope({
  noun: "stack-sprints-standing-writes",
  guidance: "Create this agent's own observation file and its own renown log — one file each, never another agent's.",
  operations: ["fs.write", "fs.create"],
  resources: { op: "any", rules: [OBSERVATIONS, AGENT_LOGS] },
});

export function subtree(prefix: string): Rule {
  return { op: "glob", field: "resource", pattern: `${prefix}/**` };
}

/** A role template: read everything, write the standing two, write the named subtrees. */
export function role(noun: string, guidance: string, prefixes: readonly string[]): ScopeTemplate {
  const writes = scope({
    noun,
    guidance,
    operations: ["fs.write", "fs.create", "fs.delete"],
    resources: prefixes.length === 1 ? subtree(prefixes[0]!) : { op: "any", rules: prefixes.map(subtree) },
  });
  return orScope(orScope(READ_ALL, STANDING_WRITES), writes);
}
