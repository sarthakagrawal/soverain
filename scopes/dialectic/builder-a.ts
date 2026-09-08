/**
 * Build A — the tool-first builder (ADR-0050 §1). Starts from the tool
 * definitions and solves the problem so that every feature of the tool is
 * exercised. Writes only under `dialectic/build-a/`.
 *
 * {<The subtree is the role's, not the run's: the run is chosen by the
 * worktree the template is grounded in and by the prompt, and the separation
 * receipt checks touched paths against the run id. A per-run template is the
 * scope generator's job (experiment X3), not a hand-written module per run.
 * ^decision ^why>}
 */
import { role } from "./_shared.js";
export default role(
  "dialectic-build-a",
  "Tool-first build: create, write and delete under dialectic/build-a/ only.",
  ["dialectic/build-a"],
);
