/**
 * `scopes/dev/builder.ts` — the worked example the M3 demo grounds
 * (architecture.rn §2.3 M3 table; m3-interfaces §2.5, and the `builder` row of
 * `conformance/fixtures/harkness/templates.json`: "read all ∨ write `src/**`
 * subtree — representable").
 *
 * Read and list everything; create, write and delete under `src/` and nowhere
 * else. That shape is deliberate on two counts. First it is the honest minimum
 * for an agent asked to change code: it must be able to see the repository it
 * is working in, and it must be able to add files it has not named yet.
 * Second, it is **representable** in the Landlock subset (§2.1) — the write
 * clause is a subtree glob, so the grant can be bounded by a path-anchored
 * ruleset without over-granting, and the broker will accept it in advisory mode
 * today and in native mode at M12 without any policy drift.
 *
 * Union is spelled `orScope` on purpose: widening is never a side effect of
 * composing two templates, it is something a caller has to name (invariant 3).
 * And like every module under `scopes/`, this one is inert — a default-exported
 * `ScopeTemplate` carries no principal, no workspace and no authority until
 * `ground()` says otherwise (authority-model-1.0 §2).
 *
 * The import is a relative path to harkness-core's package entry rather than
 * the `@soverain/harkness-core` specifier: `scopes/` is a directory of example
 * modules, not a workspace member, and it stays that way — adding a manifest
 * for two example files would buy nothing and cost a package.
 */
import { orScope, scope } from "../../packages/harkness-core/src/index.js";
import type { Rule, ScopeTemplate } from "../../packages/harkness-core/src/index.js";

/** Reads are unrestricted by construction (§2.1 pin 1: only write grants are bounded). */
const EVERY_RESOURCE: Rule = { op: "always" };

/**
 * A subtree glob (`isSubtreeGlob` is true for `<wildcard-free prefix>/**`), which
 * is what keeps the write half of this template representable: creation inside
 * `src/` is a bounded directory grant, whereas `src/**\/*.ts` would name future
 * files whose names are not yet known.
 */
const UNDER_SRC: Rule = { op: "glob", field: "resource", pattern: "src/**" };

const readEverything: ScopeTemplate = scope({
  noun: "builder-read",
  guidance: "Read and list every file in the workspace, so the work can be understood before it is changed.",
  operations: ["fs.read", "fs.list"],
  resources: EVERY_RESOURCE,
});

const writeSource: ScopeTemplate = scope({
  noun: "builder-write",
  guidance: "Create, write and delete files under src/ — the source tree this builder is responsible for.",
  operations: ["fs.write", "fs.create", "fs.delete"],
  resources: UNDER_SRC,
});

const builder: ScopeTemplate = orScope(readEverything, writeSource);

export default builder;
