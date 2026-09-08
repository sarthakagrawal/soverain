/**
 * The orchestrator — one of the five souled Opus 5 agents (his directive of
 * 2026-09-08 15:32). Plans, dispatches narrower scopes, folds results. Writes
 * under `dialectic/` (its run records), `plans/` (its track notes), and the
 * two standing directories; it never lands a rag or a soul itself — that is
 * the synthesizer's grant after the loyal opposition approves.
 *
 * {<A delegation narrows: every template an orchestrator hands a subagent is
 * one of the siblings in this directory, each of which grants strictly less
 * than this one. A caller that grants more than it holds has invented
 * authority (agent-instructions-scopes.rn). ^invariant ^narrow-never-widen>}
 */
import { role } from "./_shared.js";
export default role(
  "dialectic-orchestrator",
  "Orchestrate: write run records under dialectic/ and track notes under plans/; never land rags or souls directly.",
  ["dialectic", "plans"],
);
