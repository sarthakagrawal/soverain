/**
 * `scopes/dialectic/_shared.ts` — the rules every dialectical role template
 * composes from (ADR-0050 §5, §6; agent-instructions-scopes.rn "narrow, never
 * widen").
 *
 * {<Every role reads and lists the whole workspace and writes under its own
 * subtree plus the two per-agent directories the standing preamble obliges it
 * to write into (portraits/observations/, renown-agent-logs/). Reads are not
 * narrowed here because the Landlock subset bounds only write grants
 * (scopes/dev/builder.ts, §2.1 pin 1); read separation between the two
 * builders is supplied by the worktree — the sibling build is on another
 * branch and is not in this workspace's resource universe at all, so a read
 * of it cannot even canonicalize (`invalid-action`). ^decision ^why
 * ^read-separation-is-the-worktree>}
 *
 * {<Write grants are subtree globs (`<prefix>/**`) and nothing else, so every
 * template here stays representable in the native launcher without policy
 * drift between the advisory venue and the box. A role that needs a second
 * subtree names it in its own module; nothing here may be widened by a caller
 * — `orScope` is the only union and it is spelled at the module that needs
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
  noun: "dialectic-read",
  guidance: "Read and list every file in this workspace, so the work can be understood before it is changed.",
  operations: ["fs.read", "fs.list"],
  resources: EVERY_RESOURCE,
});

/** The two directories the standing preamble obliges every agent to write one file into. */
export const OBSERVATIONS: Rule = { op: "glob", field: "resource", pattern: "portraits/observations/**" };
export const AGENT_LOGS: Rule = { op: "glob", field: "resource", pattern: "renown-agent-logs/**" };

export const STANDING_WRITES: ScopeTemplate = scope({
  noun: "dialectic-standing-writes",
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
