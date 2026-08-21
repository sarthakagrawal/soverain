/**
 * `scopes/dev/read-only.ts` — the smaller of the two shipped example templates
 * (architecture.rn §2.3 M3 table; m3-interfaces §2.5, "`scopes/dev/*.ts`
 * examples ship with this task").
 *
 * A module under `scopes/` is nothing but a default-exported `ScopeTemplate`:
 * that is the whole calling convention `hark ground <template-module>` relies
 * on, and it is why these files are data-shaped rather than clever. The
 * template is **inert** — importing this module grants nothing to anybody. Only
 * `ground()` against an authenticated workspace turns it into authority
 * (authority-model-1.0 §2), which is exactly what the CLI does with it.
 *
 * This one reads and lists, and stops there. It carries no `fs.write`,
 * `fs.create` or `fs.delete` clause at all, so no composition of it can produce
 * one (invariant 2: narrowing only) — the useful shape for handing an agent a
 * repository it may study but not touch.
 *
 * Rules are written as plain literals over the kernel DSL rather than through
 * the kernel constructors: a scope template's rule language reaches this file
 * as the `Rule` *type* re-exported by harkness-core (§1.1), which keeps
 * `scopes/` a consumer of one package instead of two.
 *
 * The import is a relative path to harkness-core's package entry rather than
 * the `@soverain/harkness-core` specifier: `scopes/` is a directory of example
 * modules, not a workspace member, and it stays that way (see `builder.ts`).
 */
import { scope } from "../../packages/harkness-core/src/index.js";
import type { Rule, ScopeTemplate } from "../../packages/harkness-core/src/index.js";

/** Reads are unrestricted by construction (§2.1 pin 1: only write grants are bounded). */
const EVERY_RESOURCE: Rule = { op: "always" };

const readOnly: ScopeTemplate = scope({
  noun: "read-only",
  guidance: "Read and list every file in the workspace. Nothing here may write, create or delete.",
  operations: ["fs.read", "fs.list"],
  resources: EVERY_RESOURCE,
});

export default readOnly;
