/**
 * The builder — the second scoped Opus 5 agent of the research-then-build
 * pipeline. Reads everything; writes the program's own tree (harness, spines,
 * tissues, registry, tests, program.rn, commissions, results, pipeline records
 * — and the readings and requests a cycle it runs appends), the approval desk
 * (one card for the one act that is the owner's), and sprint-core ONLY where
 * the research record's build spec names the change: each such edit is product
 * code and goes to a merge gate, and an unnamed edit there is an excursion to
 * declare.
 *
 * {<The research record under research/stack-sprints/research/ sits inside
 * this grant by the shape of subtree globs, and is frozen by convention and by
 * the commit that precedes the build: the builder's prompt carries the record's
 * sha256, the build record cites it, and the gate diffs the file. Enforcement
 * is advisory; the wall is honour plus git. ^invariant ^frozen-by-commit>}
 */
import { role } from "./_shared.js";
export default role(
  "stack-sprints-builder",
  "Build: create, write and delete under research/stack-sprints/, approvals/, and packages/sprint-core/ — the last only where the research record's build spec names the change.",
  ["research/stack-sprints", "approvals", "packages/sprint-core"],
);
