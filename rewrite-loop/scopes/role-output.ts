import { orScope, scope } from "../../packages/harkness-core/src/index.js";
import type { Rule, ScopeTemplate } from "../../packages/harkness-core/src/index.js";

const EVERY_RESOURCE: Rule = { op: "always" };
const PUBLIC_OUTPUTS: Rule = {
  op: "any",
  rules: [
    { field: "resource", op: "glob", pattern: "rewrite-loop/iterations/**" },
    { field: "resource", op: "glob", pattern: "rewrite-loop/reviews/**" },
    { field: "resource", op: "glob", pattern: "rewrite-loop/runs/**" },
  ],
};

const reader: ScopeTemplate = scope({
  noun: "rewrite-role-reader",
  guidance: "Read the assigned role worktree while obeying the procedural ban on sibling worktrees and souls.",
  operations: ["fs.read", "fs.list"],
  resources: EVERY_RESOURCE,
});

const publisher: ScopeTemplate = scope({
  noun: "rewrite-role-publisher",
  guidance: "Write public rewrite outputs only. SOUL files and canonical source are outside the write grant.",
  operations: ["fs.write", "fs.create"],
  resources: PUBLIC_OUTPUTS,
});

const roleOutput: ScopeTemplate = orScope(reader, publisher);
export default roleOutput;
